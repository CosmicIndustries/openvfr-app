#!/usr/bin/env python3
# Per-mapping memory of the running app on a USB device (adb). Needs a DEBUGGABLE build: run-as reads /proc/PID/smaps.
# Set ANDROID_SERIAL to the device serial. Usage: android-smaps.py [rows]
import subprocess,sys,re,collections
S=__import__('os').environ.get('ANDROID_SERIAL', '')
pid=subprocess.run(['adb','-s',S,'shell','pidof','org.openvfr.app'],capture_output=True,text=True).stdout.strip()
txt=subprocess.run(['adb','-s',S,'shell',f'run-as org.openvfr.app cat /proc/{pid}/smaps'],capture_output=True,text=True).stdout
agg=collections.defaultdict(lambda:[0,0,0,0]); cur=None
for l in txt.splitlines():
    m=re.match(r'^[0-9a-f]+-[0-9a-f]+ (\S+) \S+ \S+ \S+\s*(.*)$',l)
    if m:
        name=m.group(2).strip() or '[anon]'
        name=re.sub(r'/data/app/[^/]+/[^/]+/','APP/',name)
        name=re.sub(r':\d+$','',name)
        if name.startswith('/data/data') or name.startswith('/data/user'): name='appdata:'+name.split('/')[-1][:40]
        cur=name; agg[cur][3]+=1; continue
    for k,i in (('Pss:',0),('Private_Dirty:',1),('Swap:',2)):
        if l.startswith(k) and cur: agg[cur][i]+=int(l.split()[1])
tot=sum(v[0] for v in agg.values())
print(f'total PSS {tot/1024:.0f} MB  (swap {sum(v[2] for v in agg.values())/1024:.0f} MB)')
for n,v in sorted(agg.items(),key=lambda x:-x[1][0])[:int(sys.argv[1]) if len(sys.argv)>1 else 18]:
    print(f'{v[0]/1024:7.1f} MB pss {v[1]/1024:7.1f} dirty {v[2]/1024:6.1f} swap {v[3]:5d} maps  {n[:70]}')
