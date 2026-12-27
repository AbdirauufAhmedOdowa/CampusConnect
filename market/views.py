
from django.contrib.auth import login, logout
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction, IntegrityError
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.templatetags.static import static
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_POST, require_GET
from django.views.decorators.csrf import ensure_csrf_cookie
from .forms import ListingForm
from .models import Listing, Deal


def fail(message, status=400):
    return JsonResponse({"error": message}, status=status)


def display(user):
    return user.first_name or ("Member" if "@" in user.username else user.username)


def payload(user):
    data = dict(items=[], deals=[], members=[], user="", admin=False, email="",
                categories=Listing.CATEGORIES, conditions=Listing.CONDITIONS)
    if not user.is_authenticated:
        return data
    admin = user.is_superuser
    data.update(user=display(user), email=user.email, admin=admin)
    saved = set(user.saved.values_list("pk", flat=True))
    deals = Deal.objects.select_related("buyer", "seller")
    if admin:
        data["members"] = [
            dict(id=u.pk, name=display(u), email=u.email, date=u.date_joined.isoformat(),
                 active=u.is_active, admin=u.is_superuser)
            for u in User.objects.exclude(password__startswith="!").order_by("-date_joined")
        ]
    else:
        deals = deals.filter(Q(buyer=user) | Q(seller=user))
    for d in deals:
        data["deals"].append(dict(id=d.pk, listing=d.listing_id, title=d.title, price=str(d.price),
            date=d.created.isoformat(), buyer=display(d.buyer), seller=display(d.seller),
            status=d.status, buying=d.buyer_id == user.pk, selling=d.seller_id == user.pk))
    busy = set(Deal.objects.filter(status__in=["Pending", "Completed"]).values_list("listing_id", flat=True))
    for item in Listing.objects.select_related("seller").defer("photo"):
        owner = item.seller_id == user.pk
        if not admin and not owner and (item.sold or not item.seller.is_active):
            continue
        data["items"].append({
            "id": item.pk, "title": item.title, "price": str(item.price),
            "condition": item.condition, "category": item.category,
            "description": item.description, "pickup": item.pickup, "locked": item.pk in busy,
            "seller": display(item.seller), "mine": owner, "saved": item.pk in saved,
            "sold": item.sold, "date": item.created.isoformat(),
            "whatsapp": item.whatsapp, "sample": bool(item.sample_image),
            "image": static(item.sample_image) if item.sample_image else reverse("photo", args=[item.pk]),
        })
    return data


@never_cache
@require_GET
@ensure_csrf_cookie
def home(request):
    return render(request, "market.html", {"data": payload(request.user)})


@never_cache
@require_GET
def state(request):
    return JsonResponse(payload(request.user))


@never_cache
@require_GET
def photo(request, pk):
    if not request.user.is_authenticated:
        return fail("Sign in first.", 403)
    item = get_object_or_404(Listing, pk=pk, photo__isnull=False)
    if not request.user.is_superuser and item.seller_id != request.user.pk and (item.sold or not item.seller.is_active):
        return fail("Photo unavailable.", 404)
    return HttpResponse(bytes(item.photo), content_type="image/jpeg")


def error(form):
    first = next(iter(form.errors))
    prefix = "" if first == "__all__" else (form.fields[first].label or first.capitalize()) + " — "
    return fail(prefix + form.errors[first][0])


@require_POST
def account(request, action):
    email = request.POST.get("email", "").strip().lower()
    if action == "logout":
        logout(request)
    elif action == "register":
        name = request.POST.get("name", "").strip()
        try:
            validate_email(email)
        except ValidationError:
            return fail("Enter a valid email.")
        if not 2 <= len(name) <= 60 or len(email) > 150:
            return fail("Check your display name and email.")
        if User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).exists():
            return fail("Email already registered. Sign in instead.")
        fields = request.POST.copy()
        fields["username"] = email
        form = UserCreationForm(fields)
        if not form.is_valid():
            return error(form)
        member = form.save(commit=False)
        member.email, member.first_name = email, name
        try:
            member.save()
        except IntegrityError:
            return fail("Email already registered.")
        login(request, member)
    elif action == "login":
        fields = request.POST.copy()
        if email:
            existing = User.objects.filter(email__iexact=email).first()
            fields["username"] = existing.username if existing else email
        form = AuthenticationForm(request, data=fields)
        if not form.is_valid():
            return fail("Email or password is incorrect, or the account is inactive.")
        login(request, form.get_user())
    else:
        return fail("Unknown action")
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
@transaction.atomic
def change(request, pk, action):
    user = request.user
    if not user.is_authenticated:
        return fail("Sign in first.", 403)
    item = get_object_or_404(Listing.objects.select_for_update(), pk=pk)
    deals = Deal.objects.filter(listing=item)
    if action == "save":
        if item.saved_by.filter(pk=user.pk).exists():
            item.saved_by.remove(user)
        else:
            item.saved_by.add(user)
    elif action == "buy":
        if item.seller == user or item.sold or item.sample_image or not item.seller.is_active:
            return fail("This item is unavailable.")
        try:
            Deal.objects.create(listing=item, buyer=user, seller=item.seller,
                                price=item.price, title=item.title)
        except IntegrityError:
            return fail("Already reserved.", 409)
    elif action == "delete" and (user == item.seller or user.is_superuser):
        deals.filter(status="Pending").update(status="Cancelled")
        item.delete()
    elif item.seller != user:
        return fail("Only the seller can change this listing.", 403)
    elif deals.filter(status__in=["Pending", "Completed"]).exists():
        return fail("Resolve the order first. Completed sales cannot be changed.", 409)
    elif action == "edit":
        return save_item(request, item)
    elif action == "sold":
        item.sold = not item.sold
        item.save(update_fields=["sold"])
    else:
        return fail("Unknown action.")
    return JsonResponse({"ok": True})


@require_POST
@transaction.atomic
def deal_action(request, pk, action):
    if not request.user.is_authenticated:
        return fail("Sign in first.", 403)
    deal = get_object_or_404(Deal.objects.select_for_update(), pk=pk)
    if deal.status != "Pending":
        return fail("This order is closed.", 409)
    if action == "complete" and deal.seller == request.user and deal.buyer.is_active:
        if not Listing.objects.filter(pk=deal.listing_id, sold=False).update(sold=True):
            return fail("Item unavailable.", 409)
        deal.status = "Completed"
    elif action == "cancel" and (request.user in (deal.buyer, deal.seller) or request.user.is_superuser):
        deal.status = "Cancelled"
    else:
        return fail("Action not permitted.", 403)
    deal.save(update_fields=["status"])
    return JsonResponse({"ok": True})


@require_POST
@transaction.atomic
def toggle(request, pk):
    if not request.user.is_superuser:
        return fail("Admin access required.", 403)
    member = get_object_or_404(User.objects.select_for_update(), pk=pk, is_superuser=False)
    member.is_active = not member.is_active
    member.save(update_fields=["is_active"])
    if not member.is_active:
        Deal.objects.filter(Q(buyer=member) | Q(seller=member), status="Pending").update(status="Cancelled")
    return JsonResponse({"ok": True})
