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
test('B3: no empty catch blocks remain (intentional fallbacks carry a comment)',()=>{
 const empty=[];for(const [name,src] of [['index.html',html],...Object.entries(js)])for(const m of src.matchAll(/catch\s*(\([^)]*\))?\s*\{\s*\}/g))empty.push(name+':'+src.slice(0,m.index).split('\n').length);
 assert.deepEqual(empty,[]);
});
test('B3: an outbox that cannot be saved after a refusal is reported (once per failure) instead of ignored',async()=>{
 const {createSync}=require('../js/business-sync');
 const values=new Map();let failOutbox=false;const reported=[],warned=[];
 const storage={getItem:k=>values.get(k)??null,setItem(k,v){if(failOutbox&&k.endsWith('_outbox'))throw Error('QuotaExceededError');values.set(k,v);}};
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'u'}}),listRecords:async()=>[],transact:async()=>{throw Object.assign(Error('rules denied'),{code:'permission-denied'});}};
 const warn=console.warn;console.warn=(...a)=>warned.push(a.join(' '));
 try{
  const failures=[];const sync=createSync({client,storage,online:()=>true,onFailure:(c,e)=>failures.push(e),onStorageError:(ctx,e)=>reported.push(ctx+':'+e.message)});
  sync.enqueue({type:'test',operationId:'op1'});failOutbox=true;await sync.flush();await new Promise(r=>setTimeout(r,0));
  assert.equal(failures.length,1);assert(sync.getQueue()[0].blocked,'still blocked in memory');
 }finally{console.warn=warn;}
 assert.deepEqual(reported,['outbox-save:QuotaExceededError']);assert(warned.some(w=>w.includes('outbox-save')));
});
