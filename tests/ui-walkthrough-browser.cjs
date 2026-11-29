// Interaction walkthrough (local mode, synthetic fixture): on every page, at 1440, 1024 and 390, click every visible button / menu /
// checkbox and change every select, then do the same one level inside each dialog that opens. A control "works" when it produces
// an observable effect: DOM change, a native dialog (confirm/prompt are CANCELLED so nothing is written), a file chooser, a
// download, a page change, a new window, or (form fields) a changed value. Fails on dead controls and page errors.
// Usage: node tests/ui-walkthrough-browser.cjs [outDir]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('./ui-structure-fixture.cjs'),W=require('./ui-walkthrough-lib.cjs');
const root=path.resolve(__dirname,'..'),out=process.argv[2]||'';
const PAGES=['dashboard','calendar','estimates','chohyo','savedDocs','sales','expenses','bank','settings'];
(async()=>{
 const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await F.chromium.launch({headless:true});
 const report={},dead=[],errors=[];
 try{
  for(const width of [1440,1024,390])for(const target of PAGES){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block',isMobile:width<=500,hasTouch:width<=500});const st=W.track(page);
   await page.route('https://**/*',r=>r.fulfill({body:''}));await page.route('**/firebase-config.json',r=>r.fulfill({json:{enabled:false}}));
   await page.clock.setFixedTime(new Date('2026-11-28T03:00:00Z'));
   await page.addInitScript(([b,h])=>{if(!localStorage.getItem('tsukinowa_business_v1')){localStorage.setItem('tsukinowa_business_v1',b);localStorage.setItem('tsukinowa_chohyo_confirmed_history_v1',h);}localStorage.setItem('tsukinowa_ui_theme','blue');},[JSON.stringify(F.business),JSON.stringify(F.history)]);
   await page.goto('http://127.0.0.1:'+server.address().port);await page.evaluate(p=>bizSwitchPage(p),target);
   const rows=await W.walk(page,st,target,width,dead);report[width+' '+target]=rows;errors.push(...st.errors.map(e=>`${width} ${target}: ${e}`));
   console.log(`${width} ${target}: ${rows.length} controls/dialog controls exercised`);await page.close();
  }
 }finally{await browser.close();server.close();}
 if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'walkthrough-local.json'),JSON.stringify({report,dead,errors},null,1));}
 if(dead.length)console.log('NO EFFECT:\n'+dead.join('\n'));if(errors.length)console.log('PAGE ERRORS:\n'+errors.join('\n'));
 assert.deepEqual(errors,[],'no page errors');assert.deepEqual(dead,[],'every control does something');
 console.log('PASS walkthrough (local): every control on 9 pages at 1440, 1024 and 390 has an effect, no page errors');
})().catch(e=>{console.error(e.message||e);process.exit(1);});
