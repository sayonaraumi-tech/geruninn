// Shared harness for the emulator UI regression tests (real Firestore emulator + repo rules; only Authentication is a test adapter).
// window.__reads / __listCalls / __writes count Firestore document reads, collection listings and writes.
// window.__quota=true makes every Firestore transaction fail with resource-exhausted (the sync-failure scenario); window.__writes counts document writes.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const root=path.join(__dirname,'..');
const driver=`window.createTsukinowaFirebaseDriver=async()=>{
 const a=await import('/sdk/firebase-app.js'),f=await import('/sdk/firebase-firestore.js');let db,cb;
 return {initialize:async()=>{},observeAuth:next=>{cb=next;next(null);return()=>{}},claims:async u=>u.claims,
 signIn:async email=>{const role=email.startsWith('admin')?'admin':'staff';db=f.getFirestore(a.initializeApp({projectId:'demo-tsukinowa'},crypto.randomUUID()));f.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'ui-'+role,role,companyId:'tsukinowa'}});await cb({uid:'ui-'+role,email,claims:{role,companyId:'tsukinowa'}})},signOut:async()=>cb(null),
 listen:(p,m,next,error)=>f.onSnapshot(m?f.collection(db,p):f.doc(db,p),{includeMetadataChanges:true},s=>{const go=()=>next(m?s.docs.map(d=>({id:d.id,...d.data()})):s.exists()?{id:s.id,...s.data()}:null,{fromCache:s.metadata.fromCache});if(window.__holdTestCompanyProfile&&p.endsWith('/companyProfile'))window.__resumeTestCompanyProfile=go;else go();},error),
 getRecord:async p=>{
  if(p.endsWith('/companyProfile')){
   (window.__issuerDocReads??=[]).push(p);
   if(window.__testCompanyProfileRead==='deny')throw Object.assign(Error('issuer read refused'),{code:'permission-denied'});
   if(window.__testCompanyProfileRead==='hold')await new Promise(resolve=>{window.__resumeTestCompanyProfileGet=resolve;});
  }
  const snap=await f.getDocFromServer(f.doc(db,p));return snap.exists()?{id:snap.id,...snap.data()}:null;
 },
 list:async p=>{const r=(await f.getDocsFromServer(f.collection(db,p))).docs.map(d=>({id:d.id,...d.data()}));window.__listCalls=(window.__listCalls||0)+1;window.__reads=(window.__reads||0)+r.length;return r;},
 query:async(p,field,value)=>{const r=(await f.getDocsFromServer(f.query(f.collection(db,p),f.where(field,'==',value)))).docs.map(d=>({id:d.id,...d.data()}));window.__queryCalls=(window.__queryCalls||0)+1;window.__reads=(window.__reads||0)+Math.max(1,r.length);return r;},
 transaction:fn=>f.runTransaction(db,async tx=>{window.__txCount=(window.__txCount||0)+1;if(window.__quota)throw Object.assign(Error('Quota exceeded.'),{code:'resource-exhausted'});return fn({get:async p=>{window.__reads=(window.__reads||0)+1;const s=await tx.get(f.doc(db,p));return s.exists()?s.data():null},set:(p,v)=>{window.__writes=(window.__writes||0)+1;tx.set(f.doc(db,p),v)}})}),timestamp:f.serverTimestamp,
 digest:async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')};};`;
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;try{
 if(pathname==='/firebase-config.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'test',projectId:'demo-tsukinowa',authDomain:'test',appId:'test'}}));}
 if(pathname==='/js/firebase-driver.js'){res.setHeader('Content-Type','text/javascript');return res.end(driver);}
 if(pathname.startsWith('/sdk/')){res.setHeader('Content-Type','text/javascript');return res.end(fs.readFileSync(path.join(root,'node_modules/firebase',path.basename(pathname)),'utf8').replaceAll('https://www.gstatic.com/firebasejs/12.19.0/','/sdk/'));}
 const file=path.join(root,pathname==='/'?'index.html':pathname);res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(file));
 }catch{res.statusCode=404;res.end();}});
async function start(){
 const env=await initializeTestEnvironment({projectId:'demo-tsukinowa',firestore:{rules:fs.readFileSync(path.join(root,'firestore.rules'),'utf8')}});await env.clearFirestore();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true}),errors=[];
 async function login(width,{role='admin',delayCompanyProfile=false,companyProfileRead='',now='2026-11-30T21:00:00+09:00'}={}){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.type()==='prompt'?d.accept('test'):d.accept());await page.route('https://**/*',r=>r.fulfill({body:''}));await page.clock.setFixedTime(new Date(now));
  if(delayCompanyProfile||companyProfileRead)await page.addInitScript(({delayCompanyProfile,companyProfileRead})=>{window.__holdTestCompanyProfile=delayCompanyProfile;window.__testCompanyProfileRead=companyProfileRead;},{delayCompanyProfile,companyProfileRead});await page.goto(base);await page.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='未ログイン');await page.locator('#bizCloudAccountButton').click();await page.locator('#cloudEmail').fill(role+'@example.com');await page.locator('#cloudPassword').fill('password');await page.locator('#cloudLogin').click();
  await page.waitForFunction(()=>document.getElementById('coreSyncStatus').textContent==='クラウド同期済');await page.getByRole('button',{name:'閉じる',exact:true}).click();return page;
 }
 const records=(page,name)=>page.evaluate(async n=>(await TsukinowaBusinessUI.getClient().listRecords(n)).map(r=>({id:r.id,...r.payload})),name);
 const drain=page=>page.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().length===0,null,{timeout:60000});
 const stop=async()=>{await browser.close();await env.cleanup();await new Promise(r=>server.close(r));};
 return {env,base,browser,errors,login,records,drain,stop};
}
module.exports={start,assert,fs,path};
