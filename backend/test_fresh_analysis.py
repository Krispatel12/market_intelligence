#!/usr/bin/env python
import os
import django
import sys
import time

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from ai_engine.services import DecisionEngine
from accounts.models import Organization
from inventory.models import InventoryTransaction, Product, Recommendation
from django.db.models import Sum

print("\n" + "="*60)
print("🔄 TESTING FRESH ANALYSIS - AI RECOMMENDATIONS UPDATE")
print("="*60 + "\n")

org = Organization.objects.get(name='Hotel Pro Star')
product = Product.objects.filter(organization=org).first()

print(f"Organization: {org.name}")
print(f"Test Product: {product.sku} - {product.name}\n")

# ============ FIRST ANALYSIS ============
print("📊 FIRST ANALYSIS (Initial State)")
print("-" * 60)

current_stock_1 = product.current_closing_stock
sales_1 = InventoryTransaction.objects.filter(product=product, transaction_type='SALE').aggregate(Sum('quantity'))['quantity__sum'] or 0

print(f"Current Stock: {current_stock_1} units")
print(f"Total Sales: {sales_1} units")

rec_before = Recommendation.objects.filter(organization=org, is_executed=False).count()
print(f"Old Recommendations in DB (before): {rec_before}")

decisions_1 = DecisionEngine.run_for_organization(org)
print(f"Fresh Recommendations Generated: {len(decisions_1)}")

for i, d in enumerate(decisions_1[:3], 1):
    print(f"\n  {i}. {d['title']}")
    print(f"     Action: {d['action']} | Confidence: {d['confidence_score']}%")
    print(f"     Details: {d['action_details'][:80]}...")

time.sleep(1)

# ============ SIMULATE NEW TRANSACTION ============
print("\n" + "="*60)
print("➕ SIMULATING NEW INVENTORY TRANSACTION")
print("="*60 + "\n")

# Add new purchase to change stock levels
from datetime import datetime
from django.utils import timezone
from decimal import Decimal

new_purchase = InventoryTransaction.objects.create(
    product=product,
    transaction_type='PURCHASE',
    quantity=500,
    unit_price=Decimal(str(product.price)) * Decimal('0.6'),
    amount=Decimal('500') * Decimal(str(product.price)) * Decimal('0.6'),
    reference_id=f"PO-TEST-{int(time.time())}",
    reason="Test purchase to trigger new analysis",
    recorded_by="System",
    transaction_date=timezone.now()
)

print(f"✓ Created new PURCHASE transaction: 500 units")

new_stock = product.current_closing_stock
print(f"New Stock Level: {new_stock} units (was {current_stock_1})")
print(f"Stock Increase: +{new_stock - current_stock_1} units\n")

# ============ SECOND ANALYSIS ============
print("="*60)
print("📊 SECOND ANALYSIS (After New Purchase)")
print("-" * 60 + "\n")

rec_before_2 = Recommendation.objects.filter(organization=org, is_executed=False).count()
print(f"Old Recommendations in DB (before): {rec_before_2}")

decisions_2 = DecisionEngine.run_for_organization(org)
print(f"Fresh Recommendations Generated: {len(decisions_2)}")

for i, d in enumerate(decisions_2[:3], 1):
    print(f"\n  {i}. {d['title']}")
    print(f"     Action: {d['action']} | Confidence: {d['confidence_score']}%")
    print(f"     Quantity: {d['quantity']} units")
    print(f"     Details: {d['action_details'][:80]}...")

# ============ COMPARISON ============
print("\n" + "="*60)
print("📈 COMPARISON: BEFORE vs AFTER")
print("="*60 + "\n")

print(f"Recommendations Before: {len(decisions_1)}")
print(f"Recommendations After: {len(decisions_2)}")

# Check if stock-related recommendations changed
stock_rec_1 = [d for d in decisions_1 if 'stock' in d['title'].lower()]
stock_rec_2 = [d for d in decisions_2 if 'stock' in d['title'].lower()]

print(f"\nStock-related Recommendations:")
print(f"  Before: {len(stock_rec_1)}")
print(f"  After: {len(stock_rec_2)}")

if len(stock_rec_1) > len(stock_rec_2):
    print(f"\n✅ SUCCESS: Stock crisis resolved!")
    print(f"   Previous CRITICAL recommendations are now gone")
elif len(stock_rec_1) == len(stock_rec_2):
    print(f"\n⚠️  Same recommendations (check if stock level is still critical)")
else:
    print(f"\n❌ More recommendations now")

print("\n" + "="*60)
print("✅ FRESH ANALYSIS TEST COMPLETE")
print("="*60 + "\n")
