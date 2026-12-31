// Run the actual download entry point with the existing integrity-pinned renderer, synthetic documents only.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib'),path=require('node:path');
const F=require('./ui-structure-fixture.cjs');
const url='https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const integrity='GsLlZN/3F2ErC5ifS5QtgpiJtWd43JWSuIgh7mbzZ8zBps+dvLusV+eNQATqgA/HdeKFVgA5v3S/cIrLF7QnIg==';
(async()=>{
 const bundle=process.env.HTML2PDF_TEST_BUNDLE?fs.readFileSync(process.env.HTML2PDF_TEST_BUNDLE):Buffer.from(await (await fetch(url,{signal:AbortSignal.timeout(30000)})).arrayBuffer());
 assert.equal(crypto.createHash('sha512').update(bundle).digest('base64'),integrity,'same pinned renderer as production');
 const server=F.serve(path.resolve(__dirname,'..'));await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await F.chromium.launch({headless:true});
 try{
 for(const [width,type,n,minPages] of [[1280,'onoda',15,2],[390,'onoda',15,2],[1280,'invoice',1,1],[1280,'estimate',25,2]]){
  const {page,errors,dialogs}=await F.open(browser,server.address().port,{width,height:900,page:'chohyo',renderer:bundle});
  assert.equal(await page.evaluate(()=>typeof html2pdf),'function');
  page.on('pageerror',e=>console.error('PDF render pageerror',e.stack||e.message));
  await page.evaluate(({type,n})=>{setDocType(type);customerName.value='株式会社テスト';invoiceDate.value='2026-12-31';salesDate.value='2026-12-31';remarks.value='';items=Array.from({length:n},(_,i)=>({content:'12/'+(i+1)+' サンプル物件 クロス張替',qty:51.6,unit:'m',price:1000,taxable:i!==4}));renderItemEditor();recalc();},{type,n});
  const expectedTotal=await page.locator('#dGrandTotal').textContent();
  const downloadPromise=page.waitForEvent('download',{timeout:30000});await page.evaluate(async()=>await doPrint());const d=await downloadPromise;
  const pdf=fs.readFileSync(await d.path()).toString('latin1');
  const count=Array.from(pdf.matchAll(/\/Type\s*\/Page\b/g)).length;
  assert.ok(count>=minPages,`${width} ${type} ${n}: ${count} pages`);
  if(n===1)assert.equal(count,1);
  // html2pdf initially creates automatic raster pages; deletePage does not purge
  // their unused XObjects. Inspect only images actually painted by a page.
  const objects=new Map([...pdf.matchAll(/(\d+) 0 obj\s*\n([\s\S]*?)\nendobj/g)].map(m=>[m[1],m[2]]));
  const pageObjects=[...objects.values()].filter(t=>/\/Type\s*\/Page\b/.test(t));
  assert.equal(pageObjects.length,count);
  for(const p of pageObjects){
   const content=objects.get(p.match(/\/Contents\s+(\d+) 0 R/)[1]);
   const raw=Buffer.from(content.split('stream\n')[1].split('\nendstream')[0],'latin1');
   const commands=(content.includes('/FlateDecode')?zlib.inflateSync(raw):raw).toString('latin1');
   const painted=[...commands.matchAll(/\/(I\d+) Do/g)];assert.equal(painted.length,1);
   const resources=objects.get(p.match(/\/Resources\s+(\d+) 0 R/)[1]);
   const image=objects.get(resources.match(new RegExp('/'+painted[0][1]+' (\\d+) 0 R'))[1]);
   const m=image.match(/\/Subtype\s*\/Image\s*\/Width\s+(\d+)\s*\/Height\s+(\d+)/);
   assert.ok(m&&Math.abs(Number(m[2])/Number(m[1])-297/210)<.002,`normal A4 image aspect ratio ${m?.[1]}x${m?.[2]}`);
  }
  assert.equal(await page.locator('#dGrandTotal').textContent(),expectedTotal);
  if(errors.length)console.error('PDF render diagnostic',await page.evaluate(()=>window.__pdfErrors));assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
  await page.close();console.log(`PASS actual PDF ${width}px ${type} ${n} rows: ${count} A4 pages, correct proportions`);
 }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
