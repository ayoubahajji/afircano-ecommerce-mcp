# YouCan Fast MCP v0.3.0
A single durable tool for the AFIRCANO seller workflow. No new API key.

## Required connections

See the [full AFIRCANO setup guide](../README.md#complete-setup-connect-every-mcp-to-codex). Register the official remote YouCan MCP **and** connect the local uploader/session; these are different connections. The selected store owner must approve OAuth.

```sh
# From the AFIRCANO repository root:
STORE_NAME="YOUR_STORE_NAME"
codex mcp add youcan --url https://mcp.youcan.shop
codex mcp login youcan
codex mcp add youcan_fast --env "YOUCAN_STORE_NAME=$STORE_NAME" -- node "$(pwd)/youcan-mcp/server.cjs"
npm run youcan:login
```

Sign in to the intended store in the dedicated Chrome window (port 9344). Leave it open. Use `youcan.get_store_info` to verify the OAuth identity and `youcan_run({action:"status"})` to check uploader readiness. If running via AFIRCANO advanced, set the same `YOUCAN_STORE_NAME` on the engine. [Official YouCan MCP docs](https://docs.youcan.shop/mcp/).
- The dedicated Chrome profile is used only for local uploads through YouCan's normal seller form.
- The already authorized YouCan connector is used for product and page writes. The local server cannot directly invoke the host connector; Codex executes each returned next call and passes the small observed result to advance.
- No passwords, cookies, access tokens or private browser APIs are read or exported. Profile stays in private/ (gitignored).
- Run node youcan-mcp/login.cjs to open a dedicated Chrome window. Sign in manually and keep it open. Configure YOUCAN_STORE_NAME to your store name in the MCP environment. Register with codex mcp add youcan_fast -- node "$(pwd)/youcan-mcp/server.cjs". Restart Codex. Existing AFIRCANO v0.9.2 also exposes advanced(youcan_run) without separate registration.
- Use status, then upload with four distinct local PNG/JPEG/WebP files (hero, benefits, use, offer). Use unique filename stems. If the upload outcome is uncertain, inspect the normal library before retrying. Alternative: use known hosted YouCan image URLs.
- start: name (<=60 chars), slug, price (FCFA integer), country TD/CI/BF/ML, offerLabel, hook, four hosted images keyed by role, optional FAQ and publish (default true for product tests; false for drafts).
- Execute returned connector reads/writes in order, only on the seller's authorized task. Before creating a product, verify exact slug absent (404). product_missing is for a confirmed 404, not a network error. After create or reuse, read product by slug, submit product event with id/name/slug/price/has_variants/visibility. Before page create, read current page builder schema for image, link-button, express-checkout-form, html-editor. Search exact page slug; submit page_missing only when absent. Submit page event id/slug/public_url from actual backend. Verify saved structured page via get_page_builder and submit verified page id/slug/visibility/settings/sections. Read checkout fields, verify mobile preview without placing a test order.
- The preserved layout is hero, CTA, native express checkout, benefits, use, optional FAQ, offer and closing CTA. Checkout binds the actual product ID, uses one offer and French COD copy. Published state follows publish. No store-wide settings changes.
- After interrupted creation, reconcile using slug lookup before repeating any write. Existing job state is durable. No fake result events.
- Local tests exercise real MCP stdio, job persistence, duplicate slugs, checkout binding and layout. The browser upload and new store writes have not been live-tested; no live product or page was created during development.

## Complete workflow (v0.3.0)
Use `upload_start` with `draft` (the normal brief without images) and four local files, then follow `next` until `DONE` or `CONFLICT`. `upload` alone returns hosted URLs and does not save a product or a landing page. Existing hosted URLs may be passed to `start`.
- Confirm exact product slug. If absent, check the page slug before creating a product; never duplicate a product merely because an older page points to another product ID.
- Create product with calculated positive FCFA price and four images; send `product_created` with the returned ID and read product by slug with variants and images. Send `product` with observed price, currency, variants and visibility. A newly created job-owned product with a price mismatch may get one explicit price-only `update_product` action, followed by `price_updated` and read-back. Never reprice an unrelated existing product.
- Search exact page slug. Only after absence, create a native Pages builder page from current schema. Existing binding mismatch returns CONFLICT with both IDs, not automatic overwrite.
- DONE means both saved and verified. `completion=SAVED_HIDDEN` means the page exists in Pages, but is not published. An authorized product test includes publication. New jobs save first, verify pricing and checkout binding, activate product with track_inventory:false, publish page and re-read. `activate_test` resumes an existing saved hidden job. Explicit draft stays hidden. This workflow does not create a test order.
