/* ============================================================
   NEWROCKWIRELESS — colors.js
   Global color / feature registry.

   * COLOR_LIBRARY  — curated map of known color names to hex.
   * guessColorHex  — resolves ANY color name to a hex value:
                      exact match -> fuzzy substring -> tail words
                      -> deterministic pastel derived from the name.
   * ColorRegistry  — the site-wide map of color -> hex. New colors
                      are registered automatically at startup from
                      products.json, so a brand-new color/feature on
                      a new product becomes instantly pickable
                      everywhere (cards, detail pages, cart chips)
                      with no other code changes.

   If a product variant in products.json carries its own "hex"
   value, that wins over the guess.
   ============================================================ */
(function () {
  "use strict";

  var COLOR_LIBRARY = {
    /* ---- neutrals ---- */
    "black": "#141416",
    "obsidian": "#0B0B0F",
    "obsidian black": "#0B0B0F",
    "space black": "#101014",
    "onyx": "#121212",
    "charcoal": "#36454F",
    "graphite": "#3F4346",
    "space gray": "#4A4A4E",
    "gray": "#8E8E93",
    "grey": "#8E8E93",
    "silver": "#C7C9CB",
    "cosmic silver": "#B9BCC2",
    "titanium silver": "#C0C0C8",
    "titanium": "#878681",
    "titanium gray": "#5C5B57",
    "pewter": "#8E9289",
    "white": "#FAFAF8",
    "starlight": "#F0EAE0",
    "porcelain": "#F2EDE4",
    "cream": "#F7F3E3",
    "ivory": "#F6F1E3",
    "beige": "#EAE3D2",
    "yellow beige": "#E3D2A2",
    "natural": "#E8E4D9",
    "natural titanium": "#BEB8AE",
    "sand": "#DDB887",
    "tan": "#D2B48C",
    "khaki": "#B7A77E",
    "mocha": "#967969",
    "mocha gold": "#C9A66B",
    "hazel": "#9C7A5B",
    "smoke": "#8A8F94",
    "slate": "#5A6672",
    "gunmetal": "#2A3439",

    /* ---- blues ---- */
    "blue": "#3B6EA5",
    "sky blue": "#7FB2D9",
    "blue sky": "#7FB2D9",
    "cloud blue": "#A8C6D8",
    "glacier blue": "#A9C3D4",
    "ocean blue": "#1F6FB2",
    "deep blue": "#1B3A6B",
    "navy": "#1F3A5F",
    "navy blue": "#1F3A5F",
    "midnight blue": "#191923",
    "cobalt blue": "#2B4BA0",
    "royal blue": "#3A55A8",
    "electric blue": "#2E6DF6",
    "indigo blue": "#3F51B5",
    "denim blue": "#4A6B8A",
    "blue denim": "#4A6B8A",
    "gradient blue": "#3D6EB5",
    "blue gradient": "#3D6EB5",
    "cyan": "#2BB3C0",
    "aqua": "#4FC3D9",
    "teal": "#0F7E7E",
    "turquoise": "#30C5B2",
    "green blue": "#2E8B8B",

    /* ---- greens ---- */
    "green": "#4A7C59",
    "sage": "#8A9B7C",
    "olive": "#6B7A3C",
    "forest green": "#2D5A3D",
    "mint green": "#98D8B0",
    "lime": "#B4D335",
    "citron green": "#C5D64E",
    "canopy green": "#3E6B4F",
    "jade": "#00A86B",
    "emerald": "#2E8B57",
    "botanical print": "#4E7A52",

    /* ---- reds / oranges / yellows ---- */
    "red": "#C0392B",
    "glimmer garnet": "#7A2E45",
    "burgundy": "#6E1F2E",
    "maroon": "#5E1F26",
    "coral": "#FF7F50",
    "coral pink": "#F08080",
    "sunset rose": "#E28B8B",
    "blush": "#E8B4B8",
    "salmon": "#FA8072",
    "peach": "#FFCBA4",
    "apricot": "#FBCEB1",
    "terracotta": "#C86B4E",
    "rust": "#B7410E",
    "cosmic orange": "#D96C2C",
    "orange": "#E67E22",
    "amber": "#FFBF00",
    "mustard": "#D19F2F",
    "yellow": "#F4C430",
    "canary yellow": "#FFD23F",
    "champagne": "#F7E7CE",
    "gold": "#D4B872",
    "champagne gold": "#E0C890",
    "bronze": "#A0784A",
    "copper": "#B87333",
    "brass": "#B5A642",

    /* ---- purples / pinks ---- */
    "purple": "#7D5BA6",
    "sunset purple": "#8E6BA8",
    "sparkling grape": "#6E4A7E",
    "lavender": "#B57EDC",
    "violet": "#7F5AF9",
    "magenta": "#C2278D",
    "fuchsia": "#B23AEE",
    "pink": "#F48FB1",
    "rose gold": "#B76E79",
    "purple gradient": "#8E5BA6",

    /* ---- source-catalog quirks & finishes ---- */
    "pantone shadow": "#4E5A65",
    "cano": "#6B7A4E",          /* JBL catalog typo for "camo" */
    "camo": "#6B7A4E",
    "squad": "#5B7A3E",
    "iridescent": "#C8D8E4",
    "holographic": "#D8E4EC",
    "transparent": "#E8ECEF",
    "clear": "#E8ECEF",
    "frosted": "#E4E7E9"
  };

  /* longest keys first so fuzzy matching prefers specific names */
  var LIB_KEYS = Object.keys(COLOR_LIBRARY).sort(function (a, b) { return b.length - a.length; });

  function hashHue(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h % 360;
  }

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    var k = function (n) { return (n + h / 30) % 12; };
    var a = s * Math.min(l, 1 - l);
    var f = function (n) { return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); };
    var to = function (x) { return Math.round(255 * x).toString(16).padStart(2, "0"); };
    return "#" + to(f(0)) + to(f(8)) + to(f(4));
  }

  /** Resolve any color name to a hex value. Never returns null. */
  function guessColorHex(name) {
    var key = String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!key) return "#8A9B7C";
    if (COLOR_LIBRARY[key]) return COLOR_LIBRARY[key];

    /* fuzzy: a library key contained in the name (or vice versa) */
    for (var i = 0; i < LIB_KEYS.length; i++) {
      var k = LIB_KEYS[i];
      if (k.length >= 4 && (key.indexOf(k) !== -1 || k.indexOf(key) !== -1)) return COLOR_LIBRARY[k];
    }

    /* tail words: "Deep Ocean Blue" -> "ocean blue" */
    var words = key.split(" ");
    for (var w = 1; w < words.length; w++) {
      var tail = words.slice(w).join(" ");
      if (COLOR_LIBRARY[tail]) return COLOR_LIBRARY[tail];
    }
    for (var w2 = 1; w2 < words.length; w2++) {
      var t2 = words.slice(w2).join(" ");
      if (t2.length > 3) {
        for (var j = 0; j < LIB_KEYS.length; j++) {
          var k2 = LIB_KEYS[j];
          if (k2.length >= 4 && (t2.indexOf(k2) !== -1 || k2.indexOf(t2) !== -1)) return COLOR_LIBRARY[k2];
        }
      }
    }

    /* unknown name -> deterministic, pleasant pastel derived from the name */
    var hue = hashHue(key);
    var light = 56 + (hue % 10);
    return hslToHex(hue, 38, light);
  }

  /** Site-wide color registry. Auto-registers on first use. */
  var ColorRegistry = {
    map: new Map(),
    ensure: function (name, hex) {
      var k = String(name || "").trim().toLowerCase();
      if (!k) return null;
      if (!this.map.has(k)) this.map.set(k, hex || guessColorHex(name));
      return this.map.get(k);
    },
    get: function (name) {
      var k = String(name || "").trim().toLowerCase();
      if (!k) return "#8A9B7C";
      if (!this.map.has(k)) this.ensure(name);
      return this.map.get(k);
    },
    all: function () { return Object.fromEntries(this.map); }
  };

  window.COLOR_LIBRARY = COLOR_LIBRARY;
  window.guessColorHex = guessColorHex;
  window.ColorRegistry = ColorRegistry;
})();