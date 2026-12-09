// 日程 page regression after the Google Calendar 連携 removal (2026-12-09): startup/month preservation, stored (formerly Google-synced)
// events still display, 帳票 saved from a stored event, saved-doc event link, navigation; and no Google API code, UI or request remains.
const {monthText}=require('./calendar-month-ui.cjs');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const http=require('node:http');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
new vm.Script(fs.readFileSync(path.join(root,'sw.js'),'utf8'));
assert(!html.includes('clean_reset_done'));assert(!html.includes('rows.slice(0, 500)'));assert(!html.includes('bizEscape('));
console.log('PASS static syntax and data preservation checks');
const {chromium}=require('playwright');
const server=http.createServer((req,res)=>{const name=new URL(req.url,'http://localhost').pathname;const f=path.join(root,name==='/'?'index.html':name);try{res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':f.endsWith('.html')?'text/html':f.endsWith('.webmanifest')?'application/manifest+json':'image/png');res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end();}});
// Events as an earlier Google sync stored them (source google), including two recurring occurrences with one iCalUID.
const stored=(id,summary,date,extra={})=>({id,googleEventId:id.replace(/^g_shared_/,''),googleCalendarId:'shared@example.com',uid:'same-recurring-uid',date,start:date,end:date,title:summary,originalTitle:summary,source:'google',...extra});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true});
 try{
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],googleRequests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.dismiss());
  await context.addInitScript(events=>{
   if(localStorage.getItem('tsukinowa_business_v1'))return;
   localStorage.setItem('tsukinowa_business_v1',JSON.stringify({calendar:[{id:'kept',title:'有休',date:'2026-09-02',linkedInvoiceId:'formal',officialAmount:123},...events],sales:[{id:'kept-sale',amount:123}],payments:[],expenses:[],bank:[],audit:[],estimates:[],projects:[]}));
   localStorage.setItem('tsukinowa_chohyo_confirmed_history_v1',JSON.stringify([{historyId:'formal',docType:'invoice',customerName:'既存顧客',items:[]} ]));
   localStorage.setItem('tsukinowa_unrelated_preserved','yes');
  },[stored('g_shared_event1','株式会社テスト｜壁紙｜12000','2026-09-10'),stored('g_shared_event2','小野田、genovia浅草1002、68.8米','2026-09-10'),stored('g_shared_event3','株式会社テスト｜壁紙｜12000','2026-09-17')]);
  await page.route('https://cdnjs.cloudflare.com/**',r=>r.fulfill({body:''}));
  await page.route('https://accounts.google.com/**',r=>{googleRequests.push(r.request().url());return r.fulfill({body:''});});
  await page.route('https://www.googleapis.com/**',r=>{googleRequests.push(r.request().url());return r.fulfill({json:{}});});
  await page.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false,companyId:'tsukinowa',firebase:{}}}));
  await page.clock.setFixedTime(new Date('2026-09-15T03:00:00Z'));
  await page.goto(base);await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_unrelated_preserved')),'yes');
  assert.equal(await page.evaluate(()=>loadConfirmedHistory()[0].customerName),'既存顧客');
  await page.evaluate(()=>bizSwitchPage('calendar'));
  assert.equal(await page.locator('#calendarMonth').inputValue(),'2026-09');
  assert.equal(await page.locator('#icsFile, #googleCalendarSelect, #googleCalendarStatus, #googleCalendarReconnect, #googleCalendarSync, #googleCalendarImport, #calendarImportFrom, #googleCalendarEnabled, #ddGooglePanel, #ddLePush').count(),0,'no Google Calendar 連携 / ICS controls');
  for(const name of ['bizGoogleConnect','bizGoogleSyncMonth','bizGoogleImportRange','bizGooglePatchEvent','bizGooglePatchNow','bizGoogleEnabled','importIcsCalendar','parseIcsText'])assert.equal(await page.evaluate(n=>typeof window[n],name),'undefined',name+' removed');
  const preserved=await page.evaluate(()=>JSON.stringify(bizState));
  await page.clock.setFixedTime(new Date('2026-10-01T03:00:00Z'));
  await page.evaluate(()=>bizCalendarCheckMonth());
  assert.equal(await page.locator('#calendarMonth').inputValue(),'2026-10');
  assert.equal(await monthText(page),'','empty month');
  assert.equal(await page.evaluate(()=>JSON.stringify(bizState)),preserved);
  await page.locator('#calendarMonth').fill('2026-09');
  await page.locator('#calendarMonth').dispatchEvent('change');
  assert.match(await monthText(page),/有休/);
  await page.evaluate(()=>bizRefreshAll());
  assert.equal(await page.locator('#calendarMonth').inputValue(),'2026-09');
  // Stored Google-sourced events are kept and shown (history is not migrated or deleted).
  assert.equal(await page.evaluate(()=>bizState.calendar.filter(e=>e.source==='google').length),3);
  assert.equal(await page.evaluate(()=>bizState.calendar.filter(e=>e.uid==='same-recurring-uid').length),3);
  assert.match(await monthText(page),/株式会社テスト/);
  assert.equal(await page.evaluate(()=>bizShouldIgnoreCalendarEvent({title:'現場作業',description:'担当者は有休ですが施工あり'})),false);
  assert.equal(await page.evaluate(()=>parseOnodaEvent(bizState.calendar.find(e=>e.googleEventId==='event2'))[0].qty),68.8);
  // 帳票 saved from a stored event: the document is saved locally and linked; nothing is sent to Google.
  await page.evaluate(()=>{
   const e=bizState.calendar.find(e=>e.googleEventId==='event1');bizLoadDocFromEvent(e,'invoice');
   document.getElementById('customerName').value='正式顧客';items=[{content:'工事',qty:1,price:50000,unit:'式',taxable:true}];recalc();saveConfirmedHistory();
  });
  const snapshot=await page.evaluate(()=>JSON.stringify(loadConfirmedHistory()));
  assert(JSON.parse(snapshot).some(h=>h.customerName==='正式顧客'),'document saved from the stored event');
  await page.evaluate(()=>{bizClearDocLink();openSavedDoc(0);});
  assert(await page.evaluate(()=>!!bizCurrentCalendarId));
  // New blank document must not retain the last invoice's event link.
  await page.evaluate(()=>setDocType('receipt'));assert.equal(await page.evaluate(()=>bizCurrentCalendarId),'');
  await page.reload();await page.waitForTimeout(200);
  assert.equal(await page.locator('#calendarMonth').inputValue(),'2026-10');
  assert(await page.evaluate(()=>bizState.calendar.some(e=>e.id==='kept')));
  assert.equal(await page.evaluate(()=>JSON.stringify(loadConfirmedHistory())),snapshot,'saved documents survive reload');
  for(const name of ['dashboard','calendar','estimates','projects','chohyo','savedDocs','dashboard'])await page.evaluate(n=>bizSwitchPage(n),name);
  assert.deepEqual(googleRequests,[],'no request to Google accounts / APIs');
  assert.deepEqual(errors,[]);
  console.log('PASS',mobile?'mobile':'desktop','startup preservation, stored Google-sourced events kept and shown, 帳票 from a stored event, saved-doc links, navigation, no Google 連携 UI / code / requests');
  await context.close();
 }
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);server.close();process.exitCode=1;});
