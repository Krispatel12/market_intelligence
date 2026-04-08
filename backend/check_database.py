#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from inventory.models import Product, InventoryTransaction, ForecastResult
from accounts.models import Organization, Membership
from django.db.models import Count, Sum

print("\n📊 DATABASE VERIFICATION\n")

# Check organizations
orgs = Organization.objects.all()
print(f"Organizations: {len(orgs)}")
for org in orgs:
    member_count = org.members.count()
    print(f"  ├─ {org.name} (ID: {org.id}) | Members: {member_count}")

# Check memberships
memberships = Membership.objects.all()
print(f"\nMemberships: {len(memberships)}")
for m in memberships[:5]:
    print(f"  ├─ {m.user.username} → {m.organization.name}")

# Check products
products = Product.objects.all()
print(f"\nProducts: {len(products)}")
for p in products[:5]:
    tx_count = InventoryTransaction.objects.filter(product=p).count()
    opening = p.opening_stock
    print(f"  ├─ {p.sku} (Opening: {opening}) | TXs: {tx_count}")

# Check transactions
tx_count = InventoryTransaction.objects.count()
print(f"\nTotal Transactions: {tx_count}")

# By type
from django.db.models import Count
tx_stats = InventoryTransaction.objects.values('transaction_type').annotate(count=Count('id'))
for stat in tx_stats:
    print(f"  ├─ {stat['transaction_type']}: {stat['count']}")

# Check forecasts
forecast_count = ForecastResult.objects.count()
print(f"\nTotal Forecasts: {forecast_count}")

# Check if we can calculate stock
if products:
    print(f"\nStock Calculation Check:")
    p = products[0]
    purchases = InventoryTransaction.objects.filter(product=p, transaction_type='PURCHASE').aggregate(Sum('quantity'))['quantity__sum'] or 0
    sales = InventoryTransaction.objects.filter(product=p, transaction_type='SALE').aggregate(Sum('quantity'))['quantity__sum'] or 0
    returns = InventoryTransaction.objects.filter(product=p, transaction_type='RETURN').aggregate(Sum('quantity'))['quantity__sum'] or 0
    
    print(f"  Product: {p.sku}")
    print(f"  ├─ Opening: {p.opening_stock}")
    print(f"  ├─ Purchases: {purchases}")
    print(f"  ├─ Sales: {sales}")
    print(f"  ├─ Returns: {returns}")
    closing = max(0, p.opening_stock + purchases - sales + returns)
    print(f"  └─ Closing Stock: {closing}")

print("\n✅ Check Complete\n")
