#!/usr/bin/env python
import os
import django
import sys

sys.path.append('c:/Users/krish/Desktop/AI Agent/backend')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from accounts.models import Organization, Membership, User
from django.contrib.auth import get_user_model

print("\n🔗 Linking Admin to Hotel Pro Star Organization...\n")

User = get_user_model()

# Get the admin user
admin_user = User.objects.get(username='admin')
print(f"Admin User: {admin_user.username} (ID: {admin_user.id})")

# Get Hotel Pro Star org
hotel_org = Organization.objects.get(name='Hotel Pro Star')
print(f"Hotel Pro Star Organization: {hotel_org.name} (ID: {hotel_org.id})")

# Create membership if it doesn't exist
membership, created = Membership.objects.get_or_create(
    user=admin_user,
    organization=hotel_org
)

if created:
    print(f"\n✓ Created new membership: {admin_user.username} → {hotel_org.name}")
else:
    print(f"\n✓ Membership already exists: {admin_user.username} → {hotel_org.name}")

# List all memberships for admin
print(f"\nAdmin User Memberships:")
for m in admin_user.memberships.all():
    print(f"  └─ {m.organization.name}")

print("\n✅ Setup Complete\n")
