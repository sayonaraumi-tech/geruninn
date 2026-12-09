// Loaded only by the local test runner, never by the production application.
window.testErrors=[];window.addEventListener('error',e=>testErrors.push(e.message));
window.alert=()=>{};
localStorage.setItem('tsukinowa_business_v1',JSON.stringify({calendar:[{id:'kept',title:'有休',date:'2026-09-02',linkedInvoiceId:'formal',officialAmount:123}],sales:[{id:'kept-sale',amount:123}],payments:[],expenses:[],bank:[],audit:[],estimates:[],projects:[]}));
localStorage.setItem('tsukinowa_chohyo_confirmed_history_v1',JSON.stringify([{historyId:'formal',docType:'invoice',customerName:'既存顧客',items:[]}]));
localStorage.setItem('tsukinowa_preserved','yes');
// Google Calendar 連携 removed (2026-12-09): no OAuth/Calendar API is used; this harness now checks that the
// import path is gone and that previously stored Google-sourced events still display and link to saved documents.
const googleRequests=[];
window.fetch=async(url,options={})=>{const u=new URL(url,location.href);if(/googleapis\.com|accounts\.google\.com/.test(u.host))googleRequests.push(u.href);return Response.json({});};
window.addEventListener('load',async()=>{
 const results=[],check=(ok,label)=>{if(!ok)throw new Error(label);results.push('PASS '+label);};
 try{
  check(localStorage.getItem('tsukinowa_preserved')==='yes'&&loadConfirmedHistory()[0].customerName==='既存顧客','existing data survives startup');
  for(const name of ['bizGoogleConnect','bizGoogleSyncMonth','bizGoogleImportRange','bizGooglePatchEvent','bizGooglePatchNow','bizGoogleSelectCalendar','bizGoogleLoadCalendars','importIcsCalendar','parseIcsText'])check(typeof window[name]==='undefined','removed: '+name);
  check(!document.querySelector('#googleCalendarSync, #googleCalendarImport, #googleCalendarSelect, #googleCalendarEnabled, #icsFile'),'no Google import controls');
  bizGoogleMergeEvent({googleEventId:'event1',googleCalendarId:'shared@example.com',title:'株式会社テスト｜壁紙｜12000',date:'2026-09-10',start:'2026-09-10',end:'2026-09-11',source:'google'});
  bizGoogleMergeEvent({googleEventId:'event2',googleCalendarId:'shared@example.com',title:'小野田、genovia浅草1002、68.8米',date:'2026-09-10',start:'2026-09-10',end:'2026-09-11',source:'google'});
  check(bizState.calendar.some(e=>e.id==='kept'),'stored calendar record kept');
  check(!bizShouldIgnoreCalendarEvent({title:'現場作業',description:'担当は有休'}),'filter uses title, not business notes');
  check(parseOnodaEvent(bizState.calendar.find(e=>e.googleEventId==='event2'))[0].qty===68.8,'Onoda parsing unchanged');
  const e=bizState.calendar.find(e=>e.googleEventId==='event1');bizLoadDocFromEvent(e,'invoice');
  document.getElementById('customerName').value='正式顧客';items=[{content:'工事',qty:1,price:50000,unit:'式',taxable:true}];recalc();saveConfirmedHistory();
  bizClearDocLink();openSavedDoc(0);check(!!bizCurrentCalendarId,'saved document restores event link');setDocType('receipt');check(!bizCurrentCalendarId,'new blank document clears stale link');
  for(const page of ['dashboard','calendar','estimates','projects','chohyo','savedDocs','dashboard'])bizSwitchPage(page);
  check(googleRequests.length===0,'no request to Google');
  check(testErrors.length===0,'all page navigation without runtime errors');
  results.push('ALL CHECKS PASSED');
 }catch(e){results.push('FAIL '+e.stack);}
 const report=document.createElement('pre');report.id='test-results';report.style='position:fixed;inset:0;z-index:999999;background:white;color:black;overflow:auto;padding:20px;white-space:pre-wrap';report.textContent=results.join('\n');document.body.append(report);
});
