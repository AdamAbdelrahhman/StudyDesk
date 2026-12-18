import datetime as dt
import json
import pathlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET

APP = 'com.adamabdelrahhman.studydesk'
TITLE = 'Published APK alarm check'

def adb(*args, check=True):
    result = subprocess.run(['adb', *map(str,args)], capture_output=True, text=True, timeout=45)
    if check and result.returncode:
        raise RuntimeError(f'adb {args}: {result.stderr} {result.stdout}')
    return result.stdout.strip()

def capture(file):
    pathlib.Path(file).write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p'],timeout=20))

def nodes():
    adb('shell','uiautomator','dump','/sdcard/studydesk-published.xml')
    source=adb('shell','cat','/sdcard/studydesk-published.xml')
    return [n.attrib for n in ET.fromstring(source).iter('node')]

def ident(n):
    return n.get('resource-id','').rsplit('/',1)[-1]

def click(n):
    x,y,x2,y2 = map(int,re.findall(r'\d+',n['bounds']))
    if x2<=x or y2<=y: raise RuntimeError(f'Inactive UI control: {n}')
    adb('shell','input','tap',(x+x2)//2,(y+y2)//2)
    print('Tapped:',n.get('text') or n.get('content-desc') or ident(n), flush=True)
    time.sleep(.6)

def scroll():
    adb('shell','input','swipe',360,1270,360,560,340)
    time.sleep(.4)

def find(predicate,label,tries=6,scan=False):
    for attempt in range(tries):
        items=nodes()
        hit=next((n for n in items if predicate(n) and re.search(r'\[\d+,\d+\]\[\d+,\d+\]',n.get('bounds',''))),None)
        if hit: return hit
        if scan and attempt%2==0: scroll()
        else: time.sleep(.8)
    print('Visible labels:',[n.get('text') or n.get('content-desc') or ident(n) for n in items if n.get('text') or n.get('content-desc') or ident(n)],flush=True)
    raise RuntimeError('Could not locate '+label)

def by_text(text,*ids,scan=False):
    pat=re.compile(text,re.I)
    return find(lambda n: ident(n) in ids or any(pat.search(n.get(k,'')) for k in ('text','content-desc')),text,scan=scan)

def go():
    assert 'Success' in adb('install','-r','published.apk')
    assert 'Success' in adb('shell','pm','clear',APP), 'could not reset the isolated test workspace'
    adb('shell','wm','size','720x1560'); adb('shell','wm','density','320')
    adb('shell','pm','grant',APP,'android.permission.POST_NOTIFICATIONS')
    adb('shell','cmd','appops','set',APP,'SCHEDULE_EXACT_ALARM','allow')
    launcher=adb('shell','cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER',APP).splitlines()[-1]
    assert launcher.startswith(APP+'/'),launcher
    start=adb('shell','am','start','-W','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-n',launcher)
    assert 'Status: ok' in start,start
    click(by_text(r'Continue without an account','glGuest'))
    click(by_text(r'^Calendar$', 'nav-calendar'))
    click(by_text(r'Import schedule','importBtn'))
    # Emulator runs in UTC. Add a lesson 13 minutes out; ten-minute lead = wait about 3 min.
    now=int(adb('shell','date','+%s')); zone=adb('shell','getprop','persist.sys.timezone')
    assert zone in {'','UTC','Etc/UTC','GMT','Etc/GMT'},f'unexpected emulator timezone: {zone}'
    lesson=dt.datetime.fromtimestamp(now,dt.timezone.utc).replace(second=0,microsecond=0)+dt.timedelta(minutes=13)
    start_time=lesson.strftime('%H:%M'); alarm=int((lesson-dt.timedelta(minutes=10)).timestamp())
    box=find(lambda n: ident(n)=='impText' or n.get('class')=='android.widget.EditText','schedule CSV field')
    click(box)
    csv=lesson.strftime('%Y-%m-%d,%H:%M')+',30,Physics,Published%sAPK%salarm%scheck'
    assert re.fullmatch(r'[A-Za-z0-9,:\-%]+',csv)
    adb('shell','input','text',csv)
    # Return from the keyboard so the append/confirm controls stay visible.
    ime=adb('shell','dumpsys','input_method')
    if 'mInputShown=true' in ime or 'mShowRequested=true' in ime:
        adb('shell','input','keyevent','KEYCODE_BACK')
    append=by_text(r'Add to the lessons already', 'impAppend',scan=True)
    if append.get('checked')!='true': click(append)
    click(by_text(r'^Add 1 lesson$',scan=True))
    click(by_text(r'^Settings$', 'profileBtn'))
    click(by_text(r'^Reminders(?:\b|$)', 'sdPrefRemind'))
    click(by_text(r'^Before each lesson', 'sdLessonToggle',scan=True))
    click(by_text(r'^10 min$',scan=True))
    click(by_text(r'^Bell$',scan=True))
    by_text(r'Scheduled for the next 14 days:\s*1(?:\D|$)',scan=True)
    state=adb('shell','dumpsys','notification','--noredact')
    sound=f'android.resource://{APP}/raw/studydesk_bell'
    assert any('sd_lesson_bell_v1' in row and sound in row for row in state.splitlines()), 'Bell channel did not reference its bundled raw sound'
    print('Bell channel uses',sound,flush=True)
    capture('published-settings.png')
    adb('shell','input','keyevent','KEYCODE_HOME')
    time.sleep(1)
    adb('shell','am','kill',APP)
    time.sleep(1)
    pid=adb('shell','pidof',APP,check=False)
    assert not pid,f'app process did not exit after Home and background kill: {pid}'
    adb('shell','svc','wifi','disable'); adb('shell','svc','data','disable')
    assert adb('shell','settings','get','global','wifi_on')=='0'
    assert adb('shell','settings','get','global','mobile_data')=='0'
    assert int(adb('shell','date','+%s')) < alarm-3, 'setup missed the alarm time'
    print('App process stopped before the alarm; Wi-Fi and mobile data off.',flush=True)
    time.sleep(max(0,alarm-int(adb('shell','date','+%s'))+5))
    state=adb('shell','dumpsys','notification','--noredact')
    assert TITLE in state and 'Starts at '+start_time in state and '10 min to go' in state,'expected timed notification did not appear'
    adb('shell','cmd','statusbar','expand-notifications')
    time.sleep(2)
    capture('published-offline-notification.png')
    pathlib.Path('published-qa-evidence.json').write_text(json.dumps({'appId':APP,'versionName':'1.4','versionCode':5,'title':TITLE,'lessonTimeUtc':start_time,'alarmAtUtc':dt.datetime.fromtimestamp(alarm,dt.timezone.utc).isoformat(),'bellAsset':sound,'wifi':'off','mobileData':'off','appProcessStoppedBeforeAlarm':True},indent=2))
    print('PASS: published 1.4 APK delivered the lesson notification while closed and offline.',flush=True)

try:
    go()
except Exception:
    try:
        capture('published-qa-failure.png')
        pathlib.Path('published-qa-log.txt').write_text(adb('logcat','-d','-t','1500','-v','brief'))
    finally:
        raise
