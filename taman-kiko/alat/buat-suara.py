import re,json,ctypes as C,subprocess,os,array,wave,io,sys
from concurrent.futures import ThreadPoolExecutor
# Membuat ulang suara.mp3 dan suara.json setelah kalimat di index.html berubah.
# Perlu: pip install espeakng-loader, node, ffmpeg. Jalankan: python3 alat/buat-suara.py
import espeakng_loader
D=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))+'/'
h=open(D+'index.html').read()
js=r'''const h=require('fs').readFileSync(process.argv[1],'utf8');const g=n=>eval('('+h.match(new RegExp('(?:const |,)'+n+'=([\\[{][\\s\\S]*?[\\]}]);?(?:\\n|,[A-Z]+=)'))[1]+')');
const cap=s=>s[0].toUpperCase()+s.slice(1),A=g('ANG'),W=['merah','kuning','biru','hijau','oranye','ungu'],S=new Set(),a=(...x)=>x.forEach(y=>S.add(y));
const HW=g('HEWAN'),KT=g('KATA');a(...g('PUJI'));g('AJAK').forEach(x=>a('Kiko mengantuk. Istirahat dulu, ya. '+x));A.slice(1).forEach((n,i)=>{a(n,`Itu ${n}. Hitung titik merahnya, yuk!`,`Ya, ${n} pisang! Terima kasih!`);if(i<3)a(`Kiko lapar! Beri Kiko ${n} pisang.`,`${cap(n)} pisang! Terima kasih!`)});
W.forEach(k=>{a(cap(k)+'!',`Pecahkan balon warna ${k} saja!`);W.forEach(t=>t!==k&&a(`Itu ${k}. Cari yang ${t}!`))});
for(const k in HW)a(HW[k],`${cap(k)}. ${HW[k]}`,`Itu ${k}. Dengarkan lagi, ya.`,`Benar, ${k}!`);
for(const m of h.matchAll(/\{o:'\w+',t:'([^']+)',m:'(\w+)',e:'([^']+)'/g))a(m[1],m[3]);for(const m of h.matchAll(/\{t:'([^']+)',a:\w+,tool:'\w+',e:'([^']+)'/g))a(m[1],m[2]);
['senang','sedih','marah','takut','kaget'].forEach(m=>a(`Itu wajah ${m}. Coba lagi, ya.`));a('apel','pisang','bola','ikan','mobil','bunga','kupu-kupu','payung','bulan','topi','Besar!','Kecil!');['lingkaran','persegi','segitiga','bintang'].forEach(k=>a(cap(k)+'!'));
[['lebah','bunga'],['mobil','rumah'],['kupu-kupu','bunga'],['lebah','matahari']].forEach(([x,y])=>a(`Antar ${x} ke ${y}. Ikuti jalannya!`,`Mulai dari ${x}, ya.`));
for(const k in KT){const w=KT[k],f=k==='kupu'?'kupu-kupu':k;a(...w,`Ini ${f}.${w.length>1?' '+cap(w.join(', '))+'.':''} Pukul gendangnya, ya!`,`${cap(f)}! ${cap(A[w.length])} tepukan.`)}
/* kalimat tetap: ambil semua string di dalam ask/say/done/no: */
for(const m of h.matchAll(/(?:ask|say|done)\(([^\n]*?)\)/g))for(const q of m[1].matchAll(/'([^'\n]{4,})'/g))a(q[1]);
for(const m of h.matchAll(/'((?:Hihihi|Halo|Aku suka|Lihat urutan|Coba lagi|Hmm|Kiko lapar!)[^']*)'/g))a(m[1]);
console.log(JSON.stringify([...S].filter(x=>!x.includes('cap1(')&&!/^(kupu|mobil,|ukuran)$/.test(x))))'''
T=json.loads(subprocess.check_output(['node','-e',js,D+'index.html']))
R=os.path.dirname(espeakng_loader.__file__);L=C.CDLL(R+'/libespeak-ng.so');pcm=array.array('h')
CB=C.CFUNCTYPE(C.c_int,C.POINTER(C.c_short),C.c_int,C.c_void_p)
@CB
def cb(w,n,e):
    if w and n>0:pcm.extend(w[:n])
    return 0
rate=L.espeak_Initialize(1,0,R.encode(),0);L.espeak_SetSynthCallback(cb)
print('voice',L.espeak_SetVoiceByName(b'id+'+(sys.argv[1] if len(sys.argv)>1 else 'Annie').encode()),rate)
for k,v in((1,128),(3,62),(4,70)):L.espeak_SetParameter(k,v,0)
def synth(t):
    global pcm;pcm=array.array('h');b=t.replace('…','.').encode()+b'\0';L.espeak_Synth(b,len(b),0,1,0,1,None,None);L.espeak_Synchronize();return pcm.tobytes()
def enc(b):return subprocess.run(['ffmpeg','-v','error','-f','s16le','-ar',str(rate),'-ac','1','-i','-','-af','loudnorm=I=-15:TP=-1.5,lowpass=f=7500,aresample=22050','-c:a','libmp3lame','-b:a','32k','-write_xing','0','-id3v2_version','0','-f','mp3','-'],input=b,stdout=subprocess.PIPE,check=True).stdout
raw=[synth(t) for t in T]
with ThreadPoolExecutor(4) as p:out=list(p.map(enc,raw))
m={};o=0
for t,b in zip(T,out):m[t]=[o,len(b)];o+=len(b)
open(D+'suara.mp3','wb').write(b''.join(out));json.dump(m,open(D+'suara.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(T),'kalimat',o//1024,'KB','terpendek',min((len(r)/2/rate,t) for r,t in zip(raw,T)))
