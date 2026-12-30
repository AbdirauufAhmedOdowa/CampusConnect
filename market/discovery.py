"""Expose the public homepage to search engines without listing private routes."""

from django.db.models import Q
from .models import Listing, Shop
from django.http import HttpResponse
from django.views.decorators.http import require_safe
from xml.sax.saxutils import escape


@require_safe
def robots(request):
    sitemap = request.build_absolute_uri("/sitemap.xml")
    rules = f"User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /account/\nSitemap: {sitemap}\n"
    return HttpResponse(rules, content_type="text/plain; charset=utf-8")


@require_safe
def sitemap(request):
    root = escape(request.build_absolute_uri("/"))
    items = Listing.objects.filter(
        seller__is_active=True, sold=False, sample_image="", hidden=False, moderation="Active"
    ).exclude(
        seller_id__in=Shop.objects.filter(Q(removed=True) | Q(owner__contact__restricted=True)).values(
            "owner_id"
        )
    )
    links = "".join(f"<url><loc>{root}product/{pk}/</loc></url>" for pk in items.values_list("id", flat=True))
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"<url><loc>{root}</loc></url>{links}</urlset>"
    )
    return HttpResponse(xml, content_type="application/xml")
