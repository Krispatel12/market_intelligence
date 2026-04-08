from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db.models import Q
from datetime import datetime

from .models import DataCleanerRun


def _to_num(value, fallback=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return float(fallback)


def _normalize_text(value):
    return str(value or '').strip()


def _normalize_key(value):
    return _normalize_text(value).lower().replace('_', '').replace('-', '').replace(' ', '')


def _to_datetime(value):
    raw = _normalize_text(value)
    if not raw:
        return None
    for fmt in ('%Y-%m-%d', '%Y-%m-%d %H:%M:%S', '%d-%m-%Y', '%d/%m/%Y', '%Y/%m/%d', '%Y-%m-%dT%H:%M:%S'):
        try:
            return datetime.strptime(raw[:19], fmt)
        except ValueError:
            continue
    return None


def _pick_first(row, aliases):
    if not isinstance(row, dict):
        return None
    normalized = {_normalize_key(k): v for k, v in row.items()}
    for alias in aliases:
        hit = normalized.get(_normalize_key(alias))
        if hit is not None and _normalize_text(hit) != '':
            return hit
    return None


def _same_product(left, right):
    l = _normalize_key(left)
    r = _normalize_key(right)
    if not l or not r:
        return False
    if l == r:
        return True
    if l in r or r in l:
        return True
    l_tokens = [t for t in _normalize_text(left).lower().replace('_', ' ').replace('-', ' ').split() if len(t) >= 3]
    r_tokens = set([t for t in _normalize_text(right).lower().replace('_', ' ').replace('-', ' ').split() if len(t) >= 3])
    return any(t in r_tokens for t in l_tokens)


def _derive_buyers_from_analysis_products(products, product_name, product_sku):
    candidates = [_normalize_text(product_name), _normalize_text(product_sku)]
    out = []
    for product in products or []:
        row_keys = [
            _normalize_text(product.get('name')),
            _normalize_text(product.get('sku')),
            _normalize_text(product.get('product')),
            _normalize_text(product.get('product_name')),
        ]
        if not any(_same_product(c, r) for c in candidates if c for r in row_keys if r):
            continue

        top_customers = product.get('top_customers') if isinstance(product, dict) else None
        if not isinstance(top_customers, list):
            continue

        for i, cust in enumerate(top_customers):
            if not isinstance(cust, dict):
                continue
            name = _normalize_text(cust.get('name') or cust.get('company') or cust.get('base_customer_id') or cust.get('customer_id'))
            if not name:
                continue
            out.append({
                'customer_id': _normalize_text(cust.get('base_customer_id') or cust.get('customer_id') or f'CUST-{i + 1}'),
                'name': name,
                'company': _normalize_text(cust.get('company') or name),
                'total_purchased': round(_to_num(cust.get('total_purchased', cust.get('total_purchase', 0.0))), 2),
                'last_order': _normalize_text(cust.get('last_order') or cust.get('last_order_date')) or None,
                'next_expected': _normalize_text(cust.get('next_expected')) or None,
                'risk_level': _normalize_text(cust.get('risk_level')) or 'Low',
                'trend_tag': _normalize_text(cust.get('trend_tag')) or 'Stable',
            })

    dedup = {}
    for row in out:
        key = _normalize_key(row.get('customer_id') or row.get('name'))
        if not key:
            continue
        prev = dedup.get(key)
        if not prev or row['total_purchased'] > prev['total_purchased']:
            dedup[key] = row
    return sorted(dedup.values(), key=lambda x: x.get('total_purchased', 0), reverse=True)[:12]


def _extract_buyers_from_raw_rows(rows, product_name, product_sku):
    if not isinstance(rows, list) or not rows:
        return []

    product_aliases = ['product', 'product_name', 'item', 'item_name', 'sku', 'code', 'product_code']
    customer_name_aliases = ['party_name', 'customer_name', 'customer', 'client_name', 'buyer_name', 'name']
    customer_id_aliases = ['customer_id', 'party_id', 'party_code', 'customer_code', 'account_id']
    qty_aliases = ['quantity', 'qty', 'units', 'amount', 'sale_qty', 'sold_qty', 'total']
    date_aliases = ['date', 'order_date', 'sales_date', 'transaction_date', 'month']

    candidates = [_normalize_text(product_name), _normalize_text(product_sku)]
    buyers = {}

    for row in rows:
        if not isinstance(row, dict):
            continue
        row_product = _pick_first(row, product_aliases)
        if not row_product:
            continue
        if not any(_same_product(c, row_product) for c in candidates if c):
            continue

        name = _normalize_text(_pick_first(row, customer_name_aliases))
        cid = _normalize_text(_pick_first(row, customer_id_aliases))
        if not name and not cid:
            continue
        qty = _to_num(_pick_first(row, qty_aliases), 0.0)
        dt = _to_datetime(_pick_first(row, date_aliases))

        key = _normalize_key(cid or name)
        if not key:
            continue
        if key not in buyers:
            buyers[key] = {
                'customer_id': cid or name,
                'name': name or cid,
                'company': name or cid,
                'total_purchased': 0.0,
                'last_order_dt': None,
            }

        buyers[key]['total_purchased'] += qty
        if dt and (buyers[key]['last_order_dt'] is None or dt > buyers[key]['last_order_dt']):
            buyers[key]['last_order_dt'] = dt

    out = []
    for _, v in buyers.items():
        out.append({
            'customer_id': v['customer_id'],
            'name': v['name'],
            'company': v['company'],
            'total_purchased': round(v['total_purchased'], 2),
            'last_order': v['last_order_dt'].strftime('%Y-%m-%d') if v['last_order_dt'] else None,
            'next_expected': None,
            'risk_level': 'Low',
            'trend_tag': 'Derived From Raw Data',
        })

    return sorted(out, key=lambda x: x.get('total_purchased', 0), reverse=True)[:12]


def _normalize_product_rows(rows):
    out = []
    for row in rows or []:
        status = str(row.get('status') or row.get('intensity_level') or 'STABLE').upper()
        prev_qty = _to_num(row.get('previous_month', row.get('prev_qty', 0.0)), 0.0)
        curr_qty = _to_num(row.get('current_month', row.get('current_qty', 0.0)), 0.0)
        change = ((curr_qty - prev_qty) / prev_qty * 100.0) if prev_qty > 0 else (100.0 if curr_qty > 0 else 0.0)

        trend = str(row.get('trend') or '').lower()
        if trend not in {'up', 'down', 'flat'}:
            if status == 'NOT_PURCHASED' or curr_qty < prev_qty:
                trend = 'down'
            elif curr_qty > prev_qty:
                trend = 'up'
            else:
                trend = 'flat'

        out.append(
            {
                'product_name': row.get('product_name') or row.get('name') or row.get('product') or 'Product',
                'status': status,
                'previous_month': round(prev_qty, 2),
                'current_month': round(curr_qty, 2),
                'change': round(change, 1),
                'trend': trend,
            }
        )
    return out


def _derive_rows_from_products(products, target_id, target_name):
    rows = []
    for product in products or []:
        top_customers = product.get('top_customers') if isinstance(product, dict) else None
        if not isinstance(top_customers, list):
            continue

        matched = None
        for c in top_customers:
            cid = str(c.get('customer_id') or '').strip().upper()
            cname = str(c.get('name') or c.get('company') or '').strip().upper()
            if (target_id and cid == target_id) or (target_name and (cname == target_name or cid == target_name)):
                matched = c
                break

        if not matched:
            continue

        trend_tag = str(matched.get('trend_tag') or '').upper()
        risk_tag = str(matched.get('risk_level') or '').upper()
        status = 'STABLE'
        if 'DROP' in trend_tag or 'HIGH' in risk_tag:
            status = 'MAJOR_DROP'
        elif 'MIXED' in trend_tag or 'MEDIUM' in risk_tag:
            status = 'MINOR_DROP'
        elif 'UP' in trend_tag:
            status = 'GROWING'

        curr_qty = _to_num(matched.get('total_purchased', matched.get('total_purchase', 0.0)), 0.0)
        rows.append(
            {
                'product_name': product.get('name') or product.get('product') or product.get('sku') or 'Product',
                'status': status,
                'previous_month': 0.0,
                'current_month': round(curr_qty, 2),
                'change': 100.0 if curr_qty > 0 else 0.0,
                'trend': 'up' if status == 'GROWING' else ('down' if status in {'MAJOR_DROP', 'MINOR_DROP', 'NOT_PURCHASED'} else 'flat'),
            }
        )

    return rows


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_customer_purchase_analysis(request, *args, **kwargs):
    customer_id = request.GET.get('customer_id')
    customer_name = request.GET.get('customer_name')

    if not customer_id and not customer_name:
        return Response({'error': 'Provide customer_id or customer_name'}, status=400)

    target_id = str(customer_id or '').strip().upper()
    target_name = str(customer_name or '').strip().upper()

    latest_upload = (
        DataCleanerRun.objects.filter(uploaded_by=request.user)
        .select_related('payload')
        .order_by('-id')
        .first()
    )
    if not latest_upload or not getattr(latest_upload, 'payload', None):
        return Response(
            {
                'customer_name': customer_name,
                'products': [],
                'total_products': 0,
                'source': 'analysis_snapshot',
                'analysis_available': False,
            }
        )

    analysis = latest_upload.payload.analysis_snapshot or {}
    customers = analysis.get('customers') if isinstance(analysis, dict) else None
    products = analysis.get('products') if isinstance(analysis, dict) else None

    if not isinstance(customers, list):
        customers = []
    if not isinstance(products, list):
        products = []

    matched_customer = None
    for c in customers:
        cid = str(c.get('customer_id') or '').strip().upper()
        cname = str(c.get('customer_name') or c.get('name') or c.get('company') or '').strip().upper()
        if (target_id and cid == target_id) or (target_name and (cname == target_name or cid == target_name)):
            matched_customer = c
            break

    rows = []
    if matched_customer:
        rows = _normalize_product_rows(matched_customer.get('product_breakdown') or [])

    if not rows:
        rows = _derive_rows_from_products(products, target_id, target_name)

    if not rows:
        available_ids = [
            str(c.get('customer_id') or c.get('name') or '').strip()
            for c in customers[:20]
            if isinstance(c, dict)
        ]
        return Response(
            {
                'customer_name': (matched_customer or {}).get('name') if isinstance(matched_customer, dict) else customer_name,
                'products': [],
                'total_products': 0,
                'source': 'analysis_snapshot',
                'analysis_available': bool(customers or products),
                'debug': {'available_ids': [x for x in available_ids if x]},
            }
        )

    return Response(
        {
            'customer_name': (matched_customer or {}).get('name') if isinstance(matched_customer, dict) else customer_name,
            'products': rows,
            'total_products': len(rows),
            'source': 'analysis_snapshot',
        }
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_product_buyer_analysis(request, *args, **kwargs):
    product_name = request.GET.get('product_name')
    product_sku = request.GET.get('product_sku')

    if not product_name and not product_sku:
        return Response({'error': 'Provide product_name or product_sku'}, status=400)

    latest_upload = (
        DataCleanerRun.objects.filter(Q(uploaded_by=request.user) | Q(uploaded_by__isnull=True))
        .select_related('payload')
        .order_by('-id')
        .first()
    )
    if not latest_upload or not getattr(latest_upload, 'payload', None):
        return Response({'buyers': [], 'total_buyers': 0, 'source': 'none'})

    payload = latest_upload.payload
    analysis = payload.analysis_snapshot or {}
    products = analysis.get('products') if isinstance(analysis, dict) else []
    if not isinstance(products, list):
        products = []

    raw_rows = payload.raw_data if isinstance(payload.raw_data, list) else []

    buyers = _extract_buyers_from_raw_rows(raw_rows, product_name, product_sku)
    source = 'raw_data'
    if not buyers:
        buyers = _derive_buyers_from_analysis_products(products, product_name, product_sku)
        source = 'analysis_products'

    return Response(
        {
            'buyers': buyers,
            'total_buyers': len(buyers),
            'source': source,
            'product_name': product_name,
            'product_sku': product_sku,
        }
    )
