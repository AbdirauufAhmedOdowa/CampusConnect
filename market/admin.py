"""Keep Django admin as a sign-in route only. Use audited marketplace actions."""

from django.contrib import admin
from .operations import owner

admin.site.has_permission = lambda request: owner(request.user)
for model in list(admin.site._registry):
    admin.site.unregister(model)
