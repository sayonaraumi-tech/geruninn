// Synthetic 2026-11 日程 that reproduces the reported panel (no real customers): 2026-11-17 has three registered rows
// (請求書, 請求書, 領収書) and two Google events that are the same jobs as two of them, plus one unrelated Google event on
// another day and two 非表示・要確認 rows on 2026-11-05 / 2026-11-28.
// t82u/t83u: the same job a day apart — Google 合同会社YMD (11/18, 「15万」) vs its 請求書 (11/19) next to an unrelated Google event
// (岩崎 公子, 11/19), a Google / 受注 / 本地 / 請求書 event on 11/26 (t85u delete), and a 見積 受注 schedule 紙園設計… (11/12) vs a separately made 請求書 (11/13).
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{chromium}=require('playwright');
const ev=(id,date,title,extra={})=>({id,date,start:date,end:date,title,originalTitle:title,source:'google',googleEventId:'g'+id,googleCalendarId:'primary',...extra});
const doc=(id,type,customer,date,content,price,status='active')=>({historyId:id,documentId:id,docType:type,customerName:customer,invoiceNo:date.replace(/-/g,'')+'-0900-01',invoiceDate:date,documentStatus:status,items:[{content,qty:1,price}],...(type==='receipt'?{receiptTotal:price}:{})});
const history=[
 doc('h_m1','invoice','有限会社マンカワ','2026-11-17','クロス張替(量産品)',141317),
 doc('h_w1','invoice','株式会社QXYZ','2026-11-17','カーペット張替',61600),
 doc('h_r5','receipt','上','2026-11-17','クロス補修',23000),
 doc('h_v1','invoice','武藤 隆之','2026-11-05','クロス張替(一階)',48000,'void'),
 doc('h_ymd','invoice','合同会社YMD','2026-11-19','クロス張替',150000),
 doc('h_si','invoice','紙園設計インテリアデザイン事務所','2026-11-13','クロス張替(壁)',200000),
 doc('h_iv','invoice','己田様','2026-11-26','網戸張替',33000)];
const calendar=[
 ev('m1','2026-11-17','有限会社マンカワ｜クロス張替(量産品)｜¥141,317｜請求済',{linkedInvoiceId:'h_m1',documentId:'h_m1',status:'請求済',customerName:'有限会社マンカワ',officialAmount:141317}),
 ev('x2','2026-11-17','上様, クロス補修, 23000, 領収済、港区、紹介'),
 ev('w1','2026-11-17','株式会社QXYZ｜カーペット張替｜¥61,600｜請求済',{linkedInvoiceId:'h_w1',documentId:'h_w1',status:'請求済',customerName:'株式会社QXYZ',officialAmount:61600}),
 ev('x4','2026-11-17','株式会社QXYZ、カーペット張り替え, 61600, 日本橋、請求済,line'),
 ev('r5','2026-11-17','上｜クロス補修｜¥23,000｜領収済',{linkedReceiptId:'h_r5',documentId:'h_r5',status:'領収済',customerName:'上',officialAmount:23000}),
 ev('o1','2026-11-12','Google 打合せ'),
 ev('v1','2026-11-05','武藤 隆之｜クロス張替(一階) / 石膏ボード張替(一階)｜無効',{linkedInvoiceId:'h_v1',documentId:'h_v1',status:'無効',customerName:'武藤 隆之',officialAmount:48000}),
 ev('t1','2026-11-28','test｜クロス張替',{googleStatus:'cancelled'}),
 ev('y2','2026-11-18','合同会社YMD,クロス張り替え、15万、大塚、請求済、line'),
 ev('y1','2026-11-19','合同会社YMD｜クロス張替｜¥150,000｜請求済',{linkedInvoiceId:'h_ymd',documentId:'h_ymd',status:'請求済',customerName:'合同会社YMD',officialAmount:150000,workDate:'2026-11-19'}),
 ev('i1','2026-11-19','岩崎 公子,クロス張り替え、8万、請求済'),
 ev('so','2026-11-12','紙園設計インテリアデザイン事務所｜クロス張替(壁)｜¥200,000｜施工予定',{linkedEstimateId:'est_so',estimateId:'est_so',projectId:'prj_so',status:'施工予定',customerName:'紙園設計インテリアデザイン事務所',officialAmount:200000,projectCategory:'クロス張替',workDate:'2026-11-12'}),
 ev('si','2026-11-13','紙園設計インテリアデザイン事務所｜クロス張替(壁)｜¥200,000｜請求済',{linkedInvoiceId:'h_si',documentId:'h_si',status:'請求済',customerName:'紙園設計インテリアデザイン事務所',officialAmount:200000,workDate:'2026-11-13'}),
 // t85u 日程の削除: one event of each source on 2026-11-26
 ev('gd','2026-11-26','佐藤様 現地調査 打合せ'),
 ev('od','2026-11-26','佐藤様｜クロス補修｜¥30,000｜施工予定',{linkedEstimateId:'est_od',estimateId:'est_od',projectId:'prj_od',status:'施工予定',customerName:'佐藤様',officialAmount:30000,workDate:'2026-11-26'}),
 {id:'l1',date:'2026-11-26',start:'2026-11-26',end:'2026-11-26',title:'本地 資材受取',originalTitle:'本地 資材受取',source:'local',googleEventId:'',pushToGoogle:false},
 ev('iv','2026-11-26','己田様｜網戸張替｜¥33,000｜請求済',{linkedInvoiceId:'h_iv',documentId:'h_iv',status:'請求済',customerName:'己田様',officialAmount:33000,workDate:'2026-11-26'})];
const business={estimates:[],projects:[],audit:[],expenses:[],bank:[],payments:[],sales:[],calendar};
function serve(root){return http.createServer((req,res)=>{try{const f=path.join(root,new URL(req.url,'http://x').pathname.replace(/^\/$/,'/index.html'));res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':'application/json');res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end();}});}
async function open(browser,port,{width=1440,height=900,theme='blue',page:target='calendar'}={}){
 const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'}),errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 await page.route('https://**/*',r=>r.fulfill({body:''}));await page.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false}}));
 await page.clock.setFixedTime(new Date('2026-11-28T03:00:00Z'));
 await page.addInitScript(([b,h,t])=>{if(!localStorage.getItem('tsukinowa_business_v1')){localStorage.setItem('tsukinowa_business_v1',b);localStorage.setItem('tsukinowa_chohyo_confirmed_history_v1',h);}localStorage.setItem('tsukinowa_ui_theme',t);},[JSON.stringify(business),JSON.stringify(history),theme]);
 await page.goto('http://127.0.0.1:'+port);await page.evaluate(()=>bizSwitchPage('calendar'));
 return {page,errors,dialogs};
}
module.exports={ev,history,business,serve,open,chromium};
