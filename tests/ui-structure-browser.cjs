// Structural checks against the design anatomy (desktop >=801px): header buttons, KPI row, panel titles, table columns, row actions,
// dialogs hosting the sections the design keeps off the page, and that every existing feature stays reachable.
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
const txt=(page,sel)=>page.locator(sel).allInnerTexts();
const visible=(page,sel)=>page.locator(sel).evaluateAll(xs=>xs.filter(x=>x.getClientRects().length).map(x=>x.innerText.trim()));
const headerButtons=page=>page.locator('.app-page.active>.biz-title>.biz-actions button:visible').allInnerTexts();
const cols=(page,sel)=>page.locator(sel+' thead th').allInnerTexts();
const business=async page=>page.evaluate(()=>JSON.stringify(Object.keys(localStorage).filter(k=>k!=='tsukinowa_ui_theme'&&!/_v1_(lastTab|scrollY)$/.test(k)).sort().map(k=>[k,localStorage.getItem(k)])));
const closeDialogs=async page=>{await page.locator('dialog[open] [data-park-close]').first().click();};
const pages={};
// ---- ホーム ----
pages.home=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('dashboard'));
 assert.deepEqual(await headerButtons(page),['＋ 予定登録','売上登録','支出登録','＋ 帳票作成'],'ホーム header buttons (4, design order)');
 assert.deepEqual(await visible(page,'#pageDashboard>.biz-grid:not(.home-secondary) .biz-card h3'),['売上合計','入金済','未入金','支出合計']);
 assert.deepEqual(await visible(page,'#ddHomeAnalytics>section>h3, #ddRecentSales>section>h3'),['売上・支出推移比較','月次収支比較','最近の売上']);
 assert.deepEqual(await cols(page,'#ddRecentSales'),['日付','取引先','工事内容','金額','支払方法','状態','操作']);
 assert.deepEqual(await page.locator('#ddRecentSales tbody tr').evaluateAll(rs=>rs.map(r=>[...r.querySelectorAll('td:last-child button')].map(b=>b.innerText).join('+'))),['編集','編集','編集+入金確認','編集+入金確認'],'unpaid rows get 入金確認');
 for(const sel of ['#pageDashboard .home-period','#pageDashboard .home-secondary','#homeLedger','#homeBreakdown','#attentionList'])assert.equal(await page.locator(sel).isVisible(),false,sel+' is off the page (opens from the detail button)');
 const before=await business(page);
 await page.locator('#ddHomeDetail').click();assert(await page.locator('#ddPark_home').isVisible());
 for(const sel of ['#homePeriodMode','#kpiDifference','#kpiAttention','#homeLedger','#homeBreakdown','#attentionList'])assert(await page.locator('#ddPark_home '+sel).count()===1,sel+' is reachable in the dialog');
 await page.locator('#ddPark_home #homePeriodMode').selectOption('year');assert.match(await page.locator('#dashPeriod').innerText(),/2026-10-01/,'period change in the dialog re-renders the page');
 await page.locator('#ddPark_home #homePeriodMode').selectOption('month');
 await page.locator('#ddPark_home [data-park-close]').click();assert.equal(await page.locator('#homeLedger').isVisible(),false);assert.equal(await page.locator('#pageDashboard>#homeLedger, #pageDashboard #homeLedger').count(),1,'nodes are put back on close');
 assert.equal(await business(page),before,'home leaves business data untouched');
};
// ---- 売上・入金 ----
pages.sales=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('sales'));
 assert.deepEqual(await headerButtons(page),['＋ 売上登録'],'売上・入金 header = one primary button');
 assert.deepEqual(await visible(page,'#ddSalesMetrics .biz-card h3'),['売上','入金済','未入金']);
 assert.deepEqual(await txt(page,'#ddSaleFilter option'),['すべて','入金済','未入金']);
 assert.deepEqual(await visible(page,'#ddSalesList>section>h3'),['売上一覧']);
 assert.deepEqual(await cols(page,'#ddSalesList'),['日付','取引先','工事内容','金額','支払方法','状態','操作']);
 assert.equal(await page.locator('#ddSalesList tbody tr').count(),4);
 await page.locator('#ddSaleFilter').selectOption('open');assert.equal(await page.locator('#ddSalesList tbody tr').count(),2);
 await page.locator('#ddSaleFilter').selectOption('paid');assert.equal(await page.locator('#ddSalesList tbody tr').count(),2);
 await page.locator('#ddSaleFilter').selectOption('all');
 for(const sel of ['#pageSales .sales-register','#paymentRegistrationForm','#salesRegisterTable'])assert.equal(await page.locator(sel).isVisible(),false,sel+' is off the page');
 const before=await business(page);
 // 台帳 dialog: period filters, the 12-column register and CSV出力 are unchanged
 await page.locator('#ddSalesRegisterOpen').click();
 assert.deepEqual(await page.locator('#ddPark_salesRegister #salesRegisterTable table').first().locator('thead th').allInnerTexts(),['売上日','顧客','内容','請求書発行日','領収書発行日','請求額','入金済','未収','最終入金日','経過日数','状態','必要操作']);
 assert(await page.locator('#ddPark_salesRegister button',{hasText:'CSV出力'}).isVisible());assert(await page.locator('#ddPark_salesRegister #salesPeriodMode').isVisible());
 await page.locator('#ddPark_salesRegister [data-park-close]').click();
 // 入金確認 opens 入金登録 with the sale selected
 await page.locator('#ddSalesList tbody tr',{hasText:'田中様'}).locator('[data-dd-sale-pay]').click();
 assert(await page.locator('#ddPark_payment').isVisible());assert.match(await page.locator('#ddPark_payment #paymentSale option:checked').innerText(),/田中様/);
 assert.equal(await page.locator('#ddPark_payment #paymentSubmit').isVisible(),true);
 await closeDialogs(page);
 // 編集 opens the existing 売上の詳細
 await page.locator('#ddSalesList tbody tr',{hasText:'山田様'}).locator('[data-dd-sale-edit]').click();
 assert(await page.locator('#ddPark_saleDetail').isVisible());assert.match(await page.locator('#ddPark_saleDetail #salesDetails').innerText(),/山田様/);
 await closeDialogs(page);
 assert.equal(await business(page),before,'売上・入金 reads only');
};
// ---- 支出・現金 ----
pages.expense=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('expenses'));
 assert.deepEqual(await headerButtons(page),['＋ 支出登録','CSVインポート']);
 assert.deepEqual(await visible(page,'#pageExpenses .biz-title .biz-muted'),['単票入力・同じ内容で再登録・CSV明細確認']);
 assert.deepEqual(await visible(page,'#ddExpenseMetrics .biz-card h3'),['現金支出','法人カード','代表者立替']);
 assert.deepEqual(await visible(page,'#ddExpenseList>section>h3'),['支出一覧']);
 assert.deepEqual(await cols(page,'#ddExpenseList'),['日付','支払先','科目','支払方法','金額','状態','操作']);
 assert.deepEqual(await page.locator('#ddExpenseList tbody tr:first-child td:last-child button').allInnerTexts(),['編集','同じ支出','取消']);
 assert.equal(await page.locator('#ddExpenseList tbody tr').count(),3);
 for(const sel of ['#expDate','#expenseFile','#expenseRows','#cashRows','#expenseCategoryRules','#cashAdjustAmount'])assert.equal(await page.locator(sel).isVisible(),false,sel+' is off the page');
 const before=await business(page);
 await page.locator('.app-page.active>.biz-title button',{hasText:'＋ 支出登録'}).click();
 assert(await page.locator('#ddPark_expenseForm #expDate').isVisible(),'＋ 支出登録 opens the existing form');
 for(const id of ['expCategory','expMethod','expVendor','expAmount','expMemo','expBankAccount','expAttachment','expenseLearnCategory'])assert.equal(await page.locator('#ddPark_expenseForm #'+id).count(),1,id);
 assert(await page.locator('#ddPark_expenseForm button',{hasText:'支出登録'}).isVisible());
 await closeDialogs(page);
 // 同じ支出: prefilled as a NEW expense (date = today)
 await page.locator('#ddExpenseList tbody tr',{hasText:'材料商店'}).locator('[data-dd-exp="same"]').click();
 assert.equal(await page.locator('#ddPark_expenseForm #expVendor').inputValue(),'材料商店');assert.equal(await page.locator('#ddPark_expenseForm #expAmount').inputValue(),'24200');assert.equal(await page.locator('#ddPark_expenseForm #expDate').inputValue(),'2026-11-28');
 await closeDialogs(page);
 await page.locator('.app-page.active>.biz-title button',{hasText:'CSVインポート'}).click();
 assert(await page.locator('#ddPark_expenseCsv #expenseFile').isVisible());assert(await page.locator('#ddPark_expenseCsv button',{hasText:'取込前確認'}).isVisible());
 await closeDialogs(page);
 await page.locator('#ddExpenseLedgerOpen').click();
 for(const sel of ['#expenseRows','#expenseCsvExport','#cashRows','#cashAdjustAmount','#expenseMonth'])assert.equal(await page.locator('#ddPark_expenseLedger '+sel).count(),1,sel+' in 台帳 dialog');
 await closeDialogs(page);
 assert.equal(await business(page),before,'支出・現金 reads only');
};
// ---- 銀行照合 ----
pages.bank=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('bank'));
 assert.deepEqual(await headerButtons(page),['銀行CSVインポート']);
 assert.deepEqual(await visible(page,'#pageBank .biz-title .biz-muted'),['銀行明細の照合は確認後に確定します。未照合は月別で確認できます']);
 assert.deepEqual(await visible(page,'#ddBankMetrics .biz-card h3'),['銀行明細','照合済・除外','未照合']);
 assert.deepEqual(await visible(page,'#ddBankList>section>h3, #ddBankMonthly>section>h3'),['銀行明細','月別未照合明細']);
 assert.deepEqual(await txt(page,'#ddBankFilter option'),['すべて','未照合','照合済']);
 assert.deepEqual(await cols(page,'#ddBankList'),['日付','摘要','出入金','状態','操作']);
 assert.equal(await page.locator('#ddBankList tbody tr').count(),2);
 await page.locator('#ddBankFilter').selectOption('open');assert.equal(await page.locator('#ddBankList tbody tr').count(),1);assert.equal(await page.locator('#ddBankList tbody tr button').innerText(),'照合・補録');
 await page.locator('#ddBankFilter').selectOption('done');assert.equal(await page.locator('#ddBankList tbody tr').count(),1);await page.locator('#ddBankFilter').selectOption('all');
 for(const sel of ['#pageBank .bank-import','#pageBank .bank-transactions','#bankRows','#supplierChoice','#bankRuleKey'])assert.equal(await page.locator(sel).isVisible(),false,sel+' is off the page');
 const before=await business(page);
 await page.locator('.app-page.active>.biz-title button',{hasText:'銀行CSVインポート'}).click();
 for(const sel of ['#bankFile','#bankAccountName'])assert.equal(await page.locator('#ddPark_bankCsv '+sel).count(),1,sel);assert(await page.locator('#ddPark_bankCsv button',{hasText:'読込'}).isVisible());
 await closeDialogs(page);
 await page.locator('#ddBankList [data-dd-bank-work]').click();assert(await page.locator('#ddPark_bankWork #bankRows').isVisible(),'照合・補録 opens the working table');await closeDialogs(page);
 await page.locator('#ddBankMonthly [data-dd-bank]').click();assert(await page.locator('#ddPark_bankWork').isVisible(),'確認 opens the working table');await closeDialogs(page);
 await page.locator('#ddBankManageOpen').click();for(const sel of ['#supplierChoice','#bankRuleKey'])assert.equal(await page.locator('#ddPark_bankManage '+sel).count(),1,sel);await closeDialogs(page);
 assert.equal(await business(page),before,'銀行照合 reads only');
};
// ---- 設定 ----
pages.settings=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('settings'));
 assert.deepEqual(await visible(page,'#pageSettings h1'),['設定']);
 assert.deepEqual(await visible(page,'#pageSettings .biz-title .biz-muted'),['Google カレンダー連携と各種 CSV 取込']);
 assert.deepEqual(await headerButtons(page),[],'設定 has no header buttons (design)');
 assert.deepEqual(await visible(page,'#ddCompanyInfo>section>h3, #ddGooglePanel>section>h3'),['会社情報','取込機能','Google Calendar 連携']);
 assert.deepEqual(await page.locator('#ddCompanyInfo section:first-child label:visible').allInnerTexts(),['会社名','会計年度']);
 assert.equal(await page.locator('#ddCompanyInfo input').count(),7,'all 7 read-only company fields stay (5 inside the details)');
 assert(await page.locator('#ddCompanyInfo input').evaluateAll(xs=>xs.every(x=>x.readOnly)));
 assert.deepEqual(await visible(page,'#ddCompanyInfo [data-dd-import], #ddCompanyInfo [data-dd-cloud]'),['銀行CSVを選択','支出CSVを選択','クラウドアカウントを開く']);
 assert.deepEqual(await visible(page,'#ddGooglePanel button'),['Google アカウント連携','詳細設定']);
 for(const sel of ['#googleCalendarSetting','#googleCalendarEnabled','#googleCalendarSelect','#icsFile','#pageSettings>details'])assert.equal(await page.locator(sel).first().isVisible(),false,sel+' is off the page');
 await page.locator('#ddSettingsMore').click();
 for(const sel of ['#googleCalendarEnabled','#googleCalendarSelect','#googleCalendarStatus','#icsFile','button:has-text("クラウドアカウントを開く")','button:has-text("Googleに接続")'])assert.equal(await page.locator('#ddPark_settingsMore '+sel).first().count(),1,sel+' reachable in 詳細設定');
 await closeDialogs(page);
 await page.locator('[data-dd-import="bank"]').click();assert(await page.locator('#ddPark_bankCsv #bankFile').count()===1,'bank CSV button opens the CSV取込 dialog');assert.equal(await page.locator('.app-page.active').getAttribute('id'),'pageBank');await closeDialogs(page);
 await page.evaluate(()=>bizSwitchPage('settings'));await page.locator('[data-dd-import="expense"]').click();assert(await page.locator('#ddPark_expenseCsv #expenseFile').count()===1);await closeDialogs(page);
};
(async()=>{
 const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await F.chromium.launch({headless:true});
 try{
  for(const name of (process.argv[2]?process.argv[2].split(','):Object.keys(pages))){
   const {page,errors}=await F.open(browser,server.address().port,{width:1440});
   await pages[name](page);assert.deepEqual(errors,[],name+' page errors');
   console.log('PASS 1440px structure: '+name);await page.close();
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
