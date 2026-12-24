/* ============================================================
   NEWROCKWIRELESS — app.js
   Product catalogue (loaded from products/products.json),
   color/feature variant system (cards + detail pages + cart),
   cart with localStorage persistence, hover-to-open drawer
   with smart mouse-out closing, search/sort/pagination,
   hash routing (home / product detail / contact / legal),
   and the payment framework stubs.
   ============================================================ */
'use strict';

/* ---------------- helpers ---------------- */
const $  = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const money = n => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/* Recurring subscription services (internet, phone and wifi plans) are
   billed every month, so their prices carry a billing suffix:
   "/mo" on product cards and in the cart, "/month" on the details page. */
const SUB_CATEGORIES = ['Internet Services', 'Phone Plans', 'WiFi Plans'];
const isSubscription = p => !!(p && SUB_CATEGORIES.includes(p.category));
const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CFG = window.SITE_CONFIG || {};
const isPlaceholder = v => typeof v === 'string' && v.includes('REPLACE_ME');

/* ---------------- variants ---------------- */
/* A product may carry `variants: [{color, image, price, hex?}, ...]`.
   The selected color drives the card image, the detail image and the
   price. Colors resolve through the global ColorRegistry (js/colors.js),
   which auto-registers any new color name at load time and guesses a
   hex value when the product doesn't provide one. */
const variantsOf = p => (p && Array.isArray(p.variants) && p.variants.length) ? p.variants : [];
const variantOf = (p, color) => {
  const vs = variantsOf(p);
  if (!vs.length) return null;
  const k = String(color || '').trim().toLowerCase();
  return vs.find(v => String(v.color || '').trim().toLowerCase() === k) || vs[0];
};
const variantImage = (p, color) => {
  const v = variantOf(p, color);
  return (v && v.image) ? v.image : (p && p.image);
};
const variantPrice = (p, color) => {
  const v = variantOf(p, color);
  if (v && typeof v.price === 'number') return v.price;
  return p ? p.price : 0;
};
/* Each variant can carry its own id (e.g. NR0004a vs NR0004b).
   The displayed ID always follows the selected color/feature. */
const variantId = (p, color) => {
  const v = variantOf(p, color);
  return (v && v.id) ? v.id : (p ? p.id : '');
};
const minVariantPrice = p => {
  const vs = variantsOf(p);
  if (!vs.length) return p ? p.price : 0;
  return Math.min(...vs.map(v => (typeof v.price === 'number' ? v.price : p.price)));
};
const firstVariantColor = p => {
  const v = variantOf(p, null);
  return v ? v.color : null;
};
const colorHex = name => (window.ColorRegistry ? ColorRegistry.get(name) : '#8A9B7C');

/* ---------------- state ---------------- */
const CART_KEY = 'newrock_cart_v1';
// Legacy key: the original constant was corrupted to 'newro<ellipsis>t_v1'
// (a Unicode ellipsis instead of "ck"). Existing carts live under that key.
const CART_KEY_OLD = 'newro\u2026t_v1';
let PAGE_SIZE = 8;                 // products per page (meta.perPage in products.json)

let PRODUCTS = [];
let PRODUCTS_READY = null;   // promise from loadProducts(); used to re-render
                             // product routes hit by a page refresh mid-load
let cart = loadCart();             // [{id, color, qty}, ...]
let state = { page: 1, sort: 'featured', query: '', category: null, selected: {} };
let pointerInCart = false;         // for the cart hover-close logic

function loadCart() {
  try {
    let raw = localStorage.getItem(CART_KEY);
    if (raw == null && localStorage.getItem(CART_KEY_OLD) != null) {
      raw = localStorage.getItem(CART_KEY_OLD);   // one-time migration
      localStorage.setItem(CART_KEY, raw);
      localStorage.removeItem(CART_KEY_OLD);
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(i => i && i.id && i.qty > 0)
      .map(i => ({ id: i.id, color: i.color || null, qty: i.qty }));
  } catch { return []; }
}
function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

/* ---------------- DOM refs ---------------- */
const grid        = $('#product-grid');
const pagination  = $('#pagination');
const noResults   = $('#no-results');
const resultCount = $('#result-count');
const searchInput = $('#search-input');
const sortSelect  = $('#sort-select');

const cartBtn     = $('#cart-btn');
const cartBadge   = $('#cart-badge');
const cartHeadCnt = $('#cart-head-count');
const drawer      = $('#cart-drawer');
const overlay     = $('#cart-overlay');
const cartItemsEl = $('#cart-items');
const cartFooter  = $('#cart-footer');

const toastEl     = $('#toast');
let toastTimer = null;

/* ============================================================
   PRODUCTS — loaded from products/products.json at runtime,
   so catalogue data never appears in the page source.
   ============================================================ */
async function loadProducts() {
  try {
    const res = await fetch('products/products.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    PRODUCTS = Array.isArray(data.products) ? data.products : [];
    if (data.meta && Number(data.meta.perPage) > 0) PAGE_SIZE = Number(data.meta.perPage);
    // Register every color/feature site-wide; unknown names get a
    // guessed hex automatically (js/colors.js).
    PRODUCTS.forEach(p => variantsOf(p).forEach(v => {
      if (window.ColorRegistry) ColorRegistry.ensure(v.color, v.hex);
    }));
  } catch (err) {
    grid.innerHTML =
      '<p class="no-results">Could not load the product catalogue.<br>' +
      'If you opened this file directly (file://), run a local web server instead — ' +
      'see README.md “Local preview”.</p>';
    console.error('Failed to load products.json:', err);
    return;
  }
  buildCategoryMenu();
  renderProducts();
}

/* ============================================================
   SHOP CATEGORIES NAV DROPDOWN + CATEGORY FILTER
   The dropdown lists every category found in products.json,
   alphabetically. Picking one filters the grid; clicking the
   "Shop Categories" link itself resets to the Featured view.
   ============================================================ */
function buildCategoryMenu() {
  const dd = $('#shop-dropdown');
  if (!dd) return;
  const cats = [...new Set(PRODUCTS.map(p => (p.category || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const links = cats.map(c =>
    `<a href="#products" data-cat="${esc(c)}"${state.category === c ? ' class="active"' : ''}>${esc(c)}</a>`
  );
  // First entry: "All" — same destination as clicking "Shop Categories"
  links.unshift(`<a href="#products" data-cat=""${!state.category ? ' class="active"' : ''}>All</a>`);
  dd.innerHTML = links.join('');
}

/* Pick a category from the dropdown: filter the grid, Featured sort. */
function selectCategory(cat) {
  state.category = cat;
  state.query = '';
  if (searchInput) searchInput.value = '';
  state.sort = 'featured';
  if (sortSelect) sortSelect.value = 'featured';
  state.page = 1;
  renderProducts();
  goSection('products');
}

/* "Shop Categories" direct click: back to the full Featured list. */
function resetCatalogView() {
  state.category = null;
  state.query = '';
  if (searchInput) searchInput.value = '';
  state.sort = 'featured';
  if (sortSelect) sortSelect.value = 'featured';
  state.page = 1;
  renderProducts();
}

/* Category chip + active-link state, kept in sync with renderProducts. */
function updateCatChip() {
  const row = $('#cat-chip-row');
  const nameEl = $('#cat-chip-name');
  if (row) row.hidden = !state.category;
  if (nameEl && state.category) nameEl.textContent = state.category;
  $$('#shop-dropdown a[data-cat]').forEach(a => {
    const c = a.dataset.cat;
    // "All" (empty data-cat) is active when no category filter is set
    a.classList.toggle('active', c ? c === state.category : !state.category);
  });
}

/* ============================================================
   CATALOGUE RENDERING — filter, sort, paginate
   ============================================================ */
function filteredProducts() {
  let list = PRODUCTS.slice();
  if (state.category) {
    const cat = state.category.trim().toLowerCase();
    list = list.filter(p => (p.category || '').trim().toLowerCase() === cat);
  }
  const q = state.query.trim().toLowerCase();
  if (q) {
    list = list.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) ||
      variantsOf(p).some(v => String(v.color || '').toLowerCase().includes(q)));
  }
  switch (state.sort) {
    case 'price-asc':  list.sort((a, b) => minVariantPrice(a) - minVariantPrice(b)); break;
    case 'price-desc': list.sort((a, b) => minVariantPrice(b) - minVariantPrice(a)); break;
    case 'name-asc':   list.sort((a, b) => a.name.localeCompare(b.name)); break;
    case 'name-desc':  list.sort((a, b) => b.name.localeCompare(a.name)); break;
    case 'id-asc':     list.sort((a, b) => a.id.localeCompare(b.id)); break;
    default: break; // featured = file order
  }
  return list;
}

function swatchHtml(p, selectedColor, extraClass) {
  const vs = variantsOf(p);
  if (vs.length < 2) return '';
  return `
      <div class="swatches ${extraClass || ''}" role="group" aria-label="Colors for ${esc(p.name)}">` +
    vs.map(v => {
      const sel = String(v.color || '').trim().toLowerCase() === String(selectedColor || '').trim().toLowerCase();
      return `<button type="button" class="swatch${sel ? ' selected' : ''}" data-swatch="${esc(p.id)}" data-color="${esc(v.color)}" style="--sw:${colorHex(v.color)}" title="${esc(v.color)}" aria-label="${esc(v.color)}" aria-pressed="${sel}"></button>`;
    }).join('') +
    `</div>`;
}

function renderProducts() {
  const list = filteredProducts();
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (state.page > pages) state.page = pages;
  const start = (state.page - 1) * PAGE_SIZE;
  const slice = list.slice(start, start + PAGE_SIZE);

  resultCount.textContent = list.length
    ? `${list.length} product${list.length === 1 ? '' : 's'}`
    : '';
  noResults.hidden = list.length > 0;

  grid.innerHTML = slice.map(p => {
    const vs = variantsOf(p);
    const sel = state.selected[p.id] || firstVariantColor(p);
    const img = variantImage(p, sel);
    const price = variantPrice(p, sel);
    return `
    <article class="product-card" data-id="${esc(p.id)}">
      <a class="product-media" href="#/product/${encodeURIComponent(p.id)}" aria-label="View ${esc(p.name)}">
        <img src="${esc(img)}" data-card-img="${esc(p.id)}" alt="${esc(p.name)}" loading="lazy">
        <button class="quick-add" data-add="${esc(p.id)}" data-color="${esc(sel || '')}" type="button">Add to cart</button>
      </a>
      <div class="product-body">
        <span class="product-cat">${esc(p.category || '')}</span>
        <h3 class="product-name"><a href="#/product/${encodeURIComponent(p.id)}">${esc(p.name)}</a></h3>
        <span class="product-sku" data-card-sku="${esc(p.id)}">ID: ${esc(variantId(p, sel))}${vs.length > 1 ? ` · ${vs.length} colors` : ''}</span>
        ${swatchHtml(p, sel)}
        <div class="product-row">
          <span class="product-price" data-card-price="${esc(p.id)}">${money(price)}${isSubscription(p) ? '<span class="price-suffix">/mo</span>' : ''}</span>
          <button class="details-btn" data-details="${esc(p.id)}" type="button">Details</button>
        </div>
      </div>
    </article>`;
  }).join('');

  renderPagination(pages);
  updateCatChip();
}

/* Select a color on a product card: swap image + price in place
   (no page re-render, so hover state and scroll position survive). */
function selectCardVariant(id, color) {
  const p = findProduct(id);
  if (!p) return;
  state.selected[id] = color;
  const card = grid.querySelector(`.product-card[data-id="${CSS.escape(id)}"]`);
  if (!card) return;
  const img = card.querySelector(`[data-card-img="${CSS.escape(id)}"]`);
  if (img) img.src = variantImage(p, color);
  const price = card.querySelector(`[data-card-price="${CSS.escape(id)}"]`);
  if (price) price.innerHTML = money(variantPrice(p, color)) + (isSubscription(p) ? '<span class="price-suffix">/mo</span>' : '');
  // The displayed ID follows the selected color/feature (variants carry
  // their own ids, e.g. NR0004a vs NR0004b).
  const sku = card.querySelector('[data-card-sku]');
  if (sku) {
    const vs = variantsOf(p);
    sku.textContent = 'ID: ' + variantId(p, color) + (vs.length > 1 ? ` · ${vs.length} colors` : '');
  }
  const add = card.querySelector('[data-add]');
  if (add) add.dataset.color = color || '';
  card.querySelectorAll('.swatch[data-swatch]').forEach(sw => {
    const sel = sw.dataset.color === color;
    sw.classList.toggle('selected', sel);
    sw.setAttribute('aria-pressed', String(sel));
  });
}

function renderPagination(pages) {
  if (pages <= 1) { pagination.innerHTML = ''; return; }
  const cur = state.page;
  const prevIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>';
  const nextIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>';
  let html = `<button class="page-btn" data-page="${cur - 1}" ${cur === 1 ? 'disabled' : ''} aria-label="Previous page">${prevIcon} Prev</button>`;

  /* Numbered pager: "< Prev  1 2 3 4 5 ... xx  Next >"
     - up to 5 page numbers visible at a time
     - the visible window slides with every Prev/Next click
     - when the total exceeds 5 pages, an ellipsis + the last page
       number is appended (plus a "1 ..." jump-back once the window
       has slid past the first page). */
  let nums = [];
  if (pages <= 5) {
    for (let i = 1; i <= pages; i++) nums.push(i);
  } else {
    const start = Math.min(Math.max(cur - 2, 1), pages - 4);
    for (let i = start; i < start + 5; i++) nums.push(i);
  }
  const first = nums[0];
  const last = nums[nums.length - 1];
  if (pages > 5 && first > 1) {
    html += `<button class="page-btn" data-page="1" aria-label="Go to page 1">1</button>`;
    if (first > 2) html += `<span class="page-gap" aria-hidden="true">&hellip;</span>`;
  }
  for (const n of nums) {
    html += `<button class="page-btn ${n === cur ? 'current' : ''}" data-page="${n}" aria-label="Page ${n}" ${n === cur ? 'aria-current="page"' : ''}>${n}</button>`;
  }
  if (pages > 5 && last < pages) {
    html += `<span class="page-gap" aria-hidden="true">&hellip;</span>`;
    html += `<button class="page-btn" data-page="${pages}" aria-label="Go to last page, page ${pages}">${pages}</button>`;
  }

  html += `<button class="page-btn" data-page="${cur + 1}" ${cur === pages ? 'disabled' : ''} aria-label="Next page">Next ${nextIcon}</button>`;
  pagination.innerHTML = html;
}

/* ============================================================
   CART — lines are keyed by product id + selected color
   ============================================================ */
const findProduct = id => PRODUCTS.find(p => p.id === id);
const lineKey = (id, color) => id + '|' + (color || '');
const cartCount = () => cart.reduce((n, i) => n + i.qty, 0);
const cartSubtotal = () => cart.reduce((s, i) => {
  const p = findProduct(i.id); return p ? s + variantPrice(p, i.color) * i.qty : s;
}, 0);

function addToCart(id, color, qty = 1) {
  const p = findProduct(id);
  const c = (color && variantsOf(p).length) ? color : firstVariantColor(p);
  const line = cart.find(i => lineKey(i.id, i.color) === lineKey(id, c));
  if (line) line.qty += qty; else cart.push({ id, color: c, qty });
  saveCart(); renderCart(); updateBadge(); refreshFullCart();
  showToast(`Added <strong>${esc(p ? p.name : id)}</strong>${c ? ` — ${esc(c)}` : ''} to cart`);
}
function setQty(id, color, qty) {
  const key = lineKey(id, color);
  const line = cart.find(i => lineKey(i.id, i.color) === key);
  if (!line) return;
  line.qty = qty;
  if (line.qty <= 0) cart = cart.filter(i => lineKey(i.id, i.color) !== key);
  saveCart(); renderCart(); updateBadge(); refreshFullCart();
}
function removeFromCart(id, color) {
  const key = lineKey(id, color);
  cart = cart.filter(i => lineKey(i.id, i.color) !== key);
  saveCart(); renderCart(); updateBadge(); refreshFullCart();
}

function updateBadge() {
  const n = cartCount();
  cartBadge.hidden = n === 0;
  cartBadge.textContent = n > 99 ? '99+' : n;
  cartBtn.setAttribute('aria-label', n ? `Open cart (${n} items)` : 'Open cart');
}

function renderCart() {
  const n = cartCount();
  cartHeadCnt.textContent = n ? `— ${n} item${n === 1 ? '' : 's'}` : '';
  cartFooter.hidden = cart.length === 0;

  // "And N more items…" note — shown just below the 4th (last visible)
  // product image when the cart holds more than 4 products.
  const moreNote = $('#cart-more-note');
  if (moreNote) {
    const extra = cart.length - 4;
    if (extra > 0) {
      moreNote.hidden = false;
      moreNote.textContent = `And “${extra}” more items`;
    } else {
      moreNote.hidden = true;
    }
  }

  if (cart.length === 0) {
    cartItemsEl.innerHTML = `
      <div class="cart-empty">
        <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.8" cy="20.6" r="1.5"/><circle cx="17.6" cy="20.6" r="1.5"/><path d="M2 3.5h2.4L5.4 8"/><path d="M5.4 8h16.1l-2.2 9.9H8.4L5.4 8z"/></svg>
        <p>Your cart is empty.</p>
        <button class="btn btn-outline" id="empty-continue" type="button" style="margin-top:1rem">Browse the collection</button>
      </div>`;
    const b = $('#empty-continue');
    if (b) b.addEventListener('click', () => { closeCart(); goSection('products'); });
    return;
  }

  cartItemsEl.innerHTML = cart.map(line => {
    const p = findProduct(line.id);
    if (!p) return '';
    const color = line.color && variantsOf(p).length ? line.color : firstVariantColor(p);
    const chip = color
      ? `<span class="ci-color"><i style="background:${colorHex(color)}"></i>${esc(color)}</span>`
      : '';
    return `
    <div class="cart-item" data-id="${esc(p.id)}" data-color="${esc(color || '')}">
      <a href="#/product/${encodeURIComponent(p.id)}" title="View ${esc(p.name)}"><img src="${esc(variantImage(p, color))}" alt="${esc(p.name)}"></a>
      <div>
        <a class="ci-name" href="#/product/${encodeURIComponent(p.id)}">${esc(p.name)}</a>
        <span class="ci-id">${esc(variantId(p, color))}</span>
        ${chip}
        <div class="ci-controls">
          <span class="ci-qty">
            <button data-act="dec" aria-label="Decrease quantity">−</button>
            <span>${line.qty}</span>
            <button data-act="inc" aria-label="Increase quantity">+</button>
          </span>
          <span class="ci-price">${money(variantPrice(p, color) * line.qty)}</span>
        </div>
      </div>
      <button class="ci-remove" data-act="remove" aria-label="Remove ${esc(p.name)}">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0l.8 12a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9L16 7"/></svg>
      </button>
    </div>`;
  }).join('');

  // Totals — subtotal, FREE shipping (highlighted), 8.875% tax
  const sub = cartSubtotal();
  const taxRate = typeof CFG.taxRate === 'number' ? CFG.taxRate : 0.08875;
  const tax = Math.round(sub * taxRate * 100) / 100;   // round to whole cents
  $('#totals-subtotal').textContent = money(sub);
  $('#totals-tax').textContent = money(tax);
  $('#totals-grand').textContent = money(sub + tax);
  const oldShip = $('#totals-shipping-old');
  if (oldShip && typeof CFG.shippingOriginal === 'number') oldShip.textContent = money(CFG.shippingOriginal);
}

/* Cart item events (delegated) */
cartItemsEl.addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const itemEl = btn.closest('.cart-item');
  if (!itemEl) return;
  const id = itemEl.dataset.id;
  const color = itemEl.dataset.color || null;
  const line = cart.find(i => lineKey(i.id, i.color) === lineKey(id, color));
  if (!line) return;
  const act = btn.dataset.act;
  if (act === 'inc') setQty(id, color, line.qty + 1);
  else if (act === 'dec') setQty(id, color, line.qty - 1);
  else if (act === 'remove') removeFromCart(id, color);
});

/* ============================================================
   CART DRAWER — open on hover, smart close on mouse-out
   ------------------------------------------------------------
   Rules implemented (as specified):
   1. Hovering the cart icon opens the drawer.
   2. If the drawer is open and the mouse is INSIDE it, moving
      the mouse OUT closes it.
   3. If the drawer is open and the mouse is OUTSIDE it, then
      moves INTO it, the next mouse-out closes it.
   Also closes via ✕ button, overlay click, and Escape.
   Disabled while the full cart page (#/cart) is open.
   ============================================================ */
let cartOpen = false;

/* True while the full cart page is open — the side cart's hover and
   click are disabled at that point (they keep working on every
   other page). */
function fullCartActive() { return !views.cart.hidden; }

function openCart() {
  if (cartOpen) return;
  if (fullCartActive()) return;   // full cart page open → side cart stays shut
  cartOpen = true;
  renderCart();
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  overlay.hidden = false;
  requestAnimationFrame(() => overlay.classList.add('show'));
  document.body.style.overflow = 'hidden';
}
function closeCart() {
  if (!cartOpen) return;
  cartOpen = false;
  pointerInCart = false;
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  overlay.classList.remove('show');
  setTimeout(() => { overlay.hidden = true; }, 250);
  document.body.style.overflow = '';
}

/* Rule: hover on cart icon opens the drawer — except while the full
   cart page is open, where hover/click on the cart icon do nothing. */
cartBtn.addEventListener('mouseenter', openCart);
cartBtn.addEventListener('click', () => {
  if (fullCartActive()) return;   // full cart page open → side cart stays shut
  cartOpen ? closeCart() : openCart();
});

/* Rules 2 & 3: track whether the pointer is inside the drawer */
drawer.addEventListener('mouseenter', () => { pointerInCart = true; });
drawer.addEventListener('mouseleave', () => {
  if (pointerInCart) closeCart();   // mouse was in cart, moved out → close
  pointerInCart = false;
});

$('#cart-close').addEventListener('click', closeCart);
overlay.addEventListener('click', closeCart);
$('#view-full-cart').addEventListener('click', () => { closeCart(); openFullCart(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeCart(); closeSetup(); }
});

/* ============================================================
   FULL CART PAGE — "Your Shopping Cart (N Items)"
   ------------------------------------------------------------
   Opens when "Add to cart" is clicked on the shopping page or a
   product detail page (#/cart). Wording mirrors the reference
   storefront (50GlobalTech); layout & palette follow the Verdant design system.
   While this page is open the side cart's hover/click on the
   cart icon is disabled (see the openCart / cartBtn guards);
   it keeps working on every other page.
   ============================================================ */
const fullCartEl = $('#cart-full');

function openFullCart() {
  closeCart();
  if (fullCartActive()) { renderFullCart(); window.scrollTo({ top: 0 }); return; }
  location.hash = '#/cart';
}

/* Re-render the full cart page only if it is the visible view */
function refreshFullCart() { if (fullCartActive()) renderFullCart(); }

function cartTotals() {
  const sub = cartSubtotal();
  const taxRate = typeof CFG.taxRate === 'number' ? CFG.taxRate : 0.08875;
  const tax = Math.round(sub * taxRate * 100) / 100;   // round to whole cents
  return { sub, tax, total: sub + tax, taxRate };
}

const FC_PAYPAL_LOGO = '<svg class="pay-logo" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M7.016 19.198h-4.2a.562.562 0 0 1-.555-.65L5.093.584A.692.692 0 0 1 5.776 0h7.222c3.417 0 5.904 2.488 5.846 5.5-.006.25-.027.5-.066.747A6.794 6.794 0 0 1 12.071 12H8.743a.69.69 0 0 0-.682.583l-.325 2.056-.013.083-.692 4.39-.015.087zM19.79 6.142c-.01.087-.01.175-.023.261a7.76 7.76 0 0 1-7.695 6.598H9.007l-.283 1.795-.013.083-.692 4.39-.134.843-.014.088H6.86l-.497 3.15a.562.562 0 0 0 .555.65h3.612c.34 0 .63-.249.683-.585l.952-6.031a.692.692 0 0 1 .683-.584h2.126a6.793 6.793 0 0 0 6.707-5.752c.306-1.95-.466-3.744-1.89-4.906z"/></svg>';
const FC_VENMO_LOGO = '<svg class="pay-logo" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect width="24" height="24" rx="5" fill="#FFFFFF"/><path fill="#3D95CE" d="M21.772 13.119c-.267 0-.381-.251-.38-.655 0-.533.121-1.575.712-1.575.267 0 .357.243.357.598 0 .533-.13 1.632-.689 1.632Zm.502-3.377c-1.677 0-2.405 1.285-2.405 2.658 0 1.042.421 1.874 1.693 1.874 1.717 0 2.438-1.406 2.438-2.763 0-1.025-.462-1.769-1.726-1.769Zm-3.833 0c-.558 0-.964.17-1.393.477-.154-.275-.462-.477-.932-.477-.542 0-.947.219-1.247.437l-.04-.364H13.54l-.688 4.354h1.506l.479-3.053c.129-.065.323-.154.518-.154.145 0 .267.049.267.267 0 .056-.016.145-.024.218l-.429 2.722h1.498l.478-3.053c.138-.073.324-.154.51-.154.146 0 .268.049.268.267 0 .056-.017.145-.025.218l-.429 2.722h1.499l.461-2.908c.025-.153.049-.388.049-.549 0-.582-.267-.97-1.037-.97Zm-6.871 0c-.575 0-.98.219-1.287.421l-.017-.348H8.962l-.689 4.354H9.78l.478-3.053c.13-.065.324-.154.518-.154.147 0 .268.049.268.242 0 .081-.024.227-.032.299l-.422 2.666h1.499l.462-2.908c.024-.153.049-.388.049-.549 0-.582-.268-.97-1.03-.97Zm-5.631 1.834c.041-.485.413-.824.697-.824.162 0 .299.097.299.291 0 .404-.713.533-.996.533Zm.843-1.834c-1.604 0-2.382 1.39-2.382 2.698 0 1.01.478 1.817 1.814 1.817.527 0 1.07-.113 1.418-.282l.186-1.26c-.494.25-.874.347-1.271.347-.365 0-.64-.194-.64-.687.826-.008 2.252-.347 2.252-1.453 0-.687-.494-1.18-1.377-1.18Zm-4.239.267c.089.186.146.412.146.743 0 .606-.429 1.494-.777 2.06l-.373-2.989L0 9.969l.705 4.2h1.757c.77-1.01 1.718-2.448 1.718-3.554 0-.347-.073-.622-.235-.889l-1.402.283Z"/></svg>';
const FC_CARD_LOGO = '<svg class="pay-logo" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 9.5h19"/><path d="M6 15h4" stroke-linecap="round"/></svg>';

function renderFullCart() {
  const n = cartCount();

  /* Empty state — same wording as the reference storefront */
  if (cart.length === 0) {
    fullCartEl.innerHTML = `
      <div class="cart-full-empty card-surface">
        <h1>Your Shopping Cart (0 Items)</h1>
        <p class="cart-full-empty-sub">Your cart is currently empty.</p>
        <button class="btn btn-primary btn-lg" data-continue-shopping type="button">Continue Shopping</button>
      </div>`;
    return;
  }

  const { sub, tax, total, taxRate } = cartTotals();
  const pct = String(+(taxRate * 100).toFixed(3));        // e.g. 8.875 (3 decimals — not rounded to 8.88)

  const rows = cart.map(line => {
    const p = findProduct(line.id);
    if (!p) return '';
    const color = line.color && variantsOf(p).length ? line.color : firstVariantColor(p);
    const price = variantPrice(p, color);
    const title = color ? `${p.name} (${color})` : p.name;
    return `
    <div class="fc-item" data-id="${esc(p.id)}" data-color="${esc(color || '')}">
      <div class="fc-item-left">
        <a href="#/product/${encodeURIComponent(p.id)}" title="View ${esc(p.name)}"><img src="${esc(variantImage(p, color))}" alt="${esc(p.name)}"></a>
        <div class="fc-item-info">
          <a class="fc-item-name" href="#/product/${encodeURIComponent(p.id)}">${esc(title)}</a>
          <p class="fc-item-meta">${esc(p.category || '')} <span>${isSubscription(p) ? money(price) + ' /mo' : money(price) + ' each'}</span></p>
        </div>
      </div>
      <div class="fc-item-right">
        <span class="fc-qty">
          <button data-act="dec" aria-label="Decrease quantity">−</button>
          <span>${line.qty}</span>
          <button data-act="inc" aria-label="Increase quantity">+</button>
        </span>
        <span class="fc-line-total">${money(price * line.qty)}</span>
        <button class="fc-remove" data-act="remove" title="Remove Item" aria-label="Remove ${esc(p.name)}">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-8 0l.8 12a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9L16 7"/></svg>
        </button>
      </div>
    </div>`;
  }).join('');

  fullCartEl.innerHTML = `
    <div class="cart-full-grid">
      <div class="cart-full-main card-surface">
        <h1 class="cart-full-title">Your Shopping Cart (${n} Items)</h1>
        <div class="cart-full-items">${rows}</div>
        <button class="btn btn-ghost cart-full-continue" data-continue-shopping type="button">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          Continue Shopping
        </button>
      </div>

      <aside class="cart-full-side">
        <div class="order-summary card-surface">
          <h2>Order Summary</h2>
          <div class="os-rows">
            <div class="os-row"><span>Subtotal:</span><span>${money(sub)}</span></div>
            <div class="os-row"><span>Tax (${pct}%):</span><span>${money(tax)}</span></div>
          </div>
          <div class="os-total"><span>Order Total:</span><span>${money(total)}</span></div>
          <!-- Automatic "pay later" offers — generated by the PayPal Messages
               component (same markup as newrock-wireless1/_layouts/default.html).
               Re-rendered with the fresh total on every cart change, so the
               offers refresh automatically. -->
          <div id="paypal-paylater-message" class="paypal-messaging"></div>
          <div
              data-pp-message
              data-pp-style-layout="text"
              data-pp-style-logo-type="inline"
              data-pp-style-text-color="black"
              data-pp-amount="${total.toFixed(2)}"
              data-pp-language="">
          </div>
        </div>

        <div class="secure-checkout-box card-surface">
          <p>Secure Checkout With PayPal, Debit Or Credit Card</p>
        </div>

        <!-- All payment buttons (PayPal, Venmo, Pay Later, Debit/Credit Card)
             are generated here by the PayPal SDK — see renderPayPal() below. -->
        <div id="paypal-pay-in-4-container" class="mb-4"></div>
        <div id="paypal-button-container" class="full-paypal-buttons"></div>

        <div class="ship-banner">
          <p><span aria-hidden="true">🚚</span> Free Shipping Nationwide - International Shipping Available</p>
          <p class="ship-banner-sub">Rates Starting At $85 USD</p>
        </div>
      </aside>
    </div>`;

  renderPayPal(total);
}

/* ============================================================
   PAYPAL BUTTONS — ported from newrock-wireless1
   (_layouts/default.html renderPayPalSDK).
   The PayPal JS SDK (loaded in index.html) generates ALL payment
   buttons — PayPal, Venmo, Pay Later, Debit/Credit Card — inside
   #paypal-button-container, using the current order total.
   The "pay later" offer under the Order Total is the declarative
   data-pp-message element above, refreshed on every re-render.
   ============================================================ */
let paypalRenderTimer = null;
let paypalRenderAttempts = 0;

function renderPayPal(orderTotal) {
  clearTimeout(paypalRenderTimer);
  paypalRenderAttempts = 0;
  schedulePayPalRender(orderTotal);
}

function schedulePayPalRender(orderTotal) {
  paypalRenderTimer = setTimeout(() => {
    if (!fullCartActive()) return;                       // cart view left
    const btnContainer = document.getElementById('paypal-button-container');
    if (!btnContainer) return;

    if (window.paypal && window.paypal.Buttons) {
      // Re-render fresh buttons for the current total (same as the original:
      // the container is cleared and re-created on every cart render).
      btnContainer.innerHTML = '';
      window.paypal.Buttons({
        style: { layout: 'vertical', color: 'gold', label: 'paypal', height: 45 },
        createOrder: (data, actions) => {
          return actions.order.create({
            purchase_units: [{
              amount: {
                value: orderTotal.toFixed(2),
                currency_code: 'USD'
              }
            }]
          });
        },
        onApprove: (data, actions) => {
          return actions.order.capture().then(details => {
            const name = (details.payer && details.payer.name && details.payer.name.given_name) || 'customer';
            alert('Transaction completed by ' + name);
            cart.length = 0;
            saveCart();
            renderCart();
            updateBadge();
            goSection('home');
          });
        },
        onError: (err) => { console.error('PayPal buttons error:', err); }
      }).render('#paypal-button-container');
      return;
    }

    // Fallback (same as the original): if only the messages namespace loaded,
    // render the Pay-in-4 messaging component instead.
    if (window.PayPalSDK && window.PayPalSDK.Messages) {
      const msgContainer = document.getElementById('paypal-pay-in-4-container');
      if (msgContainer && !msgContainer.childElementCount) {
        window.PayPalSDK.Messages({
          amount: orderTotal.toFixed(2),
          placement: 'payment'
        }).render('#paypal-pay-in-4-container');
      }
      return;
    }

    // SDK not loaded yet — retry a few times before giving up.
    if (++paypalRenderAttempts < 20) schedulePayPalRender(orderTotal);
    else console.warn('PayPal SDK did not load; check js/config.js paypal.clientId.');
  }, 100);
}

/* Full cart events (delegated — rows/buttons are rendered dynamically) */
fullCartEl.addEventListener('click', e => {
  const cont = e.target.closest('[data-continue-shopping]');
  if (cont) { goSection('products'); return; }

  const btn = e.target.closest('button[data-act]');
  if (btn) {
    const itemEl = btn.closest('.fc-item');
    if (!itemEl) return;
    const id = itemEl.dataset.id;
    const color = itemEl.dataset.color || null;
    const line = cart.find(i => lineKey(i.id, i.color) === lineKey(id, color));
    if (!line) return;
    const act = btn.dataset.act;
    if (act === 'inc') setQty(id, color, line.qty + 1);
    else if (act === 'dec') setQty(id, color, line.qty - 1);
    else if (act === 'remove') removeFromCart(id, color);
    return;
  }

  const pay = e.target.closest('[data-provider]');
  if (pay) startCheckout(pay.dataset.provider);
});

/* ============================================================
   IMAGE LIGHTBOX — hover preview + click-to-pin zoom
   Hover the product image: large preview follows the cursor,
   disappears on mouse-out. Click: pins the preview; it stays
   until you click anywhere else (or press Escape).
   ============================================================ */
const lightboxEl = document.createElement('div');
lightboxEl.className = 'img-lightbox';
lightboxEl.setAttribute('role', 'dialog');
lightboxEl.setAttribute('aria-label', 'Enlarged product image');
lightboxEl.innerHTML = '<img alt="">';
document.body.appendChild(lightboxEl);
const lightboxImg = lightboxEl.querySelector('img');
let lightboxPinned = false;
let lightboxLastX = 0, lightboxLastY = 0;

/* Scale the IMAGE itself (not just the popup frame) to the largest
   size that fits on screen: portrait photos grow to the full screen
   height, wide photos to the full width. The popup shrink-wraps the
   enlarged image, so there are no blank letterbox bands. */
function lightboxFit() {
  const im = lightboxImg;
  if (!im.naturalWidth || !im.naturalHeight) return;
  const margin = 28;   // 14px screen margin on each side
  const chrome = 20;   // popup padding (.5rem x2) + borders
  const scale = Math.min(
    (window.innerHeight - margin - chrome) / im.naturalHeight,
    (window.innerWidth  - margin - chrome) / im.naturalWidth
  );
  im.style.width  = Math.round(im.naturalWidth  * scale) + 'px';
  im.style.height = Math.round(im.naturalHeight * scale) + 'px';
}

function lightboxPlace(x, y) {
  const pad = 14;
  const r = lightboxEl.getBoundingClientRect();
  let left = x + 24;
  // Flip to the left of the cursor when it would run off the right edge.
  if (left + r.width  > window.innerWidth  - pad) left = x - r.width  - 24;
  left = Math.min(Math.max(pad, left), window.innerWidth - pad - r.width);
  // Center vertically; a full-height popup lands flush with the top
  // and bottom margins automatically.
  const top = Math.max(pad, (window.innerHeight - r.height) / 2);
  lightboxEl.style.left = left + 'px';
  lightboxEl.style.top  = top + 'px';
}
function lightboxShow(src, x, y) {
  lightboxLastX = x; lightboxLastY = y;
  // The new image may load with different dimensions — fit and
  // reposition once it has actually loaded.
  lightboxImg.onload = () => {
    if (!lightboxEl.classList.contains('visible')) return;
    lightboxFit();
    lightboxPlace(lightboxLastX, lightboxLastY);
  };
  lightboxImg.src = src;
  if (lightboxImg.complete && lightboxImg.naturalWidth) lightboxFit();
  lightboxEl.classList.add('visible');
  lightboxPlace(x, y);
}
function lightboxHide() {
  lightboxPinned = false;
  lightboxEl.classList.remove('visible');
}

// Browser zoom / window resize changes the usable screen area —
// re-scale the image so it always fills the screen as much as possible.
window.addEventListener('resize', () => {
  if (!lightboxEl.classList.contains('visible')) return;
  lightboxFit();
  lightboxPlace(lightboxLastX, lightboxLastY);
});

// Click anywhere outside the lightbox while pinned → close.
// (Clicks on the lightbox itself or on the product image are handled
// by their own listeners, so they're excluded here.)
document.addEventListener('click', e => {
  if (!lightboxPinned) return;
  if (e.target.closest('.img-lightbox') || e.target.closest('#pd-media')) return;
  lightboxHide();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') lightboxHide(); });

/* ============================================================
   PRODUCT DETAIL VIEW — with color/feature variants
   ============================================================ */
/* Small placeholder while the catalogue finishes loading after a
   page refresh on a product URL (products.json is fetched async). */
function host_setLoading(host) {
  if (host) host.innerHTML = '<p class="no-results">Loading product…</p>';
}

function renderProductDetail(id) {
  const p = findProduct(id);
  const host = $('#product-detail');
  if (!p) {
    host.innerHTML = '<p>Product not found. <a href="#products" data-nav="products">Back to shop</a>.</p>';
    return;
  }
  const vs = variantsOf(p);
  let selColor = state.selected[id] || firstVariantColor(p);
  if (!vs.some(v => v.color === selColor)) selColor = firstVariantColor(p);
  let currentImage = variantImage(p, selColor);

  host.innerHTML = `
    <div class="pd-media" id="pd-media" title="Hover to zoom · click to keep open">
      <img src="${esc(currentImage)}" alt="${esc(p.name)}">
    </div>
    <div class="pd-info">
      <span class="product-cat">${esc(p.category || '')}</span>
      <h1>${esc(p.name)}</h1>
      <p class="pd-sku" id="pd-sku">ID: ${esc(variantId(p, selColor))}</p>
      <p class="pd-price"><span id="pd-price-val">${money(variantPrice(p, selColor))}${isSubscription(p) ? '<span class="price-suffix">/month</span>' : ''}</span> <small>· free shipping · tax calculated at checkout</small></p>

      ${vs.length > 1 ? `
      <div class="pd-variants">
        <span class="pd-variants-label">Color / feature</span>
        ${swatchHtml(p, selColor, 'swatches-lg')}
      </div>` : ''}

      <div class="pd-desc-wrap collapsed" id="pd-desc-wrap">
        <div class="pd-description" id="pd-description">${p.description || ''}</div>
      </div>
      <button class="more-less-btn" id="more-less-btn" type="button">
        <span id="more-less-label">More</span>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" id="more-less-icon"><path d="M6 9l6 6 6-6"/></svg>
      </button>

      <div class="pd-actions">
        <span class="qty-picker">
          <button id="pd-dec" aria-label="Decrease quantity">−</button>
          <span id="pd-qty">1</span>
          <button id="pd-inc" aria-label="Increase quantity">+</button>
        </span>
        <button class="btn btn-primary" id="pd-add">Add to cart</button>
      </div>

      <div class="pd-assurance">
        <span><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg> Secure checkout</span>
        <span><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z"/><circle cx="7" cy="17" r="1.6"/><circle cx="17.5" cy="17" r="1.6"/></svg> Free shipping</span>
        <span><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/></svg> 30-day returns</span>
      </div>
    </div>`;

  // Color/feature swatches: swap image + price in place
  if (vs.length > 1) {
    host.querySelectorAll('.swatch[data-swatch]').forEach(sw => {
      sw.addEventListener('click', () => {
        selColor = sw.dataset.color;
        state.selected[id] = selColor;
        currentImage = variantImage(p, selColor);
        const img = $('#pd-media img');
        if (img) img.src = currentImage;
        const priceEl = $('#pd-price-val');
        if (priceEl) priceEl.innerHTML = money(variantPrice(p, selColor)) + (isSubscription(p) ? '<span class="price-suffix">/month</span>' : '');
        const skuEl = $('#pd-sku');
        if (skuEl) skuEl.textContent = 'ID: ' + variantId(p, selColor);
        host.querySelectorAll('.swatch[data-swatch]').forEach(s2 => {
          const sel = s2.dataset.color === selColor;
          s2.classList.toggle('selected', sel);
          s2.setAttribute('aria-pressed', String(sel));
        });
      });
    });
  }

  // More / Less toggle
  const wrap = $('#pd-desc-wrap');
  const btn = $('#more-less-btn');
  const label = $('#more-less-label');
  const icon = $('#more-less-icon');
  btn.addEventListener('click', () => {
    const collapsed = wrap.classList.toggle('collapsed');
    label.textContent = collapsed ? 'More' : 'Less';
    icon.style.transform = collapsed ? '' : 'rotate(180deg)';
  });

  // Quantity picker + add
  let qty = 1;
  const qtyEl = $('#pd-qty');
  $('#pd-dec').addEventListener('click', () => { if (qty > 1) { qty--; qtyEl.textContent = qty; } });
  $('#pd-inc').addEventListener('click', () => { if (qty < 99) { qty++; qtyEl.textContent = qty; } });
  $('#pd-add').addEventListener('click', () => { addToCart(p.id, selColor, qty); openFullCart(); });

  // Hover the big image: large preview follows the cursor and goes
  // away on mouse-out. Click: pins it (stays until you click
  // elsewhere / press Escape; clicking the image again toggles it off).
  const media = $('#pd-media');
  media.addEventListener('mousemove', e => {
    if (lightboxPinned) return;
    lightboxShow(currentImage, e.clientX, e.clientY);
  });
  media.addEventListener('mouseleave', () => { if (!lightboxPinned) lightboxHide(); });
  media.addEventListener('click', e => {
    if (lightboxPinned) { lightboxHide(); return; }
    lightboxPinned = true;
    lightboxShow(currentImage, e.clientX, e.clientY);
  });
}

/* ============================================================
   LEGAL VIEWS (placeholders the owner should customise)
   ============================================================ */
const LEGAL = {
  privacy: { title: "Privacy Policy", body: "<p>Last updated: October 2025</p>\n<p>At <strong>NewRockWireless</strong>, we respect your privacy. This Privacy Policy explains how we collect, use, and protect your information when you visit our website or make a purchase\u2026</p>\n<p><strong>Effective Date:</strong> October 29, 2025</p>\n<p>This Privacy Policy explains how NewRockWireless collects, uses, and protects your personal information when you visit our website, <a href=\"https://50stateswireless-jpg.github.io/newrock-wireless/\" target=\"_blank\" rel=\"noopener\">newrockwireless.com</a>, make a purchase in-store, or otherwise interact with us. Your privacy is important to us, and we are committed to being transparent about our data practices.</p>\n<h2>1. Information We Collect</h2>\n<p>We collect personal information that you provide to us directly, as well as information that is automatically collected when you use our services.</p>\n<h3><strong>A. Information you provide to us directly:</strong></h3>\n<ul><li><strong>Contact Information:</strong> Name, email address, phone number, and postal address.</li><li><strong>Payment and Financial Information:</strong> Credit card details and other payment information when you make a purchase.</li><li><strong>Account Information:</strong> Usernames, passwords, and other registration details for your account.</li><li><strong>Service-Related Information:</strong> Details required to activate or manage your wireless service, which may include your previous carrier information, phone number, and device details.</li><li><strong>Support and Feedback:</strong> Information you provide when you contact customer service or participate in surveys.</li></ul>\n<h3><strong>B. Information we collect automatically:</strong></h3>\n<ul><li><strong>Device and Usage Information:</strong> When you visit our website, we may collect information about your device, IP address, and browsing activity (such as pages viewed, links clicked, and time spent on our site).</li><li><strong>Location Information:</strong> With your consent, we may collect location information from your wireless device.</li><li><strong>Cookies and Tracking Technologies:</strong> We use cookies, web beacons, and similar technologies to collect information about your browsing behavior and preferences. A \"cookie\" is a small text file stored on your device that helps us recognize you and remember your preferences.</li></ul>\n<h2>2. How We Use Your Information</h2>\n<p>We use the information we collect for the following business and commercial purposes:</p>\n<ul><li><strong>To provide and manage services:</strong> To process your orders, activate wireless service, and provide customer support.</li><li><strong>To personalize your experience:</strong> To tailor promotions, recommend products, and customize your experience on our website.</li><li><strong>For marketing and communication:</strong> To send you updates, promotions, and information about products or services we think you might be interested in, in accordance with your communication preferences.</li><li><strong>To improve our services:</strong> To analyze usage trends, diagnose technical problems, and improve the functionality of our website and services.</li><li><strong>For security and fraud prevention:</strong> To protect against and prevent fraudulent, unauthorized, or illegal activity.</li><li><strong>For legal and regulatory compliance:</strong> To comply with legal obligations and respond to lawful requests from government or law enforcement authorities.</li></ul>\n<h2>3. How We Share Your Information</h2>\n<p>We may share your information with the following parties:</p>\n<ul><li><strong>Service Providers:</strong> We may share information with third-party service providers who assist us with payment processing, website hosting, marketing, and data analysis. These partners are required to protect your information and may only use it for the purposes for which we disclose it to them.</li><li><strong>Wireless Network Partners:</strong> As a wireless retailer, we share your information with our wireless network partners to activate and manage your wireless service.</li><li><strong>Affiliates and Business Partners:</strong> We may share information with our affiliates and business partners for marketing and promotional purposes, in accordance with your preferences.</li><li><strong>Corporate Transactions:</strong> If we are involved in a merger, acquisition, or sale of assets, your information may be transferred as part of that transaction.</li><li><strong>Legal Disclosures:</strong> We may disclose your information if required by law or in response to a valid legal process, such as a subpoena or court order.</li></ul>\n<h2>4. Your Choices and Rights</h2>\n<p>Depending on your location, you may have certain rights regarding your personal information.</p>\n<ul><li><strong>Opt-out of marketing communications:</strong> You can opt-out of receiving marketing emails or other promotional communications by following the unsubscribe instructions in the emails we send you or by contacting us directly.</li><li><strong>Manage cookie preferences:</strong> You can adjust your browser settings to refuse or disable cookies.</li><li><strong>Access, correct, or delete your data:</strong> You may have the right to access the personal information we hold about you and request that we correct or delete it. For more details, please contact us.</li></ul>\n<h2>5. Data Security</h2>\n<p>We implement reasonable administrative, technical, and physical safeguards to protect your personal information from unauthorized access, use, or disclosure. However, no method of data transmission over the internet is 100% secure, and we cannot guarantee absolute security.</p>\n<h2>6. Children's Privacy</h2>\n<p>Our website is not intended for children under the age of 13. We do not knowingly collect personal information from children without parental consent. If we become aware that we have collected information from a child under 13, we will take steps to delete that information.</p>\n<h2>7. Changes to This Privacy Policy</h2>\n<p>We may update this Privacy Policy from time to time to reflect changes in our practices or applicable laws. We will post any changes on this page with a new \"Effective Date,\" so please review it periodically.</p>\n<h2>8. Contact Us</h2>\n<p>If you have any questions about this Privacy Policy or our data practices, please contact us at:</p>\n<p><strong>NewRockWireless</strong></p>\n<ul><li><strong>Email:</strong> <a href=\"mailto:Newrockwirelessusa@gmail.com\" target=\"_blank\" rel=\"noopener\">Newrockwirelessusa@gmail.com</a></li><li><a href=\"#\" target=\"_blank\" rel=\"noopener\"></a><strong>Phone:</strong> 855-948-3686</li></ul>" },
  terms: { title: "Terms of Service", body: "<p><strong> Terms of Service</strong></p>\n<p><strong>Terms of Service for NewRockWireless</strong></p>\n<h2>1. <strong>Acceptance of terms</strong></h2>\n<p>By activating, using, or paying for any NewRockWireless services, you agree to be bound by these Terms of Service. This includes any changes or updates made to these terms from time to time. You are responsible for regularly checking our website for any modifications. If you do not agree to the terms, you may not use our services.</p>\n<h2>2. <strong>Services and coverage</strong></h2>\n<p>NewRockWireless provides mobile communication services, including voice, text, and data, using the network of a third-party wireless carrier. We do not guarantee uninterrupted or error- free service and are not liable for any issues arising from the underlying carrier's network. Service availability, quality, and speeds are not guaranteed and may vary due to location, network capacity, and other factors.</p>\n<h2>3. <strong>Account and eligibility</strong></h2>\n<ul><li><strong>Account responsibility:</strong> You are responsible for all activity on or through your New Rock Wireless account. You must ensure that your account information and password are secure.</li><li><strong>Eligibility:</strong> You must be of legal age to form a binding contract. If you are not, you must have your parent or guardian agree to these terms on your behalf.</li><li><strong>Prohibited use:</strong> You agree not to use our services for any unlawful, fraudulent, or abusive purpose. Prohibited activities include spamming, unauthorized advertising, or any activity that jeopardizes the security of our network or other users.</li></ul>\n<h2>4. <strong>Billing and payment</strong></h2>\n<p>You agree to pay all charges for your account, including recurring service fees, overage charges, and other fees. You must provide accurate billing information and authorize NewRockWireless to charge your payment method. Late payments may incur fees and lead to service suspension or termination, and delinquent accounts may be sent to collections. Fees already paid are generally non-refundable.</p>\n<h2>5. <strong>Your device</strong></h2>\n<p>Your device must be compatible with our network and comply with FCC regulations. We may update your device's software remotely and without notice, which could affect data or usage.For services using a SIM card, you acknowledge NewRockWireless owns the intellectual property and software within it, which may also be changed remotely.</p>\n<h2>6. <strong>Termination of service</strong></h2>\n<p>You can terminate your service by contacting us, but paid recurring fees are not refundable. We can suspend or terminate your service and account for various reasons, including non- compliance with terms, illegal activity, or harmful behavior, which may result in data loss.</p>\n<h2>7. <strong>Limitation of liability and disclaimer of warranties</strong></h2>\n<p>NewRockWireless services are provided \"as is\" and \"as available\" without warranties. To the extent permitted by law, we are not liable for indirect or consequential damages from using our services. Our total liability is limited to the amount paid for services in the previous month.</p>\n<h2>8. <strong>Indemnification</strong></h2>\n<p>You agree to protect NewRockWireless from claims, damages, and expenses related to your use of services, violation of terms, or infringement of rights.</p>\n<h2>9. <strong>Governing law and dispute resolution</strong></h2>\n<p>This agreement is governed by your state's laws. Disputes will be settled through binding arbitration.</p>\n<h2>10. <strong>Privacy policy</strong></h2>\n<p>Our Privacy Policy, available on our website, also governs your use of services.</p>" },
  shipping: { title: "Shipping Policy", body: "<p><strong>NewrockWireless Shipping Policy</strong></p>\n<p><strong>Last Updated:</strong> October 29, 2025</p>\n<h2><strong>1. Order Processing</strong></h2>\n<ul><li><strong>Processing Time:</strong> All orders are processed and prepared for shipment within 1 to 2 business days of the order being placed. During peak seasons, holidays, or major sales events, processing times may be longer.</li><li><strong>Cut-off Time:</strong> To be processed on the same business day, orders must be placed and approved by 2:00 PM EST. Orders placed after this time will be processed the following business day.</li><li><strong>Credit Approval:</strong> Shipments of new devices and postpaid services are subject to credit approval and inventory availability. Credit or other issues may delay the shipment of your order.</li></ul>\n<h2><strong>2. Shipping Methods and Delivery Times</strong></h2>\n<p>Newrock Wireless offers a variety of shipping methods to meet your needs. Delivery times are estimates and may vary based on your location and external factors like weather or carrier delays.</p>\n<p>Shipping Method</p>\n<p>Estimated Delivery Time \u2014 Cost</p>\n<p>Standard Ground \u2014 3\u20135 business days \u2014 Free</p>\n<p>Expedited \u2014 2\u20133 business days \u2014 $18.99 Subject to change</p>\n<p>Overnight \u2014 1 business day \u2014 $28.99 Subject to change</p>\n<ul><li><strong>Shipping Carriers:</strong> We use major carriers such as FedEx, UPS, and <a href=\"https://www.usps.com/\" target=\"_blank\" rel=\"noopener\">USPS</a> to ensure reliable delivery.</li><li><strong>Tracking Information:</strong> Once your order has been shipped, you will receive a confirmation email containing a tracking number. You can use this number on the carrier's website to monitor the progress of your delivery.</li></ul>\n<h2><strong>3. Shipping Restrictions</strong></h2>\n<ul><li><strong>Shipping Locations:</strong> We currently ship to addresses within the contiguous United States,address must match credit card billing infomation. We do not ship to P.O. boxes or APO/FPO/DPO addresses.</li><li><strong>Signature Required:</strong> A signature is required for delivery, especially for high-value items like new iphones. The carrier may make multiple attempts before returning the package to us.</li><li><strong>Battery Safety:</strong> All devices containing lithium batteries are shipped in accordance with federal regulations for hazardous materials. Devices are powered off and securely packaged to prevent damage during transit.</li></ul>\n<h2><strong>4. Lost or Damaged Packages</strong></h2>\n<ul><li><strong>Damaged in Transit:</strong> If you receive a package that appears to be damaged, you may refuse the delivery. If you accept it, please inspect the contents and report any damage to NewrockWireless Customer Support within 12 hours.</li><li><strong>Lost Packages:</strong> If your tracking information shows that your package was delivered but you have not received it, please contact Newrock Wireless Customer Support. We will initiate an investigation with the shipping carrier.</li></ul>\n<h2><strong>5. Additional Information</strong></h2>\n<ul><li><strong>Holiday Delays:</strong> During the holidays, delivery times may be longer due to increased volume. We recommend placing your order in advance to ensure timely delivery.</li><li><strong>Data Security:</strong> NewrockWireless is not responsible for any personal data that may be left on devices that are returned or exchanged. It is the customer's responsibility to back up and wipe all data before shipping a device.</li><li><strong>Contact Us:</strong> For any questions or concerns regarding your shipment, please contact NewrockWireless Customer Support.</li></ul>" },
  storePolicy: { title: "Store Policy", body: "<h2><strong>1. General Store Policies</strong></h2>\n<ul><li><strong>Operating Hours:</strong> Check our website or call your local store for current operating hours, which may vary by location.</li><li><strong>Pricing:</strong> All prices displayed in-store are subject to change. Prices listed online may differ from in-store pricing.</li><li><strong>Payments:</strong> We accept major credit cards (Visa, MasterCard, American Express, Discover), debit cards, and NewrockWireless gift cards. We also offer device payment plans, subject to credit approval.</li></ul>\n<h2><strong>2. Returns and Exchanges</strong></h2>\n<ul><li><strong>Return Period:</strong> You may return or exchange any device or eligible accessory within (30) days of the purchase date. All returns are subject to the following conditions.</li><li><strong>Like-New Condition:</strong> All merchandise must be returned in like-new physical and working condition, free from scratches, cracks, water damage, or any other damage. It must include all original components, instructions, and packaging.</li><li><strong>Restocking Fee:</strong> A restocking fee of up to $50 may apply to all returned devices. This fee helps cover the costs of processing and preparing the item for resale.</li><li><strong>In-Store Purchases:</strong> Products purchased at a NewrockWireless retail store must be returned to a NewrockWireless retail store. Proof of purchase (original sales receipt) is required.</li><li><strong>Final Sale Items:</strong> Prepaid cards, processing fees, and certain accessories (such as screen protectors and in-ear headsets) are final sale and can be returned with only a store credit.</li><li><strong>Data Erasure:</strong> It is your responsibility to back up and erase all personal data from your device before returning it. NewrockWireless is not responsible for any personal data left on a returned device.</li></ul>\n<h2><strong>3. Device Activation</strong></h2>\n<ul><li><strong>New Device Activation:</strong> Device activation can typically be completed within minutes in-store, but it could take longer depending on network conditions.</li><li><strong>Bring Your Own Device (BYOD):</strong> Customers may bring their own compatible devices for activation on the NewrockWireless network. Compatibility is subject to network technology and device age.</li><li><strong>Device Locking:</strong> To prevent fraud, devices purchased from NewrockWireless are locked for a period of time, typically 60 days after activation. After the lock period, devices are automatically unlocked.</li></ul>\n<h2><strong>4. Warranties and Repairs</strong></h2>\n<ul><li><strong>Manufacturer Warranty:</strong> NewrockWireless offers new products covered by the manufacturer's warranty. The terms of this warranty are provided by the manufacturer. NewrockWireless , we stand behind the quality of our certified pre-owned devices. Every pre-owned product we sell undergoes a rigorous multi-point inspection to ensure it performs like new. To give you complete peace of mind, your purchase automatically includes our 90-Day Limited Warranty, starting from the day your package is delivered.</li><li><strong>Device Protection Plan:</strong> We offer optional device protection plans from AKKO for accidental damage, loss, or theft. See your customer agreement for details or call 516-331-1731</li><li><strong>Data Transfer:</strong> We may offer data transfer services as a courtesy. However, we are not liable for any data loss that may occur during this process.</li></ul>\n<h2><strong>5. Additional Services and Policies</strong></h2>\n<ul><li><strong>Appointment Scheduling:</strong> You can schedule appointments for sales and support via our website.</li><li><strong>Online Orders:</strong> Online orders can take up to 3 to 5 business days.</li><li><strong>Trade-Ins:</strong> We accept trade-ins of eligible devices. All trade-in transactions are final once completed.</li></ul>\n<h2><strong>6. Policy Updates</strong></h2>\n<ul><li>NewrockWireless reserves the right to update or change this policy at any time. The most current version of this policy will be available in-store and on our website</li></ul>" },
  accessibility: { title: "Website and App Accessibility Policy", body: "<h2><strong>1. Our Commitment</strong></h2>\n<p>NewrockWireless is committed to ensuring digital accessibility for all people with disabilities. We are continually improving the user experience for everyone and apply the relevant accessibility standards to our website and mobile applications. Our goal is to meet or exceed Level AA of the Web Content Accessibility Guidelines (WCAG) 2.2.</p>\n<h2><strong>2. Accessibility Features</strong></h2>\n<p>Our website and mobile applications incorporate features designed to make our digital content accessible and easy to use for all customers, including those who use assistive technologies.</p>\n<p><strong>For visual impairments:</strong></p>\n<ul><li><strong>Screen Reader Compatibility:</strong> Our platforms are tested for compatibility with popular screen readers like VoiceOver (iOS), TalkBack (Android), and JAWS (Windows), which read on-screen text aloud.</li><li><strong>Alternative Text (Alt Text):</strong> All images and graphical elements include descriptive \"alt text\" to ensure that users with visual impairments understand their purpose.</li><li><strong>Color Contrast:</strong> We use sufficient color contrast between text and background to improve readability for users with low vision or color blindness.</li><li><strong>Text and Font Size:</strong> Text size can be adjusted up to 200% via browser or system settings without loss of content or functionality.</li></ul>\n<p><strong>For motor and mobility impairments:</strong></p>\n<ul><li><strong>Keyboard Navigation:</strong> Our website and mobile apps can be fully navigated and operated using only a keyboard, without relying on a mouse.</li><li><strong>Intuitive Controls:</strong> Interactive elements like buttons and links are designed with logical flow and have large, well-spaced touch targets.</li><li><strong>Alternatives for Complex Gestures:</strong> For any functionality that requires complex gestures (e.g., dragging), a simple, single-touch alternative is also provided.</li></ul>\n<p><strong>For auditory impairments:</strong></p>\n<ul><li><strong>Captions and Transcripts:</strong> All pre-recorded videos on our website and app include accurate, synchronized captions. Transcripts are also available for key audio content.</li><li><strong>Accessibility with Hearing Devices:</strong> Our digital platforms and services are designed to be compatible with a wide range of hearing devices, including those that connect via Bluetooth.</li></ul>\n<p><strong>For cognitive and learning disabilities:</strong></p>\n<ul><li><strong>Consistent and Predictable Layout:</strong> Our websites and apps maintain consistent navigation, identification, and layout throughout, which reduces cognitive load.</li><li><strong>Clear Language:</strong> We strive to use clear and simple language, avoiding jargon whenever possible.</li><li><strong>Redundant Entry Prevention:</strong> Our systems do not require users to re-enter the same information multiple times during a transaction or process.</li></ul>\n<h2><strong>3. Ongoing Efforts and Feedback</strong></h2>\n<p>Accessibility is an ongoing effort, not a one-time project. NewrockWireless continuously works to improve our digital platforms.</p>\n<ul><li><strong>Regular Audits and User Testing:</strong> We conduct regular automated accessibility audits and engage in manual user testing with people with disabilities to identify and fix potential issues.</li><li><strong>Feedback Channel:</strong> We welcome your feedback on the accessibility of our platforms. If you encounter any barriers, please contact our accessibility team.</li></ul>" },
  californiaPrivacy: { title: "Privacy Notice for California Residents", body: "<p><strong>Effective Date:</strong> October 29, 2025</p>\n<p>This Privacy Notice for California Residents supplements the information contained in our general Privacy Policy and applies solely to California consumers, which include our customers, website visitors, job applicants, and employees who are California residents.</p>\n<p>The California Consumer Privacy Act (CCPA), as amended by the California Privacy Rights Act (CPRA), grants California residents specific rights regarding their personal information. This notice outlines those rights and explains how California residents can exercise them.</p>\n<h2><strong>1. Information We Collect</strong></h2>\n<p>NewrockWireless collects, and has collected within the last 12 months, the following categories of personal information for a business purpose:</p>\n<ul><li><strong>Identifiers:</strong> Name, address, email address, phone number, account login details, social security number, driver\u2019s license number, and other similar identifiers.</li><li><strong>Customer Records Information:</strong> Information such as bank account number, credit card number, and other financial details necessary for payment.</li><li><strong>Commercial Information:</strong> Records of products or services purchased, obtained, or considered.</li><li><strong>Internet or Other Electronic Network Activity Information:</strong> Browsing and search history on our website or app, and information regarding a consumer's interaction with our network, including IP addresses, data usage, and device model.</li><li><strong>Geolocation Data:</strong> Precise location data from your mobile device.</li><li><strong>Sensory Information:</strong> Voice recordings from customer service calls.</li><li><strong>Professional or Employment-Related Information:</strong> For job applicants and employees.</li><li><strong>Inferences Drawn from Personal Information:</strong> For example, consumer profiles reflecting preferences, characteristics, or behavior.</li></ul>\n<h2><strong>2. How We Use Your Personal Information</strong></h2>\n<p>We use the personal information we collect for the following business purposes:</p>\n<ul><li>To provide and maintain the Service.</li><li>To process and fulfill your orders.</li><li>To improve our network, products, and services.</li><li>To personalize your experience.</li><li>To communicate with you about your account and our services.</li><li>For security and fraud prevention.</li><li>For marketing and advertising purposes.</li><li>To comply with legal obligations.</li></ul>\n<h2><strong>3. How We Disclose Your Personal Information</strong></h2>\n<p>We may disclose your personal information to third parties, including service providers, contractors, and other partners for our business purposes. We have specific contractual agreements with these parties to ensure they handle your data in a manner that is consistent with the CCPA and CPRA.</p>\n<h2><strong>4. Your California Privacy Rights</strong></h2>\n<p>California residents have rights under the CCPA/CPRA, including the right to know what personal information is collected, used, shared, or sold; the right to request deletion or correction of personal information; the right to opt-out of the sale or sharing of personal information; and the right to limit the use of sensitive personal information. California residents also have the right not to be discriminated against for exercising these privacy rights.</p>\n<h2><strong>5. How to Exercise Your Rights</strong></h2>\n<p>You can submit a verifiable consumer request by visiting the NewrockWireless Privacy Center website, calling the toll-free number at (855) 948-3686, or by using an authorized agent. We will verify your identity before processing requests.</p>\n<h2><strong>6. Responding to Your Requests</strong></h2>\n<p>Requests will be confirmed within 10 business days and responded to within 45 calendar days. Records of requests will be kept for at least 24 months.</p>\n<h2><strong>7. \"Do Not Sell or Share My Personal Information\"</strong></h2>\n<p>California residents can opt-out of the sale or sharing of personal information by clicking the \"Do Not Sell or Share My Personal Information\" link on the website or by enabling the Global Privacy Control (GPC) signal in their browser, which we recognize.</p>\n<h2><strong>8. Contact Information</strong></h2>\n<p>For questions or concerns, please contact us via our website or toll-free number.</p>" }
};

/* Hash route -> LEGAL doc key */
const LEGAL_ROUTES = {
  '#/privacy': 'privacy',
  '#/terms': 'terms',
  '#/shipping': 'shipping',
  '#/store-policy': 'storePolicy',
  '#/accessibility': 'accessibility',
  '#/california-privacy': 'californiaPrivacy'
};

function renderLegal(kind) {
  const doc = LEGAL[kind] || LEGAL.terms;
  $('#legal-content').innerHTML = `<h1>${doc.title}</h1>${doc.body}`;
}

/* ============================================================
   CONTACT FORM (framework — wire to an endpoint in config.js)
   ============================================================ */
$('#contact-form').addEventListener('submit', async e => {
  e.preventDefault();
  const note = $('#contact-note');
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());

  if (!data.name || !data.email || !data.message) {
    note.hidden = false; note.className = 'form-note err';
    note.textContent = 'Please fill in your name, email, and message.';
    return;
  }

  if (!isPlaceholder(CFG.contactEndpoint) && CFG.contactEndpoint) {
    try {
      const res = await fetch(CFG.contactEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(data)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      note.hidden = false; note.className = 'form-note ok';
      note.textContent = 'Thanks! Your message is on its way — we reply within one business day.';
      form.reset();
    } catch {
      note.hidden = false; note.className = 'form-note err';
      note.textContent = 'Something went wrong sending that. Please email ' + (CFG.supportEmail || 'support') + ' directly.';
    }
  } else {
    note.hidden = false; note.className = 'form-note ok';
    note.textContent = `Demo mode: message captured locally (name: ${data.name}). Set contactEndpoint in js/config.js to receive real messages.`;
    form.reset();
  }
});

/* ============================================================
   PAYMENT FRAMEWORK — PayPal (primary), Venmo, Card
   Buttons are live in the cart; actual charging begins once the
   repo owner fills in js/config.js. Everything below is clearly
   marked so it is easy to replace with real SDK calls.
   ============================================================ */
const setupOverlay = $('#setup-overlay');
$('#setup-close').addEventListener('click', closeSetup);
$('#setup-ok').addEventListener('click', closeSetup);
setupOverlay.addEventListener('click', e => { if (e.target === setupOverlay) closeSetup(); });

function closeSetup() { setupOverlay.hidden = true; }

function showSetupNotice(provider) {
  const msgs = {
    paypal: 'PayPal checkout is not configured yet. Create an app at developer.paypal.com, then paste the Client ID into <code>js/config.js</code> under <code>paypal.clientId</code>.',
    venmo: 'Venmo checkout is not configured yet. Add your Venmo username to <code>js/config.js</code> under <code>venmo.username</code>.',
    card: 'Card checkout is not configured yet. Choose Stripe or Square in <code>js/config.js</code> under <code>card</code>, and paste the processor\'s public key.'
  };
  $('#setup-body').innerHTML = msgs[provider] || msgs.paypal;
  setupOverlay.hidden = false;
}

async function startCheckout(provider) {
  if (cart.length === 0) return;
  const sub = cartSubtotal();
  const taxRate = typeof CFG.taxRate === 'number' ? CFG.taxRate : 0.08875;
  const total = sub + Math.round(sub * taxRate * 100) / 100;

  /* ---------- PayPal ---------- */
  if (provider === 'paypal') {
    if (isPlaceholder(CFG.paypal && CFG.paypal.clientId)) return showSetupNotice('paypal');
    // TODO (real integration): load the PayPal SDK with
    //   https://www.paypal.com/sdk/js?client-id=${CFG.paypal.clientId}&currency=USD
    // then render buttons via paypal.Buttons({ createOrder, onApprove }).
    // Order amount: total (${total.toFixed(2)} USD).
    showSetupNotice('paypal');
    return;
  }

  /* ---------- Venmo ---------- */
  if (provider === 'venmo') {
    if (isPlaceholder(CFG.venmo && CFG.venmo.username)) return showSetupNotice('venmo');
    // TODO (real integration): open a Venmo payment request:
    //   https://venmo.com/<username>?txn=<note>&amount=<total>
    // or use the Venmo/ PayPal app-to-app SDK.
    showSetupNotice('venmo');
    return;
  }

  /* ---------- Debit / Credit card ---------- */
  if (provider === 'card') {
    if (isPlaceholder(CFG.card && (CFG.card.publicKey, CFG.card.processor))) return showSetupNotice('card');
    // TODO (real integration): load Stripe.js or the Square Web Payments SDK
    // with CFG.card.publicKey and open a payment element / card form.
    showSetupNotice('card');
  }
}

/* Full cart page payment buttons are rendered dynamically and use
   delegated events (see the FULL CART PAGE section above). */

/* ============================================================
   ROUTER — hash based:
   #home / #products / #about  → home view + smooth scroll
   #/product/<id>              → product detail
   #/contact                   → contact page
   #/privacy #/terms #/shipping #/store-policy
   #/accessibility #/california-privacy → legal pages
   #/cart                      → full cart page (opened by "Add to cart")
   ============================================================ */
const views = {
  home:    $('#view-home'),
  product: $('#view-product'),
  contact: $('#view-contact'),
  legal:   $('#view-legal'),
  cart:    $('#view-cart')
};

function showView(name) {
  Object.entries(views).forEach(([k, el]) => { el.hidden = k !== name; });
}

function goSection(id) {
  showView('home');
  if (location.hash === '#' + id || (id === 'home' && (location.hash === '' || location.hash === '#home'))) {
    // already there — force scroll
    const target = id === 'home' ? document.body : document.getElementById(id);
    (target || document.body).scrollIntoView({ behavior: 'smooth' });
    if (id === 'home') window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    location.hash = '#' + id;
  }
  closeMobileNav();
}

function handleRoute() {
  const hash = location.hash || '#home';
  closeMobileNav();
  closeCart();   // navigating anywhere (e.g. from a cart item link) closes the drawer

  // #/cart — full cart page (opens after "Add to cart")
  if (hash === '#/cart') {
    showView('cart');
    // Page refresh on the cart URL: products.json may still be loading.
    // Rendering now would show an empty cart and $0.00 totals because
    // every line's product lookup fails — wait for the catalogue instead.
    if (!PRODUCTS.length) {
      fullCartEl.innerHTML =
        '<div class="cart-full-empty card-surface">' +
        '<h1>Your Shopping Cart</h1>' +
        '<p class="cart-full-empty-sub">Loading your cart…</p></div>';
      (PRODUCTS_READY || Promise.resolve()).then(() => {
        if (location.hash === '#/cart') renderFullCart();  // user may have navigated away
      });
      return;
    }
    renderFullCart();
    window.scrollTo({ top: 0 });
    return;
  }

  if (hash.startsWith('#/product/')) {
    const id = decodeURIComponent(hash.slice('#/product/'.length));
    showView('product');
    // Page refresh on a product URL: the catalogue may still be loading.
    // Show a placeholder and re-render once products.json has arrived,
    // instead of wrongly reporting "Product not found".
    if (!PRODUCTS.length) {
      host_setLoading($('#product-detail'));
      (PRODUCTS_READY || Promise.resolve()).then(() => {
        if (location.hash === hash) renderProductDetail(id);  // user may have navigated away
      });
      return;
    }
    renderProductDetail(id);
    window.scrollTo({ top: 0 });
    return;
  }
  if (hash === '#/contact') { showView('contact'); window.scrollTo({ top: 0 }); return; }
  if (LEGAL_ROUTES[hash]) {
    showView('legal');
    renderLegal(LEGAL_ROUTES[hash]);
    window.scrollTo({ top: 0 });
    return;
  }

  // Home view with optional section anchor
  showView('home');
  const section = hash.replace('#', '');
  if (section && section !== 'home') {
    const el = document.getElementById(section);
    if (el) requestAnimationFrame(() => { if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth' }); });
  } else {
    window.scrollTo({ top: 0 });
  }
}

window.addEventListener('hashchange', handleRoute);

/* Nav + in-page links */
document.addEventListener('click', e => {
  // Category picked from the "Shop Categories" hover dropdown
  const catLink = e.target.closest('[data-cat]');
  if (catLink) {
    e.preventDefault(); e.stopPropagation();
    catLink.blur();   // drop :focus-within so the dropdown closes on click
    if (catLink.dataset.cat) {
      selectCategory(catLink.dataset.cat);
    } else {
      resetCatalogView();   // "All" — same as clicking Shop Categories
      goSection('products');
    }
    closeMobileNav();
    return;
  }

  const nav = e.target.closest('[data-nav]');
  if (nav) {
    e.preventDefault();
    nav.blur();       // same: don't let focus keep the dropdown hanging open
    // "Shop Categories" (and any other shop entry point) opens the
    // full catalogue in its default Featured sort order.
    if (nav.dataset.nav === 'products') resetCatalogView();
    goSection(nav.dataset.nav);
    return;
  }

  const page = e.target.closest('.page-btn[data-page]');
  if (page && !page.disabled) {
    state.page = parseInt(page.dataset.page, 10);
    renderProducts();
    const prodEl = document.getElementById('products');
    if (prodEl && prodEl.scrollIntoView) prodEl.scrollIntoView({ behavior: 'smooth' });
    return;
  }

  // Color/feature swatch on a product card — swap image/price, stay put
  const sw = e.target.closest('.swatch[data-swatch]');
  if (sw) {
    e.preventDefault(); e.stopPropagation();
    selectCardVariant(sw.dataset.swatch, sw.dataset.color);
    return;
  }

  const add = e.target.closest('[data-add]');
  if (add) { e.preventDefault(); e.stopPropagation(); addToCart(add.dataset.add, add.dataset.color || null); openFullCart(); return; }

  const det = e.target.closest('[data-details]');
  if (det) { location.hash = '#/product/' + encodeURIComponent(det.dataset.details); }
});

/* Search + sort */
searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  state.page = 1;
  renderProducts();
});
sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  state.page = 1;
  renderProducts();
});

/* Clear the active category filter (chip ✕) */
const catChipClear = $('#cat-chip-clear');
if (catChipClear) catChipClear.addEventListener('click', () => {
  state.category = null;
  state.page = 1;
  renderProducts();
});

/* Mobile nav */
const menuBtn = $('#menu-btn');
const mainNav = $('#main-nav');
function closeMobileNav() { mainNav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
menuBtn.addEventListener('click', () => {
  const open = mainNav.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
});

/* Toast */
function showToast(html) {
  toastEl.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 13l4 4L19 7"/></svg>' + html;
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    setTimeout(() => { toastEl.hidden = true; }, 250);
  }, 2200);
}

/* ============================================================
   INIT
   ============================================================ */
(function init() {
  $('#footer-year').textContent = new Date().getFullYear();
  const emailEl = $('#contact-email');
  if (emailEl && CFG.supportEmail) emailEl.textContent = CFG.supportEmail;
  $$('[data-support-email]').forEach(el => { if (CFG.supportEmail) el.textContent = CFG.supportEmail; });

  updateBadge();
  renderCart();
  PRODUCTS_READY = loadProducts();
  handleRoute();
})();
