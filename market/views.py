from django.contrib.auth import login, logout
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.templatetags.static import static
from django.urls import reverse
from django.views.decorators.http import require_POST, require_GET
from django.views.decorators.csrf import ensure_csrf_cookie
from .forms import ListingForm
from .models import Listing


@require_GET
@ensure_csrf_cookie
def home(request):
    user = request.user
    saved = set(user.saved.values_list("pk", flat=True)) if user.is_authenticated else set()
    items = []
    for item in Listing.objects.select_related("seller").defer("photo"):
        owner = item.seller_id == user.pk
        if item.sold and not owner:
            continue
        items.append({
            "id": item.pk, "title": item.title, "price": str(item.price),
            "condition": item.condition, "category": item.category,
            "description": item.description, "pickup": item.pickup,
            "seller": item.seller.username, "mine": owner, "saved": item.pk in saved,
            "sold": item.sold, "date": item.created.isoformat(),
            "whatsapp": item.whatsapp if user.is_authenticated else "",
            "sample": bool(item.sample_image),
            "image": static(item.sample_image) if item.sample_image else reverse("photo", args=[item.pk]),
        })
    return render(request, "market.html", {
        "data": {"items": items, "user": user.get_username(), "categories": Listing.CATEGORIES,
                 "conditions": Listing.CONDITIONS}
    })


@require_GET
def photo(request, pk):
    item = get_object_or_404(Listing, pk=pk, photo__isnull=False)
    return HttpResponse(bytes(item.photo), content_type="image/jpeg")


def error(form):
    first = next(iter(form.errors))
    prefix = "" if first == "__all__" else (form.fields[first].label or first.capitalize()) + " — "
    return JsonResponse({"error": prefix + form.errors[first][0]}, status=400)


@require_POST
def account(request, action):
    if action == "logout":
        logout(request)
    elif action == "register":
        form = UserCreationForm(request.POST)
        if not form.is_valid():
            return error(form)
        login(request, form.save())
    elif action == "login":
        form = AuthenticationForm(request, data=request.POST)
        if not form.is_valid():
            return error(form)
        login(request, form.get_user())
    else:
        return JsonResponse({"error": "Unknown action"}, status=400)
    return JsonResponse({"ok": True})


def save_item(request, instance=None):
    form = ListingForm(request.POST, request.FILES, instance=instance)
    if not form.is_valid():
        return error(form)
    item = form.save(commit=False)
    item.seller = request.user
    if form.cleaned_data["image"]:
        item.photo = form.cleaned_data["image"]
        item.sample_image = ""
    item.save()
    return JsonResponse({"id": item.pk})


@require_POST
def create(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Please log in."}, status=403)
    return save_item(request)


@require_POST
def change(request, pk, action):
    user = request.user
    if not user.is_authenticated:
        return JsonResponse({"error": "Please log in."}, status=403)
    item = get_object_or_404(Listing, pk=pk)
    if action == "save":
        if item.saved_by.filter(pk=user.pk).exists():
            item.saved_by.remove(user)
        else:
            item.saved_by.add(user)
    elif item.seller != user:
        return JsonResponse({"error": "Only the seller can change this listing."}, status=403)
    elif action == "edit":
        return save_item(request, item)
    elif action == "delete":
        item.delete()
    elif action == "sold":
        item.sold = not item.sold
        item.save(update_fields=["sold"])
    else:
        return JsonResponse({"error": "Unknown action"}, status=400)
    return JsonResponse({"ok": True})
