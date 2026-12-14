// 発行元情報 in cloud mode: real browser UI + Firestore emulator + repo rules. Fake values only.
// Admin saves through 設定 -> settings/companyProfile (seal, contact, bank, email); another admin device and a STAFF session load and print it.
const {start,assert}=require('./emulator-ui-harness.cjs');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const SEAL='data:image/png;base64,'+PNG.toString('base64');
const view=page=>page.evaluate(()=>({phone:document.getElementById('dCoPhone').textContent,address:document.getElementById('dCoAddress').textContent,seal:document.getElementById('sealMid').getAttribute('src'),email:document.getElementById('dCoEmail').textContent,bank:[...document.querySelectorAll('#leftCard .bank-row')].map(x=>x.textContent).join('|'),warn:document.getElementById('companyProfileWarning').hidden}));
(async()=>{const h=await start();try{
 const admin=await h.login(1440);
 let v=await view(admin);assert.deepEqual(v,{phone:'',address:'',seal:null,email:'',bank:'銀行：|支店：|口座番号：|口座名義：',warn:false});
 await admin.evaluate(()=>bizSwitchPage('settings'));
 await admin.fill('#coPostal','000-0000');await admin.fill('#coAddress','東京都テスト区サンプル1-2-3');await admin.fill('#coPhone','00-0000-0000');
 await admin.fill('#coEmail','info@example.com');await admin.fill('#coBankName','テスト銀行');await admin.fill('#coBankBranch','本店営業部');await admin.fill('#coBankNumber','0000000');await admin.fill('#coBankHolder','テスト株式会社');
 await admin.setInputFiles('#coSeal',{name:'seal.png',mimeType:'image/png',buffer:PNG});await admin.waitForFunction(()=>document.getElementById('coSealPreview').getAttribute('src'));
 await admin.locator('#companyProfileSection button.primary').click();await h.drain(admin);
 const rows=(await h.records(admin,'settings')).filter(r=>r.id==='companyProfile');
 assert.equal(rows.length,1);assert.deepEqual({...rows[0],id:undefined},{id:undefined,type:'companyProfile',postalCode:'000-0000',address:'東京都テスト区サンプル1-2-3',phone:'00-0000-0000',sealImage:SEAL,bankName:'テスト銀行',bankBranch:'本店営業部',bankAccountType:'',bankAccountNumber:'0000000',bankAccountHolder:'テスト株式会社',email:'info@example.com'});
 await admin.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'));
 const FULL={phone:'TEL：00-0000-0000',address:'東京都テスト区サンプル1-2-3',seal:SEAL,email:'MAIL：info@example.com',bank:'銀行：テスト銀行|支店：本店営業部|口座番号：0000000|口座名義：テスト株式会社',warn:true};
 v=await view(admin);assert.deepEqual(v,FULL);
 await admin.evaluate(()=>bizSwitchPage('settings'));assert.equal(await admin.evaluate(()=>[...document.querySelectorAll('.biz-badge[data-company-profile-missing]')].some(x=>getComputedStyle(x).display!=='none')),false,'complete profile: the 未登録 badge is not rendered');
 assert.equal(await admin.evaluate(()=>localStorage.getItem('tsukinowa_company_profile_v1')),null,'cloud mode does not copy the profile into the local-mode key');
 // a second admin device receives it from Firestore
 const other=await h.login(390);await other.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'),null,{timeout:30000});
 assert.deepEqual(await view(other),FULL);
 // staff: rules allow reading (only) this document -> staff-made 帳票 carry the seal, contact and bank info too
 const staff=await h.login(390,{role:'staff',delayCompanyProfile:true,companyProfileRead:'hold'});await staff.waitForFunction(()=>window.__resumeTestCompanyProfile);
 await staff.evaluate(()=>{bizSwitchPage('chohyo');setDocType('invoice');document.getElementById('customerName').value='テスト顧客';document.getElementById('invoiceDate').value='2026-11-30';items=[{content:'テスト施工',qty:1,unit:'式',price:8000}];recalc();saveConfirmedHistory();});
 await h.drain(staff);
 await staff.waitForFunction(()=>loadConfirmedHistory().some(d=>d.customerName==='テスト顧客'));
 await staff.evaluate(()=>{const i=loadConfirmedHistory().findIndex(d=>d.customerName==='テスト顧客');openSavedDoc(i);});
 const inspectPdf=()=>staff.evaluate(async()=>{
 window.captured=null;const api={internal:{getNumberOfPages:()=>1},deletePage:()=>{},addPage:()=>{},addImage:()=>{},save:()=>{}};
 window.html2pdf=()=>{const w={set:()=>w,from:el=>{window.captured={bank:[...el.querySelectorAll('#leftCard .bank-row')].map(x=>x.textContent).join('|'),seals:[...el.querySelectorAll('#sealMid,#sealBottom')].map(img=>img.getAttribute('src'))};const c=document.createElement('canvas');c.width=794;c.height=1123;w.canvas=c;return w},toCanvas:()=>w,toPdf:()=>w,get:k=>Promise.resolve(k==='canvas'?w.canvas:api)};return w};
 await doPrint();return window.captured;
 });
 // click once while the independently fetched company profile is delayed: no PDF source may be captured early.
 const pending=inspectPdf();
 await staff.waitForFunction(()=>document.querySelector('.btn-print').disabled);
 assert.equal(await staff.evaluate(()=>window.captured),null);
 await staff.waitForFunction(()=>window.__resumeTestCompanyProfileGet);
 await staff.evaluate(()=>window.__resumeTestCompanyProfileGet());
 assert.deepEqual(await pending,{bank:FULL.bank,seals:[SEAL,SEAL]});
 assert.deepEqual(await view(staff),FULL);
 assert.deepEqual(await staff.evaluate(()=>window.__issuerDocReads),['companies/tsukinowa/settings/companyProfile']);
 assert.equal(await staff.evaluate(()=>window.__holdTestCompanyProfile),true,'listener did not deliver; single direct read recovered the issuer profile');
 // Same saved invoice on an independent mobile login while both issuer reads are stalled.
 const mobilePreview=await h.login(390,{role:'staff',delayCompanyProfile:true,companyProfileRead:'hold'});
 await mobilePreview.waitForFunction(()=>loadConfirmedHistory().some(d=>d.customerName==='テスト顧客'));
 await mobilePreview.evaluate(()=>openSavedDoc(loadConfirmedHistory().findIndex(d=>d.customerName==='テスト顧客')));
 await mobilePreview.locator('.btn-preview').click();
 assert(!await mobilePreview.locator('#previewArea').isVisible(),'mobile must not reveal a blank invoice');
 await mobilePreview.waitForFunction(()=>window.__resumeTestCompanyProfileGet);
 await mobilePreview.evaluate(()=>window.__resumeTestCompanyProfileGet());
 await mobilePreview.locator('#previewArea').waitFor({state:'visible'});
 assert.deepEqual(await view(mobilePreview),FULL);
 const fresh=await h.login(390,{role:'staff',delayCompanyProfile:true,companyProfileRead:'hold'});
 await fresh.evaluate(()=>{bizSwitchPage('chohyo');setDocType('invoice');});
 await fresh.locator('.btn-preview').click();
 assert(!await fresh.locator('#previewArea').isVisible(),'mobile draft must wait too');
 await fresh.waitForFunction(()=>window.__resumeTestCompanyProfileGet);
 await fresh.evaluate(()=>window.__resumeTestCompanyProfileGet());
 await fresh.locator('#previewArea').waitFor({state:'visible'});
 assert.deepEqual(await view(fresh),FULL);
 const reopened=await h.login(1280,{role:'staff',delayCompanyProfile:true});
 await reopened.evaluate(()=>bizSwitchPage('savedDocs'));
 await reopened.waitForFunction(()=>document.querySelector('#leftCard').textContent.includes('テスト銀行'));
 assert.deepEqual(await view(reopened),FULL);
 assert.equal(await reopened.evaluate(()=>window.__holdTestCompanyProfile),true,'fresh staff session reads issuer before tapping download');
 const refused=await h.login(390,{role:'staff',delayCompanyProfile:true,companyProfileRead:'deny'});
 const alerts=[];refused.on('dialog',d=>alerts.push(d.message()));
 await refused.waitForFunction(()=>loadConfirmedHistory().some(d=>d.customerName==='テスト顧客'));
 await refused.evaluate(()=>openSavedDoc(loadConfirmedHistory().findIndex(d=>d.customerName==='テスト顧客')));
 await refused.locator('.btn-preview').click();
 assert(!await refused.locator('#previewArea').isVisible(),'denied profile read must not reveal invoice');
 await refused.evaluate(async()=>{const n=loadConfirmedHistory().findIndex(d=>d.customerName==='テスト顧客');openSavedDoc(n);window.html2pdf=()=>{throw Error('PDF must not run when company profile read is denied');};await doPrint();});
 assert.match(alerts.at(-1),/振込先の閲覧権限/);
 assert.match(await refused.locator('#companyProfileWarning').textContent(),/会社の振込先を読み込めません/);assert.equal(await refused.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().length),0);
 console.log('PASS staff startup on 1280px and same saved invoice at 390px: bank and both seals load together even when the issuer listener stalls; denied reads do not export');
 // staff still cannot write it (command refused / rules) and cannot list settings
 const denied=await staff.evaluate(async()=>{try{await TsukinowaBusinessUI.getClient().listRecords('settings');return 'listed';}catch(e){return 'denied';}});assert.equal(denied,'denied');
 assert.deepEqual(h.errors,[]);console.log('PASS company profile cloud: admin save via 設定, second admin device prints it, staff loads it too');
}finally{await h.stop();}})().catch(e=>{console.error(e);process.exit(1);});
