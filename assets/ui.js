/* The usability layer: the More menu in the top bar and the three daily
   actions on the overview. Everything here is additive - the pages, the
   router and every existing control keep working exactly as before. */
(function(){
  var SD = window.SD;
  if(!SD) return;

  /* new labels go through the same dictionary the rest of the app uses */
  var dict = (SD.i18n && SD.i18n.dict) || null;
  if(dict){
    dict['More'] = 'المزيد';
    dict['Start focus'] = 'ابدأ تركيز';
    dict['Quick exam'] = 'امتحان سريع';
    dict['Add task'] = 'ضيف مهمة';
    dict['25 min, one subject'] = '٢٥ دقيقة، مادة واحدة';
    dict['From your book'] = 'من كتابك';
    dict['Something to do'] = 'حاجة محتاجة تتعمل';
  }

  function $(id){ return document.getElementById(id); }
  function go(page){ var a = document.querySelector('#nav a[href="#' + page + '"]'); if(a) a.click(); }

  function initQuick(){
    var f = $('qaFocus'), e = $('qaExam'), t = $('qaTask');
    if(f) f.addEventListener('click', function(){
      go('focus');
      setTimeout(function(){ var b = $('startBtn'); if(b) b.click(); }, 260);
    });
    if(e) e.addEventListener('click', function(){ go('exams'); });
    if(t) t.addEventListener('click', function(){
      var input = $('taskTitle');
      if(input){
        input.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(function(){ input.focus({ preventScroll: true }); }, 320);
      }
    });
  }

  /* ---- the daily goal: his number, with quick picks beside it ---- */
  var GOAL_PRESETS = [60, 90, 120, 180, 240];
  function initGoal(){
    var input = document.getElementById('goalInput');
    if(!input) return;
    var wrap = document.getElementById('goalPresets');
    function current(){
      return (SD.goalMins && SD.goalMins()) || 240;
    }
    function commit(v, quiet){
      var n = SD.setGoal ? SD.setGoal(v) : null;
      if(n === null || n === false){ input.value = String(current()); return; }
      input.value = String(n);
      paintPresets();
      if(!quiet && SD.toast) SD.toast((SD.lang() === 'ar' ? 'هدف التركيز اليومي: ' : 'Daily focus goal: ') + n + (SD.lang() === 'ar' ? ' دقيقة' : ' min'), 'ok');
    }
    function paintPresets(){
      if(!wrap) return;
      var now = current();
      Array.prototype.forEach.call(wrap.querySelectorAll('button'), function(b){
        b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-min')) === now));
      });
    }
    if(wrap){
      GOAL_PRESETS.forEach(function(m){
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-min', String(m));
        b.textContent = m + (SD.lang() === 'ar' ? ' د' : 'm');
        b.addEventListener('click', function(){ commit(m); });
        wrap.appendChild(b);
      });
    }
    input.value = String(current());
    paintPresets();
    input.addEventListener('change', function(){ commit(input.value); });
    input.addEventListener('blur', function(){ commit(input.value, true); });
    input.addEventListener('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); commit(input.value); input.blur(); } });
    if(SD.onLangChange){
      var prev = SD.onLangChange;
      SD.onLangChange = function(){
        if(typeof prev === 'function') prev();
        if(wrap){
          Array.prototype.forEach.call(wrap.querySelectorAll('button'), function(b){
            b.textContent = b.getAttribute('data-min') + (SD.lang() === 'ar' ? ' د' : 'm');
          });
        }
        paintPresets();
      };
    }
  }


  /* ---- the More menu: only exists on phone widths ---- */
  function initMore(){
    var btn = document.getElementById('navMoreBtn'), menu = document.getElementById('navMore');
    if(!btn || !menu) return;
    function close(){ menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    function open(){
      if(menu.parentNode !== document.body) document.body.appendChild(menu);
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      /* place it under the button and keep it inside the viewport in both directions */
      var b = btn.getBoundingClientRect();
      var w = menu.offsetWidth || 200;
      var left = b.left;
      if(left + w > window.innerWidth - 10) left = window.innerWidth - 10 - w;
      if(left < 10) left = 10;
      menu.style.left = Math.round(left) + 'px';
      menu.style.top = Math.round(b.bottom + 8) + 'px';
    }
    btn.addEventListener('click', function(e){ e.stopPropagation(); e.preventDefault(); if(menu.hidden) open(); else close(); });
    document.addEventListener('click', function(e){
      if(menu.hidden) return;
      if(menu.contains(e.target) || e.target === btn || btn.contains(e.target)) return;
      close();
    }, true);
    document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && !menu.hidden) close(); });
    window.addEventListener('scroll', function(){ if(!menu.hidden) close(); }, { passive: true });
    window.addEventListener('resize', function(){ if(!menu.hidden) close(); });
    menu.addEventListener('click', function(e){
      var a = e.target && e.target.closest ? e.target.closest('a') : null;
      if(a) close();
    });
    function paint(){
      var on = false;
      Array.prototype.forEach.call(menu.querySelectorAll('a'), function(a){ if(a.classList.contains('active')) on = true; });
      btn.classList.toggle('has-active', on);
    }
    new MutationObserver(paint).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
    paint();
  }

  function boot(){ initMore(); initQuick(); initGoal(); if(SD.i18nPass) SD.i18nPass(); }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(boot, 0); });
  else setTimeout(boot, 0);
})();
