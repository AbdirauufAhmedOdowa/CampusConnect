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

1. The public marketplace shows active listings without login. Try filtering by Textbooks, opening a product and looking through Shops. Sample shops and the nine example products are for classroom practice only.
2. Choose Open a shop, register with a name, email and unique password, then enter a shop name and description. Each account can manage one shop. Use My shop to edit it or post a product with a pickup point, price and photo. For class use a fictional phone number such as +12025550123. Signed-in users can see this number.
3. In a separate browser profile open that listing and request a purchase. Register or sign in and confirm. The seller sees the buyer's name and email under My shop, then Orders. Either person can cancel a pending request. Only the seller can complete it after payment and pickup. The app takes no payments and sends no email.
4. The buyer's Dashboard and seller's My shop show separate histories. Only confirmed orders count toward totals. Mark as sold changes availability for offline sales without recording a buyer or revenue.
5. Use an existing Django superuser or run `.\.venv\Scripts\python.exe manage.py createsuperuser` once. Sign in at http://127.0.0.1:8000/admin/ and open http://127.0.0.1:8000/#admin in the same browser. Review Accounts, Shops, All orders, Listings, Top sellers and Top buyers. Switch between total value and number of items. Open Orders on an account to see its individual history. Suspended sellers' listings are hidden and their pending orders are cancelled.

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

- **Model** — market/models.py defines Shop, Listing and Deal. A conditional uniqueness constraint prevents two open orders for one item. One seller can own many listings through a foreign key. The saved_by field connects many students to many listings.
- **Views and routes** — config/urls.py maps URLs to market/views.py. Django checks sessions, CSRF tokens and seller ownership before changing data.
- **Forms** — market/forms.py validates input. Pillow converts uploads to smaller JPEGs stored in the database. This is intended for a small class project.
- **Template** — market/templates/market.html renders the homepage. Django passes listing data through json_script. market/static/market.js filters, sorts and submits forms. Bootstrap, Lucide and Plus Jakarta Sans are included locally with their licenses.
- **Database** — SQLite locally, PostgreSQL when DATABASE_URL is set. The migrations create listings, orders and shop profiles. Existing sellers with real listings get a shop profile on upgrade. The optional seed command is safe to repeat.

Run `python manage.py test` in the activated environment for the Django test suite.

## Hosting on Render

Push the project contents to your own GitHub repository with manage.py and render.yaml at its root. In Render, create a Blueprint from that repository. Review the free web service and free PostgreSQL database before applying. The build installs dependencies, collects static assets, migrates and loads sample listings. Render generates the session secret. Keep credentials and databases out of Git.

This configuration is for coursework. Free Render PostgreSQL expires after 30 days. Keep a separate copy of important data. Check the current [Render limits](https://render.com/docs/free) and [Django guide](https://render.com/docs/deploy-django) before deploying. Any registered account can see the WhatsApp numbers on active listings. Registration does not verify student status.
