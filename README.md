# CampusConnect 2.0

See [the implementation report and deployment checklist](RELEASE-2.md) for the owner workspace, data migration, security model, test results and remaining launch work.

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
2. Choose Open a shop, register with a name, email, WhatsApp number and unique password, then enter a shop name and description. Each account can manage one shop. Use Shop dashboard to edit it or post a product with a pickup point, price and photo. For class use a fictional phone number such as +12025550123. Pre-order WhatsApp sharing is opt-in. Set the university and choose whether to enable chat.
3. In a separate browser profile open that listing and request a purchase. Register or sign in and confirm. The seller sees the buyer's name and WhatsApp number during the open order under Shop dashboard, then Orders. Either person can cancel a pending request. The seller selects Accept to confirm the reservation, then Complete after payment and pickup. The app takes no payments and sends no email.
4. The buyer's My orders and seller's Shop dashboard show separate histories. Only completed orders count toward totals. Mark as sold changes availability for offline sales without recording a buyer or revenue.
5. Use the designated Django owner or run `.\.venv\Scripts\python.exe manage.py createsuperuser` once. Sign in at http://127.0.0.1:8000/admin/ and open http://127.0.0.1:8000/#owner in the same browser. Review Users, Shops, Orders, Listings, Moderation and Audit log. Analytics ranks buyers and sellers by value or item count. Open Details to inspect individual histories. Suspended sellers' listings are hidden and their pending orders are cancelled.

## Updating a Windows Git checkout

Stop the development server with Ctrl+C, then run these commands in the CampusConnect folder. If the folder came from a ZIP, download the updated repository into a separate folder and use the first-time setup above. Keep your database backed up.

```powershell
git pull --ff-only origin main
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed
.\.venv\Scripts\python.exe manage.py runserver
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

Push the project contents to your own GitHub repository with manage.py and render.yaml at its root. In Render, create a Blueprint from that repository. Review the free web service and free PostgreSQL database before applying. The build installs dependencies, collects static assets, and migrates. Sample data is optional for local teaching. Render generates the session secret. Keep credentials and databases out of Git.

This configuration is for coursework. Free Render PostgreSQL expires after 30 days. Keep a separate copy of important data. Check the current [Render limits](https://render.com/docs/free) and [Django guide](https://render.com/docs/deploy-django) before deploying. Only shops opting into pre-order chat share WhatsApp numbers with signed-in shoppers. Student verification requires a separate in-person review.


## WhatsApp and public links

Open Account to add or change a WhatsApp number. Existing accounts can still sign in. The app requires a contact number for new registrations and when opening a shop, posting products or placing an order. Local Somali numbers beginning with 0 are converted to international format. Format validation cannot verify ownership. Only use your own number. Administrators can see registered contact information. Open orders share WhatsApp numbers between the parties. A shop can additionally enable chat before checkout. Guest listings omit phone numbers.

Chat on WhatsApp opens a message draft. Press Send in WhatsApp yourself. A chat does not reserve an item. Request purchase creates the reservation in CampusConnect. A changed price requires refresh and reconfirmation. After the seller accepts, complete the order only after pickup and payment.

Use Copy public link under Account or in the admin dashboard. Copy shop link and Copy product link share direct links. The public URL never includes an admin key or session. The admin route checks the signed-in role on the server.

## Hosted implementation

The Django app above and the Worker implementation under `hosted/` use the same UI and separate databases. The Worker uses the existing D1 binding named DB. It does not use the Django development database. With Node 24 and the Python dependencies installed, run these commands from the repository root to test the Worker locally.

```sh
python hosted/render_home.py
cd hosted
npm ci
node build.mjs
node verify.mjs
npm run test:ui
node scripts/validate-artifact.mjs
```

Run `npm run dev` from hosted for an ephemeral local SQLite preview. The build reads shared assets from market/static. Run the render command again after editing the Django template. Production hosting identifiers, account data and owner credentials are excluded. For an independent Worker instance, owner activation is disabled unless CAMPUS_OWNER_SHA256 is set at build time to a SHA-256 digest of a unique private owner key. Never commit a key or session. The Django administrator uses createsuperuser independently.

For a read-only teaching example with fictional data, run `node admin-demo.mjs` from hosted and open admin-demo.html in a browser. No credentials are needed.

## Removing a shop

In **Owner dashboard → Shops**, find the shop by name, open **Details**, choose **Remove**, record a reason and confirm. This hides its listings and cancels pending and accepted sales for this shop only. The member can still buy, and completed orders and receipts remain available. Only the marketplace owner can use **Shops → Status → Removed → Details → Restore**. Restoration keeps cancelled orders closed and does not lift an account suspension. Sample shops can be hidden and restored separately.

## Shopping cart and receipts

Open the market, choose a heart to save an item, or press Add to cart. The cart lives in browser storage. Sign in from checkout to transfer guest items and favourites to this account on the same device. Signed-in favourites and receipts are stored on the server. To share an item, choose Copy product link. Public product pages use /product/<id>/ and real available listings are included in /sitemap.xml.

For a classroom example, add the Study Book Bundle ($25) and Wireless Headphones ($45). Increase the books to two, then remove the headphones. The total goes from $70 to $95 to $50. Choose Try checkout, register or sign in and create a practice receipt. Print or save it as a PDF. Find it again under Dashboard → Receipts.

Each secondhand listing represents one item. A real cart can contain up to 50 different listings across shops. Checkout verifies current prices, active sellers and availability on the server and reserves the entire selection in a single operation. Each seller sees only their own orders. The receipt groups them for the buyer, shows their status and excludes cancelled lines from the total. It records an order, not proof of electronic payment. Practice receipts are separate and never counted as sales.

To test the shared UI against a temporary Worker database, install the development dependency with npm install in hosted and run npm run test:ui. Use Node 24 or later. Run npm run build before npm test. See PHOTOS.md for photograph sources.

## Refreshing CampusConnect

- Launch the Windows project once with Start-Windows.bat. Keep that terminal open. Save edits in VS Code, then reload the browser. Django restarts its development process automatically for ordinary Python edits. The page requests updated CSS and JavaScript after a save. Model schema changes still require migrations, and installed package changes can require a restart.
- Shopping activity is stored in the database immediately. Visible dashboards check for changes every 30 seconds and when the tab becomes visible again. The check waits while you edit a form. Refresh updates the active dashboard without losing the current section or search. A failing check shows a retry notice.
- The hosted app and the local Django project use separate databases. Refreshing does not publish local files or pull new commits. Deploy the updated hosted build for public code changes. Hosted CSS and JavaScript use an automatic version based on the built assets.
- Use the ordinary Sign in form. The same Dashboard link opens the appropriate workspace for the signed-in account.
- A saved single-use recovery code works on either implementation. Without a code, a hosted owner password reset requires an operator-only deployment change. It is restricted to an active administrator and the previous credential version. A temporary password expires in two hours and cannot issue a session before it is replaced. Keep all credentials and rotation data out of Git.

## Dashboards and access

Open `/#dashboard` after signing in. The server derives roles from the account and its shop. A link or a posted role field cannot grant access.

| Route | Access | What it shows |
| --- | --- | --- |
| `/#owner` | Marketplace owner | All accounts, shops, listings, orders, completed sales, rankings and recent activity |
| `/#seller` | Shop owner | Incoming orders for that shop, products, sales and shop settings. Opening a shop enables this view immediately. |
| `/#orders` | Any signed-in buyer | Personal orders, purchases and receipts, including when the buyer also has a shop |

The original `/#admin` bookmark still opens the owner view. Django's `/admin/` accepts owner sign-in. Direct model editing is disabled to keep changes in the audited workflows. The public site uses the hosted account database. No account secrets or database backups belong in Git.

### Check an order

1. Use two separate browser profiles. Open a shop in the first and list an item. Request that item from the second account.
2. The seller receives a Pending request. The item is reserved. The seller can accept it and arrange pickup through WhatsApp.
3. The seller chooses Complete after handing over the item and receiving payment. Cancellation before completion releases the reservation. The owner can cancel an open order for moderation. Only the selling account can accept or complete it.
4. Open Overview as the owner. Select a status to inspect those orders. Shops → Details lists incoming orders for one shop. Users → Details includes both buying and selling.
5. Use the search field, date and status filters to narrow the report. Export CSV downloads the visible order rows. Each secondhand item has its own order and a multi-item checkout shares one receipt. Reporting uses order creation time. The seven and thirty day filters use rolling periods. Only completed orders contribute to sales totals.

The owner overview shows registration, posting and order cohorts. Completed value uses recorded completion time. Audit log records sensitive actions separately. Practice transactions stay out of live shop and owner reports.

### Design references

- [Shopify roles](https://help.shopify.com/en/manual/your-account/users/roles/)
- [Dokan marketplace overview](https://dokan.co/docs/wordpress/dokan-dashboard/admin-dashboard/) and [seller reports](https://dokan.co/docs/wordpress/vendor-dashboard/reports/)
- [WooCommerce order statuses](https://woocommerce.com/document/managing-orders/order-statuses/)

CampusConnect uses in-person payment and pickup. No external checkout or payment provider is connected.
