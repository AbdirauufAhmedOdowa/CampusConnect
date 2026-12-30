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
from .forms import ListingForm, compress
from .operations import owner as is_owner, audit, close
from .models import Audit, Report
from django.utils import timezone
from django.db.models import Case, When, Value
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
    admin = is_owner(user)
    uid = user.pk if signed else None
    data = dict(
        items=[],
        shops=[],
        deals=[],
        members=[],
        user="",
        admin=admin,
        email="",
        categories=Listing.CATEGORIES,
        conditions=Listing.CONDITIONS,
    )
    saved = set()
    if signed:
        c = getattr(user, "contact", None)
        data.update(
            university=getattr(c, "university", ""),
            verified=getattr(c, "verified", False),
            user=display(user),
            email=user.email,
            whatsapp=phone(user),
        )
        data["practice"] = list(
            PracticeReceipt.objects.filter(owner=user).order_by("-date").values("code", "date", "lines")
        )
        saved = set(user.saved.values_list("pk", flat=True))
        deals = Deal.objects.select_related("buyer__contact", "seller__contact", "listing").defer(
            "listing__photo", "listing__extra1", "listing__extra2"
        )
        if admin:
            data["audit"] = list(Audit.objects.order_by("-pk").values())
            data["reports"] = [
                dict(
                    id=r.pk,
                    kind=r.kind,
                    target=r.target,
                    reason=r.reason,
                    status=r.status,
                    date=r.date,
                    severity=r.severity,
                    reporter=r.reporter_id,
                )
                for r in Report.objects.order_by("-pk")
            ]
            data["members"] = [
                dict(
                    id=u.pk,
                    name=display(u),
                    email=u.email,
                    whatsapp=phone(u),
                    date=u.date_joined.isoformat(),
                    active=u.is_active,
                    admin=u.is_superuser,
                    university=getattr(getattr(u, "contact", None), "university", ""),
                    verified=getattr(getattr(u, "contact", None), "verified", False),
                    restricted=getattr(getattr(u, "contact", None), "restricted", False),
                    erased=getattr(getattr(u, "contact", None), "erased", False),
                )
                for u in User.objects.select_related("contact")
                .exclude(username__endswith="_demo", password__startswith="!")
                .order_by("-date_joined")
            ]
        else:
            deals = deals.filter(Q(buyer=user) | Q(seller=user))
        for d in deals:
            order = dict(
                id=d.pk,
                receipt=d.receipt,
                listing=d.listing_id,
                title=d.title,
                price=str(d.price),
                date=d.created.isoformat(),
                buyer=display(d.buyer),
                seller=display(d.seller),
                accepted=d.accepted,
                legacyWindow=d.legacyWindow,
                acceptedAt=d.acceptedAt,
                closedAt=d.closedAt,
                received=d.received,
                pickup=d.pickup or getattr(d.listing, "pickup", ""),
                status=d.status,
                buying=d.buyer_id == uid,
                selling=d.seller_id == uid,
            )
            if d.status == "Pending":
                if d.buyer_id == uid and d.seller.is_active:
                    order["whatsapp"] = phone(d.seller) or getattr(d.listing, "whatsapp", "")
                elif d.seller_id == uid and d.buyer.is_active:
                    order["whatsapp"] = phone(d.buyer)
            if admin:
                order["contact"] = d.buyer.email
            if admin:
                order.update(sellerId=d.seller_id, buyerId=d.buyer_id)
            data["deals"].append(order)

    hidden = hidden_samples()
    if admin:
        data["removedSamples"] = sorted(hidden)
    stores = {}
    removed_owners = set()
    if signed:
        data["tickets"] = [
            dict(id=r.pk, status=r.status, date=r.date, reason=r.reason)
            for r in Report.objects.filter(reporter=user)
        ]
    if signed and getattr(c, "restricted", False):
        removed_owners.add(uid)
    for shop in (
        Shop.objects.select_related("owner__contact")
        .annotate(has_avatar=Case(When(avatar__isnull=True, then=Value(False)), default=Value(True)))
        .defer("avatar")
    ):
        contact = getattr(shop.owner, "contact", None)
        offline = shop.removed or getattr(contact, "restricted", False) or not shop.owner.is_active
        if offline:
            removed_owners.add(shop.owner_id)
        if not admin and offline:
            continue
        store = dict(
            id=str(shop.pk),
            name=shop.name,
            description=shop.description,
            mine=shop.owner_id == uid,
            active=not offline,
            campus=shop.campus,
            publicChat=shop.public_chat,
            avatar=f"/avatar/{shop.pk}/" if shop.has_avatar and not offline else "",
            verified=getattr(contact, "verified", False)
            and getattr(contact, "university", "") == shop.campus,
            whatsapp=phone(shop.owner) if signed and shop.public_chat else "",
        )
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
    for item in (
        Listing.objects.select_related("seller")
        .annotate(
            extra=Case(
                When(extra2__isnull=False, then=Value(2)),
                When(extra1__isnull=False, then=Value(1)),
                default=Value(0),
            )
        )
        .defer("photo", "extra1", "extra2")
    ):
        owner = item.seller_id == uid
        if (not admin and item.seller_id in removed_owners) or sample_hidden(item, hidden):
            continue
        available = (
            item.seller.is_active
            and not item.sold
            and item.seller_id not in removed_owners
            and not item.hidden
            and item.moderation == "Active"
        )
        if not admin and not owner and not available:
            continue
        store = stores.get(item.seller_id, {})
        data["items"].append(
            {
                "id": item.pk,
                "title": item.title,
                "price": str(item.price),
                "condition": item.condition,
                "category": item.category,
                "visible": available,
                "description": item.description,
                "pickup": item.pickup,
                "locked": item.pk in busy,
                "seller": store.get("name", "Campus sample"),
                "shopId": store.get("id", ""),
                "mine": owner,
                "saved": item.pk in saved,
                "sold": item.sold,
                "date": item.created.isoformat(),
                "whatsapp": store.get("whatsapp", ""),
                "extra": item.extra,
                "campus": store.get("campus", ""),
                "verified": store.get("verified", False),
                "hidden": item.hidden,
                "moderation": item.moderation,
                "sample": bool(item.sample_image),
                "image": static(item.sample_image) if item.sample_image else reverse("photo", args=[item.pk]),
            }
        )
    return data


@require_POST
def shop(request):
    if not request.user.is_authenticated:
        return fail("Sign in to open a shop.", 403)
    if not phone(request.user):
        return fail(PHONE_ERROR)
    if getattr(getattr(request.user, "contact", None), "restricted", False):
        return fail("Selling is suspended.", 403)
    campus = request.POST.get("campus", "").strip()
    if not 2 <= len(campus) <= 80:
        return fail("Check campus name.")
    try:
        avatar = compress(request.FILES.get("avatar"))
    except ValidationError as e:
        return fail(e.messages[0])
    name = " ".join(request.POST.get("name", "").split())
    description = request.POST.get("description", "").strip()
    if not 2 <= len(name) <= 60 or len(description) > 240:
        return fail("Use a shop name of 2–60 characters and a description under 241 characters.")
    try:
        with transaction.atomic():
            store, created = Shop.objects.select_for_update().get_or_create(
                owner=request.user, defaults=dict(name=name, description=description)
            )
            if store.removed:
                return fail("Only the marketplace owner can restore your shop.", 403)
            store.campus = campus
            store.name, store.description = name, description
            store.public_chat = request.POST.get("chat") == "yes"
            if avatar:
                store.avatar = avatar
            store.save()
            audit(request.user.pk, "shop", store.pk, "create" if created else "edit", "Seller updated shop")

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
    version = max(
        (static_dir / name).stat().st_mtime_ns
        for name in ("market.css", "dashboard.css", "market.js", "workspace.js", "workspace.css", "locale.js")
    )
    schema = {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "CampusConnect",
        "url": request.build_absolute_uri("/"),
    }
    if product and not product["sample"]:
        schema = {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": product["title"],
            "description": product["description"],
            "image": request.build_absolute_uri(product["image"]),
            "offers": {
                "@type": "Offer",
                "price": product["price"],
                "priceCurrency": "USD",
                "availability": "https://schema.org/" + ("OutOfStock" if product["locked"] else "InStock"),
                "url": request.build_absolute_uri(request.path),
            },
        }
    metadata = json.dumps(schema).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return render(
        request,
        "market.html",
        {"data": data, "product": product, "asset_version": version, "metadata": metadata},
    )


@never_cache
@require_GET
def state(request):
    return JsonResponse(payload(request.user))


@never_cache
@require_GET
def photo(request, pk):
    item = get_object_or_404(Listing, pk=pk, photo__isnull=False)
    if (
        not is_owner(request.user)
        and item.seller_id != request.user.pk
        and (
            item.hidden
            or item.moderation != "Active"
            or item.sold
            or not item.seller.is_active
            or Shop.objects.filter(owner_id=item.seller_id)
            .filter(Q(removed=True) | Q(owner__contact__restricted=True))
            .exists()
        )
    ):
        return fail("Photo unavailable.", 404)
    image = {"1": item.extra1, "2": item.extra2}.get(request.GET.get("n"), item.photo)
    if not image:
        return fail("Photo unavailable.", 404)
    return HttpResponse(bytes(image), content_type="image/jpeg")


@never_cache
@require_GET
def avatar(request, pk):
    shop = get_object_or_404(
        Shop,
        pk=pk,
        removed=False,
        owner__is_active=True,
        owner__contact__restricted=False,
        avatar__isnull=False,
    )
    return HttpResponse(bytes(shop.avatar), content_type="image/jpeg")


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
        if (
            not 12 <= len(new) <= 128
            or not re.search(r"[A-Za-z]", new)
            or not re.search(r"[0-9]", new)
            or new == request.POST.get("old_password")
        ):
            return fail("Choose a new password of 12–128 characters including letters and numbers.")
        form = PasswordChangeForm(request.user, request.POST)
        if not form.is_valid():
            return fail(str(next(iter(form.errors.values()))[0]))
        member = form.save()
        Contact.objects.filter(user=member).update(recovery="")
        audit(member.pk, "user", member.pk, "password", "Password changed")
        update_session_auth_hash(request, member)
        return JsonResponse({"ok": True})
    if action == "profile":
        if not request.user.is_authenticated:
            return fail("Sign in first.", 403)
        with transaction.atomic():
            university = request.POST.get("university", "").strip()
            if len(university) > 80:
                return fail("Check university.")
            contact, _ = Contact.objects.update_or_create(user=request.user, defaults={"whatsapp": number})
            if university and university != contact.university:
                contact.university, contact.verified = university, False
                contact.save()
            audit(request.user.pk, "user", request.user.pk, "profile", "Profile updated")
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
        request.session["revision"] = getattr(getattr(form.get_user(), "contact", None), "revision", 0)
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
    if (form.cleaned_data["extra1"] and not form.cleaned_data["image"]) or (
        form.cleaned_data["extra2"] and not form.cleaned_data["extra1"]
    ):
        return fail("Choose the first photo, then the second and third.")
    if form.cleaned_data["image"]:
        item.photo = form.cleaned_data["image"]
        item.sample_image = ""
        item.extra1, item.extra2 = form.cleaned_data["extra1"], form.cleaned_data["extra2"]
    item.save()
    audit(request.user.pk, "listing", item.pk, "edit" if instance else "create", "Seller saved item")
    return JsonResponse({"id": item.pk})


@require_POST
@transaction.atomic
def create(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Please log in."}, status=403)
    if (
        not Shop.objects.select_for_update()
        .filter(owner=request.user, removed=False, owner__contact__restricted=False)
        .exists()
    ):
        return fail("Open your shop first.", 403)
    if not Shop.objects.filter(owner=request.user).exclude(campus="").exists():
        return fail("Save your university under Edit shop before posting.")
    if Listing.objects.filter(seller=request.user, moderation="Active").count() >= 40:
        return fail("You can keep up to 40 listings.")
    return save_item(request)


@require_POST
@transaction.atomic
def change(request, pk, action):
    user = request.user
    if not user.is_authenticated:
        return fail("Sign in first.", 403)
    item = get_object_or_404(Listing.objects.select_for_update(), pk=pk)
    shop = Shop.objects.select_for_update().filter(owner_id=item.seller_id).first()
    if (
        item.moderation != "Active"
        or (not item.sample_image and not shop)
        or (shop and (shop.removed or getattr(getattr(shop.owner, "contact", None), "restricted", False)))
        or (item.sample_image and sample_hidden(item, hidden_samples()))
    ):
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
        if request.POST.get("price") != str(item.price):
            return fail("The price changed. Refresh the listing before ordering.", 409)
        if not User.objects.select_for_update().filter(pk=user.pk, is_active=True).exists():
            return fail("Account unavailable.", 403)
        if (
            not item.sample_image
            and not User.objects.select_for_update()
            .filter(pk=item.seller_id, is_active=True, contact__restricted=False)
            .exists()
        ):
            return fail("Seller unavailable.", 409)
        if item.hidden or item.seller == user or item.sold or item.sample_image or not item.seller.is_active:
            return fail("This item is unavailable.")
        try:
            deal = Deal.objects.create(
                receipt=uuid.uuid4().hex,
                listing=item,
                buyer=user,
                seller=item.seller,
                price=item.price,
                title=item.title,
                pickup=item.pickup,
            )
            audit(user.pk, "order", deal.pk, "Requested", "Reservation requested")
        except IntegrityError:
            return fail("Already reserved.", 409)

    elif item.seller != user:
        return fail("Only the seller can change this listing.", 403)
    elif action == "delete":
        close(deals, user.pk, "Seller removed listing")
        item.moderation = "Removed"
        item.save(update_fields=["moderation"])
        audit(user.pk, "listing", pk, "remove", "Seller removed listing")
    elif deals.filter(status__in=["Pending", "Completed"]).exists():
        return fail("Resolve the order first. Completed sales cannot be changed.", 409)
    elif action == "edit":
        return save_item(request, item)
    elif action in ("hide", "show"):
        item.hidden = action == "hide"
        item.save(update_fields=["hidden"])
        audit(user.pk, "listing", pk, action, "Seller changed visibility")
    elif action == "sold":
        item.sold = not item.sold
        item.save(update_fields=["sold"])
        audit(user.pk, "listing", pk, "sold" if item.sold else "relist", "Offline sale status")
    else:
        return fail("Unknown action.")
    return JsonResponse({"ok": True})


@require_POST
@transaction.atomic
def deal_action(request, pk, action):
    if not request.user.is_authenticated:
        return fail("Sign in first.", 403)
    deal = get_object_or_404(Deal.objects.select_for_update(), pk=pk)
    if (
        action == "receive"
        and deal.buyer == request.user
        and deal.status == "Completed"
        and not deal.received
    ):
        deal.received = timezone.now()
        deal.save(update_fields=["received"])
        audit(request.user.pk, "order", pk, "received", "Buyer confirmed handover")
        return JsonResponse({"ok": True})
    if deal.status != "Pending":
        return fail("This order is closed.", 409)
    if action == "accept" and deal.seller == request.user and not deal.accepted:
        deal.accepted = True
        deal.acceptedAt = timezone.now()
        deal.save(update_fields=["accepted", "acceptedAt"])
        audit(request.user.pk, "order", pk, "Accepted", "Seller accepted request")
        return JsonResponse({"ok": True})
    if action == "complete" and deal.seller == request.user and deal.buyer.is_active:
        if not deal.accepted:
            return fail("Accept this order first.", 409)
        if not Listing.objects.filter(pk=deal.listing_id, sold=False).update(sold=True):
            return fail("Item unavailable.", 409)
        deal.status = "Completed"
    elif action == "cancel" and (request.user in (deal.buyer, deal.seller)):
        deal.status = "Cancelled"
    else:
        return fail("Action not permitted.", 403)
    deal.closedAt = timezone.now()
    deal.save(update_fields=["status", "closedAt"])
    audit(request.user.pk, "order", pk, deal.status, "Participant " + deal.status.lower() + " order")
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
            items = (
                Listing.objects.select_for_update()
                .filter(pk__in=cart, sold=False, seller__is_active=True, moderation="Active", hidden=False)
                .exclude(seller=buyer)
                .order_by("pk")
            )
            if len(items) != len(cart):
                return fail(conflict, 409)
            hidden = hidden_samples() if demo else set()
            stores = (
                Shop.objects.select_for_update()
                .filter(owner_id__in={item.seller_id for item in items})
                .order_by("pk")
            )
            if not demo and len(stores) != len({item.seller_id for item in items}):
                return fail(conflict, 409)
            if any(
                store.removed or getattr(getattr(store.owner, "contact", None), "restricted", False)
                for store in stores
            ):
                return fail(conflict, 409)
            lines = []
            for item in items:
                if sample_hidden(item, hidden):
                    return fail(conflict, 409)
                row = cart[item.pk]
                qty = row.get("qty")
                if (
                    bool(item.sample_image) != demo
                    or str(item.price) != row.get("price")
                    or type(qty) is not int
                    or not 1 <= qty <= (20 if demo else 1)
                ):
                    return fail(conflict, 409)
                lines.append(dict(title=item.title, price=str(item.price), qty=qty, pickup=item.pickup))
            if not User.objects.select_for_update().filter(pk=buyer.pk, is_active=True).exists():
                return fail("Account unavailable.", 403)
            if demo:
                PracticeReceipt.objects.create(owner=buyer, code=receipt, lines=lines)
            else:
                created = Deal.objects.bulk_create(
                    [
                        Deal(
                            listing=item,
                            buyer=buyer,
                            seller_id=item.seller_id,
                            title=item.title,
                            price=item.price,
                            pickup=item.pickup,
                            receipt=receipt,
                        )
                        for item in items
                    ]
                )
                for d in created:
                    audit(buyer.pk, "order", d.pk, "Requested", "Cart checkout")
    except IntegrityError:
        return fail(conflict, 409)
    return JsonResponse({"receipt": receipt})
