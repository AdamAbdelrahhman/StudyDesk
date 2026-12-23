/* StudyDesk on-device lesson reminder planning. No network calls. */
(function(root){
  'use strict';
  var MIN_ID = 0x53000000, MAX_ID = 0x53ffffff;
  var LEADS = [10, 15, 30];
  var SOUNDS = [
    {id:'sd_lesson_system_v1', en:'System default', ar:'صوت النظام'},
    {id:'sd_lesson_chime_v1', asset:'studydesk_chime.wav', en:'Chime', ar:'رنة'},
    {id:'sd_lesson_bell_v1', asset:'studydesk_bell.wav', en:'Bell', ar:'جرس'}
  ];
  function cleanText(v){ return String(v || '').trim().replace(/\s+/g,' ').slice(0,120); }
  function normalise(p){
    p = p || {};
    return {
      enabled:p.enabled === true,
      lead:LEADS.indexOf(p.lead) >= 0 ? p.lead : 15,
      sound:SOUNDS.some(function(x){return x.id===p.sound;}) ? p.sound : SOUNDS[0].id,
      muted:Array.isArray(p.muted) ? Array.from(new Set(p.muted.map(cleanText).filter(Boolean))).slice(0,100) : []
    };
  }
  function lessonDate(x){
    var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(x.date || ''), t=/^(\d{1,2}):(\d{2})$/.exec(x.start || '');
    if(!m || !t || +t[1]>23 || +t[2]>59) return null;
    var d=new Date(+m[1],+m[2]-1,+m[3],+t[1],+t[2]);
    return d.getFullYear()===+m[1] && d.getMonth()===+m[2]-1 && d.getDate()===+m[3] && d.getHours()===+t[1] ? d : null;
  }
  function hash(v){
    var h=0x811c9dc5;
    for(var i=0;i<v.length;i++) h=Math.imul(h^v.charCodeAt(i),0x01000193);
    return h >>> 0;
  }
  function ours(id){ return Number.isInteger(id) && id>=MIN_ID && id<=MAX_ID; }
  function plan(rows, prefs, lang, now, channelId){
    var p=normalise(prefs);
    if(!p.enabled || !Array.isArray(rows)) return [];
    now = now || new Date();
    /* 30 days, not 14: a phone that is not opened for a while still has its
       reminders, and re-planning on every launch simply extends the window. */
    var end=new Date(+now); end.setDate(end.getDate()+30);
    var seen=new Set(), ids=new Set(), ar=lang==='ar';
    return rows.map(function(row){
      if(!row || row.cancelled || row.canceled || row.dayOff || /^(cancelled|canceled|day[-_ ]?off)$/i.test(row.status || '')) return null;
      var d=lessonDate(row), subject=cleanText(row.subject), name=cleanText(row.title) || subject || (ar?'حصة':'Lesson');
      var alarm=d&&new Date(+d-p.lead*60000);
      if(!d || +alarm<=+now+1000 || +d>+end || p.muted.includes(subject || name)) return null;
      var key=String(+d)+'|'+subject+'|'+name;
      return {d:d, alarm:alarm, name:name, subject:subject, key:key};
    }).filter(Boolean).sort(function(a,b){return (+a.d-+b.d) || a.key.localeCompare(b.key);}).filter(function(x){
      if(seen.has(x.key)) return false;
      seen.add(x.key); return true;
    }).map(function(x){
      var id=MIN_ID+(hash(x.key)&0xffffff);
      while(ids.has(id)) id=id===MAX_ID?MIN_ID:id+1;
      ids.add(id);
      var at=x.d.toLocaleTimeString(ar?'ar-EG':'en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      return {
        id:id, title:x.name, body:ar?'الساعة '+at+' · فاضل '+p.lead+' دقيقة'+(x.subject&&x.subject!==x.name?' · '+x.subject:'')
          : 'Starts at '+at+' · '+p.lead+' min to go'+(x.subject&&x.subject!==x.name?' · '+x.subject:''),
        channelId:channelId || p.sound, schedule:{at:x.alarm,allowWhileIdle:true},
        extra:{source:'lesson',startsAt:x.d.toISOString()}
      };
    });
  }
  var api={LEADS:LEADS,SOUNDS:SOUNDS,cleanText:cleanText,normalise:normalise,lessonDate:lessonDate,ours:ours,plan:plan};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else root.SDLessons=api;
})(typeof window!=='undefined' ? window : globalThis);
