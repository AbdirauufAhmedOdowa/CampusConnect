from django.contrib.auth.models import User
from django.core.management.base import BaseCommand
from django.utils import timezone
from datetime import timedelta
from market.models import Listing

# Sample sellers have no working passwords or WhatsApp contacts.
ROWS = [
    ("MacBook Air M1, 2020", 480, "Electronics", "Good", "Main Campus", "8 GB RAM and a 256 GB SSD. Includes the original charger. Minor wear on the lid."),
    ("Introduction to Algorithms", 25, "Textbooks", "Like new", "University Library", "Hardcover algorithms textbook. No missing pages or writing inside."),
    ("Wireless Headphones", 45, "Electronics", "Like new", "Main Campus", "Black over-ear headphones with a charging cable and padded ear cups."),
    ("Canvas Backpack", 18, "Fashion", "Good", "Student Center", "Green canvas backpack with a front pocket and room for a 14-inch laptop."),
    ("Scientific Calculator", 12, "Supplies", "Good", "Main Campus", "All buttons work. Includes the slide-on cover and a fresh battery."),
    ("Adjustable Desk Lamp", 15, "Dorm", "Like new", "Student Center", "Warm yellow reading lamp with an adjustable shade. Bulb included."),
    ("White Sneakers · EU 42", 22, "Fashion", "Good", "Main Campus", "Clean white low-top sneakers with green details. Worn a few times."),
    ("Tablet with Stylus", 210, "Electronics", "Good", "University Library", "Great for taking notes. Includes a stylus and charging cable."),
    ("Insulated Bottle & Mug", 10, "Other", "New", "Student Center", "Unused blue insulated bottle and matching ceramic mug."),
]


class Command(BaseCommand):
    help = "Load nine fictional campus listings without duplicating them."

    def handle(self, **options):
        for i, (title, price, category, condition, pickup, description) in enumerate(ROWS):
            username = ["Ayaan", "Omar", "Maryam", "Hassan"][i % 4] + "_demo"
            seller, new = User.objects.get_or_create(username=username)
            if new:
                seller.set_unusable_password()
                seller.save()
            if seller.has_usable_password():
                continue
            item, added = Listing.objects.get_or_create(
                sample_image=f"img/{i}.webp", seller=seller,
                defaults=dict(title=title, price=price, category=category, condition=condition,
                              description=description, pickup=pickup, whatsapp=""))
            if added:
                Listing.objects.filter(pk=item.pk).update(created=timezone.now()-timedelta(hours=2+i*5))
