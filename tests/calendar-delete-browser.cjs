// t85u 日程の削除 (local mode, synthetic data): every event except 請求書/領収書 events has 削除 in the day list (and in the event
// detail); a centered confirm dialog comes first (キャンセル writes nothing); a deleted event never comes back after a reload or a Google
// re-import; deleting a 本地にコピー copy hides its Google original too; 請求書/領収書 events are refused by the delete functions as well.
// 帳票・見積・売上・入金 are never changed. Screenshots: SHOT_T85=<dir>.
const assert=require('node:assert/strict'),F=require('./calendar-dedupe-fixture.cjs');
const server=F.serve(require('node:path').resolve(__dirname,'..'));
const shot=process.env.SHOT_T85;
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1440,1024,390]){
  const {page,errors}=await F.open(browser,server.address().port,{width});
  const go=async d=>{await page.evaluate(()=>{const m=document.getElementById('calendarMonth');m.value='2026-11';m.dispatchEvent(new Event('change'));});await page.locator(`#ddCalendar [data-dd-day="${d}"]`).click();if(await page.locator('#ddLocalEvent[open]').count())await page.locator('#ddLeCancel').click();};
  const rows=()=>page.$$eval('#ddCalendar .dd-day-item',r=>r.map(x=>[x.dataset.ddEvent,x.querySelector('.dd-src').textContent,!!x.querySelector('[data-dd-dismiss]')]));
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tsukinowa_business_v1')).calendar);
  const docs=()=>page.evaluate(()=>JSON.stringify({h:localStorage.getItem('tsukinowa_chohyo_confirmed_history_v1'),b:(({calendar,audit,...rest})=>Object.fromEntries(Object.entries(rest).sort()))(JSON.parse(localStorage.getItem('tsukinowa_business_v1')))}));
  const keep=await docs();
  // 1) 削除 per source: Google, 帳票・受注, 本地 yes; 請求書 no
  await go('2026-11-26');
  assert.deepEqual((await rows()).sort(),[['gd','Google',true],['iv','請求書',false],['l1','本地',true],['od','帳票・受注',true]].sort());
  await go('2026-11-17');assert.deepEqual((await rows()).map(r=>r[2]),[false,false,false],'請求書 / 請求書 / 領収書: no 削除');
  await go('2026-11-26');if(shot)await page.screenshot({path:`${shot}/day-panel-${width}.png`,fullPage:width<=500});
  // event detail (開く): 削除 for Google, none for 請求書
  await page.locator('#ddCalendar [data-dd-open="iv"]').click();assert.equal(await page.locator('#eventDeleteButton').isVisible(),false,'no 削除 in the 請求書 detail');await page.evaluate(()=>closeEventModal());
  await page.locator('#ddCalendar [data-dd-open="gd"]').click();assert.equal(await page.locator('#eventDeleteButton').isVisible(),true,'削除 in the Google detail');await page.evaluate(()=>closeEventModal());
  // 2) confirm dialog: centered; キャンセル writes nothing
  const before=JSON.stringify(await stored());
  await page.locator('#ddCalendar [data-dd-dismiss="gd"]').click();
  const dlg=page.locator('#ddCalDelete[open]');await dlg.waitFor();
  const box=await dlg.boundingBox(),vp=page.viewportSize();
  assert.ok(Math.abs(box.x+box.width/2-vp.width/2)<=2&&Math.abs(box.y+box.height/2-vp.height/2)<=2,'centered '+JSON.stringify(box));
  assert.ok(box.x>=0&&box.x+box.width<=vp.width,'fits the viewport');
  const text=await dlg.innerText();assert.match(text,/佐藤様 現地調査 打合せ/);assert.match(text,/Googleカレンダー側の予定は変更・削除されません/);assert.match(text,/帳票・見積・売上・入金は削除されません/);
  if(shot)await page.screenshot({path:`${shot}/confirm-${width}.png`});
  await page.locator('#ddCalDelete [data-dd-del-cancel]').click();assert.equal(await page.locator('#ddCalDelete[open]').count(),0);
  assert.equal(JSON.stringify(await stored()),before,'キャンセル: nothing written');assert.equal((await rows()).length,4);
  // Escape also cancels
  await page.locator('#ddCalendar [data-dd-dismiss="gd"]').click();await dlg.waitFor();await page.keyboard.press('Escape');assert.equal(await page.locator('#ddCalDelete[open]').count(),0);assert.equal(JSON.stringify(await stored()),before);
  // 3) delete Google, 受注 and 本地 (the 本地 one from its edit dialog)
  await page.locator('#ddCalendar [data-dd-dismiss="gd"]').click();await page.locator('#ddCalDelete [data-dd-del-ok]').click();
  await page.waitForFunction(()=>!document.querySelector('#ddCalendar [data-dd-event="gd"]'));
  await page.locator('#ddCalendar [data-dd-dismiss="od"]').click();assert.match(await dlg.innerText(),/見積・案件・見積書は削除・変更されません/);await page.locator('#ddCalDelete [data-dd-del-ok]').click();
  await page.waitForFunction(()=>!document.querySelector('#ddCalendar [data-dd-event="od"]'));
  await page.locator('#ddCalendar [data-dd-edit="l1"]').click();await page.locator('#ddLeDelete').click();await page.locator('#ddCalDelete[open] [data-dd-del-ok]').click();
  await page.waitForFunction(()=>!document.querySelector('#ddCalendar [data-dd-event="l1"]'));
  assert.deepEqual((await rows()).map(r=>r[0]),['iv'],'only the 請求書 event is left');
  let s=await stored();const by=id=>s.find(e=>e.id===id);
  assert.match(by('gd').dismissReason,/日程から削除（Google）/);assert.match(by('od').dismissReason,/日程から削除（帳票・受注）/);assert.ok(by('l1').deletedAt);
  assert.ok(by('gd').title&&by('od').title,'rows are kept (flags only)');
  // 4) 本地にコピー → delete the copy: neither the copy nor the Google original is shown
  await page.evaluate(()=>bizCopyGoogleEventsToLocal(['o1']));await go('2026-11-12');
  const copy=(await stored()).find(e=>e.copyOf==='o1');assert.deepEqual((await rows()).map(r=>r.slice(0,2)),[[copy.id,'本地']]);
  await page.locator(`#ddCalendar [data-dd-dismiss="${copy.id}"]`).click();assert.match(await dlg.innerText(),/元のGoogle日程も日程画面には表示されなくなります/);await page.locator('#ddCalDelete [data-dd-del-ok]').click();
  await page.waitForFunction(id=>!document.querySelector(`#ddCalendar [data-dd-event="${id}"]`),copy.id);assert.deepEqual(await rows(),[]);
  // 5) logic level: 請求書/領収書 refused by the delete functions, nothing written
  s=JSON.stringify(await stored());
  for(const id of ['iv','r5','m1']){
   assert.match(await page.evaluate(id=>bizCalendarDelete(id).then(()=>'deleted',e=>e.message),id),/請求書・領収書の日程は削除できません/);
   assert.match(await page.evaluate(id=>bizDismissCalendarEvent(id,'x').then(()=>'deleted',e=>e.message),id),/請求書・領収書の日程は削除できません/);}
  assert.equal(JSON.stringify(await stored()),s);
  // 6) never comes back: Google re-import of the deleted event, then a reload
  await page.evaluate(()=>bizGoogleMergeEvent({id:'g_primary_ggd',googleEventId:'ggd',googleCalendarId:'primary',date:'2026-11-26',start:'2026-11-26',end:'2026-11-26',title:'佐藤様 現地調査 打合せ（更新）',source:'google'}));
  await go('2026-11-26');assert.deepEqual((await rows()).map(r=>r[0]),['iv']);
  assert.equal((await stored()).filter(e=>e.googleEventId==='ggd').length,1,'updated in place, no second row');
  await page.reload();await page.evaluate(()=>bizSwitchPage('calendar'));await go('2026-11-26');assert.deepEqual((await rows()).map(r=>r[0]),['iv'],'after a reload');
  await go('2026-11-12');assert.deepEqual(await rows(),[],'copy and original stay hidden after a reload');
  await page.locator('#calendarReview').check();await go('2026-11-26');assert.equal(await page.locator('#ddCalendar [data-dd-event="gd"],#ddCalendar [data-dd-event="od"]').count(),0,'not in 非表示・要確認 either');
  assert.equal(await docs(),keep,'保存帳票, 見積, 売上, 入金 unchanged');
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS 日程の削除 (1440/1024/390): 削除 on Google/受注/本地/コピー only, centered confirm, cancel writes nothing, never returns after reload/re-import, 請求書/領収書 refused in UI and logic');
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
