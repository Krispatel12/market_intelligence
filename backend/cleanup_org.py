#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from accounts.models import Membership, User
from django.contrib.auth import get_user_model

User = get_user_model()

print("\n🗑️  Removing Admin from Acme Corp...\n")

admin_user = User.objects.get(username='admin')
acme_corp_org_id = 1  # Acme Corp

# Find and delete the membership
membership = Membership.objects.filter(
    user=admin_user,
    organization_id=acme_corp_org_id
)

if membership.exists():
    count = membership.count()
    membership.delete()
    print(f"✓ Removed {count} membership(s)")
    
    # Show remaining memberships
    print(f"\nRemaining Admin Memberships:")
    for m in admin_user.memberships.all():
        print(f"  └─ {m.organization.name} (ID: {m.organization_id})")
else:
    print("✗ No membership found to delete")

print("\n✅ Cleanup Complete\n")
