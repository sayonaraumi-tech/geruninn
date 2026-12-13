// End-to-end on the demo Firestore only: Only exact registered invoices match on CSV import; other proposals remain manual.
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
  const p=await h.login(1280);
  await p.evaluate(async()=>{
   const service=TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient());
   const run=(type,op,fields)=>service.execute({type,operationId:op,...fields});
   const make=(id,docType,customer,amount,date,extra={})=>run('saveDocument','doc_'+id,{expectedRevision:0,snapshot:{
    documentId:id,docType,customerName:customer,invoiceDate:date,salesDate:date,paymentMethod:'銀行振込',
    items:[{content:'模擬工事',qty:1,price:amount,taxable:false}],...extra}});
   const ordinary=await make('normal','onoda','合同会社模擬ABC',18000,'2026-11-19');
   const collision=await make('collision','invoice','同額模擬工房',26000,'2026-11-19');
   const carry=await make('current','onoda','模擬原状回復会社',810000,'2026-10-31',{carryoverMonth:'7月分',carryoverAmount:9200});
   await make('receipt','receipt','模擬管理合同会社',55000,'2026-11-25',{receiptTotal:'55000',tadashi:'内装施工'});
   for(const [operationId,doc,amount,date] of [['normal_pay',ordinary,18000,'2026-11-21'],['current_pay',carry,810000,'2026-11-28'],['collision_pay',collision,26000,'2026-11-22']])
    await run('payment',operationId,{paymentId:operationId,saleId:doc.saleId,amount,paymentDate:date,method:'銀行振込',manualConfirmed:true});
   bizSwitchPage('bank');
  });
  await p.waitForFunction(()=>TsukinowaAccountingUI.getData().payments.some(x=>x.id==='normal_pay'));
  await p.getByRole('button',{name:'銀行CSVインポート',exact:true}).click();
  const csv='取引日,摘要,入金,出金,残高\n2026-11-28,振込 モギゲンジヨウ（ド,819200,,1117200\n2026-11-25,模擬管理合同会社,55000,,298000\n2026-11-21,振込 ド） 模擬ＡＢＣ,18000,,243000\n2026-11-20,不明,9900,,225000\n2026-11-22,同額模擬工房,26000,,269000\n2026-11-22,同額模擬工房,26000,,295000';
  await p.locator('#bankAccountName').fill('GMOあおぞら');
  await p.locator('#bankFile').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await p.evaluate(()=>importBankCsv());await h.drain(p);
  await p.evaluate(()=>document.getElementById('ddPark_bankCsv').close());
  const row=(page,amt)=>page.locator('[data-bank-review]').filter({hasText:amt});
  const carry=row(p,'819,200'),ordinary=row(p,'18,000'),receipt=row(p,'55,000'),unresolved=row(p,'9,900');
  await carry.getByRole('button',{name:'照合確定'}).waitFor();
  assert.match(await carry.innerText(),/810,000[\s\S]*9,200/);
  assert.match(await receipt.innerText(),/領収書/);
  assert.equal(await unresolved.getByRole('button',{name:'照合確定'}).count(),0);
  const automatic=(await h.records(p,'bankTransactions')).filter(b=>b.status==='照合済');
  assert.equal(automatic.length,1);assert.equal(automatic[0].paymentId,'normal_pay');
  await ordinary.waitFor({state:'detached'});
  assert.equal((await h.records(p,'receivables')).length,0);
  const before=await h.records(p,'payments');
  assert.equal(before.length,4);assert.equal(before.find(x=>x.id==='collision_pay').bankTxnId||'', '');
  assert.equal((await h.records(p,'bankTransactions')).filter(b=>b.incoming===26000&&b.status==='未照合').length,2);
  if(process.env.BANK_REVIEW_PREVIEW)await p.locator('#pageBank').screenshot({path:process.env.BANK_REVIEW_PREVIEW+'-1280.png'});
  const mobile=await h.login(390);
  await mobile.locator('#bizNav [data-page=bank]').click();
  await row(mobile,'819,200').getByRole('button',{name:'照合確定'}).waitFor({timeout:10000}).catch(async err=>{console.error(await mobile.evaluate(()=>({url:location.href,list:document.getElementById('ddBankList')?.innerText,state:TsukinowaBusinessUI.getClient().getState().role,errors:document.getElementById('coreSyncStatus')?.textContent})));throw err;});
  assert(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.BANK_REVIEW_PREVIEW)await mobile.locator('#pageBank').screenshot({path:process.env.BANK_REVIEW_PREVIEW+'-390.png'});
  await carry.getByRole('button',{name:'照合確定'}).click();await carry.waitFor({state:'detached'});
  await receipt.getByRole('button',{name:'照合確定'}).click();await receipt.waitFor({state:'detached'});
  const b=(await h.records(p,'bankTransactions')).find(x=>x.incoming===819200);
  assert.equal(b.status,'照合済');assert.deepEqual(b.invoiceAllocations.map(x=>x.amount),[810000,9200]);
  assert.equal((await h.records(p,'sales')).length,4);
  assert.equal((await h.records(p,'documents')).length,4);
  assert.equal((await h.records(p,'cashLedger')).length,0);
  const [opening]=await h.records(p,'receivables');assert.equal(opening.receivableOnly,true);assert.equal(opening.amount,9200);
  assert.equal((await h.records(p,'payments')).length,5);
  await p.locator('[data-bank-tab=done]').click();await carry.waitFor();
  assert.equal(await carry.getByRole('button',{name:'照合確定'}).count(),0);
  assert.deepEqual(h.errors,[]);
  console.log('PASS real emulator 1280/390: verified invoice auto-matched, receipt one-click, missing July invoice carryover, unknown blocked, matched no longer pending');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
