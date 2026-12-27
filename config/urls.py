from django.contrib import admin
from django.urls import path
from market import views

urlpatterns = [
    path("admin/", admin.site.urls),
    path("", views.home, name="home"),
    path("account/<str:action>/", views.account),
    path("items/new/", views.create),
    path("items/<int:pk>/photo/", views.photo, name="photo"),
    path("items/<int:pk>/<str:action>/", views.change),
]
