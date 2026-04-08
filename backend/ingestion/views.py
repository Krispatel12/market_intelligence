from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.permissions import IsAuthenticated
from rest_framework import generics
from django.db import OperationalError
from django.db.models import Q
from django.core.cache import cache
from django.utils import timezone
from .models import Sheet, RecycleBinSheet, DataCleanerRun, DataCleanerRunPayload
from .services import process_file_data
from .processing_service import DataProcessingService
from .agent_analysis import AIAgentAnalyzer
from .task_service import sync_task_records_for_upload
from .serializers import SheetSerializer, RecycleBinSheetSerializer, DataCleanerRunSerializer
import logging
import json
import time
import os
from django.http import StreamingHttpResponse
from rest_framework.renderers import BaseRenderer
from rest_framework.permissions import AllowAny
import pandas as pd
try:
    from google import genai
    from google.genai import types
except ImportError:
    genai = None
    types = None

logger = logging.getLogger(__name__)


def _uploads_for_user_or_legacy(user):
    """Show current user's uploads and legacy unassigned uploads for backward compatibility."""
    if getattr(user, 'is_superuser', False) or getattr(user, 'is_staff', False):
        return DataCleanerRun.objects.all()
    return DataCleanerRun.objects.filter(Q(uploaded_by=user) | Q(uploaded_by__isnull=True))


def _compute_sheet_size_from_payload(payload):
    schema = payload.get('schema_definition', []) if isinstance(payload, dict) else []
    rows = payload.get('current_data', []) if isinstance(payload, dict) else []
    # Size in bytes of the core sheet payload stored logically by frontend.
    packed = json.dumps({'schema_definition': schema, 'current_data': rows}, default=str)
    return len(packed.encode('utf-8'))


def _is_table_full_error(exc):
    code = exc.args[0] if getattr(exc, 'args', None) else None
    text = str(exc).lower()
    return code == 1114 or 'is full' in text


def _prune_upload_payloads(keep_latest=6):
    """Release DB space by clearing large JSON payloads from older terminal uploads."""
    terminal_statuses = [DataCleanerRun.AnalysisStatus.COMPLETED, DataCleanerRun.AnalysisStatus.FAILED, DataCleanerRun.AnalysisStatus.SUCCESS]
    preserve_ids = list(
        DataCleanerRun.objects.order_by('-id').values_list('id', flat=True)[:keep_latest]
    )
    candidates = DataCleanerRunPayload.objects.filter(run__analysis_status__in=terminal_statuses).exclude(run_id__in=preserve_ids)
    try:
        # Preserve analysis_snapshot + processing_summary so history cards remain available.
        return candidates.update(raw_data=None, error_log=[])
    except OperationalError as prune_err:
        if not _is_table_full_error(prune_err):
            raise
        delete_ids = list(candidates.order_by('run_id').values_list('run_id', flat=True)[:20])
        if not delete_ids:
            return 0
        deleted_count, _ = DataCleanerRun.objects.filter(id__in=delete_ids).delete()
        return deleted_count


def _inject_sheet_metadata(analysis, upload):
    if not analysis or not isinstance(analysis, dict):
        return analysis

    analysis.setdefault('analysis_isolation', {})
    analysis['analysis_isolation'].setdefault('session_id', f'upload-{upload.id}')
    analysis['analysis_isolation']['sheet_id'] = upload.id
    analysis['analysis_isolation']['sheet_name'] = upload.uploaded_sheet_name
    return analysis


def _sync_task_records_safe(upload, analysis):
    if not upload or not analysis or not isinstance(analysis, dict):
        return
    try:
        sync_task_records_for_upload(upload, analysis)
    except Exception as exc:
        logger.exception('Task record sync failed for upload %s: %s', upload.id, exc)


def _empty_analysis_payload(upload=None, analysis_error=None):
    return {
        'upload_id': getattr(upload, 'id', None),
        'sheet_id': getattr(upload, 'id', None),
        'file_name': getattr(upload, 'uploaded_sheet_name', None),
        'sheet_name': getattr(upload, 'uploaded_sheet_name', None),
        'row_count': 0,
        'status': getattr(upload, 'analysis_status', None),
        'analysis': None,
        'analysis_available': False,
        'analysis_error': analysis_error,
        'processing_summary': {},
        'processed_rows': 0,
    }


class FileUploadView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file = request.FILES.get('file')
        logger.info('🚀 FileUploadView.post() called by user=%s, file=%s', request.user.id, file)
        if not file:
            logger.warning('Upload failed: No file provided.')
            return Response({'error': 'No file provided in the request.'}, status=400)

        if file.size > 50 * 1024 * 1024:
            logger.warning('Upload failed: File %s too large (%s bytes).', file.name, file.size)
            return Response({'error': 'File is too large. Maximum size is 50MB.'}, status=400)

        file_type = file.name.split('.')[-1].lower()
        valid_extensions = ('csv', 'xlsx', 'xls', 'json')
        if file_type not in valid_extensions:
            logger.warning("Upload failed: Invalid type extension='%s'", file_type)
            return Response(
                {
                    'status': 'error',
                    'message': f'Invalid file format. Unsupported extension .{file_type}',
                },
                status=400,
            )

        try:
            content = file.read()
            logger.info('📖 Rapid Ingestion: Reading %s (%s bytes)', file.name, len(content))

            columns, records = process_file_data(content, file_type)
            logger.info('✅ Processed file: %d columns, %d records', len(columns), len(records))

            import pandas as pd

            df = pd.DataFrame(records)
            analyzer = AIAgentAnalyzer(df)
            mapping = analyzer._detect_schema()

            try:
                upload = DataCleanerRun.objects.create(
                    uploaded_by=request.user,
                    uploaded_sheet_name=file.name,
                    file_type=file_type,
                    analysis_status=DataCleanerRun.AnalysisStatus.PENDING,
                )
                logger.info('💾 Created DataCleanerRun id=%s for user=%s', upload.id, request.user.id)
                DataCleanerRunPayload.objects.create(run=upload, raw_data=records)
                logger.info('✅ Created DataCleanerRunPayload for upload id=%s', upload.id)
            except OperationalError as create_err:
                if not _is_table_full_error(create_err):
                    raise
                reclaimed = _prune_upload_payloads(keep_latest=4)
                logger.warning('Upload table full; reclaimed=%s rows, retrying create.', reclaimed)
                upload = DataCleanerRun.objects.create(
                    uploaded_by=request.user,
                    uploaded_sheet_name=file.name,
                    file_type=file_type,
                    analysis_status=DataCleanerRun.AnalysisStatus.PENDING,
                )
                DataCleanerRunPayload.objects.create(run=upload, raw_data=records)

            for attempt in range(3):
                try:
                    DataCleanerRun.objects.filter(
                        analysis_status__in=[DataCleanerRun.AnalysisStatus.PENDING, DataCleanerRun.AnalysisStatus.MAPPED],
                        id__lt=upload.id,
                    ).exclude(id=upload.id).update(
                        analysis_status=DataCleanerRun.AnalysisStatus.FAILED,
                    )
                    DataCleanerRunPayload.objects.filter(
                        run__id__lt=upload.id,
                        run__analysis_status=DataCleanerRun.AnalysisStatus.FAILED,
                    ).update(error_log=['Superseded by a newer sheet upload.'])
                    break
                except OperationalError as lock_err:
                    if attempt == 2:
                        logger.warning('Upload supersede skipped due lock timeout for upload=%s: %s', upload.id, lock_err)
                    else:
                        time.sleep(0.15 * (attempt + 1))

            logger.info('✅ Upload complete: id=%s, returning response', upload.id)
            return Response(
                {
                    'upload_id': upload.id,
                    'file_name': file.name,
                    'columns_detected': columns,
                    'suggested_mapping': mapping,
                    'row_count': len(records),
                    'preview': records[:50],
                    'full_data': records,
                    'status': upload.analysis_status,
                }
            )
        except ValueError as ve:
            logger.warning('File validation failed: %s', ve)
            return Response({'status': 'error', 'message': str(ve)}, status=400)
        except Exception as exc:
            logger.exception('❌ Unexpected data ingestion failure for %s: %s', file.name, exc)
            return Response({'status': 'error', 'message': f'System Failure: {str(exc)}'}, status=400)


class UploadListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        limit_raw = request.query_params.get('limit')
        limit = None
        if limit_raw:
            try:
                limit = max(1, int(limit_raw))
            except (TypeError, ValueError):
                limit = None
        uploads = (
            _uploads_for_user_or_legacy(request.user)
            .select_related('uploaded_by', 'payload')
            .order_by('-id')
        )
        if limit:
            uploads = uploads[:limit]
        payload = []
        for upload in uploads:
            analysis = None
            payload_obj = getattr(upload, 'payload', None)
            if payload_obj and payload_obj.analysis_snapshot:
                snapshot = payload_obj.analysis_snapshot
                if isinstance(snapshot, dict):
                    analysis = {
                        'forecast_summary': snapshot.get('forecast_summary'),
                        'sales_summary': snapshot.get('sales_summary'),
                        'confidence_score': snapshot.get('confidence_score'),
                        'recommendations': snapshot.get('recommendations'),
                        'analysis_isolation': snapshot.get('analysis_isolation'),
                        'sheet_analysis': snapshot.get('sheet_analysis'),
                        'metadata': snapshot.get('metadata'),
                    }

            payload.append({
                'id': upload.id,
                'file_name': upload.uploaded_sheet_name,
                'file_type': upload.file_type,
                'analysis_status': upload.analysis_status,
                'completed_at': upload.completed_at,
                'uploaded_by_id': upload.uploaded_by_id,
                'uploaded_by__username': getattr(upload.uploaded_by, 'username', None),
                'analysis': analysis,
            })
        return Response(payload)


class DataCleanerRunListView(generics.ListAPIView):
    serializer_class = DataCleanerRunSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        limit_raw = self.request.query_params.get('limit')
        limit = None
        if limit_raw:
            try:
                limit = max(1, int(limit_raw))
            except (TypeError, ValueError):
                limit = None

        qs = (
            _uploads_for_user_or_legacy(self.request.user)
            .select_related('uploaded_by', 'payload')
            .order_by('-id')
        )
        if limit:
            qs = qs[:limit]
        return qs


class LatestAnalysisView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        analysis_error = None
        try:
            import pandas as pd

            latest_qs = DataCleanerRun.objects.only(
                'id',
                'uploaded_sheet_name',
                'analysis_status',
                'completed_at',
            )
            if request.user.is_superuser or request.user.is_staff:
                latest_upload = latest_qs.order_by('-id').first()
            else:
                latest_upload = latest_qs.filter(
                    Q(uploaded_by=request.user) | Q(uploaded_by__isnull=True)
                ).order_by('-id').first()

            if not latest_upload:
                return Response(_empty_analysis_payload())

            payload_obj = getattr(latest_upload, 'payload', None)
            if not payload_obj:
                return Response(_empty_analysis_payload(upload=latest_upload))

            if not payload_obj.raw_data and not payload_obj.analysis_snapshot:
                return Response(_empty_analysis_payload(upload=latest_upload))

            cache_key = f'latest_analysis:{latest_upload.id}:{payload_obj.processed_rows}:{latest_upload.analysis_status}'
            cached_payload = cache.get(cache_key)
            if cached_payload:
                return Response(cached_payload)

            analysis = payload_obj.analysis_snapshot or None
            if analysis is None and payload_obj.raw_data and latest_upload.analysis_status in {
                DataCleanerRun.AnalysisStatus.COMPLETED,
                DataCleanerRun.AnalysisStatus.SUCCESS,
            }:
                df = pd.DataFrame(payload_obj.raw_data)
                if df.empty:
                    return Response(_empty_analysis_payload(upload=latest_upload))

                try:
                    analyzer = AIAgentAnalyzer(df)
                    analysis = analyzer.run_analysis()
                    payload_obj.analysis_snapshot = analysis
                    payload_obj.save(update_fields=['analysis_snapshot'])
                except ValueError:
                    return Response(_empty_analysis_payload(upload=latest_upload, analysis_error='Analysis generation failed'))
                except Exception as exc:
                    logger.exception('Latest analysis generation failed for upload %s: %s', latest_upload.id, exc)
                    analysis = None
                    analysis_error = 'Analysis generation failed'

            if analysis and isinstance(analysis, dict):
                analysis = _inject_sheet_metadata(analysis, latest_upload)
                analysis = json.loads(json.dumps(analysis, default=str))
                _sync_task_records_safe(latest_upload, analysis)

            processing_summary = json.loads(json.dumps(payload_obj.processing_summary, default=str))
            preview_rows = payload_obj.raw_data[:200] if payload_obj.raw_data else []
            preview_rows = json.loads(json.dumps(preview_rows, default=str))
            preview_columns = list(preview_rows[0].keys()) if preview_rows else []
            payload = {
                'upload_id': latest_upload.id,
                'sheet_id': latest_upload.id,
                'file_name': latest_upload.uploaded_sheet_name,
                'sheet_name': latest_upload.uploaded_sheet_name,
                'row_count': len(payload_obj.raw_data or []),
                'status': latest_upload.analysis_status,
                'analysis': analysis,
                'analysis_available': bool(analysis),
                'analysis_error': analysis_error,
                'processing_summary': processing_summary,
                'processed_rows': payload_obj.processed_rows,
                'preview_rows': preview_rows,
                'preview_columns': preview_columns,
            }
            cache.set(cache_key, payload, timeout=5)
            return Response(payload)
        except Exception as exc:
            logger.exception('Latest analysis request failed: %s', exc)
            return Response({'error': 'Latest analysis failed', 'analysis_error': str(exc)}, status=500)


class UploadAnalysisView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, upload_id):
        analysis_error = None
        try:
            import pandas as pd

            upload = DataCleanerRun.objects.filter(id=upload_id).only(
                'id',
                'uploaded_sheet_name',
                'analysis_status',
                'completed_at',
                'uploaded_by_id',
            ).first()
            if not upload:
                return Response({'error': 'Upload not found'}, status=404)
            if not (request.user.is_superuser or request.user.is_staff) and upload.uploaded_by_id not in {request.user.id, None}:
                return Response({'error': 'Upload not found'}, status=404)
            payload_obj = getattr(upload, 'payload', None)
            if not payload_obj:
                return Response({'error': 'Data not available'}, status=404)

            if not payload_obj.raw_data and not payload_obj.analysis_snapshot:
                return Response({'error': 'Data not available'}, status=404)

            cache_key = f'upload_analysis:{upload.id}:{payload_obj.processed_rows}:{upload.analysis_status}'
            cached_payload = cache.get(cache_key)
            if cached_payload:
                return Response(cached_payload)

            analysis = payload_obj.analysis_snapshot or None
            if analysis is None and payload_obj.raw_data and upload.analysis_status in {
                DataCleanerRun.AnalysisStatus.COMPLETED,
                DataCleanerRun.AnalysisStatus.SUCCESS,
            }:
                df = pd.DataFrame(payload_obj.raw_data)
                if df.empty:
                    return Response({'error': 'Data not available'}, status=404)
                try:
                    analyzer = AIAgentAnalyzer(df)
                    analysis = analyzer.run_analysis()
                    payload_obj.analysis_snapshot = analysis
                    payload_obj.save(update_fields=['analysis_snapshot'])
                except ValueError:
                    return Response({'error': 'Data not available'}, status=404)
                except Exception as exc:
                    logger.exception('Upload analysis generation failed for upload %s: %s', upload.id, exc)
                    analysis = None
                    analysis_error = 'Analysis generation failed'

            if analysis and isinstance(analysis, dict):
                analysis = _inject_sheet_metadata(analysis, upload)
                analysis = json.loads(json.dumps(analysis, default=str))
                _sync_task_records_safe(upload, analysis)

            processing_summary = json.loads(json.dumps(payload_obj.processing_summary, default=str))
            preview_rows = payload_obj.raw_data[:200] if payload_obj.raw_data else []
            preview_rows = json.loads(json.dumps(preview_rows, default=str))
            preview_columns = list(preview_rows[0].keys()) if preview_rows else []
            payload = {
                'upload_id': upload.id,
                'sheet_id': upload.id,
                'file_name': upload.uploaded_sheet_name,
                'sheet_name': upload.uploaded_sheet_name,
                'row_count': len(payload_obj.raw_data or []),
                'status': upload.analysis_status,
                'analysis': analysis,
                'analysis_available': bool(analysis),
                'analysis_error': analysis_error,
                'processing_summary': processing_summary,
                'processed_rows': payload_obj.processed_rows,
                'preview_rows': preview_rows,
                'preview_columns': preview_columns,
            }
            cache.set(cache_key, payload, timeout=5)
            return Response(payload)
        except Exception as exc:
            logger.exception('Upload analysis request failed for upload %s: %s', upload_id, exc)
            return Response({'error': 'Upload analysis failed', 'analysis_error': str(exc)}, status=500)


class SheetListCreateView(generics.ListCreateAPIView):
    serializer_class = SheetSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Sheet.objects.filter(created_by=self.request.user).order_by('-updated_at')

    def perform_create(self, serializer):
        serializer.save(
            created_by=self.request.user,
            sheet_size=_compute_sheet_size_from_payload(self.request.data),
        )


class SheetDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = SheetSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Sheet.objects.filter(created_by=self.request.user)

    def perform_update(self, serializer):
        before = self.get_object()
        before_status = before.status
        instance = serializer.save(sheet_size=_compute_sheet_size_from_payload(self.request.data))

        if instance.status == Sheet.Status.DELETE:
            RecycleBinSheet.objects.update_or_create(
                sheet=instance,
                defaults={
                    'sheet_id_snapshot': instance.id,
                    'sheet_name': instance.name,
                    'action': RecycleBinSheet.Action.DELETE,
                    'action_by': self.request.user,
                    'restored_at': None,
                },
            )
        elif before_status == Sheet.Status.DELETE and instance.status in {Sheet.Status.DRAFT, Sheet.Status.RESTORE, Sheet.Status.PUBLISHED}:
            RecycleBinSheet.objects.update_or_create(
                sheet=instance,
                defaults={
                    'sheet_id_snapshot': instance.id,
                    'sheet_name': instance.name,
                    'action': RecycleBinSheet.Action.RESTORE,
                    'action_by': self.request.user,
                    'restored_at': timezone.now(),
                },
            )

    def perform_destroy(self, instance):
        # Permanent delete path: if sheet is already archived, remove it physically.
        if instance.status == Sheet.Status.DELETE:
            recycle_record = RecycleBinSheet.objects.filter(sheet=instance).first()
            if recycle_record:
                recycle_record.sheet_id_snapshot = instance.id
                recycle_record.sheet_name = instance.name
                recycle_record.sheet = None
                recycle_record.action = RecycleBinSheet.Action.DELETE
                recycle_record.action_by = self.request.user
                recycle_record.restored_at = None
                recycle_record.save(update_fields=['sheet_id_snapshot', 'sheet_name', 'sheet', 'action', 'action_by', 'restored_at'])
            else:
                RecycleBinSheet.objects.create(
                    sheet=None,
                    sheet_id_snapshot=instance.id,
                    sheet_name=instance.name,
                    action=RecycleBinSheet.Action.DELETE,
                    action_by=self.request.user,
                    restored_at=None,
                )
            instance.delete()
            return

        # Default delete path: soft-delete by moving to recycle bin.
        instance.status = Sheet.Status.DELETE
        instance.save(update_fields=['status', 'updated_at'])
        RecycleBinSheet.objects.update_or_create(
            sheet=instance,
            defaults={
                'sheet_id_snapshot': instance.id,
                'sheet_name': instance.name,
                'action': RecycleBinSheet.Action.DELETE,
                'action_by': self.request.user,
                'restored_at': None,
            },
        )


class RecycleBinListView(generics.ListAPIView):
    serializer_class = RecycleBinSheetSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return RecycleBinSheet.objects.filter(
            Q(sheet__created_by=self.request.user) |
            Q(sheet__isnull=True, action_by=self.request.user)
        ).order_by('-deleted_at')


class RecycleBinRestoreView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        record = RecycleBinSheet.objects.filter(pk=pk).filter(
            Q(sheet__created_by=request.user) |
            Q(sheet__isnull=True, action_by=request.user)
        ).first()
        if not record:
            return Response({'error': 'Recycle bin item not found'}, status=404)
        if not record.sheet:
            return Response({'error': 'Sheet no longer exists. Restore is not possible.'}, status=400)

        record.sheet.status = Sheet.Status.RESTORE
        record.sheet.save(update_fields=['status', 'updated_at'])
        if record.sheet_id:
            record.sheet_id_snapshot = record.sheet_id
        record.action = RecycleBinSheet.Action.RESTORE
        record.action_by = request.user
        record.restored_at = timezone.now()
        record.save(update_fields=['sheet_id_snapshot', 'action', 'action_by', 'restored_at'])
        return Response({'status': 'success', 'message': 'Sheet restored'})


class RecycleBinPermanentDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        record = RecycleBinSheet.objects.filter(pk=pk).filter(
            Q(sheet__created_by=request.user) |
            Q(sheet__isnull=True, action_by=request.user)
        ).select_related('sheet').first()
        if not record:
            # Fallback: allow hard-delete by sheet id and preserve recycle history.
            sheet = Sheet.objects.filter(
                pk=pk,
                created_by=request.user,
            ).first()
            if not sheet:
                return Response({'error': 'Recycle bin item not found'}, status=404)

            fallback_record = RecycleBinSheet.objects.filter(sheet=sheet).first()
            if fallback_record:
                fallback_record.sheet_id_snapshot = sheet.id
                fallback_record.sheet_name = sheet.name
                fallback_record.sheet = None
                fallback_record.action = RecycleBinSheet.Action.DELETE
                fallback_record.action_by = request.user
                fallback_record.restored_at = None
                fallback_record.save(update_fields=['sheet_id_snapshot', 'sheet_name', 'sheet', 'action', 'action_by', 'restored_at'])
            else:
                RecycleBinSheet.objects.create(
                    sheet=None,
                    sheet_id_snapshot=sheet.id,
                    sheet_name=sheet.name,
                    action=RecycleBinSheet.Action.DELETE,
                    action_by=request.user,
                    restored_at=None,
                )
            sheet.delete()
            return Response({'status': 'success', 'message': 'Sheet permanently deleted'}, status=200)

        sheet = record.sheet
        if not sheet:
            return Response({'status': 'success', 'message': 'Sheet permanently deleted'}, status=200)

        record.sheet_id_snapshot = sheet.id
        record.sheet_name = sheet.name
        record.sheet = None
        record.action = RecycleBinSheet.Action.DELETE
        record.action_by = request.user
        record.restored_at = None
        record.save(update_fields=['sheet_id_snapshot', 'sheet_name', 'sheet', 'action', 'action_by', 'restored_at'])
        sheet.delete()
        return Response({'status': 'success', 'message': 'Sheet permanently deleted'}, status=200)


class SheetAiGenerateView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        prompt = request.data.get('prompt')
        attached_file = request.FILES.get('file')

        if not prompt and not attached_file:
            return Response({'error': 'No architectural instructions or physical assets provided'}, status=400)

        if not genai or not types:
            return Response({'error': 'Google GenAI SDK is not available. Install google-genai package.'}, status=503)

        if not os.getenv('GEMINI_API_KEY'):
            return Response({'error': 'GEMINI_API_KEY is not configured.'}, status=503)

        client = genai.Client(api_key=os.getenv('GEMINI_API_KEY'))
        system_instructions = """
        You are a Data Architect and Multimodal Analyst.
        TASK: Generate a realistic, structured JSON dataset for a business spreadsheet.

        ALGORITHM:
        1. If a file (image/chart/doc) is provided, intelligently extract its headers, data types, and values.
        2. If only a prompt is provided, synthesize the data architecturally.
        3. RESPECT SCALE: Follow the specific row count requested in the User Request (e.g., 5, 50, 100 rows).
           If no count is specified, generate a professional sample of 25 rows.
        4. Deliver HIGH-ACCURACY, DEPENDABLE results.
        5. Return ONLY valid JSON with keys "columns" (list of objects) and "data" (list of objects).

        JSON SCHEMA:
        - "columns": [{"name": "Header", "type": "text|number|date|currency|dropdown", "options": []}]
        - "data": List of matching rows.
        """

        contents = [system_instructions]
        if prompt:
            contents.append(f'User Request: {prompt}')

        if attached_file:
            file_bytes = attached_file.read()
            mime_type = attached_file.content_type
            contents.append(types.Part.from_bytes(data=file_bytes, mime_type=mime_type))

        try:
            response = client.models.generate_content(
                model='gemini-2.0-flash',
                contents=contents,
                config=types.GenerateContentConfig(response_mime_type='application/json'),
            )

            res_text = response.text.strip()
            if res_text.startswith('```json'):
                res_text = res_text[7:-3].strip()

            generated_data = json.loads(res_text)
            return Response(
                {
                    'status': 'success',
                    'columns': generated_data.get('columns', []),
                    'data': generated_data.get('data', []),
                }
            )
        except Exception as exc:
            error_str = str(exc)
            if '429' in error_str or 'RESOURCE_EXHAUSTED' in error_str:
                return Response({'error': 'NEURAL_QUOTA_EXHAUSTED', 'retry_after': 60}, status=429)
            logger.error('AI Multimodal Synthesis Error: %s', error_str)
            return Response({'error': f'Architectural Failure: {error_str}'}, status=500)


class EventStreamRenderer(BaseRenderer):
    media_type = 'text/event-stream'
    format = 'txt'

    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data
class SimpleCountView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """Simple test to see if database has any uploads at all."""
        total = DataCleanerRun.objects.all().count()
        user_count = DataCleanerRun.objects.filter(uploaded_by=request.user).count()
        
        logger.info('SimpleCountView: total=%d, user=%d (id=%s)', total, user_count, request.user.id)
        
        # Also get a sample to see what's there
        sample = list(DataCleanerRun.objects.all()[:1].values('id', 'uploaded_sheet_name', 'uploaded_by__username', 'analysis_status'))
        
        return Response({
            'total_count': total,
            'your_count': user_count,
            'user_id': request.user.id,
            'sample': sample,
            'message': f'Database has {total} total uploads, you have {user_count}'
        })


class DebugUploadsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        """Debug endpoint to check what's in the database."""
        user = request.user
        
        # Get all uploads
        all_uploads = DataCleanerRun.objects.all().count()
        
        # Get user's uploads
        user_uploads = DataCleanerRun.objects.filter(uploaded_by=user).count()
        
        # Get uploads using helper
        helper_uploads = _uploads_for_user_or_legacy(user).count()
        
        # Get sample data
        samples = list(DataCleanerRun.objects.all()[:5].values('id', 'uploaded_sheet_name', 'uploaded_by_id', 'uploaded_by__username', 'analysis_status', 'completed_at'))
        
        return Response({
            'total_uploads_in_db': all_uploads,
            'user_id': user.id,
            'user_username': user.username,
            'is_staff': user.is_staff,
            'is_superuser': user.is_superuser,
            'user_uploads_count': user_uploads,
            'helper_filtered_count': helper_uploads,
            'sample_uploads': samples,
        })


class ProcessStreamView(APIView):
    """
    Server-Sent Events (SSE) endpoint for row-by-row AI data processing.
    """
    permission_classes = [AllowAny]
    renderer_classes = [EventStreamRenderer] # Avoids 406 Not Acceptable

    def options(self, request, *args, **kwargs):
        response = StreamingHttpResponse('')
        origin = request.headers.get('Origin')
        if origin:
            response['Access-Control-Allow-Origin'] = origin
            response['Vary'] = 'Origin'
        response['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        return response

    def get(self, request, upload_id):
        upload_obj = None
        # 0. Handle Token in Query Param (for EventSource compatibility)
        token = request.query_params.get('token')
        if token and not request.user.is_authenticated:
            from rest_framework_simplejwt.tokens import AccessToken
            try:
                access_token = AccessToken(token)
                from django.contrib.auth.models import User
                user_id = access_token.get('user_id')
                user = User.objects.get(id=user_id)
                request.user = user
                logger.info(f"Authenticated via query token for User: {user.username}")
            except Exception as te:
                logger.error(f"SSE Auth Failure: {te}")
                return StreamingHttpResponse("Unauthorized", status=401)

        try:
            # 1. Fetch file record
            if not request.user.is_authenticated:
                 return StreamingHttpResponse("Unauthorized", status=401)
            
            upload_obj = DataCleanerRun.objects.filter(
                id=upload_id,
                uploaded_by=request.user,
            ).first()
            if not upload_obj:
                logger.error(f"ProcessStreamView: File {upload_id} not accessible for user {request.user.id}.")
                return StreamingHttpResponse("File not found.", status=404)

            if upload_obj.analysis_status == DataCleanerRun.AnalysisStatus.PROCESSING:
                logger.warning(
                    "ProcessStreamView: Upload %s is already processing; rejecting concurrent stream.",
                    upload_obj.pk,
                )
                return StreamingHttpResponse(
                    "This upload is already being processed. Please wait for completion.",
                    status=409
                )

            try:
                latest_obj = DataCleanerRun.objects.only('id').filter(uploaded_by=request.user).order_by('-id').first()
                latest_upload_id = latest_obj.id if latest_obj else None
            except DataCleanerRun.DoesNotExist:
                latest_upload_id = None
            if latest_upload_id and int(upload_id) != int(latest_upload_id):
                logger.warning(
                    f"ProcessStreamView: Rejected stale upload {upload_id}; latest upload is {latest_upload_id}."
                )
                return StreamingHttpResponse(
                    "This upload has been superseded by a newer sheet. Please process the latest upload.",
                    status=409
                )
            
            # 2. Extract data (convert raw_data JSON back to DataFrame)
            payload_obj = getattr(upload_obj, 'payload', None)
            if not payload_obj or not payload_obj.raw_data:
                return StreamingHttpResponse("No data found to process.", status=400)

            is_reanalysis = upload_obj.analysis_status in {
                DataCleanerRun.AnalysisStatus.SUCCESS,
                DataCleanerRun.AnalysisStatus.FAILED,
                DataCleanerRun.AnalysisStatus.REANALYSIS,
            }
            if is_reanalysis:
                upload_obj.analysis_status = DataCleanerRun.AnalysisStatus.REANALYSIS
                upload_obj.save(update_fields=['analysis_status'])
            
            df = pd.DataFrame(payload_obj.raw_data)
            
            # 3. Mark as processing with retry to survive temporary lock contention.
            marked_processing = False
            for attempt in range(3):
                try:
                    DataCleanerRun.objects.filter(pk=upload_obj.pk).update(
                        analysis_status=DataCleanerRun.AnalysisStatus.REANALYSIS if is_reanalysis else DataCleanerRun.AnalysisStatus.PROCESSING,
                    )
                    marked_processing = True
                    break
                except OperationalError as lock_err:
                    if attempt == 2:
                        logger.warning(
                            "Could not mark upload %s as PROCESSING due lock timeout: %s",
                            upload_obj.pk,
                            lock_err,
                        )
                    else:
                        time.sleep(0.15 * (attempt + 1))

            if not marked_processing:
                logger.info("Proceeding with stream for upload %s without immediate PROCESSING mark.", upload_obj.pk)
            upload_obj.analysis_status = DataCleanerRun.AnalysisStatus.REANALYSIS if is_reanalysis else DataCleanerRun.AnalysisStatus.PROCESSING
            
            # 4. Initialize DataProcessingService
            service = DataProcessingService(upload_obj, df)
            
            # 5. Return Streaming Response
            response = StreamingHttpResponse(
                service.run_generator(),
                content_type='text/event-stream'
            )
            response['Cache-Control'] = 'no-cache'
            response['X-Accel-Buffering'] = 'no' # Disable buffering for Nginx
            origin = request.headers.get('Origin')
            if origin:
                response['Access-Control-Allow-Origin'] = origin
                response['Vary'] = 'Origin'
            return response

        except Exception as e:
            logger.exception(f"Critical error in ProcessStreamView: {e}")
            if upload_obj is not None:
                try:
                    DataCleanerRun.objects.filter(pk=upload_obj.pk).update(
                        analysis_status=DataCleanerRun.AnalysisStatus.FAILED,
                    )
                    if payload_obj:
                        payload_obj.error_log = [str(e)]
                        payload_obj.save(update_fields=['error_log'])
                except Exception:
                    logger.exception('Failed to mark upload %s as FAILED after stream error.', upload_obj.pk)
            return StreamingHttpResponse(
                json.dumps({"error": str(e), "status": "failed"}), 
                status=500, 
                content_type='application/json'
            )
