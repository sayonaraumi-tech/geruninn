(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./cloud-core.js'):root.TsukinowaCloudCore,typeof module==='object'&&module.exports?require('./business-domain.js'):root.TsukinowaBusiness);if(typeof module==='object'&&module.exports)module.exports=api;else root.TsukinowaSync=api;})(globalThis,function(core,domain){
'use strict';
// Purge only reloadable server snapshots; never remove uncommitted commands or backups.
function purgeConfirmedSnapshots(storage, identity){
 if(!identity?.projectId||!identity?.companyId||!identity?.user?.uid)return 0;
 const prefix=`tsukinowa_cloud_v2_${identity.projectId}_${identity.companyId}_${identity.user.uid}_`;
 let count=0;
 for(const collection of domain.COLLECTIONS){
  const key=prefix+collection;
  if(storage.getItem(key)!==null){storage.removeItem(key);count++;}
 }
 return count;
}
// A 本地予定 edit aimed at an event that was deleted meanwhile can never succeed. It must not stay in the outbox as a permanent error:
// it is kept on the device (backup) and dropped, and the user is told.
const SUPERSEDED=/削除済みの日程です/;
// A refused 日程 dismissal (a live sale is still linked, the row is gone, not an admin) never succeeds on retry either: it is backed up and dropped.
const DISMISS_REFUSED=/有効な売上|日程が見つかりません|管理者のみ|日程IDが不正|請求書・領収書の日程は削除できません/;
// Firestore quota exhaustion is not a data conflict; never discard its command.
const QUOTA_PAUSE_MS=30*60*1000;
const isQuotaError=e=>/resource[-_]exhausted|quota exceeded/i.test(typeof e==='string'?e:String(e?.code||'')+' '+String(e?.message||''));
function recoveryConflict(queue){const revisions=new Set(queue.filter(x=>x.command?.type==='saveDocument'&&x.command.revisedFromDocumentId).map(x=>x.command.revisedFromDocumentId));return queue.some(x=>x.command?.type==='documentStatus'&&revisions.has(x.command.documentId));}
const REVIEW_MESSAGE='復旧確認待ち：同じ原帳票の訂正版保存と状態変更が未同期です。未同期JSONを保管し、確認まで同期を停止します。';
const supersededEdit=(command,message)=>command?.type==='calendarLocal'&&command.action!=='delete'&&SUPERSEDED.test(message||'')||command?.type==='calendarDismiss'&&DISMISS_REFUSED.test(message||'');
function createSync({client,storage,snapshotStorage=storage,onData=()=>{},onStatus=()=>{},onCommitted=()=>{},onFailure=()=>{},onSuperseded=()=>{},onStorageError=()=>{},online=()=>true,now=()=>Date.now()}){
 const who=client.getState(),available=domain.COLLECTIONS.filter(n=>who.role==='admin'||core.STAFF_READ.includes(n)),collections=available.filter(n=>n!=='auditLogs'),service=domain.createService(client),prefix=`tsukinowa_cloud_v2_${who.projectId}_${who.companyId}_${who.user.uid}_`,queueKey=prefix+'outbox';
 let stopped=false,running=null,error=null;const stops=[],rows={},serverSeen=new Set(),versions=new Map();let queue=[],auditLoadedAt=null,auditRequest=null,started=false,listenersActive=false;
 function load(key,fallback){const raw=storage.getItem(key);if(!raw)return fallback;try{return JSON.parse(raw);}catch(e){throw Error('端末内の同期データを読み込めません。元データを保護して同期を停止しました。');}}
 queue=load(queueKey,[]);
 const quotaKey=prefix+'quota_pause';let quota=load(quotaKey,{until:0,error:''});
 function quotaActive(){return Number(quota?.until||0)>now();}
 function quotaWait(message){quota={until:now()+QUOTA_PAUSE_MS,error:String(message||'Quota exceeded')};try{storage.setItem(quotaKey,JSON.stringify(quota));}catch(e){storageFailed('quota-pause',e);}error=quota.error;if(started)pauseSubscriptions();}
 function clearQuota(){quota={until:0,error:''};try{storage.setItem(quotaKey,JSON.stringify(quota));}catch(e){storageFailed('quota-pause',e);}}
 function recoveryStatus(){if(recoveryConflict(queue))return {mode:'review',message:REVIEW_MESSAGE};if(quotaActive())return {mode:'quota',message:quota.error+'（自動再試行を一時停止・未同期データ保持）',until:quota.until};return {mode:'ready',message:''};}
 // Old versions may have incorrectly marked quota as a permanent conflict. Preserve the original entry before reclassifying.
 if(!recoveryConflict(queue)&&queue.some(x=>x.blocked&&isQuotaError(x.error))){const prior=queue.find(x=>x.blocked&&isQuotaError(x.error));if(!quotaActive())quotaWait(prior.error);const next=queue.map(x=>{if(!x.blocked||!isQuotaError(x.error))return x;const key=prefix+'quota_legacy_'+x.command.operationId;if(!storage.getItem(key))storage.setItem(key,JSON.stringify(x));return {...x,blocked:false,error:null};});storage.setItem(queueKey,JSON.stringify(next));queue=next;}
 for(const item of queue.filter(x=>x.command?.type==='expenseFromBank')){
  const key=prefix+'bank_conflict_backup_'+item.command.operationId;
  if(!storage.getItem(key))storage.setItem(key,JSON.stringify(queue));
 }
 const repaired=queue.map(item=>{if(item.blocked&&/Invalid (Date|time value)/i.test(item.error||'')){const backupKey=prefix+'invalid_date_'+item.command.operationId;storage.setItem(backupKey,JSON.stringify(item));return {...item,command:core.normalizeDates(item.command),blocked:false,error:null};}
  // A repeated 日程売上 cancel was refused before cancel became idempotent; retry it once (the server now answers "already cancelled").
  if(item.blocked&&item.command?.type==='calendarSaleChange'&&item.command.action==='cancel'&&/日程から登録した売上が見つかりません/.test(item.error||''))return {...item,blocked:false,error:null};
  // Edits of a 本地予定 that was deleted meanwhile were refused for good; retry once so the new rules resolve them (a repeated delete is now a no-op, an edit is backed up and dropped).
  if(item.blocked&&item.command?.type==='calendarLocal'&&SUPERSEDED.test(item.error||''))return {...item,blocked:false,error:null};
  return item;});
 if(JSON.stringify(repaired)!==JSON.stringify(queue)){storage.setItem(queueKey,JSON.stringify(repaired));queue=repaired;}
 for(const name of available){const raw=snapshotStorage.getItem(prefix+name);rows[name]=raw?JSON.parse(raw):[];}
 // 'synced' is only reported with the data it describes: a coalesced delivery still waiting is handed over first.
 function status(){const recovery=recoveryStatus(),message=recovery.message||error;const state=message?'error':!online()?'offline':queue.length||!collections.every(n=>serverSeen.has(n))?'syncing':'synced';if(state==='synced'&&dataTimer&&!stopped)deliver();onStatus({state,error:message,pending:queue.length,ready:collections.every(n=>serverSeen.has(n)),recovery:recovery.mode});}
 function saveQueue(){storage.setItem(queueKey,JSON.stringify(queue));}
 // Device storage failures are never silent: logged, and reported once to the UI (the command itself stays in memory and is retried).
 function storageFailed(context,e){console.warn('[TsukinowaSync] '+context+':',e);try{onStorageError(context,e);}catch(err){console.error('[TsukinowaSync] onStorageError:',err);}}
 // Listener snapshots arrive per collection and again for metadata-only changes (cache → server).
 // Unchanged rows are not re-delivered, and changes arriving together are delivered once (one UI render).
 let dataTimer=null;
 const sameRows=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((r,i)=>r.id===b[i].id&&r.revision===b[i].revision&&JSON.stringify(r.payload)===JSON.stringify(b[i].payload));
 function deliver(){if(dataTimer){clearTimeout(dataTimer);dataTimer=null;}onData(rows);}
 function deliverSoon(){if(!dataTimer)dataTimer=setTimeout(()=>{dataTimer=null;if(!stopped)onData(rows);},16);}
 function pauseSubscriptions(){listenersActive=false;for(const off of stops.splice(0))off();serverSeen.clear();}
 function attachSubscriptions(){
  if(stopped||!started||listenersActive||quotaActive())return;
  listenersActive=true;
  for(const name of collections){
   if(!listenersActive)break;
   const off=client.listen(name,null,(value,meta)=>{
   if(stopped||!listenersActive)return;
   if(!meta?.fromCache){serverSeen.add(name);const changed=!sameRows(rows[name],value);rows[name]=value;if(changed){versions.set(name,(versions.get(name)||0)+1);try{snapshotStorage.setItem(prefix+name,JSON.stringify(value));}catch(e){error='キャッシュ保存に失敗しました。クラウドデータは保持されています。';}deliverSoon();}}
   // The app cache contains the last server-confirmed lifecycle state for these rows.
   else if(value.length&&!(['calendarLinks','documents'].includes(name)&&(serverSeen.has(name)||snapshotStorage.getItem(prefix+name)!==null))&&!sameRows(rows[name],value)){rows[name]=value;deliverSoon();}
   status();
 },e=>{if(!stopped&&listenersActive){if(name==='receivables'&&String(e.code||'').includes('permission-denied')){rows[name]=[];serverSeen.add(name);onData(rows);status();return;}if(isQuotaError(e))quotaWait((e.code?'['+e.code+'] ':'')+e.message);else error=e.message;status();}});
   if(listenersActive)stops.push(off);else off();
  }
 }
 function start(){started=true;onData(rows);attachSubscriptions();flush();}
 // Refresh only the collections affected by a committed operation. Audit is append-only
 // and is fetched on demand, never a prerequisite for routine synchronization.
 async function reload(names=collections){
  if(quotaActive())throw Error(quota.error);
  const requested=[...new Set(names)].filter(n=>available.includes(n));
  const seen=new Map(requested.map(n=>[n,versions.get(n)||0]));
  try{const latest=await Promise.all(requested.map(async name=>[name,await client.listRecords(name)]));if(stopped)return;
   for(const [name,value] of latest){
    // Do not discard unrelated or newer server listener events while reading.
    if((versions.get(name)||0)!==seen.get(name))continue;
    rows[name]=value;snapshotStorage.setItem(prefix+name,JSON.stringify(value));serverSeen.add(name);
   }
   deliver();
  }catch(e){if(isQuotaError(e))quotaWait((e.code?'['+e.code+'] ':'')+e.message);throw e;}
 }
 async function refreshAudit(){
  if(!available.includes('auditLogs'))throw Error('管理者のみ');
  if(auditRequest)return auditRequest;
  auditRequest=reload(['auditLogs']).then(()=>{if(stopped)throw Error('ログイン状態が変更されました。');auditLoadedAt=new Date().toISOString();return auditLoadedAt;}).finally(()=>{auditRequest=null;});
  return auditRequest;
 }
 function refreshCalendarSale(){return reload(['calendarLinks','sales','receivables','payments','cashLedger']);}
 function enqueue(command){
   if(stopped)throw Error('ログイン状態が変更されました。');
   const serialized=core.canonical(core.normalizeDates(command));
   const existing=queue.find(x=>x.command.operationId===command.operationId);
   if(existing){
    if(core.canonical(existing.command)!==serialized)throw Error('Operation ID conflict');
    return command.operationId;
   }
   const entry={command:JSON.parse(serialized),createdAt:new Date().toISOString()};
   const next=[...queue,entry];if(recoveryConflict(next))throw Error(REVIEW_MESSAGE);storage.setItem(queueKey,JSON.stringify(next));queue=next;error=null;status();flush();return command.operationId;
 }
 // Outbox order. A refused (blocked) command holds the commands that depend on it, not the whole outbox:
 // - expenseFromBank conflicts hold only commands for the same bank transaction (until resolved by a bank match);
 // - 日程 commands (本地予定, 日程売上) are keyed by event and hold only later commands for the same event;
 // - any other refused command holds every later command except 本地予定 saves/deletes of other events,
 //   which never create sales or payments.
 const isolated=x=>x.blocked&&x.command.type==='expenseFromBank'&&/既存の支出候補/.test(x.error||'');
 const resolved=x=>isolated(x)&&!/参照を確認/.test(x.error||'')&&(rows.bankTransactions||[]).some(b=>b.id===x.command.bankTxnId&&b.payload.status==='照合済'&&b.payload.matchType==='expense');
 const EVENT_COMMANDS=['calendarLocal','calendarDismiss','registerCalendarSale','calendarSaleChange'];
 const eventKey=c=>EVENT_COMMANDS.includes(c?.type)?String((c.type==='calendarLocal'?c.event?.id:c.id)||''):'';
 // 発行元情報 (saveCompanyProfile) writes only settings/companyProfile: independent of every sale, payment, bank and 日程 command.
 // It is held only by an earlier refused saveCompanyProfile (same document), and a refused one holds nothing else.
 const PROFILE_COMMAND='saveCompanyProfile';
 function holderOf(x,i){
  if(x.blocked&&!resolved(x))return x;
  if(x.command?.type===PROFILE_COMMAND)return queue.slice(0,i).find(h=>h.blocked&&h.command?.type===PROFILE_COMMAND)||null;
  const bank=queue.find(h=>h!==x&&isolated(h)&&!resolved(h)&&h.command.bankTxnId===x.command.bankTxnId&&x.command.type!=='bankMatch');if(bank)return bank;
  const key=eventKey(x.command);
  for(const h of queue.slice(0,i)){
   if(!h.blocked||isolated(h)||h.command?.type===PROFILE_COMMAND)continue;
   const held=eventKey(h.command);
   if(held){if(held===key)return h;continue;}
   if(!(x.command.type==='calendarLocal'&&key))return h;
  }
  return null;
 }
 // The refused command that would hold a new command of this shape (before it is queued).
 function holderFor(command){const h=holderOf({command},queue.length);return h?JSON.parse(JSON.stringify(h)):null;}
 function heldBy(operationId){const i=queue.findIndex(x=>x.command.operationId===operationId);if(i<0)return null;const h=holderOf(queue[i],i);return h&&h!==queue[i]?JSON.parse(JSON.stringify(h)):null;}
 function flush(){
  if(running)return running;if(stopped||!online()){status();return Promise.resolve();}
  // An expired quota pause is not a permanent status. Reconnect once, without
  // abandoning the durable queue; avoid eagerly opening listeners during a pause.
  if(quota.until&&!quotaActive()){clearQuota();if(isQuotaError(error))error=null;}
  attachSubscriptions();
  if(!queue.length||recoveryStatus().mode!=='ready'){status();return Promise.resolve();}
  running=(async()=>{
   while(queue.length&&!stopped&&online()&&recoveryStatus().mode==='ready'){
    const index=queue.findIndex((x,i)=>!holderOf(x,i));
    if(index<0){error=(queue.find(x=>x.blocked&&!resolved(x)))?.error||null;break;}
    const item=queue[index];
    // Durable, untouched outbox backup before attempting bank expense recovery.
    if(item.command.type==='expenseFromBank'){
     const backupKey=prefix+'bank_conflict_backup_'+item.command.operationId;
     if(!storage.getItem(backupKey))storage.setItem(backupKey,JSON.stringify(queue));
    }
    let result;
    try{result=await service.execute(item.command);}
    catch(e){
      if(stopped)return;
      // resource-exhausted (Firestore quota) resets by itself: the command stays in the outbox, unblocked, and is sent again by the next flush; it must not be marked as refused for good.
      const quotaExceeded=isQuotaError(e),transient=quotaExceeded||['unavailable','deadline-exceeded','cancelled','network-request-failed'].some(x=>String(e.code||'').includes(x))||!online();
      error=(e.code?'['+e.code+'] ':'')+(e.message||'Firestore同期失敗');
      if(quotaExceeded){quotaWait(error);break;}
      if(!transient&&supersededEdit(item.command,e.message)){
       try{storage.setItem(prefix+'superseded_'+item.command.operationId,JSON.stringify({...item,error:e.message,droppedAt:new Date().toISOString()}));}catch(err){storageFailed('superseded-backup',err);}
       const next=queue.filter(x=>x!==item);try{storage.setItem(queueKey,JSON.stringify(next));queue=next;}catch(_){item.blocked=true;item.error=error;continue;}
       error=queue.find(x=>x.blocked&&!resolved(x))?.error||null;try{onSuperseded(item.command,e.message);}catch(err){console.error('[TsukinowaSync] onSuperseded:',err);}continue;
      }
      if(!transient){item.blocked=true;item.error=error;try{saveQueue();}catch(err){storageFailed('outbox-save',err);} onFailure(item.command,error); }
      // A refused command now holds only what depends on it (holderOf); keep sending the rest.
      if(!transient)continue;
      break;
    }
    if(stopped)return;
    try{
      if(item.command.type==='payment')await reload(['sales','receivables','payments','cashLedger']);
      if(stopped)return;
      // Keep the same operation in the outbox until removal is durable.
      const next=queue.filter(x=>x!==item);
      storage.setItem(queueKey,JSON.stringify(next));
      queue=next;
    }catch(e){
      error='クラウドに保存済み。同期の再試行が必要です：'+e.message;
      if(isQuotaError(e))quotaWait(error);
      break;
    }
    error=queue.find(x=>x.blocked)?.error||null;
    try{onCommitted(item.command,result);}catch(e){onFailure(item.command,'保存済み。画面を再読込してください：'+e.message);}
   }
  })().finally(()=>{running=null;if(!stopped)status();});status();return running;
 }
 async function retryBlocked(){
  if(stopped)return;
  if(running)await running;
  if(stopped)return;if(recoveryConflict(queue)){status();return;}
  // Only an explicit retry may try early; automatic flush waits for the durable quota pause.
  if(quotaActive()){clearQuota();error=null;}
  const first=queue.findIndex(x=>x.blocked);
  if(first>=0){
   const next=queue.map((item,i)=>i!==first?item:{...item,blocked:false,error:null});
   storage.setItem(queueKey,JSON.stringify(next));queue=next;error=null;status();
  }
  return flush();
 }
 function canArchiveBlocked(){const first=queue.find(x=>x.blocked);return !!first&&recoveryStatus().mode==='ready'&&!isQuotaError(first.error);}
 function archiveBlocked(){if(!canArchiveBlocked()){status();return;}const first=queue.findIndex(x=>x.blocked);if(first<0)return;const key=prefix+'conflicts_'+Date.now();storage.setItem(key,JSON.stringify(queue[first]));const next=queue.filter((_,i)=>i!==first);storage.setItem(queueKey,JSON.stringify(next));queue=next;error=next.find(x=>x.blocked)?.error||null;status();return key;}
 function archivedOperations(){const entries=[],unreadable=[];for(let i=0;i<(storage.length||0);i++){const key=storage.key(i);if(!key?.startsWith(prefix+'conflicts_')&&!key?.startsWith(prefix+'quota_legacy_'))continue;try{const item=JSON.parse(storage.getItem(key));if(item?.command?.operationId)entries.push(item);else unreadable.push(key.slice(prefix.length));}catch(_){unreadable.push(key.slice(prefix.length));}}return {entries,unreadable};}
 return {start,enqueue,flush,recoveryStatus,canArchiveBlocked,archivedOperations,noteQuotaError:e=>{if(isQuotaError(e)){quotaWait((e.code?'['+e.code+'] ':'')+(e.message||String(e)));status();}},hasServerData:()=>collections.every(n=>serverSeen.has(n)),reload,refreshAudit,refreshCalendarSale,auditLoadedAt:()=>auditLoadedAt,retryBlocked,archiveBlocked,heldBy,holderFor,isReady:()=>collections.every(n=>serverSeen.has(n))&&!error&&!queue.length&&recoveryStatus().mode==='ready',getRows:()=>rows,getQueue:()=>queue.map(x=>JSON.parse(JSON.stringify(x))),getRevision:(name,id)=>rows[name]?.find(r=>r.id===id)?.revision||0,stop:()=>{stopped=true;clearTimeout(dataTimer);pauseSubscriptions();},service};
}
async function migrateLegacy({client,storage,onStatus=()=>{}}){
 if(client.getState().role!=='admin')throw Error('移行は管理者のみ実行できます。');
 const service=domain.createService(client),backup=core.backupLegacy(storage);if(backup.errors.length)throw Error('旧データに読込エラーがあります。原本を修復・確認してから移行してください。');
 const raw=core.canonical(backup.raw),sourceHash=await client.digest(raw),sourceId='v2_'+sourceHash.slice(0,48),backupKey='tsukinowa_cloud_backup_'+sourceId;
 // A verified raw backup must be durable before any Firestore request is issued.
 try{
  if(storage.getItem(backupKey)===null)storage.setItem(backupKey,JSON.stringify(backup));
  const saved=JSON.parse(storage.getItem(backupKey));
  if(saved?.format!==backup.format||saved.schemaVersion!==backup.schemaVersion||core.canonical(saved.raw)!==raw)throw Error('Backup mismatch');
 }catch(e){throw Error('バックアップを確認できません。移行は開始していません。',{cause:e});}
 const stateKey='tsukinowa_cloud_migration_'+client.getState().companyId+'_'+sourceId;
 storage.setItem(stateKey,JSON.stringify({migrationVersion:2,status:'running',backupKey}));onStatus('移行中（元データとバックアップを保持）');
 try{
  const existing=await service.execute({type:'migrationStatus',operationId:'check_'+sourceId,sourceId});if(existing?.migrationVersion===2&&existing.completed){storage.setItem(stateKey,JSON.stringify({migrationVersion:2,status:'success',backupKey,count:existing.count}));onStatus('移行済（重複インポートなし）');return {...existing,skipped:true};}
  const records=[],maps={documents:new Map(),estimates:new Map(),projects:new Map(),calendar:new Map(),sales:new Map()};
  const biz=backup.business;
  const stable=service.stable;
  for(const doc of backup.documents){if(!doc.historyId&&!doc.documentId)throw Error('IDのない旧帳票があります。移行を中止しました。');const id=doc.documentId||await stable('doc','legacy:'+doc.historyId);maps.documents.set(doc.historyId||doc.documentId,id);}
  for(const [key,rows] of [['estimates',biz.estimates||[]],['projects',biz.projects||[]],['calendar',biz.calendar||[]],['sales',biz.sales||[]]])for(const row of rows){if(!row.id)throw Error('IDのない旧レコードがあります。');let id;
    if(key==='calendar')id=await service.eventId(row);
    else if(key==='sales'&&maps.documents.has(row.sourceId))id='sale_'+maps.documents.get(row.sourceId);
    else if(key==='estimates'&&maps.documents.has(row.historyId))id='est_'+maps.documents.get(row.historyId);
    else id=await stable(key,'legacy:'+row.id);
    maps[key].set(row.id,id);
  }
  const links=row=>({calendarEventId:maps.calendar.get(row.calendarEventId)||'',projectId:maps.projects.get(row.projectId)||'',estimateId:maps.estimates.get(row.estimateId)||''});
  for(const row of backup.documents){const id=maps.documents.get(row.historyId||row.documentId);const snapshot={...row,...links(row),documentId:id};delete snapshot.historyId;
    const sale=(biz.sales||[]).find(x=>x.sourceId===row.historyId),pay=(biz.payments||[]).find(x=>x.sourceId===row.historyId);
    if(pay){snapshot.saleId=maps.sales.get(pay.saleId)||'';snapshot.paymentDate=pay.paymentDate||pay.date||row.invoiceDate||'';}
    const clean=domain.cleanSnapshot(snapshot);records.push(['documents',id,{documentId:id,docType:row.docType,snapshot:clean,amount:domain.total(row),customerName:row.customerName||'',salesDate:row.salesDate||sale?.saleDate||row.invoiceDate||'',invoiceDate:row.invoiceDate||'',paymentDate:snapshot.paymentDate||'',confirmed:true,...links(row)}]);
  }
  for(const row of biz.estimates||[]){const id=maps.estimates.get(row.id),documentId=maps.documents.get(row.historyId)||'';records.push(['estimates',id,{...row,...links(row),id,documentId,historyId:documentId||row.historyId||''}]);}
  for(const row of biz.projects||[]){const id=maps.projects.get(row.id);records.push(['projects',id,{...row,...links(row),id}]);}
  for(const row of biz.sales||[]){const id=maps.sales.get(row.id),documentId=maps.documents.get(row.sourceId)||'';records.push(['sales',id,{...row,...links(row),id,documentId,sourceId:documentId||row.sourceId||'',salesDate:row.salesDate||row.saleDate||'',invoiceDate:row.invoiceDate||''}]);}
  for(const row of biz.payments||[]){if(!row.id)throw Error('IDのない入金があります。');const docId=maps.documents.get(row.sourceId),id=docId?'pay_'+docId:await stable('pay','legacy:'+row.id);records.push(['payments',id,{...row,id,paymentId:id,documentId:docId||'',saleId:maps.sales.get(row.saleId)||row.saleId||'',paymentDate:row.paymentDate||row.date||'',confirmation:row.bankId?'bank-confirmed':row.method==='現金'?'cash-received':'pending-bank'}]);}
  for(const row of biz.calendar||[]){const id=maps.calendar.get(row.id);records.push(['calendarLinks',id,{...row,id,calendarId:row.googleCalendarId||row.calendarId||'',projectId:maps.projects.get(row.projectId)||'',estimateId:maps.estimates.get(row.linkedEstimateId)||'',linkedEstimateId:maps.estimates.get(row.linkedEstimateId)||'',linkedInvoiceId:maps.documents.get(row.linkedInvoiceId)||'',linkedReceiptId:maps.documents.get(row.linkedReceiptId)||'',documentId:maps.documents.get(row.linkedInvoiceId)||maps.documents.get(row.linkedReceiptId)||''}]);}
  // Preserve old audit content separately from the trusted importing user's identity/time.
  for(const [i,legacy] of (biz.audit||[]).entries()){const id=await stable('legacy_audit',legacy.id||core.canonical(legacy));await service.execute({type:'migrateAudit',operationId:await stable('miglog',sourceId+id+client.getState().user.uid),id,legacy});}
  let done=0;for(const [collection,id,payload] of records){await service.execute({type:'migrateRecord',operationId:await stable('mig',sourceId+collection+id+client.getState().user.uid),collection,id,payload});onStatus(`移行中 ${++done}/${records.length}（既存のクラウド記録は上書きしません）`);}
  await service.execute({type:'migrationComplete',operationId:await stable('done',sourceId+client.getState().user.uid),sourceId,count:records.length,backupKey});
  storage.setItem(stateKey,JSON.stringify({migrationVersion:2,status:'success',backupKey,count:records.length}));onStatus('移行成功（元データ・バックアップ保持）');return {sourceId,count:records.length,backupKey};
 }catch(e){try{storage.setItem(stateKey,JSON.stringify({migrationVersion:2,status:'failed',backupKey,error:e.message}));}catch(err){console.warn('[TsukinowaSync] migration-state-save:',err);}onStatus('移行失敗：'+e.message+'（元データは保持されています）');throw e;}
}
return {purgeConfirmedSnapshots,createSync,migrateLegacy,isQuotaError};
});
