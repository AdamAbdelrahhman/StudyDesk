/* ===== 01-studyWorkspace.js ===== */
/* StudyDesk's local workspace is always writable, including while offline.
   Only the five explicitly named stores get a cloud representation. */
(function(){
  var SD = window.SD = window.SD || {};
  /* Every store a student expects to follow them to another device belongs in
     `cloud`. The 2026-12-24 sync audit found flashcards, exams, notes, mistakes,
     XP and the page lock were local-only, so the phone and the laptop drifted
     apart; they now sync like tasks and the calendar. */
  /* The Firestore rules for studydeskUsers/{uid} accept exactly these five
     store keys. A document that carries any other key is rejected whole, which
     is why syncing `focus` silently killed every push: once a student had one
     focus session, nothing synced at all. Keep this list to the keys the rules
     allow; everything else travels packed inside `prefs` (see PACKED below). */
  var cloud = {
    tasks:'studydesk.tasks.v1', schedule:'studydesk.schedule.v1',
    curriculum:'studydesk.curriculum.v1', prefs:'studydesk.prefs.v1', catalogue:'studydesk.catalogue.v1'
  };
  var packed = {
    focus:'studydesk.focus.v1', cards:'studydesk.cards.v1', exams:'studydesk.exams.v1',
    notes:'studydesk.notes.v1', mistakes:'studydesk.mistakes.v1', game:'studydesk.game.v1',
    lock:'studydesk.sessionlock.v1',
    /* private lessons used to stay on the device that made them, so the other
       device's empty copy looked like the truth. They travel now. */
    private:'studydesk.private-lessons.v1'
  };
  var local = Object.values(cloud).concat(Object.values(packed)).concat(['studydesk.ai.v1','studydesk.ai.cache.v1',
    'studydesk.private-lessons.v1','studydesk.quiz.v1','studydesk.focus.session.v1',
    'studydesk.login.seen.v1','studydesk.intel.dismiss.v1']);
  var prefix = 'studydesk-private-account:', guestClock = 'studydesk-private-guest-clock', active = null, seq = 0;
  var writer = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ('sd-' + Math.random().toString(36).slice(2));
  function parse(raw, fallback){ try { return JSON.parse(raw) ?? fallback; } catch(e){ return fallback; } }
  function get(k){ return localStorage.getItem(k); }
  function put(k,v){ localStorage.setItem(k,v); }
  function disk(id){ return parse(get(prefix+id), {}); }
  function save(id, rows){ put(prefix+id, JSON.stringify(rows)); }
  function jsonObj(x){ return !!x && typeof x==='object' && !Array.isArray(x); }
  function valid(key, raw){
    if(typeof raw!=='string') return false;
    var x = parse(raw, null);
    if(x===null) return false;
    if(key===cloud.tasks || key===cloud.schedule || key===cloud.focus ||
       key===cloud.cards || key===cloud.exams || key===cloud.notes) return Array.isArray(x);
    if(key===cloud.curriculum) return jsonObj(x) && Array.isArray(x.subjects);
    if(key===cloud.catalogue) return jsonObj(x) && typeof x.grade==='string' && ['1','2'].includes(x.term);
    if(key===packed.cards || key===packed.exams || key===packed.notes || key===packed.focus) return Array.isArray(x);
    if(key===packed.mistakes) return jsonObj(x) && (!x.items || jsonObj(x.items));
    if(key===packed.game) return jsonObj(x) && (!x.seen || jsonObj(x.seen));
    if(key===packed.lock) return jsonObj(x) && (!x.code || typeof x.code==='string') && (x.on===undefined || typeof x.on==='boolean');
    if(key===packed.private) return jsonObj(x) && (!x.rules || Array.isArray(x.rules)) && (!x.done || jsonObj(x.done)) && (!x.gone || jsonObj(x.gone));
    /* the theme list is checked by shape, not by name: a new theme must never
       make the whole workspace fail to sync the way the eight-theme build did */
    if(key===cloud.prefs) return jsonObj(x) && ['ar','en'].includes(x.lang) &&
      typeof x.theme==='string' && x.theme.length>0 && x.theme.length<=24 &&
      (x.fs===undefined || (Number.isInteger(x.fs) && x.fs>=0 && x.fs<=4)) &&
      (!x.track || ['arabic','languages'].includes(x.track)) && (!x.medium || ['en','fr'].includes(x.medium));
    return local.includes(key) && x!==null;
  }
  /* An empty store is not a deletion. Absence of records on one side must
     never overwrite records on the other; a removal has to be an explicit
     removal on the device that holds them. */
  function emptyStore(raw){
    var x = parse(raw, null);
    if(x === null || x === undefined) return true;
    if(Array.isArray(x)) return x.length === 0;
    if(jsonObj(x)){
      if(Array.isArray(x.rules) && x.rules.length) return false;
      if(Array.isArray(x.items) && x.items.length) return false;
      if(Array.isArray(x.subjects) && x.subjects.length) return false;
      return Object.keys(x).length === 0 ||
        (Array.isArray(x.rules) && Object.keys(x.done || {}).length === 0);
    }
    return false;
  }
  function keepsRecords(raw){ return !emptyStore(raw); }

  function newer(a,b){
    if(!a) return false;
    if(!b) return true;
    return a.updatedAt>b.updatedAt || (a.updatedAt===b.updatedAt && a.writer>b.writer);
  }
  function snapshot(id, rows, suffix){
    var key=prefix+id+suffix;
    if(get(key)!==null || !Object.keys(rows).length) return;
    var data={}; Object.keys(rows).forEach(function(k){ if(local.includes(k) && rows[k]) data[k]=parse(rows[k].raw,null); });
    put(key,JSON.stringify({app:'StudyDesk',version:2,savedAt:new Date().toISOString(),data:data}));
  }
  function guestRecords(){
    var stamps=parse(get(guestClock), {}), data={};
    local.forEach(function(k){
      var raw=get(k);
      if(valid(k,raw)){
        var stamp=stamps[k];
        data[k]={raw:raw,updatedAt:stamp?stamp.updatedAt:0,writer:stamp?stamp.writer:'legacy'};
      }
    });
    return data;
  }
  /* ---- conflict merge: two devices editing the same store must both keep
     their work. Lists are unioned by id, maps by key, counters take the max;
     only stores without per-record identity fall back to newest-wins. ---- */
  /* a store's short name -> the localStorage key it lives under; packed stores
     keep their own key on disk and only travel inside prefs */
  function keyOf(name){ return cloud[name] || packed[name] || name; }
  function isSynced(k){ return Object.values(cloud).includes(k) || Object.values(packed).includes(k); }
  function cleanPrefs(raw){
    var o = parse(raw, null);
    if(!jsonObj(o)) return raw;
    var copy = Object.assign({}, o);
    delete copy.__pack;
    delete copy.__v;
    return JSON.stringify(copy);
  }
  function packOf(raw){
    var o = parse(raw, null);
    return (jsonObj(o) && jsonObj(o.__pack)) ? o.__pack : {};
  }
  function idOf(x){ return String((x && (x.id || x.key || x.uid || x.slug)) || ''); }
  /* records without an id still need an identity, or every merge keeps both
     copies and a timetable ends up repeating one lesson down the page */
  function anonKey(x){
    if(!jsonObj(x)) return '';
    var o = {};
    Object.keys(x).sort().forEach(function(k){
      if(k === 'done' || k === 'doneAt' || k === 'updated' || k === 'updatedAt') return;
      o[k] = x[k];
    });
    return '#' + JSON.stringify(o);
  }
  function stampOf(x){
    if(!x || typeof x !== 'object') return '';
    return String(x.updated || x.updatedAt || x.lastAt || x.created || x.date || x.due || '');
  }
  function better(x, y){
    if(jsonObj(x) && jsonObj(y)){
      if(x.done === true && y.done !== true) return x;
      if(y.done === true && x.done !== true) return y;
    }
    var sx = stampOf(x), sy = stampOf(y);
    if(sx !== sy) return sx > sy ? x : y;
    var jx = JSON.stringify(x) || '', jy = JSON.stringify(y) || '';
    return jx <= jy ? x : y;
  }
  function mergeList(a, b){
    var out = [], at = {};
    function add(list){
      (Array.isArray(list) ? list : []).forEach(function(item){
        if(item === null || item === undefined) return;
        var id = (typeof item === 'object') ? (idOf(item) || anonKey(item)) : '';
        if(!id){ out.push(item); return; }
        if(at[id] === undefined){ at[id] = out.length; out.push(item); return; }
        out[at[id]] = better(out[at[id]], item);
      });
    }
    add(b); add(a);
    return out;
  }
  function mergeMap(a, b){
    var out = {}, i;
    b = jsonObj(b) ? b : {};
    a = jsonObj(a) ? a : {};
    for(i in b) if(Object.prototype.hasOwnProperty.call(b, i)) out[i] = b[i];
    for(i in a) if(Object.prototype.hasOwnProperty.call(a, i)) out[i] = Object.prototype.hasOwnProperty.call(out, i) ? better(out[i], a[i]) : a[i];
    return out;
  }
  function mergeCounters(a, b){
    var out = {}, i;
    b = jsonObj(b) ? b : {};
    a = jsonObj(a) ? a : {};
    for(i in b) out[i] = b[i];
    for(i in a){
      if(!Object.prototype.hasOwnProperty.call(out, i)) out[i] = a[i];
      else if(typeof out[i] === 'number' && typeof a[i] === 'number') out[i] = Math.max(out[i], a[i]);
      else out[i] = better(out[i], a[i]);
    }
    return out;
  }
  /* Private lessons: every rule on either device survives, and a tick on
     either copy stays. Nothing here can delete a rule - only an explicit
     delete removes one, and that delete happens on the device that owns it
     before the merge ever runs. */
  function mergePrivate(a, b){
    var out = { v: 1, rules: [], done: {} }, at = {};
    function addRules(list){
      (Array.isArray(list) ? list : []).forEach(function(r){
        if(!jsonObj(r)) return;
        var id = idOf(r) || anonKey(r);
        if(!id) return;
        if(at[id] === undefined){ at[id] = out.rules.length; out.rules.push(r); return; }
        out.rules[at[id]] = better(out.rules[at[id]], r);
      });
    }
    addRules(b.rules); addRules(a.rules);
    /* A deletion is a record of its own, so it can travel: a rule that was
       deleted on one device stays deleted even though the other device still
       has a copy of it. Without this, a union would resurrect every delete. */
    var gone = {};
    [jsonObj(b.gone)?b.gone:{}, jsonObj(a.gone)?a.gone:{}].forEach(function(g){
      Object.keys(g).forEach(function(k){ if(!gone[k] || String(g[k]) > String(gone[k])) gone[k] = g[k]; });
    });
    if(Object.keys(gone).length){
      out.rules = out.rules.filter(function(r){ return !gone[idOf(r) || anonKey(r)]; });
      out.gone = gone;
    }
    var da = jsonObj(a.done) ? a.done : {}, db = jsonObj(b.done) ? b.done : {};
    Object.keys(db).forEach(function(k){ out.done[k] = db[k]; });
    Object.keys(da).forEach(function(k){
      if(!out.done[k]) out.done[k] = da[k];
      else out.done[k] = String(out.done[k]) > String(da[k]) ? out.done[k] : da[k];
    });
    return out;
  }

  function mergeGame(a, b){
    a = jsonObj(a) ? a : {}; b = jsonObj(b) ? b : {};
    return { v: Math.max(a.v || 1, b.v || 1), seen: mergeCounters(a.seen, b.seen),
             ledger: mergeMap(a.ledger, b.ledger), done: mergeMap(a.done, b.done), badges: mergeMap(a.badges, b.badges) };
  }
  function mergeMistakes(a, b){
    a = jsonObj(a) ? a : {}; b = jsonObj(b) ? b : {};
    return { v: Math.max(a.v || 1, b.v || 1), items: mergeMap(a.items, b.items), cleared: Math.max(a.cleared || 0, b.cleared || 0) };
  }
  var api = SD.studyStore = {
    raw:function(k){
      if(!local.includes(k)) return null;
      if(!active) return get(k);
      var v=disk(active)[k]; return v ? v.raw : null;
    },
    write:function(k,raw){
      if(!local.includes(k)) return;
      if(api.raw(k)===raw) return;
      var rows=active?disk(active):parse(get(guestClock), {});
      var prev=rows[k];
      var stamp={updatedAt:Math.max(Date.now(), (prev && prev.updatedAt || 0)+1),writer:writer};
      if(active){ rows[k]=Object.assign({raw:raw},stamp); save(active,rows); }
      else {
        put(k,raw);
        if(Object.values(cloud).includes(k)){ rows[k]=stamp; put(guestClock,JSON.stringify(rows)); }
      }
      if(api.changed && active && isSynced(k)) api.changed();
    },
    activate:function(id,migrate){
      if(id && migrate){
        var guest=guestRecords(), rows=disk(id), replaced=false;
        Object.keys(guest).forEach(function(k){
          if(newer(guest[k],rows[k])){ if(rows[k]) replaced=true; }
        });
        if(replaced) snapshot(id,rows,':before-sync');
        if(Object.keys(guest).length){
          snapshot(id,guest,':imported-guest');
          Object.keys(guest).forEach(function(k){
            /* never let an empty guest store replace an account store that
               still holds records */
            if(rows[k] && keepsRecords(rows[k].raw) && emptyStore(guest[k].raw)) return;
            if(newer(guest[k],rows[k])) rows[k]=guest[k];
          });
          save(id,rows);
          // Move once, after the private local account copy and backup are durable.
          Object.keys(guest).forEach(function(k){ if(get(k)===guest[k].raw) localStorage.removeItem(k); });
          localStorage.removeItem(guestClock);
        }
      }
      if(active!==id){ active=id; seq++; }
    },
    generation:function(){ return seq; },
    hasLocalCopy:function(id){ return !!id && Object.keys(disk(id)).length>0; },
    /* The rules only accept five store keys, so everything else rides inside
       the prefs payload under __pack. Nothing about the local copy changes:
       each packed store is still its own row on disk with its own stamp. */
    cloud:function(id){
      var rows=disk(id), stores={};
      Object.keys(cloud).forEach(function(k){ var r=rows[cloud[k]]; if(r && valid(cloud[k],r.raw)) stores[k]=r; });
      var pack={}, top=0, topWriter='';
      Object.keys(packed).forEach(function(k){
        var r=rows[packed[k]];
        if(!r || !valid(packed[k],r.raw)) return;
        pack[k]={raw:r.raw,updatedAt:r.updatedAt,writer:r.writer};
        if((r.updatedAt||0)>top){ top=r.updatedAt||0; topWriter=r.writer||''; }
      });
      if(Object.keys(pack).length && stores.prefs){
        var base=parse(stores.prefs.raw,{});
        if(!jsonObj(base)) base={};
        base.__pack=pack;
        stores.prefs={raw:JSON.stringify(base),
          updatedAt:Math.max(stores.prefs.updatedAt||0, top),
          writer:stores.prefs.writer||topWriter||writer};
      }
      return stores;
    },
    cleanPrefs:function(raw){ return cleanPrefs(raw); },
    packOf:function(raw){ return packOf(raw); },
    attachPack:function(cleanRaw, sourceRaw){
      return api.attachPackObject(cleanRaw, packOf(sourceRaw));
    },
    attachPackObject:function(cleanRaw, pack){
      var base=parse(cleanRaw,{});
      if(!jsonObj(base)) base={};
      /* __v lets a newer app change this shape later: an older build reads the
         settings it knows and ignores the wrapper, and a newer one can tell
         which version wrote it */
      if(pack && Object.keys(pack).length){ base.__pack=pack; base.__v=1; }
      else { delete base.__pack; delete base.__v; }
      return JSON.stringify(base);
    },
    /* the pack a push should carry: this device's rows merged with what the
       cloud already holds, so one device cannot overwrite another's cards */
    packFor:function(id, remote){
      var rows=disk(id), pack={}, top=0, topWriter='';
      Object.keys(packed).forEach(function(k){
        var mine=rows[packed[k]], theirs=remote && remote[k] ? remote[k] : null;
        var raw=null, stamp=null, who=null;
        if(mine && valid(packed[k],mine.raw) && theirs && valid(packed[k],theirs.raw)){
          raw=api.merge(k, mine.raw, theirs.raw, newer(mine,theirs));
          stamp=Math.max(mine.updatedAt||0, theirs.updatedAt||0)+1;
          who=mine.writer;
        } else if(mine && valid(packed[k],mine.raw)){
          raw=mine.raw; stamp=mine.updatedAt; who=mine.writer;
        } else if(theirs && valid(packed[k],theirs.raw)){
          raw=theirs.raw; stamp=theirs.updatedAt; who=theirs.writer;
        }
        if(raw==null) return;
        pack[k]={raw:raw,updatedAt:stamp,writer:who};
        if((stamp||0)>top){ top=stamp||0; topWriter=who||''; }
      });
      return {pack:pack, top:top, topWriter:topWriter};
    },
    packNewer:function(localRaw, remotePack){
      var mine=packOf(localRaw);
      return Object.keys(mine).some(function(k){
        var theirs=remotePack && remotePack[k];
        return !theirs || (mine[k].updatedAt||0) > (theirs.updatedAt||0);
      });
    },
    /* keep a document inside the 1 MB limit without losing the small stores:
       drop the biggest packed store first, then the rebuildable catalogue */
    /* what may go on the wire: the five keys the rules accept. The packed
       stores travel inside prefs.__pack and must never appear at the top
       level, or the whole write is refused as permission-denied. */
    wire:function(stores){
      var out={};
      Object.keys(cloud).forEach(function(k){ if(stores[k]) out[k]=stores[k]; });
      return out;
    },
    fit:function(stores, maxBytes){
      var out=Object.assign({},stores);
      function size(){ var str=JSON.stringify({version:1,stores:out}); try { return new TextEncoder().encode(str).length; } catch(e){ return str.length; } }
      var order=['cards','exams','notes','focus','mistakes','game','lock'];
      while(size()>maxBytes){
        var prefs=out.prefs ? parse(out.prefs.raw,null) : null;
        var pack=(jsonObj(prefs) && jsonObj(prefs.__pack)) ? prefs.__pack : null;
        var biggest=null, bytes=0;
        if(pack) order.forEach(function(k){
          if(pack[k]){ var n=pack[k].raw.length; if(n>bytes){ bytes=n; biggest=k; } }
        });
        if(biggest){
          delete pack[biggest];
          prefs.__pack=pack;
          out.prefs={raw:JSON.stringify(prefs), updatedAt:out.prefs.updatedAt, writer:out.prefs.writer};
          continue;
        }
        if(out.catalogue){ delete out.catalogue; continue; }
        break;
      }
      return out;
    },
    decode:function(data){
      if(data==null) return {};
      if(data.version!==1 || !jsonObj(data.stores)) throw Error('sync/schema');
      var stores={};
      Object.keys(data.stores).forEach(function(k){
        var r=data.stores[k];
        /* One malformed store used to throw and stop the whole workspace from
           syncing. Skip that store, keep the rest moving. */
        if(!Object.prototype.hasOwnProperty.call(cloud,k) || !jsonObj(r)) return;
        if(!Number.isSafeInteger(r.updatedAt) || r.updatedAt<0 || r.updatedAt>=9999999999999) return;
        if(typeof r.writer!=='string' || !r.writer || r.writer.length>80) return;
        if(!valid(cloud[k],r.raw)) return;
        if(k==='prefs'){
          /* unpack: each packed store becomes a normal store again, and the
             prefs payload the app reads never carries the wrapper */
          var pack=packOf(r.raw), stamps={};
          Object.keys(pack).forEach(function(pk){
            var pr=pack[pk];
            if(!Object.prototype.hasOwnProperty.call(packed,pk) || !jsonObj(pr)) return;
            if(!Number.isSafeInteger(pr.updatedAt) || pr.updatedAt<0 || pr.updatedAt>=9999999999999) return;
            if(typeof pr.writer!=='string' || !pr.writer || pr.writer.length>80) return;
            if(!valid(packed[pk],pr.raw)) return;
            stamps[pk]={updatedAt:pr.updatedAt,writer:pr.writer};
            stores[pk]={raw:pr.raw,updatedAt:pr.updatedAt,writer:pr.writer};
          });
          var entry={raw:cleanPrefs(r.raw),updatedAt:r.updatedAt,writer:r.writer,pack:stamps};
          stores[k]=entry;
          return;
        }
        stores[k]={raw:r.raw,updatedAt:r.updatedAt,writer:r.writer};
      });
      return stores;
    },
    accept:function(id,remote){
      var rows=disk(id), swaps=[], changed=false;
      Object.keys(remote).forEach(function(k){
        var key=keyOf(k), old=rows[key], incoming=remote[k];
        if(!old){ swaps.push([key,incoming]); changed=true; return; }
        /* an empty incoming store must not delete what this device holds */
        if(keepsRecords(old.raw) && emptyStore(incoming.raw)) return;
        var merged=api.merge(k, old.raw, incoming.raw, newer(old,incoming));
        if(merged!==old.raw){
          swaps.push([key,{raw:merged, updatedAt:Math.max(old.updatedAt||0, incoming.updatedAt||0), writer:incoming.writer}]);
          changed=true;
        }
      });
      if(!swaps.length) return false;
      swaps.forEach(function(p){ rows[p[0]]=p[1]; });
      save(id,rows);
      return changed;
    },
    newer:newer,
    /* aRaw is this device, bRaw is the cloud copy; localWins only decides the
       stores that carry no per-record identity */
    merge:function(key, aRaw, bRaw, localWins){
      if(bRaw === null || bRaw === undefined) return aRaw;
      if(aRaw === null || aRaw === undefined) return bRaw;
      if(aRaw === bRaw) return aRaw;
      var a = parse(aRaw, null), b = parse(bRaw, null);
      if(a === null) return bRaw;
      if(b === null) return aRaw;
      /* callers pass the short store name ('tasks'); accept the full key too */
      var full = keyOf(key);
      if(full===cloud.prefs) return localWins ? cleanPrefs(aRaw) : cleanPrefs(bRaw);
      if(full===cloud.tasks||full===cloud.schedule||full===packed.cards||full===packed.exams||full===packed.notes||full===packed.focus){
        return JSON.stringify(mergeList(a, b));
      }
      if(full===cloud.curriculum && jsonObj(a) && jsonObj(b)){
        var cur = Object.assign({}, b); cur.subjects = mergeList(a.subjects, b.subjects); return JSON.stringify(cur);
      }
      if(full===packed.mistakes && jsonObj(a) && jsonObj(b)) return JSON.stringify(mergeMistakes(a, b));
      if(full===packed.private && jsonObj(a) && jsonObj(b)) return JSON.stringify(mergePrivate(a, b));
      if(full===packed.game && jsonObj(a) && jsonObj(b)) return JSON.stringify(mergeGame(a, b));
      return localWins ? aRaw : bRaw;
    },
    needsPush:function(id, remote){
      var local = api.cloud(id);
      return Object.keys(local).some(function(k){
        var r = remote ? remote[k] : null;
        if(!r) return true;
        if(k==='prefs'){
          if(cleanPrefs(local[k].raw) !== cleanPrefs(r.raw)) return true;
          return api.packNewer(local[k].raw, r.pack);
        }
        return api.merge(k, local[k].raw, r.raw, newer(local[k], r)) !== r.raw;
      });
    },
    data:function(){
      var out={}; local.forEach(function(k){ var raw=api.raw(k); if(raw!=null) out[k]=parse(raw,null); }); return out;
    },
    hasSnapshot:function(){ return active && (get(prefix+active+':before-sync') || get(prefix+active+':imported-guest')); },
    downloadSnapshot:function(){
      var raw=api.hasSnapshot(); if(!raw) return;
      var href=URL.createObjectURL(new Blob([raw],{type:'application/json'})), a=document.createElement('a');
      a.href=href;a.download='studydesk-before-sync.json';document.body.appendChild(a);a.click();
      setTimeout(function(){URL.revokeObjectURL(href);a.remove();},1000);
    },
    /* Deleting an account removes this device's private copy too. */
    forget:function(id){
      if(!id) return;
      try{
        localStorage.removeItem(prefix+id);
        localStorage.removeItem(prefix+id+':before-sync');
        localStorage.removeItem(prefix+id+':imported-guest');
      }catch(e){}
      if(active===id){ active=null; seq++; }
    },
    isKey:function(k){ return local.includes(k); }
  };
  window.addEventListener('storage',function(e){
    if((active && e.key===prefix+active) || (!active && local.includes(e.key))){
      if(SD.refreshWorkspace) SD.refreshWorkspace();
      if(active && api.changed) api.changed();
    }
  });
})();
/* ===== 02-block.js ===== */
/* No timetable ships with this page. Import a CSV and it stays in this browser only. */
function initApp(){
  var doc = document;
  var rootEl = doc.getElementById('p-overview');
  var PFX = (rootEl && rootEl.className.indexOf('sd-') === 0) ? 'sd-' : '';
  var ON = PFX + 'on', ACTIVE = PFX + 'active', DONE = PFX + 'done';

  function $(id){ return doc.getElementById(id); }
  function all(sel){ return Array.prototype.slice.call(doc.querySelectorAll(sel)); }
  function el(tag, cls, text){
    var n = doc.createElement(tag);
    if(cls) n.className = cls;
    if(text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  /* ================= pages ================= */
  var pages = ['overview','calendar','progress','intel','focus','flashcards','exams','mistakes','notes','curriculum','chat'];
  var links = all('#nav a');

  function show(id){
    if(pages.indexOf(id) < 0) id = 'overview';
    pages.forEach(function(p){
      var page = $('p-' + p);
      if(page) page.classList.toggle(ON, p === id);
    });
    links.forEach(function(a){
      a.classList.toggle(ACTIVE, a.getAttribute('href') === '#' + id);
    });
    window.scrollTo(0,0);
    if(id === 'calendar') renderCalendar();
    if(id === 'overview'){ renderToday(); renderTasks(); }
    if(id === 'progress') renderStats();
    if(id === 'focus') renderFocusNext();
    if(id === 'curriculum') renderCurriculum();
    if(id === 'chat'){ paintChat(); var ci = $('chatInput'); if(ci && ci.focus) ci.focus({ preventScroll: true }); }
    if($('aiFab')) $('aiFab').classList.toggle('hide', id === 'chat' || id === 'focus');
    doc.dispatchEvent(new Event('studydesk-page'));
    if(window.SD && window.SD.onShow) window.SD.onShow(id);
  }

  links.forEach(function(a){
    a.addEventListener('click', function(e){
      e.preventDefault();
      var id = (a.getAttribute('href') || '#overview').slice(1);
      if(history.pushState) history.pushState(null,'','#' + id);
      show(id);
    });
  });
  window.addEventListener('popstate', function(){ show(location.hash.slice(1)); });

  /* ================= tasks ================= */
  var TSTORE = 'studydesk.tasks.v1';
  var tasks = [];
  /* SD.uid is assigned later in this file, so tasks cannot borrow it at load
     time; a local one keeps the backfill from throwing before it exists. */
  function taskUid(){ return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function loadTasks(){
    try {
      tasks = [];
      var raw = window.SD.studyStore.raw(TSTORE);
      if(!raw) return;
      var arr = JSON.parse(raw);
      if(Object.prototype.toString.call(arr) === '[object Array]'){
        tasks = arr.filter(function(t){ return t && typeof t.title === 'string' && t.title; });
        /* Every task carries an id. Records written before this existed have
           none, and an id-less record is what a merge guesses at by content:
           two identical tasks collapse and a renamed one duplicates. Backfill
           once, here, so no later merge ever sees a task without one. */
        var fixed = false;
        tasks.forEach(function(t){ if(!t.id){ t.id = taskUid(); fixed = true; } });
        if(fixed) saveTasks();
      }
    } catch(e){ /* storage blocked: start with no tasks */ }
  }

  function saveTasks(){
    try { window.SD.studyStore.write(TSTORE, JSON.stringify(tasks)); }
    catch(e){ toast('This browser blocked local storage, so tasks last only until you close the page.'); }
  }

  /* ================= sessions as tasks =================
     The timetable (STORE) and the task list (TSTORE) stay two separate stores.
     Sessions are derived for the list, never copied into `tasks`, and ticking
     one writes the flag back onto the session itself, so the calendar, today's
     list and the task list all read the same state. */
  var SESS_FIRST = 6;
  var sessExpanded = false;

  function sessionKey(l){
    return [l.date, l.start, l.mins, l.subject || '', l.title || ''].join('|');
  }

  /* the sessions that count as work still ahead: today and everything after */
  function taskSessions(){
    var today = isoOf(new Date()), out = [];
    allSessions(21).forEach(function(l){ if(l.date >= today) out.push(l); });
    out.sort(function(a, b){
      if(a.date !== b.date) return a.date < b.date ? -1 : 1;
      if(a.start !== b.start) return a.start < b.start ? -1 : 1;
      return 0;
    });
    return out;
  }

  function setSessionDone(l, val){
    if(l && l.priv){
      var pk = privKey(l.ruleId, l.date);
      if(val) privateDone[pk] = new Date().toISOString();
      else delete privateDone[pk];
      savePrivate();
      renderTasks(); renderToday(); renderCalendar(); renderPrivate();
      return;
    }
    l.done = !!val;
    if(l.done) l.doneAt = new Date().toISOString();
    else delete l.doneAt;
    saveStore();
    renderTasks();
    renderToday();
    renderCalendar();
  }

  /* one count for the whole list, so a session is never counted twice */
  function workCounts(){
    var ownDone = 0;
    tasks.forEach(function(t){ if(t.done) ownDone++; });
    var sess = taskSessions(), sessDone = 0;
    sess.forEach(function(l){ if(l.done) sessDone++; });
    return {
      total: tasks.length + sess.length,
      open: (tasks.length - ownDone) + (sess.length - sessDone),
      done: ownDone + sessDone,
      sessions: sess.length
    };
  }

  function renderStats(){
    var c = workCounts();
    if($('statTasks')) $('statTasks').textContent = String(c.total);
    if($('statDone')) $('statDone').textContent = String(c.done);
    if($('statTasksFoot')) $('statTasksFoot').textContent = c.total ? (c.open + ' still open') : 'No tasks yet';
    if($('statDoneFoot')) $('statDoneFoot').textContent = c.done ? (c.done + ' finished') : 'Nothing finished yet';
    if($('progDone')) $('progDone').textContent = String(c.done);
    if($('progDoneFoot')) $('progDoneFoot').textContent = c.done ? (c.done + ' finished') : 'Nothing finished yet';
  }

  function levelLabel(v){
    return v === 'high' ? 'High' : (v === 'low' ? 'Low' : 'Medium');
  }

  function sessionTaskRow(l){
    var today = isoOf(new Date());
    var row = el('div', PFX + 'task ' + PFX + 'task-sess' + (l.done ? ' ' + DONE : ''));
    row.setAttribute('data-sess', sessionKey(l));

    var box = el('button', PFX + 'box', '✓');
    box.type = 'button';
    box.setAttribute('aria-label', l.done ? 'Completed' : 'Complete');
    box.setAttribute('aria-pressed', l.done ? 'true' : 'false');
    box.addEventListener('click', function(){ setSessionDone(l, !l.done); });
    row.appendChild(box);

    var body = el('div', PFX + 'body');
    body.appendChild(el('div', PFX + 'title', l.title || l.subject || 'Lesson'));
    var meta = el('div', PFX + 'meta');
    if(l.subject && l.title && l.subject !== l.title) meta.appendChild(el('span', PFX + 'chip ' + PFX + 'ar', l.subject));
    meta.appendChild(el('span', PFX + 'when', l.date === today ? 'Today' : dayLabel(l.date)));
    meta.appendChild(el('span', PFX + 'when', timeLabel(l.start)));
    meta.appendChild(el('span', PFX + 'when', l.mins + ' min'));
    body.appendChild(meta);
    row.appendChild(body);
    row.appendChild(el('span', PFX + 'flag ' + PFX + 'flag-sess', l.priv ? pt('Private') : 'Timetable'));
    return row;
  }

  function renderTasks(){
    var list = $('tasks');
    if(!list) return;
    list.innerHTML = '';

    var c = workCounts();
    var sess = taskSessions();
    if($('taskPill')) $('taskPill').textContent = c.total + (c.total === 1 ? ' item' : ' items');
    if($('taskSub')) $('taskSub').textContent = c.total
      ? (c.open + ' open · ' + c.done + ' finished')
      : 'No tasks yet';

    if(!c.total){
      var empty = el('div', PFX + 'empty');
      empty.appendChild(el('b', '', 'No tasks yet'));
      empty.appendChild(doc.createTextNode('Add one below and it shows up here.'));
      list.appendChild(empty);
      renderStats();
      return;
    }

    tasks.forEach(function(t){
      var row = el('div', PFX + 'task' + (t.done ? ' ' + DONE : ''));
      var box = el('button', PFX + 'box', '✓');
      box.type = 'button';
      box.setAttribute('aria-label', t.done ? 'Completed' : 'Complete');
      box.addEventListener('click', function(){
        t.done = !t.done;
        saveTasks();
        renderTasks();
      });
      row.appendChild(box);

      var body = el('div', PFX + 'body');
      body.appendChild(el('div', PFX + 'title', t.title));
      var meta = el('div', PFX + 'meta');
      if(t.subject) meta.appendChild(el('span', PFX + 'chip ' + PFX + 'ar', t.subject));
      if(t.due) meta.appendChild(el('span', PFX + 'when', dayLabel(t.due)));
      body.appendChild(meta);
      row.appendChild(body);

      var flagCls = PFX + 'flag' + (t.level === 'high' ? ' ' + PFX + 'high' : (t.level === 'medium' ? ' ' + PFX + 'med' : ''));
      row.appendChild(el('span', flagCls, levelLabel(t.level)));
      /* A task could be added and ticked but never removed: the row had no
         delete control at all. The classes are the literal ones the global
         destructive-click gate looks for, so the delete asks first. */
      var del = el('button', 'iconbtn danger', '✕');
      del.type = 'button';
      del.title = 'Delete task';
      del.setAttribute('aria-label', 'Delete task');
      del.addEventListener('click', function(){
        tasks = tasks.filter(function(x){ return x !== t; });
        saveTasks();
        renderTasks();
        toast('Task deleted');
      });
      row.appendChild(del);
      list.appendChild(row);
    });

    if(sess.length){
      var sep = el('div', PFX + 'task-sep');
      sep.appendChild(el('span', '', 'From your timetable'));
      sep.appendChild(el('i', '', sess.length + (sess.length === 1 ? ' session' : ' sessions')));
      list.appendChild(sep);

      var show = sessExpanded ? sess : sess.slice(0, SESS_FIRST);
      show.forEach(function(l){ list.appendChild(sessionTaskRow(l)); });

      if(sess.length > SESS_FIRST){
        var more = el('button', PFX + 'task-more', sessExpanded
          ? 'Show fewer sessions'
          : 'Show all ' + sess.length + ' sessions');
        more.type = 'button';
        more.setAttribute('aria-expanded', sessExpanded ? 'true' : 'false');
        more.addEventListener('click', function(){ sessExpanded = !sessExpanded; renderTasks(); });
        list.appendChild(more);
      }
    }
    renderStats();
  }

  function addTask(){
    var input = $('taskTitle');
    if(!input) return;
    var title = input.value.trim();
    if(!title){ input.focus(); return; }
    tasks.push({
      id: taskUid(),
      title: title,
      subject: $('taskSubject') ? $('taskSubject').value : '',
      due: $('taskDate') ? $('taskDate').value : '',
      level: $('taskLevel') ? $('taskLevel').value : 'medium',
      done: false
    });
    input.value = '';
    saveTasks();
    renderTasks();
    toast('Task added');
  }

  function fillSubjects(){
    var sel = $('taskSubject');
    var date = $('taskDate');
    if(date && !date.value) date.value = isoOf(new Date());
    if(!sel) return;
    var seen = {}, list = [];
    lessons.forEach(function(l){
      if(l.subject && !seen[l.subject]){ seen[l.subject] = 1; list.push(l.subject); }
    });
    list.sort();
    sel.innerHTML = '';
    var head = el('option', '', 'Subject');
    head.value = '';
    sel.appendChild(head);
    list.forEach(function(sub){
      var o = el('option', '', sub);
      o.value = sub;
      sel.appendChild(o);
    });
  }

  /* ================= focus timer =================
     The session itself lives in the focus module at the end of this file: the
     same engine drives the full-screen focus mode, the page timer and the
     charts. This block only paints that engine here, so the ids stay put. */
  var clock = $('clock');
  var ring = $('bigRing');
  var startBtn = $('startBtn');
  var resetBtn = $('resetBtn');
  function engine(){ return window.SD && SD.focus ? SD.focus : null; }
  function label(){
    if(!startBtn) return;
    var e = engine(), st = e ? e.state() : 'idle';
    startBtn.textContent = SD.T(st === 'running' ? 'Pause' : (st === 'paused' ? 'Resume' : 'Start session'));
  }
  SD.refreshFocusLabel = label;
  function paint(){
    var e = engine();
    /* left() is a float number of seconds; the clock shows whole seconds. */
    var left = e ? Math.round(e.left()) : 25 * 60, total = e ? e.total() : 25 * 60;
    if(clock){
      var m = Math.floor(left / 60), s = left % 60;
      clock.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }
    if(ring) ring.style.setProperty('--p', String(Math.round((1 - left / Math.max(1, total)) * 100)));
  }
  SD.paintFocusPage = paint;
  if(startBtn && clock){
    startBtn.addEventListener('click', function(){
      var e = engine();
      if(!e) return;
      if(e.state() === 'idle'){
        var len = $('focusLen');
        e.start(len ? (parseInt(len.value, 10) || 25) : 25, '');
        e.open();
      } else {
        e.toggle();
      }
      label(); paint();
    });
    if(resetBtn) resetBtn.addEventListener('click', function(){
      var e = engine();
      if(e) e.reset();
      label(); paint();
    });
    paint();
  }

  /* ================= schedule: store ================= */
  var STORE = 'studydesk.schedule.v1';
  var lessons = [];

  function lessonKey(l){
    return [l.date, l.start, l.mins, String(l.subject || ''), String(l.title || '')].join('|');
  }

  function validLesson(l){
    return !!l && typeof l.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.date)
      && typeof l.start === 'string' && /^\d{2}:\d{2}$/.test(l.start)
      && typeof l.mins === 'number' && l.mins > 0 && l.mins <= 720;
  }

  function loadStore(){
    try {
      lessons = [];
      var raw = window.SD.studyStore.raw(STORE);
      if(raw){
        var arr = JSON.parse(raw);
        if(Object.prototype.toString.call(arr) === '[object Array]'){
          /* one lesson is one row: identical sessions collapse, and a tick
             from either copy survives. Repairs a store the merge duplicated. */
          var seen = {}, kept = [];
          arr.filter(validLesson).forEach(function(l){
            var k = lessonKey(l);
            if(seen[k] === undefined){ seen[k] = kept.length; kept.push(l); return; }
            var prev = kept[seen[k]];
            if(l.done && !prev.done){ prev.done = true; prev.doneAt = l.doneAt || prev.doneAt || ''; }
          });
          lessons = kept;
          if(kept.length !== arr.length){
            try { window.SD.studyStore.write(STORE, JSON.stringify(kept)); } catch(e){}
          }
          return;
        }
      }
    } catch(e){ /* storage blocked or unreadable: start with an empty calendar */ }
  }

  function saveStore(){
    try { window.SD.studyStore.write(STORE, JSON.stringify(lessons)); }
    catch(e){ toast('This browser blocked local storage, so the import lasts only until you close the page.'); }
    doc.dispatchEvent(new Event('studydesk-timetable'));
  }

  /* ================= private lessons =================
     The lessons he takes outside school. They live in their own list, so a
     timetable import or replace never touches them, and they are merged into
     the day, the calendar and the lesson reminders as those are drawn. */
  var PRIVATE_STORE = 'studydesk.private-lessons.v1';
  var WEEKDAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  var privateRules = [], privateDone = [], privateGone = {}, privEditing = null;

  /* the language engine loads after this module, so fall back to English */
  function pt(en){ return (window.SD && window.SD.T) ? window.SD.T(en) : en; }

  function validPrivate(r){
    if(!r || typeof r.id !== 'string' || !r.id) return false;
    if(typeof r.subject !== 'string' || !r.subject.replace(/\s+/g, ' ').trim()) return false;
    if(typeof r.start !== 'string' || !/^\d{2}:\d{2}$/.test(r.start)) return false;
    if(typeof r.mins !== 'number' || !(r.mins > 0) || r.mins > 720) return false;
    if(r.repeat === true){
      return typeof r.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.from)
        && typeof r.weekday === 'number' && r.weekday >= 0 && r.weekday <= 6;
    }
    return typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date);
  }

  function loadPrivate(){
    privateRules = []; privateDone = {};
    try {
      var raw = window.SD.studyStore.raw(PRIVATE_STORE);
      if(!raw) return;
      var data = JSON.parse(raw);
      if(data && data.gone && typeof data.gone === 'object') privateGone = data.gone;
      if(data && Object.prototype.toString.call(data.rules) === '[object Array]'){
        privateRules = data.rules.filter(validPrivate).filter(function(r){ return !privateGone[r.id]; });
      }
      if(data && data.done && typeof data.done === 'object') privateDone = data.done;
    } catch(e){ /* unreadable: start with none */ }
  }

  function savePrivate(){
    try { window.SD.studyStore.write(PRIVATE_STORE, JSON.stringify({ v:1, rules:privateRules, done:privateDone, gone:privateGone })); }
    catch(e){ toast('This browser blocked local storage, so private lessons last only until you close the page.'); }
    doc.dispatchEvent(new Event('studydesk-timetable'));
  }

  function privOnDate(r, dateStr){
    if(r.repeat !== true) return r.date === dateStr;
    if(dateStr < r.from) return false;
    var d = parseDate(dateStr);
    return !!d && d.getDay() === r.weekday;
  }

  function privKey(id, dateStr){ return id + '|' + dateStr; }

  function privRow(r, dateStr){
    var at = privateDone[privKey(r.id, dateStr)];
    return { date:dateStr, start:r.start, mins:r.mins, subject:r.subject, title:r.title || '',
      priv:true, ruleId:r.id, done:!!at, doneAt:at || '' };
  }

  function privRowsOn(dateStr){
    var out = [];
    privateRules.forEach(function(r){ if(privOnDate(r, dateStr)) out.push(privRow(r, dateStr)); });
    return out;
  }

  /* every occurrence of a weekly lesson inside a window, for the lists that
     span more than one day */
  function privRowsBetween(fromIso, toIso){
    var out = [];
    privateRules.forEach(function(r){
      if(r.repeat !== true){ if(r.date >= fromIso && r.date <= toIso) out.push(privRow(r, r.date)); return; }
      var start = r.from > fromIso ? r.from : fromIso, d = parseDate(start);
      if(!d) return;
      if(d.getDay() !== r.weekday) d.setDate(d.getDate() + ((r.weekday - d.getDay() + 7) % 7));
      for(var guard = 0; guard < 400; guard++){
        var key = isoOf(d);
        if(key > toIso) break;
        if(key >= fromIso) out.push(privRow(r, key));
        d.setDate(d.getDate() + 7);
      }
    });
    return out;
  }

  function sortSessions(a, b){
    if(a.date !== b.date) return a.date < b.date ? -1 : 1;
    if(a.start !== b.start) return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0);
    return 0;
  }

  /* the timetable and the private lessons as one list; `days` caps how far the
     weekly private lessons are repeated */
  function allSessions(days){
    var from = new Date(), to = new Date();
    from.setDate(from.getDate() - 7);
    to.setDate(to.getDate() + (days || 180));
    return lessons.slice().concat(privRowsBetween(isoOf(from), isoOf(to))).sort(sortSessions);
  }

  function privMeta(r){
    if(r.repeat === true) return pt('Every week') + ' · ' + pt(WEEKDAYS[r.weekday] || '');
    return pt('One time') + ' · ' + dayLabel(r.date);
  }

  function removePrivate(id){
    /* the tombstone is what makes the deletion travel; the empty list alone
       would lose to the other device's copy */
    privateGone[id] = new Date().toISOString();
    privateRules = privateRules.filter(function(r){ return r.id !== id; });
    Object.keys(privateDone).forEach(function(k){ if(k.indexOf(id + '|') === 0) delete privateDone[k]; });
    savePrivate();
    renderPrivate(); renderCalendar(); renderToday(); renderTasks();
    toast(pt('Deleted'));
  }

  function askRemovePrivate(r){
    if(!window.SD || !window.SD.dialog){ removePrivate(r.id); return; }
    window.SD.dialog({
      title: pt('Delete this private lesson?'),
      message: pt('It comes off your calendar and stops its reminder.'),
      confirm: pt('Delete'),
      cancel: pt('Cancel'),
      danger: true,
      icon: '✕'
    }).then(function(ok){ if(ok) removePrivate(r.id); });
  }

  function renderPrivate(){
    var host = $('privRows');
    if(!host) return;
    host.innerHTML = '';
    var sub = $('privSub');
    if(sub) sub.textContent = privateRules.length
      ? privateRules.length + ' ' + (privateRules.length === 1 ? pt('private lesson') : pt('private lessons'))
      : pt('The lessons you take outside school');
    if(!privateRules.length){
      var empty = el('div', PFX + 'empty');
      empty.appendChild(el('b', '', pt('No private lessons yet')));
      empty.appendChild(doc.createTextNode(pt('Add your private lessons and they show up in your day and your calendar.')));
      host.appendChild(empty);
      return;
    }
    privateRules.slice().sort(function(a, b){
      var ka = a.repeat === true ? a.weekday : 9, kb = b.repeat === true ? b.weekday : 9;
      if(ka !== kb) return ka - kb;
      if(a.start !== b.start) return a.start < b.start ? -1 : 1;
      return 0;
    }).forEach(function(r){
      var row = el('div', PFX + 'sess priv-row');
      row.appendChild(el('span', PFX + 't', timeLabel(r.start)));
      var mid = el('div', PFX + 'm');
      mid.appendChild(el('b', '', r.subject));
      mid.appendChild(el('span', '', privMeta(r) + ' · ' + r.mins + ' ' + pt('min')));
      row.appendChild(mid);
      var tools = el('div', 'priv-tools');
      var edit = el('button', 'iconbtn', '✎');
      edit.type = 'button';
      edit.title = pt('Edit');
      edit.setAttribute('aria-label', pt('Edit'));
      edit.addEventListener('click', function(){ openPrivate(r.id); });
      var del = el('button', 'iconbtn danger', '✕');
      del.type = 'button';
      del.title = pt('Delete');
      del.setAttribute('aria-label', pt('Delete'));
      del.addEventListener('click', function(){ askRemovePrivate(r); });
      tools.appendChild(edit);
      tools.appendChild(del);
      row.appendChild(tools);
      host.appendChild(row);
    });
  }

  /* The subject field is a text box with a real list button beside it: the
     arrow opens the timetable subjects, and typing still adds a new one. */
  function privSubjectNames(){
    var seen = {}, names = [];
    lessons.forEach(function(l){ if(l.subject && !seen[l.subject]){ seen[l.subject] = 1; names.push(l.subject); } });
    privateRules.forEach(function(r){ if(r.subject && !seen[r.subject]){ seen[r.subject] = 1; names.push(r.subject); } });
    return names.sort(function(a, b){ return a.localeCompare(b); });
  }
  function fillPrivSubjects(){
    var box = $('privPicks');
    if(!box) return;
    var typed = String(($('privSubject') && $('privSubject').value) || '').replace(/\s+/g, ' ').trim().toLowerCase();
    var names = privSubjectNames().filter(function(n){ return !typed || n.toLowerCase().indexOf(typed) !== -1; });
    box.innerHTML = '';
    var hd = doc.createElement('div');
    hd.className = 'hd';
    hd.textContent = pt('Your subjects');
    if(names.length) box.appendChild(hd);
    if(!names.length){
      var none = doc.createElement('div');
      none.className = 'none';
      none.textContent = pt('No subject to pick yet. Type the subject name.');
      box.appendChild(none);
      return;
    }
    names.slice(0, 40).forEach(function(n){
      var b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', ($('privSubject') && $('privSubject').value === n) ? 'true' : 'false');
      b.textContent = n;
      b.addEventListener('click', function(){ pickPrivSubject(n); });
      box.appendChild(b);
    });
  }
  function privPicksOpen(){
    var box = $('privPicks');
    return !!(box && box.classList.contains('open'));
  }
  function openPrivPicks(){
    var box = $('privPicks'), btn = $('privSubjectPick'), inp = $('privSubject');
    if(!box || !btn) return;
    box.classList.remove('up');
    fillPrivSubjects();
    box.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    if(inp) inp.setAttribute('aria-expanded', 'true');
    /* the list stops short of the Save row, and opens upward when there is
       more room above the field than below it */
    box.style.maxHeight = '';
    var panel = box.closest ? box.closest('.modal') : null;
    if(panel && inp){
      var mr = panel.getBoundingClientRect(), ir = inp.getBoundingClientRect();
      var foot = panel.querySelector('.modal-foot');
      var limit = foot ? foot.getBoundingClientRect().top : mr.bottom;
      var below = Math.max(0, limit - ir.bottom - 12);
      var above = Math.max(0, ir.top - mr.top - 12);
      if(below < 150 && above > below){
        box.classList.add('up');
        box.style.maxHeight = Math.min(above, 224) + 'px';
      } else {
        box.style.maxHeight = Math.min(below, 224) + 'px';
      }
    }
    try { box.scrollIntoView({ block: 'nearest' }); } catch(e){}
  }
  function closePrivPicks(){
    var box = $('privPicks'), btn = $('privSubjectPick'), inp = $('privSubject');
    if(box) box.classList.remove('open');
    if(btn) btn.setAttribute('aria-expanded', 'false');
    if(inp) inp.setAttribute('aria-expanded', 'false');
  }
  function pickPrivSubject(name){
    var inp = $('privSubject');
    if(inp) inp.value = name;
    closePrivPicks();
    if(inp){ try { inp.focus({ preventScroll: true }); } catch(e){ try { inp.focus(); } catch(e2){} } }
  }

  function syncPrivForm(){
    var once = ($('privRepeat') && $('privRepeat').value) === 'once';
    if($('privDayWrap')) $('privDayWrap').hidden = once;
    if($('privDateWrap')) $('privDateWrap').hidden = !once;
  }

  function openPrivate(id, preset){
    var ov = $('privOverlay');
    if(!ov) return;
    var r = null;
    if(id) privateRules.forEach(function(x){ if(x.id === id) r = x; });
    privEditing = r ? r.id : null;
    var day = parseDate(preset || '') || new Date();
    if($('privTitle')) $('privTitle').textContent = r ? pt('Edit the private lesson') : pt('Add a private lesson');
    if($('privSubject')) $('privSubject').value = r ? r.subject : '';
    if($('privRepeat')) $('privRepeat').value = (r && r.repeat !== true) ? 'once' : 'week';
    if($('privDay')) $('privDay').value = String(r && r.repeat === true ? r.weekday : day.getDay());
    if($('privDate')) $('privDate').value = (r && r.repeat !== true) ? r.date : isoOf(day);
    if($('privStart')) $('privStart').value = r ? r.start : '18:00';
    if($('privMins')) $('privMins').value = r ? String(r.mins) : '60';
    if($('privError')) $('privError').textContent = '';
    fillPrivSubjects();
    closePrivPicks();
    syncPrivForm();
    ov.hidden = false;
    if($('privSubject')) setTimeout(function(){ try { $('privSubject').focus(); } catch(e){} }, 80);
  }

  function closePrivate(){
    var ov = $('privOverlay');
    if(ov) ov.hidden = true;
    closePrivPicks();
    privEditing = null;
  }

  function commitPrivate(){
    var editing = privEditing, existing = null;
    if(editing) privateRules.forEach(function(x){ if(x.id === editing) existing = x; });
    var subject = String(($('privSubject') && $('privSubject').value) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    var start = ($('privStart') && $('privStart').value) || '';
    var mins = parseInt(($('privMins') && $('privMins').value), 10);
    var once = ($('privRepeat') && $('privRepeat').value) === 'once';
    var err = '', rule = null, d;
    if(!subject) err = pt('Pick a subject.');
    else if(!/^\d{2}:\d{2}$/.test(start)) err = pt('Pick a start time.');
    else if(!(mins > 0) || mins > 720) err = pt('Give the lesson a length in minutes.');
    if(!err && once){
      d = parseDate(($('privDate') && $('privDate').value) || '');
      if(!d) err = pt('Pick a date.');
      else rule = { id: editing || window.SD.uid(), subject: subject, start: start, mins: mins, repeat: false, date: isoOf(d) };
    } else if(!err){
      var wd = parseInt(($('privDay') && $('privDay').value), 10);
      if(!(wd >= 0 && wd <= 6)) wd = new Date().getDay();
      var from;
      if(existing && existing.repeat === true && existing.weekday === wd) from = existing.from;
      else {
        var base = new Date();
        base.setDate(base.getDate() + ((wd - base.getDay() + 7) % 7));
        from = isoOf(base);
      }
      rule = { id: editing || window.SD.uid(), subject: subject, start: start, mins: mins, repeat: true, weekday: wd, from: from };
    }
    if(err){ if($('privError')) $('privError').textContent = err; return; }
    if(editing) privateRules = privateRules.map(function(r){ return r.id === editing ? rule : r; });
    else privateRules.push(rule);
    savePrivate();
    renderPrivate(); renderCalendar(); renderToday(); renderTasks();
    closePrivate();
    toast(editing ? pt('Saved') : pt('Private lesson added'));
  }

  if($('privAdd')) $('privAdd').addEventListener('click', function(){ openPrivate(null, selected); });
  if($('privClose')) $('privClose').addEventListener('click', closePrivate);
  if($('privCancel')) $('privCancel').addEventListener('click', closePrivate);
  if($('privSave')) $('privSave').addEventListener('click', commitPrivate);
  if($('privRepeat')) $('privRepeat').addEventListener('change', syncPrivForm);
  if($('privSubjectPick')) $('privSubjectPick').addEventListener('click', function(e){
    e.preventDefault();
    if(privPicksOpen()) closePrivPicks(); else openPrivPicks();
  });
  if($('privSubject')){
    $('privSubject').addEventListener('input', function(){ if(privPicksOpen()) fillPrivSubjects(); });
    $('privSubject').addEventListener('keydown', function(e){
      if(e.key === 'Escape' && privPicksOpen()){ e.stopPropagation(); closePrivPicks(); }
    });
  }
  doc.addEventListener('click', function(e){
    if(!privPicksOpen()) return;
    var t = e.target;
    if(t && t.closest && (t.closest('#privPicks') || t.closest('#privSubjectPick') || t.closest('#privSubject'))) return;
    closePrivPicks();
  });
  (function(){
    var ov = $('privOverlay');
    if(ov) ov.addEventListener('click', function(e){ if(e.target === ov) closePrivate(); });
  })();
  var previousPrivateLang = window.SD.onLangChange;
  window.SD.onLangChange = function(){
    if(typeof previousPrivateLang === 'function') previousPrivateLang();
    renderPrivate(); renderCalendar(); renderToday();
  };
  /* the language engine loads after this module: paint the list again once it
     is up, so its labels are translated from the first frame */
  setTimeout(function(){ if(window.SD && window.SD.T){ renderPrivate(); } }, 0);

  /* ================= schedule: helpers ================= */
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function isoOf(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  function parseDate(v){
    var s = String(v === undefined || v === null ? '' : v).trim();
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s), y, mo, da;
    if(m){ y = +m[1]; mo = +m[2]; da = +m[3]; }
    else {
      m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(s);
      if(!m) return null;
      da = +m[1]; mo = +m[2]; y = +m[3];
    }
    if(mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    var d = new Date(y, mo - 1, da);
    if(d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }

  function parseTime(v){
    var s = String(v === undefined || v === null ? '' : v).trim();
    var m = /^(\d{1,2}):(\d{2})\s*([ap])\.?m\.?$/i.exec(s);
    var h, mi;
    if(m){
      h = +m[1]; mi = +m[2];
      if(h < 1 || h > 12) return null;
      if(m[3].toLowerCase() === 'p' && h < 12) h += 12;
      if(m[3].toLowerCase() === 'a' && h === 12) h = 0;
    } else {
      m = /^(\d{1,2}):(\d{2})$/.exec(s);
      if(!m) return null;
      h = +m[1]; mi = +m[2];
    }
    if(h > 23 || mi > 59) return null;
    return pad2(h) + ':' + pad2(mi);
  }

  function parseDur(v){
    var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
    var m, n;
    if(/^\d+$/.test(s)){ n = +s; return (n > 0 && n <= 720) ? n : null; }
    m = /^(\d+(?:\.\d+)?)\s*h(?:\s*(\d+)\s*m?)?$/.exec(s);
    if(m){ n = Math.round(+m[1] * 60) + (m[2] ? +m[2] : 0); return (n > 0 && n <= 720) ? n : null; }
    m = /^(\d+)\s*m(?:in)?s?$/.exec(s);
    if(m){ n = +m[1]; return (n > 0 && n <= 720) ? n : null; }
    return null;
  }

  function timeLabel(hhmm){
    var m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
    if(!m) return hhmm || '';
    var h = +m[1], mi = m[2], ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if(h === 0) h = 12;
    return h + ':' + mi + ' ' + ap;
  }

  function dayLabel(iso){
    var d = parseDate(iso);
    if(!d) return iso;
    return d.toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short' });
  }

  function lessonsOn(dateStr){
    var list = lessons.filter(function(l){ return l.date === dateStr; }).concat(privRowsOn(dateStr));
    return list.sort(function(a, b){
      return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0);
    });
  }

  function sumMins(list){
    var n = 0;
    list.forEach(function(l){ n += l.mins; });
    return n;
  }

  /* ================= schedule: render ================= */
  var view = new Date();
  var selected = isoOf(new Date());

  function renderCalendar(){
    var grid = $('calGrid');
    if(!grid) return;
    var y = view.getFullYear(), m = view.getMonth();
    var label = $('monthLabel');
    if(label) label.textContent = new Date(y, m, 1).toLocaleDateString('en-GB', { month:'long', year:'numeric' });

    grid.innerHTML = '';
    ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(function(d){
      grid.appendChild(el('div', PFX + 'hd', d));
    });

    var lead = new Date(y, m, 1).getDay();
    var start = new Date(y, m, 1 - lead);
    var inMonth = new Date(y, m + 1, 0).getDate();
    var cells = Math.ceil((lead + inMonth) / 7) * 7;
    var todayStr = isoOf(new Date());
    var narrow = (window.innerWidth || 1200) < 560;

    for(var i = 0; i < cells; i++){
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var key = isoOf(d);
      var cls = PFX + 'd';
      if(d.getMonth() !== m) cls += ' ' + PFX + 'out';
      if(key === todayStr) cls += ' ' + PFX + 'today';
      if(key === selected) cls += ' ' + PFX + 'sel';
      var cell = el('div', cls);
      cell.setAttribute('data-date', key);
      cell.appendChild(el('b', '', String(d.getDate())));

      var day = lessonsOn(key);
      var tip = day.map(function(l){
        return timeLabel(l.start) + ' ' + (l.subject || '') + (l.title ? ' — ' + l.title : '') + (l.priv ? ' · ' + pt('Private') : '');
      }).join('\n');
      var anyPrivate = day.some(function(l){ return l.priv; });
      if(narrow){
        if(day.length){
          var allDone = true;
          for(var q = 0; q < day.length; q++){ if(!day[q].done){ allDone = false; break; } }
          /* A phone cell has room for one short mark under the date. A count
             says whether the day is heavy at a glance; dots said only that
             something was there, and the tick plus dots truncated to "✓…". */
          var dotEl = el('i', PFX + 'les cnt' + (allDone ? ' ' + DONE : ''), String(day.length));
          dotEl.title = tip;
          cell.appendChild(dotEl);
          if(anyPrivate){
            var privDot = el('i', PFX + 'privdot', '◇');
            privDot.title = tip;
            cell.appendChild(privDot);
          }
        }
      } else {
        day.slice(0, 3).forEach(function(l){
          var chip = el('i', PFX + 'les' + (l.done ? ' ' + DONE : '') + (l.priv ? ' priv' : ''),
            (l.priv ? '◇ ' : '') + timeLabel(l.start) + ' · ' + (l.subject || l.title || 'Lesson'));
          chip.title = tip;
          cell.appendChild(chip);
        });
        if(day.length > 3) cell.appendChild(el('i', PFX + 'more', '+' + (day.length - 3) + ' more'));
      }

      cell.addEventListener('click', function(k){
        return function(){ selected = k; renderCalendar(); };
      }(key));

      grid.appendChild(cell);
    }
    renderDay();
  }

  function sessionRow(l, withDate, live){
    var row = el('div', PFX + 'sess' + (l.done ? ' ' + DONE : ''));
    if(live){
      var tick = el('button', PFX + 'sessbox', '✓');
      tick.type = 'button';
      tick.setAttribute('aria-label', l.done ? 'Completed' : 'Complete');
      tick.setAttribute('aria-pressed', l.done ? 'true' : 'false');
      tick.title = l.done ? 'Completed' : 'Mark done';
      tick.addEventListener('click', function(){ setSessionDone(l, !l.done); });
      row.appendChild(tick);
    }
    row.appendChild(el('span', PFX + 't', timeLabel(l.start)));
    var mid = el('div', PFX + 'm');
    mid.appendChild(el('b', '', l.title || l.subject || 'Lesson'));
    var meta = [];
    if(withDate) meta.push(dayLabel(l.date));
    if(l.subject && l.title && l.subject !== l.title) meta.push(l.subject);
    if(meta.length) mid.appendChild(el('span', '', meta.join(' · ')));
    row.appendChild(mid);
    if(l.priv) row.appendChild(el('span', PFX + 'priv-tag', pt('Private')));
    if(l.w) row.appendChild(el('span', PFX + 'w', l.w));
    row.appendChild(el('span', PFX + 'dur', l.mins + ' min'));
    return row;
  }

  function renderDay(){
    var rows = $('dayRows');
    if(!rows) return;
    var d = parseDate(selected) || new Date();
    var list = lessonsOn(selected);
    var mins = sumMins(list);
    var title = $('dayTitle');
    var pill = $('dayPill');
    if(title) title.textContent = d.toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long' });
    if(pill) pill.textContent = list.length + (list.length === 1 ? ' lesson' : ' lessons') + ' · ' + mins + ' min';

    rows.innerHTML = '';
    if(!list.length){
      rows.appendChild(el('div', PFX + 'empty', 'No lessons on this day.'));
      return;
    }
    list.forEach(function(l){ rows.appendChild(sessionRow(l, false, true)); });
  }

  function renderToday(){
    var rows = $('todayRows');
    if(!rows) return;
    var list = lessonsOn(isoOf(new Date()));
    var mins = sumMins(list);
    var pill = $('todayPill');
    var sub = $('todaySub');
    if(pill) pill.textContent = list.length + (list.length === 1 ? ' lesson' : ' lessons') + ' · ' + mins + ' min';
    if(sub){
      sub.textContent = lessons.length
        ? pt('From your timetable · ' + lessons.length + ' lessons in total')
        : (privateRules.length ? pt('From your private lessons') : 'No timetable yet');
    }

    rows.innerHTML = '';
    if(!list.length){
      var box = el('div', PFX + 'empty');
      box.appendChild(doc.createTextNode((lessons.length || privateRules.length) ? 'No sessions scheduled for today.' : 'Import your timetable once and today fills itself.'));
      var btn = el('button', PFX + 'btn ' + PFX + 'sm', 'Import schedule');
      btn.type = 'button';
      btn.addEventListener('click', function(){ show('calendar'); openImport(); });
      box.appendChild(btn);
      rows.appendChild(box);
      return;
    }
    list.forEach(function(l){ rows.appendChild(sessionRow(l, false, true)); });
  }

  /* ================= schedule: parsing ================= */
  function splitCSV(text){
    var rows = [], row = [], field = '', q = false, i, c;
    for(i = 0; i < text.length; i++){
      c = text.charAt(i);
      if(q){
        if(c === '"'){
          if(text.charAt(i + 1) === '"'){ field += '"'; i++; }
          else q = false;
        } else field += c;
      } else if(c === '"'){ q = true; }
      else if(c === ','){ row.push(field); field = ''; }
      else if(c === '\n'){ row.push(field); rows.push(row); row = []; field = ''; }
      else if(c !== '\r'){ field += c; }
    }
    if(field.length || row.length){ row.push(field); rows.push(row); }
    return rows;
  }

  function toMin(hhmm){
    var m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
    return m ? (+m[1]) * 60 + (+m[2]) : -1;
  }

  function normHeader(h){
    var v = String(h === undefined || h === null ? '' : h).trim().toLowerCase().replace(/\s+/g, '');
    if(v === 'date' || v === 'day' || v === 'التاريخ') return 'date';
    if(v === 'start' || v === 'starttime' || v === 'from' || v === 'بداية') return 'start';
    if(v === 'end' || v === 'endtime' || v === 'to' || v === 'نهاية') return 'end';
    if(v === 'duration' || v === 'minutes' || v === 'mins' || v === 'المدة') return 'duration';
    if(v === 'subject' || v === 'المادة') return 'subject';
    if(v === 'lesson' || v === 'title' || v === 'topic' || v === 'الدرس') return 'lesson';
    if(v === 'weight' || v === 'priority' || v === 'الأهمية') return 'weight';
    return '';
  }

  function cleanWeight(v){
    var v2 = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
    return (v2 === 'heavy' || v2 === 'medium' || v2 === 'light') ? v2 : '';
  }

  function rowsToLessons(rows){
    var out = [], errs = [];
    if(!rows.length) return { lessons: out, errors: errs };

    var head = rows[0].map(function(x){ return String(x).trim(); });
    var map = null;
    if(normHeader(head[0]) === 'date'){
      map = {};
      head.forEach(function(c, i){
        var k = normHeader(c);
        if(k && map[k] === undefined) map[k] = i;
      });
      rows = rows.slice(1);
    }

    rows.forEach(function(r, i){
      var cells = r.map(function(x){ return String(x).trim(); });
      if(!cells.join('')) return;
      var line = i + (map ? 2 : 1);
      function col(name, pos){
        var idx = map ? map[name] : pos;
        return (idx === undefined || idx === null || idx < 0) ? '' : (cells[idx] || '');
      }

      var dateStr = col('date', 0);
      var startStr = col('start', 1);
      var d = parseDate(dateStr);
      if(!d){ errs.push('Line ' + line + ': "' + dateStr + '" is not a date. Use YYYY-MM-DD, or DD/MM/YYYY.'); return; }
      var t = parseTime(startStr);
      if(!t){ errs.push('Line ' + line + ': "' + startStr + '" is not a start time. Use 24-hour HH:MM, like 15:30.'); return; }

      var endStr = col('end', -1);
      var durStr = col('duration', -1);
      if(!map){
        var third = cells[2] || '';
        if(/^\d{1,2}:\d{2}/.test(third)) endStr = third; else durStr = third;
      }

      var mins = 0;
      if(endStr){
        var e = parseTime(endStr);
        if(!e){ errs.push('Line ' + line + ': "' + endStr + '" is not an end time. Use 24-hour HH:MM, like 16:10.'); return; }
        mins = toMin(e) - toMin(t);
        if(mins <= 0){ errs.push('Line ' + line + ': the end time ' + endStr + ' is not after the start time ' + startStr + '.'); return; }
      } else if(durStr){
        mins = parseDur(durStr);
        if(!mins){ errs.push('Line ' + line + ': "' + durStr + '" is not a duration. Use minutes (40) or hours (1h, 1h30).'); return; }
      } else {
        errs.push('Line ' + line + ': no end time or duration. Add an end time column, like 15:30,16:10.');
        return;
      }
      if(mins > 720){ errs.push('Line ' + line + ': the lesson is longer than 12 hours.'); return; }

      var subject = col('subject', 3);
      if(!subject){ errs.push('Line ' + line + ': the subject is empty.'); return; }

      out.push({
        date: isoOf(d),
        start: t,
        mins: mins,
        subject: subject,
        title: col('lesson', 4),
        w: cleanWeight(col('weight', 5))
      });
    });
    return { lessons: out, errors: errs };
  }

  function jsonToLessons(text){
    var data;
    try { data = JSON.parse(text); }
    catch(e){ return { lessons: [], errors: ['The file is not valid JSON: ' + e.message] }; }
    var arr = Object.prototype.toString.call(data) === '[object Array]' ? data
      : (data && Object.prototype.toString.call(data.lessons) === '[object Array]' ? data.lessons : null);
    if(!arr) return { lessons: [], errors: ['JSON must be a list of lessons, or an object with a "lessons" list.'] };

    var out = [], errs = [];
    arr.forEach(function(it, i){
      var where = 'Item ' + (i + 1);
      if(!it || typeof it !== 'object'){ errs.push(where + ': expected an object with date, start, duration and subject.'); return; }
      var d = parseDate(it.date);
      if(!d){ errs.push(where + ': "date" is missing or not a date (YYYY-MM-DD).'); return; }
      var t = parseTime(it.start === undefined ? it.time : it.start);
      if(!t){ errs.push(where + ': "start" is missing or not a time (HH:MM).'); return; }
      var mins = 0;
      var endRaw = it.end === undefined ? it.to : it.end;
      if(endRaw !== undefined && endRaw !== null && String(endRaw).trim() !== ''){
        var endT = parseTime(endRaw);
        if(!endT){ errs.push(where + ': "end" is not a time (HH:MM).'); return; }
        mins = toMin(endT) - toMin(t);
        if(mins <= 0){ errs.push(where + ': "end" is not after "start".'); return; }
      } else {
        mins = parseDur(it.duration === undefined ? it.minutes : it.duration);
        if(!mins){ errs.push(where + ': needs an "end" time or a "duration" in minutes.'); return; }
      }
      var subject = String(it.subject === undefined || it.subject === null ? '' : it.subject).trim();
      if(!subject){ errs.push(where + ': "subject" is empty.'); return; }
      var title = String(it.lesson !== undefined ? it.lesson : (it.title === undefined || it.title === null ? '' : it.title)).trim();
      out.push({ date: isoOf(d), start: t, mins: mins, subject: subject, title: title, w: cleanWeight(it.weight) });
    });
    return { lessons: out, errors: errs };
  }

  function parseInput(text, name){
    var t = String(text || '').replace(/^\uFEFF/, '').trim();
    if(!t) return { lessons: [], errors: [] };
    var looksJSON = /\.json$/i.test(name || '') || t.charAt(0) === '[' || t.charAt(0) === '{';
    return looksJSON ? jsonToLessons(t) : rowsToLessons(splitCSV(t));
  }

  /* ================= schedule: import UI ================= */
  var parsed = { lessons: [], errors: [] };
  var fileName = '';

  function appendMode(){
    var c = $('impAppend');
    return !!(c && c.checked);
  }

  function updatePreview(){
    var errBox = $('impErrors');
    var status = $('impStatus');
    var prev = $('impPreview');
    var okBtn = $('impConfirm');
    var ta = $('impText');
    if(!status || !okBtn) return;

    parsed = parseInput(ta ? ta.value : '', fileName);

    if(errBox){
      errBox.innerHTML = '';
      if(parsed.errors.length){
        errBox.hidden = false;
        errBox.appendChild(el('b', '', parsed.errors.length === 1
          ? '1 row could not be read'
          : parsed.errors.length + ' rows could not be read'));
        parsed.errors.slice(0, 12).forEach(function(m){ errBox.appendChild(el('div', '', m)); });
        if(parsed.errors.length > 12) errBox.appendChild(el('div', '', '…and ' + (parsed.errors.length - 12) + ' more.'));
      } else {
        errBox.hidden = true;
      }
    }

    var n = parsed.lessons.length;
    var mins = sumMins(parsed.lessons);
    var days = {};
    parsed.lessons.forEach(function(l){ days[l.date] = 1; });
    var dayCount = Object.keys(days).length;
    var hasText = !!(ta && ta.value.trim());

    if(!hasText){
      status.textContent = 'Choose a file or paste rows to see a preview.';
    } else if(!n){
      status.textContent = 'Nothing to import yet. Fix the rows above and the preview will appear.';
    } else {
      status.textContent = n + (n === 1 ? ' lesson' : ' lessons') + ' across ' + dayCount
        + (dayCount === 1 ? ' day' : ' days') + ' · ' + mins + ' min in total';
    }

    if(n && lessons.length){
      status.textContent += appendMode()
        ? ' · adds to the ' + lessons.length + ' already in the calendar'
        : ' · replaces the ' + lessons.length + ' already in the calendar';
    }

    if(prev){
      prev.innerHTML = '';
      if(n){
        prev.hidden = false;
        parsed.lessons.slice(0, 6).forEach(function(l){ prev.appendChild(sessionRow(l, true)); });
        if(n > 6) prev.appendChild(el('div', PFX + 'more-row', '+' + (n - 6) + ' more lesson' + (n - 6 === 1 ? '' : 's')));
      } else {
        prev.hidden = true;
      }
    }

    if(SD.decoratePreview) SD.decoratePreview(prev, parsed.lessons);

    okBtn.disabled = !n;
    okBtn.textContent = n
      ? (appendMode() ? 'Add ' : 'Replace with ') + n + (n === 1 ? ' lesson' : ' lessons')
      : 'Import';
  }

  function openImport(){
    var ov = $('impOverlay');
    if(!ov) return;
    fileName = '';
    if($('impText')) $('impText').value = '';
    if($('impFile')) $('impFile').value = '';
    if($('impFileName')) $('impFileName').textContent = 'No file chosen';
    if($('impAppend')) $('impAppend').checked = false;
    ov.hidden = false;
    updatePreview();
    if($('impText')) $('impText').focus();
  }

  function closeImport(){
    var ov = $('impOverlay');
    if(ov) ov.hidden = true;
  }

  function commitImport(){
    var n = parsed.lessons.length;
    if(!n) return;
    var add = appendMode();
    /* replacing the timetable keeps the ticks he already made on matching sessions */
    if(!add && lessons.length){
      var wasDone = {};
      lessons.forEach(function(l){ if(l.done) wasDone[sessionKey(l)] = l.doneAt || ''; });
      parsed.lessons.forEach(function(l){
        var k = sessionKey(l);
        if(wasDone[k] !== undefined){ l.done = true; l.doneAt = wasDone[k] || new Date().toISOString(); }
      });
    }
    lessons = add ? lessons.concat(parsed.lessons) : parsed.lessons.slice();
    saveStore();
    renderCalendar();
    renderToday();
    renderTasks();
    fillSubjects();
    renderCurriculum();
    renderFocusNext();
    closeImport();
    toast(add
      ? 'Added ' + n + (n === 1 ? ' lesson' : ' lessons') + ' to the calendar'
      : 'Imported ' + n + (n === 1 ? ' lesson' : ' lessons') + ' · replaced the previous timetable');
  }

  function toast(msg){
    var t = $('toast');
    if(!t) return;
    t.textContent = msg;
    t.classList.add(PFX + 'show');
    if(t._tm) clearTimeout(t._tm);
    t._tm = setTimeout(function(){ t.classList.remove(PFX + 'show'); }, 4500);
  }

  if($('importBtn')) $('importBtn').addEventListener('click', openImport);
  if($('impClose')) $('impClose').addEventListener('click', closeImport);
  if($('impCancel')) $('impCancel').addEventListener('click', closeImport);
  if($('impConfirm')) $('impConfirm').addEventListener('click', commitImport);
  if($('impAppend')) $('impAppend').addEventListener('change', updatePreview);

  (function(){
    var ov = $('impOverlay');
    if(ov) ov.addEventListener('click', function(e){ if(e.target === ov) closeImport(); });
    doc.addEventListener('keydown', function(e){
      if((e.key === 'Escape' || e.key === 'Esc') && ov && !ov.hidden) closeImport();
    });
  })();

  /* one path for a picked file and a dropped file */
  function handleImportFile(f){
    if(!f) return;
    if(SD.importAny){ SD.importAny(f); return; }
    fileName = f.name || '';
    if($('impFileName')) $('impFileName').textContent = fileName;
    if(/\.pdf$/i.test(fileName) || f.type === 'application/pdf'){
      if(window.SD && SD.pdfImport){ SD.pdfImport(f); }
      else if($('impStatus')) $('impStatus').textContent = 'PDF import is not available.';
      return;
    }
    var reader = new FileReader();
    reader.onload = function(){
      if($('impText')) $('impText').value = String(reader.result || '');
      updatePreview();
    };
    reader.onerror = function(){
      if($('impStatus')) $('impStatus').textContent = 'That file could not be read. Paste its rows instead.';
    };
    reader.readAsText(f);
  }

  (function(){
    var file = $('impFile');
    if(!file) return;
    file.addEventListener('change', function(){ handleImportFile(file.files && file.files[0]); });
  })();

  (function(){
    var ta = $('impText');
    if(!ta) return;
    var t = null;
    ta.addEventListener('input', function(){
      if(t) clearTimeout(t);
      t = setTimeout(updatePreview, 180);
    });
  })();

  if($('prevMonth')) $('prevMonth').addEventListener('click', function(){
    view = new Date(view.getFullYear(), view.getMonth() - 1, 1);
    renderCalendar();
  });
  if($('nextMonth')) $('nextMonth').addEventListener('click', function(){
    view = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    renderCalendar();
  });

  function renderCurriculum(){
    var grid = $('subjGrid');
    var pill = $('subjPill');
    if(!grid) return;
    var map = {}, order = [];
    lessons.forEach(function(l){
      if(!l.subject) return;
      if(!map[l.subject]){ map[l.subject] = { n: 0, mins: 0 }; order.push(l.subject); }
      map[l.subject].n += 1;
      map[l.subject].mins += l.mins;
    });
    grid.innerHTML = '';
    if(!order.length){
      var empty = el('div', PFX + 'empty');
      empty.appendChild(el('b', '', 'No subjects yet'));
      empty.appendChild(doc.createTextNode('Import a timetable and your subjects appear here.'));
      grid.appendChild(empty);
      if(pill) pill.textContent = '0 subjects';
      return;
    }
    order.sort(function(a, b){
      if(map[b].n !== map[a].n) return map[b].n - map[a].n;
      return a < b ? -1 : 1;
    });
    if(pill) pill.textContent = order.length + (order.length === 1 ? ' subject' : ' subjects');
    order.forEach(function(sub){
      var d = map[sub];
      var row = el('div', PFX + 'subj');
      row.appendChild(el('div', PFX + 'ar', sub));
      row.appendChild(el('div', PFX + 'en', d.n + (d.n === 1 ? ' lesson' : ' lessons')));
      row.appendChild(el('div', PFX + 'cnt', (Math.round(d.mins / 6) / 10).toFixed(1) + ' h scheduled'));
      grid.appendChild(row);
    });
  }

  function renderFocusNext(){
    var box = $('focusNext');
    if(!box) return;
    box.innerHTML = '';
    var now = new Date();
    var today = lessonsOn(isoOf(now));
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var rest = today.filter(function(l){ return toMin(l.start) + l.mins > nowMin; });
    var list = rest.slice(0, 3);
    var label = 'Today';
    if(!list.length){
      var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      var next = lessonsOn(isoOf(tomorrow));
      if(next.length){ list = next.slice(0, 3); label = 'Tomorrow'; }
      else list = today.slice(0, 3);
    }
    if($('focusPill')) $('focusPill').textContent = label;
    if(!list.length){
      box.appendChild(el('div', PFX + 'empty', 'No lessons on your timetable.'));
      return;
    }
    list.forEach(function(l){
      var row = el('div', PFX + 'row');
      row.appendChild(el('span', PFX + 'k', l.title || l.subject));
      row.appendChild(el('span', PFX + 'v', timeLabel(l.start)));
      box.appendChild(row);
    });
  }

  if($('taskAdd')) $('taskAdd').addEventListener('click', addTask);
  if($('taskTitle')) $('taskTitle').addEventListener('keydown', function(e){
    if(e.key === 'Enter'){ e.preventDefault(); addTask(); }
  });
  if($('newTaskBtn')) $('newTaskBtn').addEventListener('click', function(){
    show('overview');
    var t = $('taskTitle');
    if(t){
      if(t.scrollIntoView) t.scrollIntoView({ block: 'center' });
      t.focus();
    }
  });


  /* ================= AI tutor ================= */
  var AI_API = window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat';
  var AI_STORE = 'studydesk.ai.v1';
  var chat = [], chatBusy = false, cancelChatRequest = null;

  function loadChat(){
    try {
      chat = [];
      var raw = window.SD.studyStore.raw(AI_STORE);
      if(!raw) return;
      var arr = JSON.parse(raw);
      if(Object.prototype.toString.call(arr) === '[object Array]'){
        chat = arr.filter(function(m){ return m && typeof m.text === 'string' && m.text; }).map(function(m){
          return { role: m.role === 'user' ? 'user' : 'assistant', text: m.text, sources: Object.prototype.toString.call(m.sources) === '[object Array]' ? m.sources : [] };
        });
      }
    } catch(e){ /* storage blocked: start with an empty conversation */ }
  }

  function saveChat(){
    try { window.SD.studyStore.write(AI_STORE, JSON.stringify(chat.slice(-40))); }
    catch(e){ /* nothing to do: the conversation just will not survive a reload */ }
  }

  /* the model writes **bold**; show it as bold instead of two stars */
  function richText(parent, text){
    var s = String(text === undefined || text === null ? '' : text);
    var re = /\*\*([^*]+)\*\*/g, last = 0, m;
    while((m = re.exec(s))){
      if(m.index > last) parent.appendChild(doc.createTextNode(s.slice(last, m.index)));
      var b = doc.createElement('strong');
      b.textContent = m[1];
      parent.appendChild(b);
      last = m.index + m[0].length;
    }
    if(last < s.length) parent.appendChild(doc.createTextNode(s.slice(last)));
  }

  function bubble(role, text, sources){
    var log = $('chatLog');
    if(!log) return null;
    var n = el('div', 'msg ' + (role === 'user' ? 'me' : 'bot'));
    /* per-message direction: an Arabic reply inside an English UI was laid out
       left-to-right and its text ran past the bubble's right edge */
    n.setAttribute('dir', 'auto');
    richText(n, text);
    if(sources && sources.length){
      var s = el('div', 'src');
      var lines = sources.map(function(x, i){
        return (i + 1) + '. ' + String(x.title || SD.T('Curriculum book')) + (x.page ? (' — ' + SD.T('page') + ' ' + x.page) : '');
      });
      s.appendChild(doc.createTextNode('Sources: ' + lines.join('  ·  ')));
      n.appendChild(s);
    }
    log.appendChild(n);
    log.scrollTop = log.scrollHeight;
    return n;
  }

  function paintChat(){
    var log = $('chatLog');
    if(!log) return;
    log.innerHTML = '';
    if(!chat.length){
      bubble('assistant', window.SD && typeof SD.lang === 'function' && SD.lang() === 'ar'
        ? 'أهلاً! أنا StudyDesk AI. اطلب مني أشرح لك درس، أو أعمل كويز، أو أخطّط يومك.'
        : "Hi! I'm StudyDesk AI. Ask me to explain a lesson, make a practice quiz, or plan your study day.");
    } else {
      chat.forEach(function(m){ bubble(m.role, m.text, m.sources); });
    }
    log.scrollTop = log.scrollHeight;
  }

  function replyLangName(t){
    return /[\u0600-\u06ff]/.test(String(t || '')) ? 'Arabic' : 'English';
  }
  function chatContext(lastUserText){
    var subs = {};
    lessons.forEach(function(l){ if(l.subject) subs[l.subject] = 1; });
    var curriculumContext = (window.SD && SD.catalogue && SD.catalogue.context) ? SD.catalogue.context() : null;
    return {
      language: replyLangName(lastUserText),
      grade: curriculumContext ? curriculumContext.grade : 'Secondary 1',
      term: curriculumContext ? curriculumContext.term : 'Term 1',
      schoolYear: curriculumContext ? curriculumContext.schoolYear : '',
      timetableLessons: lessons.length,
      today: lessonsOn(isoOf(new Date())).map(function(l){
        return { subject: l.subject, lesson: l.title, start: l.start, minutes: l.mins };
      }),
      subjects: Object.keys(subs),
      tasks: tasks.slice(0, 25).map(function(t){
        return { title: t.title, subject: t.subject || '', due: t.due || null, done: !!t.done };
      })
    };
  }

  function chatBridge(){
    var scope=window.SD.studyStore.generation(), thread=chat;
    var live=function(){return thread===chat && scope===window.SD.studyStore.generation();};
    return {
      chat: chat,
      live: live,
      save: function(){if(live()) saveChat();},
      bubble: function(){if(live()) return bubble.apply(null,arguments);},
      paint: function(){if(live()) paintChat();},
      busy: function(){ return chatBusy; },
      setBusy: function(v){ if(live()) chatBusy = !!v; },
      setCancel: function(fn){ if(live()) cancelChatRequest = fn; },
      ctx: chatContext,
      api: AI_API,
      $: $
    };
  }
  function sendChat(){
    if(window.SD && window.SD.sendChat){ return window.SD.sendChat(chatBridge()); }
    return sendChatOld();
  }
  function sendChatOld(){
    var input = $('chatInput'), btn = $('chatSend'), log = $('chatLog');
    if(!input || !log || chatBusy) return;
    var text = input.value.trim();
    if(!text) return;
    chatBusy = true;
    if(btn) btn.disabled = true;
    input.value = '';
    var history = chat.slice(-12).map(function(m){ return { role: m.role, text: m.text }; });
    chat.push({ role: 'user', text: text });
    saveChat();
    bubble('user', text);
    var typing = el('div', 'thinking', 'Thinking…');
    log.appendChild(typing);
    log.scrollTop = log.scrollHeight;
    fetch(AI_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: history, context: chatContext(text) })
    }).then(function(r){
      return r.text().then(function(raw){
        var data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch(e){ /* keep it empty and fall through to the status error */ }
        if(!r.ok) throw new Error(data.error || ('Request failed (' + r.status + ')'));
        return data;
      });
    }).then(function(data){
      var answer = String(data.reply || '').trim();
      if(!answer) throw new Error('The assistant returned an empty reply.');
      var sources = Object.prototype.toString.call(data.sources) === '[object Array]' ? data.sources : [];
      if(typing.parentNode) typing.parentNode.removeChild(typing);
      chat.push({ role: 'assistant', text: answer, sources: sources });
      saveChat();
      bubble('assistant', answer, sources);
      if($('chatStatus')) $('chatStatus').textContent = data.ragEnabled ? 'Answers grounded in your curriculum books' : 'General answers · the curriculum index is not set up yet';
    }).catch(function(err){
      if(typing.parentNode) typing.parentNode.removeChild(typing);
      bubble('assistant', 'Something went wrong: ' + ((err && err.message) ? err.message : 'please try again.'));
    }).then(function(){
      chatBusy = false;
      if(btn) btn.disabled = false;
      input.focus();
    });
  }

  if($('chatForm')) $('chatForm').addEventListener('submit', function(e){ e.preventDefault(); sendChat(); });
  if($('chatInput')) $('chatInput').addEventListener('keydown', function(e){
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendChat(); }
  });
  /* The tutor page is re-rendered, which replaces the button node, so the tap is
     caught on the document instead of on one element. Clear is a plain tap: it
     was wired as a press-and-hold, so a normal tap did nothing. */
  function clearConversation(){
    if(cancelChatRequest) cancelChatRequest();
    cancelChatRequest = null;
    chatBusy = false;
    if($('chatSend')) $('chatSend').disabled = false;
    chat = [];
    saveChat();
    paintChat();
    if(typeof toast === 'function') toast(SD.lang() === 'ar' ? 'المحادثة اتمسحت' : 'Conversation cleared');
  }
  doc.addEventListener('click', function(e){
    var t = e.target && e.target.closest ? e.target.closest('#chatClear') : null;
    if(!t) return;
    e.preventDefault();
    clearConversation();
  });
  if($('chatChips')) $('chatChips').addEventListener('click', function(e){
    var b = e.target && e.target.closest ? e.target.closest('button') : null;
    if(!b) return;
    var en = { 'Explain a lesson':'Explain a lesson. First ask which subject and lesson.', 'Quiz me':'Give me five multiple-choice questions. First ask which lesson.', 'Plan my study day':'Help me plan my study day.', 'Summarise a unit':'Summarise a unit in short bullet points. First ask which unit.' };
    var ar = {
      'Explain a lesson': 'اشرح لي درس من منهجي ببساطة، وابدأ بسؤال عن المادة والدرس.',
      'Quiz me': 'اعمل لي كويز من 5 أسئلة اختيار من متعدد على درس من اختياري، مع الإجابات في الآخر.',
      'Plan my study day': 'اعمل لي خطة مذاكرة لليوم حسب المواد اللي عندي.',
      'Summarise a unit': 'لخّص لي وحدة كاملة من منهجي في نقاط قصيرة.'
    };
    var key = Object.keys(en).find(function(k){ return b.textContent.trim() === SD.T(k); });
    var q = (SD.lang() === 'ar' ? ar : en)[key];
    var input = $('chatInput');
    if(!input) return;
    input.value = q || b.textContent.trim();
    sendChat();
  });
  if($('aiFab')) $('aiFab').addEventListener('click', function(){
    if(history.pushState) history.pushState(null, '', '#chat');
    show('chat');
  });

  /* greeting follows the clock, no name on a public page */
  (function(){
    var g = $('greet');
    if(!g) return;
    var h = new Date().getHours();
    g.textContent = h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');
  })();

  window.SD = window.SD || {};
  window.SD.bridge = {
    lessons: function(){ return lessons; },
    sessions: function(){ return allSessions(); },
    privateLessons: function(){ return privateRules.slice(); },
    tasks: function(){ return tasks; },
    chatContext: chatContext,
    reloadWorkspace: function(changedAccount){
      if(changedAccount){
        var stop=document.querySelector('#chatLog .stop'); if(stop) stop.click();
        if($('chatInput')) $('chatInput').value='';
        chatBusy=false; if($('chatSend')) $('chatSend').disabled=false;
        loadChat(); paintChat();
      }
      loadTasks(); loadStore(); loadPrivate(); fillSubjects(); renderTasks(); renderCalendar();
      renderPrivate(); renderToday(); renderCurriculum(); renderFocusNext();
    },
    addLessons: function(rows){
      var added = 0;
      (rows || []).forEach(function(r){
        if(!validLesson(r)) return;
        var dup = false;
        for(var i = 0; i < lessons.length; i++){
          var l = lessons[i];
          if(l.date === r.date && l.start === r.start && String(l.subject || '') === String(r.subject || '')){ dup = true; break; }
        }
        if(dup) return;
        lessons.push({ date: r.date, start: r.start, mins: r.mins, subject: r.subject || '', title: r.title || '' });
        added++;
      });
      if(added){ saveStore(); renderCalendar(); renderToday(); renderTasks(); }
      return added;
    },
    show: show,
    openImport: openImport,
    importFile: handleImportFile
  };

  /* ================= start ================= */
  loadStore();
  loadPrivate();
  loadTasks();
  loadChat();
  paintChat();
  fillSubjects();
  renderCalendar();
  renderPrivate();
  renderToday();
  renderTasks();
  renderCurriculum();
  renderFocusNext();
  show(location.hash.slice(1) || 'overview');
}

initApp();
/* ===== 03-block.js ===== */
/* StudyDesk 2: language, PDF import, working pages, faster chat */
/* ---- i18n-core.js ---- */
/* ================= i18n engine ================= */
(function(){
  var SD = window.SD = window.SD || {};
  var LANG = 'en';
  var store = 'studydesk.prefs.v1';
  var originals = new WeakMap();
  var applying = false, timer = null;

  var DICT = {};      /* filled by i18n-dict.js */
  var RULES = [];     /* [[regex, ar]] */
  SD.i18n = { dict: DICT, rules: RULES };

  var MONTHS = {January:'يناير',February:'فبراير',March:'مارس',April:'أبريل',May:'مايو',June:'يونيو',July:'يوليو',August:'أغسطس',September:'سبتمبر',October:'أكتوبر',November:'نوفمبر',December:'ديسمبر',Jan:'يناير',Feb:'فبراير',Mar:'مارس',Apr:'أبريل',Jun:'يونيو',Jul:'يوليو',Aug:'أغسطس',Sep:'سبتمبر',Oct:'أكتوبر',Nov:'نوفمبر',Dec:'ديسمبر'};
  var DAYS = {Sunday:'الأحد',Monday:'الاثنين',Tuesday:'الثلاثاء',Wednesday:'الأربعاء',Thursday:'الخميس',Friday:'الجمعة',Saturday:'السبت',Sun:'أحد',Mon:'اثنين',Tue:'ثلاثاء',Wed:'أربعاء',Thu:'خميس',Fri:'جمعة',Sat:'سبت'};

  function words(s){
    return s.replace(/[A-Za-z]+/g, function(w){ return MONTHS[w] || DAYS[w] || w; });
  }

  function tr(s){
    if(!s) return s;
    var key = String(s).replace(/\s+/g, ' ').trim();
    if(!key) return s;
    if(DICT[key]) return DICT[key];
    for(var i = 0; i < RULES.length; i++){
      var m = key.match(RULES[i][0]);
      if(m) return key.replace(RULES[i][0], RULES[i][1]);
    }
    var w = words(key);
    return w;
  }
  SD.tr = tr;
  /* Arabic back to English. Modules re-render their own headings with SD.T()
     while the page is in Arabic; the text node they leave behind has no stored
     English original, so switching to English used to leave those headings in
     Arabic. A reverse lookup of the dictionary fixes them at the source. */
  var REV = null;
  function rev(){
    if(REV) return REV;
    REV = {};
    Object.keys(DICT).forEach(function(k){
      var v = DICT[k];
      if(typeof v === 'string' && v && !(v in REV)) REV[v] = k;
    });
    return REV;
  }
  function untranslate(text){
    if(!text) return text;
    var key = String(text).replace(/\s+/g, ' ').trim();
    if(!key || !/[\u0600-\u06FF]/.test(key)) return text;
    var r = rev();
    if(r[key]) return r[key];
    return text;
  }
  SD.untranslate = untranslate;

  /* translate a text node or attribute string, remembering the English original */
  function setText(node, ar){
    if(!originals.has(node)) originals.set(node, node.nodeValue);
    node.nodeValue = ar;
  }

  function pass(root){
    if(applying) return 0;
    applying = true;
    var changed = 0;
    var scope = (root && root.querySelectorAll) ? root : document.body;
    try {
      /* keyed elements (work inside data-own subtrees too) */
      var keyed = scope.querySelectorAll('[data-i18n]');
      for(var i = 0; i < keyed.length; i++){
        var e = keyed[i], k = e.getAttribute('data-i18n');
        if(LANG === 'ar'){
          if(!e.hasAttribute('data-i18n-en')) e.setAttribute('data-i18n-en', e.textContent);
          e.textContent = DICT[k] || tr(k);
        } else if(e.hasAttribute('data-i18n-en')){
          e.textContent = e.getAttribute('data-i18n-en');
        }
      }
      /* free text nodes outside our own rendered subtrees */
      var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode: function(n){
          if(!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          var p = n.parentNode;
          while(p && p !== scope && p !== document.body){
            if(p.getAttribute && p.getAttribute('data-own') === '1') return NodeFilter.FILTER_REJECT;
            p = p.parentNode;
          }
          if(p && p.nodeName === 'SCRIPT') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var n;
      while((n = walker.nextNode())){
        if(LANG === 'ar'){ if(!originals.has(n)) originals.set(n, n.nodeValue); var t2 = tr(n.nodeValue); if(t2 !== n.nodeValue){ changed++; setText(n, t2); } }
        else if(originals.has(n) && n.nodeValue !== originals.get(n)){ n.nodeValue = originals.get(n); changed++; }
        else if(/[\u0600-\u06FF]/.test(n.nodeValue)){ var en = untranslate(n.nodeValue); if(en !== n.nodeValue){ n.nodeValue = en; changed++; } }
      }
      /* attributes */
      var at = scope.querySelectorAll('[placeholder],[title],[aria-label]');
      for(var j = 0; j < at.length; j++){
        ['placeholder', 'title', 'aria-label'].forEach(function(a){
          var v = at[j].getAttribute(a);
          if(!v) return;
          var memo = 'i18n-' + a;
          if(LANG === 'ar'){
            if(!at[j].hasAttribute(memo)) at[j].setAttribute(memo, v);
            var base = at[j].getAttribute(memo);
            var tv = tr(base);
            if(tv !== v){ changed++; at[j].setAttribute(a, tv); }
          } else if(at[j].hasAttribute(memo)){
            at[j].setAttribute(a, at[j].getAttribute(memo));
          } else {
            var cur = at[j].getAttribute(a);
            if(cur && /[\u0600-\u06FF]/.test(cur)){ var en2 = untranslate(cur); if(en2 !== cur) at[j].setAttribute(a, en2); }
          }
        });
      }
    } finally { applying = false; }
    return changed;
  }
  SD.i18nPass = pass;

  var liveObserver = null, liveTarget = null;
  function activePage(){ return document.querySelector('.page.on') || document.body; }
  function watchPage(){
    if(LANG !== 'ar'){ if(liveObserver){ liveObserver.disconnect(); liveObserver = null; liveTarget = null; } return; }
    var target = activePage();
    var moved = liveTarget !== target;
    if(liveObserver && !moved) return;
    if(!liveObserver) liveObserver = new MutationObserver(schedule);
    liveObserver.disconnect();
    liveTarget = target;
    liveObserver.observe(target, { childList: true, subtree: true, characterData: true });
    if(moved) schedule();
  }
  function schedule(){
    if(LANG !== 'ar') return;
    if(timer) return;
    timer = setTimeout(function(){ timer = null; watchPage(); pass(liveTarget); }, 120);
  }

  SD.lang = function(){ return LANG; };
  function updateLangButton(){
    var b = document.getElementById('langBtn');
    if(!b) return;
    var currentArabic = LANG === 'ar';
    b.textContent = currentArabic ? 'العربية' : 'EN';
    var targetLabel = currentArabic ? 'حوّل إلى الإنجليزية' : 'Switch to Arabic';
    b.setAttribute('aria-label', targetLabel);
    b.title = targetLabel;
    b.setAttribute('i18n-aria-label', targetLabel);
    b.setAttribute('i18n-title', targetLabel);
  }
  SD.setLang = function(l, quiet, fromStorage){
    LANG = (l === 'ar') ? 'ar' : 'en';
    var h = document.documentElement;
    h.setAttribute('lang', LANG === 'ar' ? 'ar' : 'en');
    h.setAttribute('dir', LANG === 'ar' ? 'rtl' : 'ltr');
    var p = SD.prefs ? SD.prefs.get() : null;
    if(p && !fromStorage){ p.lang = LANG; SD.prefs.set(p); }
    pass();
    watchPage();
    /* Modules re-render their own headings a moment after the switch; run the
       pass again so a heading written in the old language never sticks. */
    setTimeout(pass, 120); setTimeout(pass, 400); setTimeout(pass, 1000);
    updateLangButton();
    if(SD.onLangChange) SD.onLangChange();
    if(!quiet && SD.toast) SD.toast(LANG === 'ar' ? 'اللغة اتغيرت للعربي' : 'Language switched to English');
  };

  function storedPrefs(){
    try {
      var raw = (SD.studyStore && SD.studyStore.raw) ? SD.studyStore.raw(store) : null;
      return raw ? JSON.parse(raw) : null;
    } catch(e){ return null; }
  }

  SD.initI18n = function(){
    var p = SD.prefs ? SD.prefs.get() : null;
    if(p && p.lang === 'ar'){ LANG = 'ar'; }
    else if(!storedPrefs()){
      /* nothing chosen yet: follow the phone, so an Arabic device never lands on English */
      var dev = '';
      try { dev = (navigator.languages && navigator.languages[0]) || navigator.language || ''; } catch(e){}
      if(/^ar\b/i.test(dev)) LANG = 'ar';
    }
    var h = document.documentElement;
    h.setAttribute('lang', LANG === 'ar' ? 'ar' : 'en');
    h.setAttribute('dir', LANG === 'ar' ? 'rtl' : 'ltr');
    pass();
    updateLangButton();
    watchPage();
    document.addEventListener('studydesk-page', function(){ watchPage(); });
  };
})();

/* ---- i18n-dict.js ---- */
/* ================= i18n dictionary ================= */
(function(){
  var D = window.SD.i18n.dict;
  var map = {
    'Study workspace':'مساحة مذاكرة','Daily focus goal':'هدف التركيز اليومي','Welcome back':'أهلاً بيك',
    'Good morning':'صباح الخير','Good afternoon':'مساء الخير','Good evening':'مساء الخير',
    'Your study overview':'نظرة عامة على مذاكرتك','Plan your day, stay focused, and make every session count.':'خطّط يومك، وخلّيك مركّز، وخلّي كل حصة تفرق.',
    'Overview':'نظرة عامة','Calendar':'الكالندر','Progress':'التقدم','Focus timer':'مؤقت التركيز','Flashcards':'كروت المراجعة','Exams':'الامتحانات','Notes':'النوتس','Curriculum':'المنهج','AI tutor':'المساعد الذكي',
    'New task':'مهمة جديدة','Total tasks':'كل المهام','Completed':'خلصت','Focus minutes':'دقايق التركيز','Study streak':'أيام متواصلة','days':'يوم','Nothing finished yet':'لسه مخلصتش حاجة','No focus logged today':'مسجلتش تركيز النهاردة','No streak yet':'لسه مفيش أيام متواصلة','No tasks yet':'لسه مفيش مهام','Nothing logged yet':'لسه مسجلتش حاجة',
    "Today's sessions":"حصص النهاردة",'From your timetable':'من جدولك','Your tasks':'مهامك','Quick add':'إضافة سريعة','Drop a task in and keep going':'اكتب مهمة وكمّل',
    'What do you need to get done?':'محتاج تخلص إيه؟','Subject':'المادة','Medium':'متوسطة','High':'عالية','Low':'منخفضة','Add task':'أضف مهمة','Weekly focus':'تركيز الأسبوع','Minutes studied each day':'الدقايق اللي ذاكرتها كل يوم','7 days':'٧ أيام','No focus sessions yet':'لسه مفيش حصص تركيز','Run the focus timer and the minutes you log land here.':'شغّل مؤقت التركيز والدقايق هتتسجل هنا.',
    'Upcoming exams':'الامتحانات الجاية','No exam dates yet':'لسه مفيش مواعيد امتحانات','Your assessments for this term are not in the timetable file.':'ضيف امتحاناتك من صفحة الامتحانات وهتظهر هنا.','Exams':'الامتحانات',
    'Daily focus goal':'هدف التركيز اليومي','Nothing logged yet today':'لسه مسجلتش حاجة النهاردة','Start a focus session and this ring fills as the minutes add up.':'ابدأ حصة تركيز والحلقة دي هتتعبأ مع الدقايق.',
    'Progress is built one focused session at a time.':'التقدم بيتبني حصة ورا حصة.','A little reminder':'افتكاسة صغيرة',
    'Plan':'خطّط','Your timetable, your deadlines, and the month ahead.':'جدولك، ومواعيدك، والشهر الجاي.','＋ Import schedule':'＋ استيراد الجدول','Import schedule':'استيراد الجدول','Previous month':'الشهر اللي فات','Next month':'الشهر الجاي','December 2026':'ديسمبر 2026','Lesson':'حصة','Today':'النهاردة',
    'Insights':'أرقامك','See the effort you are putting into your goals.':'شوف مجهودك في أهدافك.','This month':'الشهر ده','Total focus':'إجمالي التركيز','Tasks done':'مهام خلصت','Best streak':'أطول سلسلة','Avg / day':'متوسط اليوم','Goal: 240 min':'الهدف: ٢٤٠ دقيقة','Focus by subject':'التركيز لكل مادة','Minutes':'دقايق','Last 30 days':'آخر ٣٠ يوم','Daily':'يومي','Nothing logged yet':'لسه مسجلتش حاجة','Focus minutes are recorded per subject once you start the timer.':'دقايق التركيز بتتسجل لكل مادة أول ما تشغّل المؤقت.','No history yet':'لسه مفيش سجل','This chart fills in as you log focus sessions.':'الرسم ده بيتعبي مع كل حصة تركيز.',
    'Deep work':'تركيز عميق','Focus timer':'مؤقت التركيز','One thing at a time. You have got this.':'حاجة واحدة في المرة. انت قدها.','Pomodoro':'بومودورو','Focus session':'حصة تركيز','Start session':'ابدأ الحصة','Reset':'تصفير','Sessions':'حصص','Daily goal':'الهدف اليومي','Sessions completed':'حصص كاملة','Longest session':'أطول حصة','What to work on':'تذاكر إيه','Tomorrow':'بكرة',
    'Remember more with quick review sessions.':'افتكر أكتر بمراجعات سريعة.','Your deck':'الكروت بتاعتك','Empty':'فاضي','No flashcards yet':'لسه مفيش كروت','Cards you write will be reviewed here, one at a time.':'الكروت اللي تكتبها هتتراجع هنا، واحدة واحدة.',
    'Keep important dates in sight.':'خلّي المواعيد المهمة قدام عينك.','Upcoming':'الجاي','Your timetable file holds lessons only, so no assessment dates were imported.':'ضيف امتحاناتك وهتظهر هنا بترتيب.',
    'Keep your important ideas in one place.':'خلّي أفكارك المهمة في مكان واحد.','Your notes':'نوتسك','No notes yet':'لسه مفيش نوتس','Notes you write will collect here, newest first.':'النوتس اللي تكتبها هتتجمع هنا، الأحدث الأول.',
    'Your subjects, with the lessons each one has in your timetable.':'موادك، والدروس اللي في كل مادة.','Subjects':'المواد','No subjects yet':'لسه مفيش مواد','Import a timetable and your subjects appear here.':'استورد جدولك وموادك هتظهر هنا.',
    'Ask about a lesson, get a summary, or plan your study day.':'اسأل عن درس، أو اطلب تلخيص، أو خطة ليومك.','Gemini':'Gemini','Ask anything':'اسأل أي حاجة','Answers come from the StudyDesk backend':'الإجابات جاية من سيرفر StudyDesk','Clear':'مسح','Explain a lesson':'اشرح درس','Quiz me':'اعمل لي كويز','Plan my study day':'خطّط يومي','Summarise a unit':'لخّص وحدة','Send':'ابعت',
    'Your message and the study data in this browser are sent to Gemini when you press Send. Nothing is saved on the server.':'رسالتك وبيانات المذاكرة اللي في المتصفح بتتبعت لـ Gemini لما تضغط ابعت. مفيش حاجة بتتخزن على السيرفر.',
    'Import schedule':'استيراد الجدول','Drop your timetable in once and the calendar fills itself. Choose a CSV or JSON file, or paste the rows below.':'ارمي جدولك هنا مرة واحدة والكالندر هيتعبأ لوحده. اختار ملف PDF أو CSV أو JSON، أو الصق السطور تحت.',
    'Private lessons':'دروس خصوصية','Private lesson':'درس خصوصي','Private':'خصوصي','private lesson':'درس خصوصي','private lessons':'دروس خصوصية','private':'خصوصي',
    '＋ Add private lesson':'＋ ضيف درس خصوصي','Add a private lesson':'ضيف درس خصوصي','Edit the private lesson':'عدّل الدرس الخصوصي',
    'Show subject choices':'اعرض المواد','Subjects':'المواد','Your subjects':'المواد بتاعتك','No subject to pick yet. Type the subject name.':'مفيش مواد تختار منها لسه. اكتب اسم المادة.',
    'A lesson you take outside school. It sits on its own list, so importing your timetable never touches it.':'درس بتاخده بره المدرسة. ليه لستة لوحده، فاستيراد الجدول مش بيلمسه.',
    'The lessons you take outside school':'الدروس اللي بتاخدها بره المدرسة','From your private lessons':'من دروسك الخصوصية',
    'No private lessons yet':'لسه مفيش دروس خصوصية','Add your private lessons and they show up in your day and your calendar.':'ضيف دروسك الخصوصية وهتظهر في يومك وفي الكالندر.',
    'Every week':'كل أسبوع','One time':'مرة واحدة','Repeat':'التكرار','Day':'اليوم','Start time':'وقت البداية','Length (minutes)':'المدة (دقايق)','min':'دقيقة',
    'Pick a subject.':'اختار المادة.','Pick a start time.':'اختار وقت البداية.','Pick a date.':'اختار التاريخ.','Give the lesson a length in minutes.':'اكتب مدة الدرس بالدقايق.',
    'Delete this private lesson?':'تمسح الدرس الخصوصي ده؟','It comes off your calendar and stops its reminder.':'هيتشال من الكالندر وتذكيره هيقف.',
    'Private lesson added':'الدرس الخصوصي اتضاف','Saved':'اتسجل','Deleted':'اتمسح',
    'One lesson per row:':'حصة في كل سطر:','Choose file':'اختار ملف','No file chosen':'مفيش ملف مختار','Cancel':'إلغاء','Import':'استيراد','Add to the lessons already in the calendar':'ضيف على الحصص اللي في الكالندر',
    'Choose a file or paste rows to see a preview.':'اختار ملف أو الصق سطور عشان تشوف المعاينة.','Nothing to import yet. Fix the rows above and the preview will appear.':'لسه مفيش حاجة تتحوّل. صلّح السطور فوق والمعاينة هتظهر.',
    '1 row could not be read':'سطر واحد مقدرناش نقراه','rows could not be read':'سطور مقدرناش نقراها','more.':'كمان.',
    'No lessons on this day.':'مفيش حصص في اليوم ده.','No lessons on your timetable.':'مفيش حصص في جدولك.','No sessions scheduled for today.':'مفيش حصص النهاردة.','Import your timetable once and today fills itself.':'استورد جدولك مرة واحدة والنهاردة هيتعبأ لوحده.','No timetable yet':'لسه مفيش جدول',
    'Task added':'المهمة اتضافت','Conversation cleared':'المحادثة اتمسحت','StudyDesk AI':'StudyDesk AI','Assistant':'المساعد',
    'Hi! I\'m StudyDesk AI. Ask me to explain a lesson, make a practice quiz, or plan your study day.':'أهلاً! أنا StudyDesk AI. اطلب مني أشرح درس، أو أعمل كويز، أو أخطّط يومك.',
    'Answers grounded in your curriculum books':'الإجابات من كتب المنهج','General answers · the curriculum index is not set up yet':'إجابات عامة · فهرس المنهج لسه مش متظبط',
    'Completed':'خلصت','Complete':'خلّصها','Pages':'الصفحات','Message':'رسالة','Close':'قفل','Delete':'امسح','Save':'احفظ',
    'Smaller text':'خط أصغر','Larger text':'خط أكبر','Theme':'الثيم','Backup and restore':'نسخة احتياطية','Switch language':'تغيير اللغة',
    'This browser blocked local storage, so tasks last only until you close the page.':'المتصفح مانع التخزين المحلي، فالمهام هتضيع لما تقفل الصفحة.','This browser blocked local storage, so the import lasts only until you close the page.':'المتصفح مانع التخزين المحلي، فالجدول هيتضيع لما تقفل الصفحة.',
    'Something went wrong: ':'حصلت مشكلة: ','The assistant returned an empty reply.':'المساعد رجع إجابة فاضية.','please try again.':'جرّب تاني.',
    'That file could not be read. Paste its rows instead.':'الملف ده مقدرناش نقراه. الصق سطوره بدل كده.'
  };
  for(var k in map){ if(Object.prototype.hasOwnProperty.call(map, k)) D[k] = map[k]; }
  var map2 = {
    'Add one below and it shows up here.':'ضيف واحدة تحت وهتظهر هنا.','Active recall':'مراجعة سريعة','Add each exam once and the countdown does the remembering.':'ضيف كل امتحان مرة واحدة والعد التنازلي هيفضل فاكرلك.',
    'Add a card, import a deck, or ask the AI to draft cards from a lesson.':'ضيف كارت، أو استورد مجموعة كروت، أو خلّي الـAI يكتبلك كروت من درس.',
    'Delete this?':'تحذف ده؟',
    'This cannot be undone.':'مش هينفع ترجع فيه.',
    'Keep it':'سيبه',
    'Add a subject, or pull your subjects and lessons from the timetable.':'ضيف مادة، أو اسحب موادك ودروسك من الجدول.',
    'Add your exams and the countdown starts here.':'ضيف امتحاناتك والعد التنازلي هيبدأ من هنا.',
    'Add your exams on the Exams page and they show up here.':'ضيف امتحاناتك من صفحة الامتحانات وهتظهر هنا.',
    'Add exam':'ضيف امتحان','New card':'كارت جديد','New note':'نوتة جديدة','New subject':'مادة جديدة','New':'جديد',
    'Import cards':'استورد كروت','Review':'مراجعة','Draft with AI':'اكتبها بالـAI','All subjects':'كل المواد',
    'Front (the question)':'الوش (السؤال)','Back (the answer)':'الضهر (الإجابة)','Save card':'احفظ الكارت',
    'Save exam':'احفظ الامتحان','Save note':'احفظ النوتة','Past exams':'امتحانات فاتت','Pull from timetable':'اسحب من الجدول',
    'Library':'مكتبتك','My curriculum':'منهجي','Deadlines':'مواعيد','Question':'سؤال','Answer':'إجابة',
    'Nothing here yet':'لسه مفيش حاجة هنا','Newest first':'الأحدث الأول','No notes match your search':'مفيش نوتس مطابقة',
    'No cards for this subject':'مفيش كروت في المادة دي','Untitled note':'نوتة بدون عنوان','Unit':'وحدة','Unit 1':'الوحدة 1',
    'Unit {n}':'الوحدة {n}','From my timetable':'من جدولي','Add lesson':'ضيف درس','Lesson name':'اسم الدرس','Unit name':'اسم الوحدة',
    'Rename':'غيّر الاسم','Delete unit':'امسح الوحدة','Delete this subject and everything in it?':'تمسح المادة وكل اللي فيها؟',
    'No lessons in this unit yet':'لسه مفيش دروس في الوحدة دي','Tap a subject to open it':'اضغط على مادة تفتحها',
    'Write a note and it stays in this browser.':'اكتب نوتة وهتفضل محفوظة في المتصفح ده.',
    'Write it down once, find it when the exam comes.':'اكتبها مرة، وهتلاقيها وقت الامتحان.',
    'Your subjects, units and lessons. Build it by hand or pull it from your timetable.':'موادك ووحداتك ودروسك. ابنها بإيدك أو اسحبها من جدولك.',
    'Write cards yourself, import a deck, or let the AI draft them from a lesson.':'اكتب الكروت بنفسك، أو استورد مجموعة، أو خلّي الـAI يكتبها من درس.',
    'PDF, CSV or JSON':'PDF أو CSV أو JSON','Drop your timetable in once and the calendar fills itself. Choose a PDF, CSV or JSON file, or paste the rows below.':'ارمي جدولك هنا مرة واحدة والكالندر هيتعبأ لوحده. اختار ملف PDF أو CSV أو JSON، أو الصق السطور تحت.','Drop your timetable PDF and StudyDesk reads the lessons out of it. You see every row before anything is imported.':'ارمي ملف الجدول PDF وStudyDesk هيقرأ الحصص منه. هتشوف كل سطر قبل ما يتستورد.',
    'If the PDF gives only a start time, use':'لو الـPDF فيه وقت البداية بس، استخدم','minutes per lesson':'دقيقة لكل حصة',
    'Date':'التاريخ','or':'أو','· start':'· البداية','· end':'· النهاية','· weight':'· الأهمية','heavy':'تقيل','medium':'متوسط','light':'خفيف',
    'min':'دقيقة','of 240':'من 240','Nothing logged yet':'لسه مسجلتش حاجة','No focus logged yet':'مسجلتش تركيز لسه',
    '＋ New task':'＋ مهمة جديدة','＋ Add task':'＋ ضيف مهمة','＋ Import schedule':'＋ استيراد الجدول','✦ Draft with AI':'✦ اكتبها بالـAI',
    'cards':'كروت','card':'كارت','notes':'نوتس','note':'نوتة','subjects':'مواد','subject':'مادة','lessons':'دروس','lesson':'حصة',
    'exams':'امتحانات','exam':'امتحان','due':'مستحق','today':'النهاردة','day':'يوم','days':'يوم','ago':'فاته','Exam':'امتحان',
    'Edit':'تعديل','Show answer':'اعرض الإجابة','Again':'تاني','Good':'حلو','Easy':'سهل','Done':'خلصت','Question':'سؤال','Answer':'إجابة',
    'Asking the AI for cards…':'بسأل الـAI عن الكروت…','Which lesson should the cards be about? Type the number, or write a topic.':'الكروت تكون عن أي درس؟ اكتب الرقم، أو اكتب الموضوع.',
    'The AI did not return cards.':'الـAI مرجعش كروت.','Added {n} cards from the AI':'اتضافت {n} كارت من الـAI','The AI request failed.':'طلب الـAI فشل.',
    'The AI reply was not valid JSON.':'رد الـAI مش JSON صحيح.','That file is not a card list.':'الملف ده مش قائمة كروت.','Imported {n} cards':'اتستوردت {n} كارت','{n} skipped':'{n} اتخطى',
    'Card saved':'الكارت اتحفظ','Card deleted':'الكارت اتمسح','Exam saved':'الامتحان اتحفظ','Exam deleted':'الامتحان اتمسح',
    'Exam added':'الامتحان اتضاف','Next exam':'الامتحان الجاي','Room':'قاعة','No time':'مفيش وقت','AM':'ص','PM':'م',
    'day left':'يوم فاضل','days left':'يوم فاضل','hour left':'ساعة فاضلة','hours left':'ساعة فاضلة','starting now':'بيبدأ دلوقتي',
    'No exams yet':'لسه مفيش امتحانات','Add your exam dates and the countdown keeps them in order.':'ضيف مواعيد امتحاناتك والعد التنازلي هيرتبهم.',
    'Saved. Add the next exam, or press Done.':'اتحفظ. ضيف الامتحان اللي بعده، أو اضغط خلصت.',
    'Delete this exam?':'تمسح الامتحان ده؟','It comes off your list and the countdown moves on to the next one.':'هيشيله من لستتك والعد التنازلي هينتقل للي بعده.',
    'Note saved':'النوتة اتحفظت','Note deleted':'النوتة اتمسحت','Subject saved':'المادة اتحفظت','Subject deleted':'المادة اتمسحت',
    'No cards to review yet':'مفيش كروت للمراجعة','You reviewed {n} cards.':'راجعت {n} كارت.','{n} cards · {d} due for review':'{n} كارت · {d} مستحق للمراجعة',
    '1 exam coming up':'امتحان جاي','{n} exams coming up':'{n} امتحانات جاية','Pulled {n} lessons into your curriculum':'اتسحبت {n} حصة لمنهجك',
    'Import your timetable first.':'استورد جدولك الأول.','Reading the PDF':'بقرأ الـPDF','Reading page {n} of {t}':'بقرأ صفحة {n} من {t}',
    'Found {n} lessons in the PDF. Check the preview, then import.':'لقيت {n} حصة في الـPDF. راجع المعاينة وبعدين استورد.',
    'No lessons were recognised automatically. The text of the PDF is in the box below so you can fix the rows.':'مقدرتش أقرأ الحصص لوحدي. نص الـPDF في الصندوق تحت عشان تصلّح السطور.',
    'This PDF could not be opened. Try a CSV file instead.':'الـPDF ده مقدرش يفتح. جرّب ملف CSV بدل منه.',
    'The PDF reader could not load. Check your connection, or import a CSV file instead.':'قارئ الـPDF مفتحش. اتأكد من النت، أو استورد CSV بدل منه.',
    'Backup and restore':'نسخة احتياطية واسترجاع','Download this workspace to a file, or restore an earlier backup. Restoring while signed in syncs the restored study stores.':'نزّل نسخة من مساحة مذاكرتك أو استرجع نسخة قديمة. لو مسجّل دخول، البيانات المسترجعة هتتزامن.',
    'Download backup':'نزّل النسخة','Restore from a backup':'رجّع من نسخة','Backup downloaded':'النسخة اتنزلت','Backup restored. Reloading…':'النسخة رجعت. بيعيد التحميل…',
    'That file is not a StudyDesk backup.':'الملف ده مش نسخة StudyDesk.','Files stay on your device.':'الملفات بتفضل على جهازك.','Light theme':'ثيم فاتح','Dark theme':'ثيم غامق',
    'Thinking':'بفكر','Stop':'وقف','almost there':'قربت أخلص','Answered in {s}s':'ردّ في {s} ثانية','Stopped. Ask again whenever you like.':'وقفت. اسأل تاني وقت ما تحب.',
    'Try again':'جرّب تاني','The AI helper is not available.':'مساعد الـAI مش متاح.','The assistant returned an empty reply.':'المساعد رجع إجابة فاضية.',
    'Something went wrong: ':'حصلت مشكلة: ','please try again.':'جرّب تاني.','The assistant returned an empty reply.':'المساعد رجع إجابة فاضية.'
  };
  for(var k2 in map2){ if(Object.prototype.hasOwnProperty.call(map2, k2)) D[k2] = map2[k2]; }

})();

/* ---- i18n-catalogue.js ---- */
/* ================= catalogue dictionary ================= */
(function(){
  var D = window.SD.i18n.dict;
  var R = window.SD.i18n.rules;
  var add = {
    'Egypt curriculum library':'مكتبة مناهج مصر',
    'Every grade from Primary 4 to Secondary 2, with the official ministry book for each subject.':'كل الصفوف من رابعة ابتدائي لتانية ثانوي، ومع كل مادة كتابها الرسمي من الوزارة.',
    'Term 1':'الترم الأول',
    'Term 2':'الترم التاني',
    'Filter subjects':'دوّر على مادة',
    'Open book':'افتح الكتاب',
    'Not on the server yet':'مش منشور على سيرفر الوزارة',
    'Add these subjects to my curriculum':'ضيف المواد دي لمنهجي',
    'Added {n} subjects to your curriculum':'اتضافت {n} مادة لمنهجك',
    'These subjects are already in your curriculum':'المواد دي موجودة في منهجك خلاص',
    'Official library':'المكتبة الرسمية',
    'No subject matches that.':'مفيش مادة بالاسم ده.',
    'books':'كتاب'
  };
  for(var k in add){ if(Object.prototype.hasOwnProperty.call(add, k)) D[k] = add[k]; }
  R.push([/^(\d+) \/ (\d+) books$/, '$1 / $2 كتاب']);
})();

/* ---- i18n-rules.js ---- */
/* ================= i18n pattern rules ================= */
(function(){
  var R = window.SD.i18n.rules;
  function add(re, ar){ R.push([re, ar]); }
  add(/^(\d+) lessons? · (\d+) min$/, '$1 حصة · $2 دقيقة');
  add(/^(\d+) items?$/, '$1 عنصر');
  add(/^(\d+) lessons?$/, '$1 حصة');
  add(/^(\d+) subjects?$/, '$1 مادة');
  add(/^(\d+) cards?$/, '$1 كارت');
  add(/^(\d+) exams?$/, '$1 امتحان');
  add(/^(\d+) notes?$/, '$1 ملاحظة');
  add(/^(\d+) due$/, '$1 مستحق');
  add(/^(\d+) still open$/, '$1 لسه مفتوحة');
  add(/^(\d+) finished$/, '$1 خلصت');
  add(/^(\d+) open · (\d+) finished$/, '$1 مفتوحة · $2 خلصت');
  add(/^(\d+) min left$/, 'باقي $1 دقيقة');
  add(/^(\d+) of (\d+)$/, '$1 من $2');
  add(/^From your timetable · (\d+) lessons in total$/, 'من جدولك · $1 حصة إجمالي');
  add(/^(\d+) lessons across (\d+) days · (\d+) min in total$/, '$1 حصة على $2 يوم · $3 دقيقة إجمالي');
  add(/^(\d+) lessons across (\d+) day · (\d+) min in total$/, '$1 حصة على يوم واحد · $3 دقيقة إجمالي');
  add(/^(\d+) rows could not be read$/, '$1 سطور مقدرناش نقراها');
  add(/^…and (\d+) more\.$/, '…و$1 كمان.');
  add(/^\+(\d+) more lessons?$/, '+$1 حصة كمان');
  add(/^\+(\d+) more$/, '+$1 كمان');
  add(/^· adds to the (\d+) already in the calendar$/, '· هيضاف على $1 حصة موجودة في الكالندر');
  add(/^· replaces the (\d+) already in the calendar$/, '· هيستبدل $1 حصة موجودة في الكالندر');
  add(/^Add (\d+) lessons?$/, 'ضيف $1 حصة');
  add(/^Replace with (\d+) lessons?$/, 'استبدل بـ$1 حصة');
  add(/^Added (\d+) lessons? to the calendar$/, 'اتضافت $1 حصة للكالندر');
  add(/^Imported (\d+) lessons? · replaced the previous timetable$/, 'اتستوردت $1 حصة · الجدول القديم اتبدل');
  add(/^(\d+\.\d) h scheduled$/, '$1 ساعة مجدولة');
  add(/^(\d+):(\d+) (AM|PM)$/, function(m, h, mi, ap){ return h + ':' + mi + ' ' + (ap === 'AM' ? 'ص' : 'م'); });
  add(/^Line (\d+): /, 'سطر $1: ');
  add(/^Item (\d+): /, 'عنصر $1: ');
  add(/^In (\d+) days$/, 'بعد $1 يوم');
  add(/^In (\d+) day$/, 'بعد يوم');
  add(/^(\d+) days ago$/, 'من $1 يوم');
  add(/^Today · (.+)$/, 'النهاردة · $1');
  add(/^Tomorrow · (.+)$/, 'بكرة · $1');
  add(/(\d{1,2}:\d{2})\s*(AM|PM)/, function(m, h, ap){ return h + ' ' + (ap === 'AM' ? '\u0635' : '\u0645'); });
  add(/^(\d+) subjects? \u00b7 (\d+) lessons?$/, '$1 \u0645\u0627\u062f\u0629 \u00b7 $2 \u062d\u0635\u0629');
  add(/^\uff0b\s*(.+)$/, '\uff0b $1');
  add(/^\u2726\s*(.+)$/, '\u2726 $1');
})();

/* ---- i18n-timetable.js ---- */
(function(){
  var D = window.SD.i18n.dict;
  var R = window.SD.i18n.rules;
  var add = {
    'Export PDF':'تصدير PDF',
    'One lesson per row: date, start, end, subject, lesson, weight. A date like 2026-12-14, a start time like 15:30, an end time like 16:10 and a weight of heavy, medium or light. A header row is optional, and a duration in minutes works instead of an end time.':'حصة في كل سطر: التاريخ، البداية، النهاية، المادة، الدرس، الأهمية. التاريخ زي 2026-12-14، والبداية زي 15:30، والنهاية زي 16:10، والأهمية تقيل أو متوسط أو خفيف. سطر العناوين اختياري، والمدة بالدقايق تنفع بدل وقت النهاية.',
    'Export the timetable as a PDF':'صدّر الجدول كـ PDF',
    'There is no timetable to export yet. Import one first.':'مفيش جدول تصدّره لسه. استورد جدولك الأول.',
    'Drop a file here, or tap to choose one':'ارمي الملف هنا، أو دوس تختار ملف',
    'Found {n} lessons in the PDF. Check the preview, then import.':'لقيت {n} حصة في الـPDF. راجع المعاينة وبعدين استورد.',
    '{n} other lines were not lessons and were left out.':'و{n} سطر تاني مكانوش حصص واتخطّوا.',
    'No lessons were found in this PDF':'مفيش حصص في الـPDF ده',
    'StudyDesk could not find day headings or lesson times in it. If the timetable is a scan or a photo, paste the rows below instead.':'StudyDesk مش لاقي فيه عناوين أيام ولا أوقات حصص. لو الجدول صورة أو سكانر، الصق السطور تحت بدل كده.',
    'No lessons were recognised automatically.':'مفيش حصص اتقريت لوحدها.',
    'Study timetable':'جدول المذاكرة',
    'From {a} to {b}':'من {a} لـ {b}',
    '{n} lessons':'{n} حصة',
    '{d} days':'{d} يوم',
    '{m} min':'{m} دقيقة',
    'Heavy':'تقيل',
    'Medium':'متوسط',
    'Light':'خفيف',
    'Made with StudyDesk':'اتعمل بـ StudyDesk'
  };
  for(var k in add){ if(Object.prototype.hasOwnProperty.call(add, k)) D[k] = add[k]; }
  R.push([/^(\d+) min$/, '$1 دقيقة']);
  R.push([/^(\d+) days$/, '$1 يوم']);
  R.push([/^(\d+) lessons? across (\d+) days? · (\d+) min in total · replaces the (\d+) already in the calendar$/,
    '$1 حصة على $2 يوم · $3 دقيقة إجمالي · هيستبدل $4 حصة موجودة في الكالندر']);
  R.push([/^(\d+) lessons? across (\d+) days? · (\d+) min in total · adds to the (\d+) already in the calendar$/,
    '$1 حصة على $2 يوم · $3 دقيقة إجمالي · هتضاف على $4 حصة موجودة في الكالندر']);
})();

/* ---- features-core.js ---- */
/* ================= shared helpers, prefs, backup ================= */
(function(){
  var SD = window.SD;
  SD.el = function(tag, cls, text){
    var n = document.createElement(tag);
    if(cls) n.className = cls;
    if(text !== undefined && text !== null) n.textContent = text;
    return n;
  };
  SD.$ = function(id){ return document.getElementById(id); };
  SD.uid = function(){ return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  SD.iso = function(d){ var p = function(n){ return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  SD.toast = function(msg){
    var t = SD.$('toast');
    if(!t) return;
    t.textContent = msg;
    t.classList.add('show');
    if(t._tm) clearTimeout(t._tm);
    t._tm = setTimeout(function(){ t.classList.remove('show'); }, 4200);
  };
  SD.read = function(key, fallback){
    try { var raw = SD.studyStore.raw(key); if(!raw) return fallback; var v = JSON.parse(raw); return v === null ? fallback : v; }
    catch(e){ return fallback; }
  };
  SD.write = function(key, value){
    try { SD.studyStore.write(key, JSON.stringify(value)); return true; }
    catch(e){ SD.toast(SD.lang && SD.lang() === 'ar' ? 'التخزين في المتصفح اتملى أو متقفل.' : 'This browser blocked local storage.'); return false; }
  };
  SD.T = function(en){ return (SD.lang && SD.lang() === 'ar') ? SD.tr(en) : en; };
  SD.esc = function(s){ return String(s === undefined || s === null ? '' : s); };

  /* ---- preferences: language, theme, text size ---- */
  function curriculumVariants(){
    var c = SD.read('studydesk.curriculum.v1', {subjects:[]});
    var subjects = c && Array.isArray(c.subjects) ? c.subjects : [];
    var found = { en:false, fr:false };
    subjects.forEach(function(s){
      var name = String((s && (s.name || s.subject)) || '').toLowerCase();
      var core = /math|mathematics|science|sciences|integrated|programming|artificial intelligence|physics|chemistry|رياضيات|الرياضيات|علوم|العلوم|برمجة|البرمجة|فيزياء|كيمياء/.test(name);
      if(!core) return;
      if(/in english|english|انجليزي|إنجليزي|الانجليزية|الإنجليزية/.test(name)) found.en = true;
      if(/in french|french|français|فرنسي|الفرنسية/.test(name)) found.fr = true;
    });
    return found;
  }
  var PKEY = 'studydesk.prefs.v1';
  var prefs = { lang: 'en', theme: 'dark', fs: 2 };
  SD.prefs = {
    get: function(){ return prefs; },
    set: function(p){ prefs = p; SD.write(PKEY, prefs); },
    inferTrack: function(){ var v=curriculumVariants(); return (v.en||v.fr) ? 'languages' : 'arabic'; },
    inferMedium: function(){ var v=curriculumVariants(); return v.en ? 'en' : (v.fr ? 'fr' : null); }
  };

  var FS = [0.9, 0.95, 1, 1.08, 1.16];
  var THEMES = [['dark', 'Dark gold'], ['nocturne', 'Nocturne'], ['paper', 'Paper'], ['signal', 'Signal'],
                ['aurora', 'Aurora'], ['sand', 'Sand'], ['forest', 'Forest'], ['bloom', 'Bloom']];
  function themeName(t){
    for(var i = 0; i < THEMES.length; i++) if(THEMES[i][0] === t) return THEMES[i][1];
    return 'Dark gold';
  }
  function applyPrefs(){
    var th = prefs.theme || 'dark';
    if(th === 'light') th = 'dark';
    document.body.setAttribute('data-theme', th);
    document.body.classList.remove('light');
    var z = FS[Math.max(0, Math.min(FS.length - 1, prefs.fs | 0))];
    document.documentElement.style.zoom = z === 1 ? '' : String(z);
    var tb = SD.$('themeBtn');
    if(tb){ tb.textContent = '◐'; tb.title = SD.T('Theme') + ': ' + SD.T(themeName(th)); }
  }
  SD.applyPrefs = applyPrefs;
  SD.themeName = themeName;
  SD.refreshWorkspace = function(changedAccount){
    SD.bridge.reloadWorkspace(changedAccount);
    prefs = SD.read(PKEY, null) || {lang:SD.lang(),theme:'dark',fs:2};
    if(prefs.track !== 'arabic' && prefs.track !== 'languages'){
      prefs.track = SD.prefs.inferTrack();
      var inferredMedium = SD.prefs.inferMedium();
      if(inferredMedium) prefs.medium = inferredMedium;
      else if(prefs.track === 'languages') prefs.medium = 'en';
      SD.write(PKEY, prefs);
    }
    if(prefs.track === 'languages' && prefs.medium !== 'en' && prefs.medium !== 'fr'){
      prefs.medium = SD.prefs.inferMedium() || 'en';
      SD.write(PKEY, prefs);
    }
    applyPrefs();
    SD.setLang(prefs.lang,true,true);
    document.dispatchEvent(new Event('studydesk-workspace'));
  };

  function themeMenu(){
    var m = SD.$('themeMenu');
    if(m) return m;
    m = SD.el('div', 'theme-menu');
    m.id = 'themeMenu';
    m.hidden = true;
    m.setAttribute('role', 'menu');
    THEMES.forEach(function(t){
      var b = SD.el('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('data-theme-key', t[0]);
      var sw = SD.el('span', 'sw ' + t[0]);
      b.appendChild(sw);
      b.appendChild(SD.el('span', 'nm', SD.T(t[1])));
      b.appendChild(SD.el('span', 'tick', '✓'));
      b.addEventListener('click', function(){
        prefs.theme = t[0];
        SD.prefs.set(prefs);
        applyPrefs();
        paintMenu();
        m.hidden = true;
        SD.toast(SD.T('Theme') + ': ' + SD.T(t[1]));
      });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    return m;
  }
  function paintMenu(){
    var m = SD.$('themeMenu');
    if(!m) return;
    Array.prototype.forEach.call(m.querySelectorAll('button'), function(b){
      b.setAttribute('aria-checked', b.getAttribute('data-theme-key') === (prefs.theme || 'dark') ? 'true' : 'false');
    });
  }
  function openThemeMenu(){
    var m = themeMenu();
    paintMenu();
    var btn = SD.$('themeBtn');
    if(btn){
      var r = btn.getBoundingClientRect();
      m.style.position = 'fixed';
      m.style.top = Math.round(r.bottom + 8) + 'px';
      m.style.right = Math.round(window.innerWidth - r.right) + 'px';
      m.style.left = 'auto';
    }
    m.hidden = !m.hidden;
  }

  /* ---- subject suggestions shared by every form ---- */
  SD.subjects = function(){
    var seen = {}, out = [];
    function push(s){ s = String(s || '').trim(); if(s && !seen[s]){ seen[s] = 1; out.push(s); } }
    (SD.lessons ? SD.lessons() : []).forEach(function(l){ push(l.subject); });
    (SD.cards ? SD.cards.list() : []).forEach(function(c){ push(c.subject); });
    (SD.exams ? SD.exams.list() : []).forEach(function(e){ push(e.subject); });
    (SD.notes ? SD.notes.list() : []).forEach(function(n){ push(n.subject); });
    (SD.curriculum ? SD.curriculum.list() : []).forEach(function(s){ push(s.name); });
    return out.sort();
  };
  SD.fillSubjectLists = function(){
    var dl = SD.$('subjectList');
    if(!dl) return;
    dl.innerHTML = '';
    SD.subjects().forEach(function(s){ var o = document.createElement('option'); o.value = s; dl.appendChild(o); });
    ['taskSubject', 'cardFilter'].forEach(function(id){
      var sel = SD.$(id);
      if(!sel || sel.tagName !== 'SELECT') return;
      var keep = sel.value, isFilter = id === 'cardFilter';
      sel.innerHTML = '';
      var head = document.createElement('option');
      head.value = ''; head.textContent = isFilter ? SD.T('All subjects') : SD.T('Subject');
      sel.appendChild(head);
      SD.subjects().forEach(function(s){ var o = document.createElement('option'); o.value = s; o.textContent = s; sel.appendChild(o); });
      sel.value = keep;
    });
  };

  /* ---- backup ---- */
  function allData(){ return SD.studyStore.data(); }
  SD.openBackup = function(){
    var ov = SD.$('sdBackup');
    if(ov){ ov.hidden = false; return; }
    ov = SD.el('div', 'overlay');
    ov.id = 'sdBackup';
    var m = SD.el('div', 'modal');
    var head = SD.el('div', 'modal-head');
    var hw = SD.el('div');
    hw.appendChild(SD.el('h2', '', SD.T('Backup and restore')));
    hw.appendChild(SD.el('p', '', SD.T('Download this workspace to a file, or restore an earlier backup. Restoring while signed in syncs the restored study stores.')));
    head.appendChild(hw);
    var x = SD.el('button', 'x', '✕'); x.type = 'button';
    x.addEventListener('click', function(){ ov.hidden = true; });
    head.appendChild(x);
    m.appendChild(head);

    var dl = SD.el('button', 'btn solid', SD.T('Download backup'));
    dl.type = 'button';
    dl.addEventListener('click', function(){
      var data = { app: 'StudyDesk', version: 2, savedAt: new Date().toISOString(), data: allData() };
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'studydesk-backup-' + SD.iso(new Date()) + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      SD.toast(SD.T('Backup downloaded'));
    });

    var file = document.createElement('input');
    file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    var up = SD.el('button', 'btn quiet', SD.T('Restore from a backup'));
    up.type = 'button';
    up.addEventListener('click', function(){ file.click(); });
    file.addEventListener('change', function(){
      var f = file.files && file.files[0];
      var scope=SD.studyStore.generation();
      if(!f) return;
      var fr = new FileReader();
      fr.onload = function(){
        var obj = null;
        try { obj = JSON.parse(String(fr.result || '')); } catch(e){ SD.toast(SD.T('That file is not a StudyDesk backup.'), 'err'); return; }
        if(!obj || !obj.data){ SD.toast(SD.T('That file is not a StudyDesk backup.'), 'err'); return; }
        var apply = function(){
          if(scope!==SD.studyStore.generation()) return;
          Object.keys(obj.data).forEach(function(k){ if(SD.studyStore.isKey(k)) SD.write(k, obj.data[k]); });
          SD.toast(SD.T('Backup restored. Reloading…'), 'ok');
          setTimeout(function(){ location.reload(); }, 900);
        };
        if(SD.dialog){
          SD.dialog({
            title: SD.T('Restore this backup?'),
            message: SD.T('Stores in this backup will replace those in this workspace. Signed-in changes will sync to your other devices.'),
            confirm: SD.T('Restore'),
            cancel: SD.T('Cancel'),
            icon: '↥'
          }).then(function(ok){ if(ok) apply(); });
        } else { apply(); }
      };
      fr.readAsText(f);
    });

    var row = SD.el('div', 'modal-foot');
    var left = SD.el('div', 'left', SD.T('Files stay on your device.'));
    row.appendChild(left);
    var right = SD.el('div', 'right');
    right.appendChild(up); right.appendChild(dl);
    row.appendChild(right); /* the two buttons live in this row: without this line
      the row rendered with the note only and the panel looked stuck on a skeleton */
    m.appendChild(row);
    m.appendChild(file);
    ov.appendChild(m);
    ov.addEventListener('click', function(e){ if(e.target === ov) ov.hidden = true; });
    document.body.appendChild(ov);
  };

  SD.initShell = function(){
    prefs = SD.read(PKEY, prefs) || prefs;
    if(prefs.track !== 'arabic' && prefs.track !== 'languages'){
      prefs.track = SD.prefs.inferTrack();
      var inferredMedium = SD.prefs.inferMedium();
      if(inferredMedium) prefs.medium = inferredMedium;
      else if(prefs.track === 'languages') prefs.medium = 'en';
      SD.prefs.set(prefs);
    }
    if(prefs.track === 'languages' && prefs.medium !== 'en' && prefs.medium !== 'fr'){
      prefs.medium = SD.prefs.inferMedium() || 'en';
      SD.prefs.set(prefs);
    }
    applyPrefs();

    var lb = SD.$('langBtn');
    if(lb) lb.addEventListener('click', function(){ SD.setLang(SD.lang() === 'ar' ? 'en' : 'ar'); });
    var tb = SD.$('themeBtn');
    if(tb) tb.addEventListener('click', function(e){ e.stopPropagation(); openThemeMenu(); });
    document.addEventListener('click', function(e){
      var m = SD.$('themeMenu');
      if(!m || m.hidden) return;
      if(m.contains(e.target) || e.target === tb) return;
      m.hidden = true;
    });
    document.addEventListener('keydown', function(e){
      var m = SD.$('themeMenu');
      if(m && !m.hidden && e.key === 'Escape') m.hidden = true;
    });
    var fu = SD.$('fsUp'), fd = SD.$('fsDown');
    if(fu) fu.addEventListener('click', function(){ prefs.fs = Math.min(FS.length - 1, (prefs.fs | 0) + 1); SD.prefs.set(prefs); applyPrefs(); });
    if(fd) fd.addEventListener('click', function(){ prefs.fs = Math.max(0, (prefs.fs | 0) - 1); SD.prefs.set(prefs); applyPrefs(); });
    var bk = SD.$('backupBtn');
    if(bk) bk.addEventListener('click', function(){ SD.openBackup(); });

    var dl = document.createElement('datalist');
    dl.id = 'subjectList';
    document.body.appendChild(dl);
  };
})();

/* ---- features-cards.js ---- */
/* ================= flashcards ================= */
(function(){
  var SD = window.SD;
  var KEY = 'studydesk.cards.v1';
  var cards = [];
  var editing = null;
  var review = { queue: [], i: 0, flipped: false };

  function load(){ cards = SD.read(KEY, []); if(!Array.isArray(cards)) cards = []; }
  function save(){ SD.write(KEY, cards); }
  function today(){ return SD.iso(new Date()); }
  function dueCount(){ var t = today(); return cards.filter(function(c){ return !c.due || c.due <= t; }).length; }

  function render(){
    var grid = SD.$('cardGrid');
    if(!grid) return;
    load();
    var filter = SD.$('cardFilter') ? SD.$('cardFilter').value : '';
    var list = cards.filter(function(c){ return !filter || c.subject === filter; });
    grid.innerHTML = '';
    if(SD.$('cardPill')) SD.$('cardPill').textContent = cards.length + ' ' + SD.T(cards.length === 1 ? 'card' : 'cards');
    if(SD.$('cardDue')) SD.$('cardDue').textContent = dueCount() + ' ' + SD.T('due');
    if(SD.$('cardSub')) SD.$('cardSub').textContent = cards.length
      ? SD.T('{n} cards · {d} due for review').replace('{n}', cards.length).replace('{d}', dueCount())
      : SD.T('Nothing here yet');

    if(!list.length){
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T(cards.length ? 'No cards for this subject' : 'No flashcards yet')));
      e.appendChild(document.createTextNode(SD.T('Add a card, import a deck, or ask the AI to draft cards from a lesson.')));
      grid.appendChild(e);
      return;
    }
    list.forEach(function(c){
      var d = SD.el('div', 'fcard');
      d.appendChild(SD.el('div', 'q', c.front));
      if(c.back) d.appendChild(SD.el('div', 'a', c.back));
      var foot = SD.el('div', 'foot');
      if(c.subject) foot.appendChild(SD.el('span', 'tag', c.subject));
      foot.appendChild(SD.el('span', 'spacer'));
      var ed = SD.el('button', 'iconbtn', '✎'); ed.type = 'button'; ed.title = SD.T('Edit');
      ed.addEventListener('click', function(){ openEditor(c); });
      var del = SD.el('button', 'iconbtn danger', '✕'); del.type = 'button'; del.title = SD.T('Delete');
      del.addEventListener('click', function(){ cards = cards.filter(function(x){ return x.id !== c.id; }); save(); render(); SD.toast(SD.T('Card deleted')); });
      foot.appendChild(ed); foot.appendChild(del);
      d.appendChild(foot);
      grid.appendChild(d);
    });
  }

  function openEditor(c){
    editing = c || null;
    var box = SD.$('cardEditor');
    if(!box) return;
    box.hidden = false;
    SD.$('cardFront').value = c ? c.front : '';
    SD.$('cardBack').value = c ? c.back : '';
    SD.$('cardSubject').value = c ? (c.subject || '') : '';
    SD.$('cardDelete').hidden = !c;
    SD.$('cardFront').focus();
  }
  function closeEditor(){ editing = null; var b = SD.$('cardEditor'); if(b) b.hidden = true; }

  function saveCard(){
    var front = SD.$('cardFront').value.trim();
    var back = SD.$('cardBack').value.trim();
    var subject = SD.$('cardSubject').value.trim();
    if(!front){ SD.$('cardFront').focus(); return; }
    if(editing){
      editing.front = front; editing.back = back; editing.subject = subject;
    } else {
      cards.push({ id: SD.uid(), front: front, back: back, subject: subject, box: 0, due: today(), created: new Date().toISOString() });
    }
    save(); closeEditor(); render(); SD.fillSubjectLists(); SD.toast(SD.T('Card saved'));
  }

  /* ---- import ---- */
  function splitCSV(text){
    var rows = [], row = [], f = '', q = false;
    for(var i = 0; i < text.length; i++){
      var c = text.charAt(i);
      if(q){ if(c === '"'){ if(text.charAt(i + 1) === '"'){ f += '"'; i++; } else q = false; } else f += c; }
      else if(c === '"') q = true;
      else if(c === ','){ row.push(f); f = ''; }
      else if(c === '\n'){ row.push(f); rows.push(row); row = []; f = ''; }
      else if(c !== '\r') f += c;
    }
    if(f.length || row.length){ row.push(f); rows.push(row); }
    return rows;
  }
  function importCards(){
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.csv,.json,.txt,text/csv,application/json,text/plain';
    inp.addEventListener('change', function(){
      var f = inp.files && inp.files[0];
      if(!f) return;
      var fr = new FileReader();
      fr.onload = function(){
        var text = String(fr.result || '').replace(/^\uFEFF/, '').trim();
        var added = 0, bad = 0, arr = null;
        if(/^[\[{]/.test(text) || /\.json$/i.test(f.name)){
          try {
            var data = JSON.parse(text);
            arr = Array.isArray(data) ? data : (data && Array.isArray(data.cards) ? data.cards : null);
            if(arr) arr = arr.map(function(x){ return { front: x.front || x.question || x.q || '', back: x.back || x.answer || x.a || '', subject: x.subject || '' }; });
          } catch(e){ arr = null; }
        } else {
          arr = splitCSV(text).map(function(r, i){
            if(i === 0 && /^(front|question|q)$/i.test(String(r[0] || '').trim())) return null;
            return { front: r[0] || '', back: r[1] || '', subject: r[2] || '' };
          }).filter(Boolean);
        }
        if(!arr){ SD.toast(SD.T('That file is not a card list.')); return; }
        arr.forEach(function(c){
          if(!c.front){ bad++; return; }
          cards.push({ id: SD.uid(), front: String(c.front).trim(), back: String(c.back || '').trim(), subject: String(c.subject || '').trim(), box: 0, due: today(), created: new Date().toISOString() });
          added++;
        });
        save(); render(); SD.fillSubjectLists();
        SD.toast(SD.T('Imported {n} cards').replace('{n}', added) + (bad ? ' · ' + SD.T('{n} skipped').replace('{n}', bad) : ''));
      };
      fr.readAsText(f);
    });
    inp.click();
  }

  /* ---- review ---- */
  function startReview(){
    var t = today();
    var q = cards.filter(function(c){ return !c.due || c.due <= t; });
    if(!q.length) q = cards.slice();
    if(!q.length){ SD.toast(SD.T('No cards to review yet')); return; }
    review = { queue: q.slice(0, 40), i: 0, flipped: false };
    SD.$('cardReviewPanel').hidden = false;
    paintReview();
    SD.$('cardReviewPanel').scrollIntoView({ block: 'center' });
  }
  function paintReview(){
    var panel = SD.$('cardReviewPanel');
    if(!panel || panel.hidden) return;
    var face = SD.$('cardFace'), side = SD.$('cardSide'), btns = SD.$('cardBtns');
    if(review.i >= review.queue.length){
      side.textContent = SD.T('Done');
      face.textContent = SD.T('You reviewed {n} cards.').replace('{n}', review.queue.length);
      btns.innerHTML = '';
      var again = SD.el('button', 'btn quiet sm', SD.T('Close')); again.type = 'button';
      again.addEventListener('click', function(){ panel.hidden = true; });
      btns.appendChild(again);
      return;
    }
    var c = review.queue[review.i];
    side.textContent = (review.i + 1) + ' / ' + review.queue.length + ' · ' + SD.T(review.flipped ? 'Answer' : 'Question');
    face.textContent = review.flipped ? (c.back || '—') : c.front;
    btns.innerHTML = '';
    if(!review.flipped){
      var show = SD.el('button', 'btn solid sm', SD.T('Show answer')); show.type = 'button';
      show.addEventListener('click', function(){ review.flipped = true; paintReview(); });
      btns.appendChild(show);
    } else {
      [['Again', 0], ['Good', 1], ['Easy', 2]].forEach(function(pair){
        var b = SD.el('button', 'btn ' + (pair[1] === 1 ? 'solid ' : 'quiet ') + 'sm', SD.T(pair[0]));
        b.type = 'button';
        b.addEventListener('click', function(){
          var box = pair[1] === 0 ? 0 : Math.min(4, (c.box || 0) + pair[1]);
          var days = pair[1] === 0 ? 0 : Math.pow(2, box);
          var d = new Date(); d.setDate(d.getDate() + days);
          c.box = box; c.due = SD.iso(d);
          save();
          review.i++; review.flipped = false; paintReview(); render();
        });
        btns.appendChild(b);
      });
    }
  }

  /* ---- card requests: content only, never the book's table of contents ---- */
  /* A card about "the second lesson in unit one" is navigation, not knowledge.
     The prompt asks for content, and every card is checked before it is kept:
     a card whose question or answer is a lesson, unit, chapter or page number
     is thrown away and asked for again once. */
  function looksLikeNavigation(text){
    var t = String(text || '').toLowerCase();
    if(!t) return false;
    var en = /(lesson|unit|chapter|page|book)\s*(number|no\.?|#)?\s*\d+/;
    var ar = /(الدرس|الوحدة|الفصل|الصفحة|صفحة|كتاب)\s*(رقم)?\s*[0-9٠-٩]/;
    if(en.test(t) || ar.test(t)) return true;
    if(/(which|what)\s+(lesson|unit|chapter|page)\b/.test(t)) return true;
    if(/(فين|أي|ايه|إيه)\s+(درس|وحدة|فصل|صفحة)/.test(t)) return true;
    var ordinal = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|next)\s+(lesson|unit|chapter|page|part|section)\b/;
    var ordinal2 = /\b(lesson|unit|chapter|page|part|section)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+|[ivx]+)\b/;
    var arord = /(ال)?(أول|اول|أولي|اولى|تاني|ثاني|ثانية|ثانية|تالت|ثالث|ثالثة|رابع|رابعة|خامس|خامسة|سادس|سادسة|سابع|سابعة|ثامن|ثامنة|تاسع|تاسعة|عاشر|عاشرة)\s*(درس|وحدة|فصل|صفحة|جزء|مبحث)/;
    var arord2 = /(درس|وحدة|فصل|صفحة|جزء)\s*(ال)?(أول|اول|تاني|ثاني|تالت|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر|\d+|[٠-٩]+)/;
    if(ordinal.test(t) || ordinal2.test(t) || arord.test(t) || arord2.test(t)) return true;
    if(/^\s*[\d٠-٩]+\s*$/.test(t)) return true;
    return false;
  }
  /* A card must read as one language. An English term inside an Arabic
     sentence (or the other way round) is what made his programming cards look
     broken: "(Function)" in the middle of an Arabic question, and an English
     citation at the end of an Arabic answer. A short gloss in brackets is
     allowed; a second script in the body is not. */
  function stripGloss(text){
    return String(text || '').replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  }
  function scripts(text){
    var t = stripGloss(text);
    var ar = (t.match(/[\u0600-\u06FF]/g) || []).length;
    var latinWords = (t.match(/[A-Za-z]{2,}/g) || []);
    return { ar: ar, latin: latinWords.length, latinLetters: (t.match(/[A-Za-z]/g) || []).length };
  }
  function mixedScript(text){
    var s = scripts(text);
    return s.ar >= 6 && s.latin >= 2;
  }
  function dominantScript(text){
    var s = scripts(text);
    if(s.ar >= 4 && s.ar >= s.latinLetters) return 'ar';
    if(s.latinLetters >= 4) return 'en';
    return '';
  }
  function cardIsContent(c, want){
    if(!c || !c.front || !c.back) return false;
    if(looksLikeNavigation(c.front) || looksLikeNavigation(c.back)) return false;
    var back = String(c.back).replace(/\s+/g, ' ').trim();
    if(back.split(' ').length < 3) return false;
    if(/^(yes|no|true|false|نعم|لا|صح|خطأ)$/i.test(back)) return false;
    if(mixedScript(c.front) || mixedScript(c.back)) return false;
    var backRaw = String(c.back);
    if(want === 'ar'){
      /* an Arabic card must not carry an English citation or a long English
         gloss: that is the "(Book: ... p. 186)" tail he saw on Arabic cards */
      if(/Book\s*:/i.test(backRaw)) return false;
      var glosses = backRaw.match(/\([^)]*\)/g) || [];
      for(var gi = 0; gi < glosses.length; gi++){
        if((glosses[gi].match(/[A-Za-z]{2,}/g) || []).length >= 3) return false;
      }
    } else if(/الكتاب\s*:/.test(backRaw)) return false;
    if(want){
      var f = dominantScript(c.front);
      if(f && f !== want) return false;
    }
    return true;
  }
  function cardPrompt(topic, n){
    var want = cardLang(topic);
    var ar = want === 'ar';
    return [
      'Write ' + n + ' revision flashcards for an Egyptian secondary-school student.',
      'Topic: ' + topic + '.',
      'LANGUAGE: write every card in ' + (ar ? 'Arabic' : 'English') + ' only. Not a single sentence may mix the two.',
      ar
        ? 'If a technical term is normally written in English, keep the English word in brackets after the Arabic term, once, and write the rest of the card in Arabic. The answer body is Arabic.'
        : 'If a technical term has an Arabic name, write the English term first and put the Arabic name in brackets after it. The answer body is English.',
      'Each card tests one thing the student must know for the exam: a concept, a definition, a rule, a formula, a cause and effect, a worked step, a date, or a fact.',
      'Never write a card about the shape of the book: no lesson, unit, chapter or page numbers, no lesson or book titles, nothing whose answer is a position in the book.',
      'If you know the page from the excerpts, end the answer with ' + (ar ? '"(الكتاب: <اسم المادة> - <الوحدة أو الدرس>, ص. <الصفحة>)"' : '"(Book: <subject> - <unit or lesson name>, p. <page>)"') + '. Quote a book title in the language it is written in. If you do not know the page, leave the reference off. Never invent one.',
      'Always return the cards. Never return an empty list, and never answer with an error object.',
      'Return JSON only, no prose: {"cards":[{"front":"question","back":"answer"}]}'
    ].join('\n');
  }
  /* the language the student studies this subject in: an Arabic subject name
     means Arabic cards, anything else English */
  function cardLang(topic){
    var t = String(topic || '');
    var ar = (t.match(/[\u0600-\u06FF]/g) || []).length;
    return ar >= 3 ? 'ar' : 'en';
  }
  function askCards(topic, n){
    function once(count){
      return SD.aiJSON(cardPrompt(topic, count), { subject: topic.split('—')[0].trim(), cardGeneration: true })
        .then(function(data){
          var raw = data && Array.isArray(data.cards) ? data.cards : [];
          var keep = [], drop = 0;
          var want = cardLang(topic);
          raw.forEach(function(c){ if(cardIsContent(c, want)) keep.push(c); else drop++; });
          return { keep: keep, drop: drop, raw: raw };
        });
    }
    return once(n).then(function(first){
      if(first.keep.length >= n){
        first.keep.rejected = first.drop;
        return first.keep;
      }
      if(first.raw.length === 0){
        /* the model gave up on the topic instead of writing cards: ask again with the bare topic */
        return SD.aiJSON('Write ' + n + ' revision flashcards about: ' + topic + '. Test knowledge, not the shape of the book. Return JSON only: {"cards":[{"front":"question","back":"answer"}]}', { subject: topic.split('—')[0].trim(), cardGeneration: true })
          .then(function(data){
            var raw = data && Array.isArray(data.cards) ? data.cards : [];
            var keep = [], drop = 0;
            var want2 = cardLang(topic);
            raw.forEach(function(c){ if(cardIsContent(c, want2)) keep.push(c); else drop++; });
            keep.rejected = first.drop + drop;
            return keep;
          });
      }
      var need = n - first.keep.length;
      return once(need + 2).then(function(second){
        var all = first.keep.concat(second.keep).slice(0, n);
        all.rejected = first.drop + second.drop;
        return all;
      });
    });
  }
  SD.cardIsContent = cardIsContent;
  SD.askCards = askCards;

  /* ---- lesson picker: a real list, not a browser prompt ----
     The old flow dumped every lesson into one numbered window.prompt, which on
     a phone is a wall of text. Now: one number per subject, its lessons as
     plain rows underneath, search across both, collapsible groups, one tap to
     pick. Built from the app's own dialog classes so it looks native. */
  if(SD.i18n && SD.i18n.dict){
    var DP = SD.i18n.dict;
    DP['Choose a lesson'] = 'اختار درس';
    DP['Pick a lesson and the AI writes five cards from it.'] = 'اختار درس والذكاء الاصطناعي هيكتب منه خمس كروت.';
    DP['Search a subject or a lesson'] = 'دوّر على مادة أو درس';
    DP['No lesson matches that'] = 'مفيش درس بالاسم ده';
    DP['Untitled lesson'] = 'درس بدون اسم';
    DP['Other'] = 'أخرى';
    DP['Import your timetable first, then the AI can write cards from a lesson.'] = 'استورد جدولك الأول، وبعدها الذكاء الاصطناعي يقدر يكتب كروت من أي درس.';
  }
  function lessonPicker(lessons){
    return new Promise(function(resolve){
      var L = function(en, ar){ return SD.T(en); };
      var groups = [], byName = {};
      lessons.forEach(function(l){
        var name = String(l.subject || L('Other')).trim();
        if(!byName[name]){ byName[name] = { name: name, items: [] }; groups.push(byName[name]); }
        byName[name].items.push(l);
      });
      groups.forEach(function(g){
        g.items.sort(function(a, b){ return String(b.date || '').localeCompare(String(a.date || '')); });
      });
      groups.sort(function(a, b){ return b.items.length - a.items.length || a.name.localeCompare(b.name); });

      var ov = SD.el('div', 'overlay sd-picker-ov');
      var dlg = SD.el('div', 'dlg sd-picker');
      dlg.setAttribute('role', 'dialog');
      dlg.setAttribute('aria-modal', 'true');
      dlg.setAttribute('aria-label', L('Choose a lesson'));

      var head = SD.el('div', 'dlg-head');
      var copy = SD.el('div', 'dlg-copy');
      copy.appendChild(SD.el('h2', '', L('Choose a lesson')));
      copy.appendChild(SD.el('p', '', L('Pick a lesson and the AI writes five cards from it.')));
      head.appendChild(copy);
      var x = SD.el('button', 'x dlg-x', '✕');
      x.type = 'button'; x.setAttribute('aria-label', L('Close dialog'));
      head.appendChild(x);
      dlg.appendChild(head);

      var body = SD.el('div', 'dlg-body sd-picker-body');
      var search = SD.el('input', 'sd-picker-search');
      search.type = 'search';
      search.placeholder = L('Search a subject or a lesson');
      search.setAttribute('aria-label', L('Search a subject or a lesson'));
      body.appendChild(search);

      var list = SD.el('div', 'sd-picker-list');
      body.appendChild(list);

      var empty = SD.el('div', 'empty');
      empty.appendChild(SD.el('b', '', L('No lesson matches that')));
      empty.style.display = 'none';
      body.appendChild(empty);
      dlg.appendChild(body);

      var foot = SD.el('div', 'dlg-foot');
      var cancel = SD.el('button', 'btn quiet', L('Cancel'));
      cancel.type = 'button';
      foot.appendChild(cancel);
      dlg.appendChild(foot);
      ov.appendChild(dlg);

      var openGroups = {};
      groups.slice(0, 3).forEach(function(g){ openGroups[g.name] = true; });

      function close(value){
        ov.remove();
        document.removeEventListener('keydown', onKey, true);
        resolve(value);
      }
      function onKey(e){
        if(e.key === 'Escape'){ e.preventDefault(); close(null); }
      }

      function row(l, subject){
        var b = SD.el('button', 'sd-picker-row');
        b.type = 'button';
        var t = SD.el('span', 'sd-picker-title', String(l.title || L('Untitled lesson')));
        b.appendChild(t);
        var d = SD.el('span', 'sd-picker-date', String(l.date || ''));
        b.appendChild(d);
        b.addEventListener('click', function(){
          close({ subject: subject, title: String(l.title || '') });
        });
        return b;
      }

      function paint(){
        var q = String(search.value || '').trim().toLowerCase();
        list.innerHTML = '';
        var shown = 0;
        groups.forEach(function(g, gi){
          var items = g.items.filter(function(l){
            if(!q) return true;
            return (g.name + ' ' + (l.title || '')).toLowerCase().indexOf(q) >= 0;
          });
          if(!items.length) return;
          shown += items.length;
          var open = q ? true : !!openGroups[g.name];
          var wrap = SD.el('div', 'sd-picker-group' + (open ? ' open' : ''));
          var h = SD.el('button', 'sd-picker-group-head');
          h.type = 'button';
          h.setAttribute('aria-expanded', open ? 'true' : 'false');
          var num = SD.el('span', 'sd-picker-num', String(gi + 1));
          h.appendChild(num);
          h.appendChild(SD.el('span', 'sd-picker-subject', g.name));
          h.appendChild(SD.el('span', 'sd-picker-count', String(items.length)));
          h.appendChild(SD.el('span', 'sd-picker-chev', open ? '▾' : '▸'));
          h.addEventListener('click', function(){
            openGroups[g.name] = !openGroups[g.name];
            paint();
          });
          wrap.appendChild(h);
          if(open){
            var box = SD.el('div', 'sd-picker-rows');
            items.forEach(function(l){ box.appendChild(row(l, g.name)); });
            wrap.appendChild(box);
          }
          list.appendChild(wrap);
        });
        empty.style.display = shown > 0 ? 'none' : '';
      }

      search.addEventListener('input', paint);
      /* A tap on a phone is pointerdown -> pointerup -> click, and the click is
         the step that gets swallowed (an input grabbing focus, a scroll
         starting, the on-screen keyboard resizing the page). Close on the
         pointer itself so the X works on a finger, not only on a mouse. */
      var fired = false;
      function shut(e){
        if(e){ e.preventDefault(); e.stopPropagation(); }
        if(fired) return;
        fired = true;
        close(null);
      }
      x.addEventListener('pointerdown', shut);
      x.addEventListener('click', function(e){ shut(e); });
      cancel.addEventListener('pointerdown', shut);
      cancel.addEventListener('click', function(e){ shut(e); });
      ov.addEventListener('click', function(e){ if(e.target === ov) close(null); });
      document.addEventListener('keydown', onKey, true);
      paint();
      document.body.appendChild(ov);
      /* Only a device with a mouse gets the search focused for it: on a phone
         that opens the keyboard, shifts the dialog and was part of why the X
         felt dead. */
      var fine = true;
      try { fine = window.matchMedia('(pointer:fine)').matches; } catch(e){}
      if(fine) setTimeout(function(){ try { search.focus({ preventScroll: true }); } catch(e){} }, 60);
    });
  }
  SD.lessonPicker = lessonPicker;

  /* ---- AI draft from a lesson ---- */
  function aiDraft(){
    if(!SD.aiJSON){ SD.toast(SD.T('The AI helper is not available.')); return; }
    var lessons = SD.lessons ? SD.lessons() : [];
    if(!lessons.length){
      SD.toast(SD.T('Import your timetable first, then the AI can write cards from a lesson.'));
      return;
    }
    lessonPicker(lessons).then(function(chosen){
      if(!chosen) return;
      var topic = chosen.subject + (chosen.title ? ' — ' + chosen.title : '');
      SD.toast(SD.T('Asking the AI for cards…'));
      draftCards(topic);
    });
  }
  function draftCards(topic){
    askCards(topic, 5).then(function(list){
        if(!list || !list.length) throw new Error(SD.T('The AI did not return cards.'));
        var rejected = list.rejected || 0;
        list.forEach(function(c){
          if(!c || !c.front) return;
          cards.push({ id: SD.uid(), front: String(c.front), back: String(c.back || ''), subject: topic.split('—')[0].trim(), box: 0, due: today(), created: new Date().toISOString() });
        });
        save(); render(); SD.fillSubjectLists();
        var ok = list.length;
        SD.toast(rejected
          ? SD.T('Added {n} cards; {r} book-navigation questions were rejected and replaced.').replace('{n}', ok).replace('{r}', rejected)
          : SD.T('Added {n} cards from the AI').replace('{n}', ok));
      })
      .catch(function(err){
        if(err && err.prose){ SD.toast(err.prose); return; }
        SD.toast((err && err.message) || SD.T('The AI request failed.'), 'err');
      });
  }

  SD.cards = { list: function(){ load(); return cards; }, render: render };
  SD.initCards = function(){
    load();
    var on = function(id, fn){ var e = SD.$(id); if(e) e.addEventListener('click', fn); };
    on('cardNew', function(){ openEditor(null); });
    on('cardSave', saveCard);
    on('cardCancel', closeEditor);
    on('cardDelete', function(){
      if(!editing) return;
      cards = cards.filter(function(x){ return x.id !== editing.id; });
      save(); closeEditor(); render(); SD.toast(SD.T('Card deleted'));
    });
    on('cardImportBtn', importCards);
    on('cardReviewBtn', startReview);
    on('cardReviewClose', function(){ SD.$('cardReviewPanel').hidden = true; });
    var f = SD.$('cardFilter'); if(f) f.addEventListener('change', render);
    var tools = document.querySelector('#p-flashcards .sect-tools');
    if(tools && !SD.$('cardAiBtn')){
      var b = SD.el('button', 'btn quiet sm', '✦ ' + SD.T('Draft with AI')); b.type = 'button'; b.id = 'cardAiBtn';
      b.addEventListener('click', aiDraft);
      tools.insertBefore(b, tools.querySelector('.spacer'));
    }
    render();
  };
})();

/* ---- features-exams.js ---- */
/* ================= exams ================= */
/* His own exam dates. One list, kept locally, organised by day with a
   countdown to the next one; an exam that is over drops to the past list. */
(function(){
  var SD = window.SD;
  var KEY = 'studydesk.exams.v1';
  var list = [];
  var editingId = null;

  /* the rows on screen hold on to these objects, so the list is only rebuilt
     when the stored copy actually changed; otherwise an edit would land on an
     object nobody saves any more */
  var lastRaw = null;
  function load(){
    var raw = null;
    try { raw = SD.studyStore ? SD.studyStore.raw(KEY) : null; } catch(e){ raw = null; }
    if(raw === lastRaw) return;
    lastRaw = raw;
    var v = SD.read(KEY, []);
    list = Array.isArray(v) ? v : [];
    /* Same gap the task store had: an exam written before ids existed is
       merged by its content, so two identical ones collapse and an edited one
       duplicates. Give it an identity once, here. */
    var fixed = false;
    list.forEach(function(e){ if(e && typeof e === 'object' && !e.id){ e.id = SD.uid(); fixed = true; } });
    if(fixed) save();
  }
  function save(){
    SD.write(KEY, list);
    try { lastRaw = SD.studyStore ? SD.studyStore.raw(KEY) : null; } catch(e){ lastRaw = null; }
  }

  function lang(){ return (SD.lang && SD.lang() === 'ar') ? 'ar-EG' : 'en-GB'; }
  function parseDay(str){
    var d = new Date(String(str || '') + 'T00:00:00');
    return isNaN(d.getTime()) ? null : d;
  }
  function daysTo(dateStr){
    var d = parseDay(dateStr);
    if(!d) return null;
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
  }
  /* the moment an exam is over: its start time, or the end of its day when no time was given */
  function whenOf(e){
    var d = parseDay(e && e.date);
    if(!d) return null;
    var m = /^(\d{2}):(\d{2})$/.exec(String((e && e.time) || ''));
    if(m) d.setHours(+m[1], +m[2], 0, 0); else d.setHours(23, 59, 0, 0);
    return d;
  }
  function isOver(e){ var w = whenOf(e); return !!w && w.getTime() < Date.now(); }
  function fmtTime(t){
    var m = /^(\d{2}):(\d{2})$/.exec(String(t || ''));
    if(!m) return '';
    var h = +m[1], ap = SD.T(h < 12 ? 'AM' : 'PM'), hh = h % 12;
    if(!hh) hh = 12;
    return hh + ':' + m[2] + ' ' + ap;
  }
  function sortKey(e){ return String(e.date || '') + ' ' + String(e.time || '23:59'); }
  function sorted(){
    return list.slice().sort(function(a, b){
      var x = sortKey(a), y = sortKey(b);
      return x < y ? -1 : (x > y ? 1 : 0);
    });
  }
  function dayWord(dateStr, d){
    var dt = parseDay(dateStr);
    if(d === 0) return SD.T('Today');
    if(d === 1) return SD.T('Tomorrow');
    return dt ? dt.toLocaleDateString(lang(), { weekday: 'long' }) : String(dateStr || '');
  }
  function dateLabel(dateStr){
    var dt = parseDay(dateStr);
    return dt ? dt.toLocaleDateString(lang(), { day: 'numeric', month: 'long' }) : String(dateStr || '');
  }

  function examRow(e, past, opts){
    opts = opts || {};
    var row = SD.el('div', 'exam' + (past ? ' past' : ''));
    var d = daysTo(e.date);
    var badge = SD.el('div', 'days' + (d !== null && d >= 0 && d <= 7 ? ' hot' : ''));
    badge.appendChild(SD.el('b', '', d === null ? '–' : (d >= 0 ? String(d) : String(Math.abs(d)))));
    badge.appendChild(SD.el('small', '', d === null ? '' : SD.T(d === 0 ? 'today' : (d > 0 ? (d === 1 ? 'day' : 'days') : 'ago'))));
    row.appendChild(badge);

    var info = SD.el('div', 'info');
    info.appendChild(SD.el('span', 'subj', e.subject || SD.T('Exam')));
    var bits = [];
    if(e.title) bits.push(e.title);
    if(e.room) bits.push(SD.T('Room') + ' ' + e.room);
    if(e.notes) bits.push(e.notes);
    if(e.score !== undefined && e.score !== null && e.score !== ''){
      var scn = Number(e.score), outn = Number(e.outOf) || 100;
      if(isFinite(scn) && outn > 0) bits.push(Math.round(scn / outn * 100) + '%');
    }
    if(bits.length) info.appendChild(SD.el('div', 'name', bits.join(' · ')));
    row.appendChild(info);

    var when = SD.el('div', 'date');
    if(opts.showDate) when.textContent = dateLabel(e.date) + (e.time ? ' · ' + fmtTime(e.time) : '');
    else when.textContent = e.time ? fmtTime(e.time) : SD.T('No time');
    row.appendChild(when);

    var tools = SD.el('div', 'tools');
    var label = e.subject || SD.T('Exam');
    var ed = SD.el('button', 'iconbtn', '✎'); ed.type = 'button'; ed.title = SD.T('Edit');
    ed.setAttribute('aria-label', SD.T('Edit') + ' ' + label);
    ed.addEventListener('click', function(){ openEditor(e); });
    var del = SD.el('button', 'iconbtn danger', '✕'); del.type = 'button'; del.title = SD.T('Delete');
    del.setAttribute('aria-label', SD.T('Delete') + ' ' + label);
    del.addEventListener('click', function(){ askRemove(e); });
    tools.appendChild(ed); tools.appendChild(del);
    row.appendChild(tools);
    return row;
  }

  function groupByDay(rows){
    var out = [], cur = null;
    rows.forEach(function(e){
      if(!cur || cur.date !== e.date){ cur = { date: e.date, rows: [] }; out.push(cur); }
      cur.rows.push(e);
    });
    return out;
  }

  function renderGroups(box, rows, past){
    box.innerHTML = '';
    groupByDay(rows).forEach(function(g){
      var wrap = SD.el('div', 'exday');
      var head = SD.el('div', 'exday-head');
      var d = daysTo(g.date);
      head.appendChild(SD.el('span', 'wd', dayWord(g.date, d)));
      head.appendChild(SD.el('span', 'dt', dateLabel(g.date)));
      head.appendChild(SD.el('span', 'n', g.rows.length + ' ' + SD.T(g.rows.length === 1 ? 'exam' : 'exams')));
      wrap.appendChild(head);
      var inner = SD.el('div', 'exams');
      g.rows.forEach(function(x){ inner.appendChild(examRow(x, past)); });
      wrap.appendChild(inner);
      box.appendChild(wrap);
    });
  }

  function renderNext(up){
    var box = SD.$('examNext');
    if(!box) return;
    var next = up[0];
    if(!next){ box.hidden = true; return; }
    box.hidden = false;
    var d = daysTo(next.date);
    box.classList.toggle('today', d === 0);
    var subject = SD.$('examNextSubject'), meta = SD.$('examNextMeta');
    if(subject) subject.textContent = next.subject || SD.T('Exam');
    if(meta){
      var bits = [dayWord(next.date, d), dateLabel(next.date)];
      if(next.time) bits.push(fmtTime(next.time));
      if(next.room) bits.push(SD.T('Room') + ' ' + next.room);
      if(next.title) bits.push(next.title);
      meta.textContent = bits.join(' · ');
    }
    var b = SD.$('examNextDays'), u = SD.$('examNextUnit');
    if(!b || !u) return;
    if(d !== null && d > 0){
      b.textContent = String(d);
      u.textContent = SD.T(d === 1 ? 'day left' : 'days left');
    } else {
      var w = whenOf(next);
      var hrs = w ? Math.max(0, Math.round((w.getTime() - Date.now()) / 3600000)) : 0;
      if(hrs >= 1){ b.textContent = String(hrs); u.textContent = SD.T(hrs === 1 ? 'hour left' : 'hours left'); }
      else { b.textContent = '0'; u.textContent = SD.T('starting now'); }
    }
  }

  function render(){
    var box = SD.$('examList');
    if(!box) return;
    load();
    var all = sorted();
    var up = [], past = [];
    all.forEach(function(e){ (isOver(e) ? past : up).push(e); });
    past.reverse();
    if(SD.$('examPill')) SD.$('examPill').textContent = all.length + ' ' + SD.T(all.length === 1 ? 'exam' : 'exams');
    if(SD.$('examUpPill')) SD.$('examUpPill').textContent = String(up.length);
    if(SD.$('examPastPill')) SD.$('examPastPill').textContent = String(past.length);
    if(SD.$('examPastPanel')) SD.$('examPastPanel').hidden = !past.length;
    if(SD.$('examSub')) SD.$('examSub').textContent = up.length
      ? (up.length === 1 ? SD.T('1 exam coming up') : SD.T('{n} exams coming up').replace('{n}', up.length))
      : SD.T('No exams yet');
    renderNext(up);
    if(!up.length){
      box.innerHTML = '';
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T('No exams yet')));
      e.appendChild(document.createTextNode(SD.T('Add your exam dates and the countdown keeps them in order.')));
      box.appendChild(e);
    } else {
      renderGroups(box, up, false);
    }
    var pb = SD.$('examPast');
    if(pb){
      if(!past.length) pb.innerHTML = '';
      else renderGroups(pb, past, true);
    }
    renderOverview(up);
  }

  function renderOverview(up){
    var box = SD.$('upExams');
    if(!box) return;
    box.innerHTML = '';
    if(!up.length){
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T('No exams yet')));
      e.appendChild(document.createTextNode(SD.T('Add your exams on the Exams page and they show up here.')));
      box.appendChild(e);
      return;
    }
    up.slice(0, 3).forEach(function(x){ box.appendChild(examRow(x, false, { showDate: true })); });
  }

  function openEditor(e){
    editingId = e ? e.id : null;
    var box = SD.$('examEditor');
    if(!box) return;
    box.hidden = false;
    SD.$('examSubject').value = e ? (e.subject || '') : '';
    SD.$('examTitle').value = e ? (e.title || '') : '';
    SD.$('examDate').value = e ? (e.date || '') : SD.iso(new Date());
    SD.$('examTime').value = e ? (e.time || '') : '';
    SD.$('examRoom').value = e ? (e.room || '') : '';
    SD.$('examNotes').value = e ? (e.notes || '') : '';
    if(SD.$('examScore')) SD.$('examScore').value = (e && e.score !== undefined && e.score !== null) ? String(e.score) : '';
    if(SD.$('examOutOf')) SD.$('examOutOf').value = (e && e.outOf) ? String(e.outOf) : '';
    SD.$('examDelete').hidden = !e;
    var note = SD.$('examSaved');
    if(note){ note.hidden = true; note.textContent = ''; }
    SD.$('examSubject').focus();
  }
  function closeEditor(){ editingId = null; var b = SD.$('examEditor'); if(b) b.hidden = true; }
  function findExam(id){
    var found = null;
    if(!id) return null;
    load();
    list.forEach(function(x){ if(x && x.id === id) found = x; });
    return found;
  }

  function saveExam(){
    var subject = SD.$('examSubject').value.trim();
    var date = SD.$('examDate').value;
    if(!subject){ SD.$('examSubject').focus(); return; }
    if(!date){ SD.$('examDate').focus(); return; }
    var rec = {
      subject: subject,
      title: SD.$('examTitle').value.trim(),
      date: date,
      time: SD.$('examTime').value,
      room: SD.$('examRoom').value.trim(),
      notes: SD.$('examNotes').value.trim(),
      /* a score is optional: the level page reads it as a percentage */
      score: (function(){
        var raw = SD.$('examScore') ? SD.$('examScore').value.trim() : '';
        if(raw === '') return null;
        var n = Number(raw);
        return (isFinite(n) && n >= 0) ? n : null;
      })(),
      outOf: (function(){
        var raw = SD.$('examOutOf') ? SD.$('examOutOf').value.trim() : '';
        var n = raw === '' ? 100 : Number(raw);
        return (isFinite(n) && n > 0) ? n : 100;
      })()
    };
    var existing = findExam(editingId);
    var wasEditing = !!existing;
    if(existing){ Object.keys(rec).forEach(function(k){ existing[k] = rec[k]; }); }
    else { rec.id = SD.uid(); list.push(rec); }
    save(); render();
    if(SD.fillSubjectLists) SD.fillSubjectLists();
    SD.toast(SD.T(wasEditing ? 'Exam saved' : 'Exam added'));
    if(wasEditing){ closeEditor(); return; }
    /* stay open so a whole exam period can be typed in one go; the date stays */
    SD.$('examSubject').value = '';
    SD.$('examTitle').value = '';
    SD.$('examTime').value = '';
    SD.$('examRoom').value = '';
    SD.$('examNotes').value = '';
    if(SD.$('examScore')) SD.$('examScore').value = '';
    if(SD.$('examOutOf')) SD.$('examOutOf').value = '100';
    var note = SD.$('examSaved');
    if(note){ note.textContent = SD.T('Saved. Add the next exam, or press Done.'); note.hidden = false; }
    SD.$('examSubject').focus();
  }

  function removeExam(e){
    load();
    list = list.filter(function(x){ return x.id !== e.id; });
    if(editingId && editingId === e.id) closeEditor();
    save(); render();
    SD.toast(SD.T('Exam deleted'));
  }

  function askRemove(e){
    if(!SD.dialog){ removeExam(e); return; }
    SD.dialog({
      title: SD.T('Delete this exam?'),
      message: SD.T('It comes off your list and the countdown moves on to the next one.'),
      confirm: SD.T('Delete'),
      cancel: SD.T('Cancel'),
      danger: true,
      icon: '✕'
    }).then(function(ok){ if(ok) removeExam(e); });
  }

  SD.exams = { list: function(){ load(); return list; }, render: render, isOver: isOver };
  SD.initExams = function(){
    load();
    var on = function(id, fn){ var e = SD.$(id); if(e) e.addEventListener('click', fn); };
    on('examNew', function(){ openEditor(null); });
    on('examSave', saveExam);
    on('examCancel', closeEditor);
    on('examDelete', function(){ var e = findExam(editingId); if(e) askRemove(e); });
    render();
  };
})();

/* ---- features-notes.js ---- */
/* ================= notes ================= */
(function(){
  var SD = window.SD;
  var KEY = 'studydesk.notes.v1';
  var list = [];
  var editing = null;

  function load(){ list = SD.read(KEY, []); if(!Array.isArray(list)) list = []; }
  function save(){ SD.write(KEY, list); }

  function render(){
    var box = SD.$('noteList');
    if(!box) return;
    load();
    var q = (SD.$('noteSearch') ? SD.$('noteSearch').value : '').trim().toLowerCase();
    var rows = list.slice().sort(function(a, b){ return (b.updated || '') < (a.updated || '') ? -1 : 1; });
    if(q) rows = rows.filter(function(n){
      return (n.title || '').toLowerCase().indexOf(q) >= 0 || (n.body || '').toLowerCase().indexOf(q) >= 0 || (n.subject || '').toLowerCase().indexOf(q) >= 0;
    });
    box.innerHTML = '';
    if(SD.$('notePill')) SD.$('notePill').textContent = list.length + ' ' + SD.T(list.length === 1 ? 'note' : 'notes');
    if(SD.$('noteCountPill')) SD.$('noteCountPill').textContent = String(rows.length);
    if(SD.$('noteSub')) SD.$('noteSub').textContent = list.length ? SD.T('Newest first') : SD.T('Nothing here yet');

    if(!rows.length){
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T(list.length ? 'No notes match your search' : 'No notes yet')));
      e.appendChild(document.createTextNode(SD.T('Write a note and it stays in this browser.')));
      box.appendChild(e);
      return;
    }
    rows.forEach(function(n){
      var row = SD.el('div', 'note');
      var head = SD.el('div', 'head');
      head.appendChild(SD.el('h4', '', n.title || SD.T('Untitled note')));
      if(n.subject) head.appendChild(SD.el('span', 'tag', n.subject));
      var when = SD.el('span', 'count', n.updated ? new Date(n.updated).toLocaleDateString(SD.lang() === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' }) : '');
      head.appendChild(when);
      var tools = SD.el('span', 'tools');
      var ed = SD.el('button', 'iconbtn', '✎'); ed.type = 'button'; ed.title = SD.T('Edit');
      ed.addEventListener('click', function(){ openEditor(n); });
      var del = SD.el('button', 'iconbtn danger', '✕'); del.type = 'button'; del.title = SD.T('Delete');
      del.addEventListener('click', function(){
        list = list.filter(function(x){ return x.id !== n.id; });
        save(); render(); SD.toast(SD.T('Note deleted'));
      });
      tools.appendChild(ed); tools.appendChild(del);
      head.appendChild(tools);
      row.appendChild(head);
      if(n.body) row.appendChild(SD.el('p', 'body body-preview', n.body));
      box.appendChild(row);
    });
  }

  function openEditor(n){
    editing = n || null;
    var box = SD.$('noteEditor');
    if(!box) return;
    box.hidden = false;
    SD.$('noteTitle').value = n ? (n.title || '') : '';
    SD.$('noteSubject').value = n ? (n.subject || '') : '';
    SD.$('noteBody').value = n ? (n.body || '') : '';
    SD.$('noteDelete').hidden = !n;
    SD.$('noteTitle').focus();
  }
  function closeEditor(){ editing = null; var b = SD.$('noteEditor'); if(b) b.hidden = true; }

  function saveNote(){
    var title = SD.$('noteTitle').value.trim();
    var body = SD.$('noteBody').value;
    if(!title && !body.trim()){ SD.$('noteTitle').focus(); return; }
    var rec = { title: title || SD.T('Untitled note'), subject: SD.$('noteSubject').value.trim(), body: body, updated: new Date().toISOString() };
    if(editing){ Object.keys(rec).forEach(function(k){ editing[k] = rec[k]; }); }
    else { rec.id = SD.uid(); rec.created = rec.updated; list.push(rec); }
    save(); closeEditor(); render(); SD.fillSubjectLists(); SD.toast(SD.T('Note saved'));
  }

  SD.notes = { list: function(){ load(); return list; }, render: render };
  SD.initNotes = function(){
    load();
    var on = function(id, fn){ var e = SD.$(id); if(e) e.addEventListener('click', fn); };
    on('noteNew', function(){ openEditor(null); });
    on('noteSave', saveNote);
    on('noteCancel', closeEditor);
    on('noteDelete', function(){
      if(!editing) return;
      list = list.filter(function(x){ return x.id !== editing.id; });
      save(); closeEditor(); render(); SD.toast(SD.T('Note deleted'));
    });
    var s = SD.$('noteSearch'); if(s) s.addEventListener('input', render);
    render();
  };
})();

/* ---- features-curriculum.js ---- */
/* ================= curriculum ================= */
(function(){
  var SD = window.SD;
  var KEY = 'studydesk.curriculum.v1';
  var data = { subjects: [] };
  var editing = null;

  function load(){
    data = SD.read(KEY, { subjects: [] });
    if(!data || !Array.isArray(data.subjects)) data = { subjects: [] };
    data.subjects.forEach(function(s){ if(!Array.isArray(s.units)) s.units = []; });
  }
  function save(){ SD.write(KEY, data); }
  function countLessons(s){ var n = 0; (s.units || []).forEach(function(u){ n += (u.lessons || []).length; }); return n; }

  function render(){
    var box = SD.$('currTree');
    if(!box) return;
    load();
    var open = {};
    Array.prototype.forEach.call(box.querySelectorAll('.branch'), function(b){ open[b.getAttribute('data-id')] = b.getAttribute('data-open'); });
    box.innerHTML = '';
    var subjects = data.subjects;
    var total = 0; subjects.forEach(function(s){ total += countLessons(s); });
    if(SD.$('subjPill')) SD.$('subjPill').textContent = subjects.length + ' ' + SD.T(subjects.length === 1 ? 'subject' : 'subjects');
    if(SD.$('currCount')) SD.$('currCount').textContent = subjects.length + ' ' + SD.T('subjects') + ' · ' + total + ' ' + SD.T('lessons');
    if(SD.$('currSub')) SD.$('currSub').textContent = subjects.length ? SD.T('Tap a subject to open it') : SD.T('No subjects yet');

    if(!subjects.length){
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T('No subjects yet')));
      e.appendChild(document.createTextNode(SD.T('Add a subject, or pull your subjects and lessons from the timetable.')));
      box.appendChild(e);
      return;
    }

    subjects.forEach(function(s){
      var b = SD.el('div', 'branch');
      b.setAttribute('data-id', s.id);
      b.setAttribute('data-open', open[s.id] === '1' ? '1' : '0');
      var h = SD.el('div', 'bh');
      h.appendChild(SD.el('span', 'nm', s.name));
      h.appendChild(SD.el('span', 'n', countLessons(s) + ' ' + SD.T(countLessons(s) === 1 ? 'lesson' : 'lessons')));
      var ed = SD.el('button', 'iconbtn', '✎'); ed.type = 'button'; ed.title = SD.T('Rename');
      ed.addEventListener('click', function(ev){ ev.stopPropagation(); openEditor(s); });
      var del = SD.el('button', 'iconbtn danger', '✕'); del.type = 'button'; del.title = SD.T('Delete');
      del.addEventListener('click', function(ev){
        ev.stopPropagation();
        var go = function(){
          data.subjects = data.subjects.filter(function(x){ return x.id !== s.id; });
          save(); render(); SD.toast(SD.T('Subject deleted'));
        };
        if(SD.dialog){
          SD.dialog({
            title: SD.T('Delete this subject?'),
            message: SD.T('This removes the subject, its units and every lesson inside it. This cannot be undone.'),
            confirm: SD.T('Delete'),
            cancel: SD.T('Cancel'),
            danger: true,
            icon: '⚠'
          }).then(function(ok){ if(ok) go(); });
        } else if(window.confirm(SD.T('Delete this subject and everything in it?'))){ go(); }
      });
      h.appendChild(ed); h.appendChild(del);
      h.addEventListener('click', function(){
        b.setAttribute('data-open', b.getAttribute('data-open') === '1' ? '0' : '1');
      });
      b.appendChild(h);

      var body = SD.el('div', 'bb');
      var addU = SD.el('button', 'btn quiet sm', '＋ ' + SD.T('Unit')); addU.type = 'button';
      addU.style.marginTop = '10px';
      addU.addEventListener('click', function(){
        var name = window.prompt(SD.T('Unit name'), SD.T('Unit {n}').replace('{n}', (s.units.length + 1)));
        if(!name) return;
        s.units.push({ id: SD.uid(), name: name.trim(), lessons: [] });
        save(); b.setAttribute('data-open', '1'); render();
      });
      body.appendChild(addU);

      (s.units || []).forEach(function(u){
        var unit = SD.el('div', 'unit');
        var uh = SD.el('div', 'uh');
        uh.appendChild(SD.el('span', '', u.name));
        uh.appendChild(SD.el('span', 'spacer'));
        var addL = SD.el('button', 'iconbtn', '＋'); addL.type = 'button'; addL.title = SD.T('Add lesson');
        addL.addEventListener('click', function(){
          var title = window.prompt(SD.T('Lesson name'), '');
          if(!title) return;
          u.lessons.push({ id: SD.uid(), title: title.trim(), done: false });
          save(); render();
        });
        var delU = SD.el('button', 'iconbtn danger', '✕'); delU.type = 'button'; delU.title = SD.T('Delete unit');
        delU.addEventListener('click', function(){
          s.units = s.units.filter(function(x){ return x.id !== u.id; });
          save(); render();
        });
        uh.appendChild(addL); uh.appendChild(delU);
        unit.appendChild(uh);

        var ul = SD.el('ul');
        if(!u.lessons.length) ul.appendChild(SD.el('li', '', SD.T('No lessons in this unit yet')));
        u.lessons.forEach(function(l){
          var li = SD.el('li');
          var box2 = SD.el('button', 'iconbtn', l.done ? '✓' : '○'); box2.type = 'button';
          box2.style.width = '22px'; box2.style.height = '22px'; box2.style.flex = '0 0 22px';
          box2.addEventListener('click', function(){ l.done = !l.done; save(); render(); });
          li.appendChild(box2);
          var t = SD.el('span', '', l.title);
          if(l.done) t.style.textDecoration = 'line-through';
          li.appendChild(t);
          li.appendChild(SD.el('span', 'spacer'));
          var x = SD.el('button', 'iconbtn danger', '✕'); x.type = 'button';
          x.addEventListener('click', function(){
            u.lessons = u.lessons.filter(function(y){ return y.id !== l.id; });
            save(); render();
          });
          li.appendChild(x);
          ul.appendChild(li);
        });
        unit.appendChild(ul);
        body.appendChild(unit);
      });

      b.appendChild(body);
      box.appendChild(b);
    });
  }

  function openEditor(s){
    editing = s || null;
    var box = SD.$('currEditor');
    if(!box) return;
    box.hidden = false;
    SD.$('currName').value = s ? s.name : '';
    SD.$('currDelete').hidden = !s;
    SD.$('currName').focus();
  }
  function closeEditor(){ editing = null; var b = SD.$('currEditor'); if(b) b.hidden = true; }

  function saveSubject(){
    var name = SD.$('currName').value.trim();
    if(!name){ SD.$('currName').focus(); return; }
    if(editing) editing.name = name;
    else data.subjects.push({ id: SD.uid(), name: name, units: [{ id: SD.uid(), name: SD.T('Unit 1'), lessons: [] }] });
    save(); closeEditor(); render(); SD.fillSubjectLists(); SD.toast(SD.T('Subject saved'));
  }

  function pullFromTimetable(){
    var lessons = SD.lessons ? SD.lessons() : [];
    if(!lessons.length){ SD.toast(SD.T('Import your timetable first.')); return; }
    var bySub = {};
    lessons.forEach(function(l){
      if(!l.subject) return;
      if(!bySub[l.subject]) bySub[l.subject] = [];
      var key = l.title || l.subject;
      if(bySub[l.subject].indexOf(key) < 0) bySub[l.subject].push(key);
    });
    var added = 0;
    Object.keys(bySub).forEach(function(name){
      var s = data.subjects.filter(function(x){ return x.name === name; })[0];
      if(!s){ s = { id: SD.uid(), name: name, units: [] }; data.subjects.push(s); }
      var u = s.units.filter(function(x){ return x.name === SD.T('From my timetable'); })[0];
      if(!u){ u = { id: SD.uid(), name: SD.T('From my timetable'), lessons: [] }; s.units.push(u); }
      bySub[name].forEach(function(title){
        var exists = false;
        s.units.forEach(function(un){ (un.lessons || []).forEach(function(l){ if(l.title === title) exists = true; }); });
        if(!exists){ u.lessons.push({ id: SD.uid(), title: title, done: false }); added++; }
      });
    });
    save(); render(); SD.fillSubjectLists();
    SD.toast(SD.T('Pulled {n} lessons into your curriculum').replace('{n}', added));
  }

  SD.curriculum = { list: function(){ load(); return data.subjects; }, render: render };
  SD.initCurriculum = function(){
    load();
    var on = function(id, fn){ var e = SD.$(id); if(e) e.addEventListener('click', fn); };
    on('currNewSubj', function(){ openEditor(null); });
    on('currSave', saveSubject);
    on('currCancel', closeEditor);
    on('currDelete', function(){
      if(!editing) return;
      data.subjects = data.subjects.filter(function(x){ return x.id !== editing.id; });
      save(); closeEditor(); render(); SD.toast(SD.T('Subject deleted'));
    });
    on('currFromTimetable', pullFromTimetable);
    render();
  };
})();

/* ---- features-catalogue.js ---- */
/* ================= Egypt curriculum catalogue ================= */
(function(){
  var SD = window.SD;
  var KEY = 'studydesk.catalogue.v1';
  var DATA = null;
  var state = { grade: 'sec1', term: '1', q: '' };
  var TRACKS = ['core','religion','second-language','language-school','activity'];
  var TRACK_EN = { 'core':'Core subjects','religion':'Religious education','second-language':'Second languages','language-school':'Language-school tracks','activity':'Activities and skills' };
  var TRACK_AR = { 'core':'المواد الأساسية','religion':'التربية الدينية','second-language':'اللغات التانية','language-school':'مواد مدارس اللغات','activity':'الأنشطة والمهارات' };
  var LANGTAG = { ar:'AR', en:'EN', fr:'FR', de:'DE', es:'ES', it:'IT' };

  function isAr(){ return (SD.lang && SD.lang() === 'ar'); }
  function loadData(){
    if(DATA) return DATA;
    var n = {textContent: window.__SD_RAW('catalogueData')};
    try { DATA = JSON.parse(n.textContent); } catch(e){ DATA = { grades: [], meta: {} }; }
    return DATA;
  }
  function loadState(){
    var s = SD.read(KEY, null);
    state.grade = s && s.grade ? s.grade : 'sec1';
    state.term = s && s.term === '2' ? '2' : '1';
  }
  function saveState(){ SD.write(KEY, { grade: state.grade, term: state.term }); }
  function gradeById(id){
    var d = loadData();
    for(var i = 0; i < d.grades.length; i++){ if(d.grades[i].id === id) return d.grades[i]; }
    return d.grades[0];
  }
  function gname(g){ return isAr() ? g.name_ar : g.name_en; }
  function sname(s){ return isAr() ? s.ar : s.en; }
  function trackName(k){ return isAr() ? (TRACK_AR[k] || k) : (TRACK_EN[k] || k); }

  var THEMES = {
    'dark':     { bg:'#0E0C0B', fg:'#EDE7DA', bd:'rgba(201,169,106,.22)' },
    'nocturne': { bg:'#0F0F12', fg:'#E9E4D8', bd:'rgba(217,192,137,.22)' },
    'paper':    { bg:'#FCF8EE', fg:'#221C16', bd:'rgba(31,26,20,.14)' },
    'signal':   { bg:'#FFFFFF', fg:'#111111', bd:'rgba(20,20,20,.16)' },
    'aurora':   { bg:'#101B33', fg:'#EDF3FB', bd:'rgba(111,211,199,.22)' },
    'sand':     { bg:'#FFFDF6', fg:'#241F16', bd:'rgba(60,52,30,.14)' },
    'forest':   { bg:'#101E18', fg:'#E9F1EA', bd:'rgba(214,177,96,.22)' },
    'bloom':    { bg:'#FFFFFF', fg:'#2A1B22', bd:'rgba(70,30,50,.14)' }
  };
  function paintFields(){
    var th = (document.body && document.body.getAttribute('data-theme')) || 'dark';
    var c = THEMES[th] || THEMES['dark'];
    ['catGrade','catSearch'].forEach(function(id){
      var el = SD.$(id);
      if(!el) return;
      el.style.setProperty('background-color', c.bg, 'important');
      el.style.setProperty('color', c.fg, 'important');
      el.style.setProperty('border-color', c.bd, 'important');
    });
  }

  function termBooks(g, term){
    var t = g.terms[term] || { books: {} };
    return t.books || {};
  }
  function currentTrack(){
    var p = SD.prefs && SD.prefs.get ? SD.prefs.get() : {};
    return p && p.track === 'arabic' ? 'arabic' : 'languages';
  }
  function isMediumVariant(s){
    return /^math-in-/.test(s.id) || /^integrated-sciences-in-/.test(s.id) || /^programming-and-artificial-intelligence-in-/.test(s.id);
  }
  function subjectsForTrack(g){
    var p = SD.prefs && SD.prefs.get ? SD.prefs.get() : {};
    var wanted = currentTrack() === 'arabic' ? 'ar' : (p.medium === 'fr' ? 'fr' : 'en');
    return g.subjects.filter(function(s){ return !isMediumVariant(s) || s.lang === wanted; });
  }
  function renderTrack(){
    var group = SD.$('catTrack'), label = SD.$('catTrackLabel'), hint = SD.$('catTrackHint');
    var track = currentTrack(), ar = isAr();
    if(label) label.textContent = ar ? 'مسار الدراسة' : 'Study track';
    if(hint) hint.textContent = ar
      ? (track === 'arabic' ? 'الرياضيات والعلوم بكتب عربي. الإنجليزي يفضل من كتابه.' : 'الرياضيات والعلوم بكتب لغات إنجليزي. العربي يفضل من كتابه.')
      : (track === 'arabic' ? 'Math and science use Arabic-medium books. English stays on its own book.' : 'Math and science use English-medium books. Arabic stays on its own book.');
    if(!group) return;
    Array.prototype.forEach.call(group.querySelectorAll('button'), function(b){
      var selected = b.getAttribute('data-track') === track;
      b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      b.textContent = ar ? (b.getAttribute('data-track') === 'arabic' ? 'عربي' : 'لغات')
        : (b.getAttribute('data-track') === 'arabic' ? 'Arabic' : 'Language school');
    });
    group.setAttribute('aria-label', ar ? 'مسار الدراسة' : 'Study track');
  }

  function render(){
    var box = SD.$('catList');
    if(!box) return;
    var d = loadData();
    loadState();
    var g = gradeById(state.grade);
    if(!g) return;
    state.grade = g.id;

    var sel = SD.$('catGrade');
    if(sel){
      sel.innerHTML = '';
      d.grades.forEach(function(x){
        var o = document.createElement('option');
        o.value = x.id;
        o.textContent = (isAr() ? x.name_ar : x.name_en);
        if(x.id === g.id) o.selected = true;
        sel.appendChild(o);
      });
    }
    var seg = SD.$('catTerm');
    if(seg){
      Array.prototype.forEach.call(seg.querySelectorAll('button'), function(b){
        b.setAttribute('aria-pressed', b.getAttribute('data-term') === state.term ? 'true' : 'false');
      });
    }

    var books = termBooks(g, state.term);
    var subjects = subjectsForTrack(g);
    var total = subjects.length;
    var withBook = 0;
    subjects.forEach(function(s){ if(books[s.id]) withBook++; });

    renderTrack();
    paintFields();
    if(SD.$('catPill')) SD.$('catPill').textContent = withBook + ' / ' + total + ' ' + SD.T('books');
    if(SD.$('catSub')) SD.$('catSub').textContent = gname(g) + ' · ' + SD.T(state.term === '1' ? 'Term 1' : 'Term 2') + ' · ' + (d.meta ? (state.term === '1' ? d.meta.term1_year : d.meta.term2_year) : '');

    var note = SD.$('catNote');
    if(note){
      var txt = d.meta ? (isAr() ? d.meta.note_ar : d.meta.note_en) : '';
      note.textContent = txt;
      note.hidden = state.term === '1';
    }

    var q = (state.q || '').toLowerCase();
    box.innerHTML = '';
    var shown = 0;
    TRACKS.forEach(function(tk){
      var list = subjects.filter(function(s){ return s.track === tk && (!q || sname(s).toLowerCase().indexOf(q) >= 0 || s.en.toLowerCase().indexOf(q) >= 0); });
      if(!list.length) return;
      var h = SD.el('div', 'cat-h', trackName(tk) + ' · ' + list.length);
      box.appendChild(h);
      list.forEach(function(s){
        shown++;
        var row = SD.el('div', 'cat-row');
        row.appendChild(SD.el('span', 'nm', sname(s)));
        var tags = SD.el('span', 'tags');
        tags.appendChild(SD.el('span', 'cat-tag lang', LANGTAG[s.lang] || 'AR'));
        var b = books[s.id];
        if(b){
          tags.appendChild(SD.el('span', 'cat-tag', b.mb + ' MB'));
          row.appendChild(tags);
          var a = document.createElement('a');
          a.className = 'cat-open';
          a.href = b.url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = SD.T('Open book') + ' ↗';
          a.title = b.file + (b.note ? ' · ' + (isAr() ? b.note.ar : b.note.en) : '');
          row.appendChild(a);
        } else {
          row.appendChild(tags);
          row.appendChild(SD.el('span', 'cat-miss', SD.T('Not on the server yet')));
        }
        box.appendChild(row);
      });
    });
    if(!shown){
      var e = SD.el('div', 'empty');
      e.appendChild(SD.el('b', '', SD.T('No subject matches that.')));
      box.appendChild(e);
    }
  }

  function addSubjects(){
    var g = gradeById(state.grade);
    if(!g) return;
    var store = SD.read('studydesk.curriculum.v1', { subjects: [] });
    if(!store || !Array.isArray(store.subjects)) store = { subjects: [] };
    var have = {};
    store.subjects.forEach(function(s){ have[String(s.name).trim()] = true; });
    var added = 0;
    subjectsForTrack(g).forEach(function(s){
      var name = sname(s);
      if(have[name]) return;
      store.subjects.push({ id: SD.uid(), name: name, units: [] });
      have[name] = true;
      added++;
    });
    if(!added){ SD.toast(SD.T('These subjects are already in your curriculum')); return; }
    SD.write('studydesk.curriculum.v1', store);
    if(SD.curriculum) SD.curriculum.render();
    if(SD.fillSubjectLists) SD.fillSubjectLists();
    SD.toast(SD.T('Added {n} subjects to your curriculum').replace('{n}', added));
  }

  SD.catalogue = {
    render: render,
    context: function(){
      loadState();
      var g = gradeById(state.grade);
      var termData = g && g.terms ? g.terms[state.term] : null;
      return {
        grade: g ? ({p4:'Primary 4',p5:'Primary 5',p6:'Primary 6',prep1:'Preparatory 1',prep2:'Preparatory 2',prep3:'Preparatory 3',sec1:'Secondary 1',sec2:'Secondary 2'}[g.id] || g.name_en) : 'Secondary 1',
        gradeId: g ? g.id : 'sec1',
        term: 'Term ' + state.term,
        schoolYear: termData && termData.year ? termData.year : ''
      };
    }
  };
  SD.initCatalogue = function(){
    loadData();
    loadState();
    var sel = SD.$('catGrade');
    if(sel) sel.addEventListener('change', function(){ state.grade = sel.value; saveState(); render(); });
    var seg = SD.$('catTerm');
    if(seg) Array.prototype.forEach.call(seg.querySelectorAll('button'), function(b){
      b.addEventListener('click', function(){ state.term = b.getAttribute('data-term'); saveState(); render(); });
    });
    var trackSeg = SD.$('catTrack');
    if(trackSeg) Array.prototype.forEach.call(trackSeg.querySelectorAll('button'), function(b){
      b.addEventListener('click', function(){
        var p = SD.prefs && SD.prefs.get ? SD.prefs.get() : {lang:LANG,theme:'dark',fs:2};
        p.track = b.getAttribute('data-track') === 'arabic' ? 'arabic' : 'languages';
        SD.prefs.set(p);
        render();
        if(SD.intel && SD.intel.render) SD.intel.render();
      });
    });
    var q = SD.$('catSearch');
    if(q) q.addEventListener('input', function(){ state.q = q.value; render(); });
    var add = SD.$('catAdd');
    try {
      new MutationObserver(function(){ paintFields(); }).observe(document.body, { attributes: true, attributeFilter: ['data-theme','class'] });
    } catch(e){}
    if(add) add.addEventListener('click', addSubjects);
    var previousLang = SD.onLangChange;
    SD.onLangChange = function(){ if(previousLang) previousLang(); render(); };
    render();
  };
})();

/* ---- features-pdf.js ---- */
/* ================= PDF timetable import ================= */
(function(){
  var SD = window.SD;
  var CDNS = [
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/',
    'https://unpkg.com/pdfjs-dist@3.11.174/build/'
  ];
  var loading = null;

  function loadPdfJs(){
    if(window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if(loading) return loading;
    loading = new Promise(function(resolve, reject){
      var i = 0;
      function next(){
        if(i >= CDNS.length){ reject(new Error('pdfjs-load')); return; }
        var base = CDNS[i++];
        var s = document.createElement('script');
        s.src = base + 'pdf.min.js';
        s.onload = function(){
          try {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
            resolve(window.pdfjsLib);
          } catch(e){ next(); }
        };
        s.onerror = function(){ next(); };
        document.head.appendChild(s);
      }
      next();
    });
    return loading;
  }

  /* ---------- text clean-up ---------- */
  var DIGITS = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };

  function norm(s){
    return String(s || '')
      .replace(/[٠-٩۰-۹]/g, function(c){ return DIGITS[c] || c; })
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/\u00a0/g, ' ')
      .normalize('NFKC')          /* Arabic presentation forms back to letters */
      .replace(/\u0640/g, '')
      .replace(/[\u064b-\u0652\u0670]/g, '')   /* harakat */
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hasArabic(s){ return /[\u0600-\u06ff]/.test(s); }

  /* a stable key for a word: its letters, sorted, so a swapped pair still matches */
  function letterKey(s){
    return String(s).toLowerCase().replace(/[^\u0621-\u064a\u0660-\u0669a-z]/g, '').split('').sort().join('');
  }
  function lev(a, b){
    a = String(a); b = String(b);
    if(a === b) return 0;
    var m = a.length, n = b.length, prev = [], cur, i, j;
    for(j = 0; j <= n; j++) prev[j] = j;
    for(i = 1; i <= m; i++){
      cur = [i];
      for(j = 1; j <= n; j++){
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  /* tolerate the letter-swaps a PDF text layer makes (ديسمرب for ديسمبر) */
  function fuzzyIndex(word, list){
    var w = String(word || '').toLowerCase().replace(/[^\u0621-\u064aa-z]/g, '');
    if(!w) return -1;
    var i, k = letterKey(w);
    for(i = 0; i < list.length; i++){ if(list[i] === w) return i; }
    for(i = 0; i < list.length; i++){ if(letterKey(list[i]) === k) return i; }
    for(i = 0; i < list.length; i++){
      var d = lev(w, list[i]);
      if(d <= (list[i].length >= 6 ? 2 : 1)) return i;
    }
    return -1;
  }

  var MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  var MONTHS_EN = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  var WEEKDAYS = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  var WEEKDAYS_EN = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  var WEEKDAYS_SHORT = ['sun','mon','tue','tues','wed','thu','thur','thurs','fri','sat'];

  function isWeekdayToken(tok){
    var t = String(tok || '').toLowerCase().replace(/[^\u0621-\u064aa-z]/g, '');
    if(!t) return false;
    if(fuzzyIndex(t, WEEKDAYS_EN) >= 0) return true;
    if(WEEKDAYS_SHORT.indexOf(t) >= 0) return true;
    var bare = t.replace(/^ال/, '');
    if(fuzzyIndex(bare, WEEKDAYS.map(function(w){ return w.replace(/^ال/, ''); })) >= 0) return true;
    return false;
  }

  /* ---------- page text → lines ---------- */
  function pageLines(items){
    var rows = [];
    items.forEach(function(it){
      var str = it.str;
      if(!str || !str.trim()) return;
      rows.push({ x: it.transform[4], y: it.transform[5], s: str, w: it.width || 0 });
    });
    rows.sort(function(a, b){ return b.y - a.y || a.x - b.x; });
    var lines = [], cur = null;
    rows.forEach(function(r){
      if(!cur || Math.abs(cur.y - r.y) > 4){ cur = { y: r.y, items: [r] }; lines.push(cur); }
      else cur.items.push(r);
    });
    return lines.map(function(l){
      var its = l.items.slice().sort(function(a, b){ return a.x - b.x; });
      var parts = [], seps = [], prevEnd = null;
      its.forEach(function(i){
        if(prevEnd !== null){
          var gap = i.x - prevEnd;
          seps.push(gap > 10 ? ' | ' : (gap > 1.2 ? ' ' : ''));
        }
        parts.push(i.s);
        prevEnd = i.x + (i.w || 0);
      });
      /* a PDF writes an Arabic line left to right, so the pieces come back reversed */
      if(parts.length > 1 && hasArabic(parts.join(''))){ parts.reverse(); seps.reverse(); }
      var out = parts[0] || '';
      for(var k = 0; k < seps.length; k++){ out += (seps[k] || '') + (parts[k + 1] || ''); }
      return { y: l.y, text: norm(out) };
    }).filter(function(l){ return l.text; });
  }

  /* ---------- pieces of a timetable ---------- */
  function pad(n){ return (n < 10 ? '0' : '') + n; }

  /* "8 ديسمبر", "8 December", "08/12/2026", "2026-12-08" */
  function findDate(text, yearHint){
    var m = /(\d{4})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})/.exec(text);
    if(m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return { y: +m[1], m: +m[2], d: +m[3], raw: m[0] };
    m = /(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*[\/.]\s*(\d{2,4})/.exec(text);
    if(m){
      var y = +m[3]; if(y < 100) y += 2000;
      if(+m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return { y: y, m: +m[2], d: +m[1], raw: m[0] };
    }
    /* a day number next to a month name, in either language */
    var re = /(\d{1,2})\s*(?:من\s*)?([\u0600-\u06ff]{3,}|[A-Za-z]{3,})/g, mm;
    while((mm = re.exec(text))){
      var mi = fuzzyIndex(mm[2], MONTHS);
      if(mi < 0) mi = fuzzyIndex(mm[2], MONTHS_EN);
      if(mi >= 0 && +mm[1] >= 1 && +mm[1] <= 31) return { y: yearHint, m: mi + 1, d: +mm[1], raw: mm[0] };
    }
    /* "December 8" */
    var re2 = /([A-Za-z]{3,})\s+(\d{1,2})\b/g, m2;
    while((m2 = re2.exec(text))){
      var mi2 = fuzzyIndex(m2[1], MONTHS_EN);
      if(mi2 >= 0 && +m2[2] >= 1 && +m2[2] <= 31) return { y: yearHint, m: mi2 + 1, d: +m2[2], raw: m2[0] };
    }
    return null;
  }

  /* an Arabic PDF sometimes hands back a time with its halves swapped ("30:3" for 3:30) */
  function fixReversedTimes(text){
    return String(text).replace(/(\d{1,2})\s*([:.])\s*(\d{1,2})(?!\d)/g, function(m, a, sep, b){
      var h = +a, mi = +b;
      if(h <= 23 && b.length === 2) return m;            /* already a time */
      var hh = +b, mm = +a;
      if(hh <= 23 && mm <= 59) return pad(hh) + ':' + (mm < 10 ? '0' : '') + mm;
      return m;
    });
  }

  /* every h:mm on the line, with its ص/م or AM/PM marker when it has one */
  function findTimes(text){
    var out = [], re = /(\d{1,2})\s*[:.]\s*(\d{2})(?!\d)\s*([apAP]\.?\s?[mM]\.?|[صم])?/g, m;
    while((m = re.exec(text))){
      var h = +m[1], mi = +m[2], ap = m[3] ? m[3].toLowerCase().replace(/[.\s]/g, '') : '';
      if(h > 23 || mi > 59) continue;
      if(ap){
        if(/^(p|م)/.test(ap)){ if(h < 12) h += 12; }
        else if(/^(a|ص)/.test(ap)){ if(h === 12) h = 0; }
      }
      out.push({ hhmm: pad(h % 24) + ':' + pad(mi), at: m.index, len: m[0].length, marked: !!ap, h: h, mi: mi });
    }
    return out;
  }

  function minutesOf(text){
    var m = /(\d{1,3})\s*(?:دقيقة|دقايق|دقائق|دق|د|min(?:ute)?s?|m)(?![A-Za-z\u0621-\u064a])/i.exec(text);
    if(!m) return null;
    var n = +m[1];
    return (n >= 5 && n <= 600) ? n : null;
  }

  var WEIGHT = { 'تقيل':'heavy','ثقيل':'heavy','heavy':'heavy','متوسط':'medium','medium':'medium','خفيف':'light','light':'light' };

  function cleanLabel(s){
    return norm(s)
      .replace(/^[\s,;:·|•\-–—]+|[\s,;:·|•\-–—]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function splitCells(text){
    return text.split(/\s*[|·•]\s*|\s+[—–]\s+|\t+|\s{3,}/).map(cleanLabel).filter(Boolean);
  }

  function isSessionLabel(s){ return /^(?:ال)?(?:جلسة|جلسه|session|lesson|حصة|حصه)\s*[\d]+$/i.test(cleanLabel(s)); }
  function isCountLine(s){
    var t = cleanLabel(s);
    if(!t) return true;
    if(!/[A-Za-z\u0621-\u064a]/.test(t)) return true;
    /* "6 حصص · 240 دقيقة" — only numbers and unit words */
    var rest = t.replace(/[\d.,:/·|–—-]+/g, ' ').replace(/\b(حصص|حصه|حصة|دقيقة|دقايق|دقائق|دق|د|lessons?|minutes?|min|hours?|h)\b/gi, ' ').trim();
    return rest === '';
  }

  function parseRows(lines, opts){
    var yearHint = opts.year || new Date().getFullYear();
    var defMins = opts.mins || 40;
    var out = [], skipped = [], pending = null, curDate = null, sawDate = false;

    lines.forEach(function(line){
      var text = fixReversedTimes(line.text);
      if(!text) return;

      /* harvest a year from a summary line ("... 2026 ...") */
      var ym = /(20\d{2})/.exec(text);
      if(ym && !findDate(text, yearHint)) yearHint = +ym[1];

      var times = findTimes(text);
      var date = findDate(text, yearHint);

      /* a day heading: "الثلاثاء 8 ديسمبر" or a bare date */
      var cells = splitCells(text);
      var words = cleanLabel(text).split(' ');
      var hasWeekday = cells.some(isWeekdayToken) || words.some(isWeekdayToken);
      var looksLikeHeading = !!date && !times.length && (hasWeekday || words.length <= 4);
      if(looksLikeHeading){
        curDate = date; sawDate = true; pending = null;
        return;
      }

      if(!times.length){
        /* the line under a lesson row is that lesson's title */
        if(pending && !pending.title && !isCountLine(text) && !(date && words.length <= 4)){
          pending.title = cleanLabel(text).slice(0, 160);
          return;
        }
        if(!isCountLine(text)) skipped.push(text);
        return;
      }

      /* a row: it needs a day above it (or a date on the same line) */
      if(date){ curDate = date; sawDate = true; }
      if(!curDate){
        skipped.push(text);
        return;
      }

      var start = times[0].hhmm;
      /* a time with no ص/م that is small is almost always afternoon on a school timetable */
      if(!times[0].marked){
        var h0 = times[0].h;
        if(h0 >= 1 && h0 <= 7) start = pad(h0 + 12) + ':' + times[0].hhmm.slice(3);
      }
      var mins = defMins;
      if(times[1]){
        var a = (+start.slice(0, 2)) * 60 + (+start.slice(3));
        var b = (+times[1].hhmm.slice(0, 2)) * 60 + (+times[1].hhmm.slice(3));
        if(b > a && b - a <= 600) mins = b - a;
      }
      var explicitMins = minutesOf(text);
      if(!times[1] && explicitMins) mins = explicitMins;

      /* what is left once the times, the minutes and the separators are gone */
      var rest = text;
      times.slice().sort(function(x, y){ return y.at - x.at; }).forEach(function(t){
        rest = rest.slice(0, t.at) + ' ' + rest.slice(t.at + t.len);
      });
      rest = rest.replace(/(\d{1,3})\s*(?:دقيقة|دقايق|دقائق|دق|د|min(?:ute)?s?|m)(?![A-Za-z\u0621-\u064a])/i, ' ');
      rest = cleanLabel(rest);

      var parts = splitCells(rest).filter(function(p){ return !isSessionLabel(p) && !isCountLine(p); });
      var w = '';
      if(parts.length > 1 && WEIGHT[parts[parts.length - 1].toLowerCase()]){
        w = WEIGHT[parts.pop().toLowerCase()];
      }
      var subject = parts[0] || '';
      var title = parts.slice(1).join(' · ');
      if(!subject){
        skipped.push(text);
        return;
      }

      var row = {
        date: curDate.y + '-' + pad(curDate.m) + '-' + pad(curDate.d),
        start: start,
        mins: mins,
        subject: subject,
        title: title,
        w: w
      };
      out.push(row);
      pending = (!title) ? row : null;
    });

    return { rows: dedupe(out), skipped: skipped, sawDate: sawDate };
  }

  function dedupe(rows){
    var seen = {}, out = [];
    rows.forEach(function(r){
      var k = r.date + '|' + r.start + '|' + r.subject;
      if(seen[k]) return;
      seen[k] = 1;
      out.push(r);
    });
    out.sort(function(a, b){
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : (a.start < b.start ? -1 : (a.start > b.start ? 1 : 0)));
    });
    return out;
  }

  function toCSV(rows){
    var q = function(v){
      v = String(v === undefined || v === null ? '' : v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return rows.map(function(r){
      var endMin = (+r.start.slice(0, 2)) * 60 + (+r.start.slice(3)) + r.mins;
      var end = pad(Math.floor(endMin / 60) % 24) + ':' + pad(endMin % 60);
      return [r.date, r.start, end, r.subject, r.title, r.w].map(q).join(',');
    }).join('\n');
  }

  function status(msg, pct){
    var el = document.getElementById('impStatus');
    if(el && msg) el.textContent = msg;
    var prog = document.getElementById('impProg');
    if(!prog) return;
    prog.hidden = false;
    var bar = prog.querySelector('i');
    if(bar) bar.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
    if(pct >= 100) prog.hidden = true;
  }
  function progressRow(){
    var prog = document.getElementById('impProg');
    if(prog) return prog;
    prog = document.createElement('div');
    prog.className = 'imp-prog';
    prog.id = 'impProg';
    var bar = document.createElement('div'); bar.className = 'bar2';
    bar.appendChild(document.createElement('i'));
    prog.appendChild(document.createTextNode(SD.T('Reading the PDF') + '…'));
    prog.appendChild(bar);
    var st = document.getElementById('impStatus');
    if(st && st.parentNode) st.parentNode.insertBefore(prog, st);
    return prog;
  }

  SD.parseLines = function(lines, opts){ return parseRows(lines, opts || {}); };
  SD.loadPdfJs = loadPdfJs;

  SD.pdfImport = function(file){
    pdfFile = file;
    var ta = document.getElementById('impText');
    if(!ta) return;
    SD.pdfReport = null;
    progressRow();
    status(SD.T('Reading the PDF') + '…', 6);
    var nameEl = document.getElementById('impFileName');
    if(nameEl) nameEl.textContent = file.name;

    loadPdfJs().then(function(pdfjs){
      var fr = new FileReader();
      fr.onload = function(){
        pdfjs.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function(pdf){
          var pages = [], i = 1;
          function next(){
            if(i > pdf.numPages){ finish(pages); return; }
            status(SD.T('Reading page {n} of {t}').replace('{n}', i).replace('{t}', pdf.numPages), 10 + (80 * i / pdf.numPages));
            pdf.getPage(i).then(function(page){
              page.getTextContent({ normalizeWhitespace: true }).then(function(tc){
                pages = pages.concat(pageLines(tc.items));
                i++;
                next();
              }).catch(function(){ i++; next(); });
            }).catch(function(){ i++; next(); });
          }
          next();
        }).catch(function(){
          status(SD.T('This PDF could not be opened. Try a CSV file instead.'), 100);
          var prog = document.getElementById('impProg'); if(prog) prog.hidden = true;
        });
      };
      fr.onerror = function(){ status(SD.T('That file could not be read.'), 100); };
      fr.readAsArrayBuffer(file);
    }).catch(function(){
      status(SD.T('The PDF reader could not load. Check your connection, or import a CSV file instead.'), 100);
    });
  };

  var pdfFile = null;
  function finish(lines){
    var durEl = document.getElementById('impDur');
    var res = parseRows(lines, { mins: (durEl && +durEl.value) || 40 });
    var ta = document.getElementById('impText');
    var prog = document.getElementById('impProg');
    if(prog) prog.hidden = true;

    if(res.rows.length){
      ta.value = 'date,start,end,subject,lesson,weight\n' + toCSV(res.rows);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      SD.pdfReport = { found: res.rows.length, skipped: res.skipped };
      var msg = SD.T('Found {n} lessons in the PDF. Check the preview, then import.').replace('{n}', res.rows.length);
      if(res.skipped.length) msg += ' ' + SD.T('{n} other lines were not lessons and were left out.').replace('{n}', res.skipped.length);
      status(msg, 100);
      var st = document.getElementById('impStatus');
      if(st) st.textContent = msg;
      return;
    }

    /* nothing recognised: let the import chain try harder before giving up */
    var nameEl = document.getElementById('impFileName');
    if(SD.lastResort){
      SD.lastResort({ name: (nameEl && nameEl.textContent) || 'PDF', lines: lines, file: pdfFile });
      return;
    }
    ta.value = '';
    var prev = document.getElementById('impPreview');
    if(prev){ prev.innerHTML = ''; prev.hidden = true; }
    var ok = document.getElementById('impConfirm');
    if(ok){ ok.disabled = true; ok.textContent = SD.T('Import'); }
    SD.pdfReport = { found: 0, skipped: res.skipped, empty: true };
    var st2 = document.getElementById('impStatus');
    var box = document.getElementById('impErrors');
    if(box){
      box.innerHTML = '';
      box.hidden = false;
      box.appendChild(SD.el('b', '', SD.T('No lessons were found in this PDF')));
      box.appendChild(SD.el('div', '', SD.T('StudyDesk could not find day headings or lesson times in it. If the timetable is a scan or a photo, paste the rows below instead.')));
      res.skipped.slice(0, 8).forEach(function(s){ box.appendChild(SD.el('div', 'imp-sample', s)); });
      if(res.skipped.length > 8) box.appendChild(SD.el('div', 'imp-sample', '…'));
    }
    if(st2) st2.textContent = SD.T('No lessons were recognised automatically.');
  }
})();

/* ---- features-export.js ---- */
/* ================= the timetable as a PDF ================= */
(function(){
  var SD = window.SD;

  function list(){ return (SD.bridge && SD.bridge.lessons) ? SD.bridge.lessons() : []; }
  function ar(){ return !!(SD.lang && SD.lang() === 'ar'); }
  function pad(n){ return (n < 10 ? '0' : '') + n; }
  function num(v){
    var s = String(v === undefined || v === null ? '' : v);
    if(!ar()) return s;
    var map = '٠١٢٣٤٥٦٧٨٩';
    return s.replace(/\d/g, function(d){ return map.charAt(+d); });
  }
  function T(s){ return SD.T(s); }

  function parseISO(iso){
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function timeLabel(hhmm){
    var m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
    if(!m) return hhmm || '';
    var h = +m[1], mi = m[2];
    var ap = h >= 12 ? (ar() ? 'م' : 'PM') : (ar() ? 'ص' : 'AM');
    h = h % 12; if(h === 0) h = 12;
    return num(h) + ':' + num(mi) + ' ' + ap;
  }
  function dayLabel(iso){
    var d = parseISO(iso);
    if(!d) return iso;
    try {
      return d.toLocaleDateString(ar() ? 'ar-EG' : 'en-GB', { weekday:'long', day:'numeric', month:'long' });
    } catch(e){
      return iso;
    }
  }
  function weightWord(w){
    if(w === 'heavy') return T('Heavy');
    if(w === 'light') return T('Light');
    return T('Medium');
  }
  /* "1 lesson", "2 lessons", "6 حصص" */
  function lessonsLabel(n){
    if(ar()){
      if(n === 1) return num(n) + ' حصة';
      if(n === 2) return 'حصتين';
      if(n >= 3 && n <= 10) return num(n) + ' حصص';
      return num(n) + ' حصة';
    }
    return num(n) + ' ' + (n === 1 ? 'lesson' : 'lessons');
  }

  function build(){
    var rows = list().slice();
    if(!rows.length) return null;
    rows.sort(function(a, b){
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : (a.start < b.start ? -1 : (a.start > b.start ? 1 : 0)));
    });

    var byDay = {}, order = [];
    rows.forEach(function(l){
      if(!byDay[l.date]){ byDay[l.date] = []; order.push(l.date); }
      byDay[l.date].push(l);
    });
    order.sort();

    var old = document.getElementById('sdPrint');
    if(old && old.parentNode) old.parentNode.removeChild(old);

    var wrap = document.createElement('div');
    wrap.id = 'sdPrint';
    wrap.setAttribute('dir', ar() ? 'rtl' : 'ltr');
    wrap.setAttribute('lang', ar() ? 'ar' : 'en');

    var totalMin = 0;
    rows.forEach(function(l){ totalMin += (l.mins || 0); });

    var head = document.createElement('header');
    head.className = 'pt-head';
    var h1 = document.createElement('h1');
    h1.textContent = T('Study timetable');
    head.appendChild(h1);

    var sub = document.createElement('p');
    sub.className = 'pt-sub';
    sub.textContent = T('From {a} to {b}').replace('{a}', dayLabel(order[0])).replace('{b}', dayLabel(order[order.length - 1]))
      + ' · ' + lessonsLabel(rows.length)
      + ' · ' + T('{d} days').replace('{d}', num(order.length))
      + ' · ' + T('{m} min').replace('{m}', num(totalMin));
    head.appendChild(sub);

    var have = {};
    rows.forEach(function(l){ if(l.w) have[l.w] = 1; });
    if(have.heavy || have.medium || have.light){
      var legend = document.createElement('p');
      legend.className = 'pt-legend';
      ['heavy', 'medium', 'light'].forEach(function(w){
        if(!have[w]) return;
        var chip = document.createElement('i');
        chip.className = w;
        legend.appendChild(chip);
        legend.appendChild(document.createTextNode(weightWord(w) + '  '));
      });
      head.appendChild(legend);
    }
    wrap.appendChild(head);

    order.forEach(function(date){
      var items = byDay[date];
      var mins = 0;
      items.forEach(function(l){ mins += (l.mins || 0); });

      var day = document.createElement('section');
      day.className = 'pt-day';
      var h2 = document.createElement('h2');
      h2.appendChild(document.createTextNode(dayLabel(date)));
      var meta = document.createElement('span');
      meta.textContent = lessonsLabel(items.length) + ' · ' + T('{m} min').replace('{m}', num(mins));
      h2.appendChild(meta);
      day.appendChild(h2);

      items.forEach(function(l){
        var row = document.createElement('div');
        row.className = 'pt-row';

        var t = document.createElement('b');
        t.className = 'pt-t';
        t.textContent = timeLabel(l.start);
        row.appendChild(t);

        var body = document.createElement('span');
        body.className = 'pt-b';
        var subj = document.createElement('strong');
        subj.textContent = l.subject || l.title || '';
        body.appendChild(subj);
        if(l.title && l.title !== l.subject){
          var ti = document.createElement('em');
          ti.textContent = l.title;
          body.appendChild(ti);
        }
        row.appendChild(body);

        if(l.w){
          var w = document.createElement('i');
          w.className = 'pt-w ' + l.w;
          w.title = weightWord(l.w);
          row.appendChild(w);
        }

        var dur = document.createElement('span');
        dur.className = 'pt-d';
        dur.textContent = T('{m} min').replace('{m}', num(l.mins || 0));
        row.appendChild(dur);

        day.appendChild(row);
      });

      wrap.appendChild(day);
    });

    var foot = document.createElement('p');
    foot.className = 'pt-foot';
    foot.textContent = T('Made with StudyDesk');
    wrap.appendChild(foot);

    document.body.appendChild(wrap);
    return wrap;
  }

  SD.buildPrint = build;

  SD.exportPDF = function(){
    var wrap = build();
    if(!wrap){ SD.toast(T('There is no timetable to export yet. Import one first.')); return false; }
    setTimeout(function(){
      try { window.print(); }
      catch(e){ SD.toast(T('The print window could not open. Try again.')); }
    }, 80);
    return true;
  };

  function init(){
    var btn = document.getElementById('exportBtn');
    if(btn) btn.addEventListener('click', function(e){ e.preventDefault(); SD.exportPDF(); });
    var done = document.getElementById('impExport');
    if(done) done.addEventListener('click', function(e){ e.preventDefault(); SD.exportPDF(); });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* ---- features-chat.js ---- */
/* ================= AI chat: speed + streaming ================= */
(function(){
  var SD = window.SD;
  var CKEY = 'studydesk.ai.cache.v2';
  var warmed = false;
  var inflight = null;

  function cacheGet(k){
    var all = SD.read(CKEY, {}) || {};
    return all[k] || null;
  }
  function cacheSet(k, v){
    var all = SD.read(CKEY, {}) || {};
    all[k] = v;
    var keys = Object.keys(all);
    if(keys.length > 40) delete all[keys[0]];
    SD.write(CKEY, all);
  }

  SD.aiWarm = function(api){
    if(warmed || !api) return;
    warmed = true;
    try { fetch(api, { method: 'GET', cache: 'no-store' }).catch(function(){}); } catch(e){}
  };

  /* what leaves the device on an ordinary turn: the profile only, never notes,
     exam details, the timetable or the task list. Plan requests send their own
     payload, after the student has seen it. */
  function trimContext(ctx){
    if(!ctx) return {};
    return {
      language: ctx.language,
      grade: ctx.grade,
      term: ctx.term,
      subjects: (ctx.subjects || []).slice(0, 12),
      todayLessonCount: (ctx.today || []).length
    };
  }
  SD.chatContextSent = trimContext;

  function parseSSE(chunk, state){
    var parts = chunk.split('\n');
    for(var i = 0; i < parts.length; i++){
      var line = parts[i].trim();
      if(!line || line.indexOf('data:') !== 0) continue;
      var payload = line.slice(5).trim();
      if(payload === '[DONE]') { state.done = true; continue; }
      var obj = null;
      try { obj = JSON.parse(payload); } catch(e){ continue; }
      if(obj.delta) state.text += obj.delta;
      else if(obj.reply) state.text = obj.reply;
      if(Array.isArray(obj.sources) && obj.sources.length) state.sources = obj.sources;
      if(obj.error) state.error = obj.error;
    }
  }

  /* ---- the send path ---- */
  SD.sendChat = function(b){
    if(!b || b.busy()) return;
    var input = b.$('chatInput');
    var text = input ? input.value.trim() : '';
    if(!text) return;
    var log = b.$('chatLog');
    var btn = b.$('chatSend');
    var started = Date.now();

    b.setBusy(true);
    if(btn) btn.disabled = true;
    if(input) input.value = '';

    var history = b.chat.slice(-6).map(function(m){ return { role: m.role, text: String(m.text || '').slice(0, 1200) }; });
    b.chat.push({ role: 'user', text: text });
    b.save();
    b.bubble('user', text);

    var key = text.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 240);
    var cached = cacheGet(key);
    var holder = SD.el('div', 'thinking');
    var dots = SD.el('span', 'dots');
    dots.innerHTML = '<i></i><i></i><i></i>';
    var label = SD.el('span', '', SD.T('Thinking') + '… 0s');
    var stop = SD.el('button', 'stop', SD.T('Stop'));
    stop.type = 'button';
    holder.appendChild(dots); holder.appendChild(label); holder.appendChild(stop);
    log.appendChild(holder);
    log.scrollTop = log.scrollHeight;

    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    inflight = ctrl;
    var ticker = setInterval(function(){
      var s = Math.round((Date.now() - started) / 1000);
      label.textContent = SD.T('Thinking') + '… ' + s + 's' + (s > 9 ? ' · ' + SD.T('almost there') : '');
    }, 400);
    function cancel(){ if(ctrl) ctrl.abort(); }
    stop.addEventListener('click', cancel);
    if(b.setCancel) b.setCancel(cancel);

    function cleanup(){
      clearInterval(ticker);
      if(!b.live || b.live()){ inflight = null; if(b.setCancel) b.setCancel(null); }
      if(holder.parentNode) holder.parentNode.removeChild(holder);
      b.setBusy(false);
      if(btn && (!b.live || b.live())) btn.disabled = false;
    }

    function done(answer, sources, ms){
      cleanup();
      if(b.live && !b.live()) return;
      b.chat.push({ role: 'assistant', text: answer, sources: sources || [] });
      b.save();
      var node = b.bubble('assistant', answer, sources);
      if(node && ms){
        var meta = SD.el('span', 'msg-meta', SD.T('Answered in {s}s').replace('{s}', (ms / 1000).toFixed(1)));
        node.appendChild(meta);
      }
      if(ms && (!b.live || b.live())) cacheSet(key, { reply: answer, sources: sources || [] });
    }

    if(cached){
      setTimeout(function(){ done(cached.reply, cached.sources, 0); }, 120);
      return;
    }

    var body = JSON.stringify({ message: text, history: history, context: trimContext(b.ctx(text)), stream: true });
    fetch(b.api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream, application/json' },
      body: body,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function(res){
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if(ct.indexOf('event-stream') >= 0 && res.body && res.body.getReader){
        var state = { text: '', sources: [], done: false, error: null };
        var bubbleEl = b.bubble('assistant', '');
        if(bubbleEl) bubbleEl.classList.add('streaming');
        if(holder.parentNode) holder.parentNode.removeChild(holder);
        var reader = res.body.getReader();
        var dec = new TextDecoder();
        function pump(){
          return reader.read().then(function(r){
            if(r.done){
              if(bubbleEl) bubbleEl.classList.remove('streaming');
              if(state.error) throw new Error(state.error);
              if(!state.text.trim()) throw new Error(SD.T('The assistant returned an empty reply.'));
              done(state.text.trim(), state.sources, Date.now() - started);
              return;
            }
            parseSSE(dec.decode(r.value, { stream: true }), state);
            if(bubbleEl){ bubbleEl.textContent = state.text; log.scrollTop = log.scrollHeight; }
            return pump();
          });
        }
        return pump();
      }
      return res.text().then(function(raw){
        var data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch(e){}
        if(!res.ok) throw new Error(data.error || ('Request failed (' + res.status + ')'));
        var answer = String(data.reply || '').trim();
        if(!answer) throw new Error(SD.T('The assistant returned an empty reply.'));
        var sources = Array.isArray(data.sources) ? data.sources : [];
        if(b.$('chatStatus')) b.$('chatStatus').textContent = data.ragEnabled ? SD.T('Answers grounded in your curriculum books') : SD.T('General answers · the curriculum index is not set up yet');
        done(answer, sources, Date.now() - started);
      });
    }).catch(function(err){
      if(err && err.name === 'AbortError'){
        cleanup();
        var n = b.bubble('assistant', SD.T('Stopped. Ask again whenever you like.'));
        if(n) n.classList.remove('streaming');
        return;
      }
      cleanup();
      var msg = (err && err.message) ? err.message : SD.T('please try again.');
      var node = b.bubble('assistant', SD.T('Something went wrong: ') + msg);
      if(node){
        var retry = SD.el('button', 'btn quiet sm', SD.T('Try again'));
        retry.type = 'button';
        retry.style.marginTop = '10px';
        retry.addEventListener('click', function(){
          if(input){ input.value = text; SD.sendChat(b); }
        });
        node.appendChild(retry);
      }
    });
  };

  /* ---- JSON helper for the flashcard drafter ---- */
  SD.aiJSON = function(prompt, extra){
    var api = window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat';
    var ctx = { quizGeneration: true, language: SD.lang() === 'ar' ? 'Arabic' : 'English' };
    try {
      if(SD.catalogue && SD.catalogue.context){
        var cur = SD.catalogue.context() || {};
        if(cur.grade) ctx.grade = cur.grade;
        if(cur.term) ctx.term = cur.term;
        if(cur.schoolYear) ctx.schoolYear = cur.schoolYear;
      }
    } catch(e){}
    if(!ctx.grade) ctx.grade = 'Secondary 1';
    if(!ctx.term) ctx.term = 'Term 1';
    if(extra) Object.keys(extra).forEach(function(k){ ctx[k] = extra[k]; });
    return fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: prompt, history: [], context: ctx })
    }).then(function(r){
      return r.text().then(function(raw){
        var data = {};
        try { data = JSON.parse(raw); } catch(e){}
        if(!r.ok) throw new Error(data.error || ('Request failed (' + r.status + ')'));
        var text = String(data.reply || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
        var first = text.indexOf('{'), last = text.lastIndexOf('}');
        if(first >= 0 && last > first) text = text.slice(first, last + 1);
        try { return JSON.parse(text); }
        catch(e){
          /* a sentence is an answer, not a crash: hand it back as prose */
          var prose = String(data.reply || '').trim();
          if(prose && !/^[\[{]/.test(prose)){
            var pe = new Error(prose);
            pe.prose = prose;
            pe.notice = data.notice || '';
            throw pe;
          }
          throw new Error(SD.T('The AI reply was not valid JSON.'));
        }
      });
    });
  };
})();

/* ---- features-app.js ---- */
/* ================= app bootstrap ================= */
(function(){
  var SD = window.SD;

  function bridgeLessons(){
    return (SD.bridge && SD.bridge.lessons) ? SD.bridge.lessons() : [];
  }
  SD.lessons = bridgeLessons;

  SD.onShow = function(id){
    if(id === 'flashcards') SD.cards.render();
    if(id === 'exams') SD.exams.render();
    if(id === 'notes') SD.notes.render();
    if(id === 'curriculum'){ SD.curriculum.render(); if(SD.catalogue) SD.catalogue.render(); }
    if(id === 'chat') SD.aiWarm(window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat');
    if(id === 'calendar' || id === 'overview') SD.fillSubjectLists();
  };
  SD.onLangChange = function(){
    if(SD.refreshFocusLabel) SD.refreshFocusLabel();
    SD.cards.render(); SD.exams.render(); SD.notes.render(); SD.curriculum.render();
    if(SD.catalogue) SD.catalogue.render();
    SD.fillSubjectLists();
  };

  /* ---- import modal: PDF support + default lesson length ---- */
  /* a dropped file takes the same path as a picked one */
  function wireDrop(zone){
    var input = document.getElementById('impFile');
    if(!zone || !input || zone.getAttribute('data-wired')) return;
    zone.setAttribute('data-wired', '1');
    var depth = 0;

    function send(f){
      if(!f) return;
      if(SD.bridge && SD.bridge.importFile) SD.bridge.importFile(f);
      else if(SD.handleImportFile) SD.handleImportFile(f);
    }

    zone.addEventListener('click', function(e){
      if(e.target && e.target.closest && e.target.closest('label,button,a')) return;
      input.click();
    });
    zone.addEventListener('keydown', function(e){
      if(e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){
        e.preventDefault();
        input.click();
      }
    });

    ['dragenter', 'dragover'].forEach(function(type){
      zone.addEventListener(type, function(e){
        e.preventDefault();
        e.stopPropagation();
        if(e.dataTransfer){ try { e.dataTransfer.dropEffect = 'copy'; } catch(err){} }
        if(type === 'dragenter') depth++;
        zone.classList.add('drag');
      });
    });
    zone.addEventListener('dragleave', function(e){
      e.preventDefault();
      e.stopPropagation();
      depth = Math.max(0, depth - 1);
      if(!depth) zone.classList.remove('drag');
    });
    zone.addEventListener('drop', function(e){
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      zone.classList.remove('drag');
      var dt = e.dataTransfer;
      var f = dt && dt.files && dt.files[0];
      if(f) send(f);
    });

    /* a drop that misses the zone must not navigate away from the app */
    ['dragover', 'drop'].forEach(function(type){
      document.addEventListener(type, function(e){
        var ov = document.getElementById('impOverlay');
        if(!ov || ov.hidden) return;
        if(zone.contains(e.target)) return;
        e.preventDefault();
      }, false);
    });
  }

  function patchImport(){
    var file = document.getElementById('impFile');
    if(file) file.setAttribute('accept', '.pdf,.csv,.json,.txt,application/pdf,text/csv,application/json,text/plain');

    var intro = document.querySelector('#impOverlay .modal-head p');
    if(intro) intro.textContent = SD.T('Drop your timetable in once and the calendar fills itself. Choose a PDF, CSV or JSON file, or paste the rows below.');

    var drop = document.querySelector('#impOverlay .drop');
    if(!drop){
      var host = document.querySelector('#impOverlay .imp-file');
      if(host && host.parentNode){
        var d = document.createElement('div');
        d.className = 'drop';
        d.id = 'impDrop';
        var b = document.createElement('b');
        b.textContent = SD.T('PDF, CSV or JSON');
        var s = document.createElement('span');
        s.textContent = SD.T('Drop your timetable PDF and StudyDesk reads the lessons out of it. You see every row before anything is imported.');
        var hint = document.createElement('span');
        hint.className = 'drop-hint';
        hint.textContent = SD.T('Drop a file here, or tap to choose one');
        d.setAttribute('role', 'button');
        d.setAttribute('tabindex', '0');
        d.appendChild(b); d.appendChild(s); d.appendChild(hint);
        host.parentNode.insertBefore(d, host);
      }
    }
    wireDrop(document.getElementById('impDrop') || document.querySelector('#impOverlay .drop'));
    if(!document.getElementById('impDur')){
      var row = document.createElement('div');
      row.className = 'dur-row';
      var lab = document.createElement('label');
      lab.setAttribute('for', 'impDur');
      lab.textContent = SD.T('If the PDF gives only a start time, use');
      var inp = document.createElement('input');
      inp.className = 'field'; inp.id = 'impDur'; inp.type = 'number'; inp.min = '5'; inp.max = '240'; inp.value = '40';
      var tail = document.createElement('span');
      tail.textContent = SD.T('minutes per lesson');
      row.appendChild(lab); row.appendChild(inp); row.appendChild(tail);
      var list = document.getElementById('impPreview');
      if(list && list.parentNode) list.parentNode.insertBefore(row, list);
    }
  }

  SD.init = function(){
    SD.initShell();
    SD.initI18n();
    patchImport();
    SD.initCards();
    SD.initExams();
    SD.initNotes();
    SD.initCurriculum();
    if(SD.initCatalogue) SD.initCatalogue();
    SD.fillSubjectLists();

    var fab = document.getElementById('aiFab');
    if(fab) fab.addEventListener('click', function(){
      SD.aiWarm(window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat');
    });

    /* the overview "Upcoming exams" panel now shows real data */
    SD.exams.render();
    var h = (location.hash || '').slice(1);
    if(h) SD.onShow(h);
  };

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ SD.init(); });
  else SD.init();
})();
/* ===== 04-block.js ===== */
/* StudyDesk micro-interactions layer.
   Ten high-craft transitions, each wired to where it genuinely fits.
   Every one falls back to an instant change under reduced motion. */
(function(){
  var SD = window.SD || {};
  var doc = document;
  var MQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var FINE = window.matchMedia ? window.matchMedia('(hover:hover) and (pointer:fine)') : null;
  function reduce(){ return !!(MQ && MQ.matches); }
  function fine(){ return !!(FINE && FINE.matches); }
  function $(id){ return doc.getElementById(id); }
  function T(s){ return SD.T ? SD.T(s) : s; }
  function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }

  /* 1. tab pill glide: leading edge moves first, trailing edge catches up */
  function navPill(){
    var nav = $('nav');
    if(!nav || nav.querySelector('.nav-pill')) return;
    var pill = doc.createElement('span');
    pill.className = 'nav-pill';
    pill.setAttribute('aria-hidden', 'true');
    nav.appendChild(pill);
    var first = true;
    function place(){
      var a = nav.querySelector('a.active');
      if(!a){ return; }
      nav.classList.add('nav-pill-ready');
      var instant = reduce() || first;
      if(instant) pill.style.transition = 'none';
      pill.style.left = a.offsetLeft + 'px';
      pill.style.width = a.offsetWidth + 'px';
      first = false;
      if(instant){ void pill.offsetWidth; pill.style.transition = ''; }
    }
    place();
    var mo = new MutationObserver(place);
    Array.prototype.forEach.call(nav.querySelectorAll('a'), function(a){
      mo.observe(a, { attributes: true, attributeFilter: ['class'] });
    });
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);
    if(doc.fonts && doc.fonts.ready) doc.fonts.ready.then(place).catch(function(){});
    var prev = SD.onShow;
    /* Measuring the active tab forces layout of the page that was just
       rebuilt. Do it after the frame the tap is waiting for, so the switch
       paints first and the pill catches up a moment later. */
    var placeTimer = 0;
    function placeLater(){
      if(placeTimer) return;
      placeTimer = setTimeout(function(){ placeTimer = 0; place(); }, 90);
    }
    SD.onShow = function(id){ if(prev) prev(id); placeLater(); };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){ if(prevLang) prevLang(); setTimeout(place, 40); setTimeout(place, 300); };
    try {
      new MutationObserver(place).observe(doc.documentElement, { attributes: true, attributeFilter: ['dir', 'lang'] });
    } catch(e){}
    setTimeout(place, 400);
    setTimeout(place, 1200);
  }

  /* 2. toggle squash: the knob stretches as it slides, lands round */
  function langSwitch(){
    var b = $('langBtn');
    if(!b || !b.parentNode) return;
    if(b.parentNode.classList && b.parentNode.classList.contains('lang-sw')) return;
    var wrap = doc.createElement('span');
    wrap.className = 'lang-sw';
    b.parentNode.insertBefore(wrap, b);
    wrap.appendChild(b);
    var knob = doc.createElement('span');
    knob.className = 'knob';
    knob.setAttribute('aria-hidden', 'true');
    wrap.appendChild(knob);
    function paint(animate){
      var ar = doc.documentElement.getAttribute('lang') === 'ar';
      var w = wrap.clientWidth, kw = knob.offsetWidth || 26;
      var x = ar ? Math.max(3, w - kw - 3) : 3;
      b.style.padding = ar ? '0 30px 0 8px' : '0 8px 0 30px';
      if(!animate || reduce()){
        knob.style.transition = 'none';
        knob.style.transform = 'translateX(' + x + 'px)';
        void knob.offsetWidth;
        knob.style.transition = '';
        return;
      }
      var from = parseFloat((knob.style.transform.match(/-?\d+(\.\d+)?/) || [3])[0]) || 0;
      var dir = x > from ? 1 : -1;
      knob.classList.add('squash');
      knob.style.transform = 'translateX(' + (from + dir * 4) + 'px)';
      setTimeout(function(){
        knob.style.transform = 'translateX(' + x + 'px)';
        setTimeout(function(){ knob.classList.remove('squash'); }, 150);
      }, 130);
    }
    b.addEventListener('click', function(){ setTimeout(function(){ paint(true); }, 0); });
    window.addEventListener('resize', function(){ paint(false); });
    var prev = SD.onLangChange;
    SD.onLangChange = function(){ if(prev) prev(); paint(false); setTimeout(function(){ paint(false); }, 60); };
    paint(false);
    setTimeout(function(){ paint(false); }, 300);
  }

  /* 2b. term switch thumb, same squash on a segmented control */
  function termSwitch(){
    var seg = $('catTerm');
    if(!seg || seg.querySelector('.cat-thumb')) return;
    var thumb = doc.createElement('span');
    thumb.className = 'cat-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    seg.insertBefore(thumb, seg.firstChild);
    var first = true;
    function place(){
      var on = seg.querySelector('button[aria-pressed="true"]');
      if(!on) return;
      var instant = reduce() || first;
      if(instant) thumb.style.transition = 'none';
      thumb.style.width = on.offsetWidth + 'px';
      thumb.style.left = on.offsetLeft + 'px';
      thumb.style.opacity = '1';
      first = false;
      if(instant){ void thumb.offsetWidth; thumb.style.transition = ''; }
    }
    Array.prototype.forEach.call(seg.querySelectorAll('button'), function(b){
      new MutationObserver(place).observe(b, { attributes: true, attributeFilter: ['aria-pressed'] });
      b.addEventListener('click', function(){ setTimeout(place, 0); });
    });
    window.addEventListener('resize', place);
    seg.__place = place;
    place();
    setTimeout(place, 300);
  }

  /* 3. magnetic primary button: the button leans to the cursor, label leans further */
  function magnetic(){
    if(!fine() || reduce()) return;
    var STR = 7;
    function label(b){
      if(b.__lbl && b.contains(b.__lbl)) return b.__lbl;
      var s = b.querySelector('span');
      if(!s && !b.hasAttribute('data-i18n')){
        var hasEl = false, i;
        for(i = 0; i < b.childNodes.length; i++){ if(b.childNodes[i].nodeType === 1) hasEl = true; }
        if(!hasEl && b.firstChild){
          s = doc.createElement('span');
          while(b.firstChild) s.appendChild(b.firstChild);
          b.appendChild(s);
        }
      }
      if(!s) return null;
      b.__lbl = s;
      s.classList.add('btn-lbl');
      return s;
    }
    function move(e){
      var b = e.target && e.target.closest ? e.target.closest('.btn.solid') : null;
      if(!b || b.disabled || b.classList.contains('is-bar')) return;
      var r = b.getBoundingClientRect();
      var dx = clamp(((e.clientX - r.left) / r.width - .5) * 2 * STR, -STR, STR);
      var dy = clamp(((e.clientY - r.top) / r.height - .5) * 2 * STR * .6, -STR, STR);
      b.classList.add('mag');
      b.style.setProperty('--mx', dx.toFixed(1) + 'px');
      b.style.setProperty('--my', dy.toFixed(1) + 'px');
      label(b);
    }
    function leave(e){
      var b = e.target && e.target.closest ? e.target.closest('.btn.solid') : null;
      if(!b) return;
      b.style.setProperty('--mx', '0px');
      b.style.setProperty('--my', '0px');
    }
    doc.addEventListener('pointermove', move, { passive: true });
    doc.addEventListener('pointerout', leave, { passive: true });
  }

  /* 5. skeleton handoff: the shimmer itself hands over to the content */
  function pageHandoff(){
    var prev = SD.onShow;
    SD.onShow = function(id){
      if(prev) prev(id);
      var page = $('p-' + id);
      if(!page) return;
      var band = page.querySelector(':scope > .sk-band');
      if(!band){
        band = doc.createElement('span');
        band.className = 'sk-band';
        band.setAttribute('aria-hidden', 'true');
        band.appendChild(doc.createElement('i'));
        page.appendChild(band);
      }
      page.classList.remove('is-in');
      band.classList.remove('run');
      void page.offsetWidth;
      page.classList.add('is-in');
      if(!reduce()) band.classList.add('run');
      clearTimeout(page.__inT);
      page.__inT = setTimeout(function(){
        page.classList.remove('is-in');
        band.classList.remove('run');
      }, reduce() ? 0 : 800);
    };
    var first = doc.querySelector('.page.on');
    if(first && !reduce()){
      first.classList.add('is-in');
      setTimeout(function(){ first.classList.remove('is-in'); }, 500);
    }
  }

  /* 5b. curriculum library: skeleton rows, then rows fade through the shimmer */
  function catSkeleton(){
    var list = $('catList'), seg = $('catTerm'), grade = $('catGrade');
    if(!list) return;
    function skeleton(){
      var box = doc.createElement('div');
      box.className = 'cat-sk';
      for(var i = 0; i < 6; i++) box.appendChild(doc.createElement('i'));
      list.innerHTML = '';
      list.appendChild(box);
    }
    function reveal(){
      list.classList.add('revealing');
      setTimeout(function(){ list.classList.remove('revealing'); }, 700);
    }
    function defer(run){
      if(reduce()){ run(); return; }
      skeleton();
      setTimeout(function(){ run(); reveal(); }, 210);
    }
    if(seg){
      seg.addEventListener('click', function(e){
        var b = e.target && e.target.closest ? e.target.closest('button[data-term]') : null;
        if(!b || b.__pass) return;
        e.stopPropagation();
        e.preventDefault();
        defer(function(){ b.__pass = true; b.click(); b.__pass = false; });
      }, true);
    }
    if(grade){
      grade.addEventListener('change', function(e){
        if(grade.__pass) return;
        e.stopPropagation();
        var v = grade.value;
        defer(function(){
          grade.__pass = true;
          grade.value = v;
          grade.dispatchEvent(new Event('change'));
          grade.__pass = false;
        });
      }, true);
    }
    var add = $('catAdd');
    if(add) add.addEventListener('click', function(){ setTimeout(reveal, 40); });
  }

  /* 6. button to progress: the button becomes the bar, then turns back */
  function barMorph(btn, done){
    if(!btn) return;
    if(reduce()){ done(); return; }
    btn.classList.add('is-bar');
    btn.style.setProperty('--p', '0');
    var t0 = performance.now(), dur = 620;
    function step(t){
      var k = clamp((t - t0) / dur, 0, 1);
      btn.style.setProperty('--p', String(Math.round(k * 100)));
      if(k < 1){ requestAnimationFrame(step); return; }
      btn.classList.add('done');
      setTimeout(function(){
        done();
        setTimeout(function(){
          btn.classList.remove('is-bar', 'done');
          btn.style.setProperty('--p', '0');
        }, 60);
      }, 140);
    }
    requestAnimationFrame(step);
  }
  function chatProgress(){
    var b = $('chatSend');
    if(!b || b.__bar) return;
    b.__bar = true;
    var on = false;
    new MutationObserver(function(){
      if(b.disabled && !on){
        on = true;
        if(reduce()) return;
        b.classList.add('is-bar', 'indet');
        b.style.setProperty('--p', '0');
      } else if(!b.disabled && on){
        on = false;
        if(!b.classList.contains('is-bar')) return;
        b.classList.remove('indet');
        b.classList.add('done');
        setTimeout(function(){
          b.classList.remove('is-bar', 'done');
          b.style.setProperty('--p', '0');
        }, 420);
      }
    }).observe(b, { attributes: true, attributeFilter: ['disabled'] });
  }

  /* 2. hold to confirm: press and hold, release early and it drains back */
  function holdify(b){
    if(!b || b.__hold) return;
    b.__hold = true;
    b.setAttribute('data-hold', '');
    var fill = doc.createElement('span');
    fill.className = 'hold-fill';
    fill.setAttribute('aria-hidden', 'true');
    b.insertBefore(fill, b.firstChild);
    var raf = 0, t0 = 0, HOLD = 900;
    b.__armed = false;
    b.__reset = function(){
      cancelAnimationFrame(raf);
      b.classList.remove('is-holding', 'is-armed');
      fill.style.width = '0%';
    };
    function tick(t){
      var k = clamp((t - t0) / HOLD, 0, 1);
      fill.style.width = (k * 100) + '%';
      if(k < 1){ raf = requestAnimationFrame(tick); return; }
      b.__armed = true;
      b.classList.remove('is-holding');
      b.classList.add('is-armed');
    }
    function down(e){
      if(e.button !== undefined && e.button !== 0) return;
      if(reduce()) return;
      b.__armed = false;
      b.classList.add('is-holding');
      fill.style.width = '0%';
      t0 = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    }
    function up(){
      if(b.__armed) return;
      cancelAnimationFrame(raf);
      b.classList.remove('is-holding');
      fill.style.width = '0%';
    }
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('keydown', function(e){
      if(e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){
        b.__armed = true;
        b.classList.add('is-armed');
      }
    });
  }

  function holdToConfirm(){
    /* Deleting used to need a 900 ms press on the button. On a phone that reads
       as a dead button: the X lights up and nothing happens, and with reduced
       motion on the hold never armed at all, so delete was impossible. A tap
       now asks once in a dialog and then deletes. */
    var prevShow = SD.onShow;
    SD.onShow = function(id){ if(prevShow) prevShow(id); };

    /* one capture-phase gate: no destructive click lands without the hold */
    doc.addEventListener('click', function(e){
      var t = e.target;
      if(!t || !t.closest) return;
      var hold = t.closest('button.iconbtn.danger, button.btn.danger, #noteDelete, [data-hold]');
      if(hold){
        if(hold.__armed){ hold.__armed = false; if(hold.__reset) hold.__reset(); return; }
        if(hold.__ok) return;
        var zone = hold.closest('#cardGrid, #examList, #examPast, #noteList, #cardEditor, #examEditor, #noteEditor, #cardReviewPanel, #tasks, #todayRows, #dayRows');
        if(!zone && !hold.hasAttribute('data-hold')) return;
        e.preventDefault();
        e.stopPropagation();
        var name = hold.getAttribute('aria-label') || hold.title || '';
        SD.dialog({
          title: SD.T('Delete this?'),
          message: (name ? name + ' — ' : '') + SD.T('This cannot be undone.'),
          confirm: SD.T('Delete'),
          cancel: SD.T('Keep it'),
          danger: true
        }).then(function(ok){
          if(!ok) return;
          hold.__ok = true;
          hold.click();
          setTimeout(function(){ hold.__ok = false; }, 800);
        });
        return;
      }
      var bar = t.closest('#impConfirm, #cardSave');
      if(bar){
        if(bar.__pass || bar.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        barMorph(bar, function(){
          bar.__pass = true;
          bar.click();
          bar.__pass = false;
        });
      }
    }, true);
  }

  /* 7a. origin-aware theme menu: it grows out of the button you pressed */
  function themeOrigin(){
    var btn = $('themeBtn');
    if(!btn) return;
    btn.addEventListener('click', function(){
      var m = $('themeMenu');
      if(!m) return;
      if(m.hidden){ m.classList.remove('is-open'); return; }
      m.style.transformOrigin = (doc.documentElement.getAttribute('dir') === 'rtl') ? 'top left' : 'top right';
      m.classList.remove('is-open');
      void m.offsetWidth;
      m.classList.add('is-open');
    });
    doc.addEventListener('click', function(e){
      var m = $('themeMenu');
      if(m && !m.hidden && e.target && e.target.closest && !e.target.closest('#themeMenu') && !e.target.closest('#themeBtn')){
        m.classList.remove('is-open');
      }
    }, true);
  }

  /* 7b. origin-aware subject filter: a real menu, grown from its trigger */
  function subjectFilter(){
    var sel = $('cardFilter');
    if(!sel || sel.__sf) return;
    sel.__sf = true;
    var wrap = doc.createElement('span');
    wrap.className = 'sfilter';
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.style.display = 'none';
    sel.setAttribute('tabindex', '-1');
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'sfilter-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    var val = doc.createElement('span'); val.className = 'val';
    var car = doc.createElement('span'); car.className = 'car'; car.textContent = '▾';
    btn.appendChild(val); btn.appendChild(car);
    wrap.insertBefore(btn, sel);
    var menu = doc.createElement('div');
    menu.className = 'sfilter-menu';
    menu.id = 'cardFilterMenu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    doc.body.appendChild(menu);
    function current(){ return sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : T('All subjects'); }
    function paint(){
      val.textContent = current();
      btn.setAttribute('aria-label', T('Filter by subject') + ': ' + current());
      menu.innerHTML = '';
      Array.prototype.forEach.call(sel.options, function(o){
        var b = doc.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', o.value === sel.value ? 'true' : 'false');
        var s = doc.createElement('span'); s.textContent = o.text;
        var tk = doc.createElement('span'); tk.className = 'tk'; tk.textContent = '✓';
        b.appendChild(s); b.appendChild(tk);
        b.addEventListener('click', function(){ pick(o.value); });
        menu.appendChild(b);
      });
    }
    function pick(v){
      sel.value = v;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      paint();
      close();
      btn.focus();
    }
    function open(){
      paint();
      var r = btn.getBoundingClientRect();
      menu.hidden = false;
      var w = Math.max(190, r.width);
      menu.style.minWidth = w + 'px';
      var mh = menu.offsetHeight;
      var top = r.bottom + 8;
      if(top + mh > window.innerHeight - 12) top = Math.max(12, r.top - mh - 8);
      var left = doc.documentElement.getAttribute('dir') === 'rtl' ? r.right - w : r.left;
      menu.style.top = Math.round(top) + 'px';
      menu.style.left = Math.round(clamp(left, 10, window.innerWidth - w - 10)) + 'px';
      menu.style.transformOrigin = doc.documentElement.getAttribute('dir') === 'rtl' ? 'top right' : 'top left';
      menu.classList.remove('is-open');
      void menu.offsetWidth;
      menu.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
      var f = menu.querySelector('[aria-selected="true"]') || menu.firstChild;
      if(f && f.focus) f.focus();
    }
    function close(){
      menu.hidden = true;
      menu.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    }
    btn.addEventListener('click', function(e){
      e.preventDefault();
      if(menu.hidden) open(); else close();
    });
    btn.addEventListener('keydown', function(e){
      if(e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' '){ e.preventDefault(); open(); }
    });
    menu.addEventListener('keydown', function(e){
      var items = Array.prototype.slice.call(menu.querySelectorAll('button'));
      var i = items.indexOf(doc.activeElement);
      if(e.key === 'ArrowDown'){ e.preventDefault(); if(items[i + 1]) items[i + 1].focus(); }
      else if(e.key === 'ArrowUp'){ e.preventDefault(); if(items[i - 1]) items[i - 1].focus(); else btn.focus(); }
      else if(e.key === 'Escape'){ e.preventDefault(); close(); btn.focus(); }
      else if(e.key === 'Tab'){ close(); }
    });
    doc.addEventListener('click', function(e){
      if(menu.hidden) return;
      if(e.target && e.target.closest && (e.target.closest('#cardFilterMenu') || e.target.closest('.sfilter'))) return;
      close();
    }, true);
    window.addEventListener('scroll', function(){ if(!menu.hidden) close(); }, true);
    new MutationObserver(function(){ paint(); }).observe(sel, { childList: true });
    paint();
  }

  /* 8. search expand: the icon unrolls into the field, then slides aside */
  function searchExpand(){
    ['noteSearch', 'catSearch'].forEach(function(id){
      var inp = $(id);
      if(!inp || inp.__sx) return;
      inp.__sx = true;
      var wrap = doc.createElement('span');
      wrap.className = 'sx';
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'sx-btn';
      b.setAttribute('aria-label', T('Search'));
      b.setAttribute('aria-expanded', 'false');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>';
      wrap.insertBefore(b, inp);
      function setOpen(on){
        wrap.classList.toggle('open', on);
        b.setAttribute('aria-expanded', on ? 'true' : 'false');
      }
      b.addEventListener('click', function(e){
        e.preventDefault();
        setOpen(true);
        inp.focus();
      });
      inp.addEventListener('focus', function(){ setOpen(true); });
      inp.addEventListener('blur', function(){
        setTimeout(function(){ if(!inp.value.trim()) setOpen(false); }, 140);
      });
      inp.addEventListener('keydown', function(e){
        if(e.key !== 'Escape') return;
        if(inp.value){ inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); return; }
        inp.blur();
        setOpen(false);
      });
      if(inp.value.trim()) setOpen(true);
    });
  }

  /* 9. velocity tilt: the card swings with how fast you drag it */
  function cardTilt(){
    var face = $('cardFace'), btns = $('cardBtns');
    if(!face || !btns || face.__tilt) return;
    face.__tilt = true;
    var sx = 0, sy = 0, lx = 0, lt = 0, vx = 0, dx = 0, active = false, decided = false;
    function rate(dir){
      var list = btns.querySelectorAll('button');
      if(!list.length) return;
      var target = list.length === 1 ? list[0] : (dir > 0 ? list[1] : list[0]);
      face.classList.add('swiped');
      face.style.setProperty('--tx', (dir > 0 ? 1 : -1) * 320 + 'px');
      face.style.setProperty('--rot', (dir > 0 ? 16 : -16) + 'deg');
      setTimeout(function(){
        face.classList.remove('swiped');
        face.style.setProperty('--tx', '0px');
        face.style.setProperty('--rot', '0deg');
        target.click();
      }, 190);
    }
    function spring(){
      face.classList.remove('dragging');
      face.style.setProperty('--tx', '0px');
      face.style.setProperty('--rot', '0deg');
    }
    face.addEventListener('pointerdown', function(e){
      if(reduce()) return;
      if(e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; lx = sx; lt = performance.now();
      vx = 0; dx = 0; active = true; decided = false;
    });
    face.addEventListener('pointermove', function(e){
      if(!active) return;
      var mx = e.clientX - sx, my = e.clientY - sy;
      if(!decided){
        if(Math.abs(mx) < 7 && Math.abs(my) < 7) return;
        if(Math.abs(my) > Math.abs(mx)){ active = false; return; }
        decided = true;
        face.classList.add('dragging');
        try { face.setPointerCapture(e.pointerId); } catch(err){}
      }
      var now = performance.now(), dt = Math.max(1, now - lt);
      vx = (e.clientX - lx) / dt;
      lx = e.clientX; lt = now;
      dx = mx;
      var rot = clamp(dx / 14, -15, 15) + clamp(vx * 16, -11, 11);
      face.style.setProperty('--tx', dx + 'px');
      face.style.setProperty('--rot', rot.toFixed(2) + 'deg');
    });
    function end(){
      if(!active && !decided) return;
      active = false;
      if(!decided) return;
      decided = false;
      var far = Math.abs(dx) > 78 || Math.abs(vx) > 0.5;
      if(far && Math.abs(dx) > 24){ rate(dx > 0 ? 1 : -1); return; }
      spring();
    }
    face.addEventListener('pointerup', end);
    face.addEventListener('pointercancel', end);
    face.addEventListener('lostpointercapture', function(){ if(decided) end(); });
  }

  /* 10. liquid heart: the good mark fills like a glass, sloshes, settles */
  function liquidHeart(){
    var btns = $('cardBtns');
    if(!btns || btns.__liq) return;
    btns.__liq = true;
    function wrap(b){
      if(b.classList.contains('liquid')) return;
      b.classList.add('liquid');
      var liq = doc.createElement('span');
      liq.className = 'liq';
      liq.setAttribute('aria-hidden', 'true');
      var lv = doc.createElement('i');
      lv.className = 'lv';
      liq.appendChild(lv);
      b.insertBefore(liq, b.firstChild);
      b.addEventListener('click', function(e){
        if(b.__pass || reduce()) return;
        e.preventDefault();
        e.stopPropagation();
        b.classList.add('filling');
        setTimeout(function(){
          b.__pass = true;
          b.click();
          b.__pass = false;
          b.classList.remove('filling');
        }, 740);
      }, true);
    }
    function scan(){
      Array.prototype.forEach.call(btns.querySelectorAll('button'), function(b){
        if(b.classList.contains('solid') && b.textContent.trim() === T('Good')) wrap(b);
      });
    }
    new MutationObserver(scan).observe(btns, { childList: true });
    scan();
  }

  function init(){
    if(SD.i18n && SD.i18n.dict){
      SD.i18n.dict['Search'] = SD.i18n.dict['Search'] || 'بحث';
      SD.i18n.dict['Filter by subject'] = SD.i18n.dict['Filter by subject'] || 'فلترة حسب المادة';
    }
    function safe(fn){ try { fn(); } catch(err){ if(window.console) console.warn('mic', err); } }
    safe(navPill);
    safe(langSwitch);
    safe(termSwitch);
    safe(magnetic);
    safe(pageHandoff);
    safe(catSkeleton);
    safe(chatProgress);
    safe(holdToConfirm);
    safe(themeOrigin);
    safe(subjectFilter);
    safe(searchExpand);
    safe(cardTilt);
    safe(liquidHeart);
    /* keep the moving parts aligned after a language flip or a resize */
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){
      if(prevLang) prevLang();
      setTimeout(function(){
        var seg = $('catTerm');
        if(seg && seg.__place) seg.__place();
      }, 80);
    };
    window.addEventListener('resize', function(){
      var seg = $('catTerm');
      if(seg && seg.__place) seg.__place();
    });
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  } else {
    setTimeout(init, 0);
  }
})();
/* ===== 05-block.js ===== */
/* ================================================================
   StudyDesk component layer — behaviour
   Tooltips, dialogs, focus traps, field validation, toast kinds,
   keyboard menus, keyboard calendar. Built on the page's own SD
   helpers; no framework, no external requests.
   ================================================================ */
(function(){
  var SD = window.SD;
  if(!SD) return;
  var doc = document;
  var MQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduce(){ return !!(MQ && MQ.matches); }
  function $(id){ return doc.getElementById(id); }
  function T(s){ return SD.T ? SD.T(s) : s; }
  function el(tag, cls, text){ var n = doc.createElement(tag); if(cls) n.className = cls; if(text != null) n.textContent = text; return n; }
  function isAr(){ return doc.documentElement.getAttribute('dir') === 'rtl'; }

  /* ---- new strings, Arabic included so a language flip covers them ---- */
  var AR = {
    'Dark gold':'ذهبي غامق',
    'Nocturne':'ليلي',
    'Paper':'ورقي',
    'Signal':'إشارة',
    'Aurora':'شفق',
    'Sand':'رملي',
    'Forest':'غابة',
    'Bloom':'وردي',
    'Write the question first.':'اكتب السؤال الأول.',
    'Add the answer too.':'اكتب الإجابة كمان.',
    'Pick or type a subject.':'اختار أو اكتب المادة.',
    'Choose the exam date.':'اختار تاريخ الامتحان.',
    'Add a title or some text.':'اكتب عنوان أو نص.',
    'Give the subject a name.':'اكتب اسم المادة.',
    'Type what you need to do.':'اكتب المهمة الأول.',
    'Pick a subject for the lesson.':'اختار مادة للحصة.',
    'Delete subject':'امسح المادة',
    'Delete this subject?':'تمسح المادة دي؟',
    'This removes the subject, its units and every lesson inside it. This cannot be undone.':'هيمسح المادة ووحداتها وكل الدروس اللي جواها. مش هينفع ترجع.',
    'Delete':'امسح',
    'Cancel':'إلغاء',
    'Restore this backup?':'ترجّع النسخة دي؟',
    'Stores in this backup will replace those in this workspace. Signed-in changes will sync to your other devices.':'البيانات اللي في النسخة دي هتستبدل اللي عندك في مساحة مذاكرتك. لو مسجّل دخول، التغييرات هتظهر على أجهزتك التانية.',
    'Restore':'رجّع',
    'Close dialog':'اقفل',
    'Search':'بحث',
    'Filter by subject':'فلترة حسب المادة'
  };
  if(SD.i18n && SD.i18n.dict){ for(var k in AR){ if(!SD.i18n.dict[k]) SD.i18n.dict[k] = AR[k]; } }
  if(SD.i18n && SD.i18n.rules){
    SD.i18n.rules.push([/^(\d+) min$/, '$1 دقيقة']);
    SD.i18n.rules.push([/^(\d+) min left$/, 'باقي $1 دقيقة']);
  }

  /* ================= tooltips ================= */
  var tip = null, tipTimer = 0, tipTarget = null;
  function tipText(t){
    return t.getAttribute('aria-label') || t.getAttribute('data-tip') || t.getAttribute('title') || '';
  }
  function placeTip(t){
    var r = t.getBoundingClientRect();
    tip.style.left = '0px'; tip.style.top = '0px';
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var left = r.left + r.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    var top = r.bottom + 8;
    if(top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }
  function showTip(t){
    var txt = tipText(t);
    if(!txt) return;
    if(!tip){
      tip = el('div', 'tip');
      tip.setAttribute('role', 'tooltip');
      tip.id = 'sdTip';
      doc.body.appendChild(tip);
    }
    tip.textContent = txt;
    tipTarget = t;
    t.__prevDesc = t.getAttribute('aria-describedby');
    t.setAttribute('aria-describedby', 'sdTip');
    placeTip(t);
    tip.classList.add('on');
  }
  function hideTip(){
    clearTimeout(tipTimer); tipTimer = 0;
    if(tip) tip.classList.remove('on');
    if(tipTarget){
      if(tipTarget.__prevDesc) tipTarget.setAttribute('aria-describedby', tipTarget.__prevDesc);
      else tipTarget.removeAttribute('aria-describedby');
      tipTarget = null;
    }
  }
  function tipCandidates(){
    return 'button[aria-label],button[title],a[title],.iconbtn,.ghost.icon,.fs-btn,.x,.sx-btn';
  }
  function markTip(t){
    if(!t || t.__tip) return;
    t.__tip = true;
    if(!t.getAttribute('aria-label') && t.getAttribute('title')) t.setAttribute('aria-label', t.getAttribute('title'));
    if(t.hasAttribute('title')){ t.setAttribute('data-tip', ''); t.removeAttribute('title'); }
    t.setAttribute('data-tippable', '');
  }
  function markAll(){
    Array.prototype.forEach.call(doc.querySelectorAll(tipCandidates()), markTip);
  }
  function initTooltips(){
    markAll();
    var queued = false;
    new MutationObserver(function(){
      if(queued) return;
      queued = true;
      setTimeout(function(){ queued = false; markAll(); }, 120);
    }).observe(doc.body, { childList: true, subtree: true });
    doc.addEventListener('pointerover', function(e){
      if(e.pointerType === 'touch') return;
      var t = e.target && e.target.closest ? e.target.closest('[data-tippable]') : null;
      if(!t) return;
      clearTimeout(tipTimer);
      tipTimer = setTimeout(function(){ showTip(t); }, 420);
    }, true);
    doc.addEventListener('pointerout', function(e){
      var t = e.target && e.target.closest ? e.target.closest('[data-tippable]') : null;
      if(t) hideTip();
    }, true);
    doc.addEventListener('focusin', function(e){
      var t = e.target && e.target.closest ? e.target.closest('[data-tippable]') : null;
      if(t && t.matches(':focus-visible')) showTip(t);
    });
    doc.addEventListener('focusout', hideTip);
    doc.addEventListener('keydown', function(e){ if(e.key === 'Escape') hideTip(); }, true);
    window.addEventListener('scroll', hideTip, true);
  }

  /* ================= focus trap + overlay plumbing ================= */
  function focusables(root){
    var sel = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    return Array.prototype.filter.call(root.querySelectorAll(sel), function(n){
      return n.offsetWidth || n.offsetHeight || n.getClientRects().length;
    });
  }
  var openCount = 0;
  function lockScroll(on){
    openCount = Math.max(0, openCount + (on ? 1 : -1));
    doc.body.classList.toggle('has-overlay', openCount > 0);
  }
  function trapOverlay(ov){
    if(ov.__trap) return;
    var prev = doc.activeElement;
    var closeSel = ov.getAttribute('data-close-sel') || '#impClose, .x';
    function onKey(e){
      if(e.key === 'Escape'){
        e.preventDefault();
        var x = ov.querySelector(closeSel);
        if(x){ x.click(); }
        else { ov.hidden = true; }
        return;
      }
      if(e.key !== 'Tab') return;
      var f = focusables(ov);
      if(!f.length){ e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && (doc.activeElement === first || doc.activeElement === ov)){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && doc.activeElement === last){ e.preventDefault(); first.focus(); }
    }
    ov.__trap = { prev: prev, onKey: onKey };
    ov.addEventListener('keydown', onKey);
    lockScroll(true);
    var box = ov.querySelector('.dlg, .modal') || ov;
    if(!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
    setTimeout(function(){ if(!ov.hidden){ try { box.focus({ preventScroll: true }); } catch(e){} } }, 30);
  }
  function untrapOverlay(ov){
    if(!ov.__trap) return;
    ov.removeEventListener('keydown', ov.__trap.onKey);
    var prev = ov.__trap.prev;
    ov.__trap = null;
    lockScroll(false);
    if(prev && prev.focus && doc.contains(prev)){ try { prev.focus({ preventScroll: true }); } catch(e){} }
  }
  function watchOverlays(){
    var queued = false;
    function scan(){
      queued = false;
      Array.prototype.forEach.call(doc.querySelectorAll('.overlay'), function(ov){
        if(!ov.hidden && !ov.__trap) trapOverlay(ov);
        else if(ov.hidden && ov.__trap) untrapOverlay(ov);
      });
    }
    var mo = new MutationObserver(function(){
      if(queued) return;
      queued = true;
      requestAnimationFrame(scan);
    });
    mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    scan();
  }

  /* ================= on-screen keyboard =================
     The open dialog lives inside the visual viewport, so the keyboard cannot
     cover it, and the field being typed in is scrolled clear of the footer. */
  function keepDialogsInView(){
    var root = doc.documentElement, vv = window.visualViewport;
    function openOverlay(){
      var list = doc.querySelectorAll('.overlay'), i;
      for(i = 0; i < list.length; i++){ if(!list[i].hidden) return list[i]; }
      return null;
    }
    function reveal(){
      var ov = openOverlay();
      if(!ov) return;
      var a = doc.activeElement;
      if(!a || a === doc.body || !ov.contains(a)) return;
      if(!/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
      var box = ov.querySelector('.modal, .dlg');
      if(!box) return;
      var foot = box.querySelector('.modal-foot, .dlg-foot');
      var r = a.getBoundingClientRect(), b = box.getBoundingClientRect();
      var limit = foot ? Math.min(b.bottom, foot.getBoundingClientRect().top) : b.bottom;
      var gap = 16;
      if(r.bottom > limit - gap) box.scrollTop += (r.bottom - limit + gap);
      else if(r.top < b.top + gap) box.scrollTop -= (b.top + gap - r.top);
    }
    function sync(){
      var ov = openOverlay();
      if(!ov){
        root.style.removeProperty('--sd-vvh');
        root.style.removeProperty('--sd-vvtop');
        return;
      }
      root.style.setProperty('--sd-vvh', Math.round(vv ? vv.height : window.innerHeight) + 'px');
      root.style.setProperty('--sd-vvtop', Math.round(vv ? vv.offsetTop : 0) + 'px');
      reveal();
    }
    function settle(){ sync(); setTimeout(sync, 260); }
    if(vv){
      vv.addEventListener('resize', settle);
      vv.addEventListener('scroll', sync);
    }
    window.addEventListener('resize', settle);
    doc.addEventListener('focusin', function(e){
      if(e.target && e.target.closest && e.target.closest('.overlay')) settle();
    });
    doc.addEventListener('focusout', function(){ setTimeout(sync, 150); });
    try { new MutationObserver(sync).observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] }); } catch(e){}
    sync();
  }

  /* ================= dialogs ================= */
  function dialog(opts){
    opts = opts || {};
    return new Promise(function(resolve){
      var ov = el('div', 'overlay');
      ov.setAttribute('data-close-sel', '.dlg-x');
      var box = el('div', 'dlg' + (opts.danger ? ' danger' : ''));
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      var tid = 'dlgTitle' + Math.random().toString(36).slice(2, 8);
      box.setAttribute('aria-labelledby', tid);

      var head = el('div', 'dlg-head');
      if(opts.icon !== null){
        head.appendChild(el('span', 'dlg-med', opts.icon || (opts.danger ? '!' : '✦')));
      }
      var copy = el('div', 'dlg-copy');
      var h = el('h2', '', opts.title || '');
      h.id = tid;
      copy.appendChild(h);
      if(opts.message){
        var msg = el('p', '', opts.message);
        msg.id = tid + 'Msg';
        box.setAttribute('aria-describedby', msg.id);
        copy.appendChild(msg);
      }
      head.appendChild(copy);
      var x = el('button', 'x dlg-x', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', T('Close dialog'));
      head.appendChild(x);
      box.appendChild(head);

      if(opts.body){
        var body = el('div', 'dlg-body');
        if(typeof opts.body === 'string') body.textContent = opts.body;
        else body.appendChild(opts.body);
        box.appendChild(body);
      }

      var foot = el('div', 'dlg-foot');
      var cancel = el('button', 'btn quiet', opts.cancel || T('Cancel'));
      cancel.type = 'button';
      var ok = el('button', 'btn ' + (opts.danger ? 'solid danger' : 'solid'), opts.confirm || T('Delete'));
      ok.type = 'button';
      foot.appendChild(cancel);
      foot.appendChild(ok);
      box.appendChild(foot);
      ov.appendChild(box);

      var done = false;
      function finish(v){
        if(done) return;
        done = true;
        if(reduce()){ ov.remove(); untrapOverlay(ov); resolve(v); return; }
        ov.classList.add('closing');
        setTimeout(function(){ ov.remove(); untrapOverlay(ov); resolve(v); }, 160);
      }
      x.addEventListener('click', function(){ finish(false); });
      cancel.addEventListener('click', function(){ finish(false); });
      ok.addEventListener('click', function(){ finish(true); });
      ov.addEventListener('click', function(e){ if(e.target === ov) finish(false); });

      doc.body.appendChild(ov);
      trapOverlay(ov);
      setTimeout(function(){ ok.focus({ preventScroll: true }); }, 40);
    });
  }
  SD.dialog = dialog;

  /* ================= field validation ================= */
  var GROUPS = [
    { btn: 'taskAdd', fields: [{ id: 'taskTitle', msg: 'Type what you need to do.' }] },
    { btn: 'cardSave', fields: [{ id: 'cardFront', msg: 'Write the question first.' }, { id: 'cardBack', msg: 'Add the answer too.' }] },
    { btn: 'examSave', fields: [{ id: 'examSubject', msg: 'Pick or type a subject.' }, { id: 'examDate', msg: 'Choose the exam date.' }] },
    { btn: 'noteSave', any: ['noteTitle', 'noteBody'], fields: [{ id: 'noteTitle', msg: 'Add a title or some text.' }] },
    { btn: 'currSave', fields: [{ id: 'currName', msg: 'Give the subject a name.' }] },
    { btn: 'privSave', fields: [{ id: 'privSubject', msg: 'Pick a subject for the lesson.' }] }
  ];
  var byBtn = {};
  function errNode(f){
    var id = 'err-' + f.id;
    var n = $(id);
    if(!n){
      n = el('p', 'ferr');
      n.id = id;
      n.setAttribute('role', 'alert');
      f.insertAdjacentElement('afterend', n);
    }
    return n;
  }
  function mark(f, msg){
    f.setAttribute('aria-invalid', 'true');
    f.setAttribute('aria-required', 'true');
    var n = errNode(f);
    n.textContent = T(msg);
    if(!f.getAttribute('aria-describedby')) f.setAttribute('aria-describedby', n.id);
  }
  function clear(f){
    f.removeAttribute('aria-invalid');
    var n = $('err-' + f.id);
    if(n) n.textContent = '';
  }
  function fieldEmpty(f){
    if(f.type === 'checkbox') return !f.checked;
    return !String(f.value || '').trim();
  }
  function validate(group){
    var bad = [];
    (group.fields || []).forEach(function(rule){
      var f = $(rule.id);
      if(!f) return;
      var empty = fieldEmpty(f);
      if(group.any){
        var filled = group.any.some(function(id){ var x = $(id); return x && !fieldEmpty(x); });
        if(filled){ clear(f); return; }
      }
      if(empty){ mark(f, rule.msg); bad.push(f); } else clear(f);
    });
    return bad;
  }
  function initValidation(){
    GROUPS.forEach(function(g){ byBtn[g.btn] = g; });
    Array.prototype.forEach.call(doc.querySelectorAll('input,textarea,select'), function(f){
      if(!f.id) return;
      f.addEventListener('input', function(){ if(f.getAttribute('aria-invalid') === 'true') clear(f); });
    });
    /* required markers, driven by the rules above */
    GROUPS.forEach(function(g){
      (g.fields || []).forEach(function(rule){
        var f = $(rule.id);
        if(!f) return;
        var lab = doc.querySelector('label[for="' + rule.id + '"]');
        if(lab) lab.setAttribute('data-required', '');
        if(!f.hasAttribute('aria-required')) f.setAttribute('aria-required', 'true');
      });
    });
    /* one gate ahead of every save handler: window capture runs first */
    window.addEventListener('click', function(e){
      var t = e.target;
      if(!t || !t.closest) return;
      var b = t.closest('button, a');
      if(!b || !b.id || !byBtn[b.id]) return;
      var bad = validate(byBtn[b.id]);
      if(!bad.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      var f = bad[0];
      if(!reduce()){ f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake'); }
      try { f.focus({ preventScroll: true }); } catch(err){ f.focus(); }
      if(f.scrollIntoView) f.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' });
    }, true);
    /* clearing on cancel so a reopened editor starts clean */
    ['cardCancel', 'examCancel', 'noteCancel', 'currCancel', 'privCancel'].forEach(function(id){
      var b = $(id);
      if(b) b.addEventListener('click', function(){
        var g = { cardCancel: 'cardSave', examCancel: 'examSave', noteCancel: 'noteSave', currCancel: 'currSave', privCancel: 'privSave' }[id];
        var grp = byBtn[g];
        if(!grp) return;
        (grp.fields || []).forEach(function(r){ var f = $(r.id); if(f) clear(f); });
      });
    });
  }

  /* ================= toast kinds ================= */
  function initToast(){
    var t = $('toast');
    if(!t) return;
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    SD.toast = function(msg, kind){
      var k = kind === 'err' || kind === 'ok' ? kind : '';
      t.className = 'toast' + (k ? ' ' + k : '');
      t.innerHTML = '';
      var i = el('span', 'ti', k === 'err' ? '!' : (k === 'ok' ? '✓' : '✦'));
      i.setAttribute('aria-hidden', 'true');
      t.appendChild(i);
      t.appendChild(el('span', '', msg));
      t.setAttribute('role', k === 'err' ? 'alert' : 'status');
      t.classList.add('show');
      clearTimeout(t._tm);
      t._tm = setTimeout(function(){ t.classList.remove('show'); }, 4200);
    };
  }

  /* ================= theme menu: keyboard + aria ================= */
  function initThemeMenu(){
    var btn = $('themeBtn');
    if(!btn) return;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    function menu(){ return $('themeMenu'); }
    function items(){ var m = menu(); return m ? Array.prototype.slice.call(m.querySelectorAll('button')) : []; }
    function openState(){
      var m = menu();
      var on = !!(m && !m.hidden);
      btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      return on;
    }
    function place(){
      var m = menu();
      if(!m || m.hidden) return;
      var r = btn.getBoundingClientRect();
      var w = m.offsetWidth || 224, h = m.offsetHeight || 0;
      var left = isAr() ? r.left : r.right - w;
      left = Math.max(10, Math.min(left, window.innerWidth - w - 10));
      var top = r.bottom + 8;
      if(h && top + h > window.innerHeight - 10) top = Math.max(10, r.top - h - 8);
      m.style.position = 'fixed';
      m.style.left = Math.round(left) + 'px';
      m.style.right = 'auto';
      m.style.top = Math.round(top) + 'px';
      m.style.transformOrigin = isAr() ? 'top right' : 'top left';
    }
    var mm = menu();
    if(mm){
      new MutationObserver(function(){ openState(); place(); })
        .observe(mm, { attributes: true, attributeFilter: ['hidden'] });
    }
    new MutationObserver(openState).observe(btn, { attributes: true, attributeFilter: ['aria-expanded'] });
    window.addEventListener('resize', place);
    function focusItem(dir){
      var list = items();
      if(!list.length) return;
      var cur = list.indexOf(doc.activeElement);
      var i = cur < 0 ? (dir > 0 ? 0 : list.length - 1) : (cur + dir + list.length) % list.length;
      list[i].focus();
    }
    btn.addEventListener('keydown', function(e){
      if(e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      e.preventDefault();
      if(!openState()) btn.click();
      setTimeout(function(){
        var list = items();
        var checked = list.filter(function(b){ return b.getAttribute('aria-checked') === 'true'; })[0];
        (e.key === 'ArrowUp' && list.length ? list[list.length - 1] : (checked || list[0]) || btn).focus();
      }, 30);
    });
    doc.addEventListener('keydown', function(e){
      var m = menu();
      if(!m) return;
      var inside = m.contains(doc.activeElement) || doc.activeElement === btn;
      if(m.hidden && !inside) return;
      var list = items();
      var i = list.indexOf(doc.activeElement);
      if(e.key === 'ArrowDown'){ e.preventDefault(); focusItem(1); }
      else if(e.key === 'ArrowUp'){ e.preventDefault(); focusItem(-1); }
      else if(e.key === 'Home'){ e.preventDefault(); if(list[0]) list[0].focus(); }
      else if(e.key === 'End'){ e.preventDefault(); if(list[list.length - 1]) list[list.length - 1].focus(); }
      else if(e.key === 'Escape'){ e.preventDefault(); m.hidden = true; btn.focus(); }
      else if(e.key === 'Tab'){ m.hidden = true; }
    }, true);
  }

  /* ================= calendar: keyboard reachable days ================= */
  function initCalendar(){
    var grid = $('calGrid');
    if(!grid) return;
    function label(cell){
      var key = cell.getAttribute('data-date');
      var d = new Date(key + 'T00:00:00');
      var loc = isAr() ? 'ar-EG' : 'en-GB';
      var txt;
      try { txt = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
      catch(e){ txt = key; }
      var n = cell.querySelectorAll('i.les').length;
      if(n) txt += ' · ' + n + ' ' + T(n === 1 ? 'lesson' : 'lessons');
      return txt;
    }
    function decorate(){
      var cells = Array.prototype.slice.call(grid.querySelectorAll('.d'));
      cells.forEach(function(c){
        if(c.__kb) return;
        c.__kb = true;
        c.setAttribute('role', 'button');
        c.setAttribute('tabindex', '-1');
        c.setAttribute('aria-label', label(c));
        if(c.classList.contains('today')) c.setAttribute('aria-current', 'date');
        c.setAttribute('aria-pressed', c.classList.contains('sel') ? 'true' : 'false');
        c.addEventListener('keydown', function(e){
          var i = cells.indexOf(c), to = -1;
          if(e.key === 'ArrowRight') to = i + 1;
          else if(e.key === 'ArrowLeft') to = i - 1;
          else if(e.key === 'ArrowDown') to = i + 7;
          else if(e.key === 'ArrowUp') to = i - 7;
          else if(e.key === 'Home') to = i - (i % 7);
          else if(e.key === 'End') to = i - (i % 7) + 6;
          else if(e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){
            e.preventDefault(); c.click(); return;
          }
          if(to < 0 || to >= cells.length) return;
          e.preventDefault();
          grid.__focusNext = true;
          cells[to].click();
        });
      });
      var sel = grid.querySelector('.d.sel') || grid.querySelector('.d.today');
      cells.forEach(function(c){ c.setAttribute('tabindex', c === sel ? '0' : '-1'); });
      if(grid.__focusNext && sel){ grid.__focusNext = false; sel.focus(); }
    }
    new MutationObserver(decorate).observe(grid, { childList: true });
    grid.addEventListener('click', function(){ grid.__focusNext = grid.__focusNext || false; });
    decorate();
  }

  /* ================= the floating AI button: present or not =================
     Docking is gone. Measured at 390 it hid the button for most of the scroll
     on every list page (overview 10/10 samples, curriculum 12/13), which is a
     worse outcome than the overlap it was meant to prevent. What stays is the
     check that the button exists at all: the old init bailed silently when the
     button was not there yet, so a dead feature sat here unnoticed for a day. */
  (function(){
    var tries = 0;
    function look(){
      if(document.getElementById('aiFab')){
        document.documentElement.setAttribute('data-fab-dock', 'present');
        return;
      }
      if(tries++ < 20){ setTimeout(look, 250); return; }
      document.documentElement.setAttribute('data-fab-dock', 'missing');
      try { console.warn('[StudyDesk] floating AI button never appeared'); } catch(e){}
    }
    look();
  })();

  /* ================= busy: the AI draft button while it waits ================= */
  function initAiBusy(){
    var ai = $('cardAiBtn');
    if(!ai || !SD.aiJSON || SD.aiJSON.__wrapped) return;
    var orig = SD.aiJSON;
    function wrap(){
      var p = orig.apply(this, arguments);
      ai.setAttribute('aria-busy', 'true');
      var off = function(){ ai.removeAttribute('aria-busy'); };
      if(p && p.then) p.then(off, off); else off();
      return p;
    }
    wrap.__wrapped = true;
    SD.aiJSON = wrap;
  }

  /* ================= init ================= */
  function init(){
    function safe(fn, name){ try { fn(); } catch(e){ if(window.console) console.warn('cmp:' + name, e); } }
    safe(watchOverlays, 'overlays');
    safe(keepDialogsInView, 'dialogViewport');
    safe(initTooltips, 'tooltips');
    safe(initValidation, 'validation');
    safe(initToast, 'toast');
    safe(initThemeMenu, 'themeMenu');
    safe(initCalendar, 'calendar');
    safe(initAiBusy, 'aiBusy');
    /* after a language flip the tooltips and markers need a refresh */
    var prev = SD.onLangChange;
    SD.onLangChange = function(){
      if(prev) prev();
      setTimeout(function(){
        hideTip();
        Array.prototype.forEach.call(doc.querySelectorAll('[data-tippable]'), function(t){
          if(t.hasAttribute('title')){ t.setAttribute('data-tip', ''); t.removeAttribute('title'); }
        });
      }, 60);
    };
  }
  if(doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 06-block.js ===== */
/* ---- features-lessons-seed.js ---- */
/* ================= ready-made lessons from the ministry books ================= */
(function(){
  var SD = window.SD;
  var DATA = null, INDEX = null;

  function data(){
    if(DATA) return DATA;
    var n = {textContent: window.__SD_RAW('lessonsSeed')};
    try { DATA = JSON.parse(n.textContent); } catch(e){ DATA = { meta:{}, subjects:{}, not_parsed:[] }; }
    return DATA;
  }
  function norm(s){
    return String(s || '').toLowerCase()
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[ؤئ]/g, 'ء').replace(/ـ/g, '')
      .replace(/[^\u0600-\u06ffa-z0-9]+/g, ' ').trim();
  }
  function index(){
    if(INDEX) return INDEX;
    INDEX = {};
    var d = data();
    Object.keys(d.subjects || {}).forEach(function(id){
      var s = d.subjects[id];
      [id, s.name_en, s.name_ar].forEach(function(k){ if(k) INDEX[norm(k)] = id; });
    });
    return INDEX;
  }
  function match(name){ var i = index(); return i[norm(name)] || null; }
  function countLessons(s){
    var n = 0;
    (s.units || []).forEach(function(u){ n += (u.lessons || []).length; });
    return n;
  }
  function unitsFor(id){
    var s = data().subjects[id];
    if(!s) return null;
    return (s.units || []).map(function(u){
      return {
        id: SD.uid(),
        name: u.name,
        lessons: (u.lessons || []).map(function(t){ return { id: SD.uid(), title: t, done: false }; })
      };
    });
  }
  function store(){
    var s = SD.read('studydesk.curriculum.v1', { subjects: [] });
    if(!s || !Array.isArray(s.subjects)) s = { subjects: [] };
    return s;
  }
  /* fill every subject of his that has no lessons yet and that we have a book for */
  function fill(quiet){
    var s = store(), n = 0;
    s.subjects.forEach(function(sub){
      if(sub.seedSource) return;
      if(countLessons(sub) > 0) return;
      var id = match(sub.name);
      if(!id) return;
      var units = unitsFor(id);
      if(!units || !units.length) return;
      sub.units = units;
      sub.seedSource = 'sec1-t1';
      n++;
    });
    if(n){
      SD.write('studydesk.curriculum.v1', s);
      if(SD.curriculum) SD.curriculum.render();
      if(SD.fillSubjectLists) SD.fillSubjectLists();
      paint();
      if(!quiet) SD.toast(SD.T('Filled the lessons for {n} subjects').replace('{n}', n));
    }
    return n;
  }
  /* add every Secondary 1 subject of the ministry catalogue, then fill what we parsed */
  function addGrade(){
    var node = {textContent: window.__SD_RAW('catalogueData')};
    var cat = null;
    try { cat = JSON.parse(node.textContent); } catch(e){ cat = null; }
    if(!cat) return 0;
    var g = null;
    (cat.grades || []).forEach(function(x){ if(x.id === 'sec1') g = x; });
    if(!g) return 0;
    var ar = SD.lang && SD.lang() === 'ar';
    var s = store();
    var have = {};
    s.subjects.forEach(function(x){ have[norm(x.name)] = true; });
    var added = 0;
    (g.subjects || []).forEach(function(sub){
      var name = ar ? sub.ar : sub.en;
      if(have[norm(name)]) return;
      s.subjects.push({ id: SD.uid(), name: name, units: [] });
      have[norm(name)] = true;
      added++;
    });
    if(added) SD.write('studydesk.curriculum.v1', s);
    var filled = fill(true);
    if(SD.curriculum) SD.curriculum.render();
    if(SD.fillSubjectLists) SD.fillSubjectLists();
    paint();
    SD.toast(SD.T('Added {n} subjects, {m} with their lessons').replace('{n}', added).replace('{m}', filled));
    return added;
  }
  function stats(){
    var d = data();
    var parsed = Object.keys(d.subjects || {}).length;
    var total = (d.meta && d.meta.catalogue_subjects) || parsed;
    return { parsed: parsed, total: total, missing: (d.not_parsed || []).length };
  }

  /* ---------- panel on the curriculum page ---------- */
  function paint(){
    var host = document.getElementById('seedPanel');
    if(!host) return;
    var d = data(), st = stats();
    var ar = SD.lang && SD.lang() === 'ar';
    var sub = document.getElementById('seedSub');
    if(sub) sub.textContent = SD.T('{p} of {t} subjects come with their lessons already filled, read from the ministry book of that subject.')
      .replace('{p}', st.parsed).replace('{t}', st.total);
    var pill = document.getElementById('seedPill');
    if(pill) pill.textContent = st.parsed + ' / ' + st.total;

    var list = document.getElementById('seedList');
    if(!list) return;
    list.innerHTML = '';
    Object.keys(d.subjects || {}).forEach(function(id){
      var s = d.subjects[id];
      var n = 0;
      (s.units || []).forEach(function(u){ n += (u.lessons || []).length; });
      var t = SD.el('span', 'seed-tag', (ar ? s.name_ar : s.name_en) + ' · ' + n);
      t.title = SD.T('Read from') + ' ' + s.book;
      list.appendChild(t);
    });
    (d.not_parsed || []).forEach(function(s){
      var t = SD.el('span', 'seed-tag miss', (ar ? s.name_ar : s.name_en));
      t.title = ar ? s.reason_ar : s.reason_en;
      list.appendChild(t);
    });
  }

  SD.seed = { data: data, fill: fill, addGrade: addGrade, match: match, unitsFor: unitsFor, paint: paint, stats: stats };

  function boot(){
    paint();
    var add = document.getElementById('seedAdd');
    if(add) add.addEventListener('click', addGrade);
    var f = document.getElementById('seedFill');
    if(f) f.addEventListener('click', function(){
      var n = fill(false);
      if(!n) SD.toast(SD.T('Nothing to fill: add a subject first, or its book is not parsed yet.'));
    });
    /* the catalogue's own button adds empty subjects: fill them right after it runs */
    var catAdd = document.getElementById('catAdd');
    if(catAdd) catAdd.addEventListener('click', function(){ setTimeout(function(){ fill(true); }, 0); });
    var currSave = document.getElementById('currSave');
    if(currSave) currSave.addEventListener('click', function(){ setTimeout(function(){ fill(true); }, 0); });
    fill(true);
    var prevShow = SD.onShow;
    SD.onShow = function(id){
      if(prevShow) prevShow(id);
      if(id === 'curriculum'){ fill(true); paint(); }
    };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){
      if(prevLang) prevLang();
      paint();
    };
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(boot, 0); });
  else setTimeout(boot, 0);
})();

/* ---- features-planner.js ---- */
/* ================= study planner: local data, consent, preview, apply ================= */
(function(){
  var SD = window.SD;
  var API = window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat';
  var S = null, ov = null, busy = false;

  function T(k){ return SD.T(k); }
  function el(t, c, x){ return SD.el(t, c, x); }
  function $(id){ return document.getElementById(id); }
  function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
  function num(v, d){ var n = parseInt(String(v == null ? '' : v).replace(/[^\d-]/g, ''), 10); return isNaN(n) ? d : n; }
  function addDays(iso, n){ var d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return SD.iso(d); }
  function hhmm(mins){ var h = Math.floor(mins / 60), m = mins % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function dayName(iso){
    var d = new Date(iso + 'T00:00:00');
    try { return d.toLocaleDateString(SD.lang() === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); }
    catch(e){ return iso; }
  }

  /* ---------- local data ---------- */
  function lessonsOf(sub){
    var out = [];
    (sub.units || []).forEach(function(u){
      (u.lessons || []).forEach(function(l){ if(!l.done && l.title) out.push(l.title); });
    });
    return out;
  }
  function mySubjects(){
    var subs = (SD.curriculum && SD.curriculum.list()) || [];
    var out = [];
    subs.forEach(function(s){
      var ls = lessonsOf(s);
      if(ls.length) out.push({ name: s.name, lessons: ls });
    });
    return out;
  }
  function futureExams(){
    var list = (SD.exams && SD.exams.list()) || [];
    var today = SD.iso(new Date());
    return list.filter(function(e){ return e && e.date && e.date >= today; })
      .map(function(e){ return { subject: e.subject || T('Exam'), date: e.date }; })
      .sort(function(a, b){ return a.date < b.date ? -1 : 1; });
  }
  function busyMap(){
    var map = {}, lessons = (SD.lessons && SD.lessons()) || [], today = SD.iso(new Date());
    lessons.forEach(function(l){ if(l.date && l.date >= today) map[l.date] = (map[l.date] || 0) + (l.mins || 0); });
    return map;
  }

  /* ---------- overlay ---------- */
  function open(opts){
    opts = opts || {};
    var subs = mySubjects();
    S = {
      step: 'setup',
      days: clamp(opts.days || 10, 1, 30),
      mins: 90,
      start: SD.iso(new Date()),
      subjects: subs,
      selected: subs.map(function(s){ return s.name; }),
      exams: futureExams(),
      includeExams: true,
      busy: busyMap(),
      plan: null,
      source: '',
      note: '',
      error: ''
    };
    S.end = addDays(S.start, S.days - 1);
    if(!ov) build();
    paint();
    return S;
  }
  function build(){
    ov = el('div', 'overlay');
    ov.setAttribute('data-close-sel', '.dlg-x');
    var box = el('div', 'dlg plan');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'planTitle');
    ov.appendChild(box);
    ov.addEventListener('click', function(e){ if(e.target === ov) close(); });
    document.body.appendChild(ov);
  }
  function close(){
    if(ov){ ov.remove(); ov = null; }
    S = null; busy = false;
  }
  function head(box, title, sub){
    var h = el('div', 'dlg-head');
    h.appendChild(el('span', 'dlg-med', '✦'));
    var c = el('div', 'dlg-copy');
    var t = el('h2', '', title); t.id = 'planTitle';
    c.appendChild(t);
    if(sub) c.appendChild(el('p', '', sub));
    h.appendChild(c);
    var x = el('button', 'x dlg-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', T('Close'));
    x.addEventListener('click', close);
    h.appendChild(x);
    box.appendChild(h);
  }
  function foot(box, buttons){
    var f = el('div', 'dlg-foot');
    buttons.forEach(function(b){
      var n = el('button', 'btn ' + (b.kind || 'quiet'), b.label);
      n.type = 'button';
      if(b.id) n.id = b.id;
      if(b.disabled) n.disabled = true;
      n.addEventListener('click', b.fn);
      f.appendChild(n);
    });
    box.appendChild(f);
  }

  function paint(){
    if(!ov || !S) return;
    var box = ov.querySelector('.dlg');
    box.innerHTML = '';
    if(S.step === 'setup') paintSetup(box);
    else if(S.step === 'waiting') paintWaiting(box);
    else paintPreview(box);
  }

  /* ---------- step 1: what to plan and what leaves the device ---------- */
  function paintSetup(box){
    head(box, T('Build a study plan'),
      T('You choose the window and how much time you have. The app gathers your own data, shows you exactly what will be sent, and only then asks for a plan.'));

    var body = el('div', 'dlg-body');

    if(!S.subjects.length){
      var empty = el('div', 'plan-empty');
      empty.appendChild(el('b', '', T('No lessons to plan yet.')));
      empty.appendChild(document.createTextNode(' ' + T('Add your subjects with their lessons first: every Secondary 1 subject already comes with its lesson list from the ministry book.')));
      var go = el('button', 'btn solid sm', T('Add my grade subjects'));
      go.type = 'button';
      go.addEventListener('click', function(){
        if(SD.seed) SD.seed.addGrade();
        S.subjects = mySubjects();
        S.selected = S.subjects.map(function(s){ return s.name; });
        paint();
      });
      empty.appendChild(go);
      body.appendChild(empty);
      box.appendChild(body);
      foot(box, [{ label: T('Close'), fn: close }]);
      return;
    }

    var grid = el('div', 'plan-grid');
    grid.appendChild(field(T('Days'), 'planDays', S.days, 1, 30));
    grid.appendChild(field(T('Minutes a day'), 'planMins', S.mins, 15, 480));
    body.appendChild(grid);

    body.appendChild(el('div', 'plan-label', T('Subjects in the plan')));
    var subs = el('div', 'plan-subs');
    S.subjects.forEach(function(s){
      var on = S.selected.indexOf(s.name) >= 0;
      var b = el('button', 'plan-sub');
      b.type = 'button';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(el('span', 'dot', ''));
      b.appendChild(el('span', '', s.name));
      b.appendChild(el('span', 'n', String(s.lessons.length)));
      b.addEventListener('click', function(){
        var i = S.selected.indexOf(s.name);
        if(i >= 0) S.selected.splice(i, 1); else S.selected.push(s.name);
        b.setAttribute('aria-pressed', S.selected.indexOf(s.name) >= 0 ? 'true' : 'false');
        summary();
      });
      subs.appendChild(b);
    });
    body.appendChild(subs);

    if(S.exams.length){
      var lab = el('label', 'plan-check');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = S.includeExams;
      cb.addEventListener('change', function(){ S.includeExams = cb.checked; summary(); });
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(' ' + T('Send my exam dates too, so the plan studies each subject before its exam.')));
      body.appendChild(lab);
    }

    var send = el('div', 'plan-send');
    send.id = 'planSend';
    body.appendChild(send);
    box.appendChild(body);
    summary();

    foot(box, [
      { label: T('Cancel'), fn: close },
      { label: T('Build the plan'), kind: 'solid', fn: start }
    ]);
  }
  function field(label, id, value, min, max){
    var w = el('div', 'plan-field');
    var l = el('label', '', label);
    l.setAttribute('for', id);
    var i = document.createElement('input');
    i.className = 'field';
    i.id = id;
    i.type = 'number';
    i.min = String(min); i.max = String(max);
    i.value = String(value);
    i.addEventListener('input', function(){
      if(id === 'planDays'){ S.days = clamp(num(i.value, S.days), 1, 30); S.end = addDays(S.start, S.days - 1); }
      else { S.mins = clamp(num(i.value, S.mins), 15, 480); }
      summary();
    });
    w.appendChild(l); w.appendChild(i);
    return w;
  }
  function chosen(){
    return S.subjects.filter(function(s){ return S.selected.indexOf(s.name) >= 0; });
  }
  function payload(){
    var list = chosen();
    var per = Math.max(4, Math.min(15, Math.floor(120 / Math.max(1, list.length))));
    var subs = list.map(function(s){
      return { name: s.name, lessons: s.lessons.slice(0, per) };
    }).filter(function(s){ return s.lessons.length; });
    var exams = S.includeExams ? S.exams.slice(0, 12) : [];
    var busy = [];
    Object.keys(S.busy).forEach(function(d){
      if(d >= S.start && d <= S.end) busy.push({ date: d, minutes: S.busy[d] });
    });
    return { subjects: subs, exams: exams, busy: busy };
  }
  function summary(){
    var host = $('planSend');
    if(!host) return;
    var p = payload();
    var lessons = 0;
    p.subjects.forEach(function(s){ lessons += s.lessons.length; });
    host.innerHTML = '';
    host.appendChild(el('b', '', T('This is what will be sent:')));
    var ul = document.createElement('ul');
    var li1 = document.createElement('li');
    li1.textContent = p.subjects.length + ' ' + T('subjects, {n} lesson titles').replace('{n}', lessons) + ' · ' + S.start + ' → ' + S.end + ' · ' + S.mins + ' ' + T('minutes a day');
    ul.appendChild(li1);
    var li2 = document.createElement('li');
    li2.textContent = p.exams.length
      ? T('{n} exam dates:').replace('{n}', p.exams.length) + ' ' + p.exams.map(function(e){ return e.subject + ' ' + e.date; }).join(' · ')
      : T('No exam dates are sent.');
    ul.appendChild(li2);
    var li3 = document.createElement('li');
    li3.textContent = T('{n} days that already have lessons in your timetable (minutes only).').replace('{n}', p.busy.length);
    ul.appendChild(li3);
    host.appendChild(ul);
    host.appendChild(el('span', 'never', T('Your notes, your grades and the rest of your timetable never leave this device.')));

    var det = document.createElement('details');
    det.style.marginTop = '9px';
    var sum = document.createElement('summary');
    sum.style.cursor = 'pointer';
    sum.textContent = T('Show the exact request');
    det.appendChild(sum);
    var pre = document.createElement('pre');
    pre.style.cssText = 'margin:8px 0 0;max-height:150px;overflow:auto;font-size:10.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:var(--muted)';
    pre.textContent = JSON.stringify(p, null, 1);
    det.appendChild(pre);
    host.appendChild(det);
  }

  /* ---------- step 2: ask for the plan ---------- */
  function start(){
    if(busy || !S) return;
    if(!chosen().length){ SD.toast(T('Pick at least one subject.')); return; }
    busy = true;
    S.step = 'waiting';
    S.error = '';
    paint();
    var started = Date.now();
    var tick = setInterval(function(){
      var n = $('planWaitTime');
      if(n) n.textContent = Math.round((Date.now() - started) / 1000) + 's';
    }, 400);
    request().then(function(plan){
      clearInterval(tick);
      busy = false;
      if(!S) return;
      S.plan = plan; S.source = 'ai'; S.step = 'preview';
      paint();
    }).catch(function(err){
      clearInterval(tick);
      busy = false;
      if(!S) return;
      S.plan = localPlan();
      S.source = 'device';
      var msg = (err && err.message) ? err.message : '';
      if(err && err.name === 'AbortError') msg = T('The service did not answer in time.');
      S.error = msg;
      S.step = 'preview';
      paint();
    });
  }
  function promptText(){
    var p = payload();
    return [
      'Make me a study plan for the next ' + S.days + ' days, from ' + S.start + ' to ' + S.end + '.',
      'I can study about ' + S.mins + ' minutes a day, after school.',
      'Return ONLY one JSON object, no markdown and no extra words, in exactly this shape:',
      '{"days":[{"date":"YYYY-MM-DD","blocks":[{"start":"HH:MM","mins":45,"subject":"...","lesson":"..."}]}],"note":"one short sentence"}',
      'Rules:',
      '- Use only the subjects and the lesson titles given in the context; copy the titles exactly.',
      '- Every date must be between ' + S.start + ' and ' + S.end + '.',
      '- Total minutes per day must not exceed ' + S.mins + '.',
      '- Start blocks between 15:00 and 21:00, 30 to 60 minutes each.',
      '- Subjects with the nearest exam come first. Do not repeat a lesson.',
      '- Use every subject in the context: no subject may take more than half of the sessions, and at most 2 sessions of the same subject in one day. Rotate between subjects instead of finishing one first.',
      '- Leave out a day entirely if it already has more than 3 hours of lessons in the timetable.'
    ].join('\n');
  }
  function request(){
    return attempt(0);
  }
  function attempt(n){
    var p = payload();
    var ctx = {
      quizGeneration: true,
      planner: true,
      language: SD.lang() === 'ar' ? 'Arabic' : 'English',
      grade: 'Secondary 1',
      term: 'Term 1, 2026-2027',
      timezone: 'Africa/Cairo',
      startDate: S.start,
      endDate: S.end,
      days: S.days,
      minutesPerDay: S.mins,
      subjects: p.subjects,
      exams: p.exams,
      busy: p.busy
    };
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var killer = setTimeout(function(){ if(ctrl) ctrl.abort(); }, 45000);
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: promptText(), history: [], context: ctx }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function(r){
      return r.text().then(function(raw){
        var d = {};
        try { d = JSON.parse(raw); } catch(e){}
        if(!r.ok) throw new Error(d.error || ('Request failed (' + r.status + ')'));
        return String(d.reply || '');
      });
    }).then(function(text){
      clearTimeout(killer);
      var t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
      var a = t.indexOf('{'), b = t.lastIndexOf('}');
      if(a < 0 || b <= a) throw new Error(T('The planner reply was not JSON.'));
      var obj;
      try { obj = JSON.parse(t.slice(a, b + 1)); } catch(e){ throw new Error(T('The planner reply was not JSON.')); }
      var plan = sanitize(obj);
      if(!plan.days.length) throw new Error(T('The plan came back empty.'));
      return balance(plan);
    }).catch(function(err){
      /* the model is sometimes busy for a few seconds: one quiet retry */
      var busyNow = err && /busy|demand|429|503|502|overload/i.test(String(err.message || ''));
      if(n < 1 && busyNow) return new Promise(function(r){ setTimeout(r, 1800); }).then(function(){ return attempt(n + 1); });
      throw err;
    });
  }
  function sanitize(obj){
    var days = (obj && obj.days) || [];
    var map = {};
    S.subjects.forEach(function(s){ map[s.name.toLowerCase()] = s; });
    var out = [];
    days.forEach(function(d){
      if(!d || !d.date) return;
      var date = String(d.date).slice(0, 10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      if(date < S.start || date > S.end) return;
      var blocks = [];
      (d.blocks || []).forEach(function(b){
        if(!b) return;
        var subject = String(b.subject || '').trim();
        var hit = map[subject.toLowerCase()];
        if(!hit){
          var keys = Object.keys(map);
          for(var i = 0; i < keys.length; i++){
            if(keys[i].indexOf(subject.toLowerCase()) >= 0 || subject.toLowerCase().indexOf(keys[i]) >= 0){ hit = map[keys[i]]; break; }
          }
        }
        if(!hit) hit = chosen()[0];
        if(!hit) return;
        var lesson = String(b.lesson || '').trim() || hit.lessons[0] || T('Review');
        blocks.push({
          start: /^\d{1,2}:\d{2}$/.test(String(b.start || '')) ? padTime(String(b.start)) : '',
          mins: clamp(num(b.mins, 45), 15, 180),
          subject: hit.name,
          lesson: lesson
        });
      });
      if(blocks.length) out.push({ date: date, blocks: blocks });
    });
    /* give every block a start time, back to back, when the model left one out */
    out.forEach(function(d){
      var t = 16 * 60;
      d.blocks.forEach(function(b){
        if(!b.start) b.start = hhmm(t);
        var p = b.start.split(':');
        t = Math.max(t, parseInt(p[0], 10) * 60 + parseInt(p[1], 10)) + b.mins + 10;
      });
    });
    return { days: out, note: String((obj && obj.note) || '') };
  }
  function padTime(s){
    var p = s.split(':');
    return (p[0].length < 2 ? '0' + p[0] : p[0]) + ':' + p[1];
  }

  /* keep a single subject from swallowing the whole plan */
  function balance(plan){
    var names = chosen().map(function(s){ return s.name; });
    if(names.length < 2) return plan;
    var pools = {};
    chosen().forEach(function(s){ pools[s.name] = s.lessons.slice(); });
    var counts = {}, total = 0;
    plan.days.forEach(function(d){ d.blocks.forEach(function(b){ counts[b.subject] = (counts[b.subject] || 0) + 1; total++; }); });
    if(total < 4) return plan;
    var cap = Math.max(1, Math.ceil(total * 0.6));
    plan.days.forEach(function(d){
      d.blocks.forEach(function(b){
        if((counts[b.subject] || 0) <= cap) return;
        var order = names.slice().sort(function(x, y){ return (counts[x] || 0) - (counts[y] || 0); });
        for(var i = 0; i < order.length; i++){
          var nm = order[i];
          if(nm === b.subject || !pools[nm] || !pools[nm].length) continue;
          counts[b.subject]--;
          counts[nm] = (counts[nm] || 0) + 1;
          b.subject = nm;
          b.lesson = pools[nm].shift();
          break;
        }
      });
    });
    return plan;
  }

  /* ---------- the on-device plan used when the service does not answer ---------- */
  function examFor(name){
    var best = null;
    S.exams.forEach(function(e){
      if(e.subject && name && e.subject.toLowerCase().indexOf(name.toLowerCase()) < 0 && name.toLowerCase().indexOf(e.subject.toLowerCase()) < 0) return;
      if(!best || e.date < best) best = e.date;
    });
    return best;
  }
  function localPlan(){
    var order = chosen().slice().sort(function(a, b){
      var ea = examFor(a.name) || '9999-99-99', eb = examFor(b.name) || '9999-99-99';
      return ea < eb ? -1 : (ea > eb ? 1 : 0);
    });
    var queue = [], i = 0;
    while(i < 200){
      var pushed = false;
      order.forEach(function(s){ if(s.lessons[i]){ queue.push({ subject: s.name, lesson: s.lessons[i] }); pushed = true; } });
      if(!pushed) break;
      i++;
    }
    var days = [], cursor = 0;
    for(var d = 0; d < S.days && cursor < queue.length; d++){
      var date = addDays(S.start, d);
      if((S.busy[date] || 0) > 180) continue;
      var left = S.mins, t = 16 * 60, blocks = [];
      while(left >= 30 && cursor < queue.length){
        var blk = Math.min(45, left);
        blocks.push({ start: hhmm(t), mins: blk, subject: queue[cursor].subject, lesson: queue[cursor].lesson });
        cursor++; left -= blk; t += blk + 10;
      }
      if(blocks.length) days.push({ date: date, blocks: blocks });
    }
    return { days: days, note: T('Built on this device from the same data, without sending anything.') };
  }

  /* ---------- step 3: preview, edit, apply ---------- */
  function paintWaiting(box){
    head(box, T('Building your plan'), T('Only the fields you saw on the last screen were sent.'));
    var body = el('div', 'dlg-body');
    var w = el('div', 'plan-wait');
    w.appendChild(el('span', 'spinner', ''));
    var t = el('span', '', T('Working out the days') + ' ');
    var time = el('span', '', '0s');
    time.id = 'planWaitTime';
    t.appendChild(time);
    w.appendChild(t);
    body.appendChild(w);
    body.appendChild(el('p', 'plan-note', T('If the service does not answer, StudyDesk builds the plan here on your device instead.')));
    box.appendChild(body);
    foot(box, [{ label: T('Cancel'), fn: close }]);
  }
  function paintPreview(box){
    head(box, T('Your plan, before it touches your calendar'),
      T('Check it, change anything, then apply. Nothing is written to your timetable until you press apply.'));
    var body = el('div', 'dlg-body');

    var badge = el('span', 'plan-badge', S.source === 'ai' ? T('From the tutor') : T('Built on this device'));
    body.appendChild(badge);
    if(S.note) body.appendChild(el('p', 'plan-note', S.note));
    if(S.source !== 'ai' && S.error){
      body.appendChild(el('p', 'plan-err', T('The tutor did not answer:') + ' ' + S.error));
    }

    var total = 0;
    S.plan.days.forEach(function(d){
      var wrap = el('div', 'plan-day');
      var h = el('div', 'plan-day-h');
      h.appendChild(el('span', '', dayName(d.date)));
      var sum = 0;
      d.blocks.forEach(function(b){ sum += b.mins; });
      total += sum;
      h.appendChild(el('span', 'tot', sum + ' ' + T('min')));
      wrap.appendChild(h);
      d.blocks.forEach(function(b, i){ wrap.appendChild(blockRow(d, b, i)); });
      body.appendChild(wrap);
    });
    body.appendChild(el('p', 'plan-note', T('{n} sessions · {m} minutes in total.').replace('{n}', countBlocks()).replace('{m}', total)));

    box.appendChild(body);
    foot(box, [
      { label: T('Back'), fn: function(){ S.step = 'setup'; S.plan = null; paint(); } },
      { label: T('Discard'), fn: close },
      { label: T('Apply to my calendar'), kind: 'solid', fn: apply }
    ]);
  }
  function countBlocks(){
    var n = 0;
    S.plan.days.forEach(function(d){ n += d.blocks.length; });
    return n;
  }
  function blockRow(day, b, index){
    var row = el('div', 'plan-block');
    var sub = document.createElement('select');
    sub.className = 'field psub';
    sub.setAttribute('aria-label', T('Subject'));
    chosen().forEach(function(s){
      var o = document.createElement('option');
      o.value = s.name; o.textContent = s.name;
      if(s.name === b.subject) o.selected = true;
      sub.appendChild(o);
    });
    sub.addEventListener('change', function(){ b.subject = sub.value; });

    var les = document.createElement('input');
    les.className = 'field plesson';
    les.value = b.lesson;
    les.setAttribute('aria-label', T('Lesson'));
    les.setAttribute('list', 'planLessons');
    les.addEventListener('input', function(){ b.lesson = les.value; });

    var mins = document.createElement('input');
    mins.className = 'field pmins';
    mins.type = 'number';
    mins.min = '15'; mins.max = '180';
    mins.value = String(b.mins);
    mins.setAttribute('aria-label', T('Minutes'));
    mins.addEventListener('input', function(){ b.mins = clamp(num(mins.value, b.mins), 15, 180); });

    var x = el('button', 'x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', T('Remove this session'));
    x.addEventListener('click', function(){
      day.blocks.splice(index, 1);
      paint();
    });

    row.appendChild(sub); row.appendChild(les); row.appendChild(mins); row.appendChild(x);
    return row;
  }
  function apply(){
    if(!S || !S.plan) return;
    var rows = [];
    S.plan.days.forEach(function(d){
      d.blocks.forEach(function(b){
        rows.push({ date: d.date, start: b.start || '16:00', mins: b.mins, subject: b.subject, title: b.lesson });
      });
    });
    var added = 0;
    try {
      added = (SD.bridge && SD.bridge.addLessons) ? SD.bridge.addLessons(rows) : 0;
    } catch(e){ added = 0; }
    close();
    SD.toast(T('Added {n} study sessions to your calendar').replace('{n}', added));
    if(SD.bridge && SD.bridge.show) SD.bridge.show('calendar');
  }

  /* ---------- open from the chat ---------- */
  function parseDays(text){
    var t = String(text || '');
    var ar = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };
    t = t.replace(/[٠-٩]/g, function(c){ return ar[c]; });
    var m = t.match(/(\d{1,2})\s*(?:days?|يوم|أيام|ايام|يومًا|يوما)/i);
    if(m) return clamp(parseInt(m[1], 10), 1, 30);
    if(/(أسبوع|اسبوع|week)/i.test(t)) return 7;
    if(/(عشر|ten days)/i.test(t)) return 10;
    return 10;
  }
  function isPlanRequest(text){
    var t = String(text || '').toLowerCase();
    if(!t) return false;
    var planWord = /(خطة|خطه|خطط|جدول|رتب|نظم|برنامج مذاكرة)/.test(t) || /\b(plan|schedule)\b/.test(t);
    var studyWord = /(مذاكرة|مذاكره|مراجعة|مراجعه|دراسة|دراسه|يوم|أيام|ايام|study|revision)/.test(t) || /\bdays?\b/.test(t);
    return planWord && studyWord;
  }

  SD.planner = { open: open, isPlanRequest: isPlanRequest, parseDays: parseDays, state: function(){ return S; } };

  function boot(){
    var bar = $('planOpen');
    if(bar) bar.addEventListener('click', function(){ open(); });

    /* typed plan requests go to the planner instead of the plain chat */
    var prev = SD.sendChat;
    SD.sendChat = function(b){
      try {
        var input = b && b.$ ? b.$('chatInput') : null;
        var text = input ? String(input.value || '').trim() : '';
        if(text && isPlanRequest(text)){
          if(input) input.value = '';
          open({ days: parseDays(text) });
          return;
        }
      } catch(e){}
      return prev.apply(this, arguments);
    };

    /* "what is sent" from the chat page */
    var peek = $('chatPeek');
    if(peek) peek.addEventListener('click', function(){
      var ctx = (SD.bridge && SD.bridge.chatContext) ? SD.bridge.chatContext() : {};
      var trimmed = SD.chatContextSent ? SD.chatContextSent(ctx) : ctx;
      SD.dialog({
        title: T('What a normal chat message sends'),
        message: T('This is the whole payload that leaves your device when you ask the tutor something ordinary.'),
        body: JSON.stringify(trimmed, null, 1),
        confirm: T('Got it'),
        cancel: T('Close'),
        icon: '👁'
      });
    });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(boot, 0); });
  else setTimeout(boot, 0);
})();

/* ---- i18n for the planner and the ready lessons ---- */
(function(){
  var SD = window.SD;
  if(!SD || !SD.i18n) return;
  var ar = {
    'Build a study plan': 'اعمل خطة مذاكرة',
    'You choose the window and how much time you have. The app gathers your own data, shows you exactly what will be sent, and only then asks for a plan.': 'إنت تختار المدة والوقت اللي عندك. التطبيق بيجمع بياناتك، وبيوريك بالظبط إيه اللي هيتبعت، وبعد كده بس يطلب الخطة.',
    'No lessons to plan yet.': 'مفيش دروس تتخطط لسه.',
    'Add your subjects with their lessons first: every Secondary 1 subject already comes with its lesson list from the ministry book.': 'ضيف موادك بدروسها الأول: كل مواد الصف الأول الثانوي بتيجي بدروسها من كتاب الوزارة.',
    'Add my grade subjects': 'ضيف مواد صفي',
    'Days': 'أيام',
    'Minutes a day': 'دقايق في اليوم',
    'Subjects in the plan': 'المواد اللي في الخطة',
    'Send my exam dates too, so the plan studies each subject before its exam.': 'ابعت تواريخ امتحاناتي كمان، عشان الخطة تذاكر كل مادة قبل امتحانها.',
    'This is what will be sent:': 'ده اللي هيتبعت:',
    'subjects, {n} lesson titles': 'مواد، و{n} عنوان درس',
    'minutes a day': 'دقيقة في اليوم',
    '{n} exam dates:': '{n} مواعيد امتحانات:',
    'No exam dates are sent.': 'مفيش تواريخ امتحانات هتتبعت.',
    '{n} days that already have lessons in your timetable (minutes only).': '{n} يوم فيه دروس في جدولك (الدقايق بس).',
    'Your notes, your grades and the rest of your timetable never leave this device.': 'النوتس ودرجاتك وباقي جدولك مش بيخرجوا من جهازك أبداً.',
    'Show the exact request': 'شوف الطلب بالظبط',
    'Build the plan': 'اعمل الخطة',
    'Pick at least one subject.': 'اختار مادة واحدة على الأقل.',
    'Building your plan': 'بنجهز خطتك',
    'Only the fields you saw on the last screen were sent.': 'اللي اتبعت هو الحقول اللي شفتها في الشاشة اللي فاتت بس.',
    'Working out the days': 'بترتب الأيام',
    'If the service does not answer, StudyDesk builds the plan here on your device instead.': 'لو الخدمة مردتش، ستادي ديسك هيعمل الخطة على جهازك بدالها.',
    'Your plan, before it touches your calendar': 'خطتك، قبل ما تلمس الكالندر',
    'Check it, change anything, then apply. Nothing is written to your timetable until you press apply.': 'راجعها، غيّر أي حاجة، وبعدين طبقها. مفيش حاجة بتتكتب في جدولك غير لما تدوس تطبيق.',
    'From the tutor': 'من المساعد',
    'Built on this device': 'اتعملت على جهازك',
    'The tutor did not answer:': 'المساعد مردش:',
    'min': 'دقيقة',
    '{n} sessions · {m} minutes in total.': '{n} حصة · {m} دقيقة في الإجمالي.',
    'Back': 'رجوع',
    'Discard': 'الغاء',
    'Apply to my calendar': 'طبقها على الكالندر',
    'Subject': 'المادة',
    'Lesson': 'الدرس',
    'Minutes': 'الدقايق',
    'Remove this session': 'شيل الحصة دي',
    'Added {n} study sessions to your calendar': 'اتضافت {n} حصة مذاكرة في الكالندر',
    'The planner reply was not JSON.': 'رد المساعد مكنش JSON.',
    'The plan came back empty.': 'الخطة رجعت فاضية.',
    'The service did not answer in time.': 'الخدمة مردتش في الوقت.',
    'Built on this device from the same data, without sending anything.': 'اتعملت على جهازك من نفس البيانات، من غير ما يتبعت حاجة.',
    'Review': 'مراجعة',
    'Close': 'اقفل',
    'Cancel': 'الغاء',
    'What a normal chat message sends': 'اللي بيتبعت في رسالة شات عادية',
    'This is the whole payload that leaves your device when you ask the tutor something ordinary.': 'ده كل اللي بيخرج من جهازك لما تسأل المساعد سؤال عادي.',
    'Got it': 'تمام',
    'Filled the lessons for {n} subjects': 'اتمليت دروس {n} مواد',
    'Added {n} subjects, {m} with their lessons': 'اتضافت {n} مادة، منهم {m} بدروسهم',
    'Nothing to fill: add a subject first, or its book is not parsed yet.': 'مفيش حاجة تتملي: ضيف مادة الأول، أو كتابها لسه مش متقرأ.',
    '{p} of {t} subjects come with their lessons already filled, read from the ministry book of that subject.': '{p} من {t} مادة بتيجي بدروسها متسللة من كتاب الوزارة بتاعها.',
    'Read from': 'متقرأ من',
    'Lessons from the ministry books': 'دروس من كتب الوزارة',
    'Add Secondary 1 subjects with their lessons': 'ضيف مواد أولى ثانوي بدروسها',
    'Fill the lessons in my subjects': 'املأ دروس موادي',
    'Study plan': 'خطة مذاكرة',
    'Plan my study day': 'خطط يوم المذاكرة',
    'Build a plan from my own lessons': 'اعمل خطة من دروسي',
    'The tutor plans around your real lessons, exams and free time. It shows you what will be sent first.': 'المساعد بيخطط على دروسك وامتحاناتك ووقتك الفاضي الحقيقي. وبيوريك اللي هيتبعت الأول.'
  };
  Object.keys(ar).forEach(function(k){ if(!SD.i18n.dict[k]) SD.i18n.dict[k] = ar[k]; });
})();
/* ===== 07-block.js ===== */
/* StudyDesk transition layer II.
   Ten high-craft transitions from the second reel, each wired to a place the
   app already has. Every one falls back to an instant change under reduced motion. */
(function(){
  var SD = window.SD || {};
  var doc = document;
  var MQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var FINE = window.matchMedia ? window.matchMedia('(hover:hover) and (pointer:fine)') : null;
  function reduce(){ return !!(MQ && MQ.matches); }
  function fine(){ return !!(FINE && FINE.matches); }
  function $(id){ return doc.getElementById(id); }
  function T(s){ return SD.T ? SD.T(s) : s; }
  function rtl(){ return doc.documentElement.getAttribute('dir') === 'rtl'; }
  function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
  function el(tag, cls, text){
    var n = doc.createElement(tag);
    if(cls) n.className = cls;
    if(text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function closest(node, sel){
    if(!node) return null;
    if(node.closest) return node.closest(sel);
    return null;
  }

  /* ---------- 1. dark-mode wipe: the old surface slides off, a gold edge leads ---------- */
  function themeWipe(){
    var layer = null, prevTheme = null, guard = 0;
    function cover(){
      if(reduce() || layer) return;
      var cs = window.getComputedStyle(doc.body);
      var oldBg = (cs.getPropertyValue('--bg') || '').trim() || cs.backgroundColor;
      prevTheme = doc.body.getAttribute('data-theme');
      layer = el('div', 'tw-wipe');
      layer.style.background = oldBg;
      doc.body.appendChild(layer);
      clearTimeout(guard);
      guard = setTimeout(drop, 1400);
    }
    function drop(){
      clearTimeout(guard);
      if(layer && layer.parentNode) layer.parentNode.removeChild(layer);
      layer = null;
    }
    function reveal(){
      if(!layer) return;
      clearTimeout(guard);
      var now = doc.body.getAttribute('data-theme');
      if(now === prevTheme){ drop(); return; }
      var l = layer;
      layer = null;
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){
          l.style.transform = 'translate3d(' + (rtl() ? 104 : -104) + '%,0,0)';
        });
      });
      setTimeout(function(){ if(l.parentNode) l.parentNode.removeChild(l); }, 780);
    }
    function onItem(e){
      return closest(e.target, '#themeMenu [data-theme-key]');
    }
    doc.addEventListener('pointerdown', function(e){ if(onItem(e)) cover(); }, true);
    doc.addEventListener('keydown', function(e){
      if((e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') && onItem(e)) cover();
    }, true);
    doc.addEventListener('click', function(e){ if(onItem(e)) reveal(); }, false);
  }

  /* ---------- 2. number odometer: every stat digit rolls to its new value ---------- */
  var ODO_IDS = ['statTasks', 'statDone', 'statFocus', 'statStreak', 'progDone', 'progBestStreak', 'goalRingNow', 'goalPct', 'cardDue'];
  function odoParts(txt){
    var m = /^(\s*)(\d[\d.,]*)([\s\S]*)$/.exec(txt || '');
    return m ? { pre: m[1], num: m[2], post: m[3] } : null;
  }
  function odoRender(node){
    if(node.__odoRendered && node.__odoRendered.parentNode === node) return;
    var raw = node.textContent || '';
    var p = odoParts(raw);
    if(!p) return;
    var prev = node.__odoD || null;
    var wrap = el('span', 'odo');
    wrap.setAttribute('aria-hidden', 'true');
    var digits = [];
    for(var i = 0; i < p.num.length; i++){
      var ch = p.num.charAt(i);
      if(ch >= '0' && ch <= '9'){
        var cell = el('span', 'd');
        var col = el('i');
        for(var d = 0; d < 10; d++) col.appendChild(el('b', '', String(d)));
        cell.appendChild(col);
        wrap.appendChild(cell);
        digits.push({ col: col, d: +ch });
      } else {
        wrap.appendChild(el('span', 'sep', ch));
      }
    }
    var frag = doc.createDocumentFragment();
    if(p.pre) frag.appendChild(doc.createTextNode(p.pre));
    frag.appendChild(wrap);
    if(p.post) frag.appendChild(doc.createTextNode(p.post));
    frag.appendChild(el('span', 'sr', p.num));
    node.textContent = '';
    node.appendChild(frag);
    node.__odoRendered = wrap;
    var from = (prev && prev.length === digits.length) ? prev : digits.map(function(x){ return x.d; });
    node.__odoD = digits.map(function(x){ return x.d; });
    digits.forEach(function(x, i){
      x.col.style.transition = 'none';
      x.col.style.transform = 'translateY(' + (-from[i]) + 'em)';
      if(from[i] !== x.d && !reduce()){
        var to = x.d, delay = i * 45;
        requestAnimationFrame(function(){
          x.col.style.transition = 'transform .52s cubic-bezier(.22,1,.36,1)';
          x.col.style.transitionDelay = delay + 'ms';
          x.col.style.transform = 'translateY(' + (-to) + 'em)';
        });
      }
    });
  }
  function odometer(){
    var obs = new MutationObserver(function(list){
      list.forEach(function(m){
        var n = m.target;
        if(n.nodeType === 3) n = n.parentNode;
        if(!n || !n.__odoObs) return;
        if(n.__odoRendered && n.__odoRendered.parentNode === n) return;
        odoRender(n);
      });
    });
    ODO_IDS.forEach(function(id){
      var n = $(id);
      if(!n) return;
      n.__odoObs = 1;
      obs.observe(n, { childList: true, characterData: true, subtree: true });
      odoRender(n);
    });
  }

  /* ---------- 3. text decode: headings resolve out of noise, left to right ---------- */
  var GLYPH_EN = '#$%&*+=/<>?░▒▓ΔΣΞΨΩ¤§';
  var GLYPH_AR = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
  function decodeHeading(h){
    if(!h || reduce() || h.__dec) return;
    if(h.children && h.children.length) return;
    var text = h.textContent || '';
    if(!text || text.length > 72) return;
    var chars = text.split('');
    var glyphs = /[\u0600-\u06ff]/.test(text) ? GLYPH_AR : GLYPH_EN;
    var n = chars.length;
    var dur = clamp(240 + n * 14, 320, 760);
    var t0 = performance.now();
    var last = text;
    h.__dec = 1;
    h.classList.add('is-decoding');
    /* If requestAnimationFrame is throttled (Android WebView in the background),
       put the real heading back instead of leaving scrambled glyphs on screen. */
    setTimeout(function(){
      if(h.__dec){ h.__dec = 0; h.classList.remove('is-decoding'); h.textContent = text; }
    }, dur + 600);
    function frame(now){
      if(!h.isConnected){ h.__dec = 0; return; }
      if(h.textContent !== last){ h.__dec = 0; h.classList.remove('is-decoding'); return; }
      var k = clamp((now - t0) / dur, 0, 1);
      var out = '';
      for(var i = 0; i < n; i++){
        var c = chars[i];
        if(c === ' ' || c === '\n' || c === '\u00a0'){ out += c; continue; }
        var at = i / Math.max(1, n - 1);
        out += (k >= at * 0.82 + 0.18) ? c : glyphs[(i * 7 + Math.floor(now / 55)) % glyphs.length];
      }
      last = out;
      h.textContent = out;
      if(k < 1){ requestAnimationFrame(frame); }
      else { h.textContent = text; h.__dec = 0; h.classList.remove('is-decoding'); }
    }
    requestAnimationFrame(frame);
  }
  function decodeVisible(){
    if(reduce()) return;
    Array.prototype.forEach.call(doc.querySelectorAll('.page.on .page-head h1, .page.on .panel-head h2'), decodeHeading);
  }

  /* ---------- 5. source fan-out: the tutor's citations spread out of a stack ---------- */
  function sourceFan(){
    var log = $('chatLog');
    if(!log) return;
    function build(src){
      if(!src || src.__fan) return;
      var raw = src.textContent || '';
      var body = raw.replace(/^\s*Sources?\s*:\s*/i, '');
      var parts = body.split(/\s+·\s+/).filter(function(x){ return x.trim(); });
      if(!parts.length) return;
      src.__fan = 1;
      var items = parts.map(function(p, i){
        var m = /^\s*(\d+)\s*[.)]\s*([\s\S]*)$/.exec(p);
        return { n: m ? m[1] : String(i + 1), label: (m ? m[2] : p).trim() };
      });
      src.textContent = '';
      src.classList.add('srcfan');
      var n = items.length;
      var head = el('div', 'fanhead');
      var fan = el('div', 'fan');
      fan.style.width = (26 + (n - 1) * 34 + 6) + 'px';
      fan.style.setProperty('--phone-fan', (30 + (n - 1) * 19) + 'px');
      items.forEach(function(it, i){
        var av = el('span', 'av', it.n);
        av.style.setProperty('--i', String(i));
        var y = n > 1 ? -Math.round(Math.sin(Math.PI * (i / (n - 1))) * 5) : 0;
        av.style.setProperty('--y', y + 'px');
        av.title = it.label;
        fan.appendChild(av);
      });
      head.appendChild(fan);
      head.appendChild(el('span', 'cnt', n + ' ' + T(n === 1 ? 'source' : 'sources')));
      var list = el('div', 'list');
      items.forEach(function(it){
        list.appendChild(el('span', 'chip', it.n + ' · ' + it.label));
      });
      src.appendChild(head);
      src.appendChild(list);
      src.setAttribute('role', 'button');
      src.setAttribute('tabindex', '0');
      src.setAttribute('aria-expanded', 'false');
      function toggle(on){
        src.classList.toggle('on', on);
        src.setAttribute('aria-expanded', on ? 'true' : 'false');
      }
      src.addEventListener('click', function(){ toggle(!src.classList.contains('on')); });
      src.addEventListener('keydown', function(e){
        if(e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){
          e.preventDefault();
          toggle(!src.classList.contains('on'));
        }
      });
      if(fine()){
        src.addEventListener('pointerenter', function(){ toggle(true); });
        src.addEventListener('pointerleave', function(){ toggle(false); });
      }
    }
    function scan(){
      Array.prototype.forEach.call(log.querySelectorAll('.msg.bot .src'), build);
    }
    new MutationObserver(scan).observe(log, { childList: true, subtree: true });
    scan();
  }

  /* ---------- 6. toast stack: confirmations pile up instead of overwriting ---------- */
  function toastStack(){
    var box = $('toast');
    if(!box) return;
    var items = [];
    function live(){ return items.filter(function(x){ return !x.dead; }); }
    function kill(rec){
      if(!rec || rec.dead) return;
      rec.dead = 1;
      clearTimeout(rec.tm);
      rec.node.classList.remove('in');
      rec.node.classList.add('out');
      setTimeout(function(){ if(rec.node.parentNode) rec.node.parentNode.removeChild(rec.node); }, 340);
      items = items.filter(function(x){ return x !== rec; });
    }
    function push(msg, kind){
      if(msg === undefined || msg === null || msg === '') return;
      var text = String(msg);
      var k = (kind === 'err' || kind === 'ok') ? kind : '';
      var up = live();
      for(var i = 0; i < up.length; i++){ if(up[i].text === text) return; }
      var n = el('div', 'toast-item' + (k ? ' ' + k : ''));
      var mark = el('span', 'ti', k === 'err' ? '!' : (k === 'ok' ? '✓' : '✦'));
      mark.setAttribute('aria-hidden', 'true');
      n.appendChild(mark);
      n.appendChild(el('span', 'tm', text));
      box.appendChild(n);
      var rec = { node: n, text: text, dead: 0 };
      items.push(rec);
      requestAnimationFrame(function(){ n.classList.add('in'); });
      rec.tm = setTimeout(function(){ kill(rec); }, 4200);
      while(live().length > 3) kill(live()[0]);
    }
    function install(){
      SD.toast = function(msg, kind){ push(msg, kind); };
      SD.toast.__stack = 1;
      if(window.SD) window.SD.toast = SD.toast;
    }
    install();
    setTimeout(install, 90);
    setTimeout(install, 450);
    try {
      Object.defineProperty(box, 'textContent', {
        configurable: true,
        get: function(){ return ''; },
        set: function(v){ push(v); }
      });
    } catch(e){}
  }

  /* ---------- 7. swipe actions: a lesson row slides aside to show its actions ---------- */
  function swipeRows(){
    var tree = $('currTree');
    if(!tree) return;
    var W = 96, openRow = null;
    function closeRow(li){
      if(!li) return;
      li.classList.remove('open');
      var pane = li.querySelector('.swpane');
      if(pane){
        pane.style.transition = '';
        pane.style.transform = 'translate3d(0,0,0)';
      }
      if(openRow === li) openRow = null;
    }
    function mount(li){
      if(!li || li.__sw) return;
      var btns = li.querySelectorAll('button');
      if(btns.length < 2) return;
      var check = btns[0], del = btns[btns.length - 1];
      li.__sw = 1;
      var pane = el('div', 'swpane');
      while(li.firstChild) pane.appendChild(li.firstChild);
      var acts = el('div', 'swacts');
      var a1 = el('button', 'swact ok', '✓');
      a1.type = 'button';
      a1.title = T('Mark as done');
      a1.setAttribute('aria-label', T('Mark as done'));
      var a2 = el('button', 'swact del', '✕');
      a2.type = 'button';
      a2.title = T('Delete');
      a2.setAttribute('aria-label', T('Delete lesson'));
      acts.appendChild(a1);
      acts.appendChild(a2);
      li.appendChild(acts);
      li.appendChild(pane);
      li.classList.add('swrow');

      var sx = 0, sy = 0, tx = 0, active = false, dragging = false, axis = false, swallow = 0;
      function setTx(v, animate){
        pane.style.transition = animate ? '' : 'none';
        pane.style.transform = 'translate3d(' + v + 'px,0,0)';
      }
      pane.addEventListener('pointerdown', function(e){
        if(e.pointerType === 'mouse' && e.button !== 0) return;
        active = true; dragging = false; axis = false;
        sx = e.clientX; sy = e.clientY; tx = 0;
      });
      pane.addEventListener('pointermove', function(e){
        if(!active) return;
        var dx = e.clientX - sx, dy = e.clientY - sy;
        if(!axis){
          if(Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          if(Math.abs(dy) > Math.abs(dx)){ active = false; return; }
          axis = true; dragging = true;
          if(openRow && openRow !== li) closeRow(openRow);
          li.classList.add('dragging');
          try { pane.setPointerCapture(e.pointerId); } catch(err){}
        }
        tx = rtl() ? clamp(dx, 0, W) : clamp(dx, -W, 0);
        setTx(tx, false);
      });
      function end(){
        if(!active && !dragging) return;
        active = false;
        li.classList.remove('dragging');
        if(!dragging) return;
        dragging = false;
        swallow = Date.now() + 420;
        var open = Math.abs(tx) > W * 0.42;
        setTx(open ? (rtl() ? W : -W) : 0, true);
        li.classList.toggle('open', open);
        openRow = open ? li : null;
      }
      pane.addEventListener('pointerup', end);
      pane.addEventListener('pointercancel', end);
      pane.addEventListener('pointerleave', function(){ if(dragging) end(); });
      pane.addEventListener('click', function(e){
        if(Date.now() < swallow){ e.stopPropagation(); e.preventDefault(); return; }
        if(li.classList.contains('open')){ closeRow(li); e.stopPropagation(); }
      }, true);
      a1.addEventListener('click', function(){ closeRow(li); if(check) check.click(); });
      a2.addEventListener('click', function(){ closeRow(li); if(del) del.click(); });
    }
    function scan(){
      Array.prototype.forEach.call(tree.querySelectorAll('.unit li'), mount);
    }
    new MutationObserver(scan).observe(tree, { childList: true, subtree: true });
    scan();
    doc.addEventListener('pointerdown', function(e){
      if(!openRow) return;
      if(openRow.contains(e.target)) return;
      closeRow(openRow);
    }, true);
  }

  /* ---------- 8. checkmark draw: the tick draws itself when a lesson is marked done ---------- */
  function checkDraw(){
    var SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.6 10 17.4 19.4 6.6"/></svg>';
    function play(btn, done){
      if(btn.__drawing) return false;
      btn.__drawing = 1;
      btn.classList.add('drawing');
      var m = el('span', 'drawmark');
      m.innerHTML = SVG;
      btn.appendChild(m);
      setTimeout(function(){
        btn.classList.remove('drawing');
        if(m.parentNode) m.parentNode.removeChild(m);
        btn.__drawing = 0;
        done();
      }, 430);
      return true;
    }
    function intercept(host, pick){
      if(!host) return;
      host.addEventListener('click', function(e){
        var btn = pick(e.target);
        if(!btn || btn.__pass || btn.__drawing) return;
        if(reduce()) return;
        e.preventDefault();
        e.stopPropagation();
        play(btn, function(){
          btn.__pass = 1;
          try { btn.click(); } finally { btn.__pass = 0; }
        });
      }, true);
    }
    intercept($('tasks'), function(t){
      var box = closest(t, '.box');
      if(!box) return null;
      var row = closest(box, '.task');
      if(row && row.classList.contains('done')) return null;
      return box;
    });
    intercept($('currTree'), function(t){
      var btn = closest(t, '.unit li button');
      if(!btn) return null;
      var first = btn.parentNode ? btn.parentNode.querySelector('button') : null;
      if(first !== btn) return null;
      return (btn.textContent || '').trim() === '○' ? btn : null;
    });
  }

  /* ---------- 9. carousel depth: the deck behind the card has real depth ---------- */
  function deckDepth(){
    var face = $('cardFace');
    if(!face || face.__deck) return;
    var review = closest(face, '.review');
    if(!review) return;
    face.__deck = 1;
    var deck = el('div', 'deck');
    review.insertBefore(deck, face);
    var g2 = el('span', 'ghost g2');
    var g1 = el('span', 'ghost g1');
    g2.setAttribute('aria-hidden', 'true');
    g1.setAttribute('aria-hidden', 'true');
    deck.appendChild(g1);
    deck.appendChild(g2);
    deck.appendChild(face);
    var last = face.textContent || '';
    new MutationObserver(function(){
      var now = face.textContent || '';
      if(now === last) return;
      last = now;
      if(reduce()) return;
      deck.classList.add('advance');
      setTimeout(function(){ deck.classList.remove('advance'); }, 470);
    }).observe(face, { childList: true, characterData: true, subtree: true });
    if(fine()){
      review.addEventListener('pointermove', function(e){
        if(reduce()) return;
        var r = deck.getBoundingClientRect();
        if(!r.width) return;
        var px = clamp((e.clientX - r.left) / r.width - 0.5, -0.5, 0.5);
        var py = clamp((e.clientY - r.top) / Math.max(1, r.height) - 0.5, -0.5, 0.5);
        deck.style.setProperty('--dx', (px * 12).toFixed(1) + 'px');
        deck.style.setProperty('--dy', (py * 7).toFixed(1) + 'px');
      });
      review.addEventListener('pointerleave', function(){
        deck.style.setProperty('--dx', '0px');
        deck.style.setProperty('--dy', '0px');
      });
    }
  }

  /* ---------- 4. drag lift: the card comes off the surface while you hold it ---------- */
  function dragLift(){
    var face = $('cardFace');
    if(!face) return;
    var deck = closest(face, '.deck');
    if(!deck) return;
    function up(){ deck.classList.remove('lifted'); }
    face.addEventListener('pointerdown', function(e){
      if(e.pointerType === 'mouse' && e.button !== 0) return;
      deck.classList.add('lifted');
    });
    face.addEventListener('pointerup', up);
    face.addEventListener('pointercancel', up);
    face.addEventListener('pointerleave', up);
    window.addEventListener('blur', up);
  }

  /* ---------- 10. flip digits: the focus clock turns each digit over ---------- */
  function flipClock(){
    var clock = $('clock');
    if(!clock || clock.__flip) return;
    clock.__flip = 1;
    clock.classList.add('fc-clock');
    var cells = [];
    var text = clock.textContent || '25:00';

    function build(txt, prev){
      clock.textContent = '';
      cells = [];
      var same = !!(prev && prev.length === txt.length);
      for(var i = 0; i < txt.length; i++){
        var ch = txt.charAt(i);
        if(ch >= '0' && ch <= '9'){
          var c = el('span', 'fc');
          var oldCh = same ? prev.charAt(i) : ch;
          var cur = el('span', 'fcc c', oldCh);
          var nxt = el('span', 'fcc n', ch);
          nxt.setAttribute('aria-hidden', 'true');
          c.appendChild(cur);
          c.appendChild(nxt);
          clock.appendChild(c);
          cells.push(c);
          if(same && oldCh !== ch && !reduce()){
            (function(c, cur, ch){
              requestAnimationFrame(function(){ c.classList.add('flip'); });
              setTimeout(function(){ c.classList.remove('flip'); cur.textContent = ch; }, 320);
            })(c, cur, ch);
          }
        } else {
          clock.appendChild(el('span', 'fcs', ch));
          cells.push(null);
        }
      }
    }

    build(text, null);
    new MutationObserver(function(){
      if(clock.querySelector('.fc')) return;
      var t = clock.textContent || '';
      if(t === text) return;
      var prev = text;
      text = t;
      build(t, prev);
    }).observe(clock, { childList: true, characterData: true, subtree: true });
  }

  function init(){
    function safe(fn){
      try { fn(); } catch(err){ if(window.console && console.warn) console.warn('tr2', err); }
    }
    safe(themeWipe);
    safe(odometer);
    safe(sourceFan);
    safe(toastStack);
    safe(swipeRows);
    safe(checkDraw);
    safe(deckDepth);
    safe(dragLift);
    /* The per-digit flip on the focus clock is gone: it kept two glyphs per cell
       (current + next) stacked with 3D transforms and backface-visibility, and
       Android WebView does not composite that the way desktop Chrome does, so
       every digit the timer had ever shown stayed visible on top of the next.
       The clock is now one plain text node with tabular numerals. */
    safe(decodeVisible);
    var prevShow = SD.onShow;
    SD.onShow = function(id){
      if(prevShow) prevShow(id);
      setTimeout(decodeVisible, 70);
    };
    setTimeout(decodeVisible, 600);
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  } else {
    setTimeout(init, 0);
  }
})();
/* ===== 08-loginGlassJs.js ===== */
(function(){
  var SD=window.SD, SK='studydesk.login.seen.v1', view='signin', busy=false, ui={}, wasUser=false, focusBefore, inertNodes=[];
  /* Password reset by 6-digit code. The code is made and checked on the server;
     the browser only ever holds a signed ticket. */
  var RESET_API=window.STUDYDESK_RESET_API||'https://studydesk-ai-zeta.vercel.app/api/reset';
  var rst={email:'',ticket:'',reset:'',until:0}, rstTimer=null;
  var $=function(id){return document.getElementById(id);};
  var L=function(en,ar){return SD.lang()==='ar'?ar:en;};
  var auth=function(){return SD.auth;};
  var user=function(){return auth()?auth().user():null;};
  var icons='<svg viewBox="0 0 24 24" class="on" aria-hidden="true"><path d="M2.2 12S5.8 5.6 12 5.6 21.8 12 21.8 12 18.2 18.4 12 18.4 2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3.1"/></svg><svg viewBox="0 0 24 24" class="off" aria-hidden="true"><path d="m3.4 3.4 17.2 17.2M10.2 6.2a10 10 0 0 1 11.6 5.8 14 14 0 0 1-3.7 4.2M6.6 8.1A17.4 17.4 0 0 0 2.2 12s3.6 6.4 9.8 6.4a10 10 0 0 0 3.2-.5"/></svg>';
  var googleIcon='<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285f4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11a9.4 9.4 0 0 1-4.1 6.2v5h6.7c3.9-3.6 6-8.8 6-14.8Z"/><path fill="#34a853" d="M24 44c5.5 0 10.1-1.8 13.6-4.7l-6.7-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44Z"/><path fill="#fbbc05" d="M12.6 27.9a12 12 0 0 1 0-7.8v-5.2H5.8a20 20 0 0 0 0 18.2l6.8-5.2Z"/><path fill="#ea4335" d="M24 11.7c3 0 5.7 1 7.8 3.1l5.9-5.9A19.5 19.5 0 0 0 24 4 20 20 0 0 0 5.8 14.9l6.8 5.2c1.6-4.8 6.1-8.4 11.4-8.4Z"/></svg>';
  function rstStop(){if(rstTimer){clearInterval(rstTimer);rstTimer=null;}}
  function rstPaintResend(){
    if(!ui.resend) return;
    if(view!=='code'){ui.resend.hidden=true;return;}
    var left=Math.max(0,Math.ceil((rst.until-Date.now())/1000));
    ui.resend.hidden=false;
    ui.resend.textContent=left>0?L('Send a new code in '+left+'s','كود جديد بعد '+left+' ثانية'):L('Send a new code','ابعت كود جديد');
    ui.resend.disabled=left>0||busy;
  }
  function rstTick(){
    rstStop();
    if(!rst.until) return;
    rstTimer=setInterval(function(){if(Date.now()>=rst.until) rstStop();rstPaintResend();},1000);
  }
  async function rstCall(payload){
    var r=await fetch(RESET_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    var j={};try{j=await r.json();}catch(e){}
    if(!r.ok){var err=new Error(j.code||'SERVER');err.code=j.code||'SERVER';err.ticket=j.ticket;err.left=j.left;err.wait=j.wait;throw err;}
    return j;
  }
  function message(text,ok){ui.msg.hidden=!text;ui.msg.textContent=text||'';ui.msg.dataset.ok=!!ok;}
  function mark(){['mail','pass','code','pass2'].forEach(function(k){if(ui[k]) ui[k].parentElement.classList.toggle('on',!!ui[k].value);});syncGo();}

  /* ================================================================
     The sign-in button sits still.
     It used to bolt away from the pointer on an empty form and drag a
     dashed ghost of its home spot behind it. On the real card that read
     as a broken button: the ghost landed away from the pill and the pill
     resized and tilted on the way. The travel, the leash and the click
     dodge are gone. What is left is the lit state: with both fields
     valid the button brightens, and a press runs the spinner, the tick
     and the greeting it always ran.
     ================================================================ */
  var calmMQ=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):null;
  function calm(){return !!(calmMQ && calmMQ.matches);}
  function earned(){
    var mail=ui.mail.value.trim();
    if(view==='code') return ui.code.value.replace(/\D/g,'').length===6;
    if(view==='newpass') return ui.pass.value.length>=6 && ui.pass.value===ui.pass2.value;
    if(!mail || ui.mail.validity.typeMismatch) return false;
    if(view==='reset') return true;
    return view==='signup' ? ui.pass.value.length>=6 : !!ui.pass.value;
  }
  function syncGo(){
    if(!ui.go) return;
    ui.go.classList.toggle('lit',earned());
  }
  function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}
  function greetName(){
    var u=user()||{}, n=(u.name||'').trim();
    if(!n && u.email) n=String(u.email).split('@')[0];
    return (n.split(/\s+/)[0]||'');
  }
  function resetGo(){
    if(!ui.go) return;
    ui.go.classList.remove('busy','done');
    ui.go.removeAttribute('aria-busy');
    if(ui.flip) ui.flip.classList.remove('back');
    if(ui.front){ui.front.inert=false;ui.front.removeAttribute('aria-hidden');}
  }
  /* The spinner the press folds into, the tick it turns into, then the flip
     and the greeting. Each state lands instantly when motion is reduced. */
  async function celebrate(){
    if(!ui.go) return;
    ui.go.classList.remove('busy');ui.go.classList.add('done');
    ui.go.setAttribute('aria-busy','false');
    await wait(calm()?180:750);
    if(!ui.flip || ui.overlay.hidden) return;
    var nm=greetName();
    if(ui.hiTitle){
      ui.hiTitle.textContent='';
      ui.hiTitle.appendChild(document.createTextNode(L('Welcome, ','أهلاً، ')));
      var b=document.createElement('span');b.className='nm';b.textContent=nm||L('friend','يا صاحبي');
      ui.hiTitle.appendChild(b);
    }
    if(ui.hiSub) ui.hiSub.textContent=L('Your desk is synced on this device. Opening it now.','مكتبك اتزامن على الجهاز ده. بنفتحه دلوقتي.');
    if(ui.enter) ui.enter.textContent=L('Open my desk','افتح المكتب');
    ui.flip.classList.add('back');
    if(ui.front){ui.front.inert=true;ui.front.setAttribute('aria-hidden','true');}
    if(ui.enter){try{ui.enter.focus({preventScroll:true});}catch(e){}}
    await wait(calm()?320:1500);
  }
  function paint(){
    var p=user(), phase=auth()?auth().ready():'loading';
    var one=$('profileBtn'); if(one){one.textContent=p?Array.from(p.name||p.email||'✦')[0].toUpperCase():'✦';one.title=L('Settings','الإعدادات');one.setAttribute('aria-label',one.title);}
    if(!ui.overlay) return;
    var reset=view==='reset', code=view==='code', fresh=view==='newpass', signup=view==='signup';
    var away=reset||code||fresh;
    ui.title.textContent=code?L('Enter the code','اكتب الكود'):fresh?L('Choose a new password','اختار كلمة سر جديدة'):reset?L('Reset password','استرجع كلمة السر'):signup?L('Create an account','اعمل حساب') : L('Sign in','تسجيل الدخول');
    ui.sub.textContent=reset?L('Type your account email and we’ll send a 6-digit code.','اكتب إيميل حسابك وهنبعتلك كود ٦ أرقام.')
      :code?L('We sent a 6-digit code to '+rst.email+'. Type it here.','بعتنالك كود ٦ أرقام على '+rst.email+'. اكتبه هنا.')
      :fresh?L('At least six characters, and the same one twice.','٦ حروف أو أرقام على الأقل، ونفسها مرتين.')
      :L('Open your desk on any device and pick up where you left off.','افتح مكتبك من أي جهاز وكمّل مذاكرتك من مكان ما وقفت.');
    ui.tag.textContent=L('Your study workspace','مساحة مذاكرتك');
    ui.mailL.textContent=L('Email','الإيميل');ui.passL.textContent=(signup||fresh)?L('New password','كلمة سر جديدة'):L('Password','كلمة السر');
    ui.codeL.textContent=L('6-digit code','كود ٦ أرقام');
    ui.pass2L.textContent=L('Repeat the password','اكتب كلمة السر تاني');
    ui.pass.autocomplete=(signup||fresh)?'new-password':'current-password';
    ui.mail.parentElement.hidden=code||fresh;
    ui.code.parentElement.hidden=!code;
    ui.pass.parentElement.hidden=reset||code;
    ui.pass2.parentElement.hidden=!fresh;
    ui.eye.setAttribute('aria-label',ui.pass.type==='password'?L('Show password','أظهر كلمة السر'):L('Hide password','اخفي كلمة السر'));
    ui.eye2.setAttribute('aria-label',ui.pass2.type==='password'?L('Show password','أظهر كلمة السر'):L('Hide password','اخفي كلمة السر'));
    ui.goLbl.textContent=busy?L('Working…','ثانية…'):reset?L('Send the code','ابعت الكود'):code?L('Check the code','تحقق من الكود'):fresh?L('Save the new password','احفظ كلمة السر'):signup?L('Create account','إنشاء الحساب'):L('Sign in','دخول');
    ui.googleLabel.textContent=L('Continue with Google','كمّل بجوجل');ui.google.hidden=away;
    ui.switch.textContent=(away||signup)?L('Back to sign in','ارجع لتسجيل الدخول'):L('Create an account','اعمل حساب جديد');
    ui.reset.textContent=L('Forgot password?','نسيت كلمة السر؟');ui.reset.hidden=away||signup;
    ui.guest.textContent=L('Continue without an account','كمّل من غير حساب');
    ui.note.textContent=phase==='ready'?(away?'':L('Signing in moves this device’s guest workspace into your account. Tasks, timetable, curriculum and settings sync.','لما تدخل، بيانات الضيف على الجهاز ده هتتنقل لحسابك. المهام والجدول والمنهج والإعدادات هتتزامن.')):
      phase==='loading'?L('Connecting. You can still continue as a guest.','جاري الاتصال. تقدر تكمّل كضيف عادي.'):
      phase==='unconfigured'?L('Online accounts aren’t set up yet. You can still study as a guest.','الحسابات أونلاين لسه مش جاهزة. تقدر تذاكر كضيف عادي.'):
      L('Couldn’t connect to sign in. Refresh when you’re online, or continue as a guest.','معرفناش نتصل عشان تسجّل الدخول. اعمل تحديث لما النت يرجع، أو كمّل كضيف.');
    ui.note.hidden=!ui.note.textContent;
    ui.x.setAttribute('aria-label',L('Close','إغلاق'));ui.lang.textContent=L('العربية','English');
    [ui.go,ui.google].forEach(function(b){b.disabled=busy||phase!=='ready';});
    [ui.switch,ui.reset,ui.guest,ui.x,ui.lang].forEach(function(b){b.disabled=busy;});
    ui.overlay.setAttribute('aria-busy',String(busy));
    mark();rstPaintResend();
  }
  function mode(next){
    view=next;message();
    ui.pass.value='';ui.pass.type='password';ui.eye.setAttribute('aria-pressed','false');
    if(ui.pass2){ui.pass2.value='';ui.pass2.type='password';ui.eye2.setAttribute('aria-pressed','false');}
    if(ui.code) ui.code.value='';
    if(next==='signin'||next==='signup'){rst.email='';rst.ticket='';rst.reset='';rst.until=0;rstStop();}
    paint();
  }
  function openLogin(){
    if(!ui.overlay || !ui.overlay.hidden) return;
    resetGo();
    focusBefore=document.activeElement; mode('signin'); ui.mail.value=''; mark();
    ui.overlay.hidden=false;
    inertNodes=Array.from(document.body.children).filter(function(n){return n!==ui.overlay && !n.inert && !['SCRIPT','STYLE'].includes(n.tagName);});
    inertNodes.forEach(function(n){n.inert=true;});
    ui.prevOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
    ui.title.focus({preventScroll:true});
  }
  function closeLogin(toSettings){
    if(!ui.overlay || ui.overlay.hidden) return;
    ui.pass.value='';ui.mail.value='';message();
    ui.overlay.hidden=true;document.body.style.overflow=ui.prevOverflow||'';
    inertNodes.forEach(function(n){n.inert=false;});inertNodes=[];
    if(!toSettings && focusBefore && focusBefore.isConnected && focusBefore!==document.body) focusBefore.focus({preventScroll:true});
    if(toSettings && SD.openStudySettings) SD.openStudySettings();
  }
  function guest(){if(busy) return;try{localStorage.setItem(SK,'1');}catch(e){}closeLogin(false);}
  function errorText(e){
    switch(e&&e.code){
      case 'auth/invalid-email':return L('Enter a valid email.','اكتب إيميل صحيح.');
      case 'auth/email-already-in-use':return L('This email already has an account. Try signing in or resetting your password.','الإيميل ده عليه حساب. جرّب تدخل أو تغيّر كلمة السر.');
      case 'auth/weak-password':case 'auth/password-does-not-meet-requirements':return L('Choose a stronger password.','اختار كلمة سر أقوى.');
      case 'auth/popup-blocked':return L('Allow popups for StudyDesk and try again.','اسمح بالنوافذ المنبثقة للموقع وجرّب تاني.');
      case 'auth/popup-closed-by-user':return L('The Google window closed before sign-in finished.','نافذة جوجل اتقفلت قبل ما الدخول يخلص.');
      case 'native/cancelled':return L('Google sign-in was cancelled.','الدخول بجوجل اتلغى.');
      case 'native/no-google-account-on-device':return L('Add your Google account to this phone, then try again.','ضيف حساب جوجل على الموبايل وجرّب تاني.');
      case 'auth/operation-not-allowed':case 'auth/unauthorized-domain':return L('This sign-in method isn’t set up yet.','طريقة الدخول دي لسه مش متفعّلة.');
      case 'auth/account-exists-with-different-credential':return L('Use the sign-in method you used to create this account.','ادخل بنفس الطريقة اللي عملت بيها الحساب.');
      case 'auth/network-request-failed':return L('Check your connection and try again.','اتأكد إن النت شغال وجرّب تاني.');
      case 'auth/too-many-requests':return L('Too many tries. Wait a bit and try again.','محاولات كتير. استنى شوية وجرّب تاني.');
      case 'auth/invalid-credential':case 'auth/wrong-password':case 'auth/user-not-found':return L('The email or password is incorrect.','الإيميل أو كلمة السر مش صح.');
      case 'BADCODE':return L('That code is not right. Try again.','الكود مش صح. جرّب تاني.');
      case 'EXPIRED':return L('That code has expired. Send a new one.','الكود انتهت مدته. ابعت واحد جديد.');
      case 'TRIES':return L('Too many wrong tries. Send a new code.','محاولات غلط كتير. ابعت كود جديد.');
      case 'WAIT':return L('Give it a moment, then ask for a new code.','استنى شوية وبعدين اطلب كود جديد.');
      case 'CODE':return L('Type the six digits.','اكتب الست أرقام.');
      case 'EMAIL':return L('Enter a valid email.','اكتب إيميل صحيح.');
      case 'WEAK':return L('Use at least six characters.','خلي كلمة السر ٦ حروف أو أرقام على الأقل.');
      case 'SETUP':return L('Email reset isn’t switched on yet. Try again later.','الاسترجاع بالإيميل لسه مش متفعّل. جرّب تاني بعد شوية.');
      case 'SLOW':return L('Too many tries. Wait a bit and try again.','محاولات كتير. استنى شوية وجرّب تاني.');
      case 'NOUSER':return L('There is no account with this email.','مفيش حساب بالإيميل ده.');
      case 'SERVER':return L('Couldn’t finish. Try again in a moment.','محصلش. جرّب كمان شوية.');
      default:return L('Couldn’t finish. Try again in a moment.','محصلش الدخول. جرّب كمان شوية.');
    }
  }
  function busyOn(){
    busy=true;message();paint();
    if(ui.go){ui.go.classList.remove('done');ui.go.classList.add('busy');ui.go.setAttribute('aria-busy','true');}
  }
  function busyOff(){busy=false;resetGo();paint();}
  async function startReset(email){
    if(busy) return;
    if(!email || ui.mail.validity.typeMismatch){message(L('Enter a valid email.','اكتب إيميل صحيح.'));ui.mail.focus();return;}
    busyOn();
    try{
      var j=await rstCall({action:'start',email:email});
      rst.email=String(email).trim().toLowerCase();rst.ticket=j.ticket;rst.reset='';
      rst.until=Date.now()+(Number(j.wait||45)*1000);
      busyOff();mode('code');rstTick();
      message(L('Code sent. Check your inbox, and the spam folder too.','بعتنالك الكود. بص في بريدك، وكمان في الـ spam.'),true);
      if(ui.code) ui.code.focus();
    }catch(e){
      busyOff();
      if(e.code==='WAIT'){rst.email=String(email).trim().toLowerCase();rst.until=Date.now()+(Number(e.wait||45)*1000);}
      message(errorText(e));
    }
  }
  async function checkCode(){
    if(busy) return;
    var code=ui.code.value.replace(/\D/g,'');
    if(code.length!==6){message(L('Type the six digits.','اكتب الست أرقام.'));ui.code.focus();return;}
    busyOn();
    try{
      var j=await rstCall({action:'verify',ticket:rst.ticket,code:code});
      rst.reset=j.reset;rstStop();rst.until=0;
      busyOff();mode('newpass');
      message(L('Code accepted. Pick your new password.','الكود صح. اختار كلمة السر الجديدة.'),true);
      if(ui.pass) ui.pass.focus();
    }catch(e){
      busyOff();
      if(e.ticket) rst.ticket=e.ticket;
      if(ui.code) ui.code.value='';
      mark();message(errorText(e));
      if(ui.code) ui.code.focus();
    }
  }
  async function savePassword(){
    if(busy) return;
    var pw=ui.pass.value, pw2=ui.pass2.value;
    if(pw.length<6){message(L('Use at least six characters.','خلي كلمة السر ٦ حروف أو أرقام على الأقل.'));ui.pass.focus();return;}
    if(pw!==pw2){message(L('The two passwords don’t match.','كلمتين السر مش زي بعض.'));ui.pass2.focus();return;}
    busyOn();
    try{
      await rstCall({action:'complete',reset:rst.reset,password:pw});
      var mail=rst.email;rst.reset='';rst.ticket='';
      busyOff();mode('signin');
      ui.mail.value=mail;mark();
      message(L('Password changed. Sign in with the new one.','كلمة السر اتغيرت. ادخل بيها دلوقتي.'),true);
      if(ui.pass) ui.pass.focus();
    }catch(e){busyOff();message(errorText(e));}
  }
  async function use(method){
    if(busy) return;
    if(view==='code') return checkCode();
    if(view==='newpass') return savePassword();
    if(!auth() || auth().ready()!=='ready') return;
    var email=ui.mail.value.trim(), pw=ui.pass.value;
    if(method!=='google'){
      if(!email || ui.mail.validity.typeMismatch){message(L('Enter a valid email.','اكتب إيميل صحيح.'));ui.mail.focus();return;}
      if(view!=='reset' && !pw){message(L('Enter your password.','اكتب كلمة السر.'));ui.pass.focus();return;}
      if(view==='signup' && pw.length<6){message(L('Use at least six characters.','خلي كلمة السر ٦ حروف أو أرقام على الأقل.'));ui.pass.focus();return;}
    }
    if(view==='reset') return startReset(email);
    busy=true;message();
    if(ui.go){ui.go.classList.remove('done');ui.go.classList.add('busy');ui.go.setAttribute('aria-busy','true');}
    paint();
    try{
      if(method==='google') await auth().google();
      else await auth().account(view,email,pw);
      try{localStorage.setItem(SK,'1');}catch(e){}
      await celebrate();
      closeLogin(true);
    }catch(e){message(errorText(e));}
    finally{pw='';ui.pass.value='';busy=false;resetGo();paint();}
  }
  function build(){
    var n=document.createElement('div');n.className='gl';n.id='glOverlay';n.hidden=true;n.setAttribute('data-own','1');
    n.setAttribute('role','dialog');n.setAttribute('aria-modal','true');n.setAttribute('aria-labelledby','glTitle');
    n.innerHTML='<span class="gl-orb a" aria-hidden="true"></span><span class="gl-orb b" aria-hidden="true"></span><div class="gl-in gl-auth-card"><div class="gl-flip" id="glFlip">'+
      '<div class="gl-face gl-front" id="glFront"><div class="gl-card">'+
      '<button type="button" class="gl-x" id="glX">✕</button><button type="button" class="gl-lang" id="glLang"></button>'+
      '<div class="gl-brand"><img class="gl-mark" src="./icon-180.png" alt="" aria-hidden="true" width="34" height="34"><span class="gl-bw"><b>StudyDesk</b><i id="glTag"></i></span></div>'+
      '<h2 class="gl-title" id="glTitle" tabindex="-1"></h2><p class="gl-sub" id="glSub"></p>'+
      '<form id="glForm" novalidate><div class="gl-f"><input id="glMail" type="email" autocomplete="username" dir="ltr" required><label for="glMail" id="glMailL"></label></div>'+
      '<div class="gl-f has-eye"><input id="glPass" type="password" autocomplete="current-password" required><label for="glPass" id="glPassL"></label><button id="glEye" class="gl-eye" aria-pressed="false" type="button">'+icons+'</button></div>'+
      '<div class="gl-f gl-code" hidden><input id="glCode" type="text" inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="6" required><label for="glCode" id="glCodeL"></label></div>'+
      '<div class="gl-f has-eye gl-pass2" hidden><input id="glPass2" type="password" autocomplete="new-password" required><label for="glPass2" id="glPass2L"></label><button id="glEye2" class="gl-eye" aria-pressed="false" type="button">'+icons+'</button></div>'+
      '<p class="gl-err gl-message" id="glMsg" role="status" aria-live="polite" hidden></p>'+
      '<button type="submit" id="glGo" class="gl-go"><span class="lbl" id="glGoLbl"></span><span class="sp" aria-hidden="true"><i></i></span><span class="tk" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6.5"/></svg></span></button></form>'+
      '<button type="button" id="glGoogle" class="gl-guest gl-google">'+googleIcon+'<span id="glGoogleLabel"></span></button>'+
      '<div class="gl-auth-links"><button type="button" id="glSwitch"></button><button type="button" id="glReset"></button><button type="button" id="glResend" hidden></button></div>'+
      '<button type="button" class="gl-guest" id="glGuest"></button><p class="gl-note" id="glNote"></p></div></div>'+
      '<div class="gl-face gl-back"><div class="gl-card gl-hi">'+
      '<div class="big" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 12.5 9.5 18 20 6.5"/></svg></div>'+
      '<h2 id="glHiTitle"></h2><p id="glHiSub"></p><button type="button" class="gl-enter" id="glEnter"></button></div></div>'+
      '</div></div>';
    document.body.appendChild(n);ui.overlay=n;
    ['x','lang','tag','title','sub','form','mail','mailL','pass','passL','eye','msg','go','goLbl','google','googleLabel','switch','reset','guest','note','flip','front','hiTitle','hiSub','enter','code','codeL','pass2','pass2L','eye2','resend'].forEach(function(k){ui[k]=$('gl'+k[0].toUpperCase()+k.slice(1));});
    ui.form.addEventListener('submit',function(e){e.preventDefault();use('email');});
    ui.google.addEventListener('click',function(){use('google');});
    ui.switch.addEventListener('click',function(){mode(view==='signin'?'signup':'signin');ui.title.focus();});
    ui.reset.addEventListener('click',function(){mode('reset');ui.mail.focus();});
    ui.guest.addEventListener('click',guest);ui.x.addEventListener('click',guest);
    if(ui.enter) ui.enter.addEventListener('click',function(){closeLogin(true);});
    ui.lang.addEventListener('click',function(){SD.setLang(SD.lang()==='ar'?'en':'ar');});
    ui.mail.addEventListener('input',mark);ui.pass.addEventListener('input',mark);
    ui.code.addEventListener('paste',function(){setTimeout(function(){var v=ui.code.value.replace(/\D/g,'').slice(0,6);ui.code.value=v;mark();if(v.length===6&&!busy) checkCode();},0);});
    ui.eye.addEventListener('click',function(){ui.pass.type=ui.pass.type==='password'?'text':'password';ui.eye.setAttribute('aria-pressed',ui.pass.type==='text');paint();ui.pass.focus();});
    ui.eye2.addEventListener('click',function(){ui.pass2.type=ui.pass2.type==='password'?'text':'password';ui.eye2.setAttribute('aria-pressed',ui.pass2.type==='text');paint();ui.pass2.focus();});
    ui.code.addEventListener('input',function(){var v=ui.code.value.replace(/\D/g,'').slice(0,6);if(v!==ui.code.value) ui.code.value=v;mark();if(v.length===6 && !busy) checkCode();});
    ui.pass2.addEventListener('input',mark);
    ui.resend.addEventListener('click',function(){if(busy||!rst.email) return;startReset(rst.email);});
    n.addEventListener('keydown',function(e){
      if(e.key==='Escape'){e.preventDefault();guest();}
      if(e.key!=='Tab') return;
      var items=Array.from(n.querySelectorAll('button,input')).filter(function(x){return !x.disabled && x.getClientRects().length && !x.closest('[inert]');});
      if(!items.length){e.preventDefault();return;}
      var i=items.indexOf(document.activeElement);
      if((e.shiftKey && i<=0)||(!e.shiftKey && (i<0||i===items.length-1))){e.preventDefault();items[e.shiftKey?items.length-1:0].focus();}
    });
    $('profileBtn').addEventListener('click',function(){if(SD.openStudySettings) SD.openStudySettings();else openLogin();});
    var previous=SD.onLangChange;SD.onLangChange=function(){if(previous) previous();paint();};
    var first=true;
    function authChanged(){
      var p=!!user(), waiting=auth()&&auth().ready()==='loading';
      paint();
      if(p && !busy && !ui.overlay.hidden) closeLogin(false);
      if(wasUser && !p){if(SD.closeStudySettings) SD.closeStudySettings();openLogin();}
      if(first && !waiting){
        first=false; var seen=false;try{seen=!!localStorage.getItem(SK);}catch(e){}
        if(!p && !seen && ui.overlay.hidden) openLogin();
      }
      wasUser=p;
    }
    document.addEventListener('studydesk-auth',authChanged);
    authChanged();
  }
  SD.profileUI={read:user,openLogin:openLogin};
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',build);else build();
})();
