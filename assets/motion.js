/* Motion, the parts that need a number: the KPI count-up. Everything else is
   CSS. A count-up never fights the app: if the app writes a new value while
   the animation is running, the animation stops and leaves the new value. */
(function(){
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function off(){ return (reduce && reduce.matches) || document.documentElement.getAttribute('data-motion') === 'off'; }

  function countUp(el){
    if(!el || off()) return;
    var target = parseInt(String(el.textContent).replace(/[^\d]/g, ''), 10);
    if(isNaN(target) || target <= 0 || target > 100000) return;
    var start = performance.now(), dur = 400, done = false;
    function frame(now){
      if(done) return;
      var t = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - t, 3);
      var v = String(Math.round(target * eased));
      if(el.textContent !== v && el.textContent !== String(target) && t < 1){ done = true; return; }
      el.textContent = v;
      if(t < 1) requestAnimationFrame(frame);
      else { el.textContent = String(target); done = true; }
    }
    el.textContent = '0';
    requestAnimationFrame(frame);
  }

  function run(){
    var ids = ['statTasks', 'statDone', 'statFocus', 'statStreak'];
    ids.forEach(function(id){ countUp(document.getElementById(id)); });
  }

  function boot(){
    var last = null;
    function paint(){
      var on = document.querySelector('.page.on');
      if(!on || on.id !== 'p-overview' || on === last) return;
      last = on;
      setTimeout(run, 120);
    }
    paint();
    var nav = document.getElementById('nav');
    if(nav) new MutationObserver(paint).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('studydesk-workspace', function(){ last = null; paint(); });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(boot, 0); });
  else setTimeout(boot, 0);
})();
