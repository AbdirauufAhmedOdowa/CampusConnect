from io import BytesIO
from django import forms
from PIL import Image, ImageOps
from .models import Listing


class ListingForm(forms.ModelForm):
    whatsapp = forms.CharField(max_length=16)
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
        if upload.size > 5 * 1024 * 1024 or upload.image.width * upload.image.height > 25000000:
            raise forms.ValidationError("Choose a photo under 5 MB and 25 megapixels.")
        try:
            with Image.open(upload) as image:
                image.thumbnail((1000, 1000))
                output = BytesIO()
                ImageOps.exif_transpose(image).convert("RGB").save(output, "JPEG", quality=85)
                return output.getvalue()
        except (OSError, ValueError):
            raise forms.ValidationError("Choose a valid photo.")
