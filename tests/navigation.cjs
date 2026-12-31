// Real navigation clicks, including a late Google script that must not reset the page.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const oldCache='tsukinowa-pwa-monthly-calendar-20260930-1';
let serveOldWorker=false;
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname,file=path.join(root,name==='/'?'index.html':name);
 if(name==='/sw.js'&&serveOldWorker){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(file,'utf8').replace(/const CACHE='[^']+';/,`const CACHE='${oldCache}';`));}
 try{res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':file.endsWith('.json')?'application/json':'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
});
const routes={dashboard:'pageDashboard',calendar:'pageCalendar',estimates:'pageEstimates',chohyo:'pageChohyo',savedDocs:'pageSavedDocs',sales:'pageSales',expenses:'pageExpenses',bank:'pageBank',settings:'pageSettings'};
const mobileRoutes=['calendar','estimates','chohyo','savedDocs'];
const fakeDriver=`window.createTsukinowaFirebaseDriver=async()=>{let cb;return {initialize:async()=>{},observeAuth:f=>{cb=f;f(null);return()=>{};},claims:async u=>u.claims,signIn:async email=>cb({uid:'navigation-test',email,claims:{role:email.startsWith('admin')?'admin':'staff',companyId:'tsukinowa'}}),signOut:async()=>cb(null),listen:(p,m,next)=>{next([],{fromCache:false});return()=>{};},list:async p=>{if(!p.endsWith('/auditLogs'))return [];window.__auditReads=(window.__auditReads||0)+1;return [{id:'synthetic-audit',timestamp:'2026-12-01T00:00:00Z',userId:'test',entityType:'documents',action:'test'}];}}};`;
async function checkPage(page,route){
 assert.deepEqual(await page.locator('.app-page.active').evaluateAll(xs=>xs.map(x=>x.id)),[routes[route]]);
 assert.deepEqual(await page.locator('#bizNav button.active').evaluateAll(xs=>xs.map(x=>x.dataset.page)),[route]);
 assert(await page.locator('#'+routes[route]).isVisible());
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true});
 try{
  for(const width of [1280,390])for(const role of ['admin','staff']){
   const context=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390,serviceWorkers:'block'});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
await require("./legacy-ui.cjs").showParked(page);
   await context.route('https://**/*',r=>r.fulfill({body:''}));
   await context.route('**/js/firebase-driver.js',r=>r.fulfill({contentType:'text/javascript',body:fakeDriver}));
   await context.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',authDomain:'test.firebaseapp.com',projectId:'test',appId:'test'}}}));
   await page.goto(base);
   await page.locator('#cloudStatus').filter({hasText:'未ログイン'}).waitFor({state:'attached'});
   await page.evaluate(()=>bizSwitchPage('bank'));assert.match(await page.locator('#bankRows').innerText(),/ログイン/);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.evaluate(()=>bizSwitchPage('calendar'));
   await page.locator('#bizCloudAccountButton').click();
   await page.locator('#cloudEmail').fill(role+'@example.com');await page.locator('#cloudPassword').fill('test');await page.locator('#cloudLogin').click();
   await page.locator('#coreSyncStatus').filter({hasText:'クラウド同期済'}).waitFor({state:'attached'});
   await page.locator('#cloudDialog').press('Escape');
   if(role==='admin'){
    const rendered=await page.evaluate(()=>{
     const previous=collectFormState();
     const preview='<img data-injected="preview" src="data:,">';
     applyFormState({...previous,docType:'invoice',items:[
      {content:'テスト',qty:'1" data-injected="quantity',price:'100" data-injected="price'},
      {content:'テスト',qty:preview,price:100}
     ]});
     const result={
      injected:[...document.querySelectorAll('[data-injected]')].map(el=>el.dataset.injected),
      preview:document.querySelectorAll('#invItems .c2')[1].textContent
     };
     applyFormState(previous);
     return result;
    });
    assert.deepEqual(rendered.injected,[]);
    assert.equal(rendered.preview,'<img data-injected="preview" src="data:,">');
    console.log(`PASS ${width}px: saved document numbers cannot inject HTML into editor or preview`);
   }
   if(role==='admin'&&width===1280){await page.locator('#bizNav [data-page="dashboard"]').click();await page.getByRole('button',{name:'年度',exact:true}).click();assert.equal(await page.locator('#homePeriodMode').inputValue(),'year');await page.getByRole('button',{name:'決算・エクスポート',exact:true}).click();await page.locator('#homeExportPanel summary').click();const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'年間売上一覧.csv',exact:true}).click();assert.equal((await downloading).suggestedFilename(),'年間売上一覧.csv');assert.equal(await page.evaluate(()=>window.__auditReads||0),0,'daily views and ordinary CSV do not fetch audit history');const backup=page.waitForEvent('download');await page.getByRole('button',{name:'全データバックアップ',exact:true}).click();const output=await backup;assert(output.suggestedFilename().endsWith('.json'));assert.equal(await page.evaluate(()=>window.__auditReads),1,'full backup explicitly fetches audit');assert.equal(JSON.parse(fs.readFileSync(await output.path(),'utf8')).records.auditLogs[0].id,'synthetic-audit');await page.getByRole('button',{name:'月次',exact:true}).click();}
   if(role==='staff'){assert.equal(await page.locator('#cloudExport').isVisible(),false);for(const fn of ['exportBackup','yearEndExport','importBackup']){const dialog=page.waitForEvent('dialog');const attempt=page.evaluate(fn=>window[fn]('年間集計.csv'),fn);const denied=await dialog;assert(denied.message().includes('管理者'));await denied.dismiss();await attempt;}}
   const visibleRoutes=role==='staff'?mobileRoutes:width===390?['dashboard',...mobileRoutes,'bank']:Object.keys(routes);const allowed=visibleRoutes;
   assert.equal(await page.locator('#pageMonthly,#bizNav [data-page="monthly"],#pageProjects,#pageSuppliers,#supplierNav,#bizNav [data-page="projects"],#bizNav [data-page="suppliers"]').count(),0);
   const before=await page.evaluate(()=>JSON.stringify({business:bizState,history:loadConfirmedHistory()}));
   for(const route of allowed){
    const button=page.locator(`#bizNav button[data-page="${route}"]`);
    await button.click();await checkPage(page,route);
    // Go back to the calendar between routes, exercising the reported transition.
    await page.locator('#bizNav [data-page="calendar"]').click();await checkPage(page,'calendar');
   }
   await page.locator('#bizNav [data-page="estimates"]').focus();await page.keyboard.press('Enter');await checkPage(page,'estimates');
   if(width===390||role==='staff')for(const route of Object.keys(routes).filter(r=>!visibleRoutes.includes(r)))assert.equal(await page.locator(`#bizNav [data-page="${route}"]`).isVisible(),false);
   assert.equal(await page.evaluate(()=>JSON.stringify({business:bizState,history:loadConfirmedHistory()})),before);
   assert.deepEqual(errors,[]);console.log(`PASS ${width}px ${role}: navigation clicks, active page/state, keyboard, existing visibility and unchanged business data`);
   await context.close();
  }
  for(const width of [1280,390])for(const query of ['', '?page=estimates']){
   const context=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390,serviceWorkers:'block'});
   await context.route('https://**/*',r=>r.fulfill({body:''}));
   let release;const gate=new Promise(r=>release=r);
   await context.route('https://accounts.google.com/gsi/client',async r=>{await gate;await r.fulfill({body:''});});
   await context.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false}}));
   const page=await context.newPage();await page.goto(base+query,{waitUntil:'domcontentloaded'});
await require("./legacy-ui.cjs").showParked(page);
   if(query){await page.locator('#pageEstimates').waitFor({state:'visible'});}else{
    await page.locator('#bizNav [data-page="estimates"]').click();
   }
   await checkPage(page,'estimates');
   release();await page.waitForLoadState('load');await page.waitForTimeout(400);
   await checkPage(page,'estimates');
   console.log(`PASS ${width}px delayed Google load preserves ${query?'deep link':'clicked navigation'}`);
   await context.close();
  }
  // Exercise an installed PWA's real worker upgrade and subsequent offline navigation.
  serveOldWorker=true;
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await context.route('https://**/*',r=>r.fulfill({body:''}));
  await context.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false}}));
  const page=await context.newPage();await page.goto(base);
await require("./legacy-ui.cjs").showParked(page);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert((await page.evaluate(()=>caches.keys())).includes(oldCache));
  await page.evaluate(()=>localStorage.setItem('tsukinowa_navigation_preserved','keep'));
  await page.reload();
  serveOldWorker=false;
  const reload=page.waitForEvent('load');
  await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
  await reload;
  const newCache=fs.readFileSync(path.join(root,'sw.js'),'utf8').match(/const CACHE='([^']+)'/)[1];
  await page.waitForFunction(async key=>(await caches.keys()).includes(key),newCache);
  assert.equal((await page.evaluate(()=>caches.keys())).includes(oldCache),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_navigation_preserved')),'keep');
  assert.equal(await page.evaluate(async key=>{const c=await caches.open(key);return (await c.match(new URL('./index.html',location.href).href)).text();},newCache),fs.readFileSync(path.join(root,'index.html'),'utf8'));
  await context.setOffline(true);await page.reload();
  for(const route of mobileRoutes){await page.locator(`#bizNav [data-page="${route}"]`).click();await checkPage(page,route);}
  assert.equal(await page.evaluate(()=>localStorage.getItem('tsukinowa_navigation_preserved')),'keep');
  console.log('PASS installed PWA worker upgrade, old cache cleanup, current cached HTML, offline navigation and storage preservation');
  await context.close();
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
