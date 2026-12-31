const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 let cb;const records=window.testRecords=new Map(),listeners=[];
 const listing=p=>[...records].filter(([k])=>k.startsWith(p+'/')).map(([k,r])=>({id:k.split('/').at(-1),...structuredClone(r)}));
 window.testServerSet=(n,id,payload)=>records.set('companies/tsukinowa/'+n+'/'+id,{revision:1,payload});
 return {initialize:async()=>{},observeAuth:f=>{cb=f;f(null);return()=>{}},claims:async u=>u.claims,signIn:async()=>cb({uid:'test-admin',claims:{companyId:'tsukinowa',role:'admin'}}),signOut:async()=>cb(null),
 listen:(p,m,f)=>{listeners.push([p,f]);f(listing(p),{fromCache:false});return()=>{}},list:async p=>{window.testReads=(window.testReads||0)+1;return listing(p)},timestamp:()=>({seconds:1}),
 transaction:async fn=>{const writes=[];const result=await fn({get:async p=>structuredClone(records.get(p)||null),set:(p,v)=>writes.push([p,v])});for(const [p,v]of writes)records.set(p,v);for(const[p,f]of listeners)f(listing(p),{fromCache:false});return result},
 digest:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')};};`;
const server=http.createServer((req,res)=>{try{const u=new URL(req.url,'http://localhost').pathname;
 if(u==='/js/firebase-driver.js'){res.setHeader('Content-Type','text/javascript');return res.end(driver);}
 if(u==='/firebase-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',projectId:'test',authDomain:'test',appId:'test'}}));}
 const f=path.join(root,u==='/'?'index.html':u);res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(f));
 }catch{res.writeHead(404).end();}});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true});
 try{for(const width of [1280,390]){
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.dismiss());await p.route('https://**/*',r=>r.fulfill({body:''}));await p.goto('http://127.0.0.1:'+server.address().port);
 await p.locator('#cloudStatus').filter({hasText:'未ログイン'}).waitFor({state:'attached'});await p.locator('#bizCloudAccountButton').click();await p.locator('#cloudEmail').fill('admin@example.com');await p.locator('#cloudPassword').fill('test');await p.locator('#cloudLogin').click();await p.locator('#coreSyncStatus').filter({hasText:'クラウド同期済'}).waitFor({state:'attached'});await p.locator('#cloudDialog').press('Escape');
 await p.clock.setFixedTime(new Date('2026-12-30T14:23:00Z'));
 for(const n of [15,24,25,35]){
 const result=await p.evaluate(async n=>{
  for(const key of [...testRecords.keys()])if(key.includes('/calendarLinks/'))testRecords.delete(key);const ev=(i,extra={})=>({id:'event'+i,googleEventId:'google'+i,date:'2026-09-30',start:'2026-09-30',updated:'2026-09-30T00:00:00Z',title:'小野田、施工'+i+'、1米',googleLatestTitle:i===n-1?'小野田，サンプルハイツ川崎サウスdue201，51.6米':'小野田、施工'+i+'、1米',googleOriginalDescription:'<p>TimeTree转录：截图未显示具体时间</p>',...extra});
  for(let i=0;i<n;i++)testServerSet('calendarLinks','event'+i,ev(i));
  testServerSet('calendarLinks','duplicate',ev(0,{id:'duplicate',updated:'2026-09-29T00:00:00Z'}));
  testServerSet('calendarLinks','cancelled',ev(99,{googleStatus:'cancelled'}));testServerSet('calendarLinks','deleted',ev(98,{deletedAt:'2026-09-30'}));testServerSet('calendarLinks','outside',ev(97,{date:'2026-10-01'}));
  bizState.calendar=[];document.getElementById('calendarMonth').value='2026-09';await importOnodaFromCalendar();
  document.getElementById('carryoverMonth').value='8月分';document.getElementById('carryoverAmount').value=n===35?'9000':'0';recalc();
  const snapshot=collectFormState();togglePreview();if(n===35){if(document.getElementById('dCarryoverLabel').textContent!=='8月分繰越額')throw Error('carryover label');if(!document.getElementById('dCarryoverAmount').textContent.includes('9,000'))throw Error('carryover amount');if(document.getElementById('invItems').textContent.includes('未入金'))throw Error('carryover detail');if(document.getElementById('dGrandTotal').textContent!==fmtNum(bizCalcDocumentTotal(snapshot)+9000)+' 円')throw Error('payment total');}
  else if(!document.getElementById('dCarryoverRow').hidden)throw Error('zero carryover visible');
  return {issueDate:snapshot.invoiceDate,saleDate:snapshot.salesDate,printedDate:document.getElementById('dDate').textContent,count:items.length,rows:document.querySelectorAll('#invItems tr:not(.empty)').length,last:items.find(x=>x.sourceEventId==='event'+(n-1)),total:bizCalcDocumentTotal(collectFormState()),multipage:document.querySelector('.invoice').classList.contains('multipage-onoda'),owner:document.getElementById('previewArea').parentElement.id,reads:testReads};
 },n);
 assert.equal(result.issueDate,'2026-12-30');assert.equal(result.saleDate,'2026-09-30');assert.equal(result.printedDate,'2026年12月30日');
 assert.equal(result.count,n);assert.equal(result.rows,n);assert.equal(result.last.qty,51.6);assert.equal(result.total,Math.round((n-1+51.6)*1100));assert.equal(result.multipage,n>16);assert.equal(result.owner,'pageChohyo');assert(result.reads>0);
 const pdf=await p.evaluate(async()=>{
  window.testPDF={pages:0,images:[]};const api={internal:{getNumberOfPages:()=>1},deletePage:()=>{},addPage:()=>testPDF.pages++,addImage:(_data,_kind,_x,_y,w,h)=>testPDF.images.push([w,h]),save:()=>testPDF.saved=true};
  window.html2pdf=()=>{const worker={set:()=>worker,from:el=>{testPDF.currentLabel=el.querySelector('#dCurrentAmountRow .lbl').textContent;testPDF.grandLabel=el.querySelector('#dGrandLabel').textContent;testPDF.carryoverLabel=el.querySelector('#dCarryoverLabel').textContent;testPDF.sourceRows=el.querySelectorAll('#invItems tr:not(.empty)').length;const c=document.createElement('canvas');c.width=794;c.height=Math.ceil(el.getBoundingClientRect().height);worker.canvas=c;return worker},toCanvas:()=>worker,toPdf:()=>worker,get:k=>Promise.resolve(k==='canvas'?worker.canvas:api)};return worker};
  await doPrint();await new Promise(r=>setTimeout(r,500));await TsukinowaBusinessUI.getSync().flush();const docs=await TsukinowaBusinessUI.getClient().listRecords('documents');return {...testPDF,savedRows:docs.find(r=>r.payload.status==='active')?.payload.snapshot.items.length,carryover:docs.find(r=>r.payload.status==='active')?.payload.snapshot.carryoverAmount,saleTotal:(await TsukinowaBusinessUI.getClient().listRecords('sales'))[0]?.payload.amount,savedTotal:docs.find(r=>r.payload.status==='active')?.payload.amount,error:document.getElementById('cloudError').textContent,queue:TsukinowaBusinessUI.getSync().getQueue()};
 });if(!pdf.savedRows)console.log(pdf);assert(pdf.saved);assert.equal(pdf.currentLabel,'今回請求額');assert.equal(pdf.grandLabel,'合計');if(n===35)assert.equal(pdf.carryoverLabel,'8月分繰越額');assert.equal(pdf.sourceRows,n);assert.equal(pdf.savedRows,n);assert.equal(pdf.savedTotal,result.total);assert.equal(pdf.saleTotal,result.total);assert.equal(pdf.carryover,n===35?9000:0);assert(pdf.pages>=2);assert.equal(pdf.images.length,pdf.pages);assert(pdf.images.every(([w,h])=>w===210&&h===297));
 }
 // A regenerated monthly invoice is a revision of the same sale, using the new server value.
 const changed=await p.evaluate(async()=>{const r=testRecords.get('companies/tsukinowa/calendarLinks/event34');r.payload.googleLatestTitle='小野田，サンプルハイツ川崎サウスdue201，62.6米';await importOnodaFromCalendar({month:'2026-09'});const s=collectFormState();saveConfirmedHistory(s);await TsukinowaBusinessUI.getSync().flush();return {qty:items.find(x=>x.sourceEventId==='event34').qty,sales:await TsukinowaBusinessUI.getClient().listRecords('sales'),docs:await TsukinowaBusinessUI.getClient().listRecords('documents')};});assert.equal(changed.qty,62.6);assert.equal(changed.sales.length,1);assert.equal(changed.docs.filter(x=>x.payload.status==='active').length,1);
 await p.evaluate(()=>{if(!document.getElementById('previewArea').classList.contains('show'))togglePreview();});assert(await p.locator('#previewArea').isVisible());
 for(const route of ['calendar','estimates','sales','expenses','bank','dashboard']){
  await p.evaluate(route=>bizSwitchPage(route),route);assert(!(await p.locator('#previewArea').isVisible()));assert.equal(await p.locator('#previewArea').evaluate(x=>x.classList.contains('show')),false);
  // Desktop design (>800px): the preview opens by itself whenever 帳票 is shown; mobile still uses the toggle.
  await p.evaluate(()=>{bizSwitchPage('chohyo');if(innerWidth<=800)togglePreview();});assert(await p.locator('#previewArea').isVisible());
 }
 await p.evaluate(()=>bizSwitchPage('calendar'));await p.goBack();assert.equal(await p.locator('.app-page.active').getAttribute('id'),'pageChohyo');assert.equal(await p.locator('#previewArea').isVisible(),width>800);if(width>800)assert.equal(await p.locator('#dCustomer').innerText(),await p.locator('#customerName').inputValue(),'desktop preview shows the current form, not stale data');await p.goForward();assert.equal(await p.locator('.app-page.active').getAttribute('id'),'pageCalendar');assert(!(await p.locator('#previewArea').isVisible()));
 const restored=await p.evaluate(()=>{const saved=loadConfirmedHistory().find(h=>h.docType==='onoda'&&h.documentStatus==='active');applyFormState(saved,'onoda');const restored={month:document.getElementById('carryoverMonth').value,amount:document.getElementById('carryoverAmount').value,total:document.getElementById('dGrandTotal').textContent,locked:document.getElementById('carryoverAmount').disabled};const legacy={...saved};delete legacy.carryoverMonth;delete legacy.carryoverAmount;applyFormState(legacy,'onoda');restored.legacyHidden=document.getElementById('dCarryoverRow').hidden;restored.legacyAmount=collectFormState().carryoverAmount;for(const type of ['invoice','receipt','estimate']){applyFormState({docType:type,items:[{content:'普通',qty:1,price:1000}],receiptTotal:1100},type);if(!document.getElementById('onodaCarryover').hidden||!document.getElementById('dCarryoverRow').hidden)throw Error('ordinary carryover leak');}return restored;});assert.equal(restored.month,'8月分');assert.equal(restored.amount,'9000');assert(restored.locked);assert(restored.legacyHidden);assert.equal(restored.legacyAmount,0);

 await p.evaluate(()=>{
  for(const [month,amount,label] of [['7月',9000,'7月分繰越額'],['',9000,'前回繰越額'],['7月',0,''],['7月','','']]){
   applyFormState({docType:'onoda',invoiceDate:'2026-08-31',items:[{content:'施工',qty:767,price:1000},{content:'高速代',qty:1,price:710,taxable:false}],carryoverMonth:month,carryoverAmount:amount},'onoda');
   recalc();if(document.getElementById('dCarryoverRow').hidden!==!amount)throw Error('carryover visibility');
   if(amount&&document.getElementById('dCarryoverLabel').textContent!==label)throw Error('formal carryover label');
   if(document.querySelector('#dCurrentAmountRow .lbl').textContent!=='今回請求額'||document.getElementById('dGrandLabel').textContent!=='合計')throw Error('formal totals labels');
   const t=TsukinowaBusiness.onodaTotals(collectFormState());if(t.currentAmount!==844410||t.tax!==76700||t.paymentTotal!==844410+Number(amount))throw Error('financial totals changed');
  }
 });
 const cachePreview=await p.evaluate(async()=>{const sync=TsukinowaBusinessUI.getSync(),old=sync.recoveryStatus;sync.recoveryStatus=()=>({mode:'quota',message:'Quota exceeded'});try{const before=sync.getQueue().length;await importOnodaFromCalendar({month:'2026-09'});const allowed=saveConfirmedHistory();await doPrint();return {cache:isOnodaPreviewOnly(),warning:!document.getElementById('onodaSyncPreviewWarning').hidden,blocked:allowed===false,before,after:sync.getQueue().length};}finally{sync.recoveryStatus=old;}});assert.equal(cachePreview.cache,true);assert(cachePreview.warning);assert(cachePreview.blocked);assert.equal(cachePreview.before,cachePreview.after);await p.evaluate(()=>importOnodaFromCalendar({month:'2026-09'}));assert.equal(await p.evaluate(()=>isOnodaPreviewOnly()),false);
 assert.deepEqual(errors,[]);console.log('PASS '+width+'px: 15/24/25/35 complete rows, Tokyo generation date, September cutoff, quota cache preview cannot save or print, dedup/cancel/delete, all totals, PDF pages/save/revision, route preview and back/forward');await context.close();
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
