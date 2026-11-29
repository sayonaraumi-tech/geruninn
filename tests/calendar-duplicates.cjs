// 日程の重複表示: a Google event that is the same job as a registered 帳票/見積 event is shown once (the registered one).
// Display-only rule: it links nothing, writes nothing, and keeps both rows when the match is not unique.
const {test}=require('node:test'),assert=require('node:assert/strict');
const B=require('../js/business-domain');
const day='2026-11-17';
const invoice=(id,customer,amount,title,extra={})=>({id,date:day,title,linkedInvoiceId:'doc_'+id,customerName:customer,officialAmount:amount,source:'google',googleEventId:'sys_'+id,...extra});
const google=(id,title,extra={})=>({id,date:day,title,source:'google',googleEventId:'g_'+id,googleStatus:'confirmed',...extra});
const manka=invoice('r1','有限会社マンカワ',141317,'有限会社マンカワ｜クロス張替(量産品)｜¥141,317｜請求済');
const wooc=invoice('r3','株式会社WOOC',61600,'株式会社WOOC｜カーペット張替｜¥61,600｜請求済');
const receipt={id:'r5',date:day,title:'上｜クロス補修｜¥23,000｜領収済',linkedReceiptId:'doc_r5',customerName:'上',officialAmount:23000,source:'google',googleEventId:'sys_r5'};
const g2=google('g2','上様, クロス補修, 23000, 領収済、港区、紹介'),g4=google('g4','株式会社WOOC、カーペット張り替え, 61600, 日本橋、請求済,line');

test('the reported 2026-11-17 panel: rows 2/5 and 3/4 collapse to the registered row, the unrelated invoice stays',()=>{
 const map=B.calendarDuplicates([manka,g2,wooc,g4,receipt]);
 assert.deepEqual([...map].sort(),[['g2','r5'],['g4','r3']]);
 assert.equal(map.has('r1'),false);
});
test('amount formats (23000 / ¥23,000 / 23,000円) and corporate suffixes / 様 are normalised',()=>{
 assert.deepEqual([...B.calendarDuplicates([invoice('a','（株）テスト',12000,'テスト様｜クロス張替｜¥12,000'),google('b','テスト, クロス張替, 12,000円')])],[['b','a']]);
 assert.deepEqual([...B.calendarDuplicates([invoice('a','株式会社 WOOC',61600,'x'),google('b','WOOC様、カーペット張り替え、61600')])],[['b','a']]);
});
test('no merge when the date, the amount or the customer differs',()=>{
 assert.equal(B.calendarDuplicates([wooc,{...g4,date:'2026-11-20'}]).size,0,'more than 2 days apart');
 assert.equal(B.calendarDuplicates([wooc,{...g4,date:'2026-11-14'}]).size,0,'more than 2 days before');
 assert.equal(B.calendarDuplicates([wooc,google('g','株式会社WOOC、カーペット張り替え, 61000')]).size,0,'other amount');
 assert.equal(B.calendarDuplicates([wooc,google('g','山田建設、カーペット張り替え, 61600')]).size,0,'other customer');
});
test('a generic customer (上様 / empty) needs the same work category; otherwise both rows stay',()=>{
 assert.equal(B.calendarDuplicates([receipt,google('g','上様, 網戸張替, 23000')]).size,0);
 assert.equal(B.calendarDuplicates([receipt,google('g','23000')]).size,0);
 assert.equal(B.calendarDuplicates([receipt,g2]).size,1);
});
test('ambiguity keeps both rows: two Google events for one registered row, or one Google event for two registered rows',()=>{
 assert.equal(B.calendarDuplicates([wooc,g4,{...g4,id:'g4b',googleEventId:'g_g4b'}]).size,0);
 assert.equal(B.calendarDuplicates([wooc,{...wooc,id:'r3b',linkedInvoiceId:'doc_r3b',googleEventId:'sys_r3b'},g4]).size,0);
});
test('only valid registered rows count: a void/duplicate registered row never hides the Google event',()=>{
 assert.equal(B.calendarDuplicates([wooc,g4],row=>row.id!=='r3').size,0);
});
test('the rule never touches rows already linked, local, deleted, dismissed or cancelled in Google',()=>{
 const local={...g4,id:'l',source:'local'};
 assert.equal(B.calendarDuplicates([wooc,local]).size,0,'本地 events are the user’s own');
 assert.equal(B.calendarDuplicates([wooc,{...g4,deletedAt:'2026-11-01T00:00:00Z'}]).size,0);
 assert.equal(B.calendarDuplicates([wooc,{...g4,dismissedAt:'2026-11-01T00:00:00Z'}]).size,0);
 assert.equal(B.calendarDuplicates([wooc,{...g4,googleStatus:'cancelled'}]).size,0);
 assert.equal(B.calendarDuplicates([wooc,{...g4,linkedInvoiceId:'doc_x'}]).size,0,'a Google row that is itself registered is an anchor, not a duplicate');
});
test('a Google row is never matched with itself, and the input is not modified',()=>{
 const rows=[wooc,g4],copy=JSON.stringify(rows);
 B.calendarDuplicates(rows);assert.equal(JSON.stringify(rows),copy);
 assert.equal(B.calendarDuplicates([wooc]).size,0);
});

// t82u: 合同会社YMD was entered in Google on 11/18 (「15万」) and the 請求書 is dated 11/19, so the 帳票 event sits one day later.
const ymdGoogle=google('ymd','合同会社YMD,クロス張り替え、15万、大塚、請求済、line',{date:'2026-11-18'});
const ymdInvoice=invoice('ymdinv','合同会社YMD',150000,'合同会社YMD｜クロス張替｜¥150,000｜請求済',{date:'2026-11-19',workDate:'2026-11-19'});
const iwasaki=google('iwa','岩崎 公子,クロス張り替え、8万、請求済',{date:'2026-11-19'});
test('t82u: a 請求書 dated a day after the Google event of the same job hides the Google event; the unrelated event stays',()=>{
 assert.deepEqual([...B.calendarDuplicates([ymdGoogle,ymdInvoice,iwasaki])],[['ymd','ymdinv']]);
 assert.deepEqual([...B.calendarDuplicates([{...ymdGoogle,date:'2026-11-21'},ymdInvoice])],[['ymd','ymdinv']],'up to 2 days either way');
 assert.deepEqual([...B.calendarDuplicates([{...ymdGoogle,date:'2026-11-17'},ymdInvoice])],[['ymd','ymdinv']]);
 assert.equal(B.calendarDuplicates([{...ymdGoogle,date:'2026-11-22'},ymdInvoice]).size,0,'3 days apart: both stay');
});
test('t82u: 15万 (税抜) in Google and ¥165,000 (税込) on the 請求書 are the same amount; other amounts are not',()=>{
 assert.deepEqual([...B.calendarDuplicates([ymdGoogle,{...ymdInvoice,officialAmount:165000}])],[['ymd','ymdinv']]);
 assert.equal(B.calendarDuplicates([ymdGoogle,{...ymdInvoice,officialAmount:160000}]).size,0);
});
test('t82u: a 本地にコピー copy of the Google event is hidden the same way; the user’s own 本地 events never are',()=>{
 const copy={...ymdGoogle,id:'ymdcopy',source:'local',copyOf:'ymd',googleEventId:'',googleStatus:''};
 assert.deepEqual([...B.calendarDuplicates([ymdGoogle,copy,ymdInvoice])],[['ymdcopy','ymdinv']],'the copy stands in for its original (no ambiguity)');
 assert.equal(B.calendarDuplicates([{...copy,copyOf:''},ymdInvoice]).size,0);
 assert.equal(B.calendarDuplicates([ymdGoogle,{...copy,deletedAt:'2026-11-20T00:00:00Z'},ymdInvoice]).size,1,'a deleted copy gives the original back');
});
test('t82u: on another day the customer must be named (not 上様/empty), the work category must not conflict, and the match must be unique',()=>{
 assert.equal(B.calendarDuplicates([{...g2,date:'2026-11-16'},receipt]).size,0,'上様 needs the same day');
 assert.equal(B.calendarDuplicates([google('n','合同会社YMD,網戸張替、15万',{date:'2026-11-18'}),ymdInvoice]).size,0,'other work category');
 assert.equal(B.calendarDuplicates([ymdGoogle,{...ymdGoogle,id:'ymd2',googleEventId:'g_ymd2',date:'2026-11-20'},ymdInvoice]).size,0,'two Google events near one 請求書');
 assert.equal(B.calendarDuplicates([ymdGoogle,ymdInvoice,{...ymdInvoice,id:'ymdinv2',linkedInvoiceId:'doc_2',date:'2026-11-17',workDate:'2026-11-17'}]).size,0,'two 請求書 near one Google event');
 assert.equal(B.calendarDuplicates([ymdGoogle,ymdInvoice],row=>row.id!=='ymdinv').size,0,'a void 請求書 never hides it');
});
test('t82u: a same-day match wins; the nearby step never re-pairs rows that already have a same-day candidate',()=>{
 const sameDay=google('same','合同会社YMD,クロス張り替え、15万',{date:'2026-11-19'});
 assert.deepEqual([...B.calendarDuplicates([ymdGoogle,sameDay,ymdInvoice])],[['same','ymdinv']]);
});

// t83u: 紙園設計 — a 見積 受注 schedule on 11/12 and a 請求書 made on its own (not from that 見積) on 11/13 for the same job.
const order=(id,customer,amount,date,extra={})=>({id,date,workDate:date,title:customer+'｜クロス張替(壁)｜¥'+amount.toLocaleString('ja-JP')+'｜施工予定',linkedEstimateId:'est_'+id,estimateId:'est_'+id,projectId:'prj_'+id,documentId:'estdoc_'+id,customerName:customer,officialAmount:amount,projectCategory:'クロス張替',status:'施工予定',source:'google',googleEventId:'sys_'+id,...extra});
const shien='紙園設計インテリアデザイン事務所';
const shienOrder=order('so',shien,200000,'2026-11-12'),shienInvoice=invoice('si',shien,200000,shien+'｜クロス張替(壁)｜¥200,000｜請求済',{date:'2026-11-13',workDate:'2026-11-13'});
test('t83u: a 受注 schedule and a separately made 請求書 of the same job a day apart: the 請求書 is shown, the 受注 row hidden',()=>{
 assert.deepEqual([...B.calendarDuplicates([shienOrder,shienInvoice])],[['so','si']]);
 assert.deepEqual([...B.calendarDuplicates([{...shienOrder,officialAmount:181818,title:'x'},{...shienInvoice}])],[['so','si']],'受注 税抜 vs 請求書 税込');
 assert.deepEqual([...B.calendarDuplicates([{...shienOrder,date:'2026-11-13',workDate:'2026-11-13'},shienInvoice])],[['so','si']],'same day too');
});
test('t83u: the 受注 row stays when it is already invoiced, ambiguous, another customer/amount, too far, or the 請求書 is void',()=>{
 assert.equal(B.calendarDuplicates([{...shienOrder,linkedInvoiceId:'si_doc'},shienInvoice]).size,0,'an invoiced 受注 row is the 請求書 itself');
 assert.equal(B.calendarDuplicates([shienOrder,{...shienOrder,id:'so2',linkedEstimateId:'est_so2'},shienInvoice]).size,0,'two 受注 rows');
 assert.equal(B.calendarDuplicates([shienOrder,shienInvoice,{...shienInvoice,id:'si2',linkedInvoiceId:'doc_si2'}]).size,0,'two 請求書');
 assert.equal(B.calendarDuplicates([shienOrder,{...shienInvoice,customerName:'山田建設'}]).size,0);
 assert.equal(B.calendarDuplicates([shienOrder,{...shienInvoice,officialAmount:210000}]).size,0);
 assert.equal(B.calendarDuplicates([shienOrder,{...shienInvoice,date:'2026-11-15',workDate:'2026-11-15'}]).size,0,'3 days apart');
 assert.equal(B.calendarDuplicates([shienOrder,shienInvoice],row=>row.id!=='si').size,0,'void 請求書');
 assert.equal(B.calendarDuplicates([{...shienOrder,customerName:'上'},{...shienInvoice,customerName:'上'}]).size,0,'generic customer');
});
test('t83u: Google + 受注 + 請求書 of one job collapse to the 請求書',()=>{
 const g=google('sg',shien+',クロス張替,200000',{date:'2026-11-12'});
 const map=B.calendarDuplicates([g,shienOrder,shienInvoice]);
 assert.equal(map.get('so'),'si');assert.ok(map.has('sg'));
});
