// t90u 支出CSV取込: a line whose 科目 is not an expense category (4行) used to vanish from the list and silently disable
// 確認した支出を取込 (a disabled button looked active). Now the line is listed with its reason and an in-place 科目 select, the
// valid lines import with a message naming the skipped line, choosing the 科目 imports it too, and the table fits the dialog with
// dates on one line. Synthetic fixture CSV only. Real Firestore emulator; only Authentication is a test adapter.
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
const CSV=['日付,科目,支払方法,金額,取引先,内容・備考','2026-11-02,旅費交通費,現金,800,タイムズテスト町,駐車場','2026-11-05,車両費,現金,5200,ENEOSテスト町,ガソリン','2026-11-08,ガソリン,現金,4800,出光葛飾,ガソリン','2026-11-10,旅費交通費,現金,600,三井のリパーク,駐車場','2026-11-14,車両費,現金,1709,コスモ石油,ガソリン','2026-11-18,旅費交通費,現金,400,タイムズ亀有,駐車場','2026-11-21,旅費交通費,現金,500,タイムズ金町,駐車場','2026-11-25,旅費交通費,現金,400,名鉄協商,駐車場'].join('\n');
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-tsukinowa',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});await env.clearFirestore();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true}),errors=[];
 try{
 for(const width of [1440,1024]){
  await env.clearFirestore();const dialogs=[];
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());d.accept();});await page.route('https://**/*',r=>r.fulfill({body:''}));await page.clock.setFixedTime(new Date('2026-11-30T21:00:00+09:00'));
  await page.goto(base);await page.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await page.locator('#bizCloudAccountButton').click();await page.locator('#cloudEmail').fill('admin@example.com');await page.locator('#cloudPassword').fill('password');await page.locator('#cloudLogin').click();await page.waitForFunction(()=>document.getElementById('coreSyncStatus').textContent==='クラウド同期済');await page.getByRole('button',{name:'閉じる',exact:true}).click();
  const expenses=()=>page.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('expenses')).filter(r=>!r.payload.deletedAt).length);
  const expensesReach=async n=>{for(let i=0;i<40;i++){if(await expenses()===n)return n;await page.waitForTimeout(250);}return expenses();};
  const shot=name=>process.env.SHOT_T88&&page.locator('#ddPark_expenseCsv').screenshot({path:`${process.env.SHOT_T88}/${name}-${width}.png`});
  await page.evaluate(()=>bizSwitchPage('expenses'));await page.getByRole('button',{name:'CSVインポート'}).click();
  assert.ok(await page.locator('#ddPark_expenseCsv').isVisible(),'支出CSV取込 dialog');
  await page.locator('#expenseFile').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(CSV)});
  await page.locator('#ddPark_expenseCsv').getByRole('button',{name:'取込前確認'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#expenseImportRows tbody tr').length===8);
  const status=()=>page.locator('#expenseImportPreview').innerText();
  assert.match(await status(),/8件 \/ 取込対象合計 9,609 \/ 重複候補 0件（スキップ） \/ エラー 1件 4行: 科目を確認してください。/);
  const lines=await page.$$eval('#expenseImportRows tbody tr',rs=>rs.map(r=>r.dataset.expenseLine));assert.deepEqual(lines,['2','3','4','5','6','7','8','9'],'row 4 is listed');
  assert.match(await page.locator('#expenseImportRows tr[data-expense-line="4"]').innerText(),/要修正.*科目を確認してください/s);
  assert.ok(await page.locator('#expenseImportRows [data-expense-cat="4"]').isVisible(),'in-place 科目 select');
  const fit=await page.evaluate(()=>{const w=document.querySelector('#expenseImportRows .biz-table-wrap'),t=w.querySelector('table'),dates=[...t.querySelectorAll('tbody td:nth-child(2)')];return {wrap:w.scrollWidth<=w.clientWidth+1,table:t.getBoundingClientRect().right<=w.getBoundingClientRect().right+1,dates:dates.every(td=>{const r=document.createRange();r.selectNodeContents(td);return new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size===1;})};});
  assert.deepEqual(fit,{wrap:true,table:true,dates:true},width+': no sideways scroll, dates on one line');
  assert.equal(await page.locator('#expenseImportCommit').isEnabled(),true,'the 7 valid lines can be imported');
  await shot('after-expense-csv-preview');
  // import the valid lines: the skipped line is named before and after
  await page.locator('#expenseImportCommit').click();
  await page.waitForFunction(()=>/件を同期キューに保存しました/.test(document.getElementById('expenseImportPreview').textContent));
  assert.match(dialogs.join('\n'),/4行（科目を確認してください。）\nは取込みません。残りの 7 件を取込みますか？/);
  assert.match(await status(),/^7件を同期キューに保存しました。重複はスキップします。 取込まなかった行: 4行（科目を確認してください。）$/);
  await page.evaluate(()=>TsukinowaBusinessUI.getSync().flush());await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  assert.equal(await expensesReach(7),7);
  await shot('after-expense-csv-imported');
  // the same file again: 7 duplicates; choosing 車両費 for line 4 makes it importable
  await page.locator('#ddPark_expenseCsv').getByRole('button',{name:'取込前確認'}).click();
  await page.waitForFunction(()=>/重複候補 7件/.test(document.getElementById('expenseImportPreview').textContent));
  await page.locator('#expenseImportRows [data-expense-cat="4"]').selectOption('車両費');
  await page.waitForFunction(()=>/取込対象$/.test(document.querySelector('#expenseImportRows tr[data-expense-line="4"]')?.textContent||''));
  assert.match(await status(),/取込対象合計 4,800 \/ 重複候補 7件（スキップ） \/ エラー 0件/);
  assert.match(await page.locator('#expenseImportRows tr[data-expense-line="4"]').innerText(),/車両費 \/ 手動選択/);
  await page.locator('#expenseImportCommit').click();
  await page.waitForFunction(()=>/^1件を同期キューに保存しました/.test(document.getElementById('expenseImportPreview').textContent));
  await page.evaluate(()=>TsukinowaBusinessUI.getSync().flush());await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  assert.equal(await expensesReach(8),8);
  const car=await page.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('expenses')).map(r=>r.payload).find(e=>e.vendor==='出光葛飾'));assert.equal(car.category,'車両費');assert.equal(car.amount,4800);assert.equal(car.paymentMethod,'現金');
  // nothing importable (7 duplicates, line 4 still says ガソリン in the CSV): the button is visibly disabled and the status says why
  await page.locator('#ddPark_expenseCsv').getByRole('button',{name:'取込前確認'}).click();
  await page.waitForFunction(()=>/重複候補 7件.*エラー 1件/.test(document.getElementById('expenseImportPreview').textContent));
  assert.match(await status(),/取込める行がありません/);assert.equal(await page.locator('#expenseImportCommit').isDisabled(),true);
  assert.ok(Number(await page.locator('#expenseImportCommit').evaluate(b=>getComputedStyle(b).opacity))<0.6,'a disabled button looks disabled');
  await ctx.close();console.log('PASS '+width+'px: 支出CSV取込 lists the 科目 error line with an in-place 科目, imports the valid lines naming the skipped one, the fixed line imports, table fits');
 }
 assert.deepEqual(errors,[]);
 }finally{await browser.close();await env.cleanup();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
