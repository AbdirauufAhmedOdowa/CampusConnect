from django.contrib import admin
from .models import Listing


@admin.register(Listing)
class ListingAdmin(admin.ModelAdmin):
    list_display = ("title", "price", "seller", "category", "sold")
    list_filter = ("category", "sold", "condition")
    search_fields = ("title", "pickup", "seller__username")
    readonly_fields = ("created",)
