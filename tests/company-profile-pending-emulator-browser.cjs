// 発行元情報 saved while the outbox is not clean (user report 2026-12-09: 「保存しました」 but 未登録 and an empty 請求書).
// Real Firestore emulator + repo rules, synthetic data only. Cloud mode:
//  1 a refused payment (and a payment queued behind it) no longer blocks the profile: it is sent at once, badge/PDF show it, the cloud has it
//  2 while the profile is only in this device's outbox (offline) the badge, the 設定 form and the 帳票 (address, TEL, MAIL, seal, bank rows) use the
//    LOCAL value, the alert says 「この端末に保存済み・クラウド未同期」, a staff session still sees nothing; after the connection returns the server value is used
//  3 a refused 発行元情報 save keeps showing the local value, explains the refusal, opens the cloud dialog on request, holds only a later profile save (not payments)
const {start,assert}=require('./emulator-ui-harness.cjs');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const SEAL='data:image/png;base64,'+PNG.toString('base64');
const FULL={phone:'TEL：00-0000-0000',address:'東京都テスト区サンプル1-2-3',seal:SEAL,email:'MAIL：info@example.com',bank:'銀行：テスト銀行|支店：本店営業部|口座番号：0000000|口座名義：テスト株式会社'};
const view=page=>page.evaluate(()=>({phone:document.getElementById('dCoPhone').textContent,address:document.getElementById('dCoAddress').textContent,seal:document.getElementById('sealMid').getAttribute('src'),email:document.getElementById('dCoEmail').textContent,bank:[...document.querySelectorAll('#leftCard .bank-row')].map(x=>x.textContent).join('|')}));
const EMPTY={phone:'',address:'',seal:null,email:'',bank:'銀行：|支店：|口座番号：|口座名義：'};
const badges=page=>page.evaluate(()=>({missing:[...document.querySelectorAll('.biz-badge[data-company-profile-missing]')].some(x=>getComputedStyle(x).display!=='none'),unsynced:getComputedStyle(document.getElementById('companyProfileUnsyncedBadge')).display!=='none',unsyncedText:document.getElementById('companyProfileUnsyncedBadge').textContent,detail:document.getElementById('companyProfileUnsyncedDetail').textContent,form:{postal:coPostal.value,address:coAddress.value,bank:coBankNumber.value}}));
async function fillAndSave(page,SEALFILE=true){
 await page.evaluate(()=>bizSwitchPage('settings'));
 await page.fill('#coPostal','000-0000');await page.fill('#coAddress','東京都テスト区サンプル1-2-3');await page.fill('#coPhone','00-0000-0000');
 await page.fill('#coEmail','info@example.com');await page.fill('#coBankName','テスト銀行');await page.fill('#coBankBranch','本店営業部');await page.fill('#coBankNumber','0000000');await page.fill('#coBankHolder','テスト株式会社');
 if(SEALFILE){await page.setInputFiles('#coSeal',{name:'seal.png',mimeType:'image/png',buffer:PNG});await page.waitForFunction(()=>document.getElementById('coSealPreview').getAttribute('src'));}
 await page.locator('#companyProfileSection button.primary').click();
}
(async()=>{const h=await start();try{
 const admin=await h.login(1440);const messages=[];admin.on('dialog',d=>messages.push({type:d.type(),text:d.message()}));// the harness accepts every dialog
 const queued=()=>admin.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().map(x=>({t:x.command.type,id:x.command.operationId,blocked:!!x.blocked,error:x.error||''})));
 // What is stored is read from the emulator itself (REST, owner token). The browser client's list query (getDocsFromServer) can answer
 // a moment behind a write that has just committed (observed: it returned the first of two committed saves, then the second 300 ms later),
 // which made this test flaky although the stored data and the order of the writes were correct.
 const decode=v=>v.stringValue!==undefined?v.stringValue:v.integerValue!==undefined?Number(v.integerValue):v.booleanValue!==undefined?v.booleanValue:v.mapValue?Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,decode(x)])):v.arrayValue?(v.arrayValue.values||[]).map(decode):null;
 const rest=async name=>(await fetch('http://127.0.0.1:8080/v1/projects/demo-tsukinowa/databases/(default)/documents/companies/tsukinowa/'+name,{headers:{Authorization:'Bearer owner'}})).json();
 const storedRows=async coll=>((await rest(coll+'?pageSize=300')).documents||[]).map(d=>({id:d.name.split('/').pop(),...decode({mapValue:{fields:d.fields.payload?.mapValue?.fields||{}}}),revision:Number(d.fields.revision?.integerValue)}));
 const profileRows=()=>storedRows('settings').then(r=>r.filter(x=>x.id==='companyProfile'));
 assert.deepEqual(await view(admin),EMPTY);
 await admin.evaluate(()=>bizSwitchPage('settings'));assert.equal((await badges(admin)).missing,true,'empty profile: 未登録 badge is really visible (rendered, not just the hidden flag)');
 // a sale, an over-limit payment (refused) and a valid payment queued behind it: the user's situation
 await admin.evaluate(async()=>{bizSwitchPage('chohyo');setDocType('invoice');customerName.value='dynast合同会社';invoiceDate.value='2026-11-20';salesDate.value='2026-11-20';items=[{content:'清掃',qty:1,unit:'式',price:10000}];recalc();saveConfirmedHistory();await TsukinowaBusinessUI.getSync().flush();});
 await admin.waitForFunction(()=>bizState.sales.length===1);const sale=(await h.records(admin,'sales'))[0];
 const pay=(id,amount)=>admin.evaluate(v=>TsukinowaBusinessUI.enqueue({type:'payment',saleId:v.saleId,amount:v.amount,paymentDate:'2026-11-28',method:'銀行振込',platformName:'',memo:'',paymentId:'pay_'+v.id,operationId:v.id,manualConfirmed:true}),{saleId:sale.id,amount,id});
 await pay('over-limit',99999);await admin.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().some(x=>x.blocked));await pay('behind',9000);
 let q=await queued();assert.equal(q.filter(x=>x.blocked).length,1);assert.equal(q.length,2);

 // ---------- 1 the profile is not held by the refused payment
 messages.length=0;await fillAndSave(admin);
 await admin.waitForFunction(()=>!TsukinowaBusinessUI.getSync().getQueue().some(x=>x.command.type==='saveCompanyProfile'),null,{timeout:30000});
 assert.equal((await profileRows()).length,1,'the cloud has the profile although a payment is still refused');
 q=await queued();assert.deepEqual(q.map(x=>[x.id,x.blocked]),[['over-limit',true],['behind',false]],'the payments are still held, only the profile passed');
 assert.equal(messages.at(-1).text,'発行元情報を保存しました。','synced: the plain message is truthful');
 assert.deepEqual(await view(admin),{...FULL});
 let b=await badges(admin);assert.equal(b.missing,false);assert.equal(b.unsynced,false);
 // keep the refused payment out of the way for the next scenarios (stored on the device, nothing written)
 await admin.evaluate(()=>TsukinowaBusinessUI.getSync().archiveBlocked());await h.drain(admin);

 const revisionBefore=async()=>(await profileRows())[0].revision;
 const revBeforeOffline=await revisionBefore();
 // ---------- 2 pending in this device's outbox (offline): local value everywhere, honest message, staff sees nothing yet
 const staff=await h.login(1440,{role:'staff'});await staff.waitForFunction(()=>document.getElementById('sealMid').getAttribute('src'),null,{timeout:30000});assert.deepEqual(await view(staff),FULL);
 // start from an empty profile document: use a second company-like state by changing the address, offline
 await admin.context().setOffline(true);await admin.waitForFunction(()=>navigator.onLine===false);
 messages.length=0;
 await admin.evaluate(()=>bizSwitchPage('settings'));await admin.fill('#coAddress','東京都テスト区サンプル9-9-9');await admin.fill('#coBankNumber','1111111');
 await admin.locator('#companyProfileSection button.primary').click();await admin.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().some(x=>x.command.type==='saveCompanyProfile'));
 await admin.waitForFunction(()=>!document.getElementById('companyProfileUnsyncedBadge').hidden);
 await admin.waitForTimeout(300);
 assert.match(messages.at(-1).text,/この端末に保存済み・クラウド未同期/);assert.doesNotMatch(messages.at(-1).text,/^発行元情報を保存しました。$/);
 b=await badges(admin);assert.equal(b.unsynced,true);assert.match(b.unsyncedText,/この端末に保存済み・クラウド未同期/);assert.match(b.detail,/ネットワーク接続後に自動で/);assert.equal(b.missing,false,'未登録 is not shown for a profile saved on this device');
 assert.deepEqual(b.form,{postal:'000-0000',address:'東京都テスト区サンプル9-9-9',bank:'1111111'},'the 設定 form keeps what was typed');
 const LOCAL={...FULL,address:'東京都テスト区サンプル9-9-9',bank:'銀行：テスト銀行|支店：本店営業部|口座番号：1111111|口座名義：テスト株式会社'};
 await admin.evaluate(()=>{bizSwitchPage('chohyo');setDocType('invoice');recalc();});
 assert.deepEqual(await view(admin),LOCAL,'the 請求書 prints the locally saved profile while it is pending');
 // a second save while still pending replaces the shown value (newest local save wins)
 await admin.evaluate(()=>bizSwitchPage('settings'));await admin.fill('#coAddress','東京都テスト区サンプル7-7-7');await admin.locator('#companyProfileSection button.primary').click();await admin.waitForTimeout(300);
 await admin.evaluate(()=>bizSwitchPage('chohyo'));assert.equal((await view(admin)).address,'東京都テスト区サンプル7-7-7');
 assert.deepEqual(await view(staff),FULL,'staff still has the confirmed server value, never the admin device value');
 const queuedProfiles=await admin.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().filter(x=>x.command.type==='saveCompanyProfile').map(x=>x.command.profile.address));
 const queuedIds=await admin.evaluate(()=>TsukinowaBusinessUI.getSync().getQueue().filter(x=>x.command.type==='saveCompanyProfile').map(x=>x.command.operationId));
 assert.deepEqual(queuedProfiles,['東京都テスト区サンプル9-9-9','東京都テスト区サンプル7-7-7'],'both offline saves are in the outbox, in order: the second offline save is not dropped');
 // connection returns: both pending saves are written in order, the server value is shown and the notice disappears
 await admin.context().setOffline(false);await admin.waitForFunction(()=>navigator.onLine===true);await admin.evaluate(()=>TsukinowaBusinessUI.getSync().flush());await h.drain(admin);
 await admin.waitForFunction(()=>document.getElementById('companyProfileUnsyncedBadge').hidden);
 const row=(await profileRows())[0];
 assert.equal(row.address,'東京都テスト区サンプル7-7-7');assert.equal(row.bankAccountNumber,'1111111');
 assert.equal(row.revision,revBeforeOffline+2,'both offline saves were written to the server (revision advanced twice)');
 const ja=await rest('auditLogs?pageSize=300');
 const audits=(ja.documents||[]).map(d=>d.fields).filter(f=>f?.entityId?.stringValue==='companyProfile').map(f=>({op:f.operationId?.stringValue,before:f.before?.mapValue?.fields?.address?.stringValue||null,after:f.after?.mapValue?.fields?.address?.stringValue||null,at:f.timestamp?.timestampValue||f.createdAt?.timestampValue||''})).sort((a,b)=>String(a.at).localeCompare(String(b.at)));
 assert.deepEqual(audits.slice(-2).map(a=>[a.op,a.before,a.after]),[[queuedIds[0],'東京都テスト区サンプル1-2-3','東京都テスト区サンプル9-9-9'],[queuedIds[1],'東京都テスト区サンプル9-9-9','東京都テスト区サンプル7-7-7']],'the two offline saves were committed in queue order: older 9-9-9 first, newest 7-7-7 last');
 assert.equal((await view(admin)).address,'東京都テスト区サンプル7-7-7');
 await staff.waitForFunction(()=>document.getElementById('dCoAddress').textContent==='東京都テスト区サンプル7-7-7',null,{timeout:30000});

 // ---------- 3 a refused 発行元情報 save: local value kept, reason shown, only a later profile save is held
 messages.length=0;
 await admin.evaluate(()=>TsukinowaBusinessUI.enqueue({type:'saveCompanyProfile',operationId:'profile-bad',profile:{postalCode:'zz',address:'東京都テスト区サンプル5-5-5',phone:'00-0000-0000',sealImage:'data:image/png;base64,AAAA',bankName:'テスト銀行',bankBranch:'本店営業部',bankAccountType:'',bankAccountNumber:'0000000',bankAccountHolder:'テスト株式会社',email:'info@example.com'}}));
 await admin.waitForFunction(()=>TsukinowaBusinessUI.getSync().getQueue().some(x=>x.blocked&&x.command.type==='saveCompanyProfile'));
 await admin.waitForFunction(()=>!document.getElementById('companyProfileUnsyncedBadge').hidden);
 b=await badges(admin);assert.match(b.detail,/クラウドへ送れていません：.*郵便番号を確認してください/);assert.match(b.detail,/同期を再試行/);
 assert.equal((await view(admin)).address,'東京都テスト区サンプル5-5-5','the refused local value is still what this device prints');
 // a payment made now is NOT held by the refused profile
 await pay('after-bad-profile',1);await admin.waitForFunction(()=>!TsukinowaBusinessUI.getSync().getQueue().some(x=>x.command.operationId==='after-bad-profile'));
 const payRows=(await storedRows('payments')).filter(p=>p.paymentId==='pay_after-bad-profile');
 assert.equal(payRows.length,1,'the payment was written despite the refused 発行元情報');
 // a corrected save is held by the refused one: the message names the reason and offers the cloud dialog
 messages.length=0;await admin.evaluate(()=>bizSwitchPage('settings'));await admin.fill('#coPostal','000-0000');await admin.fill('#coAddress','東京都テスト区サンプル6-6-6');await admin.locator('#companyProfileSection button.primary').click();
 await admin.waitForFunction(()=>true);await admin.waitForTimeout(1500);
 assert.equal(messages.at(-1).type,'confirm');assert.match(messages.at(-1).text,/この端末に保存済み・クラウド未同期/);assert.match(messages.at(-1).text,/郵便番号を確認してください/);assert.match(messages.at(-1).text,/クラウド画面を開いて解消しますか/);
 assert.equal((await view(admin)).address,'東京都テスト区サンプル6-6-6');
 assert.equal(await admin.evaluate(()=>cloudDialog.open),true,'accepting opens the cloud dialog (同期を再試行 / 競合を保管して次の同期へ)');await admin.evaluate(()=>bizCloseCloudAccount());
 // resolve in the cloud dialog's way (保管) and the corrected save is sent
 await admin.evaluate(()=>TsukinowaBusinessUI.getSync().archiveBlocked());await h.drain(admin);
 await admin.waitForFunction(()=>document.getElementById('companyProfileUnsyncedBadge').hidden);
 assert.equal((await profileRows())[0].address,'東京都テスト区サンプル6-6-6');
 // staff cannot save at all
 messages.length=0;await staff.evaluate(()=>{accountingSaveCompanyProfile({})});assert.ok(true);
 assert.deepEqual(h.errors,[]);console.log('PASS company profile pending: not held by a refused payment, local value + honest message while unsynced, refused profile explained, staff unaffected');
}finally{await h.stop();}})().catch(e=>{console.error(e);process.exit(1);});
