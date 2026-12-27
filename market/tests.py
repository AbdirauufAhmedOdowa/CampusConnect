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
        self.seller = User.objects.create_user("seller")
        self.buyer = User.objects.create_user("buyer")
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
        signup = dict(username="visitor", password1=password, password2=password)
        self.assertEqual(self.client.post(url, signup).status_code, 200)
        self.assertEqual(self.client.get("/").context["data"]["user"], "visitor")
        self.assertEqual(self.client.post("/account/logout/").status_code, 200)
        self.assertEqual(self.client.post(url, signup).status_code, 400)
        self.assertEqual(self.client.post("/account/login/", dict(username="visitor", password=password)).status_code, 200)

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
        for visible in [False, True]:
            self.client.post(path+"sold/")
            self.assertEqual(bool(Client().get("/").context["data"]["items"]), visible)
            self.assertContains(self.client.get("/"), "Notebook")

    def test_guests(self):
        path = self.create()
        guest = Client()
        self.assertNotContains(guest.get("/"), self.fields["whatsapp"])
        self.assertEqual(guest.post("/items/new/").status_code, 403)
        self.assertEqual(guest.post(path+"save/").status_code, 403)
        self.assertEqual(guest.get(path+"delete/").status_code, 405)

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
        self.assertContains(page, '<strong>Introduction to Algorithms</strong>')
        self.assertContains(page, 'Student Marketplace in Mogadishu')
