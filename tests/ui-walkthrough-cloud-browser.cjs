// Cloud mode (real Firestore emulator; only Authentication is a test adapter): ホーム 入金確認 flow in place, then the interaction
// walkthrough of every control on 9 pages at 1440, 1024 and 390 as admin. Run via firebase emulators:exec.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 const a=await import('/sdk/firebase-app.js'),f=await import('/sdk/firebase-firestore.js');let db,cb;
 return {initialize:async()=>{},observeAuth:next=>{cb=next;next(null);return()=>{}},claims:async u=>u.claims,
 signIn:async email=>{const role=email.startsWith('admin')?'admin':'staff';db=f.getFirestore(a.initializeApp({projectId:'demo-tsukinowa'},crypto.randomUUID()));f.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'ui-'+role,role,companyId:'tsukinowa'}});await cb({uid:'ui-'+role,email,claims:{role,companyId:'tsukinowa'}})},signOut:async()=>cb(null),
 listen:(p,m,next,error)=>f.onSnapshot(m?f.collection(db,p):f.doc(db,p),{includeMetadataChanges:true},s=>next(m?s.docs.map(d=>({id:d.id,...d.data()})):s.exists()?{id:s.id,...s.data()}:null,{fromCache:s.metadata.fromCache}),error),
 list:async p=>(await f.getDocsFromServer(f.collection(db,p))).docs.map(d=>({id:d.id,...d.data()})),
 transaction:fn=>f.runTransaction(db,tx=>fn({get:async p=>{const s=await tx.get(f.doc(db,p));return s.exists()?s.data():null},set:(p,v)=>tx.set(f.doc(db,p),v),delete:p=>tx.delete(f.doc(db,p))})),timestamp:f.serverTimestamp,
 digest:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')};};`;
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;try{
 if(pathname==='/firebase-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',projectId:'demo-tsukinowa',authDomain:'test',appId:'test'}}));}
 if(pathname==='/js/firebase-driver.js'){res.setHeader('Content-Type','text/javascript');return res.end(driver);}
 if(pathname.startsWith('/sdk/')){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(path.join(root,'node_modules/firebase',path.basename(pathname)),'utf8').replaceAll('https://www.gstatic.com/firebasejs/12.19.0/','/sdk/'));}
 const file=path.join(root,pathname==='/'?'index.html':pathname);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(file));
 }catch{res.statusCode=404;res.end();}});
const W=require('./ui-walkthrough-lib.cjs');
const PAGES=process.env.WALK_PAGES?process.env.WALK_PAGES.split(','):['dashboard','calendar','estimates','chohyo','savedDocs','sales','expenses','bank','settings'];
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-tsukinowa',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});await env.clearFirestore();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true});
 const out=process.argv[2]||'',report={},dead=[],errors=[];
 async function device(role,width){const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),p=await ctx.newPage();const st=W.track(p);await p.route('https://**/*',r=>r.fulfill({body:''}));await p.clock.setFixedTime(new Date('2026-11-28T10:00:00+09:00'));await p.goto(base);await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await p.locator('#bizCloudAccountButton').click();await p.locator('#cloudEmail').fill(role+'@example.com');await p.locator('#cloudPassword').fill('password');await p.locator('#cloudLogin').click();try{await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='ログイン済'&&/クラウド同期済|システム保存済/.test(document.getElementById('coreSyncStatus').textContent));}catch(e){console.error('login wait',width,await p.evaluate(()=>[document.getElementById('coreSyncStatus').textContent,document.getElementById('cloudStatus').textContent,document.getElementById('accountingMessage')?.textContent]));throw e;}await p.getByRole('button',{name:'閉じる',exact:true}).click();return {p,st,ctx};}
 try{
  const {p:desk,st:dst}=await device('admin',1440);
  for(const [c,d,amt] of [['クラウド田中様','2026-11-08',70000],['クラウド山田様','2026-11-12',50000]])await desk.evaluate(async([c,d,amt])=>{bizSwitchPage('chohyo');setDocType('invoice');document.getElementById('customerName').value=c;document.getElementById('invoiceDate').value=d;document.getElementById('salesDate').value=d;items=[{content:'クロス張替',qty:1,unit:'式',price:amt}];recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();},[c,d,amt]);
  await desk.waitForFunction(()=>bizState.sales.length===2);
  await desk.evaluate(async()=>{bizSwitchPage('expenses');expDate.value='2026-11-10';expCategory.value='旅費交通費';expMethod.value='現金';expAmount.value=1600;expVendor.value='駐車場';expMemo.value='';await addExpense();await TsukinowaBusinessUI.getSync().flush();});
  await desk.evaluate(()=>bizSwitchPage('dashboard'));
  const row=()=>desk.locator('#ddRecentSales tbody tr',{hasText:'クラウド田中様'});
  await row().locator('[data-dd-sale-pay]').click();
  assert.equal(await desk.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard','入金確認 stays on ホーム (cloud)');
  assert(await desk.locator('#ddPark_payment').isVisible());assert.match(await desk.locator('#ddPark_payment #paymentSale option:checked').innerText(),/クラウド田中様/);
  assert.equal(Number(await desk.locator('#paymentAmount').inputValue()),77000,'金額 = 未入金額 (税込)');
  if(out){fs.mkdirSync(out,{recursive:true});await desk.screenshot({path:path.join(out,'cloud-home-payment-dialog.png')});}
  await desk.locator('#paymentSubmit').click();
  await desk.waitForFunction(()=>!document.querySelector('#ddPark_payment').open);
  await desk.evaluate(()=>TsukinowaBusinessUI.getSync().flush());
  await desk.waitForFunction(()=>/入金済/.test([...document.querySelectorAll('#ddRecentSales tbody tr')].find(r=>r.textContent.includes('クラウド田中様'))?.textContent||''));
  assert.deepEqual(await row().locator('td:last-child button').allInnerTexts(),['編集']);
  assert.equal(await desk.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard');
  if(out)await desk.screenshot({path:path.join(out,'cloud-home-after-payment.png')});
  console.log('PASS cloud: ホーム 入金確認 opens 入金登録 in place, prefilled, saved, row → 入金済');
  // 対象売上 switched after the amount was prefilled (or a typo): an amount above the open amount is refused before it reaches the
  // outbox, so it cannot become a refused command that holds every later write (正式保存 included)
  await desk.locator('#ddRecentSales tbody tr',{hasText:'クラウド山田様'}).locator('[data-dd-sale-pay]').click();
  assert.equal(Number(await desk.locator('#paymentAmount').inputValue()),55000);
  await desk.locator('#paymentAmount').fill('55001');const n0=dst.msgs.length;
  await desk.locator('#paymentSubmit').click();
  await desk.waitForFunction(()=>!document.getElementById('paymentSubmit').disabled);
  assert.match(dst.msgs.slice(n0).join('\n'),/未収金額を超える入金です/);
  assert.equal(await desk.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().filter(x=>x.command.type==='payment').length),0,'nothing queued');
  assert(await desk.locator('#ddPark_payment').isVisible(),'the dialog stays open to correct the amount');
  await desk.locator('#paymentAmount').fill('');await desk.evaluate(()=>document.getElementById('ddPark_payment').close());
  console.log('PASS cloud: 入金登録 above the open amount is refused in the app (nothing queued, later saves are not held)');
  // 支出・現金 → 台帳・現金帳・学習ルール → 訂正 opens the 支出登録 dialog filled with that expense (desktop)
  await desk.evaluate(()=>bizSwitchPage('expenses'));await desk.locator('#ddExpenseLedgerOpen').click();
  await desk.locator('#ddPark_expenseLedger button',{hasText:'訂正'}).first().click();
  assert(await desk.locator('#ddPark_expenseForm').isVisible(),'訂正 shows the form dialog');assert.equal(await desk.locator('#ddPark_expenseLedger').isVisible(),false);
  assert.equal(await desk.locator('#ddPark_expenseForm #expVendor').inputValue(),'駐車場');assert.equal(Number(await desk.locator('#ddPark_expenseForm #expAmount').inputValue()),1600);
  if(out)await desk.screenshot({path:path.join(out,'cloud-expense-correction-dialog.png')});
  await desk.locator('#ddPark_expenseForm [data-park-close]').click();
  console.log('PASS cloud: 支出台帳 訂正 opens the 支出登録 dialog prefilled');
  for(const [width,dev] of [[1440,{p:desk,st:dst}],[1024,await device('admin',1024)],[390,await device('admin',390)]]){
   for(const target of PAGES){await dev.p.evaluate(t=>bizSwitchPage(t),target);if(out)await dev.p.screenshot({path:path.join(out,'cloud-'+width+'-'+target+'.png'),fullPage:true});const rows=await W.walk(dev.p,dev.st,target,width,dead);report[width+' '+target]=rows;console.log(`cloud ${width} ${target}: ${rows.length} controls exercised`);}
   errors.push(...dev.st.errors.map(e=>width+': '+e));
  }
 }finally{await browser.close();server.close();await env.cleanup();}
 if(out)fs.writeFileSync(path.join(out,'walkthrough-cloud.json'),JSON.stringify({report,dead,errors},null,1));
 if(dead.length)console.log('NO EFFECT:\n'+dead.join('\n'));if(errors.length)console.log('PAGE ERRORS:\n'+errors.join('\n'));
 assert.deepEqual(errors,[]);assert.deepEqual(dead,[]);
 console.log('PASS walkthrough (cloud): every control on 9 pages at 1440, 1024 and 390 has an effect, no page errors');
})().catch(e=>{console.error(e);process.exit(1);});
