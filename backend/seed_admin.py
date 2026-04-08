import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')
django.setup()

from django.contrib.auth.models import User
from accounts.models import Organization, Membership

def seed():
    """
    Create admin user from environment variables or defaults.
    For production, set these via environment variables.
    """
    # Get from environment or use defaults
    admin_username = os.environ.get('ADMIN_USERNAME', 'admin')
    admin_password = os.environ.get('ADMIN_PASSWORD', 'admin')  
    admin_email = os.environ.get('ADMIN_EMAIL', 'admin@example.com')
    org_name = os.environ.get('ORGANIZATION_NAME', 'Acme Corp')
    
    # Create or get user
    user, created = User.objects.get_or_create(
        username=admin_username, 
        defaults={'email': admin_email}
    )
    
    user.set_password(admin_password)
    user.save()

    # Create or get organization
    org, _ = Organization.objects.get_or_create(name=org_name)

    # Ensure membership
    Membership.objects.get_or_create(
        user=user,
        organization=org,
        defaults={'role': 'owner', 'is_active': True}
    )
    
    status = "Created" if created else "Updated"
    print(f"✓ {status}: Admin user '{admin_username}' linked to organization '{org_name}'")
    print(f"  Email: {admin_email}")
    print(f"  (Set ADMIN_USERNAME, ADMIN_PASSWORD, ADMIN_EMAIL env vars to customize)")

if __name__ == '__main__':
    seed()
