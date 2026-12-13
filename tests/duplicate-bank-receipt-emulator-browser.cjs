const {start,assert}=require('./emulator-ui-harness.cjs');
async function exercise(prelinked){const h=await start();try{
 const p=await h.login(390),messages=[];p.on('dialog',d=>messages.push(d.message()));
 const run=(cmd,page=p)=>page.evaluate(c=>TsukinowaBusinessUI.getSync().service.execute({...c,operationId:c.operationId||crypto.randomUUID()}),cmd);
 const make=(id,title)=>run({type:'saveDocument',expectedRevision:0,snapshot:{docType:'receipt',documentId:id,customerName:'テスト顧客',invoiceDate:'2026-11-30',paymentDate:'2026-11-30',paymentMethod:'銀行振込',receiptTotal:23450,tadashi:title}});
 const badId='doc_duplicate_demo',keepId='doc_correct_demo';
 const bad=await make(badId,'サンプル工事');const good=await make(keepId,'サンプル別表記');
 const vals=n=>p.evaluate(async n=>(await TsukinowaBusinessUI.getClient().listRecords(n)).map(r=>({id:r.id,rev:r.revision,...r.payload})),n);
 const tbl=async(name,id)=>(await vals(name)).find(x=>x.id===id);
 await p.waitForFunction(()=>loadConfirmedHistory().filter(x=>x.docType==="receipt").length===2);
 const d1=await tbl('documents',badId),d2=await tbl('documents',keepId);
 assert(d1?.paymentId&&d2?.paymentId&&d1.saleId!==d2.saleId,JSON.stringify({bad,good,d1,d2}));
 const cmd={type:'cancelDuplicateBankReceipt',documentId:badId,keeperId:keepId,expectedRevision:d1.rev,keeperRevision:d2.rev};
 await assert.rejects(()=>run(cmd),/区別できません/);
 const incoming=await run({type:'importBank',bank:{bankTxnId:'csv-demo',bankAccount:'テスト銀行',bankTransactionDate:'2026-11-30',description:'振込 テスト顧客',incoming:23450,outgoing:0,amount:23450,balance:95000}});
 const bankId=incoming.bankTxnId,b0=await tbl('bankTransactions',bankId);
 if(prelinked)await run({type:'bankMatch',bankTxnId:bankId,targetType:'sale',targetId:d2.saleId,paymentId:d2.paymentId,expectedRevision:b0.rev});
 else await assert.rejects(()=>run({...cmd,bankTxnId:bankId,bankRevision:b0.rev+1}),/変更/);
 const bankBefore=await tbl('bankTransactions',bankId),keepPay=await tbl('payments',d2.paymentId),keepSale=await tbl('sales',d2.saleId),keepCal=await tbl('calendarLinks',d2.calendarEventId);
 const events=await vals('calendarLinks');assert(events.some(x=>x.id===d1.calendarEventId)&&events.some(x=>x.id===d2.calendarEventId));
 await assert.rejects(()=>run({...cmd,expectedRevision:d1.rev+1}),/変更/);
 await assert.rejects(()=>run({type:'cancelDuplicateBankReceipt',documentId:keepId,keeperId:badId,expectedRevision:d2.rev,keeperRevision:d1.rev}),/区別できません/);
 const staff=await h.login(390,{role:'staff'});await assert.rejects(()=>run(cmd,staff),/管理者/);
 async function openSale(page,saleId,width){
  await page.evaluate(()=>bizSwitchPage('sales'));
  const row=width>801?page.locator('#ddSalesList [data-dd-sale-edit="'+saleId+'"]'):page.locator('#salesRows [data-sale-id="'+saleId+'"] [data-sale-detail]');
  await row.click();
  return page.locator('#salesDetails');
 }
 const wrongPhone=await openSale(p,d1.saleId,390);
 assert(await wrongPhone.getByRole('button',{name:'重複を削除',exact:true}).isVisible());
 assert.equal(await staff.evaluate(id=>TsukinowaBusinessUI.duplicateReceiptAction(id),badId),null);
 const desktop=await h.login(1280);
 desktop.on('dialog',d=>messages.push(d.message()));
 const keepPanel=await openSale(desktop,d2.saleId,1280);
 if(prelinked)assert.equal(await keepPanel.getByRole('button',{name:'重複を削除',exact:true}).count(),0);
 await desktop.locator('#ddPark_saleDetail [data-park-close]').click();
 const wrongPanel=await openSale(desktop,d1.saleId,1280);
 assert.match(await wrongPanel.innerText(),new RegExp(d1.snapshot.invoiceNo));
 if(!prelinked&&process.env.RECEIPT_PREVIEW)await desktop.screenshot({path:process.env.RECEIPT_PREVIEW});
 await wrongPanel.getByRole('button',{name:'重複を削除',exact:true}).click();
 await desktop.waitForFunction(()=>!document.querySelector('#ddPark_saleDetail').open,null,{timeout:8000}).catch(e=>{throw Error(messages.join(' | '),{cause:e});});
 assert.equal(await desktop.evaluate(()=>document.querySelector('.app-page.active').id),'pageSales');
 await desktop.waitForFunction(id=>!document.querySelector('[data-dd-sale-edit="'+id+'"]'),d1.saleId);
 await p.evaluate(()=>bizSwitchPage('savedDocs'));
 await p.waitForFunction(id=>!document.querySelector('#allSavedDocsList [data-document-id="'+id+'"]'),badId);
 const archived=await tbl('documents',badId);
 assert.equal(archived.status,'duplicate');assert.equal(archived.duplicateOfDocumentId,keepId);assert.deepEqual(archived.snapshot,d1.snapshot);
 for(const [n,id]of [['payments',d1.paymentId],['sales',d1.saleId],['calendarLinks',d1.calendarEventId]])assert((await tbl(n,id)).deletedAt,n+' cancelled');
 assert.deepEqual(await tbl('documents',keepId),d2);assert.deepEqual(await tbl('calendarLinks',d2.calendarEventId),keepCal);
 if(prelinked){assert.deepEqual(await tbl('bankTransactions',bankId),bankBefore);assert.deepEqual(await tbl('payments',d2.paymentId),keepPay);assert.deepEqual(await tbl('sales',d2.saleId),keepSale);}
 else{
  const bankAfter=await tbl('bankTransactions',bankId),payAfter=await tbl('payments',d2.paymentId);
  assert.equal(bankAfter.status,'照合済');assert.equal(bankAfter.paymentId,d2.paymentId);assert.equal(bankAfter.matchId,d2.saleId);
  assert.equal(payAfter.bankTxnId,bankId);assert.equal(payAfter.amount,keepPay.amount);assert.equal(payAfter.paymentDate,keepPay.paymentDate);
  assert.equal((await tbl('sales',d2.saleId)).amount,keepSale.amount);
 }
 assert.equal((await vals('payments')).filter(r=>!r.deletedAt&&r.confirmation==='bank-confirmed').reduce((sum,r)=>sum+r.amount,0),23450);
 assert((await run(cmd)).unchanged);
 await h.env.withSecurityRulesDisabled(async c=>{
  const snap=await c.firestore().collection('companies/tsukinowa/auditLogs').get();
  const accepted=snap.docs.map(d=>d.data()).filter(a=>[badId,d1.saleId,d1.paymentId,d1.calendarEventId].includes(a.entityId)&&a.before&&(a.after.deletedAt||a.after.status==='duplicate'));
  assert.equal(accepted.length,4);assert.equal(new Set(accepted.map(a=>a.operationId)).size,1);
  if(!prelinked)assert(snap.docs.map(d=>d.data()).some(a=>a.entityId===bankId&&a.after?.status==='照合済'&&a.operationId===accepted[0].operationId));

 });
 assert.deepEqual(h.errors,[]);
 console.log('PASS 1280px/390px: duplicate entry from 売上・入金, '+(prelinked?'existing bank evidence unchanged':'verified bank line matched in the same audited transaction')+'; kept original receipt and calendar; refuses missing evidence, reversed targets, stale revision and staff');
}finally{await h.stop()}}
(async()=>{await exercise(true);await exercise(false)})().catch(e=>{console.error(e);process.exitCode=1});
