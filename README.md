# CampusConnect

A secondhand marketplace for university students. Students advertise used items, save listings and choose a campus pickup location. Buyers can contact sellers through WhatsApp. Students arrange payment and pickup themselves.

## Run on Windows

Install Python 3.12, extract the ZIP and double-click **Start-Windows.bat**. Internet access is needed to install packages. Keep the terminal open. The local address is http://127.0.0.1:8000/. Stop the server with Ctrl+C.

For manual setup run these commands from the folder containing manage.py.

```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe manage.py migrate
.venv\Scripts\python.exe manage.py seed
.venv\Scripts\python.exe manage.py runserver
```

On Linux or macOS, create the environment with `python3 -m venv .venv` and replace `.venv\Scripts\python.exe` with `.venv/bin/python`.

## Class walkthrough

1. Filter by Textbooks. Search for “Algorithms” and open the listing. Nine sample listings have fictional sellers and generated photos. Sample contacts are disabled.
2. Choose Log in, then Create account. Choose Sell an item and add a photo, price, condition, pickup location and description. For a classroom test, use a fictional number such as +12025550123. Never send a test message to a stranger.
3. Open My listings and edit the price. In a second browser profile create a buyer account, save the listing, and open Saved. The buyer can see a WhatsApp link but cannot edit the listing.
4. As the seller, mark it sold. Refresh the buyer's page to see it disappear. Relist it or delete it.
5. To demonstrate the admin dashboard, run `python manage.py createsuperuser` in an activated environment and visit http://127.0.0.1:8000/admin/. No default administrator is provided.

## How it works

- **Model** — market/models.py defines Listing. One seller can own many listings through a foreign key. The saved_by field connects many students to many listings.
- **Views and routes** — config/urls.py maps URLs to market/views.py. Django checks sessions, CSRF tokens and seller ownership before changing data.
- **Forms** — market/forms.py validates input. Pillow converts uploads to smaller JPEGs stored in the database. This is intended for a small class project.
- **Template** — market/templates/market.html renders the homepage. Django passes listing data through json_script. market/static/market.js filters, sorts and submits forms. Bootstrap, Lucide and Plus Jakarta Sans are included locally with their licenses.
- **Database** — SQLite locally, PostgreSQL when DATABASE_URL is set. The initial migration creates the listing table and its saved-items relation. The optional seed command is safe to repeat.

Run `python manage.py test` in the activated environment for the Django test suite.

## Hosting on Render

Push the project contents to your own GitHub repository with manage.py and render.yaml at its root. In Render, create a Blueprint from that repository. Review the free web service and free PostgreSQL database before applying. The build installs dependencies, collects static assets, migrates and loads sample listings. Render generates the session secret. Keep credentials and databases out of Git.

This configuration is for coursework. Free Render PostgreSQL expires after 30 days. Keep a separate copy of important data. Check the current [Render limits](https://render.com/docs/free) and [Django guide](https://render.com/docs/deploy-django) before deploying. Any registered account can see the WhatsApp numbers on active listings. Registration does not verify student status.
