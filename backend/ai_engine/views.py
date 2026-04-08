import logging
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from django.utils import timezone
from ingestion.models import DataCleanerRun, DataCleanerRunPayload
import json
from django.core.cache import cache
from .services import DecisionEngine
from .forecasting import ForecastEngine
from inventory.models import Recommendation
from inventory.stock_alerts import StockAlertService
from ingestion.excel_processor import ExcelProcessor
from .coo_core import COOCore

logger = logging.getLogger(__name__)

class DecisionsView(APIView):
    """GET /api/ai/decisions/ — run decision engine and return recommendations."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if cache.get("global_sync_in_progress"):
            return Response({
                'count': 0,
                'decisions': [],
                'status': 'processing',
                'message': 'Inventory sync is in progress. Decisions will be available shortly.'
            }, status=202)

        decisions = DecisionEngine.run_global()
        return Response({'count': len(decisions), 'decisions': decisions})

class ForecastView(APIView):
    """GET /api/ai/forecast/?weeks=8 — return weekly forecasts for all org SKUs."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        weeks = int(request.query_params.get('weeks', 8))
        forecasts = ForecastEngine.forecast_global(weeks)
        return Response({'count': len(forecasts), 'forecasts': forecasts})

class InventoryRisksView(APIView):
    """GET /api/ai/inventory-risks/ — return all products with risk classification."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        alerts = StockAlertService.refresh_alerts()
        rank = {
            'OUT_OF_STOCK': 0,
            'LOW_STOCK': 1,
            'DEADSTOCK': 2,
            'OVERSTOCK': 3,
            'HEALTHY': 4,
        }
        risks = [
            {
                'sku': alert.sku,
                'product_name': alert.name,
                'quantity_on_hand': alert.on_hand,
                'reorder_point': alert.reorder,
                'max_stock': alert.max,
                'risk_level': alert.risk,
            }
            for alert in alerts
        ]
        risks.sort(key=lambda r: rank.get(r['risk_level'], 99))
        return Response({'count': len(risks), 'risks': risks})

class COOAnalysisView(APIView):
    """
    MASTER API: Transforms raw file uploads into 11-phase AI Insights.
    Endpoint: POST /api/v1/coo/analyze/
    """
    parser_classes = (MultiPartParser, FormParser)
    # permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            # 1. Ingestion Phase 1-3: Multi-Sheet Classification
            processor = ExcelProcessor(file_obj)
            processor.load_and_classify()
            bundle = processor.get_bundle()
            
            # 2. AI Engine Phase 4-11: Relational Intelligence
            core = COOCore(bundle)
            final_output = core.process()
            
            # Add bundle metadata
            transaction_count = len(bundle["sheets"]["TRANSACTION"])
            product_master_count = len(bundle["sheets"]["PRODUCT_MASTER"])
            customer_count = len(bundle["sheets"]["CUSTOMER"])
            ignored_count = len(bundle["sheets"].get("IGNORE", []))
            final_output["metadata"] = {
                "confidence_score": bundle["confidence_score"],
                "total_sheets_loaded": bundle.get("total_sheets_loaded", transaction_count + product_master_count + customer_count + ignored_count),
                "sheets_detected": transaction_count + product_master_count + customer_count,
                "sheet_breakdown": {
                    "transaction": transaction_count,
                    "product_master": product_master_count,
                    "customer": customer_count,
                    "ignored": ignored_count,
                },
                "ingestion_report": bundle["report"],
                "ingestion_warnings": bundle.get("warnings", []),
                "sheet_diagnostics": bundle.get("sheet_diagnostics", []),
                "sheet_previews": bundle.get("sheet_previews", []),
                "sheet_analysis_summary": final_output.get("sheet_analysis", []),
            }

            # Persist a history record so Past Results can show all analyzed sheets.
            try:
                safe_output = json.loads(json.dumps(final_output, default=str))
                safe_output.setdefault("analysis_isolation", {})

                file_name = getattr(file_obj, "name", "upload")
                ext = str(file_name).split(".")[-1].lower() if "." in str(file_name) else "xlsx"
                upload = DataCleanerRun.objects.create(
                    uploaded_by=request.user if getattr(request, "user", None) and request.user.is_authenticated else None,
                    uploaded_sheet_name=file_name,
                    file_type=ext,
                    analysis_status=DataCleanerRun.AnalysisStatus.COMPLETED,
                    completed_at=timezone.now(),
                )

                safe_output["analysis_isolation"].setdefault("session_id", f"upload-{upload.id}")
                safe_output["analysis_isolation"]["sheet_id"] = upload.id
                safe_output["analysis_isolation"]["sheet_name"] = upload.uploaded_sheet_name

                DataCleanerRunPayload.objects.create(
                    run=upload,
                    raw_data=None,
                    analysis_snapshot=safe_output,
                    processing_summary={
                        "analysis_mode": "coo_pipeline",
                        "completed_at": timezone.now().isoformat(),
                        "total_sheets_loaded": safe_output.get("metadata", {}).get("total_sheets_loaded", 0),
                    },
                    processed_rows=int(safe_output.get("inventory_summary", {}).get("total_products", 0) or 0),
                    last_processed_at=timezone.now(),
                )
                final_output = safe_output
            except Exception as exc:
                logger.exception("COO history persist failed: %s", exc)

            return Response(final_output, status=status.HTTP_200_OK)

        except Exception as e:
            logger.exception(f"COO Pipeline Failure: {str(e)}")
            return Response({
                "error": "Pipeline failure",
                "details": str(e)
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

class CommitAnalysisView(APIView):
    """
    Saves AI Analytics results into the database:
    1. Updates Product metadata (Category, Price)
    2. Creates/Updates StockAlerts
    3. Generates Recommendations
    """
    def post(self, request, *args, **kwargs):
        products = request.data.get('products', [])
        if not products:
            return Response({"error": "No product data to commit"}, status=status.HTTP_400_BAD_REQUEST)
        
        from inventory.models import Product, StockAlert, Recommendation
        from django.utils import timezone
        
        committed_count = 0
        for item in products:
            sku = item.get('product', 'UNKNOWN')
            if sku == 'UNKNOWN': continue
            
            # 1. Update/Create Product
            product, created = Product.objects.update_or_create(
                sku=sku,
                defaults={
                    'name': sku,
                    'category': item.get('category', 'General'),
                    'price': item.get('current_price', 0) or item.get('price', 0)
                }
            )
            
            # 2. Update/Create StockAlert
            StockAlert.objects.update_or_create(
                sku=sku,
                defaults={
                    'product': product,
                    'name': sku,
                    'on_hand': item.get('current_stock', 0),
                    'risk': item.get('risk_level', 'HEALTHY'),
                    'days_to_stock': item.get('days_to_stockout', 999),
                    'category': item.get('category', 'General')
                }
            )
            
            # 3. Create Recommendation (if high risk)
            if item.get('risk_level') in ['CRITICAL', 'HIGH']:
                Recommendation.objects.create(
                    product=product,
                    title=f"Replenish {sku}",
                    action='BUY' if item.get('risk_level') == 'CRITICAL' else 'PRODUCE',
                    quantity=int(item.get('velocity', 0) * 30),
                    explanation=item.get('why', ''),
                    action_details=item.get('what', ''),
                    confidence_score=0.9
                )
            
            committed_count += 1
            
        return Response({
            "message": f"Successfully committed {committed_count} product intelligence profiles to the Database.",
            "timestamp": timezone.now()
        }, status=status.HTTP_201_CREATED)