"""Run on a disposable Android emulator; no live sharing, ads or payouts."""
import os
import json
from pathlib import Path
import re
import subprocess as sp
import time
import xml.etree.ElementTree as ET

OUT=Path('device-qa');OUT.mkdir(exist_ok=True)
PKG='com.marsx.pool'
ACT=PKG+'/com.marsx.pool.NetworkHomeActivity'
RES=Path('android/app/src/main/res')
def adb(*args):
    return sp.check_output(['adb',*args],text=True)
def launch():
    adb('shell','am','start','-W','-n',ACT)
    time.sleep(1)
def ui():
    adb('shell','uiautomator','dump','/sdcard/network-qa.xml')
    return ET.fromstring(adb('shell','cat','/sdcard/network-qa.xml'))
def textset(tree):
    return {n.get('text','') for n in tree.iter('node')}
def tap(label,scroll=False):
    # Scan forward to the page bottom, then backwards. Alternating scrolls
    # on every attempt can oscillate around the middle of a long disclosure page.
    for direction in ([1, -1] if scroll else [0]):
        for attempt in range(18 if scroll else 8):
            for n in ui().iter('node'):
                if n.get('text','').casefold()==label.casefold() or n.get('content-desc','').casefold()==label.casefold():
                    x1,y1,x2,y2=map(int,re.findall(r'\d+',n.get('bounds')))
                    if x2>x1 and y2>y1:
                        adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2))
                        time.sleep(.5)
                        return
            if scroll:
                start,end=(1600,450) if direction==1 else (450,1600)
                adb('shell','input','swipe','540',str(start),'540',str(end),'250')
            else:
                time.sleep(.25)
    (OUT/'missing-control.xml').write_bytes(ET.tostring(ui(),encoding='utf-8'))
    shot('missing-control')
    (OUT/'android-runtime.log').write_text(adb('logcat','-d','-s','AndroidRuntime:E'))
    raise AssertionError('Control not found after full-page scan: '+label)
def strings(code):
    folder='values-'+code.replace('-','-r')
    data={}
    for path in (RES/folder).glob('*.xml'):
        for n in ET.parse(path).getroot().findall('string'):
            value=''.join(n.itertext()).strip('"')
            data[n.get('name')]=value.replace('\\n','\n').replace("\\'","'").replace('\\"','"')
    return data
def set_locale(code):
    adb('shell','am','force-stop',PKG)
    content='<map><string name="ui_language">'+code+'</string></map>'
    path=OUT/'locale.xml';path.write_text(content)
    adb('push',str(path),'/data/local/tmp/network-locale.xml')
    adb('shell','run-as',PKG,'mkdir','-p','shared_prefs')
    adb('shell','run-as',PKG,'cp','/data/local/tmp/network-locale.xml','shared_prefs/network_consent_v1.xml')
    if API >= 33:
        adb('shell','cmd','locale','set-app-locales',PKG,'--user','0','--locales',code)
    launch()
def shot(name):
    with (OUT/(name+'.png')).open('wb') as f:sp.run(['adb','exec-out','screencap','-p'],stdout=f,check=True)
API=int(adb('shell','getprop','ro.build.version.sdk').strip())
report={'device':f'Android emulator API {API}','physical_device':False,'source_app_version':20,'checks':{}}
try:
    assert API in (26,33)
    adb('shell','wm','size','1080x1920');adb('shell','wm','density','420')
    private_phone = os.environ.get('MARSX_QA_VARIANT') == 'privatePilot'
    variant = 'privatePilot' if private_phone else 'debug'
    adb('install','-r',f'android/app/build/outputs/apk/{variant}/app-{variant}.apk')
    if private_phone and API >= 33:
        adb('shell','pm','grant',PKG,'android.permission.POST_NOTIFICATIONS')
    report['checks'][f'Android API {API} install']='PASS'
    codes=[n.text for n in ET.parse(RES/'values/network_languages.xml').getroot().find("string-array[@name='network_language_codes']")]
    for code in codes:
        set_locale(code)
        tree=ui(); expected=strings(code)['nui_47']
        assert expected in textset(tree),(code,expected,textset(tree))
        (OUT/(code+'-home.xml')).write_bytes(ET.tostring(tree,encoding='utf-8'))
        shot(code+'-home')
        report['checks']['localized launcher '+code]='PASS'
    set_locale('en');en=strings('en')
    tap(en['nui_47']);tap(en['nui_15'])
    assert en['nui_46'] in textset(ui())
    tap(en['nui_46']);assert en['nui_47'] in textset(ui())
    report['checks']['consent grant and opt-out']='PASS'

    # A normal user must never see a provider SDK-key field or old beta UI.
    proxy=strings('en')
    tap(proxy['psx_acknowledgement'],scroll=True)
    visible=ui()
    assert not any(n.get('class','').endswith('EditText') for n in visible.iter('node')), 'Unexpected SDK key input'
    assert all('0.9.0-beta' not in item for item in textset(visible))
    report['checks']['SDK-keyless Network v20 page, no legacy beta']='PASS'
    prefs_xml=adb('shell','run-as',PKG,'cat','shared_prefs/network_consent_v1.xml')
    assert 'name="psx_read_notice_v1" value="true"' in prefs_xml, prefs_xml
    if private_phone:
        tap(en['nui_47'],scroll=True)
        tap(en['nui_15'])
        tap(proxy['psx_pilot_start'],scroll=True)
        tap(proxy['psx_pilot_start'])
        assert 'PeerProxyService' not in adb('shell','dumpsys','activity','services',PKG)
        report['checks']['Unprovisioned confirmed Start leaves relay off']='PASS'
    tap(proxy['psx_stop_revoke'],scroll=True)
    prefs_xml=adb('shell','run-as',PKG,'cat','shared_prefs/network_consent_v1.xml')
    assert 'name="psx_read_notice_v1" value="false"' in prefs_xml, prefs_xml
    assert 'name="consented" value="false"' in prefs_xml, prefs_xml
    report['checks']['same-page Proxies.sx disclosure and revoke']='PASS'
    # The live public network button is on the same single scroll page.
    tap(proxy['psx_live_refresh'],scroll=True)
    assert proxy['psx_live_scope'] in textset(ui())
    report['checks']['same-page GLOBAL live network refresh control']='PASS'
    shot('en-global-live-network')
    shot('en-proxy-off')

    shot('en-home')
    tap(en['nui_33'],scroll=True)
    assert any(n.get('text')=='English' and n.get('checked')=='true' for n in ui().iter('node'))
    shot('en-language-picker')
    tap('Türkçe',scroll=True)
    adb('shell','am','force-stop',PKG);launch()
    assert strings('tr')['nui_47'] in textset(ui())
    prefs=adb('shell','run-as',PKG,'cat','shared_prefs/network_consent_v1.xml')
    assert 'ui_language' in prefs and '>tr<' in prefs
    report['checks']['language picker and process restart persistence']='PASS'
    if API >= 33:
        # System selection must override a different saved in-app preference.
        adb('shell','cmd','locale','set-app-locales',PKG,'--user','0','--locales','fr')
        adb('shell','am','force-stop',PKG);launch()
        assert strings('fr')['nui_47'] in textset(ui())
        report['checks']['Android Settings overrides saved picker language']='PASS'
    set_locale('en')
    for _ in range(4):adb('shell','input','swipe','540','1600','540','450','350')
    shot('en-settings-ads-off')
    report['checks']['test ads initially off']='PASS' if 'Test ads are off' in ' '.join(textset(ui())) else 'NOT_ASSERTED'
    logs=adb('logcat','-d','-s','AndroidRuntime:E')
    (OUT/'android-runtime.log').write_text(logs)
    assert 'FATAL EXCEPTION' not in logs
    report['checks']['no launcher crash']='PASS'
finally:
    (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
