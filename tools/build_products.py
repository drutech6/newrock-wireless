#!/usr/bin/env python3
"""Build NewRockWireless store products.json + copy product images.

Source: /workspace/Web_Design/newrock-wireless1/_data/products.yml  (607 products)
        images live under /workspace/Web_Design/newrock-wireless1/images/
Out:    /workspace/Web_Design/newrock-wireless/products/

ID scheme (per store owner):
  * product   -> NR0001a, NR0002a, ...  (4-digit counter, always ends in 'a')
  * variant   -> NR0001a, NR0001b, NR0001c, ... (first variant shares the
                 product's 'a' id)
Image naming: "<Product Name>_<VariantID>.<ext>"
  e.g. "Apple iPhone 17 (256GB, Unlocked)_NR0001a.webp"
Products without variants keep their top-level price/image; variants = [].
meta.perPage = 24  ->  6 rows x 4 columns on desktop (grid is 6 rows deep).

Usage:  python3 build_products.py [SRC_REPO] [OUT_DIR]
"""
import os, re, json, shutil, sys, datetime

try:
    import yaml
except ImportError:
    sys.exit("pyyaml is required: pip install pyyaml")

SRC = sys.argv[1] if len(sys.argv) > 1 else "/workspace/Web_Design/newrock-wireless1"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/Web_Design/newrock-wireless/products"
IMG_OUT = os.path.join(OUT, "images")
os.makedirs(IMG_OUT, exist_ok=True)

data = yaml.safe_load(open(os.path.join(SRC, "_data", "products.yml")))
prods = data["products"]

VARIANTS_PER_PAGE = 24  # 6 rows x 4 cols desktop

# ---------------------------------------------------------------- helpers
def safe_name(s):
    """Product name -> filesystem/HTML-safe, keeps spaces, () , & - ."""
    s = (s or "").strip()
    s = s.replace('"', "'")                      # never break HTML attrs
    s = re.sub(r'[/\\:*?<>|]', '-', s)           # filesystem-unsafe chars
    s = re.sub(r'\s+', ' ', s)
    s = s.strip(' .-')
    return s[:120] or "Product"

TAG_RE = re.compile(r'<[a-zA-Z/][^>]*>')

def inline(text):
    """Escape text but preserve intentional HTML tags and **bold** markers."""
    tags = []
    def stash(m):
        tags.append(m.group(0))
        return f"\x01{len(tags)-1}\x01"
    text = TAG_RE.sub(stash, text)
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    text = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', text)
    for i, t in enumerate(tags):
        text = text.replace(f"\x01{i}\x01", t)
    return text

def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

LABEL_RE = re.compile(r"^[A-Z][^:\n]{1,48}:\s")

def desc_to_html(text):
    """Convert catalog description text to semantic HTML (lists, headings,
    paragraphs). Adapted from the Verdant builder: indented lines and
    'Label: value' lines become lists, short lines before them become h4."""
    text = text or ""
    lines = [l.rstrip() for l in text.split("\n")]
    n = len(lines)

    def is_indent(l):
        return bool(l) and l.startswith("  ")

    def is_spec(l):
        s = l.strip()
        return bool(re.match(r"^[^:\n]{2,60}:\s+\S", s)) and not s.endswith((".", "?", "!"))

    def is_heading(l, idx):
        s = l.strip()
        if not s or is_indent(l) or is_spec(l) or TAG_RE.match(s):
            return False
        words = s.split()
        if len(words) > 6 or s.endswith((".", "?", "!", ":", ",", ";")):
            return False
        nxt = next((lines[j] for j in range(idx + 1, n) if lines[j].strip()), None)
        if nxt is None:
            return False
        return is_spec(nxt) or is_indent(nxt)

    out, i = [], 0
    while i < n:
        line = lines[i]
        s = line.strip()
        if not s:
            i += 1
            continue
        if TAG_RE.match(s):                       # raw HTML line: keep as-is
            out.append(s)
            i += 1
            continue
        if is_indent(line) or is_spec(line):
            block, ordered = [], None
            while i < n:
                cur = lines[i]
                if not cur.strip():
                    j = i
                    while j < n and not lines[j].strip():
                        j += 1
                    if j < n and not TAG_RE.match(lines[j].strip()) and \
                       (is_indent(lines[j]) or is_spec(lines[j])):
                        i = j
                        continue
                    break
                if is_indent(cur) or is_spec(cur):
                    item = re.sub(r"^\d+[.)]\s*", "", cur.strip())
                    if ordered is None:
                        ordered = bool(re.match(r"^\d+[.)]\s", cur.strip()))
                    block.append(item)
                    i += 1
                else:
                    break
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>")
            for item in block:
                m = re.match(r"^([^:\n]{2,60}):\s*(.+)$", item)
                if m:
                    out.append(f"<li><strong>{esc(m.group(1))}:</strong> {inline(m.group(2))}</li>")
                else:
                    out.append(f"<li>{inline(item)}</li>")
            out.append(f"</{tag}>")
            continue
        if is_heading(line, i):
            out.append(f"<h4>{inline(s)}</h4>")
            i += 1
            continue
        para = [s]
        i += 1
        while i < n and lines[i].strip() and not is_indent(lines[i]) and not is_spec(lines[i]) \
                and not is_heading(lines[i], i) and not TAG_RE.match(lines[i].strip()):
            para.append(lines[i].strip())
            i += 1
        out.append(f"<p>{inline(' '.join(para))}</p>")
    return "\n".join(out)

def src_image(rel):
    """Resolve a repo-relative image path (some files have leading spaces)."""
    if not rel:
        return None
    raw = os.path.join(SRC, rel)
    if os.path.exists(raw):
        return raw
    parts = [p.strip() for p in rel.split("/")]
    path = os.path.join(SRC, *parts)
    return path if os.path.exists(path) else None

def titleize_color(stem):
    """'151-navyblue' -> 'Navy Blue' (best-effort, from image basename)."""
    tail = stem.split("-", 1)[-1] if "-" in stem else stem
    words = re.findall(r"[a-z]+|[0-9]+", tail.lower())
    if not words:
        return ""
    return " ".join(w.capitalize() for w in words)

# ---------------------------------------------------------------- build
products, problems, copied, missing = [], [], 0, []
cat_count = {}
for idx, p in enumerate(prods, start=1):
    base = f"NR{idx:04d}"                       # NR0001, NR0002, ...
    name = (p.get("name") or "").strip()
    category = (p.get("category") or "General").strip()
    cat_count[category] = cat_count.get(category, 0) + 1
    sname = safe_name(name)
    variants = p.get("variants") or []

    v_out, used_colors = [], set()
    for vi, v in enumerate(variants):
        vid = base + chr(ord("a") + vi)          # NR0001a, NR0001b, ...
        color = (v.get("color") or "").strip()
        im = src_image(v.get("image"))
        if not color:
            color = titleize_color(os.path.splitext(os.path.basename(v.get("image") or ""))[0]) or "Standard"
        # resolve duplicate color names within a product (keep both variants)
        if color.lower() in used_colors:
            stem = os.path.splitext(os.path.basename(v.get("image") or ""))[0]
            alt = titleize_color(stem)
            if alt and alt.lower() not in used_colors:
                color = alt
            else:
                k = 2
                while f"{color} {k}".lower() in used_colors:
                    k += 1
                color = f"{color} {k}"
        used_colors.add(color.lower())
        if im is None:
            missing.append(f"{vid} {name!r}: {v.get('image')!r}")
            img_rel = ""
        else:
            ext = os.path.splitext(im)[1].lower() or ".jpg"
            img_name = f"{sname}_{vid}{ext}"
            shutil.copy(im, os.path.join(IMG_OUT, img_name))
            copied += 1
            img_rel = f"products/images/{img_name}"
        price = v.get("price")
        v_out.append({
            "id": vid,
            "color": color,
            "price": float(price) if price is not None else None,
            "image": img_rel,
        })

    if v_out:
        prices = [v["price"] for v in v_out if v["price"] is not None]
        price = min(prices) if prices else None
        image = v_out[0]["image"]
    else:
        # product with no variants (plans/services): top-level price + image
        price = p.get("price")
        price = float(price) if price is not None else None
        im = src_image(p.get("image"))
        if im is None:
            missing.append(f"{base}a {name!r}: top image {p.get('image')!r}")
            image = ""
        else:
            ext = os.path.splitext(im)[1].lower() or ".jpg"
            img_name = f"{sname}_{base}a{ext}"
            shutil.copy(im, os.path.join(IMG_OUT, img_name))
            copied += 1
            image = f"products/images/{img_name}"

    products.append({
        "id": base + "a",
        "sourceId": p.get("id"),
        "name": name,
        "category": category,
        "price": price,
        "currency": "USD",
        "image": image,
        "variants": v_out,
        "description": desc_to_html(p.get("description")),
    })

doc = {
    "meta": {
        "store": "NewRockWireless",
        "version": 2,
        "updated": datetime.date.today().isoformat(),
        "taxRate": 0.0875,
        "freeShipping": True,
        "perPage": VARIANTS_PER_PAGE,
        "note": "Edit this file to add, remove, or update products. See README.md for the field reference.",
    },
    "products": products,
}
with open(os.path.join(OUT, "products.json"), "w") as f:
    json.dump(doc, f, indent=2, ensure_ascii=False)

print(f"wrote {len(products)} products, {sum(len(p['variants']) for p in products)} variants,"
      f" {copied} images copied -> {OUT}/products.json")
print(f"categories ({len(cat_count)}):")
for c, k in sorted(cat_count.items(), key=lambda x: -x[1]):
    print(f"  {k:>4}  {c}")
if missing:
    print(f"MISSING IMAGES ({len(missing)}):")
    for m in missing[:40]:
        print("  ", m)
else:
    print("missing images: none")