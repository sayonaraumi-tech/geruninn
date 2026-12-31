// End-to-end money flow (t93), real browser UI + real Firestore emulator + repo rules, synthetic data only:
//  1 日程 → 売上 (銀行振込) → 一部入金 → 銀行CSV取込 → 銀行照合 (部分 + 残額) → 入金済, aging shown the same on every screen until paid
//  2 小野田月次 (after a 現金 領収書) → 銀行振込 → 銀行照合 → 入金済
//  3 支出CSV (科目エラー行を選んで取込) and 銀行出金 (振込手数料) → 支出登録・照合
//  4 resource-exhausted: one event, nothing written while failing, no duplicate after recovery
//  5 銀行CSV取込 reads only what a row can use (listings per row), identical import result
const {start,assert}=require('./emulator-ui-harness.cjs');
const money=n=>n.toLocaleString('ja-JP'),A_key=v=>require('../js/accounting.js').classificationKey(v);
(async()=>{
 const h=await start();
 try{
  const page=await h.login(1440);const sync=()=>page.evaluate(()=>TsukinowaBusinessUI.getSync().flush());
  const sales=()=>h.records(page,'sales'),payments=()=>h.records(page,'payments'),banks=()=>h.records(page,'bankTransactions');
  const outstanding=id=>page.evaluate(i=>{const s=bizState.sales.find(x=>x.id===i);return s?bizOutstanding(s):null;},id);
  let lastImportLists=0,lastImportQueries=0;const until=async(fn,what)=>{for(let i=0;i<60;i++){const v=await fn();if(v)return v;await page.waitForTimeout(250);}throw Error('timeout: '+what);};
  const importBank=async(csv,account='メイン口座')=>{const have=(await banks()).length,want=have+csv.trim().split('\n').length-1;await page.evaluate(()=>bizSwitchPage('settings'));await page.locator('[data-dd-import="bank"]').click();await page.locator('#bankAccountName').fill(account);await page.locator('#bankFile').setInputFiles({name:'bank.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});const c0=await page.evaluate(()=>({l:window.__listCalls||0,q:window.__queryCalls||0}));await page.evaluate(()=>importBankCsv());await h.drain(page);const c1=await page.evaluate(()=>({l:window.__listCalls||0,q:window.__queryCalls||0}));lastImportLists=c1.l-c0.l;lastImportQueries=c1.q-c0.q;await until(async()=>(await banks()).length===want,'bank rows '+want);await page.evaluate(()=>document.getElementById('ddPark_bankCsv')?.close());};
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
  assert.equal(lastImportLists,0,'銀行CSV取込: no unfiltered collection listing for ordinary rows');assert.equal(lastImportQueries,3*2,'two setting type filters and one bank date query per ordinary row');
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
  await page.locator('#expenseFile').setInputFiles({name:'e.csv',mimeType:'text/csv',buffer:Buffer.from('日付,科目,支払方法,金額,取引先,内容・備考\n2026-11-02,旅費交通費,現金,800,タイムズテスト町,駐車場\n2026-11-08,ガソリン,現金,4800,出光葛飾,ガソリン\n')});
  await page.locator('#ddPark_expenseCsv').getByRole('button',{name:'取込前確認'}).click();await page.waitForFunction(()=>document.querySelectorAll('#expenseImportRows tbody tr').length===2);
  await page.locator('#expenseImportRows [data-expense-cat="3"]').selectOption('車両費');await page.waitForFunction(()=>/エラー 0件/.test(document.getElementById('expenseImportPreview').textContent));
  await page.locator('#expenseImportCommit').click();await page.waitForFunction(()=>/^2件を同期キューに保存しました/.test(document.getElementById('expenseImportPreview').textContent));await h.drain(page);
  assert.equal((await h.records(page,'expenses')).filter(e=>!e.deletedAt).length,2,'both CSV lines imported once the 科目 is chosen');
  await page.evaluate(()=>document.getElementById('ddPark_expenseCsv')?.close());
  await importBank('取引日,摘要,入金,出金,残高\n2026-11-30,振込手数料,,100,1099900\n');
  const fee=(await banks()).find(b=>b.outgoing===100);assert.equal(fee.status,'照合済','recognized 銀行手数料 is classified and linked on import');
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id)?.status==='照合済',fee.id);
  const exps=(await h.records(page,'expenses')).filter(e=>!e.deletedAt);assert.equal(exps.length,3);assert.equal(exps.find(e=>e.amount===100).category,'支払手数料');
  const openBankTools=async id=>{
   const summary=page.locator('.bank-review-foot details:not([open]) summary');
   if(await summary.count())await summary.click();
   await page.locator(id).click();
  };
  const openRulePreview=async()=>{
   await openBankTools('#ddBankWorkOpen');
   await page.locator('#bankRuleWork button').click();
   await page.evaluate(()=>document.getElementById('ddPark_bankWork').close());
  };
  // ---------- 3b 入金: 未照合の摘要を一度だけ顧客に登録 → 既存行を再評価 → 確認して照合 (唯一の同額未収のみ)
  const calSale=async(date,title,amount)=>{await page.evaluate(()=>bizSwitchPage('calendar'));await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();
   await page.locator('#ddLeDate').fill(date);await page.locator('#ddLeTitle').fill(title);await page.locator('#ddLeSaleOn').check();await page.locator('#ddLsContent').fill('クロス張替');await page.locator('#ddLsAmount').fill(String(amount));await page.locator('#ddLsMethod').selectOption('銀行振込');
   await page.locator('#ddLeSave').click();await page.waitForFunction(()=>!document.getElementById('ddLocalEvent').open);await h.drain(page);};
  await calSale('2026-11-25','丁村様 クロス張替',80000);
  const sa=(await sales()).find(s=>s.amount===80000&&!s.deletedAt);assert.ok(sa,'売上 80,000');await page.waitForFunction(id=>bizState.sales.some(s=>s.id===id),sa.id);
  const KANA='振込 ｶﾀﾋﾗ ｸﾙﾐ';
  await importBank(`取引日,摘要,入金,出金,残高\n2026-11-26,${KANA},80000,,1180000\n2026-11-27,${KANA},12345,,1192345\n`);
  const rowA=(await banks()).find(b=>b.incoming===80000&&b.description===KANA),rowB=(await banks()).find(b=>b.incoming===12345);assert.ok(rowA&&rowB);assert.equal(rowA.status,'未照合','no reviewed alias yet: nothing is guessed');
  await page.evaluate(()=>bizSwitchPage('bank'));
  assert.equal(await page.evaluate(()=>document.getElementById('bankRuleWork').hidden),true,'no rule: no rule work offered');
  await page.locator('[data-dd-bank-work="'+rowA.id+'"]').click();await page.locator('#ddPark_bankDetail [data-bank-detail-action=advanced]').click();assert.equal(await page.locator('#ddPark_bankWork #bankRows tr').count(),1,'selected advanced transaction remains scoped');await page.locator('#bankRows details[open] [data-bank-alias-btn]').click();
  await page.locator('#bankAliasForm select[name=customer]').selectOption({index:1});assert.match(await page.locator('#bankAliasForm select[name=customer] option').nth(1).innerText(),/^候補 \//,'the equal-amount open customer is offered first');
  const picked=await page.locator('#bankAliasForm select[name=customer]').inputValue();assert.equal(picked,sa.customer);
  await page.locator('#bankAliasForm input[name=reviewed]').check();await page.locator('#bankAliasForm button.primary').click();await h.drain(page);
  const aliasRule=await until(async()=>(await h.records(page,'settings')).find(r=>r.type==='bankPartyAlias'&&r.key===A_key(KANA)&&!r.deletedAt),'alias saved');assert.equal(aliasRule.customerKey,A_key(sa.customer));
  await page.evaluate(()=>document.getElementById('ddPark_bankWork').close());
  await page.waitForFunction(()=>/入金 1件/.test(document.getElementById('bankRuleWork').textContent));
  assert.equal(await page.evaluate(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id).status,rowA.id),'未照合','saving the rule does not write to existing rows by itself');
  await page.screenshot({path:process.env.SHOT_DIR?process.env.SHOT_DIR+'/after-rule-panel-income-1440.png':'/tmp/rule-panel-income.png'});
  await openRulePreview();assert.equal(await page.locator('#bankRuleDialog tbody tr').count(),1,'only the equal-amount row; the 12,345 row is not proposed');
  await page.screenshot({path:process.env.SHOT_DIR?process.env.SHOT_DIR+'/after-rule-preview-income-1440.png':'/tmp/rule-preview-income.png'});
  await page.locator('#bankRuleRun').click();await h.drain(page);
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id)?.status==='照合済',rowA.id);
  assert.equal(await outstanding(sa.id),0,'80,000 sale is 入金済 after the confirmed match');assert.equal((await payments()).filter(p=>p.saleId===sa.id&&!p.deletedAt&&p.amount>0).length,1,'one 入金, no duplicate');
  assert.equal((await banks()).find(b=>b.id===rowB.id).status,'未照合','the unmatched amount only stays 未照合');
  assert.equal(await page.evaluate(()=>document.getElementById('bankRuleWork').hidden),true,'nothing left to apply (idempotent)');
  // ---------- 3c 出金: 支出登録 with 科目 + 摘要ルール (法定福利費) → 同摘要の一括登録 (確認付き) → 重複なし → ルール削除
  const expN=async()=>(await h.records(page,'expenses')).filter(e=>!e.deletedAt);const before=(await expN()).length;
  await importBank('取引日,摘要,入金,出金,残高\n2026-11-28,ｼﾔｶｲﾎｹﾝﾘﾖｳ,,41000,1151345\n2026-11-29,ｼﾔｶｲﾎｹﾝﾘﾖｳ,,42000,1109345\n2026-11-30,Visaデビット OPENAI,,3000,1106345\n2026-11-30,振込 下請工務店,,90000,1016345\n');
  const ob=async d=>(await banks()).find(b=>b.description===d&&b.outgoing);const byAmt=async n=>(await banks()).find(b=>b.outgoing===n);
  const sj1=await byAmt(41000);await page.evaluate(()=>bizSwitchPage('bank'));await page.evaluate(id=>accountingExpenseFromBank(id),sj1.id);
  assert.ok(await page.locator('#bankExpenseForm select[name=category] option',{hasText:'法定福利費'}).count(),'法定福利費 is offered as a 科目');
  await page.locator('#bankExpenseForm select[name=category]').selectOption('法定福利費');await page.locator('#bankExpenseForm input[name=patternRule]').check();
  await page.screenshot({path:process.env.SHOT_DIR?process.env.SHOT_DIR+'/after-expense-from-bank-rule-1440.png':'/tmp/rule-expense.png'});
  await page.locator('#bankExpenseForm button[type=submit]').click();await h.drain(page);
  await page.waitForFunction(id=>TsukinowaAccountingUI.getData().bankTransactions.find(b=>b.id===id)?.status==='照合済',sj1.id);
  const catRule=await until(async()=>(await h.records(page,'settings')).find(r=>r.type==='expenseCategoryRule'&&r.key===A_key('ｼﾔｶｲﾎｹﾝﾘﾖｳ')&&!r.deletedAt),'category rule saved');assert.equal(catRule.category,'法定福利費');
  let e1=(await expN()).find(e=>e.amount===41000);assert.equal(e1.category,'法定福利費');assert.equal(e1.paymentMethod,'銀行振込');assert.equal((await expN()).length,before+1);
  // two more rules through the same command the UI uses
  await page.evaluate(()=>TsukinowaBusinessUI.enqueue({type:'saveExpenseCategoryRule',vendor:'OPENAI',category:'通信費',expectedRevision:0}));await page.evaluate(()=>TsukinowaBusinessUI.enqueue({type:'saveExpenseCategoryRule',vendor:'下請',category:'外注費',expectedRevision:0}));await h.drain(page);
  await page.evaluate(()=>bizSwitchPage('bank'));await page.waitForFunction(()=>/出金 3件/.test(document.getElementById('bankRuleWork').textContent));
  await openRulePreview();
  const checks=await page.evaluate(()=>[...document.querySelectorAll('#bankRuleDialog [data-bank-rule-row]')].map(c=>[c.closest('tr').innerText.replace(/\s+/g,' '),c.checked]));assert.equal(checks.length,3);
  assert.deepEqual(checks.map(c=>c[1]).sort(),[false,true,true],'外注費 is not pre-selected: '+JSON.stringify(checks));assert.ok(checks.find(c=>/外注費/.test(c[0])&&!c[1]));
  await page.screenshot({path:process.env.SHOT_DIR?process.env.SHOT_DIR+'/after-rule-preview-expense-1440.png':'/tmp/rule-preview-expense.png'});
  const lists0=await page.evaluate(()=>window.__listCalls||0);
  await page.locator('#bankRuleRun').click();await h.drain(page);
  const run=await page.evaluate(()=>(window.__listCalls||0));
  await page.waitForFunction(()=>TsukinowaAccountingUI.getData().bankTransactions.filter(b=>b.outgoing&&b.status==='照合済').length>=4);
  const after=await expN();assert.equal(after.length,before+3,'41,000 (rule row) + 42,000 + 3,000: exactly one 支出 each');
  assert.equal(after.find(e=>e.amount===42000).category,'法定福利費');const op=after.find(e=>e.amount===3000);assert.equal(op.category,'通信費');assert.equal(op.paymentMethod,'法人銀行デビット');
  assert.equal((await byAmt(90000)).status,'未照合','the unchecked 外注費 row is untouched');
  assert.ok(run-lists0<=2*3,'one expense listing per registered row, nothing more: '+(run-lists0)+' listings for 2 rows');
  // rerun: nothing is offered again, and applying again writes nothing
  await page.evaluate(()=>{renderBank();});assert.match(await page.evaluate(()=>document.getElementById('bankRuleWork').textContent),/出金 1件/,'only the 外注費 row is still offered');
  const again=(await expN()).length;await openRulePreview();await page.evaluate(()=>{document.querySelector('#bankRuleDialog [data-bank-rule-row]').checked=false;});await page.locator('#bankRuleRun').click();
  assert.match(await page.locator('#bankRuleError').innerText(),/選択/);await page.evaluate(()=>document.getElementById('bankRuleDialog').close());assert.equal((await expN()).length,again,'no duplicate 支出 on rerun');
  // rules are visible and deletable; a deleted rule no longer proposes anything
  await page.evaluate(()=>{bizSwitchPage('bank');});await openBankTools('#ddBankManageOpen');
  const ruleRows=await page.evaluate(()=>[...document.querySelectorAll('#bankRules tbody tr')].map(r=>r.innerText.replace(/\s+/g,' ')));assert.ok(ruleRows.some(t=>/摘要→顧客名/.test(t))&&ruleRows.some(t=>/出金の摘要→科目/.test(t)&&/法定福利費/.test(t)),'rules are listed: '+ruleRows.join(' | '));
  await page.screenshot({path:process.env.SHOT_DIR?process.env.SHOT_DIR+'/after-rules-list-1440.png':'/tmp/rule-list.png',fullPage:false});
  await page.evaluate(()=>[...document.querySelectorAll('#bankRules tbody tr')].find(r=>/下請/.test(r.innerText)).querySelectorAll('button')[1].click());await h.drain(page);
  await until(async()=>(await h.records(page,'settings')).find(r=>r.type==='expenseCategoryRule'&&r.key===A_key('下請')&&r.deletedAt),'rule deleted');
  await page.waitForFunction(()=>document.getElementById('bankRuleWork').hidden);
  await page.evaluate(()=>[...document.querySelectorAll('#bankRules tbody tr')].find(r=>/摘要→顧客名/.test(r.innerText)).querySelectorAll('button')[1].click());await h.drain(page);
  await until(async()=>(await h.records(page,'settings')).find(r=>r.type==='bankPartyAlias'&&r.deletedAt),'alias deleted');await page.evaluate(()=>document.getElementById('ddPark_bankManage').close());
  // ---------- 4 resource-exhausted: one event, no writes while failing, no duplicate after recovery
  await page.evaluate(()=>{bizSwitchPage('calendar');window.__quota=true;window.__writes=0;});
  await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();await page.locator('#ddLeDate').fill('2026-12-02');await page.locator('#ddLeTitle').fill('quota 予定');
  for(let i=0;i<3;i++){await page.locator('#ddLeSave').click();await page.waitForFunction(()=>document.getElementById('ddLeError').textContent!==''&&!document.getElementById('ddLeSave').disabled);}
  assert.equal(await page.evaluate(()=>window.__writes),0,'nothing is written while the quota is exhausted');
  await page.evaluate(()=>{window.__quota=false;});assert.equal(await page.evaluate(()=>TsukinowaBusinessUI.getSync().recoveryStatus().mode),'quota');await page.evaluate(()=>TsukinowaBusinessUI.getSync().retryBlocked());await h.drain(page);
  assert.equal((await h.records(page,'calendarLinks')).filter(e=>e.title==='quota 予定'&&!e.deletedAt).length,1,'exactly one event after recovery');
  await page.evaluate(()=>document.getElementById('ddLocalEvent')?.open&&document.getElementById('ddLeCancel').click());
  // everything agrees at the end: totals of sales / payments, no blocked command
  const q=await page.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue());assert.equal(q.length,0);
  assert.deepEqual(h.errors,[]);
  console.log('PASS e2e money flow: 日程→売上→一部入金→銀行→照合→入金済 (aging agrees), 小野田→銀行振込→照合, 支出CSV+銀行出金, quota failure without duplicates, 銀行取込 reads');
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
