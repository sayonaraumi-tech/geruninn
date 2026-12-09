// 日程 (local mode, synthetic data): duplicates between Google events and 帳票-generated events are shown once, source tags have
// their own colours, row actions share one small size, and 非表示・要確認 entries can be deleted (dismissed) without touching 帳票/売上.
const assert=require('node:assert/strict'),F=require('./calendar-dedupe-fixture.cjs');
const server=F.serve(require('node:path').resolve(__dirname,'..'));
const pick=(page,sel)=>page.locator(sel).evaluateAll(els=>els.map(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return {text:e.textContent.trim(),bg:c.backgroundColor,fg:c.color,fs:c.fontSize,h:Math.round(r.height),w:Math.round(r.width)};}));
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1440,1024,390]){
  const {page,errors,dialogs}=await F.open(browser,server.address().port,{width});
  const go=async d=>{await page.evaluate(()=>{const m=document.getElementById('calendarMonth');m.value='2026-11';m.dispatchEvent(new Event('change'));});await page.locator(`#ddCalendar [data-dd-day="${d}"]`).click();if(await page.locator('#ddLocalEvent[open]').count())await page.locator('#ddLeCancel').click();};
  const rowsOf=()=>page.$$eval('#ddCalendar .dd-day-item',r=>r.map(x=>({id:x.dataset.ddEvent,tag:x.querySelector('.dd-src').textContent,kind:x.querySelector('.dd-src').dataset.ddKind,text:x.querySelector('b').textContent,buttons:[...x.querySelectorAll('.dd-day-actions button')].map(b=>b.textContent.trim())})));
  // 1) the reported panel: five rows become the three registered ones
  await go('2026-11-17');
  let rows=await rowsOf();
  assert.deepEqual(rows.map(r=>r.id),['m1','w1','r5'],'Google rows that duplicate registered rows are not shown');
  assert.deepEqual(rows.map(r=>r.tag),['請求書','請求書','領収書']);
  assert.ok(rows.every(r=>!r.buttons.includes('本地にコピー')&&r.buttons.includes('開く')));
  assert.equal(await page.locator('#ddCalendar [data-dd-day="2026-11-17"]').getAttribute('data-dd-count'),'3','the month cell counts the three rows, not five');
  // 2) distinct tag colours: 請求書 ≠ 領収書 ≠ Google ≠ 本地 ≠ 帳票・受注 ≠ 取込 (the chips use the same kinds)
  const tags=await pick(page,'#ddCalendar .dd-day-item .dd-src');assert.notEqual(tags[0].bg,tags[2].bg,'請求書 and 領収書 differ');assert.equal(tags[0].bg,tags[1].bg);
  const palette=await page.evaluate(()=>['local','google','ics','invoice','receipt','order'].map(k=>[getComputedStyle(document.body).getPropertyValue(`--dd-k-${k}-bg`).trim(),getComputedStyle(document.body).getPropertyValue(`--dd-k-${k}-fg`).trim(),getComputedStyle(document.body).getPropertyValue(`--dd-k-${k}-bar`).trim()].join('|')));
  assert.equal(new Set(palette).size,6,'six different colour sets');
  if(width>800){
   const chips=await page.$$eval('#ddCalendar [data-dd-day="2026-11-17"] .calEvent',c=>c.map(x=>x.dataset.ddKind));assert.deepEqual(chips,['invoice','invoice']);
   await page.locator('#ddCalendar [data-dd-day="2026-11-12"]').click();assert.equal(await page.locator('#ddCalendar [data-dd-day="2026-11-12"] .calEvent',{hasText:'Google 打合せ'}).getAttribute('data-dd-kind'),'google');
   await page.evaluate(()=>document.body.dispatchEvent(new Event('x')));
   const light=await page.evaluate(()=>getComputedStyle([...document.querySelectorAll('#ddCalendar [data-dd-day="2026-11-12"] .calEvent')].find(x=>x.textContent.includes('Google 打合せ'))).backgroundColor);
   await page.locator('#ddThemes button[data-theme="dark"]').click();
   const dark=await page.evaluate(()=>getComputedStyle([...document.querySelectorAll('#ddCalendar [data-dd-day="2026-11-12"] .calEvent')].find(x=>x.textContent.includes('Google 打合せ'))).backgroundColor);assert.notEqual(light,dark,'tags follow the theme');
   await page.locator('#ddThemes button[data-theme="blue"]').click();
  }
  // 3) 開く and 本地にコピー are the same small button
  await go('2026-11-12');
  const acts=await pick(page,'#ddCalendar .dd-day-actions button');assert.deepEqual(acts.map(a=>a.text),['削除','本地にコピー','開く']);
  assert.equal(acts[1].fs,'11px');assert.ok(acts.every(a=>a.fs===acts[1].fs&&Math.abs(a.h-acts[1].h)<=1&&a.h<=30),'same small size '+JSON.stringify(acts));
  // 4) 非表示・要確認: the duplicates are kept there with the reason. 請求書/領収書 events never get 削除 (t85u)
  await go('2026-11-17');assert.equal(await page.locator('#ddCalendar [data-dd-dismiss]').count(),0,'no 削除 on 請求書/領収書 events');
  await page.locator('#calendarReview').check();await go('2026-11-17');
  rows=await rowsOf();assert.deepEqual(rows.map(r=>r.id),['x2','x4']);
  assert.match(await page.locator('#ddCalendar .dd-day-list').innerText(),/非表示の理由：帳票の日程と重複（Google）/);
  assert.ok(rows.every(r=>r.buttons.includes('削除')&&r.buttons.includes('開く')));
  // 5) rows of a voided (無効) 帳票 and cancelled Google events are not shown at all, not even in 非表示・要確認 (display only)
  await go('2026-11-05');assert.equal(await page.locator('#ddCalendar [data-dd-event="v1"]').count(),0,'無効 請求書 event hidden automatically');
  await go('2026-11-28');assert.equal(await page.locator('#ddCalendar [data-dd-event="t1"]').count(),0,'cancelled Google test event hidden automatically');
  await page.locator('#calendarReview').uncheck();await go('2026-11-05');assert.equal(await page.locator('#ddCalendar [data-dd-event="v1"]').count(),0);
  await go('2026-11-28');assert.equal(await page.locator('#ddCalendar [data-dd-event="t1"]').count(),0);
  const keep=await page.evaluate(()=>({doc:JSON.parse(localStorage.getItem('tsukinowa_chohyo_confirmed_history_v1')).find(h=>h.historyId==='h_v1').documentStatus,row:JSON.parse(localStorage.getItem('tsukinowa_business_v1')).calendar.find(e=>e.id==='v1')}));
  assert.equal(keep.doc,'void','the voided document stays in 保存帳票');assert.ok(keep.row&&!keep.row.dismissedAt,'nothing is written: the row is only not displayed');
  // 6) 削除: confirm → the calendar entry is dismissed for good; 帳票/売上 untouched; it never returns
  const before=await page.evaluate(()=>JSON.stringify({h:localStorage.getItem('tsukinowa_chohyo_confirmed_history_v1'),b:(({calendar,audit,...rest})=>Object.fromEntries(Object.entries(rest).sort()))(JSON.parse(localStorage.getItem('tsukinowa_business_v1')))}));
  await page.locator('#calendarReview').check();await go('2026-11-17');
  await page.locator('#ddCalendar [data-dd-dismiss="x4"]').click();
  assert.match(await page.locator('#ddCalDelete[open]').innerText(),/帳票・見積・売上・入金は削除されません/);assert.match(await page.locator('#ddCalDelete').innerText(),/再取込しても再表示されません/);
  await page.locator('#ddCalDelete [data-dd-del-ok]').click();
  await page.waitForFunction(()=>!document.querySelector('#ddCalendar [data-dd-event="x4"]'));
  const after=await page.evaluate(()=>JSON.stringify({h:localStorage.getItem('tsukinowa_chohyo_confirmed_history_v1'),b:(({calendar,audit,...rest})=>Object.fromEntries(Object.entries(rest).sort()))(JSON.parse(localStorage.getItem('tsukinowa_business_v1')))}));
  assert.equal(after,before,'保存帳票, 売上, 入金 are unchanged');
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('tsukinowa_business_v1')).calendar.find(e=>e.id==='x4'));assert.ok(stored.dismissedAt&&stored.title,'a flag, the row itself is kept');
  // not in the normal view, not in 非表示・要確認, not after a Google import of the same event, not after a reload
  await page.evaluate(()=>{bizGoogleMergeEvent({id:'g_primary_gx4',googleEventId:'gx4',googleCalendarId:'primary',date:'2026-11-17',start:'2026-11-17',end:'2026-11-17',title:'株式会社QXYZ、カーペット張り替え, 61600, 日本橋、請求済,line',source:'google'});});
  await go('2026-11-17');assert.equal(await page.locator('#ddCalendar [data-dd-event="x4"]').count(),0);
  await page.locator('#calendarReview').uncheck();await go('2026-11-17');assert.equal(await page.locator('#ddCalendar [data-dd-event="x4"]').count(),0);
  assert.equal(await page.evaluate(()=>bizCalendarVisibleRows().filter(e=>e.id==='x4').length),0);
  await page.reload();await page.evaluate(()=>bizSwitchPage('calendar'));await page.locator('#calendarReview').check();await go('2026-11-17');
  assert.equal(await page.locator('#ddCalendar [data-dd-event="x4"]').count(),0,'still gone after a reload');
  assert.deepEqual((await rowsOf()).map(r=>r.id),['x2'],'the other duplicate stays reviewable until deleted');
  if(process.env.SHOT&&width>800){await page.locator('#calendarReview').uncheck();await go('2026-11-05');await page.screenshot({path:process.env.SHOT+'/calendar-1105-normal.png',fullPage:true});await page.locator('#calendarReview').check();await go('2026-11-05');await page.screenshot({path:process.env.SHOT+'/calendar-1105-review-on.png',fullPage:true});await go('2026-11-28');await page.screenshot({path:process.env.SHOT+'/calendar-1128-review-on.png',fullPage:true});}
  // 7) t82u/t83u: the same job a day apart is shown once (the 帳票 row); unrelated rows stay; also for existing rows and a 本地にコピー
  await page.locator('#calendarReview').uncheck();
  await go('2026-11-18');assert.deepEqual((await rowsOf()).map(r=>r.id),[],'Google 合同会社YMD (11/18) is hidden by its 請求書 on 11/19');
  if(process.env.SHOT_T82&&width>800)await page.screenshot({path:process.env.SHOT_T82+'/calendar-1118-after-'+width+'.png'});
  await go('2026-11-19');assert.deepEqual((await rowsOf()).map(r=>r.id).sort(),['i1','y1'],'the 請求書 and the unrelated 岩崎 公子 event stay');
  await go('2026-11-12');assert.deepEqual((await rowsOf()).map(r=>r.id),['o1'],'受注 紙園設計 (11/12) is hidden by the separately made 請求書');
  await go('2026-11-13');assert.deepEqual((await rowsOf()).map(r=>[r.id,r.tag]),[['si','請求書']]);
  if(width>800){for(const d of ['2026-11-12','2026-11-18'])assert.equal(await page.locator(`#ddCalendar [data-dd-day="${d}"] .calEvent`,{hasText:/YMD|紙園/}).count(),0,d+' month cell shows no duplicate chip');
   assert.equal(await page.locator('#ddCalendar [data-dd-day="2026-11-19"] .calEvent',{hasText:'YMD'}).count(),1);}
  await page.locator('#calendarReview').check();await go('2026-11-18');
  assert.match(await page.locator('#ddCalendar .dd-day-list').innerText(),/帳票の日程と重複（Google）/);
  await go('2026-11-12');assert.match(await page.locator('#ddCalendar .dd-day-list').innerText(),/請求書・領収書の日程と重複（受注）/);
  // a 本地にコピー copy of the Google event: hidden the same way (the original stays hidden as copied)
  await page.evaluate(()=>bizCopyGoogleEventsToLocal(['y2']));await page.locator('#calendarReview').uncheck();await go('2026-11-18');
  assert.deepEqual((await rowsOf()).map(r=>r.id),[],'the 本地 copy of the duplicate is not shown either');
  const kept=await page.evaluate(()=>JSON.parse(localStorage.getItem('tsukinowa_business_v1')).calendar.filter(e=>['y2','so'].includes(e.id)||e.copyOf==='y2').map(e=>[e.id===e.copyOf?'':e.copyOf?'copy':e.id,!!e.dismissedAt,!!e.deletedAt]));
  assert.deepEqual(kept.sort(),[['copy',false,false],['so',false,false],['y2',false,false]],'display only: rows are kept and nothing is flagged');
  if(process.env.SHOT_T82&&width>800){await go('2026-11-19');await page.screenshot({path:process.env.SHOT_T82+'/calendar-nov-after-'+width+'.png'});}
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('calendar duplicates / tags / dismiss browser tests passed');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
