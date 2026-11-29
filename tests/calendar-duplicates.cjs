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
 assert.equal(B.calendarDuplicates([wooc,{...g4,date:'2026-11-18'}]).size,0,'other day');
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
