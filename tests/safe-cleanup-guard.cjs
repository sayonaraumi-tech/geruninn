// Guards for the 2026-12-09 safe cleanup batches (behavior-preserving refactors only).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const js=Object.fromEntries(fs.readdirSync(path.join(root,'js')).filter(n=>n.endsWith('.js')).map(n=>[n,fs.readFileSync(path.join(root,'js',n),'utf8')]));
const all=[html,...Object.values(js)].join('\n');
const defined=name=>new RegExp(`function\\s+${name}\\s*\\(|(?:root|window|globalThis)\\.${name}\\s*=|(?:const|let|var)\\s+${name}\\s*=|\\b${name}\\s*:\\s*(?:async\\s*)?(?:function|\\()`).test(all);
test('every inline handler (static HTML and generated markup) calls a function that still exists',()=>{
 const names=new Set();
 for(const m of all.matchAll(/on(?:click|change|input|submit|keydown|keyup)=\\?["']\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\(/g))names.add(m[1]);
 assert(names.size>20,'handler scan found '+names.size);
 const missing=[...names].filter(n=>!['event','this','if','return'].includes(n)&&!defined(n));
 assert.deepEqual(missing,[]);
});
test('B1: removed dead code stays removed and the local history list keeps its recall action',()=>{
 for(const name of ['scrollToEl','openFile','kpiCards','deleteConfirmedHistory'])assert(!new RegExp('\\b'+name+'\\b').test(all),name);
 assert.match(html,/onclick="recallConfirmedHistory\(' \+ originalIndex \+ '\)"/);
});
test('B2: one HTML escaper; every alias encodes the same text as its historical implementation',()=>{
 const vm=require('node:vm'),pick=name=>{const m=html.match(new RegExp('function '+name+'\\s*\\([^)]*\\)\\s*\\{[^\\n]*\\}'));assert(m,name);return m[0];};
 const ctx=vm.createContext({});vm.runInContext(['htmlEscape','escapeHtml','escapeHistoryHtml','bizEsc','escapeAttr'].map(pick).join('\n'),ctx);
 const old={
  escapeHtml:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
  escapeHistoryHtml:s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  bizEsc:s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  escapeAttr:s=>String(s).replace(/"/g,'&quot;').replace(/</g,'&lt;')};
 const decode=s=>s.replace(/&(amp|lt|gt|quot|#39);/g,(_,e)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[e]));
 const corpus=['',null,undefined,0,12.5,'山田様','A&B','<script>alert(1)</script>','"quoted"',"it's",'&amp; &lt;','<img src=x onerror="a()">','a\nb','¥1,000'];
 for(const v of corpus){
  for(const n of ['escapeHtml','escapeHistoryHtml','bizEsc'])assert.equal(decode(ctx[n](v)),decode(old[n](v)),n+' '+v);
  assert.equal(ctx.htmlEscape(v),old.esc(v));assert.equal(ctx.escapeAttr(v),old.escapeAttr(v));
  for(const n of ['escapeHtml','escapeHistoryHtml','bizEsc','htmlEscape'])assert.doesNotMatch(ctx[n](v),/[<>"']/);
 }
 assert.match(html,/esc=htmlEscape;/);
 assert.equal((all.match(/replace\(\/&\/g,'&amp;'\)|\[&<>"'\]\/g/g)||[]).length,1,'only htmlEscape implements & escaping');
});
