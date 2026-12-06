// End-to-end money flow (t93), real browser UI + real Firestore emulator + repo rules, synthetic data only:
//  1 日程 → 売上 (銀行振込) → 一部入金 → 銀行CSV取込 → 銀行照合 (部分 + 残額) → 入金済, aging shown the same on every screen until paid
//  2 小野田月次 (after a 現金 領収書) → 銀行振込 → 銀行照合 → 入金済
//  3 支出CSV (科目エラー行を選んで取込) and 銀行出金 (振込手数料) → 支出登録・照合
//  4 resource-exhausted: one event, nothing written while failing, no duplicate after recovery
//  5 銀行CSV取込 reads only what a row can use (listings per row), identical import result
const {start,assert}=require('./emulator-ui-harness.cjs');
const money=n=>n.toLocaleString('ja-JP');
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1440);const sync=()=>page.evaluate(()=>TsukinowaBusinessUI.getSync().flush());
  const sales=()=>h.records(page,'sales'),payments=()=>h.records(page,'payments'),banks=()=>h.records(page,'bankTransactions');
  const outstanding=id=>page.evaluate(i=>{const s=bizState.sales.find(x=>x.id===i);return s?bizOutstanding(s):null;},id);
  let lastImportLists=0;const until=async(fn,what)=>{for(let i=0;i<60;i++){const v=await fn();if(v)return v;await page.waitForTimeout(250);}throw Error('timeout: '+what);};
  const importBank=async(csv,account='メイン口座')=>{const have=(await banks()).length,want=have+csv.trim().split('\n').length-1;await page.evaluate(()=>bizSwitchPage('settings'));await page.locator('[data-dd-import="bank"]').click();await page.locator('#bankAccountName').fill(account);await page.locator('#bankFile').setInputFiles({name:'bank.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});const c0=await page.evaluate(()=>window.__listCalls||0);await page.evaluate(()=>importBankCsv());await h.drain(page);lastImportLists=(await page.evaluate(()=>window.__listCalls||0))-c0;await until(async()=>(await banks()).length===want,'bank rows '+want);await page.evaluate(()=>document.getElementById('ddPark_bankCsv')?.close());};
  const agingOn=async id=>({home:await page.evaluate(i=>{bizSwitchPage('dashboard');renderDashboard();return document.querySelector('#ddHomeUnpaid [data-dd-unpaid="'+i+'"]')?.innerText.match(/経過\d+日(?:（[^）]*）)?/)?.[0]||''},id),
   list:await page.evaluate(i=>{bizSwitchPage('sales');renderSales();return document.querySelector('#ddSalesList [data-dd-sale-edit="'+i+'"]')?.closest('tr')?.querySelector('[data-dd-aging]')?.textContent||''},id)});
  // ---------- 1 日程 → 売上 → 一部入金 → 銀行 → 照合 → 入金済
  await page.evaluate(()=>bizSwitchPage('calendar'));await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();
  await page.locator('#ddLeDate').fill('2026-11-28');await page.locator('#ddLeTitle').fill('テスト様 クロス張替');await page.locator('#ddLeSaleOn').check();
  await page.locator('#ddLsContent').fill('クロス張替');await page.locator('#ddLsAmount').fill('100000');await page.locator('#ddLsMethod').selectOption('銀行振込');
  await page.locator('#ddLeSave').click();await page.waitForFunction(()=>!document.getElementById('ddLocalEvent').open);await h.drain(page);
  let [sale]=(await sales()).filter(s=>s.sourceType==='calendar-cash'||/calendar_cash/.test(s.id));assert.ok(sale,'日程から売上ができる');assert.equal(sale.amount,100000);assert.equal(sale.paymentMethod,'銀行振込');
  await page.waitForFunction(id=>bizState.sales.some(s=>s.id===id),sale.id);
  assert.equal(await outstanding(sale.id),100000);
  let ag=await agingOn(sale.id);assert.match(ag.home,/^経過2日$/);assert.match(ag.list,/^経過2日$/,'ホーム 未収金 and 売上一覧 agree: '+JSON.stringify(ag));
  await page.evaluate(id=>TsukinowaBusinessUI.registerPayment({saleId:id,amount:40000,paymentDate:'2026-11-29',method:'銀行振込',platformName:'',memo:''}),sale.id);await h.drain(page);
  await page.waitForFunction(id=>{const s=bizState.sales.find(x=>x.id===id);return s&&bizOutstanding(s)===60000;},sale.id);
  ag=await agingOn(sale.id);assert.match(ag.home,/^経過2日$/);assert.match(ag.list,/^経過2日$/,'一部入金 keeps the aging, open amount 60,000');
  const reads0=await page.evaluate(()=>({r:window.__reads||0,l:window.__listCalls||0}));
  await importBank('取引日,摘要,入金,出金,残高\n2026-11-29,振込 ｵｳ ﾃｽﾄ,40000,,1040000\n2026-11-30,振込 ｵｳ ﾃｽﾄ,60000,,1100000\n');
  const reads1=await page.evaluate(()=>({r:window.__reads||0,l:window.__listCalls||0}));
  assert.equal(lastImportLists,2*2,'銀行CSV取込: 2 listings (settings, bankTransactions) per row, not 7');
  let bs=await banks();assert.equal(bs.length,2);assert.ok(bs.every(b=>b.status==='未照合'),'no reviewed alias: nothing is auto-matched, both stay 未照合');
  const ps=await payments();const pending=ps.find(p=>p.saleId===sale.id&&p.amount===40000);assert.ok(pending);
  const b40=bs.find(b=>b.incoming===40000),b60=bs.find(b=>b.incoming===60000);
  await page.evaluate(([b,t])=>accountingConfirmBank(b,t),[b40.bankTxnId||b40.id,{targetType:'sale',targetId:sale.id,paymentId:pending.id||pending.paymentId}]);await h.drain(page);
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id)?.status==='照合済',b40.id);
  assert.equal(await outstanding(sale.id),60000,'matching the 40,000 row to its 入金 does not change the open amount');
  await page.evaluate(([b,t])=>accountingConfirmBank(b,t),[b60.bankTxnId||b60.id,{targetType:'sale',targetId:sale.id,paymentId:''}]);await h.drain(page);
  await page.waitForFunction(id=>{const s=bizState.sales.find(x=>x.id===id);return s&&bizOutstanding(s)===0;},sale.id);
  bs=await banks();assert.ok(bs.every(b=>b.status==='照合済'),'both bank rows 照合済');
  const pay=(await payments()).filter(p=>p.saleId===sale.id&&!p.deletedAt&&p.amount>0);assert.equal(pay.reduce((n,p)=>n+p.amount,0),100000,'入金 totals the sale');assert.equal(pay.length,2,'no duplicate 入金');
  ag=await agingOn(sale.id);assert.equal(ag.home,'');assert.equal(ag.list,'','fully paid: no aging anywhere');
  const status=await page.evaluate(id=>[...document.querySelectorAll('#ddSalesList tbody tr')].find(r=>r.querySelector('[data-dd-sale-edit="'+id+'"]')).innerText,sale.id);assert.match(status,/入金済/);
  assert.equal(await page.evaluate(id=>document.querySelector('#ddHomeUnpaid [data-dd-unpaid="'+id+'"]'),sale.id),null);
  // ---------- 2 小野田月次 → 銀行振込 → 銀行照合
  const tab=async t=>{await page.evaluate(x=>{bizSwitchPage('chohyo');document.querySelector(`.tab[data-type="${x}"]`).click();},t);await page.waitForTimeout(600);};
  await tab('receipt');await page.evaluate(()=>{paymentMethod.value='現金';recalc();});await tab('onoda');
  await page.evaluate(async()=>{invoiceDate.value='2026-11-30';salesDate.value='2026-11-30';items=[{content:'11/2 港区 クロス',qty:10,unit:'m',unitAuto:true,price:1000,taxable:true}];renderItemEditor();recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();});await h.drain(page);
  const on=(await sales()).find(s=>s.docType==='onoda');assert.ok(on);assert.equal(on.paymentMethod,'銀行振込','小野田 is 銀行振込 even after a 現金 領収書');
  await page.waitForFunction(id=>bizState.sales.some(s=>s.id===id),on.id);
  await importBank(`取引日,摘要,入金,出金,残高\n2026-11-30,ﾄﾞｳｲﾅｽﾄ(ﾄﾞ,${on.amount},,${1100000+on.amount}\n`);
  const bOn=(await banks()).find(b=>b.incoming===on.amount);assert.ok(bOn&&bOn.status==='未照合');
  const cands=await page.evaluate(id=>TsukinowaAccounting.bankMatch(TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id),TsukinowaAccountingUI.getData()).candidates.map(c=>c.id),bOn.id);assert.deepEqual(cands,[on.id],'the 小野田 sale is a 照合 candidate (it is not a 現金 sale)');
  await page.evaluate(([b,t])=>accountingConfirmBank(b,t),[bOn.bankTxnId||bOn.id,{targetType:'sale',targetId:on.id,paymentId:''}]);await h.drain(page);
  await page.waitForFunction(id=>{const s=bizState.sales.find(x=>x.id===id);return s&&bizOutstanding(s)===0;},on.id);
  // ---------- 3 支出CSV and 銀行出金
  await page.evaluate(()=>bizSwitchPage('expenses'));await page.getByRole('button',{name:'CSVインポート'}).click();
  await page.locator('#expenseFile').setInputFiles({name:'e.csv',mimeType:'text/csv',buffer:Buffer.from('日付,科目,支払方法,金額,取引先,内容・備考\n2026-11-02,旅費交通費,現金,800,タイムズ新小岩,駐車場\n2026-11-08,ガソリン,現金,4800,出光葛飾,ガソリン\n')});
  await page.locator('#ddPark_expenseCsv').getByRole('button',{name:'取込前確認'}).click();await page.waitForFunction(()=>document.querySelectorAll('#expenseImportRows tbody tr').length===2);
  await page.locator('#expenseImportRows [data-expense-cat="3"]').selectOption('車両費');await page.waitForFunction(()=>/エラー 0件/.test(document.getElementById('expenseImportPreview').textContent));
  await page.locator('#expenseImportCommit').click();await page.waitForFunction(()=>/^2件を同期キューに保存しました/.test(document.getElementById('expenseImportPreview').textContent));await h.drain(page);
  assert.equal((await h.records(page,'expenses')).filter(e=>!e.deletedAt).length,2,'both CSV lines imported once the 科目 is chosen');
  await page.evaluate(()=>document.getElementById('ddPark_expenseCsv')?.close());
  await importBank('取引日,摘要,入金,出金,残高\n2026-11-30,振込手数料,,100,1099900\n');
  const fee=(await banks()).find(b=>b.outgoing===100);assert.equal(fee.status,'未照合','a 出金 without a reviewed rule waits for 支出登録');
  await page.evaluate(()=>bizSwitchPage('bank'));await page.evaluate(id=>accountingExpenseFromBank(id),fee.bankTxnId||fee.id);
  await page.locator('#bankExpenseForm select[name=category]').selectOption('支払手数料');await page.locator('#bankExpenseForm button[type=submit]').click();await h.drain(page);
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id)?.status==='照合済',fee.id);
  const exps=(await h.records(page,'expenses')).filter(e=>!e.deletedAt);assert.equal(exps.length,3);assert.equal(exps.find(e=>e.amount===100).category,'支払手数料');
  // ---------- 4 resource-exhausted: one event, no writes while failing, no duplicate after recovery
  await page.evaluate(()=>{bizSwitchPage('calendar');window.__quota=true;window.__writes=0;});
  await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();await page.locator('#ddLeDate').fill('2026-12-02');await page.locator('#ddLeTitle').fill('quota 予定');
  for(let i=0;i<3;i++){await page.locator('#ddLeSave').click();await page.waitForFunction(()=>document.getElementById('ddLeError').textContent!==''&&!document.getElementById('ddLeSave').disabled);}
  assert.equal(await page.evaluate(()=>window.__writes),0,'nothing is written while the quota is exhausted');
  await page.evaluate(()=>{window.__quota=false;});await sync();await h.drain(page);
  assert.equal((await h.records(page,'calendarLinks')).filter(e=>e.title==='quota 予定'&&!e.deletedAt).length,1,'exactly one event after recovery');
  await page.evaluate(()=>document.getElementById('ddLocalEvent')?.open&&document.getElementById('ddLeCancel').click());
  // everything agrees at the end: totals of sales / payments, no blocked command
  const q=await page.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue());assert.equal(q.length,0);
  assert.deepEqual(h.errors,[]);
  console.log('PASS e2e money flow: 日程→売上→一部入金→銀行→照合→入金済 (aging agrees), 小野田→銀行振込→照合, 支出CSV+銀行出金, quota failure without duplicates, 銀行取込 reads');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
