// 本地日程: system-only events live in calendarLinks, never touch sales/payments, and Google events stay read-only.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const C=require('../js/cloud-core'),B=require('../js/business-domain');
async function harness(role='admin'){
 const rows=new Map();let cb,lists=0;const driver={initialize:async()=>{},observeAuth:f=>(cb=f,()=>{}),claims:async u=>u.claims,digest:async s=>crypto.createHash('sha256').update(s).digest('hex'),timestamp:()=>123,
  list:async p=>{lists++;return [...rows].filter(([k])=>k.startsWith(p+'/')).map(([k,v])=>({id:k.split('/').at(-1),...v}));},transaction:async f=>{const w=[];const r=await f({get:async p=>rows.get(p)||null,set:(p,v)=>w.push([p,v])});for(const [p,v] of w)rows.set(p,v);return r;}};
 const client=C.createClient(driver);await client.start({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'x',authDomain:'x',projectId:'demo',appId:'x'}});await cb({uid:role,claims:{role,companyId:'tsukinowa'}});
 const service=B.createService(client),exec=cmd=>service.execute({operationId:crypto.randomUUID(),...cmd}),list=n=>[...rows].filter(([p])=>p.includes('/'+n+'/')).map(([p,r])=>({id:p.split('/').at(-1),...r.payload}));
 return {exec,list,rows,listCalls:()=>lists};
}
const event={id:'cal_local_a',date:'2026-12-03',start:'2026-12-03T10:00:00+09:00',end:'2026-12-03T11:00:00+09:00',title:'佐藤様 現地調査 現金 50000',location:'浅草',description:'メモ'};
for(const role of ['admin','staff'])test(role+': create, edit and delete a 本地 event without any accounting record',async()=>{
 const {exec,list}=await harness(role);
 const created=await exec({type:'calendarLocal',action:'save',event});assert.equal(created.id,'cal_local_a');
 let [row]=list('calendarLinks');assert.equal(row.source,'local');assert.equal(row.title,event.title);assert.equal(row.googleEventId,'');assert.equal(row.pushToGoogle,false);assert.equal(row.googleCreatePending,undefined);
 await exec({type:'calendarLocal',action:'save',event:{...event,title:'佐藤様 現地調査（変更）',date:'2026-12-04',start:'2026-12-04'}});
 [row]=list('calendarLinks');assert.equal(row.title,'佐藤様 現地調査（変更）');assert.equal(row.date,'2026-12-04');assert.equal(list('calendarLinks').length,1);
 await exec({type:'calendarLocal',action:'delete',event:{id:'cal_local_a'}});
 [row]=list('calendarLinks');assert.ok(row.deletedAt);assert.equal(row.title,'佐藤様 現地調査（変更）','soft delete keeps the record');
 await assert.rejects(exec({type:'calendarLocal',action:'save',event}),/削除済み/);
 assert.deepEqual([list('sales').length,list('payments').length,list('receivables').length],[0,0,0],'a title with 現金 and an amount never creates money records');
});
test('Google and ICS events cannot be edited or deleted as 本地; a copy is a new record and the original is unchanged',async()=>{
 const {exec,list}=await harness();
 const g=await exec({type:'calendar',event:{googleEventId:'gev1',googleCalendarId:'shared',date:'2026-12-05',start:'2026-12-05',end:'2026-12-06',title:'Google予定'}});
 const before=JSON.stringify(list('calendarLinks'));
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,id:g.id}}),/編集できません/);
 await assert.rejects(exec({type:'calendarLocal',action:'delete',event:{id:g.id}}),/編集できません/);
 assert.equal(JSON.stringify(list('calendarLinks')),before);
 await exec({type:'calendarLocal',action:'save',event:{id:'cal_local_copy',date:'2026-12-05',start:'2026-12-05',end:'2026-12-06',title:'Google予定',copyOf:g.id}});
 assert.equal(JSON.stringify(list('calendarLinks').filter(r=>r.id===g.id)),JSON.stringify(JSON.parse(before)));
 assert.equal(list('calendarLinks').find(r=>r.id==='cal_local_copy').copyOf,g.id);
});
test('push toggle marks a Google create; a later Google sync keeps the event 本地',async()=>{
 const {exec,list}=await harness();
 await exec({type:'calendarLocal',action:'save',event:{...event,pushToGoogle:true},googleEventId:'tlabc123def456'});
 let row=list('calendarLinks')[0];assert.equal(row.googleEventId,'tlabc123def456');assert.equal(row.googleCreatePending,true);
 await exec({type:'calendarLocal',action:'save',event:{...event,pushToGoogle:true},googleEventId:'INVALID ID'});
 row=list('calendarLinks')[0];assert.equal(row.googleEventId,'tlabc123def456','an assigned Google ID never changes');
 await exec({type:'calendarCreated',id:'cal_local_a',googleEventId:'tlabc123def456',calendarId:''});
 await exec({type:'calendar',event:{googleEventId:'tlabc123def456',googleCalendarId:'shared',date:'2026-12-03',start:event.start,end:event.end,title:'Google側で変更'}});
 row=list('calendarLinks')[0];assert.equal(list('calendarLinks').length,1);assert.equal(row.source,'local');assert.equal(row.title,event.title,'Google sync never overwrites a 本地 event');assert.equal(row.googleLatestTitle,'Google側で変更');assert.equal(row.location,event.location);
 await exec({type:'calendarLocal',action:'save',event:{...event,title:'本地で変更',pushToGoogle:true}});
 await exec({type:'calendar',event:{googleEventId:'tlabc123def456',googleCalendarId:'shared',date:'2026-11-30',start:'2026-11-30',end:'2026-12-01',title:'古いGoogle側'}});
 row=list('calendarLinks')[0];assert.deepEqual([row.title,row.date,Date.parse(row.start),row.googlePatchPending],['本地で変更','2026-12-03',Date.parse(event.start),true],'a pending 本地 edit survives a stale Google sync');
 const fresh=await harness();await fresh.exec({type:'calendarLocal',action:'save',event:{...event,pushToGoogle:true},googleEventId:'bad id!'});assert.equal(fresh.list('calendarLinks')[0].googleCreatePending,undefined);
});
test('invalid input is rejected before any write',async()=>{
 const {exec,list}=await harness();
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,title:'  '}}),/タイトル/);
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,date:'2026-13-40'}}));
 await assert.rejects(exec({type:'calendarLocal',action:'delete',event:{id:'missing'}}),/見つかりません/);
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,id:'../sales/x'}}),/日程IDが不正/);
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,title:'x'.repeat(201)}}),/長すぎます/);
 await assert.rejects(exec({type:'calendarLocal',action:'save',event:{...event,description:'x'.repeat(4001)}}),/長すぎます/);
 assert.equal(list('calendarLinks').length,0);
});
test('markup in time fields is never stored; text fields are stored as plain text for escaped rendering',async()=>{
 const {exec,list}=await harness();
 await exec({type:'calendarLocal',action:'save',event:{...event,start:'<img src=x onerror=alert(1)>',end:'"><script>',title:'<b>佐藤様</b>'}});
 const [row]=list('calendarLinks');assert.equal(row.start,event.date);assert.equal(row.end,'');assert.equal(row.title,'<b>佐藤様</b>');
});
test('a repeated delete of a 本地 event is a no-op (never an error); an edit of a deleted event stays refused',async()=>{
 const {exec,list}=await harness();
 await exec({type:'calendarLocal',action:'save',event});
 await exec({type:'calendarLocal',action:'delete',event:{id:'cal_local_a'}});
 const [deleted]=list('calendarLinks'),revision=deleted.revision;
 const again=await exec({type:'calendarLocal',action:'delete',event:{id:'cal_local_a'}});
 assert.equal(again.unchanged,true);assert.equal(again.deleted,true);
 assert.deepEqual(list('calendarLinks'),[deleted],'the second delete writes nothing');
 await assert.rejects(exec({type:'calendarLocal',action:'save',event}),/削除済み/);
});

const gev=(n,over={})=>({googleEventId:'gev'+n,googleCalendarId:'shared',date:'2025-0'+(1+n%9)+'-10',start:'2025-0'+(1+n%9)+'-10',end:'2025-0'+(1+n%9)+'-11',title:'Google予定'+n,...over});
test('bulk Google import: upsert only, one list per event is not needed, nothing is ever deleted',async()=>{
 const {exec,list,listCalls}=await harness();
 for(let n=0;n<12;n++)await exec({type:'calendar',event:gev(n),existingId:''});
 assert.equal(listCalls(),0,'a hinted import never lists the whole collection');
 assert.equal(list('calendarLinks').length,12);
 const before=JSON.stringify(list('calendarLinks'));
 // importing again changes nothing (idempotent) and the hint may name the stored row
 const ids=list('calendarLinks').map(r=>r.id);
 for(let n=0;n<12;n++)await exec({type:'calendar',event:gev(n),existingId:ids.find(id=>list('calendarLinks').find(r=>r.id===id).googleEventId==='gev'+n)});
 assert.equal(JSON.stringify(list('calendarLinks')),before);
 // a hint that names another event is ignored (the event gets its own stable ID)
 await exec({type:'calendar',event:gev(99),existingId:ids[0]});
 assert.equal(list('calendarLinks').length,13);assert.equal(list('calendarLinks').find(r=>r.id===ids[0]).googleEventId,'gev0');
 // Google deleted gev3: the event is kept and only flagged; the others are untouched
 await exec({type:'calendar',event:gev(3,{googleStatus:'cancelled'}),existingId:ids[3]});
 const rows=list('calendarLinks');assert.equal(rows.length,13);assert.ok(rows.every(r=>!r.deletedAt),'no event is deleted');
 assert.equal(rows.find(r=>r.googleEventId==='gev3').googleStatus,'cancelled');assert.equal(rows.find(r=>r.googleEventId==='gev3').title,'Google予定3');
 assert.equal(rows.filter(r=>r.googleStatus==='cancelled').length,1);
});
test('legacy commands without existingId keep listing the collection (old persisted outbox entries)',async()=>{
 const {exec,list,listCalls}=await harness();
 await exec({type:'calendar',event:gev(1)});await exec({type:'calendar',event:gev(1,{title:'変更'})});
 assert.ok(listCalls()>=2);assert.equal(list('calendarLinks').length,1);assert.equal(list('calendarLinks')[0].title,'変更');
});

// 非表示・要確認 → 削除: dismisses the calendar entry only (dismissedAt); documents, sales and payments are untouched; never comes back.
test('dismiss: admin sets dismissedAt on the calendar row only; idempotent; a Google re-import and a 帳票 schedule keep it dismissed',async()=>{
 const {exec,list,rows}=await harness('admin');
 const g=await exec({type:'calendar',event:{googleEventId:'gdis1',googleCalendarId:'shared',date:'2026-11-28',start:'2026-11-28',end:'2026-11-29',title:'test｜クロス張替',googleStatus:'cancelled'}});
 const snapshot=()=>JSON.stringify([...rows].filter(([p])=>!p.includes('/calendarLinks/')&&!p.includes('/auditLogs/')&&!p.includes('/operations/')));
 const others=snapshot();
 const r1=await exec({type:'calendarDismiss',id:g.id,reason:'非表示・要確認から削除（Google日程取消）'});assert.equal(r1.dismissed,true);
 let row=list('calendarLinks').find(r=>r.id===g.id);assert.ok(row.dismissedAt);assert.match(row.dismissReason,/Google日程取消/);assert.equal(row.title,'test｜クロス張替','title and data are kept');assert.equal(row.deletedAt,undefined,'a flag, not a delete');
 assert.equal(snapshot(),others,'nothing else changed (no documents, sales, payments, estimates)');
 const again=await exec({type:'calendarDismiss',id:g.id});assert.equal(again.unchanged,true);
 // the same Google event arrives again (range import): the same row is updated in place, so it stays dismissed and is not duplicated
 await exec({type:'calendar',existingId:g.id,event:{googleEventId:'gdis1',googleCalendarId:'shared',date:'2026-11-28',start:'2026-11-28',end:'2026-11-29',title:'test｜クロス張替（更新）',googleStatus:'confirmed'}});
 await exec({type:'calendar',event:{googleEventId:'gdis1',googleCalendarId:'shared',date:'2026-11-28',start:'2026-11-28',end:'2026-11-29',title:'test｜クロス張替',googleStatus:'confirmed'}});
 const all=list('calendarLinks').filter(r=>r.googleEventId==='gdis1');assert.equal(all.length,1,'no second row');assert.ok(all[0].dismissedAt,'still dismissed');
 // 帳票 auto-generation copies the existing link, so the flag survives
 const link={...all[0]},ev=B.schedule({id:'est1',customer:'武藤',amount:48000,content:'クロス張替'},{id:'project_est1'},link,{calendarEventId:link.id,googleEventId:'gdis1'},'2026-11-28');
 assert.equal(ev.dismissedAt,link.dismissedAt);
});
test('dismiss: staff cannot; local events are deleted the normal way; an entry with a live sale is refused and stays visible',async()=>{
 const staff=await harness('staff');const g=await staff.exec({type:'calendar',event:{googleEventId:'gdis2',googleCalendarId:'shared',date:'2026-11-05',start:'2026-11-05',end:'2026-11-06',title:'A',googleStatus:'cancelled'}});
 await assert.rejects(staff.exec({type:'calendarDismiss',id:g.id}),/管理者のみ/);assert.equal(staff.list('calendarLinks')[0].dismissedAt,undefined);
 const {exec,list,rows}=await harness('admin');
 await exec({type:'calendarLocal',action:'save',event});await assert.rejects(exec({type:'calendarDismiss',id:'cal_local_a'}),/本地日程/);
 await assert.rejects(exec({type:'calendarDismiss',id:'missing'}),/見つかりません/);
 await assert.rejects(exec({type:'calendarDismiss',id:'bad id!'}),/不正/);
 const g2=await exec({type:'calendar',event:{googleEventId:'gdis3',googleCalendarId:'shared',date:'2026-11-06',start:'2026-11-06',end:'2026-11-07',title:'B',googleStatus:'confirmed'}});
 const key=[...rows.keys()].find(k=>k.endsWith('/calendarLinks/'+g2.id));rows.set(key,{...rows.get(key),payload:{...rows.get(key).payload,saleId:'sale_live'}});
 rows.set(key.replace('/calendarLinks/'+g2.id,'/sales/sale_live'),{revision:1,payload:{id:'sale_live',amount:1000,documentStatus:'active'}});
 await assert.rejects(exec({type:'calendarDismiss',id:g2.id}),/有効な売上/);assert.equal(list('calendarLinks').find(r=>r.id===g2.id).dismissedAt,undefined);
 rows.set(key.replace('/calendarLinks/'+g2.id,'/sales/sale_live'),{revision:2,payload:{id:'sale_live',amount:1000,documentStatus:'void'}});
 await exec({type:'calendarDismiss',id:g2.id});assert.ok(list('calendarLinks').find(r=>r.id===g2.id).dismissedAt,'a voided sale no longer blocks');
});

// t85u 日程の削除: Google / 受注 events can be deleted (dismissedAt), 請求書 / 領収書 events are refused at the logic level.
test('delete: a 請求書 or 領収書 event is refused (also a 受注 row that has been invoiced); nothing is written',async()=>{
 const {exec,list,rows}=await harness('admin');
 const put=(id,payload)=>rows.set('companies/tsukinowa/calendarLinks/'+id,{revision:1,payload:{id,source:'google',date:'2026-11-13',start:'2026-11-13',end:'2026-11-14',title:id,...payload}});
 put('inv',{linkedInvoiceId:'doc_inv',documentId:'doc_inv',status:'請求済'});
 put('rec',{linkedReceiptId:'doc_rec',documentId:'doc_rec',status:'領収済'});
 put('cash',{receiptSaleId:'sale_x'});
 put('ordinv',{linkedEstimateId:'est1',projectId:'prj1',linkedInvoiceId:'doc_y'});
 const before=JSON.stringify([...rows]);
 for(const id of ['inv','rec','cash','ordinv'])await assert.rejects(exec({type:'calendarDismiss',id,reason:'日程から削除（請求書）'}),/請求書・領収書の日程は削除できません/,id);
 assert.equal(JSON.stringify([...rows]),before,'no row written');
 assert.ok(['inv','rec','cash','ordinv'].every(id=>!list('calendarLinks').find(r=>r.id===id).dismissedAt));
});
test('delete: a 受注 schedule is dismissed without touching the 見積/案件; if a 請求書 is later made from that 見積 the event shows again',async()=>{
 const {exec,list,rows}=await harness('admin');
 rows.set('companies/tsukinowa/calendarLinks/ord',{revision:1,payload:{id:'ord',source:'google',linkedEstimateId:'est1',estimateId:'est1',projectId:'prj1',date:'2026-11-12',title:'紙園｜クロス張替｜¥200,000｜施工予定'}});
 rows.set('companies/tsukinowa/estimates/est1',{revision:3,payload:{id:'est1',status:'受注',calendarEventId:'ord'}});
 const est=JSON.stringify(rows.get('companies/tsukinowa/estimates/est1'));
 await exec({type:'calendarDismiss',id:'ord',reason:'日程から削除（帳票・受注）'});
 const row=list('calendarLinks').find(r=>r.id==='ord');assert.ok(row.dismissedAt);assert.equal(B.calendarDismissed(row),true);
 assert.equal(JSON.stringify(rows.get('companies/tsukinowa/estimates/est1')),est,'見積 unchanged');
 // the 請求書 made from that 見積 updates the same row: it is a 請求書 event now, which cannot be deleted, so it is shown again
 assert.equal(B.calendarDismissed({...row,linkedInvoiceId:'doc_z'}),false);
 // a Google event deleted from 日程, or a row deleted from 非表示・要確認, stays dismissed whatever happens to it later
 assert.equal(B.calendarDismissed({dismissedAt:'x',dismissReason:'日程から削除（Google）'}),true);
 assert.equal(B.calendarDismissed({dismissedAt:'x',dismissReason:'非表示・要確認から削除（帳票状態を要確認）',linkedInvoiceId:'d'}),true);
 assert.equal(B.isDocumentCalendarRow({linkedEstimateId:'e'}),false);assert.equal(B.isDocumentCalendarRow({linkedReceiptId:'r'}),true);
});
