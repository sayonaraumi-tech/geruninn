// 発行元情報 (印影・郵便番号・所在地・電話) are not in the public code. Local mode, fake values only:
// missing profile -> blank lines, hidden seal, visible warnings, PDF still produced; saved profile -> printed on every document.
const assert=require('node:assert/strict');
const F=require('./ui-structure-fixture.cjs');
const root=require('node:path').resolve(__dirname,'..');
// 1x1 PNG (fake seal)
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const FAKE={postalCode:'000-0000',address:'東京都テスト区サンプル1-2-3',phone:'00-0000-0000'};
const state=page=>page.evaluate(()=>{const t=id=>document.getElementById(id)?.textContent,inv=document.querySelector('.invoice');
 return {postal:t('dCoPostal'),address:t('dCoAddress'),phone:t('dCoPhone'),sealMid:inv.querySelector('#sealMid').getAttribute('src'),sealBottom:inv.querySelector('#sealBottom').getAttribute('src'),
  midHidden:getComputedStyle(inv.querySelector('#sealMid')).visibility==='hidden',
  warnings:[...document.querySelectorAll('[data-company-profile-missing]')].map(e=>e.hidden),stored:localStorage.getItem('tsukinowa_company_profile_v1')};});
const stubPdf=page=>page.evaluate(()=>{window.testPDF={};const api={internal:{getNumberOfPages:()=>1},deletePage:()=>{},addPage:()=>{},addImage:()=>{},save:()=>testPDF.saved=true};
 window.html2pdf=()=>{const w={set:()=>w,from:el=>{testPDF.seal=el.querySelector('#sealMid').getAttribute('src');testPDF.phone=el.querySelector('#dCoPhone').textContent;testPDF.address=el.querySelector('#dCoAddress').textContent;const c=document.createElement('canvas');c.width=794;c.height=1123;w.canvas=c;return w},toCanvas:()=>w,toPdf:()=>w,get:k=>Promise.resolve(k==='canvas'?w.canvas:api)};return w};});
(async()=>{const server=F.serve(root);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;const browser=await F.chromium.launch({headless:true});try{
 for(const width of [1440,390]){
  const {page,errors,dialogs}=await F.open(browser,port,{width,height:900,page:'settings'});
  let s=await state(page);
  assert.equal(s.stored,null);assert.equal(s.postal,'');assert.equal(s.address,'');assert.equal(s.phone,'');assert.equal(s.sealMid,null);assert.equal(s.sealBottom,null);assert(s.midHidden);
  assert(s.warnings.length>=3&&s.warnings.every(h=>h===false),'missing-profile warnings shown');
  assert(await page.locator('#companyProfileSection').isVisible(),'form visible on 設定');
  // PDF without a profile: produced, no seal, no contact (never a fallback to code values)
  await page.evaluate(()=>{bizSwitchPage('chohyo');setDocType('invoice');recalc();});assert(await page.locator('#companyProfileWarning').isVisible());
  await stubPdf(page);await page.evaluate(()=>doPrint());await page.waitForFunction(()=>testPDF.saved);
  let pdf=await page.evaluate(()=>testPDF);assert.equal(pdf.seal,null);assert.equal(pdf.phone,'');assert.equal(pdf.address,'');
  // invalid input is refused and nothing is stored
  await page.evaluate(()=>bizSwitchPage('settings'));
  await page.fill('#coPostal','12');await page.fill('#coAddress',FAKE.address);await page.fill('#coPhone',FAKE.phone);
  await page.setInputFiles('#coSeal',{name:'seal.png',mimeType:'image/png',buffer:PNG});await page.waitForFunction(()=>document.getElementById('coSealPreview').getAttribute('src'));
  await page.locator('#companyProfileSection button.primary').click();assert.match(dialogs.at(-1),/確認/);assert.equal((await state(page)).stored,null);
  // a non-image is refused
  await page.setInputFiles('#coSeal',{name:'seal.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});assert.match(dialogs.at(-1),/PNG/);
  // valid save
  await page.fill('#coPostal',FAKE.postalCode);await page.locator('#companyProfileSection button.primary').click();assert.match(dialogs.at(-1),/保存しました/);
  s=await state(page);const seal='data:image/png;base64,'+PNG.toString('base64');
  assert.deepEqual(JSON.parse(s.stored),{...FAKE,sealImage:seal});
  assert.equal(s.postal,'〒'+FAKE.postalCode);assert.equal(s.address,FAKE.address);assert.equal(s.phone,'TEL：'+FAKE.phone);assert.equal(s.sealMid,seal);assert.equal(s.sealBottom,seal);assert(!s.midHidden);
  assert(s.warnings.every(h=>h===true),'warnings hidden once registered');
  await page.evaluate(()=>{bizSwitchPage('chohyo');setDocType('estimate');recalc();});await stubPdf(page);await page.evaluate(()=>doPrint());await page.waitForFunction(()=>testPDF.saved);
  pdf=await page.evaluate(()=>testPDF);assert.equal(pdf.seal,seal);assert.equal(pdf.phone,'TEL：'+FAKE.phone);assert.equal(pdf.address,FAKE.address);
  // persists across reload, form is prefilled
  await page.reload();await page.evaluate(()=>bizSwitchPage('settings'));s=await state(page);assert.equal(s.sealMid,seal);
  assert.equal(await page.inputValue('#coAddress'),FAKE.address);assert.equal(await page.inputValue('#coPostal'),FAKE.postalCode);
  assert.deepEqual(errors,[]);console.log('PASS company profile '+width+': missing warnings + blank PDF, validation, save, print, reload');await page.close();
 }
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exit(1);});
