// Synthetic fixtures only. Exercise the shipped dialog and real rules against the emulator.
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1440,{now:'2026-11-30T21:00:00+09:00'});
  const emulate=cmd=>page.evaluate(cmd=>TsukinowaBusinessUI.getSync().getService
    ? TsukinowaBusinessUI.getSync().getService().execute(cmd)
    : TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient()).execute(cmd),cmd);
  const bill=await emulate({type:'saveDocument',operationId:'step1_test_invoice',expectedRevision:0,snapshot:{
   documentId:'step1_test_bill',docType:'invoice',customerName:'仮入金取消テスト',
   invoiceDate:'2026-08-10',salesDate:'2026-08-10',items:[{content:'試験施工',qty:1,price:50000}]}});
  const pay={type:'payment',saleId:bill.saleId,amount:46000,method:'銀行振込'};
  await emulate({...pay,operationId:'step1_confirmed',paymentId:'step1_confirmed',paymentDate:'2026-10-08',manualConfirmed:true});
  // A legacy duplicate can already exist (older logic did not reserve before confirming).
  await emulate({type:'migrateRecord',operationId:'step1_duplicate',collection:'payments',id:'step1_duplicate',payload:{
   id:'step1_duplicate',paymentId:'step1_duplicate',saleId:bill.saleId,amount:46000,
   paymentDate:'2026-10-02',date:'2026-10-02',method:'銀行振込',confirmation:'pending-bank',documentId:''}});
  const replacement={type:'payment',saleId:bill.saleId,amount:9000,method:'銀行振込',paymentDate:'2026-11-28',
   operationId:'step1_final',paymentId:'step1_final',manualConfirmed:true};
  await assert.rejects(emulate(replacement),/未収金額/);
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().payments.some(p=>p.id===id),'step1_duplicate');
  await page.evaluate(()=>{bizSwitchPage('sales');const month=document.getElementById('salesMonth');month.value='2026-08';renderSales();});
  // Open the same registration entry used by the actual sale list, independently of HOME filtering.
  await page.evaluate(id=>{
   const entry=document.createElement('button');entry.dataset.ddSalePay=id;document.body.append(entry);entry.click();entry.remove();
  },bill.saleId);
  const control=page.getByRole('button',{name:'仮入金を取消',exact:true});
  await control.waitFor({state:'visible'});
  assert.equal(await control.count(),1,'confirmed payment has no cancellation button');
  await control.click();
  await h.drain(page);
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().payments.some(p=>p.id==='step1_duplicate'&&p.deletedAt));
  assert.equal(await control.count(),0);
  const rows=await h.records(page,'payments'),cancelled=rows.find(r=>r.id==='step1_duplicate');
  assert.ok(cancelled.deletedAt);assert.equal(cancelled.pendingCancellation.reason,'test');
  assert.equal(rows.find(r=>r.id==='step1_confirmed').confirmation,'bank-confirmed');
  const audit=await page.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('auditLogs')).find(r=>r.entityId==='step1_duplicate'&&r.after?.pendingCancellation));
  assert.equal(audit?.before?.confirmation,'pending-bank');
  await emulate(replacement);
  const active=(await h.records(page,'payments')).filter(r=>r.saleId===bill.saleId&&!r.deletedAt);
  assert.equal(active.length,2);
  assert.equal(active.reduce((n,p)=>n+p.amount,0),55000);
  assert.equal((await h.records(page,'bankTransactions')).length,0,'step 1 never changes bank evidence');
  assert.deepEqual(h.errors,[]);
  console.log('PASS pending bank cancel: administrator UI, preserved audit and confirmed payment, 9000 can be registered once');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
