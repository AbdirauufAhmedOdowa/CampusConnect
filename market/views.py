import json
import uuid
from pathlib import Path
import re

from django.contrib.auth import login, logout, update_session_auth_hash
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm, PasswordChangeForm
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
from .models import Listing, Deal, Shop, Contact, PracticeReceipt, RemovedSampleShop


def fail(message, status=400):
    return JsonResponse({"error": message}, status=status)


def display(user):
    return user.first_name or ("Member" if "@" in user.username else user.username)


PHONE_ERROR = "Enter your WhatsApp number including the country code, for example +252 61 XXX XXXX."


def normalize_phone(value):
    digits = re.sub(r"[\s().-]", "", value)
    if digits.startswith("00"):
        digits = "+" + digits[2:]
    elif re.fullmatch(r"0[1-9][0-9]{8}", digits):
        digits = "+252" + digits[1:]
    elif digits.startswith("252"):
        digits = "+" + digits
    if not re.fullmatch(r"\+[1-9][0-9]{7,14}", digits):
        return ""
    if digits.startswith("+252") and not re.fullmatch(r"\+252[1-9][0-9]{8}", digits):
        return ""
    return digits


def phone(user):
    return getattr(getattr(user, "contact", None), "whatsapp", "")


SAMPLE_SHOPS = {
    "sample-tech": ["Electronics"],
    "sample-books": ["Textbooks", "Supplies", "Dorm"],
    "sample-daily": ["Fashion", "Other"],
}


def hidden_samples():
    return set(RemovedSampleShop.objects.values_list("pk", flat=True))


def sample_hidden(item, removed):
    return bool(item.sample_image) and any(item.category in SAMPLE_SHOPS.get(key, []) for key in removed)


def payload(user):
    signed = user.is_authenticated
    admin = signed and user.is_superuser
    uid = user.pk if signed else None
    data = dict(items=[], shops=[], deals=[], members=[], user="", admin=admin, email="",
                categories=Listing.CATEGORIES, conditions=Listing.CONDITIONS)
    saved = set()
    if signed:
        data.update(user=display(user), email=user.email, whatsapp=phone(user))
        data["practice"] = list(PracticeReceipt.objects.filter(owner=user).order_by("-date").values("code", "date", "lines"))
        saved = set(user.saved.values_list("pk", flat=True))
        deals = Deal.objects.select_related("buyer__contact", "seller__contact", "listing").defer("listing__photo")
        if admin:
            data["members"] = [
                dict(id=u.pk, name=display(u), email=u.email, whatsapp=phone(u), date=u.date_joined.isoformat(),
                     active=u.is_active, admin=u.is_superuser)
                for u in User.objects.select_related("contact").exclude(password__startswith="!").order_by("-date_joined")
            ]
        else:
            deals = deals.filter(Q(buyer=user) | Q(seller=user))
        for d in deals:
            order = dict(id=d.pk, receipt=d.receipt, listing=d.listing_id, title=d.title, price=str(d.price),
                         date=d.created.isoformat(), buyer=display(d.buyer), seller=display(d.seller),
                         accepted=d.accepted, pickup=d.pickup or getattr(d.listing, "pickup", ""),
                         status=d.status, buying=d.buyer_id == uid, selling=d.seller_id == uid)
            if d.status != "Cancelled":
                if d.buyer_id == uid and d.seller.is_active:
                    order["whatsapp"] = phone(d.seller) or getattr(d.listing, "whatsapp", "")
                elif d.seller_id == uid and d.buyer.is_active:
                    order["whatsapp"] = phone(d.buyer)
            if admin or d.seller_id == uid:
                order["contact"] = d.buyer.email
            if admin:
                order.update(sellerId=d.seller_id, buyerId=d.buyer_id)
            data["deals"].append(order)

    hidden = hidden_samples()
    if admin:
        data["removedSamples"] = sorted(hidden)
    stores = {}
    removed_owners = set()
    for shop in Shop.objects.select_related("owner__contact"):
        if shop.removed:
            removed_owners.add(shop.owner_id)
        if not admin and (shop.removed or not shop.owner.is_active):
            continue
        store = dict(id=str(shop.pk), name=shop.name, description=shop.description,
                     mine=shop.owner_id == uid, active=shop.owner.is_active and not shop.removed,
                     whatsapp=phone(shop.owner) if signed else "")
        if admin:
            store.update(owner=shop.owner_id, date=shop.created.isoformat(), removed=shop.removed)
        stores[shop.owner_id] = store
    # Resolve permissions from the signed-in account, never form fields.
    data["roles"] = ["buyer"] if signed else []
    data["shopRemoved"] = uid in removed_owners
    if uid in stores and not data["shopRemoved"]:
        data["roles"].append("seller")
    if admin:
        data["roles"].append("owner")
    data["shops"] = list(stores.values())
    busy = set(Deal.objects.filter(status__in=["Pending", "Completed"]).values_list("listing_id", flat=True))
    for item in Listing.objects.select_related("seller").defer("photo"):
        owner = item.seller_id == uid
        if item.seller_id in removed_owners or sample_hidden(item, hidden):
            continue
        available = item.seller.is_active and not item.sold
        if not admin and not owner and not available:
            continue
        store = stores.get(item.seller_id, {})
        data["items"].append({
            "id": item.pk, "title": item.title, "price": str(item.price),
            "condition": item.condition, "category": item.category, "visible": available,
            "description": item.description, "pickup": item.pickup, "locked": item.pk in busy,
            "seller": store.get("name", "Campus sample"), "shopId": store.get("id", ""),
            "mine": owner, "saved": item.pk in saved, "sold": item.sold,
            "date": item.created.isoformat(), "whatsapp": (store.get("whatsapp") or item.whatsapp) if signed else "",
            "sample": bool(item.sample_image),
            "image": static(item.sample_image) if item.sample_image else reverse("photo", args=[item.pk]),
        })
    return data


@require_POST
@transaction.atomic
def moderate_shop(request, key, action):
    if not request.user.is_superuser:
        return fail("Marketplace owner access required.", 403)
    if action not in ("remove", "restore"):
        return fail("Unknown shop action.", 404)
    removing = action == "remove"
    if key in SAMPLE_SHOPS:
        if removing:
            RemovedSampleShop.objects.get_or_create(key=key)
        else:
            RemovedSampleShop.objects.filter(key=key).delete()
    else:
        if not key.isdecimal() or len(key) > 18:
            return fail("Shop not found.", 404)
        store = get_object_or_404(Shop.objects.select_for_update(), pk=int(key))
        if store.removed != removing:
            store.removed = removing
            store.save(update_fields=["removed"])
            if removing:
                Deal.objects.filter(seller_id=store.owner_id, status="Pending").update(status="Cancelled")
    return JsonResponse({"ok": True})


@require_POST
def shop(request):
    if not request.user.is_authenticated:
        return fail("Sign in to open a shop.", 403)
    if not phone(request.user):
        return fail(PHONE_ERROR)
    name = " ".join(request.POST.get("name", "").split())
    description = request.POST.get("description", "").strip()
    if not 2 <= len(name) <= 60 or len(description) > 240:
        return fail("Use a shop name of 2–60 characters and a description under 241 characters.")
    try:
        with transaction.atomic():
            store, created = Shop.objects.select_for_update().get_or_create(
                owner=request.user, defaults=dict(name=name, description=description))
            if store.removed:
                return fail("Only the marketplace owner can restore your shop.", 403)
            if not created:
                store.name, store.description = name, description
                store.save(update_fields=["name", "description"])
    except IntegrityError:
        return fail("That shop name is already taken.", 409)
    return JsonResponse({"ok": True})


@never_cache
@require_GET
@ensure_csrf_cookie
def home(request, pk=None):
    data = payload(request.user)
    product = None
    if pk is not None:
        product = next((i for i in data["items"] if i["id"] == pk and i["visible"]), None)
        if not product:
            return HttpResponse("Listing no longer available.", status=404)
    static_dir = Path(__file__).resolve().parent / "static"
    version = max((static_dir / name).stat().st_mtime_ns
                  for name in ("market.css", "dashboard.css", "market.js"))
    return render(request, "market.html", {"data": data, "product": product, "asset_version": version})


@never_cache
@require_GET
def state(request):
    return JsonResponse(payload(request.user))


@never_cache
@require_GET
def photo(request, pk):
    item = get_object_or_404(Listing, pk=pk, photo__isnull=False)
    if Shop.objects.filter(owner_id=item.seller_id, removed=True).exists():
        return fail("Photo unavailable.", 404)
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
    if action in ("register", "profile"):
        number = normalize_phone(request.POST.get("whatsapp", ""))
        if not number:
            return fail(PHONE_ERROR)
    if action == "password":
        if not request.user.is_authenticated:
            return fail("Sign in first.", 403)
        new = request.POST.get("new_password1", "")
        if (not 12 <= len(new) <= 128 or not re.search(r"[A-Za-z]", new)
                or not re.search(r"[0-9]", new) or new == request.POST.get("old_password")):
            return fail("Choose a new password of 12–128 characters including letters and numbers.")
        form = PasswordChangeForm(request.user, request.POST)
        if not form.is_valid():
            return fail(str(next(iter(form.errors.values()))[0]))
        member = form.save()
        update_session_auth_hash(request, member)
        return JsonResponse({"ok": True})
    if action == "profile":
        if not request.user.is_authenticated:
            return fail("Sign in first.", 403)
        with transaction.atomic():
            Contact.objects.update_or_create(user=request.user, defaults={"whatsapp": number})
            Listing.objects.filter(seller=request.user, sample_image="").update(whatsapp=number)
    elif action == "logout":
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
            with transaction.atomic():
                member.save()
                Contact.objects.create(user=member, whatsapp=number)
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
    fields = request.POST.copy()
    fields["whatsapp"] = phone(request.user)
    if not fields["whatsapp"]:
        return fail(PHONE_ERROR)
    form = ListingForm(fields, request.FILES, instance=instance)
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
@transaction.atomic
def create(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Please log in."}, status=403)
    if not Shop.objects.select_for_update().filter(owner=request.user, removed=False).exists():
        return fail('Open your shop first.', 403)
    return save_item(request)


@require_POST
@transaction.atomic
def change(request, pk, action):
    user = request.user
    if not user.is_authenticated:
        return fail("Sign in first.", 403)
    item = get_object_or_404(Listing.objects.select_for_update(), pk=pk)
    shop = Shop.objects.select_for_update().filter(owner_id=item.seller_id).first()
    if (shop and shop.removed) or (item.sample_image and sample_hidden(item, hidden_samples())):
        return fail("Shop unavailable.", 409)
    deals = Deal.objects.filter(listing=item)
    if action == "save":
        if item.saved_by.filter(pk=user.pk).exists():
            item.saved_by.remove(user)
        else:
            item.saved_by.add(user)
    elif action == "buy":
        if not phone(user):
            return fail(PHONE_ERROR)
        if request.POST.get("price", str(item.price)) != str(item.price):
            return fail("The price changed. Refresh the listing before ordering.", 409)
        if item.seller == user or item.sold or item.sample_image or not item.seller.is_active:
            return fail("This item is unavailable.")
        try:
            Deal.objects.create(listing=item, buyer=user, seller=item.seller,
                                price=item.price, title=item.title, pickup=item.pickup)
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
    if action == "accept" and deal.seller == request.user and not deal.accepted:
        deal.accepted = True
        deal.save(update_fields=["accepted"])
        return JsonResponse({"ok": True})
    if action == "complete" and deal.seller == request.user and deal.buyer.is_active:
        if not deal.accepted:
            return fail("Accept this order first.", 409)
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


@require_POST
def checkout(request):
    buyer = request.user
    if not buyer.is_authenticated or not phone(buyer):
        return fail("Sign in and add a WhatsApp number to check out.", 403)
    try:
        rows = json.loads(request.POST.get("lines", ""))
        if not isinstance(rows, list) or not 1 <= len(rows) <= 50:
            raise ValueError
        cart = {r["id"]: r for r in rows}
        if len(cart) != len(rows) or any(type(k) is not int or not 0 < k <= 2**53 for k in cart):
            raise ValueError
    except (TypeError, KeyError, ValueError):
        return fail("Invalid cart.")
    demo = request.POST.get("mode") == "practice"
    receipt = uuid.uuid4().hex
    conflict = "Availability or price changed. Review your cart and retry."
    try:
        with transaction.atomic():
            items = Listing.objects.select_for_update().filter(
                pk__in=cart, sold=False, seller__is_active=True
            ).exclude(seller=buyer).order_by("pk")
            if len(items) != len(cart):
                return fail(conflict, 409)
            hidden = hidden_samples() if demo else set()
            stores = Shop.objects.select_for_update().filter(
                owner_id__in={item.seller_id for item in items}).order_by("pk")
            if any(store.removed for store in stores):
                return fail(conflict, 409)
            lines = []
            for item in items:
                if sample_hidden(item, hidden):
                    return fail(conflict, 409)
                row = cart[item.pk]
                qty = row.get("qty")
                if (bool(item.sample_image) != demo or str(item.price) != row.get("price")
                        or type(qty) is not int or not 1 <= qty <= (20 if demo else 1)):
                    return fail(conflict, 409)
                lines.append(dict(title=item.title, price=str(item.price), qty=qty, pickup=item.pickup))
            if demo:
                PracticeReceipt.objects.create(owner=buyer, code=receipt, lines=lines)
            else:
                Deal.objects.bulk_create([
                    Deal(listing=item, buyer=buyer, seller_id=item.seller_id, title=item.title,
                         price=item.price, pickup=item.pickup, receipt=receipt) for item in items
                ])
    except IntegrityError:
        return fail(conflict, 409)
    return JsonResponse({"receipt": receipt})
