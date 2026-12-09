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
// ---- ホーム: 入金確認 stays on ホーム, opens 入金登録 prefilled, and the row becomes 入金済 after saving (local fixture data) ----
pages.homePay=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('dashboard'));
 const row=page.locator('#ddRecentSales tbody tr',{hasText:'田中様'});
 const amountText=(await row.locator('td').nth(3).innerText()).replace(/[^\d]/g,'');
 await row.locator('[data-dd-sale-pay]').click();
 assert.equal(await page.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard','入金確認 does not leave ホーム');
 assert(await page.locator('#ddPark_payment').isVisible(),'入金登録 dialog is open');
 assert.match(await page.locator('#ddPark_payment #paymentSale option:checked').innerText(),/田中様/,'対象売上 = this sale');
 assert.equal((await page.locator('#ddPark_payment #paymentAmount').inputValue()).replace(/[^\d]/g,''),amountText,'金額 = 未入金額');
 assert.match(await page.locator('#ddPark_payment #paymentDate').inputValue(),/^\d{4}-\d{2}-\d{2}$/,'入金日 is filled');
 assert.match(await page.locator('#ddPaySummary').innerText(),/田中様.*未入金/);
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+'/home-payment-dialog.png'});
 await page.locator('#ddPark_payment #paymentSubmit').click();
 await page.waitForFunction(()=>!document.querySelector('#ddPark_payment').open);
 assert.equal(await page.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard');
 assert.match(await page.locator('#ddRecentSales tbody tr',{hasText:'田中様'}).innerText(),/入金済/,'row 状態 becomes 入金済');
 assert.deepEqual(await page.locator('#ddRecentSales tbody tr',{hasText:'田中様'}).locator('td:last-child button').allInnerTexts(),['編集'],'入金確認 disappears once paid');
 if(process.env.SHOT)await page.screenshot({path:process.env.SHOT+'/home-after-payment.png'});
 // 編集 opens 売上の詳細 in place too
 await page.locator('#ddRecentSales tbody tr',{hasText:'山田様'}).locator('[data-dd-sale-edit]').click();
 assert(await page.locator('#ddPark_saleDetail').isVisible());assert.equal(await page.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard');
 await closeDialogs(page);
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
 const month=await page.locator('#ddBankMonthly .dd-bank-month>b').allInnerTexts();assert(month.every(t=>/\d{4}年\d{1,2}月/.test(t)),'月別 headings use 年/月: '+month.join(' / '));
 await page.locator('#ddBankList [data-dd-bank-work]').click();assert(await page.locator('#ddPark_bankWork #bankRows').isVisible(),'照合・補録 opens the working table');await closeDialogs(page);

 await page.locator('#ddBankMonthly [data-dd-bank]').click();assert(await page.locator('#ddPark_bankWork').isVisible(),'確認 opens the working table');await closeDialogs(page);
 await page.locator('#ddBankManageOpen').click();for(const sel of ['#supplierChoice','#bankRuleKey'])assert.equal(await page.locator('#ddPark_bankManage '+sel).count(),1,sel);await closeDialogs(page);
 assert.equal(await business(page),before,'銀行照合 reads only');
};
// ---- 設定 ----
pages.settings=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('settings'));
 assert.deepEqual(await visible(page,'#pageSettings h1'),['設定']);
 assert.deepEqual(await visible(page,'#pageSettings .biz-title .biz-muted'),['各種 CSV 取込とクラウド接続']);
 assert.deepEqual(await headerButtons(page),[],'設定 has no header buttons (design)');
 assert.deepEqual(await visible(page,'#ddCompanyInfo>section>h3, #ddGooglePanel>section>h3'),['会社情報','取込機能'],'Google Calendar 連携 panel removed');
 assert.deepEqual(await page.locator('#ddCompanyInfo section:first-child label:visible').allInnerTexts(),['会社名','会計年度']);
 assert.equal(await page.locator('#ddCompanyInfo input').count(),7,'all 7 read-only company fields stay (5 inside the details)');
 assert(await page.locator('#ddCompanyInfo input').evaluateAll(xs=>xs.every(x=>x.readOnly)));
 assert.deepEqual(await visible(page,'#ddCompanyInfo [data-dd-import], #ddCompanyInfo [data-dd-cloud], #ddCompanyInfo [data-dd-settings-more]'),['銀行CSVを選択','支出CSVを選択','クラウドアカウントを開く','詳細設定']);
 for(const sel of ['#googleCalendarSetting','#googleCalendarEnabled','#googleCalendarSelect','#icsFile','#pageSettings>details','#ddGooglePanel'])assert.equal(await page.locator(sel).count(),0,sel+' removed');
 await page.locator('#ddCompanyInfo [data-dd-settings-more]').click();
 for(const sel of ['h2:has-text("現在の保存方式")','button:has-text("クラウドアカウントを開く")'])assert.equal(await page.locator('#ddPark_settingsMore '+sel).first().count(),1,sel+' reachable in 詳細設定');
 for(const sel of ['#googleCalendarEnabled','#googleCalendarSelect','#googleCalendarStatus','#icsFile'])assert.equal(await page.locator('#ddPark_settingsMore '+sel).count(),0,sel+' removed from 詳細設定');
 await closeDialogs(page);
 await page.locator('[data-dd-import="bank"]').click();assert(await page.locator('#ddPark_bankCsv #bankFile').count()===1,'bank CSV button opens the CSV取込 dialog');assert.equal(await page.locator('.app-page.active').getAttribute('id'),'pageBank');await closeDialogs(page);
 await page.evaluate(()=>bizSwitchPage('settings'));await page.locator('[data-dd-import="expense"]').click();assert(await page.locator('#ddPark_expenseCsv #expenseFile').count()===1);await closeDialogs(page);
};
// ---- 見積履歴 ----
pages.history=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('estimates'));
 assert.deepEqual(await headerButtons(page),['＋ 見積書作成']);
 assert.deepEqual(await visible(page,'#pageEstimates .biz-title .biz-muted'),[],'design has no subtitle');
 assert.deepEqual((await visible(page,'#ddEstimateFilters label')).map(x=>x.split('\n')[0]),['会計年度','発行月','状態','請求書発行済みの履歴も表示','検索']);
 assert.deepEqual(await visible(page,'#ddEstimateFilters button'),['クリア']);
 assert.deepEqual((await visible(page,'#estimateGroups>section>h3')).map(x=>x.replace(/\s+/g,' ')),['2026年11月 2件']);
 assert.deepEqual((await cols(page,'#estimateGroups')).map(x=>x.replace(/\s*[▲▼]/,'')),['見積日','顧客','項目分類 / 内容摘要','金額','状態','日程','操作']);
 assert.equal(await page.locator('#estimateGroups tbody tr').count(),2);
 assert.deepEqual(await page.locator('#estimateGroups tbody tr:first-child td:last-child button').allInnerTexts(),['開く','受注','請求書へ']);
 await page.locator('#ddEstimateFilters [data-ddf="state"]').selectOption('受注');assert.equal(await page.locator('#estimateGroups tbody tr').count(),1);
 await page.locator('#ddEstimateFilters [data-ddf-reset]').click();assert.equal(await page.locator('#estimateGroups tbody tr').count(),2);
};
// ---- 保存帳票 ----
pages.saved=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('savedDocs'));
 assert.deepEqual(await headerButtons(page),['＋ 帳票作成']);
 assert.deepEqual(await visible(page,'#pageSavedDocs .biz-title .biz-muted'),[]);
 assert.deepEqual((await visible(page,'#ddSavedFilters label')).map(x=>x.split('\n')[0]),['会計年度','発行月','書類','状態','検索']);
 assert.deepEqual(await visible(page,'#allSavedDocsList>section>h3'),['2026年11月　4件']);
 assert.deepEqual(await cols(page,'#allSavedDocsList'),['発行日','書類','取引先','番号','状態','操作']);
 assert.equal(await page.locator('#allSavedDocsList tbody tr').count(),4);
 await page.locator('#allSavedDocsList tbody tr:first-child summary').click();
 assert.match(await page.locator('#allSavedDocsList tbody tr:first-child .action-info').innerText(),/金額 [\d,]+ 円/,'amount moved into the 操作 menu');
 assert((await page.locator('#allSavedDocsList tbody tr:first-child .action-options button').allInnerTexts()).includes('開く'));
 {const badges=await page.$$eval('#allSavedDocsList tbody tr [data-doc-type]',els=>els.map(e=>[e.dataset.docType,e.textContent.trim(),getComputedStyle(e).backgroundColor]));
  assert.equal(badges.length,4,'every 保存帳票 row has a 種別 badge');
  assert.deepEqual([...new Set(badges.map(b=>b[0]))].sort(),['estimate','invoice','receipt'],'invoice, receipt and estimate are told apart');
  const colour=Object.fromEntries(badges.map(b=>[b[0],b[2]]));assert.equal(new Set(Object.values(colour)).size,3,'one distinct colour per type: '+JSON.stringify(colour));}
 await page.locator('#ddSavedFilters [data-ddf="kind"]').selectOption('receipt');assert.equal(await page.locator('#allSavedDocsList tbody tr').count(),1);
};
// ---- 帳票 ----
pages.docs=async(page)=>{
 await page.evaluate(()=>bizSwitchPage('chohyo'));
 assert.deepEqual(await visible(page,'#ddChohyoHead h1, #ddChohyoHead button'),['帳票','保存帳票へ']);
 assert.deepEqual(await visible(page,'#pageChohyo .tabs .tab'),['請求書','見積書','領収書','小野田請求']);
 assert.deepEqual(await visible(page,'#pageChohyo>button'),[],'no loose buttons above the form');
 assert.deepEqual(await visible(page,'#ddDocActions button'),['正式保存','下書きを破棄'],'正式保存 / 下書きを破棄 sit under the PDF button');
 assert(await page.evaluate(()=>{const a=document.querySelector('.btn-print').getBoundingClientRect(),b=document.querySelector('#ddDocActions').getBoundingClientRect();return b.top>=a.bottom;}));
 assert.equal(await page.locator('#ddInvoiceRegNo').inputValue(),'T7040003023888');assert.equal(await page.locator('#ddInvoiceRegNo').evaluate(e=>e.readOnly),true);
 await page.locator('#ddDiscountCheck').check();assert.equal(await page.locator('#discountAmount').isVisible(),true,'checkbox opens the existing 値引き row');
 await page.locator('#ddDiscountCheck').uncheck();assert.equal(await page.locator('#discountAmount').isVisible(),false);
 await page.locator('#pageChohyo .tab',{hasText:'見積書'}).click();assert.equal(await page.locator('#ddInvoiceReg').isVisible(),false,'no registration number on an 見積書');
 // the existing formal-save and discard handlers still run from their new place
 await page.locator('#pageChohyo .tab',{hasText:'請求書'}).click();await page.locator('#customerName').fill('構造テスト');
 await page.locator('#ddDocActions button',{hasText:'下書きを破棄'}).click();assert.equal(await page.locator('#customerName').inputValue(),'','下書きを破棄 clears the draft');
 assert.equal(await page.locator('#previewArea .invoice').evaluate(e=>e.offsetWidth),Math.round(210*96/25.4),'invoice layout width stays 210mm (PDF template untouched)');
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
