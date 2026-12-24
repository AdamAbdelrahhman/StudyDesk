/* ===== 09-block.js ===== */
/* Sessions-as-tasks: the Arabic for the strings this layer adds. */
(function(){
  var SD = window.SD;
  if(!SD || !SD.i18n) return;
  var D = SD.i18n.dict, R = SD.i18n.rules;
  var add = {
    'Timetable':'جدول',
    'Show fewer sessions':'اعرض أقل',
    'Mark done':'علّمها خلصت'
  };
  for(var k in add){ if(Object.prototype.hasOwnProperty.call(add, k) && !D[k]) D[k] = add[k]; }
  R.push([/^(\d+) sessions?$/, '$1 حصة']);
  R.push([/^Show all (\d+) sessions?$/, 'اعرض كل الحصص ($1)']);
})();
/* ===== 10-sdSettingsJs.js ===== */
(function(){
  var SD = window.SD;
  var dlg, box;
  var paths = {
    back:'<path d="m15 18-6-6 6-6"/>',next:'<path d="m9 18 6-6-6-6"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',
    edit:'<path d="M12 20H4V4h9m-4 11 1-4 7-7a2 2 0 0 1 3 3l-7 7-4 1Z"/>',
    theme:'<path d="M20.9 13.5A9 9 0 1 1 10.5 3.1a7 7 0 0 0 10.4 10.4Z"/>',
    lang:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9c2.3 2.5 3.5 5.5 3.5 9S14.3 18.5 12 21c-2.3-2.5-3.5-5.5-3.5-9S9.7 5.5 12 3Z"/>',
    text:'<path d="M3 18 8 6l5 12m-8.5-4h7m2.5 4 3.5-8h1L22 18m-6.5-2h5"/>',
    study:'<path d="M3 5h5a4 4 0 0 1 4 4v11a4 4 0 0 0-4-4H3V5Zm18 0h-5a4 4 0 0 0-4 4v11a4 4 0 0 1 4-4h5V5Z"/>',
    cal:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/>',
    goal:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    data:'<path d="M5 13v6h14v-6m-7-9v10m-4-4 4 4 4-4"/>',
    reset:'<path d="M4 11a8 8 0 1 1 3 7M4 5v6h6"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    bell:'<path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 6.5-2.5 8.5h17c0-2-2.5-2.5-2.5-8.5"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/>',
    download:'<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 20h14"/>',
    tick:'<path d="m5 12 4 4L19 6"/>',
    trash:'<path d="M4 7h16M9 7V5h6v2m-8 0 1 13h8l1-13M10 11v6m4-6v6"/>',
    shield:'<path d="M12 3.5 5 6v6c0 4 3 7.2 7 8.5 4-1.3 7-4.5 7-8.5V6l-7-2.5Z"/><path d="m9 12 2 2 4-4"/>'
  };
  function L(en,ar){return SD.lang() === 'ar' ? ar : en;}
  function mk(tag, cls, text){return SD.el(tag, cls, text);}
  function icon(name){
    var n = document.createElementNS('http://www.w3.org/2000/svg','svg');
    n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');
    n.setAttribute('class','set-icon' + (name === 'next' || name === 'back' ? ' set-chevron' : ''));
    n.innerHTML = paths[name];return n;
  }
  function btn(cls, fn){var b=mk('button',cls);b.type='button';if(fn)b.addEventListener('click',fn);return b;}
  function tool(name, label, fn){var b=btn('set-ctl',fn);b.setAttribute('aria-label',label);b.appendChild(icon(name));return b;}
  function add(node, nodes){nodes.forEach(function(n){if(n)node.appendChild(n);});return node;}
  function group(label){
    var g=mk('section','set-group');var stack=mk('div','set-stack');
    add(g,[label && mk('h3','',label),stack]);box.appendChild(g);return stack;
  }
  function row(stack, glyph, label, detail, fn, tail, extra){
    var b=btn('set-row'+(extra?' '+extra:''),fn);
    var lead=add(mk('span','set-leading'),[icon(glyph)]);
    var trail=tail === false ? null : add(mk('span','set-right'),[icon(tail||'next')]);
    add(b,[lead,mk('span','set-label',label),detail && mk('span','set-detail',detail),trail]);stack.appendChild(b);return b;
  }
  function focus(n){if(n)try{n.focus({preventScroll:true});}catch(e){n.focus();}}
  var SITE='https://adamabdelrahhman.github.io/StudyDesk/';
  var APK_URL='https://github.com/AdamAbdelrahhman/StudyDesk/releases/download/apk-latest/app-debug.apk';
  var titles={home:['Settings','الإعدادات'],theme:['Theme','الثيم'],lang:['Language','اللغة'],size:['Text size','حجم الخط'],grade:['School grade','الصف الدراسي'],term:['School term','الترم'],reset:['Sign out','تسجيل الخروج'],del:['Delete account','حذف الحساب'],about:['About StudyDesk','عن StudyDesk'],remind:['Reminders','التذكيرات']};
  var themes=[['dark','Dark gold','ذهبي داكن'],['nocturne','Nocturne','ليلي'],['paper','Paper','ورقي'],['signal','Signal','تباين عالي'],['aurora','Aurora','أورورا'],['sand','Sand','رملي'],['forest','Forest','غابة'],['bloom','Bloom','وردي']];
  var sizes=['90%','95%','100%','108%','116%'];
  function prefs(){return SD.prefs.get();}
  function themeNow(){var t=themes.find(function(x){return x[0]===prefs().theme;})||themes[0];return L(t[1],t[2]);}
  function fsNow(){var i=prefs().fs;return Number.isInteger(i)&&sizes[i]?i:2;}
  function gradeNow(){var g=SD.$('catGrade');return g&&g.selectedOptions[0]?g.selectedOptions[0].textContent:'';}
  function terms(){return Array.from(document.querySelectorAll('#catTerm button[data-term]'));}
  function termNow(){var active=terms().find(function(x){return x.getAttribute('aria-pressed')==='true';});return active?active.textContent.trim():'';}
  function go(page){return function(){render(page,true);};}
  function close(){if(dlg&&dlg.open)dlg.close();}
  function show(){
    if(!dlg){
      dlg=mk('dialog','');dlg.id='sdSettings';dlg.setAttribute('data-own','1');dlg.setAttribute('aria-labelledby','sdSettingsTitle');
      document.body.appendChild(dlg);
      dlg.addEventListener('click',function(e){if(e.target===dlg)close();});
      dlg.addEventListener('close',function(){if(!dlg.open&&SD.$('glOverlay').hidden&&!document.querySelector('#sdBackup:not([hidden])'))focus(SD.$('profileBtn'));});
    }
    render('home');if(!dlg.open)dlg.showModal();focus(SD.$('sdSettingsTitle'));
  }
  function header(page){
    var head=mk('header','set-head');
    var h=mk('h2','',L.apply(null,titles[page]));h.id='sdSettingsTitle';h.tabIndex=-1;
    var lead=add(mk('div','set-head-text'),[mk('div','set-kicker','StudyDesk'),h]);
    box.appendChild(add(head,[page!=='home'&&tool('back',L('Back to settings','رجوع للإعدادات'),go('home')),lead,tool('x',L('Close settings','إغلاق الإعدادات'),close)]));
    return h;
  }
  function home(){
    var p=SD.profileUI.read();
    var account=group(L('Account','الحساب'));
    var initial=p ? Array.from(p.name||p.email||'✦')[0].toUpperCase() : '✦';
    var label=mk('b','',p?(p.name||L('Signed in','مسجّل الدخول')):L('Guest','ضيف'));label.dir='auto';
    var email=mk('small','',p?p.email:L('Sign in to sync your study data','سجّل دخول عشان تزامن مذاكرتك'));email.dir='auto';
    var accountRow=p?mk('div','set-row set-account'):btn('set-row set-account',function(){close();SD.profileUI.openLogin();});
    accountRow.id='sdSettingsAccount';
    add(account,[add(accountRow,[mk('span','set-avatar',initial),add(mk('div','set-identity set-label'),[label,email]),!p&&add(mk('span','set-right'),[icon('next')])])]);
    if(p){
      var sync=row(account,'data',L('Device sync','المزامنة بين الأجهزة'),'',function(){SD.auth.retrySync();},false);
      var syncLabel=mk('span','set-detail');syncLabel.id='sdSyncStatus';syncLabel.setAttribute('role','status');sync.appendChild(syncLabel);paintSync();
      var backup=row(account,'data',L('Download data before sync','نزّل نسخة قبل المزامنة'),null,function(){SD.studyStore.downloadSnapshot();},false);
      backup.id='sdBeforeSync';backup.hidden=!SD.studyStore.hasSnapshot();
    }
    var appearance=group(L('Appearance','المظهر'));
    row(appearance,'theme',L('Theme','الثيم'),themeNow(),go('theme')).id='sdPrefTheme';
    row(appearance,'lang',L('Language','اللغة'),L('English','العربية'),go('lang')).id='sdPrefLang';
    row(appearance,'text',L('Text size','حجم الخط'),sizes[fsNow()],go('size')).id='sdPrefSize';
    var study=group(L('Study preferences','تفضيلات المذاكرة'));
    if(SD.$('catGrade')&&SD.$('catGrade').options.length)row(study,'study',L('School grade','الصف الدراسي'),gradeNow(),go('grade')).id='sdPrefGrade';
    if(terms().length)row(study,'cal',L('School term','الترم'),termNow(),go('term')).id='sdPrefTerm';
    var focusLink=document.querySelector('#nav a[href="#focus"]');
    var goal=SD.$('goalTarget');
    if(focusLink&&goal)row(study,'goal',L('Daily focus goal','هدف التركيز اليومي'),goal.textContent+' '+L('min','دقيقة'),function(){close();focusLink.click();focus(document.querySelector('#startBtn'));});
    if(SD.settingsExtras)SD.settingsExtras({group:group,row:row,L:L,go:go,close:close,render:render});
    /* the published APK, next to the browser's own install row. A plain anchor
       so the phone downloads it the normal way; inside the Android app itself
       there is nothing to download. */
    if(!document.documentElement.classList.contains('sd-native')){
      var appStack=group(L('Android app','تطبيق أندرويد'));
      var apk=mk('a','set-row');
      apk.id='sdAndroidApk';
      apk.href=APK_URL;
      apk.rel='noopener';
      apk.setAttribute('download','studydesk.apk');
      apk.setAttribute('data-own','1');
      add(apk,[add(mk('span','set-leading'),[icon('download')]),
        mk('span','set-label',L('Download for Android','نزّل نسخة أندرويد')),
        mk('span','set-detail',L('APK','ملف APK'))]);
      appStack.appendChild(apk);
    }
    if(SD.openBackup)row(group(L('Data','البيانات')),'data',L('Backup and restore','النسخ الاحتياطي والاسترجاع'),null,function(){close();SD.openBackup();var modal=SD.$('sdBackup');if(modal)focus(modal.querySelector('button'));});
    if(p){
      var security=group(L('Security and sign-in','الدخول والأمان'));
      row(security,'reset',L('Sign out','تسجيل الخروج'),null,go('reset'),'next','set-danger');
      row(security,'trash',L('Delete account and data','حذف الحساب والبيانات'),null,go('del'),'next','set-danger').id='sdDeleteRow';
    }
    var about=group(L('About','عن التطبيق'));
    row(about,'info',L('About StudyDesk','عن StudyDesk'),null,go('about'));
    /* The two pages Google Play asks every app with accounts to publish. */
    [['privacy','shield',L('Privacy policy','سياسة الخصوصية')],
     ['delete-account','trash',L('How to delete your account','إزاي تحذف حسابك')]].forEach(function(x){
      var a=mk('a','set-row');a.href=SITE+x[0]+'.html';a.target='_blank';a.rel='noopener';a.setAttribute('data-own','1');
      add(a,[add(mk('span','set-leading'),[icon(x[1])]),mk('span','set-label',x[2])]);
      about.appendChild(a);
    });
  }
  function option(stack, glyph, label, selected, apply){
    var b=row(stack,glyph,label,null,function(){apply();render('home',true);},selected?'tick':false);
    b.setAttribute('aria-pressed',selected?'true':'false');
  }
  function actions(a,b){return add(mk('div','set-actions'),[a,b]);}
  function paintSync(){
    var text=SD.$('sdSyncStatus'), b=SD.$('sdBeforeSync');
    if(text && SD.auth){
      var values={synced:['Up to date','تمت المزامنة'],pending:['Syncing…','جاري المزامنة…'],offline:['Saved on this device','محفوظ على الجهاز'],error:['Couldn’t sync. Tap to retry.','المزامنة وقفت. دوس وحاول تاني.'],'too-large':['Too large to sync. Saved here.','البيانات كبيرة. محفوظة هنا.']};
      text.textContent=L.apply(null,values[SD.auth.status()]||values.pending);
    }
    if(b) b.hidden=!SD.studyStore.hasSnapshot();
  }
  document.addEventListener('studydesk-sync', paintSync);
  document.addEventListener('studydesk-workspace',function(){
    if(!dlg||!dlg.open) return;
    if(dlg.dataset.lang!==SD.lang()) {render('home',true);return;}
    var values={Theme:themeNow(),Lang:L('English','العربية'),Size:sizes[fsNow()],Grade:gradeNow(),Term:termNow()};
    Object.keys(values).forEach(function(k){var e=dlg.querySelector('#sdPref'+k+' .set-detail');if(e)e.textContent=values[k];});
    paintSync();
  });
  document.addEventListener('studydesk-auth',function(){if(dlg&&dlg.open) render('home');});
  function render(page, move){
    dlg.dataset.lang=SD.lang();dlg.replaceChildren();box=mk('div','set-shell');dlg.appendChild(box);var h=header(page);
    if(page==='home')home();
    else if(page==='theme'){
      var t=group('');themes.forEach(function(x){option(t,'theme',L(x[1],x[2]),prefs().theme===x[0],function(){
        var existing=document.querySelector('#themeMenu [data-theme-key="'+x[0]+'"]');
        if(!existing){SD.$('themeBtn').click();existing=document.querySelector('#themeMenu [data-theme-key="'+x[0]+'"]');}
        if(existing)existing.click();else{var p=prefs();p.theme=x[0];SD.prefs.set(p);SD.applyPrefs();}
      });});
    }else if(page==='lang'){
      var l=group('');[['ar','العربية'],['en','English']].forEach(function(x){option(l,'lang',x[1],SD.lang()===x[0],function(){SD.setLang(x[0]);});});
    }else if(page==='size'){
      var s=group('');sizes.forEach(function(x,i){option(s,'text',x,fsNow()===i,function(){var p=prefs();p.fs=i;SD.prefs.set(p);SD.applyPrefs();});});
    }else if(page==='grade'){
      var g=group(''), sel=SD.$('catGrade');Array.from(sel.options).forEach(function(x){option(g,'study',x.textContent,sel.value===x.value,function(){sel.value=x.value;sel.dispatchEvent(new Event('change',{bubbles:true}));});});
    }else if(page==='term'){
      var tr=group('');terms().forEach(function(x){option(tr,'cal',x.textContent.trim(),x.getAttribute('aria-pressed')==='true',function(){x.click();});});
    }else if(page==='reset'){
      var msg=mk('p','set-note',L('Your account data stays saved. Its workspace is hidden until you sign back in. If this device is offline, unsynced changes wait here for your next sign-in.','بيانات حسابك هتفضل محفوظة، ومش هتظهر لحد ما تدخل تاني. لو مفيش نت، أي تغييرات لسه ماتوصلتش هتستنى على الجهاز ده لحد ما تدخل تاني.'));
      var err=mk('p','set-error');err.hidden=true;err.setAttribute('role','alert');
      var cancel=btn('btn quiet',go('home'));cancel.textContent=L('Cancel','إلغاء');
      var sign=btn('btn solid',async function(){
        sign.disabled=true;cancel.disabled=true;err.hidden=true;
        try { await SD.auth.signOut(); }
        catch(e){err.textContent=L('Couldn’t sign out. Try again.','معرفناش نسجّل خروج. جرّب تاني.');err.hidden=false;sign.disabled=false;cancel.disabled=false;}
      });sign.textContent=L('Sign out','تسجيل الخروج');
      add(box,[msg,err,actions(sign,cancel)]);
    }else if(page==='del'){
      var warn=mk('p','set-note',L('This deletes your StudyDesk account and everything saved with it: tasks, timetable, curriculum, notes, flashcards, exams, focus history, points and settings. It removes the copy on Google’s servers and the copy on this device. It cannot be undone.','ده هيمسح حسابك في StudyDesk وكل اللي محفوظ معاه: المهام، الجدول، المنهج، الملاحظات، الكروت، الامتحانات، سجل التركيز، النقط والإعدادات. هيمسح النسخة اللي على سيرفرات جوجل والنسخة اللي على الجهاز ده. مفيش رجوع بعد كده.'));
      var form=mk('div','set-form');
      var pass=null;
      if(SD.auth.provider()!=='google.com'){
        var passLabel=mk('label','',L('Your password','كلمة السر'));
        pass=mk('input','set-input');pass.type='password';pass.id='sdDelPass';pass.autocomplete='current-password';
        passLabel.appendChild(pass);form.appendChild(passLabel);
      }
      var wordLabel=mk('label','',L('Type DELETE to confirm','اكتب DELETE للتأكيد'));
      var word=mk('input','set-input');word.type='text';word.id='sdDelWord';word.autocomplete='off';word.dir='ltr';
      word.setAttribute('autocapitalize','characters');word.setAttribute('spellcheck','false');
      wordLabel.appendChild(word);form.appendChild(wordLabel);
      var err=mk('p','set-error');err.hidden=true;err.setAttribute('role','alert');
      var cancel=btn('btn quiet',go('home'));cancel.textContent=L('Cancel','إلغاء');
      var del=btn('btn solid');del.textContent=L('Delete my account','احذف حسابي');del.disabled=true;
      word.addEventListener('input',function(){
        del.disabled=!/^(delete|حذف)$/i.test(word.value.trim());
      });
      del.addEventListener('click',async function(){
        if(!/^(delete|حذف)$/i.test(word.value.trim())) return;
        del.disabled=true;cancel.disabled=true;err.hidden=true;
        del.textContent=L('Deleting…','بمسح…');
        try{
          await SD.auth.deleteAccount(pass?pass.value:'');
          close();
          SD.toast(L('Your account and its data are deleted.','حسابك وبياناته اتمسحوا.'),'ok');
        }catch(e){
          var code=(e&&(e.code||e.message))||'';
          var msg=code==='study/needs-password'?L('Enter your password to confirm.','اكتب كلمة السر للتأكيد.')
            :(code==='auth/wrong-password'||code==='auth/invalid-credential')?L('That password is not right.','كلمة السر دي مش صح.')
            :code==='auth/network-request-failed'?L('No connection. Try again when you are online.','مفيش نت. جرّب تاني لما تكون متصل.')
            :code==='auth/popup-closed-by-user'||code==='auth/cancelled-popup-request'?L('The Google confirmation was closed. Nothing was deleted.','قفلت تأكيد جوجل. مفيش حاجة اتمسحت.')
            :L('Couldn’t finish deleting the account. Try again.','الحذف مكملش. جرّب تاني.');
          err.textContent=msg;err.hidden=false;
          del.disabled=false;cancel.disabled=false;del.textContent=L('Delete my account','احذف حسابي');
        }
      });
      add(box,[warn,form,err,actions(del,cancel)]);
    }else if(page==='remind'&&SD.settingsRemindPage)SD.settingsRemindPage({box:box,group:group,row:row,L:L,close:close,render:render});
    else if(page==='about')box.appendChild(mk('p','set-note',L('StudyDesk helps you plan, focus, and track what you finish. Sign in to sync tasks, timetable, curriculum and settings across devices.','StudyDesk مكان ترتّب فيه مذاكرتك وتركّز وتتابع اللي خلّصته. سجّل دخول عشان تزامن المهام والجدول والمنهج والإعدادات بين أجهزتك.')));
    dlg.scrollTop=0;if(move)focus(h);
  }
  SD.openStudySettings=show;
  SD.closeStudySettings=close;
})();
/* ===== 11-block.js ===== */
/* APP-ONLY: native Google sign-in inside the StudyDesk Android app.
   Google refuses to run its OAuth popup in an embedded WebView, so the app asks
   Android's Credential Manager for a Google ID token and hands that token to
   Firebase with signInWithCredential. Nothing here runs in a normal browser:
   window.Capacitor is absent there, SD.nativeGoogle returns null, and the
   Google button keeps using signInWithPopup exactly as before. */
(function(){
  var SD = window.SD;
  if(!SD) return;
  function native(){
    var C = window.Capacitor;
    if(!C) return false;
    if(typeof C.isNativePlatform === 'function') return !!C.isNativePlatform();
    return !!C.isNative;
  }
  function plugin(){
    var P = (window.Capacitor && window.Capacitor.Plugins) || {};
    var p = P.GoogleSignInNative;
    return (p && typeof p.signIn === 'function') ? p : null;
  }
  if(native()){
    document.documentElement.classList.add('sd-native');
    if(plugin()) document.documentElement.classList.add('sd-native-google');
  }
  SD.nativeGoogle = function(){
    if(!native()) return null;
    var p = plugin();
    if(!p) return null;
    return p.signIn().then(function(res){
      if(res && res.idToken) return res.idToken;
      var e = new Error('google-native: empty token');
      e.code = 'native/empty';
      throw e;
    },function(err){
      var code = (err && (err.code || err.message)) || 'failed';
      var e = new Error('google-native: ' + code);
      e.code = 'native/' + code;
      throw e;
    });
  };
})();
/* ===== 13-block.js ===== */
/* ================= import chain: photo OCR, AI structuring, honest fallbacks ================= */
(function(){
  var SD = window.SD;
  if(!SD) return;
  var BUILD_PHOTO = true; /* BUILD_FLAG */
  function T(s){ return SD.T ? SD.T(s) : s; }
  function $(id){ return document.getElementById(id); }

  /* ---------- strings ---------- */
  if(SD.i18n && SD.i18n.dict){
    var D = SD.i18n.dict;
    var add = {
      'PDF, CSV, JSON or a photo':'PDF أو CSV أو JSON أو صورة',
      'Take a photo of your timetable and StudyDesk reads the lessons out of it.':'صوّر جدولك وStudyDesk هيقرأ الحصص منه.',
      'Photo':'صورة','Take photo':'صوّر الجدول','Choose a photo':'اختار صورة','No photo chosen':'مفيش صورة مختارة',
      'Reading your photo':'بقرأ الصورة','Preparing the photo':'بجهّز الصورة','Loading the reader':'بحمّل قارئ الصور',
      'Reading the text in the photo':'بقرأ النص اللي في الصورة',
      'Found {n} lessons in the photo. Check every row, especially the times, then import.':'لقيت {n} حصة في الصورة. راجع كل سطر، وخصوصًا المواعيد، وبعدين استورد.',
      'Found {n} lessons in the photo. Check every row before importing.':'لقيت {n} حصة في الصورة. راجع كل سطر قبل ما تستورد.',
      'The photo reader could not load. Check your connection and try again, or pick a PDF.':'قارئ الصور مفتحش. اتأكد من النت وجرب تاني، أو اختار PDF.',
      'The photo reader is busy right now. Try again in a moment.':'قارئ الصور مشغول دلوقتي. جرب تاني بعد لحظة.',
      'I could not read this photo. Try a sharper photo, or a PDF.':'مقدرتش أقرا الصورة دي. جرب صورة أوضح، أو ابعت PDF.',
      'That photo could not be opened. Try another one.':'الصورة دي مفتحش. جرّب صورة تانية.',
      'The photo was too hard to read. Check the rows below and fix them, or paste the rows instead.':'الصورة كانت صعبة في القراءة. راجع السطور اللي تحت وصلّحها، أو الصق السطور بنفسك.',
      'Asking the AI to lay the rows out':'بسأل الـAI يرتب السطور',
      'The AI laid out {n} lessons from this file. Check every row before importing.':'الـAI رتّب {n} حصة من الملف ده. راجع كل سطر قبل ما تستورد.',
      'I could not find any lessons in {name}. Here is what I read from it, so you can fix the rows or paste them yourself:':'مقدرتش أطلع حصص من {name}. ده اللي قريته منه، عشان تصلّح السطور أو تلصقها بنفسك:',
      'Nothing came out of {name}. Paste the rows below and the calendar fills from them.':'مفيش حاجة طلعت من {name}. الصق السطور اللي تحت والكالندر هيتعبأ منها.',
      'Check':'راجع',
      'Time guessed':'وقت تخميني',
      'The times in the photo could not be read. {n} lessons were read without a time.':'المواعيد في الصورة مقدرتش أقراها. اتقرأ {n} حصة من غير وقت.',
      'Fill the missing times from':'املا المواعيد الناقصة بداية من',
      'every':'كل',
      'minutes':'دقيقة',
      'Fill times':'املا المواعيد',
      'These lessons have no time yet:':'الحصص دي لسه من غير وقت:',
      'Show the lessons':'اعرض الحصص',
      'Read from a photo. Check the times before importing.':'مقروء من صورة. راجع المواعيد قبل ما تستورد.',
      'Read by the AI. Check every row before importing.':'مرتّب بالـAI. راجع كل سطر قبل ما تستورد.',
      'That file could not be read. Try another file, or paste the rows below.':'الملف ده مقدرش يتقرأ. جرّب ملف تاني، أو الصق السطور اللي تحت.',
      'Reading a photo is not in this version yet. Pick a PDF, or paste the rows below.':'قراءة الصور لسه مش في النسخة دي. اختار PDF، أو الصق السطور اللي تحت.'
    };
    Object.keys(add).forEach(function(k){ D[k] = add[k]; });
  }

  /* ---------- styles ---------- */
  var css = ''
    + '.imp-photo{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 14px}'
    + '.imp-photo .name{font-size:11.5px;color:var(--muted-2)}'
    + '.imp-shot{width:46px;height:46px;object-fit:cover;border-radius:8px;border:1px solid var(--line-soft);display:none}'
    + '.imp-shot.on{display:block}'
    + '.imp-chip{display:inline-block;margin-inline-start:8px;padding:1px 7px;border-radius:999px;border:1px solid rgba(201,168,106,.45);color:var(--gold);font-size:9.5px;letter-spacing:.04em;vertical-align:middle}'
    + '.imp-fix{margin-top:10px;padding:10px 12px;border:1px solid var(--line-soft);border-radius:10px;background:rgba(255,255,255,.02);font-size:11.5px;color:var(--muted)}'
    + '.imp-fix .row2{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}'
    + '.imp-fix input{width:74px;padding:6px 8px;border:1px solid var(--line-soft);border-radius:8px;background:transparent;color:inherit;font:inherit}'
    + '.imp-fix ul{margin:6px 0 0;padding-inline-start:16px;max-height:78px;overflow:auto}'
    + '.imp-fix details{margin-top:8px}'
    + '.imp-fix summary{cursor:pointer;font-size:11px;color:var(--muted-2)}'
    + '.imp-fix li{padding:1px 0}';
  var style = document.createElement('style');
  style.id = 'impPhotoCss';
  style.textContent = css;
  document.head.appendChild(style);

  /* ---------- small helpers ---------- */
  function status(msg){
    var el = $('impStatus');
    if(el && msg) el.textContent = msg;
  }
  function prog(label, pct){
    var box = $('impProg');
    if(!box){
      box = document.createElement('div');
      box.className = 'imp-prog';
      box.id = 'impProg';
      var bar = document.createElement('div'); bar.className = 'bar2';
      bar.appendChild(document.createElement('i'));
      var txt = document.createElement('span'); txt.className = 'imp-prog-label';
      box.appendChild(txt); box.appendChild(bar);
      var st = $('impStatus');
      if(st && st.parentNode) st.parentNode.insertBefore(box, st);
    }
    var lab = box.querySelector('.imp-prog-label');
    if(lab && label) lab.textContent = label + '…';
    var b = box.querySelector('.bar2 i');
    if(b) b.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
    box.hidden = false;
  }
  function progDone(){
    var box = $('impProg');
    if(box) box.hidden = true;
  }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function csvCell(v){
    v = String(v === undefined || v === null ? '' : v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCSV(rows){
    return rows.map(function(r){
      var endMin = (+r.start.slice(0, 2)) * 60 + (+r.start.slice(3)) + (r.mins || 40);
      var end = pad2(Math.floor(endMin / 60) % 24) + ':' + pad2(endMin % 60);
      return [r.date, r.start, end, r.subject, r.title || '', r.w || ''].map(csvCell).join(',');
    }).join('\n');
  }
  function sortRows(rows){
    rows.sort(function(a, b){
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : (a.start < b.start ? -1 : (a.start > b.start ? 1 : 0)));
    });
    return rows;
  }
  function dedupeRows(rows){
    var seen = {}, out = [];
    rows.forEach(function(r){
      var k = r.date + '|' + r.start + '|' + r.subject;
      if(seen[k]) return;
      seen[k] = 1; out.push(r);
    });
    return out;
  }
  function defaultMins(){
    var d = $('impDur');
    var n = d ? +d.value : 0;
    return (n >= 5 && n <= 600) ? n : 40;
  }

  function sampleBox(title, text){
    var box = $('impErrors');
    if(!box) return;
    box.innerHTML = '';
    box.hidden = false;
    var b = document.createElement('b');
    b.textContent = title;
    box.appendChild(b);
    String(text || '').split(/\r?\n/).filter(function(s){ return s.trim(); }).slice(0, 8).forEach(function(s){
      var d = document.createElement('div');
      d.className = 'imp-sample';
      d.textContent = s.slice(0, 200);
      box.appendChild(d);
    });
  }
  /* ---------- rows the student must check ---------- */
  var uncertain = {};
  function keyOf(r){ return r.date + '|' + r.start + '|' + (r.subject || ''); }
  function markUncertain(rows, why){
    rows.forEach(function(r){ uncertain[keyOf(r)] = why || 'time'; });
  }
  function clearUncertain(){ uncertain = {}; }

  function fillRows(rows, note){
    var ta = $('impText');
    if(!ta || !rows.length) return;
    ta.value = 'date,start,end,subject,lesson,weight\n' + toCSV(rows);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if(note){
      status(note);
      setTimeout(function(){ status(note); }, 260);
      setTimeout(function(){ status(note); }, 700);
    }
  }

  /* the app calls this at the end of its own preview render */
  SD.decoratePreview = function(prev, list){
    if(!prev || !list || !list.length) return;
    var nodes = prev.children, at = 0;
    for(var i = 0; i < list.length && at < nodes.length; i++){
      var node = nodes[at];
      if(!node || !node.className || String(node.className).indexOf('sess') < 0) break;
      at++;
      var l = list[i];
      if(!l) continue;
      var k = l.date + '|' + l.start + '|' + (l.subject || '');
      if(uncertain[k] && !node.querySelector('.imp-chip')){
        var chip = document.createElement('span');
        chip.className = 'imp-chip';
        chip.textContent = T('Check');
        chip.title = T('Time guessed');
        node.appendChild(chip);
      }
    }
  };

  /* ---------- tesseract, loaded the same lazy way pdf.js is ---------- */
  var CDNS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js'
  ];
  var loading = null, workerP = null;

  function loadTesseract(){
    if(window.Tesseract) return Promise.resolve(window.Tesseract);
    if(loading) return loading;
    loading = new Promise(function(resolve, reject){
      var i = 0;
      function next(){
        if(i >= CDNS.length){ reject(new Error('tesseract-load')); return; }
        var s = document.createElement('script');
        s.src = CDNS[i++];
        s.onload = function(){ window.Tesseract ? resolve(window.Tesseract) : next(); };
        s.onerror = next;
        document.head.appendChild(s);
      }
      next();
    });
    return loading;
  }

  function withTimeout(promise, ms, tag){
    return new Promise(function(resolve, reject){
      var done = false;
      var t = setTimeout(function(){ if(!done){ done = true; reject(new Error(tag)); } }, ms);
      promise.then(function(v){ if(!done){ done = true; clearTimeout(t); resolve(v); } },
                   function(e){ if(!done){ done = true; clearTimeout(t); reject(e); } });
    });
  }

  function getWorker(){
    if(workerP) return workerP;
    workerP = withTimeout(loadTesseract(), 25000, 'tesseract-load').then(function(TT){
      prog(T('Loading the reader'), 4);
      return withTimeout(TT.createWorker('ara+fas+eng', 1, {
        logger: function(m){
          if(!m || !m.status) return;
          if(/loading|initializ|download/i.test(m.status)){
            prog(T('Loading the reader'), 4 + Math.round((m.progress || 0) * 20));
            status(T('Loading the reader'));
          }
        }
      }), 60000, 'tesseract-worker');
    });
    workerP.catch(function(){ workerP = null; });
    return workerP;
  }

  /* scale, greyscale and stretch the contrast so the reader sees crisp dark text */
  function prepare(file){
    return new Promise(function(resolve, reject){
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function(){
        try{
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if(!w || !h) throw new Error('image');
          var longest = Math.max(w, h);
          var cap = 2200;
          var scale = longest < 1200 ? 2 : (longest > cap ? cap / longest : 1);
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var g = c.getContext('2d');
          g.drawImage(img, 0, 0, cw, ch);
          var d = g.getImageData(0, 0, cw, ch), a = d.data;
          var lo = 255, hi = 0, i, v;
          for(i = 0; i < a.length; i += 4){
            v = (a[i] * 0.299 + a[i + 1] * 0.587 + a[i + 2] * 0.114) | 0;
            a[i] = a[i + 1] = a[i + 2] = v;
            if(v < lo) lo = v;
            if(v > hi) hi = v;
          }
          var span = Math.max(1, hi - lo), k = 255 / span;
          for(i = 0; i < a.length; i += 4){
            var x = ((a[i] - lo) * k) | 0;
            a[i] = a[i + 1] = a[i + 2] = x < 0 ? 0 : (x > 255 ? 255 : x);
          }
          g.putImageData(d, 0, 0);
          URL.revokeObjectURL(url);
          resolve(c);
        }catch(e){ URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  function ocrText(canvas){
    status(T('Reading the text in the photo'));
    return getWorker().then(function(w){
      prog(T('Reading the text in the photo'), 26);
      return w.recognize(canvas).then(function(res){
        var data = (res && res.data) ? res.data : { text: '' };
        prog(T('Reading the lessons'), 82);
        return data;
      });
    });
  }

  function arabicScore(text){
    var m = String(text || '').match(/[\u0621-\u064a]/g);
    return m ? m.length : 0;
  }
  /* a page photographed sideways reads as Latin noise: try the quarter turn too */
  function rotateCanvas(canvas){
    var c = document.createElement('canvas');
    c.width = canvas.height; c.height = canvas.width;
    var g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2);
    g.rotate(Math.PI / 2);
    g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return c;
  }
  function scoreOf(data, text){
    var words = String(text || '').split(/\s+/).filter(function(w){ return w.length > 2; }).length;
    var conf = (data && typeof data.confidence === 'number') ? data.confidence : 0;
    return arabicScore(text) * 2 + words + conf;
  }
  /* a page can be photographed at any quarter turn: read the best of them */
  function readPage(canvas){
    var turns = [0, 1];
    var results = [];
    function attempt(turn){
      var c = canvas;
      for(var k = 0; k < turn; k++) c = rotateCanvas(c);
      prog(T('Reading the text in the photo'), 30 + turn * 8);
      return ocrText(c).then(function(d){
        var t = String((d && d.text) || '');
        results.push({ data: d, text: t, turn: turn, score: scoreOf(d, t) });
      }).catch(function(){});
    }
    return attempt(0).then(function(){
      var first = results[0];
      if(first && arabicScore(first.text) >= 12) return 'done';
      return attempt(1);
    }).then(function(skip){
      if(skip === 'done'){
        return { data: results[0].data, text: results[0].text, turn: 0 };
      }
      results.sort(function(a, b){ return b.score - a.score; });
      var best = results[0] || { data: { text: '' }, text: '', turn: 0, score: 0 };
      if(best.score >= 90) return { data: best.data, text: best.text, turn: best.turn };
      return attempt(2).then(function(){ return attempt(3); }).then(function(){
        results.sort(function(a, b){ return b.score - a.score; });
        var b2 = results[0] || best;
        return { data: b2.data, text: b2.text, turn: b2.turn };
      });
    });
  }

  function linesFromText(text){
    return String(text || '').split(/\r?\n/)
      .map(function(s){ return { text: s }; })
      .filter(function(l){ return l.text && l.text.trim(); });
  }

  /* ---------- the AI structuring step (text only, never sees the picture) ---------- */
  function aiRows(rawText, hint){
    return new Promise(function(resolve, reject){
      if(!SD.aiJSON) return reject(new Error('no-ai'));
      var text = String(rawText || '').trim();
      if(!text) return reject(new Error('empty'));
      text = text.slice(0, 7000);
      var prompt = [
        'This is a data extraction task, not a request to change anything in any app.',
        'You are given text that was read from a timetable. Copy the lessons you can see in it into JSON. Do not advise, do not refuse, do not ask questions, output the JSON object only.',
        'The text below was read from a file or a photo, so it may contain reading mistakes.',
        'Return JSON only, no prose, in this exact shape:',
        '{"lessons":[{"date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","subject":"...","lesson":"...","weight":"heavy|medium|light"}]}',
        'Rules:',
        '- Use only lessons that appear in the text. Never invent a subject that is not there.',
        '- Keep Arabic exactly as written; only fix an obvious reading mistake when the correct word is clear.',
        '- If a lesson has no readable start time, set "start" to "" and keep the lesson.',
        '- If a day has a weekday name but no date, use the matching date of the month this timetable covers.',
        '- weight is heavy for main subjects, light for short review lessons, otherwise medium.',
        '- Today is ' + new Date().toISOString().slice(0, 10) + '; keep every date in the school year that today falls in.',
        hint ? ('Context: ' + hint) : '',
        'TEXT:',
        text
      ].join('\n');
      prog(T('Asking the AI to lay the rows out'), 88);
      var ctx = { grade: 'Secondary 1', term: 'Term 1' };
      try{
        if(SD.catalogue && SD.catalogue.context){
          var c = SD.catalogue.context() || {};
          if(c.grade) ctx.grade = c.grade;
          if(c.term) ctx.term = c.term;
          if(c.schoolYear) ctx.schoolYear = c.schoolYear;
        }
      }catch(e){}
      SD.aiJSON(prompt, ctx).then(function(obj){
        var arr = obj && (obj.lessons || obj.rows || obj.sessions);
        if(!arr || !arr.length) return reject(new Error('empty'));
        resolve(arr);
      }).catch(reject);
    });
  }

  /* ---------- turning AI rows into timetable rows ---------- */
  function isoDate(v){
    var s = String(v || '').trim();
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if(m) return m[1] + '-' + pad2(+m[2]) + '-' + pad2(+m[3]);
    m = /^(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*[\/.]\s*(\d{2,4})$/.exec(s);
    if(m){
      var y = +m[3]; if(y < 100) y += 2000;
      return y + '-' + pad2(+m[2]) + '-' + pad2(+m[1]);
    }
    return '';
  }
  function hhmm(v){
    var s = String(v || '').trim().toLowerCase();
    var m = /(\d{1,2})\s*[:.]\s*(\d{2})\s*([ap]\.?\s?m\.?|ص|م)?/.exec(s);
    if(!m) return '';
    var h = +m[1], mi = +m[2];
    if(h > 23 || mi > 59) return '';
    var ap = m[3] ? m[3].replace(/[.\s]/g, '') : '';
    if(ap){
      if(/^(p|م)/.test(ap)){ if(h < 12) h += 12; }
      else if(/^(a|ص)/.test(ap)){ if(h === 12) h = 0; }
    } else if(h >= 1 && h <= 7){
      h += 12;
    }
    return pad2(h % 24) + ':' + pad2(mi);
  }
  function weightOf(v){
    var s = String(v || '').toLowerCase();
    if(/heavy|تقيل|ثقيل/.test(s)) return 'heavy';
    if(/light|خفيف/.test(s)) return 'light';
    return '';
  }
  function fromAI(arr){
    var mins = defaultMins(), out = [], noTime = [];
    arr.forEach(function(it){
      if(!it || typeof it !== 'object') return;
      var date = isoDate(it.date);
      var subject = String(it.subject || it.name || '').trim();
      if(date){
        var y = +date.slice(0, 4), now = new Date().getFullYear();
        if(y < now || y > now + 1) date = now + date.slice(4);
      }
      if(!date || !subject) return;
      var start = hhmm(it.start || it.time);
      var end = hhmm(it.end || it.to);
      var m = mins;
      if(start && end){
        var a = (+start.slice(0, 2)) * 60 + (+start.slice(3));
        var b = (+end.slice(0, 2)) * 60 + (+end.slice(3));
        if(b > a && b - a <= 600) m = b - a;
      }
      var row = {
        date: date, start: start, mins: m, subject: subject.slice(0, 80),
        title: String(it.lesson || it.title || '').slice(0, 160),
        w: weightOf(it.weight)
      };
      if(!start) noTime.push(row); else out.push(row);
    });
    return { rows: out, noTime: noTime };
  }

  /* lessons the reader could not time: offer one tap to lay them on a grid */
  function offerTimes(rows, noTime){
    var box = $('impFix');
    if(!box){
      box = document.createElement('div');
      box.className = 'imp-fix';
      box.id = 'impFix';
      var list = $('impPreview');
      if(list && list.parentNode) list.parentNode.insertBefore(box, list);
      else return;
    }
    box.innerHTML = '';
    if(!noTime.length){ box.hidden = true; return; }
    box.hidden = false;
    var head = document.createElement('div');
    head.textContent = T('These lessons have no time yet:') + ' ' + noTime.length;
    box.appendChild(head);
    var det = document.createElement('details');
    det.className = 'imp-fix-list';
    var sum = document.createElement('summary');
    sum.textContent = T('Show the lessons');
    det.appendChild(sum);
    var ul = document.createElement('ul');
    noTime.slice(0, 40).forEach(function(r){
      var li = document.createElement('li');
      li.textContent = r.date + ' · ' + r.subject;
      ul.appendChild(li);
    });
    det.appendChild(ul);
    var row = document.createElement('div');
    row.className = 'row2';
    var lab = document.createElement('span');
    lab.textContent = T('Fill the missing times from');
    var inp = document.createElement('input');
    inp.type = 'text'; inp.id = 'impFixStart'; inp.value = '15:30'; inp.setAttribute('inputmode', 'numeric');
    var every = document.createElement('span');
    every.textContent = T('every');
    var gap = document.createElement('input');
    gap.type = 'number'; gap.id = 'impFixGap'; gap.min = '5'; gap.max = '180'; gap.value = String(defaultMins());
    var unit = document.createElement('span');
    unit.textContent = T('minutes');
    var go = document.createElement('button');
    go.type = 'button'; go.className = 'btn quiet sm'; go.textContent = T('Fill times');
    go.addEventListener('click', function(){
      var startAt = hhmm(inp.value) || '15:30';
      var gapN = +gap.value; if(!(gapN >= 5 && gapN <= 180)) gapN = defaultMins();
      var cursor = {};
      rows.concat(noTime).sort(function(a, b){ return a.date < b.date ? -1 : 1; }).forEach(function(r){
        if(r.start){ cursor[r.date] = (+r.start.slice(0, 2)) * 60 + (+r.start.slice(3)); }
      });
      var placed = [];
      noTime.forEach(function(r){
        var base = cursor[r.date];
        if(base === undefined) base = (+startAt.slice(0, 2)) * 60 + (+startAt.slice(3));
        r.start = pad2(Math.floor(base / 60) % 24) + ':' + pad2(base % 60);
        r.mins = gapN;
        cursor[r.date] = base + gapN;
        placed.push(r);
      });
      var all = sortRows(dedupeRows(rows.concat(placed)));
      markUncertain(placed, 'time');
      fillRows(all, T('Read from a photo. Check the times before importing.'));
      box.hidden = true;
    });
    row.appendChild(lab); row.appendChild(inp); row.appendChild(every);
    row.appendChild(gap); row.appendChild(unit); row.appendChild(go);
    box.appendChild(row);
    box.appendChild(det);
  }

  /* ---------- the photo path ---------- */
  function apiBase(){
    var a = window.STUDYDESK_AI_API || 'https://studydesk-ai-zeta.vercel.app/api/chat';
    return String(a).replace(/\/chat\/?$/, '');
  }
  /* the original photo, resized for upload, colours kept */
  function uploadImage(file){
    return new Promise(function(resolve, reject){
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function(){
        try{
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if(!w || !h) throw new Error('image');
          var longest = Math.max(w, h), cap = 2000;
          var sc = longest > cap ? cap / longest : 1;
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', 0.86));
        }catch(e){ URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }
  /* the vision endpoint reads the page properly; browser OCR is only the offline fallback */
  function visionRows(file){
    status(T('Reading your photo'));
    prog(T('Reading your photo'), 18);
    return uploadImage(file).then(function(dataUrl){
      var mime = (/^data:([^;]+);/.exec(dataUrl) || [])[1] || 'image/jpeg';
      var b64 = String(dataUrl).split(',')[1] || '';
      if(!b64) throw new Error('image');
      var month = new Date().toISOString().slice(0, 7);
      return fetch(apiBase() + '/photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: b64, mimeType: mime, month: month })
      }).then(function(r){
        if(!r.ok) throw new Error('offline');
        return r.json();
      }).then(function(j){
        if(j && j.notice === 'provider_busy') throw new Error('busy');
        if(!j || !Array.isArray(j.lessons) || !j.lessons.length) throw new Error('no-vision');
        return j.lessons;
      });
    });
  }

  var lastText = '';
  function browserPhoto(file, name){
    lastText = '';
    clearUncertain();
    var fix = $('impFix'); if(fix){ fix.hidden = true; fix.innerHTML = ''; }
    var nameEl = $('impFileName'); if(nameEl) nameEl.textContent = name;
    var shot = $('impShot');
    if(shot && window.URL && URL.createObjectURL){
      try{
        shot.classList.remove('on');
        shot.onload = function(){ shot.classList.add('on'); };
        shot.src = URL.createObjectURL(file);
      }catch(e){}
    }
    status(T('Preparing the photo'));
    prog(T('Preparing the photo'), 8);
    return prepare(file).then(function(canvas){
      return readPage(canvas).then(function(page){
        var data = page.data;
        var text = page.text;
        lastText = text;
        var lines = linesFromText(text);
        var rows = [];
        if(SD.parseLines && lines.length){
          try{ rows = SD.parseLines(lines, { mins: defaultMins() }).rows || []; }catch(e){ rows = []; }
        }
        if(rows.length){
          progDone();
          rows = sortRows(dedupeRows(rows));
          fillRows(rows, T('Found {n} lessons in the photo. Check every row, especially the times, then import.').replace('{n}', rows.length));
          return { rows: rows.length, via: 'ocr' };
        }
        if(!text.trim()) throw new Error('unreadable');
        /* if the page did not come back as real words, do not invent a timetable from noise */
        var words = text.split(/\s+/).filter(function(w){ return w.length > 2; }).length;
        if(arabicScore(text) < 12 && words < 25) throw new Error('unreadable');
        return aiRows(text, 'This text was read by OCR from a photo of a school timetable.').then(function(arr){
          var got = fromAI(arr);
          var all = sortRows(dedupeRows(got.rows.concat(got.noTime)));
          progDone();
          if(!all.length) throw new Error('empty');
          markUncertain(all, 'time');
          if(got.rows.length){
            fillRows(got.rows, T('The AI laid out {n} lessons from this file. Check every row before importing.').replace('{n}', all.length));
          } else {
            status(T('The times in the photo could not be read. {n} lessons were read without a time.').replace('{n}', got.noTime.length));
          }
          offerTimes(got.rows, got.noTime);
          return { rows: all.length, via: 'ai' };
        });
      });
    }).catch(function(err){
      progDone();
      var msg = String(err && err.message || '');
      if(msg === 'tesseract-load' || msg === 'tesseract-worker'){
        status(T('The photo reader could not load. Check your connection and try again, or pick a PDF.'));
      } else if(msg === 'image'){
        status(T('That photo could not be opened. Try another one.'));
      } else {
        var head = T('I could not find any lessons in {name}. Here is what I read from it, so you can fix the rows or paste them yourself:').replace('{name}', name);
        sampleBox(head, lastText);
        status(head);
      }
      throw err;
    });
  };

  SD.photoImport = function(file){
    if(!BUILD_PHOTO) return Promise.reject(new Error('no-photo'));
    var name = (file && file.name) || T('Photo');
    clearUncertain();
    var fix = $('impFix'); if(fix){ fix.hidden = true; fix.innerHTML = ''; }
    var nameEl = $('impFileName'); if(nameEl) nameEl.textContent = name;
    var shot = $('impShot');
    if(shot && window.URL && URL.createObjectURL){
      try{
        shot.classList.remove('on');
        shot.onload = function(){ shot.classList.add('on'); };
        shot.src = URL.createObjectURL(file);
      }catch(e){}
    }
    return visionRows(file).then(function(lessons){
      var got = fromAI(lessons);
      var all = sortRows(dedupeRows(got.rows.concat(got.noTime)));
      progDone();
      if(!all.length) throw new Error('no-vision');
      if(got.noTime.length) markUncertain(all, 'time');
      if(got.rows.length){
        fillRows(got.rows, T('Found {n} lessons in the photo. Check every row before importing.').replace('{n}', all.length));
      } else {
        status(T('The times in the photo could not be read. {n} lessons were read without a time.').replace('{n}', got.noTime.length));
      }
      offerTimes(got.rows, got.noTime);
      return { rows: all.length, via: 'vision' };
    }).catch(function(err){
      /* the reader answered: retrying is better than a slow browser read that cannot do times */
      if(err && (err.message === 'busy' || err.message === 'no-vision')){
        progDone();
        var box = $('impErrors');
        if(box){
          box.innerHTML = '';
          box.hidden = false;
          var b = document.createElement('b');
          b.textContent = err.message === 'busy'
            ? T('The photo reader is busy right now. Try again in a moment.')
            : T('I could not read this photo. Try a sharper photo, or a PDF.');
          box.appendChild(b);
        }
        status(err.message === 'busy'
          ? T('The photo reader is busy right now. Try again in a moment.')
          : T('I could not read this photo. Try a sharper photo, or a PDF.'));
        throw err;
      }
      return browserPhoto(file, name);
    });
  };

  /* ---------- image-only PDFs: render each page and read it like a photo ---------- */
  function renderPages(file, onPage){
    return new Promise(function(resolve, reject){
      if(!SD.loadPdfJs) return reject(new Error('pdfjs'));
      SD.loadPdfJs().then(function(pdfjs){
        var fr = new FileReader();
        fr.onload = function(){
          pdfjs.getDocument({ data: new Uint8Array(fr.result) }).promise.then(function(pdf){
            var out = [], i = 1;
            function next(){
              if(i > pdf.numPages){ resolve(out); return; }
              pdf.getPage(i).then(function(page){
                var base = page.getViewport({ scale: 1 });
                var scale = Math.min(2.8, Math.max(1.6, 1900 / (base.width || 600)));
                var vp = page.getViewport({ scale: scale });
                var c = document.createElement('canvas');
                c.width = Math.round(vp.width); c.height = Math.round(vp.height);
                var g = c.getContext('2d');
                g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
                page.render({ canvasContext: g, viewport: vp }).promise.then(function(){
                  out.push({ page: i, canvas: c });
                  if(onPage) onPage(i, pdf.numPages);
                  i++; next();
                }).catch(function(){ i++; next(); });
              }).catch(function(){ i++; next(); });
            }
            next();
          }).catch(reject);
        };
        fr.onerror = function(){ reject(new Error('read')); };
        fr.readAsArrayBuffer(file);
      }).catch(reject);
    });
  }

  /* a scanned or picture-only PDF: OCR every page, then the same rows and preview */
  function pdfPhotoImport(file, name){
    clearUncertain();
    status(T('Reading your photo'));
    prog(T('Reading your photo'), 6);
    return renderPages(file, function(i, total){
      prog(T('Reading page {n} of {t}').replace('{n}', i).replace('{t}', total), 10 + Math.round(60 * i / Math.max(1, total)));
    }).then(function(pages){
      if(!pages.length) throw new Error('empty-pdf');
      var rows = [], texts = [], chain = Promise.resolve();
      pages.forEach(function(p){
        chain = chain.then(function(){
          prog(T('Reading page {n} of {t}').replace('{n}', p.page).replace('{t}', pages.length), 12 + Math.round(50 * p.page / pages.length));
          return ocrText(p.canvas).then(function(data){
            var text = String((data && data.text) || '');
            lastText = lastText ? (lastText + '\n' + text) : text;
            texts.push({ page: p.page, text: text });
            if(SD.parseLines){
              try{
                var got = SD.parseLines(linesFromText(text), { mins: defaultMins() }).rows || [];
                got.forEach(function(r){ r.page = p.page; rows.push(r); });
              }catch(e){}
            }
          }).catch(function(){ texts.push({ page: p.page, text: '' }); });
        });
      });
      return chain.then(function(){ return { rows: rows, texts: texts }; });
    }).then(function(got){
      if(got.rows.length){
        progDone();
        var all = sortRows(dedupeRows(got.rows));
        var pagesUsed = {};
        got.rows.forEach(function(r){ pagesUsed[r.page] = 1; });
        var note = T('Found {n} lessons in the photo. Check every row, especially the times, then import.').replace('{n}', all.length);
        fillRows(all, note);
        return { rows: all.length, via: 'ocr-pdf' };
      }
      var joined = got.texts.map(function(t){ return '--- page ' + t.page + ' ---\n' + t.text; }).join('\n');
      lastText = joined;
      if(!joined.replace(/--- page \d+ ---/g, '').trim()) throw new Error('empty-pdf');
      return aiRows(joined, 'This text was read by OCR from a PDF whose pages are pictures, so it may be messy. Keep the page numbers in mind: lesson order follows the pages.').then(function(arr){
        var res = fromAI(arr);
        /* if the pages held no readable times, any time the AI offered is a guess: ask instead */
        if(!/\d{1,2}\s*[:.]\s*\d{2}/.test(joined)){
          res.noTime = res.rows.concat(res.noTime).map(function(r){ r.start = ''; return r; });
          res.rows = [];
        }
        var all = sortRows(dedupeRows(res.rows.concat(res.noTime)));
        progDone();
        if(!all.length) throw new Error('empty');
        markUncertain(all, 'time');
        if(res.rows.length){
          fillRows(res.rows, T('The AI laid out {n} lessons from this file. Check every row before importing.').replace('{n}', all.length));
        } else {
          status(T('The times in the photo could not be read. {n} lessons were read without a time.').replace('{n}', res.noTime.length));
        }
        offerTimes(res.rows, res.noTime);
        return { rows: all.length, via: 'ai-pdf' };
      });
    }).catch(function(err){
      progDone();
      var msg = String(err && err.message || '');
      if(msg === 'tesseract-load' || msg === 'tesseract-worker'){
        status(T('The photo reader could not load. Check your connection and try again, or pick a PDF.'));
      } else {
        var head = T('I could not find any lessons in {name}. Here is what I read from it, so you can fix the rows or paste them yourself:').replace('{name}', name || 'PDF');
        sampleBox(head, lastText);
        status(head);
      }
      return { rows: 0, error: msg };
    });
  }
  SD.pdfPhotoImport = pdfPhotoImport;

  /* ---------- one honest end: say what was tried and what was seen ---------- */
  function readText(file){
    return new Promise(function(resolve, reject){
      var r = new FileReader();
      r.onload = function(){ resolve(String(r.result || '')); };
      r.onerror = function(){ reject(new Error('read')); };
      r.readAsText(file);
    });
  }
  function clearErrors(){
    var box = $('impErrors');
    if(box){ box.innerHTML = ''; box.hidden = true; }
  }

  /* called by the PDF reader when it finds no lessons, and by the text path */
  function lastResort(info){
    var text = info.text || (info.lines || []).map(function(l){ return l.text; }).join('\n');
    var name = info.name || T('that file');
    function giveUp(){
      progDone();
      var head = String(text).trim()
        ? T('I could not find any lessons in {name}. Here is what I read from it, so you can fix the rows or paste them yourself:').replace('{name}', name)
        : T('Nothing came out of {name}. Paste the rows below and the calendar fills from them.').replace('{name}', name);
      sampleBox(head, text);
      status(head);
      return false;
    }
    /* a PDF whose pages are pictures has no text to structure: read the pages */
    function tryPages(){
      if(!info.file || !SD.pdfPhotoImport) return Promise.resolve(false);
      prog(T('Reading your photo'), 6);
      return SD.pdfPhotoImport(info.file, name).then(function(res){
        return !!(res && res.rows > 0);
      }).catch(function(){ return false; });
    }
    /* only ask the AI to structure text that actually looks like a timetable */
    var looksLikeTimetable = /\d{1,2}\s*[:.]\s*\d{2}/.test(text) ||
      /(الأحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|sunday|monday|tuesday|wednesday|thursday|saturday|ديسمبر|december|january|يناير)/i.test(text);
    if(!String(text).trim() || !looksLikeTimetable) return tryPages().then(function(ok){ return ok ? true : giveUp(); });
    return aiRows(text, info.hint || '').then(function(arr){
      var got = fromAI(arr);
      if(!/\d{1,2}\s*[:.]\s*\d{2}/.test(text)){
        got.noTime = got.rows.concat(got.noTime).map(function(r){ r.start = ''; return r; });
        got.rows = [];
      }
      var all = sortRows(dedupeRows(got.rows.concat(got.noTime)));
      progDone();
      if(!all.length) throw new Error('empty');
      markUncertain(all, 'time');
      if(got.rows.length){
        fillRows(got.rows, T('The AI laid out {n} lessons from this file. Check every row before importing.').replace('{n}', all.length));
      } else {
        status(T('The times in the photo could not be read. {n} lessons were read without a time.').replace('{n}', got.noTime.length));
      }
      offerTimes(got.rows, got.noTime);
      clearErrors();
      return true;
    }).catch(function(){
      return tryPages().then(function(ok){ return ok ? true : giveUp(); });
    });
  }
  SD.lastResort = lastResort;

  /* ---------- the file router ---------- */
  function importAny(file){
    if(!file) return Promise.resolve(false);
    clearUncertain();
    clearErrors();
    var fix = $('impFix');
    if(fix){ fix.hidden = true; fix.innerHTML = ''; }
    var name = file.name || '';
    var type = String(file.type || '');
    var nameEl = $('impFileName');
    if(nameEl) nameEl.textContent = name || T('No file chosen');
    var shot = $('impShot');
    if(shot && !/^image\//.test(type)){ shot.classList.remove('on'); shot.removeAttribute('src'); }

    if(/\.pdf$/i.test(name) || type === 'application/pdf'){
      if(SD.pdfImport) return Promise.resolve(SD.pdfImport(file)).then(function(){ return true; });
      return lastResort({ name: name, text: '' });
    }
    if(/^image\//.test(type) || /\.(png|jpe?g|webp|heic|heif|bmp|gif|tiff?)$/i.test(name)){
      if(!BUILD_PHOTO){
        status(T('Reading a photo is not in this version yet. Pick a PDF, or paste the rows below.'));
        return Promise.resolve(false);
      }
      return SD.photoImport(file).then(function(){ return true; }).catch(function(){ return false; });
    }
    return readText(file).then(function(text){
      var ta = $('impText');
      if(ta){
        ta.value = text;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
      /* the dialog re-reads the box on a short debounce, so give it that beat */
      return new Promise(function(resolve){
        setTimeout(function(){
          var okBtn = $('impConfirm');
          if(okBtn && !okBtn.disabled){ progDone(); clearErrors(); resolve(true); return; }
          lastResort({ name: name, text: text }).then(resolve);
        }, 420);
      });
    }).catch(function(){
      progDone();
      status(T('That file could not be read. Try another file, or paste the rows below.'));
      return false;
    });
  }
  SD.importAny = importAny;
  SD.handleImportFile = importAny;
  if(SD.bridge) SD.bridge.importFile = importAny;

  /* ---------- the photo affordance in the import dialog ---------- */
  function label(el, text){ if(el) el.textContent = T(text); }
  function buildPhotoRow(){
    if(!BUILD_PHOTO) return;
    var host = document.querySelector('#impOverlay .imp-file');
    if(!host || document.getElementById('impPhoto')) return;
    var row = document.createElement('div');
    row.className = 'imp-photo';
    row.id = 'impPhotoRow';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn quiet sm';
    btn.id = 'impPhotoBtn';
    btn.textContent = T('Take photo');

    var input = document.createElement('input');
    input.type = 'file';
    input.id = 'impPhoto';
    input.accept = 'image/*';
    input.hidden = true;
    input.setAttribute('capture', 'environment');

    var alt = document.createElement('input');
    alt.type = 'file';
    alt.id = 'impPhotoPick';
    alt.accept = 'image/*';
    alt.hidden = true;

    var name = document.createElement('span');
    name.className = 'name';
    name.id = 'impPhotoName';
    name.textContent = T('No photo chosen');

    var shot = document.createElement('img');
    shot.className = 'imp-shot';
    shot.id = 'impShot';
    shot.alt = '';

    var pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'btn quiet sm';
    pick.id = 'impPhotoPickBtn';
    pick.textContent = T('Choose a photo');

    btn.addEventListener('click', function(){ input.click(); });
    pick.addEventListener('click', function(){ alt.click(); });
    input.addEventListener('change', function(){
      var f = input.files && input.files[0];
      if(f){ name.textContent = f.name || T('Photo'); importAny(f); }
    });
    alt.addEventListener('change', function(){
      var f = alt.files && alt.files[0];
      if(f){ name.textContent = f.name || T('Photo'); importAny(f); }
    });

    row.appendChild(btn);
    row.appendChild(pick);
    row.appendChild(shot);
    row.appendChild(name);
    row.appendChild(input);
    row.appendChild(alt);
    host.parentNode.insertBefore(row, host.nextSibling);
  }

  function patchDialog(){
    buildPhotoRow();
    var drop = document.querySelector('#impOverlay .drop');
    if(drop){
      var b = drop.querySelector('b');
      var s = drop.querySelector('span:not(.drop-hint)');
      if(b) b.textContent = BUILD_PHOTO ? T('PDF, CSV, JSON or a photo') : T('PDF, CSV or JSON');
      if(s) s.textContent = BUILD_PHOTO ? T('Take a photo of your timetable and StudyDesk reads the lessons out of it.') : T('Drop your timetable PDF and StudyDesk reads the lessons out of it. You see every row before anything is imported.');
      drop.setAttribute('data-photo', '1');
    }
    var file = document.getElementById('impFile');
    if(file){
      var accept = file.getAttribute('accept') || '';
      if(accept.indexOf('image/') < 0){
        file.setAttribute('accept', accept + ',image/*');
      }
      if(!file.getAttribute('data-photo-wired')){
        var clone = file.cloneNode(true);
        clone.setAttribute('data-photo-wired', '1');
        file.parentNode.replaceChild(clone, file);
        clone.addEventListener('change', function(){
          var f = clone.files && clone.files[0];
          if(f) importAny(f);
        });
      }
    }
    var lab = document.querySelector('#impOverlay label[for="impFile"]');
    label(lab, 'Choose file');
  }

  /* ---------- build stamp: pick up a fresh deploy without the ten-minute cache wait ---------- */
  var BUILD_ID = '20261223-2255';
  (function checkBuild(){
    try{
      window.SD_BUILD = BUILD_ID;
      if(!window.fetch || !window.sessionStorage) return;
      if(sessionStorage.getItem('sd.build.reload') === '1') return;
      fetch('build.json?ts=' + Date.now(), { cache: 'no-store' }).then(function(r){
        return r.ok ? r.json() : null;
      }).then(function(j){
        if(!j || !j.build || j.build === BUILD_ID) return;
        sessionStorage.setItem('sd.build.reload', '1');
        var u = new URL(location.href);
        u.searchParams.set('v', String(j.build));
        location.replace(u.toString());
      }).catch(function(){});
    }catch(e){}
  })();

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(patchDialog, 0); });
  } else {
    setTimeout(patchDialog, 0);
  }
  var prevLang = SD.onLangChange;
  SD.onLangChange = function(){
    if(typeof prevLang === 'function') prevLang();
    try{
      var btn = document.getElementById('impPhotoBtn'); label(btn, 'Take photo');
      var pick = document.getElementById('impPhotoPickBtn'); label(pick, 'Choose a photo');
      var n = document.getElementById('impPhotoName');
      if(n && !(n.textContent && n.textContent !== 'No photo chosen' && n.textContent !== 'مفيش صورة مختارة')) label(n, 'No photo chosen');
      var drop = document.querySelector('#impOverlay .drop');
      if(drop){
        var b = drop.querySelector('b'); if(b) b.textContent = T('PDF, CSV, JSON or a photo');
        var s = drop.querySelector('span:not(.drop-hint)');
        if(s) s.textContent = T('Take a photo of your timetable and StudyDesk reads the lessons out of it.');
      }
    }catch(e){}
  };
})();
/* ===== 14-block.js ===== */
(function(){
  var SD = window.SD;
  if(!SD || !SD.i18n) return;
  var D = SD.i18n.dict, R = SD.i18n.rules;
  var add = {
    'Pause':'إيقاف مؤقت',
    'Resume':'كمّل',
    'source':'مصدر',
    'sources':'مصادر',
    'Curriculum book':'كتاب المنهج',
    'page':'صفحة',
    'What gets sent?':'إيه اللي بيتبعت؟',
    'An ordinary message sends your grade, your term and your subject names to Gemini, nothing else. Your notes, exams and timetable stay on this device unless you build a plan, and then you see the exact payload first.':'الرسالة العادية بتبعت لـ Gemini صفك، وترمك، وأسماء موادك، ومفيش حاجة تانية. النوتس والامتحانات والجدول بيفضلوا على الجهاز، إلا لو عملت خطة، وساعتها بتشوف اللي هيتبعت بالظبط الأول.',
    'Ask StudyDesk AI…':'اسأل StudyDesk AI…',
    'Message':'رسالة',
    'Exam name (optional), like Mid-term':'اسم الامتحان (اختياري)، زي نص الترم',
    'Room (optional)':'قاعة (اختياري)',
    'What to revise (optional)':'تراجع إيه (اختياري)',
    'Title':'العنوان',
    'Subject (optional)':'المادة (اختياري)',
    'Search notes':'دوّر في النوتس',
    'Write your note…':'اكتب نوتتك…',
    'What do you want to be asked?':'عايز تتسأل إيه؟',
    'The answer you want to remember.':'الإجابة اللي عايز تفتكرها.',
    'Name':'الاسم',
    'Grade':'الصف',
    'Settings':'الإعدادات',
    'Profile':'الملف الشخصي',
    'Show password':'أظهر كلمة السر',
    'Hide password':'اخفي كلمة السر',
    'Every subject is filled the moment you add it. Books that are only scanned images are listed in dashes and stay empty, so nothing is made up.':'كل مادة بتتملى أول ما تضيفها. الكتب اللي صور بس بتظهر بشرطات وبتفضل فاضية، فمفيش حاجة بتتألف.',
    'Not parsed yet: it is a reading story with a narrative table of contents.':'لسه ما اتقريش: ده كتاب قصة بفهرس سردي.',
    "Not parsed yet: it is an exercise book that follows the student book's units.":'لسه ما اتقريش: ده كتاب تمارين ماشي على وحدات كتاب الطالب.',
    'Scanned images only, no text layer.':'صور بس من غير طبقة نص.',
    'Scanned images only, no text layer, and no Arabic OCR available.':'صور بس من غير طبقة نص، ومفيش OCR عربي متاح.',
    'Text extracts with broken letter joins, so chapter titles could not be read reliably.':'النص المستخرج حروفه متلزقة، فصعب يتقري عنوان الفصل.',
    'The PDF is scanned images with a broken font encoding; there is no usable text and no Arabic OCR available.':'الـPDF صور ممسوحة بترميز خط بايظ، مفيش نص مقروء ومفيش OCR عربي متاح.'
  };
  for(var k in add){ if(Object.prototype.hasOwnProperty.call(add, k) && !D[k]) D[k] = add[k]; }
  R.push([/^Filter by subject: (.+)$/, 'فلترة حسب المادة: $1']);
  R.push([/^Read from (.+)$/, 'متقرأ من $1']);
  R.push([/^(\d+) sources$/, '$1 مصادر']);
  R.push([/^(\d+) source$/, 'مصدر واحد']);

  /* the tab strip scrolls at phone width: say so with a small chevron
     that disappears once the last tab is in reach */
  function navHint(){
    var nav = document.getElementById('nav');
    if(!nav || !nav.parentNode || nav.parentNode.querySelector('.nav-hint')) return;
    var hint = document.createElement('span');
    hint.className = 'nav-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = '›';
    nav.parentNode.appendChild(hint);
    function upd(){
      var max = nav.scrollWidth - nav.clientWidth;
      var pos = Math.abs(nav.scrollLeft);
      var can = max > 8 && pos < max - 8;
      if(can) document.body.classList.add('nav-can-scroll');
      else document.body.classList.remove('nav-can-scroll');
    }
    nav.addEventListener('scroll', upd, { passive: true });
    window.addEventListener('resize', upd);
    upd();
    setTimeout(upd, 500);
    var prev = SD.onLangChange;
    SD.onLangChange = function(){
      if(typeof prev === 'function') prev();
      setTimeout(upd, 200);
    };
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', navHint);
  else navHint();
})();
/* ===== 15-lkJs.js ===== */
/* ==========================================================================
   Session lock, driven by the reel: 4 boxes -> lift into a ring -> take a
   turn -> go green -> fold into one glowing tile.
   Off by default. Off = the focus page behaves exactly as it does today.
   ========================================================================== */
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  var KEY = 'studydesk.sessionlock.v1';
  var st = { code: '', on: false };
  var mode = null, done = null, ov = null, card = null, stage = null, slots = null, tile = null;
  var inputs = [], timers = [], open_ = false;
  var RM = false;
  try { RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch(e){}

  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function later(ms, fn){ timers.push(setTimeout(fn, RM ? Math.min(ms, 60) : ms)); }
  function clearTimers(){ timers.forEach(clearTimeout); timers = []; }

  function load(){
    try {
      /* through the workspace store, so the page lock follows the student to
         their other device instead of living only in this browser */
      var o = (SD.read ? SD.read(KEY, null) : null);
      if(!o) o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if(o && /^\d{4}$/.test(String(o.code || ''))){ st.code = String(o.code); st.on = !!o.on; }
    } catch(e){}
  }
  function save(){
    try {
      if(SD.write) SD.write(KEY, { code: st.code, on: st.on });
      else localStorage.setItem(KEY, JSON.stringify({ code: st.code, on: st.on }));
    } catch(e){}
  }
  function locked(){ return st.on && /^\d{4}$/.test(st.code); }

  /* ---------- the chip on the focus page ---------- */
  var LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';

  function buildRow(){
    var timer = document.querySelector('#p-focus .timer');
    if(!timer || document.getElementById('lkRow')) return;
    var row = SD.el('div', ''); row.id = 'lkRow'; row.setAttribute('data-own', '1');
    var chip = SD.el('span', ''); chip.id = 'lkChip';
    var ico = SD.el('span', ''); ico.innerHTML = LOCK_SVG;
    var label = SD.el('span', ''); label.id = 'lkChipText';
    chip.appendChild(ico); chip.appendChild(label);
    var mini = SD.el('button', '', L('Change code', 'تغيير الكود'));
    mini.id = 'lkMini'; mini.type = 'button';
    mini.addEventListener('click', function(){ openCard('setup', null); });
    row.appendChild(chip); row.appendChild(mini);
    timer.appendChild(row);
  }

  function paintRow(){
    var row = document.getElementById('lkRow');
    if(!row) return;
    row.classList.toggle('on', locked());
    var t = document.getElementById('lkChipText');
    if(t) t.innerHTML = '';
    if(t){
      t.appendChild(SD.el('b', '', L('Locked with a code', 'مقفول بكود')));
    }
  }

  /* ---------- the card ---------- */
  function buildCard(){
    if(ov) return;
    ov = document.createElement('dialog'); ov.id = 'lkOv'; ov.setAttribute('data-own', '1');
    ov.addEventListener('cancel', function(e){ e.preventDefault(); close(); });
    card = SD.el('div', ''); card.id = 'lkCard';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'lkTitle');

    var kicker = SD.el('span', 'lk-kicker', 'StudyDesk'); kicker.id = 'lkKicker';
    var h = SD.el('h2', '', ''); h.id = 'lkTitle';
    var sub = SD.el('p', 'lk-sub', ''); sub.id = 'lkSub';

    stage = SD.el('div', 'lk-stage');
    var orbit = SD.el('div', 'lk-orbit');
    slots = SD.el('div', 'lk-slots');
    for(var i = 0; i < 4; i++){
      var inp = document.createElement('input');
      inp.className = 'lk-in'; inp.type = 'text'; inp.inputMode = 'numeric';
      inp.maxLength = 1; inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
      inp.setAttribute('aria-label', L('Digit ' + (i + 1), 'الرقم ' + (i + 1)));
      inp.addEventListener('input', onInput);
      inp.addEventListener('keydown', onKey);
      inp.addEventListener('paste', onPaste);
      inp.addEventListener('focus', function(){ this.select(); });
      slots.appendChild(inp); inputs.push(inp);
    }
    tile = SD.el('div', 'lk-tile');
    tile.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>';
    var sparks = SD.el('div', ''); sparks.id = 'lkSparks';
    for(var s = 0; s < 5; s++) sparks.appendChild(SD.el('i', 'lk-spark'));
    stage.appendChild(orbit); stage.appendChild(slots); stage.appendChild(tile); stage.appendChild(sparks);

    var err = SD.el('div', 'lk-err', ''); err.id = 'lkErr'; err.setAttribute('role', 'status');
    var pill = SD.el('span', 'lk-pill', '');
    pill.innerHTML = LOCK_SVG + '<span>' + L('Locked and ready', 'مقفول وجاهز') + '</span>';
    var foot = SD.el('div', 'lk-foot'); foot.id = 'lkFoot';
    var forgot = SD.el('button', 'lk-link', L('Forgot the code?', 'نسيت الكود؟')); forgot.type = 'button';
    forgot.addEventListener('click', forgotCode);
    var cancel = SD.el('button', 'lk-link', L('Cancel', 'إلغاء')); cancel.type = 'button';
    cancel.addEventListener('click', close);
    foot.appendChild(forgot); foot.appendChild(cancel);

    card.appendChild(kicker); card.appendChild(h); card.appendChild(sub);
    card.appendChild(stage); card.appendChild(pill); card.appendChild(err); card.appendChild(foot);
    ov.appendChild(card);
    ov.addEventListener('click', function(e){ if(e.target === ov) close(); });
    document.body.appendChild(ov);
  }

  function copy(){
    var h = document.getElementById('lkTitle'), sub = document.getElementById('lkSub');
    var foot = document.getElementById('lkFoot'), err = document.getElementById('lkErr');
    if(!h) return;
    err.textContent = ''; err.classList.remove('on');
    if(mode === 'setup'){
      h.textContent = L('Choose a session code', 'اختر كود الحصة');
      sub.textContent = L('Four digits you type before each focus session.', '٤ أرقام هتكتبها قبل كل حصة تركيز.');
      foot.classList.add('mid');
      foot.children[0].hidden = true;
    } else {
      h.textContent = L('Type your session code', 'اكتب كود الحصة');
      sub.textContent = L('The code you chose, to open this session.', 'الكود اللي اخترته، عشان تفتح الحصة.');
      foot.classList.remove('mid');
      foot.children[0].hidden = false;
    }
  }

  function reset(){
    clearTimers();
    card.classList.remove('green', 'busy');
    stage.className = 'lk-stage';
    slots.classList.remove('bad', 'shake');
    tile.classList.remove('in');
    Array.prototype.forEach.call(stage.querySelectorAll('.lk-spark'), function(n){ n.classList.remove('go'); });
    inputs.forEach(function(i){ i.value = ''; i.disabled = false; });
    copy();
  }

  function openCard(m, cb){
    buildCard();
    mode = m; done = cb || null;
    reset();
    open_ = true;
    try { ov.showModal(); } catch(e){ ov.setAttribute('open',''); }
    document.body.classList.add('has-overlay');
    setTimeout(function(){ try { inputs[0].focus({ preventScroll: true }); } catch(e){ inputs[0].focus(); } }, 70);
  }

  function close(){
    if(!ov || !open_) return;
    open_ = false;
    clearTimers();
    ov.classList.add('closing');
    setTimeout(function(){
      try { ov.close(); } catch(e){ ov.removeAttribute('open'); }
      ov.classList.remove('closing');
      document.body.classList.remove('has-overlay');
      var b = document.getElementById('startBtn'); if(b) b.focus({ preventScroll: true });
    }, RM ? 0 : 160);
  }

  /* ---------- typing ---------- */
  function val(){ return inputs.map(function(i){ return i.value; }).join(''); }
  function full(){ return /^\d{4}$/.test(val()); }

  function onInput(e){
    var inp = e.target, i = inputs.indexOf(inp);
    var v = String(inp.value || '').replace(/\D/g, '');
    if(v.length > 1){ fill(v, 0); return; }
    inp.value = v.slice(0, 1);
    var er = document.getElementById('lkErr');
    if(er && er.classList.contains('on')){ er.textContent = ''; er.classList.remove('on'); }
    if(inp.value && i < 3) inputs[i + 1].focus();
    if(full()) later(110, submit);
  }

  function onKey(e){
    var inp = e.target, i = inputs.indexOf(inp);
    if(e.key === 'Backspace' && !inp.value && i > 0){ e.preventDefault(); inputs[i - 1].value = ''; inputs[i - 1].focus(); }
    else if(e.key === 'ArrowLeft' && i > 0){ e.preventDefault(); inputs[i - 1].focus(); }
    else if(e.key === 'ArrowRight' && i < 3){ e.preventDefault(); inputs[i + 1].focus(); }
    else if(e.key === 'Enter'){ e.preventDefault(); submit(); }
    else if(e.key === 'Escape'){ e.preventDefault(); close(); }
  }

  function onPaste(e){
    var t = (e.clipboardData || window.clipboardData).getData('text') || '';
    var d = t.replace(/\D/g, '');
    if(!d) return;
    e.preventDefault(); fill(d, 0);
  }

  function fill(str, from){
    var d = String(str).replace(/\D/g, '');
    for(var i = 0; i < 4; i++){
      if(i >= from && d.length){ inputs[i].value = d.charAt(0); d = d.slice(1); }
    }
    var next = inputs.findIndex(function(n){ return !n.value; });
    if(next >= 0) inputs[next].focus();
    if(full()) later(110, submit);
  }

  function submit(){
    if(!full() || card.classList.contains('green')) return;
    var code = val();
    if(mode === 'setup'){
      succeed(function(){
        st.code = code; st.on = true; save(); paintRow(); paintSettings();
        if(SD.toast) SD.toast(L('Session lock is on', 'قفل الحصة اتفعّل'), 'ok');
      });
      return;
    }
    if(code === st.code){
      succeed(function(){
        if(SD.toast) SD.toast(L('Session started', 'الحصة بدأت'), 'ok');
        if(done) sdProofDone();
      });
      return;
    }
    fail();
  }

  function fail(){
    slots.classList.add('bad', 'shake');
    var err = document.getElementById('lkErr');
    err.textContent = L('That code is not right. Try again.', 'الكود مش صح. جرّب تاني.');
    err.classList.add('on');
    setTimeout(function(){ slots.classList.remove('shake'); }, RM ? 40 : 440);
    setTimeout(function(){
      inputs.forEach(function(i){ i.value = ''; });
      slots.classList.remove('bad');
      inputs[0].focus();
    }, RM ? 60 : 460);
  }

  function succeed(cb){
    var er = document.getElementById('lkErr');
    er.textContent = ''; er.classList.remove('on');
    slots.classList.remove('bad');
    inputs.forEach(function(i){ i.disabled = true; });
    card.classList.add('busy');
    var h = document.getElementById('lkTitle'), sub = document.getElementById('lkSub');
    stage.classList.add('lift');
    later(380, function(){ stage.classList.add('turn'); });
    later(1140, function(){
      stage.classList.add('green');
      card.classList.add('green');
    });
    later(1400, function(){
      h.textContent = mode === 'setup' ? L('The lock is on', 'القفل اتفعّل') : L('Session started', 'الحصة بدأت');
      sub.textContent = mode === 'setup'
        ? L('You will type this code before every session.', 'هتكتب الكود ده قبل كل حصة.')
        : L('Code checked. Go get it done.', 'الكود اتأكد. يلا بينا.');
      stage.classList.add('fold');
    });
    later(1560, function(){
      tile.classList.add('in');
      Array.prototype.forEach.call(stage.querySelectorAll('.lk-spark'), function(n, i){
        setTimeout(function(){ n.classList.add('go'); }, i * 55);
      });
    });
    later(2760, function(){ close(); if(cb) cb(); });
  }

  function forgotCode(){
    close();
    if(!SD.dialog) return;
    SD.dialog({
      title: L('Turn the lock off?', 'تقفل قفل الحصة؟'),
      message: L('The lock only works on this device. Turning it off lets you start sessions with no code until you set a new one.', 'القفل ده على الجهاز ده بس. لو قفلته، هتقدر تبدأ حصص من غير كود لحد ما تحط كود جديد.'),
      confirm: L('Turn it off', 'اقفله'),
      cancel: L('Keep it', 'سيبه'),
      icon: '⏻'
    }).then(function(ok){
      if(!ok) return;
      st.on = false; save(); paintRow(); paintSettings();
      if(SD.toast) SD.toast(L('Session lock is off', 'قفل الحصة اتقفل'), 'ok');
    });
  }

  /* ---------- settings row ---------- */
  function paintSettings(){
    var row = document.getElementById('lkSetRow');
    if(!row) return;
    row.setAttribute('aria-checked', locked() ? 'true' : 'false');
    var sw = row.querySelector('.lk-sw'); if(sw) sw.setAttribute('data-on', locked() ? 'true' : 'false');
    var d = row.querySelector('.lk-detail');
    if(d) d.textContent = locked() ? L('On · 4 digits', 'مفعّل · ٤ أرقام') : L('Off', 'مش مفعّل');
  }

  function buildSettingsRow(){
    var dlg = document.getElementById('sdSettings');
    if(!dlg || dlg.querySelector('#lkSetRow')) return;
    var shell = dlg.querySelector('.set-shell');
    if(!shell) return;

    var group = SD.el('section', 'set-group');
    var h3 = SD.el('h3', '', L('Focus', 'التركيز'));
    var stack = SD.el('div', 'set-stack');
    var row = SD.el('div', 'set-row');
    row.id = 'lkSetRow'; row.setAttribute('role', 'switch'); row.tabIndex = 0;
    row.setAttribute('data-own', '1');
    var lead = SD.el('span', 'set-leading');
    lead.innerHTML = '<svg class="set-icon" viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
    var label = SD.el('span', 'set-label', L('Session lock', 'قفل الحصة'));
    var detail = SD.el('span', 'set-detail lk-detail', '');
    var sw = SD.el('span', 'lk-sw'); sw.appendChild(SD.el('i', ''));
    var right = SD.el('span', 'set-right'); right.appendChild(sw);
    row.appendChild(lead); row.appendChild(label); row.appendChild(detail); row.appendChild(right);
    stack.appendChild(row); group.appendChild(h3); group.appendChild(stack);

    var about = null;
    Array.prototype.forEach.call(shell.querySelectorAll('.set-group h3'), function(n){
      var t = (n.textContent || '').trim();
      if(t === 'About' || t === 'عن التطبيق') about = n.parentNode;
    });
    /* Home page only: on a settings sub-page (sign out, delete account) there
       is no About group, and this row belongs on the list, not under a form. */
    if(!about) return;
    shell.insertBefore(group, about);

    function toggle(){
      if(locked()){
        forgotCode();
        return;
      }
      buildCard();
      openCard('setup', null);
    }
    row.addEventListener('click', function(e){ e.preventDefault(); toggle(); });
    row.addEventListener('keydown', function(e){
      if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); }
    });
    paintSettings();
  }

  function watchSettings(){
    var obs = new MutationObserver(function(){
      clearTimeout(watchSettings.tm);
      watchSettings.tm = setTimeout(buildSettingsRow, 60);
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  /* ---------- gate the start button ---------- */
  var bypass = false;
  function hookStart(){
    var btn = document.getElementById('startBtn');
    if(!btn) return;
    btn.addEventListener('click', function(e){
      if(bypass || !locked()) return;
      var idle = String(btn.textContent || '').trim() === String(SD.T ? SD.T('Start session') : 'Start session').trim();
      if(!idle) return;                       /* pausing or resuming never asks for the code */
      e.preventDefault(); e.stopImmediatePropagation();
      openCard('verify', function(){
        bypass = true;
        try { btn.click(); } finally { bypass = false; }
      });
    }, true);
  }

  /* ---------- boot ---------- */
  function init(){
    load();
    buildRow(); paintRow();
    hookStart();
    watchSettings();
    buildSettingsRow();
    var prev = SD.onLangChange;
    SD.onLangChange = function(){
      if(typeof prev === 'function') prev();
      paintRow();
      var mini = document.getElementById('lkMini');
      if(mini) mini.textContent = L('Change code', 'تغيير الكود');
      if(open_) copy();
      paintSettings();
    };
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 16-sdFocusPush.js ===== */
/* ================= focus mode, focus history, daily reminder =================
   One session engine feeds three things: the timer on the Focus page, the
   full-screen focus overlay, and the focus history the charts read.

   The reminder is real Web Push, not an in-app banner: sw.js shows it, the
   backend (api/push.js) sends it at the time he picks, and Settings owns the
   switch. The notification body is built from his own timetable and tasks. */
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  /* ---------- strings ---------- */
  if(SD.i18n && SD.i18n.dict){
    var D = SD.i18n.dict;
    var add = {
      'Focus mode':'وضع التركيز','Notifications':'الإشعارات','Daily reminder':'تذكير يومي',
      'Off':'مقفول','On':'شغّال','In focus':'مركّز','Paused':'متوقف مؤقتًا','You left the app':'سِبت التطبيق',
      'End session':'إنهاء الحصة','Minimise':'تصغير','Focused':'وقت التركيز','Drift':'وقت بره التطبيق',
      'Breaks':'مرات الخروج','Session saved':'الحصة اتسجلت','Start another':'ابدأ حصة تانية',
      'Done':'تمام','Session length':'طول الحصة','Start focus mode':'ابدأ وضع التركيز',
      'Remind me every day':'فكّرني كل يوم','Reminder time':'وقت التذكير','Send a test notification':'ابعت إشعار تجربة',
      'Turn on':'شغّله','Turn off':'اقفله','Install StudyDesk':'ثبّت ستادي ديسك','Install app':'ثبّت التطبيق',
      'Sessions completed':'حصص خلصتها','Longest session':'أطول حصة','Total focus':'إجمالي التركيز',
      'Avg / day':'المتوسط اليومي','Focus by subject':'التركيز حسب المادة','Last 30 days':'آخر ٣٠ يوم',
      'Minutes':'دقايق','Nothing logged yet':'لسه مسجلتش حاجة','No focus logged yet':'لسه مفيش تركيز مسجل',
      'You stayed in the session':'قعدتك في الحصة','of the session':'من الحصة','Partial session':'حصة ناقصة',
      'Saved to your focus history':'اتسجلت في تاريخ تركيزك','Could not turn the reminder on':'التذكير مفتحش',
      'Notifications are blocked for this site':'الإشعارات مقفولة للموقع ده',
      'This browser cannot show notifications':'المتصفح ده مش بيظهر إشعارات',
      'Sign in first':'سجّل دخول الأول','Reminder is on':'التذكير شغّال','Reminder is off':'التذكير مقفول',
      'Test notification sent':'إشعار التجربة اتبعت','Last notification received':'آخر إشعار وصل',
      'Check your phone now':'بص على تليفونك دلوقتي','Saving':'بسجّل','Saved':'اتسجل',
      'Today so far':'النهاردة لحد دلوقتي','Nothing on your timetable today':'مفيش حصص النهاردة',
      'Open StudyDesk and plan the day':'افتح ستادي ديسك وظبّط يومك','Your plan for today':'خطة النهاردة',
      'Reminder failed':'التذكير فشل','Try again':'جرّب تاني','Working':'بشتغل','Ended early':'خلصتها بدري',
      '5 min':'٥ دقايق','10 min':'١٠ دقايق','25 min':'٢٥ دقيقة','45 min':'٤٥ دقيقة','60 min':'٦٠ دقيقة','Save':'احفظ','Devices':'الأجهزة','Last sent':'آخر إرسال',
      'All focus sessions':'كل حصص التركيز','Other':'غير محدد','Too short to save':'قصيرة أوي على ما تتسجل',
      'Finished while you were away':'خلصت وانت مش في التطبيق','Planned':'المخطط','Finished':'خلصت الساعة',
      'Keeps running with StudyDesk closed':'بيكمل وستادي ديسك مقفول',
      'Focus session complete':'خلصت حصة التركيز',
      'Notifications are off, so the alarm only rings while StudyDesk is open.':'الإشعارات مقفولة، فالتنبيه هيشتغل بس والتطبيق مفتوح.',
      'Saved to your focus history. The timer kept running while StudyDesk was closed.':'اتسجلت في تاريخ تركيزك. المؤقت فضل شغال وستادي ديسك مقفول.'
    };
    Object.keys(add).forEach(function(k){ D[k] = add[k]; });
  }

  function T(s){ return SD.T ? SD.T(s) : s; }
  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function $(id){ return document.getElementById(id); }
  function el(tag, cls, text){ return SD.el(tag, cls, text); }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function isoOf(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function dayStart(offset){ var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + (offset || 0)); return d; }
  function mmss(sec){ sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + pad2(sec % 60); }
  function minsText(sec){
    var m = Math.round(sec / 60);
    if(m < 60) return L(m + ' min', m + ' دقيقة');
    return L(Math.floor(m / 60) + 'h ' + (m % 60) + 'm', Math.floor(m / 60) + ' ساعة ' + (m % 60) + ' دقيقة');
  }
  function shortDate(iso){ var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return p ? (p[3] + '/' + p[2]) : iso; }

  /* ================= focus history ================= */
  var KEY = 'studydesk.focus.v1', MAX = 400;

  function readAll(){
    var v = SD.read ? SD.read(KEY, []) : [];
    if(!Array.isArray(v)) return [];
    return v.filter(function(s){ return s && typeof s.date === 'string' && typeof s.focused === 'number'; });
  }
  function writeAll(list){
    if(SD.write) SD.write(KEY, list.slice(-MAX));
  }
  function onDate(date){
    return readAll().filter(function(s){ return s.date === date; });
  }
  function minsOn(date){
    var n = 0;
    onDate(date).forEach(function(s){ n += s.focused || 0; });
    return Math.round(n / 60);
  }
  /* The daily goal lives in the synced preferences, so it follows the account
     to every device. It is his number: any value from 5 to 720 minutes. */
  function goalMins(){
    var p = (SD.prefs && SD.prefs.get) ? SD.prefs.get() : null;
    var n = p && p.goal ? parseInt(p.goal, 10) : 0;
    if(!n || n < 5 || n > 720){
      var g = $('goalTarget');
      n = g ? parseInt(String(g.textContent).replace(/[^\d]/g, ''), 10) : 240;
      if(!n || n < 5 || n > 720) n = 240;
    }
    return n;
  }
  SD.setGoal = function(mins){
    var n = parseInt(mins, 10);
    if(!n || isNaN(n)) return false;
    n = Math.max(5, Math.min(720, Math.round(n)));
    var p = (SD.prefs && SD.prefs.get) ? SD.prefs.get() : {};
    p.goal = n;
    if(SD.prefs && SD.prefs.set) SD.prefs.set(p);
    paintFocusStats();
    if(SD.focus && SD.focus.paint) SD.focus.paint();
    return n;
  };
  SD.goalMins = goalMins;

  /* Streaks are counted from the focus history, never stored separately.
     A day counts when it holds at least one completed focus session; a session
     he ended early still shows up in the minutes and the charts, but it does
     not keep the streak alive. The current streak runs back from today, and
     from yesterday when today has no session yet, so a streak is not lost
     before the day is over. */
  function dayNumber(iso){
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if(!m) return null;
    return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
  }
  function streakDays(){
    var seen = {};
    readAll().forEach(function(s){
      if(!s || s.done === false) return;
      var n = dayNumber(s.date);
      if(n !== null) seen[n] = 1;
    });
    return seen;
  }
  function streaks(){
    var seen = streakDays();
    var nums = Object.keys(seen).map(Number).sort(function(a, b){ return a - b; });
    var best = 0, run = 0, prev = null;
    nums.forEach(function(n){
      run = (prev !== null && n === prev + 1) ? run + 1 : 1;
      if(run > best) best = run;
      prev = n;
    });
    var today = dayNumber(isoOf(new Date()));
    var current = 0, from = seen[today] ? today : (seen[today - 1] ? today - 1 : null);
    if(from !== null){ current = 1; while(seen[from - current]) current++; }
    return { current: current, best: best, days: nums.length };
  }

  /* ---------- charts ---------- */
  function barChart(host, days, opts){
    host.replaceChildren();
    var any = false, max = 1;
    days.forEach(function(d){ if(d.m > 0) any = true; if(d.m > max) max = d.m; });
    if(!any && opts && opts.empty){
      var empty = el('div', 'empty');
      empty.appendChild(el('b', '', T(opts.empty[0])));
      empty.appendChild(document.createTextNode(T(opts.empty[1])));
      host.appendChild(empty);
      return false;
    }
    var chart = el('div', 'wf-bars' + (days.length > 10 ? ' wide' : ''));
    days.forEach(function(d){
      var col = el('div', 'wf-col');
      var track = el('div', 'wf-track');
      var bar = el('i', d.m ? '' : 'zero');
      bar.style.height = Math.max(d.m ? 6 : 2, Math.round(d.m / max * 100)) + '%';
      track.appendChild(bar);
      col.appendChild(track);
      if(days.length <= 10){
        if(opts && opts.label !== false) col.appendChild(el('span', 'wf-day', d.label));
        col.appendChild(el('span', 'wf-n', String(d.m)));
      }
      col.setAttribute('title', d.iso + ' · ' + d.m + ' min');
      chart.appendChild(col);
    });
    host.appendChild(chart);
    return true;
  }

  function weekDays(){
    var out = [];
    for(var i = 6; i >= 0; i--){
      var d = dayStart(-i);
      out.push({ iso: isoOf(d), m: minsOn(isoOf(d)), label: d.toLocaleDateString(SD.lang() === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short' }) });
    }
    return out;
  }
  function monthDays(){
    var out = [];
    for(var i = 29; i >= 0; i--){
      var d = dayStart(-i);
      out.push({ iso: isoOf(d), m: minsOn(isoOf(d)), label: (i % 5 === 0 ? pad2(d.getDate()) : '') });
    }
    return out;
  }

  function paintFocusStats(){
    var today = isoOf(new Date());
    var list = onDate(today), mins = minsOn(today), goal = goalMins();

    var st = streaks();
    if($('statStreak')) $('statStreak').textContent = String(st.current);
    if($('statStreakFoot')) $('statStreakFoot').textContent = st.current
      ? L(st.current + (st.current === 1 ? ' day in a row' : ' days in a row'), st.current + (st.current === 1 ? ' يوم متواصل' : ' أيام متواصلة'))
      : T('No streak yet');
    if($('statFocus')) $('statFocus').textContent = String(mins);
    if($('statFocusFoot')) $('statFocusFoot').textContent = mins
      ? L(list.length + (list.length === 1 ? ' session today' : ' sessions today'), list.length + ' حصة النهاردة')
      : T('No focus logged today');

    var pct = goal ? Math.min(100, Math.round(mins / goal * 100)) : 0;
    if($('goalNow')) $('goalNow').textContent = String(mins);
    if($('goalUnit')) $('goalUnit').textContent = L('min', 'دقيقة');
    if($('goalBar')) $('goalBar').style.width = pct + '%';
    if($('goalLeft')) $('goalLeft').textContent = mins >= goal
      ? L('Goal reached', 'خلصت الهدف')
      : L((goal - mins) + ' min left', 'فاضل ' + (goal - mins) + ' دقيقة');
    if($('goalPct')) $('goalPct').textContent = pct + '%';
    if($('goalRing')) $('goalRing').style.setProperty('--p', String(pct));
    if($('goalRingNow')) $('goalRingNow').textContent = String(mins);
    if($('goalCopyTitle')) $('goalCopyTitle').textContent = mins
      ? L('Keep going', 'كمّل')
      : T('Nothing logged yet today');

    if($('focusMinToday')) $('focusMinToday').textContent = String(mins);
    if($('focusGoalToday')) $('focusGoalToday').textContent = String(goal);
    if($('goalTarget')) $('goalTarget').textContent = String(goal);
    var gi = $('goalInput');
    if(gi && document.activeElement !== gi) gi.value = String(goal);
    if($('focusSessToday')) $('focusSessToday').textContent = String(list.length);
    if($('focusLongToday')){
      var longest = 0;
      list.forEach(function(s){ longest = Math.max(longest, Math.round((s.focused || 0) / 60)); });
      $('focusLongToday').textContent = String(longest);
    }
    if($('weeklyFocus')) barChart($('weeklyFocus'), weekDays(), {
      empty: ['No focus sessions yet', 'Run the focus timer and the minutes you log land here.']
    });
    paintProgress();
  }

  function paintProgress(){
    var all = readAll();
    var totalSec = 0, bySubject = {}, activeDays = {};
    all.forEach(function(s){
      totalSec += s.focused || 0;
      var sub = s.subject || T('Other');
      bySubject[sub] = (bySubject[sub] || 0) + (s.focused || 0);
      activeDays[s.date] = 1;
    });
    var hours = totalSec / 3600;
    if($('progFocusH')) $('progFocusH').textContent = totalSec ? (hours >= 10 ? String(Math.round(hours)) : hours.toFixed(1)) : '0';
    if($('progFocusFoot')) $('progFocusFoot').textContent = totalSec ? T('All focus sessions') : T('No focus logged yet');
    var days = Object.keys(activeDays).length;
    var st = streaks();
    if($('progBestStreak')) $('progBestStreak').textContent = String(st.best);
    if($('progBestStreakFoot')) $('progBestStreakFoot').textContent = st.best
      ? L(st.best + (st.best === 1 ? ' day best' : ' days best'), st.best + (st.best === 1 ? ' يوم' : ' أيام'))
      : T('No streak yet');
    if($('progAvg')) $('progAvg').textContent = days ? String(Math.round(totalSec / 60 / days)) : '0';
    if($('progAvgFoot')) $('progAvgFoot').textContent = L('Goal: ' + goalMins() + ' min', 'الهدف: ' + goalMins() + ' دقيقة');

    var host = $('progSubjects');
    if(host){
      host.replaceChildren();
      var rows = Object.keys(bySubject).sort(function(a, b){ return bySubject[b] - bySubject[a]; });
      if(!rows.length){
        var e = el('div', 'empty');
        e.appendChild(el('b', '', T('Nothing logged yet')));
        e.appendChild(document.createTextNode(T('Focus minutes are recorded per subject once you start the timer.')));
        host.appendChild(e);
      } else {
        var top = bySubject[rows[0]] || 1;
        rows.slice(0, 8).forEach(function(k){
          var row = el('div', 'row subj-row');
          row.appendChild(el('span', 'k', k));
          var wrap = el('span', 'subj-meter');
          var bar = el('i'); bar.style.width = Math.max(4, Math.round(bySubject[k] / top * 100)) + '%';
          wrap.appendChild(bar);
          row.appendChild(wrap);
          row.appendChild(el('span', 'v', String(Math.round(bySubject[k] / 60))));
          host.appendChild(row);
        });
      }
    }
    if($('prog30')) barChart($('prog30'), monthDays(), {
      empty: ['No history yet', 'This chart fills in as you log focus sessions.'],
      label: true
    });
  }

  /* ================= the session engine ================= */
  /* The session is a wall-clock timer, not a count of ticks. It stores the
     moment it started and the moment it should end, and every render works out
     what is left from the clock. Closing the app, the phone sleeping or the
     WebView being frozen therefore cannot lose or stall the countdown, and a
     session that ran out while the app was closed is settled the next time
     StudyDesk opens. */
  var S = {
    state: 'idle', planned: 25 * 60, left: 25 * 60,
    drift: 0, breaks: 0, away: 0,
    subject: '', startedAt: 0, endsAt: 0, ticker: null, wake: null, open: false,
    lastTick: 0, hiddenAt: 0, lastReport: null, lastSaved: false, awayEnded: null
  };
  var SESSION_KEY = 'studydesk.focus.session.v1';
  /* The session lives in storage, so the app may reload the page for a new
     build even while one is running: the fresh page picks it up from here. The
     native side reads this to know it can stop deferring the reload. */
  window.SD_PERSISTENT_SESSION = true;
  /* Notification ids are partitioned: lesson reminders own 0x53xxxxxx
     (reminder-schedule.js), the focus alarm and the daily plan sit in their own
     ranges, so cancelling one kind never touches another. */
  var FOCUS_ALARM = 0x54000001, PLAN_ID_BASE = 0x55000000, PLAN_DAYS = 14;
  var FOCUS_NOTIFICATION_ID = FOCUS_ALARM;

  function nativeApp(){
    var C = window.Capacitor;
    if(!C) return false;
    if(typeof C.isNativePlatform === 'function') return !!C.isNativePlatform();
    return !!C.isNative;
  }
  var NATIVE = nativeApp();

  function notificationsPlugin(){
    var P = window.Capacitor && window.Capacitor.Plugins;
    var p = P && P.LocalNotifications;
    return (NATIVE && p && typeof p.schedule === 'function') ? p : null;
  }
  function channelsPlugin(){
    var P = window.Capacitor && window.Capacitor.Plugins;
    var p = P && P.LessonChannels;
    return (NATIVE && p && typeof p.ensureChannel === 'function') ? p : null;
  }

  function nowIso(){ return new Date().toISOString(); }
  function here(){ return document.visibilityState === 'visible' && document.hasFocus(); }
  function durText(sec){
    sec = Math.max(0, Math.round(sec));
    if(sec < 60) return L(sec + 's', sec + ' ثانية');
    var m = Math.floor(sec / 60), r = sec % 60;
    if(m < 10) return L(m + 'm ' + pad2(r) + 's', m + ' د ' + pad2(r) + ' ث');
    return L(m + ' min', m + ' دقيقة');
  }

  function acquireWake(){
    if(!('wakeLock' in navigator) || S.wake) return;
    navigator.wakeLock.request('screen').then(function(lock){
      S.wake = lock;
      lock.addEventListener('release', function(){ S.wake = null; });
    }).catch(function(){ /* the screen may still sleep; the drift count covers it */ });
  }
  function releaseWake(){
    if(S.wake){ try { S.wake.release(); } catch(e){} S.wake = null; }
  }

  /* Time accounting. The countdown is the clock, always. In the Android app a
     session keeps running with the app closed, and that time is the session, so
     it is charged as focus. A browser page cannot run in the background, so
     time with the tab hidden is charged as drift and the countdown is moved
     back by exactly that much, which is what a suspended tab did before. */
  function elapsedSec(at){
    if(S.state === 'paused') return Math.min(S.planned, Math.max(0, S.planned - S.left));
    /* Only a running session has elapsed time; an idle or finished one shows
       the length it is set to. */
    if(S.state !== 'running' || !S.startedAt) return 0;
    return Math.min(S.planned, Math.max(0, ((at || Date.now()) - S.startedAt) / 1000));
  }
  function leftSec(){
    if(S.state === 'paused') return Math.max(0, S.left);
    return Math.max(0, S.planned - elapsedSec());
  }
  function focusedSec(){
    return Math.max(0, elapsedSec() - S.drift);
  }
  function noteHidden(){
    if(S.state !== 'running' || NATIVE || S.hiddenAt) return;
    S.hiddenAt = Date.now();
    saveSession();
  }
  function noteShown(){
    if(S.state !== 'running' || NATIVE){ S.lastTick = Date.now(); return; }
    if(!S.hiddenAt){ S.lastTick = Date.now(); return; }
    var gap = Math.max(0, Date.now() - S.hiddenAt);
    S.hiddenAt = 0;
    if(gap > 1000){
      S.drift += gap / 1000;
      S.endsAt += gap;
      if(gap >= 5000) S.breaks++;
    }
    S.lastTick = Date.now();
    saveSession();
    acquireWake();
    paintEngine();
  }

  function nextSubject(){
    try {
      var list = (SD.bridge && SD.bridge.lessons) ? SD.bridge.lessons() : [];
      var today = isoOf(new Date());
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var best = null;
      list.forEach(function(l){
        if(!l || l.date !== today || !l.start) return;
        var m = /^(\d{2}):(\d{2})$/.exec(l.start);
        if(!m) return;
        var at = (+m[1]) * 60 + (+m[2]);
        if(at + (l.mins || 0) <= nowMin) return;
        if(!best || at < best.at) best = { at: at, subject: l.subject || l.title || '' };
      });
      return best ? best.subject : '';
    } catch(e){ return ''; }
  }

  /* ---------- the session record on disk ---------- */
  function saveSession(){
    if(S.state !== 'running' && S.state !== 'paused'){ clearSession(); return; }
    if(!SD.write) return;
    SD.write(SESSION_KEY, {
      v: 1, state: S.state, planned: Math.round(S.planned), left: Math.round(leftSec()),
      subject: S.subject, startedAt: S.startedAt, endsAt: S.endsAt,
      drift: Math.round(S.drift), breaks: S.breaks, hiddenAt: S.hiddenAt || 0,
      savedAt: Date.now()
    });
  }
  function clearSession(){
    try { if(SD.write) SD.write(SESSION_KEY, null); } catch(e){}
  }
  function startTicker(){
    if(S.ticker) clearInterval(S.ticker);
    S.ticker = setInterval(tick, 1000);
  }
  function stopTicker(){ if(S.ticker) clearInterval(S.ticker); S.ticker = null; }

  /* ---------- the alarm that goes off when the session ends ---------- */
  function notificationSound(){
    var prefs = SD.lessonAlarms && SD.lessonAlarms.prefs ? SD.lessonAlarms.prefs() : null;
    return (prefs && prefs.sound) || 'sd_lesson_system_v1';
  }
  /* The channel is where Android keeps the sound, and it is fixed the moment it
     is created, so the native side creates it with the sound he picked. */
  function ensureChannel(kind){
    var native = channelsPlugin();
    var sound = notificationSound();
    if(native){
      return Promise.resolve(native.ensureChannel({ sound: sound, kind: kind })).then(function(info){
        return (info && info.id) ? info.id : ('sd_' + kind + '_default');
      }, function(){ return 'sd_' + kind + '_default'; });
    }
    return Promise.resolve('sd_' + kind + '_default');
  }
  /* What the phone itself says about reminders getting through, and the way to
     the exact Android screen that fixes each answer. */
  function notificationHealth(){
    var native = channelsPlugin();
    if(!native || !native.health) return Promise.resolve(null);
    return Promise.resolve(native.health({ sound: notificationSound(), kind: 'lesson' }))
      .catch(function(){ return null; });
  }
  function openPhoneSetting(what){
    var native = channelsPlugin();
    if(!native || !native.openSettings) return Promise.resolve(false);
    return Promise.resolve(native.openSettings({ what: what })).then(function(){ return true; }, function(){ return false; });
  }

  function scheduleFocusAlarm(){
    var p = notificationsPlugin();
    if(!p || S.state !== 'running' || S.endsAt <= Date.now()) return Promise.resolve(false);
    var minutes = Math.round(S.planned / 60);
    var body = S.subject
      ? L(minutes + ' min · ' + S.subject + ' · open StudyDesk for the report',
          minutes + ' دقيقة · ' + S.subject + ' · افتح ستادي ديسك تشوف الحصة')
      : L(minutes + ' min · open StudyDesk for the report',
          minutes + ' دقيقة · افتح ستادي ديسك تشوف الحصة');
    return ensureChannel('focus').then(function(channelId){
      return p.schedule({ notifications: [{
        id: FOCUS_ALARM,
        title: L('Focus session complete', 'خلصت حصة التركيز'),
        body: body,
        channelId: channelId,
        schedule: { at: new Date(S.endsAt), allowWhileIdle: true },
        extra: { source: 'focus', startedAt: S.startedAt, endsAt: S.endsAt }
      }] });
    }).then(function(){ return true; }, function(){ return false; });
  }
  function cancelFocusAlarm(){
    var p = notificationsPlugin();
    if(!p) return Promise.resolve(false);
    return Promise.resolve(p.cancel({ notifications: [{ id: FOCUS_ALARM }] })).then(function(){ return true; }, function(){ return false; });
  }

  /* The alarm inside the page: a short ring, so a session that ends while
     StudyDesk is open is noticed even with notifications switched off. */
  function ringAlarm(){
    try { if(navigator.vibrate) navigator.vibrate([320, 160, 320, 160, 320]); } catch(e){}
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if(!Ctx) return;
      var ctx = new Ctx(), t0 = ctx.currentTime;
      [0, 0.45, 0.9].forEach(function(offset){
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'sine'; osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t0 + offset);
        gain.gain.exponentialRampToValueAtTime(0.22, t0 + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.32);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t0 + offset); osc.stop(t0 + offset + 0.36);
      });
      setTimeout(function(){ try { ctx.close(); } catch(e){} }, 1800);
    } catch(e){ /* no sound is better than a broken timer */ }
  }

  /* Asked once, when a session starts: that is the first moment the answer
     matters, and the only moment it is clearly about this timer. A refusal is
     respected: the alarm then only rings while the app is open. */
  var ASKED_KEY = 'sd.android.notif.asked.v1';
  function askForNotifications(force){
    var p = notificationsPlugin();
    if(!p) return Promise.resolve('unsupported');
    return Promise.resolve(p.checkPermissions()).then(function(state){
      if(state && state.display === 'granted') return 'granted';
      var asked = false;
      try { asked = localStorage.getItem(ASKED_KEY) === '1'; } catch(e){}
      if(asked && !force) return (state && state.display) || 'denied';
      try { localStorage.setItem(ASKED_KEY, '1'); } catch(e){}
      return Promise.resolve(p.requestPermissions()).then(function(res){
        var display = (res && res.display) || 'denied';
        if(display !== 'granted') SD.toast(T('Notifications are off, so the alarm only rings while StudyDesk is open.'));
        return display;
      });
    }).catch(function(){ return 'denied'; });
  }

  function start(minutes, subject){
    S.planned = Math.max(60, Math.round((minutes || 25) * 60));
    S.left = S.planned;
    S.drift = 0; S.breaks = 0; S.away = 0; S.hiddenAt = 0;
    S.subject = subject || nextSubject();
    S.startedAt = Date.now();
    S.endsAt = S.startedAt + S.planned * 1000;
    S.lastTick = S.startedAt;
    S.state = 'running';
    S.lastReport = null; S.awayEnded = null;
    acquireWake();
    startTicker();
    saveSession();
    paintEngine();
    if(NATIVE){
      /* Written the moment the session starts, so killing the app a second
         later cannot leave the end unannounced. The permission prompt comes
         after, never before. */
      scheduleFocusAlarm();
      askForNotifications().then(function(display){
        /* The first session on a fresh install asks for the permission after
           the alarm is written, so a yes has to arm it again. */
        if(display === 'granted') ensureFocusAlarm();
      });
    }
  }

  function toggle(){
    if(S.state === 'running'){
      S.left = Math.max(0, Math.round(leftSec()));
      S.state = 'paused';
      S.away = 0; S.hiddenAt = 0;
      stopTicker();
      releaseWake();
      saveSession();
      cancelFocusAlarm();
    } else if(S.state === 'paused'){
      S.state = 'running';
      S.startedAt = Date.now() - (S.planned - S.left) * 1000;
      S.endsAt = Date.now() + S.left * 1000;
      S.lastTick = Date.now();
      acquireWake();
      startTicker();
      saveSession();
      scheduleFocusAlarm();
    }
    paintEngine();
  }

  function reset(){
    stopTicker();
    S.state = 'idle'; S.left = S.planned; S.drift = 0; S.breaks = 0; S.away = 0; S.hiddenAt = 0;
    S.lastReport = null; S.awayEnded = null;
    releaseWake();
    clearSession();
    cancelFocusAlarm();
    hideOverlay();
    paintEngine();
  }

  function tick(){
    if(S.state !== 'running') return;
    S.lastTick = Date.now();
    var left = leftSec();
    if(left <= 0){ finish('complete'); return; }
    if(!NATIVE && here()) acquireWake();
    if(S.startedAt && (S.lastTick - S.startedAt) % 15000 < 1000) saveSession();
    paintEngine();
  }

  function recordFor(reason, endMs){
    var elapsed = Math.min(S.planned, Math.max(0, (endMs - (S.startedAt || endMs)) / 1000));
    var drift = Math.min(S.drift, elapsed);
    return {
      id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      date: isoOf(new Date(S.startedAt || endMs)),
      start: new Date(S.startedAt || endMs).toISOString(),
      end: new Date(endMs).toISOString(),
      planned: Math.round(S.planned / 60),
      focused: Math.round(Math.max(0, elapsed - drift)),
      drift: Math.round(drift),
      breaks: S.breaks,
      subject: S.subject || '',
      done: reason === 'complete'
    };
  }
  function saveRecord(rec){
    /* A session that reached its planned end is always part of the history,
       whatever the clock did to the focus figure; only a session he ended
       himself in the first half minute is dropped as noise. */
    if(rec.focused < 30 && !rec.done) return false;
    var all = readAll();
    all.push(rec);
    writeAll(all);
    return true;
  }

  function finish(reason){
    if(S.state !== 'running' && S.state !== 'paused') return;
    var endMs = Date.now();
    if(reason === 'complete' && S.endsAt && S.endsAt <= endMs) endMs = S.endsAt;
    var rec = recordFor(reason, endMs);
    stopTicker();
    releaseWake();
    cancelFocusAlarm();
    clearSession();
    S.state = 'done';
    S.left = reason === 'complete' ? 0 : Math.max(0, S.planned - (endMs - S.startedAt) / 1000);
    S.lastReport = rec;
    S.lastSaved = saveRecord(rec);
    ringAlarm();
    paintEngine();
    paintFocusStats();
    if(!S.open) showOverlay();
  }

  /* A session that was running when the app closed is picked up here. If it ran
     out while StudyDesk was away, it is recorded as a finished session and its
     report is what he sees when he comes back. */
  function restore(){
    var rec = null;
    try { rec = SD.read ? SD.read(SESSION_KEY, null) : null; } catch(e){ rec = null; }
    if(!rec || rec.v !== 1) return false;
    if(rec.state !== 'running' && rec.state !== 'paused') return false;
    S.planned = Math.max(60, rec.planned || 1500);
    S.subject = rec.subject || '';
    S.startedAt = rec.startedAt || Date.now();
    S.endsAt = rec.endsAt || (S.startedAt + S.planned * 1000);
    S.drift = rec.drift || 0;
    S.breaks = rec.breaks || 0;
    S.hiddenAt = 0;
    if(rec.state === 'paused'){
      S.state = 'paused';
      S.left = Math.max(0, Math.min(S.planned, typeof rec.left === 'number' ? rec.left : S.planned));
      paintFocusStats();
      return true;
    }
    if(!NATIVE){
      /* The page was not running: that gap is drift, and the countdown moves
         back by the same amount, as a suspended tab always did. */
      var gap = Math.max(0, Date.now() - (rec.savedAt || rec.endsAt || Date.now()));
      if(gap > 3000){ S.drift += gap / 1000; S.endsAt += gap; }
    }
    if(Date.now() >= S.endsAt){
      var ended = recordFor('complete', S.endsAt);
      clearSession();
      cancelFocusAlarm();
      S.state = 'done';
      S.left = 0;
      S.lastReport = ended;
      S.lastSaved = saveRecord(ended);
      S.awayEnded = ended;
      paintFocusStats();
      if(Date.now() - S.endsAt < 12 * 3600 * 1000) setTimeout(function(){ showOverlay(); }, 500);
      return true;
    }
    S.state = 'running';
    S.lastTick = Date.now();
    startTicker();
    acquireWake();
    if(NATIVE){ scheduleFocusAlarm(); ensureFocusAlarm(); }
    paintFocusStats();
    return true;
  }

  /* A tap on the end-of-session notification opens the focus screen, whatever
     state the session is in. */
  function openFromNotification(){
    try { if(SD.bridge && SD.bridge.show) SD.bridge.show('focus'); } catch(e){}
    setTimeout(function(){ showOverlay(); }, 200);
  }

  function paintEngine(){
    if(SD.paintFocusPage) SD.paintFocusPage();
    if(SD.refreshFocusLabel) SD.refreshFocusLabel();
    if(S.open) paintOverlay();
  }

  SD.focus = {
    state: function(){ return S.state; },
    left: function(){ return leftSec(); },
    total: function(){ return S.planned; },
    startedAt: function(){ return S.startedAt; },
    endsAt: function(){ return S.endsAt; },
    focused: focusedSec,
    start: start,
    toggle: toggle,
    reset: reset,
    end: function(){ if(S.state === 'running' || S.state === 'paused') finish('ended'); },
    open: function(){ showOverlay(); },
    openFromNotification: openFromNotification,
    restore: restore,
    minutesOn: minsOn,
    read: readAll,
    paint: paintFocusStats
  };

  /* ================= the overlay ================= */
  var css = ''
    + '#sdFocus{position:fixed;inset:0;z-index:220;display:none;align-items:center;justify-content:center;padding:22px;'
    + 'background:radial-gradient(760px 520px at 50% -10%,rgba(201,169,106,.13),transparent 62%),#070605;overscroll-behavior:contain}'
    + '#sdFocus.on{display:flex}'
    + '#sdFocus .fm-shell[hidden],#sdFocus .fm-report[hidden]{display:none}'
    + '#sdFocus .fm-shell{width:min(560px,100%);display:flex;flex-direction:column;align-items:center;gap:18px;text-align:center}'
    + '#sdFocus .fm-top{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px}'
    + '#sdFocus .fm-kicker{font-size:9.5px;letter-spacing:.24em;text-transform:uppercase;color:var(--gold);font-weight:750}'
    + '#sdFocus .fm-min{border:1px solid var(--line);border-radius:11px;padding:8px 13px;font-size:12px;color:var(--muted);background:rgba(255,255,255,.02)}'
    + '#sdFocus .fm-min:hover{color:var(--text);border-color:var(--gold-dim)}'
    + '#sdFocus .fm-ring{--p:0;width:min(300px,74vw);aspect-ratio:1;border-radius:50%;position:relative;display:grid;place-items:center;'
    + 'background:conic-gradient(var(--gold-bright) calc(var(--p)*1%),rgba(255,255,255,.06) 0);transition:background .4s linear;'
    + 'box-shadow:0 0 0 1px rgba(201,169,106,.16) inset,0 0 60px rgba(201,169,106,.07)}'
    + '#sdFocus .fm-ring::after{content:"";position:absolute;inset:7px;border-radius:50%;background:#0c0a09}'
    + '#sdFocus .fm-in{position:relative;z-index:1;text-align:center}'
    + '#sdFocus .fm-clock{font-family:var(--serif);font-size:clamp(46px,13vw,64px);line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}'
    + '#sdFocus .fm-mode{display:block;margin-top:10px;font-size:9px;letter-spacing:.2em;text-transform:uppercase;color:var(--muted-2)}'
    + '#sdFocus.drift .fm-ring{background:conic-gradient(var(--red) calc(var(--p)*1%),rgba(255,255,255,.06) 0)}'
    + '#sdFocus.drift .fm-mode{color:var(--red)}'
    + '#sdFocus.paused .fm-clock{opacity:.55}'
    + '#sdFocus .fm-task{font-family:var(--ar);font-size:16px;color:var(--muted);max-width:100%;overflow-wrap:anywhere}'
    + '[dir="ltr"] #sdFocus .fm-task{font-family:var(--serif)}'
    + '#sdFocus .fm-sub{font-size:11.5px;color:var(--muted-2);letter-spacing:.02em}'
    + '#sdFocus .fm-actions{display:flex;gap:9px;flex-wrap:wrap;justify-content:center;margin-top:4px}'
    + '#sdFocus .fm-actions .btn{min-height:46px;min-width:132px}'
    + '#sdFocus .fm-foot{font-size:11.5px;color:var(--muted-2);display:flex;gap:14px;flex-wrap:wrap;justify-content:center}'
    + '#sdFocus .fm-foot b{color:var(--muted);font-weight:600}'
    + '#sdFocus .fm-pick{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}'
    + '#sdFocus .fm-pick button{border:1px solid var(--line);border-radius:999px;padding:9px 16px;font-size:12.5px;color:var(--muted);background:rgba(255,255,255,.02)}'
    + '#sdFocus .fm-pick button[aria-pressed="true"]{border-color:var(--gold);color:var(--bg);background:var(--gold-bright);font-weight:650}'
    + '#sdFocus .fm-report{width:min(460px,100%);display:flex;flex-direction:column;gap:14px}'
    + '#sdFocus .fm-card{border:1px solid var(--line);border-radius:18px;background:var(--panel);padding:22px 20px;display:flex;flex-direction:column;gap:12px}'
    + '#sdFocus .fm-card h3{font-family:var(--serif);font-size:22px;font-weight:600}'
    + '#sdFocus .fm-stat{display:flex;justify-content:space-between;gap:12px;font-size:13px;border-top:1px solid var(--line-soft);padding-top:10px}'
    + '#sdFocus .fm-stat:first-of-type{border-top:0;padding-top:0}'
    + '#sdFocus .fm-stat .k{color:var(--muted)}'
    + '#sdFocus .fm-stat .v{font-family:var(--serif);font-size:16px}'
    + '#sdFocus .fm-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.07);overflow:hidden}'
    + '#sdFocus .fm-bar i{display:block;height:100%;background:var(--gold-bright);border-radius:99px}'
    + '#sdFocus .fm-hint{font-size:11.5px;color:var(--muted-2);line-height:1.6}'
    + '.wf-bars{display:flex;align-items:flex-end;gap:8px;height:118px;padding-top:6px}'
    + '.wf-bars.wide{gap:3px;height:96px}'
    + '.wf-col{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%}'
    + '.wf-track{flex:1;width:100%;display:flex;align-items:flex-end;border-radius:6px;background:rgba(255,255,255,.035);overflow:hidden}'
    + '.wf-track i{display:block;width:100%;background:linear-gradient(180deg,var(--gold-bright),rgba(201,169,106,.35));border-radius:6px 6px 0 0;transition:height .5s cubic-bezier(.22,1,.36,1)}'
    + '.wf-track i.zero{background:rgba(255,255,255,.06)}'
    + '.wf-day{font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted-2);white-space:nowrap}'
    + '.wf-n{font-size:9.5px;color:var(--muted);font-variant-numeric:tabular-nums}'
    + '.wf-bars.wide .wf-n,.wf-bars.wide .wf-day{font-size:7.5px}'
    + '.subj-row{align-items:center}'
    + '.subj-row .k{font-family:var(--sans),var(--ar),sans-serif}'
    + '#sdSettings .set-head h2:focus{outline:none}'
    + '.subj-meter{flex:1;height:5px;border-radius:99px;background:rgba(255,255,255,.06);overflow:hidden;min-width:60px;margin:0 4px}'
    + '.subj-meter i{display:block;height:100%;background:var(--gold);border-radius:99px}';
  var style = el('style');
  style.id = 'sdFocusCss';
  style.textContent = css;
  document.head.appendChild(style);

  /* Second layer: the focus screen's hierarchy, rewritten. It loads after the
     rules above so it wins without editing them, and it keeps every class the
     engine already paints. Ring and time dominate, one primary control sits
     under them, ending the session is a quiet text action, and the minimise
     control is a round icon button in the corner. */
  var css2 = ''
    + '#sdFocus{background:radial-gradient(820px 560px at 50% -14%,color-mix(in srgb,var(--gold) 14%,transparent),transparent 62%),var(--bg);padding:20px}'
    + '#sdFocus .fm-shell{width:min(520px,100%);gap:clamp(14px,2.4vh,26px)}'
    + '#sdFocus .fm-top{width:100%;padding:0 2px;justify-content:center}'
    + '#sdFocus .fm-min{position:fixed;top:max(16px,env(safe-area-inset-top));inset-inline-end:max(16px,env(safe-area-inset-right));z-index:2}'
    + '#sdFocus .fm-actions{gap:8px}'
    + '#sdFocus .fm-kicker{letter-spacing:.26em;font-weight:700}'
    + '#sdFocus .fm-min{flex:0 0 auto;width:38px;height:38px;display:grid;place-items:center;border:1px solid var(--line);border-radius:50%;'
    + 'padding:0;background:color-mix(in srgb,var(--panel) 70%,transparent);color:var(--muted);cursor:pointer;transition:color .15s ease,border-color .15s ease,transform .15s ease}'
    + '#sdFocus .fm-min:hover{color:var(--text);border-color:var(--gold-dim);transform:translateY(1px)}'
    + '#sdFocus .fm-min svg{width:16px;height:16px;display:block}'
    + '#sdFocus .fm-min .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}'
    + '#sdFocus .fm-ring{width:min(268px,60vw);background:conic-gradient(var(--gold-bright) calc(var(--p)*1%),color-mix(in srgb,var(--text) 8%,transparent) 0);'
    + 'box-shadow:0 0 0 1px color-mix(in srgb,var(--gold) 18%,transparent) inset,0 0 70px color-mix(in srgb,var(--gold) 10%,transparent)}'
    + '#sdFocus .fm-ring::after{background:var(--bg)}'
    + '#sdFocus .fm-clock{font-size:clamp(42px,11vw,58px);color:var(--text)}'
    + '#sdFocus .fm-mode{margin-top:12px}'
    + '#sdFocus .fm-task{font-size:15px;line-height:1.5}'
    + '#sdFocus .fm-actions{display:flex;flex-direction:column;align-items:center;gap:10px;width:100%;margin-top:2px}'
    + '#sdFocus .fm-actions .btn.solid{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;min-width:min(260px,100%);height:52px;min-height:52px;padding:0 34px;border-radius:999px;font-size:12.5px;letter-spacing:.12em;text-transform:uppercase;font-weight:650}'
    + '#sdFocus .fm-actions .btn.quiet{flex:0 0 auto;border:0;background:none;color:var(--muted);min-height:0;padding:6px 12px;font-size:11.5px;letter-spacing:.14em;text-transform:uppercase}'
    + '#sdFocus .fm-actions .btn.quiet:hover{color:var(--red);background:none}'
    + '#sdFocus .fm-foot{font-size:11px;gap:0 16px;line-height:1.9;max-width:100%}'
    + '#sdFocus .fm-foot span{white-space:nowrap}'
    + '#sdFocus .fm-pick button{background:color-mix(in srgb,var(--panel) 60%,transparent);cursor:pointer}'
    + '@media (max-width:520px){'
    + '  #sdFocus{padding:16px 14px}'
    + '  #sdFocus .fm-shell{gap:16px}'
    + '  #sdFocus .fm-ring{width:min(240px,66vw)}'
    + '  #sdFocus .fm-clock{font-size:clamp(38px,12vw,50px)}'
    + '  #sdFocus .fm-actions .btn.solid{min-width:min(100%,300px);width:100%;min-height:52px}'
    + '  #sdFocus .fm-foot{font-size:10.5px;gap:0 12px}'
    + '}'
    + '@media (max-height:560px){'
    + '  #sdFocus .fm-ring{width:min(190px,42vh)}'
    + '  #sdFocus .fm-shell{gap:10px}'
    + '  #sdFocus .fm-clock{font-size:clamp(30px,7vh,44px)}'
    + '}';
  var style2 = el('style');
  style2.id = 'sdFocusCss2';
  style2.textContent = css2;
  document.head.appendChild(style2);

  function buildOverlay(){
    if($('sdFocus')) return $('sdFocus');
    var box = el('div');
    box.id = 'sdFocus';
    box.setAttribute('data-own', '1');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = ''
      + '<div class="fm-shell" id="fmShell">'
      + '  <div class="fm-top"><span class="fm-kicker" id="fmKicker"></span>'
      + '    <button class="fm-min" id="fmMin" type="button"></button></div>'
      + '  <div class="fm-ring" id="fmRing" style="--p:0"><div class="fm-in">'
      + '    <div class="fm-clock" id="fmClock">25:00</div><span class="fm-mode" id="fmMode"></span></div></div>'
      + '  <div class="fm-task" id="fmTask" hidden></div>'
      + '  <div class="fm-pick" id="fmPick"></div>'
      + '  <div class="fm-actions" id="fmActions"></div>'
      + '  <div class="fm-foot" id="fmFoot"></div>'
      + '</div>'
      + '<div class="fm-report" id="fmReport" hidden></div>';
    document.body.appendChild(box);

    $('fmMin').addEventListener('click', function(){ hideOverlay(); });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && S.open){ hideOverlay(); }
    });
    return box;
  }

  var DURATIONS = [5, 10, 25, 45, 60];

  function paintOverlay(){
    var box = buildOverlay();
    if(S.state === 'done' && S.lastReport){ paintReport(S.lastReport, S.lastSaved); return; }
    var running = S.state === 'running', paused = S.state === 'paused';
    var here = document.visibilityState === 'visible' && document.hasFocus();
    /* In the app, leaving it is not drift: the session keeps running. */
    box.classList.toggle('drift', running && !NATIVE && !here);
    box.classList.toggle('paused', paused);

    var left = leftSec();
    $('fmKicker').textContent = L('FOCUS MODE', 'وضع التركيز');
    var minLabel = L('Minimise', 'تصغير');
    var minBtn = $('fmMin');
    minBtn.setAttribute('aria-label', minLabel);
    minBtn.setAttribute('title', minLabel);
    minBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><span class="sr"></span>';
    minBtn.lastChild.textContent = minLabel;
    $('fmClock').textContent = mmss(left);
    $('fmRing').style.setProperty('--p', String(Math.round((1 - left / Math.max(1, S.planned)) * 100)));
    $('fmMode').textContent = paused
      ? T('Paused')
      : (running ? ((!NATIVE && !here) ? T('You left the app') : T('In focus')) : T('In focus'));

    var task = $('fmTask');
    if(S.subject){ task.hidden = false; task.textContent = S.subject; } else { task.hidden = true; }

    var pick = $('fmPick');
    pick.replaceChildren();
    if(S.state === 'idle'){
      DURATIONS.forEach(function(m){
        var b = el('button', '', L(m + ' min', m + ' دقيقة'));
        b.type = 'button';
        b.setAttribute('aria-pressed', m === 25 ? 'true' : 'false');
        b.addEventListener('click', function(){
          pick.querySelectorAll('button').forEach(function(x){ x.setAttribute('aria-pressed', 'false'); });
          b.setAttribute('aria-pressed', 'true');
          S.planned = m * 60; S.left = m * 60;
          $('fmClock').textContent = mmss(S.left);
          $('fmRing').style.setProperty('--p', '0');
        });
        pick.appendChild(b);
      });
    }

    var acts = $('fmActions');
    acts.replaceChildren();
    if(S.state === 'idle'){
      var go = el('button', 'btn solid', L('Start focus mode', 'ابدأ وضع التركيز'));
      go.type = 'button';
      go.addEventListener('click', function(){ start(Math.round(S.planned / 60), S.subject); paintOverlay(); });
      acts.appendChild(go);
    } else if(S.state === 'running' || S.state === 'paused'){
      var tg = el('button', 'btn solid', running ? T('Pause') : T('Resume'));
      tg.type = 'button';
      tg.addEventListener('click', function(){ toggle(); });
      var end = el('button', 'btn quiet', T('End session'));
      end.type = 'button';
      end.addEventListener('click', function(){ finish('ended'); });
      acts.appendChild(tg); acts.appendChild(end);
    }

    var foot = $('fmFoot');
    foot.replaceChildren();
    var drift = el('span'); drift.appendChild(el('b', '', T('Drift') + ': ')); drift.appendChild(document.createTextNode(mmss(S.drift)));
    var brk = el('span'); brk.appendChild(el('b', '', T('Breaks') + ': ')); brk.appendChild(document.createTextNode(String(S.breaks)));
    var foc = el('span'); foc.appendChild(el('b', '', T('Focused') + ': ')); foc.appendChild(document.createTextNode(mmss(focusedSec())));
    foot.appendChild(foc);
    if(NATIVE){
      foot.appendChild(el('span', '', T('Keeps running with StudyDesk closed')));
    } else {
      foot.appendChild(drift); foot.appendChild(brk);
    }
    $('fmReport').hidden = true;
    $('fmShell').hidden = false;
  }

  function paintReport(rec, saved){
    var box = buildOverlay();
    var shell = $('fmShell'), rep = $('fmReport');
    shell.hidden = true;
    rep.hidden = false;
    rep.replaceChildren();
    var away = !!(S.awayEnded && rec === S.awayEnded);
    var card = el('div', 'fm-card');
    card.appendChild(el('h3', '', away ? T('Finished while you were away')
      : (saved ? T('Session saved') : T('Too short to save'))));
    var share = rec.focused + rec.drift > 0 ? Math.round(rec.focused / (rec.focused + rec.drift) * 100) : 100;
    function stat(k, v){
      var row = el('div', 'fm-stat');
      row.appendChild(el('span', 'k', k));
      row.appendChild(el('span', 'v', v));
      card.appendChild(row);
    }
    stat(T('Focused'), durText(rec.focused));
    if(NATIVE){
      stat(T('Planned'), durText((rec.planned || 0) * 60));
      stat(T('Finished'), new Date(rec.end).toLocaleTimeString(SD.lang() === 'ar' ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' }));
    } else {
      stat(T('Drift'), durText(rec.drift));
      stat(T('Breaks'), String(rec.breaks));
      stat(L('You stayed in the session', 'قعدتك في الحصة'), share + '%');
      var bar = el('div', 'fm-bar'); var fill = el('i'); fill.style.width = share + '%'; bar.appendChild(fill);
      card.appendChild(bar);
    }
    card.appendChild(el('p', 'fm-hint', saved
      ? (away ? T('Saved to your focus history. The timer kept running while StudyDesk was closed.') : T('Saved to your focus history'))
      : L('Too short to save. Give it a full minute next time.', 'قصيرة أوي على ما تتسجل. خلّيها دقيقة كاملة المرة الجاية.')));
    var acts = el('div', 'fm-actions');
    var again = el('button', 'btn solid', T('Start another'));
    again.type = 'button';
    again.addEventListener('click', function(){ S.state = 'idle'; paintOverlay(); });
    var done = el('button', 'btn quiet', T('Done'));
    done.type = 'button';
    done.addEventListener('click', function(){ S.state = 'idle'; hideOverlay(); paintEngine(); });
    acts.appendChild(again); acts.appendChild(done);
    card.appendChild(acts);
    rep.appendChild(card);
  }

  function showOverlay(){
    var box = buildOverlay();
    box.classList.add('on');
    S.open = true;
    document.body.style.overflow = 'hidden';
    paintOverlay();
    var first = $('fmActions') && $('fmActions').querySelector('button');
    if(first && first.focus) first.focus({ preventScroll: true });
  }
  function hideOverlay(){
    var box = $('sdFocus');
    if(box) box.classList.remove('on');
    S.open = false;
    document.body.style.overflow = '';
  }

  document.addEventListener('visibilitychange', function(){
    if(S.state !== 'running') return;
    if(document.visibilityState === 'visible'){
      noteShown();
      if(leftSec() <= 0){ finish('complete'); return; }
      ensureFocusAlarm();
    }
    else noteHidden();
  });

  /* Android can drop a scheduled alarm (a restart, a cleaner app, a force-stop).
     Every time the app comes back with a session still running, the alarm is
     checked and put back if it is gone. */
  function ensureFocusAlarm(){
    var p = notificationsPlugin();
    if(!p || S.state !== 'running' || !p.getPending) return Promise.resolve(false);
    return Promise.resolve(p.getPending()).then(function(res){
      var list = (res && res.notifications) || [];
      var has = list.some(function(n){ return n && n.id === FOCUS_ALARM; });
      if(!has) return scheduleFocusAlarm();
      return true;
    }).catch(function(){ return false; });
  }
  window.addEventListener('blur', function(){ noteHidden(); });
  window.addEventListener('focus', function(){ if(here()) noteShown(); });
  window.addEventListener('pageshow', function(){
    if(S.state === 'running' && leftSec() <= 0) finish('complete');
  });

  /* ================= the daily reminder ================= */
  var API = window.STUDYDESK_PUSH_API || 'https://studydesk-ai-zeta.vercel.app/api/push';
  var VAPID = 'BLPafmfMchLzG9WiAe2e7HwPb7njXP4UWT5oR-UhEfyL2QNoahANWgACGs2aPRQrbcIU32Nhg_YZq8AAinGT0ZI';

  function b64ToBytes(s){
    var pad = '='.repeat((4 - s.length % 4) % 4);
    var raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for(var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function tzName(){
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'; } catch(e){ return 'Africa/Cairo'; }
  }
  function reminderPrefs(){
    var p = SD.prefs && SD.prefs.get ? SD.prefs.get() : {};
    var r = (p && p.reminder) || {};
    return { enabled: !!r.enabled, time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : '07:00' };
  }
  function setReminderPrefs(next){
    var p = SD.prefs.get() || {};
    p.reminder = { enabled: !!next.enabled, time: next.time };
    SD.prefs.set(p);
  }
  function isStandalone(){
    return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function isIOS(){
    return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function pushSupport(){
    if(!window.isSecureContext) return { ok: false, why: 'insecure' };
    if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, why: 'unsupported' };
    if(isIOS() && !isStandalone()) return { ok: false, why: 'ios-install' };
    if(Notification.permission === 'denied') return { ok: false, why: 'denied' };
    return { ok: true, why: 'ok' };
  }
  async function idToken(){
    try { return (SD.auth && SD.auth.idToken) ? await SD.auth.idToken() : null; } catch(e){ return null; }
  }
  async function post(body){
    var r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var text = await r.text();
    var json = null;
    try { json = JSON.parse(text); } catch(e){ json = { raw: text.slice(0, 200) }; }
    if(!r.ok) throw Object.assign(new Error((json && (json.code || json.error)) || ('HTTP ' + r.status)), { status: r.status, json: json });
    return json;
  }
  async function currentEndpoint(){
    try {
      var reg = await navigator.serviceWorker.getRegistration('./');
      var sub = reg ? await reg.pushManager.getSubscription() : null;
      return sub ? sub.endpoint : '';
    } catch(e){ return ''; }
  }
  async function currentSubscription(){
    try {
      var reg = await navigator.serviceWorker.getRegistration('./');
      var sub = reg ? await reg.pushManager.getSubscription() : null;
      return sub && sub.toJSON ? sub.toJSON() : null;
    } catch(e){ return null; }
  }
  async function swReady(){
    var reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    if(navigator.serviceWorker.ready) await navigator.serviceWorker.ready;
    return reg;
  }
  function planSnapshot(){
    var today = isoOf(new Date());
    var all = (SD.bridge && SD.bridge.sessions) ? SD.bridge.sessions() : ((SD.bridge && SD.bridge.lessons) ? SD.bridge.lessons() : []);
    var lessons = all.filter(function(l){ return l && l.date === today; });
    lessons.sort(function(a, b){ return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0); });
    var tasks = (SD.bridge && SD.bridge.tasks ? SD.bridge.tasks() : []).filter(function(t){ return t && !t.done; });
    return {
      date: today,
      lang: SD.lang(),
      lines: lessons.slice(0, 4).map(function(l){ return (l.start || '') + ' ' + (l.title || l.subject || ''); }),
      lessons: lessons.length,
      mins: lessons.reduce(function(a, l){ return a + (l.mins || 0); }, 0),
      tasks: tasks.length
    };
  }

  var reminder = {
    state: function(){ return reminderPrefs(); },
    support: pushSupport,
    isStandalone: isStandalone,
    isIOS: isIOS,
    async enable(time){
      if(notificationsPlugin()) return await planAlarms.enable(time || reminderPrefs().time);
      var sup = pushSupport();
      if(!sup.ok) throw Object.assign(new Error(sup.why), { code: sup.why });
      var perm = await Notification.requestPermission();
      if(perm !== 'granted') throw Object.assign(new Error('denied'), { code: 'denied' });
      var reg = await swReady();
      var sub = await reg.pushManager.getSubscription();
      if(!sub){
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) });
      }
      var payload = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
      await post({
        action: 'subscribe',
        idToken: await idToken(),
        subscription: payload,
        time: time || reminderPrefs().time,
        tz: tzName(),
        lang: SD.lang(),
        plan: planSnapshot()
      });
      setReminderPrefs({ enabled: true, time: time || reminderPrefs().time });
      return true;
    },
    async disable(){
      if(notificationsPlugin()){
        await planAlarms.disable();
        setReminderPrefs({ enabled: false, time: reminderPrefs().time });
        return true;
      }
      try {
        var reg = await navigator.serviceWorker.getRegistration('./');
        var sub = reg ? await reg.pushManager.getSubscription() : null;
        if(sub){
          await post({ action: 'unsubscribe', idToken: await idToken(), endpoint: sub.endpoint }).catch(function(){});
          await sub.unsubscribe().catch(function(){});
        }
      } finally {
        setReminderPrefs({ enabled: false, time: reminderPrefs().time });
      }
      return true;
    },
    async saveTime(time){
      if(notificationsPlugin() && reminderPrefs().enabled){
        setReminderPrefs({ enabled: true, time: time });
        return await planAlarms.enable(time);
      }
      setReminderPrefs({ enabled: reminderPrefs().enabled, time: time });
      if(!reminderPrefs().enabled) return;
      var sub = await currentSubscription();
      if(sub && sub.endpoint){
        await post({ action: 'subscribe', idToken: await idToken(), subscription: sub, time: time, tz: tzName(), lang: SD.lang(), plan: planSnapshot() }).catch(function(){});
      } else {
        await reminder.enable(time).catch(function(){});
      }
    },
    async test(){
      if(notificationsPlugin()){
        var native = channelsPlugin();
        if(!native || !native.postTest) return { sent: false };
        var ar = SD.lang() === 'ar';
        var res = await native.postTest({
          sound: notificationSound(), kind: 'plan',
          title: ar ? 'تذكير يومي' : 'Daily reminder',
          body: ar ? 'اختبار · خطة النهاردة' : 'Test · your plan for today'
        });
        return { sent: !!(res && res.id) };
      }
      return await post({ action: 'test', idToken: await idToken(), endpoint: await currentEndpoint() });
    },
    async status(){
      if(notificationsPlugin()) return null;
      try { return await post({ action: 'status', idToken: await idToken(), endpoint: await currentEndpoint() }); } catch(e){ return null; }
    },
    async syncPlan(){
      if(!reminderPrefs().enabled) return;
      if(notificationsPlugin()) return planAlarms.reconcile();
      try {
        await post({ action: 'plan', idToken: await idToken(), endpoint: await currentEndpoint(), plan: planSnapshot(), lang: SD.lang() });
      } catch(e){}
    }
  };
  SD.reminder = reminder;

  /* Daily summaries keep their existing Web Push path. Lesson alarms live on
     this Android installation only, with no account or network requirement. */
  var lessonAlarms = (function(){
    var core = window.SDLessons, lastSignature = null, queue = Promise.resolve(), timer;
    var details = { count: 0, exact: null, display: null, error: false };
    function plugin(){
      var c=window.Capacitor;
      return core && c && c.getPlatform && c.getPlatform() === 'android' && c.Plugins && c.Plugins.LocalNotifications;
    }
    function key(){ return 'sd.android.lesson-alarms.v1.' + (SD.auth && SD.auth.uid && SD.auth.uid() || 'guest'); }
    var scopeKey='sd.android.lesson-alarm-scope.v1';
    function trustedWorkspace(){
      if(!SD.auth || !SD.auth.ready) return false;
      var phase=SD.auth.ready();
      if(phase==='ready') return true;
      if(phase==='loading') return false;
      // When Firebase cannot load offline, leave an authenticated workspace's
      // already scheduled alarms alone, rather than switching them to guest.
      var known=localStorage.getItem(scopeKey);
      return !known || known.endsWith('.guest');
    }
    function prefs(){
      if(!core) return {enabled:false};
      try { return core.normalise(JSON.parse(localStorage.getItem(key()) || '{}')); }
      catch(e){ return core.normalise({}); }
    }
    function store(p){ localStorage.setItem(key(), JSON.stringify(core.normalise(p))); }
    function pendingIds(p){
      return p.getPending().then(function(x){ return (x.notifications || []).filter(function(n){return core.ours(n.id);}).map(function(n){return {id:n.id};}); });
    }
    /* The channel is where Android keeps the sound: it is fixed the moment the
       channel is first created, so a build that later changed the sound could
       never take effect on a phone that already had the channel. The native
       side owns the channel now (LessonChannelPlugin): it creates it with the
       chosen sound, replaces one an older build left behind, and hands back the
       id the notification must be posted on. */
    async function ensureChannel(p, sound){
      var native=window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LessonChannels;
      if(native && native.ensureChannel){
        try { var info=await native.ensureChannel({sound:sound}); if(info && info.id) return info.id; } catch(e){}
      }
      var chan=core.SOUNDS.find(function(x){return x.id===sound;}) || core.SOUNDS[0];
      var cfg={id:chan.id, name:L('Lessons: '+chan.en, 'الحصص: '+chan.ar), importance:4, visibility:0, vibration:true};
      if(chan.asset) cfg.sound=chan.asset;
      try { await p.createChannel(cfg); } catch(e){}
      return chan.id;
    }
    async function reconcile(override){
      var p=plugin();
      if(!p || !trustedWorkspace()) return details;
      var preference=override || prefs(), workspace=key();
      var display=(await p.checkPermissions()).display;
      var exact=p.checkExactNotificationSetting ? (await p.checkExactNotificationSetting()).exact_alarm : 'granted';
      /* Exact timing is a precision upgrade, not a requirement: when Android
         refuses exact alarms the plugin schedules an inexact one, which lands a
         few minutes late at worst. Gating on it meant a phone that had never
         granted it scheduled nothing at all. */
      var channelId=preference.enabled && display==='granted' ? await ensureChannel(p,preference.sound) : null;
      var rows=SD.bridge.sessions ? SD.bridge.sessions() : SD.bridge.lessons();
      var plan=channelId ? core.plan(rows,preference,SD.lang(),null,channelId) : [];
      var signature=JSON.stringify([workspace,exact,plan]);
      var old=await pendingIds(p), oldIds=new Set(old.map(function(n){return n.id;}));
      if(workspace !== key()) return details;
      if(signature!==lastSignature || oldIds.size!==plan.length || plan.some(function(n){return !oldIds.has(n.id);} )){
        if(old.length) await p.cancel({notifications:old});
        if(workspace!==key()) return details;
        if(plan.length){
          var accepted=await p.schedule({notifications:plan});
          if(!accepted || !accepted.notifications || accepted.notifications.length!==plan.length) throw new Error('not-scheduled');
        }
        lastSignature=signature;
      }
      localStorage.setItem(scopeKey,workspace);
      details={count:plan.length,exact:exact,display:display,error:false};
      return details;
    }
    function enqueue(fn){
      var run=queue.then(fn);
      queue=run.catch(function(){ details.error=true; });
      return run;
    }
    function refresh(){
      clearTimeout(timer);
      timer=setTimeout(function(){ enqueue(function(){ return reconcile(); }).catch(function(){}); },350);
    }
    async function change(patch){
      return enqueue(async function(){
        var current=prefs(), next=core.normalise(Object.assign({},current,patch)), p=plugin();
        if(!p || !trustedWorkspace()) throw new Error('unsupported');
        if(patch.enabled === true && (await p.checkPermissions()).display!=='granted'){
          if((await p.requestPermissions()).display!=='granted') throw new Error('denied');
        }
        try { await reconcile(next); store(next); }
        catch(e){ lastSignature=null; await reconcile(current).catch(function(){}); throw e; }
        return details;
      });
    }
    document.addEventListener('studydesk-timetable',refresh);
    document.addEventListener('studydesk-workspace',refresh);
    document.addEventListener('studydesk-auth',refresh);
    document.addEventListener('visibilitychange',function(){ if(!document.hidden) refresh(); });
    window.addEventListener('pageshow',refresh);
    var previous = SD.onLangChange;
    SD.onLangChange=function(){ if(typeof previous==='function') previous(); refresh(); };
    if(plugin()) {
      refresh();
      // The direct Android bridge returns a listener handle, while the web
      // package can return a Promise. Neither should block reminder startup.
      try {
        Promise.resolve(plugin().addListener('localNotificationActionPerformed',function(event){
          var extra = (event && event.notification && event.notification.extra) || {};
          if(extra.source === 'focus'){ openFromNotification(); return; }
          if(extra.source === 'lesson'){ SD.bridge.show('calendar'); return; }
          if(extra.source === 'plan'){ SD.bridge.show('overview'); return; }
        })).catch(function(){});
      } catch(e) { /* Opening the calendar is optional; the alarms still work. */ }
    }
    return { supported:function(){return !!plugin();}, prefs:prefs, change:change,
      /* The test button has to fire the very channel a lesson reminder uses,
         otherwise it proves nothing about the sound. */
      test:async function(){
        var native=window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LessonChannels;
        if(!native || !native.postTest) return null;
        var preference=prefs(), ar=SD.lang()==='ar';
        var res=await native.postTest({sound:preference.sound,
          title:ar?'تذكير الحصص':'Lesson reminder',
          body:ar?'اختبار الصوت · الحصة الساعة ٩:٠٠':'Sound check · the 9:00 lesson'});
        return {posted:!!(res && res.id), channelId:res && res.id, sound:res && res.sound, importance:res && res.importance};
      },
      state:function(){return details;},
      openExact:async function(){
        var p=plugin();
        if(p && p.changeExactNotificationSetting) await p.changeExactNotificationSetting();
        lastSignature=null;
        return enqueue(function(){return reconcile();});
      },
      update:function(){return enqueue(function(){return reconcile();});}
    };
  })();
  SD.lessonAlarms = lessonAlarms;

  /* The daily plan reminder on the phone. In a browser it is Web Push, sent by
     the server; a WebView cannot receive that, so in the app the same reminder
     is scheduled on the device instead: one notification per day for the next
     fortnight, each built from the timetable that is on the phone right now and
     refreshed every time the app opens. It therefore arrives with the app
     closed, like the lesson reminders. */
  var planAlarms = (function(){
    var lastSignature = null, queue = Promise.resolve();
    var details = { count: 0, error: false };
    function plugin(){ return notificationsPlugin(); }
    function planBody(dateIso, ar){
      var all = (SD.bridge && SD.bridge.sessions) ? SD.bridge.sessions() : [];
      var lessons = all.filter(function(l){ return l && l.date === dateIso; })
        .sort(function(a, b){ return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0); });
      var bits = [];
      if(lessons.length){
        bits.push(ar ? lessons.length + (lessons.length === 1 ? ' حصة' : ' حصص') + '، أولها ' + (lessons[0].start || '')
          : lessons.length + (lessons.length === 1 ? ' lesson' : ' lessons') + ', first at ' + (lessons[0].start || ''));
      } else {
        bits.push(ar ? 'مفيش حصص' : 'Nothing on your timetable');
      }
      if(dateIso === isoOf(new Date())){
        var tasks = (SD.bridge && SD.bridge.tasks ? SD.bridge.tasks() : []).filter(function(t){ return t && !t.done; });
        if(tasks.length) bits.push(ar ? tasks.length + ' مهام' : tasks.length + (tasks.length === 1 ? ' task' : ' tasks'));
      }
      return bits.join(' · ');
    }
    function build(prefs, channelId){
      var out = [], ar = SD.lang() === 'ar', m = /^(\d{2}):(\d{2})$/.exec(prefs.time || '');
      if(!m) return out;
      for(var i = 0; i < PLAN_DAYS; i++){
        var d = new Date();
        d.setDate(d.getDate() + i);
        d.setHours(+m[1], +m[2], 0, 0);
        if(+d <= Date.now() + 60000) continue;
        out.push({
          id: PLAN_ID_BASE + i,
          title: ar ? 'خطة النهاردة' : 'Your plan for today',
          body: planBody(isoOf(d), ar),
          channelId: channelId,
          schedule: { at: d, allowWhileIdle: true },
          extra: { source: 'plan', date: isoOf(d) }
        });
      }
      return out;
    }
    function ids(){
      var out = [];
      for(var i = 0; i < PLAN_DAYS + 2; i++) out.push({ id: PLAN_ID_BASE + i });
      return out;
    }
    function reconcile(){
      var p = plugin();
      var prefs = reminderPrefs();
      if(!p || !prefs.enabled) return Promise.resolve(details);
      var signature = JSON.stringify([prefs.time, SD.lang(), isoOf(new Date()),
        (SD.bridge && SD.bridge.sessions ? SD.bridge.sessions().length : 0),
        (SD.bridge && SD.bridge.tasks ? SD.bridge.tasks().filter(function(t){ return t && !t.done; }).length : 0)]);
      if(signature === lastSignature) return Promise.resolve(details);
      return ensureChannel('plan').then(function(channelId){
        var plan = build(prefs, channelId);
        return Promise.resolve(p.cancel({ notifications: ids() }))
          .catch(function(){})
          .then(function(){ return plan.length ? p.schedule({ notifications: plan }) : null; })
          .then(function(){
            lastSignature = signature;
            details = { count: plan.length, error: false };
            return details;
          });
      }).catch(function(){ details.error = true; return details; });
    }
    function enqueue(fn){ var run = queue.then(fn); queue = run.catch(function(){}); return run; }
    async function enable(time){
      var p = plugin();
      if(!p) throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
      if((await p.checkPermissions()).display !== 'granted'){
        var res = await p.requestPermissions();
        if(res.display !== 'granted') throw Object.assign(new Error('denied'), { code: 'denied' });
      }
      setReminderPrefs({ enabled: true, time: time || reminderPrefs().time });
      lastSignature = null;
      await enqueue(reconcile);
      return true;
    }
    async function disable(){
      setReminderPrefs({ enabled: false, time: reminderPrefs().time });
      lastSignature = null;
      var p = plugin();
      if(p) await Promise.resolve(p.cancel({ notifications: ids() })).catch(function(){});
      return true;
    }
    document.addEventListener('studydesk-timetable', function(){ lastSignature = null; enqueue(reconcile); });
    document.addEventListener('studydesk-workspace', function(){ lastSignature = null; enqueue(reconcile); });
    document.addEventListener('visibilitychange', function(){ if(!document.hidden) enqueue(reconcile); });
    window.addEventListener('pageshow', function(){ enqueue(reconcile); });
    if(plugin()) enqueue(reconcile);
    return { enable: enable, disable: disable, reconcile: reconcile, state: function(){ return details; } };
  })();
  SD.planAlarms = planAlarms;

  var planTimer = null;
  function queuePlanSync(){
    if(!reminderPrefs().enabled) return;
    clearTimeout(planTimer);
    planTimer = setTimeout(function(){ reminder.syncPlan(); }, 4000);
  }
  document.addEventListener('studydesk-workspace', function(){ queuePlanSync(); paintFocusStats(); });

  if('serviceWorker' in navigator && window.isSecureContext){
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function(){ /* push simply stays off */ });
    navigator.serviceWorker.addEventListener('message', function(e){
      if(e.data && e.data.type === 'sd-push'){
        SD.lastPush = e.data;
        document.dispatchEvent(new Event('studydesk-push'));
      }
    });
  }

  /* ================= install prompt ================= */
  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function(e){
    e.preventDefault();
    installEvent = e;
    document.dispatchEvent(new Event('studydesk-installable'));
  });
  window.addEventListener('appinstalled', function(){ installEvent = null; });
  var install = {
    available: function(){ return !!installEvent; },
    async prompt(){
      if(!installEvent) return false;
      installEvent.prompt();
      var res = await installEvent.userChoice;
      if(res && res.outcome === 'accepted') installEvent = null;
      return res && res.outcome === 'accepted';
    }
  };

  /* ================= settings: notifications ================= */
  SD.settingsExtras = function(api){
    var stack = api.group(L('Notifications', 'الإشعارات'));
    var st = reminderPrefs();
    var lessonsOn=lessonAlarms.prefs().enabled;
    api.row(stack, 'bell', L('Reminders', 'التذكيرات'), st.enabled && lessonsOn ? L('Daily + lessons','اليومي والحصص')
      : lessonsOn ? L('Lessons on','تذكير الحصص شغّال') : st.enabled ? st.time : T('Off'), api.go('remind')).id = 'sdPrefRemind';
    if(install.available() && !isStandalone()){
      api.row(stack, 'download', T('Install StudyDesk'), '', function(){
        api.close();
        install.prompt();
      }, false).id = 'sdPrefInstall';
    }
  };

  SD.settingsRemindPage = function(api){
    var L2 = api.L;
    var st = reminderPrefs();
    var onPhone = !!notificationsPlugin();
    var sup = pushSupport();
    var box = api.box;

    var head = el('div', 'set-group');
    var status = el('p', 'set-note');
    status.textContent = st.enabled
      ? L2('Daily reminder is on', 'التذكير اليومي شغّال') + ' · ' + st.time
      : L2('Daily reminder is off', 'التذكير اليومي مقفول');
    box.appendChild(head);
    box.appendChild(status);

    if(!sup.ok && !onPhone){
      var why = el('p', 'set-error');
      why.style.color = 'var(--muted)';
      why.textContent = sup.why === 'denied'
        ? L2('Notifications are blocked for this site. In Chrome: the lock icon in the address bar → Notifications → Allow, then reload this page.',
             'الإشعارات مقفولة للموقع ده. في كروم: دوس على علامة القفل جنب العنوان → الإشعارات → اسمح، وبعدين اعمل تحديث للصفحة.')
        : (sup.why === 'ios-install'
          ? L2('On iPhone, add StudyDesk to your Home Screen first: Share → Add to Home Screen. Then open it from there and turn the reminder on.',
               'على الآيفون، ضيف ستادي ديسك للشاشة الرئيسية الأول: مشاركة → إضافة إلى الشاشة الرئيسية. وبعدين افتحه من هناك وشغّل التذكير.')
          : (lessonAlarms.supported() ? L2('The daily plan summary uses browser notifications. To use it, open StudyDesk in Chrome. Lesson reminders are separate and work in this app.',
            'ملخص الخطة اليومي بيستخدم إشعارات المتصفح. لو عايزه، افتح ستادي ديسك في كروم. تذكير الحصص منفصل وبيشتغل في التطبيق.')
          : L2('This browser cannot show notifications. Chrome on Android or a computer works.',
               'المتصفح ده مش بيظهر إشعارات. استخدم كروم على أندرويد أو الكمبيوتر.')));
      box.appendChild(why);
    }

    /* The phone's own answers, in words, with the screen that fixes each one a
       tap away. A reminder that cannot arrive should never be a mystery. */
    if(onPhone){
      var healthStack = api.group(L2('Notifications on this phone', 'الإشعارات على الموبايل ده'));
      var nodes = [];
      function statusRow(glyph, label){
        var b = api.row(healthStack, glyph, label, L2('Checking…', 'بيفحص…'), function(){
          if(b.__what) openPhoneSetting(b.__what).then(function(){ setTimeout(refreshHealth, 800); });
        }, 'next');
        nodes.push(b);
        return b;
      }
      var rowNotif = statusRow('bell', L2('Notifications', 'الإشعارات'));
      var rowExact = statusRow('cal', L2('Exact timing', 'التوقيت الدقيق'));
      var rowBattery = statusRow('shield', L2('Battery', 'البطارية'));
      function setRow(b, ok, okText, badText, what){
        var d = b.querySelector('.set-detail');
        if(d) d.textContent = ok ? okText : badText;
        b.__what = ok ? null : what;
        var right = b.querySelector('.set-right');
        if(right) right.style.opacity = ok ? '0.25' : '1';
      }
      function refreshHealth(){
        notificationHealth().then(function(h){
          if(!h){
            /* An older APK has no native side to ask: hide the rows rather
               than show a check that cannot answer. */
            nodes.forEach(function(b){ b.style.display = 'none'; });
            var note = document.getElementById('sdHealthNote');
            if(note) note.style.display = 'none';
            return;
          }
          setRow(rowNotif, h.notifications, L2('Allowed', 'مسموح'), L2('Blocked - tap to allow', 'مقفول - دوس للسماح'), 'notifications');
          setRow(rowExact, h.exactAlarm, L2('Allowed', 'مسموح'), L2('Off - a reminder can be late', 'مقفول - التذكير ممكن يتأخر'), 'exact');
          setRow(rowBattery, h.batteryUnrestricted, L2('Unrestricted', 'مش مقيّدة'), L2('Restricted - Android may stop it', 'مقيّدة - أندرويد ممكن يوقفه'), 'battery');
        });
      }
      refreshHealth();
      var healthNote = el('p','set-note',L2('A reminder can only arrive if these three are green. Tap a red one to fix it.',
        'التذكير مش هيوصل غير لو التلاتة دول مظبوطين. دوس على أي واحد مقفول عشان تصلحه.'));
      healthNote.id = 'sdHealthNote';
      box.appendChild(healthNote);
    }

    var toggleStack = api.group(L2('Daily reminder', 'تذكير يومي'));
    var toggleRow = api.row(toggleStack, 'bell', L2('Remind me every day', 'فكّرني كل يوم'),
      st.enabled ? L2('On', 'شغّال') : L2('Off', 'مقفول'),
      async function(){
        if(reminderPrefs().enabled){
          await reminder.disable();
          api.render('remind', true);
          SD.toast(L2('Reminder is off', 'التذكير مقفول'));
        } else {
          try {
            await reminder.enable(reminderPrefs().time);
            api.render('remind', true);
            SD.toast(L2('Reminder is on', 'التذكير شغّال') + ' · ' + reminderPrefs().time);
          } catch(err){
            var code = (err && err.code) || '';
            SD.toast(code === 'denied'
              ? L2('Notifications are blocked for this site', 'الإشعارات مقفولة للموقع ده')
              : L2('Could not turn the reminder on', 'التذكير مفتحش'), 'err');
            api.render('remind', true);
          }
        }
      });
    toggleRow.setAttribute('aria-pressed', st.enabled ? 'true' : 'false');

    var form = el('div', 'set-form');
    var label = el('label', '', L2('Reminder time', 'وقت التذكير'));
    var input = el('input', 'set-input');
    input.type = 'time';
    input.value = st.time;
    input.id = 'sdRemindTime';
    label.appendChild(input);
    form.appendChild(label);
    var actions = el('div', 'set-actions');
    var save = el('button', 'btn solid', L2('Save', 'احفظ'));
    save.type = 'button';
    save.addEventListener('click', async function(){
      save.disabled = true;
      var t = /^\d{2}:\d{2}$/.test(input.value) ? input.value : st.time;
      try { await reminder.saveTime(t); SD.toast(L2('Saved', 'اتسجل')); }
      catch(e){ SD.toast(L2('Try again', 'جرّب تاني'), 'err'); }
      save.disabled = false;
      api.render('remind', true);
    });
    actions.appendChild(save);
    form.appendChild(actions);
    box.appendChild(form);

    var lessonGroup = api.group(L2('Lesson reminders', 'تذكير الحصص'));
    if(lessonAlarms.supported()){
      var ls = lessonAlarms.prefs();
      async function saveLesson(patch){
        try { await lessonAlarms.change(patch); api.render('remind', false); }
        catch(e){ SD.toast(e.message==='denied' ? L2('Allow StudyDesk notifications in Android settings first.', 'اسمح بإشعارات ستادي ديسك من إعدادات أندرويد الأول.')
          : L2('Could not schedule the lesson reminders. Try again.', 'معرفناش نضبط تذكير الحصص. جرّب تاني.'), 'err'); }
      }
      var sw=api.row(lessonGroup,'bell',L2('Before each lesson','قبل كل حصة'),ls.enabled?L2('On','شغّال'):L2('Off','مقفول'),function(){
        return saveLesson({enabled:!lessonAlarms.prefs().enabled});
      });
      sw.id='sdLessonToggle'; sw.setAttribute('aria-pressed',String(ls.enabled));
      function options(label, values){
        var wrap=el('div','set-form lesson-options'); wrap.appendChild(el('div','set-note',label));
        var row=el('div','set-actions'); row.style.flexWrap='wrap';
        values.forEach(function(v){
          var b=el('button','btn '+(v.on?'solid':'quiet'),v.label); b.type='button';
          b.setAttribute('aria-pressed',String(v.on)); b.addEventListener('click',v.click); row.appendChild(b);
        });
        wrap.appendChild(row); box.appendChild(wrap);
      }
      options(L2('How long before','قبلها بكام دقيقة'),SDLessons.LEADS.map(function(n){
        return {label:n+L2(' min',' دقيقة'),on:n===ls.lead,click:function(){return saveLesson({lead:n});}};
      }));
      var subjects=new Set(ls.muted);
      var today=isoOf(new Date()), cutoff=new Date();cutoff.setDate(cutoff.getDate()+30);
      (SD.bridge.sessions ? SD.bridge.sessions() : SD.bridge.lessons()).forEach(function(row){ if(row && row.date>=today && row.date<=isoOf(cutoff)){
        var name=SDLessons.cleanText(row.subject || row.title); if(name) subjects.add(name);
      }});
      if(subjects.size) options(L2('Mute a subject','اكتم تذكير مادة'),Array.from(subjects).sort().map(function(name){
        return {label:name,on:ls.muted.indexOf(name)>=0,click:function(){
          var muted=lessonAlarms.prefs().muted;
          return saveLesson({muted:muted.includes(name)?muted.filter(function(n){return n!==name;}):muted.concat(name)});
        }};
      }));
      options(L2('Notification sound','صوت الإشعار'),SDLessons.SOUNDS.map(function(sound){
        return {label:L2(sound.en,sound.ar),on:sound.id===ls.sound,click:function(){return saveLesson({sound:sound.id});}};
      }));
      box.appendChild(el('p','set-note',L2('Your phone controls volume and ringtone. Silent mode and Do Not Disturb can silence notifications.',
        'مستوى الصوت ونغمة الرنين من إعدادات الموبايل. الوضع الصامت وعدم الإزعاج ممكن يكتموا الإشعارات.')));
      if(ls.enabled){
        var stateNote=el('p','set-note'); box.appendChild(stateNote);
        var exact=el('button','btn quiet',L2('Allow exact timing in Android','اسمح بالتوقيت الدقيق في أندرويد'));exact.type='button';exact.hidden=true;
        var allow=el('button','btn solid',L2('Allow notifications','اسمح بالإشعارات'));allow.type='button';allow.hidden=true;
        function statusAlarms(state){
          exact.hidden=state.exact!=='denied';
          allow.hidden=state.display==='granted';
          stateNote.textContent=state.display!=='granted'
            ? L2('Android is blocking StudyDesk notifications, so nothing can arrive. Allow them here.', 'أندرويد قافل إشعارات ستادي ديسك، فمفيش حاجة هتوصل. اسمح بها من هنا.')
            : state.exact==='denied' ? L2('Reminders are on. Android may deliver them a few minutes late until you allow exact timing.', 'التذكيرات شغالة. أندرويد ممكن يوصّلها متأخرة كام دقيقة لحد ما تسمح بالتوقيت الدقيق.')
            : L2('Scheduled for the next 30 days: ','مواعيد التذكير في الـ٣٠ يوم الجايين: ')+state.count;
        }
        allow.addEventListener('click',function(){
          askForNotifications(true).then(function(display){
            lessonAlarms.update().then(statusAlarms).catch(function(){});
            SD.toast(display==='granted'
              ? L2('Notifications are on','الإشعارات شغالة')
              : L2('Android has this blocked. Open Settings, Apps, StudyDesk, Notifications and allow it there.','أندرويد قافلها. افتح الإعدادات، التطبيقات، ستادي ديسك، الإشعارات واسمح بها من هناك.'));
          });
        });
        exact.addEventListener('click',function(){lessonAlarms.openExact().then(statusAlarms).catch(function(){});});
        box.appendChild(allow);
        box.appendChild(exact);
        lessonAlarms.update().then(statusAlarms).catch(function(){stateNote.textContent=L2('Could not check scheduled reminders.','معرفناش نراجع مواعيد التذكير.');});
      }
    } else {
      box.appendChild(el('p','set-note',L2('Lesson reminders are scheduled on your device in the Android app. Browser notifications use the system sound.',
        'تذكير الحصص بيتضبط على جهازك في تطبيق أندرويد. إشعارات المتصفح بتستخدم صوت النظام.')));
    }

    var testStack = api.group('');
    if(st.enabled || lessonAlarms.supported()) api.row(testStack, 'info', L2('Send a test notification', 'ابعت إشعار تجربة'), '', async function(){
      if(lessonAlarms.supported()){
        try {
          var sent = await lessonAlarms.test();
          SD.toast(sent && sent.posted
            ? L2('Test notification sent', 'إشعار التجربة اتبعت') + ' · ' + L2('Check your phone now', 'بص على تليفونك دلوقتي')
            : L2('Reminder failed', 'التذكير فشل'), sent && sent.posted ? 'ok' : 'err');
        } catch(e){
          SD.toast(L2('Reminder failed', 'التذكير فشل'), 'err');
        }
        return;
      }
      try {
        var res = await reminder.test();
        SD.toast(res && res.sent
          ? L2('Test notification sent', 'إشعار التجربة اتبعت') + ' · ' + L2('Check your phone now', 'بص على تليفونك دلوقتي')
          : L2('Reminder failed', 'التذكير فشل'), res && res.sent ? 'ok' : 'err');
      } catch(e){
        SD.toast(L2('Reminder failed', 'التذكير فشل'), 'err');
      }
    }, false);

    var last = el('p', 'set-note');
    last.id = 'sdRemindLast';
    if(onPhone){
      last.textContent = L2('The reminder is scheduled on your phone and arrives even when StudyDesk is closed. Lesson reminders and the focus timer work the same way.',
        'التذكير بيتضبط على تليفونك وبيوصل حتى لو ستادي ديسك مقفول. تذكير الحصص ومؤقت التركيز بيشتغلوا بنفس الطريقة.');
    } else if(SD.lastPush){
      last.textContent = L2('Last notification received', 'آخر إشعار وصل') + ': ' + new Date(SD.lastPush.at).toLocaleTimeString(SD.lang() === 'ar' ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    } else {
      last.textContent = L2('The reminder arrives as a phone notification, even when StudyDesk is closed.',
        'التذكير بيوصلك كإشعار على الموبايل، حتى لو ستادي ديسك مقفول.');
    }
    box.appendChild(last);

    reminder.status().then(function(res){
      if(!res || !res.subscriptions) return;
      var node = $('sdRemindLast');
      if(!node) return;
      var bits = [];
      if(res.subscriptions) bits.push(L2('Devices', 'الأجهزة') + ': ' + res.subscriptions);
      if(res.lastSentDate) bits.push(L2('Last sent', 'آخر إرسال') + ': ' + shortDate(res.lastSentDate) + (res.lastSentTime ? ' ' + res.lastSentTime : ''));
      if(res.error) bits.push(res.error);
      node.textContent = bits.join(' · ') || node.textContent;
    });
  };

  /* ================= focus page wiring ================= */
  function wireFocusPage(){
    var btn = $('focusModeBtn');
    if(btn) btn.addEventListener('click', function(){
      if(S.state === 'idle') S.state = 'idle';
      showOverlay();
    });
    var sel = $('focusLen');
    if(sel){
      sel.addEventListener('change', function(){
        var m = parseInt(sel.value, 10) || 25;
        if(S.state === 'idle'){ S.planned = m * 60; S.left = m * 60; paintEngine(); }
      });
    }
  }

  /* ================= boot ================= */
  function boot(){
    buildOverlay();
    wireFocusPage();
    restore();
    /* A reminder that is switched on but has no permission can never arrive.
       Android 13+ starts a fresh install with notifications off, so ask once
       here rather than waiting for him to find the switch again. */
    if(NATIVE && (lessonAlarms.prefs().enabled || reminderPrefs().enabled)) askForNotifications();
    paintFocusStats();
    queuePlanSync();
    var prevShow = SD.onShow;
    SD.onShow = function(id){
      if(typeof prevShow === 'function') prevShow(id);
      if(id === 'focus' || id === 'progress' || id === 'overview') paintFocusStats();
    };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){
      if(typeof prevLang === 'function') prevLang();
      paintFocusStats();
      if(S.open) paintOverlay();
    };
  }
  /* ---------- emulator proof hooks ----------
     Used by the CI proof that starts a session, closes the app and checks the
     alarm. Native only, and each action is one a tap can do anyway: start a
     session, or add a lesson to the timetable. */
  if(NATIVE){
    /* One place to record a proof result: every action below reports through
       it, and the native side reads it back out of the page. */
    function sdProofDone(v){ window.__sdProofResult = String(v); return v; }
    window.SDProof = {
      run: function(mode, minutes){
        /* The native side only ever calls run(), so the actions that do not
           start a session are routed here. */
        if(mode === 'settings') return window.SDProof.settings();
        if(mode === 'guest') return window.SDProof.guest();
        minutes = Math.max(1, Math.min(240, parseInt(minutes, 10) || 1));
        if(mode === 'lesson'){
          var d = new Date(Date.now() + minutes * 60000);
          var at = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
          var added = (SD.bridge && SD.bridge.addLessons) ? SD.bridge.addLessons([{
            date: isoOf(d), start: at, mins: 60, subject: 'Proof lesson', title: 'Proof lesson'
          }]) : 0;
          /* The workspace has to be settled before alarms can be planned; on a
             cold start the account is still loading, so give it a moment. */
          var tries = 0;
          function arm(){
            var ready = (SD.lessonAlarms && SD.lessonAlarms.change)
              ? SD.lessonAlarms.change({ enabled: true, lead: 10 }) : Promise.resolve(null);
            return Promise.resolve(ready).catch(function(err){
              if(tries++ < 20) return new Promise(function(r){ setTimeout(r, 3000); }).then(arm);
              throw err;
            });
          }
          return arm().then(function(){ return sdProofDone('lesson-added:' + added + ':at:' + at); });
        }
        start(minutes, 'Proof subject');
        return Promise.resolve(sdProofDone('focus-started:' + minutes));
      },
      focus: function(){ openFromNotification(); return sdProofDone('focus-open'); },
      /* Opens Settings -> Reminders and reports what the rows say, so the
         emulator can prove the panel tells the truth about the phone. */
      settings: function(){
        var open = document.getElementById('profileBtn');
        if(!open) return sdProofDone('error:no-settings-button');
        open.click();
        return new Promise(function(res){
          setTimeout(function(){
            var rows = Array.prototype.slice.call(document.querySelectorAll('.set-row'));
            var remind = rows.filter(function(r){
              var l = r.querySelector('.set-label');
              return l && /remind/i.test(l.textContent);
            })[0];
            if(!remind) return res(sdProofDone('error:no-reminders-row'));
            remind.click();
            setTimeout(function(){
              var out = { labels: [], details: [] };
              Array.prototype.forEach.call(document.querySelectorAll('.set-label'), function(x){ out.labels.push(x.textContent.trim()); });
              Array.prototype.forEach.call(document.querySelectorAll('.set-detail'), function(x){ out.details.push(x.textContent.trim()); });
              res(sdProofDone('settings:' + JSON.stringify(out)));
            }, 3000);
          }, 1500);
        });
      },
      /* A device that has already dismissed the first-launch sign-in card, so
         the notification tap is checked the way a real phone sees it. */
      guest: function(){
        try { localStorage.setItem('studydesk.login.seen.v1', '1'); } catch(e){}
        var btns = Array.prototype.slice.call(document.querySelectorAll('button'));
        var g = btns.filter(function(b){ return /without an account|\u0645\u0646 \u063a\u064a\u0631 \u062d\u0633\u0627\u0628/i.test(b.textContent); })[0];
        if(g) g.click();
        return sdProofDone('guest-ok');
      },
      state: function(){
        var all = readAll();
        window.__sdProofResult = JSON.stringify({
          focus: { state: S.state, left: Math.round(leftSec()), planned: Math.round(S.planned), subject: S.subject, awayEnded: !!S.awayEnded },
          todayMinutes: minsOn(isoOf(new Date())),
          sessions: all.length,
          last: all.length ? all[all.length - 1] : null
        });
        return window.__sdProofResult;
      }
    };
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
/* ===== 17-block.js ===== */
/* APP-INDEPENDENT: dock the floating StudyDesk AI pill while the page scrolls
   down, so it stops sitting over the control at the bottom right, and bring it
   back as soon as the page scrolls up or stops moving. */
(function(){
  var fab = document.getElementById('aiFab');
  if(!fab) return;
  var last = window.scrollY || 0, queued = false, idle = null;
  function apply(){
    queued = false;
    var y = window.scrollY || 0;
    if(Math.abs(y - last) < 6) return;
    fab.classList.toggle('fab-dock', y > last && y > 60);
    last = y;
    clearTimeout(idle);
    idle = setTimeout(function(){ fab.classList.remove('fab-dock'); }, 700);
  }
  window.addEventListener('scroll', function(){
    if(!queued){ queued = true; requestAnimationFrame(apply); }
  }, { passive: true });
})();
/* ===== 18-sdIntelJs.js ===== */
/* ---- features-intelligence.js ---- */
/* ================= Student intelligence (stage 1) =================
   Rules and arithmetic over what the app already stores. No AI, no network
   call, no key: every number below can be recomputed from the saved data, and
   every level says what moved it.

   THE LEVEL RULE (kept in one place so it can be explained out loud):
   For each subject, over the last 21 days, four signals are measured. A
   signal only counts when it has data behind it.
     1. Sessions   - of the timetable and private lessons already due, how
                     many were ticked. Counts once at least 3 were due.  weight 3
     2. Focus      - minutes focused on that subject against the minutes the
                     plan asked for it (never less than 60).          weight 2
     3. Exams      - the newest recorded score, as a percentage.      weight 3
     4. Lessons    - lessons ticked in the curriculum, when the subject has
                     at least 3 of them.                             weight 1
   Strength = the weighted average of the signals that exist, 0-100.
   Level    = 5 at 85+, 4 at 70+, 3 at 55+, 2 at 40+, 1 below 40.
   Weak     = strength under 55 (level 1 or 2) AND the evidence is thick
              enough to trust: 4+ sessions due, or a recorded exam, or 60+
              focus minutes. A subject with two days of data is "collecting",
              never accused. A curriculum-only subject is never called weak.

   MOVEMENT: the same rule is run again for the 21 days that ended a week
   ago. The difference between the two strengths is the change, and the
   signal that moved most is what the page names.
*/
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  /* the nav label and the two new exam fields are painted by the shared i18n
     pass, so they need their Arabic here */
  if(SD.i18n && SD.i18n.dict){
    var D = SD.i18n.dict;
    D['Intelligence'] = 'ذكاء الطالب';
    D['Score (optional)'] = 'الدرجة (اختياري)';
    D['Out of'] = 'من';
    D['out of'] = 'من';
    D['Collecting'] = 'بيتجمع';
    D['Exam'] = 'امتحان';
    D['Score'] = 'الدرجة';
    D['Save score'] = 'سجّل الدرجة';
    D['Not now'] = 'مش دلوقتي';
    D['How did the exam go?'] = 'الامتحان جاب كام؟';
    D['Your grades set the levels, so a score changes the picture right away.'] = 'درجاتك هي اللي بتحدد المستويات، فالدرجة بتغيّر الصورة على طول.';
    D['Log one session and this subject gets a level.'] = 'سجّل حصة واحدة والمادة دي هتاخد مستوى.';
  }

  var WIN = 21, MOVE = 7, MIN_DUE = 3, WEAK_AT = 55, WEAK_DUE = 4, WEAK_FOCUS = 60;
  var W = { sessions:3, focus:2, exams:3, quiz:3, lessons:1 };

  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function isoOf(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayIso(){ return isoOf(new Date()); }
  function dayNum(iso){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null; }
  function shiftIso(iso, n){ var t = dayNum(iso); return t === null ? iso : new Date((t + n) * 86400000).toISOString().slice(0, 10); }
  function keyOf(s){ return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function nameOf(s){ return String(s || '').replace(/\s+/g, ' ').trim(); }
  function clamp(v){ return Math.max(0, Math.min(100, v)); }
  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function T(s){ return SD.T ? SD.T(s) : s; }

  /* ---------- what the app already keeps ---------- */
  function sessionsAll(){ try { return (SD.bridge && SD.bridge.sessions) ? (SD.bridge.sessions() || []) : []; } catch(e){ return []; } }
  function focusAll(){ try { return (SD.focus && SD.focus.read) ? (SD.focus.read() || []) : []; } catch(e){ return []; } }
  function examsAll(){ try { return (SD.exams && SD.exams.list) ? (SD.exams.list() || []) : []; } catch(e){ return []; } }
  function currAll(){ try { return (SD.curriculum && SD.curriculum.list) ? (SD.curriculum.list() || []) : []; } catch(e){ return []; } }
  function tasksAll(){ try { return (SD.bridge && SD.bridge.tasks) ? (SD.bridge.tasks() || []) : []; } catch(e){ return []; } }

  /* a score is a number, and "out of" defaults to 100 when it is missing */
  function scoreOf(e){
    if(!e) return null;
    var sc = Number(e.score), out = Number(e.outOf);
    if(e.score === '' || e.score === null || e.score === undefined || !isFinite(sc) || sc < 0) return null;
    if(!isFinite(out) || out <= 0) out = 100;
    return { score:sc, out:out, pct:clamp(sc / out * 100) };
  }

  function blank(name){
    return { key:keyOf(name), name:nameOf(name), due:0, done:0, plannedMin:0, doneMin:0,
      focusMin:0, focusSessions:0, upcoming:0, exam:null, examsUnscored:0, quiz:null,
      lessons:{ total:0, done:0 }, tasks:{ total:0, done:0, late:0 } };
  }

  /* one pass over the stores for the window [from, end]; "today" decides what
     is already due, so a session later today is never counted as missed */
  function collect(from, end){
    var today = todayIso(), horizon = shiftIso(today, 14);
    var map = {}, order = [];
    function get(name){
      var k = keyOf(name);
      if(!k) return null;
      if(!map[k]){ map[k] = blank(name); order.push(map[k]); }
      return map[k];
    }
    var totals = { focusMin:0, unattributed:0, sessions:0 };

    sessionsAll().forEach(function(l){
      if(!l || !l.date) return;
      var s = get(l.subject);
      if(!s) return;
      if(l.date >= today){
        if(l.date <= horizon) s.upcoming++;
        return;
      }
      if(l.date < from || l.date > end) return;
      s.due++;
      s.plannedMin += Number(l.mins) || 0;
      if(l.done){ s.done++; s.doneMin += Number(l.mins) || 0; }
    });

    focusAll().forEach(function(r){
      if(!r || !r.date) return;
      if(r.date < from || r.date > end) return;
      var sec = Number(r.focused) || 0;
      totals.focusMin += sec / 60;
      var s = get(r.subject);
      if(!s){ totals.unattributed += sec / 60; return; }
      s.focusMin += sec / 60;
      s.focusSessions++;
    });

    /* a score outlives the window: the newest recorded exam is the one that
       counts, however old it is */
    examsAll().forEach(function(e){
      if(!e || !e.date) return;
      var s = get(e.subject);
      if(!s) return;
      var sc = scoreOf(e);
      if(!sc){ if(e.date <= today) s.examsUnscored++; return; }
      if(e.date > today) return;
      if(!s.exam || e.date > s.exam.date) s.exam = { date:e.date, pct:sc.pct, score:sc.score, out:sc.out };
    });

    /* the newest diagnostic quiz for a subject counts too, however old it is */
    try {
      (SD.quiz && SD.quiz.all ? SD.quiz.all() : []).forEach(function(q){
        var s = get(q.subject);
        if(!s || !q.date) return;
        if(!s.quiz || q.date >= s.quiz.date) s.quiz = { date:q.date, pct:Number(q.pct) || 0, correct:q.correct, total:q.total, chapters:q.chapters || null };
      });
    } catch(e){}

    currAll().forEach(function(c){
      if(!c || !c.name) return;
      var s = get(c.name), n = 0, d = 0;
      (c.units || []).forEach(function(u){
        (u.lessons || []).forEach(function(x){ n++; if(x && x.done) d++; });
      });
      s.lessons.total += n;
      s.lessons.done += d;
    });

    tasksAll().forEach(function(t){
      if(!t || !t.title) return;
      var s = get(t.subject);
      if(!s) return;
      s.tasks.total++;
      if(t.done) s.tasks.done++;
      else if(t.due && t.due < today) s.tasks.late++;
    });

    order.forEach(function(s){
      s.comps = components(s);
      s.strength = strength(s.comps);
      s.level = levelOf(s.strength);
      /* a level needs one substantial signal; accusing a subject of being
         weak needs a little more (see trust) */
      s.rated = s.strength !== null && (s.due >= MIN_DUE || !!s.exam || !!s.quiz || s.focusMin >= WEAK_FOCUS);
      s.weak = s.strength !== null && s.strength < WEAK_AT && s.rated && activity(s.comps);
    });

    return { subjects:order, totals:totals };
  }

  function components(s){
    var out = [];
    if(s.due >= MIN_DUE) out.push({ k:'sessions', w:W.sessions, v:clamp(s.done / s.due * 100) });
    if(s.focusMin > 0) out.push({ k:'focus', w:W.focus, v:clamp(s.focusMin / Math.max(s.plannedMin, WEAK_FOCUS) * 100) });
    if(s.exam) out.push({ k:'exams', w:W.exams, v:clamp(s.exam.pct) });
    if(s.quiz) out.push({ k:'quiz', w:W.quiz, v:clamp(s.quiz.pct) });
    if(s.lessons.total >= 3) out.push({ k:'lessons', w:W.lessons, v:clamp(s.lessons.done / s.lessons.total * 100) });
    return out;
  }
  function strength(comps){
    var tw = 0, ts = 0;
    comps.forEach(function(c){ tw += c.w; ts += c.w * c.v; });
    return tw ? Math.round(ts / tw) : null;
  }
  function levelOf(v){ return v === null ? 0 : (v >= 85 ? 5 : (v >= 70 ? 4 : (v >= 55 ? 3 : (v >= 40 ? 2 : 1)))); }
  function levelName(lv){
    if(lv === 5) return L('Excellent', 'ممتاز');
    if(lv === 4) return L('Strong', 'قوي');
    if(lv === 3) return L('Steady', 'ثابت');
    if(lv === 2) return L('Building', 'بيتبني');
    if(lv === 1) return L('Needs work', 'محتاج شغل');
    return L('No level yet', 'لسه مفيش مستوى');
  }
  function trust(s, comps){
    if(!comps.length) return false;
    return s.due >= WEAK_DUE || !!s.exam || !!s.quiz || s.focusMin >= WEAK_FOCUS;
  }
  function activity(comps){
    return comps.some(function(c){ return c.k !== 'lessons'; });
  }

  function analyse(){
    var today = todayIso();
    var now = collect(shiftIso(today, -(WIN - 1)), today);
    var then = collect(shiftIso(today, -(WIN - 1) - MOVE), shiftIso(today, -MOVE));
    var prev = {};
    then.subjects.forEach(function(s){ prev[s.key] = s; });

    now.subjects.forEach(function(s){
      var p = prev[s.key];
      s.prev = (p && p.strength !== null) ? p.strength : null;
      s.delta = (s.prev === null || s.strength === null) ? null : s.strength - s.prev;
      s.movers = movers(s, p);
    });
    now.subjects.sort(function(a, b){
      if(a.rated !== b.rated) return a.rated ? -1 : 1;
      if(!a.rated) return a.name < b.name ? -1 : 1;
      if(a.weak !== b.weak) return a.weak ? -1 : 1;
      return a.strength - b.strength;
    });
    now.prevOf = prev;
    now.today = today;
    return now;
  }

  /* what actually changed between the two windows, biggest weighted move first */
  function movers(now, then){
    if(!then || now.strength === null || then.strength === null) return [];
    var out = [];
    function push(k, txt, impact){
      if(!txt) return;
      out.push({ k:k, text:txt, impact:Math.abs(impact) });
    }
    if(now.due || then.due){
      push('sessions', L(now.done + ' of ' + now.due + ' sessions done, was ' + then.done + ' of ' + then.due,
                         now.done + ' من ' + now.due + ' حصة اتخلصت، قبل كده ' + then.done + ' من ' + then.due),
           (now.due ? now.done / now.due : 0) - (then.due ? then.done / then.due : 0));
    }
    var nf = Math.round(now.focusMin), tf = Math.round(then.focusMin);
    if(nf || tf){
      push('focus', L('Focus ' + nf + ' of ' + Math.round(now.plannedMin) + ' planned min, was ' + tf + ' of ' + Math.round(then.plannedMin),
                      'التركيز ' + nf + ' من ' + Math.round(now.plannedMin) + ' دقيقة مخططة، كان ' + tf + ' من ' + Math.round(then.plannedMin)),
           (nf - tf) / 120);
    }
    if(now.exam && then.exam){
      push('exams', L('Exam ' + Math.round(now.exam.pct) + '%, was ' + Math.round(then.exam.pct) + '%',
                      'الامتحان ' + Math.round(now.exam.pct) + '٪، كان ' + Math.round(then.exam.pct) + '٪'),
           (now.exam.pct - then.exam.pct) / 40);
    } else if(now.exam && !then.exam){
      push('exams', L('First score recorded: ' + Math.round(now.exam.pct) + '%', 'أول درجة اتسجلت: ' + Math.round(now.exam.pct) + '٪'), 1);
    }
    if(now.lessons.total && then.lessons.total){
      push('lessons', L('Lessons ' + now.lessons.done + ' of ' + now.lessons.total + ', was ' + then.lessons.done + ' of ' + then.lessons.total,
                        'الدروس ' + now.lessons.done + ' من ' + now.lessons.total + '، كانت ' + then.lessons.done + ' من ' + then.lessons.total),
           (now.lessons.done / now.lessons.total) - (then.lessons.done / then.lessons.total));
    }
    out.sort(function(a, b){ return b.impact - a.impact; });
    return out.slice(0, 2);
  }

  /* ---------- words the page uses ---------- */
  function el(tag, cls, text){ return SD.el(tag, cls, text); }
  function shortDate(iso){ var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return p ? (p[3] + '/' + p[2]) : (iso || ''); }
  function mins(v){ return Math.round(v); }
  function durText(min){
    var m = Math.round(min);
    if(m < 60) return L(m + ' min', m + ' دقيقة');
    return L(Math.floor(m / 60) + 'h ' + (m % 60) + 'm', Math.floor(m / 60) + ' ساعة ' + (m % 60) + ' دقيقة');
  }

  function evidence(s){
    var lines = [];
    s.comps.forEach(function(c){
      var txt = null;
      if(c.k === 'sessions'){
        var missed = s.due - s.done;
        txt = missed > 0
          ? L(missed + ' of ' + s.due + ' sessions missed, ' + Math.round(c.v) + '% done',
              'فوّت ' + missed + ' من ' + s.due + ' حصة، خلّص ' + Math.round(c.v) + '٪')
          : L(s.done + ' of ' + s.due + ' sessions done', s.done + ' من ' + s.due + ' حصة اتخلصت');
      } else if(c.k === 'focus'){
        txt = L(mins(s.focusMin) + ' min focused against ' + mins(s.plannedMin) + ' min planned',
                mins(s.focusMin) + ' دقيقة تركيز من ' + mins(s.plannedMin) + ' دقيقة مخططة');
      } else if(c.k === 'exams'){
        txt = L('Last exam ' + Math.round(s.exam.pct) + '% (' + s.exam.score + ' of ' + s.exam.out + ') on ' + shortDate(s.exam.date),
                'آخر امتحان ' + Math.round(s.exam.pct) + '٪ (' + s.exam.score + ' من ' + s.exam.out + ') يوم ' + shortDate(s.exam.date));
      } else if(c.k === 'quiz'){
        txt = L('Level test ' + Math.round(s.quiz.pct) + '% (' + s.quiz.correct + ' of ' + s.quiz.total + ') on ' + shortDate(s.quiz.date),
                'اختبار المستوى ' + Math.round(s.quiz.pct) + '٪ (' + s.quiz.correct + ' من ' + s.quiz.total + ') يوم ' + shortDate(s.quiz.date));
      } else if(c.k === 'lessons'){
        txt = L(s.lessons.done + ' of ' + s.lessons.total + ' lessons ticked', s.lessons.done + ' من ' + s.lessons.total + ' درس اتخلص');
      }
      if(txt) lines.push({ v:c.v, text:txt });
    });
    var bad = lines.filter(function(l){ return l.v < 70; });
    if(!bad.length && lines.length){
      bad = [lines.slice().sort(function(a, b){ return a.v - b.v; })[0]];
    }
    var out = bad.map(function(l){ return l.text; });
    if(s.tasks.late > 0){
      out.push(L(s.tasks.late + ' task' + (s.tasks.late === 1 ? '' : 's') + ' past the date',
                 s.tasks.late + ' مهمة عدّت ميعادها'));
    }
    return out;
  }

  /* one concrete next step, taken from the weakest signal, never a lesson */
  function actionFor(s){
    var worst = null;
    s.comps.forEach(function(c){ if(c.k !== 'lessons' && (!worst || c.v < worst.v)) worst = c; });
    if(!worst && s.comps.length) worst = s.comps[0];
    if(!worst) return { text:T('Log one session and this subject gets a level.'), hint:'' };

    var nextExam = nextExamFor(s.name);
    if(worst.k === 'sessions'){
      var missed = s.due - s.done;
      var len = 25;
      return {
        text:L('Do ' + missed + ' session' + (missed === 1 ? '' : 's') + ' of ' + s.name + ' you skipped. Start with ' + len + ' focused minutes.',
               'اعمل ' + missed + ' حصة ' + s.name + ' اللي فوّتها. ابدأ ' + len + ' دقيقة تركيز.'),
        hint:s.upcoming ? L(s.upcoming + ' more on your timetable in the next two weeks', s.upcoming + ' حصة كمان في الجدول خلال أسبوعين') : ''
      };
    }
    if(worst.k === 'focus'){
      var gap = Math.max(0, Math.max(s.plannedMin, WEAK_FOCUS) - s.focusMin);
      var need = Math.min(100, Math.max(25, Math.round(gap / 25) * 25));
      return {
        text:L('Focus ' + durText(need) + ' on ' + s.name + ' this week to close the gap.',
               'ركّز ' + durText(need) + ' في ' + s.name + ' الأسبوع ده عشان تقفل الفرق.'),
        hint:L('You planned ' + mins(s.plannedMin) + ' min for it and focused ' + mins(s.focusMin) + ' min.',
               'خطتك كانت ' + mins(s.plannedMin) + ' دقيقة وأنت ركّزت ' + mins(s.focusMin) + ' دقيقة.')
      };
    }
    if(worst.k === 'exams'){
      return {
        text:nextExam
          ? L('Two 25-min reviews of ' + s.name + ' before the exam in ' + nextExam.days + ' days.', 'مراجعتين ٢٥ دقيقة لـ' + s.name + ' قبل الامتحان بعد ' + nextExam.days + ' يوم.')
          : L('Two 25-min reviews of ' + s.name + ' this week, then redo what you got wrong.', 'مراجعتين ٢٥ دقيقة لـ' + s.name + ' الأسبوع ده، وصلّح اللي غلطت فيه.'),
        hint:L('Your last score was ' + Math.round(s.exam.pct) + '%.', 'آخر درجة كانت ' + Math.round(s.exam.pct) + '٪.')
      };
    }
    if(worst.k === 'quiz'){
      var missed = Math.max(0, (s.quiz.total || 0) - (s.quiz.correct || 0));
      /* name the chapter that cost the most, when the test was a chapter test */
      var weak = null;
      (s.quiz.chapters || []).forEach(function(c){
        if(!c || !c.total || c.correct >= c.total) return;
        if(!weak || (c.correct / c.total) < (weak.correct / weak.total)) weak = c;
      });
      if(weak){
        return {
          text:L('Review ' + weak.name + ' in ' + s.name + ' (' + weak.correct + ' of ' + weak.total + ' right), then test that chapter again.',
                 'راجع ' + weak.name + ' في ' + s.name + ' (' + weak.correct + ' من ' + weak.total + ' صح)، وبعدها اختبر الفصل ده تاني.'),
          hint:L('Last level test ' + Math.round(s.quiz.pct) + '%.', 'آخر اختبار مستوى ' + Math.round(s.quiz.pct) + '٪.')
        };
      }
      return {
        text:L('Review the ' + missed + ' quiz question' + (missed === 1 ? '' : 's') + ' you missed in ' + s.name + ', then test again.',
               'راجع ' + missed + ' سؤال غلطت فيهم في ' + s.name + '، وبعدها اختبر تاني.'),
        hint:L('Last level test ' + Math.round(s.quiz.pct) + '%.', 'آخر اختبار مستوى ' + Math.round(s.quiz.pct) + '٪.')
      };
    }
    return {
      text:L('Tick off the next lesson in ' + s.name + ' so the subject moves again.', 'علّم الدرس اللي بعده في ' + s.name + ' عشان المادة تتحرك.'),
      hint:''
    };
  }

  function nextExamFor(name){
    var today = todayIso(), best = null, k = keyOf(name);
    examsAll().forEach(function(e){
      if(!e || !e.date || keyOf(e.subject) !== k) return;
      if(e.date < today) return;
      var d = dayNum(e.date) - dayNum(today);
      if(!best || d < best.days) best = { days:d, date:e.date };
    });
    return best;
  }

  function deltaChip(s){
    if(s.delta === null) return el('span', 'flat', s.strength === null ? '' : '—');
    if(s.delta >= 3) return el('span', 'up', '▲ +' + s.delta);
    if(s.delta <= -3) return el('span', 'down', '▼ ' + Math.abs(s.delta));
    return el('span', 'flat', '· 0');
  }

  function collectHint(s){
    if(s.due > 0 && s.due < MIN_DUE) return L(s.due + '/' + MIN_DUE + ' sessions', s.due + '/' + MIN_DUE + ' حصص');
    if(s.focusMin > 0 && s.focusMin < WEAK_FOCUS) return L(Math.round(s.focusMin) + '/' + WEAK_FOCUS + ' min', Math.round(s.focusMin) + '/' + WEAK_FOCUS + ' دقيقة');
    return L('no data yet', 'لسه مفيش بيانات');
  }

  function levelCard(s){
    var rated = !!s.rated;
    var c = el('div', 'lv-card' + (s.weak ? ' weak' : ''));
    var top = el('div', 'top');
    top.appendChild(el('span', 'nm', s.name));
    top.appendChild(el('span', 'lv-badge' + (rated ? ' l' + s.level : ''), rated ? String(s.level) : '·'));
    c.appendChild(top);
    var bar = el('span', 'lv-bar');
    var fill = el('i');
    fill.style.width = (rated ? Math.max(4, s.strength) : 0) + '%';
    bar.appendChild(fill);
    c.appendChild(bar);
    var meta = el('div', 'meta');
    meta.appendChild(el('span', '', rated ? levelName(s.level) : T('Collecting')));
    meta.appendChild(rated ? deltaChip(s) : el('span', 'flat', collectHint(s)));
    c.appendChild(meta);
    return c;
  }

  function startFocus(subject, minutes){
    var f = SD.focus;
    if(!f || !f.start){ go('focus'); return; }
    var st = f.state ? f.state() : 'idle';
    if(st === 'running' || st === 'paused'){
      SD.toast(L('A session is already running.', 'فيه حصة شغالة بالفعل.'));
      go('focus');
      return;
    }
    f.start(minutes || 25, subject);
    if(SD.paintFocusPage) SD.paintFocusPage();
    if(f.open) f.open();
  }

  function go(page){
    if(SD.bridge && SD.bridge.show){ SD.bridge.show(page); if(history.pushState) history.pushState(null, '', '#' + page); }
    else location.hash = '#' + page;
  }

  /* ---------- the post-exam score prompt ----------
     After an exam date is gone and no score is saved, the page asks for the
     grade once, quietly, and keeps asking on later days until it is entered.
     A missing score never blocks anything else on the page. */
  var DKEY = 'studydesk.intel.dismiss.v1';
  function dismissed(){ try { return JSON.parse(localStorage.getItem(DKEY) || '{}') || {}; } catch(e){ return {}; } }
  function dismiss(id){ var d = dismissed(); d[id] = todayIso(); try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch(e){} }
  function examId(e){ return e.id || (e.date + '|' + keyOf(e.subject)); }
  function isDismissed(e){ var d = dismissed(); return d[examId(e)] === todayIso(); }

  function pendingScores(){
    var today = todayIso(), out = [];
    examsAll().forEach(function(e){
      if(!e || !e.date || !e.subject) return;
      if(e.date >= today) return;
      if(scoreOf(e)) return;
      if(isDismissed(e)) return;
      out.push(e);
    });
    out.sort(function(a, b){ return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
    return out.slice(0, 3);
  }

  function saveScore(exam, score, outOf){
    var list = examsAll(), found = null;
    list.forEach(function(x){ if(x && examId(x) === examId(exam)) found = x; });
    if(!found) return false;
    found.score = score;
    found.outOf = outOf;
    SD.write('studydesk.exams.v1', list);
    if(SD.exams && SD.exams.render) SD.exams.render();
    return true;
  }

  function scorePanel(rows){
    var p = el('div', 'panel gold');
    p.style.marginBottom = '22px';
    var head = el('div', 'panel-head');
    var box = el('div');
    box.appendChild(el('h2', '', T('How did the exam go?')));
    box.appendChild(el('div', 'sub', T('Your grades set the levels, so a score changes the picture right away.')));
    head.appendChild(box);
    p.appendChild(head);
    rows.forEach(function(e){
      var row = el('div', 'wk');
      row.style.padding = '14px 0';
      var body = el('div', 'body');
      var hd = el('div', 'hd');
      hd.appendChild(el('h3', '', e.subject || T('Exam')));
      hd.appendChild(el('span', 'tag', L('Score missing', 'الدرجة ناقصة')));
      body.appendChild(hd);
      body.appendChild(el('div', 'int-sub', (e.title ? e.title + ' · ' : '') + shortDate(e.date)));
      var line = el('div', 'score-in');
      var inp = el('input', 'field');
      inp.type = 'number'; inp.min = '0'; inp.step = 'any'; inp.setAttribute('inputmode', 'decimal');
      inp.setAttribute('aria-label', T('Score'));
      inp.placeholder = T('Score');
      var of = el('span', 'of', T('out of'));
      var inp2 = el('input', 'field');
      inp2.type = 'number'; inp2.min = '1'; inp2.step = 'any'; inp2.setAttribute('inputmode', 'numeric');
      inp2.value = '100';
      inp2.setAttribute('aria-label', T('Out of'));
      var save = el('button', 'btn solid sm', T('Save score'));
      save.type = 'button';
      var later = el('button', 'btn quiet sm', T('Not now'));
      later.type = 'button';
      later.addEventListener('click', function(){ dismiss(examId(e)); renderAll(); });
      save.addEventListener('click', function(){
        var sc = Number(inp.value);
        if(inp.value === '' || !isFinite(sc) || sc < 0){ inp.focus(); return; }
        var out = Number(inp2.value);
        if(!isFinite(out) || out <= 0) out = 100;
        if(sc > out){ SD.toast(L('The score cannot be above the total.', 'الدرجة مش أكبر من النهاية العظمى.')); inp.focus(); return; }
        if(saveScore(e, sc, out)){
          SD.toast(L('Score saved. The level moved.', 'الدرجة اتسجلت. المستوى اتحرك.'));
          renderAll();
        }
      });
      inp.addEventListener('keydown', function(ev){ if(ev.key === 'Enter') save.click(); });
      var btns = el('span', 'score-btns');
      btns.appendChild(save);
      btns.appendChild(later);
      line.appendChild(inp); line.appendChild(of); line.appendChild(inp2); line.appendChild(btns);
      body.appendChild(line);
      row.appendChild(body);
      p.appendChild(row);
    });
    return p;
  }

  /* ---------- the page ---------- */
  function cell(cap, icon, big, small, foot){
    var c = el('div', 'cell');
    var capEl = el('div', 'cap');
    capEl.appendChild(el('i', '', icon));
    capEl.appendChild(document.createTextNode(cap));
    c.appendChild(capEl);
    var b = el('div', 'big', big);
    if(small) b.appendChild(el('small', '', small));
    c.appendChild(b);
    c.appendChild(el('div', 'foot', foot));
    return c;
  }

  function emptyPanel(title, body, buttons){
    var p = el('div', 'panel');
    var e = el('div', 'empty');
    e.appendChild(el('b', '', title));
    e.appendChild(document.createTextNode(body));
    if(buttons && buttons.length){
      var wrap = el('div');
      wrap.style.cssText = 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px';
      buttons.forEach(function(b){
        var btn = el('button', 'btn ' + (b.solid ? 'solid' : 'quiet') + ' sm', b.label);
        btn.type = 'button';
        btn.addEventListener('click', b.onClick);
        wrap.appendChild(btn);
      });
      e.appendChild(wrap);
    }
    p.appendChild(e);
    return p;
  }

  function panelWith(title, sub, pill, body){
    var p = el('div', 'panel');
    p.style.marginBottom = '22px';
    var head = el('div', 'panel-head');
    var box = el('div');
    box.appendChild(el('h2', '', title));
    if(sub) box.appendChild(el('div', 'sub', sub));
    head.appendChild(box);
    if(pill) head.appendChild(el('span', 'pill', pill));
    p.appendChild(head);
    p.appendChild(body);
    return p;
  }

  function setHead(){
    var t = SD.$('intelEyebrow'), h = SD.$('intelH1'), p = SD.$('intelP'), pill = SD.$('intelPill');
    if(t) t.textContent = L('Stage 1 · rules only', 'المرحلة الأولى · قواعد بس');
    if(h) h.textContent = L('Student intelligence', 'ذكاء الطالب');
    if(p) p.textContent = L('Every subject gets a level from what you actually did: sessions ticked, minutes focused, exam scores. The weak ones come first, with what to do next.',
                            'كل مادة ليها مستوى من اللي عملته فعلاً: حصص خلصتها، دقايق ركّزت فيها، ودرجات امتحانات. الضعيف بيطلع الأول، ومعه تعمل إيه.');
    if(pill) pill.textContent = L('Last 21 days', 'آخر ٢١ يوم');
  }

  function renderPage(){
    var host = SD.$('intelBody');
    if(!host) return;
    setHead();
    var a = analyse();
    var scored = a.subjects.filter(function(s){ return s.rated; });
    var weak = scored.filter(function(s){ return s.weak; });
    var collecting = a.subjects.filter(function(s){ return !s.rated; });
    host.replaceChildren();

    var pend = pendingScores();
    if(pend.length) host.appendChild(scorePanel(pend));

    if(!a.subjects.length){
      if(SD.quizPanel) host.appendChild(SD.quizPanel());
      host.appendChild(emptyPanel(
        L('No subjects yet', 'لسه مفيش مواد'),
        L(' Import your timetable, add a private lesson, or run one focus session. A subject gets a level from the sessions you tick, the minutes you focus, and the exam scores you enter.',
          ' استورد جدولك، ضيف درس خصوصي، أو شغّل حصة تركيز واحدة. المادة بتاخد مستوى من الحصص اللي بتعلّمها، الدقايق اللي بتركز فيها، ودرجات الامتحانات اللي بتكتبها.'),
        [{ label:L('Import timetable', 'استورد الجدول'), solid:true, onClick:function(){ if(SD.bridge && SD.bridge.openImport) SD.bridge.openImport(); } },
         { label:L('Start a focus session', 'ابدأ حصة تركيز'), onClick:function(){ startFocus('', 25); } }]
      ));
      return;
    }

    var avg = 0;
    if(scored.length) scored.forEach(function(s){ avg += s.level; });
    var grid = el('div', 'int-grid');
    grid.appendChild(cell(L('Subjects', 'المواد'), '◈', String(scored.length), L('with a level', 'بمستوى'),
      collecting.length ? L(collecting.length + ' still collecting', collecting.length + ' لسه بتجمع بيانات')
                        : L(a.subjects.length + ' in total', a.subjects.length + ' إجمالاً')));
    grid.appendChild(cell(L('Weak points', 'نقاط ضعف'), '△', String(weak.length), '',
      weak.length ? L('lowest: ' + weak[0].name, 'الأقل: ' + weak[0].name) : L('none right now', 'مفيش دلوقتي')));
    grid.appendChild(cell(L('Average level', 'متوسط المستوى'), '✦', scored.length ? (avg / scored.length).toFixed(1) : '–', L('of 5', 'من ٥'),
      scored.length ? levelName(Math.round(avg / scored.length)) : L('no level yet', 'لسه مفيش مستوى')));
    var fm = a.totals.focusMin;
    grid.appendChild(cell(L('Focus logged', 'التركيز'), '◷',
      fm < 60 ? String(Math.round(fm)) : (fm / 60).toFixed(1), fm < 60 ? L('min', 'دقيقة') : L('h', 'ساعة'),
      L('in the last 21 days', 'في آخر ٢١ يوم')));
    host.appendChild(grid);
    if(SD.quizPanel) host.appendChild(SD.quizPanel());

    var cards = el('div', 'lv-cards');
    scored.forEach(function(s){ cards.appendChild(levelCard(s)); });
    collecting.forEach(function(s){ cards.appendChild(levelCard(s)); });
    host.appendChild(panelWith(
      L('Your subjects', 'موادك'),
      collecting.length
        ? L('Weakest first. A level appears at 3 sessions due, one exam score, or 60 focus minutes.',
            'الأضعف الأول. المستوى بيظهر عند ٣ حصص عدّت، أو درجة امتحان، أو ٦٠ دقيقة تركيز.')
        : L('Weakest first. A bar is the subject strength behind its level.', 'الأضعف الأول. الشريط هو قوة المادة اللي جاية منها المستوى.'),
      String(a.subjects.length),
      cards
    ));

    if(weak.length){
      var wbox = el('div');
      weak.forEach(function(s){ wbox.appendChild(weakRow(s)); });
      host.appendChild(panelWith(
        L('Weak points', 'نقاط الضعف'),
        L('Each one says why, and what to do about it.', 'كل واحدة بتقول السبب، وتعمل إيه.'),
        String(weak.length),
        wbox
      ));
    } else if(scored.length){
      host.appendChild(emptyPanel(
        L('No weak points right now', 'مفيش نقاط ضعف دلوقتي'),
        L(' Every subject with enough data is at level 3 or above. The page updates as you tick sessions and enter scores.',
          ' كل مادة عندها بيانات كفاية مستواها ٣ أو أكتر. الصفحة بتتحدث أول ما تعلّم حصص أو تكتب درجات.'),
        null
      ));
    }

    var moved = scored.filter(function(s){ return s.delta !== null && s.delta !== 0; })
      .sort(function(x, y){ return Math.abs(y.delta) - Math.abs(x.delta); });
    if(moved.length){
      var mbox = el('div');
      moved.slice(0, 5).forEach(function(s){
        var row = el('div', 'mv');
        row.appendChild(el('span', 'nm', s.name));
        var txt = (s.movers && s.movers.length) ? s.movers.map(function(m){ return m.text; }).join(' · ')
          : L('no signal changed', 'مفيش حاجة اتغيرت');
        row.appendChild(el('span', 'txt', txt));
        var d = el('span', 'd ' + (s.delta > 0 ? 'up' : (s.delta < 0 ? 'down' : '')),
          (s.delta > 0 ? '+' : (s.delta < 0 ? '−' : '±')) + Math.abs(s.delta));
        row.appendChild(d);
        mbox.appendChild(row);
      });
      host.appendChild(panelWith(
        L('What moved', 'إيه اللي اتحرك'),
        L('The last 21 days against the 21 before them. Same rule, both windows.', 'آخر ٢١ يوم مقابل الـ٢١ اللي قبلهم. نفس القاعدة على الفترتين.'),
        L('7 days', '٧ أيام'),
        mbox
      ));
    } else if(scored.length){
      host.appendChild(emptyPanel(
        L('Nothing to compare yet', 'لسه مفيش مقارنة'),
        L(' The first comparison shows up a week after your first session or score, and then it says exactly what pushed a level up or down.',
          ' أول مقارنة هتظهر بعد أسبوع من أول حصة أو أول درجة، وساعتها هتقولك بالظبط إيه اللي طلّع المستوى أو نزّله.'),
        null
      ));
    }

    host.appendChild(howPanel());
  }

  function weakRow(s){
    var row = el('div', 'wk');
    var side = el('div', 'side');
    side.appendChild(el('span', 'lv-badge l' + s.level, String(s.level)));
    row.appendChild(side);
    var body = el('div', 'body');
    var hd = el('div', 'hd');
    hd.appendChild(el('h3', '', s.name));
    hd.appendChild(el('span', 'tag', L('Weak point', 'نقطة ضعف')));
    body.appendChild(hd);
    var ev = el('ul', 'ev');
    evidence(s).forEach(function(t){ ev.appendChild(el('li', '', t)); });
    body.appendChild(ev);
    var act = el('div', 'act');
    var a = actionFor(s);
    var p = el('p', '', a.text);
    if(a.hint) p.appendChild(el('span', 'hint', a.hint));
    act.appendChild(p);
    var btn = el('button', 'btn solid sm', L('Start 25 min', 'ابدأ ٢٥ دقيقة'));
    btn.type = 'button';
    btn.addEventListener('click', function(){ startFocus(s.name, 25); });
    act.appendChild(btn);
    body.appendChild(act);
    row.appendChild(body);
    return row;
  }

  function howPanel(){
    var d = el('details', 'how');
    d.appendChild(el('summary', '', L('How a level is worked out', 'المستوى بيتحسب إزاي')));
    var b = el('div', 'how-body');
    b.appendChild(document.createTextNode(L('No AI and no guesswork: five numbers from your own data, over the last 21 days.', 'مفيش AI ومفيش تخمين: خمس أرقام من بياناتك أنت، على آخر ٢١ يوم.')));
    var ul = el('ul');
    [
      L('Sessions (weight 3): of the timetable and private lessons already due, how many you ticked. Counts once 3 were due.', 'الحصص (وزن ٣): من الحصص اللي عدّت في الجدول والدروس الخصوصية، علّمت كام. بتتحسب من ٣ حصص وطالع.'),
      L('Focus (weight 2): minutes focused on the subject against the minutes your plan gave it.', 'التركيز (وزن ٢): الدقايق اللي ركزت فيها في المادة مقابل اللي خطتك حددتهالها.'),
      L('Exams (weight 3): your newest score for that subject, as a percentage.', 'الامتحانات (وزن ٣): آخر درجة للمادة، بالنسبة المئوية.'),
      L('Level test (weight 3): your score on the 10-question diagnostic quiz, as a percentage. Same weight as an exam score, and a test on its own is enough to give a subject a level.', 'اختبار المستوى (وزن ٣): نتيجتك في اختبار الـ١٠ أسئلة، بالنسبة المئوية. نفس وزن درجة الامتحان، والاختبار لوحده كفاية عشان المادة تاخد مستوى.'),
      L('Lessons (weight 1): lessons ticked in your curriculum, when the subject has at least 3.', 'الدروس (وزن ١): الدروس اللي علّمتها في المنهج، لو المادة فيها ٣ دروس على الأقل.'),
      L('Strength is their weighted average (0-100). Level 5 at 85+, 4 at 70+, 3 at 55+, 2 at 40+, 1 below.', 'القوة هي المتوسط الموزون (٠-١٠٠). المستوى ٥ من ٨٥، ٤ من ٧٠، ٣ من ٥٥، ٢ من ٤٠، و١ تحت كده.'),
      L('A subject is a weak point only when it is level 1 or 2 and there is enough evidence: 4+ sessions due, an exam score, or 60+ focus minutes. Two days of data never gets a subject accused.', 'المادة تبقى نقطة ضعف بس لو مستواها ١ أو ٢ وفيه دليل كفاية: ٤ حصص عدّت، أو درجة امتحان، أو ٦٠ دقيقة تركيز. يومين بيانات مش كفاية عشان نحكم على مادة.')
    ].forEach(function(t){ ul.appendChild(el('li', '', t)); });
    b.appendChild(ul);
    d.appendChild(b);
    return d;
  }

  /* ---------- the strip on the overview ---------- */
  function renderStrip(){
    var host = SD.$('intelStripBody');
    if(!host) return;
    var t = SD.$('intelStripTitle'), s = SD.$('intelStripSub'), btn = SD.$('intelOpenBtn');
    if(t) t.textContent = L('Subject levels', 'مستوى المواد');
    if(s) s.textContent = L('From your sessions, focus minutes and exam scores', 'من حصصك ودقايق تركيزك ودرجاتك');
    if(btn) btn.textContent = L('Open intelligence', 'افتح التحليل');
    var a = analyse();
    var scored = a.subjects.filter(function(x){ return x.rated; });
    host.replaceChildren();
    if(!scored.length){
      var line = el('div', 'empty-line');
      line.textContent = a.subjects.length
        ? L('Your subjects are here. Tick a session, log 25 focused minutes or add an exam score and each one gets a level.', 'موادك موجودة. علّم حصة، سجّل ٢٥ دقيقة تركيز، أو ضيف درجة امتحان وكل مادة هتاخد مستوى.')
        : L('Import your timetable or run one focus session, and every subject gets a level here.', 'استورد جدولك أو شغّل حصة تركيز، وكل مادة هتاخد مستوى هنا.');
      host.appendChild(line);
      return;
    }
    var box = el('div', 'lvs');
    scored.slice(0, 8).forEach(function(x){
      var c = levelCard(x);
      c.addEventListener('click', function(){ go('intel'); });
      c.setAttribute('role', 'button');
      c.setAttribute('tabindex', '0');
      c.addEventListener('keydown', function(ev){ if(ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go('intel'); } });
      box.appendChild(c);
    });
    host.appendChild(box);
  }

  function renderAll(){ renderPage(); renderStrip(); }

  /* ---------- wiring ---------- */
  var timer = null;
  function queue(){ clearTimeout(timer); timer = setTimeout(renderAll, 140); }

  function init(){
    var prevShow = SD.onShow;
    SD.onShow = function(id){ if(prevShow) prevShow(id); if(id === 'intel' || id === 'overview') renderAll(); };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){ if(prevLang) prevLang(); renderAll(); };
    var btn = SD.$('intelOpenBtn');
    if(btn) btn.addEventListener('click', function(){ go('intel'); });
    ['studydesk-sync', 'studydesk-workspace', 'studydesk-timetable'].forEach(function(ev){
      document.addEventListener(ev, queue);
    });
    renderAll();
  }

  SD.intel = { analyse:analyse, render:renderAll, levelOf:levelOf, pendingScores:pendingScores };

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 19-sdQuizBank.js ===== */
/* ---- quiz-bank.js : starter diagnostic bank, first-year secondary, Egyptian curriculum ---- */
(function(){
  var SD = window.SD = window.SD || {};
  SD.quizBank = SD.quizBank || {};
  var B = SD.quizBank;
  B.physics = { lang:'ar', names:['physics','فيزياء','الفيزياء'], label:{ en:'Physics', ar:'فيزياء' }, q:[
    { q:'وحدة قياس القوة في النظام الدولي هي:', o:['النيوتن','الجول','الواط','الباسكال'], a:0, e:'القوة تقاس بالنيوتن، والجول للشغل والطاقة.' },
    { q:'جسم يتحرك بسرعة ثابتة في خط مستقيم، تكون عجلته:', o:['صفر','ثابتة موجبة','متزايدة','سالبة'], a:0, e:'العجلة هي معدل تغير السرعة، والسرعة الثابتة لا تتغير.' },
    { q:'وحدة قياس العجلة هي:', o:['م/ث²','م/ث','م','نيوتن'], a:0, e:'العجلة = تغير السرعة ÷ الزمن، أي (م/ث) ÷ ث = م/ث².' },
    { q:'جسم يتحرك بسرعة ٥ م/ث لمدة ٤ ثوانٍ، المسافة التي يقطعها:', o:['٢٠ م','٩ م','١٫٢٥ م','٤٥ م'], a:0, e:'المسافة = السرعة × الزمن = ٥ × ٤ = ٢٠ متر.' },
    { q:'قانون نيوتن الأول: الجسم الساكن يبقى ساكناً ما لم تؤثر عليه:', o:['قوة محصلة','قوة احتكاك فقط','قوة جاذبية فقط','كتلة أخرى'], a:0, e:'الجسم يحافظ على حالته إلا إذا أثرت عليه قوة محصلة.' },
    { q:'جسم كتلته ٢ كجم يتحرك بسرعة ٣ م/ث، طاقة حركته تساوي:', o:['٩ جول','٦ جول','١٨ جول','٣٦ جول'], a:0, e:'طاقة الحركة = ½ × الكتلة × مربع السرعة = ½ × ٢ × ٩ = ٩ جول.' },
    { q:'قوة مقدارها ١٠ نيوتن تحرّك جسماً مسافة ٣ أمتار في اتجاه القوة، الشغل المبذول:', o:['٣٠ جول','١٣ جول','٣٫٣ جول','١٠ جول'], a:0, e:'الشغل = القوة × الإزاحة = ١٠ × ٣ = ٣٠ جول.' },
    { q:'جسم كتلته ٤ كجم تؤثر عليه قوة تعطيه عجلة ٢ م/ث²، مقدار القوة:', o:['٨ نيوتن','٢ نيوتن','٦ نيوتن','٠٫٥ نيوتن'], a:0, e:'من قانون نيوتن الثاني: القوة = الكتلة × العجلة = ٤ × ٢ = ٨ نيوتن.' },
    { q:'كثافة جسم كتلته ٢٠٠ جم وحجمه ١٠٠ سم³ تساوي:', o:['٢ جم/سم³','٠٫٥ جم/سم³','٢٠٠ جم/سم³','١٠٠ جم/سم³'], a:0, e:'الكثافة = الكتلة ÷ الحجم = ٢٠٠ ÷ ١٠٠ = ٢ جم/سم³.' },
    { q:'في الحركة في اتجاه واحد، السرعة المتوسطة تساوي:', o:['المسافة الكلية ÷ الزمن الكلي','مجموع السرعات ÷ ٢','السرعة النهائية − السرعة الابتدائية','الإزاحة × الزمن'], a:0, e:'السرعة المتوسطة = المسافة الكلية التي قطعها الجسم ÷ الزمن الكلي.' }
  ]};
  B.chemistry = { lang:'ar', names:['chemistry','كيمياء','الكيمياء'], label:{ en:'Chemistry', ar:'كيمياء' }, q:[
    { q:'العدد الذري لأي عنصر يساوي عدد:', o:['البروتونات','النيوترونات','مستويات الطاقة','الإلكترونات المفقودة'], a:0, e:'العدد الذري هو عدد البروتونات في نواة الذرة.' },
    { q:'الذرة المتعادلة كهربياً يكون فيها عدد الإلكترونات:', o:['مساوياً لعدد البروتونات','أكبر من عدد البروتونات','أقل من عدد البروتونات','مساوياً لعدد النيوترونات'], a:0, e:'التعادل يعني تساوي الشحنات الموجبة والسالبة.' },
    { q:'الرمز الكيميائي لعنصر الصوديوم هو:', o:['Na','S','So','Nd'], a:0, e:'الصوديوم Sodium ورمزه Na من اللاتينية Natrium.' },
    { q:'صيغة مركّب الماء هي:', o:['H₂O','HO₂','H₂O₂','OH'], a:0, e:'جزيء الماء يحتوي ذرتي هيدروجين وذرة أكسجين واحدة.' },
    { q:'المحلول الحمضي يكون الرقم الهيدروجيني له:', o:['أقل من ٧','أكبر من ٧','يساوي ٧ تماماً','يساوي صفراً دائماً'], a:0, e:'الحمض أقل من ٧، والمتعادل ٧، والقاعدة أكبر من ٧.' },
    { q:'الغازات النبيلة توجد في الجدول الدوري في:', o:['المجموعة الثامنة عشرة (الصفرية)','المجموعة الأولى','المجموعة الثانية','المجموعة السابعة عشرة'], a:0, e:'الغازات النبيلة في المجموعة الصفرية ومستوياتها ممتلئة، فهي خاملة.' },
    { q:'العنصر الذي عدده الذري ١١ هو:', o:['الصوديوم','الماغنسيوم','البوتاسيوم','النيون'], a:0, e:'العدد الذري ١١ يعني ١١ بروتوناً، وهو الصوديوم.' },
    { q:'تفاعل ينتج عنه مركّب واحد من اتحاد عنصرين أو أكثر يسمى تفاعل:', o:['اتحاد (تركيب)','تحلل','إحلال بسيط','احتراق'], a:0, e:'تفاعل الاتحاد يجمع مواد أبسط في مركّب واحد.' },
    { q:'الأيون الموجب يتكوّن عندما:', o:['تفقد الذرة إلكترونات','تكسب الذرة إلكترونات','تفقد الذرة بروتونات','تكسب الذرة نيوترونات'], a:0, e:'فقدان الإلكترونات (شحنات سالبة) يجعل الذرة موجبة.' },
    { q:'الكتلة المولية للماء H₂O تساوي (H = ١، O = ١٦):', o:['١٨ جم/مول','١٧ جم/مول','٣٤ جم/مول','٢٠ جم/مول'], a:0, e:'٢ × ١ + ١٦ = ١٨ جم/مول.' }
  ]};
  B.biology = { lang:'ar', names:['biology','أحياء','الأحياء','بيولوجي'], label:{ en:'Biology', ar:'أحياء' }, q:[
    { q:'الوحدة البنائية الأساسية لجسم الكائن الحي هي:', o:['الخلية','النسيج','العضو','الجهاز'], a:0, e:'الخلية هي أصغر وحدة قادرة على الحياة.' },
    { q:'توجد البلاستيدات الخضراء في:', o:['الخلايا النباتية','الخلايا الحيوانية فقط','البكتيريا فقط','الفيروسات'], a:0, e:'البلاستيدات الخضراء مسؤولة عن البناء الضوئي وموجودة في النبات.' },
    { q:'العضيّ المسؤول عن إنتاج الطاقة في الخلية هو:', o:['الميتوكوندريا','النواة','الفجوة العصارية','الجدار الخلوي'], a:0, e:'الميتوكوندريا مكان التنفس الخلوي وإنتاج الطاقة.' },
    { q:'توجد المادة الوراثية (DNA) في الخلية أساساً في:', o:['النواة','الجدار الخلوي','الغشاء البلازمي','السيتوبلازم فقط'], a:0, e:'النواة تحمل الكروموسومات التي بها DNA.' },
    { q:'نواتج عملية البناء الضوئي هي:', o:['جلوكوز وأكسجين','ثاني أكسيد الكربون وماء','بروتينات ودهون','أملاح وماء'], a:0, e:'النبات يصنع الجلوكوز ويطلق الأكسجين مستخدماً الضوء وثاني أكسيد الكربون والماء.' },
    { q:'الكائنات التي تصنع غذاءها بنفسها تسمى:', o:['ذاتية التغذية','غيرية التغذية','متطفلة','محللة'], a:0, e:'ذاتية التغذية مثل النبات تبني غذاءها من مواد غير عضوية.' },
    { q:'الجدار الخلوي في الخلية النباتية يتكوّن أساساً من:', o:['السليلوز','الكيتين','البروتين','الدهون'], a:0, e:'السليلوز مادة قوية تعطي النبات الدعامة.' },
    { q:'الكائنات التي ليس لنواها غشاء محدد تسمى:', o:['بدائية النواة','حقيقية النواة','فطريات','طحالب'], a:0, e:'البكتيريا بدائية النواة: لا نواة محددة الغشاء.' },
    { q:'النسيج المسؤول عن نقل الماء والأملاح من الجذر إلى الأوراق هو:', o:['الخشب','اللحاء','البشرة','الكامبيوم'], a:0, e:'الخشب ينقل الماء والأملاح صاعداً، واللحاء ينقل الغذاء.' },
    { q:'التكاثر الذي لا يحتاج إلى فردين هو:', o:['التكاثر اللاجنسي','التكاثر الجنسي','الإخصاب الخارجي','التلقيح الخلطي'], a:0, e:'اللاجنسي يتم من فرد واحد دون إخصاب.' }
  ]};
})();

(function(){
  var SD = window.SD = window.SD || {};
  SD.quizBank = SD.quizBank || {};
  var B = SD.quizBank;
  B.math = { lang:'ar', names:['math','maths','mathematics','رياضيات','الرياضيات','ماث'], label:{ en:'Math', ar:'رياضيات' }, q:[
    { q:'حل المعادلة ٢س + ٣ = ١١ هو:', o:['س = ٤','س = ٧','س = ٥٫٥','س = ١٤'], a:0, e:'٢س = ١١ − ٣ = ٨، إذن س = ٤.' },
    { q:'قيمة جا ٣٠° تساوي:', o:['١/٢','١','√٣/٢','صفر'], a:0, e:'جا ٣٠° = ١/٢، وجتا ٣٠° = √٣/٢.' },
    { q:'المفكوك الصحيح لـ (أ + ب)² هو:', o:['أ² + ٢أب + ب²','أ² + ب²','أ² − ٢أب + ب²','٢أ + ٢ب'], a:0, e:'مربع مجموع حدين = مربع الأول + ضعف حاصل ضربهما + مربع الثاني.' },
    { q:'مساحة مثلث قاعدته ٦ سم وارتفاعه ٤ سم تساوي:', o:['١٢ سم²','٢٤ سم²','١٠ سم²','٢٠ سم²'], a:0, e:'مساحة المثلث = ½ × القاعدة × الارتفاع = ½ × ٦ × ٤ = ١٢.' },
    { q:'مجموعة حل المعادلة |س| = ٥ هي:', o:['{٥، −٥}','{٥}','{−٥}','{٢٥}'], a:0, e:'القيمة المطلقة تساوي ٥ للعددين ٥ و−٥.' },
    { q:'أي الأعداد التالية أولي؟', o:['١٧','١٥','٢١','٢٧'], a:0, e:'١٧ لا يقبل القسمة إلا على ١ ونفسه، أما الباقي فمضاعفات ٣ أو ٥.' },
    { q:'ميل المستقيم المار بالنقطتين (١، ٢) و(٣، ٦) يساوي:', o:['٢','٤','١/٢','٣'], a:0, e:'الميل = (٦ − ٢) ÷ (٣ − ١) = ٤ ÷ ٢ = ٢.' },
    { q:'أي العلاقات التالية صحيحة دائماً؟', o:['جا²θ + جتا²θ = ١','جاθ + جتاθ = ١','جا²θ − جتا²θ = ١','جاθ ÷ جتاθ = ١'], a:0, e:'هذه المتطابقة الأساسية ناتجة من نظرية فيثاغورس في دائرة الوحدة.' },
    { q:'مجموع قياسات زوايا أي مثلث يساوي:', o:['١٨٠°','٩٠°','٣٦٠°','٢٧٠°'], a:0, e:'مجموع زوايا المثلث ١٨٠ درجة.' },
    { q:'إذا كان ٣س − ٦ = ٠ فإن س تساوي:', o:['٢','−٢','٣','٦'], a:0, e:'٣س = ٦، إذن س = ٢.' }
  ]};
  B.english = { lang:'en', names:['english','إنجليزي','الانجليزي','الإنجليزية','لغة إنجليزية','انجليزي'], label:{ en:'English', ar:'إنجليزي' }, q:[
    { q:'She ____ to school every day.', o:['goes','go','going','gone'], a:0, e:'Present simple with he/she/it adds -es: she goes.' },
    { q:'I have lived here ____ 2019.', o:['since','for','from','during'], a:0, e:'"Since" marks the starting point; "for" would need a length of time.' },
    { q:'The past simple of "study" is:', o:['studied','studyed','studed','studying'], a:0, e:'A verb ending in consonant + y changes y to i before -ed.' },
    { q:'If it rains, we ____ at home.', o:['will stay','stayed','would stayed','staying'], a:0, e:'First conditional: if + present simple, then will + base verb.' },
    { q:'He is taller ____ his brother.', o:['than','then','that','as'], a:0, e:'Comparative adjectives take "than".' },
    { q:'The plural of "child" is:', o:['children','childs','childes','childrens'], a:0, e:'"Child" has an irregular plural: children.' },
    { q:'They ____ watching TV when I arrived.', o:['were','was','are','been'], a:0, e:'Past continuous with "they" takes "were".' },
    { q:'She is good ____ maths.', o:['at','in','on','for'], a:0, e:'The fixed phrase is "good at" something.' },
    { q:'This is the man ____ helped me.', o:['who','which','whose','whom'], a:0, e:'"Who" is the relative pronoun for a person acting as subject.' },
    { q:'I ____ my homework yet.', o:["haven't finished",'didn\'t finish','don\'t finish','am not finishing'], a:0, e:'"Yet" with present perfect: have/has + not + past participle.' }
  ]};
  B.arabic = { lang:'ar', names:['arabic','عربي','العربي','لغة عربية','اللغة العربية','عربية'], label:{ en:'Arabic', ar:'لغة عربية' }, q:[
    { q:'الفاعل في جملة «كتب الطالبُ الدرسَ» هو:', o:['الطالب','الدرس','كتب','ضمير مستتر'], a:0, e:'الفاعل هو من قام بالفعل، وهو «الطالب» مرفوع بالضمة.' },
    { q:'المفعول به في جملة «قرأ محمدٌ الكتابَ» هو:', o:['الكتاب','محمد','قرأ','لا يوجد مفعول'], a:0, e:'المفعول به هو ما وقع عليه الفعل، وهو «الكتاب» منصوب.' },
    { q:'جمع كلمة «كتاب» هو:', o:['كتب','كتابات','أكتاب','كتائب'], a:0, e:'«كتب» جمع تكسير للكلمة «كتاب».' },
    { q:'نوع جملة «العلمُ نورٌ» هو:', o:['جملة اسمية','جملة فعلية','شبه جملة','جملة شرطية'], a:0, e:'بدأت باسم، فهي جملة اسمية (مبتدأ وخبر).' },
    { q:'نوع جملة «يذاكر الطالبُ دروسَه» هو:', o:['جملة فعلية','جملة اسمية','جملة استفهامية','جملة نداء'], a:0, e:'بدأت بفعل، فهي جملة فعلية (فعل وفاعل ومفعول به).' },
    { q:'همزة كلمة «أحمد» هي همزة:', o:['قطع','وصل','مد','تخفيف'], a:0, e:'تُنطق الهمزة في أول الكلام ووسطه، فهي همزة قطع.' },
    { q:'ضد كلمة «الكرم» هو:', o:['البخل','الجود','السخاء','العطاء'], a:0, e:'البخل عكس الكرم، أما الجود والسخاء فمرادفان له.' },
    { q:'«لم» أداة:', o:['جزم','نصب','جر','استفهام'], a:0, e:'«لم» تجزم الفعل المضارع وتقلبه إلى معنى الماضي.' },
    { q:'اسم الفاعل من الفعل «كتب» هو:', o:['كاتب','مكتوب','كتابة','مكتب'], a:0, e:'اسم الفاعل على وزن فاعل: كاتب. و«مكتوب» اسم مفعول.' },
    { q:'مفرد كلمة «تلاميذ» هو:', o:['تلميذ','تلميذة','تالميذ','مِتلمذ'], a:0, e:'«تلاميذ» جمع تكسير، ومفرده «تلميذ».' }
  ]};
})();
/* ===== 20-sdMistakesJs.js ===== */
/* ================= mistakes notebook =================
   Every question answered wrong in a level test, a quick exam or a review
   lands here with its subject, chapter, lesson and page. It leaves the list
   after two correct answers, in any session, not only in a review.

   Where it lives: studydesk.mistakes.v1, next to the quiz results, through
   SD.read / SD.write. Device-local on purpose: the sync document carries only
   its named stores, and exam scores and quiz results are already device-local
   for the same reason. A question is identified by its subject plus its own
   text, so the same question coming back from any session meets its record.

   No AI, no network call.
*/
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  var KEY = 'studydesk.mistakes.v1', NEED = 2, MAX = 500, BATCH = 12;

  /* the new page and panels carry static markup, so their Arabic lives in the
     shared dictionary with every other label in the app */
  if(SD.i18n && SD.i18n.dict){
    var D = SD.i18n.dict;
    D['Mistakes'] = 'الأخطاء';
    D['Mistakes notebook'] = 'دفتر الأخطاء';
    D['Every question you get wrong in a test or a quick exam lands here with its page in the book.'] = 'أي سؤال تغلط فيه في اختبار أو امتحان سريع بيتحفظ هنا لوحده، مع رقم صفحته في الكتاب.';
    D['Review'] = 'مراجعة';
    D['Quick exam'] = 'امتحان سريع';
    D['A timed exam drawn from your book, with the page of every question.'] = 'امتحان بوقت من كتابك، وكل سؤال معاه رقم صفحته.';
    D['From the book'] = 'من الكتاب';
    D['Points and levels'] = 'نقاطك ومستواك';
    D['From sessions, focus minutes, tests and cleared mistakes'] = 'من حصصك ودقايق تركيزك واختباراتك والأخطاء اللي قفلتها';
  }

  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function el(t, c, x){ return SD.el(t, c, x); }
  function isAr(){ return !!(SD.lang && SD.lang() === 'ar'); }
  function arNum(n){ if(!isAr()) return String(n); return String(n).replace(/[0-9]/g, function(d){ return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }
  function nowIso(){ return new Date().toISOString(); }
  function normQ(s){ return String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function hash(s){
    var h = 2166136261;
    for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function qkey(subject, q){ return hash(normQ(subject) + '|' + normQ(q)); }
  function shuffle(a){
    a = a.slice();
    for(var i = a.length - 1; i > 0; i--){ var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function read(){
    var d = SD.read(KEY, null);
    if(!d || typeof d !== 'object' || !d.items || typeof d.items !== 'object') d = { v:1, items:{}, cleared:0 };
    if(typeof d.cleared !== 'number' || !isFinite(d.cleared)) d.cleared = 0;
    return d;
  }
  function write(d){ SD.write(KEY, d); }
  function all(){ var d = read(), out = []; for(var k in d.items){ if(d.items[k]) out.push(d.items[k]); } return out; }
  function openList(){
    return all().filter(function(it){ return !it.clearedAt; })
      .sort(function(a, b){ return String(b.lastAt || '').localeCompare(String(a.lastAt || '')); });
  }
  function clearedCount(){ return read().cleared || 0; }
  function count(){ return openList().length; }

  /* one answer, from any session. ok=false files the question, ok=true counts
     a correct retry and retires the question at the second one. */
  function record(item, ok){
    if(!item || !item.q) return;
    var d = read(), k = qkey(item.subject, item.q), it = d.items[k], at = nowIso();
    if(ok){
      if(!it || it.clearedAt) return;
      it.right = (it.right || 0) + 1;
      it.lastAt = at;
      if(it.right >= NEED){ it.clearedAt = at; d.cleared = (d.cleared || 0) + 1; }
      write(d); refreshCounts();
      return;
    }
    if(!it){
      it = d.items[k] = {
        key:k, q:String(item.q), opts:(item.opts || []).slice(), okIndex:Number(item.okIndex) || 0,
        e:String(item.e || ''), subject:String(item.subject || ''), chapter:String(item.chapter || ''),
        chapterId:String(item.chapterId || ''), lesson:String(item.lesson || ''), page:item.page || null,
        source:String(item.source || ''), lang:String(item.lang || 'en'),
        wrong:0, right:0, addedAt:at, lastAt:at, clearedAt:null
      };
    } else {
      it.wrong = (it.wrong || 0) + 1;
      it.right = 0;
      it.lastAt = at;
      if(it.clearedAt){ it.clearedAt = null; d.cleared = Math.max(0, (d.cleared || 0) - 1); }
      it.subject = String(item.subject || it.subject || '');
      it.chapter = String(item.chapter || it.chapter || '');
      it.page = item.page || it.page || null;
      it.source = String(item.source || it.source || '');
      if(!it.opts || !it.opts.length){ it.opts = (item.opts || []).slice(); it.okIndex = Number(item.okIndex) || 0; }
    }
    var keys = Object.keys(d.items);
    if(keys.length > MAX){
      var cleared = keys.filter(function(x){ return d.items[x].clearedAt; })
        .sort(function(a, b){ return String(d.items[a].clearedAt).localeCompare(String(d.items[b].clearedAt)); });
      while(keys.length > MAX && cleared.length){ delete d.items[cleared.shift()]; keys = Object.keys(d.items); }
    }
    write(d); refreshCounts();
  }

  function drop(key){ var d = read(); delete d.items[key]; write(d); render(); refreshCounts(); }
  function dropAll(){
    var d = read();
    if(!SD.dialog){ d.items = {}; write(d); render(); refreshCounts(); return; }
    SD.dialog({
      title: L('Clear the notebook?', 'نفضّي دفتر الأخطاء؟'),
      message: L('Every saved mistake is removed. The questions stay in the book bank.', 'كل الأسئلة المحفوظة هتتشال. الأسئلة نفسها فاضلة في بنك الكتاب.'),
      confirm: L('Clear', 'امسح'), cancel: L('Cancel', 'إلغاء'), icon: '⌫'
    }).then(function(ok){ if(!ok) return; d = read(); d.items = {}; d.cleared = 0; write(d); render(); refreshCounts(); });
  }

  /* keep every visible counter honest without a re-render of the whole app */
  function refreshCounts(){
    var n = count();
    var nodes = document.querySelectorAll('[data-mistake-count]');
    for(var i = 0; i < nodes.length; i++){
      nodes[i].textContent = isAr() ? arNum(n) : String(n);
      nodes[i].hidden = !n;
    }
    var row = SD.$('qMistakeRow');
    if(row){
      row.hidden = !n;
      var lab = row.querySelector('.q-mistake-lab');
      if(lab) lab.textContent = isAr() ? (arNum(n) + ' سؤال محفوظ من أخطائك') : (n + (n === 1 ? ' saved mistake' : ' saved mistakes'));
    }
  }

  /* ---------- the page ---------- */
  var filter = '';

  function pagesRow(){
    var names = [], seen = {};
    openList().forEach(function(it){
      var s = String(it.subject || '');
      if(s && !seen[s]){ seen[s] = 1; names.push(s); }
    });
    return names;
  }

  function row(it){
    var r = el('div', 'mk-row');
    var main = el('div', 'mk-main');
    var top = el('div', 'mk-top');
    top.appendChild(el('span', 'mk-subject', it.subject || ''));
    var bits = [];
    if(it.chapter) bits.push(it.chapter);
    if(it.lesson) bits.push(L('Lesson ', 'الدرس ') + it.lesson);
    if(it.page) bits.push(L('p. ' + it.page, 'ص ' + arNum(it.page)));
    if(bits.length) top.appendChild(el('span', 'mk-where', bits.join(' · ')));
    main.appendChild(top);
    var q = el('div', 'mk-q', it.q);
    q.setAttribute('dir', it.lang === 'ar' ? 'rtl' : 'ltr');
    main.appendChild(q);
    if(it.e){
      var e = el('div', 'mk-e', it.e);
      e.setAttribute('dir', it.lang === 'ar' ? 'rtl' : 'ltr');
      main.appendChild(e);
    }
    var foot = el('div', 'mk-foot');
    foot.appendChild(el('span', 'mk-wrong', (it.wrong || 1) > 1
      ? L('wrong ' + (it.wrong || 1) + '×', 'غلط ' + arNum(it.wrong || 1) + ' مرة')
      : L('wrong once', 'غلط مرة')));
    foot.appendChild(el('span', 'mk-right', L((it.right || 0) + ' of ' + NEED + ' right', arNum(it.right || 0) + ' من ' + arNum(NEED) + ' صح')));
    if(it.source) foot.appendChild(el('span', 'mk-src', it.source));
    main.appendChild(foot);
    r.appendChild(main);
    var x = el('button', 'mk-x', '✕');
    x.type = 'button';
    x.title = L('Remove', 'شيله');
    x.setAttribute('aria-label', L('Remove', 'شيله'));
    x.addEventListener('click', function(){ drop(it.key); });
    r.appendChild(x);
    return r;
  }

  function render(){
    var host = SD.$('mistakesBody');
    if(!host) return;
    var pill = SD.$('mistakesPill');
    var list = openList();
    if(pill) pill.textContent = list.length ? L(list.length + ' to review', arNum(list.length) + ' للمراجعة') : L('Empty', 'فاضي');
    host.replaceChildren();

    var cleared = clearedCount();
    var head = el('div', 'mk-summary');
    head.appendChild(el('span', 'mk-num', isAr() ? arNum(list.length) : String(list.length)));
    head.appendChild(el('span', 'mk-numlab', L(list.length === 1 ? 'question waiting' : 'questions waiting', 'سؤال مستني')));
    head.appendChild(el('span', 'mk-sep', '·'));
    head.appendChild(el('span', 'mk-num', isAr() ? arNum(cleared) : String(cleared)));
    head.appendChild(el('span', 'mk-numlab', L('cleared so far', 'اتقفلوا')));
    var spacer = el('span', 'mk-grow');
    head.appendChild(spacer);
    if(list.length){
      var start = el('button', 'btn solid sm', L('Review ' + Math.min(list.length, BATCH), 'راجع ' + arNum(Math.min(list.length, BATCH))));
      start.type = 'button';
      start.addEventListener('click', function(){ review(); });
      head.appendChild(start);
    }
    host.appendChild(head);

    if(!list.length){
      var e = el('div', 'empty');
      e.appendChild(el('b', '', L('Nothing to review', 'مفيش حاجة تراجعها')));
      e.appendChild(document.createTextNode(L(' Every question you get wrong in a test or a quick exam lands here on its own, with its page in the book. Answer it right twice and it leaves.',
        ' أي سؤال تغلط فيه في اختبار أو امتحان سريع بيتحفظ هنا لوحده، مع رقم صفحته في الكتاب. تجاوبه صح مرتين ويطلع من القائمة.')));
      host.appendChild(e);
      return;
    }

    var names = pagesRow();
    if(names.length > 1){
      var chips = el('div', 'mk-chips');
      var mk = function(v, label){
        var b = el('button', 'mk-chip' + (filter === v ? ' on' : ''), label);
        b.type = 'button';
        b.addEventListener('click', function(){ filter = v; render(); });
        return b;
      };
      chips.appendChild(mk('', L('All', 'الكل')));
      names.forEach(function(n){ chips.appendChild(mk(n, n)); });
      host.appendChild(chips);
    }

    var box = el('div', 'mk-list');
    list.filter(function(it){ return !filter || String(it.subject) === filter; }).forEach(function(it){ box.appendChild(row(it)); });
    host.appendChild(box);
  }

  function review(){
    var list = openList();
    if(!list.length) return;
    var subject = filter;
    if(subject) list = list.filter(function(it){ return String(it.subject) === subject; });
    if(!list.length) return;
    var pick = shuffle(list).slice(0, BATCH);
    var items = pick.map(function(it){
      return { q:{ q:it.q, o:it.opts || [], a:Number(it.okIndex) || 0, e:it.e, page:it.page }, ch:null, subject:it.subject };
    });
    if(!SD.quiz || !SD.quiz.beginFrom){ SD.toast(L('The test engine is not ready yet.', 'محرك الاختبارات لسه مش جاهز.')); return; }
    SD.quiz.beginFrom(L('Mistakes review', 'مراجعة الأخطاء'), items, {
      mode:'review', lang:(pick[0] && pick[0].lang) || 'en',
      source:L('From your mistakes notebook', 'من دفتر الأخطاء')
    });
  }

  SD.mistakes = {
    record:record, list:openList, count:count, cleared:clearedCount, read:read,
    key:qkey, render:render, refresh:refreshCounts, review:review, KEY:KEY, NEED:NEED
  };

  function init(){
    var prevShow = SD.onShow;
    SD.onShow = function(id){ if(prevShow) prevShow(id); if(id === 'mistakes') render(); else refreshCounts(); };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){ if(prevLang) prevLang(); render(); };
    document.addEventListener('studydesk-mistakes', function(){ render(); refreshCounts(); });
    document.addEventListener('studydesk-workspace', function(){ render(); refreshCounts(); });
    render(); refreshCounts();
    if(SD.i18nPass) SD.i18nPass();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 21-sdGameJs.js ===== */
/* ================= points, levels, badges, daily challenges =================
   A quiet scoreboard built from what is already stored, never a separate
   activity to feed. XP is not a counter the app increments blindly: the module
   reads the real records (focus history, ticked sessions, quiz results,
   curriculum lessons, cleared mistakes), compares them with a high-water mark
   it keeps, and only the growth becomes XP. Trimming an old record therefore
   never takes XP away, and nothing can be double-counted.

   Where it lives: studydesk.game.v1 through SD.read / SD.write, device-local
   like the quiz results it counts.

   The streak is the same honest one the Progress page uses: a day counts when
   a focus session was completed on it, not when the app was merely opened.
   No AI, no network call.
*/
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  var KEY = 'studydesk.game.v1';
  var RATE = { focusSec:1 / 60, sessions:10, correct:3, quizzes:15, lessons:10, cleared:8 };

  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function el(t, c, x){ return SD.el(t, c, x); }
  function isAr(){ return !!(SD.lang && SD.lang() === 'ar'); }
  function arNum(n){ if(!isAr()) return String(n); return String(n).replace(/[0-9]/g, function(d){ return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function isoOf(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayIso(){ return isoOf(new Date()); }
  function dayNum(iso){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : null; }
  function hash(s){ var h = 2166136261; for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }

  function blank(){ return { v:1, seen:{ focusSec:0, sessions:0, correct:0, quizzes:0, lessons:0, cleared:0 }, ledger:{}, done:{}, badges:{} }; }
  function read(){
    var d = SD.read(KEY, null);
    if(!d || typeof d !== 'object') d = blank();
    if(!d.seen || typeof d.seen !== 'object') d.seen = blank().seen;
    if(!d.ledger || typeof d.ledger !== 'object') d.ledger = {};
    if(!d.done || typeof d.done !== 'object') d.done = {};
    if(!d.badges || typeof d.badges !== 'object') d.badges = {};
    Object.keys(blank().seen).forEach(function(k){ if(typeof d.seen[k] !== 'number' || !isFinite(d.seen[k])) d.seen[k] = 0; });
    return d;
  }
  function write(d){ SD.write(KEY, d); }

  /* ---------- what the app already recorded ---------- */
  function focusSessions(){ try { return (SD.focus && SD.focus.read) ? (SD.focus.read() || []) : []; } catch(e){ return []; } }
  function sessionsAll(){ try { return (SD.bridge && SD.bridge.sessions) ? (SD.bridge.sessions() || []) : []; } catch(e){ return []; } }
  function curriculumAll(){ try { return (SD.curriculum && SD.curriculum.list) ? (SD.curriculum.list() || []) : []; } catch(e){ return []; } }
  function quizHistory(){ try { var q = SD.read('studydesk.quiz.v1', null); return (q && Array.isArray(q.history)) ? q.history : []; } catch(e){ return []; } }

  function totals(){
    var focusSec = 0;
    focusSessions().forEach(function(s){ if(s && s.done !== false && typeof s.focused === 'number') focusSec += s.focused; });
    var sessions = 0;
    sessionsAll().forEach(function(s){ if(s && s.done === true) sessions++; });
    var correct = 0, quizzes = 0;
    quizHistory().forEach(function(h){ if(!h) return; quizzes++; correct += Number(h.correct) || 0; });
    var lessons = 0;
    curriculumAll().forEach(function(s){
      if(!s || !Array.isArray(s.lessons)) return;
      s.lessons.forEach(function(l){ if(l && (l.done === true || l.doneAt)) lessons++; });
    });
    var cleared = (SD.mistakes && SD.mistakes.cleared) ? SD.mistakes.cleared() : 0;
    return { focusSec:focusSec, sessions:sessions, correct:correct, quizzes:quizzes, lessons:lessons, cleared:cleared };
  }

  /* ---------- levels ---------- */
  function need(level){ return Math.round(125 * (level - 1) * level / 2); }
  function levelOf(xp){
    var lv = 1;
    while(lv < 99 && xp >= need(lv + 1)) lv++;
    return lv;
  }
  function totalXp(d){
    var n = 0;
    for(var k in d.ledger) n += Number(d.ledger[k]) || 0;
    return Math.round(n);
  }

  /* ---------- the day ---------- */
  function todayNumbers(){
    var t = todayIso(), out = { focusMin:0, sessions:0, questions:0, quizzes:0, cleared:0 };
    focusSessions().forEach(function(s){ if(s && s.date === t && typeof s.focused === 'number') out.focusMin += s.focused / 60; });
    out.focusMin = Math.round(out.focusMin);
    sessionsAll().forEach(function(s){ if(s && s.date === t && s.done === true) out.sessions++; });
    quizHistory().forEach(function(h){ if(h && h.date === t){ out.quizzes++; out.questions += Number(h.total) || 0; } });
    if(SD.mistakes && SD.mistakes.read){
      var md = SD.mistakes.read();
      Object.keys(md.items || {}).forEach(function(k){
        var it = md.items[k];
        if(it && it.clearedAt && String(it.clearedAt).slice(0, 10) === t) out.cleared++;
      });
    }
    return out;
  }

  var POOL = [
    { id:'q10', kind:'questions', need:10, xp:25, en:'Answer 10 questions in a test', ar:'جاوب ١٠ أسئلة في اختبار' },
    { id:'f45', kind:'focusMin', need:45, xp:30, en:'Focus for 45 minutes', ar:'ركّز ٤٥ دقيقة' },
    { id:'s1', kind:'sessions', need:1, xp:15, en:'Finish one session from your timetable', ar:'خلّص حصة من جدولك' },
    { id:'m3', kind:'cleared', need:3, xp:20, en:'Clear 3 questions from the mistakes notebook', ar:'اقفل ٣ أسئلة من دفتر الأخطاء' },
    { id:'x1', kind:'quizzes', need:1, xp:20, en:'Take one test today', ar:'اعمل اختبار واحد النهاردة' },
    { id:'f25', kind:'focusMin', need:25, xp:18, en:'Focus for 25 minutes', ar:'ركّز ٢٥ دقيقة' }
  ];
  function todayChallenges(){
    var t = todayIso();
    var picked = POOL.slice().sort(function(a, b){ return (hash(t + a.id) % 1000) - (hash(t + b.id) % 1000); }).slice(0, 3);
    var nums = todayNumbers();
    return picked.map(function(c){
      return { id:c.id, xp:c.xp, label:isAr() ? c.ar : c.en, have:Math.min(nums[c.kind] || 0, c.need), need:c.need, done:(nums[c.kind] || 0) >= c.need };
    });
  }

  /* ---------- badges ---------- */
  function streaks(){
    var seen = {};
    focusSessions().forEach(function(s){
      if(!s || s.done === false) return;
      var n = dayNum(s.date);
      if(n !== null) seen[n] = 1;
    });
    var nums = Object.keys(seen).map(Number).sort(function(a, b){ return a - b; });
    var best = 0, run = 0, prev = null;
    nums.forEach(function(n){ run = (prev !== null && n === prev + 1) ? run + 1 : 1; if(run > best) best = run; prev = n; });
    var today = dayNum(todayIso());
    var current = 0, from = seen[today] ? today : (seen[today - 1] ? today - 1 : null);
    if(from !== null){ current = 1; while(seen[from - current]) current++; }
    return { current:current, best:best };
  }

  function perfectTest(){
    var hit = false;
    quizHistory().forEach(function(h){ if(h && Number(h.pct) === 100 && Number(h.total) >= 8) hit = true; });
    return hit;
  }

  var BADGES = [
    { id:'first',   en:'First test',            ar:'أول اختبار',        test:function(t){ return t.quizzes >= 1; } },
    { id:'ten',     en:'Ten tests',             ar:'١٠ اختبارات',        test:function(t){ return t.quizzes >= 10; } },
    { id:'c50',     en:'50 right answers',      ar:'٥٠ إجابة صح',        test:function(t){ return t.correct >= 50; } },
    { id:'c250',    en:'250 right answers',     ar:'٢٥٠ إجابة صح',       test:function(t){ return t.correct >= 250; } },
    { id:'focus10', en:'10 hours focused',      ar:'١٠ ساعات تركيز',     test:function(t){ return t.focusSec >= 36000; } },
    { id:'clean10', en:'10 mistakes cleared',   ar:'١٠ أخطاء اتقفلت',    test:function(t){ return t.cleared >= 10; } },
    { id:'perfect', en:'A perfect test',        ar:'اختبار كامل',        test:function(){ return perfectTest(); } },
    { id:'streak7', en:'7 days in a row',       ar:'٧ أيام متواصلة',     test:function(){ return streaks().best >= 7; } },
    { id:'streak30',en:'30 days in a row',      ar:'٣٠ يوم متواصلين',    test:function(){ return streaks().best >= 30; } },
    { id:'lvl5',    en:'Level 5',               ar:'المستوى ٥',          test:function(){ return levelOf(totalXp(read())) >= 5; } }
  ];

  /* ---------- the one write path ---------- */
  function sync(){
    var d = read(), t = totals(), gained = 0;
    Object.keys(RATE).forEach(function(k){
      var have = t[k] || 0, seen = d.seen[k] || 0;
      if(have > seen){ gained += (have - seen) * RATE[k]; d.seen[k] = have; }
    });
    var today = todayIso();
    if(gained >= 1){
      var add = Math.round(gained);
      d.ledger[today] = (d.ledger[today] || 0) + add;
    }
    /* daily challenges pay once, on the day they are finished */
    todayChallenges().forEach(function(c){
      var k = today + '|' + c.id;
      if(c.done && !d.done[k]){ d.done[k] = 1; d.ledger[today] = (d.ledger[today] || 0) + c.xp; }
    });
    BADGES.forEach(function(b){
      if(d.badges[b.id]) return;
      var ok = false;
      try { ok = b.test(t); } catch(e){ ok = false; }
      if(ok) d.badges[b.id] = new Date().toISOString();
    });
    write(d);
    return d;
  }

  /* ---------- the page ---------- */
  function bar(pct){
    var w = el('div', 'xp-bar');
    var i = el('i');
    i.style.width = Math.max(0, Math.min(100, pct)) + '%';
    w.appendChild(i);
    return w;
  }

  function render(){
    var host = SD.$('sdGameBody');
    if(!host) return;
    var d = sync();
    var xp = totalXp(d), lv = levelOf(xp), from = need(lv), to = need(lv + 1);
    var pct = to > from ? Math.round((xp - from) / (to - from) * 100) : 100;

    var pill = SD.$('sdGamePill');
    if(pill) pill.textContent = L('Level ' + lv, 'المستوى ' + arNum(lv));
    var sub = SD.$('sdGameSub');
    if(sub) sub.textContent = L('From sessions, focus minutes, tests and cleared mistakes', 'من حصصك ودقايق تركيزك واختباراتك والأخطاء اللي قفلتها');

    host.replaceChildren();

    var top = el('div', 'xp-top');
    var lvbox = el('div', 'xp-lv');
    lvbox.appendChild(el('b', '', isAr() ? arNum(lv) : String(lv)));
    lvbox.appendChild(el('small', '', L('level', 'مستوى')));
    top.appendChild(lvbox);
    var mid = el('div', 'xp-mid');
    var line = el('div', 'xp-line');
    line.appendChild(el('b', '', (isAr() ? arNum(xp) : String(xp)) + ' XP'));
    line.appendChild(el('span', '', L((to - xp) + ' to level ' + (lv + 1), 'فاضل ' + arNum(to - xp) + ' للمستوى ' + arNum(lv + 1))));
    mid.appendChild(line);
    mid.appendChild(bar(pct));
    top.appendChild(mid);
    var st = streaks();
    var streak = el('div', 'xp-streak');
    streak.appendChild(el('b', '', isAr() ? arNum(st.current) : String(st.current)));
    streak.appendChild(el('small', '', L('day streak', 'يوم متواصل')));
    top.appendChild(streak);
    host.appendChild(top);

    var ch = el('div', 'xp-ch');
    ch.appendChild(el('div', 'xp-h', L('Today', 'النهاردة')));
    todayChallenges().forEach(function(c){
      var row = el('div', 'xp-ch-row' + (c.done ? ' done' : ''));
      var mark = el('span', 'xp-ch-mark', c.done ? '✓' : '');
      row.appendChild(mark);
      row.appendChild(el('span', 'xp-ch-lab', c.label));
      row.appendChild(el('span', 'xp-ch-prog', isAr()
        ? (arNum(c.have) + '/' + arNum(c.need) + ' · +' + arNum(c.xp))
        : (c.have + '/' + c.need + ' · +' + c.xp + ' XP')));
      ch.appendChild(row);
    });
    host.appendChild(ch);

    var earned = BADGES.filter(function(b){ return d.badges[b.id]; });
    var badges = el('div', 'xp-badges');
    badges.appendChild(el('div', 'xp-h', L('Badges · ' + earned.length + ' of ' + BADGES.length, 'الشارات · ' + arNum(earned.length) + ' من ' + arNum(BADGES.length))));
    var wrap = el('div', 'xp-bwrap');
    BADGES.forEach(function(b){
      var got = !!d.badges[b.id];
      var chip = el('span', 'xp-badge' + (got ? ' on' : ''), (got ? '◆ ' : '◇ ') + (isAr() ? b.ar : b.en));
      chip.title = got ? L('Earned', 'اتكسبت') : L('Not yet', 'لسه');
      wrap.appendChild(chip);
    });
    badges.appendChild(wrap);
    host.appendChild(badges);
  }

  /* ---------- the one visible sign that the app is running offline ---------- */
  function paintNet(){
    var host = document.querySelector('.top-actions');
    if(!host) return;
    var pill = document.getElementById('sdNetPill');
    if(navigator.onLine){ if(pill) pill.remove(); return; }
    if(!pill){
      pill = el('span', 'sd-net', '');
      pill.id = 'sdNetPill';
      pill.title = L('No connection. Everything you change is kept on this device and syncs when it is back.',
        'مفيش نت. أي حاجة تعدلها محفوظة على الجهاز وهتتزامن أول ما يرجع.');
      host.insertBefore(pill, host.lastElementChild || null);
    }
    pill.textContent = L('Offline', 'أوفلاين');
  }

  SD.game = {
    xp:function(){ return totalXp(sync()); },
    level:function(){ return levelOf(totalXp(sync())); },
    streak:function(){ return streaks(); },
    challenges:todayChallenges,
    badges:function(){ var d = sync(); return BADGES.filter(function(b){ return d.badges[b.id]; }); },
    sync:sync, render:render, KEY:KEY
  };

  /* the quiz engine tells the game that a session ended; the XP itself is
     still read from the records, so this only refreshes what is on screen */
  SD.game.finished = function(){ try { render(); } catch(e){} };
  SD.game.answer = function(){ /* counted through the saved quiz history */ };

  function init(){
    var prevShow = SD.onShow;
    SD.onShow = function(id){ if(prevShow) prevShow(id); if(id === 'progress' || id === 'overview') render(); };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){ if(prevLang) prevLang(); render(); };
    ['studydesk-sync', 'studydesk-workspace'].forEach(function(ev){ document.addEventListener(ev, function(){ render(); }); });
    window.addEventListener('online', paintNet);
    window.addEventListener('offline', paintNet);
    paintNet();
    render();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 22-sdExamJs.js ===== */
/* ================= quick exam =================
   Pick a subject, a chapter or the whole book, how many questions and how
   hard, and get a timed exam drawn from the same book-derived bank the level
   test uses. Every question keeps its page reference, the score is saved like
   any other test, and every wrong answer goes to the mistakes notebook.

   Difficulty is not a claim about the questions, it is the shape of the exam:
     easy   three options (one wrong one removed) and 60 seconds a question
     normal four options and 40 seconds a question
     hard   four options and 25 seconds a question, and the questions you have
            answered wrong before come first

   The bank itself is not modified. No AI, no network call.
*/
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  var MODES = {
    easy:   { sec:60, dropOne:true,  en:'Easy',   ar:'سهل' },
    normal: { sec:40, dropOne:false, en:'Normal', ar:'متوسط' },
    hard:   { sec:25, dropOne:false, preferWrong:true, en:'Hard', ar:'صعب' }
  };

  var state = { subject:'', scope:'all', count:10, mode:'normal' };

  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function el(t, c, x){ return SD.el(t, c, x); }
  function isAr(){ return !!(SD.lang && SD.lang() === 'ar'); }
  function arNum(n){ if(!isAr()) return String(n); return String(n).replace(/[0-9]/g, function(d){ return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }
  function shuffle(a){
    a = a.slice();
    for(var i = a.length - 1; i > 0; i--){ var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function subjectNames(){
    var out = [], seen = {};
    try {
      (SD.intel.analyse().subjects || []).forEach(function(s){
        if(!s || !s.name || seen[s.name]) return;
        if(SD.quiz.chapters(s.name) || SD.quiz.bank(s.name)){ seen[s.name] = 1; out.push(s.name); }
      });
    } catch(e){}
    if(!out.length){
      var node = {textContent: window.__SD_RAW('quizBankData')};
      try {
        var d = JSON.parse(node.textContent), c = SD.quiz.ctx();
        var t = d.grades[c.grade].terms[c.term].subjects;
        Object.keys(t).forEach(function(k){
          var n = isAr() ? (t[k].name_ar || t[k].name_en) : (t[k].name_en || t[k].name_ar);
          if(n && !seen[n]){ seen[n] = 1; out.push(n); }
        });
      } catch(e){}
    }
    return out;
  }

  function chapters(){
    var ch = SD.quiz.chapters(state.subject);
    return (ch && ch.b && ch.b.chapters) ? ch.b.chapters : [];
  }
  function pool(){
    if(!state.subject) return [];
    return SD.quiz.pool ? SD.quiz.pool(state.subject, state.scope === 'all' ? null : [state.scope]) : [];
  }
  function chName(c){ return isAr() ? (c.name_ar || c.name_en || '') : (c.name_en || c.name_ar || ''); }

  function pick(){
    var items = pool();
    if(!items.length) return [];
    var cfg = MODES[state.mode] || MODES.normal;
    if(cfg.preferWrong && SD.mistakes){
      var wrong = {}, md = SD.mistakes.read();
      for(var k in (md.items || {})) if(md.items[k] && !md.items[k].clearedAt) wrong[k] = 1;
      items = items.slice().sort(function(a, b){
        var ka = SD.mistakes.key(state.subject, a.q.q), kb = SD.mistakes.key(state.subject, b.q.q);
        var wa = wrong[ka] ? 0 : 1, wb = wrong[kb] ? 0 : 1;
        return wa - wb;
      });
      var head = items.filter(function(it){ return wrong[SD.mistakes.key(state.subject, it.q.q)]; });
      var tail = shuffle(items.slice(head.length));
      items = head.concat(tail);
    } else {
      items = shuffle(items);
    }
    return items.slice(0, Math.max(1, Math.min(state.count, items.length)));
  }

  function start(){
    var items = pick();
    if(!items.length){ SD.toast(L('No questions in that range yet.', 'لسه مفيش أسئلة في النطاق ده.')); return; }
    var cfg = MODES[state.mode] || MODES.normal;
    var ch = SD.quiz.chapters(state.subject);
    var lang = (ch && ch.b && ch.b.lang) || 'en';
    if(!ch){ var g = SD.quiz.bank(state.subject); lang = (g && g.b.lang) || 'en'; }
    var seconds = Math.min(items.length * cfg.sec, 3600);
    if(SD.quiz.beginFrom){
      SD.quiz.beginFrom(state.subject, items, {
        mode:'exam', seconds:seconds, dropOne:!!cfg.dropOne, lang:lang,
        source: ch ? L('Quick exam · from your book', 'امتحان سريع · من كتابك') : L('Quick exam · general bank', 'امتحان سريع · بنك عام')
      });
    }
  }

  function seg(label, on, onClick){
    var b = el('button', 'ex-seg' + (on ? ' on' : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function render(){
    var host = SD.$('sdExamBody');
    if(!host) return;
    var names = subjectNames();
    if(!state.subject || names.indexOf(state.subject) < 0) state.subject = names[0] || '';
    var chs = chapters();
    if(state.scope !== 'all' && !chs.some(function(c){ return c.id === state.scope; })) state.scope = 'all';
    host.replaceChildren();

    if(!names.length){
      var e = el('div', 'empty');
      e.appendChild(el('b', '', L('No book bank for your subjects yet', 'لسه مفيش بنك أسئلة لموادك')));
      e.appendChild(document.createTextNode(L(' Add your subjects on the Curriculum page, and the exam draws from their books.', ' ضيف موادك من صفحة المنهج، والامتحان هيجيلك من كتبها.')));
      host.appendChild(e);
      return;
    }

    /* subject */
    var row1 = el('div', 'ex-row');
    var s1 = document.createElement('select');
    s1.className = 'field';
    s1.setAttribute('aria-label', L('Subject', 'المادة'));
    names.forEach(function(n){
      var o = document.createElement('option');
      o.value = n; o.textContent = n;
      if(n === state.subject) o.selected = true;
      s1.appendChild(o);
    });
    s1.addEventListener('change', function(){ state.subject = s1.value; state.scope = 'all'; render(); });
    row1.appendChild(s1);
    host.appendChild(row1);

    /* chapter */
    var row2 = el('div', 'ex-row');
    var s2 = document.createElement('select');
    s2.className = 'field';
    s2.setAttribute('aria-label', L('Chapter', 'الفصل'));
    var oAll = document.createElement('option');
    oAll.value = 'all';
    oAll.textContent = L('The whole book', 'الكتاب كله');
    s2.appendChild(oAll);
    chs.forEach(function(c){
      var o = document.createElement('option');
      o.value = c.id;
      o.textContent = chName(c) + ' · ' + (isAr() ? arNum((c.q || []).length) : (c.q || []).length);
      if(c.id === state.scope) o.selected = true;
      s2.appendChild(o);
    });
    s2.disabled = !chs.length;
    s2.addEventListener('change', function(){ state.scope = s2.value; render(); });
    row2.appendChild(s2);
    host.appendChild(row2);

    /* how many */
    var row3 = el('div', 'ex-row');
    row3.appendChild(el('span', 'ex-lbl', L('Questions', 'عدد الأسئلة')));
    var segs = el('div', 'ex-segs');
    [5, 10, 15, 20].forEach(function(n){
      segs.appendChild(seg(isAr() ? arNum(n) : String(n), state.count === n, function(){ state.count = n; render(); }));
    });
    row3.appendChild(segs);
    host.appendChild(row3);

    /* difficulty */
    var row4 = el('div', 'ex-row');
    row4.appendChild(el('span', 'ex-lbl', L('Difficulty', 'الصعوبة')));
    var segs2 = el('div', 'ex-segs');
    Object.keys(MODES).forEach(function(k){
      segs2.appendChild(seg(MODES[k][isAr() ? 'ar' : 'en'], state.mode === k, function(){ state.mode = k; render(); }));
    });
    row4.appendChild(segs2);
    host.appendChild(row4);

    /* what the pick adds up to */
    var items = pool();
    var pages = items.filter(function(it){ return it.q && it.q.page; }).length;
    var cfg = MODES[state.mode] || MODES.normal;
    var n = Math.min(state.count, items.length);
    var note = el('p', 'ex-note');
    note.textContent = items.length
      ? L(n + ' of ' + items.length + ' questions · ' + Math.round(n * cfg.sec / 60) + ' minutes · '
          + (pages === items.length ? 'every question carries its page in the book'
             : pages ? pages + ' of ' + items.length + ' carry a page number'
             : 'these questions have no page numbers yet'),
          arNum(n) + ' من ' + arNum(items.length) + ' سؤال · ' + arNum(Math.round(n * cfg.sec / 60)) + ' دقيقة · '
          + (pages === items.length ? 'كل سؤال معاه رقم صفحته في الكتاب'
             : pages ? arNum(pages) + ' من ' + arNum(items.length) + ' معاهم رقم صفحة'
             : 'الأسئلة دي لسه من غير أرقام صفحات'))
      : L('Nothing in that range.', 'مفيش حاجة في النطاق ده.');
    host.appendChild(note);

    var go = el('button', 'btn solid', L('Start the exam', 'ابدأ الامتحان'));
    go.type = 'button';
    go.disabled = !items.length;
    go.addEventListener('click', start);
    var foot = el('div', 'ex-foot');
    foot.appendChild(go);
    host.appendChild(foot);
  }

  SD.exam = { render:render, start:start };

  function init(){
    var prevShow = SD.onShow;
    SD.onShow = function(id){ if(prevShow) prevShow(id); if(id === 'exams') render(); };
    var prevLang = SD.onLangChange;
    SD.onLangChange = function(){ if(prevLang) prevLang(); render(); };
    document.addEventListener('studydesk-workspace', function(){ render(); });
    render();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(init, 0); });
  else setTimeout(init, 0);
})();
/* ===== 23-sdQuizJs.js ===== */
/* ---- features-quiz.js ---- */
/* ================= diagnostic quiz per subject =================
   A short, rules-based test: multiple-choice questions, one at a time,
   immediate feedback, then a score that feeds the same level calculation the
   Intelligence page already uses.

   WHERE THE QUESTIONS COME FROM. Two layers:
   1) A chapter bank for the student's own grade, term and subject, read from
      the embedded quizBankData JSON (data/quiz-bank.json). Its chapters and
      lessons are the ones of the official Ministry book for that grade, so a
      first-secondary student is tested on the chapters of the first-secondary
      book and never on a general mix. A chapter can be tested on its own, and
      the result reports a per-chapter breakdown.
   2) The general subject bank in SD.quizBank, used only when the student's
      grade/term/subject has no chapter bank yet.
   The grade and term come from the curriculum catalogue (SD.catalogue.context),
   which is the same setting the Curriculum page writes.

   THE WEIGHT: the level is a weighted average of the signals that have data
   (see features-intelligence.js). The quiz enters as
       Quiz  - weight 3  - the score as a percentage
   alongside Sessions (3), Focus (2), Exams (3) and Lessons (1). It carries the
   same weight as an exam score because it measures the same thing: what you can
   answer on the subject, not how much time you put in. A quiz on its own is
   enough to give a subject a level, so a student with no timetable yet still
   sees where they stand.

   Storage: studydesk.quiz.v1, the newest result per subject plus a short
   history, through SD.write: the same per-user local store as exam scores and
   notes, so it survives a reload and stays with the account on the device. It
   is deliberately NOT in the cloud document: the sync document's schema only
   accepts its five named stores and rejects an unknown key, which would break
   sync for the whole workspace. Exam scores are device-local for the same
   reason. No network call, no AI, no push.
*/
(function(){
  var SD = window.SD;
  if(!SD || !SD.el) return;

  var KEY = 'studydesk.quiz.v1', N = 10, MAXH = 30;
  var LETTERS = { en:['A','B','C','D'], ar:['أ','ب','ج','د'] };

  function L(en, ar){ return (SD.lang && SD.lang() === 'ar') ? ar : en; }
  function el(tag, cls, text){ return SD.el(tag, cls, text); }
  function isAr(){ return !!(SD.lang && SD.lang() === 'ar'); }
  function norm(s){
    return String(s || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  /* a looser key: drops a parenthetical qualifier and punctuation, so
     "الرياضيات (عربي)" and "الرياضيات" meet, while "اللغة العربية - القصة"
     stays separate from "اللغة العربية" */
  function loose(s){
    return norm(String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
      .replace(/[^\u0600-\u06ffa-zA-Z0-9]+/g, ' '));
  }
  function arNum(n){
    if(!isAr()) return String(n);
    return String(n).replace(/[0-9]/g, function(d){ return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }

  /* ---------- the chapter banks (embedded JSON) ---------- */
  var BANKS = null;
  function banks(){
    if(BANKS) return BANKS;
    BANKS = { grades:{} };
    var node = {textContent: window.__SD_RAW('quizBankData')};
    if(!node) return BANKS;
    try { BANKS = JSON.parse(node.textContent) || { grades:{} }; } catch(e){ BANKS = { grades:{} }; }
    return BANKS;
  }
  function ctx(){
    var grade = 'sec1', term = '1';
    try {
      if(SD.catalogue && SD.catalogue.context){
        var c = SD.catalogue.context() || {};
        if(c.gradeId) grade = c.gradeId;
        var t = String(c.term || '').replace(/[^0-9]/g, '');
        if(t) term = t;
      }
    } catch(e){}
    return { grade:grade, term:term };
  }
  function subjectIdFor(name){
    try { if(SD.seed && SD.seed.match){ var id = SD.seed.match(name); if(id) return id; } } catch(e){}
    return null;
  }
  function chapterBank(name){
    var d = banks(), c = ctx();
    var g = d.grades && d.grades[c.grade];
    if(!g) return null;
    var t = g.terms && g.terms[c.term];
    if(!t || !t.subjects) return null;
    var id = subjectIdFor(name);
    if(id && t.subjects[id]) return { id:id, b:t.subjects[id], grade:c.grade, term:c.term };
    var n = loose(name);
    for(var k in t.subjects){
      var b = t.subjects[k];
      if(loose(b.name_en) === n || loose(b.name_ar) === n) return { id:k, b:b, grade:c.grade, term:c.term };
    }
    /* a subject the student added with their own short name ("Math", "رياضيات",
       "Physics"): map it to the book of that subject, in the language they named it in */
    var cand = aliasIds(name);
    for(var z = 0; z < cand.length; z++){
      if(t.subjects[cand[z]]) return { id:cand[z], b:t.subjects[cand[z]], grade:c.grade, term:c.term };
    }
    return null;
  }
  /* short subject names -> candidate book ids, most specific first */
  function aliasIds(name){
    var n = loose(name);
    var p = SD.prefs && SD.prefs.get ? SD.prefs.get() : {};
    var arabicTrack = p && p.track === 'arabic';
    var table = [
      [['arabic','عربي','العربي','لغة عربية','اللغة العربية','عربية'], ['arabic']],
      [['math','maths','mathematics','رياضيات','رياضه','ماث'], arabicTrack ? ['math-in-arabic','math-in-english'] : ['math-in-english','math-in-arabic']],
      [['english','انجليزي','الانجليزي','انجليزيه','اللغه الانجليزيه','لغة انجليزية'], ['english-first-foreign-language','english-second-foreign-language']],
      [['programming','programming and artificial intelligence','ict','برمجه','البرمجه','برمجه والذكاء الاصطناعي','البرمجه والذكاء الاصطناعي','الذكاء الاصطناعي','حاسب الي'], arabicTrack ? ['programming-and-artificial-intelligence-in-arabic','programming-and-artificial-intelligence-in-english'] : ['programming-and-artificial-intelligence-in-english','programming-and-artificial-intelligence-in-arabic']],
      [['science','sciences','integrated sciences','علوم','العلوم','العلوم المتكامله','علوم متكامله'], arabicTrack ? ['integrated-sciences-in-arabic','integrated-sciences-in-english'] : ['integrated-sciences-in-english','integrated-sciences-in-arabic']],
      [['philosophy','logic','فلسفه','الفلسفه','منطق','المنطق','الفلسفه والمنطق'], ['philosophy-and-logic']]
    ];
    for(var i = 0; i < table.length; i++){
      if(table[i][0].indexOf(n) >= 0) return table[i][1];
    }
    return [];
  }
  function hasChapters(name){ var h = chapterBank(name); return !!(h && h.b.chapters && h.b.chapters.length); }

  /* ---------- the general fallback bank ---------- */
  function bankFor(name){
    var n = loose(name), B = SD.quizBank || {};
    for(var k in B){
      var b = B[k];
      if(!b || !b.q || !b.q.length) continue;
      if(loose(b.label.en) === n || loose(b.label.ar) === n) return { id:k, b:b };
      for(var i = 0; i < b.names.length; i++) if(loose(b.names[i]) === n) return { id:k, b:b };
    }
    return null;
  }
  function bankList(){
    var B = SD.quizBank || {}, out = [];
    for(var k in B) if(B[k] && B[k].q && B[k].q.length) out.push({ id:k, b:B[k] });
    return out;
  }

  /* ---------- stored results ---------- */
  function read(){
    var d = SD.read(KEY, null);
    if(!d || typeof d !== 'object' || !d.latest || typeof d.latest !== 'object') d = { v:1, latest:{}, history:[] };
    if(!Array.isArray(d.history)) d.history = [];
    return d;
  }
  function latestFor(name){ var d = read(); return d.latest[norm(name)] || null; }
  function latestList(){
    var d = read(), out = [];
    for(var k in d.latest){ var r = d.latest[k]; if(r && r.subject) out.push(r); }
    return out;
  }
  function saveResult(name, bankId, correct, total, lang, chapters, source, track){
    var d = read(), k = norm(name), pct = Math.round(correct / total * 100);
    var rec = { subject:String(name || '').trim(), key:k, bank:bankId, correct:correct, total:total,
      pct:pct, date:SD.iso(new Date()), at:new Date().toISOString(), lang:lang || '', source:source || '', track:track || '' };
    if(chapters && chapters.length) rec.chapters = chapters;
    d.latest[k] = rec;
    d.history.push({ subject:rec.subject, bank:bankId, correct:correct, total:total, pct:pct, date:rec.date });
    if(d.history.length > MAXH) d.history = d.history.slice(-MAXH);
    SD.write(KEY, d);
    return rec;
  }

  /* ---------- levels, read from the one rule in the Intelligence module ---------- */
  function levelOfSubject(name){
    try {
      var a = SD.intel.analyse(), k = norm(name);
      for(var i = 0; i < a.subjects.length; i++){
        var s = a.subjects[i];
        if(s.key === k) return { level:s.rated ? s.level : 0, strength:s.strength };
      }
    } catch(e){}
    return { level:0, strength:null };
  }
  SD.quiz = { bank:bankFor, latest:latestFor, all:latestList, save:saveResult, KEY:KEY,
    chapters:chapterBank, hasChapters:hasChapters, ctx:ctx, pool:pool, beginFrom:beginFrom };

  /* ---------- the entry, one row per subject ---------- */
  function shortDate(iso){ var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return p ? (p[3] + '/' + p[2]) : (iso || ''); }
  function chName(c){ return isAr() ? (c.name_ar || c.name_en || '') : (c.name_en || c.name_ar || ''); }
  function sourceTitle(ch){
    if(!ch) return '';
    var b = ch.b || {}, custom = isAr() ? (b.source_ar || b.name_ar) : (b.source_en || b.name_en);
    var titles = {
      'math-in-english':{en:'Math in English, Ministry book 2026/27',ar:'كتاب الرياضيات بالإنجليزية، الوزارة ٢٠٢٦/٢٧'},
      'math-in-arabic':{en:'Math in Arabic, Ministry book 2026/27',ar:'كتاب الرياضيات بالعربية، الوزارة ٢٠٢٦/٢٧'},
      'integrated-sciences-in-english':{en:'Integrated Sciences in English, Ministry book 2026/27',ar:'كتاب العلوم المتكاملة بالإنجليزية، الوزارة ٢٠٢٦/٢٧'},
      'integrated-sciences-in-arabic':{en:'Integrated Sciences in Arabic, Ministry book 2026/27',ar:'كتاب العلوم المتكاملة بالعربية، الوزارة ٢٠٢٦/٢٧'},
      'english-first-foreign-language':{en:'English, first foreign language, Ministry book 2026/27',ar:'كتاب الإنجليزي لغة أولى، الوزارة ٢٠٢٦/٢٧'},
      'english-second-foreign-language':{en:'English, second foreign language, Ministry book 2026/27',ar:'كتاب الإنجليزي لغة تانية، الوزارة ٢٠٢٦/٢٧'},
      'arabic':{en:'Arabic, Ministry book 2026/27',ar:'كتاب اللغة العربية، الوزارة ٢٠٢٦/٢٧'},
      'programming-and-artificial-intelligence-in-english':{en:'Programming and AI in English, Ministry book 2026/27',ar:'كتاب البرمجة والذكاء الاصطناعي بالإنجليزية، الوزارة ٢٠٢٦/٢٧'},
      'programming-and-artificial-intelligence-in-arabic':{en:'Programming and AI in Arabic, Ministry book 2026/27',ar:'كتاب البرمجة والذكاء الاصطناعي بالعربية، الوزارة ٢٠٢٦/٢٧'},
      'philosophy-and-logic':{en:'Philosophy and Logic, Ministry book 2026/27',ar:'كتاب الفلسفة والمنطق، الوزارة ٢٠٢٦/٢٧'}
    };
    var hit = titles[ch.id];
    return hit ? (isAr() ? hit.ar : hit.en) : (custom || (isAr() ? 'كتاب المنهج' : 'Ministry textbook'));
  }
  function hasPageCitations(ch){
    if(!ch || !ch.b || !Array.isArray(ch.b.chapters) || !ch.b.chapters.length) return false;
    var questions = [];
    ch.b.chapters.forEach(function(c){
      (c.q || []).forEach(function(q){ questions.push(q); });
    });
    return questions.length > 0 && questions.every(function(q){ return Number.isInteger(q.page) && q.page > 0; });
  }
  function fallbackTitle(name){
    var f = bankFor(name);
    if(!f) return name;
    return (isAr() ? f.b.label.ar : f.b.label.en) || name;
  }
  function sourceNote(q, ch, generalName){
    var source = q && q.source || (ch ? sourceTitle(ch) : generalName || '');
    if(q && q.page){
      var lesson = q.lessonName || q.lesson || '';
      return isAr()
        ? 'المصدر: ' + source + (lesson ? ' · الدرس ' + lesson : '') + ' · ص ' + arNum(q.page)
        : 'Source: ' + source + (lesson ? ' · Lesson ' + lesson : '') + ' · p. ' + q.page;
    }
    if(ch) return isAr()
      ? 'فهرس الفصول: ' + source + ' · رقم الصفحة غير مضاف بعد'
      : 'Chapter map: ' + source + ' · page reference not added yet';
    return isAr()
      ? 'بنك عام: ' + source + ' · ليس من كتاب الوزارة'
      : 'General bank: ' + source + ' · not from a Ministry book';
  }

  function quizRow(name){
    var last = latestFor(name), lv = levelOfSubject(name);
    var ch = chapterBank(name), nch = (ch && ch.b.chapters) ? ch.b.chapters.length : 0;
    var fallback = ch ? null : bankFor(name);
    var row = el('div', 'q-item');
    var main = el('div', 'q-main');
    var top = el('div', 'q-top');
    top.appendChild(el('span', 'q-name', name));
    if(lv.level) top.appendChild(el('span', 'lv-badge l' + lv.level, arNum(lv.level)));
    main.appendChild(top);
    var meta = last
      ? L('Last test ' + last.correct + ' of ' + last.total + ' (' + last.pct + '%) on ' + shortDate(last.date),
          'آخر اختبار ' + arNum(last.correct) + ' من ' + arNum(last.total) + ' (' + arNum(last.pct) + '٪) يوم ' + arNum(shortDate(last.date)))
      : L('Not tested yet', 'لسه متختبرتش');
    if(nch){
      meta += ' · ' + L(nch + ' chapters · ' + sourceTitle(ch), arNum(nch) + ' فصول · ' + sourceTitle(ch));
      meta += hasPageCitations(ch) ? L(' · page references included', ' · أرقام الصفحات موجودة')
        : L(' · page references not added yet', ' · أرقام الصفحات لسه مش مضافة');
    } else if(fallback){
      var fallbackName = fallbackTitle(name);
      meta += ' · ' + L('General bank: ' + fallbackName + ' (not from the book)', 'بنك عام: ' + fallbackName + ' (مش من الكتاب)');
    }
    main.appendChild(el('div', 'q-meta', meta));
    row.appendChild(main);
    var btn = el('button', 'btn ' + (last ? 'quiet' : 'solid') + ' sm', last ? L('Test again', 'اختبر تاني') : L('Check my level', 'اختبر مستواك'));
    btn.type = 'button';
    btn.addEventListener('click', function(){ startQuiz(name); });
    row.appendChild(btn);
    return row;
  }

  function quizPanel(){
    var names = [];
    try {
      SD.intel.analyse().subjects.forEach(function(s){ names.push(s.name); });
    } catch(e){}
    if(!names.length) names = bankList().map(function(e){ return e.b.label[isAr() ? 'ar' : 'en']; });
    names = names.filter(function(n){ return !!chapterBank(n) || !!bankFor(n); });

    var p = el('div', 'panel gold q-panel');
    var head = el('div', 'panel-head');
    var info = el('div');
    info.appendChild(el('h2', '', L('Check your level', 'اختبر مستواك')));
    info.appendChild(el('div', 'sub', L('Chapter tests identify their book source; page references appear when available. General fallbacks are labeled.',
      'اختبارات الفصول بتوضح اسم الكتاب، ورقم الصفحة بيظهر لما يكون موجود. والبنك العام البديل بيبقى واضح.')));
    head.appendChild(info);
    head.appendChild(el('span', 'pill gold', L('By chapter', 'بالفصول')));
    p.appendChild(head);
    if(!names.length){
      p.appendChild(el('div', 'empty-line', L('No question bank matches your subjects yet.', 'لسه مفيش بنك أسئلة بيطابق موادك.')));
      return p;
    }
    if(SD.mistakes && SD.mistakes.count && SD.mistakes.count()){
      var mr = el('div', 'q-mistake-row');
      mr.id = 'qMistakeRow';
      mr.appendChild(el('span', 'q-mistake-lab', ''));
      var mb = el('button', 'btn quiet sm', L('Open the notebook', 'افتح دفتر الأخطاء'));
      mb.type = 'button';
      mb.addEventListener('click', function(){ if(SD.bridge && SD.bridge.show) SD.bridge.show('mistakes'); });
      mr.appendChild(mb);
      p.appendChild(mr);
    }
    var box = el('div', 'q-list');
    names.forEach(function(n){ box.appendChild(quizRow(n)); });
    p.appendChild(box);
    return p;
  }

  /* ---------- the quiz itself ---------- */
  var state = null;

  function shuffle(a){
    a = a.slice();
    for(var i = a.length - 1; i > 0; i--){
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* all questions of one chapter, or a spread of N across the chosen chapters */
  function buildChapterQuestions(bank, ids){
    var chs = (bank.b.chapters || []).filter(function(c){ return !ids || ids.indexOf(c.id) >= 0; });
    var out = [];
    chs.forEach(function(c){
      (c.q || []).forEach(function(q){ out.push({ q:q, ch:c }); });
    });
    if(ids && ids.length === 1) return shuffle(out);
    var perChapter = [];
    chs.forEach(function(c){
      perChapter.push(shuffle((c.q || []).map(function(q){ return { q:q, ch:c }; })));
    });
    var picked = [], i = 0, guard = 0;
    while(picked.length < N && guard < 500){
      var added = false;
      for(var k = 0; k < perChapter.length && picked.length < N; k++){
        if(perChapter[k][i]){ picked.push(perChapter[k][i]); added = true; }
      }
      i++; guard++;
      if(!added) break;
    }
    return shuffle(picked);
  }
  function buildGeneral(name){
    var hit = bankFor(name);
    if(!hit) return null;
    return hit.b.q.slice(0, N).map(function(q){ return { q:q, ch:null }; });
  }

  function ensureOverlay(){
    var o = SD.$('qOverlay');
    if(o) return o;
    o = el('div', 'overlay q-overlay');
    o.id = 'qOverlay';
    o.hidden = true;
    var m = el('div', 'modal q-modal');
    m.id = 'qModal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', L('Level test', 'اختبار المستوى'));
    o.appendChild(m);
    o.addEventListener('click', function(ev){ if(ev.target === o) closeQuiz(); });
    document.addEventListener('keydown', function(ev){
      if(ev.key === 'Escape' && o && !o.hidden) closeQuiz();
    });
    document.body.appendChild(o);
    return o;
  }
  function closeQuiz(){
    stopTicker();
    var o = SD.$('qOverlay');
    if(o) o.hidden = true;
    state = null;
    if(SD.intel && SD.intel.render) SD.intel.render();
  }
  function openOverlay(){ var o = ensureOverlay(); o.hidden = false; return o; }

  function modalHead(title, right){
    var m = SD.$('qModal');
    var head = el('div', 'modal-head');
    var box = el('div');
    var eye = el('div', 'q-eye');
    eye.appendChild(el('span', 'q-subject', title));
    if(right) eye.appendChild(el('span', 'q-count', right));
    box.appendChild(eye);
    head.appendChild(box);
    var x = el('button', 'x', '✕');
    x.type = 'button';
    x.title = L('Close', 'إغلاق');
    x.setAttribute('aria-label', L('Close', 'إغلاق'));
    x.addEventListener('click', closeQuiz);
    head.appendChild(x);
    m.appendChild(head);
    return m;
  }

  /* the chapter picker: a chapter on its own, or a mix across chapters */
  function startQuiz(name){
    var ch = chapterBank(name);
    if(ch && ch.b.chapters && ch.b.chapters.length){ paintPicker(name, ch); return; }
    if(!bankFor(name)){ SD.toast(L('No question bank for this subject yet.', 'لسه مفيش بنك أسئلة للمادة دي.')); return; }
    begin(name, null, null);
  }

  function paintPicker(name, ch){
    state = { mode:'pick', subject:name, id:ch.id };
    openOverlay();
    var m = SD.$('qModal');
    m.replaceChildren();
    var total = 0;
    ch.b.chapters.forEach(function(c){ total += (c.q || []).length; });
    modalHead(name, L(total + ' questions', arNum(total) + ' سؤال'));
    m.appendChild(el('p', 'q-note', L('Pick a chapter to test it on its own, or take a mix of ' + N + ' questions from the whole book.',
      'اختار فصل تختبره لوحده، أو خد ' + arNum(N) + ' أسئلة مختلطة من الكتاب كله.')));
    m.appendChild(el('p', 'q-source-note', hasPageCitations(ch)
      ? L('Source: ' + sourceTitle(ch), 'المصدر: ' + sourceTitle(ch))
      : L('Chapter list is mapped to ' + sourceTitle(ch) + ', but these questions do not have page references yet.',
          'الفصول متوصلة بكتاب ' + sourceTitle(ch) + '، لكن الأسئلة دي لسه من غير أرقام صفحات.')));

    var list = el('div', 'q-chs');
    var all = el('button', 'q-ch all');
    all.type = 'button';
    all.appendChild(el('span', 'q-ch-name', L('All chapters', 'كل الفصول')));
    all.appendChild(el('span', 'q-ch-n', L('mix of ' + N, arNum(N) + ' مختلطة')));
    all.addEventListener('click', function(){ begin(name, null, ch); });
    list.appendChild(all);

    var lastUnit = null;
    ch.b.chapters.forEach(function(c){
      var unit = c.unit ? (isAr() ? (c.unit_ar || c.unit) : (c.unit_en || c.unit)) : '';
      if(unit && unit !== lastUnit){
        list.appendChild(el('div', 'q-ch-unit', unit));
        lastUnit = unit;
      }
      var b = el('button', 'q-ch');
      b.type = 'button';
      b.appendChild(el('span', 'q-ch-name', chName(c)));
      b.appendChild(el('span', 'q-ch-n', arNum((c.q || []).length)));
      b.addEventListener('click', function(){ begin(name, [c.id], ch); });
      list.appendChild(b);
    });
    m.appendChild(list);
  }

  function begin(name, ids, ch){
    ch = ch || chapterBank(name);
    var pool = ch ? buildChapterQuestions(ch, ids) : buildGeneral(name);
    if(!pool || !pool.length){ SD.toast(L('No questions for that chapter yet.', 'لسه مفيش أسئلة للفصل ده.')); return; }
    var general = ch ? null : bankFor(name);
    var lang = ch ? (ch.b.lang || 'en') : ((general && general.b.lang) || 'en');
    var qs = pool.map(function(item){
      var q = item.q;
      var opts = q.o.map(function(t, i){ return { t:t, ok:i === q.a }; });
      return { q:q.q, e:q.e, lesson:q.lesson_name || q.lessonName || q.l || '', lessonName:q.lesson_name || q.lessonName || '',
        page:q.page || null, source:q.source || (ch ? sourceTitle(ch) : (general ? fallbackTitle(name) : name)), ch:item.ch, opts:shuffle(opts) };
    });
    state = { mode:'quiz', subject:name, id: ch ? ch.id : (general || {}).id, lang:lang,
      source: ch ? sourceTitle(ch) : (general ? fallbackTitle(name) : name), isGeneral:!ch, book:ch,
      scope: ids, qs:qs, idx:0, correct:0, picked:-1, answered:false, saved:null, perChapter:{}, answeredCount:0, timed:false, wrong:[] };
    openOverlay();
    paint();
  }

  /* ---------- a session built from outside ----------
     The quick exam and the mistakes review bring their own question list and
     hand it here, so scoring, page references, the mistake record and the
     result page stay exactly the ones the level test uses. */
  function beginFrom(name, items, opts){
    opts = opts || {};
    if(!items || !items.length){ SD.toast(L('No questions for that yet.', 'لسه مفيش أسئلة لكده.')); return; }
    var qs = items.map(function(item){
      var q = item.q || {};
      var list = (q.o || []).map(function(t, i){ return { t:t, ok:i === q.a }; });
      if(opts.dropOne && list.length > 2){
        for(var d = 0; d < list.length; d++){ if(!list[d].ok){ list.splice(d, 1); break; } }
      }
      return { q:q.q, e:q.e, lesson:q.lesson_name || q.lessonName || q.l || '',
        lessonName:q.lesson_name || q.lessonName || '', page:q.page || null,
        source:q.source || opts.source || '', ch:item.ch || null,
        subject:item.subject || name, opts:shuffle(list) };
    });
    state = { mode:opts.mode || 'exam', subject:name, id:'', lang:opts.lang || 'en',
      source:opts.source || '', isGeneral:true, book:null, scope:null, qs:qs, idx:0, correct:0,
      picked:-1, answered:false, saved:null, perChapter:{}, answeredCount:0, wrong:[],
      timed:!!opts.seconds, deadline:opts.seconds ? Date.now() + opts.seconds * 1000 : 0, expired:false };
    openOverlay();
    paint();
    startTicker();
  }

  /* the exam generator and the review draw from here, so neither has to know
     how a chapter bank is shaped */
  function pool(name, ids){
    var ch = chapterBank(name);
    if(ch) return buildChapterQuestions(ch, ids);
    var g = bankFor(name);
    return g ? g.b.q.map(function(q){ return { q:q, ch:null }; }) : [];
  }

  /* ---------- the clock on a timed exam ---------- */
  var ticker = null;
  function mmss(){
    var s = Math.max(0, Math.round((state.deadline - Date.now()) / 1000));
    var m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  function counterText(){
    return L('Question ' + (state.idx + 1) + ' of ' + state.qs.length,
      'سؤال ' + arNum(state.idx + 1) + ' من ' + arNum(state.qs.length));
  }
  function stopTicker(){ if(ticker){ clearInterval(ticker); ticker = null; } }
  function startTicker(){
    stopTicker();
    if(!state || !state.timed) return;
    ticker = setInterval(function(){
      if(!state || !state.timed){ stopTicker(); return; }
      var left = state.deadline - Date.now(), node = SD.$('qTimer');
      if(node){
        node.textContent = counterText() + ' · ' + mmss();
        if(left < 60000) node.classList.add('low');
      }
      if(left <= 0){ stopTicker(); state.expired = true; finish(); }
    }, 500);
  }

  /* the source line of a question outside the level test: where it came from,
     its lesson and its page, and nothing about Ministry books */
  function ownNote(q, st){
    var bits = [q.source || st.source || ''];
    if(q.lesson) bits.push(L('Lesson ' + q.lesson, 'الدرس ' + q.lesson));
    if(q.page) bits.push(L('p. ' + q.page, 'ص ' + arNum(q.page)));
    return L('Source: ', 'المصدر: ') + bits.filter(Boolean).join(' · ');
  }

  /* every answered question, right or wrong, goes to the two records that
     care: the mistakes notebook and the points ledger */
  function recordAnswer(q, ok){
    if(SD.mistakes && SD.mistakes.record){
      var okIndex = 0;
      for(var i = 0; i < q.opts.length; i++){ if(q.opts[i].ok){ okIndex = i; break; } }
      SD.mistakes.record({
        subject: q.subject || state.subject,
        chapter: q.ch ? chName(q.ch) : '',
        chapterId: q.ch ? q.ch.id : '',
        lesson: q.lesson || '',
        page: q.page || null,
        source: q.source || state.source || '',
        lang: state.lang || 'en',
        q: q.q, e: q.e,
        opts: q.opts.map(function(o){ return o.t; }),
        okIndex: okIndex
      }, ok);
    }
    if(SD.game && SD.game.answer) SD.game.answer(ok);
  }

  function chapterKey(q){ return q.ch ? q.ch.id : ''; }
  function chapterLabel(q){ return q.ch ? chName(q.ch) : ''; }

  function answer(i){
    if(!state || state.answered) return;
    state.picked = i;
    state.answered = true;
    var q = state.qs[state.idx];
    var ok = !!(q.opts[i] && q.opts[i].ok);
    if(ok) state.correct++;
    state.answeredCount = (state.answeredCount || 0) + 1;
    if(!ok){
      var rightText = '';
      for(var z = 0; z < q.opts.length; z++){ if(q.opts[z].ok){ rightText = q.opts[z].t; break; } }
      (state.wrong || (state.wrong = [])).push({ q:q.q, e:q.e, page:q.page || null, lesson:q.lesson || '',
        right:rightText, picked:(q.opts[i] || {}).t || '' });
    }
    recordAnswer(q, ok);
    var k = chapterKey(q);
    if(k){
      var rec = state.perChapter[k] || (state.perChapter[k] = { name:chapterLabel(q), correct:0, total:0, pages:[] });
      rec.total++;
      if(q.page && rec.pages.indexOf(q.page) < 0) rec.pages.push(q.page);
      if(ok) rec.correct++;
    }
    paint();
  }

  function paint(){
    var m = SD.$('qModal');
    if(!m || !state) return;
    m.replaceChildren();
    if(state.idx >= state.qs.length){ finish(); return; }

    var q = state.qs[state.idx];
    modalHead(state.subject, counterText() + (state.timed ? ' · ' + mmss() : ''));
    m = SD.$('qModal');
    if(state.timed){ var cnt = m.querySelector('.q-count'); if(cnt) cnt.id = 'qTimer'; }

    var bar = el('div', 'q-bar'), fill = el('i');
    fill.style.width = Math.round((state.idx + (state.answered ? 1 : 0)) / state.qs.length * 100) + '%';
    bar.appendChild(fill);
    m.appendChild(bar);

    var chLab = q.ch ? chapterLabel(q) : '';
    if(chLab || q.lesson){
      m.appendChild(el('div', 'q-ch-tag', chLab + (chLab && q.lesson ? ' · ' : '') + (q.lesson ? L('Lesson ', 'الدرس ') + q.lesson : '')));
    }
    m.appendChild(el('div', 'q-source-note', state.mode === 'quiz' ? sourceNote(q, state.book, state.source) : ownNote(q, state)));

    var qDir = state.lang === 'ar' ? 'rtl' : 'ltr';
    var qt = el('p', 'q-text', q.q);
    qt.setAttribute('dir', qDir);
    m.appendChild(qt);

    var list = el('div', 'q-opts');
    var letters = LETTERS[state.lang === 'ar' ? 'ar' : 'en'];
    q.opts.forEach(function(op, i){
      var b = el('button', 'q-opt');
      b.type = 'button';
      b.setAttribute('dir', qDir);
      b.appendChild(el('span', 'q-let', letters[i] || ''));
      b.appendChild(el('span', 'q-lab', op.t));
      if(state.answered){
        b.disabled = true;
        if(op.ok) b.classList.add('right');
        else if(i === state.picked) b.classList.add('wrong');
      } else {
        b.addEventListener('click', function(){ answer(i); });
      }
      list.appendChild(b);
    });
    m.appendChild(list);

    if(state.answered){
      var ok = !!(q.opts[state.picked] && q.opts[state.picked].ok);
      var fb = el('div', 'q-fb ' + (ok ? 'ok' : 'no'));
      fb.appendChild(el('b', '', ok ? L('Correct', 'صح') : L('Not quite', 'مش صح')));
      fb.appendChild(el('span', '', ' ' + q.e));
      m.appendChild(fb);
      var foot = el('div', 'modal-foot');
      var right = el('div', 'q-right');
      var next = el('button', 'btn solid', state.idx === state.qs.length - 1 ? L('See my score', 'شوف النتيجة') : L('Next question', 'السؤال اللي بعده'));
      next.type = 'button';
      next.addEventListener('click', function(){ state.idx++; state.picked = -1; state.answered = false; paint(); });
      right.appendChild(next);
      foot.appendChild(right);
      m.appendChild(foot);
    }
  }

  function finish(){
    var m = SD.$('qModal');
    if(!m || !state) return;
    if(!state.saved){
      var before = levelOfSubject(state.subject);
      state.before = before;
      var chList = [];
      for(var k in state.perChapter){
        var r = state.perChapter[k];
        chList.push({ id:k, name:r.name, correct:r.correct, total:r.total, pages:(r.pages || []).slice().sort(function(a,b){return a-b;}) });
      }
      if(state.mode === 'review'){
        state.saved = { subject:state.subject, correct:state.correct, total:state.qs.length,
          pct:Math.round(state.correct / state.qs.length * 100), date:SD.iso(new Date()) };
      } else {
        state.saved = saveResult(state.subject, state.id, state.correct, state.qs.length, state.lang, chList, state.source, (SD.prefs && SD.prefs.get ? SD.prefs.get().track : ''));
      }
      state.after = levelOfSubject(state.subject);
      if(SD.intel && SD.intel.render) SD.intel.render();
      if(SD.game && SD.game.finished) SD.game.finished(state);
      if(SD.mistakes && SD.mistakes.refresh) SD.mistakes.refresh();
    }
    var rec = state.saved, before2 = state.before, after = state.after;
    m.replaceChildren();

    modalHead(state.subject, L('Result', 'النتيجة'));
    m = SD.$('qModal');

    var score = el('div', 'q-score');
    score.appendChild(el('div', 'q-big', L(rec.correct + ' / ' + rec.total, arNum(rec.correct) + ' من ' + arNum(rec.total))));
    score.appendChild(el('div', 'q-pct', L(rec.pct + '%', arNum(rec.pct) + '٪')));
    m.appendChild(score);

    var lv = el('div', 'q-level');
    if(state.mode === 'review') lv.hidden = true;
    var was = el('span', 'q-lv');
    was.appendChild(el('span', 'lbl', L('Level before', 'المستوى قبل')));
    was.appendChild(el('span', 'lv-badge' + (before2.level ? ' l' + before2.level : ''), before2.level ? arNum(before2.level) : '·'));
    lv.appendChild(was);
    lv.appendChild(el('span', 'q-arrow', '→'));
    var now = el('span', 'q-lv');
    now.appendChild(el('span', 'lbl', L('Now', 'دلوقتي')));
    now.appendChild(el('span', 'lv-badge' + (after.level ? ' l' + after.level : ''), after.level ? arNum(after.level) : '·'));
    lv.appendChild(now);
    m.appendChild(lv);

    var pct = rec.pct;
    var msg = pct >= 85 ? L('Strong grasp of this subject. Keep the level by staying on the sessions.', 'مستواك قوي في المادة دي. حافظ عليه بحصصك.')
      : pct >= 70 ? L('Solid. A couple of gaps to close, and the level follows.', 'مستوى كويس. فيه كام فجوة تتقفل والمستوى هيعلى.')
      : pct >= 55 ? L('Half the ground is there. Review what you missed and test again.', 'نص الطريق واضح. راجع اللي غلطت فيه واختبر تاني.')
      : L('Start with the basics: review the questions you missed, then take the test again.', 'ابدأ من الأساسيات: راجع الأسئلة اللي غلطت فيها وبعدها أعد الاختبار.');
    m.appendChild(el('p', 'q-msg', msg));

    if(state.wrong && state.wrong.length){
      var wbox = el('div', 'q-brk q-missed');
      wbox.appendChild(el('div', 'q-brk-h', L('What you missed', 'اللي غلطت فيه')));
      state.wrong.forEach(function(w){
        var line = el('div', 'q-miss');
        var qt = el('div', 'q-miss-q', w.q);
        qt.setAttribute('dir', state.lang === 'ar' ? 'rtl' : 'ltr');
        line.appendChild(qt);
        var r = el('div', 'q-miss-r');
        r.appendChild(el('b', '', L('Answer: ', 'الإجابة: ') + w.right));
        if(w.page) r.appendChild(el('span', 'q-miss-p', L('p. ' + w.page, 'ص ' + arNum(w.page))));
        else if(w.lesson) r.appendChild(el('span', 'q-miss-p', L('Lesson ' + w.lesson, 'الدرس ' + w.lesson)));
        line.appendChild(r);
        if(w.e){
          var ex = el('div', 'q-miss-e', w.e);
          ex.setAttribute('dir', state.lang === 'ar' ? 'rtl' : 'ltr');
          line.appendChild(ex);
        }
        wbox.appendChild(line);
      });
      m.appendChild(wbox);
    }
    if(state.mode === 'quiz') m.appendChild(el('p', 'q-source-note', sourceNote(null, state.book, state.source)));
    if(state.expired){
      var un = state.qs.length - (state.answeredCount || 0);
      m.appendChild(el('p', 'q-note', L('The clock ran out' + (un > 0 ? ' with ' + un + ' question' + (un === 1 ? '' : 's') + ' unanswered.' : '.'),
        'الوقت خلص' + (un > 0 ? ' وفاضل ' + arNum(un) + ' سؤال من غير إجابة.' : '.'))));
    }

    /* per-chapter breakdown: where the marks were lost */
    var rows = [];
    for(var kk in state.perChapter) rows.push(state.perChapter[kk]);
    if(rows.length){
      var box = el('div', 'q-brk');
      box.appendChild(el('div', 'q-brk-h', L('By chapter', 'بالفصول')));
      rows.sort(function(a, b){ return (a.correct / a.total) - (b.correct / b.total); });
      rows.forEach(function(r){
        var line = el('div', 'q-brk-row');
        line.appendChild(el('span', 'q-brk-n', r.name));
        line.appendChild(el('span', 'q-brk-v', arNum(r.correct) + ' / ' + arNum(r.total)));
        var pages = (r.pages || []).length ? L('p. ' + r.pages.join(', '), 'ص ' + arNum(r.pages.join('، ')))
          : L('no page references', 'من غير رقم صفحة');
        line.appendChild(el('span', 'q-brk-source', pages));
        var b2 = el('span', 'q-brk-bar');
        var i2 = el('i');
        i2.style.width = Math.round(r.correct / r.total * 100) + '%';
        if(r.correct === r.total) i2.className = 'full';
        else if(r.correct === 0) i2.className = 'zero';
        b2.appendChild(i2);
        line.appendChild(b2);
        box.appendChild(line);
      });
      m.appendChild(box);
    }

    if(state.mode !== 'review'){
      m.appendChild(el('p', 'q-note', L('Saved to your account, and the level in Student intelligence now includes it.',
        'اتسجلت في بياناتك، والمستوى في ذكاء الطالب بقى شاملها.')));
    } else {
      m.appendChild(el('p', 'q-note', L('A correct answer twice takes a question out of the notebook.',
        'الإجابة الصح مرتين بتطلع السؤال من دفتر الأخطاء.')));
    }

    var foot = el('div', 'modal-foot');
    var left = el('div', 'q-left');
    if(state.mode === 'quiz'){
      var again = el('button', 'btn quiet', L('Test again', 'اختبر تاني'));
      again.type = 'button';
      again.addEventListener('click', function(){ begin(state.subject, state.scope); });
      left.appendChild(again);
    }
    if(state.scope){
      var other = el('button', 'btn quiet', L('Other chapters', 'فصول تانية'));
      other.type = 'button';
      other.addEventListener('click', function(){ var n = state.subject; var ch = chapterBank(n); if(ch) paintPicker(n, ch); });
      left.appendChild(other);
    }
    foot.appendChild(left);
    var right = el('div', 'q-right');
    var done = el('button', 'btn solid', L('Done', 'تمام'));
    done.type = 'button';
    done.addEventListener('click', closeQuiz);
    right.appendChild(done);
    foot.appendChild(right);
    m.appendChild(foot);
  }

  SD.quizPanel = quizPanel;
  SD.startQuiz = startQuiz;

  /* the notebook writes its own count into the row above the subject list */
  var prevShow = SD.onShow;
  SD.onShow = function(id){
    if(prevShow) prevShow(id);
    if(id === 'intel' && SD.mistakes && SD.mistakes.refresh) SD.mistakes.refresh();
  };
})();
