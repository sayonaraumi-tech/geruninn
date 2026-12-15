// A combined transfer must reconcile existing payments, not generate income.
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1440);
  const cmd=(type,operationId,fields)=>page.evaluate(c=>TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient()).execute(c),{type,operationId,...fields});
  const make=async(id,date,amount)=>(await cmd('saveDocument','test_doc_'+id,{expectedRevision:0,snapshot:{
   documentId:id,docType:'invoice',customerName:'合算振込テスト',invoiceDate:date,salesDate:date,paymentMethod:'銀行振込',
   items:[{content:'試験施工',qty:1,price:amount,taxable:false}]}})).saleId;
  const aug=await make('test_aug','2026-08-01',779379),oct=await make('test_oct','2026-10-31',840630);
  const pay=(id,saleId,paymentDate,amount,manualConfirmed=true)=>cmd('payment','test_pay_'+id,{paymentId:id,saleId,paymentDate,amount,method:'銀行振込',manualConfirmed});
  await pay('initial_part',aug,'2026-10-08',770379);
  await pay('aug_tail',aug,'2026-11-28',9000,false);
  await pay('oct_whole',oct,'2026-11-28',840630);
  await cmd('importBank','test_combined_import',{bank:{bankTxnId:'test_combined',bankAccount:'GMO銀行',bankTransactionDate:'2026-11-28',
   description:'合算振込テスト',incoming:849630,outgoing:0,amount:849630}});
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions.some(b=>b.id==='test_combined')&&TsukinowaAccountingUI.getData().payments.length===3);
  await page.evaluate(()=>{bizSwitchPage('bank');renderBank();});
  await page.locator('[data-dd-bank-work="test_combined"]').click();await page.locator('#ddPark_bankDetail [data-bank-detail-action=advanced]').click();assert.equal(await page.locator('#ddPark_bankWork #bankRows tr').count(),1,'selected advanced transaction remains scoped');
  const detail=page.locator('details[data-bank-detail="test_combined"]');
  await detail.getByRole('button',{name:'請求書2件に照合',exact:true}).click();
  const form=detail.locator('#bankInvoiceBatchForm'),submit=form.getByRole('button',{name:'2件を照合',exact:true});
  await form.locator('[name=first]').selectOption('aug_tail');await form.locator('[name=second]').selectOption('aug_tail');
  await form.locator('[name=reviewed]').check();assert.equal(await submit.isDisabled(),true);
  await form.locator('[name=second]').selectOption('oct_whole');
  assert.match(await form.locator('[data-batch-total]').innerText(),/849,630.*差額.*0/);
  assert.equal(await submit.isEnabled(),true);
  if(process.env.BATCH_PREVIEW)await detail.screenshot({path:process.env.BATCH_PREVIEW});
  assert.equal((await h.records(page,'payments')).find(p=>p.id==='aug_tail').confirmation,'pending-bank');
  await submit.click();await h.drain(page);
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id==='test_combined')?.status==='照合済');
  assert.equal((await h.records(page,'payments')).filter(p=>p.bankTxnId==='test_combined').length,2);
  assert.equal((await h.records(page,'payments')).find(p=>p.id==='aug_tail').confirmation,'bank-confirmed');
  await page.evaluate(()=>accountingUnmatchBank('test_combined'));await h.drain(page);
  const after=await h.records(page,'payments');assert.equal(after.length,3);
  assert.ok(after.every(p=>!p.bankTxnId));
  assert.equal(after.find(p=>p.id==='aug_tail').confirmation,'pending-bank');
  assert.equal(after.find(p=>p.id==='oct_whole').confirmation,'bank-confirmed');
  assert.deepEqual(h.errors,[]);
  console.log('PASS combined invoice bank evidence via the bank page, equal sum and reversible links');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
