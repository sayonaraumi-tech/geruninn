// 発行元情報 in cloud mode: real browser UI + Firestore emulator + repo rules. Fake values only.
// Admin saves through 設定 -> settings/companyProfile; another admin device prints it; a STAFF session loads and prints it.
const {start,assert}=require('./emulator-ui-harness.cjs');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const SEAL='data:image/png;base64,'+PNG.toString('base64');
const view=page=>page.evaluate(()=>({phone:document.getElementById('dCoPhone').textContent,address:document.getElementById('dCoAddress').textContent,seal:document.getElementById('sealMid').getAttribute('src'),warn:document.getElementById('companyProfileWarning').hidden}));
(async()=>{const h=await start();try{
 const admin=await h.login(1440);
 let v=await view(admin);assert.deepEqual(v,{phone:'',address:'',seal:null,warn:false});
 await admin.evaluate(()=>bizSwitchPage('settings'));
 await admin.fill('#coPostal','000-0000');await admin.fill('#coAddress','東京都テスト区サンプル1-2-3');await admin.fill('#coPhone','00-0000-0000');
 await admin.setInputFiles('#coSeal',{name:'seal.png',mimeType:'image/png',buffer:PNG});await admin.waitForFunction(()=>document.getElementById('coSealPreview').getAttribute('src'));
 await admin.locator('#companyProfileSection button.primary').click();await h.drain(admin);
 const rows=(await h.records(admin,'settings')).filter(r=>r.id==='companyProfile');
 assert.equal(rows.length,1);assert.deepEqual({...rows[0],id:undefined},{id:undefined,type:'companyProfile',postalCode:'000-0000',address:'東京都テスト区サンプル1-2-3',phone:'00-0000-0000',sealImage:SEAL});
 await admin.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'));
 v=await view(admin);assert.deepEqual(v,{phone:'TEL：00-0000-0000',address:'東京都テスト区サンプル1-2-3',seal:SEAL,warn:true});
 assert.equal(await admin.evaluate(()=>localStorage.getItem('tsukinowa_company_profile_v1')),null,'cloud mode does not copy the profile into the local-mode key');
 // a second admin device receives it from Firestore
 const other=await h.login(390);await other.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'),null,{timeout:30000});
 assert.deepEqual(await view(other),{phone:'TEL：00-0000-0000',address:'東京都テスト区サンプル1-2-3',seal:SEAL,warn:true});
 // staff: rules allow reading (only) this document -> staff-made 帳票 carry the seal and contact lines too
 const staff=await h.login(1440,{role:'staff'});await staff.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'),null,{timeout:30000});
 assert.deepEqual(await view(staff),{phone:'TEL：00-0000-0000',address:'東京都テスト区サンプル1-2-3',seal:SEAL,warn:true});
 assert.equal(await staff.evaluate(()=>TsukinowaBusinessUI.getClient().getState().role),'staff');
 const denied=await staff.evaluate(async()=>{try{await TsukinowaBusinessUI.getClient().listRecords('settings');return 'listed';}catch(e){return 'denied';}});assert.equal(denied,'denied');
 assert.deepEqual(h.errors,[]);console.log('PASS company profile cloud: admin save via 設定, second admin device prints it, staff loads it too');
}finally{await h.stop();}})().catch(e=>{console.error(e);process.exit(1);});
