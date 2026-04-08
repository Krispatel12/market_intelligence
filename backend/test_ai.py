#!/usr/bin/env python
import time
import requests

print("\n🤖 Testing AI Recommendations Endpoint...\n")

# Login first
login_url = "http://localhost:8000/api/accounts/login/"
login_data = {"username": "admin", "password": "admin"}

r = requests.post(login_url, json=login_data, timeout=10)
if r.status_code != 200:
    print(f"✗ Login failed: {r.status_code}")
    exit(1)

token = r.json().get('access')
headers = {"Authorization": f"Bearer {token}"}

print("✓ Logged in successfully\n")

# Test AI decisions endpoint
ai_url = "http://localhost:8000/api/ai/decisions/"

print("Testing AI Decisions Endpoint...\n")

start = time.time()
try:
    r = requests.get(ai_url, headers=headers, timeout=15)
    elapsed = time.time() - start
    
    print(f"Status: {r.status_code} | Time: {elapsed:.2f}s\n")
    
    if r.status_code == 200:
        data = r.json()
        
        if isinstance(data, list):
            print(f"Total Recommendations: {len(data)}\n")
            
            for i, rec in enumerate(data[:3], 1):
                print(f"Recommendation {i}:")
                print(f"  Title: {rec.get('title', 'N/A')}")
                print(f"  Explanation: {rec.get('explanation', 'N/A')[:100]}...")
                print(f"  Confidence: {rec.get('confidence_score', 'N/A')}%")
                print()
        else:
            print(f"Response: {data}")
    else:
        print(f"Error Response: {r.text[:200]}")
        
except Exception as e:
    print(f"✗ Error: {str(e)}")

print("✅ Test Complete\n")
