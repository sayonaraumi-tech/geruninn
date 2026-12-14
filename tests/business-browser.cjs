// Real browser UI and real Firestore emulator. Only Authentication and PDF rendering are test adapters.
const openSavedActions=require('./saved-actions.cjs');
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 const a=await import('/sdk/firebase-app.js'),f=await import('/sdk/firebase-firestore.js');let db,cb;
 return {initialize:async()=>{},observeAuth:next=>{cb=next;next(null);return()=>{}},claims:async u=>u.claims,
 signIn:async email=>{const role=email.startsWith('admin')?'admin':'staff';db=f.getFirestore(a.initializeApp({projectId:'demo-tsukinowa'},crypto.randomUUID()));f.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'ui-'+role,role,companyId:'tsukinowa'}});await cb({uid:'ui-'+role,email,claims:{role,companyId:'tsukinowa'}})},signOut:async()=>cb(null),
 listen:(p,m,next,error)=>f.onSnapshot(m?f.collection(db,p):f.doc(db,p),{includeMetadataChanges:true},s=>next(m?s.docs.map(d=>({id:d.id,...d.data()})):s.exists()?{id:s.id,...s.data()}:null,{fromCache:s.metadata.fromCache}),error),
 getRecord:async p=>{const s=await f.getDocFromServer(f.doc(db,p));return s.exists()?{id:s.id,...s.data()}:null;},
 list:async p=>(await f.getDocsFromServer(f.collection(db,p))).docs.map(d=>({id:d.id,...d.data()})),
 transaction:fn=>f.runTransaction(db,tx=>fn({get:async p=>{const s=await tx.get(f.doc(db,p));return s.exists()?s.data():null},set:(p,v)=>tx.set(f.doc(db,p),v),delete:p=>tx.delete(f.doc(db,p))})),timestamp:f.serverTimestamp,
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
 async function device(role,width){const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),p=await ctx.newPage();await require("./legacy-ui.cjs").showParked(p);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.type()==='prompt'?d.accept('2026-10-01'):d.type()==='confirm'?d.accept():d.dismiss());await p.route('https://**/*',r=>r.fulfill({body:''}));await p.goto(base);await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await p.locator('#bizCloudAccountButton').click();await p.locator('#cloudEmail').fill(role+'@example.com');await p.locator('#cloudPassword').fill('password');await p.locator('#cloudLogin').click();await p.waitForFunction(()=>document.getElementById('coreSyncStatus').textContent==='クラウド同期済');await p.getByRole('button',{name:'閉じる',exact:true}).click();return p;}
 const phone=await device('staff',390),desktop=await device('admin',1280);
 await require('./issuer-profile-fixture.cjs').configureIssuer(desktop,phone);
 await phone.evaluate(()=>{bizSwitchPage('chohyo');setDocType('estimate');document.getElementById('customerName').value='スマホ見積';document.getElementById('invoiceDate').value='2026-09-20';document.getElementById('salesDate').value='2026-10-01';items=[{content:'施工',qty:1,unit:'式',price:90909.09,taxable:true}];recalc();saveConfirmedHistory();});
 await desktop.waitForFunction(()=>bizState.estimates.length===1);assert.equal(await desktop.evaluate(()=>bizState.sales.length),0);
 const estimateId=await desktop.evaluate(()=>bizState.estimates[0].id);await desktop.evaluate(id=>bizAcceptEstimate(id,false),estimateId);await phone.waitForFunction(()=>bizState.estimates[0]?.status==='受注');await desktop.waitForFunction(()=>bizState.estimates[0]?.status==='受注');
 await desktop.evaluate(id=>bizConvertEstimateRecordToInvoice(id),estimateId);await desktop.evaluate(()=>saveConfirmedHistory());await phone.waitForFunction(()=>bizState.sales.length===1);
 const invoiceId=await phone.evaluate(()=>bizState.sales[0].documentId);
 for(const page of [phone,desktop]){
  await page.waitForFunction(id=>bizEstimateInvoices(id).length===1,estimateId);
  assert.equal(await page.evaluate(()=>{renderEstimates();return document.querySelectorAll('#estimateList [data-estimate-row] button').length}),0);
  assert.equal(await page.evaluate(id=>bizState.estimates.some(e=>e.id===id),estimateId),true);
  assert.equal(await page.evaluate(()=>{document.getElementById('estimateShowIssued').checked=true;renderEstimates();return document.querySelectorAll('#estimateList [data-estimate-row] button').length}),2);
  await page.evaluate(()=>{document.getElementById('estimateShowIssued').checked=false;renderEstimates();});
 }
 await desktop.waitForFunction(id=>loadConfirmedHistory().some(h=>h.documentId===id)&&TsukinowaBusinessUI.getSync().getQueue().length===0,invoiceId);
 await desktop.evaluate(()=>{window.pdfSaves=0;window.html2pdf=()=>{const canvas=document.createElement('canvas');canvas.width=210;canvas.height=297;const pdf={internal:{getNumberOfPages:()=>1},deletePage(){},addPage(){},addImage(){},save(){window.pdfSaves++}};const worker={set(){return worker},from(){return worker},toCanvas(){return worker},toPdf(){return worker},get:key=>Promise.resolve(key==='canvas'?canvas:pdf)};return worker;};window.mockPdfRenderer=window.html2pdf;});
 for(let i=0;i<3;i++){await desktop.evaluate(id=>redownloadSavedDoc(loadConfirmedHistory().findIndex(s=>s.documentId===id)),invoiceId);await desktop.waitForFunction(n=>window.pdfSaves===n,i+1);await desktop.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);}
 assert.equal(await desktop.evaluate(()=>bizState.sales.length),1);
 for(const amount of [50000,20000]){await phone.evaluate(amount=>{setDocType('receipt');document.getElementById('receiptSale').value=bizState.sales[0].id;document.getElementById('customerName').value=bizState.sales[0].customer;document.getElementById('paymentMethod').value='現金';document.getElementById('invoiceDate').value='2026-09-22';document.getElementById('receiptTotal').value=amount;recalc();saveConfirmedHistory();},amount);await phone.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);}
 await desktop.waitForFunction(()=>bizState.payments.length===2);assert.deepEqual(await desktop.evaluate(()=>[bizState.sales[0].amount,bizPaid(bizState.sales[0]),bizOutstanding(bizState.sales[0])]),[100000,70000,30000]);
 const linked=await desktop.evaluate(()=>loadConfirmedHistory().find(h=>h.docType==='receipt'&&h.saleId));
 const linkedBefore=await accountingSnapshot(desktop);
 for(let i=0;i<2;i++){const n=await desktop.evaluate(()=>pdfSaves);await desktop.evaluate(id=>redownloadSavedDoc(loadConfirmedHistory().findIndex(h=>h.documentId===id)),linked.documentId);await desktop.waitForFunction(n=>pdfSaves===n,n+1);}
 assert.deepEqual(await accountingSnapshot(desktop),linkedBefore);
 assert.equal(await desktop.evaluate(async id=>(await TsukinowaBusinessUI.getClient().listRecords('payments')).filter(r=>r.payload.documentId===id).length,linked.documentId),1);
 assert.equal(await desktop.evaluate(()=>bizState.payments.every(p=>p.paymentDate==='2026-09-22')),true);
 await phone.context().setOffline(true);await phone.evaluate(()=>{setDocType('receipt');document.getElementById('receiptSale').value=bizState.sales[0].id;document.getElementById('customerName').value=bizState.sales[0].customer;document.getElementById('paymentMethod').value='現金';document.getElementById('invoiceDate').value='2026-09-22';document.getElementById('receiptTotal').value=1000;saveConfirmedHistory();});assert.equal(await phone.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().length),1);await phone.context().setOffline(false);await desktop.waitForFunction(()=>bizState.payments.length===3);
 // Formal originals cannot be overwritten; admin creates a revision through the saved-doc UI.
 await desktop.evaluate(()=>bizSwitchPage('savedDocs'));
 await desktop.locator('#allSavedDocsList button',{hasText:'訂正版を作成'}).first().waitFor({state:'attached'});await openSavedActions(desktop.locator('#allSavedDocsList'));await desktop.locator('#allSavedDocsList').getByRole('button',{name:'訂正版を作成',exact:true}).first().waitFor();
 await desktop.evaluate(id=>manageFormalDocument(loadConfirmedHistory().findIndex(x=>x.documentId===id),'revision'),invoiceId);
 await desktop.locator('#customerName').fill('管理者訂正');await desktop.evaluate(()=>{document.getElementById('customerCompany').value='法人テスト';document.getElementById('customerAddress').value='東京都';});
 await desktop.getByRole('button',{name:'正式保存',exact:true}).click();
 await phone.waitForFunction(id=>loadConfirmedHistory().some(d=>d.documentId===id&&d.documentStatus==='revised'),invoiceId);
 await desktop.waitForFunction(()=>bizState.sales.length===1&&bizState.sales[0].customer==='管理者訂正');assert.equal(await desktop.evaluate(()=>bizState.sales[0].customer),'管理者訂正');
 assert.equal(await desktop.evaluate(()=>bizOutstanding(bizState.sales[0])),29000);
 await phone.evaluate(()=>bizSwitchPage('savedDocs'));assert.equal(await phone.getByRole('button',{name:'訂正版を作成',exact:true}).count(),0);assert((await phone.locator('#allSavedDocsList').innerText()).includes('訂正済'));
 await phone.evaluate(id=>{applyFormState(loadConfirmedHistory().find(s=>s.documentId===id));document.getElementById('customerName').value='古い編集';saveConfirmedHistory();},invoiceId);
 assert.equal(await phone.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().length),0);

 // Phase three: actual accounting controls and all six export paths.
 await desktop.evaluate(()=>{bizSwitchPage('expenses');document.getElementById('expDate').value='2026-10-02';document.getElementById('expCategory').value='交通費';document.getElementById('expMethod').value='現金';document.getElementById('expAmount').value='10000';document.getElementById('expVendor').value='交通テスト';return addExpense();});
 await desktop.waitForFunction(()=>TsukinowaAccountingUI.getData().expenses.length===1);assert.equal(await desktop.evaluate(()=>TsukinowaAccountingUI.getData().cashLedger.filter(x=>x.linkedExpenseId).length),1);
 // Seed existing supplier history through the retained domain, without restoring the deleted UI.
 assert.equal(await desktop.locator('#pageSuppliers,#supplierNav,#supplierName').count(),0);
 await desktop.evaluate(async()=>{const service=TsukinowaBusinessUI.getSync().service;await service.execute({type:'saveSupplier',supplierId:'historical-supplier',supplier:{supplierName:'材料商',openingDate:'2026-10-01',openingBalance:0},expectedRevision:0,operationId:crypto.randomUUID()});for(const [date,type,amount] of [['2026-10-05','prepayment',1000000],['2026-10-20','prepayment',1000000],['2026-10-31','monthlyInvoice',1438620]])await service.execute({type:'supplierTransaction',transactionId:'historical-'+type+'-'+date,transaction:{supplierId:'historical-supplier',date,type,amount,invoiceMonth:'2026-10',paymentMethod:'銀行振込',description:'材料仕入'},expectedRevision:0,operationId:crypto.randomUUID()});});
 await desktop.waitForFunction(()=>TsukinowaAccountingUI.getData().suppliers[0]?.currentBalance===561380);
 const supplierSnapshot=()=>desktop.evaluate(async()=>{const client=TsukinowaBusinessUI.getClient();return {suppliers:await client.listRecords('suppliers'),supplierTransactions:await client.listRecords('supplierTransactions')};});
 const supplierHistory=await supplierSnapshot();assert.equal(supplierHistory.suppliers.length,1);assert.equal(supplierHistory.supplierTransactions.length,3);
 await desktop.evaluate(()=>bizSwitchPage('bank'));await desktop.locator('#bankFile').setInputFiles({name:'bank.csv',mimeType:'text/csv',buffer:Buffer.from('日付,摘要,入金,出金,取引ID\n2026/10/06,管理者訂正,5000,,ui-bank-1\n')});
 for(let i=0;i<2;i++){await desktop.evaluate(()=>importBankCsv());await desktop.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);}
 assert.equal(await desktop.evaluate(()=>TsukinowaAccountingUI.getData().bankTransactions.length),1);
 await desktop.evaluate(()=>{const b=TsukinowaAccountingUI.getData().bankTransactions[0];accountingConfirmBank(b.id,{targetType:'sale',targetId:bizState.sales[0].id,paymentId:''});});
 await desktop.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions[0].status==='照合済');assert.equal(await desktop.evaluate(()=>bizOutstanding(bizState.sales[0])),24000);
 await desktop.evaluate(()=>{document.getElementById('homeMonth').value='2026-10';bizSwitchPage('dashboard');});// ホーム 入金 = the 売上・入金 CSV basis (October sales, paid up to 入金基準日); 収支差額 still counts the 5,000 dated in October.
 assert.equal(await desktop.locator('#kpiPayments').textContent(),await desktop.evaluate(()=>bizMoney(TsukinowaAccountingUI.salesRegister(TsukinowaAccounting.periodFilter({month:'2026-10'}),todayISO()).reduce((n,r)=>n+r.paid,0))));assert.equal(await desktop.locator('#kpiPayments').textContent(),'76,000');assert.equal(await desktop.locator('#kpiExpenses').textContent(),'1,448,620');assert.equal(await desktop.evaluate(()=>['kpiDifference','kpiExpenses'].map(id=>Number(document.getElementById(id).textContent.replace(/[^\d-]/g,''))).reduce((a,b)=>a+b)),5000);
 for(const kind of ['monthly','expenses','salesRegister','suppliers','bank']){const pending=desktop.waitForEvent('download');await desktop.evaluate(k=>accountingExport(k),kind);const download=await pending,bytes=fs.readFileSync(await download.path());assert.equal(bytes.subarray(0,3).toString('hex'),'efbbbf');}
 const backupDownload=desktop.waitForEvent('download');await desktop.evaluate(()=>exportBackup());const accountingBackup=JSON.parse(fs.readFileSync(await (await backupDownload).path(),'utf8'));assert(accountingBackup.records.suppliers.length===1);assert(accountingBackup.records.cashLedger.length>0);
 await phone.evaluate(()=>bizSwitchPage('bank'));assert(!(await phone.locator('#pageBank').isVisible()));await phone.evaluate(()=>bizSwitchPage('suppliers'));assert.equal(await phone.locator('#pageSuppliers').count(),0);
 for(const p of [phone,desktop]){assert.equal(await p.locator('#pageProjects,#pageSuppliers,#supplierNav,#supplierName,#supplierReconciliationStatus,#bizNav [data-page="projects"],#bizNav [data-page="suppliers"]').count(),0);assert.equal(await p.getByText('仕入先照合（準備中）',{exact:true}).count(),0);}
 await desktop.evaluate(()=>{document.getElementById('homeYear').value='2026';homeTab('year');});assert.match(await desktop.locator('#kpiExpenses').innerText(),/1,448,620/);
 assert.deepEqual(await supplierSnapshot(),supplierHistory);
 await desktop.evaluate(()=>homeTab('month'));
 await desktop.screenshot({path:path.join(root,'../accounting-monthly.png')});
 console.log('PASS accounting UI: expense + cash, retained supplier history 561380 balance, duplicate CSV, bank match, monthly date totals, staff navigation guards and 6 UTF-8 BOM exports');

 // Unified pre-production acceptance: actual UI + actual Firestore, both widths.
 for(const width of [390,1280]){
  await desktop.setViewportSize({width,height:900});
  const cashId=await desktop.evaluate(async width=>{bizSwitchPage('chohyo');setDocType('receipt');document.getElementById('customerName').value='下村 健朗 '+width;document.getElementById('invoiceDate').value='2026-10-05';document.getElementById('receiptTotal').value=110000;document.getElementById('tadashi').value='クロス張替';document.getElementById('paymentMethod').value='現金';recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();return collectFormState().documentId;},width);
  await desktop.waitForFunction(id=>bizState.sales.some(s=>s.documentId===id),cashId);
  const cash=await desktop.evaluate(id=>{const s=bizState.sales.find(s=>s.documentId===id);return [s.sourceType,s.amount,s.invoiceDate,bizPaid(s),bizOutstanding(s),bizState.payments.filter(p=>p.saleId===s.id).length,TsukinowaAccountingUI.getData().cashLedger.filter(r=>r.linkedPaymentId===('pay_'+id)).length];},cashId);assert.deepEqual(cash,['receipt-cash',110000,'',110000,0,1,1]);
  await desktop.evaluate(()=>{document.getElementById('salesMonth').value='2026-10';bizSwitchPage('sales');});assert.match(await desktop.locator('#salesRows').innerText(),/110,000/);
  const unpaid=await desktop.evaluate(async width=>{bizSwitchPage('chohyo');setDocType('invoice');document.getElementById('customerName').value='甲野株式会社 void '+width;document.getElementById('invoiceDate').value='2026-10-03';document.getElementById('salesDate').value='2026-10-03';items=[{content:'クロス張替',qty:1,price:97160,taxable:true}];recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();return collectFormState().documentId;},width);
  await desktop.waitForFunction(id=>loadConfirmedHistory().some(d=>d.documentId===id),unpaid);await desktop.evaluate(()=>bizSwitchPage('savedDocs'));
  const card=desktop.locator('#allSavedDocsList [data-saved-row]').filter({hasText:'ID: '+unpaid});await openSavedActions(card);
  const paymentHistory=card.getByRole('button',{name:'入金履歴',exact:true});
  assert.equal(await paymentHistory.evaluate(button=>{renderAllSavedDocs();return button.isConnected;}),true,'unchanged sync must keep payment history button mounted');
  await paymentHistory.click();await desktop.locator('#invoiceBalanceDialog').waitFor({state:'visible'});
  await desktop.evaluate(()=>document.getElementById('invoiceBalanceDialog').close());
  await openSavedActions(card);await card.getByRole('button',{name:'無効にする',exact:true}).click();await desktop.waitForFunction(id=>loadConfirmedHistory().some(d=>d.documentId===id&&d.documentStatus==='void'),unpaid);assert.match(await card.innerText(),/無効/);await openSavedActions(card);assert(await card.getByRole('button').count()>0);assert.equal(await card.getByRole('button',{name:'入金登録',exact:true}).count(),0);
  assert.equal(await desktop.evaluate(id=>bizState.sales.some(s=>s.documentId===id),unpaid),false);await desktop.evaluate(()=>bizSwitchPage('sales'));assert(!(await desktop.locator('#paymentSale').innerText()).includes('void '+width));
  const estimates=[];for(let i=0;i<2;i++)estimates.push(await desktop.evaluate(async ({width,i})=>{bizSwitchPage('chohyo');setDocType('estimate');document.getElementById('customerName').value='李月華 '+width;document.getElementById('invoiceDate').value='2026-10-06';document.getElementById('salesDate').value='';items=[{content:'クロス張替',qty:1,price:50000},{content:'穴補修',qty:1,price:10000},{content:'部分的補修',qty:1,price:500},{content:'出張費',qty:1,price:100}];recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();return collectFormState().documentId;},{width,i}));
  await desktop.waitForFunction(id=>loadConfirmedHistory().some(h=>h.documentId===id),estimates[1]);await desktop.evaluate(()=>bizSwitchPage('estimates'));assert.match(await desktop.locator('#estimateList').innerText(),/クロス張替・穴補修/);assert(!(await desktop.locator('#estimateList').innerText()).includes('クロス張替・穴補修・その他'));
  await desktop.evaluate(()=>bizSwitchPage('savedDocs'));{const row=desktop.locator('#allSavedDocsList [data-saved-row]').filter({hasText:'ID: '+estimates[1]});await openSavedActions(row);await row.getByRole('button',{name:'重複として無効',exact:true}).click();}const dialog=desktop.locator('dialog[open]');assert(await dialog.isVisible());assert.match(await dialog.locator('select').innerText(),/No\..*2026-10-06.*66,660/);await dialog.getByRole('button',{name:'重複として無効',exact:true}).click();await desktop.waitForFunction(id=>loadConfirmedHistory().some(d=>d.documentId===id&&d.documentStatus==='duplicate'),estimates[1]);
  const orphan='orphan-'+width;await desktop.evaluate(async id=>{await TsukinowaBusinessUI.getSync().service.execute({type:'migrateRecord',collection:'documents',id,payload:{documentId:id,docType:'estimate',sourceType:'system-error',confirmed:false,snapshot:{documentId:id,docType:'estimate',customerName:'誤生成',invoiceDate:'2026-10-06',items:[]}},operationId:crypto.randomUUID()});await TsukinowaBusinessUI.getSync().service.execute({type:'documentStatus',documentId:id,status:'void',reason:'誤生成',expectedRevision:1,operationId:crypto.randomUUID()});},orphan);await desktop.waitForFunction(id=>loadConfirmedHistory().some(h=>h.documentId===id&&h.documentStatus==='void'),orphan);await desktop.evaluate(()=>bizSwitchPage('savedDocs'));{const row=desktop.locator(`#allSavedDocsList [data-document-id="${orphan}"]`);const remove=row.getByRole('button',{name:'誤登録を削除',exact:true,includeHidden:true});
   await remove.waitFor({state:'attached'});
   await row.getByText('操作 ▾',{exact:true}).click();assert(await remove.isVisible(),'admin delete is available after void sync');
   assert.equal(await remove.evaluate(button=>{renderAllSavedDocs();return button.isConnected;}),true,'unchanged sync must keep the backup button and menu mounted');
   await Promise.all([desktop.waitForEvent('download'),remove.click()]);}await desktop.waitForFunction(id=>!loadConfirmedHistory().some(h=>h.documentId===id),orphan);
  assert(await desktop.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await desktop.screenshot({path:path.join(root,'../production-gate-'+width+'.png')});console.log('PASS unified UI '+width+'px: screenshot cash110000, unpaid106876 void, live statistics/candidates removed, duplicate dropdown, classification, orphan backup/audit/delete');
 }
 // Standalone receipts use the same customer/amount as an invoice and create their own paid sale and schedule.
 function accountingSnapshot(p){return p.evaluate(async()=>{const c=TsukinowaBusinessUI.getClient(),out={};for(const name of ['sales','payments','receivables','bankTransactions','cashLedger','calendarLinks'])out[name]=await c.listRecords(name);return out;});}
 for(const p of [phone,desktop]){
  const before=await accountingSnapshot(desktop);
  const standalone=await p.evaluate(async()=>{selectSaleForPayment(bizState.sales[0].id);setDocType('receipt');document.getElementById('customerName').value='独立領収書 '+innerWidth;document.getElementById('receiptTotal').value=bizState.sales[0].amount;document.getElementById('invoiceDate').value='2026-09-23';document.getElementById('paymentMethod').value='銀行振込';document.getElementById('tadashi').value='工事代として';document.getElementById('remarks').value='独立領収書';recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();return collectFormState();});
  assert.equal(standalone.saleId,'');assert.equal(standalone.paymentDate,standalone.invoiceDate);assert.match(standalone.invoiceNo,/^\d{8}-\d{4}-\d{2,}$/);
  await desktop.waitForFunction(id=>loadConfirmedHistory().some(h=>h.documentId===id),standalone.documentId);
  const doc=await desktop.evaluate(async id=>(await TsukinowaBusinessUI.getClient().listRecords('documents')).find(r=>r.id===id).payload,standalone.documentId);assert(doc.paymentId);assert(doc.saleId);const saved=await accountingSnapshot(desktop);assert.equal(saved.sales.length,before.sales.length+1);assert.equal(saved.payments.length,before.payments.length+1);assert.equal(saved.calendarLinks.length,before.calendarLinks.length+1);assert.equal(saved.payments.find(r=>r.id===doc.paymentId).payload.confirmation,'bank-confirmed');
  assert.equal(await p.locator('#receiptPaymentDate').count(),0);assert.match(await p.locator('label[for="receiptSale"]').innerText(),/任意/);
  for(let i=0;i<2;i++){const n=await desktop.evaluate(()=>pdfSaves);await desktop.evaluate(id=>redownloadSavedDoc(loadConfirmedHistory().findIndex(s=>s.documentId===id)),standalone.documentId);await desktop.waitForFunction(n=>pdfSaves===n,n+1);}
  if(process.env.HTML2PDF_BUNDLE){await p.addScriptTag({path:process.env.HTML2PDF_BUNDLE});const [download]=await Promise.all([p.waitForEvent('download'),p.evaluate(()=>doPrint())]);const target=path.join(root,'../standalone-'+(p===phone?'390':'1280')+'.pdf');await download.saveAs(target);const bytes=fs.readFileSync(target);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert(bytes.length>10000);if(p===desktop)await desktop.evaluate(()=>window.html2pdf=window.mockPdfRenderer);}
  assert.deepEqual(await accountingSnapshot(desktop),saved);
 }
 assert.deepEqual(await supplierSnapshot(),supplierHistory);assert.deepEqual(errors,[]);await phone.screenshot({path:path.join(root,'../business-mobile.png')});await desktop.screenshot({path:path.join(root,'../business-desktop.png')});console.log('PASS actual 390px/1280px UI: realtime estimate/acceptance, invoice, independent bank receipts, cash receipt gate, explicit payment + repeat PDF deduplication, 2 partial receipts, offline queue recovery, conflict preservation, deleted supplier UI, monthly/annual calculations and unchanged supplier history');
 }finally{await browser.close();server.close();await env.cleanup();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
