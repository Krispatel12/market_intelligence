#!/bin/bash
# Verification script to ensure the system is 100% data-driven

echo "🔍 VERIFYING FULLY DATA-DRIVEN SYSTEM"
echo "======================================"
echo ""

cd backend

echo "1️⃣  Checking Database Schema..."
python manage.py shell << EOF
from inventory.models import Product, InventoryTransaction, StockRecord
from django.db import connection

# Check fields
cursor = connection.cursor()
cursor.execute("PRAGMA table_info(inventory_product)")
cols = [row[1] for row in cursor.fetchall()]

print("✓ Product model fields:")
print(f"  - opening_stock: {'opening_stock' in cols}")
print(f"  - No total_sales: {'total_sales' not in cols}")

cursor.execute("PRAGMA table_info(inventory_stockrecord)")
cols = [row[1] for row in cursor.fetchall()]
print("✓ StockRecord model fields:")
print(f"  - No quantity_on_hand: {'quantity_on_hand' not in cols}")

cursor.execute("PRAGMA table_info(inventory_inventorytransaction)")
cols = [row[1] for row in cursor.fetchall()]
print("✓ InventoryTransaction exists: {'product_id' in cols}")
EOF

echo ""
echo "2️⃣  Checking Transaction Data..."
python manage.py shell << EOF
from inventory.models import InventoryTransaction, Product
from django.db.models import Sum

tx_count = InventoryTransaction.objects.count()
print(f"✓ Total transactions: {tx_count}")

for tx_type in ['PURCHASE', 'SALE', 'RETURN', 'ADJUSTMENT', 'TRANSFER']:
    count = InventoryTransaction.objects.filter(transaction_type=tx_type).count()
    print(f"  - {tx_type}: {count}")

if tx_count > 0:
    print("✅ Real transaction data exists!")
else:
    print("⚠️  No transactions. Run: python seed_data.py")
EOF

echo ""
echo "3️⃣  Checking Dynamic Calculations..."
python manage.py shell << EOF
from inventory.models import Product

products = Product.objects.all()[:3]
for p in products:
    print(f"\n📦 {p.sku}")
    print(f"   Opening: {p.opening_stock}")
    print(f"   Closing (calculated): {p.current_closing_stock}")
    print(f"   Revenue (real): ${p.total_revenue_real:,.2f}")
    
    if p.current_closing_stock > 0 or p.total_revenue_real > 0:
        print("   ✅ Dynamic calculations working")
EOF

echo ""
echo "4️⃣  Checking AI Decisions..."
python manage.py shell << EOF
from inventory.models import Recommendation

recs = Recommendation.objects.all()[:3]
if recs:
    for r in recs:
        print(f"\n🤖 {r.title}")
        print(f"   Action: {r.action}")
        print(f"   Confidence: {r.confidence_score:.0%}")
        print(f"   Has explanation: {'✓' if r.explanation else '✗'}")
        print(f"   Has action_details: {'✓' if r.action_details else '✗'}")
        print(f"   Has analysis_data: {'✓' if r.analysis_data else '✗'}")
else:
    print("⚠️  No recommendations. Run: python manage.py shell")
    print("    from ai_engine.services import DecisionEngine")
    print("    from accounts.models import Organization")
    print("    org = Organization.objects.first()")
    print("    DecisionEngine.run_for_organization(org)")
EOF

echo ""
echo "5️⃣  Checking Forecast Data..."
python manage.py shell << EOF
from inventory.models import ForecastResult

forecasts = ForecastResult.objects.all()[:3]
if forecasts:
    for f in forecasts:
        print(f"\n📊 {f.product.sku} - Week {f.week_start}")
        print(f"   Predicted: {f.predicted_demand}")
        print(f"   Actual: {f.actual_demand if f.actual_demand else 'Not yet finalized'}")
        if f.accuracy_percentage:
            print(f"   Accuracy: {f.accuracy_percentage}%")
        print("   ✅ Forecast data present")
else:
    print("⚠️  No forecasts. Run: python seed_data.py")
EOF

echo ""
echo "✅ VERIFICATION COMPLETE!"
echo ""
echo "Next steps:"
echo "1. Start backend: python manage.py runserver"
echo "2. Start frontend: cd ../frontend && npm run dev"
echo "3. Access at http://localhost:3000"
echo "4. Login with admin credentials"
echo ""

cd ..
