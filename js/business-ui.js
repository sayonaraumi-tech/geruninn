/* Bridge existing screens to the shared repository. Legacy originals remain recoverable. */
(function(root){
'use strict';
const el=id=>document.getElementById(id),uuid=()=>crypto.randomUUID(),copy=x=>JSON.parse(JSON.stringify(x));
let enabled=false,sync=null,client=null,identity='',rows={},history=[],docId='',docRevision=0,lastStatus={},timer=null,pendingInvoice=null,revisionSource=null,formBase={},viewBaseline=null;
const original={};
for(const name of ['collectFormState','applyFormState','setDocType','saveConfirmedHistory','loadConfirmedHistory','writeConfirmedHistory','bizPersist','bizAudit','bizAcceptEstimate','bizConvertEstimateRecordToInvoice','convertEstimateToInvoice','bizRegisterEstimatePayment','addPayment','selectSaleForPayment','matchBankSale','bizGoogleMergeEvent','bizLoadDocFromEvent','bizSwitchPage','openManualSale','doPrint','onodaStorageKey','saveOnodaDraft','restoreOnodaDraft','bizEstimateFromHistory','renderAllSavedDocs','renderConfirmedHistory'])original[name]=root[name];
let supersededCount=0,storageFailureCount=0,companyProfileRow=null,companyProfileLoaded=false,stopProfile=null;
let profileEpoch=0,profileRead=null,profileError='';
const profileReadyEvent='tsukinowa:issuer-profile-ready';
function ready(){if(!sync||client?.getState().phase!=='ready'){alert('クラウドアカウントにログインしてください。端末内の原本は保持されています。');return false;}return true;}
function command(value){if(!ready())return;try{return sync.enqueue({...value,operationId:value.operationId||uuid()});}catch(e){showError(e.message);return null;}}
function showError(message){el('cloudError').textContent=message;el('coreSyncStatus').textContent='Firestore同期失敗：'+message;}
// 発行元情報 (cloud mode): the value this device should print is the newest saveCompanyProfile still in the outbox, otherwise the
// server-confirmed settings/companyProfile. A queued save (even one waiting behind or refused) must not look like "nothing saved".
function pendingProfile(){const q=sync?sync.getQueue():[];for(let i=q.length-1;i>=0;i--)if(q[i].command?.type==='saveCompanyProfile')return q[i];return null;}
function companyProfileState(){
 const item=pendingProfile();if(!item)return {profile:companyProfileRow,pending:false,blocked:false,error:'',held:false,loaded:companyProfileLoaded,readIssue:profileError};
 const holder=sync.heldBy(item.command.operationId);
 return {profile:{type:'companyProfile',...item.command.profile},pending:true,blocked:!!item.blocked,held:!!holder,error:item.error||holder?.error||'',operationId:item.command.operationId};
}
let profileSig='c';
function profileSync(){const s=companyProfileState(),sig=s.pending?s.operationId+'|'+(s.blocked?1:0)+(s.held?1:0)+'|'+s.error:'c';if(sig===profileSig)return;profileSig=sig;root.applyCompanyProfile?.();}
function status(value){lastStatus=value;el('coreSyncStatus').textContent=({synced:'クラウド同期済',syncing:'同期中',offline:'オフライン',error:'Firestore同期失敗'})[value.state]||'';if(value.error){el('coreSyncStatus').textContent+='：'+value.error;el('cloudError').textContent=value.error;}else el('cloudError').textContent='';el('cloudRealtime').textContent=(value.pending?`未同期 ${value.pending}件。`:'')+(value.error||'');el('cloudRetryQueue').hidden=!value.error&&!sync?.getQueue().some(x=>x.blocked);el('cloudArchiveQueue').hidden=!sync?.getQueue().some(x=>x.blocked);profileSync();}
function receiptOptions(){const select=el('receiptSale');if(!select)return;const value=select.value;select.replaceChildren(new Option('関連付けなし（独立した領収書）',''));for(const s of bizState.sales)select.add(new Option(`${s.customer} / ${s.invoiceNo||s.documentId||s.id} / 未収 ${bizMoney(bizOutstanding(s))}`,s.id));select.value=value;el('cloudReceiptFields').hidden=!enabled||docType!=='receipt';}
let calendarSaleSaving=false;
const openCalendarDetail=root.openEventModal;
function saleForEvent(id){const e=bizState.calendar.find(x=>x.id===id);if(!e)return null;return bizState.sales.find(s=>root.TsukinowaAccounting.live(s)&&(s.calendarEventId===e.id||e.googleEventId&&s.googleEventId===e.googleEventId||[e.saleId,e.cashSaleId,e.receiptSaleId].includes(s.id)||[e.documentId,e.linkedInvoiceId,e.linkedReceiptId].filter(Boolean).includes(s.documentId)))||null;}
function eventSale(){return saleForEvent(bizCurrentCalendarId);}
function calendarSaleEvent(){
 const e=bizState.calendar.find(x=>x.id===bizCurrentCalendarId);
 return e&&!bizCalendarReviewReason(e,bizCalendarDocumentStates())?e:null;
}
function refreshCalendarSale(){
 const button=el('eventSaleButton');if(!button)return;const sale=eventSale();
 const e=calendarSaleEvent();button.hidden=!e||!!(e.linkedInvoiceId||e.linkedReceiptId)||!enabled||client?.getState().role!=='admin';button.disabled=!!sale||calendarSaleSaving;button.textContent=sale?'登録済':'売上登録';
 el('eventSaleStatus').textContent=sale?`売上：登録済 ／ 金額 ${bizMoney(sale.amount)} ／ 入金状況 ${bizOutstanding(sale)===0?'入金済':'未収 '+bizMoney(bizOutstanding(sale))}`:'売上：未登録';
 if(sale)el('eventSaleForm').classList.add('biz-hidden');
}
root.openEventModal=function(id){openCalendarDetail(id);el('eventSaleForm').classList.add('biz-hidden');el('eventSaleMessage').textContent='';refreshCalendarSale();};
root.bizOpenCalendarSale=function(){
 if(!enabled||!ready()||client.getState().role!=='admin'||eventSale()||calendarSaleSaving)return;
 const e=calendarSaleEvent();if(!e)return;const p=root.TsukinowaBusiness.parseCalendar(e.googleLatestTitle||e.title||e.originalTitle);
 for(const [name,value]of Object.entries({Date:e.date,Customer:p.customer||e.customerName||'現金客',Content:p.work||'',Amount:p.amount||e.amount||'',Method:p.payment||e.paymentMethod||'銀行振込',Memo:''}))el('eventSale'+name).value=value;
 el('eventSaleForm').classList.remove('biz-hidden');el('eventSaleConfirm').disabled=false;el('eventSaleDate').focus();
};
root.bizConfirmCalendarSale=async function(event){
 event?.preventDefault();if(calendarSaleSaving||!enabled||!ready()||client.getState().role!=='admin'||!calendarSaleEvent()||eventSale())return;
 if(!el('eventSaleForm').reportValidity())return;
 calendarSaleSaving=true;el('eventSaleConfirm').disabled=true;refreshCalendarSale();
 const id=bizCurrentCalendarId,sale={salesDate:el('eventSaleDate').value,customer:el('eventSaleCustomer').value,content:el('eventSaleContent').value,amount:el('eventSaleAmount').value,paymentMethod:el('eventSaleMethod').value,memo:el('eventSaleMemo').value};
 el('eventSaleMessage').textContent='保存中…';
 try{const op=command({type:'registerCalendarSale',id,sale});if(!op)throw Error('保存できません。');await sync.flush();const pending=sync.getQueue().find(x=>x.command.operationId===op);if(pending)throw Error(pending.error||'未同期です。オンラインで同期完了を確認してください。');await sync.reload();el('eventSaleMessage').textContent='売上を登録しました。';}
 catch(e){el('eventSaleMessage').textContent=e.message;}
 finally{calendarSaleSaving=false;el('eventSaleConfirm').disabled=false;refreshCalendarSale();}
};
root.bizEstimateDocuments=()=>enabled?(rows.documents||[]).map(r=>({...r.payload,documentId:r.id})):original.loadConfirmedHistory().map(d=>({...d,confirmed:true}));
// Include lifecycle history: a cancelled sale remains reliable identity evidence.
root.bizEstimateSales=()=>enabled?[...(rows.sales||[]),...(rows.receivables||[])].map(r=>({...r.payload,id:r.id})):bizState.sales;
function hydrate(value){
 rows=value;root.TsukinowaAccountingUI?.hydrate(value);
 try{
  for(const [key,name] of [['estimates','estimates'],['projects','projects'],['sales','sales'],['payments','payments'],['calendar','calendarLinks']])bizState[key]=(value[name]||[]).map(r=>({...copy(r.payload),id:r.id,...(key==='estimates'?{displayCreatedAt:r.createdAt}:{} )})).filter(r=>!r.deletedAt&&(!['sales','estimates','projects'].includes(key)||root.TsukinowaAccounting.live(r)));
  for(const e of bizState.estimates){if(!e.snapshot)e.snapshot=(value.documents||[]).find(r=>r.id===e.documentId||r.id===e.historyId)?.payload.snapshot;if(!e.workDate)e.workDate=e.snapshot?.workDate||'';}
  bizState.audit=(value.auditLogs||[]).map(r=>({id:r.id,at:root.TsukinowaCloudCore.displayTimestamp(r.timestamp),user:r.userId,action:r.action,detail:r.entityType+' / '+r.entityId,before:r.before,after:r.after}));
  history=(value.documents||[]).filter(r=>!r.payload.deletedAt&&!root.TsukinowaTestCleanup.removed(r.payload)).map(r=>({...copy(r.payload.snapshot),documentId:r.id,historyId:r.id,cloudRevision:r.revision,documentStatus:r.payload.status||'active',statusReason:r.payload.reason||'',revisedFromDocumentId:r.payload.revisedFromDocumentId||'',duplicateOfDocumentId:r.payload.duplicateOfDocumentId||'',revisedToDocumentId:r.payload.revisedToDocumentId||'',savedAt:root.TsukinowaCloudCore.displayTimestamp(r.createdAt)})).sort((a,b)=>b.savedAt.localeCompare(a.savedAt));
  bizRefreshAll();renderConfirmedHistory();receiptOptions();
 }finally{}
 completePendingInvoice();root.TsukinowaBalanceUI?.refresh();refreshCalendarSale();
 // Hydration is read-only; historical accounting repair never runs on login/reload.

}
function completePendingInvoice(){
 const intent=pendingInvoice;
 if(!intent?.committed||!bizState.estimates.some(e=>e.id===intent.estimateId&&e.status?.startsWith('受注')))return;
 pendingInvoice=null;
 bizConvertEstimateRecordToInvoice(intent.estimateId);
}
function download(value,name,type='application/json'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([typeof value==='string'?value:JSON.stringify(value,null,2)],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function readOnly(value){
 for(const input of document.querySelectorAll('#pageChohyo input,#pageChohyo select,#pageChohyo textarea')){if(value){if(input.dataset.formalDisabled===undefined)input.dataset.formalDisabled=String(input.disabled);input.disabled=true;}else if(input.dataset.formalDisabled!==undefined){input.disabled=input.dataset.formalDisabled==='true';delete input.dataset.formalDisabled;}}
 for(const button of document.querySelectorAll('#itemsCard button,#pageChohyo [data-formal-edit]'))button.disabled=value;
}
function unchanged(){return !!viewBaseline&&root.TsukinowaCloudCore.canonical(root.TsukinowaBusiness.cleanSnapshot(collectFormState()))===viewBaseline;}
root.collectFormState=function(){const s=original.collectFormState();if(s.docType==='estimate')s.workDate=el('salesDate').value||'';if(!docId)docId='doc_'+uuid();if(enabled&&s.docType==='onoda'&&!docRevision&&!revisionSource)docId=history.find(h=>h.documentStatus==='active'&&h.docType==='onoda'&&h.invoiceDate?.slice(0,7)===s.invoiceDate?.slice(0,7))?.documentId||'onoda_'+s.invoiceDate.slice(0,7);return {...formBase,...(revisionSource?.snapshot||{}),...s,month:docRevision||formBase.historyId?formBase.month||s.month:s.month,customerCompany:el('customerCompany')?.value||'',customerAddress:el('customerAddress')?.value||'',_cloudIdentity:identity,documentId:docId,cloudRevision:docRevision,...(enabled&&docType==='receipt'?{saleId:el('receiptSale')?.value||'',paymentDate:docRevision&&formBase.documentId===docId&&formBase.paymentDate?formBase.paymentDate:s.invoiceDate||''}:{})};};
root.setDocType=function(type){const newDraft=!_simpleRestoring;if(newDraft){pendingInvoice=null;readOnly(false);viewBaseline=null;}const r=original.setDocType(type);/* Save the outgoing Onoda draft before assigning the new document ID. */if(newDraft){revisionSource=null;formBase={};if(el('receiptSale'))el('receiptSale').value='';for(const k of ['customerCompany','customerAddress'])if(el(k))el(k).value='';docId='doc_'+uuid();docRevision=0;if(type==='estimate')el('salesDate').value='';}if(el('onodaRegenerate'))el('onodaRegenerate').hidden=type!=='onoda';receiptOptions();return r;};
root.applyFormState=function(s,type){pendingInvoice=null;readOnly(false);viewBaseline=null;revisionSource=null;formBase=copy(s);original.applyFormState(s,type);docId=s.documentId||(enabled?'doc_'+uuid():'legacy_'+encodeURIComponent(s.historyId||uuid()));docRevision=s.cloudRevision||0;for(const k of ['customerCompany','customerAddress'])if(el(k))el(k).value=s[k]||'';receiptOptions();if(el('receiptSale'))el('receiptSale').value=s.saleId||'';if(s.historyId||s.cloudRevision){viewBaseline=root.TsukinowaCloudCore.canonical(root.TsukinowaBusiness.cleanSnapshot(collectFormState()));readOnly(true);}};
root.loadConfirmedHistory=function(){return enabled?history:original.loadConfirmedHistory();};
root.writeConfirmedHistory=function(value){if(!enabled)return original.writeConfirmedHistory(value);throw Error('共有帳票は正式保存から更新してください。');};
root.saveConfirmedHistory=function(captured){
 const snapshot=captured||collectFormState();
 if(snapshot.docType==='receipt'&&(!snapshot.customerName?.trim()||!(Number(snapshot.receiptTotal)>0)||!snapshot.invoiceDate||!snapshot.paymentMethod)){alert('お客様名・領収金額・日付・支払方法を確認してください。');return false;}
 if(!enabled){const result=original.saveConfirmedHistory(snapshot);const saved=original.loadConfirmedHistory().find(h=>h.documentId===docId);if(saved)formBase=copy(saved);recalc();return result;}
 if(viewBaseline){if(!unchanged())alert('正式帳票は直接変更できません。訂正版を作成してください');return false;}
 if(!ready()||_simpleArchiveMode)return;
 if(snapshot._cloudIdentity!==identity){alert('アカウントが変更されたため、この帳票は保存していません。元のアカウントで開き直してください。');return;}
 if(!snapshot.customerName?.trim()){alert('顧客名を入力してください。');return;}
 // Duplicate clicks use the same queued command. A later edit gets its own revision check.
 const clean=root.TsukinowaBusiness.cleanSnapshot(snapshot);
 const queued=sync.getQueue().find(x=>x.command.type==='saveDocument'&&x.command.snapshot.documentId===clean.documentId);
 if(queued){
  if(root.TsukinowaCloudCore.canonical(queued.command.snapshot)!==root.TsukinowaCloudCore.canonical(clean))alert('この帳票は同期中です。同期完了後に保存内容を確認してください。');
  return;
 }
 const previous=history.find(h=>h.documentId===clean.documentId);if(previous){const stored=rows.documents.find(r=>r.id===clean.documentId)?.payload.snapshot;if(root.TsukinowaCloudCore.canonical(stored)!==root.TsukinowaCloudCore.canonical(clean))return alert('正式帳票は上書きできません。「訂正版を作成」を使用してください。');}
 command({type:'saveDocument',snapshot:clean,expectedRevision:snapshot.cloudRevision||0,...(revisionSource?{revisedFromDocumentId:revisionSource.id,expectedParentRevision:revisionSource.revision,reason:revisionSource.reason}:{})});
};
async function prepareFormalOutput(){
 if(viewBaseline||docRevision){
  if(!unchanged()){alert('正式帳票は直接変更できません。訂正版を作成してください');return false;}
  // Use the authoritative saved snapshot; neither save nor flush is part of this branch.
  original.applyFormState({...copy(formBase),cloudRevision:docRevision},formBase.docType);readOnly(true);return true;
 }
 if(!enabled)return saveConfirmedHistory()!==false;
 if(!ready())return false;
 const target=collectFormState();
 saveConfirmedHistory();await sync.flush();
 if(docId!==target.documentId||docType!==target.docType)return false;
 if(!docRevision){showError(lastStatus.error||'端末に保存済み・Firestore反映待ち。正式番号は接続後に採番します。');return false;}
 if(!unchanged()){alert('正式帳票は直接変更できません。訂正版を作成してください');return false;}
 original.applyFormState({...copy(formBase),cloudRevision:docRevision},formBase.docType);
 viewBaseline=root.TsukinowaCloudCore.canonical(root.TsukinowaBusiness.cleanSnapshot(collectFormState()));readOnly(true);return true;
}
function acceptCompanyProfile(value,fromCache=false){
 if(fromCache&&companyProfileLoaded)return; // A cache snapshot must not overwrite a confirmed server value.
 if(!fromCache){companyProfileLoaded=true;profileError='';}
 companyProfileRow=value?.payload?.type==='companyProfile'?value.payload:null;
 root.applyCompanyProfile?.();
 if(companyProfileLoaded)root.dispatchEvent(new Event(profileReadyEvent));
}
function reloadCompanyProfile(){
 if(profileRead)return profileRead;
 const epoch=profileEpoch,current=client;
 const request=current.readCompanyProfile().then(value=>{
  if(epoch===profileEpoch&&!companyProfileLoaded)acceptCompanyProfile(value);
 }).catch(error=>{
  if(epoch===profileEpoch&&profileRead===request&&!companyProfileLoaded){profileError=error.code||'unavailable';root.applyCompanyProfile?.();}
 }).finally(()=>{if(profileRead===request)profileRead=null;});
 profileRead=request;return request;
}
function primeStaffIssuer(){
 const state=client?.getState();
 if(enabled&&state?.phase==='ready'&&state.role==='staff'&&!companyProfileLoaded&&profileError!=='permission-denied')void reloadCompanyProfile();
}
function waitForCompanyProfile(){
 if(profileError==='permission-denied')return Promise.resolve();
 return new Promise(resolve=>{
  const done=()=>{clearTimeout(timeout);root.removeEventListener(profileReadyEvent,done);resolve();};
  const epoch=profileEpoch;
  const timeout=setTimeout(()=>{
   if(epoch===profileEpoch&&!companyProfileLoaded){
    // Release an unresolved read so the next attempt can retry.
    profileRead=null;profileError=profileError||'timeout';root.applyCompanyProfile?.();
   }
   done();
  },8000);
  root.addEventListener(profileReadyEvent,done,{once:true});
  // iOS can sync the document list without the separate issuer subscription delivering. Repair the read, not the invoice.
  reloadCompanyProfile().then(()=>{if(companyProfileLoaded||profileError==='permission-denied')done();});
 });
}
async function issuerProfileReadyForDocument(type,{preview=false}={}){
 const staff=client?.getState()?.role==='staff',bankDoc=['invoice','onoda'].includes(type),epoch=profileEpoch;
 if(!enabled||!staff&&(preview||!bankDoc||!matchMedia('(max-width:800px)').matches))return true;
 if(preview?(!sync||client?.getState()?.phase!=='ready'):!ready())return false;
 if(!companyProfileLoaded&&!pendingProfile()){
  const button=preview?null:document.querySelector('.btn-print'),label=button?.textContent;
  if(button){button.textContent='発行元情報を確認中…';button.disabled=true;}
  try{await waitForCompanyProfile();}
  finally{if(button){button.textContent=label;button.disabled=false;}}
 }
 if(epoch!==profileEpoch)return false;
 if(!companyProfileLoaded&&!pendingProfile()){
  if(!preview)alert(profileError==='permission-denied'
   ?'このアカウントでは発行元情報を読み込めません。管理者に「振込先の閲覧権限」を確認してください。請求書は変更されていません。'
   :'振込先を取得できませんでした。接続を確認して、同じ請求書から再ダウンロードしてください。');
  return false;
 }
 const p=companyProfileState().profile;
 const missing=[];
 if(staff&&!['postalCode','address','phone','email'].every(k=>String(p?.[k]||'').trim()))missing.push('会社情報');
 if(staff&&!/^data:image\/(png|jpeg);base64,/.test(p?.sealImage||''))missing.push('印影');
 if(bankDoc&&(p||staff)&&!['bankName','bankBranch','bankAccountNumber','bankAccountHolder'].every(k=>String(p?.[k]||'').trim()))missing.push('振込先');
 if(missing.length){if(!preview)alert(missing.join('・')+'が未登録です。管理者に「設定 ＞ 発行元情報」の確認を依頼してください。');return false;}
 return true;
}
let pdfOutputPending=false;
root.doPrint=async function(){
 if(pdfOutputPending)return;
 pdfOutputPending=true;
 try{
  const target=collectFormState();
  if(await issuerProfileReadyForDocument(target.docType)&&docId===target.documentId&&docType===target.docType&&await prepareFormalOutput()&&docId===target.documentId&&docType===target.docType)return await original.doPrint();
 }finally{pdfOutputPending=false;}
};
const originalSystemPrint=root.systemPrint;
root.systemPrint=async function(){
 const target=collectFormState();
 if(await issuerProfileReadyForDocument(target.docType)&&docId===target.documentId&&docType===target.docType&&await prepareFormalOutput()&&docId===target.documentId&&docType===target.docType)return originalSystemPrint();
};
root.onodaStorageKey=function(month){if(!enabled)return original.onodaStorageKey(month);return 'tsukinowa_cloud_onoda_'+identity.replaceAll('/','_')+'_'+month;};
root.saveOnodaDraft=function(){if(enabled&&!sync)return;return original.saveOnodaDraft();};
root.restoreOnodaDraft=function(){
 if(!enabled){original.restoreOnodaDraft();return root.importOnodaFromCalendar({month:currentMonthKey(),silent:true});}
 if(!sync)return;
 return root.importOnodaFromCalendar({month:currentMonthKey(),silent:true});
};
root.bizEstimateFromHistory=function(id){return original.bizEstimateFromHistory(id);};
root.bizPersist=function(){if(!enabled)return original.bizPersist();};
root.bizAudit=function(a,d){if(!enabled)return original.bizAudit(a,d);};
root.bizAcceptEstimate=function(id,invoice=false){
 if(bizEstimateIssuedNotice(id))return;
 if(!enabled)return original.bizAcceptEstimate(id,invoice);
 if(!ready())return;
 const estimate=bizState.estimates.find(e=>e.id===id);if(!estimate)return;
 let workDate=estimate.workDate||estimate.snapshot?.workDate||'';
 if(estimate.status?.startsWith('受注')&&!invoice){workDate=prompt('施工日 YYYY-MM-DD（未定なら空欄）',workDate);if(workDate===null)return;}
 try{if(workDate.trim())root.TsukinowaAccounting.date(workDate.trim());}catch(e){return alert(e.message);}
 if(invoice&&pendingInvoice?.estimateId===id)return;
 const operationId=uuid();
 // Opening the editor is a page action. A replayed command may accept the estimate only.
 pendingInvoice=invoice?{operationId,estimateId:id,committed:false}:null;
 if(!command({type:'acceptEstimate',estimateId:id,workDate:workDate.trim(),expectedRevision:sync.getRevision('estimates',id),operationId}))pendingInvoice=null;
};
root.bizConvertEstimateRecordToInvoice=function(id){
 if(bizEstimateIssuedNotice(id))return;
 if(!enabled)return original.bizConvertEstimateRecordToInvoice(id);if(!ready())return;
 const estimate=bizState.estimates.find(x=>x.id===id);if(!estimate)return;
 if(!estimate.status?.startsWith('受注'))return bizAcceptEstimate(id,true);
 const existing=bizState.sales.find(s=>s.estimateId===id||(estimate.calendarEventId&&s.calendarEventId===estimate.calendarEventId));
 // A shared calendar can block duplicate creation but cannot establish estimate identity.
 if(existing)return alert('関連する売上が既にあります。保存帳票・売上台帳で関連を確認してください。ここから売上を重複作成しません。');
 const source=history.find(h=>h.docType==='estimate'&&(h.historyId===estimate.historyId||h.documentId===estimate.documentId));if(!source)return alert('元の見積を読み込み直してください。');
 const draft={...copy(source),docType:'invoice',documentId:'invoice_'+id,historyId:'',cloudRevision:0,invoiceNo:'',numberingMinute:undefined,numberingSequence:undefined,invoiceDate:todayISO(),salesDate:estimate.workDate||'',calendarEventId:estimate.calendarEventId||'',estimateId:id,projectId:estimate.projectId||''};
 applyFormState(draft,'invoice');bizSwitchPage('chohyo');
};
root.convertEstimateToInvoice=function(){if(!enabled)return original.convertEstimateToInvoice();if(!bizCurrentEstimateId)return alert('先に見積を正式保存して、見積履歴から受注してください。');bizConvertEstimateRecordToInvoice(bizCurrentEstimateId);};

const paymentFlights=new Map();
async function registerPayment(value){
 const sale=bizState.sales.find(s=>s.id===value.saleId);
 const snapshot=history.find(h=>h.docType==='onoda'&&(h.saleId===value.saleId||h.documentId===sale?.documentId));
 if(snapshot&&TsukinowaBusiness.onodaTotals(snapshot).carryoverAmount&&value.amount>bizOutstanding(sale||{id:value.saleId,amount:0}))throw Error('前月未入金分を含む合算入金は、本月分と過去分を元の売上・未収へ分けて登録してください。自動分配は行いません。');
 if(paymentFlights.has(value.saleId))return paymentFlights.get(value.saleId);
 const task=(async()=>{
  if(!enabled){const sale=bizState.sales.find(s=>s.id===value.saleId);if(!sale||bizOutstanding(sale)<=0)throw Error('有効な未入金の対象売上を選択してください。');bizState.payments.push({...value,id:'pay_'+uuid(),date:value.paymentDate,confirmation:value.method==='現金'?'cash-received':'bank-confirmed',createdAt:new Date().toISOString()});bizAudit('入金登録',`${sale.customer} ${value.amount}円`);bizPersist();bizRefreshAll();return true;}
  if(!ready())return false;
  // A payment still in the outbox for this sale, or an earlier refused operation that would hold this one, is explained at once
  // (its own reason, amount and date) instead of queuing a payment that silently waits; nothing new is queued.
  const queued=sync.getQueue().find(x=>x.command.type==='payment'&&x.command.saleId===value.saleId);
  if(queued)return paymentBlocked('前の入金（'+bizMoney(queued.command.amount)+'円・'+queued.command.paymentDate+'）が未同期です：'+pendingMessage(queued.command.operationId),queued);
  const head=sync.holderFor({type:'payment',saleId:value.saleId});if(head)return paymentBlocked(heldMessage(head),head);
  // The server refuses a payment above the open amount, and a refused command holds every later write (正式保存 included) until it is
  // resolved. Refuse it here before it reaches the outbox (e.g. 対象売上 switched after the amount was prefilled for another sale).
  const target=(root.TsukinowaAccountingUI?.getData?.().sales||[]).find(s=>s.id===value.saleId);
  if(target&&Number(value.amount)>bizOutstanding(target))throw Error('未収金額を超える入金です。既存入金を確認してください。');
  // Persist both IDs in the existing outbox before sending. Retries replay this command.
  const op=command({...value,type:'payment',paymentId:'pay_'+uuid(),operationId:uuid(),manualConfirmed:true});if(!op)return false;
  await sync.flush();const left=sync.getQueue().find(x=>x.command.operationId===op);
  return left?paymentBlocked('入金（'+bizMoney(left.command.amount)+'円・'+left.command.paymentDate+'）は未同期です：'+pendingMessage(op),left):true;
 })();paymentFlights.set(value.saleId,task);
 try{return await task;}finally{paymentFlights.delete(value.saleId);}
}
// A refused or held operation is resolved in the cloud screen (同期を再試行 / 競合を保管して次の同期へ); offer to open it from the payment flow.
function paymentBlocked(message,item){
 if(item.blocked||sync.heldBy(item.command.operationId)){if(confirm(message+'\n\nクラウド画面を開いて解消しますか？'))root.bizOpenCloudAccount?.();}else alert(message);
 return false;
}
root.selectSaleForPayment=function(id){if(enabled&&!ready())return;return original.selectSaleForPayment(id);};
root.matchBankSale=function(bankId,saleId){if(!enabled)return original.matchBankSale(bankId,saleId);if(!ready()||client.getState().role!=='admin')return;const b=bizState.bank.find(x=>x.id===bankId);if(!b)return;const pending=bizState.payments.filter(p=>p.saleId===saleId&&p.confirmation==='pending-bank'&&p.amount===b.incoming);if(pending.length>1)return alert('同額の仮入金が複数あります。照合前に管理者が確認してください。');command({type:'confirmBank',bankId:b.key||bankId,localBankId:bankId, saleId,amount:b.incoming,paymentDate:b.date,pendingPaymentId:pending[0]?.id||''});};
// Cloud: a sale comes from a formal 請求書／領収書 or from a 日程 (帳票なしで入金登録); never a free-standing manual sale.
root.openManualSale=function(){if(!enabled)return original.openManualSale();
 let d=el('saleEntryChooser');
 if(!d){d=document.createElement('dialog');d.id='saleEntryChooser';d.className='dd-dialog sale-entry';
  d.innerHTML='<h3>売上登録</h3><p class="biz-muted">売上は正式帳票の保存、または日程から登録します。</p><div class="sale-entry-options"><button type="button" class="biz-btn primary" data-sale-entry="invoice">請求書を作成</button><button type="button" class="biz-btn" data-sale-entry="receipt">領収書を作成</button><button type="button" class="biz-btn" data-sale-entry="event">帳票なしで入金登録</button></div><div class="biz-actions"><button type="button" class="biz-btn" data-sale-entry="">閉じる</button></div>';
  d.addEventListener('click',e=>{const b=e.target.closest('[data-sale-entry]');if(!b)return;d.close();const v=b.dataset.saleEntry;
   if(v==='invoice'||v==='receipt'){root.bizSwitchPage('chohyo');root.setDocType(v);}else if(v==='event')root.bizNewLocalEvent(root.todayISO(),true);});
  document.body.append(d);}
 d.showModal();};
root.bizGoogleMergeEvent=function(e){if(!enabled)return original.bizGoogleMergeEvent(e);if(!ready())throw Error('クラウドにログインしてください。');if(!sync.hasServerData())throw Error('クラウドの日程を読み込み中です。数秒待ってからもう一度実行してください。');const known=e.googleEventId?bizState.calendar.find(x=>x.googleEventId===e.googleEventId):null;command({type:'calendar',event:copy(e),...(e.googleEventId?{existingId:known?.id||''}:{})});return known?'updated':'added';};
root.bizLoadDocFromEvent=function(e,type){if(!enabled)return original.bizLoadDocFromEvent(e,type);if(!ready())return;if(original.bizLoadDocFromEvent(e,type)===false)return;if(viewBaseline)bizRestoreDocumentLinks(formBase);if(!docRevision&&type!=='receipt'){docId=type+'_'+e.id;docRevision=sync.getRevision('documents',docId);}if(type==='receipt'){const sale=bizState.sales.find(x=>x.calendarEventId===e.id);if(sale)el('receiptSale').value=sale.id;}};
root.bizSwitchPage=function(page){if(enabled&&client?.getState().role==='staff'&&!['calendar','estimates','chohyo','savedDocs'].includes(page))page='calendar';if(page!==document.querySelector('#bizNav button.active')?.dataset.page)pendingInvoice=null;if(page==='chohyo'||page==='savedDocs')primeStaffIssuer();return original.bizSwitchPage(page);};
// Google Calendar 連携 removed (2026-12-09): nothing is pushed to Google any more; kept as a no-op for existing callers.
function patchPending(){}
function clearView(){companyProfileRow=null;companyProfileLoaded=false;profileSig='c';root.applyCompanyProfile?.();readOnly(false);viewBaseline=null;formBase={};root.TsukinowaHistoricalUI?.close();root.TsukinowaBalanceUI?.close();pendingInvoice=null;revisionSource=null;history=[];rows={};root.TsukinowaAccountingUI?.hydrate({});for(const key of ['estimates','projects','sales','payments','calendar','audit','expenses','bank'])bizState[key]=[];try{bizRefreshAll();renderConfirmedHistory();if(docType==='onoda')makeBlankOnodaMonth();else resetNormalFormBlank();if(el('bizJobMemo'))el('bizJobMemo').value='';if(el('receiptSale'))el('receiptSale').value='';docId='';docRevision=0;bizClearDocLink();}finally{}}
const documentLabels={active:'有効',void:'無効',cancelled:'取消',duplicate:'重複',revised:'訂正済'};
function duplicateReceiptCandidates(record){
 return (rows.documents||[]).filter(r=>root.TsukinowaBusiness.duplicateBankReceiptPair(record?.payload,r.payload));
}
function duplicateReceiptAction(documentId){
 if(!enabled||!sync||client?.getState().phase!=='ready'||client.getState().role!=='admin')return null;
 const record=(rows.documents||[]).find(r=>r.id===documentId);
 if(!record||!record.payload.paymentId)return null;
 const wrong=(rows.payments||[]).find(r=>r.id===record.payload.paymentId)?.payload;
 if(!wrong||wrong.deletedAt||wrong.bankTxnId||wrong.bankId||wrong.bankTransactionDate||wrong.platformSettlementBankId)return null;
 const candidates=duplicateReceiptCandidates(record);
 if(!candidates.length)return null;
 return {documentNo:record.payload.snapshot.invoiceNo,run:()=>deleteDuplicateBankReceipt(record,candidates)};
}
function confirmDuplicateReceiptNumbers(wrongNo,keeperNo){
 return new Promise(resolve=>{
  const d=document.createElement('dialog');d.id='duplicateReceiptConfirm';d.className='dd-dialog';d.setAttribute('aria-label','重複領収書を取り消す');
  d.style.cssText='position:fixed;inset:0;margin:auto;width:min(460px,calc(100vw - 28px));max-height:90vh;overflow:auto;padding:20px;box-sizing:border-box;border:1px solid var(--dd-line,#d4ddd7);border-radius:12px;background:var(--dd-panel,#fff);color:var(--dd-fg,#26332e);box-shadow:0 20px 60px rgba(0,0,0,.25)';
  d.innerHTML='<h3>重複領収書を取り消す</h3><p style="margin:10px 0 8px">取り消す：<strong data-void style="color:#a53c33"></strong><br>残す：<strong data-keep></strong></p>'+
   '<p style="margin-bottom:12px">重複した売上・入金と、この領収書から自動作成された日程だけを取り消します。銀行明細は変更しません。</p>'+
   '<label>取り消す領収書の番号を入力<input style="display:block;width:100%;margin-top:5px" data-number type="text" autocomplete="off" required></label>'+
   '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="biz-btn" data-back>戻る</button>'+
   '<button type="button" class="biz-btn primary" data-submit disabled>重複取消を確定</button></div>';
  d.querySelector('[data-void]').textContent='No.'+wrongNo;
  d.querySelector('[data-keep]').textContent='No.'+keeperNo;
  const input=d.querySelector('[data-number]'),submit=d.querySelector('[data-submit]');
  input.addEventListener('input',()=>{submit.disabled=input.value.trim()!==wrongNo;});
  submit.onclick=()=>{if(input.value.trim()===wrongNo)d.close('confirmed');};
  d.querySelector('[data-back]').onclick=()=>d.close();
  d.addEventListener('close',()=>{const yes=d.returnValue==='confirmed';d.remove();resolve(yes);},{once:true});
  document.body.append(d);d.showModal();
 });
}
async function deleteDuplicateBankReceipt(record,candidates){
 if(!ready()||client.getState().role!=='admin')return false;
 const pays=new Map((rows.payments||[]).map(r=>[r.id,r.payload])),wrong=pays.get(record.payload.paymentId);
 if(!wrong||wrong.bankTxnId||wrong.bankId||wrong.bankTransactionDate||wrong.platformSettlementBankId||candidates.length!==1){
  alert('取消対象が銀行照合済み、または残す領収書を1件に特定できません。データは変更していません。');return false;
 }
 const saved=candidates[0],one=record.payload.snapshot.invoiceNo,two=saved.payload.snapshot.invoiceNo;
 if(!navigator.onLine||sync.getQueue().length){alert('オンラインで、ほかの操作の同期が完了してから実行してください。');return false;}
 if(!await confirmDuplicateReceiptNumbers(one,two))return false;
 try{
  await sync.service.execute({type:'cancelDuplicateBankReceipt',operationId:uuid(),documentId:record.id,expectedRevision:record.revision,
   keeperId:saved.id,keeperRevision:saved.revision,confirmedWrongNo:one,confirmedKeeperNo:two});
  alert('重複領収書を取り消しました。残す領収書と銀行明細は変更していません。');
  return true;
 }catch(e){alert('取消できません：'+e.message);return false;}
}
function manageDocument(index,action){
 if(!enabled||!ready()||client.getState().role!=='admin')return alert('帳票管理は管理者のみ実行できます。');
 {const head=sync.holderFor({type:'documentStatus'});if(head)return alert(heldMessage(head));}
 const h=history[index];if(!h||h.documentStatus!=='active')return alert('有効な帳票を選択してください。');
 if(action!=='revision'){const p=rows.documents.find(r=>r.id===h.documentId)?.payload;const saleId=p?.saleId||p?.receivableId||(['invoice','onoda'].includes(h.docType)?'sale_'+h.documentId:h.saleId);const linked=(rows.payments||[]).filter(r=>!r.payload.deletedAt&&r.payload.confirmation!=='bank-marker'&&(r.payload.saleId===saleId||r.id===(p?.paymentId||'pay_'+h.documentId)));if(linked.length)return alert('関連入金があります。先に付款関係・返金・取消を処理するか、訂正版を作成してください。');}
 const reason=prompt(action==='revision'?'訂正理由（新帳票を正式保存するまで原帳票は有効です）':'無効化の理由');if(!reason?.trim())return;
 if(action==='revision'){
  const source=rows.documents.find(r=>r.id===h.documentId),draft={...copy(h),documentId:'doc_'+uuid(),historyId:'',invoiceNo:'',numberingMinute:undefined,numberingSequence:undefined,cloudRevision:0};
  applyFormState(draft,h.docType);revisionSource={id:h.documentId,revision:h.cloudRevision,reason,snapshot:copy(source.payload.snapshot)};
  bizSwitchPage('chohyo');alert('訂正版の下書きを作成しました。内容を編集し「正式保存」してください。原本と売上・入金の関係は保持されます。');return;
 }
 if(action==='duplicate')return chooseDuplicate(h,reason);
 const duplicateOfDocumentId='';
 if(command({type:'documentStatus',documentId:h.documentId,status:action,reason,duplicateOfDocumentId:duplicateOfDocumentId?.trim()||'',expectedRevision:h.cloudRevision}))alert('帳票の変更を保存中です。結果をお知らせします。');
}
function chooseDuplicate(h,reason){
 const candidates=history.filter(t=>t.documentId!==h.documentId&&t.documentStatus==='active'&&t.docType===h.docType&&String(t.customerName||'').normalize('NFKC').replace(/\s/g,'')===String(h.customerName||'').normalize('NFKC').replace(/\s/g,''))
 .filter(t=>!t.invoiceDate||!h.invoiceDate||Math.abs(Date.parse(t.invoiceDate)-Date.parse(h.invoiceDate))<=31*86400000).sort((a,b)=>(a.invoiceDate||'').localeCompare(b.invoiceDate||''));
 if(!candidates.length)return alert('同じ種類・お客様の有効な原帳票（31日以内）がありません。無効化を使用してください。');
 const dialog=document.createElement('dialog');dialog.style.cssText='max-width:90vw;width:520px;padding:20px';const title=document.createElement('h3');title.textContent='重複の原帳票を選択';dialog.append(title);
 const select=document.createElement('select');select.style.maxWidth='100%';select.setAttribute('aria-label','原帳票');for(const t of candidates)select.add(new Option('No.'+t.invoiceNo+' ｜ '+t.invoiceDate+' ｜ '+bizMoney(root.TsukinowaBusiness.total(t)),t.documentId));dialog.append(select);
 for(const [text,fn] of [['重複として無効',()=>{command({type:'documentStatus',documentId:h.documentId,status:'duplicate',reason,duplicateOfDocumentId:select.value,expectedRevision:h.cloudRevision});dialog.close();}],['取消',()=>dialog.close()]]){const b=document.createElement('button');b.textContent=text;b.onclick=fn;dialog.append(b);}dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
}
root.exportCloudDiagnostics=function(){if(ready())download({exportedAt:new Date().toISOString(),records:rows,pending:sync.getQueue()},'tsukinowa-cloud-diagnostics.json');};
root.manageFormalDocument=manageDocument;
root.cleanConfirmedTestData=async function(){
 try{
  if(!ready()||client.getState().role!=='admin')throw Error('管理者のみ実行できます。');
  await sync.flush();if(sync.getQueue().length)throw Error('同期完了後に再実行してください。');
  const C=root.TsukinowaTestCleanup,records=Object.fromEntries(await Promise.all(C.COLLECTIONS.map(async n=>[n,await client.listRecords(n)]))),plan=C.plan(records);
  if(!plan.length)return alert('確認済みテストデータは清理済みです。');
  // Retain a recoverable original before the audited atomic soft deletion.
  const backup={companyId:client.getState().companyId,exportedAt:new Date().toISOString(),records};
  const key='tsukinowa_cloud_test_cleanup_backup_'+identity.replaceAll('/','_');
  localStorage.setItem(key,JSON.stringify(backup));if(!localStorage.getItem(key))throw Error('清理前バックアップを保存できません。');
  const result=await sync.service.execute({type:'cleanTestData',operationId:uuid(),deletedAt:new Date().toISOString()});
  alert('確認済みテストデータ '+result.cleaned.length+'件を清理しました。監査・復元用原本は保持されています。');
 }catch(e){alert('テスト清理を停止しました：'+e.message);}
};
async function deleteMisregistration(h){
 try{if(!ready()||client.getState().role!=='admin')throw Error('管理者のみ実行できます。');
 const p=rows.documents.find(r=>r.id===h.documentId);if(!p||!root.TsukinowaBusiness.canDeleteMisregistration(p.payload))throw Error('正式帳票は無効化してください。');
 const reason=prompt('誤登録を削除する理由');if(!reason?.trim())return;
 const key='tsukinowa_misregistration_backup_'+h.documentId;localStorage.setItem(key,JSON.stringify(p));if(!localStorage.getItem(key))throw Error('バックアップ保存に失敗しました。');download(p,'misregistration-'+h.documentId+'.json');
 command({type:'deleteMisregistration',documentId:h.documentId,expectedRevision:h.cloudRevision,reason});
 }catch(e){alert('削除できません：'+e.message);}
}
function archiveDocument(h){
 if(!ready()||client.getState().role!=='admin')return;
 if(!confirm('この無効な帳票を履歴から削除しますか？関連する売上・入金と監査記録は保持されます。'))return;
 const head=sync.holderFor({type:'archiveDocument'});if(head)return alert(heldMessage(head));
 command({type:'archiveDocument',documentId:h.documentId,expectedRevision:h.cloudRevision});
}
function renderDocuments(boxId,kind){
 const box=el(boxId);if(!box)return;const next=document.createDocumentFragment(),q=(el('savedDocSearch')?.value||'').toLowerCase();
 // desktop 保存帳票 (霧藍 design) shows the same actions in month-grouped rows with an 操作▾ menu; 帳票 history and mobile keep the cards
 const lists=!kind&&root.TsukinowaDesktopLists?.active()?root.TsukinowaDesktopLists:null,items=[];
 history.forEach((h,i)=>{
  if(h.documentStatus==='duplicate'&&h.statusReason?.startsWith(root.TsukinowaBusiness.duplicateBankReceiptReason)&&q!==String(h.invoiceNo).toLowerCase())return;
  if(kind&&h.docType!==kind||!kind&&q&&![h.customerName,h.invoiceNo,h.documentId].join(' ').toLowerCase().includes(q))return;
  // parts keep the card order: actions and the balance summary
  const parts=[],add=(text,fn)=>parts.push({text,run:fn});
  const label=`${documentLabels[h.documentStatus]} ｜ ${docTypeLabel(h.docType)} ｜ ${h.customerName||''}`;
  const detail=`${h.sourceType==='historicalPdfImport'?'過去PDF ｜ ':''}No.${h.invoiceNo||''} ｜ ${h.invoiceDate||''} ｜ ID: ${h.documentId}`+(h.statusReason?' ｜ 理由: '+h.statusReason:'')+(h.revisedFromDocumentId?' ｜ 訂正元: '+h.revisedFromDocumentId:'')+(h.duplicateOfDocumentId?' ｜ 原帳票: '+h.duplicateOfDocumentId:'')+(h.revisedToDocumentId?' ｜ 訂正版: '+h.revisedToDocumentId:'');
  if(h.sourceType==='historicalPdfImport'){add('取込原本情報',()=>root.TsukinowaHistoricalUI.showSource(rows.documents.find(r=>r.id===h.documentId).payload));}else{add('開く',()=>openSavedDoc(i));add('再ダウンロード',()=>redownloadSavedDoc(i));}
  if(h.documentStatus!=='active'&&client?.getState().role==='admin'&&root.TsukinowaBusiness.canDeleteMisregistration(rows.documents.find(r=>r.id===h.documentId)?.payload||{}))add('誤登録を削除',()=>deleteMisregistration(h));
  if(client?.getState().role==='admin'&&['void','duplicate','revised','cancelled'].includes(h.documentStatus))add('履歴から削除',()=>archiveDocument(h));
  if(!kind&&h.docType==='receipt'&&h.documentStatus==='active'&&client?.getState().role==='admin'){
   const duplicate=duplicateReceiptAction(h.documentId);if(duplicate)add('重複を削除',duplicate.run);
  }
  if(client?.getState().role==='admin'&&h.documentStatus==='active'){if(h.sourceType!=='historicalPdfImport')add('訂正版を作成',()=>manageDocument(i,'revision'));add('無効にする',()=>manageDocument(i,'void'));add('重複として無効',()=>manageDocument(i,'duplicate'));}
  let summary='',amount=null;
  if(['invoice','onoda'].includes(h.docType)){
   const v=invoiceBalance(h.documentId);amount=v.invoiceAmount;
   summary=`請求額 ${bizMoney(v.invoiceAmount)} ｜ 累計入金額 ${bizMoney(v.paidAmount)} ｜ 未入金残高 ${bizMoney(v.outstandingAmount)} ｜ 入金状態 ${v.paymentStatus}`;parts.push({summary});
   if(v.active&&v.outstandingAmount>0&&client?.getState().role==='admin')add('入金登録',()=>root.openInvoiceBalance(h.documentId,'payment'));
   add('入金履歴',()=>root.openInvoiceBalance(h.documentId));
   if(v.active&&v.outstandingAmount>0)add('未入金残高請求書',()=>root.openInvoiceBalance(h.documentId,'pdf'));
  }else if(typeof root.bizCalcDocumentTotal==='function'){amount=h.docType==='receipt'?(Number(h.receiptTotal)||0):root.bizCalcDocumentTotal(h);}
  if(lists){items.push({date:h.invoiceDate,kind:h.docType,status:h.documentStatus,row:lists.savedRow({id:h.documentId,date:h.invoiceDate,docType:h.docType,kind:(h.sourceType==='historicalPdfImport'?'過去PDF ':'')+docTypeLabel(h.docType),customer:h.customerName||'',number:h.invoiceNo,amount,status:h.documentStatus,info:[detail.replace(/^過去PDF ｜ /,''),summary],actions:parts.filter(x=>x.text)})});return;}
  const row=document.createElement('div');row.className='biz-card';row.dataset.documentId=h.documentId;row.dataset.savedRow='';row.style.cssText='padding:12px;margin-bottom:8px;border:1px solid #ddd';
  const strong=document.createElement('strong');strong.textContent=label;if(h.documentStatus!=='active')strong.style.color='#a23';row.append(strong);
  const p=document.createElement('p');p.textContent=detail;row.append(p);
  for(const x of parts){if(x.summary){const s=document.createElement('p');s.textContent=x.summary;row.append(s);continue;}const b=document.createElement('button');b.type='button';b.className='biz-btn';b.textContent=x.text;b.onclick=x.run;row.append(b);}
  next.append(row);
 });
 if(lists)return lists.render('saved',items);
 if(!next.childNodes.length){box.textContent='保存済み帳票はありません。';return;}
 const syncRows=!kind&&root.TsukinowaDesktopLists?.syncSavedRows;
 if(syncRows)syncRows(box,next);else box.replaceChildren(next);
}
root.renderAllSavedDocs=function(){if(!enabled)return original.renderAllSavedDocs();renderDocuments('allSavedDocsList');};
root.renderConfirmedHistory=function(){if(!enabled)return original.renderConfirmedHistory();renderDocuments('confirmedHistoryList',docType);};
function invoiceBalance(id){
 const doc=rows.documents?.find(r=>r.id===id);if(!doc)throw Error('請求書を読み込み直してください。');
 const anchor=doc.payload.saleId||doc.payload.receivableId||'sale_'+id;const sale=bizState.sales.find(s=>s.id===anchor||s.documentId===id)||(rows.receivables||[]).find(r=>r.id===anchor)?.payload;
 return root.TsukinowaOutstanding.view({...doc,payload:{...doc.payload,amount:doc.payload.amount??sale?.amount??root.TsukinowaBusiness.total(doc.payload.snapshot),documentId:doc.payload.documentId||id,docType:doc.payload.docType||doc.payload.snapshot.docType}},sale,rows.payments||[]);
}
// 日程から売上・入金を登録（請求書・領収書なし）. Cloud reuses registerCalendarSale / calendarSaleChange (admin only).
// Local mode writes the same IDs and fields into bizState: sale calendar_cash_<eventId>; 現金 adds its payment pay_<saleId>
// (cash-received), other methods leave the sale 未収 for 入金登録. Cancel keeps the records as voided (deletedAt).
const CAL_METHODS=['銀行振込','現金','プラットフォーム経由','その他'];
function calendarSaleInput(v){const A=root.TsukinowaAccounting,amount=A.money(v.amount),date=A.date(v.salesDate),customer=String(v.customer||'').trim()||'現金客',content=String(v.content||'').trim(),method=v.paymentMethod,memo=String(v.memo||'');
 if(!content||!(amount>0)||!CAL_METHODS.includes(method))throw Error('内容・金額・入金経路を確認してください。');if(customer.length>200||content.length>200||memo.length>1000)throw Error('入力が長すぎます。');return {amount,date,customer,content,method,memo};}
function calendarSaleState(eventId){
 const e=bizState.calendar.find(x=>x.id===eventId&&!x.deletedAt),sale=e?saleForEvent(eventId):null,admin=!enabled||client?.getState().role==='admin';
 const own=!!sale&&sale.id==='calendar_cash_'+eventId&&['calendar-cash','calendar-manual'].includes(sale.sourceType)&&!sale.documentId;
 const attached=!!sale&&bizState.payments.some(p=>p.saleId===sale.id&&!p.deletedAt&&(p.id!=='pay_'+sale.id||p.bankTxnId||p.bankId));
 const queued=!!eventId&&!!sync?.getQueue().some(x=>x.command.type==='registerCalendarSale'&&x.command.id===eventId);
 return {event:e||null,sale,paid:sale?bizPaid(sale):0,outstanding:sale?bizOutstanding(sale):0,admin,cloud:enabled,
  cancelled:!sale&&!!e?.cancelledSaleId,queued,canRegister:(eventId?!!e:true)&&!sale&&!e?.cancelledSaleId&&!queued&&admin&&!(enabled&&client?.getState().phase!=='ready'),canChange:own&&admin&&!attached,attached};
}
// Why an operation is still in the outbox: its own error, an earlier refused operation that holds it (sync.heldBy), or offline.
const COMMAND_LABELS={calendarLocal:'本地予定',calendarDismiss:'日程の削除',registerCalendarSale:'日程の売上登録',calendarSaleChange:'日程売上の修正・取消',calendar:'Google日程の同期',saveDocument:'帳票の保存',payment:'入金登録',archiveDocument:'履歴から削除',documentStatus:'帳票の状態変更'};
function heldMessage(head){return '先に送信した別の操作（'+(COMMAND_LABELS[head.command.type]||head.command.type)+'）が同期に失敗しているため、この操作は送信待ちです：'+head.error+'　クラウド画面の「同期を再試行」、または「競合を保管して次の同期へ」で解消してから、もう一度操作してください。';}
function pendingMessage(op,fallback='未同期です。オンラインで同期完了を確認してください。'){
 const own=sync?.getQueue().find(x=>x.command.operationId===op);if(!own)return '';if(own.error)return own.error+(own.blocked?'　クラウド画面の「同期を再試行」で再送するか、「競合を保管して次の同期へ」で端末に保管して解除してください（保管した操作はクラウドに登録されません）。':'');
 const head=sync.heldBy(op);if(head)return heldMessage(head);
 return navigator.onLine===false?'オフラインのため未同期です。オンラインで同期完了を確認してください。':lastStatus.error?lastStatus.error+'　自動で再送します。クラウド画面の「同期を再試行」でも再送できます。':fallback;
}
async function cloudCalendarCommand(cmd){
 if(!sync||client?.getState().phase!=='ready')throw Error('クラウドにログインしてから登録してください。');
 const op=command(cmd);if(!op)throw Error('保存できません。');await sync.flush();const pending=pendingMessage(op);
 if(pending)throw Error(pending);await sync.reload();
}
async function registerCalendarSaleFor(eventId,value){
 // Cloud: the command re-checks the event, admin role and existing sales inside the transaction (the listener may lag the save).
 const st=calendarSaleState(eventId);if(!st.admin)throw Error('売上登録は管理者のみです。');if(st.sale)return {saleId:st.sale.id,registered:true};
 if(!enabled&&!st.event)throw Error('日程が見つかりません。');const v=calendarSaleInput(value);
 if(enabled){await cloudCalendarCommand({type:'registerCalendarSale',id:eventId,sale:{salesDate:v.date,customer:v.customer,content:v.content,amount:v.amount,paymentMethod:v.method,memo:v.memo}});return {saleId:'calendar_cash_'+eventId,registered:true};}
 const id='calendar_cash_'+eventId,payId='pay_'+id,cash=v.method==='現金',at=new Date().toISOString(),e=st.event;
 if(bizState.sales.some(s=>s.id===id))throw Error('過去の売上記録があります。管理者が確認してください。');
 bizState.sales.unshift({id,sourceType:cash?'calendar-cash':'calendar-manual',sourceId:eventId,documentId:'',documentStatus:'active',docType:'manual',invoiceNo:'',customer:v.customer,content:v.content,amount:v.amount,salesDate:v.date,saleDate:v.date,invoiceDate:'',paymentMethod:v.method,calendarEventId:eventId,googleEventId:e.googleEventId||'',manualConfirmed:true,memo:v.memo,paymentIds:cash?[payId]:[],paymentVersion:0,createdAt:at});
 if(cash)bizState.payments.push({id:payId,paymentId:payId,saleId:id,sourceType:'calendar-cash',sourceId:eventId,documentId:'',amount:v.amount,paymentDate:v.date,date:v.date,method:'現金',confirmation:'cash-received',memo:v.memo||'日程から売上登録',createdAt:at});
 Object.assign(e,{saleId:id,...(cash?{cashSaleId:id}:{}),manualSaleConfirmed:true});
 bizAudit('日程から売上登録',`${v.customer} ${v.amount}円 ${v.method}`);bizPersist();bizRefreshAll();return {saleId:id,registered:true};
}
async function changeCalendarSaleFor(eventId,action,value,reasonText){
 const st=calendarSaleState(eventId),reason=String(reasonText||'').trim();
 if(!st.admin)throw Error('日程から登録した売上の修正・取消は管理者のみです。');if(!st.sale)throw Error('日程から登録した売上が見つかりません。');
 if(!st.canChange)throw Error(st.attached?'入金登録・銀行照合済みの入金があります。先に入金を確認してください。':'帳票に紐づく売上は保存帳票から訂正してください。');
 if(!['edit','cancel'].includes(action))throw Error('操作を指定してください。');if(!reason)throw Error('修正・取消の理由を入力してください。');
 const v=action==='edit'?calendarSaleInput(value):null;
 if(enabled){await cloudCalendarCommand({type:'calendarSaleChange',id:eventId,action,reason,...(v?{sale:{salesDate:v.date,customer:v.customer,content:v.content,amount:v.amount,paymentMethod:v.method,memo:v.memo}}:{})});return {saleId:st.sale.id,[action==='edit'?'edited':'cancelled']:true};}
 const sale=st.sale,payId='pay_'+sale.id,own=bizState.payments.find(p=>p.id===payId&&!p.deletedAt),at=new Date().toISOString(),e=st.event;
 if(action==='cancel'){
  Object.assign(sale,{deletedAt:at,documentStatus:'cancelled',deleteReason:'日程売上を取消／'+reason});if(own)Object.assign(own,{deletedAt:at,deleteReason:'日程売上を取消／'+reason});
  Object.assign(e,{saleId:'',cashSaleId:'',manualSaleConfirmed:false,cancelledSaleId:sale.id});bizAudit('日程売上を取消',`${sale.customer} ${sale.amount}円 ${reason}`);
 }else{
  const cash=v.method==='現金';
  Object.assign(sale,{sourceType:cash?'calendar-cash':'calendar-manual',customer:v.customer,content:v.content,amount:v.amount,salesDate:v.date,saleDate:v.date,paymentMethod:v.method,memo:v.memo,paymentIds:own||cash?[payId]:[],paymentVersion:(sale.paymentVersion||0)+1,editedAt:at,editReason:reason});
  if(cash){const p=bizState.payments.find(x=>x.id===payId),next={id:payId,paymentId:payId,saleId:sale.id,sourceType:'calendar-cash',sourceId:eventId,documentId:'',amount:v.amount,paymentDate:v.date,date:v.date,method:'現金',confirmation:'cash-received',memo:v.memo||'日程から売上登録',deletedAt:null};if(p)Object.assign(p,next);else bizState.payments.push({...next,createdAt:at});}
  else if(own)Object.assign(own,{deletedAt:at,deleteReason:'入金経路を'+v.method+'に修正／'+reason});
  Object.assign(e,{saleId:sale.id,cashSaleId:cash?sale.id:'',manualSaleConfirmed:true});bizAudit('日程売上を修正',`${v.customer} ${v.amount}円 ${v.method} ${reason}`);
 }
 bizPersist();bizRefreshAll();return {saleId:sale.id,[action==='edit'?'edited':'cancelled']:true};
}
root.TsukinowaBusinessUI={companyProfile:()=>companyProfileRow,companyProfileState,
 prepareIssuerPreview(){if(!enabled||client?.getState()?.role!=='staff')return true;const id=docId,type=docType;
  return issuerProfileReadyForDocument(type,{preview:true}).then(ok=>ok&&id===docId&&type===docType);},
 pendingMessage,registerPayment,calendarSale:{state:calendarSaleState,register:registerCalendarSaleFor,change:changeCalendarSaleFor},invoiceBalance,patchPending,
 configure(value){const changed=enabled!==value;enabled=value;if(enabled){if(changed)clearView();el('coreSyncStatus').textContent='ログイン待ち';}else el('coreSyncStatus').textContent='端末内保存';},
 auth(state,instance){client=instance;const next=state.phase==='ready'?`${state.projectId}/${state.companyId}/${state.user.uid}/${state.role}`:'';
  // The core removes listeners on every token refresh, so rebuild once per auth-ready transition.
  if(sync){sync.stop();sync=null;}if(stopProfile){stopProfile();stopProfile=null;}profileEpoch++;profileRead=null;profileError='';clearInterval(timer);const previousIdentity=identity;if(next)identity=next;
  if(!enabled)return;
  root.TsukinowaAccountingUI?.role(state.role);
  if((next&&next!==previousIdentity)||(!next&&state.phase!=='authorizing'))clearView();el('cloudMigration').hidden=state.role!=='admin';root.TsukinowaHistoricalUI?.role(state.role);
  for(const b of document.querySelectorAll('#bizNav button'))b.hidden=state.role==='staff'&&!['calendar','estimates','chohyo','savedDocs'].includes(b.dataset.page);
  if(next)el('bizSyncState').textContent='クラウド共有';
  if(!next){if(state.phase!=='authorizing')identity='';el('coreSyncStatus').textContent=state.phase==='error'?'Firestore同期失敗：'+(state.error||'ログイン状態を確認してください。'):['initializing','authorizing'].includes(state.phase)?'ログイン状態確認中':'ログイン待ち';return;}
  // 発行元情報 (seal, contact, bank): one document that admin AND staff may read; staff-made 帳票 print it too.
  stopProfile=client.listen('settings','companyProfile',(value,meta)=>acceptCompanyProfile(value,meta?.fromCache===true),e=>{if(!companyProfileLoaded){profileError=e.code||'unavailable';root.applyCompanyProfile?.();}console.warn('companyProfile listener',e);});
  primeStaffIssuer();
  try{root.TsukinowaSync.purgeConfirmedSnapshots(localStorage,state);const local=JSON.parse(localStorage.getItem(`tsukinowa_cloud_local_${state.projectId}_${state.companyId}_${state.user.uid}`)||'{}');bizState.expenses=[];bizState.bank=[];
   sync=root.TsukinowaSync.createSync({client,storage:localStorage,snapshotStorage:sessionStorage,online:()=>navigator.onLine,onData:hydrate,onStatus:status,onStorageError:()=>{if(!storageFailureCount++)setTimeout(()=>{storageFailureCount=0;alert('端末内の同期キューを保存できませんでした（端末の保存容量不足などの可能性）。未送信の操作はこの画面を開いている間は保持され、再送されます。同期完了を確認するまで画面を閉じないでください。');},0);},onSuperseded:(cmd,message)=>{if(cmd?.type==='calendarDismiss'){setTimeout(()=>alert('日程を削除できませんでした：'+message+'（端末内にバックアップ済み）'),0);return;}if(!supersededCount++)setTimeout(()=>{const n=supersededCount;supersededCount=0;alert('すでに削除された日程への変更 '+n+'件は保存できませんでした（端末内にバックアップ済み）。同期の失敗としては扱いません。');},0);},onFailure:(cmd,error)=>{if(pendingInvoice?.operationId===cmd.operationId)pendingInvoice=null;if(['documentStatus','deleteMisregistration','archiveDocument'].includes(cmd.type))alert('帳票操作に失敗しました：'+error);},onCommitted:(cmd,result)=>{if(cmd.type==='saveCompanyProfile'&&!pendingProfile())companyProfileRow={type:'companyProfile',...cmd.profile};
    if(cmd.type==='saveDocument'&&result.documentId===docId&&cmd.snapshot.docType===docType&&(result.snapshot?.docType||cmd.snapshot.docType)===docType){docRevision=result.revision;revisionSource=null;el('invoiceNo').value=result.invoiceNo||cmd.snapshot.invoiceNo||'';formBase={...copy(result.snapshot||cmd.snapshot),invoiceNo:el('invoiceNo').value,...(result.numberingMinute?{numberingMinute:result.numberingMinute,numberingSequence:result.numberingSequence}:{})};if(result.snapshot)bizRestoreDocumentLinks(result.snapshot);recalc();viewBaseline=root.TsukinowaCloudCore.canonical(root.TsukinowaBusiness.cleanSnapshot(formBase));readOnly(true);}
    if(cmd.type==='documentStatus')alert('帳票を「'+documentLabels[result.status]+'」に変更しました。');
    if(cmd.type==='archiveDocument')alert('帳票を履歴から削除しました。監査記録は保持されています。');
    if(cmd.type==='deleteMisregistration')alert('誤登録を削除しました。バックアップと監査は保持されています。');
    if(cmd.type==='acceptEstimate'&&cmd.workDate){el('calendarMonth').value=cmd.workDate.slice(0,7);renderCalendarEvents();}
    if(cmd.type==='acceptEstimate'&&pendingInvoice?.operationId===cmd.operationId){pendingInvoice.committed=true;completePendingInvoice();}
    if(cmd.type==='confirmBank'){const b=bizState.bank.find(x=>x.id===cmd.localBankId);if(b){b.matched=true;b.matchType='sale';b.matchId=cmd.saleId;bizPersist();}}
    setTimeout(patchPending,300);
   }});sync.start();timer=setInterval(()=>{sync?.flush();patchPending();},15000);if(state.role==='staff')bizSwitchPage('calendar');
  }catch(e){showError(e.message);}
 },prepareOnodaDraft(month){
  const saved=history.find(h=>h.documentStatus==='active'&&h.docType==='onoda'&&h.invoiceDate?.slice(0,7)===month);
  if(saved){
   const source=rows.documents.find(r=>r.id===saved.documentId);
   if(client.getState().role!=='admin')throw Error('保存済み月次の訂正版は管理者が作成してください。');
   applyFormState({...copy(saved),documentId:'doc_'+uuid(),historyId:'',invoiceNo:'',numberingMinute:undefined,numberingSequence:undefined,cloudRevision:0},'onoda');
   revisionSource={id:saved.documentId,revision:saved.cloudRevision,reason:'最新日程による月次再生成',snapshot:copy(source.payload.snapshot)};
  }else root.setDocType('onoda');
 },calendarDocumentStates(){
  const documents=new Map((rows.documents||[]).map(r=>[r.id,r.payload.status||'active']));
  for(const {id,payload} of rows.estimates||[])documents.set('estimate:'+id,documents.get(payload.documentId||payload.historyId)||payload.documentStatus);
  return documents;
 },duplicateReceiptAction,getSync:()=>sync,getClient:()=>client,enqueue:command,isEnabled:()=>enabled
};
document.addEventListener('DOMContentLoaded',()=>{
 el('pageChohyo').addEventListener('input',()=>{pendingInvoice=null;});
 const badge=document.createElement('span');badge.id='coreSyncStatus';badge.setAttribute('role','status');badge.textContent='端末内保存';el('bizCloudAccountButton').prepend(badge);badge.style.cssText='display:block;font-size:10px;font-weight:normal';
 const controls=document.createElement('div');controls.innerHTML='<div id="cloudMigration" hidden><button class="biz-btn" id="cloudMigrate">旧データを安全に移行</button><p id="cloudMigrationStatus" role="status"></p></div><button class="biz-btn" id="cloudExport">共有データ・未同期をJSON出力</button> <button class="biz-btn" id="cloudCSV">売上CSV</button><button class="biz-btn" id="cloudRetryQueue" hidden>同期を再試行</button><button class="biz-btn" id="cloudArchiveQueue" hidden>競合を保管して次の同期へ</button>';
 el('cloudDialog').append(controls);
 const receipt=document.createElement('div');receipt.id='cloudReceiptFields';receipt.hidden=true;receipt.className='biz-field';receipt.innerHTML='<label for="receiptSale">既存請求書に関連付ける（任意）</label><select id="receiptSale"></select>';el('receiptTotal').parentElement.append(receipt);
 // Hidden compatibility fields preserve loaded snapshots without adding recipient inputs.
 const recipient=document.createElement('div');recipient.hidden=true;recipient.innerHTML='<input id="customerCompany" type="hidden"><input id="customerAddress" type="hidden">';el('customerName').parentElement.append(recipient);
 const cleanupButton=document.createElement('button');cleanupButton.type='button';cleanupButton.className='biz-btn';cleanupButton.textContent='確認済みTest / testデータを清理';cleanupButton.onclick=root.cleanConfirmedTestData;el('pageSettings').append(cleanupButton);
 const discard=document.createElement('button');discard.dataset.formalEdit='true';discard.type='button';discard.className='biz-btn';discard.textContent='下書きを破棄';discard.onclick=()=>{if(docRevision)return alert('正式帳票は削除できません。');revisionSource=null;setDocType(docType);resetNormalFormBlank();if(docType==='onoda')localStorage.removeItem(onodaStorageKey(currentMonthKey()));for(const k of ['customerCompany','customerAddress'])el(k).value='';};el('pageChohyo').prepend(discard);
 const save=document.createElement('button');save.dataset.formalEdit='true';save.type='button';save.className='biz-btn primary';save.textContent='正式保存';save.onclick=()=>saveConfirmedHistory();el('pageChohyo').prepend(save);
 el('cloudMigrate').onclick=async()=>{if(!ready())return;el('cloudMigrate').disabled=true;try{await root.TsukinowaSync.migrateLegacy({client,storage:localStorage,onStatus:t=>el('cloudMigrationStatus').textContent=t});}catch(e){el('cloudMigrationStatus').textContent='移行失敗：'+e.message+'（元データ保持）';}finally{el('cloudMigrate').disabled=false;}};
 el('cloudExport').onclick=()=>{if(ready())download({exportedAt:new Date().toISOString(),records:rows,pending:sync.getQueue()},'tsukinowa-cloud-backup.json');};
 el('cloudCSV').onclick=()=>{if(!ready())return;const q=x=>'"'+String(x??'').replace(/"/g,'""').replace(/^[=+@-]/,"'$&")+'"';const data=[['documentId','顧客','売上日','請求日','請求額','入金済','未収'],...bizState.sales.map(s=>[s.documentId,s.customer,s.salesDate,s.invoiceDate,s.amount,bizPaid(s),bizOutstanding(s)])];download('\ufeff'+data.map(r=>r.map(q).join(',')).join('\r\n'),'sales.csv','text/csv;charset=utf-8');};
 el('cloudRetryQueue').onclick=()=>sync?.retryBlocked();el('cloudArchiveQueue').onclick=()=>{if(confirm('競合した未同期内容を端末に保管し、クラウドの正式データを優先します。保管内容はJSON出力で取得できます。')){const key=sync?.archiveBlocked();if(key)download(JSON.parse(localStorage.getItem(key)),'tsukinowa-conflict.json');sync?.flush();}};
 window.addEventListener('online',()=>sync?.flush());window.addEventListener('offline',()=>sync?.flush());
});
})(window);
