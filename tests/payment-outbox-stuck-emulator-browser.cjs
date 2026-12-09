// 入金登録 blocked by the outbox (t111): 「前の入金が未同期です」 must never block silently. Real Firestore emulator + repo rules, synthetic data only.
//  1 an earlier refused non-payment command (a leftover Google 日程 command) holds every payment: both a 請求書 sale and a 帳票なし 日程 sale
//    are told why at the first click, nothing is queued, the cloud screen with 同期を再試行 / 競合を保管して次の同期へ opens, and after 保管 both register once
//  2 the payment itself was refused: the alert names its own error, amount and date; 競合を保管 backs it up, writes no payment, and 入金登録 works again
//  3 a replay of an already committed payment (network lost after commit) resolves by itself, one payment
//  4 offline and resource-exhausted: the pending payment's amount, date and reason are shown; after recovery it is written once
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1280);const messages=[];page.on('dialog',d=>messages.push(d.message()));
  const last=()=>messages[messages.length-1]||'';
  const payments=async saleId=>(await h.records(page,'payments')).filter(p=>p.saleId===saleId&&!p.deletedAt&&p.amount>0);
  const pay=(saleId,amount,paymentDate='2026-11-30')=>page.evaluate(v=>TsukinowaBusinessUI.registerPayment({...v,method:'銀行振込',platformName:'',memo:''}),{saleId,amount,paymentDate});
  const total=async(id,want)=>{let t=0;for(let i=0;i<40;i++){t=(await payments(id)).reduce((n,p)=>n+p.amount,0);if(t===want)break;await page.waitForTimeout(250);}return t;};
  const queued=()=>page.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue());
  // 請求書 sale (dynast) and a 帳票なし 日程 sale (黄様)
  await page.evaluate(async()=>{bizSwitchPage('chohyo');setDocType('invoice');customerName.value='dynast合同会社';invoiceDate.value='2026-11-20';salesDate.value='2026-11-20';items=[{content:'清掃',qty:1,unit:'式',price:10000}];recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();});
  await page.evaluate(()=>bizSwitchPage('calendar'));await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();
  await page.locator('#ddLeDate').fill('2026-11-28');await page.locator('#ddLeTitle').fill('黄様 クロス張替');await page.locator('#ddLeSaleOn').check();
  await page.locator('#ddLsContent').fill('クロス張替');await page.locator('#ddLsAmount').fill('63052');await page.locator('#ddLsMethod').selectOption('銀行振込');
  await page.locator('#ddLeSave').click();await page.waitForFunction(()=>!document.getElementById('ddLocalEvent').open);await h.drain(page);
  await page.waitForFunction(()=>bizState.sales.length===2);
  const sales=await h.records(page,'sales'),dynast=sales.find(s=>s.customer==='dynast合同会社'),ko=sales.find(s=>s.id.startsWith('calendar_cash_')&&s.amount===63052);
  assert.ok(dynast&&ko&&!ko.documentId,'one 請求書 sale and one 帳票なし sale');
  
  // ---------- 1 a refused earlier command holds every payment
  await page.evaluate(id=>{TsukinowaBusinessUI.enqueue({type:'calendarCreated',id,googleEventId:'gone',calendarId:'gone'});return TsukinowaBusinessUI.getSync().flush();},ko.calendarEventId);
  assert.equal((await queued()).filter(x=>x.blocked).length,1,'the leftover Google command is refused');
  await page.evaluate(()=>bizCloseCloudAccount());
  for(const [sale,amount] of [[dynast,9000],[ko,63052]]){
   const n=messages.length;const ok=await pay(sale.id,amount);
   assert.equal(ok,false);assert.equal(messages.length,n+1,'the first click explains why ('+sale.customer+')');
   assert.match(last(),/Google日程の同期|calendarCreated/);assert.match(last(),/Google関連が変更されました/);assert.match(last(),/競合を保管して次の同期へ/);
   assert.equal((await queued()).filter(x=>x.command.type==='payment').length,0,'a held payment is not queued, so it cannot block the next try');
   assert.equal(await page.evaluate(()=>cloudDialog.open),true,'the cloud screen opens from the payment flow');
   assert.equal(await page.locator('#cloudRetryQueue').isVisible(),true);assert.equal(await page.locator('#cloudArchiveQueue').isVisible(),true);
   await page.evaluate(()=>bizCloseCloudAccount());
  }
  await page.evaluate(()=>bizOpenCloudAccount());await page.locator('#cloudArchiveQueue').click();
  await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(k=>/_conflicts_/.test(k))),'the refused command is kept on the device');
  await page.evaluate(()=>bizCloseCloudAccount());
  assert.equal(await pay(dynast.id,9000),true);assert.equal(await pay(ko.id,63052),true);
  assert.equal((await payments(dynast.id)).length,1);assert.equal((await payments(ko.id)).length,1);
  console.log('PASS 1: a refused earlier command no longer blocks 入金登録 silently; both payments registered once after 保管');

  // ---------- 1b the live state left by main: a payment already queued behind the refused command. The alert names both;
  //            保管 of the refused command sends the queued payment once (no re-entry, no double count).
  await page.evaluate(({ev,sale})=>{const s=TsukinowaBusinessUI.getSync();TsukinowaBusinessUI.enqueue({type:'calendarCreated',id:ev,googleEventId:'gone2',calendarId:'gone2'});s.enqueue({type:'payment',saleId:sale,amount:500,paymentDate:'2026-11-29',method:'銀行振込',memo:'',paymentId:'pay_held',operationId:'op_held',manualConfirmed:true});return s.flush();},{ev:ko.calendarEventId,sale:dynast.id});
  assert.equal((await queued()).length,2);assert.equal((await queued())[1].blocked,undefined,'the payment itself is not refused, only held');
  await page.evaluate(()=>bizCloseCloudAccount());
  {const n=messages.length;assert.equal(await pay(dynast.id,100),false);assert.equal(messages.length,n+1);assert.match(last(),/前の入金（500円・2026-11-29）が未同期です/);assert.match(last(),/Google関連が変更されました/);assert.match(last(),/競合を保管して次の同期へ/);
   assert.equal(await page.evaluate(()=>cloudDialog.open),true);assert.equal(await page.locator('#cloudArchiveQueue').isVisible(),true);}
  await page.locator('#cloudArchiveQueue').click();await h.drain(page);await page.evaluate(()=>bizCloseCloudAccount());
  assert.equal(await total(dynast.id,9500),9500,'the held payment is sent once after 保管');assert.equal((await payments(dynast.id)).filter(p=>p.id==='pay_held').length,1);
  console.log('PASS 1b: a payment already held behind a refused command is explained and sent once after 保管');
  // ---------- 2 the payment itself is refused by the server
  await page.evaluate(id=>{TsukinowaBusinessUI.enqueue({type:'payment',saleId:id,amount:999999,paymentDate:'2026-11-29',method:'銀行振込',memo:'',paymentId:'pay_over',operationId:'op_over',manualConfirmed:true});return TsukinowaBusinessUI.getSync().flush();},dynast.id);
  assert.match((await queued())[0].error||'',/未収金額を超える入金/);
  await page.evaluate(()=>bizCloseCloudAccount());
  {const n=messages.length;assert.equal(await pay(dynast.id,1000),false);assert.equal(messages.length,n+1);
   assert.match(last(),/999,999円/);assert.match(last(),/2026-11-29/);assert.match(last(),/未収金額を超える入金/);assert.match(last(),/競合を保管して次の同期へ/);
   assert.equal(await page.evaluate(()=>cloudDialog.open),true);assert.equal(await page.locator('#cloudArchiveQueue').isVisible(),true);}
  await page.locator('#cloudArchiveQueue').click();await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0);
  assert.equal((await h.records(page,'payments')).filter(p=>p.id==='pay_over').length,0,'the refused payment was never written');assert.equal(await total(dynast.id,9500),9500);
  await page.evaluate(()=>bizCloseCloudAccount());
  assert.equal(await pay(dynast.id,1000),true);assert.equal(await total(dynast.id,10500),10500);
  console.log('PASS 2: a refused payment shows its own reason, amount and date; 保管 releases it without writing it');

  // ---------- 3 replay after a committed payment (lost network answer)
  const cmd={type:'payment',saleId:dynast.id,amount:100,paymentDate:'2026-11-30',method:'銀行振込',memo:'',platformName:'',paymentId:'pay_replay',operationId:'op_replay',manualConfirmed:true};
  await page.evaluate(c=>TsukinowaBusinessUI.getSync().service.execute(c),cmd);
  await page.evaluate(c=>{TsukinowaBusinessUI.enqueue(c);return TsukinowaBusinessUI.getSync().flush();},cmd);await h.drain(page);
  assert.equal((await payments(dynast.id)).filter(p=>p.id==='pay_replay').length,1,'replay resolves to the committed payment');
  assert.equal(await total(dynast.id,10600),10600,'not counted twice');
  console.log('PASS 3: a replay of a committed payment resolves by itself, counted once');

  // ---------- 4 offline / resource-exhausted
  const ko2=ko.id;
  await page.evaluate(()=>{window.__quota=true;});
  await page.evaluate(()=>bizCloseCloudAccount());
  {const n=messages.length;assert.equal(await pay(dynast.id,1),false);
   assert.equal(messages.length,n+1);assert.match(last(),/1円/);assert.match(last(),/resource-exhausted|Quota/);
   const n2=messages.length;assert.equal(await pay(dynast.id,1),false);assert.equal(messages.length,n2+1);assert.match(last(),/前の入金（1円・2026-11-30）が未同期です/);assert.match(last(),/resource-exhausted|Quota/);}
  await page.evaluate(()=>{window.__quota=false;bizCloseCloudAccount();});await page.evaluate(()=>TsukinowaBusinessUI.getSync().retryBlocked());await h.drain(page);
  assert.equal(await total(dynast.id,10601),10601,'written once after quota recovery');
  await page.context().setOffline(true);await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  {const n=messages.length;assert.equal(await pay(dynast.id,1),false);assert.equal(messages.length,n+1);assert.match(last(),/オフライン/);assert.match(last(),/1円/);}
  await page.context().setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));await h.drain(page);
  assert.equal(await total(dynast.id,10602),10602,'the offline payment is written once when back online');
  assert.equal((await payments(ko2)).length,1);
  console.log('PASS 4: offline and resource-exhausted payments show amount, date and reason, and are written once after recovery');
  assert.deepEqual(h.errors,[]);
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
