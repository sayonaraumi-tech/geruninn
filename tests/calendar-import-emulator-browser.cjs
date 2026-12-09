// 本地予定 → 日程売上（現金）→ 取消 → 予定削除, real browser UI + real Firestore emulator + repo firestore.rules (admin, cloud).
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 const a=await import('/sdk/firebase-app.js'),f=await import('/sdk/firebase-firestore.js');let db,cb;
 return {initialize:async()=>{},observeAuth:next=>{cb=next;next(null);return()=>{}},claims:async u=>u.claims,
 signIn:async email=>{const role=email.startsWith('admin')?'admin':'staff';db=f.getFirestore(a.initializeApp({projectId:'demo-tsukinowa'},crypto.randomUUID()));f.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'ui-'+role,role,companyId:'tsukinowa'}});await cb({uid:'ui-'+role,email,claims:{role,companyId:'tsukinowa'}})},signOut:async()=>cb(null),
 listen:(p,m,next,error)=>f.onSnapshot(m?f.collection(db,p):f.doc(db,p),{includeMetadataChanges:true},s=>next(m?s.docs.map(d=>({id:d.id,...d.data()})):s.exists()?{id:s.id,...s.data()}:null,{fromCache:s.metadata.fromCache}),error),
 list:async p=>(await f.getDocsFromServer(f.collection(db,p))).docs.map(d=>({id:d.id,...d.data()})),
 transaction:fn=>f.runTransaction(db,tx=>fn({get:async p=>{const s=await tx.get(f.doc(db,p));return s.exists()?s.data():null},set:(p,v)=>tx.set(f.doc(db,p),v),delete:p=>tx.delete(f.doc(db,p))})),timestamp:f.serverTimestamp,
 digest:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')};};`;
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;try{
 if(pathname==='/firebase-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',projectId:'demo-tsukinowa',authDomain:'test',appId:'test'}}));}
 if(pathname==='/js/firebase-driver.js'){res.setHeader('Content-Type','text/javascript');return res.end(driver);}
 if(pathname.startsWith('/sdk/')){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(path.join(root,'node_modules/firebase',path.basename(pathname)),'utf8').replaceAll('https://www.gstatic.com/firebasejs/12.19.0/','/sdk/'));}
 const file=path.join(root,pathname==='/'?'index.html':pathname);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(file));
 }catch{res.statusCode=404;res.end();}});
(async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-tsukinowa',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});await env.clearFirestore();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true}),errors=[];
 try{
 // Google: 45 events over 2025-01 … 2026-10 (3 pages worth would be too slow; 2 pages), event "gev5" also exists in Firestore under a legacy id.
 const google=Array.from({length:45},(_,n)=>{const month=1+n%22,y=2025+Math.floor((month-1)/12),m=((month-1)%12)+1,date=`${y}-${String(m).padStart(2,'0')}-${String(10+n%15).padStart(2,'0')}`;return {id:'gev'+n,summary:'試験顧客'+n+'｜クロス張替｜'+(10000+n),start:{date},end:{date},updated:'2026-11-01T00:00:00Z'};});
 let tombstone=false;const requests=[],alerts=[];
 const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),p=await ctx.newPage();await require("./legacy-ui.cjs").showParked(p);
 p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{if(d.type()==='alert')alerts.push(d.message());d.type()==='confirm'?d.accept():d.type()==='prompt'?d.accept(''):d.dismiss();});
 await p.route('https://**/*',r=>r.fulfill({body:''}));
 await p.route('https://accounts.google.com/**',r=>r.fulfill({contentType:'text/javascript',body:`window.google={accounts:{oauth2:{hasGrantedAllScopes:(r,...s)=>s.every(x=>r.scope.split(' ').includes(x)),initTokenClient:config=>({requestAccessToken(){this.callback({access_token:'test-token',expires_in:3600,scope:config.scope})}})}}};`}));
 await p.route('https://www.googleapis.com/**',route=>{const u=new URL(route.request().url());requests.push(u);
  if(u.pathname.endsWith('/calendarList'))return route.fulfill({json:{items:[{id:'shared@example.com',summary:'月輪合同会社 業務システム',accessRole:'writer'}]}});
  if(u.pathname.endsWith('/events')){
   if(tombstone)return route.fulfill({json:{items:[{id:'gev7',status:'cancelled',updated:'2026-11-29T00:00:00Z'}]}});
   const max=Date.parse(u.searchParams.get('timeMax')),min=Date.parse(u.searchParams.get('timeMin'));const inRange=google.filter(g=>Date.parse(g.start.date+'T00:00:00+09:00')>=min&&Date.parse(g.start.date+'T00:00:00+09:00')<max);
   return route.fulfill({json:u.searchParams.has('pageToken')?{items:inRange.slice(20)}:{items:inRange.slice(0,20),...(inRange.length>20?{nextPageToken:'p2'}:{})}});}
  return route.fulfill({json:{}});});
 await p.goto(base);await p.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await p.locator('#bizCloudAccountButton').click();await p.locator('#cloudEmail').fill('admin@example.com');await p.locator('#cloudPassword').fill('password');await p.locator('#cloudLogin').click();await p.waitForFunction(()=>document.getElementById('coreSyncStatus').textContent==='クラウド同期済');await p.getByRole('button',{name:'閉じる',exact:true}).click();
 const queue=()=>p.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().map(x=>({type:x.command.type,error:x.error||'',blocked:!!x.blocked})));
 const drained=(t=120000)=>p.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0,null,{timeout:t});
 await p.evaluate(()=>bizSwitchPage('calendar'));

 // ---- A. 削除済みの日程です: nothing may stay in the outbox ----
 await p.locator('#pageCalendar .biz-title button:has-text("＋ 本地予定")').click();
 await p.fill('#ddLeDate','2026-10-01');await p.fill('#ddLeTitle','試験 削除済み');await p.locator('#ddLeSave').click();
 await p.waitForFunction(()=>!document.getElementById('ddLocalEvent').open,null,{timeout:15000});
 const id=await p.evaluate(()=>bizState.calendar.find(e=>e.title==='試験 削除済み').id);
 await p.locator('#calendarMonth').fill('2026-10');await p.locator('#calendarMonth').dispatchEvent('change');await p.locator('#ddCalendar [data-dd-day="2026-10-01"]').click();
 await p.locator('#ddCalendar [data-dd-edit="'+id+'"]').click();await p.locator('#ddLeDelete').click();await p.locator('#ddCalDelete[open] [data-dd-del-ok]').click();
 await p.waitForFunction(()=>!document.getElementById('ddLocalEvent').open,null,{timeout:15000});await drained(15000);
 // two more deletes and an edit of the deleted event (what the user's outbox held: 未同期 3件)
 await p.evaluate(id=>{const q=TsukinowaBusinessUI.enqueue;q({type:'calendarLocal',action:'delete',event:{id}});q({type:'calendarLocal',action:'save',event:{id,title:'削除後の編集',date:'2026-10-01'}});q({type:'calendarLocal',action:'delete',event:{id}});},id);
 await drained(20000);
 assert.deepEqual(await queue(),[],'no permanent 未同期');
 assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.includes('_superseded_'))),true,'the refused edit is kept on the device');
 assert.match(alerts.join('|'),/すでに削除された日程への変更 1件/);
 assert.equal(await p.evaluate(()=>document.getElementById('coreSyncStatus').textContent),'クラウド同期済','header is back to 同期済');
 await env.withSecurityRulesDisabled(async c=>{const l=(await c.firestore().doc('companies/tsukinowa/calendarLinks/'+id).get()).data();assert.ok(l.payload.deletedAt);assert.equal(l.payload.title,'試験 削除済み','the refused edit never reached the record');});

 // ---- B. import: legacy row, range import, never delete ----
 await p.evaluate(()=>TsukinowaBusinessUI.enqueue({type:'migrateRecord',collection:'calendarLinks',id:'legacy_gev5',payload:{id:'legacy_gev5',googleEventId:'gev5',googleCalendarId:'shared@example.com',calendarId:'shared@example.com',source:'google',date:'2025-06-10',start:'2025-06-10',end:'2025-06-10',title:'旧データのまま',originalTitle:'旧データのまま'}}));
 await drained(15000);await p.waitForFunction(()=>bizState.calendar.some(e=>e.id==='legacy_gev5'),null,{timeout:10000});
 // Google Calendar 連携 (import UI) removed 2026-12-09: no import controls; the 45 events stand for events an earlier Google sync stored.
 assert.equal(await p.locator('#googleCalendarImport, #googleCalendarSync, #calendarImportFrom, #googleCalendarConnect').count(),0,'no Google import controls');
 await p.evaluate(events=>{for(const g of events)bizGoogleMergeEvent(g);},google.map(g=>({id:'g_shared_'+g.id,googleEventId:g.id,googleCalendarId:'shared@example.com',date:g.start.date,start:g.start.date,end:g.end.date,title:g.summary,originalTitle:g.summary,updated:g.updated,source:'google'})));
 assert.equal(requests.filter(u=>u.hostname.endsWith('googleapis.com')||u.hostname==='accounts.google.com').length,0,'no request to Google');
 await drained();assert.deepEqual(await queue(),[]);
 // the app's own list (what the 日程 page renders) converges on all 45 events
 await p.waitForFunction(()=>bizState.calendar.filter(e=>e.googleEventId).length===45,null,{timeout:20000});
 const rows=await p.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('calendarLinks')).map(r=>({id:r.id,g:r.payload.googleEventId,title:r.payload.title,d:r.payload.date,del:r.payload.deletedAt||''})));
 const imported=rows.filter(r=>r.g);assert.equal(imported.length,45,'all 45 Google events are in the app');assert.equal(new Set(imported.map(r=>r.g)).size,45,'no duplicates');
 assert.equal(rows.filter(r=>r.g==='gev5').length,1,'the legacy row is updated, not duplicated');assert.equal(rows.find(r=>r.g==='gev5').id,'legacy_gev5');
 assert.equal(rows.some(r=>r.del&&r.g),false,'import deletes nothing');
 // past months are now visible in the 日程 page
 await p.locator('#calendarMonth').fill('2025-03');await p.locator('#calendarMonth').dispatchEvent('change');
 const shown=await p.evaluate(()=>bizCalendarVisibleRows().map(e=>e.googleEventId));const expected=google.filter(g=>g.start.date.startsWith('2025-03')).map(g=>g.id);
 assert.ok(expected.length>0&&expected.every(x=>shown.includes(x)),'2025-03 shows its events: '+shown+' vs '+expected);
 assert.match(await p.locator('#ddCalendar').innerText(),/試験顧客/,'the month grid itself shows the imported past events');
 await p.locator('#calendarMonth').fill('2026-10');await p.locator('#calendarMonth').dispatchEvent('change');
 assert.ok((await p.evaluate(()=>bizCalendarVisibleRows().length))>0,'2026-10 shows its events');
 // An earlier Google sync reported gev7 cancelled: everything stays, only gev7 is flagged (never deleted, never hidden by deletion)
 await p.evaluate(()=>{const g=bizState.calendar.find(e=>e.googleEventId==='gev7');bizGoogleMergeEvent({...g,googleStatus:'cancelled'});});await drained();await p.waitForFunction(()=>bizState.calendar.find(e=>e.googleEventId==='gev7')?.googleStatus==='cancelled',null,{timeout:20000});
 const after=await p.evaluate(async()=>(await TsukinowaBusinessUI.getClient().listRecords('calendarLinks')).filter(r=>r.payload.googleEventId).map(r=>({g:r.payload.googleEventId,del:r.payload.deletedAt||'',s:r.payload.googleStatus,title:r.payload.title})));
 assert.equal(after.length,45);assert.ok(after.every(r=>!r.del));assert.equal(after.find(r=>r.g==='gev7').s,'cancelled');assert.equal(after.filter(r=>r.s==='cancelled').length,1);assert.match(after.find(r=>r.g==='gev7').title,/試験顧客7/);
 assert.deepEqual(errors,[]);console.log('calendar import + 削除済み outbox emulator browser test passed');
 }finally{await browser.close();server.close();await env.cleanup();}
})().catch(e=>{console.error(e);process.exit(1);});
