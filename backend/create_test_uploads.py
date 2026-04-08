#!/usr/bin/env python
import os
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
import django
django.setup()

from ingestion.models import DataCleanerRun, DataCleanerRunPayload
from accounts.models import User
import json

# Get admin user
admin = User.objects.filter(username='Purva21').first()

# Create 3 test uploads with different analysis data
test_uploads = [
    {
        "name": "Monthly_Sales_Jan_2026.json",
        "test_data": [
            {"product": "Widget A", "sales": 1500, "date": "2026-01-15"},
            {"product": "Widget B", "sales": 2000, "date": "2026-01-15"},
            {"product": "Widget C", "sales": 1750, "date": "2026-01-15"},
        ],
        "confidence": 92.3,
        "trend": "Upward",
        "low_stock": 1,
    },
    {
        "name": "Regional_Performance_Q1.json",
        "test_data": [
            {"region": "North", "revenue": 45000, "growth": 12.5},
            {"region": "South", "revenue": 38000, "growth": 8.2},
            {"region": "East", "revenue": 52000, "growth": 15.3},
        ],
        "confidence": 88.7,
        "trend": "Stable",
        "low_stock": 2,
    },
    {
        "name": "Inventory_Status_Apr_2026.json",
        "test_data": [
            {"item": "Bolt", "quantity": 500, "threshold": 200},
            {"item": "Screw", "quantity": 150, "threshold": 300},
            {"item": "Washer", "quantity": 800, "threshold": 400},
        ],
        "confidence": 85.6,
        "trend": "Declining",
        "low_stock": 2,
    },
]

print("Creating test analysis uploads...\n")

for idx, test_upload in enumerate(test_uploads, start=1):
    upload = DataCleanerRun.objects.create(
        uploaded_by=admin,
        uploaded_sheet_name=test_upload["name"],
        file_type="json",
        analysis_status=DataCleanerRun.AnalysisStatus.COMPLETED,
    )

    analysis_snapshot = {
        "analysis_isolation": {
            "session_id": f"upload-{upload.id}",
            "sheet_id": upload.id,
            "sheet_name": upload.uploaded_sheet_name
        },
        "confidence_score": test_upload["confidence"],
        "confidence_label": "High Confidence" if test_upload["confidence"] > 85 else "Good Confidence",
        "sales_summary": {
            "total_sales": sum([v for k, v in test_upload["test_data"][0].items() if isinstance(v, (int, float)) and k != "date"]),
            "trend": test_upload["trend"],
            "average": 1500,
        },
        "forecast_summary": {
            "total_predicted_demand": 6200,
            "daily_pattern": "Consistent",
        },
        "stock_analysis": {
            "low_stock_items": test_upload["low_stock"],
            "overstock_items": 0,
            "healthy_items": 3,
        },
        "recommendations": [
            "Monitor inventory levels closely",
            "Increase procurement for low-stock items",
        ]
    }

    payload = DataCleanerRunPayload.objects.create(
        run=upload,
        raw_data=test_upload["test_data"],
        analysis_snapshot=analysis_snapshot,
        processed_rows=len(test_upload["test_data"]),
    )

    print(f"✅ Test Upload {idx}:")
    print(f"   ID: {upload.id}")
    print(f"   Name: {upload.uploaded_sheet_name}")
    print(f"   Confidence: {test_upload['confidence']}%")
    print(f"   Records: {len(test_upload['test_data'])}")
    print()

print("✅ All test uploads created successfully!")
print(f"✅ Total uploads in database: {DataCleanerRun.objects.count()}")
print("\n🎯 Now go to Past Results page - you should see 3 analysis cards!")
