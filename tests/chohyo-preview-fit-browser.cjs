// t88u (local mode, synthetic data): the 帳票 live preview shows the whole page at 1024/1280/1440. With 7 rows (6 taxable + 1 非課税
// 高速代) the 小野田請求 and 請求書 pages are taller than 297mm; the preview frame used to clamp the page to its own height, so 合計・
// お振込先・備考 spilled past the white page and were cut off. Now every part of the page lies inside the page and the frame scrolls to
// its bottom. Preview only: the PDF is rendered from a clone outside the preview (compared against main separately).
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
const ROWS=[['11/2 港区 クロス張替',30,'m',1000],['11/5 品川区 クロス張替',25,'m',1000],['11/9 横浜市 クロス張替',40,'m',1000],['11/12 目黒区 クロス補修',1,'式',38000],['11/16 渋谷区 クロス張替',35,'m',1000],['11/20 世田谷区 クロス張替',52,'m',1000],['11/9高速代',1,'式',3780,false]];
(async()=>{const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1024,1280,1440])for(const type of ['onoda','invoice']){
  const {page,errors}=await F.open(browser,port,{width,height:900,page:'chohyo',data:F.business});
  await page.evaluate(t=>{bizSwitchPage('chohyo');setDocType(t);},type);await page.waitForTimeout(800);
  await page.evaluate(rowsIn=>{customerName.value='dynast合同会社';invoiceDate.value='2026-11-30';salesDate.value='2026-11-30';remarks.value='葛飾区テスト町1-17-13-204室';items=rowsIn.map(([content,qty,unit,price,taxable=true])=>({content,qty,unit,price,taxable}));renderItemEditor();recalc();},ROWS);
  await page.waitForTimeout(300);
  const m=await page.evaluate(()=>{const a=document.getElementById('previewArea'),inv=a.querySelector('.invoice');a.scrollTop=a.scrollHeight;const ir=inv.getBoundingClientRect(),ar=a.getBoundingClientRect();
   const out=[...inv.querySelectorAll('.bottom-classic,.totals-classic,.bank-card-classic,.remarks-card-classic')].filter(e=>e.getBoundingClientRect().bottom>ir.bottom+0.5).map(e=>e.className);
   return {out,rows:inv.querySelectorAll('#invItems tr').length,pageInFrame:ir.bottom<=ar.bottom+0.5,grand:!!inv.querySelector('.totals-row.grand')};});
  assert.equal(m.rows,7,`${width} ${type}: 7 rows`);
  assert.deepEqual(m.out,[],`${width} ${type}: 合計・お振込先・備考 inside the page`);
  assert.ok(m.pageInFrame,`${width} ${type}: the frame scrolls to the page bottom`);
  const shot=process.env.SHOT_T88;if(shot){require('node:fs').mkdirSync(shot,{recursive:true});await page.locator('#previewArea').screenshot({path:`${shot}/after-preview-${type}-${width}.png`});}
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS 帳票 preview: 7-row 小野田請求 and 請求書 show the whole page (合計・お振込先・備考 inside, frame scrolls) at 1024/1280/1440');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
