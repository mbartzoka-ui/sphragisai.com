/* consent.js · Μέτρηση διαφημίσεων στο sphragisai.com. Φορτώνεται από το nl.js σε όλες τις σελίδες.

   1) UTM προς την εγγραφή του Sealbot. Αν η σελίδα άνοιξε με utm_*, gclid ή fbclid στη διεύθυνση,
      τα περνάει σε κάθε σύνδεσμο προς admin.sphragisai.com/signup, ώστε η εγγραφή να ξέρει
      ποια διαφήμιση ή ανάρτηση έφερε τον επισκέπτη. Χωρίς cookies, δεν αποθηκεύει τίποτα.

   2) Μπάνερ cookies με Google Consent Mode v2 (basic mode). Μένει ανενεργό όσο τα IDs πιο κάτω
      είναι κενά: τότε δε φαίνεται μπάνερ και δε φορτώνεται τίποτα. Όταν μπει έστω ένα ID,
      εμφανίζεται το μπάνερ. Τα Google tag και Meta Pixel φορτώνονται ΜΟΝΟ μετά από αποδοχή.
      «Απόρριψη όλων» και «Αποδοχή όλων» είναι εξίσου εύκολα (ίδιο μέγεθος, ίδιο στυλ, ένα κλικ).
      Προεπισκόπηση χωρίς IDs: προσθέστε ?cookies=preview στη διεύθυνση οποιασδήποτε σελίδας.
      Πριν μπουν IDs, πρέπει να ενημερωθεί και η Πολιτική απορρήτου (/privacy/ και /en/privacy/). */
(function () {
  "use strict";

  var CFG = {
    googleAds: "",   // π.χ. "AW-123456789"  (Google Ads)
    ga4: "",         // π.χ. "G-XXXXXXXXXX"  (Google Analytics 4, προαιρετικό)
    metaPixel: ""    // π.χ. "123456789012345" (Meta Pixel)
  };
  var MAX_AGE_DAYS = 180;   // μετά από 6 μήνες ρωτάμε ξανά
  var KEY = "sx-consent";

  /* ---------- 1) UTM προς την εγγραφή ---------- */
  try {
    var q = new URLSearchParams(location.search), p = [];
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"].forEach(function (x) {
      if (q.get(x)) p.push(x + "=" + encodeURIComponent(q.get(x)));
    });
    if (p.length) {
      var addUtm = function () {
        document.querySelectorAll('a[href*="admin.sphragisai.com/signup"]').forEach(function (a) {
          if (a.getAttribute("data-utm")) return;
          a.setAttribute("data-utm", "1");
          a.href += (a.href.indexOf("?") > -1 ? "&" : "?") + p.join("&");
        });
      };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addUtm); else addUtm();
    }
  } catch (e) {}

  /* ---------- 2) Cookies και Consent Mode v2 ---------- */
  var preview = /[?&]cookies=preview\b/.test(location.search);
  if (!CFG.googleAds && !CFG.ga4 && !CFG.metaPixel && !preview) return;

  var EN = location.pathname.indexOf("/en/") === 0;
  var T = EN ? {
    title: "Cookies on sphragisai.com",
    text: "We use cookies to measure our ads (Google, Meta) and to see which pages help visitors. They are set only if you agree. You can change your choice at any time from «Cookie settings» at the bottom of every page.",
    privacy: "Privacy policy", privacyHref: "/en/privacy/",
    accept: "Accept all", reject: "Reject all", settings: "Settings", save: "Save choices",
    nec: "Necessary", necD: "Remember your cookie choice. Always on.",
    stats: "Statistics", statsD: "Google Analytics: which pages are visited and how.",
    ads: "Advertising", adsD: "Google Ads and Meta: which ads brought you here.",
    always: "Always on", link: "Cookie settings", close: "Close"
  } : {
    title: "Cookies στο sphragisai.com",
    text: "Χρησιμοποιούμε cookies για να μετράμε τις διαφημίσεις μας (Google, Meta) και να βλέπουμε ποιες σελίδες βοηθούν τους επισκέπτες. Μπαίνουν μόνο αν συμφωνήσετε. Μπορείτε να αλλάξετε την επιλογή σας όποτε θέλετε από τις «Ρυθμίσεις cookies» στο κάτω μέρος κάθε σελίδας.",
    privacy: "Πολιτική απορρήτου", privacyHref: "/privacy/",
    accept: "Αποδοχή όλων", reject: "Απόρριψη όλων", settings: "Ρυθμίσεις", save: "Αποθήκευση επιλογών",
    nec: "Απαραίτητα", necD: "Θυμούνται την επιλογή σας για τα cookies. Πάντα ενεργά.",
    stats: "Στατιστικά", statsD: "Google Analytics: ποιες σελίδες διαβάζονται και πώς.",
    ads: "Διαφήμιση", adsD: "Google Ads και Meta: ποια διαφήμιση σας έφερε εδώ.",
    always: "Πάντα ενεργά", link: "Ρυθμίσεις cookies", close: "Κλείσιμο"
  };

  /* Consent Mode v2: όλα απορριμμένα μέχρι να απαντήσει ο επισκέπτης. */
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    analytics_storage: "denied", functionality_storage: "granted", security_storage: "granted"
  });
  gtag("set", "ads_data_redaction", true);

  function read() {
    try {
      var c = JSON.parse(localStorage.getItem(KEY) || "null");
      if (c && c.v === 1 && Date.now() - c.t < MAX_AGE_DAYS * 864e5) return c;
    } catch (e) {}
    return null;
  }
  function write(stats, ads) {
    var c = { v: 1, stats: !!stats, ads: !!ads, t: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {}
    return c;
  }

  var googleLoaded = false, metaLoaded = false;
  function loadScript(src) {
    var s = document.createElement("script"); s.async = true; s.src = src; document.head.appendChild(s);
  }
  function apply(c, wasGranted) {
    gtag("consent", "update", {
      ad_storage: c.ads ? "granted" : "denied",
      ad_user_data: c.ads ? "granted" : "denied",
      ad_personalization: c.ads ? "granted" : "denied",
      analytics_storage: c.stats ? "granted" : "denied"
    });
    if (preview) return;   // στην προεπισκόπηση δε φορτώνεται τίποτα
    var wantGoogle = (c.ads && CFG.googleAds) || (c.stats && CFG.ga4);
    if (wantGoogle && !googleLoaded) {
      googleLoaded = true;
      loadScript("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(CFG.googleAds || CFG.ga4));
      gtag("js", new Date());
    }
    if (googleLoaded) {
      if (c.ads && CFG.googleAds) gtag("config", CFG.googleAds);
      if (c.stats && CFG.ga4) gtag("config", CFG.ga4, { anonymize_ip: true });
    }
    if (CFG.metaPixel) {
      if (c.ads && !metaLoaded) {
        metaLoaded = true;
        /* Επίσημος κώδικας Meta Pixel, φορτώνεται μόνο μετά από αποδοχή διαφήμισης. */
        !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
          if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = "2.0"; n.queue = []; t = b.createElement(e); t.async = !0;
          t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
        window.fbq("consent", "grant");
        window.fbq("init", CFG.metaPixel);
        window.fbq("track", "PageView");
      } else if (!c.ads && window.fbq) {
        window.fbq("consent", "revoke");
      }
    }
    /* Ανάκληση: σβήνουμε τα cookies που είχαν μπει και ξαναφορτώνουμε τη σελίδα χωρίς αυτά. */
    if (wasGranted && ((wasGranted.ads && !c.ads) || (wasGranted.stats && !c.stats))) {
      document.cookie.split(";").forEach(function (x) {
        var n = x.split("=")[0].trim();
        if (/^(_ga|_gid|_gcl|_fbp|_fbc)/.test(n)) {
          ["", location.hostname, "." + location.hostname.replace(/^www\./, "")].forEach(function (d) {
            document.cookie = n + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" + (d ? "; domain=" + d : "");
          });
        }
      });
      location.reload();
    }
  }

  var css =
    ".sx-ck{position:fixed;left:16px;bottom:16px;z-index:2147483000;max-width:440px;width:calc(100% - 32px);background:var(--ink,#0B1020);color:#EEF0F5;border-radius:14px;padding:22px 22px 18px;border:1px solid rgba(136,146,171,.35);box-shadow:0 18px 50px rgba(11,16,32,.35);font-family:var(--f-body,Inter,system-ui,sans-serif);font-size:14px;line-height:1.55}" +
    ".sx-ck .l{font-family:var(--f-mono,monospace);font-size:11px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:var(--slate,#8892AB);display:flex;align-items:center;gap:8px;margin:0 0 8px}" +
    ".sx-ck .l b{width:7px;height:7px;border-radius:50%;background:var(--seal,#C8323A)}" +
    ".sx-ck p{margin:0 0 14px;color:#C9CFDD}.sx-ck a{color:#EEF0F5}" +
    ".sx-ck .bt{display:grid;grid-template-columns:1fr 1fr;gap:10px}" +
    ".sx-ck button{font:600 14px/1 var(--f-body,Inter,sans-serif);padding:13px 12px;border-radius:10px;cursor:pointer;border:1px solid #EEF0F5;background:#EEF0F5;color:var(--ink,#0B1020)}" +
    ".sx-ck button:hover{background:#fff}" +
    ".sx-ck button.ln{grid-column:1/-1;background:transparent;color:#C9CFDD;border:0;padding:8px;text-decoration:underline;font-weight:500}" +
    ".sx-ck button:focus-visible{outline:2px solid var(--amber,#F5A524);outline-offset:2px}" +
    ".sx-ck .op{display:none;margin:0 0 14px;border-top:1px solid var(--graphite,#1C2440)}.sx-ck.set .op{display:block}" +
    ".sx-ck .op label{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-bottom:1px solid var(--graphite,#1C2440);cursor:pointer}" +
    ".sx-ck .op input{margin-top:3px;width:18px;height:18px;accent-color:var(--seal,#C8323A);flex:none}" +
    ".sx-ck .op strong{display:block;color:#EEF0F5}.sx-ck .op span{color:var(--slate,#8892AB);font-size:13px}" +
    ".sx-ck .sv{display:none}.sx-ck.set .sv{display:block;grid-column:1/-1}.sx-ck.set .ln{display:none}";

  var box = null;
  function show(prev) {
    if (box) { box.remove(); box = null; }
    if (!document.getElementById("sx-ck-css")) {
      var st = document.createElement("style"); st.id = "sx-ck-css"; st.textContent = css; document.head.appendChild(st);
    }
    box = document.createElement("div");
    box.className = "sx-ck";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-labelledby", "sx-ck-t");
    box.innerHTML =
      '<div class="l" id="sx-ck-t"><b></b>' + T.title + '</div>' +
      '<p>' + T.text + ' <a href="' + T.privacyHref + '">' + T.privacy + '</a></p>' +
      '<div class="op">' +
        '<label><input type="checkbox" checked disabled><div><strong>' + T.nec + '</strong><span>' + T.necD + '</span></div></label>' +
        '<label><input type="checkbox" id="sx-ck-s"' + (prev && prev.stats ? " checked" : "") + '><div><strong>' + T.stats + '</strong><span>' + T.statsD + '</span></div></label>' +
        '<label><input type="checkbox" id="sx-ck-a"' + (prev && prev.ads ? " checked" : "") + '><div><strong>' + T.ads + '</strong><span>' + T.adsD + '</span></div></label>' +
      '</div>' +
      '<div class="bt">' +
        '<button type="button" data-k="reject">' + T.reject + '</button>' +
        '<button type="button" data-k="accept">' + T.accept + '</button>' +
        '<button type="button" class="ln" data-k="settings">' + T.settings + '</button>' +
        '<button type="button" class="sv" data-k="save">' + T.save + '</button>' +
      '</div>';
    box.addEventListener("click", function (e) {
      var k = e.target && e.target.getAttribute && e.target.getAttribute("data-k");
      if (!k) return;
      if (k === "settings") { box.classList.add("set"); return; }
      var c = k === "accept" ? write(true, true)
            : k === "reject" ? write(false, false)
            : write(box.querySelector("#sx-ck-s").checked, box.querySelector("#sx-ck-a").checked);
      box.remove(); box = null;
      apply(c, prev);
    });
    document.body.appendChild(box);
  }

  function footerLink() {
    var nav = document.querySelector(".sx-foot nav");
    if (!nav || document.getElementById("sx-ck-link")) return;
    var a = document.createElement("a");
    a.id = "sx-ck-link"; a.href = "#"; a.textContent = T.link;
    a.addEventListener("click", function (e) { e.preventDefault(); show(read()); });
    nav.appendChild(a);
  }

  function start() {
    footerLink();
    var c = read();
    if (c && !preview) apply(c, null); else show(c);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
