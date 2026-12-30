// B/C (t93): a 本地予定 saved while the sync is failing (Firestore resource-exhausted) must not be created again by every further 保存 click,
// a 本地にコピー repeated while the first copy is still queued must not make a second copy, a 売上 command waiting in the outbox is announced
// (not offered again), a quota error is not a permanent refusal, and a double-click on a day cell that already has events opens 本地予定を登録.
const {start,assert}=require('./emulator-ui-harness.cjs');
(async()=>{
 const h=await start();
 try{
 for(const width of [1440,1024]){
  await h.env.clearFirestore();const page=await h.login(width);
  const local=title=>h.records(page,'calendarLinks').then(rs=>rs.filter(r=>r.source==='local'&&!r.deletedAt&&r.title===title));
  await page.evaluate(()=>bizSwitchPage('calendar'));
  // ---- B: quota failure, 保存 clicked three times
  await page.evaluate(()=>{window.__quota=true;});
  await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();
  await page.locator('#ddLeDate').fill('2026-12-02');await page.locator('#ddLeTitle').fill('戊山様 クロス張替 テスト');
  for(let i=0;i<3;i++){await page.locator('#ddLeSave').click();await page.waitForFunction(()=>/resource-exhausted|Quota|未同期|同期/.test(document.getElementById('ddLeError').textContent)&&!document.getElementById('ddLeSave').disabled);}
  assert.ok(await page.locator('#ddLocalEvent').evaluate(d=>d.open),'dialog stays open while unsynced');
  let queue=await page.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().map(x=>({type:x.command.type,id:x.command.event?.id,blocked:!!x.blocked})));
  assert.equal(new Set(queue.map(q=>q.id)).size,1,width+': every 保存 click targets the same event id: '+JSON.stringify(queue));
  assert.ok(queue.every(q=>!q.blocked),'a quota error does not block the outbox for good');
  await page.evaluate(()=>{window.__quota=false;});assert.equal(await page.evaluate(()=>TsukinowaBusinessUI.getSync().recoveryStatus().mode),'quota');await page.evaluate(()=>TsukinowaBusinessUI.getSync().retryBlocked());await h.drain(page);
  assert.equal((await local('戊山様 クロス張替 テスト')).length,1,width+': exactly one event after recovery');
  await page.locator('#ddLeSave').click();await page.waitForFunction(()=>!document.getElementById('ddLocalEvent').open);
  assert.equal((await local('戊山様 クロス張替 テスト')).length,1,'saving the open dialog again does not duplicate');
  // ---- B: 本地にコピー repeated while the first copy is queued
  await page.evaluate(async()=>{await TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient()).execute({type:'migrateRecord',collection:'calendarLinks',id:'g_orig',payload:{id:'g_orig',source:'google',date:'2026-12-01',start:'2026-12-01',end:'2026-12-02',title:'小野田 コピー元',googleEventId:'gorig',calendarId:'x',googleCalendarId:'x'},operationId:crypto.randomUUID()});});
  await page.waitForFunction(()=>bizState.calendar.some(e=>e.id==='g_orig'));
  await page.evaluate(()=>{window.__quota=true;});
  for(let i=0;i<3;i++)await page.evaluate(()=>bizCopyGoogleEventsToLocal(['g_orig']).catch(()=>{}));
  await page.evaluate(()=>{window.__quota=false;});assert.equal(await page.evaluate(()=>TsukinowaBusinessUI.getSync().recoveryStatus().mode),'quota');await page.evaluate(()=>TsukinowaBusinessUI.getSync().retryBlocked());await h.drain(page);
  const copies=(await h.records(page,'calendarLinks')).filter(r=>r.copyOf==='g_orig'&&!r.deletedAt);assert.equal(copies.length,1,width+': one local copy only');
  // ---- 売上 waiting behind a refused command: announced, not offered again, queued once
  await page.evaluate(()=>{TsukinowaBusinessUI.getSync().enqueue({type:'importBank',bank:{bankTxnId:'bad',bankAccount:'x',bankTransactionDate:'2026-11-01',description:'x',incoming:0,outgoing:0,amount:0,balance:'',status:'未照合',occurrence:1},operationId:crypto.randomUUID()});});
  await page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().some(x=>x.blocked));
  await page.evaluate(()=>bizSwitchPage('calendar'));await page.locator('#pageCalendar button',{hasText:'＋ 本地予定'}).first().click();
  await page.locator('#ddLeDate').fill('2026-12-03');await page.locator('#ddLeTitle').fill('売上つき予定 テスト');await page.locator('#ddLeSaleOn').check();await page.locator('#ddLsContent').fill('クロス');await page.locator('#ddLsAmount').fill('10000');
  await page.locator('#ddLeSave').click();await page.waitForFunction(()=>/売上・入金は同期待ち/.test(document.getElementById('ddLeError').textContent));
  assert.equal(await page.locator('#ddLeSaleToggle').isHidden(),true,'売上 is not offered again');
  await page.locator('#ddLeSave').click();await page.waitForTimeout(500);
  const sales=await page.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().filter(x=>x.command.type==='registerCalendarSale').length);assert.equal(sales,1,'one 売上 command in the outbox');
  assert.equal((await local('売上つき予定 テスト')).length,1);
  assert.equal(await page.locator('#ddLocalEvent').evaluate(d=>d.open),false,'the second 保存 saves the same event again and closes');
  // ---- C: double-click on a day cell that already has events
  await page.evaluate(()=>{document.getElementById('calendarMonth').value='2026-12';document.getElementById('calendarMonth').dispatchEvent(new Event('change',{bubbles:true}));});
  const cell=page.locator('#ddCalendar [data-dd-day="2026-12-02"]');assert.notEqual(await cell.getAttribute('data-dd-count'),'0');
  await cell.click();assert.equal(await page.locator('#ddLocalEvent').evaluate(d=>d.open),false,'a single click on a day with events still only selects it');
  await page.locator('#ddCalendar [data-dd-day="2026-12-02"]').dblclick();
  await page.waitForFunction(()=>document.getElementById('ddLocalEvent').open);assert.equal(await page.locator('#ddLeDate').inputValue(),'2026-12-02');assert.equal(await page.locator('#ddLeTitle').inputValue(),'');
  await page.locator('#ddLeCancel').click();
  const chip=page.locator('#ddCalendar [data-dd-day="2026-12-02"] .calEvent').first();if(await chip.count()){await chip.dblclick();await page.waitForFunction(()=>document.getElementById('ddLocalEvent').open);assert.equal(await page.locator('#ddLeDate').inputValue(),'2026-12-02','double-click on a chip');await page.locator('#ddLeCancel').click();}
  await page.context().close();console.log('PASS '+width+'px: one event per 保存 under resource-exhausted, one copy, 売上 announced once, double-click opens a new event on a day with events');
 }
 assert.deepEqual(h.errors,[]);
 }finally{await h.stop();}
})().catch(e=>{console.error(e);process.exitCode=1;});
