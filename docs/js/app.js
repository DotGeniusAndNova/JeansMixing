/* JeansMixing web — app.js
 * All screens, ported from the Android activities:
 *   MainActivity, EntryActivity, ReviewActivity, LockedActivity,
 *   PlacingActivity, BoxDetailActivity, StaplingActivity.
 * v2.10.0: the single-size review is the default after a text scan
 *   (plain white/grey row, no alternating yellow); Back from the list
 *   returns to it; a text scan imports into the current project
 *   instead of minting a new one; Add sizes uses the manual entry
 *   screen; a quantity typed on a flagged row no longer drops the
 *   keyboard on the first digit (the flag-clear re-render waits for
 *   blur).
 */
(function () {
  'use strict';
  var M = window.JM;
  // Single source of truth for the displayed version (Projects title).
  // Bump this with every release, alongside the ?v= cache-busters.
  var APP_VERSION = '2.14.0';

  function el(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------ language
     Built-in English/Spanish only — never browser auto-translate, which
     rewrites live DOM text under the app. Strings are keyed by their
     English source/template in js/i18n.js. Scope 'main' is the work
     flow; scope 'app' is settings/advanced/modules/benchmark/etc. and
     only translates when Spanish coverage is set to the whole app.
     Whole-app lookup falls back to main translations for shared words
     like Back/Cancel. User-entered names and raw OCR text never pass
     through tr(). */
  var I18N = window.JM_I18N || { main: {}, app: {} };
  function spanishOn(scope) {
    return settings.language === 'es' &&
      (scope !== 'app' || settings.spanishScope === 'whole');
  }
  function tr(text, scope, vars) {
    var out = text;
    if (spanishOn(scope)) {
      var dict = I18N[scope === 'app' ? 'app' : 'main'] || {};
      if (dict[text]) out = dict[text];
      else if (scope === 'app' && I18N.main && I18N.main[text]) out = I18N.main[text];
    }
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        out = out.split('{' + k + '}').join(String(vars[k]));
      });
    }
    return out;
  }
  function localeFor(scope) { return spanishOn(scope) ? 'es-US' : 'en-US'; }
  function sizeLabel(e) {
    return e && e.anySize ? tr('Any Size', 'main') : M.prettySize(e);
  }
  function displaySizeLabel(w, l) {
    return w === 'Any Size' ? tr('Any Size', 'main') : M.displaySize(w, l);
  }
  function bundleDisplayName(name, scope) {
    if (!spanishOn(scope || 'main')) return name;
    var m = /^bundle (\d+)$/i.exec(String(name || ''));
    if (m) return tr('bundle {n}', scope || 'main', { n: m[1] });
    if (String(name || '').toLowerCase() === 'top pair') return tr('top pair', scope || 'main');
    return name;
  }
  function localizedDateName(date, scope) {
    try {
      return new Intl.DateTimeFormat(localeFor(scope), {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit'
      }).format(date);
    } catch (e) { return M.projectDisplayName(date); }
  }
  function applyLanguage() {
    if (document.documentElement) {
      document.documentElement.lang = settings.language === 'es' ? 'es' : 'en';
    }
    if (!document.querySelectorAll) return;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var text = node.getAttribute('data-i18n');
      var scope = node.getAttribute('data-i18n-scope') || 'main';
      if (text) node.textContent = tr(text, scope);
    }
    var ariaNodes = document.querySelectorAll('[data-i18n-aria]');
    for (var j = 0; j < ariaNodes.length; j++) {
      var ariaNode = ariaNodes[j];
      var ariaText = ariaNode.getAttribute('data-i18n-aria');
      var ariaScope = ariaNode.getAttribute('data-i18n-scope') || 'main';
      if (ariaText) ariaNode.setAttribute('aria-label', tr(ariaText, ariaScope));
    }
  }

  var projects = M.Store.load();
  var ui = M.Store.loadUI();

  function persist() { M.Store.save(projects); M.Store.saveUI(ui); }
  function activeProject() {
    for (var i = 0; i < projects.length; i++) {
      if (projects[i].id === ui.activeId) return projects[i];
    }
    return null;
  }
  function setEnabled(b, on) { b.disabled = !on; }

  /* ---------------------------------------------------------------- settings
     Global preferences (localStorage 'jm_settings_v1'). Defaults reproduce the
     app exactly as-is; everything here is opt-in customization. */
  var SETTINGS_KEY = 'jm_settings_v1';
  /** "HH:MM" -> minutes since midnight. */
  function toMins(hhmm) {
    var parts = String(hhmm || '').split(':');
    return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
  }
  /** "H:MM" -> "HH:MM". */
  function normTime(hhmm) {
    var parts = String(hhmm || '').split(':');
    var h = Math.max(0, Math.min(23, parseInt(parts[0], 10) || 0));
    var m = Math.max(0, Math.min(59, parseInt(parts[1], 10) || 0));
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function defaultSettings() {
    return {
      pairsPerBox: 25,
      flippingEnabled: true,
      bundles: [
        { name: 'bundle 1', layers: 6 },
        { name: 'bundle 2', layers: 6 },
        { name: 'bundle 3', layers: 6 },
        { name: 'bundle 4', layers: 6 },
        { name: 'top pair', layers: 1 }
      ],
      quickAdds: [1, 5, 10],
      darkMode: false,
      uiScale: 1,
      // Number pad height, as a multiple of its normal key height (1 = as
      // it is now). The pad already spans the full width; this only makes
      // the keys taller or shorter.
      padScale: 1,
      experimental: false,
      // Which engine the text reader runs on: 'webgpu' (the phone's
      // graphics chip — faster on most phones) or 'wasm' (one CPU core,
      // works everywhere). WebGPU is the default; if it doesn't work on
      // a phone the app falls back to WebAssembly on its own.
      scanEngine: 'webgpu',
      // Scanner modules (Settings > Advanced settings > Modules):
      // per-module tweaks. Tilt correction straightens tilted sheet
      // photos before the text reader pairs sizes with quantities —
      // on by default; turn it off in the PaddleOCR module to use the
      // old flat reading.
      modules: { paddleocr: { tiltCorrection: true } },
      // Keep the screen on while placing (Wake Lock API). Off by
      // default — a screen that never sleeps eats battery.
      keepAwake: false,
      // Built-in UI language. English by default; Spanish can cover only
      // the main work flow or the whole app (Advanced settings).
      language: 'en',
      spanishScope: 'whole',
      // Set-and-forget break ranges. Scoring-only: they adjust the
      // leaderboard time, never the placing itself. No breaks by default —
      // a pull only counts breaks he actually took (set them in Settings,
      // or per pull from the done screen's Breaks button).
      breaks: []
    };
  }
  function loadSettings() {
    var d = defaultSettings(), s = {};
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (e) { s = {}; }
    var out = {
      pairsPerBox: (s.pairsPerBox > 0) ? Math.floor(s.pairsPerBox) : d.pairsPerBox,
      flippingEnabled: s.flippingEnabled !== false,
      bundles: d.bundles,
      quickAdds: d.quickAdds,
      darkMode: s.darkMode === true,
      uiScale: (s.uiScale > 0) ? Math.min(2, Math.max(0.5, s.uiScale)) : d.uiScale,
      padScale: (s.padScale > 0) ? Math.min(2, Math.max(0.5, s.padScale)) : d.padScale,
      experimental: s.experimental === true,
      scanEngine: s.scanEngine === 'wasm' ? 'wasm' : 'webgpu',
      modules: { paddleocr: { tiltCorrection: true } },
      keepAwake: s.keepAwake === true,
      language: s.language === 'es' ? 'es' : 'en',
      spanishScope: s.spanishScope === 'main' ? 'main' : 'whole',
      breaks: d.breaks
    };
    /* A stored tilt-correction off stays off; anything else (missing,
       or from before modules existed) is on. */
    var modPaddle = (s.modules && s.modules.paddleocr) || {};
    out.modules.paddleocr.tiltCorrection = modPaddle.tiltCorrection !== false;
    if (Array.isArray(s.breaks)) {
      out.breaks = s.breaks.filter(function (b) {
        return b && /^\d{1,2}:\d{2}$/.test(b.start || '') && /^\d{1,2}:\d{2}$/.test(b.end || '');
      }).map(function (b) {
        return { start: normTime(b.start), end: normTime(b.end) };
      }).filter(function (b) {
        return toMins(b.end) > toMins(b.start);
      }).slice(0, 6);
      // v2.1.0 shipped with his three usual breaks as the default; v2.2.0
      // has no breaks by default, so a stored copy of the untouched old
      // defaults migrates to empty (a schedule he edited stays as-is).
      if (out.breaks.length === 3 &&
        out.breaks[0].start === '10:00' && out.breaks[0].end === '10:30' &&
        out.breaks[1].start === '13:00' && out.breaks[1].end === '13:15' &&
        out.breaks[2].start === '15:00' && out.breaks[2].end === '15:15') {
        out.breaks = [];
      }
    }
    if (Array.isArray(s.bundles) && s.bundles.length) {
      out.bundles = s.bundles.filter(function (b) {
        return b && typeof b.name === 'string' && b.layers > 0;
      }).map(function (b) {
        return { name: String(b.name).slice(0, 24) || 'bundle', layers: Math.max(1, Math.floor(b.layers)) };
      });
      if (!out.bundles.length) out.bundles = d.bundles;
    } else if (Array.isArray(s.bundles)) {
      out.bundles = []; // user deleted them all: flipping gets disabled below
    }
    if (Array.isArray(s.quickAdds) && s.quickAdds.length) {
      out.quickAdds = s.quickAdds.filter(function (q) { return q > 0; })
        .slice(0, 5).map(function (q) { return Math.floor(q); });
      if (!out.quickAdds.length) out.quickAdds = d.quickAdds;
    }
    if (!out.bundles.length) out.flippingEnabled = false;
    return out;
  }
  var settings = loadSettings();
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
    applySettings();
  }
  function applySettings() {
    // UI scale: root font-size drives every rem in the stylesheet, so the whole
    // app shrinks/grows and reflows naturally. body stays 100dvh (viewport units
    // don't care about font-size), so there's never a blank gap, and smaller
    // content genuinely means less scrolling. (CSS `zoom` can't do this: it just
    // shrinks the box inside an unchanged viewport — the v1.2.1/v1.2.2 bug.)
    document.documentElement.style.setProperty('--scale', settings.uiScale);
    document.documentElement.style.setProperty('--pad-scale', settings.padScale);
    document.documentElement.setAttribute('data-theme', settings.darkMode ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.darkMode ? '#121212' : '#FAFAFA');
    applyLanguage();
  }
  function bundleLayersTotal(t) {
    return (t || settings).bundles.reduce(function (s, b) { return s + b.layers; }, 0);
  }
  function cloneBundles(list) {
    return list.map(function (b) { return { name: b.name, layers: b.layers }; });
  }
  /* The project (or global settings) whose pairs/bundles/flipping the settings
     screens are currently editing. */
  var settingsCtx = { mode: 'defaults', project: null };
  function settingsTarget() {
    if (settingsCtx.mode === 'project' && settingsCtx.project) return settingsCtx.project;
    return settings;
  }
  function saveSettingsTarget() {
    if (settingsCtx.mode === 'project' && settingsCtx.project) persist();
    else saveSettings();
  }
  function projectFlip(p) {
    return (typeof p.flippingEnabled === 'boolean') ? p.flippingEnabled : settings.flippingEnabled;
  }
  function projectBundles(p) {
    return Array.isArray(p.bundles) ? p.bundles : settings.bundles;
  }
  /* Which bundle/layer is pair #inBox (0-based) inside its box?
     Returns {name, layer, layers, isLast, lastLayer} or null when past the end. */
  function bundleSlot(inBox, bundles) {
    var acc = 0;
    for (var i = 0; i < bundles.length; i++) {
      var L = Math.max(1, bundles[i].layers | 0);
      if (inBox < acc + L) {
        var layer = inBox - acc + 1;
        return { name: bundles[i].name, layer: layer, layers: L,
                 isLast: i === bundles.length - 1, lastLayer: layer === L };
      }
      acc += L;
    }
    return null;
  }
  // Older saved projects predate per-project settings: they were all 25/box,
  // flipping on, with the default bundles — and every old project is a regular pull.
  projects.forEach(function (p) {
    if (p.mode !== 'straight') p.mode = 'regular';
    if (!(p.pairsPerBox > 0)) p.pairsPerBox = 25;
    // Projects locked before origQty existed: their current counts are the
    // only baseline available — transfers from here on still get flagged.
    (p.entries || []).forEach(function (e) {
      if (e.origQty == null) e.origQty = e.qty;
    });
    if (!Array.isArray(p.bundles)) p.bundles = cloneBundles(defaultSettings().bundles);
    if (typeof p.flippingEnabled !== 'boolean') p.flippingEnabled = settings.flippingEnabled;
    if (p.mode === 'straight' && !Array.isArray(p.mixEntries)) p.mixEntries = [];
  });
  applySettings();

  /* ------------------------------------------------------------ navigation */
  var VIEWS = ['projects', 'entry', 'review', 'sizereview', 'locked', 'placing', 'box', 'stapling', 'settings', 'advanced', 'modules', 'module', 'benchmark', 'bundles',
    'mixsizes', 'mixcapacity', 'mixboxes', 'mixplacing', 'mixbox', 'leaderboard'];
  // Where Back from Settings should return to ('projects' or 'entry').
  var settingsReturn = 'projects';
  // The view currently on screen; the physical-keyboard handler uses it
  // so keys only type into the pad on the entry screen.
  var currentView = 'projects';
  function show(name) {
    currentView = name;
    VIEWS.forEach(function (v) { el('view-' + v).classList.toggle('active', v === name); });
    window.scrollTo(0, 0);
    padQueue.length = 0; // drop any in-flight multi-touch presses on navigation
    armBackGuard();
    updatePaceTimer();
    applyWakeLock();
  }

  /* ------------------------------------------------- back gesture (Android)
   * The app never touched the History API, so the system back gesture
   * closed it from anywhere — mid-flow, mid-scan, anywhere. One guard
   * entry keeps popstate firing instead: a back press unwinds exactly
   * one layer (popup, scanner overlay, view) and the guard is re-armed
   * so the next back press does the same. Only at the home screen,
   * with nothing open, does back do nothing and leave the guard down —
   * so the NEXT back press exits the app, as Android users expect.
   * Forward navigation never pushes entries (the guard is a single
   * re-armed entry, not a stack), so programmatic closes need no
   * history bookkeeping at all. */
  var backGuardLive = false;
  function armBackGuard() {
    if (backGuardLive) return;
    try { window.history.pushState({ jeansmixingBack: true }, ''); backGuardLive = true; } catch (e) {}
  }
  function onBackPressed() {
    backGuardLive = false; // the guard was just popped
    if (goBackOne()) armBackGuard();
  }
  window.addEventListener('popstate', onBackPressed);
  /** Unwind one layer. Returns true if anything happened. */
  function goBackOne() {
    if (modalIsOpen) { dismissModal(); return true; }
    if (textOverlayOpen()) { cancelTextScan(); return true; }
    if (qrOverlayOpen()) { stopQrScanner(); return true; }
    if (el('scanOverlay').classList.contains('open')) { hideScan(); return true; }
    if (cropState) { cropFinish(cropState.src); return true; } // back skips the crop: scan the original photo
    return goBackView();
  }
  /** Back from Settings, shared by the Settings back button and the
      back gesture: return to wherever Settings was opened from. */
  function backFromSettings() {
    switch (settingsReturn) {
      case 'entry': showEntry(); break;
      case 'review': showReview(); break;
      case 'locked': showLocked(); break;
      case 'placing': showPlacing(); break;
      case 'box': showBox(boxIdx); break;
      case 'stapling': showStapling(); break;
      case 'mixplacing': showMixPlacing(); break;
      case 'mixbox': showMixBox(mixBoxIdx); break;
      default: showProjects();
    }
  }
  /** Go back one view, mirroring the on-screen Back buttons (which now
      call this too, so there is one source of truth). Returns false at
      the home screen, where there is nowhere to go back to. */
  function goBackView() {
    switch (currentView) {
      case 'entry':
        saveDraft();
        if (entryReturn === 'sizereview') { returnFromEntry(); return true; }
        showProjects(); return true;
      case 'review':
        if (reviewReturn === 'sizereview') { showSizeReview(); return true; }
        showEntry(); return true;
      case 'sizereview': showListReview(true); return true;
      case 'locked': showProjects(); return true;
      case 'placing':
        if (reviewing) {
          var rp = activeProject();
          reviewing = false;
          current = rp ? rp.entries.length : 0;
          renderPlacing();
          return true;
        }
        showLocked(); return true;
      case 'box': showPlacing(); return true;
      case 'stapling': showPlacing(); return true;
      case 'settings': backFromSettings(); return true;
      case 'advanced': showSettings(); return true;
      case 'modules': showAdvanced(); return true;
      case 'module': showModules(); return true;
      case 'benchmark': showAdvanced(); return true;
      case 'bundles': onBundlesDone(); return true;
      case 'mixsizes': showProjects(); return true;
      case 'mixcapacity': showMixSizes(); return true;
      case 'mixboxes': showMixCapacity(); return true;
      case 'mixplacing': showProjects(); return true;
      case 'mixbox': showMixPlacing(); return true;
      case 'leaderboard':
        if (leaderboardReturn === 'complete') showPlacing();
        else showSettings();
        return true;
      default: return false; // 'projects' — the root
    }
  }

  /* ------------------------------------------------------------------ modal */
  // True while a popup is open; the physical-keyboard handler uses it so
  // keys never type into the pad behind a popup.
  var modalIsOpen = false;
  // The current popup's close, and its on-dismiss cleanup (see below).
  var modalClose = null, modalOnDismiss = null;
  /** Close the open popup, if any, without running any button. */
  function closeModal() { if (modalClose) modalClose(); }
  /** Dismiss the open popup the way the back gesture / tapping outside
      does: close it, then run its on-dismiss cleanup (a plain close
      would strand state — e.g. the scan-summary popups hold pages that
      only their Cancel buttons drop, so they pass an onDismiss that
      drops them; a dismissed scan just starts fresh on the next tap). */
  function dismissModal() {
    var f = modalOnDismiss;
    closeModal();
    if (f) f();
  }
  function showModal(o) {
    var ov = el('modalOverlay'), box = el('modalBox');
    box.innerHTML = '';
    box.classList.remove('qr-full');
    box.scrollTop = 0;
    function close() {
      modalIsOpen = false; modalClose = null; modalOnDismiss = null;
      ov.classList.remove('open'); box.innerHTML = '';
    }
    modalClose = close;
    modalOnDismiss = o.onDismiss || null;
    armBackGuard();
    if (o.title) {
      var h = document.createElement('h3');
      h.textContent = o.title;
      box.appendChild(h);
    }
    if (o.message || o.htmlMessage) {
      var m = document.createElement('div');
      m.className = 'msg';
      if (o.htmlMessage) m.innerHTML = o.htmlMessage;
      else m.textContent = o.message;
      box.appendChild(m);
    }
    var inputEls = [];
    var inputs = o.inputs || (o.input ? [o.input] : []);
    inputs.forEach(function (inp) {
      if (inp.label) {
        var lab = document.createElement('div');
        lab.className = 'mlabel';
        lab.textContent = inp.label;
        box.appendChild(lab);
      }
      var inputEl = document.createElement('input');
      inputEl.type = inp.numeric ? 'number' : 'text';
      if (inp.numeric) inputEl.setAttribute('inputmode', 'numeric');
      inputEl.value = inp.value || '';
      if (inp.hint != null) inputEl.placeholder = inp.hint;
      box.appendChild(inputEl);
      inputEls.push(inputEl);
    });
    var inputEl = inputEls[0] || null;
    var wrap = document.createElement('div');
    wrap.className = 'mbtns' + (o.rowButtons ? ' row2' : '');
    box.appendChild(wrap);
    var primaryBtn = null;
    (o.buttons || []).forEach(function (b) {
      var btn = document.createElement('button');
      if (b.html) btn.innerHTML = b.html;
      else btn.textContent = b.label;
      if (b.primary) btn.classList.add('primary');
      if (b.danger) btn.classList.add('danger');
      if (b.disabled) btn.disabled = true;
      if (b.primary && b.onClick && !primaryBtn) primaryBtn = btn;
      btn.onclick = function () {
        var r = b.onClick ? b.onClick({ close: close, input: inputEl, inputs: inputEls }) : undefined;
        /* A button that opens another popup (Menu -> Reset) must not
           have the old popup's close() wipe the new one's content:
           showModal replaces modalClose, so only close when this
           popup is still the live one. */
        if (r !== false && modalClose === close) close();
      };
      wrap.appendChild(btn);
    });
    // Enter in a single-input popup presses the primary button (e.g. "Done").
    if (inputEls.length === 1 && primaryBtn) {
      inputEls[0].addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        if (!primaryBtn.disabled) primaryBtn.onclick();
      });
    }
    ov.classList.add('open');
    modalIsOpen = true;
    if (inputEl) { inputEl.focus(); inputEl.select(); }
  }

  var toastTimer = null;
  function toast(msg) {
    var t = el('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* --------------------------------------------------------------- projects */
  function projectSubtitle(p) {
    if (p.mode === 'straight') {
      var mt = (p.mixEntries || []).reduce(function (s, e) { return s + (e.qty || 0); }, 0);
      var sub = tr('straight mix', 'main') + ' \u2022 ' + (p.itemName || tr('items', 'main'));
      if ((p.mixEntries || []).length) sub += ' \u2022 ' + tr('{count} counted', 'main', { count: mt });
      if (p.mixBoxes > 0) sub += ' \u2022 ' + tr(p.mixBoxes === 1 ? '{n} box' : '{n} boxes', 'main', { n: p.mixBoxes });
      if (p.locked) sub += ' \u2022 ' + tr('locked', 'main');
      return sub;
    }
    var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    var sub = tr(p.entries.length === 1 ? '{n} size' : '{n} sizes', 'main', { n: p.entries.length }) +
      ' \u2022 ' + tr(total === 1 ? '{n} pair' : '{n} pairs', 'main', { n: total });
    if (p.locked) sub += ' \u2022 ' + tr('locked', 'main');
    var placing = M.totalPlaced(p);
    if (placing > 0) sub += ' \u2022 ' + tr('placing {placed}/{total}', 'main', { placed: placing, total: total });
    return sub;
  }

  function showProjects() {
    var list = el('projectList');
    list.innerHTML = '';
    var sorted = projects.slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    el('noProjects').style.display = sorted.length ? 'none' : '';
    sorted.forEach(function (p) {
      var row = document.createElement('div');
      row.className = 'proj-row';
      var meta = document.createElement('div');
      meta.className = 'meta';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = p.name;
      var sb = document.createElement('div');
      sb.className = 'sub2';
      sb.textContent = projectSubtitle(p);
      meta.appendChild(nm);
      meta.appendChild(sb);
      var del = document.createElement('button');
      del.className = 'del danger';
      del.textContent = tr('Delete', 'main');
      del.onclick = function (ev) {
        ev.stopPropagation();
        showModal({
          title: tr('Delete project?', 'main'),
          message: tr('Delete "{name}"? This can’t be undone.', 'main', { name: p.name }),
          rowButtons: true,
          buttons: [
            {
              label: tr('Delete', 'main'), danger: true, onClick: function () {
                projects = projects.filter(function (x) { return x.id !== p.id; });
                if (ui.activeId === p.id) ui.activeId = null;
                persist();
                showProjects();
              }
            },
            { label: tr('Cancel', 'main') }
          ]
        });
      };
      row.appendChild(meta);
      row.appendChild(del);
      row.onclick = function () { openProject(p); };
      list.appendChild(row);
    });
    show('projects');
  }

  function openProject(p) {
    ui.activeId = p.id;
    M.Store.saveUI(ui);
    if (p.mode === 'straight') {
      if (p.locked) { ensureMixPlacing(p); persist(); showMixPlacing(); }
      else showMixSizes();
    } else if (p.locked) showLocked();
    else showEntry();
  }

  /* ------------------------------------------------------------------ entry */
  var entry = null; // {waist, length, qty, index, focused}

  function showEntry() {
    var p = activeProject();
    if (!p) return showProjects();
    if (p.locked) return showLocked(); // safety net, like Android
    var d = p.entryDraft;
    if (d && d.index < p.entries.length) {
      var e = p.entries[d.index];
      entry = { waist: e.waist, length: e.length, qty: String(e.qty), index: d.index, focused: 0 };
    } else if (d) {
      entry = {
        waist: d.waist || '', length: d.length || '', qty: d.qty || '',
        index: p.entries.length, focused: d.focused || 0
      };
    } else {
      entry = { waist: '', length: '', qty: '', index: p.entries.length, focused: 0 };
    }
    el('entryProjectName').textContent = p.name;
    renderEntry();
    show('entry');
  }

  function saveDraft() {
    var p = activeProject();
    if (p && entry) {
      p.entryDraft = {
        waist: entry.waist, length: entry.length, qty: entry.qty,
        index: entry.index, focused: entry.focused
      };
      persist();
    }
  }

  function entryComplete() {
    return entry.waist.length === 2 && entry.length.length === 2 && entry.qty.length > 0;
  }

  function renderEntry() {
    var p = activeProject();
    el('waistField').textContent = entry.waist;
    el('lengthField').textContent = entry.length === '00' ? 'ODD' : entry.length;
    el('qtyField').textContent = entry.qty;
    el('waistField').classList.toggle('focused', entry.focused === 0);
    el('lengthField').classList.toggle('focused', entry.focused === 1);
    el('qtyField').classList.toggle('focused', entry.focused === 2);
    var canNext = entryComplete();
    setEnabled(el('entryRight'), canNext);
    setEnabled(el('padEnter'), canNext);
    setEnabled(el('entryLeft'), entry.index > 0);
    var n = p.entries.length, i = entry.index;
    el('entryCounter').textContent =
      i < n ? tr('Entry {i} of {n}', 'main', { i: i + 1, n: n })
        : (n === 0 ? tr('Entry 1', 'main') : tr('Entry {n} (new)', 'main', { n: n + 1 }));
    // The camera button scans project QR codes — no longer experimental.
    el('entryScan').style.display = '';
  }

  function onDigit(d) {
    if (entry.focused === 0) {
      if (entry.waist.length < 2) {
        entry.waist += d;
        if (entry.waist.length === 2) entry.focused = 1;
      }
    } else if (entry.focused === 1) {
      if (entry.length.length < 2) {
        entry.length += d;
        if (entry.length.length === 2) entry.focused = 2;
      }
    } else {
      entry.qty += d;
    }
    saveDraft();
    renderEntry();
  }

  function onBackspace() {
    var buf = entry.focused === 0 ? 'waist' : entry.focused === 1 ? 'length' : 'qty';
    if (entry[buf].length > 0) {
      entry[buf] = entry[buf].slice(0, -1);
    } else if (entry.focused > 0) {
      entry.focused--;
    }
    saveDraft();
    renderEntry();
  }

  function tapField(f) {
    // Tapping the waist box clears the length AND quantity boxes too, so
    // fixing e.g. 33 x 03 to 34 x 30 flows straight through the way he
    // normally types. (Trade: a length or quantity that was already right
    // has to be retyped.)
    if (f === 0) { entry.waist = ''; entry.length = ''; entry.qty = ''; }
    else if (f === 1) entry.length = '';
    else entry.qty = '';
    entry.focused = f;
    saveDraft();
    renderEntry();
  }

  /** Saves the buffered entry (adding or replacing at entry.index).
   *  Returns false if a duplicate warning was shown (nothing saved). */
  function tryCommitEntry() {
    var p = activeProject();
    var w = entry.waist, l = entry.length;
    var q = parseInt(entry.qty, 10);
    if (isNaN(q)) return true;
    for (var i = 0; i < p.entries.length; i++) {
      if (i !== entry.index && p.entries[i].waist === w && p.entries[i].length === l) {
        showModal({
          title: tr('Duplicate size', 'main'),
          message: tr('{size} is already in the list.', 'main', { size: displaySizeLabel(w, l) }),
          buttons: [{ label: tr('OK', 'main'), primary: true }]
        });
        return false;
      }
    }
    var e = { waist: w, length: l, qty: q };
    if (entry.index < p.entries.length) p.entries[entry.index] = e;
    else p.entries.push(e);
    persist();
    return true;
  }

  function loadEntryBuffers(i) {
    var p = activeProject();
    var e = p.entries[i];
    entry.waist = e.waist;
    entry.length = e.length;
    entry.qty = String(e.qty);
  }

  function clearBuffers() { entry.waist = ''; entry.length = ''; entry.qty = ''; }

  /** Right arrow / Enter: commit the current entry, then move to the next one. */
  function onEntryNext() {
    if (!entryComplete()) return;
    if (!tryCommitEntry()) return; // duplicate warning shown; stay put
    var p = activeProject();
    entry.index++;
    if (entry.index < p.entries.length) loadEntryBuffers(entry.index);
    else clearBuffers();
    entry.focused = 0;
    saveDraft();
    renderEntry();
  }

  function onEntryPrev() {
    if (entry.index > 0) {
      entry.index--;
      loadEntryBuffers(entry.index);
      entry.focused = 0;
      saveDraft();
      renderEntry();
    }
  }

  function onEntryDone() {
    var p = activeProject();
    if (entryComplete()) {
      if (!tryCommitEntry()) return;
      entry.index = p.entries.length;
      clearBuffers();
      entry.focused = 0;
      saveDraft();
    }
    if (p.entries.length === 0) {
      toast(tr('Add at least one size first', 'main'));
      return;
    }
    /* Done from the entry screen: back to the single-size review when
       he came from there to add sizes, else the list as before. */
    returnFromEntry();
  }

  /* ----------------------------------------------------------------- review */
  function showReview() { renderReview(); show('review'); }

  /* Where Back from the list review goes: the entry screen, unless the
     list was reached from the single-size review — then it goes back
     there. Set only by showListReview; showReview itself never touches
     it, so a detour (Settings) doesn't lose the return. */
  var reviewReturn = 'entry';
  function showListReview(fromSize) {
    reviewReturn = fromSize ? 'sizereview' : 'entry';
    showReview();
  }

  /* Size editing on the review screen (universal, not just for scans):
     tap a size to edit its two digits in place. While a row is being
     edited, renderReview draws the editor instead of the size text. */
  var reviewSizeEdit = null; // {pos, waist, length} or null

  /* A flagged (scanned, unparseable) row clears once it has a real
     two-digit size and a quantity — i.e. once alex has fixed it. */
  function maybeClearScanFlag(e) {
    if (e.scanFlag && /^\d\d$/.test(e.waist || '') &&
        /^\d\d$/.test(e.length || '') && e.qty > 0) {
      delete e.scanFlag;
      return true;
    }
    return false;
  }

  function renderReview() {
    var p = activeProject();
    if (!p) return showProjects();
    el('reviewTitle').textContent = tr('Review sizes — {name}', 'main', { name: p.name });
    var rows = el('reviewRows');
    rows.innerHTML = '';
    p.entries.forEach(function (e, pos) {
      rows.appendChild(buildReviewRow(p, e, pos, renderReview));
    });
    updateReviewTotal();
  }

  /* One review row: the size (tap to edit in place), the quantity, the
     delete button — shared by the list review and the single-size
     review, so a fix in one place lands in both. rerender is the
     screen to redraw after a change (renderReview / renderSizeReview). */
  function buildReviewRow(p, e, pos, rerender, plain) {
      var row = document.createElement('div');
      /* The single-size review shows one row at a time, so it stays
         plain white/grey — no alternating yellow, no flagged orange;
         the flagged text below still says what needs checking. */
      row.className = plain ? 'trow' : 'trow' + (pos % 2 === 1 ? ' alt' : '') + (e.scanFlag ? ' flag' : '');
      if (reviewSizeEdit && reviewSizeEdit.pos === pos) {
        // In-place size editor: two 2-digit boxes + save/cancel.
        var wIn = document.createElement('input');
        wIn.className = 'szedit';
        wIn.type = 'text';
        wIn.setAttribute('inputmode', 'numeric');
        wIn.maxLength = 2;
        wIn.value = reviewSizeEdit.waist;
        var x = document.createElement('div');
        x.className = 'x';
        x.textContent = 'x';
        var lIn = document.createElement('input');
        lIn.className = 'szedit';
        lIn.type = 'text';
        lIn.setAttribute('inputmode', 'numeric');
        lIn.maxLength = 2;
        lIn.value = reviewSizeEdit.length;
        var okBtn = document.createElement('button');
        okBtn.className = 'szbtn primary';
        okBtn.textContent = '\u2713';
        okBtn.setAttribute('aria-label', tr('Save size', 'main'));
        var noBtn = document.createElement('button');
        noBtn.className = 'szbtn';
        noBtn.textContent = '\u2715';
        noBtn.setAttribute('aria-label', tr('Cancel size edit', 'main'));
        function saveSizeEdit() {
          var w = wIn.value, l = lIn.value;
          if (!/^\d\d$/.test(w) || !/^\d\d$/.test(l)) {
            toast(tr('Sizes are two digits each', 'main'));
            return;
          }
          for (var i = 0; i < p.entries.length; i++) {
            if (i !== pos && p.entries[i].waist === w && p.entries[i].length === l) {
              showModal({
                title: tr('Duplicate size', 'main'),
                message: tr('{size} is already in the list.', 'main', { size: displaySizeLabel(w, l) }),
                buttons: [{ label: tr('OK', 'main'), primary: true }]
              });
              return;
            }
          }
          var wasAdded = !!(e.scanFlag && e.scanFlag.reason === 'added');
          e.waist = w;
          e.length = l;
          maybeClearScanFlag(e);
          reviewSizeEdit = null;
          /* A hand-added row arranges itself by size once it has one:
             the list stays in size order instead of stranding the new
             row at the end. Only added rows re-sort — a scan or manual
             list keeps the order it arrived in. (Checked before the
             flag clears: a row whose quantity was set first loses its
             flag the moment the size lands.) */
          if (wasAdded) {
            p.entries.sort(function (a, b) {
              var dw = (parseInt(a.waist, 10) || 0) - (parseInt(b.waist, 10) || 0);
              if (dw) return dw;
              return (parseInt(a.length, 10) || 0) - (parseInt(b.length, 10) || 0);
            });
            sizeReviewIdx = p.entries.indexOf(e);
          }
          persist();
          rerender();
        }
        okBtn.onclick = saveSizeEdit;
        noBtn.onclick = function () { reviewSizeEdit = null; rerender(); };
        wIn.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); lIn.focus(); }
        });
        lIn.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') { ev.preventDefault(); saveSizeEdit(); }
        });
        row.appendChild(wIn);
        row.appendChild(x);
        row.appendChild(lIn);
        row.appendChild(okBtn);
        row.appendChild(noBtn);
        return row;
      }
      var sz = document.createElement('div');
      sz.className = 'sz';
      if (e.scanFlag) {
        sz.textContent = tr('⚠ Check this row', 'main');
        /* The plain text the engine actually read shows on every
           flagged row, experimental mode or not (alex's call,
           2026-11-15) — it tells him what size and quantity the
           scan tried to read, so he can fix the row himself. A row
           added by hand has no scan to quote — it just says so. */
        var note = '';
        if (e.scanFlag.reason === 'duplicate') note = tr('already in the list', 'main');
        else if (e.scanFlag.reason === 'missing') note = tr('not found on the page', 'main');
        else if (e.scanFlag.reason === 'guessed') note = tr('quantity was a guess — check it', 'main');
        var raw = document.createElement('div');
        raw.className = 'flag-raw';
        if (e.scanFlag.reason === 'added') {
          raw.textContent = tr('Added by hand — set the size and quantity', 'main');
        } else {
          raw.textContent = note
            ? tr('Scanned as: {raw} — {note}', 'main', { raw: e.scanFlag.raw || tr('(unreadable)', 'main'), note: note })
            : tr('Scanned as: {raw}', 'main', { raw: e.scanFlag.raw || tr('(unreadable)', 'main') });
        }
        sz.appendChild(raw);
      } else {
        sz.textContent = displaySizeLabel(e.waist, e.length);
      }
      sz.onclick = function () {
        reviewSizeEdit = { pos: pos, waist: e.waist, length: e.length };
        rerender();
      };
      var qty = document.createElement('input');
      qty.className = 'qty';
      qty.type = 'number';
      qty.setAttribute('inputmode', 'numeric');
      if (!e.scanFlag) qty.min = '1';
      qty.value = (e.scanFlag && e.qty === 0) ? '' : e.qty;
      /* The flag may clear while he's typing the quantity — the row
         only re-renders when he LEAVES the box. Rebuilding it mid-number
         destroys the input he's typing in and drops the keyboard after
         the first digit (the v2.9.1 bug: type a quantity, tap the box
         again to finish it). The totals still update live. */
      var flagClearedWhileTyping = false;
      qty.addEventListener('input', function () {
        var v = parseInt(qty.value, 10);
        if (e.scanFlag) {
          if (!isNaN(v) && v >= 0) {
            if (v === 0) {
              // A flagged row confirmed at zero means "don't input
              // it": the row goes away instead of lingering as a 0 —
              // whether the reader missed the size, couldn't read its
              // quantity, or only guessed a zero.
              p.entries.splice(pos, 1);
              persist(); rerender();
              return;
            }
            e.qty = v;
            if (maybeClearScanFlag(e)) flagClearedWhileTyping = true;
            persist();
            refreshReviewTotals();
          }
        } else if (v > 0) {
          e.qty = v;
          persist();
          refreshReviewTotals();
        }
      });
      // If they leave junk in the box, put the last good value back.
      // A blank qty on a flagged row is fine — it still needs a quantity.
      qty.addEventListener('blur', function () {
        var v = parseInt(qty.value, 10);
        if (e.scanFlag) {
          if (qty.value === '') return;
          if (isNaN(v) || v < 0) qty.value = e.qty === 0 ? '' : e.qty;
        } else if (!(v > 0)) {
          qty.value = e.qty;
        }
        if (flagClearedWhileTyping) {
          flagClearedWhileTyping = false;
          rerender();
        }
      });
      var del = document.createElement('button');
      del.className = 'danger';
      del.textContent = '\u2715';
      del.setAttribute('aria-label', tr('Delete size', 'main'));
      del.onclick = function () {
        showModal({
          title: tr('Delete size?', 'main'),
          message: e.scanFlag
            ? tr('Delete scanned row "{raw}" from the list?', 'main', { raw: e.scanFlag.raw || '' })
            : tr('Delete {size} from the list?', 'main', { size: displaySizeLabel(e.waist, e.length) }),
          rowButtons: true,
          buttons: [
            {
              label: tr('Delete', 'main'), danger: true, onClick: function () {
                p.entries.splice(pos, 1);
                persist();
                rerender();
              }
            },
            { label: tr('Cancel', 'main') }
          ]
        });
      };
      row.appendChild(sz);
      row.appendChild(qty);
      row.appendChild(del);
      return row;
  }

  function updateReviewTotal() {
    var p = activeProject();
    var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    var flagged = p.entries.filter(function (e) { return e.scanFlag; }).length;
    el('reviewTotal').textContent = tr(total === 1 ? 'Total: {total} pair' : 'Total: {total} pairs', 'main', { total: total }) +
      (flagged ? ' \u2014 ' + tr(flagged === 1 ? '1 row needs attention' : '{n} rows need attention', 'main', { n: flagged }) : '');
  }

  /* Both review totals, for edits that don't re-render (a quantity
     typed in the single-size review has to move its total line too). */
  function refreshReviewTotals() {
    updateReviewTotal();
    updateSizeReviewTotal();
  }

  /* ------------------------------------------------- single-size review
   * The default review after a text scan: instead of the list, one
   * size at a time — the row cropped straight out of the sheet photo
   * above the same editor the list uses, so everything he needs to
   * check is on his screen at once (no more squinting between the
   * phone and the tiny numbers on the paper). Arrows step through the
   * sizes; the bottom button is "Show as list" until the last size,
   * where it becomes "Create project" (the same confirm flow as the
   * list). The photos live only in memory (textPagePhotos) and are
   * dropped when the review ends, so a crop is only available while
   * the scan session is live. */
  var sizeReviewIdx = 0;
  var CROP_PAD = 14; // px of photo around the row's box

  /* startIdx: where to land. A fresh scan starts at the first size;
     coming back (Back from the list, or Done after adding sizes) keeps
     the size he was on, or jumps to the first size just added. */
  function showSizeReview(startIdx) {
    if (typeof startIdx === 'number') sizeReviewIdx = startIdx;
    renderSizeReview();
    show('sizereview');
  }

  function renderSizeReview() {
    var p = activeProject();
    if (!p) return showProjects();
    el('sizeReviewTitle').textContent = tr('Review sizes', 'main');
    if (sizeReviewIdx >= p.entries.length) sizeReviewIdx = Math.max(0, p.entries.length - 1);
    if (sizeReviewIdx < 0) sizeReviewIdx = 0;
    var rowWrap = el('sizeReviewRow');
    rowWrap.innerHTML = '';
    var last = p.entries.length === 0 || sizeReviewIdx === p.entries.length - 1;
    if (p.entries.length === 0) {
      el('sizeCropCap').textContent = tr('No sizes yet — tap Add size to start the list.', 'main');
      el('sizePrev').disabled = true;
      el('sizeNext').disabled = true;
      el('sizeListBtn').textContent = tr('Show as list', 'main');
      updateSizeReviewTotal();
      drawSizeCrop(null);
      return;
    }
    var e = p.entries[sizeReviewIdx];
    el('sizeCropCap').textContent = e.scanCrop
      ? tr('Size {i} of {n} — page {page}', 'main', { i: sizeReviewIdx + 1, n: p.entries.length, page: e.scanCrop.page + 1 })
      : tr('Size {i} of {n}', 'main', { i: sizeReviewIdx + 1, n: p.entries.length });
    rowWrap.appendChild(buildReviewRow(p, e, sizeReviewIdx, renderSizeReview, true));
    el('sizePrev').disabled = sizeReviewIdx === 0;
    el('sizeNext').disabled = last;
    el('sizeListBtn').textContent = last ? tr('Create project', 'main') : tr('Show as list', 'main');
    updateSizeReviewTotal();
    drawSizeCrop(e);
  }

  /* The total line, in alex's words: "750 pairs \u2014 30 boxes". Red
     while the total isn't divisible by the box size (the same warning
     the list shows on arrival and at confirm). */
  function updateSizeReviewTotal() {
    var p = activeProject();
    var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    var cap = (p.pairsPerBox > 0) ? p.pairsPerBox : M.BOX_CAPACITY;
    var line = el('sizeReviewTotal');
    if (total % cap === 0) {
      line.textContent = tr((total / cap) === 1 ? 'Total: {total} pairs — {boxes} box' : 'Total: {total} pairs — {boxes} boxes', 'main', { total: total, boxes: total / cap });
      line.classList.remove('bad');
    } else {
      line.textContent = tr('Total: {total} pairs — not divisible by {cap}', 'main', { total: total, cap: cap });
      line.classList.add('bad');
    }
  }

  /* Draw the row's crop out of its page photo. The box is in the
     photo's pixels (see lookupSize); the <img> path decodes with the
     same EXIF orientation the reader used, so the coordinates line up.
     No crop data (a missing row, a hand-added row, a photo that is
     gone) draws a plain placeholder instead of failing. */
  function drawSizeCrop(e) {
    var canvas = el('sizeCrop');
    var ctx = canvas.getContext('2d');
    function placeholder(msg) {
      canvas.width = 600; canvas.height = 90;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#757575';
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, canvas.width / 2, canvas.height / 2);
    }
    if (!e || !e.scanCrop || !e.scanCrop.box) {
      placeholder(e ? tr('No photo for this row', 'main') : tr('No sizes yet', 'main'));
      return;
    }
    var crop = e.scanCrop;
    getTextPageImage(crop.page, function (img) {
      /* The row may have changed while the photo loaded — only draw
         when this is still the current row. */
      var cur = activeProject() && activeProject().entries[sizeReviewIdx];
      if (!img || cur !== e) return;
      var b = crop.box;
      var x0 = Math.max(0, b.x0 - CROP_PAD), y0 = Math.max(0, b.y0 - CROP_PAD);
      var x1 = Math.min(img.naturalWidth, b.x1 + CROP_PAD), y1 = Math.min(img.naturalHeight, b.y1 + CROP_PAD);
      var w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(img, x0, y0, w, h, 0, 0, w, h);
    });
  }

  /* Add sizes the manual way: the entry screen he already knows (the
     pad, the arrows, Done), and coming back lands on the single-size
     review — at the first size he just added, when there is one. */
  var entryReturn = 'projects';
  var entryReturnCount = 0;
  function addSizeViaEntry() {
    var p = activeProject();
    if (!p) return;
    entryReturn = 'sizereview';
    entryReturnCount = p.entries.length;
    showEntry();
  }
  function returnFromEntry() {
    var p = activeProject();
    var toSize = entryReturn === 'sizereview';
    var firstNew = entryReturnCount;
    entryReturn = 'projects';
    entryReturnCount = 0;
    if (toSize && p) {
      showSizeReview(p.entries.length > firstNew ? firstNew : undefined);
    } else {
      showListReview(false);
    }
  }

  function onConfirm() {
    var p = activeProject();
    if (p.entries.length === 0) {
      toast(tr('Nothing to confirm — the list is empty', 'main'));
      return;
    }
    var flagged = p.entries.filter(function (e) { return e.scanFlag; }).length;
    if (flagged) {
      showModal({
        title: tr('Rows need attention', 'main'),
        message: flagged === 1
          ? tr('1 scanned row still needs a fix. Tap a flagged row to correct it, or delete it, then confirm.', 'main')
          : tr('{n} scanned rows still need a fix. Tap a flagged row to correct it, or delete it, then confirm.', 'main', { n: flagged }),
        buttons: [{ label: tr('OK', 'main'), primary: true }]
      });
      return;
    }
    var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    var cap = (p.pairsPerBox > 0) ? p.pairsPerBox : M.BOX_CAPACITY;
    if (total % cap !== 0) {
      showDivisibilityWarning(total, cap);
      return;
    }
    var boxes = total / cap;
    showModal({
      title: tr('Confirm box count', 'main'),
      message: tr(boxes === 1 ? '{total} pairs → {boxes} box. Is this correct?' : '{total} pairs → {boxes} boxes. Is this correct?', 'main', { total: total, boxes: boxes }),
      rowButtons: true,
      buttons: [
        {
          label: tr('Yes', 'main'), primary: true, onClick: function () {
            p.locked = true;
            p.lockedBoxCount = boxes;
            p.entryDraft = null;
            /* The review is over — the kept scan photos go away. */
            clearTextPhotos();
            // The counts as typed, frozen at lock time. Placing may later
            // change a size's qty (transfers); origQty is how the UI knows
            // to flag the changed number (green y).
            p.entries.forEach(function (e) { e.origQty = e.qty; });
            persist();
            showLocked();
          }
        },
        { label: tr('No', 'main') }
      ]
    });
  }

  /* ------------------------------------------------------------------- scan
   * Experimental input method for regular pull: photograph the printed
   * work sheet and let Tesseract.js (open source, runs on-device) read the
   * size rows into the review screen. The photo is never stored anywhere:
   * it lives as a canvas in memory during the scan and is dropped right
   * after parsing, so nothing lands in the phone's photo gallery either.
   * Tesseract itself loads on demand from its CDN the first time Scan is
   * tapped, so the normal app stays dependency-free; later scans reuse
   * the cached library and worker. */
  var scanLibPromise = null, scanWorker = null, scanInputs = null, scanPages = [];

  function showScan(text, pct) {
    el('scanStatus').textContent = text;
    el('scanBar').style.width = (pct || 0) + '%';
    el('scanOverlay').classList.add('open');
  }
  function hideScan() { el('scanOverlay').classList.remove('open'); }

  function ensureScanLib() {
    if (window.Tesseract) return Promise.resolve();
    if (scanLibPromise) return scanLibPromise;
    scanLibPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@6/dist/tesseract.min.js';
      s.onload = function () { resolve(); };
      s.onerror = function () { scanLibPromise = null; reject(new Error('tesseract load failed')); };
      document.body.appendChild(s);
    });
    return scanLibPromise;
  }

  /* Manual corner crop: OpenCV.js loads on demand (same pattern as the
     text reader). The warp itself is the standard getPerspectiveTransform
     + warpPerspective; the corners come from alex's four dots, NOT from
     auto-detection, which guessed the wrong rectangle on both of his real
     photos. Any load or warp failure resolves to the original photo, so
     cropping can never break a scan.
     The download is metered: jsDelivr (the same CDN the text reader
     already uses) allows the page to count bytes, while the old docs host
     sends no CORS header and cannot be metered. The counted fetch warms
     the caches and the script then loads normally from the same URL. If
     metering fails, it falls back to a plain script tag from the docs host. */
  var cropLibPromise = null, cropLibLoaded = false;
  var cropLoadTotal = 0, cropLoadDone = 0;
  function cropLoadStatusText() {
    function mb(n) { return (n / 1048576).toFixed(1) + ' MB'; }
    if (cropLoadTotal > 0) return tr('Downloading straightener… {done} MB / {total} MB ({pct}%)', 'main', {
      done: (cropLoadDone / 1048576).toFixed(1), total: (cropLoadTotal / 1048576).toFixed(1),
      pct: Math.round(cropLoadDone / cropLoadTotal * 100)
    });
    if (cropLoadDone > 0) return tr('Downloading straightener… {done} MB', 'main', {
      done: (cropLoadDone / 1048576).toFixed(1)
    });
    return tr('Loading straightener…', 'main');
  }
  function cropUpdateLoadLine() {
    var line = el('cropLoadStatus');
    if (!line) return;
    if (cropLibLoaded || !cropLibPromise) { line.style.display = 'none'; return; }
    line.textContent = cropLoadStatusText();
    line.style.display = 'block';
  }
  function loadCropLibScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new Error('opencv load timeout')); }
      }, 60000);
      s.onload = function () {
        var cv = window.cv;
        if (cv && cv.Mat) { done = true; clearTimeout(timer); resolve(cv); }
        else if (cv) cv['onRuntimeInitialized'] = function () {
          if (!done) { done = true; clearTimeout(timer); resolve(window.cv); }
        };
        else { done = true; clearTimeout(timer); reject(new Error('opencv missing')); }
      };
      s.onerror = function () {
        if (!done) { done = true; clearTimeout(timer); reject(new Error('opencv load failed')); }
      };
      s.src = src;
      document.body.appendChild(s);
    });
  }
  function loadCropLibMetered() {
    /* Count the download for progress, then load the script NORMALLY from
       the same URL: the counted fetch warms the browser and service-worker
       caches (jsDelivr marks it immutable, a year), so the script tag
       hits cache instantly. The earlier Blob-URL execution wedged on
       alex's phone (5 minutes stuck on "Straightening…" with no way out),
       while the plain script-tag path is the one that worked in v1.7.0. */
    var controller = null;
    try { controller = new AbortController(); } catch (e) { controller = null; }
    var idleTimer = null;
    function armIdle() {
      if (!controller) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, 60000);
    }
    function clearIdle() { clearTimeout(idleTimer); }
    var opts = controller ? { signal: controller.signal } : {};
    return fetch('https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.7.0-release.1/dist/opencv.js', opts).then(function (resp) {
      if (!resp.ok || !resp.body) throw new Error('metered fetch unavailable');
      /* The decoded size of this exact pinned file, verified by download.
         jsDelivr compresses the transfer, so when content-encoding is
         present the content-length header is the COMPRESSED size (~2.0 MB)
         while the reader yields DECODED bytes (8.6 MB) — dividing those
         showed a silly 437%. The pinned URL never changes, so its decoded
         size is the honest total whenever the header is compressed. */
      var CROP_LIB_DECODED_BYTES = 8980564;
      var encoded = resp.headers.get('content-encoding');
      var len = parseInt(resp.headers.get('content-length') || '0', 10) || 0;
      cropLoadTotal = encoded ? CROP_LIB_DECODED_BYTES : len;
      cropLoadDone = 0; cropUpdateLoadLine();
      armIdle();
      var reader = resp.body.getReader();
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            clearIdle();
            return loadCropLibScript('https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.7.0-release.1/dist/opencv.js');
          }
          cropLoadDone += r.value.byteLength;
          cropUpdateLoadLine();
          armIdle();
          return pump();
        });
      }
      return pump();
    }).then(function (v) { clearIdle(); return v; }, function (e) { clearIdle(); throw e; });
  }
  function ensureCropLib() {
    if (window.cv && window.cv.Mat) { cropLibLoaded = true; return Promise.resolve(window.cv); }
    if (cropLibPromise) return cropLibPromise;
    cropLibPromise = loadCropLibMetered().catch(function () {
      return loadCropLibScript('https://docs.opencv.org/4.7.0/opencv.js');
    }).then(function (cv) {
      cropLibLoaded = true; cropUpdateLoadLine();
      return cv;
    }, function (err) {
      cropLibPromise = null; cropLibLoaded = false; cropUpdateLoadLine();
      throw err;
    });
    return cropLibPromise;
  }
  /* Warp the quad (corners in SOURCE canvas coords, order TL, TR, BR, BL)
     into a straight rectangle. Output size comes from the quad's own
     edge lengths, capped like the downscale step. */
  function warpQuad(srcCanvas, corners) {
    return ensureCropLib().then(function (cv) {
      var wTop = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
      var wBot = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
      var hLeft = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
      var hRight = Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y);
      var w = Math.max(1, Math.round(Math.max(wTop, wBot)));
      var h = Math.max(1, Math.round(Math.max(hLeft, hRight)));
      var scale = Math.min(1, 2200 / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
      var src = cv.imread(srcCanvas);
      var srcTri = cv.matFromArray(4, 1, cv.CV_32FC2,
        [corners[0].x, corners[0].y, corners[1].x, corners[1].y,
         corners[2].x, corners[2].y, corners[3].x, corners[3].y]);
      var dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]);
      var M = cv.getPerspectiveTransform(srcTri, dstTri);
      var dst = new cv.Mat();
      cv.warpPerspective(src, dst, M, new cv.Size(w, h));
      var out = document.createElement('canvas');
      out.width = w; out.height = h;
      cv.imshow(out, dst);
      src.delete(); dst.delete(); srcTri.delete(); dstTri.delete(); M.delete();
      return out;
    });
  }

  /* Crop controller: one session at a time, wired once. Corners live in
     display coords (the canvas is sized so CSS px == canvas px); the
     warp converts them to source coords. */
  var cropState = null, cropWired = false;
  function cropFit(srcW, srcH) {
    var stageW = el('cropStage').clientWidth || 320;
    var maxH = window.innerHeight * 0.62;
    var scale = Math.min(1, stageW / srcW, maxH / srcH);
    return { w: Math.max(1, Math.round(srcW * scale)), h: Math.max(1, Math.round(srcH * scale)) };
  }
  function cropDrawEdit() {
    var st = cropState; if (!st) return;
    var canvas = el('cropCanvas'), ctx = canvas.getContext('2d');
    ctx.drawImage(st.off, 0, 0);
    ctx.beginPath();
    st.corners.forEach(function (c, i) { if (i === 0) ctx.moveTo(c.x, c.y); else ctx.lineTo(c.x, c.y); });
    ctx.closePath();
    ctx.fillStyle = 'rgba(57,73,171,0.15)'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  }
  function cropPlaceHandles() {
    cropState.corners.forEach(function (c, i) {
      var h = el('cropHandle' + i);
      h.style.left = c.x + 'px'; h.style.top = c.y + 'px';
    });
  }
  /* Drag magnifier: a loupe above the finger showing the full-resolution
     photo around the held dot at 4x with smoothing off (discrete pixels)
     and a crosshair exactly on the point. Shown only while a dot is held;
     hidden the moment the drag ends or the mode changes. */
  var MAG_SIZE = 132, MAG_ZOOM = 4;
  function cropShowMag(fingerX, fingerY) {
    var st = cropState; if (!st || st.mode !== 'edit' || st.drag === null || st.drag === undefined) return;
    var canvas = el('cropCanvas');
    var fx = st.src.width / canvas.width, fy = st.src.height / canvas.height;
    var pt = st.corners[st.drag];
    var sx = pt.x * fx, sy = pt.y * fy;
    var half = MAG_SIZE / MAG_ZOOM / 2;
    half = Math.min(half, st.src.width / 2, st.src.height / 2);
    var ox = Math.max(0, Math.min(st.src.width - half * 2, sx - half));
    var oy = Math.max(0, Math.min(st.src.height - half * 2, sy - half));
    var m = el('cropMagCanvas').getContext('2d');
    m.imageSmoothingEnabled = false;
    m.drawImage(st.src, ox, oy, half * 2, half * 2, 0, 0, MAG_SIZE, MAG_SIZE);
    var cx = (sx - ox) * MAG_ZOOM, cy = (sy - oy) * MAG_ZOOM;
    m.strokeStyle = '#E53935'; m.lineWidth = 2;
    m.beginPath();
    m.moveTo(cx, 0); m.lineTo(cx, MAG_SIZE);
    m.moveTo(0, cy); m.lineTo(MAG_SIZE, cy);
    m.stroke();
    var mag = el('cropMag');
    var stage = el('cropStage');
    mag.style.left = Math.max(0, Math.min(stage.clientWidth - MAG_SIZE, fingerX - MAG_SIZE / 2)) + 'px';
    var top;
    if (fingerY - MAG_SIZE - 16 >= 0) top = fingerY - MAG_SIZE - 16;
    else top = Math.min(stage.clientHeight - MAG_SIZE, fingerY + 24);
    mag.style.top = Math.max(0, top) + 'px';
    mag.style.display = 'block';
  }
  function cropHideMag() { el('cropMag').style.display = 'none'; }
  function cropSetMode(mode) {
    var st = cropState; if (!st) return;
    st.mode = mode;
    el('cropBtnsEdit').style.display = mode === 'edit' ? 'flex' : 'none';
    el('cropBtnsPreview').style.display = mode === 'preview' ? 'flex' : 'none';
    for (var i = 0; i < 4; i++) el('cropHandle' + i).style.display = mode === 'edit' ? 'block' : 'none';
    el('cropTitle').textContent = mode === 'edit' ? tr('Place the corners on the sheet', 'main') : tr('Straightened preview', 'main');
    el('cropHint').textContent = mode === 'edit'
      ? tr('Drag the four dots onto the corners of the sheet, then Straighten. Hold a dot to see it magnified.', 'main')
      : tr('Scan this straightened page, or go back and adjust the corners.', 'main');
    if (mode !== 'edit') cropHideMag();
    ['cropStraighten', 'cropSkipEdit', 'cropScanThis', 'cropAdjust', 'cropSkipPreview'].forEach(function (id) {
      el(id).disabled = false;
    });
  }
  function cropFinish(canvas) {
    var resolve = cropState ? cropState.resolve : null;
    cropState = null;
    el('cropOverlay').classList.remove('open');
    if (resolve) resolve(canvas);
  }
  function cropStraighten() {
    var st = cropState; if (!st) return;
    el('cropTitle').textContent = tr('Straightening…', 'main');
    /* Only Straighten is disabled: Skip stays live the whole wait, so a
       stuck load can never trap alex on this screen again — skipping
       finishes with the original photo, and the pending load resolving
       later is ignored (cropState is null by then) or warms the next run. */
    el('cropStraighten').disabled = true;
    var canvas = el('cropCanvas');
    var fx = st.src.width / canvas.width, fy = st.src.height / canvas.height;
    var srcCorners = st.corners.map(function (c) { return { x: c.x * fx, y: c.y * fy }; });
    warpQuad(st.src, srcCorners).then(function (warped) {
      if (!cropState) return; // user skipped while warping; that finish wins
      st.warped = warped;
      var fit = cropFit(warped.width, warped.height);
      canvas.width = fit.w; canvas.height = fit.h;
      canvas.style.width = fit.w + 'px'; canvas.style.height = fit.h + 'px';
      canvas.getContext('2d').drawImage(warped, 0, 0, fit.w, fit.h);
      cropSetMode('preview');
    }).catch(function () {
      if (!cropState) return;
      toast(tr('Straightener could not load — scanning the original instead', 'main'));
      cropFinish(st.src);
    });
  }
  function wireCrop() {
    for (var i = 0; i < 4; i++) (function (idx) {
      var h = el('cropHandle' + idx);
      h.addEventListener('pointerdown', function (e) {
        if (!cropState || cropState.mode !== 'edit') return;
        e.preventDefault();
        try { h.setPointerCapture(e.pointerId); } catch (err) {}
        cropState.drag = idx;
        cropShowMag(cropState.corners[idx].x, cropState.corners[idx].y);
      });
      h.addEventListener('pointermove', function (e) {
        var st = cropState;
        if (!st || st.drag !== idx) return;
        var rect = el('cropCanvas').getBoundingClientRect();
        var x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        var y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        st.corners[idx] = { x: x, y: y };
        cropPlaceHandles(); cropDrawEdit(); cropShowMag(x, y);
      });
      function endDrag() { if (cropState) cropState.drag = null; cropHideMag(); }
      h.addEventListener('pointerup', endDrag);
      h.addEventListener('pointercancel', endDrag);
    })(i);
    el('cropStraighten').addEventListener('click', cropStraighten);
    el('cropScanThis').addEventListener('click', function () {
      if (cropState && cropState.warped) cropFinish(cropState.warped);
    });
    el('cropAdjust').addEventListener('click', function () {
      if (!cropState) return;
      var canvas = el('cropCanvas');
      canvas.width = cropState.off.width; canvas.height = cropState.off.height;
      canvas.style.width = cropState.off.width + 'px'; canvas.style.height = cropState.off.height + 'px';
      cropPlaceHandles(); cropDrawEdit(); cropSetMode('edit');
    });
    el('cropSkipEdit').addEventListener('click', function () { if (cropState) cropFinish(cropState.src); });
    el('cropSkipPreview').addEventListener('click', function () { if (cropState) cropFinish(cropState.src); });
  }

  /* Show the crop screen for one photo; resolves to the canvas to scan:
     the warped image, or the original when skipped / straightening fails.
     The photo itself is never stored — only canvases in memory. */
  function cropStep(srcCanvas) {
    if (cropState) return Promise.resolve(srcCanvas);
    return new Promise(function (resolve) {
      if (!cropWired) { wireCrop(); cropWired = true; }
      hideScan();
      el('cropOverlay').classList.add('open');
      armBackGuard();
      // Open first: the stage measures 0 while the overlay is hidden.
      var canvas = el('cropCanvas');
      var fit = cropFit(srcCanvas.width, srcCanvas.height);
      canvas.width = fit.w; canvas.height = fit.h;
      canvas.style.width = fit.w + 'px'; canvas.style.height = fit.h + 'px';
      var off = document.createElement('canvas');
      off.width = fit.w; off.height = fit.h;
      off.getContext('2d').drawImage(srcCanvas, 0, 0, fit.w, fit.h);
      var iw = fit.w * 0.08, ih = fit.h * 0.08;
      cropState = {
        resolve: resolve, src: srcCanvas, off: off, mode: 'edit', warped: null, drag: null,
        corners: [{ x: iw, y: ih }, { x: fit.w - iw, y: ih },
                  { x: fit.w - iw, y: fit.h - ih }, { x: iw, y: fit.h - ih }]
      };
      cropPlaceHandles(); cropDrawEdit(); cropSetMode('edit');
    });
  }

  function onScanTap() {
    // The camera button offers both readers: the printed sheet (text,
    // beta) or a project QR code.
    showModal({
      title: tr('Scan', 'main'),
      message: tr('Read the printed sheet, or scan a project QR code.', 'main'),
      buttons: [
        { label: tr('Scan text (beta)', 'main'), primary: true, onClick: function () { startTextScanner(); } },
        { label: tr('QR code', 'main'), onClick: function () { startQrScanner(); } },
        { label: tr('Cancel', 'main') }
      ]
    });
  }

  /* ------------------------------------------------------------- QR scanner
   * The entry screen's camera button scans project QR codes. Live camera,
   * full-frame scanning (the corner guides are just a friendly target — a
   * code anywhere in frame scans), auto-capture on detect. A photo upload
   * stays as a fallback for when the camera can't be used. */
  var qrStream = null, qrRaf = null, qrCanvas = null, qrScanning = false;
  var qrPermTimer = null, qrLookTimer = null;
  function clearQrTimers() {
    if (qrPermTimer != null) { clearTimeout(qrPermTimer); qrPermTimer = null; }
    if (qrLookTimer != null) { clearTimeout(qrLookTimer); qrLookTimer = null; }
  }
  function qrOverlayOpen() { return el('qrOverlay').classList.contains('open'); }
  function qrStatus(text) { el('qrStatus').textContent = text; }
  function stopQrScanner() {
    qrScanning = false;
    clearQrTimers();
    if (qrRaf != null) {
      if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(qrRaf);
      else clearTimeout(qrRaf);
      qrRaf = null;
    }
    if (qrStream) {
      qrStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      qrStream = null;
    }
    var v = el('qrVideo');
    if (v) {
      if (typeof v.pause === 'function') { try { v.pause(); } catch (e) {} }
      v.srcObject = null;
    }
    el('qrOverlay').classList.remove('open');
  }
  /** Read a QR code from a canvas 2d context. Returns the text or null. */
  function decodeQrImageData(ctx, w, h) {
    if (typeof jsQR === 'undefined') return null;
    try {
      var img = ctx.getImageData(0, 0, w, h);
      var res = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
      return res ? res.data : null;
    } catch (e) { return null; }
  }
  function qrTick() {
    if (!qrScanning) return;
    var v = el('qrVideo');
    if (v && v.readyState >= 2 && v.videoWidth > 0) {
      if (!qrCanvas) qrCanvas = document.createElement('canvas');
      var scale = Math.min(1, 640 / v.videoWidth);
      qrCanvas.width = Math.round(v.videoWidth * scale);
      qrCanvas.height = Math.round(v.videoHeight * scale);
      var ctx = qrCanvas.getContext('2d');
      ctx.drawImage(v, 0, 0, qrCanvas.width, qrCanvas.height);
      var data = decodeQrImageData(ctx, qrCanvas.width, qrCanvas.height);
      if (data) {
        stopQrScanner();
        handleScannedText(data);
        return;
      }
    }
    qrRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 200); })(qrTick);
  }
  function startQrScanner() {
    qrStatus(tr('Starting camera…', 'main'));
    el('qrOverlay').classList.add('open');
    armBackGuard();
    ensureJsQr().then(function (ok) {
      if (!qrOverlayOpen()) return; // cancelled while the reader loaded
      if (!ok) {
        qrStatus(tr('Couldn’t load the QR reader — reload the app and try again, or use a photo instead.', 'main'));
        return;
      }
      var nav = (typeof navigator !== 'undefined') ? navigator : null;
      if (!nav || !nav.mediaDevices || !nav.mediaDevices.getUserMedia) {
        qrStatus(tr('This device has no camera to use here — use a photo instead.', 'main'));
        return;
      }
      // The browser asks for camera permission here. The prompt can sit
      // unanswered, so say so plainly — and nudge if it still hasn't
      // answered after a while, instead of silently hanging.
      qrStatus(tr('Waiting for camera permission — allow the camera when asked.', 'main'));
      qrPermTimer = setTimeout(function () {
        if (qrOverlayOpen() && !qrStream) {
          qrStatus(tr('Still waiting for camera permission — if you don’t see a prompt, tap Cancel and try again.', 'main'));
        }
      }, 15000);
      nav.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        .then(function (stream) {
          clearQrTimers();
          if (!qrOverlayOpen()) {
            stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
            return;
          }
          qrStream = stream;
          var v = el('qrVideo');
          v.srcObject = stream;
          if (typeof v.play === 'function') {
            var pr = v.play();
            if (pr && pr.catch) pr.catch(function () {});
          }
          qrStatus(tr('Point the camera at the project QR code', 'main'));
          qrScanning = true;
          qrLookTimer = setTimeout(function () {
            if (qrScanning && qrOverlayOpen()) {
              qrStatus(tr('Still looking — try moving closer, or hold the phone steady.', 'main'));
            }
          }, 20000);
          qrRaf = (window.requestAnimationFrame || function (fn) { return setTimeout(fn, 200); })(qrTick);
        })
        .catch(function (err) {
          clearQrTimers();
          if (!qrOverlayOpen()) return;
          var name = err && err.name;
          if (name === 'NotAllowedError' || name === 'SecurityError') {
            qrStatus(tr('Camera access is blocked — allow the camera for this site, or use a photo instead.', 'main'));
          } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
            qrStatus(tr('No camera was found on this device — use a photo instead.', 'main'));
          } else {
            qrStatus(tr('The camera couldn’t start — use a photo instead.', 'main'));
          }
        });
    });
  }
  function onQrPhotoChange(ev) {
    var files = (ev.target && ev.target.files) || [];
    if (!files.length) return;
    var file = files[0];
    ev.target.value = '';
    qrStatus(tr('Reading the photo…', 'main'));
    ensureJsQr().then(function (ok) {
      if (!qrOverlayOpen()) return;
      if (!ok) {
        qrStatus(tr('Couldn’t load the QR reader — reload the app and try again.', 'main'));
        return;
      }
      readQrPhoto(file);
    });
  }
  function readQrPhoto(file) {
    if (typeof FileReader === 'undefined' || typeof Image === 'undefined') {
      qrStatus(tr('Photos can’t be read on this device — use the camera instead.', 'main'));
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          if (!qrCanvas) qrCanvas = document.createElement('canvas');
          var scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
          qrCanvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          qrCanvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          var ctx = qrCanvas.getContext('2d');
          ctx.drawImage(img, 0, 0, qrCanvas.width, qrCanvas.height);
          var data = decodeQrImageData(ctx, qrCanvas.width, qrCanvas.height);
          stopQrScanner();
          if (data) handleScannedText(data);
          else showQrNoCode();
        } catch (e) {
          stopQrScanner();
          showQrNoCode();
        }
      };
      img.onerror = function () { stopQrScanner(); showQrNoCode(); };
      img.src = reader.result;
    };
    reader.onerror = function () { stopQrScanner(); showQrNoCode(); };
    reader.readAsDataURL(file);
  }
  function showQrNoCode() {
    showModal({
      title: tr('No QR code found', 'main'),
      message: tr('There’s no readable project QR code in that photo. Try a clearer photo, or point the camera at the code.', 'main'),
      buttons: [
        { label: tr('Try again', 'main'), primary: true, onClick: function () { startQrScanner(); } },
        { label: tr('Cancel', 'main') }
      ]
    });
  }
  /** A QR code was read (camera or photo): validate it and offer the next step. */
  function handleScannedText(text) {
    var res = M.decodeProjectCode(text);
    if (res.error) {
      showModal({
        title: tr('Invalid project', 'main'),
        message: tr('This QR code isn’t a JeansMixing project. Error code: {code} — send that code to Nova and she’ll take a look.', 'main', { code: res.error }),
        buttons: [
          { label: tr('Try again', 'main'), primary: true, onClick: function () { startQrScanner(); } },
          { label: tr('Cancel', 'main') }
        ]
      });
      return;
    }
    var total = res.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    var shown = res.entries.slice(0, 8).map(function (e) { return sizeLabel(e); });
    if (res.entries.length > 8) shown.push(tr('and {n} more', 'main', { n: res.entries.length - 8 }));
    showModal({
      title: tr('Project scanned!', 'main'),
      message: tr(res.entries.length === 1 && total === 1 ? '{n} size, {total} pair: {sizes}.' : '{n} sizes, {total} pairs: {sizes}.', 'main', { n: res.entries.length, total: total, sizes: shown.join(', ') }),
      buttons: [
        { label: tr('Create project', 'main'), primary: true, onClick: function () { createScannedProject(res.entries); } },
        { label: tr('Retry', 'main'), onClick: function () { startQrScanner(); } }
      ]
    });
  }
  /** A scanned project starts fresh and unlocked, at the review screen so
      the sizes can be checked before locking. */
  function createScannedProject(entries) {
    var name = M.Store.uniqueName(projects, localizedDateName(new Date(), 'main'));
    var p = M.Store.blankProject(name);
    p.mode = 'regular';
    p.pairsPerBox = settings.pairsPerBox;
    p.flippingEnabled = settings.flippingEnabled;
    p.bundles = cloneBundles(settings.bundles);
    p.entries = entries.map(function (e) {
      return e.anySize
        ? { waist: 'Any Size', length: '', qty: e.qty, anySize: true }
        : { waist: e.waist, length: e.length, qty: e.qty };
    });
    projects.push(p);
    ui.activeId = p.id;
    persist();
    showListReview(false);
  }

  /* ------------------------------------------------------- text scanner (beta)
   * The entry screen's camera button also offers "Scan text (beta)": the
   * printed sheet is read with PaddleOCR (tiny model, on-device) and a
   * per-size lookup — find each known size token, read the number right
   * after it. The reader is vendored with the app (js/paddleocr/, plus
   * the onnxruntime wasm in js/ort/) and loaded from local files, just
   * like the QR reader — no CDN fetch at scan time. Two pages, as
   * usual: page 1, then page 2, then Create project.
   *
   * v2.5.1: no live preview anymore — the in-app preview made the text
   * too small to read and the camera wouldn't focus. "Scan text" opens
   * the phone's own camera app instead (a file input with
   * capture="environment"); the photo comes back and goes straight to
   * the reader, the same as Scan from photo. The QR scanner keeps its
   * live preview — that one works fine.
   * v2.5.2: the camera waits for Take photo — opening the scanner no
   * longer jumps straight into the camera app, so Scan from photo is
   * reachable without dismissing the camera first. And a read that
   * finds almost nothing, or more bad rows than good ones, says so in
   * the summary ("this looks blurry — tap Retry for a clearer shot"):
   * alex's first live attempt found 1 row because the photo was out
   * of focus, and the app had silently accepted it.
   * v2.6.0: back works now. The app never touched the History API, so
   * the system back gesture closed it from anywhere; one re-armed
   * guard entry makes back unwind one layer instead (popup, scanner
   * overlay, view) and only at the home screen does the next back
   * press exit. Tapping the dim area outside a popup closes it too.
   * The on-screen Back buttons all call the same goBackView the
   * gesture uses, so there is one source of truth.
   * v2.7.0: the text reader can run on WebGPU (the phone's graphics
   * chip) or WebAssembly (one CPU core), picked in a new Advanced
   * settings screen under Settings — which is also where the
   * experimental-features toggle moved. WebGPU is the default; if a
   * phone has no WebGPU adapter the create fails fast and the app
   * falls back to WebAssembly on its own. (Includes v2.6.0: this
   * branch is built on it, so pushing v2.7.0 ships the back work
   * too.)
   * v2.7.1: a flagged scan row always shows what the engine read
   * ("Scanned as: …") — it used to hide behind experimental mode.
   * v2.8.0: "Scan from photo" takes both pages at once (page 2
   * auto-reads when page 1 looks good; a blurry page 1 stops for a
   * Retry first); a live pace stopwatch at the bottom of the placing
   * screen ("(1:35:10) Started at 10:31am, estimated completion
   * time is 1:50pm", ticking every second, first pair starts the
   * clock); Reset placing moved into the placing Menu (same "are you
   * sure" popup); a Keep screen awake toggle in Advanced settings
   * (Wake Lock API, placing screen only, off by default).
   * v2.9.0: experimental single-size review after a text scan — one
   * size at a time, the row cropped straight out of the sheet photo
   * above the usual editor, arrows to step through, "Show as list"
   * until the last size where it becomes "Create project", plus Add
   * size (arranges itself by size) and the "750 pairs — 30 boxes"
   * total, red when it isn't divisible. */
  var PADDLE_READ_SRC = 'js/paddleocr/paddleocr.min.js?v=web-v' + APP_VERSION;
  var textPages = []; // per-page OCR item lists, in page order
  var textQueuedFile = null; // second page picked with the first (gallery multi-pick)
  /* The photos themselves, one per page, kept only in memory for the
     single-size review's crop previews — never stored or uploaded, and
     dropped when the review ends or a new scan starts. */
  var textPagePhotos = []; // File/Blob per page, parallel to textPages
  var textPageImages = {}; // page index -> loaded Image (crop source)
  var textPageImageUrls = {}; // page index -> object URL, to revoke on clear
  var textReading = false;
  var paddleOcrPromise = null;

  function textOverlayOpen() { return el('textOverlay').classList.contains('open'); }
  function textStatus(text) { el('textStatus').textContent = text; }
  function textPageNo() { return textPages.length + 1; }

  function setTextButtonsDisabled(disabled) {
    ['textTakePhoto', 'textUsePhoto', 'textCancel'].forEach(function (id) {
      el(id).disabled = disabled;
    });
  }

  function ensurePaddle() {
    if (typeof PaddleOCRBundle !== 'undefined' && PaddleOCRBundle.PaddleOCR) {
      return Promise.resolve(true);
    }
    return loadScript(PADDLE_READ_SRC).then(function (ok) {
      return ok && typeof PaddleOCRBundle !== 'undefined' && PaddleOCRBundle.PaddleOCR;
    });
  }

  /* The app's own directory URL, so the reader's files resolve the same
     way from any thread (the reader runs in a worker). Falls back to
     relative paths when there is no location (node tests). */
  function appBaseUrl() {
    try {
      var href = (window.location && window.location.href) || '';
      return href.replace(/[^/]*$/, '');
    } catch (e) { return ''; }
  }

  /** Which engine the loaded reader actually runs on ('webgpu' |
      'wasm' | null) — the Advanced screen shows it, so the experiment
      is legible: if WebGPU wasn't available, it says so. */
  var paddleBackendUsed = null;
  /** Create the reader with one backend. WebGPU needs no extra files —
      its backend lives inside the vendored JSEP wasm already. */
  function createPaddleOcr(backend) {
    var base = appBaseUrl();
    var v = '?v=web-v' + APP_VERSION;
    return PaddleOCRBundle.PaddleOCR.create({
      lang: 'en',
      textDetectionModelName: 'PP-OCRv6_tiny_det',
      textDetectionModelAsset: { url: base + 'js/paddleocr/tiny_det.tar' + v },
      textRecognitionModelName: 'PP-OCRv6_tiny_rec',
      textRecognitionModelAsset: { url: base + 'js/paddleocr/tiny_rec.tar' + v },
      ortOptions: { backend: backend, wasmPaths: base + 'js/ort/', numThreads: 1, simd: true }
    });
  }
  /** The OCR engine, created once and reused. The models and the wasm
      runtime are local files; the first creation downloads the wasm
      (about 30MB, once — the service worker caches it after). WebGPU
      is tried first when chosen; if the phone has no WebGPU adapter
      the create fails fast and clean, and WebAssembly takes over
      instead of failing the scan. */
  function ensurePaddleOcr() {
    if (paddleOcrPromise) return paddleOcrPromise;
    paddleOcrPromise = ensurePaddle().then(function (ok) {
      if (!ok) throw new Error('paddle load failed');
      var want = settings.scanEngine === 'wasm' ? 'wasm' : 'webgpu';
      var used = want;
      return createPaddleOcr(want).catch(function (e) {
        if (want !== 'webgpu') throw e;
        used = 'wasm';
        return createPaddleOcr('wasm');
      }).then(function (ocr) {
        paddleBackendUsed = used;
        if (want === 'webgpu' && used === 'wasm') {
          // The scanner says so out loud when it falls back, so the
          // phone's engine is never a silent surprise.
          toast(tr('WebGPU isn\u2019t available on this phone \u2014 using WebAssembly instead.', 'main'));
        }
        return ocr;
      });
    }).catch(function (e) { paddleOcrPromise = null; throw e; });
    return paddleOcrPromise;
  }

  function stopTextScanner() {
    el('textOverlay').classList.remove('open');
  }

  /** Cancel the whole text scan (drops any pages already read, any
      queued second page, and the kept photos). */
  function cancelTextScan() {
    textPages = [];
    textQueuedFile = null;
    clearTextPhotos();
    stopTextScanner();
  }

  function startTextScanner() {
    /* A fresh scan (no pages read yet) drops any photos kept from an
       earlier session — "Scan next page" keeps them, it has pages. */
    if (textPages.length === 0) clearTextPhotos();
    textStatus(tr('Tap Take photo to photograph page {n}, or Scan from photo to pick one.', 'main', { n: textPageNo() }));
    el('textOverlay').classList.add('open');
    setTextButtonsDisabled(false);
    armBackGuard();
    /* The camera waits for Take photo (v2.5.2) — opening the scanner
       used to jump straight into the camera app, so reaching Scan from
       photo meant dismissing the camera first. Take photo's tap is the
       gesture the file picker needs. The reader warms up in the
       background while he decides, so a slow load only delays the
       result, never the camera. */
    ensurePaddle().catch(function () {});
  }

  /** The native camera app, via a file input with capture: the phone's
      own camera focuses properly, unlike the in-app preview. On a
      desktop the capture hint is ignored and it opens the file
      picker instead, which is the same as Scan from photo. */
  function openTextCamera() {
    var inp = el('textCameraInput');
    if (inp && inp.click) { inp.value = ''; inp.click(); }
  }

  function onTextPhotoChange(ev) {
    var files = (ev.target && ev.target.files) || [];
    if (!files.length || textReading) return;
    /* Snapshot the picked files FIRST: ev.target.files is a live
       FileList, so clearing the input below empties it — reading
       files[0] after the clear hands readTextPhoto undefined and
       no photo ever reads. (Caught by the v2.8.0 E2E: the node tests
       fake files as plain arrays, so they never saw it.) */
    var picked = Array.prototype.slice.call(files, 0, 2);
    ev.target.value = '';
    /* Gallery multi-pick: two pages at once — read the first now and
       queue the second for the auto-advance after page 1. A single
       file leaves the queue alone, so a camera retry of page 1 never
       wipes a queued page 2. */
    if (picked.length >= 2) textQueuedFile = picked[1];
    readTextPhoto(picked[0]);
  }

  /** A photo from the camera app or the gallery goes to the reader —
      shrunk first when it's big. A 3000x4000 phone photo breaks the
      reader two ways: the engine sometimes can't even decode it on
      the phone (E-READ in the benchmark log), and the lookup's pixel
      constants (band +/-10px, reach 300px) are tuned for ~1500px-wide
      photos, so at double size the rows fall outside them (Black 525
      at 3000x4000: 13/17 sizes; the same items with coords halved:
      17/17). At 2048 on the long side it reads cleanly, and reads
      run ~2x faster too. The shrunk photo is also what gets kept
      for the crop previews, so the crop boxes (drawn in the
      reader's coordinate space) still line up. Small photos pass
      through untouched, and any failure here hands back the
      original so a scan never dies on the shrink step. */
  function readTextPhoto(file) {
    if (!file) return;
    downscalePhotoBlob(file).then(function (d) {
      /* Keep the photo for the crop previews: textPages.length is the
         0-based index of the page being read (a Retry pops textPages
         first, so it overwrites the same slot). */
      textPagePhotos[textPages.length] = d.blob;
      runTextReadBlob(d.blob);
    });
  }
  var PHOTO_MAX_SIDE = 2048;
  function downscalePhotoBlob(blob) {
    /* Resolves { blob, downscaled, fromW, fromH, toW, toH } — blob is
       the photo at most PHOTO_MAX_SIDE on its long side, or the
       original when it's already small enough or the shrink fails. */
    return new Promise(function (resolve) {
      var orig = { blob: blob, downscaled: false, fromW: 0, fromH: 0, toW: 0, toH: 0 };
      var url;
      try { url = URL.createObjectURL(blob); } catch (e) { resolve(orig); return; }
      var img = new Image();
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return; settled = true;
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(orig);
      }, 5000);
      img.onload = function () {
        if (settled) return; settled = true; clearTimeout(timer);
        try { URL.revokeObjectURL(url); } catch (e) {}
        var w = img.naturalWidth || img.width || 0, h = img.naturalHeight || img.height || 0;
        if (!w || !h || Math.max(w, h) <= PHOTO_MAX_SIDE) { resolve(orig); return; }
        var scale = PHOTO_MAX_SIDE / Math.max(w, h);
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        try {
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var ctx = c.getContext('2d');
          if (!ctx || !c.toBlob) { resolve(orig); return; }
          ctx.drawImage(img, 0, 0, cw, ch);
          c.toBlob(function (b) {
            if (b) resolve({ blob: b, downscaled: true, fromW: w, fromH: h, toW: cw, toH: ch });
            else resolve(orig);
          }, 'image/jpeg', 0.92);
        } catch (e) { resolve(orig); }
      };
      img.onerror = function () {
        if (settled) return; settled = true; clearTimeout(timer);
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(orig);
      };
      try { img.src = url; } catch (e) {
        if (settled) return; settled = true; clearTimeout(timer);
        try { URL.revokeObjectURL(url); } catch (e2) {}
        resolve(orig);
      }
    });
  }
  /** Drop the kept photos (and their object URLs) — a new scan, a
      cancelled scan, or the end of the review. */
  function clearTextPhotos() {
    Object.keys(textPageImageUrls).forEach(function (k) {
      try { URL.revokeObjectURL(textPageImageUrls[k]); } catch (e) {}
    });
    textPagePhotos = [];
    textPageImages = {};
    textPageImageUrls = {};
  }
  /** The loaded Image for a page's photo, for crop drawing — cached,
      so flipping between sizes is instant. Calls back with the Image,
      or null when the photo is gone. */
  function getTextPageImage(page, cb) {
    if (textPageImages[page]) { cb(textPageImages[page]); return; }
    var file = textPagePhotos[page];
    if (!file) { cb(null); return; }
    var img = new Image();
    var url = URL.createObjectURL(file);
    textPageImageUrls[page] = url;
    img.onload = function () { textPageImages[page] = img; cb(img); };
    img.onerror = function () { try { URL.revokeObjectURL(url); } catch (e) {} cb(null); };
    img.src = url;
  }

  /** The shared read: a photo Blob goes to the engine, and the items
      come back for the page result. The engine runs in its own worker,
      so the page stays responsive while it reads — a page takes a few
      seconds. */
  function runTextReadBlob(blob) {
    if (textReading) return;
    textReading = true;
    textStatus(tr('Reading page {n}… this takes a few seconds.', 'main', { n: textPageNo() }));
    setTextButtonsDisabled(true);
    /* The page-2 wait popup (when it's the live surface) shows the
       same reading state the overlay would. */
    setTextWaitReading(textPageNo());
    ensurePaddleOcr().then(function (ocr) {
      return ocr.predict(blob);
    }).then(function (res) {
      var items = (res && res[0] && res[0].items) || [];
      /* WebGPU ran but saw nothing at all — on some phones its
         detection comes back blind for a whole photo while
         WebAssembly reads the same photo fine (alex's S24: WebGPU 0
         items 5/5 on the Reg 750 page 1, WASM 19 sizes on the same
         file). Read the same photo once on WebAssembly before
         calling it blurry. Only when WebGPU was the engine and the
         user chose it — a chosen WASM returning nothing means the
         photo really has no text. */
      if (items.length === 0 && paddleBackendUsed === 'webgpu' && settings.scanEngine !== 'wasm') {
        textStatus(tr('WebGPU saw nothing — reading again on WebAssembly…', 'main'));
        if (textWaitOpen) showTextWait(textPageNo(), tr('WebGPU saw nothing — reading again on WebAssembly…', 'main'));
        return createPaddleOcr('wasm').then(function (wasmOcr) {
          return wasmOcr.predict(blob);
        }).then(function (res2) {
          var items2 = (res2 && res2[0] && res2[0].items) || [];
          textRetryNote = items2.length > 0 ? 'wasm' : 'both-0';
          return items2;
        }).catch(function () { return items; });
      }
      return items;
    }).then(function (items) {
      textReading = false;
      stopTextScanner();
      handleTextPage(items);
    }).catch(function (e) {
      textReading = false;
      textRetryNote = '';
      setTextButtonsDisabled(false);
      if (textPages.length >= 1) {
        /* The read was for page 2 (page 1 is already in): the page-1
           popup is gone and the overlay may be closed too, so a
           status line would be invisible — say it in a popup with a
           Retry instead of going silent. */
        showTextPageError(textPageNo(), e);
      } else if (e && e.message === 'paddle load failed') {
        textStatus(tr('Couldn’t load the text reader — reload the app and try again.', 'main'));
      } else {
        textStatus(tr('Couldn’t read that photo — try a clearer shot.', 'main'));
      }
    });
  }

  /** A read that found almost nothing, or more bad rows than good ones,
      almost certainly came from a blurry or out of focus photo — say so
      in the summary, as a hint to retake, never a block. (Proven: a
      blurred Jeds page reads 2 sizes with 15 rows needing attention,
      while good pages read 19/4 and 19/13 with at most 9 flagged.) */
  function looksBlurry(found, flagged) {
    return found === 0 || flagged > found;
  }
  function blurHint() {
    return ' ' + tr('This looks blurry — tap Retry for a clearer shot, holding steady and tapping the sheet to focus.', 'main');
  }
  /** Tilt correction for the text reader (Settings > Advanced settings >
      Modules > PaddleOCR): fit each page's row slope and aim the
      quantity search along the tilted row. On by default. */
  function tiltCorrectionOn() {
    return !!(settings.modules && settings.modules.paddleocr &&
      settings.modules.paddleocr.tiltCorrection !== false);
  }
  /** Sizes seen but quantities missing means the rows are sloped, not
      blurry: the reader still finds the size text on a tilted photo,
      it just can't pair the numbers. Ten or more such rows separates
      a tilted page (dozens of sizes seen, none read) from a blurry
      one (the reader barely sees any size text at all). */
  function looksTilted(found, sizesSeen) {
    return (sizesSeen - found) >= 10;
  }
  function tiltHint() {
    return ' ' + tr('The rows look tilted — hold the phone straight above the sheet and tap Retry for a clearer shot.', 'main');
  }

  /** The page-2 wait popup: after "Scan next page" the popup stays up
      saying "Scanning page 2…" instead of disappearing — through the
      photo pick and the read — then the result popup replaces it. A
      failed read replaces it with an error popup, never silence. */
  var textWaitOpen = false;
  var textRetryNote = ''; // 'wasm' | 'both-0' — set when a read retried on WASM, read by the next summary
  function textWaitCancelBtn() {
    return { label: tr('Cancel', 'main'), onClick: function () { textWaitOpen = false; textPages = []; textQueuedFile = null; clearTextPhotos(); } };
  }
  function textWaitTakePhotoBtn() {
    return { label: tr('Take photo', 'main'), primary: true, onClick: function () { openTextCamera(); } };
  }
  function showTextWait(pageNo, message, buttons) {
    textWaitOpen = true;
    showModal({
      title: tr('Scanning page {n}…', 'main', { n: pageNo }),
      message: message,
      onDismiss: function () { textWaitOpen = false; textPages = []; textQueuedFile = null; clearTextPhotos(); },
      buttons: buttons || [textWaitCancelBtn()]
    });
  }
  function setTextWaitReading(pageNo) {
    if (!textWaitOpen) return;
    showTextWait(pageNo, tr('Reading page {n}… this takes a few seconds.', 'main', { n: pageNo }));
  }
  /** The retry note for the summary after a read: what happened, in
      one line, then cleared so the next read starts fresh. */
  function textRetrySuffix() {
    var n = textRetryNote;
    textRetryNote = '';
    if (n === 'wasm') return ' ' + tr('WebGPU saw nothing on this photo, so it read again on WebAssembly.', 'main');
    if (n === 'both-0') return ' ' + tr('Both processors saw nothing on this photo.', 'main');
    return '';
  }
  /** A page-2 read failed: say so in a popup with a Retry (the same
      photo is still kept), instead of a status line nobody sees. */
  function showTextPageError(pageNo, e) {
    textWaitOpen = false;
    var detail = (e && e.message === 'paddle load failed')
      ? tr('The text reader couldn’t load — reload the app and try again.', 'main')
      : tr('The reader hit an error', 'main') + (e && e.message ? ' — ' + e.message : '') + '.';
    showModal({
      title: tr('Couldn’t read page {n}', 'main', { n: pageNo }),
      message: detail + ' ' + tr('Your first page is still saved — tap Retry to read this page again.', 'main'),
      onDismiss: function () { textPages = []; textQueuedFile = null; clearTextPhotos(); },
      buttons: [
        {
          label: tr('Retry', 'main'), primary: true,
          onClick: function () {
            var file = textPagePhotos[textPages.length];
            if (!file) { startTextScanner(); return; }
            showTextWait(pageNo, tr('Reading page {n}… this takes a few seconds.', 'main', { n: pageNo }));
            runTextReadBlob(file);
            return false;
          }
        },
        { label: tr('Cancel', 'main'), onClick: function () { textPages = []; textQueuedFile = null; clearTextPhotos(); } }
      ]
    });
  }

  /** One page came back from the engine: keep its items, then show what
      was read and offer the next step. Page 1 offers Retry / Scan next
      page; page 2 offers Retry / Create project. The page-1 summary
      counts only this page (sizes on the next page aren't "missing"
      yet); the page-2 summary is the merged result over both pages. */
  function handleTextPage(items) {
    /* The read landed — the wait popup (if it was up) is done; the
       summary popup below replaces it. */
    textWaitOpen = false;
    textPages.push(items);
    var pageNo = textPages.length;
    if (pageNo === 1) {
      var s = ScanParse.summarizePage(items, { tilt: tiltCorrectionOn() });
      var shown = s.sizes.slice(0, 8);
      if (s.found > 8) shown.push(tr('and {n} more', 'main', { n: s.found - 8 }));
      var summary = tr(s.found === 1 && s.total === 1 ? 'Page 1 read: {found} size, {total} pair' : 'Page 1 read: {found} sizes, {total} pairs', 'main', { found: s.found, total: s.total }) +
        (s.flagged ? ', ' + tr(s.flagged === 1 ? '1 row needs attention' : '{n} rows need attention', 'main', { n: s.flagged }) : '') +
        (shown.length ? ' — ' + shown.join(', ') + '.' : '.') +
        /* How much the engine actually saw, so a 0 tells us at once
           whether the engine saw nothing or the lookup lost the rows. */
        ' ' + tr(items.length === 1 ? 'Engine saw 1 text bit.' : 'Engine saw {n} text bits.', 'main', { n: items.length }) + textRetrySuffix();
      if (looksBlurry(s.found, s.flagged)) summary += looksTilted(s.found, s.sizesSeen || 0) ? tiltHint() : blurHint();
      /* A second page picked with the first reads itself when page 1
         looks good — no extra tap. A blurry page 1 stops here instead,
         so he can Retry it; "Scan next page" then uses the queued
         photo. Retry keeps the queue: the retried page 1 auto-advances
         with it too. */
      if (textQueuedFile && !looksBlurry(s.found, s.flagged)) {
        var next = textQueuedFile;
        textQueuedFile = null;
        /* The overlay is closed by now, so the second read would run
           with no surface at all — keep the wait popup up for it. */
        showTextWait(2, tr('Reading page {n}… this takes a few seconds.', 'main', { n: 2 }));
        readTextPhoto(next);
        return;
      }
      showModal({
        title: tr('Page 1 read', 'main'),
        message: summary,
        onDismiss: function () { textPages = []; textQueuedFile = null; clearTextPhotos(); },
        buttons: [
          {
            label: tr('Scan next page', 'main'), primary: true,
            onClick: function () {
              if (textQueuedFile) {
                var next = textQueuedFile;
                textQueuedFile = null;
                showTextWait(2, tr('Reading page {n}… this takes a few seconds.', 'main', { n: 2 }));
                readTextPhoto(next);
              } else {
                /* The popup stays up saying "Scanning page 2…" while
                   the camera opens and the photo reads — it used to
                   disappear here, and a failed page-2 read left
                   nothing at all. The camera opens on this same tap,
                   so it's one less tap; backing out of the camera
                   leaves the popup with a Take photo button. */
                showTextWait(2, tr('Tap Take photo to photograph page 2.', 'main'),
                  [textWaitTakePhotoBtn(), textWaitCancelBtn()]);
                openTextCamera();
              }
              return false;
            }
          },
          {
            label: tr('Retry', 'main'), onClick: function () { textPages.pop(); startTextScanner(); }
          },
          { label: tr('Cancel', 'main'), onClick: function () { textPages = []; textQueuedFile = null; clearTextPhotos(); } }
        ]
      });
      return;
    }
    var merged = ScanParse.lookupPages(textPages, { tilt: tiltCorrectionOn() });
    var rows = merged.rows;
    var ok = rows.filter(function (r) { return !r.flag; }).length;
    var bad = rows.length - ok;
    var total = rows.reduce(function (s, r) { return s + (r.qty || 0); }, 0);
    var shown2 = rows.filter(function (r) { return !r.flag; }).slice(0, 8).map(function (r) {
      return displaySizeLabel(r.waist, r.length);
    });
    if (ok > 8) shown2.push(tr('and {n} more', 'main', { n: ok - 8 }));
    var bits = textPages.reduce(function (n, pg) { return n + ((pg || []).length); }, 0);
    var bothMsg = tr(ok === 1 && total === 1 ? 'Both pages read: {found} size, {total} pair' : 'Both pages read: {found} sizes, {total} pairs', 'main', { found: ok, total: total }) +
      (bad ? ', ' + tr(bad === 1 ? '1 row needs attention' : '{n} rows need attention', 'main', { n: bad }) : '') +
      (shown2.length ? ' — ' + shown2.join(', ') + '.' : '.') +
      ' ' + tr(bits === 1 ? 'Engine saw 1 text bit.' : 'Engine saw {n} text bits.', 'main', { n: bits }) + textRetrySuffix();
    if (looksBlurry(ok, bad)) bothMsg += looksTilted(ok, merged.sizesSeen || 0) ? tiltHint() : blurHint();
    showModal({
      title: tr('Both pages read', 'main'),
      message: bothMsg,
      onDismiss: function () { textPages = []; clearTextPhotos(); },
      buttons: [
        {
          label: tr('Review sizes', 'main'), primary: true,
          onClick: function () { return createTextProject(); }
        },
        {
          label: tr('Retry', 'main'), onClick: function () { textPages.pop(); startTextScanner(); }
        },
        { label: tr('Cancel', 'main'), onClick: function () { textPages = []; clearTextPhotos(); } }
      ]
    });
  }

  /** A text-scanned project starts fresh and unlocked, at the review
      screen — the same as a QR-scanned one. If the total isn't
      divisible by the box size, the "Something's wrong" popup shows the
      second the review screen opens (and again on Confirm). */
  /* A text scan imports into the project he's already on (the one
     whose entry screen he scanned from) — it used to mint a brand-new
     project every time, leaving the empty one behind at 0 sizes and
     0 boxes. The single-size review is the default landing now, not
     an experimental one. */
  function createTextProject() {
    var merged = ScanParse.lookupPages(textPages, { tilt: tiltCorrectionOn() });
    textPages = [];
    var p = activeProject();
    if (!p || p.locked) return undefined;
    var warned = false;
    importScan(merged, {
      singleReview: true,
      /* The warning runs once the import actually lands (after the
         "Replace sizes?" tap, when there is one), over the review. */
      onImported: function (total, cap) {
        if (total % cap !== 0) {
          showDivisibilityWarning(total, cap);
          warned = true;
        }
      }
    });
    /* The warning replaces this modal's content, so the button wrapper
       must not auto-close it — return false only when it opened. */
    return warned ? false : undefined;
  }

  /** The "Something's wrong" popup, shared by Confirm and the text-scan
      arrival check. */
  function showDivisibilityWarning(total, cap) {
    showModal({
      title: tr("Something's wrong", 'main'),
      message: tr("The total is {total} pairs, which isn't divisible by {cap}. Check your quantities and try again.", 'main', { total: total, cap: cap }),
      buttons: [{ label: tr('OK', 'main'), primary: true }]
    });
  }

  function showScanChooser() {
    showModal({
      title: tr('Scan sizes', 'main'),
      message: tr('Take a photo of one page of the printed sheet, or choose photos. After each photo you place four corner dots on the sheet and see the straightened page before it is read. You can add more pages after each scan. Photos are read on this phone and discarded right after — nothing is saved or uploaded.', 'main'),
      buttons: [
        { label: tr('Take photo', 'main'), primary: true, onClick: function () { pickScanFile(true); } },
        { label: tr('Choose photo', 'main'), onClick: function () { pickScanFile(false); } },
        { label: tr('Cancel', 'main') }
      ]
    });
  }

  function pickScanFile(useCamera) {
    if (!scanInputs) {
      scanInputs = {};
      [true, false].forEach(function (cam) {
        var inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'image/*';
        if (cam) inp.setAttribute('capture', 'environment');
        else inp.multiple = true; // one upload may cover several pages at once
        inp.style.display = 'none';
        inp.addEventListener('change', function () {
          var files = [];
          for (var i = 0; i < (inp.files || []).length; i++) files.push(inp.files[i]);
          inp.value = '';
          if (files.length) handleScanFiles(files);
        });
        document.body.appendChild(inp);
        scanInputs[cam ? 'camera' : 'file'] = inp;
      });
    }
    scanInputs[useCamera ? 'camera' : 'file'].click();
  }

  /* Shrink the photo before OCR: faster, less memory, and plenty of
     resolution left for big printed digits. (Measured on alex's real
     sheet photos: upscaling and contrast lifts both read WORSE than
     the plain photo, so no pixel cleanup is done here.) */
  function downscaleImage(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var max = 2200, w = img.naturalWidth, h = img.naturalHeight;
        var scale = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * scale));
        cv.height = Math.max(1, Math.round(h * scale));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  function runScan(canvas, label) {
    showScan(tr('Loading text reader…', 'main'), 0);
    function recognize() { return scanWorker.recognize(canvas); }
    if (scanWorker) return recognize();
    return ensureScanLib().then(function () {
      return window.Tesseract.createWorker('eng', 1, {
        logger: function (m) {
          if (m.status === 'recognizing text') {
            showScan(label + ' ' + Math.round((m.progress || 0) * 100) + '%', Math.round((m.progress || 0) * 100));
          } else {
            showScan(tr('Loading text reader…', 'main'), 0);
          }
        }
      });
    }).then(function (w) {
      scanWorker = w;
      return recognize();
    });
  }

  /* Scan one or more photos in order (a camera capture is always one; an
     upload may select several pages at once). Pages accumulate in
     scanPages until alex reviews them, so a two-page sheet becomes one
     list. A failed photo keeps the pages already scanned. */
  function handleScanFiles(files) {
    if (!files.length) return;
    if (!window.ScanParse) {
      toast(tr('Scanner is not loaded \u2014 reload the app and try again', 'main'));
      return;
    }
    showScan(tr('Preparing photo…', 'main'), 0);
    var chain = Promise.resolve();
    files.forEach(function (file, idx) {
      chain = chain.then(function () {
        if (!file.type || file.type.indexOf('image/') !== 0) {
          throw new Error('not an image');
        }
        showScan(tr('Preparing photo…', 'main'), 0);
        return downscaleImage(file).then(function (canvas) {
          // Every photo, camera or upload, goes through the corner crop
          // first: alex places the four dots, sees the straightened page,
          // and only then does the reader run.
          return cropStep(canvas);
        }).then(function (canvas) {
          var label = files.length === 1 ? tr('Reading your sheet', 'main')
            : tr('Reading page {n} of {total}', 'main', { n: idx + 1, total: files.length });
          return runScan(canvas, label);
        }).then(function (result) {
          // The file, canvas and OCR result go out of scope here: discarded.
          // Pages store raw lines; the template runs once over ALL pages
          // combined, so core sizes are only flagged missing after every
          // page has been read.
          var data = result.data || {};
          if (data.words && data.words.length) {
            var words = data.words.map(function (w) {
              var b = w.bbox || {};
              return { text: w.text, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
            });
            scanPages.push(window.ScanParse.groupWords(words));
          } else {
            scanPages.push(String(data.text || '').split(/\n/));
          }
        });
      });
    });
    chain.then(function () {
      hideScan();
      showPageModal();
    }).catch(function () {
      hideScan();
      if (scanWorker) {
        try { scanWorker.terminate(); } catch (e) {}
        scanWorker = null;
      }
      showModal({
        title: tr('Scan failed', 'main'),
        message: tr('Could not read that photo. The first scan needs an internet connection (to download the text reader), and a clear, straight photo of the printed sheet works best.', 'main'),
        buttons: [{
          label: tr('OK', 'main'), primary: true, onClick: function () {
            if (scanPages.length) { showPageModal(); return false; }
          }
        }]
      });
    });
  }

  /* Between pages: running totals plus the choice to add another page,
     review what is scanned so far, or drop the whole session. */
  function showPageModal() {
    var allLines = [];
    scanPages.forEach(function (lines) { allLines = allLines.concat(lines); });
    var merged = window.ScanParse.parseTemplateLines(allLines);
    var rows = merged.rows || [];
    var ok = rows.filter(function (r) { return !r.flag; }).length;
    var bad = rows.length - ok;
    showModal({
      title: tr('Scanned so far', 'main'),
      message: tr(ok === 1 ? '{found} size found' : '{found} sizes found', 'main', { found: ok }) +
        (bad ? ', ' + tr(bad === 1 ? '1 row needs attention' : '{n} rows need attention', 'main', { n: bad }) : '') +
        '. ' + tr('You can scan another page or review the list.', 'main'),
      buttons: [
        // importScan returns true when it opened its own modal (which the
        // auto-close must not kill) and false when it navigated to review.
        { label: tr('Review sizes', 'main'), primary: true, onClick: function () { return importScan(merged) ? false : undefined; } },
        { label: tr('Scan another page', 'main'), onClick: function () { showScanChooser(); return false; } },
        { label: tr('Cancel scan', 'main'), onClick: function () { scanPages = []; } }
      ]
    });
  }

  /* Scanned rows land on the regular review screen, in grid order.
     Flagged rows become entries alex fixes or deletes; missing core
     sizes arrive with their size pre-filled, so only the quantity needs
     typing. Confirm refuses while any flagged row remains.
     Returns true when a modal was opened (the caller must not auto-close
     it) and false when it navigated straight to the review screen. */
  function importScan(parsed, opts) {
    opts = opts || {};
    var p = activeProject();
    if (!p || p.locked) return false;
    var rows = parsed.rows || [];
    var ok = rows.filter(function (r) { return !r.flag; }).length;
    var bad = rows.length - ok;
    if (rows.length === 0) {
      showModal({
        title: tr('Nothing found', 'main'),
        message: tr('No size rows were found in that photo. Try a clearer, straighter photo of the printed sheet.', 'main'),
        buttons: [{ label: tr('OK', 'main'), primary: true }]
      });
      return true;
    }
    function doImport() {
      p.entries = rows.map(function (r) {
        /* Where the row was read (page + box in the photo's pixels)
           rides on the entry as scanCrop, apart from scanFlag — so a
           row keeps its crop preview even after he fixes it and the
           flag clears. Rows with no box (missing, QR, manual) get none. */
        var crop = (r.box && typeof r.page === 'number')
          ? { box: r.box, page: r.page } : undefined;
        if (r.flag) {
          // A flagged row keeps its guessed quantity when it has one
          // (a 'guessed' row), so alex only has to check it; rows with
          // no quantity arrive at 0.
          var fe = { waist: r.waist || '', length: r.length || '', qty: (typeof r.qty === 'number' ? r.qty : 0), scanFlag: { raw: r.raw, reason: r.flag } };
          if (crop) fe.scanCrop = crop;
          return fe;
        }
        var e = { waist: r.waist, length: r.length, qty: r.qty };
        if (crop) e.scanCrop = crop;
        return e;
      });
      p.entryDraft = null;
      entry = null;
      persist();
      /* Text scans land on the single-size review (one size at a time,
         crop preview); everything else lands on the list as before. */
      if (opts.singleReview) showSizeReview(0); else showListReview(false);
      if (bad > 0) {
        toast(tr(bad === 1 ? 'Scanned {found} sizes — 1 row needs attention' : 'Scanned {found} sizes — {bad} rows need attention', 'main', { found: ok, bad: bad }));
      } else {
        toast(tr('Scanned {found} sizes — check them over', 'main', { found: ok }));
      }
      /* The arrival check (a non-divisible total warns) runs once the
         import actually lands — after the "Replace sizes?" tap, when
         there is one — so it reads the new list, not the old one. */
      if (opts.onImported) {
        var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
        var cap = (p.pairsPerBox > 0) ? p.pairsPerBox : M.BOX_CAPACITY;
        opts.onImported(total, cap);
      }
    }
    if (p.entries.length > 0) {
      showModal({
        title: tr('Replace sizes?', 'main'),
        message: tr(p.entries.length === 1 ? 'This project already has 1 size. Replace them with the scanned list?' : 'This project already has {n} sizes. Replace them with the scanned list?', 'main', { n: p.entries.length }),
        rowButtons: true,
        buttons: [
          { label: tr('Replace', 'main'), primary: true, onClick: doImport },
          { label: tr('Cancel', 'main') }
        ]
      });
      return true;
    } else {
      doImport();
      return false;
    }
  }

  /* ----------------------------------------------------------------- locked */
  function showLocked() { renderLocked(); show('locked'); }

  function renderLocked() {
    var p = activeProject();
    if (!p) return showProjects();
    el('lockedTitle').textContent = p.name;
    var rows = el('lockedRows');
    rows.innerHTML = '';
    p.entries.forEach(function (e, pos) {
      var row = document.createElement('div');
      row.className = 'trow' + (pos % 2 === 1 ? ' alt' : '');
      var sz = document.createElement('div');
      sz.className = 'sz';
      sz.textContent = displaySizeLabel(e.waist, e.length);
      var q = document.createElement('div');
      q.className = 'q';
      var live = M.placeTarget(p, pos);
      q.textContent = live;
      // The list shows the LIVE count (matching the placing screens); when
      // a transfer changed it, the original sits next to it, struck through.
      // A shortfall counts too: the short size's qty is never rewritten,
      // so the rolled-out pairs come off here, or it would show pairs
      // that don't exist.
      if (e.origQty != null && e.origQty > 0 && live !== e.origQty) {
        var orig = document.createElement('span');
        orig.className = 'qorig';
        orig.textContent = e.origQty;
        q.appendChild(document.createTextNode(' '));
        q.appendChild(orig);
      }
      row.appendChild(sz);
      row.appendChild(q);
      rows.appendChild(row);
    });
    // The bottom line is frozen at the locked total: a rollover grows a
    // size's count but never the order total (or the box count).
    var total = origTotal(p);
    var cap = (p.pairsPerBox > 0) ? p.pairsPerBox : M.BOX_CAPACITY;
    el('lockedTotal').textContent = tr((total / cap) === 1 ? '{total} pairs → {boxes} box' : '{total} pairs → {boxes} boxes', 'main', { total: total, boxes: total / cap });

    // Per-box contents live under the ☰ Boxes menu once placing begins.
  }

  /* ---------------------------------------------------------------- placing */
  var current = 0;

  /** Review a finished pull: the placing screen, read-only — every size,
      its history and its boxes, no edits, no undo. */
  var reviewing = false;
  function showPlacingReview() {
    var p = activeProject();
    if (!p) return;
    reviewing = true;
    current = 0;
    renderPlacing();
    show('placing');
  }

  function showPlacing() {
    var p = activeProject();
    if (!p || !p.locked) return showProjects();
    reviewing = false;
    var saved = (ui.placingCurrent || {})[p.id];
    current = typeof saved === 'number' ? saved : firstOpenSize(p);
    if (current > p.entries.length) current = firstOpenSize(p);
    renderPlacing();
    show('placing');
  }

  function saveCurrent() {
    ui.placingCurrent = ui.placingCurrent || {};
    var p = activeProject();
    if (p) ui.placingCurrent[p.id] = current;
    M.Store.saveUI(ui);
  }

  /** First size that isn't finished yet; entries.length means "show the summary". */
  function firstOpenSize(p) {
    for (var i = 0; i < p.entries.length; i++) {
      if (p.doneSizes.indexOf(i) < 0) return i;
    }
    return p.entries.length;
  }

  function renderPlacing() {
    var p = activeProject();
    if (!p) return showProjects();
    var main = el('placingMain'), complete = el('placingComplete');
    if (current >= p.entries.length) {
      main.style.display = 'none';
      complete.style.display = '';
      renderComplete(p);
      return;
    }
    main.style.display = '';
    complete.style.display = 'none';

    var r = M.replay(p);
    var e = p.entries[current];
    var placed = r.placedPerSize[current];
    var needed = placeNeeded(p, current);

    el('placingSubtitle').textContent = tr('{project} • Size {n} of {total}', 'main', { project: p.name, n: current + 1, total: p.entries.length });
    el('sizeBig').textContent = sizeLabel(e);
    // Blue-filled when this is the size actually being placed; outline
    // when it's a preview (or a finished size being looked back at).
    el('sizeBig').classList.toggle('current', current === firstOpenSize(p));

    // "13 out of 24 placed (11 left)". Overplaced renders RED and UNDERLINED.
    // A confirmed shortfall (done but under) renders the whole line RED with
    // "(0 left)". A "y" changed by a transfer or a preparation renders GREEN
    // with the original struck through after it, in every branch — green wins
    // over the inherited red inside .short.
    var left = Math.max(0, needed - placed);
    var pv = el('placedView');
    pv.innerHTML = '';
    var yChanged = e.origQty != null && needed !== e.origQty;
    function yNode() {
      if (!yChanged) return document.createTextNode(String(needed));
      var ys = document.createElement('span');
      var yn = document.createElement('span');
      yn.className = 'yadj';
      yn.textContent = String(needed);
      ys.appendChild(yn);
      // The original, struck through — but only when there is one worth
      // showing (an Any Size's origQty is 0, nothing to strike).
      if (e.origQty > 0) {
        ys.appendChild(document.createTextNode(' '));
        var yo = document.createElement('span');
        yo.className = 'qorig';
        yo.textContent = String(e.origQty);
        ys.appendChild(yo);
      }
      return ys;
    }
    function placedParts(leftCount) {
      var key = placed === 1
        ? (leftCount === 1 ? '1 out of {needed} placed (1 left)' : '1 out of {needed} placed ({left} left)')
        : (leftCount === 1 ? '{placed} out of {needed} placed (1 left)' : '{placed} out of {needed} placed ({left} left)');
      return tr(key, 'main', { placed: placed, needed: '\u0001', left: leftCount }).split('\u0001');
    }
    if (placed > needed) {
      var overParts = placedParts(left);
      var s = document.createElement('span');
      s.className = 'over';
      s.textContent = placed;
      pv.appendChild(s);
      pv.appendChild(document.createTextNode(overParts[0].slice(String(placed).length)));
      pv.appendChild(yNode());
      pv.appendChild(document.createTextNode(overParts[1]));
    } else if (placed < needed && p.doneSizes.indexOf(current) >= 0) {
      var shortParts = placedParts(0);
      var ss = document.createElement('span');
      ss.className = 'short';
      ss.appendChild(document.createTextNode(shortParts[0]));
      ss.appendChild(yNode());
      ss.appendChild(document.createTextNode(shortParts[1]));
      pv.appendChild(ss);
    } else {
      var parts = placedParts(left);
      pv.appendChild(document.createTextNode(parts[0]));
      pv.appendChild(yNode());
      pv.appendChild(document.createTextNode(parts[1]));
    }

    // Bundle/layer slot of the upcoming placement (next box in line).
    var inNext = r.boxCounts[r.nextBox];
    var boxNo = r.nextBox + 1;
    // Progress so far, floored against the frozen original total — 100%
    // only when the last pair is placed (e.g. 75 of 750 reads "(10%)").
    var placedTotal = r.placedPerSize.reduce(function (a, b) { return a + b; }, 0);
    var pctTxt = ' (' + Math.floor(placedTotal / Math.max(1, origTotal(p)) * 100) + '%)';
    // A ⚠️ when pairs sit on a size ahead of the one being worked — placed
    // by the manual count or by Override — so it's obvious something was
    // jumped to. It clears on its own when the work catches up to that
    // size, or when those pairs are undone.
    var ahead = false;
    for (var i = firstOpenSize(p) + 1; i < r.placedPerSize.length; i++) {
      if (r.placedPerSize[i] > 0) { ahead = true; break; }
    }
    if (ahead) pctTxt += ' ⚠️';
    var blv = el('bundleLayerView');
    var pFlip = projectFlip(p), pBundles = projectBundles(p);
    var fc = el('flipCue');
    // Preview mode: looking ahead at a size past the first unfinished one.
    // The flip cue's reserved space shows "(preview)" instead — no layout shift.
    if (current > firstOpenSize(p)) {
      blv.textContent = tr('layer {n}, box {box}', 'main', { n: inNext + 1, box: boxNo }) + pctTxt;
      fc.textContent = tr('(preview)', 'main');
      fc.style.visibility = 'visible';
    } else if (!pFlip) {
      blv.textContent = tr('layer {n}, box {box}', 'main', { n: inNext + 1, box: boxNo }) + pctTxt;
      fc.textContent = tr('🔄 flip after this pair', 'main');
      fc.style.visibility = 'hidden';
    } else {
      var slot = bundleSlot(inNext, pBundles);
      fc.textContent = tr('🔄 flip after this pair', 'main');
      if (!slot) {
        blv.textContent = tr('layer {n}, box {box}', 'main', { n: inNext + 1, box: boxNo }) + pctTxt;
        fc.style.visibility = 'hidden';
      } else {
        blv.textContent = (slot.layers === 1
          ? tr('{bundle}, box {box}', 'main', { bundle: bundleDisplayName(slot.name, 'main'), box: boxNo })
          : tr('{bundle}, layer {layer}, box {box}', 'main', { bundle: bundleDisplayName(slot.name, 'main'), layer: slot.layer, box: boxNo })) + pctTxt;
        fc.style.visibility = (slot.lastLayer && !slot.isLast) ? 'visible' : 'hidden';
      }
    }

    renderQuickAdds(reviewing ? false : placed < needed);
    // Undo stays enabled while anything affecting this size can be reverted
    // — including a transfer into it, even at 0 placed (e.g. a fresh
    // Any Size whose creation is the thing to undo).
    setEnabled(el('placeUndo'), reviewing ? false : findUndoIndex(p) >= 0);
    setEnabled(el('placeLeft'), current > 0);
    setEnabled(el('placeRight'), current < p.entries.length - 1);
    // Review mode: the placing screen is read-only — Done, stapling and
    // Reset are hidden outright (their handlers guard too), and Back goes
    // to the done screen instead of the project.
    el('placeDone').style.display = reviewing ? 'none' : '';
    el('staplingBtn').style.display = reviewing ? 'none' : '';
    el('paceLine').style.display = reviewing ? 'none' : '';
    el('placingBack').textContent = reviewing ? tr('← Back', 'main') : tr('← Project', 'main');

    renderTimeline(p);
    renderPace();
  }

  /** Live pace at the bottom of the placing screen: a stopwatch since
      the first pair, plus the estimated finish at the current pace.
      Ticks once a second while placing is on screen. */
  var paceTimer = null;
  function formatElapsed(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
  }
  function formatClock(t) {
    var d = new Date(t);
    if (spanishOn('main')) {
      try {
        return new Intl.DateTimeFormat(localeFor('main'), { hour: 'numeric', minute: '2-digit' }).format(d);
      } catch (e) {}
    }
    var h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? 'pm' : 'am';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ap;
  }
  function renderPace() {
    var line = el('paceLine');
    if (!line) return;
    var p = activeProject();
    var tm = p ? pullTiming(p) : null;
    if (!tm) {
      line.textContent = '(0:00:00) ' + tr('Place the first pair to start the clock.', 'main');
      return;
    }
    var now = Date.now();
    var elapsed = now - tm.first;
    /* Live grand total (shortfalls and extras included), so the
       estimate stays honest as the pull shifts. */
    var total = 0;
    (p.entries || []).forEach(function (e, i) { total += placeNeeded(p, i); });
    var left = Math.max(0, total - tm.pairs);
    var eta = now;
    if (tm.pairs > 0 && left > 0) eta = now + Math.round(left * elapsed / tm.pairs);
    line.textContent = '(' + formatElapsed(elapsed) + ') ' +
      tr('Started at {time}, estimated completion time is {eta}.', 'main', { time: formatClock(tm.first), eta: formatClock(eta) });
  }
  function updatePaceTimer() {
    if (paceTimer) { clearInterval(paceTimer); paceTimer = null; }
    if (currentView === 'placing') {
      renderPace();
      paceTimer = setInterval(renderPace, 1000);
    }
  }

  function renderTimeline(p) {
    var rows = el('timelineRows');
    rows.innerHTML = '';
    p.timeline.forEach(function (t) {
      if (t.size !== current) return;
      var d = document.createElement('div');
      d.textContent = M.fmtTime(t.t) + ' \u2014 ' + t.text;
      rows.appendChild(d);
    });
    rows.scrollTop = rows.scrollHeight;
  }

  function renderComplete(p) {
    var r = M.replay(p);
    var rows = el('completeRows');
    rows.innerHTML = '';
    p.entries.forEach(function (e, i) {
      var row = document.createElement('div');
      row.className = 'trow' + (i % 2 === 1 ? ' alt' : '');
      var sz = document.createElement('div');
      sz.className = 'sz';
      sz.textContent = sizeLabel(e);
      var q = document.createElement('div');
      q.className = 'q';
      q.textContent = r.placedPerSize[i] + ' / ' + e.qty;
      row.appendChild(sz);
      row.appendChild(q);
      rows.appendChild(row);
    });
    var sumPlaced = r.placedPerSize.reduce(function (a, b) { return a + b; }, 0);
    // Frozen denominator: a rollover moves a pair between sizes, it never
    // adds one — so the end total stays e.g. 100/100, never 100/101.
    var sumQty = origTotal(p);
    el('completeTotal').textContent = tr(sumQty === 1 ? '{placed} / {total} pair placed' : '{placed} / {total} pairs placed', 'main', { placed: sumPlaced, total: sumQty });
    // Leaderboard score: recorded once per project, from the placing log
    // (first pair to last pair, minus the set-and-forget breaks).
    var rec = p.scoreId ? null : recordScore(p);
    var entry = rec ? rec.entry : null;
    if (!entry && p.scoreId) {
      entry = loadLeaderboard().filter(function (s) { return s.id === p.scoreId; })[0] || null;
    }
    var rateEl = el('completeRate');
    if (entry) {
      rateEl.textContent = entry.rate.toFixed(2) + ' jeans/min • ' + fmtDuration(entry.minutes, 'main');
      rateEl.style.display = '';
    } else {
      rateEl.style.display = 'none';
    }
    if (rec && rec.madeTop10) {
      showModal({
        title: tr('New leaderboard score!', 'main'),
        message: tr("You placed {rate} jeans/min — that's #{rank} on the leaderboard!", 'main', { rate: rec.entry.rate.toFixed(2), rank: rec.rank }),
        buttons: [
          { label: tr('View leaderboard', 'main'), primary: true, onClick: function () { showLeaderboard('complete'); } },
          { label: tr('Nice', 'main') }
        ]
      });
    }
  }

  /** Break rows: two time inputs per range + delete. Shared by the Settings
      list (commit = saveSettings) and the per-pull editor (commit = noop —
      Save assigns the edited list). */
  function renderBreakRowsInto(wrap, list, commit) {
    wrap.innerHTML = '';
    if (!list.length) {
      var none = document.createElement('div');
      none.className = 'sub';
      none.textContent = tr('No breaks — the score uses the full pull time.', 'app');
      wrap.appendChild(none);
    }
    list.forEach(function (b, i) {
      var row = document.createElement('div');
      row.className = 'set-row';
      var s = document.createElement('input');
      s.type = 'time'; s.value = b.start;
      s.addEventListener('change', function () {
        setBreakIn(list, i, 'start', s.value, commit, function () {
          renderBreakRowsInto(wrap, list, commit);
        });
      });
      var dash = document.createElement('div');
      dash.textContent = '–';
      var e = document.createElement('input');
      e.type = 'time'; e.value = b.end;
      e.addEventListener('change', function () {
        setBreakIn(list, i, 'end', e.value, commit, function () {
          renderBreakRowsInto(wrap, list, commit);
        });
      });
      var del = document.createElement('button');
      del.className = 'del danger';
      del.textContent = '✕';
      del.setAttribute('aria-label', tr('Delete break', 'app'));
      del.onclick = function () {
        list.splice(i, 1);
        commit();
        renderBreakRowsInto(wrap, list, commit);
      };
      row.appendChild(s);
      row.appendChild(dash);
      row.appendChild(e);
      row.appendChild(del);
      wrap.appendChild(row);
    });
  }
  function setBreakIn(list, i, which, v, commit, rerender) {
    var b = list[i];
    if (!b || !/^\d{2}:\d{2}$/.test(v || '')) { rerender(); return; }
    var old = b[which];
    b[which] = v;
    if (toMins(b.end) <= toMins(b.start)) {
      b[which] = old;
      rerender();
      toast(tr('A break has to end after it starts', 'app'));
      return;
    }
    commit();
  }
  function renderBreakRows() {
    renderBreakRowsInto(el('breakList'), settings.breaks, saveSettings);
  }

  /* ------------------------------------------------------- leaderboard view */
  var leaderboardReturn = 'settings';
  function showLeaderboard(returnTo) {
    leaderboardReturn = returnTo || 'settings';
    renderLeaderboard();
    show('leaderboard');
  }
  function renderLeaderboard() {
    var rows = el('leaderboardRows');
    rows.innerHTML = '';
    var list = loadLeaderboard();
    if (!list.length) {
      var d = document.createElement('div');
      d.className = 'sub';
      d.textContent = tr('No scores yet — finish a regular pull to set your first time!', 'app');
      rows.appendChild(d);
      return;
    }
    // Highlight the most recent score (the one that just landed).
    var newest = list.reduce(function (a, b) { return b.date > a.date ? b : a; }, list[0]);
    list.forEach(function (s, i) {
      var row = document.createElement('div');
      row.className = 'trow' + (i % 2 === 1 ? ' alt' : '') + (s.id === newest.id ? ' lb-new' : '');
      var main = document.createElement('div');
      var r = document.createElement('div');
      r.className = 'sz';
      r.textContent = '#' + (i + 1) + '  ' + s.rate.toFixed(2) + ' jeans/min';
      var sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = tr(s.pairs === 1 ? '{date} • 1 pair' : '{date} • {pairs} pairs', 'app', { date: localizedDateName(new Date(s.date), 'app'), pairs: s.pairs });
      main.appendChild(r);
      main.appendChild(sub);
      var del = document.createElement('button');
      del.className = 'del danger';
      del.textContent = '✕';
      del.setAttribute('aria-label', tr('Delete score', 'app'));
      del.onclick = function (ev) {
        ev.stopPropagation();
        showModal({
          title: tr('Delete score?', 'app'),
          message: tr('Delete this {rate} jeans/min score from {date}?', 'app', { rate: s.rate.toFixed(2), date: localizedDateName(new Date(s.date), 'app') }),
          rowButtons: true,
          buttons: [
            {
              label: tr('Delete', 'app'), danger: true, onClick: function () {
                saveLeaderboard(loadLeaderboard().filter(function (x) { return x.id !== s.id; }));
                renderLeaderboard();
              }
            },
            { label: tr('Cancel', 'app') }
          ]
        });
      };
      row.appendChild(main);
      row.appendChild(del);
      rows.appendChild(row);
    });
  }

  /** Share app: a fullscreen QR code that opens the site straight away. */
  function showSharePopup() {
    showModal({
      title: tr('Share JeansMixing', 'app'),
      htmlMessage: '<div class="qr-wrap"><img src="assets/share-qr.png?v=web-' + APP_VERSION +
        '" alt="' + tr('QR code — scan to open JeansMixing', 'app') + '"></div>' +
        '<div class="msg">' + tr('Scan the code to open the app, then install it from your browser if you want it on your home screen.', 'app') + '</div>',
      buttons: [{ label: tr('Close', 'app'), primary: true }]
    });
    el('modalBox').classList.add('qr-full');
  }

  /* ------------------------------------------------------------ QR libraries
   * The QR maker (qrcode-generator) and reader (jsQR) are bundled in the
   * app itself (js/qrcode.min.js, js/jsQR.min.js — small, MIT, no
   * dependencies) and on the service worker's precache list, so an app
   * update installs them. At scan time they load from the local cache —
   * no internet needed, and a stalled download can never leave the
   * scanner hanging the way the old CDN load did. */
  var QR_GEN_SRC = 'js/qrcode.min.js?v=web-v' + APP_VERSION;
  var QR_READ_SRC = 'js/jsQR.min.js?v=web-v' + APP_VERSION;
  var scriptCache = {};
  function loadScript(src, timeoutMs) {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { finish(true); };
      s.onerror = function () { finish(false); };
      setTimeout(function () { finish(false); }, timeoutMs || 10000);
      document.body.appendChild(s);
    });
    return scriptCache[src];
  }
  function ensureQrGen() {
    if (typeof qrcode !== 'undefined') return Promise.resolve(true);
    return loadScript(QR_GEN_SRC).then(function (ok) {
      return ok && typeof qrcode !== 'undefined';
    });
  }
  function ensureJsQr() {
    if (typeof jsQR !== 'undefined') return Promise.resolve(true);
    return loadScript(QR_READ_SRC).then(function (ok) {
      return ok && typeof jsQR !== 'undefined';
    });
  }

  /** Share project: a fullscreen QR code carrying this project's sizes and
      quantities, so another phone can scan it and copy the project. */
  function showShareProject(p) {
    var code = M.encodeProjectCode(p);
    var total = p.entries.reduce(function (s, e) { return s + e.qty; }, 0);
    showModal({
      title: tr('Share project', 'app'),
      message: tr('{sizes} sizes, {pairs} pairs — scan it from another phone to copy this project.', 'app', { sizes: p.entries.length, pairs: total }),
      buttons: [{ label: tr('Close', 'app'), primary: true }]
    });
    el('modalBox').classList.add('qr-full');
    var box = el('modalBox');
    var wrap = document.createElement('div');
    wrap.className = 'qr-wrap';
    var wait = document.createElement('div');
    wait.className = 'msg';
    wait.textContent = tr('Generating the QR code…', 'app');
    wrap.appendChild(wait);
    var btns = box.querySelector('.mbtns');
    if (btns) box.insertBefore(wrap, btns);
    else box.appendChild(wrap);
    if (code.length > 2300) {
      wait.textContent = tr('Too many sizes to fit in one QR code — split the project up first.', 'app');
      return;
    }
    ensureQrGen().then(function (ok) {
      if (!ok) {
        wait.textContent = tr('Couldn’t load the QR maker — check your connection and try again.', 'app');
        return;
      }
      try {
        var qr = qrcode(0, 'M');
        qr.addData(code);
        qr.make();
        var img = document.createElement('img');
        img.src = qr.createDataURL(6, 8);
        img.alt = tr('QR code for {name}', 'app', { name: p.name });
        wrap.innerHTML = '';
        wrap.appendChild(img);
      } catch (e) {
        wait.textContent = tr('Couldn’t make the QR code — this project is too big to fit in one.', 'app');
      }
    });
  }

  /** Per-pull breaks: show this pull's breaks (its own, else the global
      schedule) and let him adjust them — skipped a break, took longer or
      shorter — then re-score the pull. */
  function showProjectBreaks(p) {    var editing = projectBreaks(p).map(function (b) {
      return { start: b.start, end: b.end };
    });
    showModal({
      title: tr('Breaks for this pull', 'app'),
      message: tr('Adjust the breaks for this pull only — the score updates to match. Leave it empty if you skipped your breaks.', 'app'),
      buttons: [
        {
          label: tr('Save', 'app'), primary: true, onClick: function () {
            p.breaks = editing;
            persist();
            refreshScore(p);
          }
        },
        { label: tr('Cancel', 'app') }
      ]
    });
    var box = el('modalBox');
    var wrap = document.createElement('div');
    renderBreakRowsInto(wrap, editing, function () {});
    var btns = box.querySelector('.mbtns');
    if (btns) box.insertBefore(wrap, btns);
    else box.appendChild(wrap);
    var add = document.createElement('button');
    add.textContent = tr('+ Add break', 'app');
    add.onclick = function () {
      if (editing.length >= 6) { toast(tr('Six breaks is plenty for one day', 'app')); return; }
      editing.push({ start: '12:00', end: '12:15' });
      renderBreakRowsInto(wrap, editing, function () {});
    };
    if (btns) box.insertBefore(add, btns);
    else box.appendChild(add);
  }

  /** Quick-add: record N placements into the next N boxes. Caps at remaining. */
  function renderQuickAdds(canPlace) {
    var row = el('addRow');
    row.innerHTML = '';
    var qs = settings.quickAdds.length ? settings.quickAdds : [1, 5, 10];
    row.style.gridTemplateColumns = 'repeat(' + qs.length + ', 1fr)';
    qs.forEach(function (q) {
      var b = document.createElement('button');
      b.textContent = '+' + q;
      b.onclick = function () { onAdd(q); };
      setEnabled(b, canPlace);
      row.appendChild(b);
    });
  }

  /** Find a button inside the open modal by its label prefix. */
  function findModalButton(prefix) {
    var found = null;
    (function walk(node) {
      (node.children || []).forEach(function (c) {
        if ((c.tagName || '').toLowerCase() === 'button' &&
            c.textContent.indexOf(prefix) === 0) found = c;
        walk(c);
      });
    })(el('modalBox'));
    return found;
  }
  /**
   * Placing on a size ahead of the first unfinished one: warn first.
   * Override is locked for 5 seconds (countdown on the button) because
   * it's almost never the right move.
   */
  function warnAhead(n) {
    var p = activeProject();
    showModal({
      title: tr('Too far ahead?', 'main'),
      message: tr('There are unfinished sizes before {size}. Placing here might be a mistake.', 'main', { size: sizeLabel(p.entries[current]) }),
      buttons: [
        {
          label: tr('Go to current size', 'main'), primary: true, onClick: function () {
            current = firstOpenSize(p); saveCurrent(); renderPlacing();
          }
        },
        {
          label: tr('Override', 'main'), onClick: function () {
            p.aheadOk = p.aheadOk || {};
            p.aheadOk[current] = true;
            persist();
            onAdd(n);
          }
        },
        { label: tr('Cancel', 'main') }
      ]
    });
    var btn = findModalButton(tr('Override', 'main'));
    if (!btn) return;
    btn.disabled = true;
    var left = 5;
    btn.textContent = tr('Override ({seconds})', 'main', { seconds: left });
    var iv = setInterval(function () {
      left--;
      if (left <= 0) {
        clearInterval(iv);
        btn.disabled = false;
        btn.textContent = tr('Override', 'main');
      } else {
        btn.textContent = tr('Override ({seconds})', 'main', { seconds: left });
      }
    }, 1000);
  }
  function onAdd(n) {
    if (reviewing) return;
    var p = activeProject();
    if (current > firstOpenSize(p) && !(p.aheadOk && p.aheadOk[current])) {
      warnAhead(n);
      return;
    }
    var r = M.replay(p);
    var remaining = p.entries[current].qty - r.placedPerSize[current];
    if (remaining <= 0) return;
    var actual = Math.min(n, remaining);
    var now = Date.now();
    var lastBox = (r.nextBox + actual - 1) % M.boxes(p) + 1;
    p.placingEvents.push({ size: current, count: actual, t: now });
    p.timeline.push({ size: current, t: now, text: tr('+{count} — Box {box}', 'main', { count: actual, box: lastBox }) });
    persist();
    renderPlacing();
  }

  /** Undo: remove this size's most recent press. No-op at 0 placed. */
  /** Most recent log entry affecting the viewed size — a placement on it,
      a transfer INTO it, or the creation of it (Any Size). A transfer's
      event belongs to its SOURCE size, so without the middle match an Undo
      pressed on the receiving size would eat one of its real placements
      instead and leave the transfer stranded. -1 when nothing to undo. */
  function findUndoIndex(p) {
    for (var i = p.placingEvents.length - 1; i >= 0; i--) {
      var ev = p.placingEvents[i];
      if (ev.size === current ||
          (ev.qtyTransfer && ev.qtyTransfer.idx === current) ||
          (ev.anySizeCreated != null && ev.anySizeCreated === current)) return i;
    }
    return -1;
  }

  function onUndo() {
    if (reviewing) return;
    var p = activeProject();
    var idx = findUndoIndex(p);
    if (idx < 0) return;
    var removed = p.placingEvents.splice(idx, 1)[0];
    if (removed.qtyTransfer) {
      // Undoing a Done: revert the quantity transfer into the next size AND
      // reopen the size it came from, so the pair of changes can never drift
      // apart. The SOURCE size reopens — which may not be the viewed one.
      var transfer = removed.qtyTransfer;
      var beforeQty = p.entries[transfer.idx].qty;
      p.entries[transfer.idx].qty -= transfer.delta;
      p.doneSizes = p.doneSizes.filter(function (i) { return i !== removed.size; });
      if (p.shortOk) delete p.shortOk[removed.size];
      p.timeline.push({ size: removed.size, t: Date.now(),
        text: tr('undo transfer ({size} back to {qty})', 'main', { size: sizeLabel(p.entries[transfer.idx]), qty: p.entries[transfer.idx].qty }) });
      p.timeline.push({ size: transfer.idx, t: Date.now(),
        text: tr('changed total count from {old} back to {new}', 'main', { old: beforeQty, new: p.entries[transfer.idx].qty }) });
    } else if (removed.anySizeCreated != null) {
      // Undoing a shortfall that created the Any Size catch-all: remove the
      // size itself and reopen the size the shortfall came from.
      var createdIdx = removed.anySizeCreated;
      if (p.entries[createdIdx] && p.entries[createdIdx].anySize) {
        p.entries.splice(createdIdx, 1);
      }
      p.doneSizes = p.doneSizes.filter(function (i) {
        return i !== removed.size && i !== createdIdx;
      });
      if (p.shortOk) delete p.shortOk[removed.size];
      if (current === createdIdx) { current = removed.size; saveCurrent(); }
      p.timeline.push({ size: removed.size, t: Date.now(),
        text: tr('undo transfer (Any Size removed)', 'main') });
    } else if (typeof removed.prepDelta === 'number') {
      // Undoing a preparation recorded with nowhere to roll: the event
      // itself was the whole change, so removing it restores the count.
      var backTo = M.placeTarget(p, removed.size);
      p.timeline.push({ size: removed.size, t: Date.now(),
        text: tr('undo preparation ({size} back to {qty})', 'main', { size: sizeLabel(p.entries[removed.size]), qty: backTo }) });
    } else {
      // Name the box the dealing has stepped back to: the box holding the
      // most recent remaining pair (the undone pair's predecessor).
      var rr = M.replay(p), nb = M.boxes(p), boxTxt = '';
      if (nb > 0) boxTxt = tr(', now at box {box}', 'main', { box: (((rr.nextBox - 1) % nb + nb) % nb + 1) });
      p.timeline.push({ size: current, t: Date.now(),
        text: tr('undo +{count}', 'main', { count: removed.count }) + boxTxt });
      syncDone(p);
    }
    persist();
    renderPlacing();
  }

  function onArrow(dir) {
    var p = activeProject();
    var next = Math.max(0, Math.min(p.entries.length - 1, current + dir));
    if (next !== current) {
      current = next;
      // Reviewing leaves no trace — don't move the saved placing position.
      if (!reviewing) saveCurrent();
      renderPlacing();
    }
  }

  /** A size whose placed < needed is never "done" (e.g. after undo/edit). */
  function syncDone(p) {
    var r = M.replay(p);
    p.doneSizes = p.doneSizes.filter(function (i) {
      return r.placedPerSize[i] >= p.entries[i].qty || (p.shortOk && p.shortOk[i]);
    });
  }

  /** Original total, frozen at lock (origQty). Any Size pairs are part of
      that original total, so they contribute 0 — the denominator never grows. */
  function origTotal(p) {
    return p.entries.reduce(function (s, e) {
      return s + (e.origQty != null ? e.origQty : e.qty);
    }, 0);
  }

  /** The denominator the placing view shows for a size: while it's still
      open, the count it's aiming for (its prepared / adjusted target);
      once it's done, its qty — so the finished-short red line keeps
      showing the plan ("20 out of 25 placed"), as it always has. */
  function placeNeeded(p, idx) {
    if (p.doneSizes.indexOf(idx) >= 0) return p.entries[idx].qty;
    return M.placeTarget(p, idx);
  }

  /** First unfinished size after idx (finished sizes are never touched by
      a transfer); -1 when every size after it is finished. */
  function nextUnfinishedAfter(p, idx) {
    for (var i = idx + 1; i < p.entries.length; i++) {
      if (p.doneSizes.indexOf(i) < 0) return i;
    }
    return -1;
  }

  /** Pairs already transferred out of a size, split by direction, from its
      count:0 qtyTransfer events. Lets Done offer only what's still unmoved,
      so pressing Done twice can never transfer the same pair twice. */
  /** The existing Any Size catch-all entry, or -1. */
  function anySizeIndex(p) {
    for (var i = 0; i < p.entries.length; i++) {
      if (p.entries[i].anySize) return i;
    }
    return -1;
  }

  /** Where a shortfall from idx can go: the first unfinished size after it,
      the existing Any Size catch-all (never idx itself), a brand-new Any
      Size, or nowhere (idx IS the Any Size — its pairs have no home). */
  function shortfallDestination(p, idx) {
    var target = nextUnfinishedAfter(p, idx);
    if (target >= 0) return { kind: 'size', idx: target };
    var anyIdx = anySizeIndex(p);
    if (anyIdx >= 0 && anyIdx !== idx) return { kind: 'size', idx: anyIdx };
    if (!p.entries[idx].anySize) return { kind: 'create' };
    return { kind: 'none' };
  }

  /** Apply a transfer: the target's qty moves by delta, recorded as a
      count:0 qtyTransfer event in the placing log (replay ignores it) so
      Undo can revert it exactly. History lives on the receiving size. */
  function applyTransfer(p, fromIdx, targetIdx, delta) {
    var oldQty = p.entries[targetIdx].qty;
    p.entries[targetIdx].qty += delta;
    p.placingEvents.push({ size: fromIdx, count: 0, t: Date.now(),
      qtyTransfer: { idx: targetIdx, delta: delta } });
    p.timeline.push({ size: targetIdx, t: Date.now(),
      text: tr('changed total count from {old} to {new}', 'main', { old: oldQty, new: p.entries[targetIdx].qty }) });
  }

  /** On Done, carry the box forward: if the size we're moving to has no
      history yet, forward the previous size's latest placement as time +
      box only (no +N) — so the fresh size shows where he left off. */
  function forwardHistory(p, fromIdx, toIdx) {
    if (toIdx < 0 || toIdx >= p.entries.length) return;
    var hasAny = p.timeline.some(function (t) { return t.size === toIdx; });
    if (hasAny) return;
    for (var i = p.timeline.length - 1; i >= 0; i--) {
      var t = p.timeline[i];
      if (t.size !== fromIdx) continue;
      var m = /(?:Box|Caja) (\d+)/.exec(t.text);
      if (m) {
        p.timeline.push({ size: toIdx, t: t.t, text: tr('Box {n}', 'main', { n: m[1] }) });
        return;
      }
    }
  }

  /* ------------------------------------------------------- leaderboard
   * Jeans-per-minute scores for finished regular pulls. Stored on their
   * own key, separate from the projects — deleting a project never deletes
   * its scores. Breaks are scoring-only: they subtract from the pull's
   * time, never from the placing itself. */
  var LEADERBOARD_KEY = 'jmw.leaderboard.v1';
  function loadLeaderboard() {
    try {
      var v = JSON.parse(localStorage.getItem(LEADERBOARD_KEY));
      if (!Array.isArray(v)) return [];
      return v.filter(function (s) {
        return s && typeof s.rate === 'number' && typeof s.pairs === 'number';
      });
    } catch (e) { return []; }
  }
  function saveLeaderboard(list) {
    try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(list)); } catch (e) {}
  }
  /** First/last pair placed, from the placing log (bulk sets count too;
      transfer records have count 0, so they never count as placements). */
  function pullTiming(p) {
    var first = null, last = null, pairs = 0;
    p.placingEvents.forEach(function (e) {
      if (!e || e.count <= 0) return;
      pairs += e.count;
      if (first == null || e.t < first) first = e.t;
      if (last == null || e.t > last) last = e.t;
    });
    if (first == null || pairs <= 0) return null;
    return { first: first, last: last, pairs: pairs };
  }
  /** Break minutes overlapping a pull window, from the set-and-forget
      schedule (mapped onto the pull's date; only the overlapping part of
      each range counts). */
  function breakOverlapMinutes(first, last, breaks) {
    var d = new Date(first);
    var dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var total = 0;
    (breaks || []).forEach(function (b) {
      var bs = dayStart + toMins(b.start) * 60000;
      var be = dayStart + toMins(b.end) * 60000;
      total += Math.max(0, Math.min(last, be) - Math.max(first, bs)) / 60000;
    });
    return total;
  }
  /** "2h 35m" / "1h" / "45m". */
  function fmtDuration(mins, scope) {
    var m = Math.round(mins);
    if (spanishOn(scope || 'main')) {
      if (m < 60) return m + ' min';
      return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
    }
    if (m < 60) return m + 'm';
    return Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
  }
  /** Breaks that count for one pull: the project's own (set from the done
      screen's Breaks button) when it has them, else the global schedule. */
  function projectBreaks(p) {
    return (p && Array.isArray(p.breaks)) ? p.breaks : settings.breaks;
  }
  /** Jeans-per-minute for a finished regular pull, or null when the time
      can't be measured (no placements, or the breaks ate the whole pull). */
  function pullScore(p) {
    var tm = pullTiming(p);
    if (!tm) return null;
    var gross = (tm.last - tm.first) / 60000;
    var net = gross - breakOverlapMinutes(tm.first, tm.last, projectBreaks(p));
    if (net <= 0) return null;
    return {
      rate: Math.round(tm.pairs / net * 100) / 100,
      pairs: tm.pairs,
      minutes: Math.round(net * 10) / 10,
      date: tm.last
    };
  }
  /** Record a pull's score once (never twice for the same project), keep
      the top 10 by rate. Returns {entry, madeTop10, rank} or null. */
  function recordScore(p) {
    if (p.scoreId) return null;
    var s = pullScore(p);
    if (!s) return null;
    var list = loadLeaderboard();
    var entry = {
      id: 's' + Date.now() + '_' + Math.floor(Math.random() * 100000),
      projectId: p.id, rate: s.rate, pairs: s.pairs, minutes: s.minutes, date: s.date
    };
    list.push(entry);
    list.sort(function (a, b) { return b.rate - a.rate; });
    var rank = list.indexOf(entry) + 1;
    var madeTop10 = rank >= 1 && rank <= 10;
    list = list.slice(0, 10);
    saveLeaderboard(list);
    p.scoreId = entry.id;
    persist();
    return { entry: entry, madeTop10: madeTop10, rank: rank };
  }
  /** Re-score a finished pull after its breaks changed: update its
      leaderboard entry in place, re-sort, keep the top 10. A score that
      falls out of the top 10 loses its listed entry (the rate line hides,
      and recordScore won't resurrect it while scoreId is set). */
  function refreshScore(p) {
    var s = pullScore(p);
    var list = loadLeaderboard();
    var entry = null;
    list.forEach(function (x) { if (x.id === p.scoreId) entry = x; });
    if (!s) {
      if (entry) saveLeaderboard(list.filter(function (x) { return x !== entry; }));
      p.scoreId = null;
    } else if (entry) {
      entry.rate = s.rate; entry.pairs = s.pairs; entry.minutes = s.minutes;
      list.sort(function (a, b) { return b.rate - a.rate; });
      saveLeaderboard(list.slice(0, 10));
    } else if (!p.scoreId) {
      // No score yet — removing breaks can make an unmeasurable pull
      // measurable, so try recording fresh.
      recordScore(p);
    }
    // else: the score was deleted from the leaderboard on purpose — leave
    // it deleted.
    persist();
    renderComplete(p);
  }

  /** Surgically removes a size's K most recent placements from the log. */
  function removePlacements(p, sizeIdx, k) {
    var remaining = k;
    for (var i = p.placingEvents.length - 1; i >= 0 && remaining > 0; i--) {
      var e = p.placingEvents[i];
      // qtyTransfer records are not placements: never consume or drop them —
      // only an explicit Undo on their size reverts them.
      if (e.size === sizeIdx && !e.qtyTransfer) {
        if (e.count <= remaining) {
          remaining -= e.count;
          p.placingEvents.splice(i, 1);
        } else {
          e.count -= remaining;
          remaining = 0;
        }
      }
    }
  }

  /**
   * Tapping "X out of Y": pure counter correction. Sets placed to the typed
   * value; never cascades — the shortfall cascade lives only in the
   * per-size Done popup.
   */
  function onPlacedTap() {
    if (reviewing) return;
    var p = activeProject();
    var e = p.entries[current];
    var placed = M.replay(p).placedPerSize[current];
    showModal({
      title: tr('Set placed count', 'main'),
      message: tr('{size} — how many are actually placed?', 'main', { size: sizeLabel(e) }),
      input: { value: String(placed), numeric: true },
      rowButtons: true,
      buttons: [
        {
          label: tr('OK', 'main'), primary: true, onClick: function (api) {
            var v = parseInt(api.input.value, 10);
            if (isNaN(v)) return;
            return applyManualEdit(Math.max(0, v));
          }
        },
        { label: tr('Cancel', 'main') }
      ]
    });
  }

  function applyManualEdit(newVal) {
    var p = activeProject();
    var old = M.replay(p).placedPerSize[current];
    if (newVal === old) return;
    var now = Date.now();
    if (newVal > old) {
      p.placingEvents.push({ size: current, count: newVal - old, t: now });
    } else {
      removePlacements(p, current, old - newVal);
    }
    p.timeline.push({ size: current, t: now, text: tr('set {old} → {new} (manual)', 'main', { old: old, new: newVal }) });
    syncDone(p);
    persist();
    renderPlacing();
    // Correcting a FINISHED size past its total: offer the transfer right
    // here. The Done press it used to wait for may never come — the count
    // popup's OK is the whole action for the user — so without this the
    // excess just sits there and nothing ever moves.
    // Returns false when the offer opens, so the count popup's button
    // wrapper doesn't close the offer right after it opens.
    if (p.doneSizes.indexOf(current) >= 0) {
      var needed = p.entries[current].qty;
      var excess = newVal - needed - M.transferredOut(p, current).over;
      if (excess > 0) {
        var target = nextUnfinishedAfter(p, current);
        if (target >= 0) {
          var label = sizeLabel(p.entries[target]);
          showModal({
            title: tr('Extra pairs', 'main'),
            message: tr('You placed {placed}, but {needed} were needed — {excess} extra. Subtract {excess} from {size}?', 'main', { placed: newVal, needed: needed, excess: excess, size: label }),
            rowButtons: true,
            buttons: [
              {
                label: tr('Yes', 'main'), primary: true, onClick: function () {
                  applyTransfer(p, current, target, -excess);
                  syncDone(p);
                  persist();
                  renderPlacing();
                }
              },
              { label: tr('Keep it', 'main') }
            ]
          });
          return false;
        }
      }
    }
  }

  /** Per-size Done: advance, or handle a shortfall / overplacement via popup.
      Transfers aim at the first UNFINISHED size after this one (never a
      finished size), and only the pairs not already moved are offered —
      so pressing Done twice can never transfer the same pair twice. */
  function onSizeDone() {
    if (reviewing) return;
    var p = activeProject();
    var r = M.replay(p);
    var placed = r.placedPerSize[current];
    // The target, not the raw plan: a size prepared ahead already has its
    // shortfall / extra rolled out, so measuring against qty would count
    // the same pairs twice (or silently swallow an extra pair).
    var needed = M.placeTarget(p, current);
    var shortfall = needed - placed;
    var excess = placed - needed;
    if (shortfall > 0) {
      var dest = shortfallDestination(p, current);
      var sfMsg = tr('You only placed {placed} out of {needed}.', 'main', { placed: placed, needed: needed });
      if (dest.kind === 'size') {
        sfMsg += ' ' + tr(shortfall === 1 ? 'The missing 1 will be added to {size}.' : 'The missing {n} will be added to {size}.', 'main', { n: shortfall, size: sizeLabel(p.entries[dest.idx]) });
      } else if (dest.kind === 'create') {
        sfMsg += ' ' + tr(shortfall === 1 ? 'A new size, Any Size, will be added with the missing 1.' : 'A new size, Any Size, will be added with the missing {n}.', 'main', { n: shortfall });
      }
      sfMsg += ' ' + tr('Are you sure?', 'main');
      showModal({
        title: tr('Shortfall?', 'main'),
        message: sfMsg,
        rowButtons: true,
        buttons: [
          { label: tr('Yes', 'main'), primary: true, onClick: function () { acceptShortfall(placed, needed); } },
          { label: tr('No', 'main') }
        ]
      });
    } else if (excess > 0) {
      onOverplacement(placed, needed, excess);
    } else {
      if (p.doneSizes.indexOf(current) < 0) p.doneSizes.push(current);
      current++;
      forwardHistory(p, current - 1, current);
      persist();
      saveCurrent();
      renderPlacing();
    }
  }

  /**
   * Shortfall accepted: the size is done as-is. This size's qty is NEVER
   * rewritten — it keeps showing its true count in red with "(0 left)".
   * The shortfall itself rolls into the first unfinished size after this
   * one (or the Any Size catch-all when none is left), recorded as a
   * count:0 qtyTransfer event in the placing log (replay ignores it) so
   * Undo can revert the transfer exactly.
   * shortOk remembers the confirmation so syncDone doesn't un-mark it.
   */
  function acceptShortfall(placed, needed) {
    var p = activeProject();
    // needed is the adjusted target (placeTarget), so the shortfall is
    // just what's left of it — the rolled-out part is already inside it.
    var shortfall = needed - placed;
    p.shortOk = p.shortOk || {};
    p.shortOk[current] = true;
    if (shortfall > 0) {
      var dest = shortfallDestination(p, current);
      if (dest.kind === 'size') {
        applyTransfer(p, current, dest.idx, shortfall);
      } else if (dest.kind === 'create') {
        // No unfinished size ahead: the leftover pairs get their own
        // catch-all size, created with the shortfall as its count. Its
        // origQty is 0 — the pairs are part of the original total, so the
        // frozen denominator must not count them twice.
        var newIdx = p.entries.length;
        p.entries.push({ waist: 'Any Size', length: '', qty: shortfall, origQty: 0, anySize: true });
        p.placingEvents.push({ size: current, count: 0, t: Date.now(),
          anySizeCreated: newIdx, delta: shortfall });
        p.timeline.push({ size: newIdx, t: Date.now(),
          text: tr(shortfall === 1 ? 'created with 1 pair (shortfall from {size})' : 'created with {n} pairs (shortfall from {size})', 'main', { n: shortfall, size: sizeLabel(p.entries[current]) }) });
      }
      // kind 'none': this IS the Any Size — its pairs have nowhere to go;
      // it just stays done-short.
    }
    if (p.doneSizes.indexOf(current) < 0) p.doneSizes.push(current);
    current++;
    forwardHistory(p, current - 1, current);
    persist();
    saveCurrent();
    renderPlacing();
  }

  /**
   * Overplacement: the user placed more than needed. Offer to subtract the
   * excess from the first unfinished size after this one. No unfinished
   * size ahead: warn and let them keep it.
   */
  function onOverplacement(placed, needed, excess) {
    var p = activeProject();
    var target = nextUnfinishedAfter(p, current);
    if (target < 0) {
      showModal({
        title: tr('Extra pairs', 'main'),
        message: tr("{excess} extra, but there's no next size — the total won't fill boxes evenly.", 'main', { excess: excess }),
        rowButtons: true,
        buttons: [
          {
            label: tr('Keep it', 'main'), primary: true, onClick: function () {
              if (p.doneSizes.indexOf(current) < 0) p.doneSizes.push(current);
              current++;
              forwardHistory(p, current - 1, current);
              persist();
              saveCurrent();
              renderPlacing();
            }
          },
          { label: tr('Fix it', 'main') }
        ]
      });
    } else {
      var nextLabel = sizeLabel(p.entries[target]);
      showModal({
        title: tr('Extra pairs', 'main'),
        message: tr('You placed {placed}, but {needed} were needed — {excess} extra. Subtract {excess} from {size}?', 'main', { placed: placed, needed: needed, excess: excess, size: nextLabel }),
        rowButtons: true,
        buttons: [
          {
            label: tr('Yes', 'main'), primary: true, onClick: function () {
              applyTransfer(p, current, target, -excess);
              if (p.doneSizes.indexOf(current) < 0) p.doneSizes.push(current);
              syncDone(p);
              current++;
              forwardHistory(p, current - 1, current);
              persist();
              saveCurrent();
              renderPlacing();
            }
          },
          { label: tr('Fix it', 'main') }
        ]
      });
    }
  }

  /** Tap the big size text: jump straight to any size's placing screen. */
  function onSizeJump() {
    var p = activeProject();
    var r = M.replay(p);
    var buttons = p.entries.map(function (e, i) {
      var placed = r.placedPerSize[i];
      var needed = placeNeeded(p, i);
      var left = Math.max(0, needed - placed);
      var doneShort = placed < needed && p.doneSizes.indexOf(i) >= 0;
      var yHtml = (e.origQty != null && needed !== e.origQty)
        ? '<span class="yadj">' + needed + '</span>' +
          (e.origQty > 0 ? ' <span class="qorig">' + e.origQty + '</span>' : '')
        : String(needed);
      var jumpLeft = doneShort ? 0 : left;
      var jumpKey = placed === 1
        ? (jumpLeft === 1 ? '{size} — 1 out of {needed} placed (1 left)' : '{size} — 1 out of {needed} placed ({left} left)')
        : (jumpLeft === 1 ? '{size} — {placed} out of {needed} placed (1 left)' : '{size} — {placed} out of {needed} placed ({left} left)');
      var jumpParts = tr(jumpKey, 'main', {
        size: sizeLabel(e), placed: '\u0002', needed: '\u0001', left: jumpLeft
      }).split('\u0001');
      var jumpBefore = jumpParts[0].replace('\u0002',
        placed > needed ? '<span class="over">' + placed + '</span>' : String(placed));
      var html = jumpBefore + yHtml + jumpParts[1];
      return {
        html: html,
        onClick: function () { current = i; saveCurrent(); renderPlacing(); }
      };
    });
    buttons.push({ label: tr('Cancel', 'main') });
    showModal({ title: tr('Jump to size', 'main'), buttons: buttons });
  }

  function onBoxMenu() {
    var p = activeProject();
    var n = M.boxes(p);
    var buttons = [];
    for (var i = 0; i < n; i++) {
      (function (i) {
        buttons.push({ label: tr('Box {n}', 'main', { n: i + 1 }), onClick: function () { showBox(i); } });
      })(i);
    }
    buttons.push({ label: tr('Cancel', 'main') });
    showModal({ title: tr('Pick a box', 'main'), buttons: buttons });
  }

  function onResetPlacing() {
    if (reviewing) return;
    showModal({
      title: tr('Reset placing?', 'main'),
      message: tr('This clears all +1/+5/+10 presses, history and stapling counts for this project. The size list stays.', 'main'),
      rowButtons: true,
      buttons: [
        {
          label: tr('Reset', 'main'), danger: true, onClick: function () {
            var p = activeProject();
            p.placingEvents = [];
            p.timeline = [];
            p.doneSizes = [];
            p.stapled = [];
            current = firstOpenSize(p);
            saveCurrent();
            persist();
            renderPlacing();
          }
        },
        { label: tr('Cancel', 'main') }
      ]
    });
  }

  /* -------------------------------------------------------------- box detail */
  var boxIdx = 0;

  function showBox(i) {
    boxIdx = i;
    renderBox();
    show('box');
  }

  function renderBox() {
    var p = activeProject();
    if (!p) return showProjects();
    var sim = M.simulateLive(p);
    if (boxIdx < 0 || boxIdx >= sim.length) return;
    el('boxTitle').textContent = tr('Box {i} of {n}', 'main', { i: boxIdx + 1, n: sim.length });
    var tb = el('boxRows');
    tb.innerHTML = '';
    sim[boxIdx].forEach(function (si, pos) {
      var e = p.entries[si];
      var rowEl = document.createElement('tr');
      if (pos % 2 === 1) rowEl.className = 'alt';
      var bundle, layer;
      var pFlip = projectFlip(p), pBundles = projectBundles(p);
      if (!pFlip) {
        bundle = '\u2013';
        layer = String(pos + 1);
      } else {
        var bslot = bundleSlot(pos, pBundles);
        if (!bslot) {
          bundle = '\u2013';
          layer = String(pos + 1);
        } else if (bslot.layers === 1 && bslot.isLast) {
          bundle = '\u2013';
          layer = tr('top', 'main');
        } else {
          bundle = bundleDisplayName(bslot.name, 'main');
          layer = String(bslot.layer);
        }
      }
      [String(pos + 1), displaySizeLabel(e.waist, e.length), bundle, layer].forEach(function (v) {
        var td = document.createElement('td');
        td.textContent = v;
        rowEl.appendChild(td);
      });
      tb.appendChild(rowEl);
    });
  }

  /* ---------------------------------------------------------------- stapling */
  var stapleIdx = 0;

  function showStapling() {
    stapleIdx = current;
    refreshStapling();
    el('stapleInput').value = '';
    show('stapling');
  }

  /** Returns Z (remaining to staple); also refreshes the labels. */
  function refreshStapling() {
    var p = activeProject();
    var e = p.entries[stapleIdx];
    var placed = M.replay(p).placedPerSize[stapleIdx];
    var stapled = p.stapled[stapleIdx] || 0;
    var z = Math.max(0, e.qty - placed - stapled);
    el('stapleTitle').textContent = sizeLabel(e);
    el('stapleLine').textContent = tr(z === 1 ? '{placed} out of {qty} placed, 1 left to staple' : '{placed} out of {qty} placed, {left} left to staple', 'main', { placed: placed, qty: e.qty, left: z });
    el('stapleInput').placeholder = String(z);
    return z;
  }

  function recordStaple(n) {
    if (n <= 0) { showPlacing(); return; }
    var p = activeProject();
    while (p.stapled.length <= stapleIdx) p.stapled.push(0);
    p.stapled[stapleIdx] += n;
    p.timeline.push({ size: stapleIdx, t: Date.now(), text: tr(n === 1 ? '1 stapled' : '{n} stapled', 'main', { n: n }) });
    persist();
    showPlacing();
  }

  function onStapleDone() {
    var z = refreshStapling();
    var raw = el('stapleInput').value.trim();
    // Blank (or junk) = assume all remaining.
    var n = raw === '' ? z : parseInt(raw, 10);
    if (isNaN(n)) n = z;
    n = Math.max(0, Math.min(z, n));
    if (n < z) {
      showModal({
        title: tr('Stapling', 'main'),
        message: tr(n === 1 ? 'You stapled 1 out of {total}. Are you sure?' : 'You stapled {n} out of {total}. Are you sure?', 'main', { n: n, total: z }),
        rowButtons: true,
        buttons: [
          { label: tr('Yes', 'main'), primary: true, onClick: function () { recordStaple(n); } },
          { label: tr('No', 'main') }
        ]
      });
    } else {
      recordStaple(n);
    }
  }

  /* ---------------------------------------------------------------- settings */
  // Two modes: 'defaults' (from the main menu — edits what new projects start
  // with) and 'project' (from inside a project — edits that project's own
  // pairs/bundles/flipping; app-wide prefs stay global in both modes).
  function showSettings(mode, project) {
    if (mode) settingsCtx = { mode: mode, project: project || null };
    renderSettings();
    updateInstallBtn();
    show('settings');
  }
  /* PWA install: service worker for offline, beforeinstallprompt for the
     native install dialog, iOS/manual fallback instructions. */
  var installPromptEvt = null;
  function isStandalone() {
    var nav = window.navigator || {};
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      nav.standalone === true;
  }
  function updateInstallBtn() {
    var w = el('installWrap');
    if (w) w.style.display = isStandalone() ? 'none' : '';
  }

  /* Check for updates, same pattern as Pantser's Info-screen button: read
     the live version straight from the served app.js (cache-busted, so the
     answer is about the server, not this device), pull a new service
     worker if there is one, and offer a restart when an update is ready.
     States live in updState so re-rendering Settings never loses them. */
  var updState = 'idle'; // 'idle' | 'checking' | 'ready'
  var updLatest = null;

  function renderUpdate() {
    var btn = el('checkUpdatesBtn'), st = el('updateStatus');
    if (!btn) return;
    if (updState === 'checking') {
      btn.disabled = true;
      btn.textContent = tr('Checking…', 'app');
    } else if (updState === 'ready') {
      btn.disabled = false;
      btn.textContent = tr('Restart to update', 'app');
      if (st) st.textContent = tr('Update available', 'app') + (updLatest ? ' (v' + updLatest + ')' : '');
    } else {
      btn.disabled = false;
      btn.textContent = tr('Check for updates', 'app');
    }
  }

  function checkForUpdates() {
    var st = el('updateStatus');
    var nav = (typeof navigator !== 'undefined') ? navigator : {};
    if (!('serviceWorker' in nav)) {
      if (st) st.textContent = tr('Update checking isn’t available here.', 'app');
      return;
    }
    updState = 'checking';
    renderUpdate();
    if (st) st.textContent = '';
    var netFailed = false;
    nav.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) throw new Error('no registration');
      return fetch('js/app.js?u=' + Date.now(), { cache: 'no-store' }).then(function (res) {
        if (res && res.ok) {
          return res.text().then(function (txt) {
            var m = txt.match(/APP_VERSION = '([^']+)'/);
            return { reg: reg, latest: m ? m[1] : null };
          });
        }
        netFailed = true;
        return { reg: reg, latest: null };
      }).catch(function () {
        netFailed = true;
        return { reg: reg, latest: null };
      }).then(function (r) {
        return r.reg.update().then(function () { return r; });
      });
    }).then(function (r) {
      /* If a new worker appeared, wait until it has installed (it then
         activates itself) so the restart lands on the new version. */
      var w = r.reg.installing || r.reg.waiting;
      function finish() {
        if ((r.latest && r.latest !== APP_VERSION) || w) {
          updLatest = r.latest;
          updState = 'ready';
          renderUpdate();
        } else if (netFailed) {
          updState = 'idle';
          renderUpdate();
          if (st) st.textContent = tr('Couldn’t check for updates.', 'app');
        } else {
          updState = 'idle';
          renderUpdate();
          if (st) st.textContent = tr('You’re up to date (v{version})', 'app', { version: APP_VERSION });
        }
      }
      if (w && w.state !== 'installed' && w.state !== 'activated') {
        var done = false;
        var to = setTimeout(function () { if (!done) { done = true; finish(); } }, 8000);
        w.addEventListener('statechange', function () {
          if (!done && (w.state === 'installed' || w.state === 'activated')) {
            done = true; clearTimeout(to); finish();
          }
        });
        if (w.state === 'installed' || w.state === 'activated') {
          done = true; clearTimeout(to); finish();
        }
      } else {
        finish();
      }
    }).catch(function () {
      updState = 'idle';
      renderUpdate();
      if (st) st.textContent = tr('Couldn’t check for updates.', 'app');
    });
  }

  function onUpdateButton() {
    if (updState === 'ready') {
      try { location.reload(); } catch (e) {}
      return;
    }
    if (updState !== 'checking') checkForUpdates();
  }
  function onInstallApp() {
    if (installPromptEvt) {
      installPromptEvt.prompt();
      if (installPromptEvt.userChoice) {
        installPromptEvt.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') installPromptEvt = null;
          updateInstallBtn();
        }).catch(function () {});
      }
    } else if (/iphone|ipad|ipod/i.test((window.navigator || {}).userAgent || '')) {
      showModal({
        title: tr('Install the app', 'app'),
        message: tr('Tap Share, then "Add to Home Screen". It opens full-screen and works offline.', 'app'),
        buttons: [{ label: tr('Got it', 'app'), primary: true }]
      });
    } else {
      showModal({
        title: tr('Install the app', 'app'),
        message: tr('Use your browser’s menu → "Install app" or "Add to Home Screen". It opens full-screen and works offline.', 'app'),
        buttons: [{ label: tr('Got it', 'app'), primary: true }]
      });
    }
  }

  function renderSettings() {
    var t = settingsTarget();
    var isProj = settingsCtx.mode === 'project' && !!settingsCtx.project;
    var locked = isProj && !!settingsCtx.project.locked;
    el('settingsTitle').textContent = isProj ? tr('Project settings', 'app') : tr('Settings', 'app');
    el('projectSectionLabel').textContent = isProj ? tr('This project', 'app') : tr('Defaults for new projects', 'app');
    el('settingsDisclaimer').textContent = !isProj
      ? tr('Changing these settings will affect new projects, not current ones.', 'app')
      : (locked
        ? tr('These were locked in with the project.', 'app')
        : tr('Changing these settings will affect this project only.', 'app'));
    var sp = el('setPairs');
    sp.value = t.pairsPerBox;
    sp.disabled = locked;
    var ft = el('setFlipToggle');
    ft.textContent = t.flippingEnabled ? tr('On', 'app') : tr('Off', 'app');
    ft.classList.toggle('on', t.flippingEnabled);
    ft.disabled = locked;
    el('manageBundlesWrap').style.display = t.flippingEnabled ? '' : 'none';
    el('manageBundlesBtn').disabled = locked;
    el('qCount').textContent = settings.quickAdds.length;
    el('languageBtn').textContent = settings.language === 'es' ? 'Español' : 'English';
    renderQuickAddInputs();
    var dt = el('setDarkToggle');
    dt.textContent = settings.darkMode ? tr('On', 'app') : tr('Off', 'app');
    dt.classList.toggle('on', settings.darkMode);
    el('scaleVal').textContent = Math.round(settings.uiScale * 100) + '%';
    el('padScaleVal').textContent = Math.round(settings.padScale * 100) + '%';
    // The pad-height scaler only appears while the number pad is showing —
    // settings opened from the entry screen.
    el('padScaleWrap').style.display = settingsReturn === 'entry' ? '' : 'none';
    el('resetWrap').style.display = locked ? 'none' : '';
    // Breaks are app-global, not per-project — hide them on a project's
    // settings screen.
    el('breaksWrap').style.display = isProj ? 'none' : '';
    renderBreakRows();
    // Share project only makes sense with a project open.
    el('shareProjectWrap').style.display = isProj ? '' : 'none';
    // "Reset project" only for a finished regular-pull project: wipe the
    // placing, keep the plan and the lock.
    var rp = settingsCtx.project;
    var finished = isProj && rp && rp.mode !== 'straight' &&
      (rp.entries || []).length > 0 &&
      (rp.doneSizes || []).length >= rp.entries.length;
    el('resetProjectWrap').style.display = finished ? '' : 'none';
    renderUpdate();
  }
  /* ------------------------------------------------------ advanced settings
   * A separate screen under Settings for the things only alex (and Nova)
   * touch: the photo processing engine and the experimental-features
   * toggle. Reached from Settings; Back returns to Settings. */
  function showAdvanced() {
    renderAdvanced();
    show('advanced');
  }
  function renderAdvanced() {
    var b = el('scanEngineBtn');
    b.textContent = settings.scanEngine === 'wasm' ? 'WebAssembly' : 'WebGPU';
    el('scanEngineSub').textContent = paddleBackendUsed
      ? (paddleBackendUsed === 'webgpu'
        ? tr('WebGPU is running the reader on this phone.', 'app')
        : tr('WebGPU wasn’t available on this phone, so WebAssembly is running the reader.', 'app'))
      : tr('WebGPU uses the phone’s graphics chip and is faster on most phones; WebAssembly works everywhere.', 'app');
    var aw = el('setAwakeToggle');
    aw.textContent = settings.keepAwake ? tr('On', 'app') : tr('Off', 'app');
    aw.classList.toggle('on', settings.keepAwake);
    el('awakeSub').textContent = wakeLockSupported()
      ? tr("The screen stays on while you're placing.", 'app')
      : tr('Wake lock isn’t supported on this browser.', 'app');
    var xt = el('setExperimentalToggle');
    xt.textContent = settings.experimental ? tr('On', 'app') : tr('Off', 'app');
    xt.classList.toggle('on', settings.experimental);
    el('spanishScopeBtn').textContent = settings.spanishScope === 'main'
      ? 'Main / Principal' : 'Whole / Toda';
  }
  function showLanguageChooser() {
    var cur = settings.language;
    showModal({
      title: 'Language / Idioma',
      message: 'Choose the app language. / Elige el idioma de la app.',
      buttons: [
        { label: 'English' + (cur === 'en' ? ' \u2713' : ''), primary: cur === 'en',
          onClick: function () { setLanguage('en'); } },
        { label: 'Español' + (cur === 'es' ? ' \u2713' : ''), primary: cur === 'es',
          onClick: function () { setLanguage('es'); } },
        { label: 'Cancel / Cancelar' }
      ]
    });
  }
  function setLanguage(language) {
    settings.language = language === 'es' ? 'es' : 'en';
    saveSettings();
    renderSettings();
    toast(settings.language === 'es' ? 'Idioma: Español' : 'Language: English');
  }
  function showSpanishScopeChooser() {
    var cur = settings.spanishScope;
    showModal({
      title: 'Spanish coverage / Alcance del español',
      message: 'Main workflow translates the work screens and leaves Settings, Advanced, Modules, Benchmark, and Leaderboard in English. Whole app translates everything. / Flujo principal traduce las pantallas de trabajo y deja Configuración, Avanzado, Módulos, Benchmark y Mejores tiempos en inglés. Toda la app traduce todo.',
      buttons: [
        { label: 'Main workflow / Flujo principal' + (cur === 'main' ? ' \u2713' : ''),
          primary: cur === 'main', onClick: function () { setSpanishScope('main'); } },
        { label: 'Whole app / Toda la app' + (cur === 'whole' ? ' \u2713' : ''),
          primary: cur === 'whole', onClick: function () { setSpanishScope('whole'); } },
        { label: 'Cancel / Cancelar' }
      ]
    });
  }
  function setSpanishScope(scope) {
    settings.spanishScope = scope === 'main' ? 'main' : 'whole';
    saveSettings();
    renderAdvanced();
    toast(settings.spanishScope === 'main'
      ? 'Español: flujo principal' : 'Español: toda la app');
  }
  /* ---------------------------------------------------------- wake lock
   * Keep the screen on while placing, when the toggle is on. The
   * browser releases the lock when the app hides, so coming back
   * re-asks for it; leaving the placing screen releases it. */
  var wakeLockObj = null; // the held screen wake lock, or null
  function wakeLockSupported() {
    try {
      var nav = (typeof window !== 'undefined' && window.navigator) || {};
      return !!(nav.wakeLock && nav.wakeLock.request);
    } catch (e) { return false; }
  }
  function applyWakeLock() {
    var want = settings.keepAwake && currentView === 'placing' &&
      typeof document !== 'undefined' && document.visibilityState !== 'hidden';
    if (!want || !wakeLockSupported()) { releaseWakeLock(); return; }
    if (wakeLockObj) return;
    try {
      var req = window.navigator.wakeLock.request('screen');
      if (req && req.then) {
        req.then(function (lock) {
          /* The grant can land after he already left placing — release
             it straight away instead of holding it behind his back. */
          if (currentView !== 'placing' || !settings.keepAwake) {
            if (lock && lock.release) { try { lock.release(); } catch (e) {} }
            return;
          }
          wakeLockObj = lock;
          if (lock && lock.addEventListener) {
            lock.addEventListener('release', function () { wakeLockObj = null; });
          }
        }).catch(function () { wakeLockObj = null; });
      }
    } catch (e) { wakeLockObj = null; }
  }
  function releaseWakeLock() {
    if (wakeLockObj) {
      var lock = wakeLockObj;
      wakeLockObj = null;
      if (lock.release) { try { lock.release(); } catch (e) {} }
    }
  }
  function showEngineChooser() {
    var cur = settings.scanEngine;
    showModal({
      title: tr('Photo processing engine', 'app'),
      message: tr('How the text reader runs. WebGPU uses the phone’s graphics chip and is faster on most phones; WebAssembly runs on one CPU core and works everywhere. If WebGPU doesn’t work on this phone, the app falls back to WebAssembly on its own.', 'app'),
      buttons: [
        { label: 'WebGPU' + (cur === 'webgpu' ? ' \u2713' : ''), primary: cur === 'webgpu', onClick: function () { setScanEngine('webgpu'); } },
        { label: 'WebAssembly' + (cur === 'wasm' ? ' \u2713' : ''), primary: cur === 'wasm', onClick: function () { setScanEngine('wasm'); } },
        { label: tr('Cancel', 'app') }
      ]
    });
  }
  function setScanEngine(engine) {
    settings.scanEngine = engine;
    saveSettings();
    paddleOcrPromise = null; // the next scan loads the engine fresh
    paddleBackendUsed = null;
    renderAdvanced();
    toast(engine === 'webgpu' ? tr('Photo engine: WebGPU', 'app') : tr('Photo engine: WebAssembly', 'app'));
  }

  /* ------------------------------------------------------------- modules
   * Settings > Advanced settings > Modules: the scanner engines, each
   * re-installable on its own. A reinstall re-downloads that module's
   * files fresh from the server (bypassing every cache), checks each
   * file arrived whole, and swaps it into the offline cache — so a
   * half-downloaded or stale copy gets repaired without touching the
   * rest of the app. The text reader's in-memory engine is dropped
   * after its reinstall, so the next scan runs on the fresh files;
   * the QR scripts are re-loaded the same way. */
  var MODULES = [
    {
      id: 'paddleocr',
      name: 'PaddleOCR',
      short: 'Text reader',
      desc: 'Reads the printed sheet photos into sizes and quantities. The reader itself, its two text models, and the number-crunching files it runs on.',
      files: [
        { path: 'js/paddleocr/paddleocr.min.js', label: 'Reader' },
        { path: 'js/paddleocr/tiny_det.tar', label: 'Text detection model' },
        { path: 'js/paddleocr/tiny_rec.tar', label: 'Text recognition model' },
        { path: 'js/ort/ort-wasm-simd-threaded.jsep.mjs', label: 'Number-crunching (graphics chip)' },
        { path: 'js/ort/ort-wasm-simd-threaded.jsep.wasm', label: 'Number-crunching data (graphics chip)' },
        { path: 'js/ort/ort-wasm-simd-threaded.mjs', label: 'Number-crunching (CPU)' },
        { path: 'js/ort/ort-wasm-simd-threaded.wasm', label: 'Number-crunching data (CPU)' }
      ],
      onInstalled: function () {
        paddleOcrPromise = null; // the next scan builds a fresh engine
        paddleBackendUsed = null;
      }
    },
    {
      id: 'qr',
      name: 'QR code scanner',
      short: 'QR reader + maker',
      desc: 'Reads project QR codes from the camera, and makes the QR code when you share a project.',
      files: [
        { path: 'js/jsQR.min.js', label: 'QR reader' },
        { path: 'js/qrcode.min.js', label: 'QR maker' }
      ],
      onInstalled: function () { reloadQrScripts(); }
    }
  ];
  function moduleById(id) {
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].id === id) return MODULES[i];
    return null;
  }
  var currentModuleId = null;
  /** One module's reinstall state, keyed by module id: the detail view
      renders from it, so leaving mid-install and coming back still
      shows live progress. */
  var installStates = {};
  function installState(mod) {
    return installStates[mod.id] || (installStates[mod.id] = {
      phase: 'idle', // idle | installing | done | error
      fileIdx: 0, fileTotal: mod.files.length, fileLabel: '',
      filePct: 0, message: ''
    });
  }
  /** Put fresh bytes into the service worker's cache under the file's
      normal address, and drop the cache-busting copy the download left
      behind. No service worker cache (or none found) -> nothing to
      swap; the file still loads from the network next time. */
  function swapIntoCache(url, bustUrl, blob, type) {
    if (typeof caches === 'undefined') return Promise.resolve(false);
    return caches.keys().then(function (keys) {
      var name = null;
      keys.forEach(function (k) { if (k.indexOf('jeansmixing-') === 0) name = k; });
      if (!name) return false;
      return caches.open(name).then(function (c) {
        var headers = {};
        if (type) headers['Content-Type'] = type;
        return c.put(url, new Response(blob, { headers: headers })).then(function () {
          return c.delete(bustUrl).catch(function () {});
        }).then(function () { return true; });
      });
    }).catch(function () { return false; });
  }
  /** Download one file fresh (bypassing every cache) with progress,
      then swap it into the offline cache under its normal address.
      The old copy is only replaced once the fresh one arrived whole,
      so a failed download leaves the module working. The download
      goes through a cache-busting address — the service worker would
      otherwise serve the stale cached copy and call it fresh. */
  function reinstallFile(file, onChunk) {
    if (typeof fetch === 'undefined') return Promise.reject(new Error('fetch unavailable'));
    var v = '?v=web-v' + APP_VERSION;
    var url = appBaseUrl() + file.path + v;
    var bust = url + '&reinstall=' + Date.now() + Math.floor(Math.random() * 1000);
    return fetch(bust).then(function (resp) {
      if (!resp.ok) throw new Error('download failed: ' + resp.status);
      /* GitHub Pages compresses every file in transit (Content-Encoding:
         gzip), so the Content-Length is the COMPRESSED size while the
         blob the browser hands back is the DECOMPRESSED size — the two
         can never match, and comparing them failed every reinstall on
         live at the very first file (it worked on localhost only
         because that server doesn't compress). When the response is
         encoded the size is unknowable from the headers, so the total
         is 0 and stream completion is the integrity signal instead: a
         cut-short download throws while reading. */
      var encoded = !!resp.headers.get('Content-Encoding');
      var total = encoded ? 0 : (parseInt(resp.headers.get('Content-Length') || '0', 10) || 0);
      var type = resp.headers.get('Content-Type') || '';
      if (!resp.body || !resp.body.getReader) {
        return resp.blob().then(function (blob) {
          onChunk(blob.size, total || blob.size);
          return { blob: blob, total: total || blob.size, type: type };
        });
      }
      var reader = resp.body.getReader();
      var chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return { blob: new Blob(chunks), total: total || got, type: type };
          chunks.push(r.value);
          got += r.value.length;
          onChunk(got, total);
          return pump();
        });
      }
      return pump();
    }).then(function (got) {
      if (got.total && got.blob.size !== got.total) throw new Error('download cut short');
      return swapIntoCache(url, bust, got.blob, got.type).then(function () { return got.blob.size; });
    });
  }
  /** Reinstall a whole module, file by file, reporting progress into
      its install state (the detail view renders it live). A file that
      fails stops the reinstall; files already swapped stay swapped,
      files not yet started keep their old copies. */
  function reinstallModule(mod) {
    var st = installState(mod);
    if (st.phase === 'installing') return Promise.resolve(false);
    st.phase = 'installing'; st.fileIdx = 0; st.filePct = 0; st.message = tr('Starting…', 'app');
    renderModule();
    var chain = Promise.resolve();
    mod.files.forEach(function (file, i) {
      chain = chain.then(function () {
        st.fileIdx = i + 1; st.fileLabel = file.label; st.filePct = 0;
        st.message = tr('Downloading {file} ({i} of {total})…', 'app', { file: tr(file.label, 'app'), i: i + 1, total: mod.files.length });
        renderModule();
        return reinstallFile(file, function (got, total) {
          st.filePct = total ? Math.min(100, Math.round(got / total * 100)) : 0;
          /* No total when the host compresses the file (see
             reinstallFile) — show the file count without a fake %. */
          st.message = total
            ? tr('Downloading {file} ({i} of {total}) — {pct}%', 'app', { file: tr(file.label, 'app'), i: i + 1, total: mod.files.length, pct: st.filePct })
            : tr('Downloading {file} ({i} of {total})…', 'app', { file: tr(file.label, 'app'), i: i + 1, total: mod.files.length });
          renderModule();
        });
      });
    });
    return chain.then(function () {
      try { if (mod.onInstalled) mod.onInstalled(); } catch (e) {}
      st.phase = 'done'; st.filePct = 100;
      st.message = tr('Installed ✓ — ready to use. The next scan runs on the fresh files.', 'app');
      renderModule();
      return true;
    }).catch(function (e) {
      st.phase = 'error';
      st.message = tr('Couldn’t finish — {file} didn’t download. Check you’re online and try again.', 'app', { file: st.fileLabel ? tr(st.fileLabel, 'app') : tr('a file', 'app') });
      renderModule();
      return false;
    });
  }
  /** Reload the QR scripts from the (just reinstalled) cached files, so
      the fresh copies are the ones running — without dropping the old
      globals first, so a failed reload leaves the working ones in
      place. */
  function reloadQrScripts() {
    try {
      delete scriptCache[QR_READ_SRC];
      delete scriptCache[QR_GEN_SRC];
      [QR_READ_SRC, QR_GEN_SRC].forEach(function (src) {
        try {
          var tags = document.querySelectorAll('script[src="' + src + '"]');
          for (var i = 0; i < tags.length; i++) {
            if (tags[i].parentNode) tags[i].parentNode.removeChild(tags[i]);
          }
        } catch (e) {}
      });
      loadScript(QR_READ_SRC);
      loadScript(QR_GEN_SRC);
    } catch (e) {}
  }
  /** The module list: one block per module — name, what it does, and
      its live status (which engine the reader runs on, or whether a
      reinstall finished). */
  function moduleStatusLine(mod) {
    var st = installState(mod);
    if (st.phase === 'installing') return tr('Installing… {pct}%', 'app', { pct: st.filePct || 0 });
    if (st.phase === 'done') return tr('Reinstalled ✓', 'app');
    if (st.phase === 'error') return tr('Reinstall failed — tap to try again', 'app');
    if (mod.id === 'paddleocr') {
      return paddleBackendUsed
        ? (paddleBackendUsed === 'webgpu' ? tr('Running on WebGPU', 'app') : tr('Running on WebAssembly', 'app'))
        : tr('Not loaded yet — loads on the first scan', 'app');
    }
    return tr('Ready', 'app');
  }
  function showModules() { renderModules(); show('modules'); }
  function renderModules() {
    var list = el('moduleList');
    if (!list) return;
    list.innerHTML = '';
    MODULES.forEach(function (mod) {
      var wrap = document.createElement('div');
      wrap.className = 'btn-col';
      var btn = document.createElement('button');
      btn.textContent = tr(mod.name, 'app');
      btn.onclick = function () { showModule(mod.id); };
      var sub = document.createElement('div');
      sub.className = 'sub';
      sub.style.marginTop = '0.25rem';
      sub.textContent = tr(mod.short, 'app') + ' — ' + moduleStatusLine(mod);
      wrap.appendChild(btn);
      wrap.appendChild(sub);
      list.appendChild(wrap);
    });
  }
  function showModule(id) {
    currentModuleId = id;
    show('module');
    renderModule();
  }
  /** The module detail: what it is, its files, its options, and the
      Reinstall button with live progress. Re-renders from the install
      state, so an install running in the background keeps showing. */
  function renderModule() {
    var mod = moduleById(currentModuleId);
    if (!mod || currentView !== 'module') return;
    el('moduleTitle').textContent = tr(mod.name, 'app');
    el('moduleDesc').textContent = tr(mod.desc, 'app');
    var filesEl = el('moduleFiles');
    filesEl.innerHTML = '';
    mod.files.forEach(function (f) {
      var row = document.createElement('div');
      row.className = 'mod-file';
      var lab = document.createElement('div');
      lab.className = 'set-label';
      lab.textContent = tr(f.label, 'app');
      var path = document.createElement('div');
      path.className = 'sub';
      path.textContent = f.path;
      row.appendChild(lab);
      row.appendChild(path);
      filesEl.appendChild(row);
    });
    var optsEl = el('moduleOptions');
    optsEl.innerHTML = '';
    if (mod.id === 'paddleocr') {
      var row = document.createElement('div');
      row.className = 'set-row';
      var left = document.createElement('div');
      var lab = document.createElement('div');
      lab.className = 'set-label';
      lab.textContent = tr('Tilt correction', 'app');
      var sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = tr('Straightens tilted sheet photos before reading them. Turn it off to use the old flat reading.', 'app');
      left.appendChild(lab);
      left.appendChild(sub);
      var btn = document.createElement('button');
      btn.className = 'toggle' + (tiltCorrectionOn() ? ' on' : '');
      btn.textContent = tiltCorrectionOn() ? tr('On', 'app') : tr('Off', 'app');
      btn.onclick = function () {
        settings.modules.paddleocr.tiltCorrection = !tiltCorrectionOn();
        saveSettings();
        renderModule();
        toast(tiltCorrectionOn() ? tr('Tilt correction on', 'app') : tr('Tilt correction off', 'app'));
      };
      row.appendChild(left);
      row.appendChild(btn);
      optsEl.appendChild(row);
    }
    var st = installState(mod);
    var btn = el('moduleReinstall');
    btn.disabled = st.phase === 'installing';
    btn.textContent = st.phase === 'installing' ? tr('Installing…', 'app') : tr('Reinstall', 'app');
    var wrap = el('moduleProgressWrap');
    if (st.phase === 'idle') {
      wrap.style.display = 'none';
    } else {
      wrap.style.display = '';
      el('moduleStatus').textContent = st.message;
      var overall = st.fileTotal
        ? Math.min(100, Math.round(((st.fileIdx - 1) + st.filePct / 100) / st.fileTotal * 100))
        : st.filePct;
      if (st.phase === 'done') overall = 100;
      el('moduleProgressBar').style.width = overall + '%';
    }
  }

  /* ------------------------------------------------------------ benchmark
   * Settings > Advanced settings > Benchmark: time the text reader on
   * this phone. alex picks the processor (WebGPU, WebAssembly, or
   * both), picks a photo or uses the default test sheet, and the run
   * reads it five times per processor — one lucky run can't flatter
   * the number. The log lists every run plus the average, fastest
   * and slowest, and stays saved so he can copy it and show Nova.
   * The benchmark creates its OWN engine straight from
   * createPaddleOcr — no fallback, so a WebGPU that can't start is
   * reported as a failure instead of silently timing WebAssembly
   * under WebGPU's name — and it never touches the scanner's cached
   * engine, so the next real scan still uses his chosen processor. */
  var BENCH_LOG_KEY = 'jm_benchmark_log_v1';
  var BENCH_RUNS = 5;
  /** The default test sheet, drawn in code so no photo is needed:
      8 sizes, 351 pairs — the ground truth is known, so the log can
      say the read was exact, not just fast. */
  var BENCH_SHEET = [
    ['28x30', 14], ['30x30', 22], ['32x30', 58], ['32x32', 94],
    ['34x32', 43], ['36x30', 68], ['38x30', 27], ['40x32', 25]
  ];
  var benchBackend = null; // 'webgpu' | 'wasm' | 'both' — null = his current engine
  var benchFile = null; // a picked photo Blob, or null for the default sheet
  var benchFileName = '';
  var benchRunning = false;
  var benchState = null; // {phase, backend, run, total} — renders live progress
  var benchLogText = '';
  function benchBackendChoice() {
    return benchBackend || (settings.scanEngine === 'wasm' ? 'wasm' : 'webgpu');
  }
  function benchSheetTotal() {
    return BENCH_SHEET.reduce(function (s, r) { return s + r[1]; }, 0);
  }
  function benchNow() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }
  function benchSecs(ms) { return (ms / 1000).toFixed(2) + 's'; }
  function benchStats(times) {
    var sum = 0, min = Infinity, max = -Infinity;
    times.forEach(function (t) { sum += t; if (t < min) min = t; if (t > max) max = t; });
    return { avg: sum / times.length, min: min, max: max };
  }
  /** Draw the default test sheet on a canvas and hand back its photo
      as a Blob, the same shape the scanner feeds the engine. */
  function makeBenchmarkSheetBlob() {
    return new Promise(function (resolve, reject) {
      try {
        var c = document.createElement('canvas');
        /* 800 wide so the quantities sit ~200px right of the sizes —
           the lookup only pairs a number within 300px of its size. */
        c.width = 800; c.height = 720;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#000000';
        ctx.font = 'bold 56px monospace';
        ctx.textBaseline = 'middle';
        BENCH_SHEET.forEach(function (row, i) {
          var y = 80 + i * 80;
          ctx.textAlign = 'left';
          ctx.fillText(row[0], 60, y);
          ctx.textAlign = 'right';
          ctx.fillText(String(row[1]), 500, y);
        });
        if (!c.toBlob) return reject(new Error('this browser can’t make the test sheet'));
        c.toBlob(function (b) {
          b ? resolve(b) : reject(new Error('could not make the test sheet'));
        }, 'image/png');
      } catch (e) { reject(e); }
    });
  }
  /** One processor, five reads: load the engine (timed, no fallback),
      then read the photo five times (each timed). Returns the lines
      for the log; a processor that won't start gets a failure line
      instead of a silent detour. */
  /** Error codes for the benchmark log, so a pasted log says exactly
      what happened without a follow-up question: E-LOAD the engine
      couldn't start, E-READ a read threw, E-NO-TEXT the engine
      returned no text at all, E-NO-MATCH it saw text but no sizes. */
  function benchDetailLines(items) {
    /* What the reader saw on run 1, and what the lookup made of it —
       the raw text bits (with positions, so a tilted row shows up),
       then the sizes it matched and the rows it flagged, with why.
       Only run 1 gets the detail; runs 2–5 are for timing. */
    var lines = [];
    var s = ScanParse.summarizePage(items, { tilt: tiltCorrectionOn() });
    var merged = ScanParse.lookupPages([items], { tilt: tiltCorrectionOn() });
    var flagged = merged.rows.filter(function (r) { return r.flag === 'unreadable' || r.flag === 'guessed'; });
    lines.push('  ' + tr('Read as: {found} sizes, {total} pairs; sizes seen: {seen}; rows needing attention: {flagged}', 'app', { found: s.found, total: s.total, seen: s.sizesSeen, flagged: flagged.length }));
    flagged.forEach(function (r) {
      var label = displaySizeLabel(r.waist, r.length);
      if (r.flag === 'unreadable') lines.push('    ' + tr('{size} — unreadable (size seen, no number beside it)', 'app', { size: label }));
      else lines.push('    ' + tr("{size} — guessed (read as '{raw}' — check it)", 'app', { size: label, raw: r.raw }));
    });
    lines.push('  ' + tr(items.length === 1 ? 'What the reader saw (1 text bit):' : 'What the reader saw ({n} text bits):', 'app', { n: items.length }));
    if (!items.length) {
      lines.push('    ' + tr('(no text at all — the engine returned an empty list)', 'app'));
      return lines;
    }
    var shown = items.slice(0, 150);
    shown.forEach(function (it) {
      var pos = '';
      var p = it.poly || [];
      if (p.length) {
        var xs = p.map(function (pt) { return pt[0]; });
        var ys = p.map(function (pt) { return pt[1]; });
        pos = ' (' + Math.round(Math.min.apply(null, xs)) + ',' + Math.round(Math.min.apply(null, ys)) + ')';
      }
      lines.push('    \'' + it.text + '\'' + pos);
    });
    if (items.length > shown.length) lines.push('    ' + tr('…and {n} more text bits', 'app', { n: items.length - shown.length }));
    return lines;
  }
  function benchPhotoSize(blob) {
    /* The photo's pixel size, for the log header — a 1536×2048 camera
       shot and an 800×720 drawn sheet are different beasts, and the
       size is the first thing that explains a slow or blind read. */
    return new Promise(function (resolve) {
      try {
        var img = new Image();
        var url = URL.createObjectURL(blob);
        img.onload = function () {
          try { URL.revokeObjectURL(url); } catch (e) {}
          resolve({ w: img.naturalWidth || 0, h: img.naturalHeight || 0 });
        };
        img.onerror = function () { try { URL.revokeObjectURL(url); } catch (e) {} resolve(null); };
        img.src = url;
      } catch (e) { resolve(null); }
    });
  }
  function benchRunBackend(backend, blob) {
    var label = backend === 'webgpu' ? 'WebGPU' : 'WebAssembly';
    benchState = { phase: 'loading', backend: label, run: 0, total: BENCH_RUNS };
    renderBenchmark();
    var t0 = benchNow();
    return ensurePaddle().then(function (ok) {
      if (!ok) throw new Error('could not load the text reader');
      return createPaddleOcr(backend);
    }).then(function (ocr) {
      var loadMs = benchNow() - t0;
      var lines = [tr('Engine: {engine} — loaded in {seconds}s', 'app', { engine: label, seconds: (loadMs / 1000).toFixed(2) })];
      var times = [], codes = [], good = 0, detailItems = null, detailRun = 0, completedItems = null, completedRun = 0, i = 0;
      function one() {
        if (i >= BENCH_RUNS) {
          if (times.length) {
            var st = benchStats(times);
            lines.push('  ' + tr('Average: {avg}s (fastest {min}s, slowest {max}s)', 'app', {
              avg: (st.avg / 1000).toFixed(2), min: (st.min / 1000).toFixed(2), max: (st.max / 1000).toFixed(2)
            }));
          } else {
            lines.push('  ' + tr('Average: no runs finished — every read failed (E-READ).', 'app'));
          }
          var noText = codes.filter(function (c) { return c === 'E-NO-TEXT'; }).length;
          var noMatch = codes.filter(function (c) { return c === 'E-NO-MATCH'; }).length;
          var readErr = codes.filter(function (c) { return c === 'E-READ'; }).length;
          if (noText === BENCH_RUNS) lines.push('  ' + tr('Verdict: {engine} saw no text at all in {n}/{total} runs (E-NO-TEXT) — the reader is blind on this photo with this processor. Try the other processor.', 'app', { engine: label, n: BENCH_RUNS, total: BENCH_RUNS }));
          else if (noMatch === BENCH_RUNS) lines.push('  ' + tr('Verdict: {engine} saw text in every run but matched no sizes (E-NO-MATCH) — the sheet may be laid out differently than the one it expects.', 'app', { engine: label }));
          else if (readErr === BENCH_RUNS) lines.push('  ' + tr('Verdict: {engine} failed to read in every run (E-READ) — the reader itself is erroring, not the photo.', 'app', { engine: label }));
          else if (good === BENCH_RUNS) lines.push('  ' + tr('Verdict: {engine} read the sheet cleanly in {n}/{total} runs.', 'app', { engine: label, n: BENCH_RUNS, total: BENCH_RUNS }));
          else {
            /* Mixed: say 0-bit and decode-fail separately instead of
               lumping them into 'found nothing in the rest'. */
            var parts = [];
            if (good) parts.push(tr('read sizes in {n}/{total} runs', 'app', { n: good, total: BENCH_RUNS }));
            if (noText) parts.push(tr('saw no text in {n}/{total} runs (E-NO-TEXT)', 'app', { n: noText, total: BENCH_RUNS }));
            if (noMatch) parts.push(tr('matched no sizes in {n}/{total} runs (E-NO-MATCH)', 'app', { n: noMatch, total: BENCH_RUNS }));
            if (readErr) parts.push(tr('failed to read in {n}/{total} runs (E-READ)', 'app', { n: readErr, total: BENCH_RUNS }));
            lines.push('  ' + tr('Verdict: {engine} {parts} — the read is flaky on this photo with this processor.', 'app', { engine: label, parts: parts.join(spanishOn('app') ? ' y ' : ' and ') }));
          }
          if (detailItems !== null) {
            lines.push('  ' + tr('Details (run {n}):', 'app', { n: detailRun }));
            lines = lines.concat(benchDetailLines(detailItems));
          } else if (completedItems !== null) {
            lines.push('  ' + tr('Details (run {n}):', 'app', { n: completedRun }));
            lines = lines.concat(benchDetailLines(completedItems));
          } else {
            lines.push('  ' + tr('Details:', 'app'));
            lines.push('    ' + tr('(every read failed — nothing to show)', 'app'));
          }
          return lines;
        }
        i++;
        benchState = { phase: 'reading', backend: label, run: i, total: BENCH_RUNS };
        renderBenchmark();
        var r0 = benchNow();
        return ocr.predict(blob).then(function (res) {
          var ms = benchNow() - r0;
          times.push(ms);
          var items = (res && res[0] && res[0].items) || [];
          /* Details show the first run that actually returned text —
             not just run 1, which may have failed while a later run
             read fine. completedItems is the first run that returned
             at all (even empty), so a 0-text read still shows its
             (empty) details instead of 'nothing to show'. */
          if (completedItems === null) { completedItems = items; completedRun = i; }
          if (detailItems === null && items.length > 0) { detailItems = items; detailRun = i; }
          var s = ScanParse.summarizePage(items, { tilt: tiltCorrectionOn() });
          var code = '';
          if (!items.length) code = 'E-NO-TEXT';
          else if (s.found === 0) code = 'E-NO-MATCH';
          else good++;
          codes.push(code);
          lines.push('  ' + tr('Run {i}: {seconds}s — {found} sizes, {total} pairs, {items} text bits', 'app', {
            i: i, seconds: (ms / 1000).toFixed(2), found: s.found, total: s.total, items: items.length
          }) + (code ? ' (' + code + ')' : ''));
          return one();
        }).catch(function (e) {
          /* One failed read doesn't kill the other runs — log it and
             keep going, so the log shows the flakiness instead of
             hiding it behind a single error. */
          codes.push('E-READ');
          lines.push('  ' + tr('Run {i}: failed (E-READ: {error})', 'app', { i: i, error: e && e.message ? tr(e.message, 'app') : '' }).replace(': )', ')'));
          return one();
        });
      }
      return one().then(function (bl) {
        /* Put the engine away: on a Both run the first engine would
           otherwise stay alive (models + worker) while the second
           loads and runs — the pile-up that can starve a phone. The
           wrapper exposes dispose() (verified in the vendored
           bundle: it drops the detection + recognition models); a
           dispose that throws or hangs never breaks the log. */
        try {
          if (ocr && typeof ocr.dispose === 'function') {
            var d = ocr.dispose();
            if (d && typeof d.catch === 'function') d.catch(function () {});
          }
        } catch (e) {}
        return bl;
      });
    }).catch(function (e) {
      return [e && e.message
        ? tr('Engine: {engine} — couldn’t start (E-LOAD: {error}).', 'app', { engine: label, error: tr(e.message, 'app') })
        : tr('Engine: {engine} — couldn’t start (E-LOAD).', 'app', { engine: label })];
    });
  }
  function benchFileSizeText(blob) {
    /* '1.3 MB' / '358 KB' / '12 KB' for the log header; '' when the
       size isn't known (a fake blob in tests has none). */
    var n = blob && blob.size;
    if (typeof n !== 'number' || !(n >= 0)) return '';
    if (n >= 1048576) return ', ' + (Math.round(n / 104857.6) / 10) + ' MB';
    if (n >= 1024) return ', ' + Math.round(n / 1024) + ' KB';
    return ', ' + n + ' B';
  }
  /** The whole benchmark: the chosen processor(s), five reads each,
      then the log — saved, shown, and copyable. */
  function runBenchmark() {
    if (benchRunning) return Promise.resolve(false);
    benchRunning = true;
    benchState = { phase: 'starting', backend: '', run: 0, total: BENCH_RUNS };
    benchLogText = '';
    renderBenchmark();
    var backends = benchBackendChoice() === 'both' ? ['webgpu', 'wasm'] : [benchBackendChoice()];
    var fileLabel = benchFile
      ? tr('{name} (your photo)', 'app', { name: benchFileName })
      : tr('Default test sheet ({sizes} sizes, {total} pairs)', 'app', { sizes: BENCH_SHEET.length, total: benchSheetTotal() });
    var blobP = benchFile ? Promise.resolve(benchFile) : makeBenchmarkSheetBlob();
    return blobP.then(function (blob) {
      /* Same shrink as the scanner: a big photo can fail to decode
         and reads worse at full size, so the runs read the shrunk
         copy and the log says so. */
      return downscalePhotoBlob(blob).then(function (d) {
      return benchPhotoSize(d.blob).then(function (size) {
      var lines = [];
      lines.push(tr('JeansMixing benchmark — {date}', 'app', { date: new Date().toLocaleString(localeFor('app')) }));
      lines.push('App v' + APP_VERSION);
      lines.push(size && size.w ? tr('File: {label} — {width}×{height} px{size}', 'app', { label: fileLabel, width: size.w, height: size.h, size: benchFileSizeText(blob) }) : tr('File: {label}', 'app', { label: fileLabel }) + benchFileSizeText(blob));
      if (d.downscaled) lines.push(tr('Photo downscaled to {width}×{height} px before reading (original {origWidth}×{origHeight} px) — big photos can fail to decode and read worse at full size.', 'app', { width: d.toW, height: d.toH, origWidth: d.fromW, origHeight: d.fromH }));
      lines.push(tr(benchBackendChoice() === 'both' ? 'Chosen processor: Both (WebGPU + WebAssembly)' : benchBackendChoice() === 'wasm' ? 'Chosen processor: WebAssembly' : 'Chosen processor: WebGPU', 'app'));
      lines.push(tr(tiltCorrectionOn() ? 'Tilt correction: On' : 'Tilt correction: Off', 'app'));
      var chain = Promise.resolve();
      backends.forEach(function (b) {
        chain = chain.then(function () {
          return benchRunBackend(b, d.blob).then(function (bl) { lines = lines.concat(bl); });
        });
      });
      return chain.then(function () {
        benchLogText = lines.join('\n');
        try { localStorage.setItem(BENCH_LOG_KEY, benchLogText); } catch (e) {}
        benchRunning = false;
        benchState = { phase: 'done', backend: '', run: 0, total: BENCH_RUNS };
        renderBenchmark();
        toast(tr('Benchmark done — log saved, tap Copy log to share it', 'app'));
        return true;
      });
      });
      });
    }).catch(function (e) {
      benchRunning = false;
      benchState = { phase: 'error', backend: '', run: 0, total: BENCH_RUNS };
      benchLogText = tr('JeansMixing benchmark — {date}', 'app', { date: new Date().toLocaleString(localeFor('app')) }) + '\n' +
        'App v' + APP_VERSION + '\n' + tr('File: {label}', 'app', { label: fileLabel }) + '\n' +
        tr('Couldn’t run — {error}.', 'app', { error: e && e.message ? tr(e.message, 'app') : tr('something went wrong', 'app') });
      try { localStorage.setItem(BENCH_LOG_KEY, benchLogText); } catch (e2) {}
      renderBenchmark();
      return false;
    });
  }
  /** Copy the log to the clipboard, with the old select-and-copy
      fallback for browsers without the clipboard API. */
  function copyBenchLog() {
    var text = benchLogText || '';
    if (!text) { toast(tr('Nothing to copy yet — run the benchmark first', 'app')); return; }
    function done() { toast(tr('Log copied — paste it to Nova', 'app')); }
    function fallbackCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (e2) { toast(tr('Copy didn’t work — long-press the log to select it', 'app')); }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(); });
      } else {
        fallbackCopy();
      }
    } catch (e) { fallbackCopy(); }
  }
  function showBenchmark() { show('benchmark'); renderBenchmark(); }
  /** The benchmark screen, rendered from its live state — the chosen
      processor, the test photo, the run in progress, the results,
      and the saved log from the last run (it survives closing the
      app, so he can copy it later). */
  function renderBenchmark() {
    if (currentView !== 'benchmark') return;
    var choice = benchBackendChoice();
    [['benchWebgpuBtn', 'webgpu'], ['benchWasmBtn', 'wasm'], ['benchBothBtn', 'both']].forEach(function (pair) {
      var b = el(pair[0]);
      if (!b) return;
      b.className = 'toggle' + (choice === pair[1] ? ' on' : '');
    });
    el('benchFileSub').textContent = benchFile
      ? tr('{name} — tap Choose a photo to pick a different one.', 'app', { name: benchFileName })
      : tr('Default test sheet — {sizes} sizes, {total} pairs.', 'app', { sizes: BENCH_SHEET.length, total: benchSheetTotal() });
    el('benchDefaultWrap').style.display = benchFile ? '' : 'none';
    var runBtn = el('benchRunBtn');
    runBtn.disabled = benchRunning;
    runBtn.textContent = benchRunning ? tr('Running…', 'app') : tr('Run benchmark', 'app');
    var status = '';
    if (benchState) {
      if (benchState.phase === 'loading') status = tr('Loading the {engine} engine…', 'app', { engine: benchState.backend });
      else if (benchState.phase === 'reading') status = tr('Reading with {engine} — run {i} of {total}…', 'app', { engine: benchState.backend, i: benchState.run, total: benchState.total });
      else if (benchState.phase === 'starting') status = tr('Getting the test photo ready…', 'app');
      else if (benchState.phase === 'done') status = tr('Done — the log below has every run.', 'app');
      else if (benchState.phase === 'error') status = tr('Couldn’t finish — the log below says what happened.', 'app');
    }
    el('benchStatus').textContent = status;
    if (!benchLogText) {
      try { benchLogText = localStorage.getItem(BENCH_LOG_KEY) || ''; } catch (e) { benchLogText = ''; }
    }
    // The results block mirrors the log's per-engine lines, minus the
    // header (title, app version, file, chosen processor, tilt) — the
    // header lines are skipped by name, so an older saved log with a
    // shorter header still shows its engine lines.
    var resEl = el('benchResults');
    resEl.innerHTML = '';
    if (benchLogText) {
      var logLines = benchLogText.split('\n');
      var headerRe = /^(JeansMixing benchmark|Prueba de JeansMixing|App v|File:|Archivo:|Photo downscaled|Foto reducida|Chosen processor:|Procesador elegido:|Tilt correction:|Corrección de inclinación:)/;
      var start = 0;
      while (start < logLines.length && headerRe.test(logLines[start])) start++;
      logLines.slice(start).forEach(function (line) {
        if (!line) return;
        var d = document.createElement('div');
        var isEngine = line.indexOf('Engine:') === 0 || line.indexOf('Motor:') === 0;
        d.className = isEngine ? 'set-label' : 'sub';
        if (isEngine) d.style.marginTop = '0.5rem';
        d.textContent = line.replace(/^  /, '');
        resEl.appendChild(d);
      });
    }
    var wrap = el('benchLogWrap');
    if (benchLogText) {
      wrap.style.display = '';
      el('benchLog').textContent = benchLogText;
    } else {
      wrap.style.display = 'none';
    }
  }

  function onResetProject() {
    showModal({
      title: tr('Reset project?', 'app'),
      message: tr('This clears all placing progress, history and stapling counts. The size list stays, and the project stays locked.', 'app'),
      rowButtons: true,
      buttons: [
        {
          label: tr('Reset', 'app'), danger: true, onClick: function () {
            var p = activeProject();
            p.placingEvents = [];
            p.timeline = [];
            p.doneSizes = [];
            p.stapled = [];
            p.shortOk = {};
            p.aheadOk = {};
            current = firstOpenSize(p);
            saveCurrent();
            persist();
            showPlacing();
          }
        },
        { label: tr('Cancel', 'app') }
      ]
    });
  }

  function bumpScale(d) {
    var v = Math.round((settings.uiScale + d) * 100) / 100;
    settings.uiScale = Math.min(2, Math.max(0.5, v));
    saveSettings();
    renderSettings();
  }

  // Number pad height, same stepper and range as the UI scale. A global
  // setting like uiScale — saveSettings applies it live via --pad-scale.
  function bumpPadScale(d) {
    var v = Math.round((settings.padScale + d) * 100) / 100;
    settings.padScale = Math.min(2, Math.max(0.5, v));
    saveSettings();
    renderSettings();
  }

  function renderQuickAddInputs() {
    var wrap = el('quickAddInputs');
    wrap.innerHTML = '';
    settings.quickAdds.forEach(function (q, i) {
      var row = document.createElement('div');
      row.className = 'set-row';
      var lab = document.createElement('div');
      lab.className = 'sub';
      lab.textContent = tr('Button {n}', 'app', { n: i + 1 });
      var inp = document.createElement('input');
      inp.className = 'num-input-sm';
      inp.type = 'number';
      inp.min = '1';
      inp.setAttribute('inputmode', 'numeric');
      inp.value = q;
      inp.addEventListener('change', function () {
        var v = Math.max(1, parseInt(inp.value, 10) || q);
        settings.quickAdds[i] = v;
        inp.value = v;
        saveSettings();
      });
      row.appendChild(lab);
      row.appendChild(inp);
      wrap.appendChild(row);
    });
  }

  function bumpQuickAdds(d) {
    var q = settings.quickAdds.slice();
    if (d < 0 && q.length > 1) q.pop();
    else if (d > 0 && q.length < 5) q.push((q[q.length - 1] || 0) + 5);
    settings.quickAdds = q;
    saveSettings();
    renderSettings();
  }

  /* ----------------------------------------------------------------- bundles */
  function showBundles() { renderBundles(); show('bundles'); }

  function renderBundles() {
    var t = settingsTarget();
    var list = el('bundleList');
    list.innerHTML = '';
    t.bundles.forEach(function (b, i) {
      var btn = document.createElement('button');
      btn.className = 'bundle-row';
      var meta = document.createElement('div');
      meta.className = 'meta';
      var nm = document.createElement('div');
      nm.className = 'name';
      nm.textContent = bundleDisplayName(b.name, 'app');
      var sb = document.createElement('div');
      sb.className = 'sub2';
      sb.textContent = tr(b.layers === 1 ? '{n} layer' : '{n} layers', 'app', { n: b.layers });
      meta.appendChild(nm);
      meta.appendChild(sb);
      var chev = document.createElement('div');
      chev.className = 'chev';
      chev.textContent = '\u203a';
      btn.appendChild(meta);
      btn.appendChild(chev);
      btn.onclick = function () { openBundleEditor(i); };
      list.appendChild(btn);
    });
    if (!t.bundles.length) {
      var em = document.createElement('div');
      em.className = 'empty';
      em.textContent = tr('No bundles — add one with ＋, or go back and flipping will be turned off.', 'app');
      list.appendChild(em);
    }
    var total = bundleLayersTotal(t);
    el('bundleTotalHint').textContent =
      tr(total === 1 ? '{total} layer total · each box holds {pairs}' : '{total} layers total · each box holds {pairs}', 'app', { total: total, pairs: t.pairsPerBox }) +
      (total === t.pairsPerBox ? ' \u2713' : tr(" — doesn't match", 'app'));
  }

  function openBundleEditor(i) {
    var t = settingsTarget();
    var b = t.bundles[i];
    if (!b) return;
    showModal({
      title: tr('Edit bundle', 'app'),
      inputs: [
        { label: tr('Name', 'app'), value: bundleDisplayName(b.name, 'app') },
        { label: tr('Layers per bundle', 'app'), numeric: true, value: String(b.layers) }
      ],
      buttons: [
        {
          label: tr('Save', 'app'), primary: true, onClick: function (o) {
            b.name = (o.inputs[0].value.trim() || b.name).slice(0, 24);
            if (spanishOn('app')) {
              var bundleMatch = /^paquete (\d+)$/i.exec(b.name);
              if (bundleMatch) b.name = 'bundle ' + bundleMatch[1];
              else if (b.name.toLowerCase() === 'par de arriba') b.name = 'top pair';
            }
            b.layers = Math.max(1, parseInt(o.inputs[1].value, 10) || b.layers);
            saveSettingsTarget();
            renderBundles();
          }
        },
        {
          label: tr('Delete', 'app'), danger: true, onClick: function () {
            t.bundles.splice(i, 1);
            saveSettingsTarget();
            renderBundles();
          }
        },
        { label: tr('Cancel', 'app') }
      ]
    });
  }

  function onBundlesDone() {
    var t = settingsTarget();
    if (!t.bundles.length) {
      // Deleting them all just means no bundles: turn flipping off.
      t.flippingEnabled = false;
      saveSettingsTarget();
      toast(tr('Bundles turned off', 'app'));
      showSettings();
      return;
    }
    var total = bundleLayersTotal(t);
    if (total !== t.pairsPerBox) {
      showModal({
        title: tr("Layers don't match", 'app'),
        message: tr('Your bundles add up to {total} layers, but each box holds {pairs} pairs.', 'app', { total: total, pairs: t.pairsPerBox }),
        rowButtons: true,
        buttons: [
          {
            label: tr('Use {total} per box', 'app', { total: total }), primary: true, onClick: function () {
              t.pairsPerBox = total;
              saveSettingsTarget();
              showSettings();
            }
          },
          { label: tr('Keep {pairs}', 'app', { pairs: t.pairsPerBox }), onClick: function () { showSettings(); } }
        ]
      });
      return;
    }
    showSettings();
  }

  /* ------------------------------------------------------- straight mix */
  // Box math: ceil(total/capacity), plus one safety box when the fractional
  // part goes over .5 (undercount buffer) — unless alex overrode it off.
  function straightBoxMath(total, capacity, noSafety) {
    var exact = total / capacity;
    var frac = exact - Math.floor(exact);
    var safety = frac > 0.5;
    var boxes = Math.ceil(exact) + (safety && !noSafety ? 1 : 0);
    return { total: total, capacity: capacity, exact: exact, boxes: boxes, safety: safety };
  }
  function mixTotal(p) {
    return (p.mixEntries || []).reduce(function (s, e) { return s + (e.qty || 0); }, 0);
  }

  function showMixSizes() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return showProjects();
    renderMixSizes();
    show('mixsizes');
  }
  /** Focus the size input of the nth .mix-row on the straight-mix screen. */
  function focusMixRowSize(idx) {
    var rows = el('mixSizeList').children, seen = -1, k;
    for (k = 0; k < rows.length; k++) {
      if ((rows[k].className || '') === 'mix-row') {
        seen++;
        if (seen === idx) { rows[k].children[0].focus(); return; }
      }
    }
  }
  function renderMixSizes() {
    var p = activeProject();
    if (!p) return showProjects();
    el('mixSizesTitle').textContent = p.itemName ? tr('Sizes — {item}', 'main', { item: p.itemName }) : tr('Sizes', 'main');
    var list = el('mixSizeList');
    list.innerHTML = '';
    (p.mixEntries || []).forEach(function (e, i) {
      var row = document.createElement('div');
      row.className = 'mix-row';
      var sizeIn = document.createElement('input');
      sizeIn.type = 'text';
      sizeIn.className = 'mix-size';
      sizeIn.placeholder = tr('Size', 'main');
      sizeIn.setAttribute('aria-label', tr('Size', 'main'));
      sizeIn.value = e.size || '';
      sizeIn.addEventListener('input', function () {
        // sizes are always caps: s -> S
        var v = sizeIn.value.toUpperCase();
        if (v !== sizeIn.value) sizeIn.value = v;
        e.size = v;
        persist();
      });
      // tapping a box clears it for fast re-entry
      sizeIn.addEventListener('focus', function () {
        if (!sizeIn.value) return;
        sizeIn.value = '';
        e.size = '';
        persist();
      });
      // Enter in the size box hops to this row's quantity box
      sizeIn.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        qtyIn.focus();
      });
      var qtyIn = document.createElement('input');
      qtyIn.type = 'number';
      qtyIn.className = 'mix-qty';
      qtyIn.placeholder = tr('Qty', 'main');
      qtyIn.setAttribute('aria-label', tr('Quantity', 'main'));
      qtyIn.setAttribute('inputmode', 'numeric');
      qtyIn.min = '1';
      qtyIn.value = e.qty || '';
      qtyIn.addEventListener('input', function () {
        e.qty = Math.max(0, parseInt(qtyIn.value, 10) || 0);
        persist();
        updateMixTotal();
      });
      qtyIn.addEventListener('focus', function () {
        if (!qtyIn.value) return;
        qtyIn.value = '';
        e.qty = 0;
        persist();
        updateMixTotal();
      });
      // Enter in the quantity box hops to the NEXT row's size box; on the
      // last row it adds a fresh row and lands there.
      qtyIn.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        if (i < p.mixEntries.length - 1) {
          focusMixRowSize(i + 1);
        } else {
          p.mixEntries.push({ size: '', qty: 0 });
          persist();
          renderMixSizes();
          focusMixRowSize(p.mixEntries.length - 1);
        }
      });
      var del = document.createElement('button');
      del.className = 'icon-btn danger';
      del.setAttribute('aria-label', tr('Delete size', 'main'));
      del.textContent = '\u00d7';
      del.onclick = function () {
        p.mixEntries.splice(i, 1);
        persist();
        renderMixSizes();
      };
      row.appendChild(sizeIn);
      row.appendChild(qtyIn);
      row.appendChild(del);
      list.appendChild(row);
    });
    if (!(p.mixEntries || []).length) {
      var em = document.createElement('div');
      em.className = 'mix-empty';
      em.textContent = tr('Tap ＋ to add the sizes you counted.', 'main');
      list.appendChild(em);
    }
    updateMixTotal();
  }
  function updateMixTotal() {
    var p = activeProject();
    if (!p) return;
    el('mixTotalLine').textContent = tr('{total} {item} counted', 'main', { total: mixTotal(p), item: p.itemName || tr('items', 'main') });
  }

  function showMixCapacity() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return showProjects();
    el('mixCapTotal').textContent = tr('{total} {item} counted', 'main', { total: mixTotal(p), item: p.itemName || tr('items', 'main') });
    el('mixCapLabel').textContent = tr('How many {item} fit in each box?', 'main', { item: p.itemName || tr('items', 'main') });
    el('mixCapInput').value = p.boxCapacity > 0 ? p.boxCapacity : '';
    show('mixcapacity');
  }

  function showMixBoxes() {
    var p = activeProject();
    if (!p || p.mode !== 'straight' || !(p.boxCapacity > 0)) return showProjects();
    var m = straightBoxMath(mixTotal(p), p.boxCapacity, p.mixNoSafety);
    if (!m.safety) p.mixNoSafety = false; // override is moot without a safety box
    p.mixBoxes = m.boxes;
    persist();
    var html = tr('{total} {item} ÷ {capacity} per box = {exact}', 'main', {
      total: m.total, item: p.itemName || tr('items', 'main'), capacity: m.capacity, exact: m.exact.toFixed(2)
    });
    if (m.safety && !p.mixNoSafety) html += '<div class="sub">' + tr('Over .5, so one safety box is included.', 'main') + '</div>';
    if (m.safety && p.mixNoSafety) html += '<div class="sub">' + tr('Over .5, but you skipped the safety box.', 'main') + '</div>';
    html += '<div class="mix-big">' + tr(m.boxes === 1 ? 'Make 1 box' : 'Make {n} boxes', 'main', { n: m.boxes }) + '</div>';
    el('mixBoxesMath').innerHTML = html;
    var ov = el('mixBoxesOverride');
    ov.style.display = m.safety ? '' : 'none';
    ov.textContent = p.mixNoSafety ? tr('Add the safety box back', 'main') : tr('Skip the safety box', 'main');
    show('mixboxes');
  }

  /* -------------------------------------------- straight-mix placing */
  // Guidance for one size: even-up one-by-one from the pointer, then bulk per
  // box, then the remainder one-by-one from box 1. One sentence, everything
  // upfront, so alex knows the full plan before lifting a shirt.
  function mixGuideText(p, idx) {
    var N = p.mixBoxes, e = p.mixEntries[idx];
    var ptr = mixPointer(p), Q = e.qty;
    var euNeed = (ptr === 1) ? 0 : (N - ptr + 1);
    if (Q <= euNeed) {
      return tr('Put 1 each in boxes {a}–{b} (evening up).', 'main', { a: ptr, b: ptr + Q - 1 });
    }
    var eu = Math.min(Q, euNeed), R = Q - eu;
    var base = Math.floor(R / N), rem = R % N;
    var s = '';
    if (eu > 0) s += tr('Even out boxes {a}–{b} (+1 each)', 'main', { a: ptr, b: N });
    if (base > 0) s += (s ? tr(', then', 'main') + ' ' : '') + tr('add {base} per box', 'main', { base: base });
    if (rem > 0) {
      if (base > 0) s += ' ' + tr(rem === 1 ? '— 1 will remain' : '— {rem} will remain', 'main', { rem: rem });
      else s += (s ? tr(', then', 'main') + ' ' : '') + tr('put 1 each in boxes 1–{rem}', 'main', { rem: rem });
    }
    return s + '.';
  }
  // Where the app expects a size to end: {layer, box} with boxes 1..box at
  // layer and the rest at layer-1. Used as the slot picker's default.
  function mixPlannedEnd(p, idx) {
    var N = p.mixBoxes, mx = mixMaxLevel(p), ptr = mixPointer(p);
    var Q = p.mixEntries[idx].qty;
    var euNeed = (ptr === 1) ? 0 : (N - ptr + 1);
    if (Q <= euNeed) return { layer: mx, box: ptr + Q - 1 };
    var R = Q - Math.min(Q, euNeed);
    var base = Math.floor(R / N), rem = R % N;
    return { layer: mx + base + (rem > 0 ? 1 : 0), box: rem > 0 ? rem : N };
  }
  // Commit a finished size: snapshot for undo, set absolute box levels from
  // the confirmed (layer, box), record the per-box delta for the Boxes view.
  function commitMixFinish(p, idx, L, k) {
    p.mixUndoStack.push({
      sizeIdx: p.mixSizeIdx,
      levels: p.mixLevels.slice(),
      finishes: p.mixFinishes.slice(),
      timelineLen: p.timeline.length
    });
    var N = p.mixBoxes, old = p.mixLevels, nw = [], counts = [], i;
    for (i = 0; i < N; i++) {
      nw[i] = (i < k) ? L : L - 1;
      counts[i] = Math.max(0, nw[i] - old[i]);
    }
    p.mixLevels = nw;
    p.mixFinishes[idx] = { layer: L, box: k, counts: counts, t: Date.now() };
    p.timeline.push({ t: Date.now(), text: tr('Finished {size} — layer {layer}, box {box}', 'main', { size: p.mixEntries[idx].size, layer: L, box: k }) });
    p.mixSizeIdx = idx + 1;
    p.mixViewIdx = p.mixSizeIdx;
    persist();
    renderMixPlacing();
  }
  function onMixUndo() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return;
    var s = p.mixUndoStack.pop();
    if (!s) { toast(tr('Nothing to undo', 'main')); return; }
    p.mixLevels = s.levels;
    p.mixFinishes = s.finishes;
    p.mixSizeIdx = s.sizeIdx;
    p.mixViewIdx = s.sizeIdx;
    p.timeline.length = s.timelineLen;
    persist();
    renderMixPlacing();
    toast(tr('Undid finish', 'main'));
  }
  // Per-size per-box counts: confirmed deltas for finished sizes, projected
  // from the estimate for the rest. Powers the Boxes preview.
  function mixProjection(p) {
    var N = p.mixBoxes, lv = p.mixLevels.slice(), out = [], idx, b;
    for (idx = 0; idx < p.mixEntries.length; idx++) {
      var fin = p.mixFinishes[idx];
      if (fin) { out[idx] = { size: p.mixEntries[idx].size, counts: fin.counts, done: true }; continue; }
      var Q = p.mixEntries[idx].qty, counts = [];
      for (b = 0; b < N; b++) counts.push(0);
      var mx = lv[0] || 0, ptr = 1, i;
      for (i = 1; i < N; i++) if (lv[i] > mx) mx = lv[i];
      for (i = 0; i < N; i++) if (lv[i] < mx) { ptr = i + 1; break; }
      var euNeed = (ptr === 1) ? 0 : (N - ptr + 1);
      var eu = Math.min(Q, euNeed);
      for (b = ptr - 1; b < ptr - 1 + eu; b++) { counts[b]++; lv[b]++; }
      var R = Q - eu, base = Math.floor(R / N), rem = R % N;
      for (b = 0; b < N; b++) { counts[b] += base; lv[b] += base; }
      for (b = 0; b < rem; b++) { counts[b]++; lv[b]++; }
      out[idx] = { size: p.mixEntries[idx].size, counts: counts, done: false };
    }
    return out;
  }

  function showMixPlacing() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return showProjects();
    ensureMixPlacing(p);
    renderMixPlacing();
    show('mixplacing');
  }
  function renderMixPlacing() {
    var p = activeProject();
    if (!p) return showProjects();
    var done = p.mixSizeIdx >= p.mixEntries.length;
    el('mixPlacingMain').style.display = done ? 'none' : '';
    el('mixConsolidate').style.display = done ? '' : 'none';
    if (done) renderMixConsolidate(p);
    else renderMixPlacingMain(p);
  }
  function renderMixPlacingMain(p) {
    if (p.mixViewIdx < 0) p.mixViewIdx = 0;
    if (p.mixViewIdx >= p.mixEntries.length) p.mixViewIdx = p.mixEntries.length - 1;
    var idx = p.mixViewIdx, e = p.mixEntries[idx];
    var isCurrent = idx === p.mixSizeIdx;
    var fin = p.mixFinishes[idx];
    el('mixPlacingTitle').textContent = p.itemName ? p.itemName + ' \u2014 ' + (idx + 1) + '/' + p.mixEntries.length : tr('Placing', 'main');
    el('mixSizeBig').textContent = e.size;
    var status = el('mixSizeStatus'), guide = el('mixGuide'), finishBtn = el('mixFinishSize');
    if (isCurrent) {
      guide.textContent = mixGuideText(p, idx);
      status.textContent = tr('{qty} counted', 'main', { qty: e.qty });
      finishBtn.style.display = '';
    } else if (fin) {
      guide.textContent = '';
      status.textContent = tr('Finished at layer {layer}, box {box}', 'main', { layer: fin.layer, box: fin.box });
      finishBtn.style.display = 'none';
    } else {
      guide.textContent = '';
      status.textContent = tr('{qty} counted — not started', 'main', { qty: e.qty });
      finishBtn.style.display = 'none';
    }
    el('mixUndo').disabled = !p.mixUndoStack.length;
    renderMixTimeline(p);
  }
  function renderMixTimeline(p) {
    var rows = el('mixTimelineRows');
    rows.innerHTML = '';
    p.timeline.forEach(function (t) {
      var d = document.createElement('div');
      d.textContent = M.fmtTime(t.t) + ' \u2014 ' + t.text;
      rows.appendChild(d);
    });
    rows.scrollTop = rows.scrollHeight;
  }
  function onMixSizeJump() {
    var p = activeProject();
    if (!p) return;
    var buttons = p.mixEntries.map(function (e, i) {
      var fin = p.mixFinishes[i];
      var st = fin ? tr('done — layer {layer}, box {box}', 'main', { layer: fin.layer, box: fin.box })
        : (i === p.mixSizeIdx ? tr('placing now', 'main') : tr('not started', 'main'));
      return {
        html: e.size + ' \u2014 ' + e.qty + ' <span class="sub2">' + st + '</span>',
        onClick: function () { p.mixViewIdx = i; persist(); renderMixPlacing(); }
      };
    });
    buttons.push({ label: tr('Cancel', 'main') });
    showModal({ title: tr('Jump to size', 'main'), buttons: buttons });
  }
  function renderMixConsolidate(p) {
    var N = p.mixBoxes, C = p.boxCapacity, lv = p.mixLevels;
    var T = lv.reduce(function (s, x) { return s + x; }, 0);
    var item = p.itemName || tr('items', 'main');
    var m = Math.max(0, N - Math.floor(T / C));
    var html = '<div>' + tr('{total} {item} placed.', 'main', { total: '<b>' + T + '</b>', item: item }) + '</div>';
    if (m === 0) {
      html += '<div class="mix-big">' + tr('Every box is full — nothing to move.', 'main') + '</div>';
    } else {
      var firstEmpty = N - m + 1;
      var need = 0, avail = 0, i, rows = '';
      for (i = 0; i < N - m; i++) {
        var add = Math.max(0, C - lv[i]);
        need += add;
        if (add > 0) rows += '<div class="trow' + (i % 2 ? ' alt' : '') + '"><div class="sz">' + tr('Box {n}', 'main', { n: i + 1 }) + '</div><div>' + tr('add {n}', 'main', { n: add }) + '</div></div>';
      }
      for (i = N - m; i < N; i++) avail += lv[i];
      var back = avail - need;
      html += '<div class="mix-big">' + (m === 1
        ? tr('Empty box {n} (1 box)', 'main', { n: firstEmpty })
        : tr('Empty boxes {a}–{b} ({n} boxes)', 'main', { a: firstEmpty, b: N, n: m })) + '</div>';
      html += '<div class="sub" style="margin-bottom:0.5rem">' + tr('{avail} {item} to redistribute.', 'main', { avail: avail, item: item }) + '</div>';
      html += rows;
      html += '<div class="sub" style="margin-top:0.5rem">' + tr(back === 1 ? '1 goes back into box {box}.' : '{back} go back into box {box}.', 'main', { back: back, box: firstEmpty }) + '</div>';
    }
    el('mixConsolidateBody').innerHTML = html;
  }

  /* Slot-machine picker: vertical strip, smallest on top. Drag with the
     finger — the strip tracks 1:1 — release and it snaps to the nearest
     number. The default the app computed stays bold so it's always obvious. */
  function makeSlotPicker(min, max, initial, label) {
    var rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize) || 18;
    // exact fractional height — rounding here drifts a full row by ~150 items
    // at non-100% UI scales, misaligning the highlight from the selected value
    var ITEM_H = rootFont * 3; // matches .slot-item height (3rem)
    var values = [], v;
    for (v = min; v <= max; v++) values.push(v);
    var wrap = document.createElement('div');
    wrap.classList.add('slot-picker');
    var lab = document.createElement('div');
    lab.classList.add('slot-label');
    lab.textContent = label;
    var viewport = document.createElement('div');
    viewport.classList.add('slot-viewport');
    var strip = document.createElement('div');
    strip.classList.add('slot-strip');
    values.forEach(function (n) {
      var d = document.createElement('div');
      d.classList.add('slot-item');
      if (n === initial) d.classList.add('slot-default');
      d.textContent = n;
      strip.appendChild(d);
    });
    var highlight = document.createElement('div');
    highlight.classList.add('slot-highlight');
    viewport.appendChild(strip);
    viewport.appendChild(highlight);
    wrap.appendChild(lab);
    wrap.appendChild(viewport);

    var idx = initial - min, current = initial;
    function yFor(i) { return ITEM_H - i * ITEM_H; } // 3 visible, selected in the middle
    function paint(animate) {
      strip.style.transition = animate ? 'transform 0.16s ease-out' : 'none';
      strip.style.transform = 'translateY(' + yFor(idx) + 'px)';
      var items = strip.children, k;
      for (k = 0; k < items.length; k++) items[k].classList.toggle('sel', k === idx);
    }
    paint(false);

    var startY = 0, startT = 0, dragging = false, pid = null;
    var moveHist = [], momentumId = null;
    function stopMomentum() {
      if (momentumId != null) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(momentumId);
        momentumId = null;
      }
    }
    function snapTo(t) {
      idx = Math.round((ITEM_H - t) / ITEM_H);
      idx = Math.max(0, Math.min(values.length - 1, idx));
      current = values[idx];
      paint(true);
    }
    function spin(t0, v0) {
      // flick inertia: decelerate, stop at the ends, then snap
      if (typeof requestAnimationFrame !== 'function') { snapTo(t0); return; }
      var t = t0, v = v0; // v in px per 60fps frame
      var lo = yFor(values.length - 1), hi = yFor(0);
      var last = Date.now();
      function frame() {
        var dt = Math.min(50, Date.now() - last) / 16.7;
        last = Date.now();
        v *= Math.pow(0.95, dt);
        t += v * dt;
        if (t <= lo) { t = lo; v = 0; }
        if (t >= hi) { t = hi; v = 0; }
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(' + t + 'px)';
        if (Math.abs(v) < 0.6) { momentumId = null; snapTo(t); }
        else momentumId = requestAnimationFrame(frame);
      }
      momentumId = requestAnimationFrame(frame);
    }
    viewport.style.touchAction = 'none';
    viewport.addEventListener('pointerdown', function (e) {
      if (momentumId != null) {
        // grabbed mid-spin: adopt the reel's CURRENT visual position so the
        // finger takes over exactly where the numbers are, no jump back
        stopMomentum();
        var m = /translateY\((-?[0-9.]+)px\)/.exec(strip.style.transform || '');
        if (m) {
          idx = Math.max(0, Math.min(values.length - 1,
            Math.round((ITEM_H - parseFloat(m[1])) / ITEM_H)));
          current = values[idx];
        }
      }
      dragging = true; pid = e.pointerId;
      startY = e.clientY; startT = yFor(idx);
      moveHist = [{ t: Date.now(), y: e.clientY }];
      strip.style.transition = 'none';
      if (viewport.setPointerCapture) try { viewport.setPointerCapture(pid); } catch (err) {}
      e.preventDefault();
    });
    viewport.addEventListener('pointermove', function (e) {
      if (!dragging || e.pointerId !== pid) return;
      var t = startT + (e.clientY - startY);
      var lo = yFor(values.length - 1), hi = yFor(0);
      if (t < lo) t = lo + (t - lo) * 0.25; // rubber-band past the ends
      if (t > hi) t = hi + (t - hi) * 0.25;
      strip.style.transform = 'translateY(' + t + 'px)';
      var now = Date.now();
      moveHist.push({ t: now, y: e.clientY });
      while (moveHist.length > 2 && now - moveHist[0].t > 120) moveHist.shift();
      e.preventDefault();
    });
    function release(e) {
      if (!dragging || (e.pointerId !== undefined && e.pointerId !== pid)) return;
      dragging = false;
      var t = startT + (e.clientY - startY);
      var v = 0; // px per ms, from the last ~120ms of the drag
      if (moveHist.length >= 2) {
        var a = moveHist[0], b = moveHist[moveHist.length - 1], dt = b.t - a.t;
        if (dt > 0) v = (b.y - a.y) / dt;
      }
      moveHist = [];
      if (Math.abs(v) > 0.35) spin(t, v * 16.7);
      else snapTo(t);
    }
    viewport.addEventListener('pointerup', release);
    viewport.addEventListener('pointercancel', release);
    return { el: wrap, get: function () { return current; } };
  }
  function askMixLeftOff() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return;
    var idx = p.mixSizeIdx;
    if (idx >= p.mixEntries.length) return;
    var plan = mixPlannedEnd(p, idx);
    var layerPicker = makeSlotPicker(1, 999, plan.layer, tr('Layer', 'main'));
    var boxPicker = makeSlotPicker(1, p.mixBoxes, plan.box, tr('Box', 'main'));
    showModal({
      title: tr('{size} — where did you leave off?', 'main', { size: p.mixEntries[idx].size }),
      buttons: [
        {
          label: tr('Done', 'main'), primary: true, onClick: function () {
            commitMixFinish(p, idx, layerPicker.get(), boxPicker.get());
          }
        },
        { label: tr('Cancel', 'main') }
      ]
    });
    // slot pickers go above the buttons
    var boxEl = el('modalBox');
    var row = document.createElement('div');
    row.classList.add('slots-row');
    row.appendChild(layerPicker.el);
    row.appendChild(boxPicker.el);
    boxEl.insertBefore(row, boxEl.children[boxEl.children.length - 1]);
  }
  function onMixBoxMenu() {
    var p = activeProject();
    if (!p) return;
    var buttons = [];
    for (var i = 0; i < p.mixBoxes; i++) {
      (function (i) {
        buttons.push({
          label: tr('Box {box} — {level}', 'main', { box: i + 1, level: p.mixLevels[i] }),
          onClick: function () { showMixBox(i); }
        });
      })(i);
    }
    buttons.push({ label: tr('Cancel', 'main') });
    showModal({ title: tr('Pick a box', 'main'), buttons: buttons });
  }
  var mixBoxIdx = 0;
  function showMixBox(i) {
    mixBoxIdx = i;
    renderMixBox();
    show('mixbox');
  }
  function renderMixBox() {
    var p = activeProject();
    if (!p || p.mode !== 'straight') return showProjects();
    var proj = mixProjection(p);
    el('mixBoxTitle').textContent = tr('Box {box} of {total}', 'main', { box: mixBoxIdx + 1, total: p.mixBoxes });
    var anyProjected = proj.some(function (s) { return !s.done; });
    el('mixBoxNote').textContent = anyProjected
      ? tr('Preview — unfinished sizes are projected from your counts.', 'main')
      : tr('Final — all sizes finished.', 'main');
    var tb = el('mixBoxRows');
    tb.innerHTML = '';
    var total = 0, i;
    proj.forEach(function (s, si) {
      var c = s.counts[mixBoxIdx];
      if (!c) return;
      total += c;
      var row = document.createElement('div');
      row.className = 'trow' + (si % 2 ? ' alt' : '');
      var sz = document.createElement('div');
      sz.className = 'sz';
      sz.textContent = s.size;
      var ct = document.createElement('div');
      ct.textContent = '\u00d7' + c + (s.done ? '' : ' *');
      row.appendChild(sz);
      row.appendChild(ct);
      tb.appendChild(row);
    });
    var totalRow = document.createElement('div');
    totalRow.className = 'trow total';
    var tl = document.createElement('div');
    tl.className = 'sz';
    tl.textContent = tr('Total', 'main');
    var tv = document.createElement('div');
    tv.textContent = total;
    totalRow.appendChild(tl);
    totalRow.appendChild(tv);
    tb.appendChild(totalRow);
  }

  // Straight-mix placing state: per-box levels, first unfinished size,
  // viewed size (arrows), per-size finish records, undo snapshots.
  function ensureMixPlacing(p) {
    var N = p.mixBoxes > 0 ? p.mixBoxes : 1;
    if (!Array.isArray(p.mixLevels) || p.mixLevels.length !== N) {
      p.mixLevels = [];
      for (var i = 0; i < N; i++) p.mixLevels.push(0);
    }
    if (!Array.isArray(p.mixFinishes)) p.mixFinishes = [];
    if (!Array.isArray(p.mixUndoStack)) p.mixUndoStack = [];
    if (!(p.mixSizeIdx >= 0)) p.mixSizeIdx = 0;
    if (!(p.mixViewIdx >= 0)) p.mixViewIdx = p.mixSizeIdx;
    if (!Array.isArray(p.timeline)) p.timeline = [];
  }
  // 1-indexed box of the first box below the max level; 1 when all are level.
  function mixPointer(p) {
    var lv = p.mixLevels, mx = lv[0] || 0, i;
    for (i = 1; i < lv.length; i++) if (lv[i] > mx) mx = lv[i];
    for (i = 0; i < lv.length; i++) if (lv[i] < mx) return i + 1;
    return 1;
  }
  function mixMaxLevel(p) {
    var mx = 0, i;
    for (i = 0; i < p.mixLevels.length; i++) if (p.mixLevels[i] > mx) mx = p.mixLevels[i];
    return mx;
  }

  /* ------------------------------------------------------------------- wiring */

  /* Multi-touch pad: presses commit in touch-START order, no matter the lift
     order. Each finger's press is queued on pointerdown; the queue flushes
     head-first on pointerup/cancel, so the first finger down always wins.
     Handles any number of simultaneous touches. A press can also carry a
     second digit (item.second): a drag from one digit key to another inputs
     both digits when it flushes. */
  var padQueue = []; // [{pid, elm, run, done, second?, liftElm?}]

  function padFlush() {
    while (padQueue.length && padQueue[0].done) {
      var item = padQueue.shift();
      item.elm.classList.remove('pressed');
      item.run(item);
      item.elm._padCommitAt = Date.now();
    }
  }

  /* Release: a press only counts if the finger is still on its button —
     sliding off cancels it (nothing commits, nothing stays highlighted).
     Except a drag from one digit key to another: lifting on a different
     digit key inputs both digits, so 3 slid to 4 enters "34".
     pointercancel always cancels. */
  function padRelease(pid, x, y) {
    for (var i = 0; i < padQueue.length; i++) {
      var item = padQueue[i];
      if (item.pid !== pid) continue;
      item.elm.classList.remove('pressed');
      // The lift-target key stops being highlighted, whatever happens next.
      if (item.liftElm) { item.liftElm.classList.remove('pressed'); item.liftElm = null; }
      var onButton = false;
      var liftDigit = null;
      if (x !== undefined) {
        var t = document.elementFromPoint(x, y);
        onButton = !!t && item.elm.contains(t);
        if (!onButton && t && typeof t._padDigit === 'string' &&
            typeof item.elm._padDigit === 'string' && t._padDigit !== item.elm._padDigit) {
          liftDigit = t._padDigit;
          // Guard the lift key against a synthesized click re-entering it.
          t._padCommitAt = Date.now();
        }
      }
      if (onButton || liftDigit !== null) {
        if (liftDigit !== null) item.second = liftDigit;
        item.done = true;
      } else {
        padQueue.splice(i, 1); // slid off (or cancelled): the press never happened
        item.elm._padCancelledAt = Date.now();
      }
      break;
    }
    padFlush();
  }

  function wirePadButton(elm, run) {
    elm.style.touchAction = 'none';
    elm.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      for (var i = 0; i < padQueue.length; i++) {
        if (padQueue[i].pid === e.pointerId) return; // already tracking this finger
      }
      padQueue.push({ pid: e.pointerId, elm: elm, run: run, done: false });
      elm.classList.add('pressed');
    });
    // Keyboard / assistive tech: a click with no preceding pointer press still works.
    elm.addEventListener('click', function () {
      var now = Date.now();
      // Already committed via pointer, or the press was slid off and cancelled.
      if (now - (elm._padCommitAt || 0) < 600 || now - (elm._padCancelledAt || 0) < 600) return;
      run();
    });
  }

  function wire() {
    // Pad releases are heard at document level so a finger lifting off-button
    // still resolves its queued press instead of jamming the queue.
    document.addEventListener('pointerup', function (e) { padRelease(e.pointerId, e.clientX, e.clientY); });
    document.addEventListener('pointercancel', function (e) { padRelease(e.pointerId); });
    // Live pressed feedback while sliding: leaving the button un-highlights it.
    // While dragging from a digit key, the digit key under the finger lights
    // up as the would-be second digit.
    document.addEventListener('pointermove', function (e) {
      if (!padQueue.length) return;
      for (var i = 0; i < padQueue.length; i++) {
        var item = padQueue[i];
        if (item.pid !== e.pointerId || item.done) continue;
        var t = document.elementFromPoint(e.clientX, e.clientY);
        item.elm.classList.toggle('pressed', !!t && item.elm.contains(t));
        var lift = null;
        if (typeof item.elm._padDigit === 'string' && t && typeof t._padDigit === 'string' && t !== item.elm) lift = t;
        if (item.liftElm && item.liftElm !== lift) item.liftElm.classList.remove('pressed');
        item.liftElm = lift;
        if (lift) lift.classList.add('pressed');
      }
    });
    // Physical keyboard: digits, Enter and Backspace act like the on-screen
    // pad, so the app can be driven (and tested) from a PC keyboard.
    // Entry screen only, and never while a popup, the camera overlay or the
    // crop tool is open, or while a text field has focus (keys go there).
    // (The overlay check, not the scanning flag: the overlay opens before
    // the camera stream starts, and keys must stay quiet the whole time.)
    document.addEventListener('keydown', function (e) {
      if (currentView !== 'entry') return;
      if (modalIsOpen || qrOverlayOpen() || textOverlayOpen() || cropState) return;
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      var k = e.key;
      if (k >= '0' && k <= '9') { onDigit(k); e.preventDefault(); }
      else if (k === 'Enter') { onEntryNext(); e.preventDefault(); }
      else if (k === 'Backspace') { onBackspace(); e.preventDefault(); }
    });
    // projects
    function createRegularProject() {
      var name = M.Store.uniqueName(projects, localizedDateName(new Date(), 'main'));
      var p = M.Store.blankProject(name);
      p.mode = 'regular';
      p.pairsPerBox = settings.pairsPerBox;
      p.flippingEnabled = settings.flippingEnabled;
      p.bundles = cloneBundles(settings.bundles);
      projects.push(p);
      ui.activeId = p.id;
      persist();
      showEntry();
    }
    function createStraightProject(itemName) {
      var name = M.Store.uniqueName(projects, localizedDateName(new Date(), 'main'));
      var p = M.Store.blankProject(name);
      p.mode = 'straight';
      p.itemName = itemName;
      p.mixEntries = []; // [{size, qty}] — the counted sizes
      p.boxCapacity = 0;
      p.mixBoxes = 0;
      projects.push(p);
      ui.activeId = p.id;
      persist();
      showMixSizes();
    }
    function askMixItem() {
      showModal({
        title: tr('What item are you mixing?', 'main'),
        inputs: [{ label: tr('Item', 'main'), hint: tr('shirts, hoodies, jackets…', 'main') }],
        buttons: [
          {
            label: tr('Done', 'main'), primary: true, onClick: function (o) {
              var name = (o.input.value || '').trim().slice(0, 24);
              if (!name) { toast(tr('Name the item first', 'main')); return false; }
              createStraightProject(name);
            }
          },
          { label: tr('Cancel', 'main') }
        ]
      });
    }
    el('newProjectBtn').onclick = function () {
      showModal({
        title: tr('New project', 'main'),
        rowButtons: true,
        buttons: [
          { label: tr('Regular pull', 'main'), primary: true, onClick: function () { createRegularProject(); } },
          // return false: askMixItem opens its own modal in the same overlay,
          // so the first modal must not auto-close (which would kill the second).
          { label: tr('Straight mix', 'main'), onClick: function () { askMixItem(); return false; } }
        ]
      });
    };
    el('projectsSettings').onclick = function () { settingsReturn = 'projects'; showSettings('defaults'); };
    // entry
    el('entryBack').onclick = goBackView;
    el('entryScan').onclick = onScanTap;
    el('qrCancel').onclick = function () { stopQrScanner(); };
    el('qrUsePhoto').onclick = function () {
      var inp = el('qrFileInput');
      if (inp.click) inp.click();
    };
    el('qrFileInput').addEventListener('change', onQrPhotoChange);
    el('textCancel').onclick = function () { cancelTextScan(); };
    el('textTakePhoto').onclick = function () { openTextCamera(); };
    el('textUsePhoto').onclick = function () {
      var inp = el('textFileInput');
      if (inp.click) inp.click();
    };
    el('textCameraInput').addEventListener('change', onTextPhotoChange);
    el('textCameraInput').addEventListener('cancel', function () {
      /* Backed out of the camera app without a photo: stay on the
         overlay with the buttons live so he can try again — or, when
         the page-2 wait popup is the live surface, keep it up with a
         Take photo button. (Not every browser fires this — Cancel is
         always there as the fallback.) */
      if (textWaitOpen) {
        showTextWait(2, tr('No photo taken yet — tap Take photo to try again.', 'main'),
          [textWaitTakePhotoBtn(), textWaitCancelBtn()]);
      } else if (textOverlayOpen() && !textReading) {
        textStatus(tr('No photo taken — tap Take photo to try again.', 'main'));
        setTextButtonsDisabled(false);
      }
    });
    el('textFileInput').addEventListener('change', onTextPhotoChange);
    el('entrySettings').onclick = function () { saveDraft(); settingsReturn = 'entry'; showSettings('project', activeProject()); };
    // settings from anywhere: project mode (read-only after lock), back where you came from
    el('reviewSettings').onclick = function () { settingsReturn = 'review'; showSettings('project', activeProject()); };
    el('lockedSettings').onclick = function () { settingsReturn = 'locked'; showSettings('project', activeProject()); };
    el('placingSettings').onclick = function () { settingsReturn = 'placing'; showSettings('project', activeProject()); };
    el('boxSettings').onclick = function () { settingsReturn = 'box'; showSettings('project', activeProject()); };
    el('stapleSettings').onclick = function () { settingsReturn = 'stapling'; showSettings('project', activeProject()); };
    el('entryDone').onclick = onEntryDone;
    el('entryLeft').onclick = onEntryPrev;
    el('entryRight').onclick = onEntryNext;
    el('waistField').onclick = function () { tapField(0); };
    el('lengthField').onclick = function () { tapField(1); };
    el('qtyField').onclick = function () { tapField(2); };
    var digits = ['pad0', 'pad1', 'pad2', 'pad3', 'pad4', 'pad5', 'pad6', 'pad7', 'pad8', 'pad9'];
    digits.forEach(function (id, d) {
      var elm = el(id);
      // The digit this key inputs — padRelease reads it to spot a drag
      // from one digit key to another.
      elm._padDigit = String(d);
      wirePadButton(elm, function (item) {
        onDigit(String(d));
        if (item && item.second) onDigit(item.second);
      });
    });
    wirePadButton(el('padBack'), onBackspace);
    wirePadButton(el('padEnter'), onEntryNext);
    // review
    el('reviewBack').onclick = goBackView;
    el('confirmBtn').onclick = onConfirm;
    /* Single-size review (the default after a text scan): Back goes
       to the list; the arrows step through the sizes; the bottom
       button is "Show as list" until the last size, where it creates
       the project. Add opens the manual entry screen. */
    el('sizeReviewBack').onclick = function () { showListReview(true); };
    el('sizePrev').onclick = function () {
      if (sizeReviewIdx > 0) { sizeReviewIdx--; renderSizeReview(); }
    };
    el('sizeNext').onclick = function () {
      var p = activeProject();
      if (p && sizeReviewIdx < p.entries.length - 1) { sizeReviewIdx++; renderSizeReview(); }
    };
    el('sizeAddBtn').onclick = addSizeViaEntry;
    el('sizeListBtn').onclick = function () {
      var p = activeProject();
      if (!p) return;
      if (sizeReviewIdx === p.entries.length - 1) onConfirm();
      else showListReview(true);
    };
    // locked
    el('lockedBack').onclick = goBackView;
    el('printBtn').onclick = function () { window.print(); };
    el('startPlacingBtn').onclick = function () { showPlacing(); };
    // placing
    el('placingBack').onclick = goBackView;
    el('sizeBig').onclick = onSizeJump;
    el('placedView').onclick = onPlacedTap;
    el('placeUndo').onclick = onUndo;
    el('placeLeft').onclick = function () { onArrow(-1); };
    el('placeRight').onclick = function () { onArrow(1); };
    el('placeDone').onclick = onSizeDone;
    el('boxMenuBtn').onclick = onBoxMenu;
    el('staplingBtn').onclick = showStapling;
    el('reviewSizesBtn').onclick = onPlacingMenu;
  /** Placing menu: review sizes, preparation, go to current. */
  function onPlacingMenu() {
    var p = activeProject();
    if (!p) return;
    showModal({
      title: tr('Menu', 'main'),
      buttons: [
        {
          label: tr('Review sizes', 'main'), onClick: function () {
            current = 0; if (!reviewing) saveCurrent(); renderPlacing();
          }
        },
        { label: tr('Preparation', 'main'), onClick: function () { return showPreparation(); } },
        {
          label: tr('Go to current size', 'main'), onClick: function () {
            current = firstOpenSize(p); if (!reviewing) saveCurrent(); renderPlacing();
          }
        },
        { label: tr('Reset placing progress', 'main'), onClick: function () { onResetPlacing(); } },
        { label: tr('Cancel', 'main') }
      ]
    });
  }

  /** Preparation: set the pair count for the size being viewed, before
      placing it — for counting a size ahead of time. The count is the
      total the size will have (not what's placed). A shortfall or an
      extra rolls to the next size exactly like the Done flow, but nothing
      is placed and no box moves, so the layer/box number stays where the
      placing actually is. The size stays on screen afterwards so alex
      can check it and keep flipping ahead. */
  function showPreparation() {
    if (reviewing) return;
    var p = activeProject();
    if (!p) return;
    var e = p.entries[current];
    if (p.doneSizes.indexOf(current) >= 0) {
      showModal({
        title: tr('Preparation', 'main'),
        message: tr('{size} is already done — Preparation is for sizes you haven’t finished yet.', 'main', { size: sizeLabel(e) }),
        buttons: [{ label: tr('OK', 'main'), primary: true }]
      });
      return false;
    }
    var target = M.placeTarget(p, current);
    showModal({
      title: tr('Preparation', 'main'),
      message: tr('{size} — how many pairs does this size actually have?', 'main', { size: sizeLabel(e) }),
      input: { value: String(target), numeric: true },
      rowButtons: true,
      buttons: [
        {
          label: tr('OK', 'main'), primary: true, onClick: function (api) {
            var v = parseInt(api.input.value, 10);
            if (isNaN(v)) return;
            v = Math.max(0, v);
            if (v === target) return;
            return confirmPreparation(v, target);
          }
        },
        { label: tr('Cancel', 'main') }
      ]
    });
    // False keeps the count popup open: the menu button's wrapper would
    // otherwise close it the instant showPreparation returns.
    return false;
  }

  /** Second step of Preparation: the shortfall / extra confirm, mirroring
      the Done flow's popups. Returns false so the count popup's button
      wrapper doesn't close this confirm right after it opens. */
  function confirmPreparation(v, target) {
    var p = activeProject();
    var e = p.entries[current];
    // change is the move in this size's own target: negative for a
    // shortfall, positive for an extra. A transfer to the next size is
    // the same move with the opposite sign.
    var change = v - target;
    if (change < 0) {
      var shortfall = -change;
      var dest = shortfallDestination(p, current);
      var msg = tr(v === 1 ? '{size} has 1 pair out of {target} planned.' : '{size} has {value} pairs out of {target} planned.', 'main', { size: sizeLabel(e), value: v, target: target });
      if (dest.kind === 'size') {
        msg += ' ' + tr(shortfall === 1 ? 'The missing 1 will be added to {size}.' : 'The missing {n} will be added to {size}.', 'main', { n: shortfall, size: sizeLabel(p.entries[dest.idx]) });
      } else if (dest.kind === 'create') {
        msg += ' ' + tr(shortfall === 1 ? 'A new size, Any Size, will be added with the missing 1.' : 'A new size, Any Size, will be added with the missing {n}.', 'main', { n: shortfall });
      } else {
        msg += ' ' + tr(shortfall === 1 ? 'The missing 1 will be dropped — there’s no next size to add it to.' : 'The missing {n} will be dropped — there’s no next size to add them to.', 'main', { n: shortfall });
      }
      msg += ' ' + tr('Are you sure?', 'main');
      showModal({
        title: tr('Shortfall?', 'main'),
        message: msg,
        rowButtons: true,
        buttons: [
          { label: tr('Yes', 'main'), primary: true, onClick: function () { applyPreparation(v, change, dest); } },
          { label: tr('No', 'main') }
        ]
      });
    } else {
      var excess = change;
      var tgt = nextUnfinishedAfter(p, current);
      if (tgt < 0) {
        showModal({
          title: tr('Extra pairs', 'main'),
          message: tr('{excess} extra, but there’s no next size — the total won’t fill boxes evenly.', 'main', { excess: excess }),
          rowButtons: true,
          buttons: [
            { label: tr('Keep it', 'main'), primary: true, onClick: function () { applyPreparation(v, change, null); } },
            { label: tr('Fix it', 'main') }
          ]
        });
      } else {
        showModal({
          title: tr('Extra pairs', 'main'),
          message: tr('{size} has {value} pairs, but {target} were planned — {excess} extra. Subtract {excess} from {next}?', 'main', { size: sizeLabel(e), value: v, target: target, excess: excess, next: sizeLabel(p.entries[tgt]) }),
          rowButtons: true,
          buttons: [
            { label: tr('Yes', 'main'), primary: true, onClick: function () { applyPreparation(v, change, { kind: 'size', idx: tgt }); } },
            { label: tr('Fix it', 'main') }
          ]
        });
      }
    }
    return false;
  }

  /** Apply a confirmed Preparation. The size itself is never marked done
      and never advances — it stays on screen, so alex can check it and
      keep flipping ahead. The change is recorded as one count:0 event:
      a transfer when there is a next size (or an Any Size creation), a
      prepDelta when there is nowhere to roll to. */
  function applyPreparation(v, change, dest) {
    var p = activeProject();
    var now = Date.now();
    var note = tr(v === 1 ? 'prepared as 1 pair' : 'prepared as {value} pairs', 'main', { value: v });
    if (dest && dest.kind === 'size') {
      applyTransfer(p, current, dest.idx, -change);
      note += ' ' + (change < 0
        ? tr(-change === 1 ? '(1 moved to {size})' : '({n} moved to {size})', 'main', { n: -change, size: sizeLabel(p.entries[dest.idx]) })
        : tr(change === 1 ? '(1 taken from {size})' : '({n} taken from {size})', 'main', { n: change, size: sizeLabel(p.entries[dest.idx]) }));
    } else if (dest && dest.kind === 'create') {
      var shortfall = -change;
      var newIdx = p.entries.length;
      p.entries.push({ waist: 'Any Size', length: '', qty: shortfall, origQty: 0, anySize: true });
      p.placingEvents.push({ size: current, count: 0, t: now,
        anySizeCreated: newIdx, delta: shortfall });
      p.timeline.push({ size: newIdx, t: now,
        text: tr(shortfall === 1 ? 'created with 1 pair (shortfall from {size})' : 'created with {n} pairs (shortfall from {size})', 'main', { n: shortfall, size: sizeLabel(p.entries[current]) }) });
      note += ' ' + tr('(Any Size created with {n})', 'main', { n: shortfall });
    } else {
      // No target to roll to: record the change itself, so the denominator
      // still moves and Undo can revert it. (A transfer event can't carry
      // this — its undo indexes the target's qty, and there is no target.)
      p.placingEvents.push({ size: current, count: 0, t: now, prepDelta: change });
      note += ' ' + tr('(no next size)', 'main');
    }
    p.timeline.push({ size: current, t: now, text: note });
    persist();
    renderPlacing();
  }
    el('completeBack').onclick = goBackView;
    el('completeLeaderboardBtn').onclick = function () { showLeaderboard('complete'); };
    el('completeReviewBtn').onclick = function () { showPlacingReview(); };
    el('completeBoxesBtn').onclick = function () { onBoxMenu(); };
    el('completeBreaksBtn').onclick = function () {
      var p = activeProject();
      if (p) showProjectBreaks(p);
    };
    el('leaderboardBack').onclick = goBackView;
    el('shareAppBtn').onclick = function () { showSharePopup(); };
    el('leaderboardBtn').onclick = function () { showLeaderboard('settings'); };
    el('breakAddBtn').onclick = function () {
      if (settings.breaks.length >= 6) { toast(tr('Six breaks is plenty for one day', 'app')); return; }
      settings.breaks.push({ start: '12:00', end: '12:15' });
      saveSettings();
      renderBreakRows();
    };
    // Swipe right in Settings opens the leaderboard; swipe left there
    // comes back. (Buttons work too — the gesture is just the quick way.)
    (function () {
      var sx = null, sy = null;
      function start(ev) {
        var t = ev.touches && ev.touches[0];
        if (t) { sx = t.clientX; sy = t.clientY; }
      }
      function end(which) {
        return function (ev) {
          var t = ev.changedTouches && ev.changedTouches[0];
          if (t && sx != null && sy != null) {
            var dx = t.clientX - sx, dy = t.clientY - sy;
            if (Math.abs(dx) > 60 && Math.abs(dy) < 40) {
              if (which === 'settings' && dx > 0) showLeaderboard('settings');
              if (which === 'leaderboard' && dx < 0) {
                if (leaderboardReturn === 'complete') showPlacing();
                else showSettings();
              }
            }
          }
          sx = null; sy = null;
        };
      }
      el('view-settings').addEventListener('touchstart', start);
      el('view-settings').addEventListener('touchend', end('settings'));
      el('view-leaderboard').addEventListener('touchstart', start);
      el('view-leaderboard').addEventListener('touchend', end('leaderboard'));
    })();
    // box detail
    el('boxBack').onclick = goBackView;
    // stapling
    el('stapleBack').onclick = goBackView;
    el('stapleDone').onclick = onStapleDone;
    el('stapleCancel').onclick = function () { showPlacing(); };
    // settings
    el('settingsBack').onclick = goBackView;
    el('setPairs').addEventListener('change', function () {
      var t = settingsTarget();
      var v = Math.max(1, parseInt(el('setPairs').value, 10) || t.pairsPerBox);
      t.pairsPerBox = v;
      el('setPairs').value = v;
      saveSettingsTarget();
    });
    el('setFlipToggle').onclick = function () {
      var t = settingsTarget();
      t.flippingEnabled = !t.flippingEnabled;
      saveSettingsTarget();
      renderSettings();
    };
    el('manageBundlesBtn').onclick = function () { showBundles(); };
    el('qDown').onclick = function () { bumpQuickAdds(-1); };
    el('qUp').onclick = function () { bumpQuickAdds(1); };
    el('setDarkToggle').onclick = function () {
      settings.darkMode = !settings.darkMode;
      saveSettings();
      renderSettings();
    };
    el('scaleDown').onclick = function () { bumpScale(-0.05); };
    el('scaleUp').onclick = function () { bumpScale(0.05); };
    el('padScaleDown').onclick = function () { bumpPadScale(-0.05); };
    el('padScaleUp').onclick = function () { bumpPadScale(0.05); };
    el('setExperimentalToggle').onclick = function () {
      settings.experimental = !settings.experimental;
      saveSettings();
      renderAdvanced();
      toast(settings.experimental ? tr('Experimental features on', 'app') : tr('Experimental features off', 'app'));
    };
    el('setAwakeToggle').onclick = function () {
      settings.keepAwake = !settings.keepAwake;
      saveSettings();
      applyWakeLock();
      renderAdvanced();
      toast(settings.keepAwake ? tr('Screen will stay awake while placing', 'app') : tr('Screen can sleep again', 'app'));
    };
    document.addEventListener('visibilitychange', function () { applyWakeLock(); });
    el('languageBtn').onclick = function () { showLanguageChooser(); };
    el('advancedSettingsBtn').onclick = function () { showAdvanced(); };
    el('advancedBack').onclick = goBackView;
    el('scanEngineBtn').onclick = function () { showEngineChooser(); };
    el('spanishScopeBtn').onclick = function () { showSpanishScopeChooser(); };
    el('modulesBtn').onclick = function () { showModules(); };
    el('benchmarkBtn').onclick = function () { showBenchmark(); };
    el('benchmarkBack').onclick = goBackView;
    el('benchWebgpuBtn').onclick = function () { benchBackend = 'webgpu'; renderBenchmark(); };
    el('benchWasmBtn').onclick = function () { benchBackend = 'wasm'; renderBenchmark(); };
    el('benchBothBtn').onclick = function () { benchBackend = 'both'; renderBenchmark(); };
    el('benchFileBtn').onclick = function () { el('benchFileInput').click(); };
    el('benchFileInput').onchange = function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (f) { benchFile = f; benchFileName = f.name || 'Picked photo'; renderBenchmark(); }
      ev.target.value = '';
    };
    el('benchDefaultBtn').onclick = function () { benchFile = null; benchFileName = ''; renderBenchmark(); };
    el('benchRunBtn').onclick = function () { runBenchmark(); };
    el('benchCopyBtn').onclick = function () { copyBenchLog(); };
    el('modulesBack').onclick = goBackView;
    el('moduleBack').onclick = goBackView;
    el('moduleReinstall').onclick = function () {
      var mod = moduleById(currentModuleId);
      if (mod) reinstallModule(mod);
    };
    el('installAppBtn').onclick = onInstallApp;
    el('shareProjectBtn').onclick = function () {
      var p = settingsCtx.project;
      if (p) showShareProject(p);
    };
    el('checkUpdatesBtn').onclick = onUpdateButton;
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      installPromptEvt = e;
      updateInstallBtn();
    });
    window.addEventListener('appinstalled', function () {
      installPromptEvt = null;
      updateInstallBtn();
      toast(tr('App installed', 'app'));
    });
    var nav = window.navigator || {};
    if ('serviceWorker' in nav) {
      nav.serviceWorker.register('sw.js').catch(function () {});
    }
    el('resetProjectBtn').onclick = onResetProject;
    el('resetDefaultsBtn').onclick = function () {
      var isProj = settingsCtx.mode === 'project' && !!settingsCtx.project;
      showModal({
        title: tr('Reset to defaults?', 'app'),
        message: isProj
          ? tr("Reset this project's pairs per box, flipping and bundles to the current defaults?", 'app')
          : tr('Restores pairs per box (25), bundles, quick-add buttons, UI scale, dark mode and break times to the original settings.', 'app'),
        rowButtons: true,
        buttons: [
          {
            label: tr('Reset', 'app'), danger: true, onClick: function () {
              if (isProj) {
                var p = settingsCtx.project;
                p.pairsPerBox = settings.pairsPerBox;
                p.flippingEnabled = settings.flippingEnabled;
                p.bundles = cloneBundles(settings.bundles);
                persist();
              } else {
                var keepLanguage = settings.language;
                var keepSpanishScope = settings.spanishScope;
                settings = defaultSettings();
                settings.language = keepLanguage;
                settings.spanishScope = keepSpanishScope;
                saveSettings();
              }
              renderSettings();
              toast(tr('Settings reset', 'app'));
            }
          },
          { label: tr('Cancel', 'app') }
        ]
      });
    };
    // bundles
    el('bundleAdd').onclick = function () {
      var t = settingsTarget();
      var n = t.bundles.length + 1;
      t.bundles.push({ name: 'bundle ' + n, layers: 6 });
      saveSettingsTarget();
      renderBundles();
    };
    el('bundlesBack').onclick = goBackView;
    el('bundlesDone').onclick = onBundlesDone;
    // straight mix
    el('mixSizesBack').onclick = goBackView;
    el('mixSizesAdd').onclick = function () {
      var p = activeProject();
      if (!p) return;
      p.mixEntries.push({ size: '', qty: 0 });
      persist();
      renderMixSizes();
    };
    el('mixSizesDone').onclick = function () {
      var p = activeProject();
      if (!p) return showProjects();
      var rows = p.mixEntries || [];
      var partial = rows.some(function (e) {
        var hasSize = (e.size || '').trim().length > 0, hasQty = (e.qty || 0) > 0;
        return hasSize !== hasQty;
      });
      if (partial) { toast(tr('Every row needs a size and a quantity', 'main')); return; }
      p.mixEntries = rows.filter(function (e) {
        return (e.size || '').trim().length > 0 && (e.qty || 0) > 0;
      });
      if (!p.mixEntries.length) { toast(tr('Add at least one size', 'main')); return; }
      persist();
      showMixCapacity();
    };
    el('mixCapBack').onclick = goBackView;
    el('mixCapDone').onclick = function () {
      var p = activeProject();
      if (!p) return showProjects();
      var v = Math.max(0, parseInt(el('mixCapInput').value, 10) || 0);
      if (!(v > 0)) { toast(tr('Enter how many fit in each box', 'main')); return; }
      p.boxCapacity = v;
      persist();
      showMixBoxes();
    };
    el('mixBoxesBack').onclick = goBackView;
    el('mixBoxesOverride').onclick = function () {
      var p = activeProject();
      if (!p) return showProjects();
      p.mixNoSafety = !p.mixNoSafety;
      persist();
      showMixBoxes();
    };
    el('mixBoxesSave').onclick = function () {
      var p = activeProject();
      if (!p) return showProjects();
      p.locked = true;
      ensureMixPlacing(p);
      persist();
      toast(tr('Project saved', 'main'));
      showMixPlacing();
    };
    el('mixPlacingBack').onclick = goBackView;
    el('mixSizeBig').onclick = onMixSizeJump;
    el('mixPlacingTitle').onclick = onMixSizeJump;
    el('mixLeft').onclick = function () {
      var p = activeProject();
      if (!p) return;
      p.mixViewIdx = Math.max(0, p.mixViewIdx - 1);
      persist();
      renderMixPlacing();
    };
    el('mixRight').onclick = function () {
      var p = activeProject();
      if (!p) return;
      p.mixViewIdx = Math.min(p.mixEntries.length - 1, p.mixViewIdx + 1);
      persist();
      renderMixPlacing();
    };
    el('mixUndo').onclick = onMixUndo;
    el('mixFinishSize').onclick = askMixLeftOff;
    el('mixBoxMenuBtn').onclick = onMixBoxMenu;
    el('mixBoxBack').onclick = goBackView;
    el('mixConsolidateBack').onclick = function () { showProjects(); };
    el('mixPlacingSettings').onclick = function () { settingsReturn = 'mixplacing'; showSettings('project', activeProject()); };
    el('mixBoxSettings').onclick = function () { settingsReturn = 'mixbox'; showSettings('project', activeProject()); };
    // Tapping the dim area outside a popup closes it (back gesture does
    // the same via popstate). A tap on the popup itself must not close
    // it, so only the overlay — never the box — dismisses.
    el('modalOverlay').addEventListener('click', function (ev) {
      if (ev.target === el('modalOverlay')) dismissModal();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    wire();
    el('projectsTitle').textContent = 'Jeans Mixing ' + APP_VERSION;
    showProjects();
  });
})();
