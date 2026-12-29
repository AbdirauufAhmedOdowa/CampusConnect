from django.contrib import admin
from django.urls import path
from market import views, discovery

urlpatterns = [
    path("robots.txt", discovery.robots),
    path("sitemap.xml", discovery.sitemap),
    path("admin/", admin.site.urls),
    path("", views.home, name="home"),
    path("account/<str:action>/", views.account),
    path("product/<int:pk>/", views.home),
    path("shop/", views.shop),
    path("shops/<slug:key>/<str:action>/", views.moderate_shop),
    path("checkout/", views.checkout),
    path("api/state/", views.state),
    path("deals/<int:pk>/<str:action>/", views.deal_action),
    path("members/<int:pk>/toggle/", views.toggle),
    path("items/new/", views.create),
    path("items/<int:pk>/photo/", views.photo, name="photo"),
    path("items/<int:pk>/<str:action>/", views.change),
]
