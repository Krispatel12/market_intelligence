#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/12/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from ingestion.models import DataCleanerRun, DataCleanerRunPayload
from ingestion.agent_analysis import analyze_customer_data
import json

print("\n🔄 RE-PROCESSING CUSTOMER DATA\n")

# Get recent runs
runs = DataCleanerRun.objects.filter(analysis_status='COMPLETED').order_by('-id')[:5]

for run in runs:
    print(f"\n📋 Processing: {run.uploaded_sheet_name}")
    try:
        payload = run.payload
        if payload and payload.raw_data:
            # Re-analyze with updated field mapping
            analysis_result = analyze_customer_data(payload.raw_data)
            
            # Update the processing summary
            payload.processing_summary = analysis_result
            payload.save()
            
            # Check if email is now found
            customers = analysis_result.get('customers', [])
            if customers:
                sample_customer = customers[0]
                email = sample_customer.get('email', 'NOT FOUND')
                name = sample_customer.get('customer_name', 'N/A')
                print(f"  ✅ Customer: {name}")
                print(f"  📧 Email: {email}")
                
                if email != 'NOT FOUND' and email != '-' and email != 'Not Available':
                    print(f"  🎉 EMAIL FOUND!")
                else:
                    print(f"  ⚠️  Still no email data")
            else:
                print(f"  ❌ No customers found")
        else:
            print(f"  ❌ No raw data")
    except Exception as e:
        print(f"  ❌ Error: {e}")

print("\n✅ Re-processing Complete\n")
print("📝 NOTE: Refresh your browser to see updated email IDs")
