/* STUDYDESK FIREBASE WEB APP CONFIG: replace this object with the Web app's
   firebaseConfig. This is public client config, never a service-account key. */
const firebaseConfig = {
  apiKey: 'AIzaSyDwgFd9q0Z0JN_ZgD2Bs1j18X3_I1pK6hI',
  authDomain: 'studydesk-f1462.firebaseapp.com',
  projectId: 'studydesk-f1462',
  storageBucket: 'studydesk-f1462.firebasestorage.app',
  messagingSenderId: '595077101013',
  appId: '1:595077101013:web:01b67df38cea8fa740395c',
  measurementId: 'G-LGXS4KWX0D'
};
const SDK = '12.7.0';
/* Account deletion runs on the server (api/account.js) so the synced workspace
   and the reminder subscriptions are erased by the project, not by a browser
   that could be interrupted halfway. */
const ACCOUNT_API = window.STUDYDESK_ACCOUNT_API || 'https://studydesk-ai-zeta.vercel.app/api/account';
const SD = window.SD, store = SD.studyStore;
const configured = ['apiKey','authDomain','projectId','appId'].every(k => !!firebaseConfig[k]);
const dispatch = type => document.dispatchEvent(new Event(type));
const numberOfBytes = str => new TextEncoder().encode(str).length;
let fb, auth, db, publicUser = null, session = null, interactive = false, phase = configured ? 'loading' : 'unconfigured';
let syncStatus = 'pending';
function status(next){ if(syncStatus !== next){ syncStatus=next; dispatch('studydesk-sync'); } }
function current(s){ return session===s && auth.currentUser && auth.currentUser.uid===s.uid; }
function stop(){
  if(!session) return;
  clearTimeout(session.timer);
  if(session.unsubscribe) session.unsubscribe();
  session=null;
}
function later(ms=650){
  const s=session;
  if(!s) return;
  clearTimeout(s.timer);
  if(!navigator.onLine){ status('offline'); return; }
  if(s.busy){ s.again=true; return; }
  s.timer=setTimeout(()=>flush(s),ms);
}
function hasLocalWinner(s, remote){
  /* true when this device still holds something the cloud copy does not */
  return store.needsPush(s.uid, remote);
}
function applyRemote(s, data){
  if(!current(s)) return;
  if(store.accept(s.uid, data)) SD.refreshWorkspace();
}
let lastSyncError = null;
function failure(s, err){
  lastSyncError = String((err && (err.code || err.message)) || err || 'unknown');
  if(!current(s)) return;
  const code=err && (err.code || err.message);
  if(['permission-denied','unauthenticated','sync/schema','sync/too-large'].includes(code)){
    status(code==='sync/too-large'?'too-large':'error');
    return;
  }
  status(navigator.onLine?'error':'offline');
  const delay=s.delay;
  s.delay=Math.min(s.delay*2,60000);
  later(delay);
}
async function flush(s){
  if(!current(s) || s.busy || !navigator.onLine) return;
  s.busy=true; s.again=false; status('pending');
  try {
    // Transactions compare against freshly read server state, never re-send a
    // stale queued document. The per-UID local workspace is our durable outbox.
    const merged=await fb.runTransaction(db, async tx=>{
      const snap=await tx.get(s.ref);
      if(!current(s)) throw Error('sync/account-changed');
      const remote=store.decode(snap.exists()?snap.data():null);
      const local=store.cloud(s.uid);
      let dirty=false;
      for(const k of Object.keys(local)){
        const mine=local[k], theirs=remote[k];
        if(!theirs){ remote[k]=mine; dirty=true; continue; }
        if(k==='prefs'){
          /* prefs carries the packed stores, so it is compared on the settings
             alone and pushed whenever either the settings or the pack moved */
          const mineClean=store.cleanPrefs(mine.raw), theirsClean=store.cleanPrefs(theirs.raw);
          if(mineClean!==theirsClean || store.packNewer(mine.raw, theirs.pack)){
            const base=mineClean!==theirsClean ? (store.newer(mine,theirs)?mineClean:theirsClean) : theirsClean;
            const built=s.stripPack ? {pack:{},top:0} : store.packFor(s.uid, remote);
            remote[k]={raw:store.attachPackObject(base, built.pack), updatedAt:Math.max(mine.updatedAt||0, theirs.updatedAt||0, built.top||0)+1, writer:mine.writer};
            dirty=true;
          }
          continue;
        }
        /* merge, never replace: a task added on the phone and a note written on
           the laptop both survive the same push */
        const merged=store.merge(k, mine.raw, theirs.raw, store.newer(mine,theirs));
        if(merged!==theirs.raw){
          remote[k]={raw:merged, updatedAt:Math.max(mine.updatedAt||0, theirs.updatedAt||0)+1, writer:mine.writer};
          dirty=true;
        }
      }
      if(dirty){
        /* Firestore allows 1 MB per document. The workspace now carries the
           flashcards, exams, notes, mistakes and XP too, so instead of failing
           the whole push when one store is huge, drop the biggest rebuildable
           store and keep everything else syncing. */
        let stores=store.wire(remote);
        if(numberOfBytes(JSON.stringify({version:1,stores}))>900000){
          /* one oversized store must not stop the rest of the workspace */
          stores=store.fit(stores, 900000);
          status('too-large');
        }
        tx.set(s.ref,{version:1,stores:stores});
      }
      return remote;
    });
    if(!current(s)) return;
    s.delay=1800; applyRemote(s,merged);
    if(hasLocalWinner(s,merged)) s.again=true;
    else status(navigator.onLine?'synced':'offline');
  } catch(err){
    // Clear busy before scheduling backoff. A newer local edit can retry sooner.
    s.busy=false; failure(s,err);
  } finally {
    s.busy=false;
    if(s.again && current(s)) later();
  }
}
function startSync(uid){
  const s=session={uid,ref:fb.doc(db,'studydeskUsers',uid),timer:null,unsubscribe:null,busy:false,again:false,delay:1800};
  status(navigator.onLine?'pending':'offline');
  s.unsubscribe=fb.onSnapshot(s.ref,{includeMetadataChanges:true},snap=>{
    if(!current(s) || snap.metadata.hasPendingWrites) return;
    try {
      const remote=store.decode(snap.exists()?snap.data():null);
      applyRemote(s,remote);
      if(!snap.metadata.fromCache){
        if(hasLocalWinner(s,remote)) { if(!s.busy) later(); }
        else status(navigator.onLine?'synced':'offline');
      } else if(!navigator.onLine) status('offline');
    } catch(err){ failure(s,err); }
  },err=>failure(s,err));
  if(Object.keys(store.cloud(uid)).length) later();
}
function applyUser(user){
  const old=publicUser && publicUser.uid;
  const uid=user ? user.uid : null;
  const onboarding=interactive;
  if(uid!==old){
    stop();
    try { store.activate(uid, onboarding || (uid && !store.hasLocalCopy(uid))); }
    catch(err){
      // Never fall back to the previous account if the browser is out of space.
      store.activate(uid,false);
      if(onboarding) SD.toast(SD.lang()==='ar'?'ملفات الضيف لسه على الجهاز. افتح مساحة في المتصفح عشان تنقلها.':'Guest data is still on this device. Free browser space before importing it.','err');
    }
    publicUser=user ? {uid,name:user.displayName||'',email:user.email||''} : null;
    SD.refreshWorkspace(true);
    if(uid) startSync(uid);
  }
  phase='ready';
  dispatch('studydesk-auth');
}
/* The SDK is fetched on demand: on a device that has signed in before, at
   start; otherwise only when someone actually taps sign in. That keeps 157 KB
   of Firebase off the first load for a guest. */
let sdkPromise=null;
function loadSdk(){
  if(sdkPromise) return sdkPromise;
  sdkPromise=(async function(){
    try {
      const [appApi,authApi,dbApi]=await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-auth.js`),
        import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-firestore.js`)
      ]);
      fb={...authApi,...dbApi};
      const app=appApi.initializeApp(firebaseConfig);
      auth=fb.getAuth(app);
      try {
        db=fb.initializeFirestore(app,{localCache:fb.persistentLocalCache({tabManager:fb.persistentMultipleTabManager()})});
      } catch(e){ db=fb.getFirestore(app); }
      await new Promise(function(resolve){
        const stop=fb.onAuthStateChanged(auth,function(user){ stop(); applyUser(user); resolve(); },function(){ stop(); phase='failed'; dispatch('studydesk-auth'); resolve(); });
      });
    } catch(e){ phase='failed'; dispatch('studydesk-auth'); }
  })();
  return sdkPromise;
}
async function ensureReady(){
  /* Anything that touches Firebase loads it first; a guest who never signs in
     never pays for it. */
  if(!fb) await loadSdk();
  if(!fb) throw Error('study/auth-unavailable');
}
SD.auth = {
  ready:()=>phase,
  user:()=>publicUser,
  status:()=>syncStatus,
  async account(mode,email,password){
    await ensureReady();
    interactive=true;
    try {
      const result=await (mode==='signup'?fb.createUserWithEmailAndPassword(auth,email,password):fb.signInWithEmailAndPassword(auth,email,password));
      if(!publicUser || publicUser.uid!==result.user.uid) applyUser(result.user);
    } finally { interactive=false; }
  },
  async google(){
    await ensureReady();
    interactive=true;
    try {
      // APP-ONLY: inside the Android app the native flow returns a Google ID
      // token, which Firebase exchanges for the same account the web uses.
      // In a browser SD.nativeGoogle returns null and the popup runs as before.
      const native = window.SD.nativeGoogle ? window.SD.nativeGoogle() : null;
      const result = native
        ? await fb.signInWithCredential(auth,fb.GoogleAuthProvider.credential(await native))
        : await fb.signInWithPopup(auth,new fb.GoogleAuthProvider());
      if(!publicUser || publicUser.uid!==result.user.uid) applyUser(result.user);
    } finally { interactive=false; }
  },
  async reset(email){ await ensureReady(); return fb.sendPasswordResetEmail(auth,email); },
  async signOut(){ await ensureReady(); await fb.signOut(auth); if(publicUser) applyUser(null); },
  /* Which sign-in this account uses, so the delete page knows whether to ask
     for a password or to re-run the Google prompt. */
  provider(){
    const user=auth && auth.currentUser;
    if(!user) return '';
    const ids=(user.providerData||[]).map(p=>p.providerId);
    return ids.includes('google.com') ? 'google.com' : (ids[0]||'');
  },
  /* Delete the account and everything with it, in an order that never leaves
     the user locked out of data that was already erased:
       1. re-prove the account (password, or the Google prompt), so the last
          step cannot fail for a stale session;
       2. ask the server to erase the synced workspace and the reminders;
       3. delete the Firebase sign-in record;
       4. drop this device's private copy. */
  async deleteAccount(password){
    await ensureReady();
    const user=auth && auth.currentUser;
    if(!user) throw Error('study/not-signed-in');
    const ids=(user.providerData||[]).map(p=>p.providerId);
    if(ids.includes('google.com')){
      const native = window.SD.nativeGoogle ? window.SD.nativeGoogle() : null;
      if(native) await fb.reauthenticateWithCredential(user,fb.GoogleAuthProvider.credential(await native));
      else await fb.reauthenticateWithPopup(user,new fb.GoogleAuthProvider());
    }else{
      if(!password) throw Error('study/needs-password');
      await fb.reauthenticateWithCredential(user,fb.EmailAuthProvider.credential(user.email||'',password));
    }
    const uid=user.uid;
    const token=await user.getIdToken(true);
    const r=await fetch(ACCOUNT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete',idToken:token})});
    const out=await r.json().catch(()=>null);
    if(!r.ok||!out||!out.ok) throw Error('account/'+((out&&out.code)||r.status));
    await fb.deleteUser(user);
    try{ store.forget(uid); }catch(e){}
    if(publicUser) applyUser(null);
    return out;
  },
  retrySync(){ later(0); },
  async idToken(){ await ensureReady(); return (auth && auth.currentUser) ? auth.currentUser.getIdToken() : null; },
  uid(){ return publicUser ? publicUser.uid : null; },
  lastError(){ return lastSyncError; }
};
store.changed=()=>{
  status(navigator.onLine?'pending':'offline');
  later();
};
function reattach(){
  /* A listener that errored (rules, a dropped token) used to stay dead until a
     full reload, so a second device only saw stale data. Re-attach it. */
  if(!session) return;
  const uid=session.uid;
  stop();
  startSync(uid);
}
window.addEventListener('online',()=>{ if(session && (syncStatus==='error'||syncStatus==='too-large')) reattach(); else later(0); });
window.addEventListener('offline',()=>{ if(session) status('offline'); });
window.addEventListener('focus',()=>{
  if(!session) return;
  if(syncStatus==='error'||syncStatus==='too-large') reattach();
  else if(syncStatus!=='synced') later(100);
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible' && session && (syncStatus==='error'||syncStatus==='too-large')) reattach();
});

/* The Firebase SDK is ~184 KB. Loading it before the first paint delayed
   everything else on a slow connection, so it now starts right after the page
   has painted. Until it is ready the login card shows its connecting note and
   the app runs on the device copy of the workspace. */
function afterPaint(fn){
  if(document.readyState === 'complete') return setTimeout(fn, 0);
  window.addEventListener('load', function(){ setTimeout(fn, 0); }, { once: true });
}
function savedSession(){
  /* Firebase keeps the signed-in user in an IndexedDB database. If it is not
     there, nobody is signed in on this device and the SDK can wait. */
  try {
    if(!window.indexedDB || !indexedDB.databases) return Promise.resolve(true);
    return indexedDB.databases().then(function(list){
      return (list||[]).some(function(d){ return d && d.name && d.name.indexOf('firebaseLocalStorage') === 0; });
    }).catch(function(){ return true; });
  } catch(e){ return Promise.resolve(true); }
}
/* The AI endpoints count a signed-in student against their account rather than
   their IP. assets/security.js asks for a token before each call; this is the
   only place that can mint one. A guest simply gets null and stays a guest. */
SD.getIdToken = async function(){
  try{
    if(!auth || !auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  }catch(e){ return null; }
};
window.SD_GET_ID_TOKEN = function(){ return SD.getIdToken(); };

SD.firebaseLoad = loadSdk;
if(!configured){ dispatch('studydesk-auth'); }
else afterPaint(async function(){
  if(await savedSession()){ loadSdk(); return; }
  /* No session on this device: the login card works without the SDK, and the
     first tap on sign in fetches it. */
  phase='ready';
  dispatch('studydesk-auth');
});
