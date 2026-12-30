from django.contrib import admin
from django.urls import path
from market import views, discovery, operations

urlpatterns = [
    path("robots.txt", discovery.robots),
    path("sitemap.xml", discovery.sitemap),
    path("admin/", admin.site.urls),
    path("", views.home, name="home"),
    path("account/<str:action>/", views.account),
    path("product/<int:pk>/", views.home),
    path("shop/", views.shop),
    path("shops/<slug:key>/<str:action>/", operations.moderate, {"kind": "shop"}),
    path("checkout/", views.checkout),
    path("api/state/", views.state),
    path("deals/<int:pk>/<str:action>/", views.deal_action),
    path("manage/<slug:kind>/<slug:key>/<slug:action>/", operations.moderate),
    path("report/", operations.report),
    path("recover/", operations.recover),
    path("avatar/<int:pk>/", views.avatar),
    path("items/new/", views.create),
    path("items/<int:pk>/photo/", views.photo, name="photo"),
    path("items/<int:pk>/<str:action>/", views.change),
]
