#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/12/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from ingestion.models import DataCleanerRun, DataCleanerRunPayload
import json

print("\n🔍 CUSTOMER EMAIL VERIFICATION\n")

# Get all runs
runs = DataCleanerRun.objects.all()
print(f"Total Data Runs: {len(runs)}")

for run in runs[:3]:  # Check first 3 runs
    print(f"\n📋 Run: {run.uploaded_sheet_name}")
    try:
        payload = run.payload
        if payload and payload.raw_data:
            # Check if raw_data has customer info
            raw_data = payload.raw_data
            if isinstance(raw_data, list) and len(raw_data) > 0:
                first_record = raw_data[0]
                print(f"  ├─ Sample record keys: {list(first_record.keys())}")
                
                # Look for email fields
                email_fields = [k for k in first_record.keys() if 'email' in k.lower() or 'mail' in k.lower()]
                if email_fields:
                    print(f"  ├─ Email fields found: {email_fields}")
                    for field in email_fields:
                        sample_value = first_record.get(field, 'N/A')
                        print(f"  │   └─ {field}: {sample_value}")
                else:
                    print(f"  ├─ ❌ No email fields found")
                
                # Check processed data
                if payload.processing_summary:
                    summary = payload.processing_summary
                    if 'customers' in summary:
                        customers = summary['customers']
                        if customers:
                            sample_customer = customers[0]
                            print(f"  ├─ Processed customer email: {sample_customer.get('email', 'NOT FOUND')}")
                            print(f"  ├─ Customer name: {sample_customer.get('customer_name', 'N/A')}")
        else:
            print(f"  ├─ No raw data available")
    except Exception as e:
        print(f"  ├─ Error: {e}")

print("\n✅ Check Complete\n")
