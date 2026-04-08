#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/12/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from ingestion.models import DataCleanerRun, DataCleanerRunPayload
import json

print("\n🔍 EXACT FIELD NAMES IN YOUR DATA\n")

# Get the most recent run
latest_run = DataCleanerRun.objects.order_by('-id').first()
if latest_run:
    print(f"📋 Latest Upload: {latest_run.uploaded_sheet_name}")
    try:
        payload = latest_run.payload
        if payload and payload.raw_data:
            raw_data = payload.raw_data
            if isinstance(raw_data, list) and len(raw_data) > 0:
                first_record = raw_data[0]
                print(f"\n📊 ALL FIELD NAMES:")
                for i, (key, value) in enumerate(first_record.items()):
                    print(f"  {i+1:2d}. '{key}' -> {str(value)[:50]}")
                
                print(f"\n🔍 EMAIL-RELATED FIELDS:")
                email_fields = [k for k in first_record.keys() if any(word in k.lower() for word in ['email', 'mail', 'e_mail', 'e-mail'])]
                for field in email_fields:
                    value = first_record.get(field, 'N/A')
                    print(f"  📧 '{field}' = '{value}'")
                
                print(f"\n📞 PHONE-RELATED FIELDS:")
                phone_fields = [k for k in first_record.keys() if any(word in k.lower() for word in ['phone', 'contact', 'mobile'])]
                for field in phone_fields:
                    value = first_record.get(field, 'N/A')
                    print(f"  📞 '{field}' = '{value}'")
                    
        else:
            print("❌ No raw data found")
    except Exception as e:
        print(f"❌ Error: {e}")
else:
    print("❌ No data runs found")

print("\n✅ Check Complete\n")
