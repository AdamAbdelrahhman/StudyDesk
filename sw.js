/* StudyDesk service worker.
   One job: show the daily reminder push, and open the app when it is tapped.
   Everything else (tasks, timetable, focus history) stays in the page. */

self.addEventListener('install', function(){
  self.skipWaiting();
});

self.addEventListener('activate', function(event){
  event.waitUntil(self.clients.claim());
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
