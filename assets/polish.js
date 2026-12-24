/* StudyDesk polish - custom icon set (replaces the mixed text glyphs).
   Idempotent: each button is painted once and marked with data-sdicon, so a
   re-render can repaint without doubling up. No handlers are touched. */
(function(){
  var S = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  var ICONS = {
    fsDown: '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><path d="M3 4h6M6 4v8"/><path d="M11 6l2 2 2-2"/></g></svg>',
    fsUp:   '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><path d="M3 4h6M6 4v8"/><path d="M11 10l2-2 2 2"/></g></svg>',
    themeBtn: '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><circle cx="8" cy="8" r="5.4"/><path d="M8 2.6v10.8" /><path d="M8 2.6a5.4 5.4 0 0 1 0 10.8z" fill="currentColor" stroke="none"/></g></svg>',
    backupBtn: '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><path d="M8 11V3.6"/><path d="M5.2 6.2L8 3.4l2.8 2.8"/><path d="M3 12.4h10"/></g></svg>',
    profileBtn: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><circle cx="8" cy="5.6" r="2.6"/><path d="M3.4 13c.7-2.4 2.5-3.6 4.6-3.6S12 10.6 12.6 13"/></g></svg>'
  };
  function paint(){
    for (var id in ICONS){
      var el = document.getElementById(id);
      if (!el || el.getAttribute('data-sdicon') === '1') continue;
      el.innerHTML = ICONS[id];
      el.setAttribute('data-sdicon','1');
    }
    var sp = document.querySelector('.ai-fab .sp');
    if (sp && sp.getAttribute('data-sdicon') !== '1'){
      sp.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><g '+S+'><path d="M8 2.4l1.5 3.9 3.9 1.5-3.9 1.5L8 13.2 6.5 9.3 2.6 7.8l3.9-1.5z"/></g></svg>';
      sp.setAttribute('data-sdicon','1');
    }
  }
  function boot(){
    paint();
    var pending = false;
    var mo = new MutationObserver(function(){
      if (pending) return;
      pending = true;
      requestAnimationFrame(function(){ pending = false; paint(); });
    });
    mo.observe(document.body, {childList:true, subtree:true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
