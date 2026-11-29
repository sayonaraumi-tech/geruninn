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
