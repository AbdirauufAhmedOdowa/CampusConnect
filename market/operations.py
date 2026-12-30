"""Marketplace authorization, recovery and reversible moderation."""

import hashlib
import os
import secrets
from datetime import timedelta

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import F, Q
from django.db.models.functions import Coalesce
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_POST

from .models import Audit, Contact, Deal, Listing, RateBucket, Report, Shop


def fail(message, status=400):
    return JsonResponse({"error": message}, status=status)


def owner(user):
    if not user.is_authenticated or not user.is_active or not user.is_superuser:
        return False
    configured = os.getenv("CAMPUS_OWNER_ID")
    return str(user.pk) == configured if configured else User.objects.filter(is_superuser=True).count() == 1


def audit(actor, kind, target, action, reason):
    Audit.objects.create(actor=str(actor), kind=kind, target=str(target), action=action, reason=reason)


def close(rows, actor, reason, status="Cancelled"):
    stamp = timezone.now()
    ids = list(rows.select_for_update().filter(status="Pending").order_by("pk").values_list("pk", flat=True))
    Deal.objects.filter(pk__in=ids).update(status=status, closedAt=stamp)
    Audit.objects.bulk_create(
        [Audit(actor=str(actor), kind="order", target=str(pk), action=status, reason=reason) for pk in ids]
    )


@transaction.atomic
def expire():
    now = timezone.now()
    rows = Deal.objects.annotate(
        requested_start=Coalesce("legacyWindow", "created"),
        accepted_start=Coalesce("acceptedAt", "legacyWindow"),
    )
    due = Q(accepted=False, requested_start__lte=now - timedelta(days=1)) | Q(
        accepted=True, accepted_start__lte=now - timedelta(days=3)
    )
    close(rows.filter(due), "system", "Pickup window ended", "Expired")


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


class Safety:
    def __init__(self, get_response):
        self.next = get_response

    def __call__(self, request):
        user = request.user
        if user.is_authenticated and request.session.get("revision", 0) != getattr(
            getattr(user, "contact", None), "revision", 0
        ):
            from django.contrib.auth import logout

            logout(request)
        if request.method == "POST":
            size = request.META.get("CONTENT_LENGTH") or "0"
            if not size.isdecimal() or len(size) > 10 or int(size) > 16 * 1024 * 1024:
                return fail("Upload too large.", 413)
            now = timezone.now()
            slot = int(now.timestamp()) // 600
            auth = request.path.startswith(("/account/", "/admin/", "/recover/"))
            subject = (
                request.META.get("REMOTE_ADDR")
                if auth or not request.user.is_authenticated
                else request.user.pk
            )
            key = digest(f"{slot}/{subject}/{auth}")
            with transaction.atomic():
                RateBucket.objects.get_or_create(key=key, defaults={"expires": now + timedelta(minutes=10)})
                if not RateBucket.objects.filter(key=key, hits__lt=40 if auth else 150).update(
                    hits=F("hits") + 1
                ):
                    return fail("Too many requests. Retry in ten minutes.", 429)
                if secrets.randbelow(100) == 0:
                    RateBucket.objects.filter(expires__lt=now).delete()
        if (
            request.path in ("/", "/api/state/", "/checkout/")
            or request.path.startswith(("/deals/", "/product/", "/manage/order/"))
            or (request.method == "POST" and request.path.startswith("/items/"))
        ):
            expire()
        return self.next(request)


@require_POST
@transaction.atomic
def recover(request):
    data = request.POST
    if data.get("action") == "issue":
        u = request.user
        if not u.is_authenticated or not u.check_password(data.get("password", "")):
            return fail("Check your current password.", 403)
        code = secrets.token_hex(24)
        Contact.objects.update_or_create(user=u, defaults={"recovery": digest(code)})
        audit(u.pk, "user", u.pk, "recovery", "Recovery code issued")
        return JsonResponse({"code": code})
    c = (
        Contact.objects.select_for_update()
        .filter(
            recovery=digest(data.get("code", "").strip()),
            user__email__iexact=data.get("email", "").strip(),
            user__is_active=True,
        )
        .first()
    )
    if not c:
        return fail("Invalid or used recovery code.", 403)
    value = data.get("password", "")
    if not 12 <= len(value) <= 128:
        return fail("Choose a password of 12–128 characters.")
    try:
        validate_password(value, c.user)
    except ValidationError as exc:
        return fail(exc.messages[0])
    c.user.set_password(value)
    c.user.save(update_fields=["password"])
    c.recovery = ""
    c.save(update_fields=["recovery"])
    audit(c.user_id, "user", c.user_id, "reset", "Recovery code redeemed")
    return JsonResponse({"ok": True})


@require_POST
@transaction.atomic
def report(request):
    actor = request.user
    if not actor.is_authenticated:
        return fail("Sign in to report.", 403)
    data = request.POST
    kind, target = data.get("kind"), data.get("target", "")
    text, level = data.get("reason", "").strip(), data.get("severity")
    if level not in ("High", "Medium", "Low") or not 8 <= len(text) <= 500:
        return fail("Choose a severity and describe the issue in 8–500 characters.")
    if kind == "support":
        target = str(actor.pk)
    elif not target.isdecimal() or len(target) > 18:
        return fail("Unknown record.", 404)
    elif kind == "listing":
        target = str(int(target))
        if (
            not Listing.objects.filter(
                pk=target,
                sample_image="",
                moderation="Active",
                hidden=False,
                seller__is_active=True,
                seller__shop__removed=False,
            )
            .exclude(seller=actor)
            .exists()
        ):
            return fail("Unknown listing.", 404)
    elif kind == "shop":
        shop = Shop.objects.filter(pk=target, removed=False).exclude(owner=actor).first()
        if not shop:
            return fail("Unknown shop.", 404)
        kind, target = "user", str(shop.owner_id)
    elif kind == "order":
        d = Deal.objects.filter(pk=target).filter(Q(buyer=actor) | Q(seller=actor)).first()
        if not d:
            return fail("Unknown order.", 404)
        kind, target = "user", str(d.buyer_id if d.seller_id == actor.pk else d.seller_id)
    else:
        return fail("Unknown report type.")
    if Report.objects.filter(
        reporter=actor, kind=kind, target=target, status__in=["Open", "Investigating"]
    ).exists():
        return fail("You already have an open report for this record.", 409)
    row = Report.objects.create(reporter=actor, kind=kind, target=target, severity=level, reason=text)
    audit(actor.pk, "report", row.pk, "filed", "New " + kind + " report")
    return JsonResponse({"ok": True})


@require_POST
@transaction.atomic
def moderate(request, kind, key, action):
    if not owner(request.user):
        return fail("Marketplace owner access required.", 403)
    actor = request.user.pk
    reason = request.POST.get("reason", "").strip()
    if not 5 <= len(reason) <= 500:
        return fail("Enter a reason of 5–500 characters.")
    from .views import SAMPLE_SHOPS, RemovedSampleShop

    if kind == "shop" and key in SAMPLE_SHOPS and action in ("remove", "restore"):
        if action == "remove":
            RemovedSampleShop.objects.get_or_create(key=key)
        else:
            RemovedSampleShop.objects.filter(key=key).delete()
    elif not key.isdecimal() or len(key) > 18:
        return fail("Unknown record.", 404)
    elif kind == "shop" and action in ("remove", "restore"):
        s = Shop.objects.select_for_update().filter(pk=key).first()
        if (
            not s
            or s.removed == (action == "remove")
            or getattr(getattr(s.owner, "contact", None), "erased", False)
        ):
            return fail("Shop unavailable or already updated.", 409)
        s.removed = action == "remove"
        s.save(update_fields=["removed"])
        if s.removed:
            close(Deal.objects.filter(seller=s.owner), actor, reason)
    elif kind == "user" and action in (
        "verify",
        "unverify",
        "suspend",
        "reactivate",
        "restrict",
        "allow",
        "anonymize",
    ):
        u = User.objects.select_for_update().filter(pk=key, is_superuser=False).first()
        if not u:
            return fail("Protected or missing account.", 403)
        c, _ = Contact.objects.select_for_update().get_or_create(user=u)
        if c.erased:
            return fail("This account has already been anonymized.", 409)
        if action in ("verify", "unverify"):
            if action == "verify" and (not c.university or request.POST.get("university") != c.university):
                return fail("Confirm the current university against student ID.", 409)
            c.verified = action == "verify"
        if action in ("restrict", "allow"):
            c.restricted = action == "restrict"
            if c.restricted:
                close(Deal.objects.filter(seller=u), actor, reason)
        if action == "anonymize" and request.POST.get("confirm") != "ANONYMIZE":
            return fail("Type ANONYMIZE to confirm.")
        if action in ("suspend", "reactivate", "anonymize"):
            u.is_active = action == "reactivate"
            c.revision += 1
            if not u.is_active:
                close(Deal.objects.filter(Q(seller=u) | Q(buyer=u)), actor, reason)
            if action == "anonymize":
                u.first_name, u.username = "Former member", "closed-" + secrets.token_hex(16)
                u.last_name = u.email = c.whatsapp = c.university = c.recovery = ""
                u.set_unusable_password()
                c.verified, c.restricted, c.erased = False, True, True
                Shop.objects.filter(owner=u).update(
                    removed=True, name="Closed " + u.username, description="", campus="", avatar=None
                )
                Listing.objects.filter(seller=u).update(
                    moderation="Removed",
                    whatsapp="",
                    description="",
                    pickup="",
                    photo=None,
                    extra1=None,
                    extra2=None,
                    title="Removed listing",
                )
                u.saved.clear()
            u.save()
        c.save()
    elif kind == "listing" and action in ("hide", "remove", "restore"):
        item = Listing.objects.select_for_update().filter(pk=key, sample_image="").first()
        if not item or not item.photo or (action == "hide" and item.moderation == "Removed"):
            return fail("Listing unavailable.", 409)
        item.moderation = {"hide": "Hidden", "remove": "Removed", "restore": "Active"}[action]
        item.save(update_fields=["moderation"])
        if action != "restore":
            close(Deal.objects.filter(listing=item), actor, reason)
    elif kind == "report" and action in ("investigate", "resolve", "dismiss"):
        if not Report.objects.filter(pk=key, status__in=["Open", "Investigating"]).update(
            status={"investigate": "Investigating", "resolve": "Resolved", "dismiss": "Dismissed"}[action]
        ):
            return fail("Report already closed.", 409)
    elif kind == "order" and action == "cancel":
        d = Deal.objects.select_for_update().filter(pk=key, status="Pending").first()
        if not d:
            return fail("Order already closed.", 409)
        close(Deal.objects.filter(pk=key), actor, reason)
        return JsonResponse({"ok": True})
    else:
        return fail("Unsupported action.")
    audit(actor, kind, key, action, reason)
    return JsonResponse({"ok": True})
