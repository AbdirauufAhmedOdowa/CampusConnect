from django.conf import settings
from django.db import models
from django.core.validators import MinValueValidator, RegexValidator
from decimal import Decimal


class Listing(models.Model):
    CATEGORIES = ["Electronics", "Textbooks", "Supplies", "Fashion", "Dorm", "Other"]
    CONDITIONS = ["New", "Like new", "Good", "Fair"]
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    title = models.CharField(max_length=80)
    price = models.DecimalField(max_digits=8, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    category = models.CharField(max_length=20, choices=[(x, x) for x in CATEGORIES])
    condition = models.CharField(max_length=15, choices=[(x, x) for x in CONDITIONS])
    pickup = models.CharField(max_length=60)
    description = models.TextField(max_length=1000)
    whatsapp = models.CharField(max_length=16, blank=True, validators=[
        RegexValidator(r"^\+?[1-9][0-9]{7,14}$", "Include your country code and use digits only.")
    ])
    # Keep small compressed uploads in the database so a deploy won't erase them.
    photo = models.BinaryField(blank=True, null=True)
    sample_image = models.CharField(max_length=32, blank=True, editable=False)
    sold = models.BooleanField(default=False)
    saved_by = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="saved", blank=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created", "-pk"]

    def __str__(self):
        return self.title


class Deal(models.Model):
    receipt = models.CharField(max_length=32, blank=True, default="")
    accepted = models.BooleanField(default=False)
    pickup = models.CharField(max_length=60, blank=True)
    listing = models.ForeignKey(Listing, on_delete=models.SET_NULL, null=True)
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="purchases", on_delete=models.CASCADE)
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="sales", on_delete=models.CASCADE)
    title = models.CharField(max_length=80)
    price = models.DecimalField(max_digits=8, decimal_places=2)
    status = models.CharField(max_length=15, default="Pending")
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-pk"]
        constraints = [models.UniqueConstraint(fields=["listing"], condition=models.Q(status__in=["Pending", "Completed"]), name="one_open_or_completed_deal")]

    def __str__(self):
        return f"{self.title} ({self.status})"


class RemovedSampleShop(models.Model):
    key = models.CharField(max_length=20, primary_key=True)


class Shop(models.Model):
    removed = models.BooleanField(default=False, editable=False)
    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="shop")
    name = models.CharField(max_length=60, unique=True)
    description = models.CharField(max_length=240, blank=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.UniqueConstraint(models.functions.Lower("name"), name="unique_shop_lower")]

    def __str__(self):
        return self.name


class Contact(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="contact")
    whatsapp = models.CharField(max_length=16, validators=[
        RegexValidator(r"^\+[1-9][0-9]{7,14}$", "Use an international phone number.")
    ])

    def __str__(self):
        return self.user.get_username()


class PracticeReceipt(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    code = models.CharField(max_length=32, unique=True)
    date = models.DateTimeField(auto_now_add=True)
    lines = models.JSONField()
