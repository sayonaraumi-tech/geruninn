// Full administrator entry path, only synthetic Firebase-emulator data.
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1440);
  const issue=await page.evaluate(async()=>{
   const service=TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient());
   const bill=await service.execute({type:'saveDocument',operationId:'csv_evidence_invoice',expectedRevision:0,snapshot:{
    documentId:'csv_test_doc',docType:'invoice',customerName:'月末照合テスト',invoiceDate:'2026-11-10',salesDate:'2026-11-10',
    paymentMethod:'銀行振込',items:[{content:'模擬施工',qty:1,price:17600,taxable:false}]}});
   await service.execute({type:'payment',operationId:'csv_evidence_payment',paymentId:'known_csv_payment',
    saleId:bill.saleId,paymentDate:'2026-11-28',amount:17600,method:'銀行振込',manualConfirmed:true});
   return bill;
  });
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().payments.some(p=>p.id==='known_csv_payment'));
  const importCsv=async()=>{
   await page.evaluate(()=>bizSwitchPage('settings'));
   await page.locator('[data-dd-import="bank"]').click();
   await page.locator('#bankAccountName').fill('GMOあおぞら');
   await page.locator('#bankFile').setInputFiles({name:'synthetic-bank.csv',mimeType:'text/csv',buffer:Buffer.from(
    '取引日,摘要,入金,出金,残高\n2026-11-28,月末照合テスト,17600,,117600\n2026-11-28,未登録現場,9900,,127500\n')});
   await page.evaluate(()=>importBankCsv());await h.drain(page);
   await page.evaluate(()=>document.getElementById('ddPark_bankCsv')?.close());
  };
  await importCsv();
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions.some(b=>b.incoming===17600&&b.status==='照合済'));
  const bank=await h.records(page,'bankTransactions');
  assert.equal(bank.find(b=>b.incoming===17600).status,'照合済');
  assert.equal(bank.find(b=>b.incoming===9900).status,'未照合');
  assert.equal(bank.find(b=>b.incoming===17600).paymentId,'known_csv_payment');
  await importCsv();
  assert.equal((await h.records(page,'bankTransactions')).length,2);
  const ps=await h.records(page,'payments');
  assert.equal(ps.length,1);assert.equal(ps[0].saleId,issue.saleId);
  assert.equal(ps[0].amount,17600);assert.equal(ps[0].paymentDate,'2026-11-28');
  assert.equal((await h.records(page,'cashLedger')).length,0);
  await page.evaluate(()=>{bizSwitchPage('bank');renderBank();});
  const list=page.locator('#ddBankList');const shown=await list.innerText();
  assert.match(shown,/照合済/);assert.match(shown,/未照合/);
  if(process.env.AUTO_PREVIEW)await list.screenshot({path:process.env.AUTO_PREVIEW});
  await page.evaluate(async()=>{
   const service=TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient());
   const save=(id,date,amount,extra)=>service.execute({type:'saveDocument',operationId:'invoice_'+id,expectedRevision:0,snapshot:{
    documentId:id,docType:'onoda',customerName:'模擬繰越会社',invoiceDate:date,salesDate:date,paymentMethod:'銀行振込',
    items:[{content:'模擬壁紙',qty:1,price:amount,taxable:false}],...extra}});
   const old=await save('synthetic_july_carry','2026-07-31',59200,{});
   const current=await save('synthetic_oct_current','2026-10-31',810000,{carryoverMonth:'7月分',carryoverAmount:9200});
   for(const [suffix,doc,date,amount] of [['part',old,'2026-10-08',50000],['current',current,'2026-11-28',810000]]){
    await service.execute({type:'payment',operationId:'receipt_'+suffix,paymentId:'carry_test_'+suffix,
     saleId:doc.saleId,paymentDate:date,amount,method:'銀行振込',manualConfirmed:true});
   }
   await service.execute({type:'importBank',operationId:'old_unreconciled_bank',recordedOnly:true,bank:{
    bankTxnId:'old_unreconciled_bank',externalId:'synthetic_carry_ledger',bankAccount:'GMOあおぞら',
    bankTransactionDate:'2026-11-28',description:'模擬繰越会社',incoming:819200,outgoing:0,amount:819200}});
  });
  const retry=page.getByRole('button',{name:/自動照合を再確認/});
  await retry.waitFor({state:'visible'});
  if(process.env.CARRY_PREVIEW)await page.locator('#ddBankMonthly').screenshot({path:process.env.CARRY_PREVIEW.replace('.png','-before.png')});
  await retry.click();
  await h.drain(page);
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions.some(b=>b.incoming===819200&&b.status==='照合済'));
  const carry=(await h.records(page,'bankTransactions')).find(b=>b.incoming===819200);
  assert.equal(carry.status,'照合済');
  assert.deepEqual(carry.invoiceAllocations.map(a=>a.amount),[810000,9200]);
  const carryPayments=await h.records(page,'payments');
  assert.equal(carryPayments.filter(p=>p.amount===9200&&p.confirmation==='bank-confirmed').length,1);
  assert.equal(carryPayments.filter(p=>p.amount===810000&&p.confirmation==='bank-confirmed').length,1);
  const carrySales=await h.records(page,'sales');
  assert.equal(carrySales.find(s=>s.id===carry.invoiceAllocations[0].saleId).amount,810000);
  assert.equal(carrySales.find(s=>s.id===carry.invoiceAllocations[1].saleId).amount,59200);
  assert.equal((await h.records(page,'cashLedger')).length,0);
  await page.waitForFunction(()=>!document.querySelector('#ddBankMonthly [data-dd-bank="'+TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.incoming===819200).id+'"]'));
  if(process.env.CARRY_PREVIEW)await page.locator('#pageBank').screenshot({path:process.env.CARRY_PREVIEW});
  assert.deepEqual(h.errors,[]);
  console.log('PASS ordinary CSV reuse, repeated CSV, manual exception, and July carryover via recheck button');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
