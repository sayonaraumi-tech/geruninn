// 小野田月次請求 (dynast合同会社) is always 銀行振込 (t88u/t89u): entering the 小野田 tab after a 現金 領収書 no longer carries 現金 into
// the monthly invoice, no payment-method choice is shown for it, and a month saved as 現金 before the fix is corrected by the existing
// monthly regeneration (訂正版) with the same sale. Real Firestore emulator; only Authentication is a test adapter.
const openSavedActions=require('./saved-actions.cjs');
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 const a=await import('/sdk/firebase-app.js'),f=await import('/sdk/firebase-firestore.js');let db,cb;
 return {initialize:async()=>{},observeAuth:next=>{cb=next;next(null);return()=>{}},claims:async u=>u.claims,
 signIn:async email=>{const role=email.startsWith('admin')?'admin':'staff';db=f.getFirestore(a.initializeApp({projectId:'demo-tsukinowa'},crypto.randomUUID()));f.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'ui-'+role,role,companyId:'tsukinowa'}});await cb({uid:'ui-'+role,email,claims:{role,companyId:'tsukinowa'}})},signOut:async()=>cb(null),
 listen:(p,m,next,error)=>f.onSnapshot(m?f.collection(db,p):f.doc(db,p),{includeMetadataChanges:true},s=>next(m?s.docs.map(d=>({id:d.id,...d.data()})):s.exists()?{id:s.id,...s.data()}:null,{fromCache:s.metadata.fromCache}),error),
 list:async p=>(await f.getDocsFromServer(f.collection(db,p))).docs.map(d=>({id:d.id,...d.data()})),
 transaction:fn=>f.runTransaction(db,tx=>fn({get:async p=>{const s=await tx.get(f.doc(db,p));return s.exists()?s.data():null},set:(p,v)=>tx.set(f.doc(db,p),v)})),timestamp:f.serverTimestamp,
 digest:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')};};`;
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;try{
 if(pathname==='/firebase-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',projectId:'demo-tsukinowa',authDomain:'test',appId:'test'}}));}
 if(pathname==='/js/firebase-driver.js'){res.setHeader('Content-Type','text/javascript');return res.end(driver);}
 if(pathname.startsWith('/sdk/')){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(path.join(root,'node_modules/firebase',path.basename(pathname)),'utf8').replaceAll('https://www.gstatic.com/firebasejs/12.19.0/','/sdk/'));}
 const file=path.join(root,pathname==='/'?'index.html':pathname);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(file));
 }catch{res.statusCode=404;res.end();}});
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-tsukinowa',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});await env.clearFirestore();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true}),errors=[];
 try{
 async function device(role,width){const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept('test'):d.type()==='confirm'?d.accept():d.dismiss());await p.route('https://**/*',r=>r.fulfill({body:''}));await p.clock.setFixedTime(new Date('2026-11-30T21:00:00+09:00'));await p.goto(base);await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await p.locator('#bizCloudAccountButton').click();await p.locator('#cloudEmail').fill(role+'@example.com');await p.locator('#cloudPassword').fill('password');await p.locator('#cloudLogin').click();await p.waitForFunction(()=>document.getElementById('coreSyncStatus').textContent==='クラウド同期済');await p.getByRole('button',{name:'閉じる',exact:true}).click();return p;}
 for(const width of [1280,390]){
  await env.clearFirestore();const page=await device('admin',width);
  const sale=()=>page.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('sales')).filter(r=>r.payload.docType==='onoda').map(r=>({id:r.id,method:r.payload.paymentMethod,documentId:r.payload.documentId})));
  const tab=async type=>{await page.evaluate(t=>{bizSwitchPage('chohyo');document.querySelector(`.tab[data-type="${t}"]`).click();},type);await page.waitForTimeout(600);};
  // a 現金 領収書 first, then the 小野田 tab (the user's path)
  await tab('receipt');await page.evaluate(()=>{paymentMethod.value='現金';recalc();});
  await tab('onoda');
  assert.equal(await page.locator('#paymentMethodRow').isVisible(),false,'no payment-method choice for 小野田');
  assert.equal(await page.evaluate(()=>paymentMethod.value),'銀行振込');
  await page.evaluate(()=>{invoiceDate.value='2026-11-30';salesDate.value='2026-11-30';items=[{content:'11/2 港区 クロス',qty:10,unit:'m',unitAuto:true,price:1000,taxable:true}];renderItemEditor();recalc();});
  assert.equal(await page.evaluate(()=>collectFormState().paymentMethod),'銀行振込','the 小野田 snapshot is 銀行振込');
  // even if 現金 is set on the hidden field (old draft / 日程読込), the 小野田 snapshot stays 銀行振込
  await page.evaluate(()=>{paymentMethod.value='現金';});assert.equal(await page.evaluate(()=>collectFormState().paymentMethod),'銀行振込');
  // a month saved as 現金 before this fix (the stored record is not rewritten)
  await page.evaluate(async()=>{const s=TsukinowaBusiness.cleanSnapshot({...collectFormState(),paymentMethod:'現金'});TsukinowaBusinessUI.getSync().enqueue({type:'saveDocument',snapshot:s,expectedRevision:0,operationId:crypto.randomUUID()});await TsukinowaBusinessUI.getSync().flush();});
  await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  const before=await sale();assert.equal(before.length,1);assert.equal(before[0].method,'現金','legacy record as stored');
  // the existing 小野田 monthly regeneration (訂正版) saves it as 銀行振込, same sale
  await tab('invoice');await tab('onoda');
  await page.waitForFunction(()=>history.length||true);
  assert.equal(await page.evaluate(()=>paymentMethod.value),'銀行振込');
  await page.evaluate(async()=>{items=[{content:'11/2 港区 クロス',qty:10,unit:'m',unitAuto:true,price:1000,taxable:true}];renderItemEditor();recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();});
  await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  const after=await sale();assert.equal(after.length,1,'same sale, no second sale');assert.equal(after[0].id,before[0].id);assert.equal(after[0].method,'銀行振込');assert.notEqual(after[0].documentId,before[0].documentId,'saved as a 訂正版');
  const docs=await page.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('documents')).map(r=>[r.id,r.payload.status]));
  assert.equal(docs.find(d=>d[0]===before[0].documentId)?.[1],'revised');
  // 銀行照合: the 小野田 sale is a manual-match candidate again (cash sales are not, unchanged rule)
  await page.evaluate(()=>bizSwitchPage('sales'));
  const rowSel=width>800?'#ddSalesList tbody tr':'#salesRows tr';
  await page.waitForFunction(sel=>[...document.querySelectorAll(sel)].some(r=>r.textContent.includes('dynast')),rowSel);
  const row=await page.evaluate(sel=>[...document.querySelectorAll(sel)].map(r=>r.textContent).find(t=>t.includes('dynast')),rowSel);
  if(width>800){assert.match(row,/銀行振込/);assert.doesNotMatch(row,/現金/);}// the phone register has no 支払方法 column
  if(process.env.SHOT_T88){fs.mkdirSync(process.env.SHOT_T88,{recursive:true});await page.screenshot({path:path.join(process.env.SHOT_T88,'after-sales-onoda-'+width+'.png')});}
  await page.context().close();console.log('PASS '+width+'px: 小野田 is 銀行振込 after a 現金 領収書, no choice shown, a 現金 month is corrected by regeneration with the same sale');
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close();await env.cleanup();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
