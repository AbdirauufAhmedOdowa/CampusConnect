from io import BytesIO

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, Client, override_settings
from PIL import Image
from .models import Listing


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class MarketTests(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user("seller", password="seller-test")
        self.buyer = User.objects.create_user("buyer", password="buyer-test")
        self.client.force_login(self.seller)
        self.fields = dict(title="Notebook", price="3.50", condition="Good",
                           category="Supplies", pickup="Library", description="Unused",
                           whatsapp="+12025550123")

    def create(self):
        data = BytesIO()
        Image.new("RGB", (32, 20), "blue").save(data, "PNG")
        image = SimpleUploadedFile("book.png", data.getvalue(), "image/png")
        response = self.client.post("/items/new/", dict(self.fields, image=image))
        self.assertEqual(response.status_code, 200, response.content)
        return "/items/%s/" % response.json()["id"]

    def test_register_login_logout(self):
        password = "A-Test-phrase-1897"
        url = "/account/register/"
        signup = dict(name="Visitor", email="visitor@example.com", password1=password, password2=password)
        self.assertEqual(self.client.post(url, signup).status_code, 200)
        self.assertEqual(self.client.get("/").context["data"]["user"], "Visitor")
        self.assertEqual(self.client.post("/account/logout/").status_code, 200)
        self.assertEqual(self.client.post(url, signup).status_code, 400)
        self.assertEqual(self.client.post("/account/login/", dict(email="VISITOR@example.com", password=password)).status_code, 200)

    def test_crud(self):
        path = self.create()
        self.assertContains(self.client.get("/"), "Notebook")
        self.assertEqual(self.client.get(path+"photo/")["Content-Type"], "image/jpeg")
        self.assertEqual(self.client.post(path+"edit/", dict(self.fields, price="2.00")).status_code, 200)
        self.assertEqual(Listing.objects.get().price, 2)
        self.assertEqual(self.client.post(path+"delete/").status_code, 200)
        self.assertFalse(Listing.objects.exists())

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
        outsider.force_login(stranger)
        self.assertEqual(self.client.post(path+"buy/").status_code, 400)
        self.assertEqual(buyer.post(path+"buy/").status_code, 200)
        self.assertEqual(outsider.post(path+"buy/").status_code, 409)
        self.assertEqual(self.client.post(path+"edit/", self.fields).status_code, 409)
        order = buyer.get("/api/state/").json()["deals"][0]
        self.assertTrue(order["buying"])
        url = "/deals/%s/" % order["id"]
        self.assertEqual(outsider.get("/api/state/").json()["deals"], [])
        self.assertEqual(outsider.post(url+"cancel/").status_code, 403)
        self.assertEqual(buyer.post(url+"complete/").status_code, 403)
        self.assertEqual(self.client.post(url+"complete/").status_code, 200)
        self.assertEqual(self.client.post(url+"complete/").status_code, 409)
        self.assertTrue(Listing.objects.get().sold)
        self.client.post(path+"delete/")
        sale = buyer.get("/api/state/").json()["deals"][0]
        self.assertEqual((sale["price"], sale["status"]), ("3.50", "Completed"))

    def test_admin_and_guests(self):
        path = self.create()
        guest = Client()
        self.assertEqual(guest.get(path+"photo/").status_code, 403)
        self.assertEqual(guest.get("/api/state/").json()["items"], [])
        guest.force_login(self.buyer)
        guest.post(path+"buy/")
        admin = Client()
        admin.force_login(User.objects.create_superuser("owner", "owner@example.com", "pw"))
        url = "/members/%s/toggle/" % self.buyer.pk
        self.assertEqual(self.client.post(url).status_code, 403)
        self.assertEqual(self.client.get("/api/state/").json()["members"], [])
        self.assertEqual(len(admin.get("/api/state/").json()["members"]), 3)
        self.assertEqual(admin.post(url).status_code, 200)
        self.assertFalse(guest.get("/api/state/").json()["user"])
        self.assertEqual(self.client.get("/api/state/").json()["deals"][0]["status"], "Cancelled")
        self.assertEqual(admin.post(url).status_code, 200)

    def test_invalid_data(self):
        self.assertEqual(self.client.post("/items/new/", self.fields).status_code, 400)
        path = self.create()
        for bad in [dict(price="-1"), dict(whatsapp="abc"), dict(title=""), dict(category="unknown"),
                    dict(image=SimpleUploadedFile("file.jpg", b"wrong", "image/jpeg"))]:
            self.assertEqual(self.client.post(path+"edit/", dict(self.fields, **bad)).status_code, 400)

    def test_csrf(self):
        c = Client(enforce_csrf_checks=True)
        c.force_login(self.seller)
        c.get("/")
        self.assertEqual(c.post("/account/logout/").status_code, 403)
        self.assertEqual(c.post("/account/logout/", HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value).status_code, 200)

    def test_seed(self):
        for _ in range(2):
            call_command("seed")
        self.assertEqual(Listing.objects.count(), 9)
        self.assertFalse(Listing.objects.first().seller.has_usable_password())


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
        self.assertNotContains(page, 'Introduction to Algorithms')
        self.assertContains(page, 'id="entry"')
        self.assertContains(page, 'Student Marketplace in Mogadishu')
