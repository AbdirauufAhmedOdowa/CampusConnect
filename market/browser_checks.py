"""Run with python manage.py test market.browser_checks (requires Playwright + Chromium)."""

import os
import shutil
from django.contrib.auth.models import User
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import override_settings
from playwright.sync_api import sync_playwright, expect

from .models import Shop, Listing, Contact, Deal, Report
from .test_operations import upload


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class BrowserChecks(StaticLiveServerTestCase):
    def test_dashboard_and_navigation(self):
        password = "disposable-test-account-71"
        owner = User.objects.create_superuser("owner", "owner@example.org", password)
        seller = User.objects.create_user("seller", "seller@example.org", password)
        buyer = User.objects.create_user("buyer", "buyer@example.org", password)
        for u in [buyer, seller, owner]:
            Contact.objects.create(user=u, whatsapp="+12025550123", university="SIMAD", verified=True)
        store = Shop.objects.create(owner=seller, name="Library Exchange", campus="SIMAD")
        photo = upload().read()
        for i, title in enumerate(["Calculus textbook", "Wireless headphones", "Laptop bag"]):
            item = Listing.objects.create(
                seller=seller,
                title=title,
                price=10 + i,
                description="Gently used with no visible damage.",
                category="Textbooks" if not i else "Electronics",
                condition="Good",
                pickup="Campus library",
                photo=photo,
                extra1=photo,
            )
        Deal.objects.create(buyer=buyer, seller=seller, listing=item, price=12, title=item.title)
        Report.objects.create(
            reporter=buyer,
            kind="listing",
            target=item.pk,
            reason="Possibly misleading description",
            severity="High",
        )
        errors = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.getenv("CHROME_BIN") or shutil.which("chromium"), args=["--no-sandbox"]
            )
            for width, height in [(1440, 960), (390, 844)]:
                page = browser.new_page(viewport=dict(width=width, height=height), reduced_motion="reduce")
                page.set_default_timeout(5000)
                page.on("pageerror", lambda err: errors.append(str(err)))

                def snapshot(label):
                    if os.getenv("CC_SCREEN_DIR"):
                        page.screenshot(
                            path=os.path.join(os.environ["CC_SCREEN_DIR"], f"{label}-{width}.png")
                        )
                    self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width + 1)

                page.goto(self.live_server_url + "/")
                snapshot("home")
                page.select_option('#facets [data-field="Availability"]', "Reserved")
                expect(page.locator("#grid article")).to_have_count(1)
                page.click("nav [data-page=shops]")
                page.click("[data-store]")
                shop = self.live_server_url + "/#shop/" + str(store.pk)
                expect(page).to_have_url(shop)
                page.locator("#grid .item").first.click()
                expect(page.locator("dialog")).to_be_visible()
                self.assertIn("Laptop bag", page.title())
                url = page.url
                self.assertTrue(url.endswith(f"/product/{item.pk}/"))
                expect(page.locator(".gallery img")).to_have_count(2)
                page.go_back()
                expect(page).to_have_url(shop)
                self.assertIn(store.name, page.title())
                page.go_forward()
                expect(page.locator("dialog")).to_be_visible()
                page.reload()
                expect(page.locator("dialog")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page).to_have_url(shop)
                page.goto(url)
                expect(page.locator("dialog")).to_be_visible()
                page.click("#close")
                expect(page).to_have_url(self.live_server_url + "/")
                page.click("#account")
                page.fill("[name=email]", owner.email)
                page.fill("[name=password]", password)
                page.click("#entry .primary")
                expect(page.locator("#office h1")).to_have_text("Owner dashboard")
                snapshot("owner")
                page.select_option("[data-field=Metric]", "Top categories")
                page.select_option("[data-field=Interval]", "Weekly")
                expect(page.locator(".o-chart circle")).to_have_count(15)
                page.click('[data-kpi="Registered users"]')
                page.fill("[data-field=Search]", "seller")
                expect(page.locator("#office tbody tr")).to_have_count(1)
                snapshot("users")
                page.click("[data-section=Listings]")
                page.locator("#office tbody button").last.click()
                page.click("[data-moderate=hide]")
                page.fill("[name=reason]", "Review photos")
                page.click("#proceed")
                expect(page.locator("dialog")).to_be_hidden()
                page.click('[data-section="Audit log"]')
                expect(page.locator("tbody")).to_contain_text("Review photos")
                page.click("[data-section=Listings]")
                page.locator("#office tbody button").last.click()
                page.click("[data-moderate=restore]")
                page.fill("[name=reason]", "Review complete")
                page.click("#proceed")
                expect(page.locator("dialog")).to_be_hidden()
                page.click("#storefront")
                with page.expect_navigation():
                    page.click("#hero [data-language]")
                expect(page.locator("#heroSell")).to_have_text("Iibi alaab")
                snapshot("so")
                page.close()

            browser.close()
        self.assertEqual(errors, [])
