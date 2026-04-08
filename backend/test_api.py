#!/usr/bin/env python
import time
import requests
import json

time.sleep(2)

print("\n🧪 Testing API Endpoints...\n")

endpoints = [
    ('Dashboard', 'http://localhost:8000/api/inventory/dashboard-summary/'),
    ('Products', 'http://localhost:8000/api/inventory/products/'),
    ('Forecasts', 'http://localhost:8000/api/inventory/forecast/'),
    ('Aggregate Forecast', 'http://localhost:8000/api/inventory/aggregate-forecast/'),
]

for name, url in endpoints:
    start = time.time()
    try:
        r = requests.get(url, timeout=15)
        elapsed = time.time() - start
        status_msg = '✓' if r.status_code == 200 else '✗'
        print(f"{status_msg} {name:20} | Status: {r.status_code} | Time: {elapsed:.2f}s")
        
        if r.status_code == 200 and 'dashboard' in url.lower():
            data = r.json()
            print(f"  ├─ System Health: {data.get('system_health', 'N/A')}%")
            print(f"  ├─ Active Units: {sum(int(kpi.get('value', '0').replace(',', '').strip('$')) if kpi.get('title') == 'Active Units' else 0 for kpi in data.get('kpis', []))}")
            print(f"  └─ At Risk Items: {[kpi.get('value') for kpi in data.get('kpis', []) if kpi.get('title') == 'At Risk Items'][0] if any(kpi.get('title') == 'At Risk Items' for kpi in data.get('kpis', [])) else 'N/A'}")
        
        elif r.status_code == 200 and 'products' in url.lower():
            data = r.json()
            count = len(data) if isinstance(data, list) else 'N/A'
            print(f"  └─ Total SKUs: {count}")
            
    except Exception as e:
        elapsed = time.time() - start
        print(f"✗ {name:20} | Error: {str(e)[:60]} | Time: {elapsed:.2f}s")

print("\n✅ API Testing Complete\n")
