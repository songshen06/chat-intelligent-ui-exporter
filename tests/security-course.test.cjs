const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('../scripts/i18n-env.cjs'),render=require('../extension/dil-render.js'),ob=require('../extension/obsidian-send.js');
const {content}=require('./public/interactive-course.cjs');
function folder(name='vault'){const dirs=new Map(),files=new Map();return{name,dirs,files,async getDirectoryHandle(n,{create=false}={}){if(!dirs.has(n)){if(!create)throw Object.assign(Error('missing'),{name:'NotFoundError'});dirs.set(n,folder(n));}return dirs.get(n);},async getFileHandle(n){return{createWritable:async()=>({write:async b=>files.set(n,b),close:async()=>{}})};}};}
test('all model course frames stay opaque, offline, and cannot escape via popups',()=>{
 const page=render.appBlockFrame({content,title:'Course'}),d=new JSDOM(page).window.document,f=d.querySelector('iframe');assert.equal(f.getAttribute('sandbox'),'allow-scripts');
 const child=new JSDOM(f.srcdoc).window.document;assert.match(child.querySelector('meta[http-equiv]').content,/connect-src 'none'/);assert.match(child.querySelector('meta[http-equiv]').content,/form-action 'none'/);
 assert.equal(child.querySelectorAll('script[src]').length,0);assert.equal(child.querySelectorAll('script[data-offline-library]').length,2);assert.ok(child.querySelector('#rows'));assert.ok(child.querySelector('#chart'));
 const manifest=JSON.parse(fs.readFileSync('extension/manifest.json'));assert.match(manifest.content_security_policy.sandbox,/connect-src 'none'/);assert.match(manifest.content_security_policy.sandbox,/worker-src blob:/);
});
test('library compatibility map rejects unknown hosts and incompatible major versions',()=>{
 assert.equal(render.courseLibrary('https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js'),'chart');assert.equal(render.courseLibrary('https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js'),'d3');
 for(const u of ['https://evil.invalid/npm/chart.js','https://cdn.jsdelivr.net/npm/chart.js@2.9.4','https://cdn.jsdelivr.net/npm/chart.js-malicious','http://cdn.jsdelivr.net/npm/chart.js'])assert.equal(render.courseLibrary(u),null);
});
test('long asset names retain extensions, do not collide, and links follow renaming',async()=>{
 const v=folder(),prefix='a'.repeat(90),paths=[`files/${prefix}-one.csv`,`files/${prefix}-two.csv`];const r=await ob.writeJob(v,'',{meta:{title:'Course'},md:paths.map(p=>`[file](${p})`).join('\n'),files:paths.map((path,i)=>({path,blob:new Blob([String(i)])}))});
 const h=v.dirs.get(r.name),files=h.dirs.get('files'),md=await h.files.get(r.name+'.md').text();assert.equal(files.files.size,2);for(const path of files.files.keys()){assert.ok(path.endsWith('.csv'));assert.ok(md.includes(`](files/${path})`));}assert.equal(r.bytes,Buffer.byteLength(md)+2);
});
test('parallel same-title saves allocate independent notes',async()=>{
 const v=folder();const out=await Promise.all(['one','two'].map(md=>ob.writeJob(v,'',{meta:{title:'Same'},md,files:[]})));assert.notEqual(out[0].notePath,out[1].notePath);assert.equal(v.dirs.size,2);
});
test('standalone open uses a trusted sandbox shell and noopener',()=>{
 const exporter=require('../extension/html-export.js'),d=new JSDOM('<script id="export-data">{"messages":[]}</script><script id="dil-runtime">""</script><figure class="appblock"><button class="ab-open">Open</button><iframe class="ab-frame"></iframe></figure>',{runScripts:'outside-only'}),w=d.window;let blob,args;
 w.document.querySelector('iframe').srcdoc='<script>parent.document.body.innerHTML="bad"</script>';w.URL.createObjectURL=b=>(blob=b,'blob:test');w.URL.revokeObjectURL=()=>{};w.open=(...a)=>args=a;w.eval(`(${exporter.pageController})()`);w.document.querySelector('button').click();assert.equal(args[2],'noopener,noreferrer');assert.equal(blob.type,'text/html');w.close();
});
test('static card SVG cannot inject event handlers or obfuscated script URLs into the parent export',()=>{
 const tree={type:'svg',props:{onload:'window.PWNED=true'},children:[{type:'use',props:{'xlink:href':'java\tscript:alert(1)',onerror:'alert(1)'},children:[]}]};
 const html=render.toHtml(tree);assert.doesNotMatch(html,/onload|onerror|javascript|java\tscript/i);assert.match(html,/<svg/);
});
