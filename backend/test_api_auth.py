#!/usr/bin/env python
import time
import requests
import json

print("\n🔐 Testing API with Authentication...\n")

# 1. Get login credentials
username = "admin"
password = "admin"

# 2. Login and get token
login_url = "http://localhost:8000/api/accounts/login/"
login_data = {"username": username, "password": password}

try:
    print("🔑 Attempting login...")
    r = requests.post(login_url, json=login_data, timeout=10)
    
    if r.status_code == 200:
        token = r.json().get('access')
        print(f"✓ Login successful | Token: {token[:20]}...\n")
        
        headers = {"Authorization": f"Bearer {token}"}
        
        endpoints = [
            ('Dashboard', 'http://localhost:8000/api/inventory/dashboard-summary/'),
            ('Products', 'http://localhost:8000/api/inventory/products/'),
            ('Forecasts', 'http://localhost:8000/api/inventory/forecast/'),
        ]
        
        print("📊 Testing Authenticated Endpoints:\n")
        
        for name, url in endpoints:
            start = time.time()
            try:
                r = requests.get(url, headers=headers, timeout=15)
                elapsed = time.time() - start
                status_msg = '✓' if r.status_code == 200 else '✗'
                print(f"{status_msg} {name:20} | Status: {r.status_code} | Time: {elapsed:.2f}s")
                
                if r.status_code == 200:
                    data = r.json()
                    
                    if 'dashboard' in url.lower():
                        print(f"  ├─ System Health: {data.get('system_health', 'N/A')}%")
                        kpis = data.get('kpis', [])
                        for kpi in kpis:
                            print(f"  ├─ {kpi.get('title', 'N/A')}: {kpi.get('value', 'N/A')}")
                    
                    elif 'products' in url.lower() and isinstance(data, list):
                        print(f"  ├─ Total Products: {len(data)}")
                        if len(data) > 0:
                            print(f"  └─ First Product: {data[0].get('sku', 'N/A')} - {data[0].get('name', 'N/A')}")
                        
                    elif 'forecast' in url.lower() and isinstance(data, list):
                        print(f"  └─ Total Forecasts: {len(data)}")
                
            except Exception as e:
                elapsed = time.time() - start
                print(f"✗ {name:20} | Error: {str(e)[:60]} | Time: {elapsed:.2f}s")
    else:
        print(f"✗ Login failed with status {r.status_code}")
        print(f"  Response: {r.text[:200]}")

except Exception as e:
    print(f"✗ Connection error: {str(e)}")

print("\n✅ Testing Complete\n")
