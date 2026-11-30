// t88u (local mode, synthetic data): ホーム 未収金 reminder. Lists every 未入金 / 一部入金 sale from the existing 売上台帳 (same
// outstanding as 売上・入金), oldest bill first, with the total open amount and days since billing; overdue (past 支払期限, or more than
// 30 days without one) is highlighted. 入金確認 opens the in-place 入金登録 prefilled; すべて表示 opens 売上・入金 filtered to 未入金.
// Desktop 1440/1024 and phone 390. Display only: business data is not touched.
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
const sale=(id,date,customer,amount,extra={})=>({id,saleDate:date,salesDate:date,invoiceDate:date,customer,amount,workContent:extra.work||'クロス張替え',content:extra.work||'クロス張替え',paymentMethod:'銀行振込',...extra});
const data={...F.business,
 sales:[...F.business.sales,sale('s7','2026-09-15','ヤマト工務店',220000,{work:'内装一式'}),sale('s8','2026-10-20','鈴木様',110000,{work:'クロス張替え'}),sale('s9','2026-10-01','期限内商店',33000,{work:'補修',dueDate:'2026-12-31'})],
 payments:[...F.business.payments,{id:'p3',saleId:'s8',amount:50000,paymentDate:'2026-10-30',date:'2026-10-30',method:'銀行振込',confirmation:'bank-confirmed'}]};
const ORDER=['s7','s9','s8','s4','s3'];
(async()=>{const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1440,1024,390]){
  const {page,errors}=await F.open(browser,port,{width,height:900,page:'dashboard',data});await page.waitForTimeout(300);
  const before=await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1'));
  const card=page.locator('#ddHomeUnpaid');assert.ok(await card.isVisible(),width+': the 未収金 card is on ホーム');
  const v=await page.evaluate(()=>({ids:[...document.querySelectorAll('#ddHomeUnpaid [data-dd-unpaid]')].map(e=>e.dataset.ddUnpaid),late:[...document.querySelectorAll('#ddHomeUnpaid .home-unpaid-overdue')].map(e=>e.dataset.ddUnpaid),
   count:document.querySelector('[data-dd-unpaid-count]').textContent,total:document.querySelector('[data-dd-unpaid-total]').textContent,text:document.getElementById('ddHomeUnpaid').innerText,overflow:document.documentElement.scrollWidth>innerWidth+1}));
  assert.deepEqual(v.ids,ORDER,width+': 未入金・一部入金 only (paid 山田様/佐藤様 excluded), oldest bill first');
  assert.deepEqual(v.late.sort(),['s7','s8'],width+': overdue = more than 30 days without a 支払期限 (s9 has one and is not past it)');
  assert.equal(v.count,'5');assert.equal(v.total,'522,000 円',width+': total open amount (鈴木様 一部入金 counts 60,000)');
  assert.match(v.text,/2026-09-15/);assert.match(v.text,/74日/);assert.match(v.text,/60,000 円/);assert.match(v.text,/内装一式/);
  assert.equal(v.overflow,false,width+': no page overflow');
  if(width>800){const fit=await page.evaluate(()=>{const w=document.querySelector('#ddHomeUnpaid .biz-table-wrap');return w.scrollWidth<=w.clientWidth+1;});assert.ok(fit,width+': table fits its panel');}
  const shot=process.env.SHOT_T88;if(shot){require('node:fs').mkdirSync(shot,{recursive:true});await card.screenshot({path:`${shot}/after-home-unpaid-${width}.png`});}
  // 入金確認 → in-place 入金登録, prefilled with that sale
  await page.locator('#ddHomeUnpaid [data-dd-unpaid="s7"] [data-dd-sale-pay]').click();
  await page.waitForFunction(()=>document.getElementById('ddPark_payment')?.open);
  assert.equal(await page.evaluate(()=>document.querySelector('.app-page.active').id),'pageDashboard',width+': 入金確認 stays on ホーム');
  assert.equal(await page.locator('#paymentSale').inputValue(),'s7');assert.equal(Number(await page.locator('#paymentAmount').inputValue()),220000);
  if(shot)await page.screenshot({path:`${shot}/after-home-unpaid-pay-${width}.png`});
  await page.evaluate(()=>document.getElementById('ddPark_payment').close());
  // すべて表示 → 売上・入金 filtered to 未入金, period widened to the oldest open bill
  await page.locator('#ddHomeUnpaid [data-dd-unpaid-all]').click();
  assert.equal(await page.evaluate(()=>document.querySelector('.app-page.active').id),'pageSales');
  const listed=await page.evaluate(()=>[...document.querySelectorAll('#salesRows tr[data-sale-id]')].map(r=>r.dataset.saleId));
  for(const id of ORDER)assert.ok(listed.includes(id),width+': '+id+' listed in 売上・入金');
  if(width>800){assert.equal(await page.locator('#ddSaleFilter').inputValue(),'open');const rows=await page.evaluate(()=>[...document.querySelectorAll('#ddSalesList tbody tr')].map(r=>r.textContent));assert.equal(rows.length,5);assert.ok(rows.every(t=>!/山田様|佐藤様/.test(t)),'only 未入金');}
  assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1')),before,'display only');
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS ホーム 未収金: 未入金・一部入金 oldest first with total and days, overdue highlighted, 入金確認 in place, すべて表示 → 売上・入金 未入金 (1440/1024/390)');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
