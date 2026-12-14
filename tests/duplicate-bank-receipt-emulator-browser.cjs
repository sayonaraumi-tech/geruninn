const {start,assert}=require('./emulator-ui-harness.cjs');
async function exercise(prelinked){const h=await start();try{
 const p=await h.login(390),messages=[];p.on('dialog',d=>messages.push(d.message()));
 const run=(cmd,page=p)=>page.evaluate(c=>TsukinowaBusinessUI.getSync().service.execute({...c,operationId:c.operationId||crypto.randomUUID()}),cmd);
 const amount=201696,day='2026-11-30',customer='テスト顧客';
 const make=(id,title)=>run({type:'saveDocument',expectedRevision:0,snapshot:{docType:'receipt',documentId:id,customerName:customer,invoiceDate:day,paymentDate:day,paymentMethod:'銀行振込',receiptTotal:amount,tadashi:title}});
 const badId='doc_duplicate_demo',keepId='doc_correct_demo';
 await make(badId,'クロス張替');await make(keepId,'クロス張替え');
 const vals=n=>p.evaluate(async n=>(await TsukinowaBusinessUI.getClient().listRecords(n)).map(r=>({id:r.id,rev:r.revision,...r.payload})),n);
 const tbl=async(name,id)=>(await vals(name)).find(x=>x.id===id);
 await p.waitForFunction(()=>loadConfirmedHistory().filter(x=>x.docType==="receipt").length===2);
 const d1=await tbl('documents',badId),d2=await tbl('documents',keepId);
 assert(d1?.paymentId&&d2?.paymentId&&d1.saleId!==d2.saleId);
 const no1=d1.snapshot.invoiceNo,no2=d2.snapshot.invoiceNo;
 const cmd={type:'cancelDuplicateBankReceipt',documentId:badId,keeperId:keepId,expectedRevision:d1.rev,keeperRevision:d2.rev,confirmedWrongNo:no1,confirmedKeeperNo:no2};
 const bank={bankTxnId:'csv-demo',bankAccount:'GMOあおぞら',bankTransactionDate:day,description:customer,incoming:amount,outgoing:0,amount,balance:950000};
 let bankId,bankBefore;
 assert.equal((await vals('bankTransactions')).length,0);
 if(prelinked){
  bankId=(await run({type:'importBank',bank})).bankTxnId;
  await run({type:'bankMatch',bankTxnId:bankId,targetType:'sale',targetId:d2.saleId,paymentId:d2.paymentId,expectedRevision:1});
  bankBefore=await tbl('bankTransactions',bankId);
 }
 const keepPay=await tbl('payments',d2.paymentId),keepSale=await tbl('sales',d2.saleId),keepCal=await tbl('calendarLinks',d2.calendarEventId);
 assert((await vals('calendarLinks')).some(x=>x.id===d1.calendarEventId));
 await assert.rejects(()=>run({...cmd,expectedRevision:d1.rev+1}),/変更/);
 const reversed={...cmd,documentId:keepId,keeperId:badId,expectedRevision:d2.rev,keeperRevision:d1.rev};
 await assert.rejects(()=>run(reversed),/番号を確認/);
 if(prelinked)await assert.rejects(()=>run({...reversed,confirmedWrongNo:no2,confirmedKeeperNo:no1}),/銀行明細/);
 if(!prelinked){
  // Model a source/linked calendar on a separate throwaway receipt; any write must be refused.
  const sharedId='doc_shared_calendar_demo';await make(sharedId,'別表記の工事');
  let shared=(await tbl('documents',sharedId));
  const ref='companies/tsukinowa/documents/'+sharedId;
  const replace=async changes=>h.env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),snap=await db.doc(ref).get();
   await db.doc(ref).set({...snap.data(),payload:{...snap.data().payload,...changes}});
  });
  await replace({calendarEventId:d1.calendarEventId});
  await assert.rejects(()=>run(cmd),/他の帳票/);
  assert.equal((await tbl('documents',badId)).status,d1.status);
  assert.equal((await tbl('payments',d1.paymentId)).deletedAt||null,null);
  await h.env.withSecurityRulesDisabled(c=>c.firestore().doc(ref).delete());
  // The blocked third document and its isolated sale/payment/calendar are fixtures only; remove them before UI flow.
  await h.env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await Promise.all([['sales',shared.saleId],['payments',shared.paymentId],['calendarLinks',shared.calendarEventId]].map(([n,id])=>db.doc('companies/tsukinowa/'+n+'/'+id).delete()));});
  await p.waitForFunction(()=>loadConfirmedHistory().filter(x=>x.docType==="receipt").length===2);
 }
 const staff=await h.login(390,{role:'staff'});await assert.rejects(()=>run(cmd,staff),/管理者/);
 async function openSale(page,saleId,width){
  await page.evaluate(()=>bizSwitchPage('sales'));
  const row=width>801?page.locator('#ddSalesList [data-dd-sale-edit="'+saleId+'"]'):page.locator('#salesRows [data-sale-id="'+saleId+'"] [data-sale-detail]');
  await row.click();return page.locator('#salesDetails');
 }
 const removeLabel={name:'重複を削除',exact:true},phone=await openSale(p,d1.saleId,390);
 await phone.getByRole('button',removeLabel).click();
 const mobileDialog=p.getByRole('dialog',{name:'重複領収書を取り消す'});
 assert.match(await mobileDialog.locator('[data-void]').innerText(),new RegExp(no1));
 assert.match(await mobileDialog.locator('[data-keep]').innerText(),new RegExp(no2));
 await mobileDialog.locator('[data-number]').fill(no2);
 assert(await mobileDialog.locator('[data-submit]').isDisabled(),'typing the receipt to keep never enables cancellation');
 if(!prelinked&&process.env.RECEIPT_PREVIEW)await p.screenshot({path:process.env.RECEIPT_PREVIEW+'-390.png'});
 await mobileDialog.getByRole('button',{name:'戻る',exact:true}).click();
 assert.equal((await tbl('documents',badId)).status,d1.status,'closing confirmation does not cancel either receipt');
 assert.equal(await staff.evaluate(id=>TsukinowaBusinessUI.duplicateReceiptAction(id),badId),null);
 const desktop=await h.login(1280);desktop.on('dialog',d=>messages.push(d.message()));
 if(prelinked){
  const keepPanel=await openSale(desktop,d2.saleId,1280);
  assert.equal(await keepPanel.getByRole('button',removeLabel).count(),0);
  await desktop.locator('#ddPark_saleDetail [data-park-close]').click();
 }
 const wrongPanel=await openSale(desktop,d1.saleId,1280);
 await wrongPanel.getByRole('button',removeLabel).click();
 const desktopDialog=desktop.getByRole('dialog',{name:'重複領収書を取り消す'});
 assert.match(await desktopDialog.locator('[data-keep]').innerText(),new RegExp(no2));
 await desktopDialog.locator('[data-number]').fill(no1);
 if(!prelinked&&process.env.RECEIPT_PREVIEW)await desktop.screenshot({path:process.env.RECEIPT_PREVIEW+'-1280.png'});
 await desktopDialog.getByRole('button',{name:'重複取消を確定',exact:true}).click();
 await desktop.waitForFunction(()=>!document.querySelector('#ddPark_saleDetail').open,null,{timeout:8000}).catch(e=>{throw Error(messages.join(' | '),{cause:e});});
 assert.equal(await desktop.evaluate(()=>document.querySelector('.app-page.active').id),'pageSales');
 await desktop.waitForFunction(id=>!document.querySelector('[data-dd-sale-edit="'+id+'"]'),d1.saleId);
 await p.evaluate(()=>bizSwitchPage('savedDocs'));
 await p.waitForFunction(id=>!document.querySelector('#allSavedDocsList [data-document-id="'+id+'"]'),badId);
 const archived=await tbl('documents',badId);
 assert.equal(archived.status,'duplicate');assert.equal(archived.duplicateOfDocumentId,keepId);assert.deepEqual(archived.snapshot,d1.snapshot);
 for(const [n,id]of [['payments',d1.paymentId],['sales',d1.saleId],['calendarLinks',d1.calendarEventId]])assert((await tbl(n,id)).deletedAt,n+' cancelled');
 assert.deepEqual(await tbl('documents',keepId),d2);assert.deepEqual(await tbl('calendarLinks',d2.calendarEventId),keepCal);
 assert.deepEqual(await tbl('payments',d2.paymentId),keepPay);assert.deepEqual(await tbl('sales',d2.saleId),keepSale);
 if(prelinked)assert.deepEqual(await tbl('bankTransactions',bankId),bankBefore);
 else{
  assert.equal((await vals('bankTransactions')).length,0,'correction does not create a bank statement or write against an absent one');
  await desktop.evaluate(()=>bizSwitchPage('bank'));
  await desktop.getByRole('button',{name:'銀行CSVインポート',exact:true}).click();
  const csv='取引日,摘要,入金,出金,残高\n'+day+','+customer+','+amount+',,950000\n';
  await desktop.locator('#bankAccountName').fill('GMOあおぞら');
  await desktop.locator('#bankFile').setInputFiles({name:'synthetic-bank.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await desktop.evaluate(()=>importBankCsv());await h.drain(desktop);
  await desktop.evaluate(()=>document.getElementById('ddPark_bankCsv').close());
  const [newBank]=await vals('bankTransactions');assert.equal(newBank.status,'未照合','receipt reconciliation is separate and not automatic');
  const reconcile=desktop.locator('[data-bank-review="'+newBank.id+'"]').getByRole('button',{name:'照合確定',exact:true});
  await reconcile.click();await h.drain(desktop);
  const matched=await tbl('bankTransactions',newBank.id);assert.equal(matched.status,'照合済');
  assert.equal(matched.paymentId,d2.paymentId);assert.equal(matched.matchId,d2.saleId);
  const importedAgain=await run({type:'importBank',bank});assert(importedAgain.unchanged);
  assert.equal((await vals('bankTransactions')).length,1);
 }
 assert.equal((await vals('payments')).filter(r=>!r.deletedAt&&r.confirmation==='bank-confirmed').reduce((sum,r)=>sum+r.amount,0),amount);
 assert((await run(cmd)).unchanged);
 assert.equal((await vals('cashLedger')).filter(r=>!r.deletedAt).length,0);
 await h.env.withSecurityRulesDisabled(async c=>{
  const snap=await c.firestore().collection('companies/tsukinowa/auditLogs').get();
  const rows=snap.docs.map(d=>d.data());
  const archived=rows.filter(a=>[badId,d1.saleId,d1.paymentId,d1.calendarEventId].includes(a.entityId)&&a.before&&(a.after.deletedAt||a.after.status==='duplicate'));
  assert.equal(archived.length,4);assert.equal(new Set(archived.map(a=>a.operationId)).size,1);
  assert(!rows.some(a=>a.operationId===archived[0].operationId&&![badId,d1.saleId,d1.paymentId,d1.calendarEventId].includes(a.entityId)));
 });
 assert.deepEqual(h.errors,[]);
 console.log('PASS 1280px/390px: '+(prelinked?'pre-linked transfer unchanged':'zero bank CSV: void succeeds; later normal CSV + receipt reconciliation and replay still yield one actual payment')+'; role, wrong-number, shared calendar, revision and audit checked');
}finally{await h.stop()}}
(async()=>{await exercise(false);await exercise(true)})().catch(e=>{console.error(e);process.exitCode=1});
