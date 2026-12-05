"use strict";
/* ============================================================
   ZENTRIX HOMELAB — data layer + rendering + WYSIWYG editing
   Storage: localStorage key "zentrix-homelab-v1"
   XSS-safety: all user data rendered via textContent/createElement,
   attribute values set via element.setAttribute with URL validation.
   ============================================================ */

const STORAGE_KEY = "zentrix-homelab-v1";

/* ---- helpers ---- */
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "");
function uid() { return "g" + Math.random().toString(36).slice(2, 10); }

/* URL validation: only http(s) — blocks javascript:, data:, vbscript: etc. */
function safeUrl(raw) {
  let u = esc(raw).trim();
  if (!u) return null;
  /* block dangerous schemes BEFORE any normalization */
  if (/^(javascript|data|vbscript|file|blob|about|ws|wss):/i.test(u)) return null;
  if (!/^https?:\/\//i.test(u)) {
    u = (/^(localhost|\d{1,3}(\.\d{1,3}){3}|[a-z0-9][a-z0-9.-]*\.[a-z]{2,}|[a-z0-9-]+)([:\/])/i.test(u + "/") ? "http://" : "https://") + u;
  }
  try {
    const p = new URL(u);
    if (p.protocol !== "http:" && p.protocol !== "https:") return null;
    return p.href;
  } catch { return null; }
}
/* icons: allow only https (or http for LAN) image URLs */
function safeIcon(raw) {
  const u = esc(raw).trim();
  if (!u) return null;
  try {
    const p = new URL(u, location.href);
    if (p.protocol !== "https:" && p.protocol !== "http:") return null;
    return p.href;
  } catch { return null; }
}
function initialOf(name) { return esc(name).trim().charAt(0).toUpperCase() || "?"; }

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ---- settings (theme / background / clock / language) ---- */
const SETTINGS_KEY = STORAGE_KEY + "-settings";
const BG_IMAGE_KEY = STORAGE_KEY + "-bgimage";   /* data-URL of the custom background */
const THEMES = ["binary", "phosphor", "amber", "arctic", "contrast", "deepspace", "glass"];
const BGS = ["pcb", "tron", "static", "custom", "starfield", "immich"];
const BG_IMAGE_MAX = 4 * 1024 * 1024;            /* 4 MB raw size limit */
const BG_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
/* accent color per theme as raw rgb — feeds the canvas backgrounds */
const THEME_ACCENT_RGB = {
  "binary": "78, 225, 160",
  "phosphor": "57, 255, 20",
  "amber": "255, 176, 0",
  "arctic": "10, 125, 92",
  "contrast": "0, 229, 255",
  "deepspace": "125, 140, 255",
};
const THEME_ACCENT_HEX = {
  "binary": "#4ee1a0", "phosphor": "#39ff14", "amber": "#ffb000",
  "arctic": "#0a7d5c", "contrast": "#00e5ff", "deepspace": "#7d8cff",
  "glass": "#4ee1a0",
};
function themeAccentHex(theme) {
  return THEME_ACCENT_HEX[theme || settings.theme] || THEME_ACCENT_HEX.binary;
}
let settings = { theme: "binary", bg: "pcb", clock: true, compact: false, gridColumns: 0, layout: "auto", title: "homelab", accent: {} };
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") {
        if (THEMES.includes(p.theme)) settings.theme = p.theme;
        if (BGS.includes(p.bg)) settings.bg = p.bg;
        if (typeof p.clock === "boolean") settings.clock = p.clock;
      if (typeof p.compact === "boolean") settings.compact = p.compact;
      if (p.gridColumns === "auto" || (typeof p.gridColumns === "number" && p.gridColumns >= 2 && p.gridColumns <= 8)) settings.gridColumns = p.gridColumns;
      if (["auto", "list", "grid"].includes(p.layout)) settings.layout = p.layout;
      if (typeof p.title === "string") settings.title = p.title.slice(0, 40);
      if (p.accent && typeof p.accent === "object") {
        for (const [k, v] of Object.entries(p.accent)) {
          if (/^#[0-9a-f]{6}$/i.test(v)) settings.accent[k] = v;
        }
      }
      }
    }
  } catch (e) {}
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
}
function themeAccentRgb() {
  let cs = "";
  try {
    if (typeof getComputedStyle === "function") {
      cs = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    }
  } catch (e) { /* engine without getComputedStyle — use table below */ }
  /* resolve hex → raw rgb for canvas use */
  const m = cs.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }
  return THEME_ACCENT_RGB[settings.theme] || THEME_ACCENT_RGB.binary;
}
function applyTheme() {
  if (settings.theme === "binary") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", settings.theme);
  /* per-theme custom accent (⚙ color picker) overrides the theme default */
  const custom = settings.accent[settings.theme];
  if (custom) {
    document.documentElement.style.setProperty("--accent", custom);
    const n = parseInt(custom.slice(1), 16);
    document.documentElement.style.setProperty("--accent-dim", `rgba(${(n>>16)&255}, ${(n>>8)&255}, ${n&255}, 0.12)`);
  } else {
    document.documentElement.style.removeProperty("--accent");
    document.documentElement.style.removeProperty("--accent-dim");
  }
  if (settings.theme === "arctic") {
    /* plate handles contrast — clear any sampled classes from previous dark themes */
    document.querySelectorAll("#board .group-head").forEach(h => h.classList.remove("light-on-dark", "dark-on-light"));
  }
  if (window.ZENTRIX_BG) window.ZENTRIX_BG.apply({ accentRgb: themeAccentRgb() });
  /* photo backgrounds: theme change alters header base colors → re-sample contrast */
  if (typeof window.ZENTRIX_ADAPT === "function") setTimeout(window.ZENTRIX_ADAPT, 30);
}
function applyBg() {
  document.body.dataset.bg = settings.bg;   /* CSS hooks (arctic header plate etc.) */
  if (!window.ZENTRIX_BG) return;
  if (settings.bg === "custom") {
    const url = localStorage.getItem(BG_IMAGE_KEY);
    window.ZENTRIX_BG.apply({ mode: "custom", imageUrl: url || null });
    updateBgUploadUi();
  } else {
    window.ZENTRIX_BG.apply({ mode: settings.bg });
  }
}
/* upload UI visibility + labels depend on selected mode */
function updateBgUploadUi() {
  const row = $("#bg-upload-row"); if (!row) return;
  const isCustom = settings.bg === "custom";
  row.style.display = isCustom ? "" : "none";
  if (!isCustom) return;
  const has = !!localStorage.getItem(BG_IMAGE_KEY);
  const btnClear = $("#btn-bg-clear"); if (btnClear) btnClear.style.display = has ? "" : "none";
  const lbl = $("#lbl-bg-upload"); if (lbl) lbl.textContent = t("set_bg_upload");
  const btnUp = $("#btn-bg-upload"); if (btnUp) btnUp.textContent = t("bg_upload_btn");
  const btnCl = $("#btn-bg-clear"); if (btnCl) btnCl.textContent = t("bg_upload_clear");
  const hint = $("#hint-bg-upload"); if (hint) hint.textContent = "JPG/PNG/WebP, max 4 MB";
}
function applyClock() {
  const c = document.querySelector(".clock");
  if (c) c.style.display = settings.clock ? "" : "none";
  document.body.classList.toggle("clock-hidden", !settings.clock);
}
function applySettings() { applyTheme(); applyBg(); applyClock(); }


/* ---- i18n: 24 languages (window.ZENTRIX_I18N from i18n.js) ---- */
const I18N = window.ZENTRIX_I18N || { default: "de", rtl: ["ar"], strings: {} };
const LANG_KEY = STORAGE_KEY + "-lang";
const FALLBACK_LANG = "en";
let currentLang = (() => {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved && I18N.strings[saved]) return saved;
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || I18N.default;
  const norm = (nav || "").toLowerCase();
  /* direct hit or prefix match (de-AT → de, zh-TW → zh-CN fallback below) */
  if (I18N.strings[nav]) return nav;
  const base = norm.split("-")[0];
  if (I18N.strings[norm]) return norm;
  if (base === "zh") return I18N.strings["zh-CN"] ? "zh-CN" : I18N.default;
  if (I18N.strings[base]) return base;
  return I18N.default;
})();
function t(key, vars) {
  let s = (I18N.strings[currentLang] && I18N.strings[currentLang][key])
       ?? (I18N.strings[FALLBACK_LANG] && I18N.strings[FALLBACK_LANG][key])
       ?? (I18N.strings[I18N.default] && I18N.strings[I18N.default][key])
       ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll("{" + k + "}", String(v));
  return s;
}
/* apply static UI strings + language direction; call on boot and on language switch */
function applyI18n() {
  document.documentElement.lang = currentLang;
  document.documentElement.dir = I18N.rtl.includes(currentLang) ? "rtl" : "ltr";
  const $id = (id) => document.getElementById(id);
  const chip = $id("sync-chip"); if (chip) chip.title = t("sync_chip_title");
  const btnEdit = $id("btn-edit");
  if (btnEdit) {
    /* icon-only edit button (pencil / check) with tooltip */
    btnEdit.textContent = editMode ? "✓" : "✎";
    btnEdit.title = editMode ? t("done") : t("edit");
    btnEdit.setAttribute("aria-label", btnEdit.title);
  }
  const btnExport = $id("btn-export"); if (btnExport) { btnExport.textContent = t("export"); btnExport.title = t("export_title"); }
  const btnImport = $id("btn-import"); if (btnImport) { btnImport.textContent = t("import"); btnImport.title = t("import_title"); }
  const btnReset = $id("btn-reset"); if (btnReset) { btnReset.textContent = t("reload"); btnReset.title = t("reload_title"); }
  const search = $id("search"); if (search) search.placeholder = t("search_placeholder");
  const noRes = $id("no-results"); if (noRes) noRes.textContent = t("no_results");
  const addGroup = $id("btn-addgroup"); if (addGroup) addGroup.textContent = t("add_group_btn");
  const footer = document.querySelector("footer");
  if (footer) footer.innerHTML = "";
  if (footer) {
    const mkKbd = (label) => { const k = document.createElement("span"); k.className = "kbd"; k.textContent = label; return k; };
    footer.append(
      mkKbd("Strg"), document.createTextNode("+"), mkKbd("K"), document.createTextNode(" " + t("footer_search") + " · "),
      mkKbd("Esc"), document.createTextNode(" " + t("footer_clear") + " · " + t("footer_autosave") + " · Zentrix Agent / Binary language")
    );
  }
  const lblFor = (id, txt) => { const el = $id(id); if (el) el.textContent = txt; };
  lblFor("lbl-bm-import", t("bm_section"));
  lblFor("hint-bm", t("bm_hint"));
  const btnBookmarks = $id("btn-bookmarks"); if (btnBookmarks) { btnBookmarks.textContent = t("bm_import"); btnBookmarks.title = t("bm_import_title"); }
  const btnBmv = $id("btn-bookmarks-view"); if (btnBmv) btnBmv.title = t("bmv_btn_title");
  lblFor("bmv-title", t("bmv_title"));
  lblFor("bmv-empty", t("bmv_empty"));
  const bmvClose = $id("btn-bmv-close"); if (bmvClose) bmvClose.title = t("bmv_close");
  lblFor("modal-title", editingLink ? t("modal_edit_title") : t("modal_add_title"));
  /* topology view (ARP-Tabelle & IP-Verteilung) */
  lblFor("lbl-topo-title", t("topo_title", "ARP-TABELLE & IP-VERTEILUNG"));
  lblFor("lbl-topo-rescan", t("topo_rescan", "Aktualisieren"));
  lblFor("lbl-topo-hint", t("topo_hint", "Bereich anklicken zum Aufklappen · Gerät klicken für Details"));
  const topoFilter = $id("topo-f-text"); if (topoFilter) topoFilter.placeholder = t("topo_filter_ph", "Filter: IP / MAC / Hostname / Lease-Typ / Hersteller …");
  const topoAll = $id("topo-f-all"); if (topoAll) { const n = $id("topo-n-all"); topoAll.childNodes[0] && (topoAll.childNodes[0].textContent = t("topo_all", "alle") + " ("); }
  const topoOnline = $id("topo-f-online"); if (topoOnline) topoOnline.textContent = t("topo_online", "nur online");
  const topoArea = $id("topo-f-area"); if (topoArea && topoArea.options[0]) topoArea.options[0].textContent = t("topo_area_all", "bereich: alle");
  const topoVendor = $id("topo-f-vendor"); if (topoVendor && topoVendor.options[0]) topoVendor.options[0].textContent = t("topo_vendor_all", "hersteller: alle");
  /* topology settings pane */
  lblFor("lbl-topo-src", t("topo_src_label", "Geräte-Quellen"));
  lblFor("lbl-topo-opnsense", "OPNsense (API)");
  lblFor("lbl-topo-opnsense-hint", t("topo_opn_hint", "Key/Secret bleiben auf dem Server (write-only)"));
  lblFor("lbl-topo-fritzbox", t("topo_fb_label", "FRITZ!Box (TR-064)"));
  lblFor("lbl-topo-fb-hint", t("topo_fb_pw_hint", "Passwort bleibt auf dem Server (write-only) · nur im Heimnetz verwenden"));
  const fbUserInp = $id("set-topo-fb-user"); if (fbUserInp) fbUserInp.placeholder = t("topo_fb_user", "Benutzer (nicht admin)");
  const fbPwInp = $id("set-topo-fb-password"); if (fbPwInp) fbPwInp.placeholder = t("topo_fb_pw_field", "Passwort");
  const fbTestBtn = $id("btn-topo-fb-test"); if (fbTestBtn) fbTestBtn.textContent = t("topo_test_btn", "Verbindung testen");
  const opnTestBtn = $id("btn-topo-opnsense-test"); if (opnTestBtn) opnTestBtn.textContent = t("topo_test_btn", "Verbindung testen");
  lblFor("lbl-topo-mdns", "mDNS (passiv)");
  const mdnsOn = $id("lbl-topo-mdns-on"); if (mdnsOn) mdnsOn.textContent = t("topo_mdns_on", "Empfangen von mDNS-Broadcasts aktivieren");
  /* ddns settings pane */
  lblFor("lbl-ddns", t("ddns_lbl", "Dynamisches DNS (A-Record Updater)"));
  lblFor("lbl-ddns-url", t("ddns_url", "Update-URL"));
  lblFor("lbl-ddns-url-hint", t("ddns_url_hint", "Platzhalter: {ip} {host} {user} {pass} — ohne {user}:{pass} im URL werden Zugangsdaten als HTTP-Basic-Auth gesendet"));
  lblFor("lbl-ddns-host", t("ddns_host", "Hostname (A-Record)"));
  lblFor("lbl-ddns-iphost", t("ddns_iphost", "Öffentliche IP ermitteln über"));
  lblFor("lbl-ddns-iphost-hint", t("ddns_iphost_hint", "leer = Dashboard-Standard"));
  lblFor("lbl-ddns-user", t("ddns_user", "Benutzer"));
  lblFor("lbl-ddns-pw", t("ddns_pw", "Passwort (write-only)"));
  lblFor("lbl-ddns-pw-hint", t("ddns_pw_hint", "Passwort bleibt auf dem Server (write-only)"));
  lblFor("lbl-ddns-check", t("ddns_check", "Prüfintervall (Sekunden)"));
  lblFor("lbl-ddns-update", t("ddns_update", "Updateintervall (Sekunden, Mindestabstand)"));
  lblFor("lbl-ddns-on", t("ddns_on", "DDNS-Updater aktivieren"));
  lblFor("lbl-ddns-status", t("ddns_status", "Status"));
  const ddnsTest = $id("btn-ddns-test"); if (ddnsTest) ddnsTest.textContent = t("ddns_test", "Verbindung testen");
  const ddnsCheck = $id("btn-ddns-check"); if (ddnsCheck) ddnsCheck.textContent = t("ddns_check_now", "Jetzt prüfen");
  const ddnsUpdate = $id("btn-ddns-update"); if (ddnsUpdate) ddnsUpdate.textContent = t("ddns_update_now", "Jetzt aktualisieren");
  const ddnsSave = $id("btn-ddns-save"); if (ddnsSave) ddnsSave.textContent = t("btn_save");
  const ddnsPwInp = $id("set-ddns-password"); if (ddnsPwInp) ddnsPwInp.placeholder = t("ddns_pw", "Passwort (write-only)");
  /* topo table headers */
  const topoHead = document.querySelector("#topo-table .topo-head-row");
  if (topoHead) {
    const heads = [t("topo_col_st", "ST"), t("topo_col_host", "HOSTNAME"), t("topo_col_ip", "IP"),
                   t("topo_col_mac", "MAC"), t("topo_col_vendor", "HERSTELLER"), t("topo_col_src", "QUELLEN")];
    topoHead.querySelectorAll("span").forEach((sp, i2) => { if (heads[i2]) sp.textContent = heads[i2]; });
  }
  /* modal labels */
  const fNameLabel = document.querySelector('label[for="f-name"]'); if (fNameLabel) fNameLabel.textContent = t("label_name");
  const fUrlLabel = document.querySelector('label[for="f-url"]'); if (fUrlLabel) fUrlLabel.textContent = t("label_url");
  const fIconLabel = document.querySelector('label[for="f-icon"]');
  if (fIconLabel) {
    fIconLabel.textContent = "";
    const hint = document.createElement("span");
    hint.textContent = "— " + t("hint_icon_word");
    hint.style.cssText = "text-transform:none";
    fIconLabel.append(t("label_icon") + " ", hint);
  }
  const fGroupLabel = document.querySelector('label[for="f-group"]'); if (fGroupLabel) fGroupLabel.textContent = t("label_group");
  const hintUrl = document.querySelector("#f-url + .hint"); if (hintUrl) hintUrl.textContent = t("hint_url");
  const fName = $id("f-name"); if (fName) fName.placeholder = t("ph_name");
  const fUrl = $id("f-url"); if (fUrl) fUrl.placeholder = t("ph_url");
  const fIcon = $id("f-icon"); if (fIcon) fIcon.placeholder = t("ph_icon");
  const btnCancel = $id("btn-cancel"); if (btnCancel) btnCancel.textContent = t("btn_cancel");
  const btnSave = $id("btn-save"); if (btnSave) btnSave.textContent = t("btn_save");
  /* token modal */
  const tokenH = document.querySelector("#token-backdrop h3"); if (tokenH) tokenH.textContent = t("token_title");
  const fTokenLabel = document.querySelector('label[for="f-token"]'); if (fTokenLabel) fTokenLabel.textContent = t("label_token");
  const fToken = $id("f-token"); if (fToken) fToken.placeholder = t("ph_token");
  const hintToken = document.querySelector("#f-token + .hint"); if (hintToken) hintToken.textContent = t("hint_token");
  const btnTokCancel = $id("btn-token-cancel"); if (btnTokCancel) btnTokCancel.textContent = t("btn_offline");
  const btnTokSave = $id("btn-token-save"); if (btnTokSave) btnTokSave.textContent = t("btn_remember");
  /* settings modal */
  const settingsTitle = $id("settings-title"); if (settingsTitle) settingsTitle.textContent = t("settings_title");
  const lblAppearance = $id("lbl-appearance"); if (lblAppearance) lblAppearance.textContent = t("set_appearance");
  const favHint = $id("lbl-fav-hint"); if (favHint) favHint.textContent = t("fav_default_hint", "PNG/ICO/SVG, max 256 KB — Standard: großes rotes Z");
  const lblTheme = $id("lbl-theme"); if (lblTheme) lblTheme.textContent = t("set_theme");
  const lblBackground = $id("lbl-background"); if (lblBackground) lblBackground.textContent = t("set_background");
  const lblClock = $id("lbl-clock"); if (lblClock) lblClock.textContent = t("set_clock");
  const lblData = $id("lbl-data"); if (lblData) lblData.textContent = t("set_data");
  const themeSel = $id("set-theme");
  if (themeSel) {
    const themeNames = { binary: t("theme_binary"), phosphor: t("theme_phosphor"), amber: t("theme_amber"), arctic: t("theme_arctic"), contrast: t("theme_contrast"), deepspace: t("theme_deepspace"), glass: t("theme_glass") };
    for (const opt of themeSel.options || []) if (themeNames[opt.value]) opt.textContent = themeNames[opt.value];
  }
  const bgSel = $id("set-background");
  if (bgSel) {
    const bgNames = { pcb: t("bg_pcb"), tron: t("bg_tron"), static: t("bg_static"), custom: t("bg_custom"), starfield: t("bg_starfield") };
    for (const opt of bgSel.options || []) if (bgNames[opt.value]) opt.textContent = bgNames[opt.value];
  }
  const lblBgUpload = $id("lbl-bg-upload"); if (lblBgUpload) lblBgUpload.textContent = t("set_bg_upload");
  const btnBgUpload = $id("btn-bg-upload"); if (btnBgUpload) btnBgUpload.textContent = t("bg_upload_btn");
  const btnBgClear = $id("btn-bg-clear"); if (btnBgClear) btnBgClear.textContent = t("bg_upload_clear");
  const hintBgUpload = $id("hint-bg-upload"); if (hintBgUpload) hintBgUpload.textContent = "JPG/PNG/WebP, max 4 MB";
  /* appearance section (new) */
  const lblCompact = $id("lbl-compact"); if (lblCompact) lblCompact.textContent = t("lbl_compact");
  const lblGridColumns = $id("lbl-grid-columns"); if (lblGridColumns) lblGridColumns.textContent = t("lbl_grid_columns");
  const lblLangfollow = $id("lbl-langfollow"); if (lblLangfollow) lblLangfollow.textContent = t("lbl_langfollow");
  const colsSel2 = $id("set-grid-columns");
  if (colsSel2) {
    const gridNames = { auto: t("grid_opt_auto"), groups: t("grid_opt_groups"),
                        "4": "4", "5": "5", "6": "6", "8": "8" };
    for (const opt of colsSel2.options || []) if (gridNames[opt.value]) opt.textContent = gridNames[opt.value];
  }
  const searchToggle = $id("btn-search-toggle"); if (searchToggle) searchToggle.title = t("search_toggle_title");
  /* branding section (new) */
  const lblBranding = $id("lbl-branding"); if (lblBranding) lblBranding.textContent = t("lbl_branding");
  const lblTitle = $id("lbl-title"); if (lblTitle) lblTitle.textContent = t("lbl_title");
  const lblFavicon = $id("lbl-favicon"); if (lblFavicon) lblFavicon.textContent = t("lbl_favicon");
  const lblAccent = $id("lbl-accent"); if (lblAccent) lblAccent.textContent = t("lbl_accent");
  const btnFavUpload = $id("btn-fav-upload"); if (btnFavUpload) btnFavUpload.textContent = t("bg_upload_btn");
  const btnFavClear = $id("btn-fav-clear"); if (btnFavClear) btnFavClear.textContent = t("fav_reset");
  const btnAccentApply = $id("set-accent-apply"); if (btnAccentApply) btnAccentApply.textContent = t("accent_apply");
  const btnAccentReset = $id("set-accent-reset"); if (btnAccentReset) btnAccentReset.textContent = t("accent_reset");
  /* info pane */
  const tabInfo = $id("tab-info"); if (tabInfo) tabInfo.textContent = t("set_info");
  const lblInfoTitle = $id("lbl-info-title"); if (lblInfoTitle) lblInfoTitle.textContent = t("info_title");
  const infoVersionKey = $id("info-version-key"); if (infoVersionKey) infoVersionKey.textContent = t("info_version");
  const infoRepoKey = $id("info-repo-key"); if (infoRepoKey) infoRepoKey.textContent = t("info_repo");
  const lblInfoManuals = $id("lbl-info-manuals"); if (lblInfoManuals) lblInfoManuals.textContent = t("info_manuals");
  const infoManualEn = $id("info-manual-en"); if (infoManualEn) infoManualEn.textContent = "🇬🇧 " + t("info_manual_en");
  const infoManualDe = $id("info-manual-de"); if (infoManualDe) infoManualDe.textContent = "🇩🇪 " + t("info_manual_de");
  const infoManualFr = $id("info-manual-fr"); if (infoManualFr) infoManualFr.textContent = "🇫🇷 " + t("info_manual_fr");
  /* immich settings section */
  const tabImmich = $id("tab-immich"); if (tabImmich) tabImmich.textContent = t("tab_immich");
  const lblImmich = $id("lbl-immich"); if (lblImmich) lblImmich.textContent = t("lbl_immich");
  const lblImmichUrl = $id("lbl-immich-url"); if (lblImmichUrl) lblImmichUrl.textContent = t("lbl_immich_url");
  const lblImmichKey = $id("lbl-immich-key"); if (lblImmichKey) lblImmichKey.textContent = t("lbl_immich_key");
  const lblImmichAlbum = $id("lbl-immich-album"); if (lblImmichAlbum) lblImmichAlbum.textContent = t("lbl_immich_album");
  const lblImmichInterval = $id("lbl-immich-interval"); if (lblImmichInterval) lblImmichInterval.textContent = t("lbl_immich_interval");
  const btnImmichTestL = $id("btn-immich-test"); if (btnImmichTestL) btnImmichTestL.textContent = t("immich_test_btn");
  const btnImmichSaveL = $id("btn-immich-save"); if (btnImmichSaveL) btnImmichSaveL.textContent = t("immich_save_btn");
  /* bg dropdown option label */
  const bgSelI18n = $id("set-background");
  if (bgSelI18n) { const o = bgSelI18n.querySelector('option[value="immich"]'); if (o) o.textContent = t("bg_immich"); }
  const setCompactChk = $id("set-compact");
  if (setCompactChk) {
    /* checkbox label text lives in the adjacent span (lbl-compact) — handled above */
  }
  const btnSettingsClose = $id("btn-settings-close"); if (btnSettingsClose) btnSettingsClose.textContent = t("btn_close");
  /* settings tabs */
  const tabNames = { "tab-appearance": t("set_appearance"), "tab-branding": t("tab_branding_short"), "tab-immich": t("tab_immich"), "tab-topology": t("tab_topologie"), "tab-ddns": t("ddns_tab", "DDNS"), "tab-data": t("set_data"), "tab-info": t("set_info") };
  for (const [tid, label] of Object.entries(tabNames)) {
    const el = $id(tid); if (el) el.textContent = label;
  }
  /* pair buttons */
  for (const btn of document.querySelectorAll(".pair-btn")) {
    const active = btn.classList.contains("active");
    btn.title = active ? t("pair_off") : t("pair_on");
  }
  const gearBtn = $id("btn-settings"); if (gearBtn) gearBtn.title = t("gear_title");
  const lblLanguage = $id("lbl-language"); if (lblLanguage) lblLanguage.textContent = t("set_language");
  /* settings language select — the single language control */
  const setLangSel = $id("set-language");
  if (setLangSel) {
    setLangSel.textContent = "";
    for (const code of Object.keys(I18N.strings)) {
      const opt = document.createElement("option");
      opt.value = code; opt.textContent = LANG_NAMES[code] || code;
      setLangSel.appendChild(opt);
    }
    for (const opt of setLangSel.options || []) if (opt.value === currentLang) opt.selected = true;
  }
}
function setLang(lang) {
  if (!I18N.strings[lang]) return;
  currentLang = lang;
  localStorage.setItem(LANG_KEY, lang);
  applyI18n();
  render($("#search").value);
  tickClock();
}
const LANG_NAMES = {
  "de": "Deutsch", "en": "English", "fr": "Français", "es": "Español", "it": "Italiano",
  "pt": "Português", "nl": "Nederlands", "da": "Dansk", "sv": "Svenska", "nb": "Norsk bokmål",
  "fi": "Suomi", "pl": "Polski", "cs": "Čeština", "sk": "Slovenčina", "hu": "Magyar",
  "ro": "Română", "bg": "Български", "el": "Ελληνικά", "tr": "Türkçe", "ru": "Русский",
  "uk": "Українська", "ja": "日本語", "zh-CN": "简体中文", "ar": "العربية",
};



/* ---- state ---- */
let data = { groups: [] };  // no seed data in client code — server (links.json) is the single source of truth
let editMode = false;
let editingGroup = null;   // group obj when editing a link inside it
let editingLink = null;    // link obj being edited
let serverAvailable = false;
let saveTimer = null;      // debounce für Auto-Save

/* ---- persistence: server API mit localStorage-Fallback ---- */
function getToken() { return localStorage.getItem(STORAGE_KEY + "-token") || ""; }
function setToken(t) { localStorage.setItem(STORAGE_KEY + "-token", t); }
function localSave() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) {} }

function setSync(state, text) {
  const chip = $("#sync-chip");
  chip.className = "sync-chip " + (state || "");
  chip.textContent = text;
}

async function serverLoad() {
  try {
    const res = await fetch("/api/links", { headers: { "Cache-Control": "no-store" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const remote = await res.json();
    if (remote && Array.isArray(remote.groups)) {
      data = remote;
      localSave(); // offline-Kopie auffrischen
      serverAvailable = true;
      setSync("ok", t("sync_server"));
      return true;
    }
  } catch (e) {
    console.info("Server nicht erreichbar — lokale Daten", e.message);
  }
  /* Fallback: localStorage */
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.groups)) { data = parsed; setSync("", t("sync_local")); return false; }
    }
  } catch (e) {}
  setSync("err", t("sync_offline"));
  return false;
}

/* Speichern: sofort lokal, debounced an Server (nur wenn Token vorhanden) */
function save() {
  localSave();
  if (!serverAvailable) { setSync("", t("sync_local")); return; }
  const token = getToken();
  if (!token) { setSync("err", t("sync_no_token")); return; }
  clearTimeout(saveTimer);
  setSync("", t("sync_saving"));
  saveTimer = setTimeout(async () => {
    try {
      const res = await fetch("/api/links?lang=" + encodeURIComponent(currentLang), {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Auth-Token": token },
        body: JSON.stringify(data)
      });
      if (res.status === 401) {
        setSync("err", t("sync_token_bad"));
        askToken(true);
        return;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      setSync("ok", t("sync_server"));
    } catch (e) {
      setSync("err", t("sync_saved_offline"));
    }
  }, 600);
}

function askToken(isRetry) {
  $("#token-backdrop").classList.add("open");
  $("#f-token").value = getToken();
  $("#f-token").placeholder = isRetry ? t("ph_token_retry") : t("ph_token");
  setTimeout(() => $("#f-token").focus(), 50);
}
$("#btn-token-save").addEventListener("click", async () => {
  setToken($("#f-token").value.trim());
  $("#token-backdrop").classList.remove("open");
  save(); /* sofort testen */
});
$("#btn-token-cancel").addEventListener("click", () => {
  $("#token-backdrop").classList.remove("open");
  setSync("", t("sync_local"));
});


/* ---- adaptive group-header contrast (custom bg mode) ----
   Samples the background image's luminance in the screen region behind each
   group header and assigns light-on-dark / dark-on-light text classes.
   Falls back silently when no custom image is active or canvas access fails
   (CORS-free: the image is a local data-URL, so sampling always works). */
const ADAPT_SAMPLER = document.createElement("canvas");
ADAPT_SAMPLER.width = 64; ADAPT_SAMPLER.height = 64;
const ADAPT_SCTX = ADAPT_SAMPLER.getContext("2d", { willReadFrequently: true });

function luminanceAt(px, py, img) {
  /* sample a small patch around (px,py) from the photo bg image, return 0..1.
     Maps screen coords through the COVER-fit transform (scale + center-crop),
     so the sampled spot matches what is actually visible behind the element. */
  if (!img) return null;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return null;
  try {
    /* downscale the whole image into 64x64, then read the corresponding patch */
    ADAPT_SCTX.clearRect(0, 0, 64, 64);
    ADAPT_SCTX.drawImage(img, 0, 0, 64, 64);
    const scale = Math.max(window.innerWidth / iw, window.innerHeight / ih);
    const dispW = iw * scale, dispH = ih * scale;
    const offX = (window.innerWidth - dispW) / 2, offY = (window.innerHeight - dispH) / 2;
    const ix = (px - offX) / scale, iy = (py - offY) / scale;
    const rx = Math.max(0, Math.min(63, Math.round((ix / iw) * 63)));
    const ry = Math.max(0, Math.min(63, Math.round((iy / ih) * 63)));
    const data = ADAPT_SCTX.getImageData(Math.max(0, rx - 2), Math.max(0, ry - 2), 5, 5).data;
    let sum = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      n++;
    }
    return n ? sum / n / 255 : null;
    /* note: getImageData on a canvas that drew a data-URL image is same-origin — safe */
  } catch (e) {
    return null;
  }
}

function adaptGroupHeaders() {
  /* arctic/glass themes use fixed plates — no per-header sampling needed */
  const th = document.documentElement.dataset.theme;
  if (th === "arctic" || th === "glass") return;
  if (settings.bg !== "custom" && settings.bg !== "immich") return;
  if (!window.ZENTRIX_BG) return;
  const img = settings.bg === "custom" ? window.ZENTRIX_BG.image() : window.ZENTRIX_BG.immichImage();
  if (!img) return;
  const heads = document.querySelectorAll("#board .group-head");
  for (const head of heads) {
    const title = head.querySelector(".group-title");
    if (!title) continue;
    const rect = head.getBoundingClientRect();
    const lum = luminanceAt(rect.left + rect.width / 2, rect.top + rect.height / 2, img);
    if (lum === null) continue;
    const light = lum < 0.55;  /* dark image region → light text */
    head.classList.toggle("light-on-dark", light);
    head.classList.toggle("dark-on-light", !light);
  }
}
try { window.addEventListener("resize", (() => { let t = 0; return () => { clearTimeout(t); t = setTimeout(adaptGroupHeaders, 200); }; })());
/* re-run adaptation when the custom image finished loading (async decode beats first render) */
document.addEventListener("zentrix-bg-loaded", () => setTimeout(adaptGroupHeaders, 60)); } catch (e) {}
window.ZENTRIX_ADAPT = adaptGroupHeaders;   /* exposed for tests + manual re-run */

/* ---- render ---- */
let activeScope = "groups";
function scopeEditMode() { return activeScope === "bookmarks" ? bmvEditMode : editMode; }
function render(filter = "") {
  activeScope = "groups";
  const board = $("#board");
  board.textContent = "";
  const q = filter.trim().toLowerCase();
  let total = 0;

  /* per-group side-by-side: each group marked "beside" pairs with the group that
     follows it in list order (the follower is NOT marked). Build row buckets. */
  const besideSet = new Set(viewState.beside);
  const rows = [];           // each row = [group, group?] to render side by side
  let pendingPair = null;
  for (const g of data.groups) {
    if (pendingPair) { rows.push([pendingPair, g]); pendingPair = null; continue; }
    if (besideSet.has(g.id)) { pendingPair = g; continue; }
    rows.push([g]);
  }
  if (pendingPair) rows.push([pendingPair]);   /* marked but no follower left → single */

  for (const row of rows) {
    const rowEl = document.createElement("div");
    rowEl.className = "group-row" + (row.length === 2 ? " duo" : "");
    board.appendChild(rowEl);

  for (const g of row) {
    const links = q
      ? g.links.filter(l => (l.name + " " + l.url).toLowerCase().includes(q))
      : g.links;
    if (q && links.length === 0) continue;
    total += links.length;

    const group = document.createElement("section");
    group.className = "group";
    group.dataset.groupId = g.id;

    /* head */
    const head = document.createElement("div");
    head.className = "group-head";
    const title = document.createElement("h2");
    title.className = "group-title";
    title.textContent = g.name;
    title.contentEditable = editMode ? "true" : "false";
    title.spellcheck = false;
    title.addEventListener("blur", () => {
      const v = title.textContent.trim();
      if (v && v !== g.name) { g.name = v; save(); toast(t("toast_group_renamed")); }
      else title.textContent = g.name;
    });
    title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } });

    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = t("group_count", { n: links.length });

    const actions = document.createElement("div");
    actions.className = "group-actions";
    const addBtn = document.createElement("button");
    addBtn.className = "btn";
    addBtn.textContent = t("add_link");
    addBtn.addEventListener("click", () => openModal(null, g));
    const delBtn = document.createElement("button");
    delBtn.className = "btn danger";
    delBtn.textContent = t("del_group_btn");
    delBtn.title = t("del_group_title");
    delBtn.addEventListener("click", () => {
      const fallback = data.groups.find(x => x.id !== g.id);
      if (!confirm(t("confirm_del_group", { name: g.name, target: (fallback || {}).name || "?" }))) return;
      /* NO LINK MAY BE LOST: if this is the last group, collect its links into
         a fresh dummy group instead of dropping them */
      if (data.groups.length <= 1) {
        const rescued = { id: uid(), name: t("new_group_name"), links: [...g.links] };
        data.groups = [rescued];
      } else {
        const target = fallback;
        if (target) target.links.push(...g.links);
        data.groups = data.groups.filter(x => x.id !== g.id);
      }
      save(); render($("#search").value); toast(t("toast_group_deleted"));
    });
    actions.append(addBtn, delBtn);

    /* side-by-side pair toggle (edit mode only): pairs this group with the next */
    if (editMode && !q) {
      const pairBtn = document.createElement("button");
      pairBtn.className = "btn pair-btn" + (besideSet.has(g.id) ? " active" : "");
      pairBtn.type = "button";
      pairBtn.textContent = besideSet.has(g.id) ? "⫲" : "⫲";
      pairBtn.title = besideSet.has(g.id)
        ? t("pair_off")
        : t("pair_on");
      pairBtn.setAttribute("aria-pressed", besideSet.has(g.id) ? "true" : "false");
      pairBtn.addEventListener("click", () => {
        if (besideSet.has(g.id)) {
          viewState.beside = viewState.beside.filter(id => id !== g.id);
        } else {
          viewState.beside.push(g.id);
        }
        saveViewState();
        render($("#search").value);
      });
      actions.insertBefore(pairBtn, delBtn);
    }

    /* drag handle for group reordering (edit mode only) */
    let dragHandle = null;
    if (editMode && !q && data.groups.length > 1) {
      dragHandle = document.createElement("span");
      dragHandle.className = "group-drag-handle";
      dragHandle.textContent = "⠿";
      dragHandle.title = t("drag_handle_title");
      dragHandle.draggable = true;
      dragHandle.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("application/x-zentrix-group", g.id);
        e.dataTransfer.effectAllowed = "move";
        group.classList.add("group-dragging");
      });
      dragHandle.addEventListener("dragend", () => group.classList.remove("group-dragging"));
      group.addEventListener("dragover", (e) => {
        if (!editMode || !e.dataTransfer.types.includes("application/x-zentrix-group")) return;
        e.preventDefault();
        group.classList.add("group-drag-over");
      });
      group.addEventListener("dragleave", () => group.classList.remove("group-drag-over"));
      group.addEventListener("drop", (e) => {
        if (!editMode) return;
        const draggedId = e.dataTransfer.getData("application/x-zentrix-group");
        if (!draggedId || draggedId === g.id) { group.classList.remove("group-drag-over"); return; }
        e.preventDefault();
        group.classList.remove("group-drag-over");
        const fromIdx = data.groups.findIndex(x => x.id === draggedId);
        const targetIdx = data.groups.findIndex(x => x.id === g.id);
        if (fromIdx < 0 || targetIdx < 0) return;
        const [moved] = data.groups.splice(fromIdx, 1);
        /* insertion index AFTER removal — drop onto = insert at the target's new position */
        const insertIdx = data.groups.findIndex(x => x.id === g.id);
        data.groups.splice(insertIdx < 0 ? targetIdx : insertIdx, 0, moved);
        save(); render($("#search").value); toast(t("toast_order_saved"));
      });
    }

    const delGroup = document.createElement("button");
    delGroup.className = "del-group";
    delGroup.textContent = "🗑";
    delGroup.title = t("del_group_title");
    delGroup.addEventListener("click", () => delBtn.click());

    head.append(title, count, delGroup, actions);
    if (dragHandle) head.append(dragHandle);
    group.appendChild(head);

    /* grid — per-group layout: list (cards stacked) or grid (side by side columns) */
    const grid = document.createElement("div");
    const layoutMode = groupLayoutOf(g.id);
    grid.className = "grid" + (layoutMode === "grid" ? " layout-grid" : "");
    grid.dataset.groupId = g.id;

    for (const link of links) grid.appendChild(cardEl(link, g));
    if (editMode && !q) {
      const add = document.createElement("button");
      add.className = "add-card";
      add.textContent = t("add_link_btn");
      add.addEventListener("click", () => openModal(null, g));
      grid.appendChild(add);
    }
    group.appendChild(grid);
    rowEl.appendChild(group);
  }
  board.appendChild(rowEl);
  }

  const noRes = $("#no-results");
  if (q && total === 0) {
    noRes.textContent = t("no_results");
    noRes.style.display = "block";
  } else if (!q && data.groups.length === 0) {
    noRes.textContent = t("empty_board");
    noRes.style.display = "block";
  } else {
    noRes.style.display = "none";
  }

  /* fill group select in modal */
  const sel = $("#f-group");
  sel.textContent = "";
  for (const g of data.groups) {
    const opt = document.createElement("option");
    opt.value = g.id; opt.textContent = g.name;
    sel.appendChild(opt);
  }

  /* adaptive header contrast over custom background — retries cover async image decode */
  if (settings.bg === "custom" || settings.bg === "immich") {
    requestAnimationFrame(adaptGroupHeaders);
    [300, 800, 1600].forEach(ms => setTimeout(adaptGroupHeaders, ms));
  }

  /* two groups side by side on ≥ FullHD (user opt-in via settings.gridColumns === "groups") */
  document.body.classList.toggle("groups-side-by-side", settings.gridColumns === "groups" && window.innerWidth >= COMPACT_BREAKPOINT);
}

function cardEl(link, group) {
  const url = safeUrl(link.url) || "#";
  const a = document.createElement("a");
  a.className = "card";
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.draggable = scopeEditMode();
  a.dataset.url = url;

  const ico = document.createElement("div");
  ico.className = "ico";
  const iconUrl = safeIcon(link.icon);
  if (iconUrl) {
    const img = document.createElement("img");
    img.src = iconUrl;
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { img.remove(); ico.textContent = initialOf(link.name); });
    ico.appendChild(img);
  } else {
    ico.textContent = initialOf(link.name);
  }

  const meta = document.createElement("div");
  meta.className = "meta";
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = link.name;
  meta.append(name);
  if (!viewState.compact) {
    const sub = document.createElement("div");
    sub.className = "url";
    sub.textContent = url.replace(/^https?:\/\//, "");
    meta.append(sub);
  }

  const dot = document.createElement("span");
  dot.className = "status";

  const del = document.createElement("button");
  del.className = "del-btn";
  del.textContent = "✕";
  del.title = t("del_link_title");
  del.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    group.links = group.links.filter(l => l !== link);
    save();
    if (activeScope === "bookmarks") renderBookmarkView();
    render($("#search").value); toast(t("toast_link_deleted"));
  });

  a.append(ico, meta, dot, del);

  /* bookmarks view only: adopt this bookmark into the dashboard board */
  if (activeScope === "bookmarks") {
    const adopt = document.createElement("button");
    adopt.className = "bmv-adopt";
    adopt.textContent = "+";
    adopt.title = t("bmv_add_board");
    adopt.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      openModal(null, null, "groups");
      const fn = $("#f-name"), fu = $("#f-url");
      if (fn) fn.value = link.name;
      if (fu) fu.value = link.url;
    });
    a.append(adopt);
  }

  /* edit on click in edit mode; after opening a search hit, auto-clear the
     search field so a new term can be typed immediately (no ESC needed) */
  a.addEventListener("click", (e) => {
    if (scopeEditMode()) { e.preventDefault(); openModal(link, group, activeScope === "bookmarks" ? "bookmarks" : undefined); return; }
    const search = $("#search");
    if (search && search.value) {
      setTimeout(() => { search.value = ""; render(""); }, 120);
    }
    /* Lesezeichen-Ansicht: Filter wie im Board nach dem Öffnen zurücksetzen */
    if (activeScope === "bookmarks") {
      const bs = $("#bmv-search");
      if (bs && bs.value) { setTimeout(() => { bs.value = ""; bmvFilter = ""; renderBookmarkView(); }, 120); }
    }
    /* narrow screens: search was opened via magnifier → auto-hide again */
    setTimeout(hideSearchOnMobileAfterNav, 150);
  });

  /* drag & drop reorder / move between groups */
  a.addEventListener("dragstart", (e) => {
    if (!scopeEditMode()) { e.preventDefault(); return; }
    e.dataTransfer.setData("text/plain", JSON.stringify({ group: group.id, name: link.name, url: link.url, icon: link.icon }));
    a.classList.add("dragging");
  });
  a.addEventListener("dragend", () => a.classList.remove("dragging"));
  a.addEventListener("dragover", (e) => { if (scopeEditMode()) { e.preventDefault(); a.classList.add("drag-over"); } });
  a.addEventListener("dragleave", () => a.classList.remove("drag-over"));
  a.addEventListener("drop", (e) => {
    if (!scopeEditMode()) return;
    e.preventDefault(); a.classList.remove("drag-over");
    try {
      const payload = JSON.parse(e.dataTransfer.getData("text/plain"));
      const pool = activeScope === "bookmarks" ? (data.bookmarks || []) : data.groups;
      const srcGroup = pool.find(g => g.id === payload.group);
      if (!srcGroup) return;
      const srcLink = srcGroup.links.find(l => l.name === payload.name && l.url === payload.url);
      if (!srcLink) return;
      srcGroup.links = srcGroup.links.filter(l => l !== srcLink);
      const targetIdx = group.links.indexOf(link);
      group.links.splice(targetIdx, 0, srcLink);
      save();
      if (activeScope === "bookmarks") renderBookmarkView();
      render($("#search").value);
    } catch {}
  });

  return a;
}

/* ---- modal (WYSIWYG link editor) ---- */
let modalScope = "groups"; // "groups" = Board, "bookmarks" = Lesezeichen-Seite
function openModal(link, group, scope) {
  modalScope = scope || "groups";
  editingLink = link;
  editingGroup = group;
  $("#modal-title").textContent = link ? t("modal_edit_title") : t("modal_add_title");
  $("#f-name").value = link ? link.name : "";
  $("#f-url").value = link ? link.url : "";
  $("#f-icon").value = link ? (link.icon || "") : "";
  const pool = modalScope === "bookmarks" ? (data.bookmarks || []) : data.groups;
  const sel = $("#f-group");
  sel.textContent = "";
  for (const g of pool) { const opt = document.createElement("option"); opt.value = g.id; opt.textContent = g.name; sel.appendChild(opt); }
  $("#f-group").value = group ? group.id : (pool[0] && pool[0].id);
  renderIconPreview();
  $("#modal-backdrop").classList.add("open");
  $("#f-name").focus();
}
function closeModal() { $("#modal-backdrop").classList.remove("open"); editingLink = null; editingGroup = null; modalScope = "groups"; }

function renderIconPreview() {
  const box = $("#icon-preview");
  box.textContent = "";
  const u = safeIcon($("#f-icon").value);
  if (u) {
    const img = document.createElement("img");
    img.src = u; img.alt = t("icon_preview_alt"); img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { box.textContent = t("icon_broken"); });
    box.appendChild(img);
  }
}

/* ---- icon picker: search dashboard-icons catalog (jsDelivr metadata.json) ---- */
const ICON_CDN = "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons";
const ICON_META_URL = ICON_CDN + "@main/metadata.json";
const ICON_CACHE_KEY = "zentrix-icon-catalog-v1";
const ICON_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h
let iconCatalog = null;        // { name: {base, aliases} }
let iconSearchTimer = null;

async function ensureIconCatalog() {
  if (iconCatalog) return iconCatalog;
  /* try cache */
  try {
    const raw = localStorage.getItem(ICON_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached && cached.ts && (Date.now() - cached.ts) < ICON_CACHE_TTL && cached.data) {
        iconCatalog = cached.data;
        return iconCatalog;
      }
    }
  } catch (e) { /* ignore corrupt cache */ }
  /* fetch fresh */
  const res = await fetch(ICON_META_URL, { cache: "force-cache" });
  if (!res.ok) throw new Error("Katalog-HTTP " + res.status);
  const data = await res.json();
  if (!data || typeof data !== "object") throw new Error("Katalog-Format unerwartet");
  iconCatalog = data;
  try { localStorage.setItem(ICON_CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch (e) { /* quota — ignore */ }
  return iconCatalog;
}

function searchIcons(query, limit = 24) {
  if (!iconCatalog) return [];
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const [name, meta] of Object.entries(iconCatalog)) {
    const aliases = Array.isArray(meta.aliases) ? meta.aliases : [];
    let score = -1;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 80;
    else if (name.includes(q)) score = 60;
    else {
      for (const a of aliases) {
        const al = a.toLowerCase();
        if (al === q) { score = Math.max(score, 90); break; }
        if (al.startsWith(q)) { score = Math.max(score, 70); break; }
        if (al.includes(q)) { score = Math.max(score, 50); break; }
      }
    }
    if (score > -1) {
      /* prefer SVG (base svg = crisp) — slight bonus; name as tiebreak */
      scored.push({ name, base: meta.base || "svg", score: score + (meta.base === "svg" ? 2 : 0) });
    }
    /* color variants (colors.light / colors.dark, e.g. vaultwarden-light) —
       they exist as files in the repo but are NOT catalog keys themselves */
    const colors = meta.colors || {};
    for (const vn of [colors.light, colors.dark]) {
      if (!vn || vn === name) continue;
      let vs = -1;
      if (vn === q) vs = 95;
      else if (vn.startsWith(q)) vs = 75;
      else if (vn.includes(q)) vs = 55;
      else if (q.length >= 4 && vn.includes(q)) vs = 45;
      if (vs > -1) {
        scored.push({ name: vn, base: meta.base || "svg", score: vs });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}

function iconUrlFor(name, base) {
  return base === "png" ? `${ICON_CDN}/png/${name}.png` : `${ICON_CDN}/svg/${name}.svg`;
}

function renderIconResults(query) {
  const box = $("#icon-results");
  box.textContent = "";
  if (!query.trim()) { box.classList.remove("has-items"); return; }
  const hits = searchIcons(query);
  if (!hits.length) {
    const none = document.createElement("div");
    none.className = "icon-none";
    none.textContent = t("icon_none");
    box.appendChild(none);
    box.classList.add("has-items");
    return;
  }
  const grid = document.createElement("div");
  grid.className = "icon-grid";
  for (const hit of hits) {
    const url = iconUrlFor(hit.name, hit.base);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "icon-item";
    btn.title = `${hit.name}.${hit.base} — ${t("icon_pick_hint")}`;
    const img = document.createElement("img");
    img.src = url; img.alt = hit.name; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { btn.classList.add("broken"); btn.disabled = true; });
    const label = document.createElement("span");
    label.textContent = hit.name;
    btn.append(img, label);
    btn.addEventListener("click", () => {
      $("#f-icon").value = url;
      renderIconPreview();
      box.textContent = "";
      box.classList.remove("has-items");
      toast(t("icon_set", { icon: hit.name + "." + hit.base }));
    });
    grid.appendChild(btn);
  }
  box.appendChild(grid);
  box.classList.add("has-items");
}

$("#f-icon").addEventListener("input", () => {
  renderIconPreview();
  clearTimeout(iconSearchTimer);
  const q = $("#f-icon").value;
  /* only search when the user typed a WORD (no URL) */
  if (q.includes("://")) { $("#icon-results").textContent = ""; $("#icon-results").classList.remove("has-items"); return; }
  iconSearchTimer = setTimeout(async () => {
    const box = $("#icon-results");
    box.textContent = "";
    box.classList.add("has-items");
    const status = document.createElement("div");
    status.className = "icon-none";
    status.textContent = t("icon_loading");
    box.appendChild(status);
    try {
      await ensureIconCatalog();
      renderIconResults(q);
    } catch (e) {
      box.textContent = "";
      const err = document.createElement("div");
      err.className = "icon-none";
      err.textContent = t("icon_catalog_fail");
      box.appendChild(err);
    }
  }, 250);
});

$("#btn-save").addEventListener("click", () => {
  const name = $("#f-name").value.trim();
  const url = safeUrl($("#f-url").value);
  const icon = safeIcon($("#f-icon").value);
  const groupId = $("#f-group").value;
  if (!name) { toast(t("toast_name_missing")); $("#f-name").focus(); return; }
  if (!url) { toast(t("toast_url_invalid")); $("#f-url").focus(); return; }

  const pool = modalScope === "bookmarks" ? (data.bookmarks || []) : data.groups;
  const targetGroup = pool.find(g => g.id === groupId);
  if (!targetGroup) { toast(t("toast_group_target_missing")); return; }

  if (editingLink) {
    /* remove from old group, add/update in target group */
    for (const g of pool) {
      const idx = g.links.indexOf(editingLink);
      if (idx > -1) g.links.splice(idx, 1);
    }
    targetGroup.links.push({ name, url, icon: icon || null });
  } else {
    targetGroup.links.push({ name, url, icon: icon || null });
  }
  save();
  const wasBookmarks = modalScope === "bookmarks";
  closeModal();
  if (wasBookmarks) renderBookmarkView();
  render($("#search").value);
  toast(editingLink ? t("toast_link_updated") : t("toast_link_added"));
});
$("#btn-cancel").addEventListener("click", closeModal);
$("#modal-backdrop").addEventListener("click", (e) => { if (e.target === $("#modal-backdrop")) closeModal(); });
$("#f-icon").addEventListener("input", renderIconPreview);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

/* ---- edit mode toggle ---- */
$("#btn-edit").addEventListener("click", () => {
  /* EIN Bearbeiten-Button: schaltet den Edit-Modus der gerade aktiven Ansicht
     (Lesezeichen-Ansicht offen → deren Edit-Modus, sonst der des Boards) */
  const inBmv = $("#bookmarks-view").style.display !== "none";
  if (inBmv) {
    bmvEditMode = !bmvEditMode;
    if (bmvEditMode) editMode = false;
    syncBmAddGroup();
    renderBookmarkView();
  } else {
    editMode = !editMode;
    if (editMode) bmvEditMode = false;
    syncBmAddGroup();
  }
  const editing = inBmv ? bmvEditMode : editMode;
  document.body.classList.toggle("edit-mode", editMode || bmvEditMode);
  /* icon-only button: ✓ while editing, ✎ otherwise (labels go to title/aria) */
  $("#btn-edit").textContent = editing ? "✓" : "✎";
  $("#btn-edit").title = editing ? t("done") : t("edit");
  $("#btn-edit").setAttribute("aria-label", $("#btn-edit").title);
  $("#btn-edit").classList.toggle("primary", !editing);
  if (!inBmv) render($("#search").value);
  toast(editing ? t("toast_edit_on") : t("toast_edit_off"));
});

/* ---- add group ---- */
$("#btn-addgroup").addEventListener("click", () => {
  const name = prompt(t("prompt_new_group"), t("new_group_name"));
  if (!name) return;
  data.groups.push({ id: uid(), name: name.trim(), links: [] });
  save(); render($("#search").value); toast(t("toast_group_created"));
});

/* ---- export / import ---- */
$("#btn-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "zentrix-homelab-links.json";
  a.click();
  URL.revokeObjectURL(a.href);
  toast(t("toast_export"));
});
$("#btn-import").addEventListener("click", () => $("#file-import").click());
$("#file-import").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || !Array.isArray(parsed.groups)) throw new Error(t("import_bad_format"));
      data = parsed; save(); render($("#search").value);
      toast(t("toast_import_ok", { n: data.groups.reduce((n, g) => n + g.links.length, 0) }));
    } catch (err) { toast(t("toast_import_fail", { msg: err.message })); }
  };
  reader.readAsText(file);
  e.target.value = "";
});
/* ---- Browser bookmark import (Netscape HTML, additive) ---- */
function parseBookmarksHTML(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const groups = [];
  const addLink = (group, a) => {
    const url = a.getAttribute("href").trim();
    if (/^(https?|file):/i.test(url) && !group._seen.has(url)) {
      group._seen.add(url);
      group.links.push({ name: (a.textContent || url).trim().slice(0, 120) || url, url });
    }
  };
  /* Ordnerhierarchie → Gruppen: jeder Ordner wird eine eigene Gruppe,
     verschachtelte Ordner bekommen "Eltern/Kind" als Namen (kein Flatten). */
  const walk = (dl, pathName) => {
    const name = pathName.join(" / ");
    const group = { name: name || t("bm_default_group"), links: [], _seen: new Set() };
    const direct = [];
    for (const el of dl.children) {
      if (el.tagName !== "DT") continue;
      const h3 = el.querySelector(":scope > h3");
      const a = el.querySelector(":scope > a");
      const sub = el.querySelector(":scope > dl");
      if (a && a.getAttribute("href")) direct.push(a);
      else if (h3 && sub) walk(sub, [...pathName, h3.textContent.trim()]);
    }
    for (const a of direct) addLink(group, a);
    delete group._seen;
    if (group.links.length) groups.push(group);
  };
  const root = doc.querySelector("dl");
  if (!root || !root.querySelector("a[href]")) throw new Error(t("bm_bad_file"));
  const direct = [];
  for (const el of root.children) {
    if (el.tagName !== "DT") continue;
    const h3 = el.querySelector(":scope > h3");
    const sub = el.querySelector(":scope > dl");
    const a = el.querySelector(":scope > a");
    if (h3 && sub) walk(sub, [h3.textContent.trim()]);
    else if (a && a.getAttribute("href")) direct.push(a);
  }
  if (direct.length) {
    const group = { name: t("bm_default_group"), links: [], _seen: new Set() };
    for (const a of direct) addLink(group, a);
    delete group._seen;
    if (group.links.length) groups.unshift(group);
  }
  if (!groups.length) throw new Error(t("bm_bad_file"));
  return groups;
}

function normBookmarkUrl(u) {
  try {
    const x = new URL(u);
    let s = x.hostname.toLowerCase() + x.pathname.replace(/\/+$/, "");
    if (x.search) s += x.search;
    return s;
  } catch (e) { return (u || "").trim().toLowerCase(); }
}

let bmPending = null;
function openBookmarkPreview(groups) {
  bmPending = groups;
  const total = groups.reduce((n, g) => n + g.links.length, 0);
  $("#bm-summary").textContent = t("bm_found", { n: total, g: groups.length });
  const list = $("#bm-list");
  list.innerHTML = "";
  for (const g of groups) {
    const row = document.createElement("label");
    row.className = "bm-row";
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = true; cb.dataset.bm = g.name;
    const span = document.createElement("span");
    span.textContent = g.name + " (" + g.links.length + ")";
    row.append(cb, span);
    list.append(row);
  }
  $("#bm-do-import").textContent = t("bm_import_btn");
  $("#bm-cancel").textContent = t("bm_cancel_btn");
  $("#bm-title").textContent = t("bm_preview_title");
  $("#bm-backdrop").classList.add("open");
}
function closeBookmarkPreview() { $("#bm-backdrop").classList.remove("open"); bmPending = null; }

$("#btn-bookmarks").addEventListener("click", () => $("#file-bookmarks").click());
$("#file-bookmarks").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const groups = parseBookmarksHTML(String(reader.result));
      if (!groups.length) throw new Error(t("bm_bad_file"));
      openBookmarkPreview(groups);
    } catch (err) { toast(t("toast_bm_fail", { msg: err.message })); }
  };
  reader.readAsText(file);
  e.target.value = "";
});
$("#bm-cancel").addEventListener("click", closeBookmarkPreview);
$("#bm-backdrop").addEventListener("click", (e) => { if (e.target.id === "bm-backdrop") closeBookmarkPreview(); });
$("#bm-do-import").addEventListener("click", () => {
  if (!bmPending) return;
  const chosen = new Set([...$("#bm-list").querySelectorAll("input:checked")].map((cb) => cb.dataset.bm));
  if (!Array.isArray(data.bookmarks)) data.bookmarks = [];
  /* bestehende URLs (normalisiert) — Duplikate werden übersprungen (Board + Bookmarks) */
  const existing = new Set();
  for (const g of data.groups) for (const l of g.links) existing.add(normBookmarkUrl(l.url));
  for (const g of data.bookmarks) for (const l of g.links) existing.add(normBookmarkUrl(l.url));
  const byName = new Map(data.bookmarks.map((g) => [g.name.toLowerCase(), g]));
  let imported = 0, skipped = 0;
  for (const g of bmPending) {
    if (!chosen.has(g.name)) continue;
    let target = byName.get(g.name.toLowerCase());
    if (!target) { target = { id: uid(), name: g.name, links: [] }; data.bookmarks.push(target); byName.set(g.name.toLowerCase(), target); }
    for (const l of g.links) {
      const k = normBookmarkUrl(l.url);
      if (existing.has(k)) { skipped++; continue; }
      existing.add(k);
      target.links.push({ name: l.name, url: l.url, icon: null });
      imported++;
    }
  }
  closeBookmarkPreview();
  if (imported > 0) { save(); render($("#search").value); if (bmvOpen) renderBookmarkView(); }
  toast(t("toast_bm_ok", { n: imported, s: skipped }));
});

/* ---- bookmarks view (separate page, like topology) ---- */
let bmvOpen = false;
function hostOf(u) { try { return new URL(u).hostname; } catch (e) { return u; } }
let bmvFilter = "";
function renderBookmarkView() {
  activeScope = "bookmarks";
  const bms = Array.isArray(data.bookmarks) ? data.bookmarks : [];
  const q = bmvFilter.trim().toLowerCase();
  const linkMatch = (l) => !q || (l.name + " " + l.url).toLowerCase().includes(q);
  const shown = bms.filter((g) => !q || (g.name || "").toLowerCase().includes(q)
      || g.links.some(linkMatch));
  const shownTotal = bms.reduce((n, g) => n + (q && !(g.name || "").toLowerCase().includes(q)
      ? g.links.filter(linkMatch).length
      : g.links.length), 0);
  $("#bmv-count").textContent = q
    ? t("bmv_count_filtered", { n: shownTotal, t: bms.reduce((n, g) => n + g.links.length, 0) })
    : t("bmv_count", { n: shownTotal, g: bms.length });
  const empty = $("#bmv-empty");
  empty.style.display = shownTotal ? "none" : "";
  empty.textContent = q ? t("bmv_no_hits") : t("bmv_empty");
  const wrap = $("#bmv-groups");
  wrap.innerHTML = "";

  for (const g of shown) {
    if (!q && !g.links.length && !bmvEditMode) continue;
    const links = q ? g.links.filter(linkMatch) : g.links;

    const group = document.createElement("section");
    group.className = "group";
    group.dataset.groupId = g.id;

    /* head — identisch zum Board */
    const head = document.createElement("div");
    head.className = "group-head";
    const title = document.createElement("h2");
    title.className = "group-title";
    title.textContent = g.name;
    title.contentEditable = bmvEditMode ? "true" : "false";
    title.spellcheck = false;
    title.addEventListener("blur", () => {
      const v = title.textContent.trim();
      if (v && v !== g.name) { g.name = v; save(); toast(t("toast_group_renamed")); }
      else title.textContent = g.name;
      renderBookmarkView();
    });
    title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } });

    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = t("group_count", { n: links.length });

    const delGroup = document.createElement("button");
    delGroup.className = "del-group";
    delGroup.textContent = "🗑";
    delGroup.title = t("del_group_title");
    const actions = document.createElement("div");
    actions.className = "group-actions";
    const addBtn = document.createElement("button");
    addBtn.className = "btn";
    addBtn.textContent = t("add_link");
    addBtn.addEventListener("click", () => openModal(null, g, "bookmarks"));
    const delBtn = document.createElement("button");
    delBtn.className = "btn danger";
    delBtn.textContent = t("del_group_btn");
    delBtn.title = t("del_group_title");
    delBtn.addEventListener("click", () => {
      const fallback = data.bookmarks.find(x => x.id !== g.id);
      if (!confirm(t("confirm_del_group", { name: g.name, target: (fallback || {}).name || "?" }))) return;
      if (data.bookmarks.length <= 1) {
        data.bookmarks = [{ id: uid(), name: t("new_group_name"), links: [...g.links] }];
      } else {
        if (fallback) fallback.links.push(...g.links);
        data.bookmarks = data.bookmarks.filter(x => x.id !== g.id);
      }
      save(); renderBookmarkView(); toast(t("toast_group_deleted"));
    });
    actions.append(addBtn, delBtn);
    delGroup.addEventListener("click", () => delBtn.click());
    head.append(title, count, delGroup, actions);

    /* group drag handle — identisch zum Board */
    if (bmvEditMode && !q && bms.length > 1) {
      const dh = document.createElement("span");
      dh.className = "group-drag-handle";
      dh.textContent = "⠿";
      dh.title = t("drag_handle_title");
      dh.draggable = true;
      dh.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("application/x-zentrix-group", g.id);
        e.dataTransfer.effectAllowed = "move";
        group.classList.add("group-dragging");
      });
      dh.addEventListener("dragend", () => group.classList.remove("group-dragging"));
      group.addEventListener("dragover", (e) => {
        if (!bmvEditMode || !e.dataTransfer.types.includes("application/x-zentrix-group")) return;
        e.preventDefault(); group.classList.add("group-drag-over");
      });
      group.addEventListener("dragleave", () => group.classList.remove("group-drag-over"));
      group.addEventListener("drop", (e) => {
        if (!bmvEditMode) return;
        const draggedId = e.dataTransfer.getData("application/x-zentrix-group");
        if (!draggedId || draggedId === g.id) { group.classList.remove("group-drag-over"); return; }
        e.preventDefault(); group.classList.remove("group-drag-over");
        const fromIdx = data.bookmarks.findIndex(x => x.id === draggedId);
        const targetIdx = data.bookmarks.findIndex(x => x.id === g.id);
        if (fromIdx < 0 || targetIdx < 0) return;
        const [moved] = data.bookmarks.splice(fromIdx, 1);
        const insertIdx = data.bookmarks.findIndex(x => x.id === g.id);
        data.bookmarks.splice(insertIdx < 0 ? targetIdx : insertIdx, 0, moved);
        save(); renderBookmarkView(); toast(t("toast_order_saved"));
      });
      head.append(dh);
    }
    group.appendChild(head);

    /* grid — identisch zum Board, Karten via cardEl (gleiche Frost-Optik) */
    const grid = document.createElement("div");
    const layoutMode = groupLayoutOf(g.id);
    grid.className = "grid" + (layoutMode === "grid" ? " layout-grid" : "");
    grid.dataset.groupId = g.id;
    for (const link of links) grid.appendChild(cardEl(link, g));
    if (bmvEditMode && !q) {
      const add = document.createElement("button");
      add.className = "add-card";
      add.textContent = t("add_link_btn");
      add.addEventListener("click", () => openModal(null, g, "bookmarks"));
      grid.appendChild(add);
    }
    group.appendChild(grid);
    wrap.appendChild(group);
  }
}

function openBookmarkView() {
  bmvOpen = true;
  syncBmAddGroup();
  bmvFilter = ""; $("#bmv-search").value = "";
  $("#bmv-search").placeholder = t("bmv_search_placeholder");
  $("#bookmarks-view").style.display = "";
  $("#board").style.display = "none";
  document.querySelector(".searchwrap").style.display = "none";
  $("#no-results").style.display = "none";
  $("#btn-bookmarks-view").classList.add("active");
  /* Topologie schließen, falls offen (Ihre closeView-Klasse zurücksetzen) */
  const topo = $("#topology-view");
  if (topo && topo.style.display !== "none") {
    topo.style.display = "none";
    $("#btn-topology").classList.remove("active");
  }
  renderBookmarkView();
}
function closeBookmarkView() {
  bmvOpen = false;
  bmvFilter = ""; const bs = $("#bmv-search"); if (bs) bs.value = "";
  $("#bookmarks-view").style.display = "none";
  $("#board").style.display = "";
  document.querySelector(".searchwrap").style.display = "";
  $("#btn-bookmarks-view").classList.remove("active");
}
let bmvEditMode = false;
function syncBmAddGroup() { const b = $("#btn-bmv-addgroup"); if (b) b.style.display = bmvEditMode ? "" : "none"; }
$("#btn-bmv-addgroup").addEventListener("click", () => {
  if (!Array.isArray(data.bookmarks)) data.bookmarks = [];
  data.bookmarks.push({ id: uid(), name: t("bmv_new_group"), links: [] });
  save(); renderBookmarkView(); toast(t("toast_group_added"));
});
$("#bmv-search").addEventListener("input", (e) => { bmvFilter = e.target.value; renderBookmarkView(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.activeElement === $("#bmv-search")) {
    if ($("#bmv-search").value) { $("#bmv-search").value = ""; bmvFilter = ""; renderBookmarkView(); }
    else closeBookmarkView();
  }
});
$("#btn-bookmarks-view").addEventListener("click", () => (bmvOpen ? closeBookmarkView() : openBookmarkView()));
$("#btn-bmv-close").addEventListener("click", closeBookmarkView);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && bmvOpen && document.activeElement !== $("#bmv-search")) closeBookmarkView(); });

$("#btn-reset").addEventListener("click", async () => {
  if (!confirm(t("confirm_reset"))) return;
  const ok = await serverLoad();
  render($("#search").value);
  toast(ok ? t("toast_reset_ok") : t("toast_reset_offline"));
});

/* ---- search + hotkeys ---- */
$("#search").addEventListener("input", (e) => render(e.target.value));
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#search").focus(); }
  if (e.key === "Escape" && document.activeElement === $("#search")) { $("#search").value = ""; render(""); }
});

/* ---- clock ---- */
function tickClock() {
  const now = new Date();
  $("#clock-time").textContent = now.toLocaleTimeString(currentLang === "ar" ? "ar" : currentLang);
  $("#clock-date").textContent = now.toLocaleDateString(currentLang, { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
}
setInterval(tickClock, 1000); tickClock();


/* ---- view mode (compact/grid) + per-group layout ---- */
let viewState = { compact: false, gridColumns: 0, layout: {}, beside: [] };   // layout: groupId → "list"|"grid"; beside: [groupId,…] = pair with next marked group
const VIEW_KEY = STORAGE_KEY + "-view";
function loadViewState() {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") {
        if (typeof p.layout === "object" && p.layout) viewState.layout = p.layout;
        if (Array.isArray(p.beside)) viewState.beside = p.beside.filter(x => typeof x === "string");
      }
    }
  } catch (e) {}
}
function saveViewState() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewState)); } catch (e) {} }
/* FullHD = 1920: below that compact is auto-enabled (unless user set manual layout) */
const COMPACT_BREAKPOINT = 1920;
function effectiveCompact() {
  if (window.innerWidth < COMPACT_BREAKPOINT) return true;
  return settings.compact;
}
function applyViewMode() {
  const compact = effectiveCompact();
  viewState.compact = compact;
  document.body.classList.toggle("compact-links", compact);
  const cols = settings.gridColumns;   /* 0 = auto */
  document.body.style.setProperty("--grid-cols", cols >= 2 ? `repeat(${cols}, minmax(0, 1fr))` : "");
  document.body.classList.toggle("fixed-cols", cols >= 2);
}
/* group layout: "list" (default grid of cards stacked) vs "grid" (multi-column) */
function groupLayoutOf(groupId) {
  return viewState.layout[groupId] || settings.layout || "auto";
}
/* ---- settings modal wiring ---- */
function openSettings() {
  $("#settings-backdrop").classList.add("open");
  showSettingsTab("appearance");
  const themeSel = $("#set-theme");
  if (themeSel) for (const opt of themeSel.options || []) if (opt.value === settings.theme) opt.selected = true;
  const bgSel = $("#set-background");
  if (bgSel) for (const opt of bgSel.options || []) if (opt.value === settings.bg) opt.selected = true;
  const clockChk = $("#set-clock"); if (clockChk) clockChk.checked = settings.clock;
  if (settings.bg === "custom") updateBgUploadUi();
  updateFaviconUi();
  const compactChk = $("#set-compact"); if (compactChk) compactChk.checked = !!settings.compact;
  const colsSel = $("#set-grid-columns");
  if (colsSel) {
    const cur = settings.gridColumns === "groups" ? "groups" : (settings.gridColumns >= 2 ? String(settings.gridColumns) : "auto");
    for (const opt of colsSel.options || []) if (opt.value === cur) opt.selected = true;
  }
  const titleInput = $("#set-title"); if (titleInput) titleInput.value = settings.title || "homelab";
  const accentInput = $("#set-accent-color");
  if (accentInput) {
accentInput.value = settings.accent[settings.theme] || themeAccentHex();
  }
  loadImmichConfig();
  loadDdnsConfig();
  applyI18n();
}

/* ---- Immich background configuration (Branding tab) ----
   The API key is write-only: the server never returns it, the field stays
   empty and only shows a masked hint when a key is stored. */
function loadImmichConfig() {
  fetch("/api/immich/config", { headers: { "X-Auth-Token": getToken() }, credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      const status = $("#immich-status");
      if (!cfg) { if (status) status.textContent = ""; return; }
      const url = $("#set-immich-url"); if (url) url.value = cfg.url || "";
      const album = $("#set-immich-album"); if (album) album.value = cfg.album || "";
      const iv = $("#set-immich-interval");
      if (iv) { for (const o of iv.options) if (Number(o.value) === Number(cfg.interval)) o.selected = true; }
      const key = $("#set-immich-key"); if (key) key.value = "";
      const hint = $("#hint-immich-key");
      if (hint) hint.textContent = cfg.key_set ? t("immich_key_set") + " (" + cfg.key_hint + ")" : t("immich_key_hint");
      const priv = $("#hint-immich-privacy");
      if (priv) priv.textContent = t("immich_privacy_hint");
      updateImmichStatus(cfg);
    })
    .catch(() => {});
}
function updateImmichStatus(cfg) {
  const status = $("#immich-status"); if (!status || !cfg) return;
  if (cfg.error) status.textContent = "⚠ " + t("immich_err_" + (cfg.error === "album_not_found" ? "album" : "conn"));
  else if (cfg.configured) status.textContent = "✓ " + t("immich_active");
  else status.textContent = t("immich_inactive");
}
function saveImmichConfig() {
  const payload = {
    url: ($("#set-immich-url") || {}).value || "",
    key: ($("#set-immich-key") || {}).value || "",
    album: ($("#set-immich-album") || {}).value || "",
    interval: Number(($("#set-immich-interval") || {}).value || 3600),
  };
  fetch("/api/immich/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Auth-Token": getToken() },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(() => {
      const status = $("#immich-status");
      if (status) status.textContent = "✓ " + t("immich_saved");
      loadImmichConfig();
      /* switch bg to immich if not already on a photo mode */
      if (settings.bg !== "custom" && settings.bg !== "immich") {
        settings.bg = "immich"; saveSettings(); applyBg(); syncSettingsUi();
      }
    })
    .catch(() => {
      const status = $("#immich-status");
      if (status) status.textContent = "⚠ " + t("immich_save_failed");
    });
}
function testImmichConfig() {
  const status = $("#immich-status");
  if (status) status.textContent = "… " + t("immich_testing");
  const payload = {
    url: ($("#set-immich-url") || {}).value || "",
    key: ($("#set-immich-key") || {}).value || "",
    album: ($("#set-immich-album") || {}).value || "",
  };
  fetch("/api/immich/test", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth-Token": getToken() },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((res) => {
      if (!status) return;
      if (res.ok) status.textContent = "✓ " + t("immich_test_ok").replace("{n}", res.photos);
      else if (res.error === "album_not_found") status.textContent = "⚠ " + t("immich_err_album");
      else status.textContent = "⚠ " + t("immich_err_conn");
    })
    .catch(() => { if (status) status.textContent = "⚠ " + t("immich_err_conn"); });
}
function closeSettings() { $("#settings-backdrop").classList.remove("open"); }
$("#btn-settings").addEventListener("click", openSettings);
/* settings tabs */
const SETTINGS_TABS = {
  appearance: { tab: "tab-appearance", pane: "pane-appearance" },
  branding:   { tab: "tab-branding",   pane: "pane-branding" },
  immich:     { tab: "tab-immich",     pane: "pane-immich" },
  topology:   { tab: "tab-topology",   pane: "pane-topology" },
    ddns:       { tab: "tab-ddns",       pane: "pane-ddns" },
  data:       { tab: "tab-data",       pane: "pane-data" },
  info:       { tab: "tab-info",       pane: "pane-info" },
};
function showSettingsTab(name) {
  for (const [key, ids] of Object.entries(SETTINGS_TABS)) {
    const active = key === name;
    const tab = document.getElementById(ids.tab);
    const pane = document.getElementById(ids.pane);
    if (tab) tab.classList.toggle("active", active);
    if (pane) pane.classList.toggle("active", active);
    if (tab) tab.setAttribute("aria-selected", active ? "true" : "false");
  }
}
for (const [key, ids] of Object.entries(SETTINGS_TABS)) {
  const tab = document.getElementById(ids.tab);
  if (tab) tab.addEventListener("click", () => showSettingsTab(key));
}
$("#btn-settings-close").addEventListener("click", closeSettings);
$("#settings-backdrop").addEventListener("click", (e) => { if (e.target === $("#settings-backdrop")) closeSettings(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSettings(); });


/* ---- DDNS (A-Record Updater) configuration (DDNS tab) ----
   Password is write-only: the server never returns it; the field stays empty
   and shows a masked hint when a password is stored. */
function loadDdnsConfig() {
  fetch("/api/ddns/config", { headers: { "X-Auth-Token": getToken() }, credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      if (!cfg) return;
      const set = (id, v) => { const el = $(id); if (el) el.value = v ?? ""; };
      set("#set-ddns-url", cfg.update_url); set("#set-ddns-host", cfg.host);
      set("#set-ddns-iphost", cfg.ip_host); set("#set-ddns-user", cfg.user);
      set("#set-ddns-check", cfg.check_s); set("#set-ddns-update", cfg.update_s);
      const en = $("#set-ddns-enabled"); if (en) en.checked = !!cfg.enabled;
      const pw = $("#set-ddns-password"); if (pw) { pw.value = ""; pw.placeholder = cfg.password_set ? t("ddns_pw_set", "gesetzt (••••)") : t("ddns_pw", "Passwort (write-only)"); }
      refreshDdnsState();
    })
    .catch(() => {});
}
function refreshDdnsState() {
  fetch("/api/ddns/state", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((st) => {
      const box = $("#ddns-state-box"); if (!box || !st) return;
      const fmt = (ts) => ts ? new Date(ts * 1000).toLocaleString() : "—";
      box.textContent =
        (st.last_ip ? (t("ddns_st_ip", "Öffentliche IP") + ": " + st.last_ip + " · ") : "") +
        (st.dns_ip ? (t("ddns_st_dns", "DNS A-Record") + ": " + st.dns_ip + " · ") : "") +
        (t("ddns_st_lastchk", "Letzte Prüfung") + ": " + fmt(st.last_check) + " · ") +
        (t("ddns_st_lastupd", "Letztes Update") + ": " + fmt(st.last_update)) +
        (st.last_result_text ? " · " + t("ddns_st_result", "Ergebnis") + ": " + st.last_result_text : "");
    })
    .catch(() => {});
}
function saveDdnsConfig() {
  const payload = {
    enabled: !!($("#set-ddns-enabled") || {}).checked,
    update_url: ($("#set-ddns-url") || {}).value || "",
    host: ($("#set-ddns-host") || {}).value || "",
    ip_host: ($("#set-ddns-iphost") || {}).value || "",
    user: ($("#set-ddns-user") || {}).value || "",
    password: ($("#set-ddns-password") || {}).value || "",
    check_s: Number(($("#set-ddns-check") || {}).value || 300),
    update_s: Number(($("#set-ddns-update") || {}).value || 300),
  };
  fetch("/api/ddns/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Auth-Token": getToken() },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(() => {
      const s = $("#ddns-save-status"); if (s) s.textContent = "✓ " + t("ddns_saved", "gespeichert");
      setTimeout(() => { if (s) s.textContent = ""; }, 4000);
      loadDdnsConfig();
    })
    .catch(() => {
      const s = $("#ddns-save-status"); if (s) s.textContent = "⚠ " + t("immich_save_failed");
    });
}
function ddnsPost(path, target) {
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Auth-Token": getToken() }, credentials: "same-origin", body: "{}" })
    .then((r) => (r.ok ? r.json() : null))
    .then((res) => {
      const s = $(target); if (!s || !res) return;
      if (res.ok === undefined && res.public_ip !== undefined) {
        s.textContent = (res.public_ip ? "IP " + res.public_ip : "IP ?") + " · " + (res.dns_ip ? "A " + res.dns_ip : "A ?") + (res.match ? " ✓" : "");
      } else {
        s.textContent = (res.ok ? "✓ " : "✗ ") + (res.reason || res.text || "");
      }
      refreshDdnsState();
      setTimeout(() => { s.textContent = ""; }, 8000);
    })
    .catch(() => {});
}
document.addEventListener("click", (e) => {
  if (e.target && e.target.id === "btn-ddns-save") saveDdnsConfig();
  else if (e.target && e.target.id === "btn-ddns-test") ddnsPost("/api/ddns/test", "#ddns-save-status");
  else if (e.target && e.target.id === "btn-ddns-check") ddnsPost("/api/ddns/check", "#ddns-save-status");
  else if (e.target && e.target.id === "btn-ddns-update") ddnsPost("/api/ddns/update", "#ddns-save-status");
});
setInterval(refreshDdnsState, 30000);

$("#set-theme").addEventListener("change", (e) => {
  settings.theme = e.target.options?.[e.target.selectedIndex]?.value || e.target.value || "binary";
  if (!THEMES.includes(settings.theme)) settings.theme = "binary";
  saveSettings(); applyTheme();
});
$("#set-background").addEventListener("change", (e) => {
  settings.bg = e.target.options?.[e.target.selectedIndex]?.value || e.target.value || "pcb";
  if (!BGS.includes(settings.bg)) settings.bg = "pcb";
  saveSettings(); applyBg();
  if (settings.bg === "custom") updateBgUploadUi();
});
$("#set-language").addEventListener("change", (e) => {
  const v = e.target.options?.[e.target.selectedIndex]?.value || e.target.value;
  if (I18N.strings[v]) setLang(v);
});
$("#set-clock").addEventListener("change", (e) => {
  settings.clock = !!e.target.checked;
  saveSettings(); applyClock();
});

/* ---- favicon: default big red Z, custom upload via settings ---- */
const FAVICON_KEY = STORAGE_KEY + "-favicon";
const FAVICON_MAX = 256 * 1024;   /* 256 KB — favicons are tiny */
function defaultFavicon() {
  /* big red Z on a dark rounded square — canvas, with inline-SVG fallback */
  try {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 64;
    const g = c.getContext("2d");
    if (!g) throw new Error("no 2d ctx");
    g.fillStyle = "#0a0c0f";
    g.beginPath();
    if (g.roundRect) g.roundRect(0, 0, 64, 64, 12); else g.rect(0, 0, 64, 64);
    g.fill();
    g.strokeStyle = "#e02020";
    g.lineWidth = 8;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(16, 12); g.lineTo(48, 12); g.lineTo(16, 52); g.lineTo(48, 52);
    g.stroke();
    const url = c.toDataURL("image/png");
    if (url && url.startsWith("data:")) return url;
    throw new Error("toDataURL failed");
  } catch (e) {
    /* static SVG fallback (same look, no canvas needed) */
    return "data:image/svg+xml," + encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>" +
      "<rect width='64' height='64' rx='12' fill='#0a0c0f'/>" +
      "<path d='M16 12h32L16 52h32' stroke='#e02020' stroke-width='8' " +
      "stroke-linecap='round' stroke-linejoin='round' fill='none'/></svg>");
  }
}
function applyFavicon() {
  const url = localStorage.getItem(FAVICON_KEY) || defaultFavicon();
  let link = document.querySelector("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = url;
}
$("#btn-fav-upload").addEventListener("click", () => $("#file-favicon").click());
$("#btn-fav-clear").addEventListener("click", () => {
  localStorage.removeItem(FAVICON_KEY);
  applyFavicon();
  updateFaviconUi();
  toast(t("fav_cleared"));
});
$("#file-favicon").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!["image/png", "image/x-icon", "image/vnd.microsoft.icon", "image/svg+xml", "image/jpeg", "image/webp"].includes(file.type)) {
    toast(t("bg_upload_bad_type")); return;
  }
  if (file.size > FAVICON_MAX) { toast(t("fav_too_big")); return; }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      localStorage.setItem(FAVICON_KEY, String(reader.result));
      applyFavicon();
      updateFaviconUi();
      toast(t("fav_saved"));
    } catch (err) { toast(t("bg_upload_failed")); }
  };
  reader.onerror = () => toast(t("bg_upload_failed"));
  reader.readAsDataURL(file);
});
function updateFaviconUi() {
  const has = !!localStorage.getItem(FAVICON_KEY);
  const btnClear = $("#btn-fav-clear"); if (btnClear) btnClear.style.display = has ? "" : "none";
  const lbl = $("#lbl-favicon"); if (lbl) lbl.textContent = t("set_favicon");
  const btnUp = $("#btn-fav-upload"); if (btnUp) btnUp.textContent = t("bg_upload_btn");
  const btnCl = $("#btn-fav-clear"); if (btnCl) btnCl.textContent = t("fav_reset");
}

/* ---- custom topbar title (/homelab → user text) ---- */
function applyTitle() {
  const em = document.querySelector(".wordmark em");
  if (em) em.textContent = "/" + (settings.title || "homelab");
}

/* ---- mobile search toggle (magnifier button in topbar) ---- */
$("#btn-search-toggle").addEventListener("click", () => {
  const wrap = document.querySelector(".searchwrap");
  const show = wrap.style.display === "none" || !wrap.style.display;
  wrap.style.display = show ? "" : "none";
  if (show) $("#search").focus();
  document.body.classList.toggle("search-open", show);
});
/* auto-hide after successful search click (narrow screens) */
document.addEventListener("click", (e) => {
  const card = e.target.closest && e.target.closest("a.card");
  if (!card || viewState.compact !== undefined) { /* no-op guard */ }
}, true);
function hideSearchOnMobileAfterNav() {
  if (window.innerWidth <= 640) {
    const wrap = document.querySelector(".searchwrap");
    if (wrap) wrap.style.display = "none";
    document.body.classList.remove("search-open");
  }
}

/* ---- per-theme accent color pickers ---- */
$("#set-accent-apply").addEventListener("click", () => {
  const val = $("#set-accent-color").value;
  settings.accent[settings.theme] = val;
  saveSettings(); applyTheme();
  toast(t("accent_saved"));
});
$("#set-accent-reset").addEventListener("click", () => {
  delete settings.accent[settings.theme];
  saveSettings(); applyTheme();
  /* restore the theme's default color in the picker immediately */
  const input = $("#set-accent-color");
  if (input) input.value = themeAccentHex();
  toast(t("accent_reset"));
});

/* ---- Immich settings handlers ---- */
const btnImmichSave = $("#btn-immich-save");
if (btnImmichSave) btnImmichSave.addEventListener("click", saveImmichConfig);
const btnImmichTest = $("#btn-immich-test");
if (btnImmichTest) btnImmichTest.addEventListener("click", testImmichConfig);

/* ---- compact / columns / layout settings handlers ---- */
$("#set-compact").addEventListener("change", (e) => {
  settings.compact = !!e.target.checked;
  saveSettings(); applyViewMode(); render($("#search").value);
});
$("#set-grid-columns").addEventListener("change", (e) => {
  const v = e.target.options?.[e.target.selectedIndex]?.value;
  settings.gridColumns = v === "groups" ? "groups" : (v === "auto" ? 0 : parseInt(v, 10));
  saveSettings(); applyViewMode(); render($("#search").value);
});
$("#set-title").addEventListener("input", (e) => {
  settings.title = e.target.value.slice(0, 40);
  saveSettings(); applyTitle();
});

/* ---- custom background upload ---- */
$("#btn-bg-upload").addEventListener("click", () => $("#file-bg").click());
$("#btn-bg-clear").addEventListener("click", () => {
  localStorage.removeItem(BG_IMAGE_KEY);
  applyBg();
  updateBgUploadUi();
  toast(t("bg_upload_removed"));
});
$("#file-bg").addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (!BG_IMAGE_TYPES.includes(file.type)) { toast(t("bg_upload_bad_type")); return; }
  if (file.size > BG_IMAGE_MAX) { toast(t("bg_upload_too_big")); return; }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      localStorage.setItem(BG_IMAGE_KEY, String(reader.result));
      applyBg();
      updateBgUploadUi();
      toast(t("bg_upload_ok"));
    } catch (err) {
      /* localStorage quota (data-URL can exceed quota even under 4 MB) */
      toast(t("bg_upload_failed"));
    }
  };
  reader.onerror = () => toast(t("bg_upload_failed"));
  reader.readAsDataURL(file);
});

/* ---- boot ---- */
loadSettings();
loadViewState();
applyFavicon();
applyTitle();
applyI18n();
applySettings();
applyViewMode();
render();
serverLoad().then(() => { render($("#search").value); hideSearchOnMobileAfterNav(); });

/* Sync-Chip: Klick öffnet Token-Dialog */
$("#sync-chip").addEventListener("click", () => askToken(false));
