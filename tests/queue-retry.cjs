const {test}=require('node:test'),assert=require('node:assert/strict');
const {createSync}=require('../js/business-sync');
function harness(){
 const values=new Map(),attempts=[],committed=new Set();let allowed=false,online=false;
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async(id,cmd)=>{attempts.push(id);if(!allowed)throw Object.assign(Error('rules denied'),{code:'permission-denied'});committed.add(id);return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const sync=createSync({client,storage,online:()=>online});
 for(let i=0;i<14;i++)sync.enqueue({type:'test',operationId:'op'+i});
 return {sync,values,attempts,committed,allow:()=>allowed=true,connect:()=>online=true,disconnect:()=>online=false};
}
test('explicit retry preserves all 14 operations and resumes in order after permission repair',async()=>{
 const h=harness();h.connect();await h.sync.flush();assert(h.sync.getQueue()[0].blocked);assert.equal(h.sync.getQueue().length,14);
 const original=h.sync.getQueue()[0];await h.sync.flush();assert.deepEqual(h.attempts,['op0']);h.allow();await h.sync.flush();assert.deepEqual(h.attempts,['op0']);
 await h.sync.retryBlocked();assert.equal(h.sync.getQueue().length,0);assert.deepEqual(h.attempts,['op0',...Array.from({length:14},(_,i)=>'op'+i)]);assert.equal(h.committed.size,14);
 assert.equal(original.command.operationId,'op0');assert(original.createdAt);
 await h.sync.retryBlocked();assert.equal(h.attempts.length,15);
});
test('failed explicit retry retains command identity and timestamp; archive retains the original entry',async()=>{
 const h=harness();h.connect();await h.sync.flush();const before=h.sync.getQueue();await h.sync.retryBlocked();assert.deepEqual(h.sync.getQueue(),before);
 const key=h.sync.archiveBlocked();assert.deepEqual(JSON.parse(h.values.get(key)),before[0]);assert.deepEqual(h.sync.getQueue(),before.slice(1));
});

test('offline explicit retry durably clears only head flags, preserving all identities and timestamps',async()=>{
 const h=harness();h.connect();await h.sync.flush();const before=h.sync.getQueue();h.disconnect();await h.sync.retryBlocked();const after=h.sync.getQueue();
 assert.deepEqual(after[0].command,before[0].command);assert.equal(after[0].createdAt,before[0].createdAt);assert.equal(after[0].blocked,false);assert.equal(after[0].error,null);assert.deepEqual(after.slice(1),before.slice(1));
 h.allow();h.connect();await h.sync.flush();assert.equal(h.sync.getQueue().length,0);assert.equal(h.committed.size,14);
});
const A=require('../js/accounting');
test('Bic Camera legacy corporate card is a manual debit candidate; names and dates remain reviewable',()=>{
 const bank={bankTransactionDate:'2026-10-24',outgoing:6060,description:'Visaデビット ビックカメラ池袋西口店',status:'未照合'};
 const legacy={id:'bic',expenseDate:'2026-10-24',amount:6060,paymentMethod:'法人カード決済',vendor:'BIC CAMERA',description:'備品'};
 assert.equal(A.expenseMatch(bank,{expenses:[legacy]}).candidates[0].id,'bic');
 assert.equal(A.expenseMatch(bank,{expenses:[legacy]}).candidates[0].score,70);
 for(const over of [{paymentMethod:'現金'},{paymentMethod:'代表者立替'},{paymentMethod:'法人信用カード'},{expenseDate:'2026-09-24'},{bankTxnId:'other'},{deletedAt:'x'}])assert.equal(A.expenseMatch(bank,{expenses:[{...legacy,...over}]}).candidates.length,0);
 assert.equal(A.expenseMatch({...bank,description:'VISA カード引落'},{expenses:[legacy]}).candidates.length,0);
 assert.equal(A.expenseMatch(bank,{expenses:[legacy,{...legacy,id:'another'}]}).candidates.length,2);
});
test('duplicate bank expense conflict is backed up and retained while independent queue progresses',async()=>{
 const values=new Map(),attempts=[];let allowMatch=false;
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async(id)=>{attempts.push(id);if(id==='conflict')throw Error('既存の支出候補があります。');return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 let online=false;const sync=createSync({client,storage,online:()=>online});
 sync.enqueue({type:'expenseFromBank',operationId:'conflict',bankTxnId:'bic',expense:{amount:6060}});
 sync.enqueue({type:'bankUnmatch',operationId:'dependent',bankTxnId:'bic'});
 sync.enqueue({type:'test',operationId:'normal'});
 sync.enqueue({type:'test',operationId:'normal2'});
 const before=sync.getQueue();online=true;await sync.flush();
 assert.deepEqual(attempts,['conflict','normal','normal2']);assert.equal(sync.getQueue().length,2);assert.deepEqual(sync.getQueue()[0].command,before[0].command);assert.equal(sync.getQueue()[0].createdAt,before[0].createdAt);
 const backup=[...values].find(([k])=>k.includes('bank_conflict_backup_'));assert.deepEqual(JSON.parse(backup[1]),before);
 await sync.flush();assert.deepEqual(attempts,['conflict','normal','normal2']);
});
test('stored conflict survives restart, explicit match passes it, and verified linked expense completes original operation',async()=>{
 const prefix='tsukinowa_cloud_v2_demo_test_test_',values=new Map(),attempts=[],listeners=new Map();let linked=false;
 const original={command:{type:'expenseFromBank',operationId:'old',bankTxnId:'bic',expense:{amount:6060}},createdAt:'2026-10-24',blocked:true,error:'既存の支出候補があります。'};
 values.set(prefix+'outbox',JSON.stringify([original]));
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],listen:(name,_,next)=>{listeners.set(name,next);next([],{fromCache:false});return()=>{};},transact:async(id)=>{attempts.push(id);if(id==='match'){linked=true;listeners.get('bankTransactions')([{id:'bic',payload:{status:'照合済',matchType:'expense'}}],{fromCache:false});return {id};}if(!linked)throw Error('既存の支出候補があります。');return {unchanged:true};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};let online=false;
 const sync=createSync({client,storage,online:()=>online});sync.start();
 assert.deepEqual(JSON.parse(values.get(prefix+'bank_conflict_backup_old')),[original]);
 sync.enqueue({type:'bankMatch',operationId:'match',bankTxnId:'bic',targetType:'expense',targetId:'existing'});online=true;await sync.flush();
 assert.deepEqual(attempts,['match','old']);assert.equal(sync.getQueue().length,0);sync.stop();
});
test('inconsistent reciprocal references remain isolated even when bank snapshot says matched',async()=>{
 const values=new Map(),listeners=new Map(),attempts=[];let online=false;
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],listen:(name,_,next)=>{listeners.set(name,next);next(name==='bankTransactions'?[{id:'bic',payload:{status:'照合済',matchType:'expense'}}]:[],{fromCache:false});return()=>{};},transact:async id=>{attempts.push(id);if(id==='bad')throw Error('既存の支出候補があります。参照を確認してください。');return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sync=createSync({client,storage,online:()=>online});sync.start();
 sync.enqueue({type:'expenseFromBank',operationId:'bad',bankTxnId:'bic',expense:{amount:6060}});sync.enqueue({type:'test',operationId:'good'});online=true;await sync.flush();
 assert.deepEqual(attempts,['bad','good']);assert.equal(sync.getQueue().length,1);assert(sync.getQueue()[0].blocked);sync.stop();
});

test('a committed payment remains replayable when the local outbox cannot be updated', async () => {
 const values = new Map(), attempted = [];
 let online = false, failNextRemoval = false;
 const client = {
  getState: () => ({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),
  listRecords: async () => [],
  transact: async id => { attempted.push(id); return {paymentId:id}; }
 };
 const storage = {
  getItem: key => values.get(key) ?? null,
  setItem(key, value) {
   if (failNextRemoval && key.endsWith('_outbox') && JSON.parse(value).length === 1) {
    failNextRemoval = false;
    throw Error('quota');
   }
   values.set(key, value);
  }
 };
 const sync = createSync({client,storage,online:() => online});
 sync.enqueue({type:'payment',operationId:'cash-collection',paymentId:'p',saleId:'s',method:'現金',amount:2000,paymentDate:'2026-09-22'});
 sync.enqueue({type:'test',operationId:'next'});
 failNextRemoval = true;
 online = true;
 await sync.flush();
 assert.deepEqual(attempted, ['cash-collection']);
 assert.equal(sync.getQueue()[0].blocked, undefined);
 await sync.flush();
 assert.deepEqual(attempted, ['cash-collection','cash-collection','next']);
 assert.equal(sync.getQueue().length, 0);
});

test('enqueue rejects different commands with the same offline operation ID', () => {
 const h = harness();
 assert.equal(h.sync.enqueue({type:'test',operationId:'op0'}), 'op0');
 assert.throws(() => h.sync.enqueue({type:'test',operationId:'op0',amount:2000}), /Operation ID conflict/);
 assert.equal(h.sync.getQueue().length, 14);
});

test('signout snapshot purge removes only confirmed rows, never unsynced financial evidence',()=>{
 const {purgeConfirmedSnapshots}=require('../js/business-sync');
 const prefix='tsukinowa_cloud_v2_demo_test_test_',values=new Map([
  [prefix+'sales','[{"amount":50000}]'],[prefix+'payments','[{"amount":20000}]'],
  [prefix+'outbox','[{"command":{"type":"payment","operationId":"pending"}}]'],
  [prefix+'bank_conflict_backup_pending','evidence'],[prefix+'conflicts_1','evidence'],
  ['tsukinowa_cloud_backup_historical','immutable'],['tsukinowa_business_v1','legacy'],
  ['tsukinowa_cloud_v2_demo_test_other_sales','other-account']
 ]);
 const storage={getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)};
 assert.equal(purgeConfirmedSnapshots(storage,{projectId:'demo',companyId:'test',user:{uid:'test'}}),2);
 for(const key of ['outbox','bank_conflict_backup_pending','conflicts_1'])assert(values.has(prefix+key));
 assert(values.has('tsukinowa_cloud_backup_historical'));
 assert(values.has('tsukinowa_business_v1'));
 assert(values.has('tsukinowa_cloud_v2_demo_test_other_sales'));
 assert.equal(purgeConfirmedSnapshots(storage,{projectId:'demo',companyId:'test',user:{uid:'test'}}),0);
 assert.equal(purgeConfirmedSnapshots(storage,null),0);
});

test('separate transient snapshot cache never persists server records to outbox storage', async()=>{
 const {createSync}=require('../js/business-sync');
 const local=new Map(),transient=new Map();
 const adapter=map=>({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listen:(name,id,callback)=>{callback([{id:'record',payload:{amount:25000}}],{fromCache:false});return()=>{}},listRecords:async()=>[],transact:async()=>({ok:true})};
 const sync=createSync({client,storage:adapter(local),snapshotStorage:adapter(transient),online:()=>false});
 sync.start();
 assert([...transient.keys()].some(k=>k.endsWith('_sales')));
 assert(![...local.keys()].some(k=>k.endsWith('_sales')));
 sync.enqueue({type:'test',operationId:'offline-1'});
 assert([...local.keys()].some(k=>k.endsWith('_outbox')));
 sync.stop();
});
test('a refused 日程 command holds only its own event; a refused financial command lets only 本地予定 pass',async()=>{
 const values=new Map(),attempts=[];let online=false;const refuse=new Set(['cancel-a','pay-bad']);
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);if(refuse.has(id))throw Error('日程から登録した売上が見つかりません。');return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sync=createSync({client,storage,online:()=>online});
 sync.enqueue({type:'calendarSaleChange',operationId:'cancel-a',id:'cal_a',action:'edit',reason:'x'});
 sync.enqueue({type:'calendarLocal',operationId:'delete-a',action:'delete',event:{id:'cal_a'}});
 sync.enqueue({type:'calendarLocal',operationId:'save-b',action:'save',event:{id:'cal_b',date:'2026-11-10',title:'小野田'}});
 sync.enqueue({type:'archiveDocument',operationId:'archive',documentId:'doc_x',expectedRevision:2});
 online=true;await sync.flush();
 assert.deepEqual(attempts,['cancel-a','save-b','archive']);
 assert.deepEqual(sync.getQueue().map(x=>[x.command.operationId,!!x.blocked]),[['cancel-a',true],['delete-a',false]]);
 assert.equal(sync.heldBy('delete-a').command.operationId,'cancel-a');assert.equal(sync.holderFor({type:'archiveDocument'}),null);
 // A refused financial command holds later financial commands but not plain schedules of other events.
 sync.enqueue({type:'payment',operationId:'pay-bad',saleId:'s1',amount:1});sync.enqueue({type:'archiveDocument',operationId:'archive2',documentId:'doc_y'});sync.enqueue({type:'calendarLocal',operationId:'save-c',action:'save',event:{id:'cal_c',date:'2026-11-10',title:'予定'}});
 await sync.flush();
 assert.deepEqual(attempts.slice(3),['pay-bad','save-c']);assert.equal(sync.heldBy('archive2').command.operationId,'pay-bad');
 // Cleanup: keep the refused 日程 command as a conflict on the device; the held delete of the same event is then sent.
 const key=sync.archiveBlocked();assert.equal(JSON.parse(values.get(key)).command.operationId,'cancel-a');await sync.flush();
 assert.deepEqual(attempts.slice(5),['delete-a']);assert.deepEqual(sync.getQueue().map(x=>x.command.operationId),['pay-bad','archive2']);
});
test('a repeated 日程売上 cancel refused by an older version is retried once on start',async()=>{
 const prefix='tsukinowa_cloud_v2_demo_test_test_',values=new Map(),attempts=[];
 values.set(prefix+'outbox',JSON.stringify([{command:{type:'calendarSaleChange',operationId:'again',id:'cal_a',action:'cancel',reason:'x'},createdAt:'2026-11-28',blocked:true,error:'日程から登録した売上が見つかりません。'},{command:{type:'calendarSaleChange',operationId:'edit',id:'cal_b',action:'edit',reason:'x'},createdAt:'2026-11-28',blocked:true,error:'日程から登録した売上が見つかりません。'}]));
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);return {unchanged:true};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sync=createSync({client,storage,online:()=>true});
 await sync.flush();assert.deepEqual(attempts,['again']);assert.deepEqual(sync.getQueue().map(x=>[x.command.operationId,x.blocked]),[['edit',true]],'only the cancel is retried');
});

// 削除済みの日程です: commands aimed at a 本地予定 that is already deleted must never stay in the outbox as a permanent error.
function deletedEventHarness(stored){
 const prefix='tsukinowa_cloud_v2_demo_test_test_',values=new Map(),attempts=[],superseded=[],failures=[];
 if(stored)values.set(prefix+'outbox',JSON.stringify(stored));
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async(id,cmd)=>{attempts.push(id);if(cmd.type==='calendarDismiss'&&cmd.id==='live-sale')throw Error('この日程には有効な売上が紐づいています。売上・保存帳票で確認してください。');if(cmd.type==='calendarLocal'&&cmd.action==='save'&&cmd.event.id==='gone')throw Error('削除済みの日程です。');if(cmd.type==='calendarLocal'&&cmd.action==='delete'&&cmd.event.id==='gone')return {id:'gone',deleted:true,unchanged:true};return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};let online=false;
 const sync=createSync({client,storage,online:()=>online,onSuperseded:(c,m)=>superseded.push([c.operationId,m]),onFailure:(c,m)=>failures.push([c.operationId,m])});
 return {sync,values,attempts,superseded,failures,prefix,go:()=>online=true,statuses:[]};
}
test('an edit of an already deleted 本地予定 is backed up and dropped: no permanent error, nothing else is held',async()=>{
 const h=deletedEventHarness();
 h.sync.enqueue({type:'calendarLocal',action:'save',operationId:'edit-gone',event:{id:'gone',title:'x',date:'2026-10-01'}});
 h.sync.enqueue({type:'calendarLocal',action:'save',operationId:'edit-gone-2',event:{id:'gone',title:'y',date:'2026-10-01'}});
 h.sync.enqueue({type:'calendar',operationId:'import-1',event:{googleEventId:'g1'}});
 h.go();await h.sync.flush();
 assert.deepEqual(h.attempts,['edit-gone','edit-gone-2','import-1']);
 assert.equal(h.sync.getQueue().length,0,'the outbox is empty');
 assert.deepEqual(h.failures,[],'not reported as a failure to retry');
 assert.deepEqual(h.superseded.map(x=>x[0]),['edit-gone','edit-gone-2']);
 const kept=JSON.parse(h.values.get(h.prefix+'superseded_edit-gone'));assert.equal(kept.command.event.title,'x');assert.match(kept.error,/削除済み/);
});
test('3 blocked 削除済みの日程です commands stored by the previous release are resolved on start: deletes become no-ops, edits are backed up',async()=>{
 const blocked=(operationId,action)=>({command:{type:'calendarLocal',action,operationId,event:{id:'gone',title:'t',date:'2026-10-01'}},createdAt:'2026-11-29T00:00:00Z',blocked:true,error:'削除済みの日程です。'});
 const h=deletedEventHarness([blocked('d1','delete'),blocked('s1','save'),blocked('d2','delete')]);
 h.go();await h.sync.flush();
 assert.equal(h.sync.getQueue().length,0);assert.deepEqual(h.attempts.sort(),['d1','d2','s1']);
 assert.deepEqual(h.superseded.map(x=>x[0]),['s1']);assert.ok(h.values.get(h.prefix+'superseded_s1'));
 assert.equal(h.sync.isReady(),false,'ready only after the first server snapshot, not because of an error');
});

test('a refused 日程の削除 (live sale still linked) is backed up and dropped: no permanent error, later commands still run',async()=>{
 const h=deletedEventHarness();
 h.sync.enqueue({type:'calendarDismiss',operationId:'dismiss-1',id:'live-sale'});
 h.sync.enqueue({type:'calendarDismiss',operationId:'dismiss-2',id:'other'});
 h.sync.enqueue({type:'calendar',operationId:'import-2',event:{googleEventId:'g2'}});
 h.go();await h.sync.flush();
 assert.deepEqual(h.attempts,['dismiss-1','dismiss-2','import-2']);assert.equal(h.sync.getQueue().length,0);assert.deepEqual(h.failures,[]);
 assert.deepEqual(h.superseded.map(x=>x[0]),['dismiss-1']);assert.match(h.superseded[0][1],/有効な売上/);
 assert.ok(h.values.get(h.prefix+'superseded_dismiss-1'));
});
test('a blocked dismissal only holds later commands for the same event',async()=>{
 const values=new Map(),prefix='tsukinowa_cloud_v2_demo_test_test_',attempts=[];
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async(id,cmd)=>{attempts.push(id);if(id==='d-a')throw Error('Firestore permission-denied');return {id};}};
 const sync=createSync({client,storage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},online:()=>true});
 sync.enqueue({type:'calendarDismiss',operationId:'d-a',id:'evA'});sync.enqueue({type:'calendarDismiss',operationId:'d-a2',id:'evA'});sync.enqueue({type:'calendarDismiss',operationId:'d-b',id:'evB'});
 await sync.flush();
 assert.deepEqual(attempts.sort(),['d-a','d-b'],'evB is not held by the blocked evA dismissal; the second evA command waits');
});
test('発行元情報 (saveCompanyProfile) is independent of finance: a refused payment never holds it, a refused profile holds only a later profile',async()=>{
 const values=new Map(),attempts=[];let online=false;const refuse=new Set(['pay-bad','profile-bad']);
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);if(refuse.has(id))throw Error('refused '+id);return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sync=createSync({client,storage,online:()=>online});
 sync.enqueue({type:'payment',operationId:'pay-bad',saleId:'s1',amount:9000});
 sync.enqueue({type:'payment',operationId:'pay-later',saleId:'s2',amount:63052});
 sync.enqueue({type:'saveCompanyProfile',operationId:'profile-1',profile:{postalCode:'000-0000'}});
 // the profile is not held by the refused payment (before and after it is queued) while the later payment still is
 assert.equal(sync.holderFor({type:'saveCompanyProfile'}),null);
 online=true;await sync.flush();
 assert.deepEqual(attempts,['pay-bad','profile-1'],'the profile is sent although an unrelated payment is refused; the later payment stays held');
 assert.deepEqual(sync.getQueue().map(x=>[x.command.operationId,!!x.blocked]),[['pay-bad',true],['pay-later',false]]);
 assert.equal(sync.heldBy('pay-later').command.operationId,'pay-bad');assert.equal(sync.holderFor({type:'payment',saleId:'s9'}).command.operationId,'pay-bad');
 // a refused profile holds neither payments nor schedules, only a later profile save
 sync.enqueue({type:'saveCompanyProfile',operationId:'profile-bad',profile:{postalCode:'x'}});await sync.flush();
 assert.equal(sync.getQueue().find(x=>x.command.operationId==='profile-bad').blocked,true);
 sync.archiveBlocked();// archives the oldest refused command (the payment) so the later payment is released and sent
 await sync.flush();assert.deepEqual(attempts.slice(2),['profile-bad','pay-later']);
 assert.deepEqual(sync.getQueue().map(x=>x.command.operationId),['profile-bad']);
 assert.equal(sync.holderFor({type:'payment',saleId:'s3'}),null,'a refused 発行元情報 save does not hold payments');
 assert.equal(sync.holderFor({type:'calendarLocal',event:{id:'e1'}}),null);
 assert.equal(sync.holderFor({type:'saveCompanyProfile'}).command.operationId,'profile-bad','but it holds a later profile save (same document)');
 sync.enqueue({type:'saveCompanyProfile',operationId:'profile-2',profile:{postalCode:'000-0000'}});sync.enqueue({type:'payment',operationId:'pay-ok',saleId:'s3',amount:1});await sync.flush();await sync.flush();
 assert.deepEqual(attempts.slice(4),['pay-ok']);assert.equal(sync.heldBy('profile-2').command.operationId,'profile-bad');
});
test('two queued 発行元情報 saves are sent in queue order (older first, newest last) and offline they both stay queued',async()=>{
 const values=new Map(),sent=[];let online=false;
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async(id,cmd)=>{sent.push(cmd.profile.address);return {id};}};
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},sync=createSync({client,storage,online:()=>online});
 sync.enqueue({type:'saveCompanyProfile',operationId:'p-a',profile:{address:'A'}});sync.enqueue({type:'saveCompanyProfile',operationId:'p-b',profile:{address:'B'}});
 await sync.flush();assert.deepEqual(sent,[],'offline: nothing sent');assert.equal(sync.getQueue().length,2);
 online=true;await sync.flush();await sync.flush();
 assert.deepEqual(sent,['A','B']);assert.equal(sync.getQueue().length,0);
});

test('quota failure is durable, not a conflict, and auto retry is rate limited after restart',async()=>{
 const values=new Map(),attempts=[],prefix='tsukinowa_cloud_v2_demo_test_test_';let online=false,quota=true,now=Date.parse('2026-12-30T14:00:00Z');
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),get length(){return values.size},key:i=>[...values.keys()][i]};
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);if(quota)throw Error('[resource-exhausted] Quota exceeded.');return {id};}};
 let sync=createSync({client,storage,online:()=>online,now:()=>now});sync.enqueue({type:'test',operationId:'same'});const original=sync.getQueue();online=true;await sync.flush();
 assert.equal(sync.recoveryStatus().mode,'quota');assert.deepEqual(sync.getQueue(),original);assert.equal(sync.archiveBlocked(),undefined);assert.equal(sync.canArchiveBlocked(),false);
 for(let i=0;i<10;i++){now+=15000;await sync.flush();}assert.deepEqual(attempts,['same']);sync.stop();
 sync=createSync({client,storage,online:()=>online,now:()=>now});await sync.flush();assert.deepEqual(attempts,['same']);assert.equal(sync.recoveryStatus().mode,'quota');
 // An explicit retry after the operator verifies service recovery uses the exact original id.
 quota=false;await sync.retryBlocked();assert.deepEqual(attempts,['same','same']);assert.equal(sync.getQueue().length,0);assert.equal(sync.recoveryStatus().mode,'ready');
});

test('old quota-blocked queue is preserved and reclassified; archived evidence is exportable',async()=>{
 const prefix='tsukinowa_cloud_v2_demo_test_test_',old={command:{type:'test',operationId:'old-quota'},createdAt:'2026-11-30',blocked:true,error:'[resource-exhausted] Quota exceeded.'},archived={...old,command:{...old.command,operationId:'archived-quota'}};const values=new Map([[prefix+'outbox',JSON.stringify([old])],[prefix+'conflicts_123',JSON.stringify(archived)],['another_account_conflicts_1',JSON.stringify(archived)]]),attempts=[];let now=0;
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),get length(){return values.size},key:i=>[...values.keys()][i]};const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);return {id};}};
 const sync=createSync({client,storage,now:()=>now});assert.equal(sync.recoveryStatus().mode,'quota');assert.deepEqual(sync.getQueue()[0].command,old.command);assert.equal(sync.getQueue()[0].createdAt,old.createdAt);assert.equal(sync.getQueue()[0].blocked,false);assert.deepEqual(JSON.parse(values.get(prefix+'quota_legacy_old-quota')),old);assert.deepEqual(sync.archivedOperations().entries,[archived,old]);assert.equal(sync.archiveBlocked(),undefined);await sync.flush();assert.deepEqual(attempts,[]);
 now+=31*60*1000;await sync.flush();assert.deepEqual(attempts,['old-quota']);assert.equal(sync.getQueue().length,0);assert.equal(sync.archivedOperations().entries.length,2);
});

test('a pending revision and void of its original invoice freeze all replay without deleting anything',async()=>{
 const parent='invoice-original',commands=[{type:'importBank',operationId:'bank'},{type:'saveDocument',operationId:'revision',revisedFromDocumentId:parent,snapshot:{documentId:'revision-id'}},{type:'documentStatus',operationId:'void',documentId:parent,status:'void'}],queue=commands.map(command=>({command,createdAt:'2026-12-30T23:00:00+09:00'}));const values=new Map([['tsukinowa_cloud_v2_demo_test_test_outbox',JSON.stringify(queue)]]),attempts=[];
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listRecords:async()=>[],transact:async id=>{attempts.push(id);return {id};}};
 const sync=createSync({client,storage});assert.equal(sync.recoveryStatus().mode,'review');await sync.flush();await sync.retryBlocked();assert.equal(sync.archiveBlocked(),undefined);assert.throws(()=>sync.enqueue({type:'test',operationId:'another'}),/復旧確認待ち/);assert.deepEqual(attempts,[]);assert.deepEqual(sync.getQueue(),queue);
});

test('quota regression: routine startup excludes audit history; audit explicitly refreshes and payment reads only its affected collections',async()=>{
 const {COLLECTIONS}=require('../js/business-domain'),listeners=[],lists=[],values=new Map(),audit=Array.from({length:1119},(_,i)=>({id:'audit'+i,timestamp:i}));
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),
   listen:(name,_,next)=>{listeners.push(name);next([],{fromCache:false});return()=>{};},
   listRecords:async n=>{lists.push(n);return n==='auditLogs'?audit:[];},
   transact:async()=>({paymentId:'pay'})};
 const sync=createSync({client,storage});sync.start();
 assert.deepEqual(listeners,COLLECTIONS.filter(n=>n!=='auditLogs'));assert.equal(sync.isReady(),true);assert.equal(sync.auditLoadedAt(),null);
 await sync.refreshAudit();assert.deepEqual(lists,['auditLogs']);assert.equal(sync.getRows().auditLogs.length,1119);assert.ok(sync.auditLoadedAt());assert.equal(sync.isReady(),true);
 lists.length=0;
 // The service layer's payment candidate scan is separate; here assert the post-commit refresh scope.
 sync.service.execute=async()=>({paymentId:'pay'});
 sync.enqueue({type:'payment',operationId:'op',paymentId:'pay'});await sync.flush();
 assert.deepEqual(lists,['sales','receivables','payments','cashLedger']);assert.equal(sync.getQueue().length,0);
 lists.length=0;await sync.refreshCalendarSale();assert.deepEqual(lists,['calendarLinks','sales','receivables','payments','cashLedger']);assert.equal(sync.getRows().auditLogs.length,1119);
 sync.stop();
});

test('quota regression: existing pause avoids re-opening all listeners and clears only expired error, without touching outbox',async()=>{
 let now=0;const prefix='tsukinowa_cloud_v2_demo_test_test_',values=new Map(),starts=[],stopped=[];
 values.set(prefix+'quota_pause',JSON.stringify({until:100,error:'[resource-exhausted] Quota exceeded.'}));
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const client={getState:()=>({role:'admin',projectId:'demo',companyId:'test',user:{uid:'test'}}),listen:(name,_,next)=>{starts.push(name);next([],{fromCache:false});return()=>stopped.push(name)},listRecords:async()=>[],transact:async()=>({})};
 const sync=createSync({client,storage,now:()=>now});sync.start();await sync.flush();assert.deepEqual(starts,[]);assert.equal(sync.recoveryStatus().mode,'quota');
 now=101;await sync.flush();assert.ok(starts.length>0);assert.equal(sync.isReady(),true);const k=starts.length;
 await sync.flush();assert.equal(starts.length,k);assert.equal(sync.getQueue().length,0);
 sync.noteQuotaError(Error('Quota exceeded'));assert.equal(stopped.length,k);await sync.flush();assert.equal(starts.length,k);
 sync.stop();
});
