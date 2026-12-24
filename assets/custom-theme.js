/* =========================================================================
   StudyDesk custom theme designer
   The user picks four colours: background, card surface, accent, text.
   Everything else - hairlines, muted and faint ink, hover and border variants,
   the accent's bright/dim pair, the good/bad pair - is derived here with real
   WCAG contrast maths, not eyeballed. A combination that cannot reach 4.5:1
   for body text is corrected and the picker says so, so nothing unreadable can
   be saved.

   Storage: inside the prefs object the app already syncs (SD.prefs), under
   `custom`, with `theme: "custom"`. The head snippet in index.html applies the
   same palette before first paint, so there is no flash of the default theme.
   ========================================================================= */
(function(){
  'use strict';

  /* ---------- colour maths ---------- */
  function hex2rgb(h){
    h = String(h||'').trim().replace('#','');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
  }
  function rgb2hex(rgb){
    return '#' + rgb.map(function(v){
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length === 1 ? '0'+s : s;
    }).join('');
  }
  function chan(c){ c /= 255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); }
  function lum(rgb){ return 0.2126*chan(rgb[0]) + 0.7152*chan(rgb[1]) + 0.0722*chan(rgb[2]); }
  function ratio(a, b){
    var la = lum(a), lb = lum(b);
    if (la < lb) { var t = la; la = lb; lb = t; }
    return (la + 0.05) / (lb + 0.05);
  }
  function mix(a, b, t){
    return [ a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t ];
  }
  function rgba(rgb, a){
    return 'rgba(' + Math.round(rgb[0]) + ',' + Math.round(rgb[1]) + ',' + Math.round(rgb[2]) + ',' + a + ')';
  }
  /* Push `fg` toward black or white (whichever the background is further from)
     until it clears `target` against every background in `bgs`. */
  function toward(fg, bgs, target){
    var dir = lum(bgs[0]) > 0.35 ? [0,0,0] : [255,255,255];
    var best = fg;
    for (var t = 0; t <= 1.0001; t += 0.02){
      var cand = mix(fg, dir, t);
      var ok = true;
      for (var i = 0; i < bgs.length; i++) if (ratio(cand, bgs[i]) < target) { ok = false; break; }
      best = cand;
      if (ok) return { rgb: cand, fixed: t > 0, t: t };
    }
    return { rgb: best, fixed: true, t: 1 };
  }

  /* ---------- derivation ---------- */
  function derive(input){
    var bg   = hex2rgb(input.bg)     || [11,10,9];
    var panel= hex2rgb(input.panel)  || mix(bg,[255,255,255],0.04);
    var accent = hex2rgb(input.accent) || [201,169,106];
    var text = hex2rgb(input.text)   || [240,236,228];
    var bgs = [bg, panel];
    var rawTextBg = ratio(text, bg), rawTextPanel = ratio(text, panel), rawAccentPanel = ratio(accent, panel);

    var notes = [];
    var t = toward(text, bgs, 4.5);
    if (t.fixed){ text = t.rgb; notes.push('text'); }
    var a = toward(accent, [panel, bg], 3.0);
    if (a.fixed){ accent = a.rgb; notes.push('accent'); }

    var mutedSrc = mix(text, bg, 0.45);
    var muted = toward(mutedSrc, bgs, 4.5);
    var faint = toward(mix(text, bg, 0.62), [bg], 3.0);
    var bright = toward(mix(accent, [255,255,255], 0.35), [bg], 4.5);
    var green = toward([79,191,135], [bg], 3.0);
    var red = toward([224,108,108], [bg], 3.0);

    var line = mix(bg, text, 0.18);
    if (ratio(line, bg) < 1.25) line = mix(bg, text, 0.26);
    var lineSoft = mix(bg, text, 0.10);
    if (ratio(lineSoft, bg) < 1.12) lineSoft = mix(bg, text, 0.16);

    return {
      vars: {
        '--bg': rgb2hex(bg),
        '--bg-2': rgb2hex(mix(bg, text, 0.045)),
        '--panel': rgb2hex(panel),
        '--panel-2': rgb2hex(mix(panel, text, 0.06)),
        '--line': rgb2hex(line),
        '--line-soft': rgb2hex(lineSoft),
        '--gold': rgb2hex(accent),
        '--gold-bright': rgb2hex(bright.rgb),
        '--gold-dim': rgba(accent, 0.55),
        '--text': rgb2hex(text),
        '--muted': rgb2hex(muted.rgb),
        '--muted-2': rgb2hex(faint.rgb),
        '--green': rgb2hex(green.rgb),
        '--red': rgb2hex(red.rgb),
        '--r': '14px'
      },
      notes: notes,
      raw: { textBg: rawTextBg, textPanel: rawTextPanel, accentPanel: rawAccentPanel },
      ratios: {
        textBg: ratio(text, bg),
        textPanel: ratio(text, panel),
        mutedBg: ratio(muted.rgb, bg),
        faintBg: ratio(faint.rgb, bg),
        accentPanel: ratio(accent, panel)
      }
    };
  }

  /* ---------- apply ---------- */
  var VARS = null;
  function applyVars(vars){
    VARS = vars;
    var root = document.documentElement;
    for (var k in vars) root.style.setProperty(k, vars[k]);
    root.setAttribute('data-theme-custom','1');
    if (document.body) document.body.setAttribute('data-theme','custom');
  }
  function clearVars(){
    var root = document.documentElement;
    if (VARS) for (var k in VARS) root.style.removeProperty(k);
    VARS = null;
    root.removeAttribute('data-theme-custom');
  }

  /* ---------- prefs ---------- */
  function prefs(){
    try {
      if (window.SD && SD.prefs && SD.prefs.get) return SD.prefs.get() || {};
      return JSON.parse(localStorage.getItem('studydesk.prefs.v1') || '{}') || {};
    } catch(e){ return {}; }
  }
  function savePrefs(p){
    try {
      if (window.SD && SD.prefs && SD.prefs.set) { SD.prefs.set(p); return true; }
      localStorage.setItem('studydesk.prefs.v1', JSON.stringify(p));
      return true;
    } catch(e){ return false; }
  }
  function current(){ return prefs().custom || null; }

  /* ---------- i18n ---------- */
  var L = {
    en: {
      title: 'Design your own', bg: 'Background', panel: 'Card surface', accent: 'Accent', text: 'Text',
      open: 'Design your own', apply: 'Apply', reset: 'Reset to preset', hint: 'Muted and faint text, hairlines and hover states are derived from these four.',
      fixText: 'Text was adjusted to stay readable (4.5:1).', fixAccent: 'Accent was adjusted to stay visible (3:1).',
      ratioBody: 'Body text', ratioAccent: 'Accent on cards', bad: 'Too low', ok: 'OK'
    },
    ar: {
      title: 'صمّم ألوانك', bg: 'الخلفية', panel: 'سطح الكارت', accent: 'اللون المميز', text: 'النص',
      open: 'صمّم ألوانك', apply: 'تطبيق', reset: 'رجوع للثيمات', hint: 'النص الباهت والخطوط والحالات كلها تتولد من الأربعة دول.',
      fixText: 'تم تعديل لون النص ليبقى مقروءًا (4.5:1).', fixAccent: 'تم تعديل اللون المميز ليبقى واضحًا (3:1).',
      ratioBody: 'نص المحتوى', ratioAccent: 'المميز على الكارت', bad: 'منخفض', ok: 'مقبول'
    }
  };
  function t(k){
    var lang = (document.documentElement.lang || 'en').slice(0,2);
    return (L[lang] && L[lang][k]) || L.en[k] || k;
  }

  /* ---------- picker UI ---------- */
  var panelEl = null;
  function el(tag, cls, txt){
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function buildPicker(){
    if (panelEl) return panelEl;
    var p = el('div','sd-custom-panel');
    p.id = 'sdCustomPanel';
    p.hidden = true;
    p.setAttribute('role','dialog');
    p.setAttribute('aria-label', t('title'));

    var head = el('div','sd-cp-head');
    head.appendChild(el('b','', t('title')));
    var close = el('button','sd-cp-x','✕');
    close.type = 'button';
    close.setAttribute('aria-label','Close');
    head.appendChild(close);
    p.appendChild(head);

    var c0 = current() || {};
    var cur = { bg: c0.bg || '#0b0a09', panel: c0.panel || '#15120f', accent: c0.accent || '#c9a96a', text: c0.text || '#f0ece4' };
    var fields = [['bg',cur.bg],['panel',cur.panel],['accent',cur.accent],['text',cur.text]];
    var inputs = {};
    fields.forEach(function(f){
      var row = el('label','sd-cp-row');
      row.appendChild(el('span','sd-cp-lab', t(f[0])));
      var inp = el('input');
      inp.type = 'color';
      inp.value = f[1];
      inp.setAttribute('data-k', f[0]);
      var hex = el('span','sd-cp-hex', f[1]);
      row.appendChild(inp);
      row.appendChild(hex);
      inputs[f[0]] = { input: inp, hex: hex };
      inp.addEventListener('input', update);
      p.appendChild(row);
    });

    p.appendChild(el('div','sd-cp-hint', t('hint')));

    var meter = el('div','sd-cp-meter');
    p.appendChild(meter);

    var actions = el('div','sd-cp-actions');
    var applyBtn = el('button','btn solid sm', t('apply'));
    applyBtn.type = 'button';
    var resetBtn = el('button','btn quiet sm', t('reset'));
    resetBtn.type = 'button';
    actions.appendChild(applyBtn);
    actions.appendChild(resetBtn);
    p.appendChild(actions);

    document.body.appendChild(p);

    close.addEventListener('click', function(){ p.hidden = true; });
    applyBtn.addEventListener('click', function(){
      var vals = read();
      var d = derive(vals);
      applyVars(d.vars);
      var prefsObj = prefs();
      prefsObj.theme = 'custom';
      prefsObj.custom = { bg: vals.bg, panel: vals.panel, accent: vals.accent, text: vals.text, vars: d.vars };
      savePrefs(prefsObj);
      if (window.SD && SD.applyPrefs) { try { SD.applyPrefs(); } catch(e){} }
      if (window.SD && SD.toast) SD.toast(t('title'));
      p.hidden = true;
    });
    resetBtn.addEventListener('click', function(){
      clearVars();
      var prefsObj = prefs();
      prefsObj.theme = 'dark';
      delete prefsObj.custom;
      savePrefs(prefsObj);
      if (window.SD && SD.applyPrefs) { try { SD.applyPrefs(); } catch(e){} }
      p.hidden = true;
    });

    function read(){
      var o = {};
      for (var k in inputs) o[k] = inputs[k].input.value;
      return o;
    }
    function update(){
      var vals = read();
      for (var k in inputs) inputs[k].hex.textContent = vals[k];
      var d = derive(vals);
      meter.innerHTML = '';
      function line(label, r, need){
        var row = el('div','sd-cp-m');
        row.appendChild(el('span','', label));
        var v = el('b','', r.toFixed(1) + ':1');
        if (r < need) v.className = 'bad';
        row.appendChild(v);
        meter.appendChild(row);
      }
      line(t('ratioBody'), Math.min(d.raw.textBg, d.raw.textPanel), 4.5);
      line(t('ratioAccent'), d.raw.accentPanel, 3.0);
      if (d.notes.indexOf('text') >= 0) meter.appendChild(el('div','sd-cp-note', t('fixText')));
      if (d.notes.indexOf('accent') >= 0) meter.appendChild(el('div','sd-cp-note', t('fixAccent')));
    }
    p.__update = update;
    p.__lang = document.documentElement.lang || 'en';
    update();
    return p;
  }

  function openPicker(){
    if (panelEl && panelEl.__lang && panelEl.__lang !== (document.documentElement.lang || 'en')){
      if (panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
      panelEl = null;
    }
    var p = buildPicker();
    var menu = document.getElementById('themeMenu');
    if (menu) menu.hidden = true;
    p.hidden = false;
    if (p.__update) p.__update();
  }

  /* Add the entry to the theme menu the app builds at runtime. */
  function decorateMenu(){
    var menu = document.getElementById('themeMenu');
    if (!menu) return;
    var existing = menu.querySelector('.sd-custom-entry');
    if (existing){
      var lab = existing.querySelector('.nm');
      if (lab && lab.textContent !== t('open')) lab.textContent = t('open');
      return;
    }
    var btn = el('button','sd-custom-entry');
    btn.type = 'button';
    btn.setAttribute('role','menuitemradio');
    btn.setAttribute('data-theme-key','custom');
    var sw = el('span','sw custom');
    btn.appendChild(sw);
    btn.appendChild(el('span','nm', t('open')));
    btn.appendChild(el('span','tick','✓'));
    btn.addEventListener('click', function(ev){
      ev.stopPropagation();
      menu.hidden = true;
      openPicker();
    });
    menu.appendChild(btn);
  }
  function watch(){
    decorateMenu();
    /* Choosing a preset must drop the inline custom palette, or the two would
       half-mix (inline vars win wherever the preset does not set its own). */
    document.addEventListener('click', function(ev){
      var btn = ev.target && ev.target.closest ? ev.target.closest('#themeMenu button') : null;
      if (btn && !btn.classList.contains('sd-custom-entry')) clearVars();
    }, true);
    var mo = new MutationObserver(function(){ decorateMenu(); });
    mo.observe(document.body, {childList:true, subtree:true});
  }

  /* ---------- boot ---------- */
  window.SDCustom = {
    derive: derive, applyVars: applyVars, clearVars: clearVars,
    open: openPicker, current: current
  };

  function boot(){
    var p = prefs();
    if (p.theme === 'custom' && p.custom){
      var d = derive(p.custom);
      applyVars(d.vars);
    }
    watch();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
