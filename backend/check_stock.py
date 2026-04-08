#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from inventory.models import Product, InventoryTransaction
from django.db.models import Sum

print("\n📦 CHECKING STOCK CALCULATIONS\n")

products = Product.objects.filter(organization_id=2)  # Hotel Pro Star

for product in products:
    purchases = InventoryTransaction.objects.filter(
        product=product, transaction_type='PURCHASE'
    ).aggregate(total=Sum('quantity'))['total'] or 0
    
    sales = InventoryTransaction.objects.filter(
        product=product, transaction_type='SALE'
    ).aggregate(total=Sum('quantity'))['total'] or 0
    
    returns = InventoryTransaction.objects.filter(
        product=product, transaction_type='RETURN'
    ).aggregate(total=Sum('quantity'))['total'] or 0
    
    adjustments = InventoryTransaction.objects.filter(
        product=product, transaction_type='ADJUSTMENT'
    ).aggregate(total=Sum('quantity'))['total'] or 0
    
    opening = product.opening_stock
    closing = max(0, opening + purchases - sales + returns + adjustments)
    
    print(f"\n{product.sku}:")
    print(f"  Opening Stock:  {opening:,}")
    print(f"  Purchases:      +{purchases:,}")
    print(f"  Sales:          -{sales:,}")
    print(f"  Returns:        +{returns:,}")
    print(f"  Adjustments:    {adjustments:+,}")
    print(f"  ─" * 30)
    print(f"  Closing Stock:  {closing:,}")
    print(f"  Using Property: {product.current_closing_stock:,}")

print("\n✅ Check Complete\n")
