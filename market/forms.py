from io import BytesIO
from django import forms
from PIL import Image, ImageOps
from .models import Listing


class ListingForm(forms.ModelForm):
    whatsapp = forms.CharField(max_length=16)
    extra1 = forms.ImageField(required=False)
    extra2 = forms.ImageField(required=False)
    image = forms.ImageField(required=False)

    class Meta:
        model = Listing
        fields = ["title", "price", "condition", "category", "description", "pickup", "whatsapp"]

    def clean_image(self):
        upload = self.cleaned_data.get("image")
        if not upload:
            if not self.instance.pk:
                raise forms.ValidationError("Choose a photo.")
            return None
        return compress(upload)

    def clean_extra1(self):
        return compress(self.cleaned_data.get("extra1"))

    def clean_extra2(self):
        return compress(self.cleaned_data.get("extra2"))

    def clean_description(self):
        text = self.cleaned_data["description"]
        if len(text) < 16:
            raise forms.ValidationError("Describe the item and any wear in at least 16 characters.")
        return text

    def clean_pickup(self):
        location = self.cleaned_data["pickup"]
        if len(location) < 5 or any(x in location.lower() for x in ("http", "home address", "my house")):
            raise forms.ValidationError("Choose a public campus meeting point.")
        return location


def compress(upload):
    if not upload:
        return None
    try:
        with Image.open(upload) as image:
            if (
                upload.size > 5242880
                or image.width * image.height > 25000000
                or min(image.size) < 160
                or image.format not in ("JPEG", "PNG", "WEBP")
            ):
                raise ValueError
            image.thumbnail((1000, 1000))
            output = BytesIO()
            ImageOps.exif_transpose(image).convert("RGB").save(output, "JPEG", quality=85)
            return output.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise forms.ValidationError(
            "Use a valid JPG, PNG or WebP, at least 160px per side, under 5 MB and 25 MP."
        )
