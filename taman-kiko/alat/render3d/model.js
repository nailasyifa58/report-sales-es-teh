// Model 3D Taman Main Kiko. Koordinat memakai satuan SVG 200x200 (y ke bawah), z ke arah penonton.
import * as T from 'three';
import {SVGLoader} from 'three/addons/loaders/SVGLoader.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

let G,cx=100,cy=100,ox=0,oy=0;
const X=x=>(x+ox-cx)/100,Y=y=>(cy-y-oy)/100,Z=z=>z/100;
const mt=(c,o={})=>new T.MeshPhysicalMaterial({color:c,roughness:o.r??.45,clearcoat:o.cc??.35,clearcoatRoughness:.3,metalness:o.m||0,sheen:.25,sheenRoughness:.6,sheenColor:new T.Color(c),envMapIntensity:.6,transparent:!!o.a,opacity:o.a||1,emissive:o.e||'#000'});
const add=(g,c,o={})=>{const m=new T.Mesh(g,mt(c,o));m.castShadow=!o.ns;m.receiveShadow=true;G.add(m);return m};
const ball=(x,y,z,rx,ry,rz,c,o={})=>{const m=add(new T.SphereGeometry(1,64,40),c,o);m.scale.set(rx/100,ry/100,rz/100);m.position.set(X(x),Y(y),Z(z));m.rotation.z=o.rot||0;m.rotation.x=o.rx||0;return m};
const rb=(x,y,z,w,h,d,rad,c,o={})=>{const m=add(new RoundedBoxGeometry(w/100,h/100,d/100,6,Math.min(rad,w/2.01,h/2.01,d/2.01)/100),c,o);m.position.set(X(x),Y(y),Z(z));m.rotation.set(o.rx||0,o.ry||0,o.rot||0);return m};
const V3=p=>new T.Vector3(X(p[0]),Y(p[1]),Z(p[2]||0));
// tabung yang bisa menipis
function tap(pts,r,c,o={}){const cv=new T.CatmullRomCurve3(pts.map(V3)),n=40,k=20,g=new T.TubeGeometry(cv,n,1,k),P=g.attributes.position,f=typeof r==='function'?r:()=>r,q=new T.Vector3(),v=new T.Vector3();
  for(let i=0;i<=n;i++){cv.getPointAt(i/n,q);const s=f(i/n)/100;for(let j=0;j<=k;j++){const a=i*(k+1)+j;v.fromBufferAttribute(P,a).sub(q).multiplyScalar(s).add(q);P.setXYZ(a,v.x,v.y,v.z)}}
  g.computeVertexNormals();const N=g.attributes.normal;for(let i=0;i<=n;i++){const a=i*(k+1),b=a+k;v.fromBufferAttribute(N,a).add(q.fromBufferAttribute(N,b)).normalize();N.setXYZ(a,v.x,v.y,v.z);N.setXYZ(b,v.x,v.y,v.z)}
  const m=add(g,c,o),e=[pts[0],pts.at(-1)];[0,1].forEach(i=>{const s=f(i);ball(e[i][0],e[i][1],e[i][2]||0,s,s,s,c,o)});return m}
const shapes=d=>new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths[0];
// bentuk datar yang ditebalkan dan dibulatkan tepinya
function ext(d,z,dep,bev,c,o={}){const s=shapes(d).toShapes(true);let g=new T.ExtrudeGeometry(s,{depth:Math.max(.1,dep-2*bev),bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev*(o.bs??.8),bevelOffset:-bev*(o.bs??.8),bevelSegments:8,curveSegments:24});
  g.translate(0,0,-(dep-2*bev)/2);if(g.index)g=g.toNonIndexed();const p=g.attributes.position.array;for(let i=0;i<p.length;i+=9)for(let k=0;k<3;k++){const t=p[i+3+k];p[i+3+k]=p[i+6+k];p[i+6+k]=t}
  for(let i=0;i<p.length;i+=3){p[i]=X(p[i]);p[i+1]=Y(p[i+1]);p[i+2]=Z(p[i+2]+z)}
  g.deleteAttribute('uv');g.deleteAttribute('normal');g=toCreasedNormals(g,.7);return add(g,c,o)}
const circ=(x,y,r)=>`M${x-r} ${y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0z`;
const disc=(x,y,z,r,dep,c,o)=>ext(circ(x,y,r),z,dep,Math.min(dep*.45,o?.b??6),c,o);
const lathe=(x,y,z,pts,c,o={})=>{pts=[...pts].reverse();const cv=new T.SplineCurve(pts.map(p=>new T.Vector2(Math.max(0,p[0])/100,-p[1]/100)));const m=add(new T.LatheGeometry(o.hard?pts.map(p=>new T.Vector2(p[0]/100,-p[1]/100)):cv.getPoints(80),80),c,o);m.material.side=T.DoubleSide;m.position.set(X(x),Y(y),Z(z));m.rotation.x=o.rx||0;return m};
const tor=(x,y,z,R,r,c,o={})=>{const m=add(new T.TorusGeometry(R/100,r/100,24,80),c,o);m.position.set(X(x),Y(y),Z(z));m.rotation.set(o.rx||0,o.ry||0,0);m.scale.set(o.sx||1,o.sy||1,1);return m};
const cyl=(x,y,z,r,h,c,o={})=>{const m=add(new T.CylinderGeometry(r/100,(o.r2??r)/100,h/100,64),c,o);m.position.set(X(x),Y(y),Z(z));m.rotation.set(o.rx||0,0,o.rot||0);return m};
// gambar yang menempel mengikuti permukaan
function dec(m,draw,o={}){G.updateMatrixWorld(true);const W=1600,cv=document.createElement('canvas');cv.width=cv.height=W;const x=cv.getContext('2d'),k=W/320;x.setTransform(k,0,0,k,(1.6+(ox-cx)/100)*W/3.2,(1.6+(oy-cy)/100)*W/3.2);x.lineCap=x.lineJoin='round';draw(x);
  let g=m.geometry.clone();if(g.index)g=g.toNonIndexed();g.applyMatrix4(m.matrixWorld);const P=g.attributes.position,N=g.attributes.normal,p=[],n=[],u=[];
  for(let i=0;i<P.count;i+=3){if(N.getZ(i)+N.getZ(i+1)+N.getZ(i+2)<.1)continue;for(let j=i;j<i+3;j++){const a=P.getX(j)+N.getX(j)*.004,b=P.getY(j)+N.getY(j)*.004;p.push(a,b,P.getZ(j)+N.getZ(j)*.004);n.push(N.getX(j),N.getY(j),N.getZ(j));u.push((a+1.6)/3.2,(b+1.6)/3.2)}}
  g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('normal',new T.Float32BufferAttribute(n,3));g.setAttribute('uv',new T.Float32BufferAttribute(u,2));
  const t=new T.CanvasTexture(cv);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;const mm=mt('#fff',o);mm.sheen=0;mm.map=t;mm.transparent=true;mm.depthWrite=false;mm.polygonOffset=true;mm.polygonOffsetFactor=-2;const q=new T.Mesh(g,mm);q.receiveShadow=true;q.userData.dec=1;G.add(q);return q}
const fl=(x,d,c)=>{x.fillStyle=c;x.fill(new Path2D(d))},st=(x,d,c,w)=>{x.strokeStyle=c;x.lineWidth=w;x.stroke(new Path2D(d))};
const ray=new T.Raycaster();
const front=(x,y)=>{G.updateMatrixWorld(true);ray.set(new T.Vector3(X(x),Y(y),9),new T.Vector3(0,0,-1));const h=ray.intersectObjects(G.children.filter(m=>!m.userData.dec),false)[0];return h?h.point.z*100:0};
// garis timbul mengikuti permukaan
const line=(d,c='#2b1a12',w=6,lift=0)=>shapes(d).subPaths.forEach(s=>{const q=s.getPoints(10).filter((p,i,a)=>!i||p.distanceTo(a[i-1])>.6);const z=q.map(p=>front(p.x,p.y));tap(q.map((p,i)=>[p.x,p.y,z[i]+lift]),w/2,c)});
const DK='#22130d';
const eye=(x,y,r=10,dz=0)=>{const z=front(x,y)+dz;ball(x,y,z-r*.1,r,r*1.12,r*.6,DK,{r:.12,cc:1});ball(x-r*.32,y-r*.42,z+r*.36,r*.34,r*.36,r*.2,'#fff',{e:'#999',ns:1})};
const eyes=(a,b,y,r)=>{eye(a,y,r);eye(b,y,r)};
const wide=(x,y,R,r)=>{const z=front(x,y);ball(x,y,z-R*.25,R,R*1.05,R*.6,'#fff');eye(x,y,r)};
const blush=(m,l,c='#ff7d6b')=>dec(m,x=>l.forEach(([a,b,r=13])=>{const g=x.createRadialGradient(a,b,0,a,b,r);g.addColorStop(0,c+'cc');g.addColorStop(.55,c+'99');g.addColorStop(1,c+'00');x.fillStyle=g;x.fillRect(a-r,b-r,2*r,2*r)}));
const smile=(m,d,tongue)=>dec(m,x=>{x.save();x.clip(new Path2D(d));fl(x,d,'#6d1714');fl(x,tongue,'#ff7a72');x.restore()});

// Kiko: bayi orangutan. Kepala besar, mata besar dan rendah, pipi tembam, moncong mungil.
const OR='#ff9238',OD='#f07a22',PC='#ffe2c0',BR='#a8521c';
const MC='#f5bd92';
// mata polos: hitam besar, lengkung cokelat hangat di bawah, tiga kilau
const mata=(x,y,r=21)=>{const z=front(100,y)-9;const b=ball(x,y,z,r,r*1.16,r*.6,'#24110c',{r:.08,cc:1});blush(b,[[x,y+r*.72,r*.95]],'#c8743a');
  const f=(a,b,q,c='#fff',o={e:'#d8d8d8',ns:1},w=1)=>{const h=front(x+a*r,y+b*r);ball(x+a*r,y+b*r,h,q*r*w,q*r*1.06,q*r*.3,c,o)};
  f(-.28,-.42,.37);f(.36,.3,.19);f(-.3,.42,.1)};
const besar=(x,y,r)=>{const z=front(100,y)-9;ball(x,y,z,21,24,12,'#fff');const h=front(x,y);ball(x,y,h-1,r,r*1.08,r*.5,'#24110c',{r:.08,cc:1});ball(x-r*.3,y-r*.4,h+r*.42,r*.36,r*.38,r*.2,'#fff',{e:'#d8d8d8',ns:1});ball(x+r*.36,y+r*.36,h+r*.42,r*.18,r*.18,r*.12,'#fff',{e:'#d8d8d8',ns:1})};
function head(m){oy+=6;
  [28,172].forEach((x,i)=>{ball(x,112,-6,25,26,14,OD);ball(x+(i?-2:2),113,5,16,17,9,'#ffc2a0')});
  const k0=ball(100,104,0,81,72,70,OR);
  tap([[98,38,6],[92,20,8],[100,6,10],[114,4,12],[116,14,13]],t=>15-9*t,OR);tap([[90,42,8],[76,28,12],[62,26,16]],t=>13-8*t,OR);tap([[112,42,8],[128,28,12],[142,30,16]],t=>13-8*t,OR);[[84,46,16],[100,42,20],[116,46,16]].forEach(([x,y,z])=>ball(x,y,z,15,13,20,OR));
  dec(k0,x=>fl(x,'M100 88C94 70 76 62 59 66C35 72 25 97 29 122C36 153 66 174 100 174C134 174 164 153 171 122C175 97 165 72 141 66C124 62 106 70 100 88z',PC));
  const z=ball(100,142,38,37,25,38,MC,{r:.5,cc:.2});ball(100,125,60,13,8.5,10,MC,{r:.5,cc:.2});
  [94.5,105.5].forEach((x,i)=>ball(x,125,front(x,125)-.4,2.9,2.2,1.6,'#7d3f28',{r:.5,cc:0,rot:i?-.5:.5}));
  const pipi=(k='#ff6f7d',r=17)=>blush(k0,[[46,131,r],[154,131,r]],k),alis=(d,w=5)=>line(d,BR,w,1);
  if(m==='senang'){mata(76,103);mata(124,103);alis('M62 73q8-6 15-3M138 73q-8-6-15-3',4.5);smile(z,'M82 140q18 6 36 0q-2 19-18 19t-18-19z','M88 154q12-9 24 0q-4 7-12 7t-12-7z');pipi()}
  if(m==='sedih'){mata(76,104);mata(124,104);alis('M57 79q9-8 20-10M143 79q-9-8-20-10');line('M87 152q13-11 26 0',DK,4.5);pipi();[[60,130],[140,130]].forEach(([x,y])=>{const q=front(x,y);ball(x,y,q,7,9.5,6,'#45b0ff',{r:.05,cc:1});ball(x,y-8,q,3.4,6,3.4,'#45b0ff',{r:.05,cc:1})})}
  if(m==='marah'){mata(77,106,18);mata(123,106,18);alis('M57 75l27 11M143 75l-27 11',8);line('M86 152q14-11 28 0',DK,4.5);pipi('#ff3b30',21)}
  if(m==='takut'){besar(76,102,8);besar(124,102,8);alis('M58 73q8-7 20-6M142 73q-8-7-20-6');line('M83 149l6.8-6 6.8 6 6.8-6 6.8 6 6.8-6',DK,4);pipi('#ff9aa4',14)}
  if(m==='kaget'){besar(76,102,14.5);besar(124,102,14.5);alis('M60 69q9-7 19-3M140 69q-9-7-19-3');smile(z,'M90 147a10 11 0 1 0 20 0a10 11 0 1 0 -20 0z','M91 154q9-7 18 0v6h-18z');pipi()}
  if(m==='tidur'){line('M61 106q15 13 30 0M109 106q15 13 30 0',DK,5.5);smile(z,'M94 148a6 5.5 0 1 0 12 0a6 5.5 0 1 0 -12 0z','M0 0');pipi()}
}
function body(m,up){cx=120;cy=145;
  ball(120,236,0,46,42,38,OR);ball(120,240,12,32,31,30,PC);
  [[84,-1],[156,1]].forEach(([x,q])=>{ball(x,266,20,21,17,24,OD);ball(x+q*2,268,38,19,17,10,'#ffcfa6');ball(x+q*2,271,46,8,7,4,'#ff9f8f');[-11,0,11].forEach(d=>ball(x+q*2+d,256+Math.abs(d)*.25,45,4.6,4.6,3.4,'#ffb59c'))});
  [1,-1].forEach(q=>{const x=v=>120+(v-120)*q;
    if(up){tap([[x(84),222,14],[x(54),220,26],[x(32),200,34]],t=>14-2*t,OD);ball(x(28),192,38,15,16,13,'#ffcfa6');[[-10,-9],[0,-14],[10,-10]].forEach(([d,e])=>ball(x(28+d),192+e,39,5.6,7,5.6,'#ffcfa6'))}
    else{tap([[x(84),222,12],[x(64),236,26],[x(74),252,40]],t=>14-2*t,OD);ball(x(77),254,44,13,12,12,'#ffcfa6')}});
  tor(120,210,6,38,8,'#2f8ff2',{rx:1.4,sy:.9});ball(120,216,44,8,8,7,'#2f8ff2');ball(106,218,42,12,8,6,'#2f8ff2',{rot:.35});ball(134,218,42,12,8,6,'#2f8ff2',{rot:-.35});
  const ayah=G,g=new T.Group();G.add(g);G=g;ox=20;oy=0;head(m);ox=oy=0;G=ayah;g.scale.setScalar(1.16);g.position.set(0,-.2,.08)}

const H={
sapi(){ball(100,94,0,60,66,50,'#fffaf3');const h=G.children[0];dec(h,x=>{fl(x,'M112 20q60 0 56 70q-4 34-34 34q-30-4-28-40q2-32 6-64z','#5b3a2c')});ball(16,78,-6,28,15,10,'#fffaf3',{rot:-.2});ball(184,78,-6,28,15,10,'#5b3a2c',{rot:.2});ball(16,79,2,18,8,6,'#ffb3a7',{rot:-.2});ball(184,79,2,18,8,6,'#ffb3a7',{rot:.2});
  tap([[62,42,0],[44,30,2],[42,10,6]],t=>11-7*t,'#f0d79f');tap([[138,42,0],[156,30,2],[158,10,6]],t=>11-7*t,'#f0d79f');[88,100,112].forEach((x,i)=>ball(x,[34,28,34][i],24,12,14,14,'#fffaf3'));
  const z=ball(100,148,26,56,35,38,'#ffada0');[80,120].forEach(x=>ball(x,140,front(x,140)-2,7,9,4,'#a34c42'));line('M80 162q20 12 40 0','#a34c42',5);eye(76,92,11);wide(124,92,15,11)},
kucing(){const c='#9fb0c6';ext('M32 92L36 16l56 40z',-4,34,14,'#8495ad');ext('M168 92l-4-76-56 40z',-4,34,14,'#8495ad');ext('M44 66l2-32 24 18z',10,14,5,'#ffb3a7');ext('M156 66l-2-32-24 18z',10,14,5,'#ffb3a7');const h=ball(100,114,0,78,66,58,c);dec(h,x=>{st(x,'M100 44v30M78 48l5 22M122 48l-5 22','#5d6d88',8);st(x,'M20 104h22M22 122h20M180 104h-22M178 122h-20','#5d6d88',7)});
  ball(84,138,44,22,19,18,'#fff');ball(116,138,44,22,19,18,'#fff');ball(100,154,40,14,10,12,'#fff');eyes(68,132,108,13);ball(100,126,62,9,6.5,6,'#ff7d8a');line('M100 134q-3 14-17 12M100 134q3 14 17 12',DK,4);
  [[62,136,10,126],[62,144,14,150]].forEach(([a,b,e,f])=>{tap([[a,b,52],[e,f,50]],1.5,'#fff');tap([[200-a,b,52],[200-e,f,50]],1.5,'#fff')});blush(h,[[46,132,14],[154,132,14]])},
anjing(){const c='#e59c4e';const h=ball(100,102,0,70,72,58,c);dec(h,x=>fl(x,'M126 50q46 6 44 60q-14 26-40 16q-24-30-4-76z','#8a5228'));ball(28,92,6,24,48,16,'#7a4320',{rot:-.18});ball(172,92,6,24,48,16,'#7a4320',{rot:.18});ball(84,142,40,26,23,26,'#fff0d9');ball(116,142,40,26,23,26,'#fff0d9');ball(100,156,38,20,16,20,'#fff0d9');ball(100,126,64,16,11,11,DK,{r:.15,cc:1});ball(95,121,72,5,3,2,'#fff',{ns:1});ball(100,170,54,11,15,6,'#ff6f78');eyes(72,128,96,12);line('M100 138v10M74 150q14 12 26 0q12 12 26 0',DK,4.5)},
bebek(){const c='#ffd02e';tap([[98,34,4],[90,14,6],[104,4,8]],t=>10-6*t,c);tap([[104,34,4],[114,16,6],[128,14,8]],t=>8-5*t,c);const h=ball(100,104,0,76,74,62,c);blush(h,[[44,122,16],[156,122,16]],'#ff8a26');ball(100,146,54,38,12,32,'#e0620c',{rx:.25});ball(100,132,58,50,14,38,'#ff8a1f',{rx:-.12});[90,110].forEach(x=>ball(x,122,88,3,2.4,2,'#a64708'));eyes(66,134,92,13)},
ayam(){[[78,34,16],[100,24,20],[122,34,16]].forEach(([x,y,r])=>ball(x,y,0,r,r*1.15,13,'#e8332a'));const h=ball(100,110,0,72,72,60,'#fffdf8');blush(h,[[44,126,16],[156,126,16]]);ball(90,156,52,11,18,9,'#e8332a');ball(110,156,52,11,18,9,'#e8332a');tap([[100,122,50],[100,126,96]],t=>18-15*t,'#ffb000');eyes(68,132,100,12)},
katak(){const c='#55c043';const h=ball(100,122,0,90,62,58,c);ball(52,58,6,32,32,30,c);ball(148,58,6,32,32,30,c);wide(52,56,23,14);wide(148,56,23,14);blush(h,[[34,128,16],[166,128,16]]);line('M42 126q58 46 116 0','#1f5c20',7);[92,108].forEach(x=>ball(x,106,front(x,106),2.6,2.6,2,'#2c7a28'));dec(h,x=>{fl(x,circ(100,78,9),'#8fe06f');fl(x,circ(122,86,6),'#8fe06f');fl(x,circ(80,88,6),'#8fe06f')})},
kambing(){tap([[70,50,0],[50,34,-2],[34,30,-4],[30,10,0]],t=>13-9*t,'#b0834f');tap([[130,50,0],[150,34,-2],[166,30,-4],[170,10,0]],t=>13-9*t,'#b0834f');ball(28,94,-4,32,13,9,'#efe0c6',{rot:.3});ball(172,94,-4,32,13,9,'#efe0c6',{rot:-.3});tap([[100,166,20],[102,186,22],[98,202,26]],t=>16-12*t,'#c79a63');ball(100,96,0,52,60,48,'#fff6e6');ball(100,138,22,38,38,36,'#fff6e6');[84,100,116].forEach((x,i)=>ball(x,[44,38,44][i],22,14,15,15,'#efe0c6'));ball(100,140,44,22,16,18,'#ffc0b4');[91,109].forEach(x=>ball(x,136,front(x,136)-1,3.4,4.4,2.4,'#a34c42'));line('M86 154q14 10 28 0','#a34c42',4.5);eyes(72,128,96,11)}
};
const flower=c=>{tap([[100,196,-6],[97,150,-6],[100,90,-4]],6,'#2f9a3d');ext('M99 166q34-34 54-10q-22 26-54 10z',-4,14,6,'#45b84f');ext('M99 180q-34-34-54-10q22 26 54 10z',-4,14,6,'#45b84f');for(let i=0;i<5;i++){const a=i*Math.PI*2/5-Math.PI/2;ball(100+Math.cos(a)*36,72+Math.sin(a)*36,6,25,31,15,c,{rot:-(a+Math.PI/2)})}ball(100,72,16,21,21,14,'#ffb800');eyes(93,107,70,3.6);line('M94 78q6 5 12 0',DK,2.4)};
const wheel=(x,y,z,r,c='#ffc928')=>{const o={rx:Math.PI/2};cyl(x,y,z,r,16,'#2a333f',{...o,r:.7,cc:.1});tor(x,y,z+5,r-4,4,'#2a333f',{r:.7,cc:.1});cyl(x,y,z+3,r*.5,16,c,o);ball(x,y,z+11,r*.2,r*.2,4,'#fff')};
const O={
apel(){lathe(100,108,0,[[0,-46],[14,-54],[38,-60],[62,-46],[72,-12],[66,26],[46,60],[22,70],[8,64],[0,62]],'#e8332a',{r:.22,cc:.9});tap([[100,62,0],[102,42,0],[114,22,4]],t=>5+t*1.5,'#6b4022');ext('M108 44q24-32 58-14q-20 32-58 14z',4,16,7,'#45b84f')},
pisang(){tap([[44,28,0],[50,76,6],[84,128,10],[132,154,6],[176,150,0]],t=>8+20*Math.sin(Math.PI*Math.min(1,Math.max(0,t*.96+.02)))**.7,'#ffd21f',{r:.35});ball(43,22,0,8,12,8,'#6b4a1e');ball(182,149,0,7,8,7,'#6b4a1e')},
bola(){const b=ball(100,100,0,86,86,86,'#fff',{r:.2,cc:1});dec(b,x=>{const cs=['#ee4238',0,'#2a86ea',0,'#3fae49',0,'#ffc928',0],n=8;for(let i=0;i<n;i++){if(!cs[i])continue;const a=i*Math.PI/4+.3,b=a+Math.PI/4,q=(t,r,k)=>[84+Math.cos(t+k)*r,78+Math.sin(t+k)*r];x.fillStyle=cs[i];x.beginPath();x.moveTo(84,78);x.quadraticCurveTo(...q(a,60,.25),...q(a,140,.1));x.lineTo(...q(b,140,.1));x.quadraticCurveTo(...q(b,60,.25),84,78);x.fill()}},{r:.2,cc:1});ball(84,78,82,11,11,4,'#fff',{r:.2})},
ikan(){ext('M138 100l50-46q14 8 6 46q8 38-6 46z',-2,22,10,'#ff7a12');ext('M58 62q16-42 58-40q10 16 2 44z',-2,16,7,'#ff7a12');const b=ball(84,102,0,72,52,38,'#ff9326');dec(b,x=>{fl(x,'M100 40q26 62 0 124l24 0q28-62 0-124z','#fff');fl(x,'M54 40q16 62 0 124l-10 0q-2-62 0-124z','#ffffff00')});ext('M92 116q26-4 30 20q-22 10-34-6z',36,12,5,'#ff7a12');wide(46,90,17,11);line('M22 120q12 9 24 0','#a5460a',5);blush(b,[[56,122,12]])},
mobil(){const c='#2a86ea';rb(100,122,0,176,48,92,18,c,{r:.2,cc:1});rb(108,82,0,104,56,78,20,c,{r:.2,cc:1});rb(86,84,34,40,32,14,7,'#c9f0ff',{r:.1,cc:1});rb(134,84,34,40,32,14,7,'#c9f0ff',{r:.1,cc:1});rb(60,84,0,14,34,62,7,'#c9f0ff',{r:.1,cc:1});rb(100,138,0,182,14,96,7,'#fff');[[52,48],[150,48],[52,-40],[150,-40]].forEach(([x,z])=>wheel(x,150,z,25));[-28,28].forEach(z=>ball(13,116,z,6,10,10,'#ffe27a',{e:'#664400'}));ball(120,54,0,10,8,10,'#ffc928')},
rumah(){rb(100,136,0,130,92,90,8,'#ffe39a');ext('M6 100L100 22l94 78q-4 14-18 10L100 48 24 110q-14 4-18-10z',0,116,6,'#ee4238',{bs:.6});ext('M34 100l66-56 66 56z',0,88,1,'#ffe39a');rb(146,48,-10,22,44,22,4,'#c96a3a');ext('M80 182v-50q20-20 40 0v50z',46,10,3,'#8a4f28');ball(112,156,52,4,4,4,'#ffc928');[56,144].forEach(x=>{rb(x,134,46,30,32,8,4,'#fff');rb(x,134,49,22,24,6,3,'#7fd4f5',{r:.1,cc:1});rb(x,134,53,3,24,3,1,'#fff');rb(x,134,53,22,3,3,1,'#fff')});disc(100,88,45,11,8,'#7fd4f5',{r:.1})},
bunga(){flower('#ff4f86')},
topi(){lathe(100,138,0,[[0,-8],[50,-8],[84,-5],[92,2],[84,8],[50,7],[0,6]],'#9150d8');lathe(100,138,0,[[0,-100],[26,-98],[44,-84],[50,-56],[55,-20],[58,0],[0,2]],'#9150d8');cyl(100,122,0,56.5,22,'#ffc928',{r2:59});ext('M100 104l6 12 13 2-10 9 3 13-12-7-12 7 3-13-10-9 13-2z',62,8,2,'#fff')},
jam(){tap([[62,156,0],[42,188,6]],7,'#2a333f');tap([[138,156,0],[158,188,6]],7,'#2a333f');[[50,42,.7],[150,42,-.7]].forEach(([x,y,a])=>{ball(x,y,0,27,20,24,'#ffc928',{rot:a,r:.2,cc:1})});tap([[86,34,0],[100,22,0],[114,34,0]],5,'#2a333f');disc(100,108,0,76,50,'#ee4238',{b:16,r:.25,cc:.9});disc(100,108,22,58,12,'#fff',{b:3});tap([[100,108,31],[100,72,31]],5,'#17324d');tap([[100,108,33],[126,122,33]],5,'#17324d');ball(100,108,34,8,8,6,'#ee4238');[[100,60],[148,108],[100,156],[52,108]].forEach(([x,y])=>ball(x,y,28,4,4,2.5,'#17324d'))},
bulan(){tap([...Array(13)].map((_,i)=>{const a=(-62-i*(236/12))*Math.PI/180;return[112+Math.cos(a)*62,100+Math.sin(a)*66,0]}),t=>4+27*Math.sin(Math.PI*t)**.85,'#ffd21f');line('M38 90q8 8 16 0','#7a5200',5);line('M44 116q10 9 20 0','#7a5200',5);blush(G.children[0],[[38,106,11]])},
semangka(){const w=(p,z,d,c,b)=>ext(p,z,d,b,c);w('M8 66h184q-2 106-92 106T8 66z',0,46,'#2f9a3d',8);w('M20 66h160q-4 92-80 92T20 66z',0,52,'#eefad2',4);w('M30 66h140q-4 80-70 80T30 66z',0,58,'#ee3a36',4);[[62,86],[100,84],[138,86],[80,110],[120,110],[100,132]].forEach(([x,y])=>ball(x,y,29,4.5,8,3,DK))},
matahari(){for(let i=0;i<10;i++){const a=i*Math.PI/5;tap([[100+Math.cos(a)*62,100+Math.sin(a)*62,-6],[100+Math.cos(a)*93,100+Math.sin(a)*93,-6]],t=>15-10*t,'#ff9a14')}const b=ball(100,100,0,64,64,48,'#ffd226',{e:'#3a2300'});blush(b,[[62,112,14],[138,112,14]],'#ff7a1f');eyes(80,120,94,9);line('M78 114q22 22 44 0','#a35c00',6)},
kupu(){const f=(d,c,z)=>{ext(d,z,18,8,c)};f('M98 98Q64 10 18 32q-22 50 80 74z','#9150d8',0);f('M102 98q34-88 80-66q22 50-80 74z','#9150d8',0);f('M98 104q-82-6-62 60q40 26 62-50z','#ff5f8f',4);f('M102 104q82-6 62 60q-40 26-62-50z','#ff5f8f',4);[[48,58,14,'#ffc928',9],[152,58,14,'#ffc928',9],[62,142,10,'#fff',13],[138,142,10,'#fff',13]].forEach(([x,y,r,c,z])=>ball(x,y,z,r,r,4,c));tap([[100,70,12],[100,110,12],[100,156,8]],t=>11-6*t,'#4a3370');ball(100,60,14,17,16,15,'#4a3370');tap([[94,48,14],[86,30,14],[72,28,14]],2.4,'#4a3370');tap([[106,48,14],[114,30,14],[128,28,14]],2.4,'#4a3370');ball(72,28,14,5,5,5,'#ffc928');ball(128,28,14,5,5,5,'#ffc928');[93,107].forEach(x=>{ball(x,59,27,5,5.5,3,'#fff');ball(x,60,30,2.6,3,1.6,DK)})},
payung(){tap([[100,40,0],[100,110,0],[100,162,0],[108,180,0],[122,180,0],[130,166,0]],5.5,'#6b4022');const g=new T.SphereGeometry(1,96,48,0,Math.PI*2,0,Math.PI*.5);const p=g.attributes.position;for(let i=0;i<p.count;i++){const a=Math.atan2(p.getZ(i),p.getX(i)),y=p.getY(i),k=1-y;p.setY(i,y-.0+.13*k*k*Math.abs(Math.sin(a*4)))}g.computeVertexNormals();const m=add(g,'#ff5f8f');m.material.side=T.DoubleSide;m.scale.set(.92,.84,.92);m.position.set(X(100),Y(108),0);dec(m,x=>{fl(x,'M100 22Q62 40 62 112h38zM100 22Q138 40 138 112h-38z','#ffc928');fl(x,'M100 22Q96 50 99 112h2Q104 50 100 22z','#ffc928')});ball(100,20,0,6,9,6,'#6b4022')},
lebah(){ball(80,46,-14,24,40,8,'#e8f8ff',{rot:.35,r:.1,a:.92});ball(124,44,-14,23,38,8,'#d4f0ff',{rot:-.25,r:.1,a:.92});tap([[172,114,0],[192,116,0]],t=>9-7*t,'#3b2a1a');const b=ball(104,114,0,76,54,52,'#ffce1f');dec(b,x=>{fl(x,'M98 50q20 64 0 130h26q20-66 0-130z','#3b2a1a');fl(x,'M146 50q18 64 0 130h40v-130z','#3b2a1a')});tap([[56,74,20],[46,48,24],[30,42,28]],3,'#3b2a1a');tap([[74,68,20],[72,42,24],[60,30,28]],3,'#3b2a1a');ball(29,42,28,6,6,6,'#3b2a1a');ball(59,29,28,6,6,6,'#3b2a1a');eye(52,102,10);eye(82,102,10);line('M56 122q11 11 22 0',DK,5);blush(b,[[42,122,12],[92,124,12]])},
buku(){rb(100,100,-18,132,166,10,5,'#1f6fd0');rb(104,100,0,122,154,30,3,'#fffdf4');rb(100,100,18,132,166,10,5,'#2a86ea');rb(38,100,0,14,166,44,6,'#1f6fd0');ext('M106 48l13 27 30 4-22 21 6 30-27-15-27 15 6-30-22-21 30-4z',26,12,4,'#ffc928');rb(106,158,24,64,10,6,3,'#fff')},
};
const SH={lingkaran:circ(100,100,80),persegi:'M40 24h120q16 0 16 16v120q0 16-16 16H40q-16 0-16-16V40q0-16 16-16z',segitiga:'M100 24q8 0 13 8l70 122q8 20-14 22H31q-22-2-14-22L87 32q5-8 13-8z',bintang:'M100 8q6 0 10 8l20 44 48 6q14 4 4 16l-36 34 9 48q0 14-14 8l-41-24-41 24q-14 6-14-8l9-48-36-34q-10-12 4-16l48-6 20-44q4-8 10-8z'};
const face=(y=104)=>{eyes(80,120,y,9);line(`M86 ${y+18}q14 12 28 0`,DK,5)};
const M={
  block:(s,c)=>{ext(SH[s],0,62,18,c,{r:.3,cc:.8});face(s==='segitiga'?116:102)},
  balon:c=>{cx=60;cy=85;tap([[60,130,0],[54,142,2],[64,154,-2],[60,168,0]],1.5,'#17324d');const g=lathe(60,66,0,[[0,-60],[26,-55],[46,-36],[53,-6],[46,24],[28,50],[8,63],[4,66]],c,{r:.12,cc:1});g.material.side=T.FrontSide;tap([[60,128,0],[60,136,0]],t=>4+6*t,c);ball(36,36,40,7,13,3,'#fff',{rot:-.5,e:'#777',ns:1})},
  kotak:(c,s)=>{const w=172,o={r:.35};rb(100,140,-42,w,94,12,6,c,o);rb(18,140,0,12,94,92,6,c,o);rb(182,140,0,12,94,92,6,c,o);rb(100,182,0,w,12,92,6,c,o);rb(100,144,42,w+4,90,14,7,c,o);rb(100,100,43,w+16,16,22,8,c,o);rb(100,94,-43,w+16,14,18,7,c,o);[12,188].forEach(x=>rb(x,97,0,16,14,100,7,c,o));
    if(s){const g=ext(SH[s],0,8,3,'#17324d');g.scale.set(.36,.36,1);g.position.set(0,-.48,.5)}},
  loko(){const c='#ee4238';rb(104,150,0,176,20,66,8,'#24476e');cyl(66,112,0,38,92,c,{rot:Math.PI/2,r:.25,cc:.8});tor(20,112,0,33,6,'#ffc928',{ry:Math.PI/2});ball(18,112,0,10,34,34,'#ffe9c4');[-13,13].forEach(z=>{ball(8,106,z,4,8,7,DK,{r:.1,cc:1});ball(4,103,z+2,2,2.6,2.4,'#fff',{ns:1})});rb(74,112,0,10,80,80,4,'#ffc928');rb(146,92,0,76,100,78,10,'#2a86ea',{r:.25,cc:.8});rb(146,38,0,96,16,94,8,'#ffc928');rb(146,76,38,46,40,8,6,'#d6f3ff',{r:.1,cc:1});cyl(46,64,0,12,34,'#2a333f');cyl(46,44,0,19,14,'#ffc928',{r2:14});ball(92,72,0,13,12,13,'#ffc928');[[46,40,27],[96,40,22],[150,40,27]].forEach(([x,z,r])=>{wheel(x,190-r,z,r);wheel(x,190-r,-z,r)});tap([[46,163,56],[96,168,56],[150,163,56]],4,'#c9d3dd')},
  gerbong(c){rb(100,128,0,184,14,80,7,'#24476e');rb(100,142,40,184,42,10,5,c);rb(100,142,-40,184,42,10,5,c);rb(12,142,0,10,42,84,5,c);rb(188,142,0,10,42,84,5,c);[54,146].forEach(x=>{wheel(x,168,46,22,'#fff');wheel(x,168,-46,22,'#fff')})},
  tangan(){const c='#ffbe8c';tap([[103,150,0],[104,184,-2],[104,215,-4]],t=>42-5*t,c,{r:.55});ball(102,140,0,52,54,28,c,{r:.55});[[[74,112,2],[62,72,4],[56,38,8],15],[[96,104,4],[95,60,6],[95,24,10],16],[[120,108,4],[130,70,6],[138,38,10],15],[[140,128,2],[160,104,4],[178,82,8],13],[[62,152,6],[38,132,12],[22,112,18],16]].forEach(([a,b,d,r])=>tap([a,b,d],r,c,{r:.55}));line('M74 128q28-14 58 4','#e8955c',3);line('M78 164q-6-22 8-36','#e8955c',3)},
  gigi(){ext('M8 78Q30 26 78 30q12 0 22 8q10-8 22-8q48-4 70 48q8 104-92 110Q0 182 8 78z',0,50,22,'#e8332a');ext('M28 82q30-34 72-30q42-4 72 30q2 78-72 82Q26 160 28 82z',18,26,4,'#6d1714');ball(100,150,30,42,20,18,'#ff7a80');[0,1,2,3,4,5].forEach(i=>rb(45+i*22,[84,78,74,74,78,84][i],36,20.5,36,16,7,'#fffef8',{r:.15,cc:1}));[0,1,2,3].forEach(i=>rb(67+i*22,[142,148,148,142][i],38,20.5,26,16,7,'#fffef8',{r:.15,cc:1}))},
  piring(){lathe(100,100,0,[[0,-6],[52,-6],[60,-10],[92,-22],[96,-18],[92,-12],[62,2],[50,6],[0,6]],'#fff',{rx:Math.PI/2,r:.12,cc:1});tor(100,100,13,72,2.6,'#2a86ea');tor(100,100,17,84,1.6,'#2a86ea');tor(100,100,8,52,1.6,'#9cc7ee')},
  kuman(c){cx=cy=50;for(let i=0;i<9;i++){const a=i*Math.PI*2/9;tap([[50+Math.cos(a)*28,50+Math.sin(a)*28,0],[50+Math.cos(a)*41,50+Math.sin(a)*41,2]],4,c);ball(50+Math.cos(a)*42,50+Math.sin(a)*42,2,6.5,6.5,6.5,c)}ball(50,50,0,33,33,28,c);wide(39,46,9,5.5);wide(61,46,9,5.5);line('M28 34l14 6M72 34l-14 6',DK,3.4,1);line('M40 66q10-8 20 0',DK,3.4)},
  sabun(){rb(100,112,0,160,84,70,34,'#ff7fab',{r:.2,cc:1});rb(100,108,26,104,44,22,10,'#ffa9c6',{r:.2,cc:1});[[44,56,22],[82,38,15],[112,54,10],[160,64,16]].forEach(([x,y,r])=>ball(x,y,30,r,r,r,'#dff5ff',{r:.03,cc:1,a:.8}))},
  sikat(){tap([[44,52,0],[90,80,0],[130,112,0],[182,164,0]],t=>9+3*t,'#2a86ea',{r:.25,cc:.9});for(let i=0;i<4;i++)for(let j=0;j<2;j++){const x=34+i*13,y=46+i*9;tap([[x,y,-5+j*10],[x+11,y-22,-5+j*10]],5.4,i%2?'#fff':'#bfe9ff')}ball(46,24,2,15,9,11,'#6fe3cf',{rot:-.5});ball(64,34,2,14,9,11,'#6fe3cf',{rot:-.5})},
  spons(){rb(100,88,0,164,66,92,14,'#ffc928',{r:.8,cc:0});rb(100,132,0,164,32,92,12,'#3fae49',{r:.9,cc:0});[[48,80,9],[84,96,7],[116,74,10],[148,96,8],[68,108,5],[132,106,5]].forEach(([x,y,r])=>ball(x,y,46,r,r,3,'#e09c00',{cc:0,r:.9}))},
  gendang(){cx=120;cy=85;const b=cyl(120,96,0,92,92,'#e8332a',{r:.3,cc:.7});G.updateMatrixWorld(true);dec(b,x=>st(x,'M28 56l23 80 23-80 23 80 23-80 23 80 23-80 23 80 23-80','#ffc928',6));tor(120,52,0,92,8,'#ffc928',{rx:Math.PI/2,r:.25});tor(120,140,0,92,8,'#ffc928',{rx:Math.PI/2,r:.25});cyl(120,48,0,88,6,'#fff3d6',{r:.6});},
  suara(){ext('M14 74q0-8 8-8h28l38-34q12-8 12 6v124q0 14-12 6l-38-34H22q-8 0-8-8z',0,40,13,'#2a86ea',{r:.25,cc:.9});tap([[122,72,0],[138,100,0],[122,128,0]],8,'#ffb800');tap([[148,48,0],[178,100,0],[148,152,0]],8,'#ffb800')},
  palet(){ext('M100 24q86 0 86 70q0 40-46 36q-24-2-20 18q4 32-26 30Q14 172 14 98q4-72 86-74z',0,22,9,'#f0c88c');[['#ee4238',52,88],['#ffc928',88,56],['#2a86ea',134,64],['#3fae49',52,130],['#ff5f8f',158,96]].forEach(([c,x,y])=>ball(x,y,12,17,17,12,c,{r:.1,cc:1}));tap([[96,164,30],[140,120,36],[172,84,40]],5,'#ee4238');tap([[96,164,30],[78,182,26]],t=>9-6*t,'#5b3a2c')},
  silofon(){['#ee4238','#ff8a26','#ffc928','#3fae49','#2a86ea','#9355d4'].forEach((c,i)=>{rb(26+i*30,104,4,26,156-i*18,16,8,c,{r:.2,cc:.9});[1,-1].forEach(s=>ball(26+i*30,104+s*(62-i*9),13,4,4,3,'#fff'))});tap([[64,140,34],[150,44,40]],4,'#8a4f28');ball(154,38,42,14,14,14,'#fff')},
  bintang(){ext(SH.bintang,0,44,16,'#ffc928',{r:.2,cc:.9})},
  awan(){cx=150;cy=80;[[60,96,44],[104,70,54],[160,60,60],[214,84,50],[250,104,36],[140,104,50],[190,110,46],[90,110,40]].forEach(([x,y,r],i)=>ball(x,y,(i%3)*8,r,r*.86,r*.8,'#fff',{r:.9,cc:0}))},
};
// [nama]: [fungsi, putaran y, putaran x, lebar, tinggi, lantai bayangan]
const W={merah:'#ee3a30',kuning:'#ffc61f',biru:'#2484f0',hijau:'#36b045',oranye:'#ff8420',ungu:'#9150d8'};
export const D={};
['senang','sedih','marah','takut','kaget','tidur'].forEach(m=>D['muka-'+m]=[()=>head(m),-.12,.06]);
D['kiko-duduk']=[()=>body('senang',false),-.12,.1,240,290,286];D['kiko-tidur']=[()=>body('tidur',false),.14,.1,240,290,286];
for(let i=0;i<9;i++)D['kiko-putar-'+i]=[()=>body('senang',true),(i-4)*.15,.08,240,290,286];
for(const k in H)D[k]=[H[k],-.16,.08];
const yaw={mobil:.55,rumah:-.42,buku:-.45,semangka:-.3,pisang:0,topi:-.2,jam:-.3,payung:0,lebah:.2,ikan:.2,bola:0},pit={topi:.28,mobil:.2,rumah:.12,payung:-.02};
for(const k in O)D[k]=[O[k],yaw[k]??-.18,pit[k]??.08];
['#ff4f86','#9150d8','#ee3a30','#ff8420','#2484f0','#fff27a'].forEach((c,i)=>D['bunga-'+i]=[()=>flower(c),-.15,.1]);
for(const k in W){D['balon-'+k]=[()=>M.balon(W[k]),0,0,120,170];D['gerbong-'+k]=[()=>M.gerbong(W[k]),.14,.12];D['kotak-'+k]=[()=>M.kotak(W[k]),0,.42];for(const s in SH)D[`balok-${s}-${k}`]=[()=>M.block(s,W[k]),-.3,.14]}
for(const s in SH)D['kotak-'+s]=[()=>M.kotak('#f09a3e',s),0,.42];
['#7ac943','#9150d8','#ff8420'].forEach((c,i)=>D['kuman-'+i]=[()=>M.kuman(c),-.1,.08,100,100]);
D.loko=[M.loko,.3,.12];D.tangan=[M.tangan,0,.04];D.gigi=[M.gigi,0,.06];D.piring=[M.piring,0,.0];D.sabun=[M.sabun,-.3,.3];D.sikat=[M.sikat,0,.1];D.spons=[M.spons,-.35,.35];D.gendang=[M.gendang,0,.42,240,170];
D.suara=[M.suara,-.3,.1];D.palet=[M.palet,-.2,.2];D.silofon=[M.silofon,-.2,.25];D.bintang=[M.bintang,-.2,.1];D.awan=[M.awan,0,.1,300,160];

const ZM=[[/^muka/,1.07],[/^kiko/,1.04],[/^sapi/,1.09],[/^rumah/,1.12],[/^kambing/,1.06],[/^gendang/,1.13],[/^matahari/,1.02]];
// tanah: [bukit jauh, bukit dekat]
export const TANAH={rumah:['#8fdc62','#4fc24a'],balon:['#8fdc62','#4fc24a'],hewan:['#c6ec5e','#74c838'],hitung:['#9adf58','#4dbb48'],rasa:['#ffd46a','#ffae3d'],bersih:['#a8f0dc','#45cdb6'],kartu:['#ffcf5c','#f58a36'],beres:['#f7cf7a','#e39f47'],kereta:['#b4e870','#58ba4c'],jejak:['#cdee70','#84cf42'],kata:['#ffa45e','#ee6c48'],musik:['#ffdc62','#ffb02e'],gambar:['#ffd968','#f7a83c']};
function ground([a,b]){
  cx=cy=0;const e=(x,y,z,rx,ry,rz,c)=>ball(x,-y,z,rx,ry,rz,c,{r:.85,cc:0}),far=new T.Color(a),mid=new T.Color(a).lerp(new T.Color(b),.5);
  e(-520,-150,-700,620,330,300,far);e(420,-190,-760,700,420,300,far);e(0,-260,-500,560,330,260,mid);e(-760,-240,-420,520,320,260,mid);e(760,-230,-420,520,340,260,mid);
  e(-300,-420,-120,760,330,420,b);e(420,-440,-80,800,340,420,b);e(0,-520,160,1300,330,420,b);
  const palm=(x,y,z,s,l=1)=>{const p=(a,b,c)=>[x+a*s,-(y+b*s),z+c*s];tap([p(0,0,0),p(-8*l,70,0),p(10*l,150,0)],t=>(14-5*t)*s,'#a8693a',{r:.8,cc:0});for(let i=0;i<5;i++){const t=.15+i*.17;ball(x+(-8*l*Math.sin(t*3)+10*l*t*t)*s,-(y+150*t*s),z,(15.5-5*t)*s,3.2*s,(15.5-5*t)*s,'#8a5228',{r:.9,cc:0})}
    for(let i=0;i<8;i++){const A=i*Math.PI/4+.3,c=Math.cos(A),d=Math.sin(A);const q=(t)=>[x+(10*l+c*(8+92*t))*s,-(y+(150+34*Math.sin(t*2.3)-70*t*t)*s),z+d*(8+92*t)*s];tap([0,.25,.5,.75,1].map(q),t=>(4+12*Math.sin(Math.PI*Math.min(1,t*.9+.1)))*s,i%2?'#2f9a3d':'#4cbf50',{r:.6,cc:.15})}
    [[0,0],[12,8],[-8,10]].forEach(([q,w])=>ball(x+(10*l+q)*s,-(y+142*s),z+w*s+8*s,9*s,9*s,9*s,'#7a4a26'))};
  palm(-330,-120,-60,1.25);palm(300,-105,-40,1.4,-1);palm(-620,-140,40,1.7);palm(640,-140,40,1.8,-1);palm(120,-60,-380,.9);
  const bush=(x,y,z,s)=>[[0,0,26],[-26,-6,20],[26,-6,21],[6,12,18]].forEach(([q,w,r],i)=>ball(x+q*s,-(y+w*s),z+i*2,r*s,r*s*.85,r*s,i%2?'#3aa648':'#2f9640',{r:.7,cc:0}));
  bush(-200,-122,60,1);bush(210,-125,80,1.1);bush(-470,-140,120,1.3);bush(480,-140,120,1.3);
  [[-120,-188,250,'#ff5f8f'],[90,-196,270,'#fff27a'],[-260,-196,260,'#fff'],[270,-190,260,'#ff5f8f'],[-430,-200,270,'#fff27a'],[430,-196,270,'#fff']].forEach(([x,y,z,c])=>{tap([[x,-y,z],[x,-(y+16),z]],1.6,'#2f9640');for(let i=0;i<5;i++){const A=i*1.257;ball(x+Math.cos(A)*6,-(y+20+Math.sin(A)*6),z,4.6,4.6,3.4,c)}ball(x,-(y+20),z+3,3.6,3.6,3,'#ffb800')});
}

/* --- render: rata-rata banyak cahaya supaya bayangan lembut --- */
const R=new T.WebGLRenderer({alpha:true,antialias:false,preserveDrawingBuffer:true});R.shadowMap.enabled=true;R.shadowMap.type=T.PCFShadowMap;R.setClearColor(0,0);
const env=new T.PMREMGenerator(R).fromScene(new RoomEnvironment(),.04).texture;
const hal=(i,b)=>{let f=1,r=0;while(i){f/=b;r+=f*(i%b);i=Math.floor(i/b)}return r};
export function render(name,px=400,N=28,q=.88){
  const tanah=name.startsWith('tanah-'),d=tanah?[()=>ground(TANAH[name.slice(6)]),0,0,1600,900]:D[name],[f,ry,rx,w=200,h=200,floor]=d;
  cx=cy=100;ox=oy=0;const S=new T.Scene();S.environment=env;S.environmentIntensity=.55;G=new T.Group();S.add(G);f();
  const O=new T.Group();O.add(G);S.add(O);O.rotation.set(rx,ry,0,'XYZ');
  if(floor){const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d'),g=x.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,'#0a2440aa');g.addColorStop(.55,'#0a244066');g.addColorStop(1,'#0a244000');x.fillStyle=g;x.fillRect(0,0,256,256);const p=new T.Mesh(new T.PlaneGeometry(2.1,1.5),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}));p.rotation.x=-Math.PI/2;p.position.set(0,(cy-floor)/100,.12);O.add(p)}
  const pw=Math.round(w>=h?px:px*w/h),ph=Math.round(w>=h?px*h/w:px);let cam;
  if(tanah){cam=new T.PerspectiveCamera(30,pw/ph,.1,100);cam.position.set(0,1.9,14.5);cam.lookAt(0,.75,0)}
  else{const fv=15,hh=h/200*(1.05*(ZM.find(([q])=>q.test(name))?.[1]||1));cam=new T.PerspectiveCamera(fv,w/h,.1,100);cam.position.z=hh/Math.tan(fv/2*Math.PI/180);cam.lookAt(0,0,0)}
  const L=[0,1].map(()=>{const l=new T.DirectionalLight('#fff',1);l.castShadow=true;l.shadow.mapSize.set(tanah?2048:1024,tanah?2048:1024);const c=l.shadow.camera,s=tanah?11:2.1;c.left=c.bottom=-s;c.right=c.top=s;c.near=.1;c.far=tanah?50:12;l.shadow.bias=tanah?-.002:-.0015;l.shadow.normalBias=tanah?.04:.018;S.add(l);S.add(l.target);return l});
  L[0].color.set('#fff3e0');L[1].color.set('#e6f2ff');const far=tanah?24:6;
  const rt=new T.WebGLRenderTarget(pw,ph,{type:T.FloatType,samples:0}),A=new Float32Array(pw*ph*4),B=new Float32Array(pw*ph*4);
  for(let i=1;i<=N;i++){const a=hal(i,2),b=hal(i,3),c=hal(i,5),e=hal(i,7),an=a*6.283,r=Math.sqrt(b)*.28;
    L[0].position.set(-.55+Math.cos(an)*r,.95+Math.sin(an)*r,.95).normalize().multiplyScalar(far);L[0].intensity=2.35;
    const p=c*6.283,y=Math.sqrt(1-e*.98),s=Math.sqrt(1-y*y);L[1].position.set(Math.cos(p)*s,y*.9+.05,Math.sin(p)*s*.8+.35).normalize().multiplyScalar(far);L[1].intensity=1.25;
    cam.setViewOffset(pw,ph,a-.5,b-.5,pw,ph);R.setRenderTarget(rt);R.clear();R.render(S,cam);R.readRenderTargetPixels(rt,0,0,pw,ph,B);for(let j=0;j<A.length;j++)A[j]+=B[j]}
  const cv=document.createElement('canvas');cv.width=pw;cv.height=ph;const x=cv.getContext('2d'),im=x.createImageData(pw,ph),P=im.data,g=v=>{v=v>.7?.7+.3*(1-Math.exp(-(v-.7)/.3)):v;return 255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)};
  for(let j=0;j<ph;j++)for(let i=0;i<pw;i++){const s=((ph-1-j)*pw+i)*4,t=(j*pw+i)*4,al=A[s+3]/N;if(al<=.002)continue;for(let k=0;k<3;k++)P[t+k]=g(Math.max(0,A[s+k]/N/al));P[t+3]=Math.min(255,al*255)}
  x.putImageData(im,0,0);rt.dispose();S.traverse(m=>{if(m.geometry)m.geometry.dispose();if(m.material){m.material.map?.dispose();m.material.dispose()}});L.forEach(l=>l.shadow.map?.dispose());
  return cv.toDataURL('image/webp',q)}
window.render=render;window.D=D;window.TANAH=TANAH;window.siap=1;
