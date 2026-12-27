from django.contrib import admin
from .models import Listing, Deal


@admin.register(Listing)
class ListingAdmin(admin.ModelAdmin):
    list_display = ("title", "price", "seller", "category", "sold")
    list_filter = ("category", "sold", "condition")
    search_fields = ("title", "pickup", "seller__username")
    readonly_fields = ("created",)



@admin.register(Deal)
class DealAdmin(admin.ModelAdmin):
    list_display = ("title", "price", "buyer", "seller", "status", "created")
    list_filter = ("status",)
    readonly_fields = ("title", "listing", "buyer", "seller", "price", "status", "created")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
