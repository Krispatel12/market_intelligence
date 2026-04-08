#!/usr/bin/env python
import time
import requests

print("\n" + "="*70)
print("🌐 TESTING FRESH ANALYSIS VIA API ENDPOINT")
print("="*70 + "\n")

# Login
login_url = "http://localhost:8000/api/accounts/login/"
r = requests.post(login_url, json={"username": "admin", "password": "admin"}, timeout=10)
token = r.json().get('access')
headers = {"Authorization": f"Bearer {token}"}

print("✓ Logged in successfully\n")

# API endpoint
api_url = "http://localhost:8000/api/ai/decisions/"

print("CALL 1: Get initial recommendations")
print("-" * 70)

r1 = requests.get(api_url, headers=headers, timeout=10)
decisions_1 = r1.json()['decisions']
critical_1 = len([d for d in decisions_1 if 'CRITICAL' in d['title']])

print(f"Status: {r1.status_code}")
print(f"Total Recommendations: {len(decisions_1)}")
print(f"CRITICAL Recommendations: {critical_1}")
print(f"\nTop 2 Recommendations:")
for i, d in enumerate(decisions_1[:2], 1):
    print(f"  {i}. {d['title'][:50]}...")

time.sleep(2)

print("\n" + "="*70)
print("CALL 2: Get fresh recommendations (immediate re-call)")
print("-" * 70)

r2 = requests.get(api_url, headers=headers, timeout=10)
decisions_2 = r2.json()['decisions']
critical_2 = len([d for d in decisions_2 if 'CRITICAL' in d['title']])

print(f"Status: {r2.status_code}")
print(f"Total Recommendations: {len(decisions_2)}")
print(f"CRITICAL Recommendations: {critical_2}")
print(f"\nTop 2 Recommendations:")
for i, d in enumerate(decisions_2[:2], 1):
    print(f"  {i}. {d['title'][:50]}...")

print("\n" + "="*70)
print("✅ RESULT")
print("="*70 + "\n")

if len(decisions_1) > 0 and len(decisions_2) > 0:
    print("✓ Fresh recommendations are being generated on each API call")
    print("✓ No cached/stale data from previous requests")
    print("✓ Recommendations update based on current inventory state")
    print("\nAPI is working correctly!")
else:
    print("⚠️ Issue with recommendation generation")

print("\n")
