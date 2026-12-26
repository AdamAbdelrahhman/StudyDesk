/* StudyDesk: attach the signed-in student's ID token to the AI calls.
 *
 * Why a fetch patch and not edits in the app bundles: the app ships as minified
 * files built from src/*.src.js, and this is one small, readable file that can
 * be reviewed on its own. It touches only POSTs to the StudyDesk API host, only
 * when the body is JSON, and it never changes anything else about the request.
 *
 * What it buys:
 *   - the server counts a signed-in student against their account (100 tutor
 *     calls an hour) instead of their IP, so a shared school network is not a
 *     shared quota,
 *   - a guest with no token still works, on the tighter guest cap.
 *
 * If the token is stale (the student signed out on another device) the server
 * answers 401 with code AUTH; this retries that one request without the token so
 * the student lands on the guest cap instead of seeing an error.
 */
(function(){
  var HOSTS = ['studydesk-ai-zeta.vercel.app'];
  var PATHS = /^\/api\/(chat|photo)$/;
  if (typeof window === 'undefined' || !window.fetch) return;
  var nativeFetch = window.fetch.bind(window);

  function apiUrl(input){
    var raw = typeof input === 'string' ? input : (input && input.url) || '';
    if (!raw) return null;
    try {
      var u = new URL(raw, window.location.href);
      if (HOSTS.indexOf(u.hostname) === -1) return null;
      if (!PATHS.test(u.pathname)) return null;
      return u;
    } catch(e){ return null; }
  }

  function withBody(init, body){
    var next = {};
    for (var k in init) if (Object.prototype.hasOwnProperty.call(init, k)) next[k] = init[k];
    next.body = JSON.stringify(body);
    return next;
  }

  window.fetch = function(input, init){
    init = init || {};
    var method = String(init.method || 'GET').toUpperCase();
    if (method !== 'POST' || !apiUrl(input) || typeof init.body !== 'string') {
      return nativeFetch(input, init);
    }
    var body;
    try { body = JSON.parse(init.body); } catch(e){ return nativeFetch(input, init); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return nativeFetch(input, init);

    var token = null;
    try {
      token = typeof window.SD_GET_ID_TOKEN === 'function' ? window.SD_GET_ID_TOKEN() : null;
    } catch(e){ token = null; }
    return Promise.resolve(token).then(function(value){
      if (!value) return nativeFetch(input, init);
      body.idToken = value;
      return nativeFetch(input, withBody(init, body)).then(function(res){
        if (!res || res.status !== 401) return res;
        return res.clone().json().then(function(payload){
          if (!payload || payload.code !== 'AUTH') return res;
          var retry = {};
          for (var k in body) if (Object.prototype.hasOwnProperty.call(body, k) && k !== 'idToken') retry[k] = body[k];
          return nativeFetch(input, withBody(init, retry));
        }).catch(function(){ return res; });
      });
    });
  };
})();
