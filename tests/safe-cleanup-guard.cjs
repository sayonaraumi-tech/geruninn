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
test('B6: centralized constants keep every historical value and formula result',()=>{
 const A=require('../js/accounting.js');
 assert.deepEqual([...A.FISCAL_MONTHS],[10,11,12,1,2,3,4,5,6,7,8,9]);
 for(let y=2024;y<=2028;y++){
  assert.deepEqual(A.periodFilter({year:y}).start?A.periodFilter({year:y}).start:null,y+'-10-01');
  for(let m=1;m<=12;m++){
   const mm=String(m).padStart(2,'0'),ym=y+'-'+mm;
   const old={currentFY:+ym.slice(0,4)-(+ym.slice(5)<10?1:0),yearEnd:Number((ym+'-15').slice(0,4))-(Number((ym+'-15').slice(5,7))<10?1:0),monthKey:(m>=10?y:y+1)+'-'+mm};
   assert.equal(A.fiscalYearOf(ym),old.currentFY,ym);assert.equal(A.fiscalYearOf(ym+'-15'),old.yearEnd,ym);assert.equal(A.fiscalYearOf((ym+'-15').replaceAll('-','/')),old.yearEnd);
   assert.equal(A.fiscalMonthKey(y,m),old.monthKey);
  }
 }
 assert.equal(A.fiscalYearOf(''),null);assert.equal(A.fiscalYearOf(undefined),null);
 const p=A.periodFilter({year:2026});assert.equal(p.start,'2026-10-01');assert.equal(p.end,'2027-09-30');
 assert.match(html,/const COMPANY_INVOICE_REG_NO = 'T7040003023888';/);assert.match(html,/const INVOICE_REGISTRATION_START_DATE = '2026-10-01';/);
 assert.equal((all.match(/'2026-10-01'/g)||[]).length,1,'registration start date defined once');
 assert.equal((all.match(/<10\?1:0/g)||[]).length,0,'no inline fiscal-year formula left');
 assert.match(js['business-domain.js'],/RECEIPT_PAYMENT_METHODS=Object\.freeze\(\['現金','銀行振込','プラットフォーム経由','その他','オンライン決済'\]\)/);
 assert.equal(A.AGING_WARN_DAYS,30);
});
test('A-07: the 印影 image is embedded once and the 領収書 bottom seal copies it',()=>{
 const imgs=[...html.matchAll(/data:image\/png;base64,[A-Za-z0-9+\/=]+/g)].map(m=>m[0]);
 assert.equal(imgs.length,new Set(imgs).size,'no duplicated embedded image');
 assert.match(html,/<img class="seal-bottom" id="sealBottom" alt="seal">/);
 assert.match(html,/document\.getElementById\('sealBottom'\)\.src = document\.getElementById\('sealMid'\)\.getAttribute\('src'\);/);
 assert(html.indexOf('id="sealBottom"')<html.indexOf("getElementById('sealBottom')"),'copy runs after the element is parsed');
});
test('B8: removed CSS was fully overridden; the overriding rules that make the removal safe are still present',()=>{
 for(const gone of ['#pageDashboard .home-secondary .biz-card{gap:8px}','body.dd .biz-sync,body.dd .biz-user{color:var(--dd-mut)}','body.dd #ddRecentSales{margin-top:13px}','body.dd #ddCalendar,body.dd #ddCompanyInfo{grid-template-columns:1fr}','top:72px;bottom:0;'])assert(!html.includes(gone),gone);
 for(const keep of ['body.dd #bizNav{bottom:118px}','body.dd .biz-sync,body.dd .biz-user{position:fixed;','color:var(--dd-side-mut)}','body.dd #ddRecentSales{margin-top:12px}','body.dd #ddCompanyInfo{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);'])assert(html.includes(keep),keep);
 assert.match(html,/#pageDashboard \.home-secondary \.biz-card\{[^}]*gap/,'a later home-secondary card gap rule still applies');
});
