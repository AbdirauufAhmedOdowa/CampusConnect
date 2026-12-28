"""Render the public shell without opening a database or exporting any user data."""
from pathlib import Path
import os
import sys

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root.parent))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
import django
django.setup()

from django.template.loader import render_to_string
from django.test import RequestFactory

request = RequestFactory().get("/", secure=True)
data = dict(items=[], shops=[], deals=[], members=[], user="", admin=False, email="", categories=[], conditions=[])
html = render_to_string("market.html", {"data": data, "asset_version": "%%BUILD%%"}, request=request)
html = "\n".join(line.rstrip() for line in html.splitlines()) + "\n"
(root / "home.html").write_text(html, encoding="utf-8")
