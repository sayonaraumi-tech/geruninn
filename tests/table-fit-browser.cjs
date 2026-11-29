// t82u/t84u (local mode, synthetic data): the design list tables (ホーム 最近の売上, 売上一覧, 支出一覧, 銀行明細) fit their panel at
// 1024/1280/1440 with no sideways scrolling; every cell keeps one line except the free-text columns (取引先・工事内容 / 支払先 / 摘要);
// the 操作 buttons stay on one row; 銀行明細 入金 (＋) and 出金 (−) have different colours in every theme. Mobile still has no page
// overflow. Display only: business data is not touched.
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
const r=(id,date,desc,incoming,outgoing,extra={})=>({id,key:id,date,desc,incoming,outgoing,matched:false,...extra});
const exp=(id,date,amount,vendor,category,paymentMethod)=>({id,expenseDate:date,date,amount,vendor,category,paymentMethod});
const data={...F.business,
 bank:[r('k1','2026-11-25','振込 ゴウドウガイシヤワイエムデイ',1594900,0),r('k2','2026-11-24','Visaデビット利用 ＡＭＡＺＯＮ．ＣＯ．ＪＰ 承認番号：566210 TID：466301325931956',0,207949),
  r('k3','2026-11-21','振込 イワサキ キミコ',79500,0,{matched:true,status:'照合済'}),r('k4','2026-11-20','振込手数料',0,100)],
 expenses:[...F.business.expenses,exp('e1','2026-11-28',207949,'ＡＭＡＺＯＮ．ＣＯ．ＪＰ','消耗品費','銀行口座'),exp('e2','2026-11-27',12340,'JR東日本','旅費交通費','現金'),
  exp('e3','2026-11-26',48620,'モノタロウ 工具・資材 まとめ買い 11月分','材料仕入','法人カード決済')],
 sales:[...F.business.sales,{id:'s5',saleDate:'2026-11-20',salesDate:'2026-11-20',invoiceDate:'2026-11-20',customer:'紙園設計インテリアデザイン事務所',amount:200000,workContent:'クロス張替(壁) 2階 事務所全面・天井一部',content:'クロス張替(壁) 2階 事務所全面・天井一部',paymentMethod:'銀行振込'},
  {id:'s6',saleDate:'2026-11-19',salesDate:'2026-11-19',invoiceDate:'2026-11-19',customer:'合同会社YMD',amount:1594900,workContent:'クロス張り替え',content:'クロス張り替え',paymentMethod:'銀行振込'}]};
const tables={dashboard:['#ddRecentSales',[2,3]],sales:['#ddSalesList',[2,3]],expenses:['#ddExpenseList',[2]],bank:['#ddBankList',[2]]};
const measure=(page,[sel,free])=>page.evaluate(([sel,free])=>{
 const wrap=document.querySelector(sel+' .biz-table-wrap'),table=wrap.querySelector('table');
 // lines of text in an element: text-node line boxes whose vertical centres are more than half a line apart
 const lines=el=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),mids=[];let n;while(n=w.nextNode()){if(!n.textContent.trim())continue;const rg=document.createRange();rg.selectNodeContents(n);for(const x of rg.getClientRects())if(x.width>0)mids.push([(x.top+x.bottom)/2,x.height]);}
  mids.sort((a,b)=>a[0]-b[0]);let count=0,last=-1e9;for(const [m,h] of mids){if(m-last>h/2){count++;last=m;}}return count;};
 const multi=[];
 for(const tr of table.querySelectorAll('tbody tr'))[...tr.cells].forEach((td,i)=>{if(free.includes(i+1))return;
  const btns=[...td.querySelectorAll('button')];
  if(btns.length){if(new Set(btns.map(b=>Math.round(b.getBoundingClientRect().top))).size>1||btns.some(b=>lines(b)>1))multi.push(td.innerText.replace(/\s+/g,' ')+' (buttons)');}
  else if(td.innerText.trim()&&lines(td)>1)multi.push(td.innerText.replace(/\s+/g,' '));});
 const head=[...table.querySelectorAll('thead th')].filter(th=>lines(th)>1).map(th=>th.innerText);
 return {wrap:[wrap.clientWidth,wrap.scrollWidth],table:Math.round(table.getBoundingClientRect().right),panel:Math.round(wrap.getBoundingClientRect().right),doc:[document.documentElement.clientWidth,document.documentElement.scrollWidth],multi,head};
},[sel,free]);
(async()=>{const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1024,1280,1440]){
  for(const [pg,spec] of Object.entries(tables)){
   const {page,errors}=await F.open(browser,port,{width,height:820,page:pg,data});
   const before=await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1'));
   const m=await measure(page,spec);
   assert.ok(m.wrap[1]<=m.wrap[0]+1&&m.table<=m.panel+1,`${width} ${pg}: table fits its panel ${JSON.stringify(m)}`);
   assert.ok(m.doc[1]<=m.doc[0],`${width} ${pg}: no page overflow`);
   assert.deepEqual(m.multi,[],`${width} ${pg}: one line per cell (except free text), buttons on one row`);
   assert.deepEqual(m.head,[],`${width} ${pg}: header on one line`);
   if(pg==='bank'){
    const colors=await page.$$eval('#ddBankList tbody td:nth-child(3) span',s=>s.map(x=>[x.textContent.trim()[0],getComputedStyle(x).color]));
    const plus=new Set(colors.filter(c=>c[0]==='＋').map(c=>c[1])),minus=new Set(colors.filter(c=>c[0]==='−').map(c=>c[1]));
    assert.equal(plus.size,1);assert.equal(minus.size,1);assert.notEqual([...plus][0],[...minus][0],'入金 and 出金 have different colours');
    assert.equal(await page.$eval('#ddBankList tbody tr td:nth-child(4)',td=>getComputedStyle(td).color),await page.evaluate(()=>getComputedStyle(document.body).color),'状態 column is not tinted red by the legacy 出金 column rule');
    const monthly=await page.$$eval('#ddBankMonthly .dd-bank-item b',s=>s.map(x=>[x.className,getComputedStyle(x).color]));
    assert.ok(monthly.length&&new Set(monthly.filter(x=>x[0]==='dd-amt-in').map(x=>x[1])).size<=1&&monthly.some(x=>x[0]==='dd-amt-out'));
    if(width===1440)for(const theme of ['gold','green','purple','dark']){await page.locator(`#ddThemes button[data-theme="${theme}"]`).click();
     const c=await page.$$eval('#ddBankList tbody td:nth-child(3) span',s=>[...new Set(s.map(x=>x.className+'|'+getComputedStyle(x).color))]);
     assert.equal(c.length,2,theme+': two colours '+c);assert.notEqual(c[0].split('|')[1],c[1].split('|')[1]);}
   }
   assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_business_v1')),before,'display only');
   assert.deepEqual(errors,[]);await page.close();
  }
 }
 for(const pg of Object.keys(tables)){const {page,errors}=await F.open(browser,port,{width:390,height:820,page:pg,data});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'390 '+pg+': no page overflow');assert.deepEqual(errors,[]);await page.close();}
 console.log('PASS table fit: 4 list tables at 1024/1280/1440 fit, one line per cell except free text, one-row actions; bank ＋/− colours in 5 themes; 390 no overflow');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
