# CampusConnect 2.0 implementation and release checklist

This branch upgrades two separate applications that share the browser UI. The public ChatGPT Site uses a Worker and a D1 database. The Python project uses Django with SQLite or PostgreSQL. Publishing, database access and credentials are independent. No live release or account changes are part of this branch.

## How to review

1. Create a test database, install the Python requirements and run `python manage.py migrate`. Create a single owner with `python manage.py createsuperuser`, supplying a unique email. Run `python manage.py runserver`. Use the normal sign-in form with that email. Open [the local owner workspace](http://127.0.0.1:8000/#owner). To select one of several superusers, set `CAMPUS_OWNER_ID` to the designated active superuser's numeric ID. Multiple superusers without a selection disable owner access. The Django admin route is limited to owner login. Generic model edits would bypass the marketplace workflows.
2. Open separate browser profiles for seller and buyer. Add the university in Account, open a shop with its campus and post an item with one to three photos. Change the public chat preference under Edit shop. New shops default to private chat until an order exists.
3. From the buyer profile, reserve the item with its current price. A second request must fail. Accept on the seller side, complete after handover, then confirm receipt as buyer. Use Timeline and Notifications to inspect events. Submit a problem from a listing, shop, order timeline or Help. Reports and their statuses are under Account → Notifications.
4. Open Moderation as the owner, inspect the reporter and subject, investigate, apply a restriction if justified and close the report with a reason. Use Shops, Users or Listings → Details to remove, suspend, reactivate and restore. Open Audit log to see the result and actor. A removal does not delete receipt history. Cancelled orders stay closed on restoration. Restoring a shop leaves seller and account restrictions in force.
5. Verify a student by checking current student ID against the account and university in person. Record the check without copying the ID number or document. The badge appears when the verified university matches the shop campus. A university change resets verification. For recovery, generate a one-use code with the current password and keep it offline. Recover account accepts that code and a new password, revoking existing sessions. No email provider is connected.

## What changed

| Files | Responsibility |
| --- | --- |
| `config/settings.py`, `config/urls.py`, `market/admin.py` | Session lifetime, safety middleware, moderation and recovery routes, protected owner sign-in |
| `market/models.py`, `market/migrations/0007_marketplace.py` | Additive schema for contact and shop preferences, verification, reports, audits, timed reservations, galleries and rate counters |
| `market/operations.py`, `market/views.py` | Role and record checks, transactions, redaction, recovery, moderation, visibility, receipt confirmation and reporting |
| `market/forms.py`, `market/discovery.py` | Validate and re-encode photos, validate listing fields, omit moderated products from discovery |
| `market/management/commands/backup_market.py`, `render.yaml` | Private database snapshots and removal of automatic production sample seeding |
| `hosted/drizzle/0007_marketplace.sql`, `hosted/operations.js`, `hosted/worker.js` | Matching hosted data model and authorization, atomic batches, order audit triggers, product metadata, JPEG decoding and re-encoding |
| `hosted/build.mjs`, `hosted/package.json`, `hosted/package-lock.json`, `hosted/home.html` | Bundle JPEG support and regenerate the shared hosted shell |
| `hosted/local-db.mjs`, `hosted/preview.mjs` | Roll back failed local batches and check preview origin against the host |
| `market/templates/market.html`, `market/static/market.js`, `market/static/dashboard.css` | Hero actions, filters, product and shop pages, canonical URLs, history, gallery, seller and buyer workflows |
| `market/static/workspace.js`, `market/static/workspace.css`, `market/static/locale.js` | Owner navigation, charts, records, drill-down, audit confirmations, help, reports and Somali UI labels |
| `market/tests.py`, `market/test_operations.py`, `market/browser_checks.py` | Django regression, role isolation, rollback, recovery and real-browser checks |
| `hosted/verify.mjs`, `hosted/test-ui.mjs`, `hosted/browser_checks.py` | Compiled Worker API tests, DOM tests and real-browser flows on temporary SQLite |
| `README.md`, `RELEASE-2.md` | Setup, release, rollback and limitations |

## Business rules and statistics

- Pending represents a request. Accepted is stored as a flag on that open row. The existing unique index therefore covers both states. Only the seller can accept and complete. A buyer confirms physical receipt separately. A participant can cancel an open order, and the owner can cancel through the audited management route. Payment takes place outside CampusConnect.
- A request lasts 24 hours. Acceptance starts a 72-hour pickup window. Both migrations start a grace window for existing open records. Expiration is checked on marketplace reads and relevant writes. An idle site processes outstanding expirations at the next check. Expiration, cancellation and moderation release the reservation without undoing restrictions.
- Overview totals cover all eligible records. Each tile shows the selected period and its difference from the preceding equal period. Select a tile for all underlying rows or a chart point or data-table period for the corresponding time slice. Filters use Mogadishu dates. Weekly periods begin on the selected start date. Monthly periods follow calendar months.
- Active users are enabled accounts. Sellers have shops. Buyers have placed at least one real request. Active listings are currently available and unreserved. Activity cohorts use creation dates and current status, so the active-listings series shows when today's available items were posted. Historical inventory snapshots are unavailable. Categories count real postings. Completed value sums recorded completed lines in USD. Older completed lines without completion timestamps count in lifetime totals only. Practice receipts, sample inventory and seeded demo sellers are excluded.
- Account anonymization requires the explicit word `ANONYMIZE`. The operation disables login, scrubs the account and shop profile, removes listing photos and descriptions, clears favourites and cancels open orders. Completed transactions, receipt snapshots, previously written free text, reports and audit references remain. Review sensitive text and backup retention operationally. This is irreversible in the application.

## Checks performed on isolated data

Run from the repository root with Python 3.12, the pinned dependency ranges, Node 24 and Chromium. Install the Python package `playwright` for browser checks. Set `CHROME_BIN` if the browser executable is outside PATH. Keep production variables out of test shells.

```sh
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py collectstatic --noinput
python manage.py test market.tests market.test_operations market.browser_checks
python hosted/render_home.py
cd hosted
npm ci
node build.mjs
node scripts/validate-artifact.mjs
node verify.mjs
node test-ui.mjs
node admin-demo.mjs
python browser_checks.py
```

- All 29 Django tests passed, including browser checks at 1440 × 960 and 390 × 844. Exercised browser back, forward, refresh, Escape and direct product URLs, shop return paths, title changes, language switching, filters, chart intervals, hidden inventory, restoration and audit history.
- Worker artifact, API, simulated UI and Chromium checks passed. They covered competing buyers, stale prices, cross-account access, forged roles, shop isolation, private images, malformed uploads, reports, expiry, CSV filtering, password rotation, recovery, three-photo upload and visibility after moderation. The hosted browser script temporarily rebuilds with a random test-only claim digest, then rebuilds using the original environment.
- Tested upgrading a populated version 0006 Django SQLite database and the equivalent Worker SQLite schema. Pending and completed receipts survived both migrations. Verified a local SQLite snapshot using the backup command, an integrity check and a readback. No test wrote to a live database.

## Deployment after approval

1. The operator of the existing Site must authorize and perform the hosted deployment. First stage a private copy with a separate D1 binding named `DB`. Export the original database through the hosting operator's database snapshot/export facility, protect the export, and rehearse restoration into a disposable database. Preserve the existing owner row. Keep private deployment secrets and credentials outside Git.
2. Run the build and checks above. Apply only outstanding numbered migrations in order. For a hosted database already at 0006 the next file is `hosted/drizzle/0007_marketplace.sql`. Apply it once with the platform migration runner. Preserve trigger bodies and statement boundaries. Deploy the matching `hosted/dist/server/index.js` with the DB binding in staging. Verify D1 batch rollback, triggers, upload limits, CPU budget and the Site's embedding policy on the real hosting runtime.
3. For a new independent Worker only, set `CAMPUS_OWNER_SHA256` at build time to the digest of a unique high-entropy private key. Register the intended owner, use Account → Activate admin access, verify the single owner and rebuild without the digest. Existing owner deployments need no claim key. Never use a test activation digest for a release.
4. For Django, snapshot with `python manage.py backup_market /private/backups/cc-YYYYMMDD.sqlite3` or use a fresh `.dump` path for PostgreSQL with `pg_dump` installed. Store archives outside the checkout on encrypted storage. Schedule snapshots through the host, check retention and restore into a separate database. Configure `DEBUG=0`, a random `SECRET_KEY`, explicit `ALLOWED_HOSTS`, HTTPS, trusted proxy settings and the intended `DATABASE_URL` and `CAMPUS_OWNER_ID`. Run `python manage.py check --deploy`, `migrate` and `collectstatic --noinput` in staging. Avoid `seed` on production.
5. Confirm the intended owner and run three-role staging checks. Require release approval before switching traffic. For rollback, stop writes and restore the matching application and pre-upgrade snapshot together. Reconcile any orders placed after the snapshot before reopening. Old code ignores the new moderation flags.

## Remaining launch work

- No production publish, merge, hosted migration, real user contact or live inventory changes were made. PostgreSQL, managed D1, hosted backup restoration and deployment on the friend's Site still require staging validation. Configure scheduled backups and monitoring with the operator.
- Recruit real campus sellers, check ownership and product quality, agree on public pickup points and test a small pilot before wider promotion. Remove the practice shops through Settings for a live-only storefront.
- Review Somali copy with local speakers. Core navigation, marketplace, account, order and moderation labels and the policy text are translated. Some dynamic summaries, dialog copy, accessibility labels and server errors still use English. Notifications are in-app only. Support uses a ticket queue with status updates.
- The owner client still receives an authorized full snapshot and aggregates it locally. Validate performance at the planned scale and move reports to server aggregation and pagination for larger datasets. Review retention, policies and incident procedures before public launch. The application manages its own audit log. An independent immutable archive would require separate storage.
