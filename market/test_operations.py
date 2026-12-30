import json
from datetime import timedelta
from unittest.mock import patch
from io import BytesIO

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from PIL import Image

from .models import Audit, Contact, Deal, Listing, Report, Shop


def upload():
    stream = BytesIO()
    Image.new("RGB", (460, 320), "green").save(stream, "JPEG")
    return SimpleUploadedFile("image.jpg", stream.getvalue(), "image/jpeg")


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class OperationTests(TestCase):
    def setUp(self):
        self.people = {}
        self.clients = {}
        for name in ("owner", "seller", "buyer", "outsider"):
            u = User.objects.create_user(
                name, name + "@example.com", "test-secret-123", is_superuser=name == "owner"
            )
            Contact.objects.create(user=u, whatsapp="+12025550123", university="SIMAD")
            c = Client()
            c.force_login(u)
            self.people[name] = u
            self.clients[name] = c
        self.owner, self.seller, self.buyer, self.other = self.clients.values()
        self.shop = Shop.objects.create(owner=self.people["seller"], name="Class books", campus="SIMAD")
        self.item = Listing.objects.create(
            title="Notebook",
            price="8.00",
            seller=self.people["seller"],
            photo=upload().read(),
            category="Supplies",
            condition="Good",
            pickup="Library",
            description="Unmarked lined paper",
        )
        self.buy = f"/items/{self.item.pk}/buy/"
        self.manage = f"/manage/listing/{self.item.pk}/"
        self.user = f'/manage/user/{self.people["seller"].pk}/'
        self.reason = {"reason": "In-person review"}

    def reserve(self):
        self.assertEqual(self.buyer.post(self.buy, {"price": "8.00"}).status_code, 200)
        return Deal.objects.latest("id")

    def test_owner_boundaries(self):
        for client in (self.buyer, self.seller, self.other, Client()):
            snapshot = client.get("/api/state/").json()
            for key in ("members", "reports", "audit"):
                self.assertFalse(snapshot.get(key))
            for path in (
                self.manage + "remove/",
                self.user + "verify/",
                f"/manage/shop/{self.shop.pk}/remove/",
                "/manage/order/1/cancel/",
                "/manage/report/1/dismiss/",
            ):
                self.assertEqual(client.post(path, self.reason).status_code, 403)
        self.assertEqual(
            self.other.post(
                "/shop/", {"id": self.shop.pk, "name": "New shop", "campus": "SIMAD"}
            ).status_code,
            200,
        )
        self.shop.refresh_from_db()
        self.assertEqual(self.shop.name, "Class books")
        self.assertEqual(self.owner.post(self.manage + "hide/").status_code, 400)
        with override_settings(DEBUG=False), patch.dict("os.environ", {"CAMPUS_OWNER_ID": "9999"}):
            self.assertFalse(self.owner.get("/api/state/").json()["admin"])
        csrf = Client(enforce_csrf_checks=True)
        csrf.force_login(self.people["owner"])
        self.assertEqual(csrf.post(self.manage + "hide/", self.reason).status_code, 403)

    def test_report_visibility_and_rollback(self):
        d = self.reserve()
        self.assertEqual(
            self.other.post(
                "/report/", dict(kind="order", target=d.pk, severity="High", reason="Misleading description")
            ).status_code,
            404,
        )
        form = dict(kind="listing", target=self.item.pk, severity="High", reason="Misleading description")
        self.assertEqual(self.buyer.post("/report/", form).status_code, 200)
        self.assertEqual(self.buyer.post("/report/", form).status_code, 409)
        r = Report.objects.get()
        self.assertEqual(self.owner.get("/api/state/").json()["reports"][0]["severity"], "High")
        with patch("market.operations.audit", side_effect=RuntimeError("rollback")):
            with self.assertRaises(RuntimeError):
                self.owner.post(self.manage + "hide/", self.reason)
        d.refresh_from_db()
        self.assertEqual(d.status, "Pending")
        self.assertEqual(self.owner.post(self.manage + "hide/", self.reason).status_code, 200)
        d.refresh_from_db()
        self.assertEqual(d.status, "Cancelled")
        self.assertEqual(self.buyer.post(self.buy, {"price": "8.00"}).status_code, 409)
        self.assertEqual(
            self.buyer.post(
                "/checkout/", {"lines": json.dumps([dict(id=self.item.pk, price="8.00", qty=1)])}
            ).status_code,
            409,
        )
        self.assertEqual(self.seller.post(self.manage + "restore/", self.reason).status_code, 403)
        self.assertEqual(self.owner.post(self.manage + "restore/", self.reason).status_code, 200)
        self.reserve()
        self.assertEqual(self.owner.post(f"/manage/report/{r.pk}/resolve/", self.reason).status_code, 200)
        self.assertTrue(Audit.objects.filter(action="resolve", actor=self.people["owner"].pk).exists())

    def test_expire_decline_complete_and_anonymize(self):
        a = self.reserve()
        self.assertEqual(self.other.post(self.buy, {"price": "8.00"}).status_code, 409)
        Deal.objects.filter(pk=a.pk).update(created=timezone.now() - timedelta(hours=25))
        b = self.reserve()
        self.seller.post(f"/deals/{b.pk}/accept/")
        Deal.objects.filter(pk=b.pk).update(acceptedAt=timezone.now() - timedelta(hours=73))
        d = self.reserve()
        self.assertEqual(Deal.objects.filter(status="Expired").count(), 2)
        endpoint = f"/deals/{d.pk}/"
        self.assertEqual(self.owner.post(endpoint + "cancel/").status_code, 403)
        for action, client in [("accept", self.seller), ("complete", self.seller), ("receive", self.buyer)]:
            self.assertEqual(client.post(endpoint + action + "/").status_code, 200)
        self.assertEqual(self.other.post(endpoint + "receive/").status_code, 409)
        self.assertEqual(self.owner.post(self.user + "anonymize/", self.reason).status_code, 400)
        self.assertEqual(
            self.owner.post(self.user + "anonymize/", dict(self.reason, confirm="ANONYMIZE")).status_code, 200
        )
        d.refresh_from_db()
        self.assertTrue(d.receipt and d.received and d.closedAt)
        self.assertEqual(d.status, "Completed")
        self.assertFalse(d.seller.email)
        self.assertFalse(self.seller.get("/api/state/").json()["user"])
        self.assertEqual(self.buyer.get("/api/state/").json()["deals"][0]["receipt"], d.receipt)

    def test_verification_suspension_and_session_revocation(self):
        self.assertEqual(
            self.owner.post(self.user + "verify/", dict(self.reason, university="SIMAD")).status_code, 200
        )
        self.assertTrue(Client().get("/api/state/").json()["items"][0]["verified"])
        self.seller.post("/account/profile/", {"whatsapp": "+12025550123", "university": "Other"})
        self.assertFalse(Client().get("/api/state/").json()["items"][0]["verified"])
        d = self.reserve()
        self.owner.post(self.user + "restrict/", self.reason)
        d.refresh_from_db()
        self.assertEqual(d.status, "Cancelled")
        self.assertFalse(self.buyer.get("/api/state/").json()["items"])
        self.assertEqual(self.seller.post("/shop/", {"name": "Reopen"}).status_code, 403)
        self.owner.post(self.user + "allow/", self.reason)
        self.owner.post(self.user + "suspend/", self.reason)
        self.owner.post(self.user + "reactivate/", self.reason)
        self.assertFalse(self.seller.get("/api/state/").json()["user"])
        self.assertEqual(
            self.seller.post(
                "/account/login/", {"email": "seller@example.com", "password": "test-secret-123"}
            ).status_code,
            200,
        )
        self.assertTrue(self.seller.get("/api/state/").json()["user"])

    def test_one_time_code_and_private_photos(self):
        path = f"/items/{self.item.pk}/"
        form = dict(
            title="Updated notebook",
            price="9.00",
            pickup="Library",
            description="Green notebook in good condition",
            category="Supplies",
            condition="Fair",
            image=upload(),
            extra1=upload(),
            extra2=upload(),
        )
        self.assertEqual(self.seller.post(path + "edit/", form).status_code, 200)
        self.assertEqual(self.buyer.get(path + "photo/?n=2").status_code, 200)
        self.assertEqual(self.seller.post(path + "hide/").status_code, 200)
        self.assertEqual(self.buyer.get(path + "photo/?n=2").status_code, 404)
        self.assertEqual(self.owner.get(path + "photo/?n=2").status_code, 200)
        self.assertEqual(self.seller.post(path + "show/").status_code, 200)
        code = self.seller.post("/recover/", dict(action="issue", password="test-secret-123")).json()["code"]
        fields = dict(code=code, email="seller@example.com", password="unique-6219845-test")
        self.assertEqual(Client().post("/recover/", fields).status_code, 200)
        self.assertEqual(Client().post("/recover/", fields).status_code, 403)
        self.assertFalse(self.seller.get("/api/state/").json()["user"])
