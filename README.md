# NewRockWireless — Technology & Wireless Store

A complete, dependency-free e-commerce storefront for **NewRockWireless** —
your technology, your wireless, your choice. Pure HTML/CSS/JS with the
Verdant design system — **no build step, no npm, no server required** — so
the whole site *is* the repo. Push to GitHub and enable Pages, or edit
products directly in the browser at github.com.

```
newrock-wireless/
├── index.html            # single page shell (all views rendered by JS)
├── css/styles.css        # all styling (mobile-first, Verdant palette)
├── js/
│   ├── config.js         # ← store settings + PAYMENT placeholders (fill in later)
│   ├── colors.js         # global color/feature registry + hex guessing
│   └── app.js            # routing, cart, search/sort, pagination, checkout, legal pages
├── products/
│   ├── products.json     # ← ALL product data lives here (edit on GitHub)
│   └── images/           # product photos, named "<Product Name>_<NR ID>.<ext>"
├── assets/hero.jpg       # hero background
├── tools/build_products.py  # rebuilds products.json from the source catalog
├── .nojekyll             # tells GitHub Pages to serve files as-is
└── .gitignore
```

## Run it locally

Any static server works:

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

(Opening `index.html` via `file://` also works in most browsers, but a local
server is recommended because product data is fetched with `fetch()`.)

## Deploy on GitHub Pages

1. Create a repo, push these files.
2. **Settings → Pages → Source: Deploy from a branch → `main` / `(root)`.**
3. The site is live at `https://<you>.github.io/<repo>/`. No build needed
   (`.nojekyll` is already included).

---

## Catalog overview

* **607 products** across 14 categories (Phones, Tablets, Pre-Owned Phones &
  Tablets, Headsets & Earbuds, Wireless Speakers, Smart Watches, Laptops &
  Accessories, Games & Gaming Accessories, Phone Plans, WiFi Plans, Internet
  Services, Charger, Security Camera Systems, Smart Phones & Tablets
  Accessories).
* Product IDs follow the `NR0001a` scheme; color/feature variants are
  `NR0001a`, `NR0001b`, `NR0001c`, …
* Product images are named `<Product Name>_<NR ID>` — e.g.
  `Apple iPhone 17 (256GB, Unlocked)_NR0001a.jpg` — so every image is
  self-documenting in the repo.
* Product data is sourced from the NewRockWireless catalog
  (`_dataproducts.yml` + `_products/` category folders) and converted by
  `tools/build_products.py`.

## Adding / removing / updating products (directly on GitHub)

Everything the shopper sees is driven by **`products/products.json`**.
You never need to touch HTML or JS to manage the catalog.

### Add a product

1. Drop the photo(s) into `products/images/` using the naming convention
   `Apple iPhone 17 (256GB, Unlocked)_NR0001a.jpg`, `…_NR0001b.jpg`, …
2. In `products/products.json`, append an object to the `products` array
   (copy an existing one as a template). Commit. Done — it appears in the grid,
   search, and pagination automatically.

### Remove a product

Delete its object from the `products` array (and optionally its images).

### Update a product

Edit any field in place — price, name, badge, description, variants.

### Field reference

| Field         | Type     | Notes |
|---------------|----------|-------|
| `id`          | string   | Unique, e.g. `NR0001a`. Used in URLs (`#/product/NR0001a`) and search. |
| `name`        | string   | Product title. |
| `category`    | string   | Phones, Tablets, Audio, … (free-form; used by search). |
| `price`       | number   | Displayed "from" price — keep it the **lowest variant price**. |
| `currency`    | string   | `USD`. |
| `badge`       | string\|null | Optional corner tag: `New`, `Pro`, `Best Value`, `Editor's Choice`. |
| `image`       | string   | Default card image, e.g. `products/images/Apple iPhone 17 (256GB, Unlocked)_NR0001a.jpg`. |
| `variants`    | array    | One entry per color/feature: `{ "id", "color", "price", "image", "hex"? }`. |
| `description` | string   | **HTML** — `<p>`, `<ul>`, `<ol>`, `<li>`, `<h4>`, `<blockquote>`, `<strong>` all keep their formatting on the product page (bullets, numbering, indentation preserved). |

Variant notes:

* `variants[].price` is optional — if omitted, the product-level price is used.
* `variants[].hex` is optional. If you supply it, it wins. If you **don't**,
  the site guesses the closest color automatically (see below).
* A product with one variant still shows its swatch; multiple variants become
  clickable color circles on the card **and** on the detail page.

### Colors & features registry (`js/colors.js`)

* `COLOR_LIBRARY` maps ~100 known color names to hex values.
* **New colors are merged automatically**: at startup the site scans every
  variant in `products.json` and registers any color it hasn't seen before.
* If a color name has no hex anywhere, `guessColorHex()` resolves it:
  exact match → fuzzy substring → trailing words → a deterministic pastel
  derived from the name. So an unlisted color still gets a sensible swatch.
* To add a permanent curated color, add one line to `COLOR_LIBRARY`.

### Optional: rebuild from the source catalog

`tools/build_products.py` regenerates `products.json` (and copies + renames
images) from the NewRockWireless source catalog:

```bash
pip install pyyaml
python3 tools/build_products.py
```

It reads `_dataproducts.yml` and the `_products/` category folders, assigns
`NR…a/b/c` product IDs, renames every image to
`<Product Name>_<NR ID>.<ext>`, and writes `products/products.json` with
`meta.perPage = 24` (6 rows × 4 columns on desktop).

---

## Legal pages

The six legal documents (Privacy Policy, Terms of Service, Shipping Policy,
Store Policy, Website and App Accessibility Policy, Privacy Notice for
California Residents) are embedded in `js/app.js` under `LEGAL` and rendered
with the Verdant legal-page styling. Routes:

| Route | Document |
|-------|----------|
| `#/privacy` | Privacy Policy |
| `#/terms` | Terms of Service |
| `#/shipping` | Shipping Policy |
| `#/store-policy` | Store Policy |
| `#/accessibility` | Website and App Accessibility Policy |
| `#/california-privacy` | Privacy Notice for California Residents |

To update a policy, edit the corresponding `LEGAL` entry in `js/app.js`.

## Payments (framework — fill in later)

All payment wiring lives in **`js/config.js`**. Until you replace the
`REPLACE_ME_…` values, checkout shows a helpful setup notice instead of
charging anyone — browsing, cart, and totals all work.

| Method | What to paste into `config.js` |
|--------|-------------------------------|
| **PayPal** (primary — its button is first and styled brand-blue) | PayPal **Client ID** from <https://developer.paypal.com/dashboard/applications>; set `mode` to `"sandbox"` for testing, `"live"` for real money. |
| **Venmo** | Your Venmo business username. |
| **Debit / Credit Card** | One processor's **public key** — Stripe (`pk_test_…`) or Square. The card button is a stub in `app.js → startCheckout()`; wire your processor's SDK there. |

The cart shows all three payment buttons at the bottom (PayPal logo + "Secure"
label on the primary button), with the security note and free-shipping highlight.

## Other settings (`js/config.js`)

* `taxRate` — sales tax (default `0.08875` = 8.875%).
* `shippingOriginal` — the struck-through shipping price (shipping is FREE).
* `supportEmail`, `contactEndpoint` — contact page wiring (Formspree/Getform/Basin
  endpoint, or leave as-is for demo confirmation).
* `storeName` — storefront display name (`NewRockWireless`).

## Site features at a glance

* Sticky header with live cart count; cart icon **opens on hover** with the
  custom close rules (mouse-out closes; enter-then-out closes on next exit).
* Cart survives refresh (localStorage), color-aware line items, quantity
  controls, subtotal → 8.875% tax → **FREE** shipping (pulsing badge) → total.
* **607 products, 24 per page (6 rows deep on desktop)**, 4-across grid
  (responsive down to 1 column), `prev 1 2 3 … next` pagination above the footer.
* Search + sort dropdown (price high/low, name, ID, category) above the grid.
* Product detail pages via Details button **or** clicking the product image;
  larger swatch-driven gallery; More/Less description that preserves HTML
  formatting.
* Contact page (email `newrockwirelessusa@gmail.com`, phone
  516-331-1730 / 855-948-3686, Mon–Fri 9 AM–8 PM EST, weekends 10 AM–6 PM EST),
  six legal pages, footer with social links and
  "© 2026 NewRockWireless | All rights reserved. | Built with Red, White, & Blue power."
* Mobile-first, minimalist-luxury Verdant palette (off-white `#FAF9F6`,
  charcoal `#232823`, sage `#8A9B7C`), Playfair Display + Inter via Google
  Fonts CDN, all icons inline SVG.

---

© NewRockWireless — a marketplace operated by 50StatesWirelessGroup LLC.
Product names, photography, and specifications belong to their respective
owners and are used here for demonstration only.
