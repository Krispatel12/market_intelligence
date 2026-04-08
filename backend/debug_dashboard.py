#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from inventory.models import Product, InventoryTransaction, ForecastResult, StockRecord
from accounts.models import Organization, Membership, User
from django.db.models import Sum
from django.contrib.auth import get_user_model

User = get_user_model()

print("\n🔍 DEBUGGING DASHBOARD VIEW LOGIC\n")

# Simulate request.user = admin
request_user = User.objects.get(username='admin')
print(f"Request User: {request_user.username}")

# Check memberships
org_memberships = request_user.memberships.all()
print(f"User Memberships: {org_memberships.count()}")
for m in org_memberships:
    print(f"  ├─ {m.organization.name} (ID: {m.organization_id})")

# Get first org (should be Hotel Pro Star from our login)
org_id = org_memberships.first().organization_id if org_memberships.exists() else None
print(f"\nUsing org_id: {org_id}")

if org_id:
    # Test each filter
    print(f"\nFiltering by organization_id={org_id}:")
    
    products = Product.objects.filter(organization_id=org_id)
    print(f"  ├─ Products: {products.count()}")
    
    stock_records = StockRecord.objects.filter(product__organization_id=org_id)
    print(f"  ├─ Stock Records: {stock_records.count()}")
    
    transactions = InventoryTransaction.objects.filter(product__organization_id=org_id)
    print(f"  ├─ Transactions: {transactions.count()}")
    print(f"  │  ├─ PURCHASE: {transactions.filter(transaction_type='PURCHASE').count()}")
    print(f"  │  ├─ SALE: {transactions.filter(transaction_type='SALE').count()}")
    print(f"  │  └─ RETURN: {transactions.filter(transaction_type='RETURN').count()}")
    
    revenue = transactions.filter(transaction_type='SALE').aggregate(total=Sum('amount'))['total'] or 0
    print(f"  └─ Revenue: ${revenue}")
    
    # Check forecast
    forecasts = ForecastResult.objects.filter(product__organization_id=org_id)
    print(f"\n  └─ Forecasts: {forecasts.count()}")

print("\n✅ Debug Complete\n")
