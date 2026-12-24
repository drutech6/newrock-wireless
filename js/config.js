/* ============================================================
   NEWROCKWIRELESS — SITE CONFIGURATION
   ------------------------------------------------------------
   This is the ONLY file you need to touch to wire up payments,
   taxes, and the contact form. Every value below that still says
   REPLACE_ME is a framework placeholder: the site works fully
   (browsing, cart, search) but checkout will show a setup notice
   until you fill these in. See README.md, section "Payments".
   ============================================================ */

window.SITE_CONFIG = {

  /* ---- Store basics ---- */
  storeName:        "NewRockWireless",
  currency:         "USD",
  taxRate:          0.0875,        // 8.75% sales tax
  shippingOriginal: 12.00,         // shown struck-through; shipping is FREE
  supportEmail:     "newrockwirelessusa@gmail.com",

  /* ---- PayPal (PRIMARY payment method) ----
     1. Go to https://developer.paypal.com/dashboard/applications
     2. Create an app → copy the Client ID.
     3. Paste it below. mode: "sandbox" for testing, "live" for real money. */
  paypal: {
    clientId: "REPLACE_ME_PAYPAL_CLIENT_ID",
    mode:     "sandbox"            // "sandbox" | "live"
  },

  /* ---- Venmo ----
     Your Venmo business username (venmo.com/<username>).
     Checkout opens a Venmo payment request to this account. */
  venmo: {
    username: "REPLACE_ME_VENMO_USERNAME"
  },

  /* ---- Debit / Credit Card ----
     Pick ONE processor and paste its public key.
     Stripe:  https://dashboard.stripe.com/apikeys  (pk_test_... / pk_live_...)
     Square:  https://developer.squareup.com/apps
     The card button is a framework stub — see app.js startCheckout(). */
  card: {
    processor: "REPLACE_ME_stripe_or_square",
    publicKey: "REPLACE_ME_PUBLIC_KEY"
  },

  /* ---- Contact form ----
     Paste a Formspree / Getform / Basin endpoint URL, or leave as-is
     and the form will show a demo confirmation only. */
  contactEndpoint: "REPLACE_ME_form_endpoint"
};