// node render.js [saring] [ukuran] [sampel] : merender model.js ke ../../gambar/*.webp (perlu: npm i three, playwright)
const {chromium}=require('playwright'),fs=require('fs'),path=require('path');
const out=process.env.OUT||path.join(__dirname,'../../gambar'),three=process.env.THREE||path.dirname(require.resolve('three/package.json')),re=new RegExp(process.argv[2]||'.'),px=+process.argv[3]||400,N=+process.argv[4]||28;
fs.mkdirSync(out,{recursive:true});
const s=require('http').createServer((q,r)=>{const u=q.url;if(u==='/'){r.setHeader('content-type','text/html');return r.end('<script type="importmap">{"imports":{"three":"/t/build/three.module.js","three/addons/":"/t/examples/jsm/"}}</script><script type="module" src="/model.js"></script>')}
 r.setHeader('content-type','text/javascript');const f=u.startsWith('/t/')?path.join(three,u.slice(3)):path.join(__dirname,u);fs.existsSync(f)?r.end(fs.readFileSync(f)):(r.statusCode=404,r.end())}).listen(0,async()=>{
 const url='http://localhost:'+s.address().port;let q;const t=Date.now();
 await Promise.all([0,1,2,3].map(async w=>{const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']}),p=await b.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()==='error'&&console.log(m.text().slice(0,300)));await p.goto(url);await p.waitForFunction(()=>window.siap,{timeout:20000});
  q=q||await p.evaluate(()=>[...Object.keys(D),...Object.keys(TANAH).map(k=>'tanah-'+k)]).then(a=>a.filter(n=>re.test(n)));
  for(let n;n=q.shift();){try{const g=n.startsWith('tanah-')?px*3.5|0:/^kiko/.test(n)?px*1.3|0:/^(balok|bunga-|kuman|gerbong)/.test(n)?px*.65|0:px;const d=await p.evaluate(([n,g,N])=>render(n,g,N),[n,g,n.startsWith('tanah-')?Math.min(N,20):N]);fs.writeFileSync(path.join(out,n+'.webp'),Buffer.from(d.split(',')[1],'base64'))}catch(e){console.log(n,e.message.slice(0,200))}}
  await b.close()}));
 console.log('selesai',((Date.now()-t)/1000).toFixed(0)+'s');s.close()});
