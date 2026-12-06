// t93 D: one definition of receivable aging (A.aging) shown the same on ホーム 未収金, 最近の売上, 売上一覧, 売上台帳 (phone) and 売上の詳細,
// including a 日程売上 without 請求書 (billed on its 売上日) and a sale past its 支払期限. Display only: stored data is untouched.
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
const sale=(id,date,customer,amount,extra={})=>({id,saleDate:date,salesDate:date,customer,amount,workContent:extra.work||'クロス張替え',content:extra.work||'クロス張替え',paymentMethod:'銀行振込',...extra});
const data={...F.business,
 sales:[...F.business.sales,
  sale('cal1','2026-11-26','黄様',63052,{work:'クロス張替',sourceType:'calendar',calendarEventId:'cal_local_x'}), // 日程売上: no invoiceDate
  sale('late1','2026-11-02','期限切れ商店',88000,{work:'補修',invoiceDate:'2026-11-02',dueDate:'2026-11-10'})]};
const EXPECT={cal1:/経過2日$/,late1:/経過26日（期限超過18日）$/};
(async()=>{const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1440,1024,390]){
  const {page,errors}=await F.open(browser,port,{width,height:900,page:'dashboard',data});await page.waitForTimeout(300);
  const before=await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1'));
  const seen={};
  // ホーム 未収金 (desktop panel and phone card)
  const home=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#ddHomeUnpaid [data-dd-unpaid]')].map(e=>[e.dataset.ddUnpaid,e.innerText.replace(/\s+/g,' ')])));
  for(const [id,re] of Object.entries(EXPECT)){const m=(home[id]||'').match(/経過\d+日(?:（[^）]*）)?/);assert.ok(m&&re.test(m[0]),width+' home '+id+': '+home[id]);seen[id]=[m[0]];}
  assert.equal(await page.evaluate(()=>document.querySelector('#ddHomeUnpaid [data-dd-unpaid="late1"]').classList.contains('home-unpaid-overdue')),true);
  assert.equal(await page.evaluate(()=>document.querySelector('#ddHomeUnpaid [data-dd-unpaid="cal1"]').classList.contains('home-unpaid-overdue')),false,'2 days is not overdue');
  // 最近の売上 (desktop only)
  if(width>800){const recent=await page.evaluate(()=>[...document.querySelectorAll('#ddRecentSales tbody tr')].map(r=>[r.innerText,r.querySelector('[data-dd-aging]')?.textContent||'',r.querySelector('[data-dd-aging]')?.classList.contains('over')]));
   const r=recent.find(x=>/黄様/.test(x[0]));if(r){assert.match(r[1],EXPECT.cal1);seen.cal1.push(r[1]);}}
  await page.evaluate(()=>bizSwitchPage('sales'));await page.waitForTimeout(300);
  if(width>800){const list=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#ddSalesList tbody tr')].map(r=>[r.innerText.match(/黄様|期限切れ商店/)?.[0]||'',[r.querySelector('[data-dd-aging]')?.textContent||'',r.querySelector('[data-dd-aging]')?.classList.contains('over')]])));
   assert.match(list['黄様'][0],EXPECT.cal1);assert.match(list['期限切れ商店'][0],EXPECT.late1);assert.equal(list['期限切れ商店'][1],true,'overdue chip is red');assert.equal(list['黄様'][1],false);seen.cal1.push(list['黄様'][0]);seen.late1.push(list['期限切れ商店'][0]);}
  // 売上台帳 (the phone list): chip in the 状態 cell
  const reg=await page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#salesRows tr[data-sale-id]')].map(r=>[r.dataset.saleId,r.querySelector('[data-aging]')?.textContent.trim()||''])));
  assert.match(reg.cal1,EXPECT.cal1);assert.match(reg.late1,EXPECT.late1);seen.cal1.push(reg.cal1);seen.late1.push(reg.late1);
  // 売上の詳細: 請求日 / 経過日数 / 支払期限 / 未入金 and no sideways scroll
  for(const id of ['cal1','late1']){
   if(width>800){await page.locator('#ddSalesList [data-dd-sale-edit="'+id+'"]').click();await page.waitForFunction(()=>document.getElementById('ddPark_saleDetail')?.open);}
   else await page.evaluate(i=>document.querySelector('#salesRows tr[data-sale-id="'+i+'"] [data-sale-detail]').click(),id);
   const d=await page.evaluate(()=>{const e=document.getElementById('salesDetails'),t=Object.fromEntries([...e.querySelectorAll('.sale-aging div')].map(x=>[x.querySelector('dt').textContent,x.querySelector('dd').textContent]));const dlg=e.closest('dialog');return {t,fit:e.scrollWidth<=e.clientWidth+1&&(!dlg||dlg.scrollWidth<=dlg.clientWidth+1),hidden:e.hidden};});
   assert.equal(d.hidden,false);assert.equal(d.fit,true,width+' '+id+': 売上の詳細 has no sideways scroll');
   if(id==='cal1'&&process.env.SHOT_T93){require('node:fs').mkdirSync(process.env.SHOT_T93,{recursive:true});await page.screenshot({path:`${process.env.SHOT_T93}/after-sale-detail-${width}.png`});}
   if(id==='cal1'){assert.equal(d.t['請求日'],'2026-11-26');assert.equal(d.t['経過日数'],'2日');assert.equal(d.t['支払期限'],'未設定');assert.equal(d.t['未入金'],'63,052');}
   else{assert.equal(d.t['経過日数'],'26日');assert.equal(d.t['支払期限'],'2026-11-10（18日超過）');}
   if(width>800)await page.evaluate(()=>document.getElementById('ddPark_saleDetail')?.close());
  }
  for(const [id,vals] of Object.entries(seen))assert.equal(new Set(vals).size,1,width+' '+id+': every screen shows the same aging: '+JSON.stringify(vals));
  if(width>800)await page.evaluate(()=>document.getElementById('ddPark_saleDetail')?.close());
  assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1')),before,width+': display only, nothing stored');
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS receivable aging: one definition on ホーム 未収金 / 最近の売上 / 売上一覧 / 売上台帳 / 売上の詳細 (1440/1024/390)');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
