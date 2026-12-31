// Synthetic data mirroring the design demo (山田様 / 佐藤様 / 田中様 / 株式会社サンプル; 材料商店 / 駐車場 / 事務用品). No real customers.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{chromium}=require('playwright');
const sale=(id,date,customer,amount,extra={})=>({id,saleDate:date,salesDate:date,invoiceDate:date,customer,amount,workContent:extra.work||'クロス張替え',content:extra.work||'クロス張替え',...extra});
const business={
 calendar:[{id:'c1',date:'2026-11-12',title:'山田様 クロス張替え',start:{date:'2026-11-12'},googleEventId:'c1'}],
 sales:[sale('s1','2026-11-12','山田様',54800,{work:'クロス張替え',paymentMethod:'銀行振込'}),sale('s2','2026-11-10','佐藤様',14300,{work:'壁補修',paymentMethod:'現金'}),sale('s3','2026-11-08','田中様',77000,{work:'クロス張替え',paymentMethod:'銀行振込'}),sale('s4','2026-11-04','株式会社サンプル',132000,{work:'原状回復',paymentMethod:'銀行振込'})],
 payments:[{id:'p1',saleId:'s1',amount:54800,paymentDate:'2026-11-12',date:'2026-11-12',method:'銀行振込',confirmation:'bank-confirmed'},{id:'p2',saleId:'s2',amount:14300,paymentDate:'2026-11-10',date:'2026-11-10',method:'現金',confirmation:'cash-received'}],
 expenses:[{id:'x1',expenseDate:'2026-11-10',date:'2026-11-10',amount:24200,vendor:'材料商店',category:'材料仕入',paymentMethod:'法人カード決済'},{id:'x2',expenseDate:'2026-11-07',date:'2026-11-07',amount:1600,vendor:'駐車場',category:'旅費交通費',paymentMethod:'現金'},{id:'x3',expenseDate:'2026-11-05',date:'2026-11-05',amount:3300,vendor:'事務用品',category:'消耗品費',paymentMethod:'代表者立替'}],
 bank:[{id:'b1',key:'b1',date:'2026-11-05',desc:'ヤマダ サマ',incoming:54800,outgoing:0,matched:false},{id:'b2',key:'b2',date:'2026-10-30',desc:'カード引落',incoming:0,outgoing:24200,matched:true}],
 audit:[],projects:[],
 estimates:[{id:'e1',historyId:'h3',date:'2026-11-08',customer:'田中様',amount:77000,status:'見積済',content:'クロス張替'},{id:'e2',historyId:'h4',date:'2026-11-04',customer:'株式会社サンプル',amount:132000,status:'受注',content:'原状回復'}]};
const history=[
 {historyId:'h1',docType:'invoice',customerName:'山田様',invoiceNo:'20261112-001',invoiceDate:'2026-11-12',items:[{content:'クロス張替',qty:1,price:49818}],travelFee:0,savedAt:'2026-11-12T03:00:00.000Z'},
 {historyId:'h2',docType:'receipt',customerName:'佐藤様',invoiceNo:'R-1',invoiceDate:'2026-11-10',receiptTotal:14300,savedAt:'2026-11-10T03:00:00.000Z'},
 {historyId:'h3',docType:'estimate',customerName:'田中様',invoiceNo:'20261108-E01',invoiceDate:'2026-11-08',items:[{content:'クロス張替',qty:1,price:70000}],travelFee:0,savedAt:'2026-11-08T03:00:00.000Z'},
 {historyId:'h4',docType:'estimate',customerName:'株式会社サンプル',invoiceNo:'20261104-E01',invoiceDate:'2026-11-04',items:[{content:'原状回復',qty:1,price:120000}],travelFee:0,savedAt:'2026-11-04T03:00:00.000Z'}];
function serve(root){return http.createServer((req,res)=>{try{const f=path.join(root,new URL(req.url,'http://x').pathname.replace(/^\/$/,'/index.html'));res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':'application/json');res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end();}});}
async function open(browser,port,{width=1440,height=900,theme='blue',page:target='dashboard',data=business,renderer=null}={}){
 const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',isMobile:width<=500,hasTouch:width<=500}),errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 await page.route('https://**/*',r=>r.fulfill({body:''}));if(renderer)await page.addInitScript(()=>{
  window.__pdfErrors=[];
  const describe=(r)=>({type:r?.type,reason:String(r),stack:r?.stack,target:r?.target?.tagName,id:r?.target?.id,src:r?.target?.getAttribute?.('src')?.slice(0,150)});
  window.addEventListener('unhandledrejection',e=>window.__pdfErrors.push({event:'unhandledrejection',...describe(e.reason)}));
  window.addEventListener('error',e=>window.__pdfErrors.push({event:'error',...describe(e.error||e)}),true);
 });if(renderer)await page.route('https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',r=>r.fulfill({contentType:'application/javascript',body:renderer,headers:{'access-control-allow-origin':'*'}}));await page.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false}}));
 await page.clock.setFixedTime(new Date('2026-11-28T03:00:00Z'));
 await page.addInitScript(([b,h,t])=>{if(!localStorage.getItem('tsukinowa_business_v1')){localStorage.setItem('tsukinowa_business_v1',b);localStorage.setItem('tsukinowa_chohyo_confirmed_history_v1',h);localStorage.setItem('tsukinowa_preserved','yes');}localStorage.setItem('tsukinowa_ui_theme',t);},[JSON.stringify(data),JSON.stringify(history),theme]);
 await page.goto('http://127.0.0.1:'+port);await page.evaluate(p=>bizSwitchPage(p),target);
 return {page,errors,dialogs};
}
module.exports={business,history,serve,open,chromium};
