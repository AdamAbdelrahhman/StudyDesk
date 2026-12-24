/* StudyDesk service worker.
   Two jobs now:
   1. keep the app itself on the device, so StudyDesk opens with no connection
      and the timetable, notes, flashcards, tests and the mistakes notebook
      keep working (they all live in the browser's own storage);
   2. show the daily reminder push, and open the app when it is tapped.

   What is cached: the page, the manifest, the icons and reminder-schedule.js.
   The Ministry book PDFs are served by a host that sends no CORS header, so
   they cannot be pulled into the cache by the page; a book you have opened
   once is still whatever the browser's own HTTP cache kept, which is not
   something this worker can promise.

   Freshness: the page itself is network-first, so an online visit always gets
   the newest build and the cache is only the fallback. Everything else is
   stale-while-revalidate. The cache name carries the build stamp, so a new
   build starts a new cache and the old one is dropped on activate. */

var SW_VERSION = '20261224-1230';
var CACHE = 'studydesk-' + SW_VERSION;
var SHELL = ['./', './index.html', './manifest.json', './reminder-schedule.js',
  './assets/app.css',
  './assets/data/catalogueData.js',
  './assets/data/lessonsSeed.js',
  './assets/data/quizBankData.js',
  './assets/js/01-studyWorkspace.js',
  './assets/js/02-block.js',
  './assets/js/03-block.js',
  './assets/js/04-block.js',
  './assets/js/05-block.js',
  './assets/js/06-block.js',
  './assets/js/07-block.js',
  './assets/js/08-loginGlassJs.js',
  './assets/js/09-block.js',
  './assets/js/10-sdSettingsJs.js',
  './assets/js/11-block.js',
  './assets/js/12-studyFirebase.js',
  './assets/js/13-block.js',
  './assets/js/14-block.js',
  './assets/js/15-lkJs.js',
  './assets/js/16-sdFocusPush.js',
  './assets/js/17-block.js',
  './assets/js/18-sdIntelJs.js',
  './assets/js/19-sdQuizBank.js',
  './assets/js/20-sdMistakesJs.js',
  './assets/js/21-sdGameJs.js',
  './assets/js/22-sdExamJs.js',
  './assets/js/23-sdQuizJs.js',
  './icon-180.png', './icon-192.png', './icon-512.png',
  './icon-gold-180.png', './icon-gold-192.png', './icon-gold-512.png',
  './icon-gold-maskable-512.png', './favicon-gold.ico'];

self.addEventListener('install', function(event){
  event.waitUntil((async function(){
    var cache = await caches.open(CACHE);
    /* one failure must not abort the install: a missing icon should never
       cost the whole offline copy */
    await Promise.all(SHELL.map(function(url){
      return cache.add(new Request(url, { cache: 'reload' })).catch(function(){});
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', function(event){
  event.waitUntil((async function(){
    var names = await caches.keys();
    await Promise.all(names.map(function(n){
      if(n !== CACHE && n.indexOf('studydesk-') === 0) return caches.delete(n);
    }));
    await self.clients.claim();
  })());
});

/* Stale-icon guard.
   Windows and Chrome keep the icon a site was installed with, and the HTTP
   cache can answer for manifest.json and the icon files. The page and the
   manifest both carry a version query, but for these files only we also force
   a revalidation, so a cached copy can never be handed to an installer. */
var ICON_RE = /(^|\/)(manifest\.json|favicon[^\/]*\.ico|icon-[^\/]*\.png)$/;

function timeout(ms){
  return new Promise(function(resolve){
    setTimeout(function(){ resolve(null); }, ms);
  });
}

self.addEventListener('fetch', function(event){
  var req = event.request;
  if(req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* the page: newest copy when the network answers, the cached copy when it
     does not. This is what makes the app open offline. */
  if(req.mode === 'navigate'){
    /* Instant repeat visits: answer from the cached shell at once and fetch a
       newer build in the background, so the next open is already the new one.
       Asset URLs carry the build stamp, so a shell always matches its assets. */
    event.respondWith((async function(){
      var cached = await caches.match('./index.html');
      var refresh = fetch(req, { cache: 'reload' }).then(function(fresh){
        if(fresh && fresh.ok) caches.open(CACHE).then(function(c){ c.put('./index.html', fresh.clone()); });
        return fresh;
      }).catch(function(){ return null; });
      if(cached){ event.waitUntil(refresh); return cached; }
      var fresh = await Promise.race([refresh, timeout(8000)]);
      if(fresh) return fresh;
      return new Response('', { status: 504, statusText: 'offline' });
    })());
    return;
  }

  if(url.origin !== self.location.origin) return;

  if(ICON_RE.test(url.pathname)){
    event.respondWith(fetch(req, { cache: 'reload' }).catch(function(){ return fetch(req); }));
    return;
  }

  event.respondWith((async function(){
    var cache = await caches.open(CACHE);
    var hit = await cache.match(req);
    var network = fetch(req).then(function(res){
      if(res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(function(){ return null; });
    if(hit) return hit;
    var res = await network;
    return res || new Response('', { status: 504, statusText: 'offline' });
  })());
});

/* The page can ask which build the worker is holding, so a mismatch after a
   deploy can be shown instead of guessed at. */
self.addEventListener('message', function(event){
  var data = event.data || {};
  if(data.type === 'sd-version' && event.source){
    try { event.source.postMessage({ type: 'sd-version', version: SW_VERSION }); } catch (e) {}
  }
});

self.addEventListener('push', function(event){
  var data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (err) {
    try { data = { body: event.data ? event.data.text() : '' }; } catch (e2) { data = {}; }
  }
  var title = data.title || 'StudyDesk';
  var options = {
    body: data.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    dir: data.dir === 'rtl' ? 'rtl' : 'auto',
    lang: data.lang || 'en',
    tag: data.tag || 'studydesk-daily',
    renotify: true,
    data: { url: data.url || './index.html', at: Date.now() }
  };
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
      list.forEach(function(c){
        try { c.postMessage({ type: 'sd-push', title: title, body: options.body, at: Date.now() }); } catch (e) {}
      });
    })
  ]));
});

self.addEventListener('notificationclick', function(event){
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) { c.focus(); return; }
    }
    return self.clients.openWindow(url);
  }));
});
