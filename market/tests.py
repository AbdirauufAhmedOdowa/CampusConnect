from io import BytesIO

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, Client, override_settings
from PIL import Image
from .models import Listing, Contact


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class MarketTests(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user("seller", password="seller-test")
        self.buyer = User.objects.create_user("buyer", password="buyer-test")
        Contact.objects.create(user=self.seller,whatsapp="+12025550123")
        Contact.objects.create(user=self.buyer,whatsapp="+12025550124")
        self.client.force_login(self.seller)
        self.client.post("/shop/", {"name": "Book Corner","chat":"yes","campus":"SIMAD"})
        self.fields = dict(title="Notebook", price="3.50", condition="Good",
                           category="Supplies", pickup="Library", description="Unused, no missing pages",
                           whatsapp="+12025550123")

    def create(self):
        data = BytesIO()
        Image.new("RGB", (320, 200), "blue").save(data, "PNG")
        image = SimpleUploadedFile("book.png", data.getvalue(), "image/png")
        response = self.client.post("/items/new/", dict(self.fields, image=image))
        self.assertEqual(response.status_code, 200, response.content)
        return "/items/%s/" % response.json()["id"]

    def test_register_login_logout(self):
        password = "A-Test-phrase-1897"
        url = "/account/register/"
        signup = dict(name="Visitor", whatsapp="+252 61 234 5678", email="visitor@example.com", password1=password, password2=password)
        self.assertEqual(self.client.post(url, signup).status_code, 200)
        self.assertEqual(self.client.get("/").context["data"]["user"], "Visitor")
        self.assertEqual(self.client.post("/account/logout/").status_code, 200)
        self.assertEqual(self.client.post(url, signup).status_code, 400)
        self.assertEqual(self.client.post("/account/login/", dict(email="VISITOR@example.com", password=password)).status_code, 200)

    def test_contact_validation_and_updates(self):
        user = Client()
        data = dict(name="Visitor", email="v@example.com", password1="Test-Market-7481", password2="Test-Market-7481")
        for bad in ["", "abc", "+2520612345678", "+0000000000"]:
            self.assertEqual(user.post("/account/register/", dict(data, whatsapp=bad)).status_code, 400)
        self.assertFalse(User.objects.filter(email=data["email"]).exists())
        self.assertEqual(user.post("/account/register/", dict(data, whatsapp="061 234 5678")).status_code, 200)
        self.assertEqual(user.get("/api/state/").json()["whatsapp"], "+252612345678")
        self.assertEqual(user.post("/account/profile/", {"whatsapp":"bad"}).status_code, 400)
        path = self.create()
        self.client.post("/account/profile/", {"whatsapp":"+12025550126"})
        self.assertEqual(user.get("/api/state/").json()["items"][0]["whatsapp"], "+12025550126")
        self.assertNotContains(Client().get("/"), "+12025550126")
        self.assertEqual(user.post(path+"buy/", {"price":"4.00"}).status_code, 409)
        self.assertEqual(user.post(path+"buy/", {"price":"3.50"}).status_code, 200)
        order = self.client.get("/api/state/").json()["deals"][0]
        self.assertEqual(order["whatsapp"], "+252612345678")
        self.assertEqual(order["pickup"], "Library")
        self.assertEqual(user.get("/api/state/").json()["deals"][0]["whatsapp"], "+12025550126")
        url = "/deals/%s/" % order["id"]
        self.assertEqual(user.post(url+"accept/").status_code, 403)
        self.assertEqual(self.client.post(url+"accept/").status_code, 200)
        self.assertTrue(user.get("/api/state/").json()["deals"][0]["accepted"])
        self.client.post(url+"cancel/")
        self.assertFalse(user.get("/api/state/").json()["deals"][0].get("whatsapp"))

    def test_legacy_contact_required(self):
        self.buyer.contact.delete()
        path = self.create()
        self.client.force_login(self.buyer)
        self.assertEqual(self.client.post(path+"buy/", {"price":"3.50"}).status_code, 400)
        self.assertEqual(self.client.post("/shop/", {"name":"New store"}).status_code, 400)
        self.assertEqual(self.client.post("/account/profile/", {"whatsapp":"+12025550124"}).status_code, 200)
        self.assertEqual(self.client.post(path+"buy/", {"price":"3.50"}).status_code, 200)

    def test_crud(self):
        path = self.create()
        self.assertContains(self.client.get("/"), "Notebook")
        self.assertEqual(self.client.get(path+"photo/")["Content-Type"], "image/jpeg")
        self.assertEqual(self.client.post(path+"edit/", dict(self.fields, price="2.00")).status_code, 200)
        self.assertEqual(Listing.objects.get().price, 2)
        self.assertEqual(self.client.post(path+"delete/").status_code, 200)
        self.assertEqual(Listing.objects.get().moderation,"Removed")

    def test_owner_only(self):
        path = self.create()
        self.client.force_login(self.buyer)
        for action in ["edit", "sold", "delete"]:
            self.assertEqual(self.client.post(path+action+"/", self.fields).status_code, 403)
        self.assertEqual(Listing.objects.count(), 1)

    def test_save_and_unsave(self):
        path = self.create()
        self.client.force_login(self.buyer)
        for count in [1, 0]:
            self.client.post(path+"save/")
            self.assertEqual(self.buyer.saved.count(), count)

    def test_sold_and_relist(self):
        path = self.create()
        other = Client()
        other.force_login(self.buyer)
        for visible in [False, True]:
            self.client.post(path+"sold/")
            self.assertEqual(bool(other.get("/").context["data"]["items"]), visible)
            self.assertContains(self.client.get("/"), "Notebook")

    def test_guests(self):
        path = self.create()
        guest = Client()
        self.assertNotContains(guest.get("/"), self.fields["whatsapp"])
        self.assertEqual(guest.post("/items/new/").status_code, 403)
        self.assertEqual(guest.post(path+"save/").status_code, 403)
        self.assertEqual(guest.get(path+"delete/").status_code, 405)

    def test_order_permissions(self):
        path = self.create()
        buyer, outsider = Client(), Client()
        buyer.force_login(self.buyer)
        stranger = User.objects.create_user("third")
        Contact.objects.create(user=stranger,whatsapp="+12025550125")
        outsider.force_login(stranger)
        self.assertEqual(self.client.post(path+"buy/", {"price":"3.50"}).status_code, 400)
        self.assertEqual(buyer.post(path+"buy/", {"price":"3.50"}).status_code, 200)
        self.assertEqual(outsider.post(path+"buy/", {"price":"3.50"}).status_code, 409)
        self.assertEqual(self.client.post(path+"edit/", self.fields).status_code, 409)
        order = buyer.get("/api/state/").json()["deals"][0]
        self.assertTrue(order["buying"])
        url = "/deals/%s/" % order["id"]
        self.assertEqual(outsider.get("/api/state/").json()["deals"], [])
        self.assertEqual(outsider.post(url+"cancel/").status_code, 403)
        self.assertEqual(buyer.post(url+"complete/").status_code, 403)
        self.assertEqual(self.client.post(url+"complete/").status_code, 409)
        self.assertEqual(self.client.post(url+"accept/").status_code, 200)
        self.assertEqual(self.client.post(url+"complete/").status_code, 200)
        self.assertEqual(self.client.post(url+"complete/").status_code, 409)
        self.assertTrue(Listing.objects.get().sold)
        self.client.post(path+"delete/")
        sale = buyer.get("/api/state/").json()["deals"][0]
        self.assertEqual((sale["price"], sale["status"]), ("3.50", "Completed"))

    def test_roles_are_derived_from_shop_and_account(self):
        item = self.create()
        buyer = Client()
        self.assertEqual(buyer.get("/api/state/").json()["roles"], [])
        buyer.force_login(self.buyer)
        self.assertEqual(buyer.get("/api/state/").json()["roles"], ["buyer"])
        self.assertEqual(self.client.get("/api/state/").json()["roles"], ["buyer", "seller"])
        self.assertEqual(buyer.post(item+"buy/", {"price":"3.50"}).status_code, 200)
        order = buyer.get("/api/state/").json()["deals"][0]["id"]
        other = Client()
        user = User.objects.create_user("Other", password="test-other")
        Contact.objects.create(user=user, whatsapp="+12025550126")
        other.force_login(user)
        other.post("/shop/", {"campus":"SIMAD","name": "Other Store", "admin": 1, "roles": "owner"})
        snapshot = other.get("/api/state/").json()
        self.assertEqual(snapshot["roles"], ["buyer", "seller"])
        self.assertFalse(snapshot["admin"])
        self.assertEqual(snapshot["members"], [])
        self.assertEqual(snapshot["deals"], [])
        self.assertEqual(other.post(f"/deals/{order}/accept/", {"admin": 1}).status_code, 403)
        manager = Client()
        manager.force_login(User.objects.create_superuser("owner", "owner@example.com", "pw"))
        snapshot = manager.get("/api/state/").json()
        self.assertEqual(snapshot["roles"], ["buyer", "owner"])
        self.assertEqual(len(snapshot["deals"]), 1)
        self.assertEqual(manager.post(f"/deals/{order}/accept/").status_code, 403)

    def test_owner_can_remove_and_restore_one_shop(self):
        import json
        path = self.create()
        pk = int(path.split("/")[2])
        buyer, manager = Client(), Client()
        buyer.force_login(self.buyer)
        manager.force_login(User.objects.create_superuser("manager", "manager@example.com", "pw"))
        root = f"/shops/{self.seller.shop.pk}/"
        self.assertEqual(manager.get(root+"remove/").status_code, 405)
        for client in [Client(), self.client, buyer]:
            self.assertEqual(client.post(root+"remove/").status_code, 403)
        self.assertEqual(buyer.post(path+"buy/", {"price":"3.50"}).status_code, 200)
        order = buyer.get("/api/state/").json()["deals"][0]["id"]
        self.assertEqual(self.client.post(f"/deals/{order}/accept/").status_code, 200)
        self.assertEqual(manager.post(root+"remove/",{"reason":"Safety review"}).status_code, 200)
        self.assertTrue(manager.get("/api/state/").json()["shops"][0]["removed"])
        state = self.client.get("/api/state/").json()
        self.assertTrue(state["shopRemoved"])
        self.assertEqual(state["roles"], ["buyer"])
        self.assertFalse(state["shops"])
        self.assertFalse(state["items"])
        self.assertEqual(state["deals"][0]["status"], "Cancelled")
        self.assertEqual(self.client.post("/shop/", {"campus":"SIMAD","name":"Changed"}).status_code, 403)
        self.assertEqual(buyer.get(f"/product/{pk}/").status_code, 404)
        self.assertEqual(buyer.get(path+"photo/").status_code, 404)
        self.assertNotContains(Client().get("/sitemap.xml"), f"/product/{pk}/")
        lines = json.dumps([{"id":pk, "qty":1, "price":"3.50"}])
        self.assertEqual(buyer.post("/checkout/", {"lines":lines}).status_code, 409)
        self.assertEqual(self.client.post(root+"restore/").status_code, 403)
        self.assertEqual(manager.post(root+"restore/",{"reason":"Review complete"}).status_code, 200)
        self.assertEqual(buyer.get(f"/product/{pk}/").status_code, 200)
        self.assertEqual(buyer.get("/api/state/").json()["deals"][0]["status"], "Cancelled")

    def test_owner_can_hide_sample_shop(self):
        call_command("seed")
        manager = Client()
        manager.force_login(User.objects.create_superuser("manager", "manager@example.com", "pw"))
        root = "/shops/sample-tech/"
        def public_categories():
            return {i["category"] for i in Client().get("/api/state/").json()["items"]}
        self.assertIn("Electronics", public_categories())
        self.assertEqual(manager.post(root+"remove/",{"reason":"Safety review"}).status_code, 200)
        self.assertNotIn("Electronics", public_categories())
        self.assertEqual(manager.post(root+"restore/",{"reason":"Review complete"}).status_code, 200)
        self.assertIn("Electronics", public_categories())

    def test_admin_and_guests(self):
        path = self.create()
        guest = Client()
        self.assertEqual(guest.get(path+"photo/").status_code, 200)
        self.assertEqual(guest.get("/api/state/").json()["items"][0]["whatsapp"], "")
        guest.force_login(self.buyer)
        guest.post(path+"buy/", {"price":"3.50"})
        admin = Client()
        admin.force_login(User.objects.create_superuser("owner", "owner@example.com", "pw"))
        url = "/manage/user/%s/suspend/" % self.buyer.pk
        self.assertEqual(self.client.post(url).status_code, 403)
        self.assertEqual(self.client.get("/api/state/").json()["members"], [])
        self.assertEqual(len(admin.get("/api/state/").json()["members"]), 3)
        self.assertEqual(admin.post(url,{"reason":"Account review"}).status_code, 200)
        self.assertFalse(guest.get("/api/state/").json()["user"])
        self.assertEqual(self.client.get("/api/state/").json()["deals"][0]["status"], "Cancelled")
        self.assertEqual(admin.post(url.replace("suspend","reactivate"),{"reason":"Review complete"}).status_code, 200)

    def test_invalid_data(self):
        self.assertEqual(self.client.post("/items/new/", self.fields).status_code, 400)
        path = self.create()
        for bad in [dict(price="-1"), dict(title=""), dict(category="unknown"),
                    dict(image=SimpleUploadedFile("file.jpg", b"wrong", "image/jpeg"))]:
            self.assertEqual(self.client.post(path+"edit/", dict(self.fields, **bad)).status_code, 400)

    def test_csrf(self):
        c = Client(enforce_csrf_checks=True)
        c.force_login(self.seller)
        c.get("/")
        self.assertEqual(c.post("/account/logout/").status_code, 403)
        self.assertEqual(c.post("/account/logout/", HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value).status_code, 200)

    def test_public_shop_and_permissions(self):
        path = self.create()
        guest = Client()
        self.assertEqual(guest.post("/shop/", {"name":"Shop"}).status_code, 403)
        data = guest.get("/api/state/").json()
        self.assertEqual(data["items"][0]["shopId"], data["shops"][0]["id"])
        self.assertNotIn("owner", data["shops"][0])
        self.assertFalse(data["members"] or data["deals"])
        self.assertEqual(guest.post(path+"buy/", {"price":"3.50"}).status_code, 403)
        self.buyer.email = "buyer@example.com"
        self.buyer.save()
        guest.force_login(self.buyer)
        self.assertEqual(guest.post("/items/new/", self.fields).status_code, 403)
        self.assertEqual(guest.post("/shop/", {"campus":"SIMAD","name":"book corner"}).status_code, 409)
        self.assertEqual(guest.post("/shop/", {"campus":"SIMAD","name":"Supplies"}).status_code, 200)
        self.assertEqual(guest.post("/shop/", {"campus":"SIMAD","name":"My renamed shop"}).status_code, 200)
        self.assertEqual(guest.post(path+"buy/", {"price":"3.50"}).status_code, 200)
        order = self.client.get("/api/state/").json()["deals"][0]
        self.assertNotIn("contact", order)
        self.assertNotIn("sellerId", order)
        self.client.post("/deals/%s/accept/" % order["id"])
        self.client.post("/deals/%s/complete/" % order["id"])
        self.assertEqual(Client().get(path+"photo/").status_code, 404)
        guest.force_login(User.objects.create_superuser("boss", password="strongpw"))
        stats = guest.get("/api/state/").json()
        self.assertEqual(len(stats["shops"]), 2)
        self.assertEqual(stats["deals"][0]["sellerId"], self.seller.pk)
        self.assertEqual(stats["deals"][0]["buyerId"], self.buyer.pk)

    def test_product_landing(self):
        self.create()
        item = Listing.objects.get()
        path = f"/product/{item.pk}/"
        self.assertContains(Client().get(path), "<title>Notebook | CampusConnect")
        self.assertContains(Client().get("/sitemap.xml"), path)
        item.sold = True
        item.save()
        self.assertNotContains(Client().get("/sitemap.xml"), path)
        self.assertEqual(Client().get(path).status_code, 404)

    def test_change_password(self):
        data = dict(old_password="seller-test", new_password1="Passphrase-test-93841", new_password2="Passphrase-test-93841")
        url = "/account/password/"
        self.assertEqual(Client().post(url, data).status_code, 403)
        self.assertEqual(self.client.post(url, dict(data, old_password="bad")).status_code, 400)
        self.assertEqual(self.client.post(url, data).status_code, 200)
        self.seller.refresh_from_db()
        self.assertTrue(self.seller.check_password(data["new_password1"]))
        self.assertTrue(self.client.get("/api/state/").json()["user"])

    def test_seed(self):
        for _ in range(2):
            call_command("seed")
        self.assertEqual(Listing.objects.count(), 9)
        self.assertFalse(Listing.objects.first().seller.has_usable_password())



    def test_cart_atomicity_receipts_and_conflicts(self):
        from json import dumps
        for _ in range(2):
            self.create()
        rows = [dict(id=i.pk, price="3.50", qty=1) for i in Listing.objects.all()]
        checkout = lambda lines: self.client.post("/checkout/", {"lines": dumps(lines)})
        self.assertEqual(checkout(rows).status_code, 409)
        self.client.force_login(self.buyer)
        self.assertEqual(checkout(rows * 2).status_code, 400)
        self.assertEqual(checkout([rows[0], dict(rows[1], price="1")]).status_code, 409)
        self.assertFalse(self.buyer.purchases.exists())
        code = checkout(rows).json()["receipt"]
        self.assertEqual(self.buyer.purchases.filter(receipt=code).count(), 2)
        self.assertEqual(checkout(rows).status_code, 409)
        self.assertEqual(self.buyer.purchases.count(), 2)
        self.assertEqual(self.client.get("/api/state/").json()["deals"][0]["receipt"], code)
        self.assertEqual(Client().get("/api/state/").json()["deals"], [])

    def test_cart_practice_is_private(self):
        from json import dumps
        call_command("seed")
        item = Listing.objects.first()
        row = dict(id=item.pk, qty=3, price=str(item.price))
        data = dict(mode="practice", lines=dumps([row]))
        self.assertEqual(Client().post("/checkout/", data).status_code, 403)
        self.assertEqual(self.client.post("/checkout/", data).status_code, 200)
        state = self.client.get("/api/state/").json()
        self.assertEqual(state["deals"], [])
        self.assertEqual(state["practice"][0]["lines"][0]["qty"], 3)
        self.client.force_login(self.buyer)
        self.assertEqual(self.client.get("/api/state/").json()["practice"], [])


class DiscoveryTests(TestCase):
    def test_links(self):
        from xml.etree import ElementTree
        host = "https://testserver/"
        self.assertContains(self.client.get("/robots.txt", secure=True), "Sitemap: " + host + "sitemap.xml")
        xml = self.client.get("/sitemap.xml", secure=True).content
        self.assertEqual(ElementTree.fromstring(xml)[0][0].text, host)

    def test_public_html(self):
        call_command("seed")
        page = self.client.get("/", secure=True)
        self.assertContains(page, 'rel="canonical" href="https://testserver/"')
        self.assertContains(page, 'Study Book Bundle')
        self.assertContains(page, 'id="grid"')
        self.assertContains(page, 'Student Marketplace in Mogadishu')
