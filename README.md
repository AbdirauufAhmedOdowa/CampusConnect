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

1. Choose **Sign up**. Enter a name, email and a new CampusConnect password. Registration starts a session automatically. Sign in with the email and password on your next visit. The address is used for login and is visible to administrators. The project does not verify inbox access or send mail.
2. Open Browse and filter by Textbooks. Search for “Algorithms”. Nine sample listings have fictional sellers and generated photos. The Examples tab shows three practice sales worth $75. Try demo purchase adds examples locally on this device. These never count toward real sales.
3. Choose Sell an item and add a photo, price, condition, pickup location and description. For a classroom test use a fictional number such as +12025550123. Open My listings to change the price.
4. In a second browser profile, create a buyer account and request the posted item. The seller can open Dashboard, refresh and confirm completion after payment and pickup. Either party may cancel a pending request. Completed orders retain the original price after listing removal. Mark as sold only changes availability for offline sales.
5. Use an existing Django superuser or run `..venvScriptspython.exe manage.py createsuperuser` once. Open http://127.0.0.1:8000/admin/ and sign in with the username. Visit the main site in that browser for the Admin tab. The directory, moderation actions and all orders are restricted to superusers.

## Updating a Windows Git checkout

Stop the development server with Ctrl+C, then run these commands in the CampusConnect folder. If the folder came from a ZIP, download the updated repository into a separate folder and use the first-time setup above. Keep your database backed up.

```powershell
git pull --ff-only origin main
..venvScriptspython.exe manage.py migrate
..venvScriptspython.exe manage.py seed
..venvScriptspython.exe manage.py runserver
```

This repository runs Django with its own database. A separate hosted preview has its own accounts, listings and administrator. Changes in one database do not sync to the other.

## How it works

- **Model** — market/models.py defines Listing and Deal. A conditional uniqueness constraint prevents two open orders for one item. One seller can own many listings through a foreign key. The saved_by field connects many students to many listings.
- **Views and routes** — config/urls.py maps URLs to market/views.py. Django checks sessions, CSRF tokens and seller ownership before changing data.
- **Forms** — market/forms.py validates input. Pillow converts uploads to smaller JPEGs stored in the database. This is intended for a small class project.
- **Template** — market/templates/market.html renders the homepage. Django passes listing data through json_script. market/static/market.js filters, sorts and submits forms. Bootstrap, Lucide and Plus Jakarta Sans are included locally with their licenses.
- **Database** — SQLite locally, PostgreSQL when DATABASE_URL is set. The initial migration creates the listing table and its saved-items relation. The optional seed command is safe to repeat.

Run `python manage.py test` in the activated environment for the Django test suite.

## Hosting on Render

Push the project contents to your own GitHub repository with manage.py and render.yaml at its root. In Render, create a Blueprint from that repository. Review the free web service and free PostgreSQL database before applying. The build installs dependencies, collects static assets, migrates and loads sample listings. Render generates the session secret. Keep credentials and databases out of Git.

This configuration is for coursework. Free Render PostgreSQL expires after 30 days. Keep a separate copy of important data. Check the current [Render limits](https://render.com/docs/free) and [Django guide](https://render.com/docs/deploy-django) before deploying. Any registered account can see the WhatsApp numbers on active listings. Registration does not verify student status.
