from django.contrib import admin
from .models import Listing, Deal, Shop, Contact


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


@admin.register(Shop)
class ShopAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "created")
    search_fields = ("name", "owner__email")
    readonly_fields = ("created",)


@admin.register(Contact)
class ContactAdmin(admin.ModelAdmin):
    list_display = ("user", "whatsapp")
    search_fields = ("user__email", "whatsapp")
