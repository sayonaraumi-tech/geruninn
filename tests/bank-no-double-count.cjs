// 手動入金 → 月末の銀行CSV取込・照合 and 領収書 (銀行振込) → 銀行CSV: the bank line attaches evidence to the
// existing payment; it never adds a second 入金. Synthetic data only.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const C=require('../js/cloud-core'),B=require('../js/business-domain'),A=require('../js/accounting');
async function harness(role='admin'){
 const rows=new Map();let cb;
 const digest=async s=>crypto.createHash('sha256').update(s).digest('hex'),driver={initialize:async()=>{},observeAuth:f=>(cb=f,()=>{}),claims:async u=>u.claims,digest,timestamp:()=>123,
 list:async p=>[...rows].filter(([k])=>k.startsWith(p+'/')).map(([k,v])=>({id:k.split('/').at(-1),...v})),transaction:async f=>{const writes=[];const result=await f({get:async p=>rows.get(p)||null,set:(p,v)=>writes.push([p,v])});for(const [p,v]of writes)rows.set(p,v);return result;}};
 const client=C.createClient(driver);await client.start({enabled:true,companyId:'tsukinowa',firebase:{apiKey:'x',authDomain:'x',projectId:'demo',appId:'x'}});await cb({uid:'admin',claims:{role,companyId:'tsukinowa'}});
 const service=B.createService(client),list=n=>[...rows].filter(([p])=>p.includes('/'+n+'/')).map(([p,r])=>({id:p.split('/').at(-1),...(r.payload||r)}));
 return {list,exec:cmd=>service.execute({operationId:crypto.randomUUID(),...cmd})};
}
const register=(h,saleId,paymentId,paymentDate,amount=55000)=>h.exec({type:'payment',paymentId,saleId,amount,paymentDate,method:'銀行振込',manualConfirmed:true});
const live=rs=>rs.filter(r=>!r.deletedAt);
const paid=(h,month)=>A.salesRegister({sales:h.list('sales'),payments:h.list('payments')},A.periodFilter({month}),'2026-12-31').reduce((n,s)=>n+s.paid,0);
const bank=(id,date,incoming,description='フリコミ シケンキヤク')=>({type:'importBank',bank:{bankTxnId:id,bankTransactionDate:date,incoming,outgoing:0,amount:incoming,description,bankAccount:'GMO あおぞら'}});
const invoice={documentId:'inv_dd',docType:'invoice',customerName:'試験顧客',invoiceDate:'2026-11-05',salesDate:'2026-11-05',items:[{content:'クロス張替',qty:1,price:50000}]};
for(const confirmed of [true,false])test('請求書 + 手動入金 ('+(confirmed?'確認済':'銀行照合待ち')+') + 月末銀行CSV: one 入金',async()=>{
 const h=await harness(),r=await h.exec({type:'saveDocument',snapshot:invoice,expectedRevision:0}),sale=h.list('sales')[0];assert.equal(sale.amount,55000);
 await h.exec({type:'payment',paymentId:'manual1',saleId:r.saleId,amount:55000,paymentDate:'2026-11-20',method:'銀行振込',...(confirmed?{manualConfirmed:true}:{})});
 assert.equal(paid(h,'2026-11'),confirmed?55000:0);
 for(let i=0;i<2;i++)await h.exec(bank('b1','2026-11-20',55000));// month-end import, twice
 assert.equal(h.list('bankTransactions').length,1);
 await h.exec({type:'bankMatch',bankTxnId:'b1',targetType:'sale',targetId:r.saleId,expectedRevision:1});
 const ps=live(h.list('payments'));assert.equal(ps.length,1,'no second payment');assert.equal(ps[0].id,'manual1');assert.equal(ps[0].bankTxnId,'b1');assert.equal(ps[0].confirmation,'bank-confirmed');assert.equal(ps[0].paymentDate,'2026-11-20');
 assert.equal(paid(h,'2026-11'),55000);
 assert((await h.exec({type:'bankMatch',bankTxnId:'b1',targetType:'sale',targetId:r.saleId,expectedRevision:2})).unchanged,'re-matching is a no-op');assert.equal(live(h.list('payments')).length,1);
});
test('請求書 fully paid by 手動入金 of another amount: a bank line cannot add a second 入金',async()=>{
 const h=await harness(),r=await h.exec({type:'saveDocument',snapshot:invoice,expectedRevision:0});
 await h.exec({type:'payment',paymentId:'m1',saleId:r.saleId,amount:30000,paymentDate:'2026-11-20',method:'銀行振込',manualConfirmed:true});
 await h.exec({type:'payment',paymentId:'m2',saleId:r.saleId,amount:25000,paymentDate:'2026-11-21',method:'銀行振込',manualConfirmed:true});
 await h.exec(bank('b2','2026-11-21',55000));
 await assert.rejects(h.exec({type:'bankMatch',bankTxnId:'b2',targetType:'sale',targetId:r.saleId,expectedRevision:1}),/入金|未収/);
 assert.equal(live(h.list('payments')).length,2);assert.equal(paid(h,'2026-11'),55000);
});
test('領収書 (銀行振込) = 売上 + 入金 at save; the later bank line attaches to that 入金',async()=>{
 const h=await harness(),r=await h.exec({type:'saveDocument',snapshot:{documentId:'rec_dd',docType:'receipt',customerName:'試験顧客R',receiptTotal:'22000',invoiceDate:'2026-11-10',paymentMethod:'銀行振込',tadashi:'穴補修'},expectedRevision:0});
 const [sale]=h.list('sales'),[pay]=h.list('payments');assert.equal(sale.amount,22000);assert.equal(pay.confirmation,'bank-confirmed');assert.equal(pay.method,'銀行振込');assert.equal(paid(h,'2026-11'),22000);
 await h.exec(bank('b3','2026-11-12',22000));await h.exec({type:'bankMatch',bankTxnId:'b3',targetType:'sale',targetId:r.saleId,expectedRevision:1});
 const ps=live(h.list('payments'));assert.equal(ps.length,1);assert.equal(ps[0].bankTxnId,'b3');assert.equal(ps[0].paymentDate,'2026-11-10','receipt date kept');assert.equal(paid(h,'2026-11'),22000);
});
test('領収書 (現金) = 売上 + 入金 + 現金出納; bank matching refuses it',async()=>{
 const h=await harness(),r=await h.exec({type:'saveDocument',snapshot:{documentId:'rec_cash',docType:'receipt',customerName:'試験顧客S',receiptTotal:'11000',invoiceDate:'2026-11-11',paymentMethod:'現金',tadashi:'補修'},expectedRevision:0});
 assert.equal(h.list('payments')[0].confirmation,'cash-received');assert.equal(h.list('cashLedger').length,1);assert.equal(paid(h,'2026-11'),11000);
 await h.exec(bank('b4','2026-11-12',11000));await assert.rejects(h.exec({type:'bankMatch',bankTxnId:'b4',targetType:'sale',targetId:r.saleId,expectedRevision:1}),/現金/);
 assert.equal(live(h.list('payments')).length,1);
});

test('historical remaining 9000: cancel only a pending duplicate, keep audit, complete reviewed bank match once',async()=>{
 const h=await harness();
 const r=await h.exec({type:'saveDocument',expectedRevision:0,snapshot:{...invoice,documentId:'synthetic_old',invoiceDate:'2026-08-10',salesDate:'2026-08-10'}});
 await register(h,r.saleId,'actual_part','2026-10-08',46000);
 const pending={type:'payment',saleId:r.saleId,amount:9000,paymentDate:'2026-10-02',method:'銀行振込'};
 await h.exec({...pending,paymentId:'pending_duplicate'});
 await assert.rejects(register(h,r.saleId,'final_part','2026-11-28',9000),/未収金額/);
 await assert.rejects(h.exec({type:'cancelPendingBankPayment',paymentId:'pending_duplicate',saleId:r.saleId,expectedRevision:1,reason:' '}),/取消理由/);
 const cancel={type:'cancelPendingBankPayment',saleId:r.saleId,reason:'重複仮入金（テスト）',expectedRevision:1};
 await assert.rejects(h.exec({...cancel,paymentId:'actual_part'}),/取消できません/);
 await assert.rejects(h.exec({...cancel,paymentId:'pending_duplicate',expectedRevision:2}),/取消できません/);
 await h.exec({...cancel,paymentId:'pending_duplicate'});
 assert.equal(live(h.list('payments')).length,1);
 assert.equal(h.list('payments').find(p=>p.id==='pending_duplicate').pendingCancellation.reason,cancel.reason);
 assert.ok(h.list('auditLogs').some(d=>d.entityId==='pending_duplicate'&&d.before?.confirmation==='pending-bank'&&d.after?.deletedAt));
 await register(h,r.saleId,'final_part','2026-11-28',9000);
 await h.exec(bank('synthetic-9000','2026-11-28',9000));
 const bankId=h.list('bankTransactions')[0].id;
 await assert.rejects(h.exec({type:'bankMatch',bankTxnId:bankId,targetType:'sale',targetId:r.saleId,paymentId:'pending_duplicate',expectedRevision:1}),/取消済み/);
 await h.exec({type:'bankMatch',bankTxnId:bankId,targetType:'sale',targetId:r.saleId,paymentId:'final_part',expectedRevision:1});
 await h.exec(bank('synthetic-9000','2026-11-28',9000));
 assert.equal(paid(h,'2026-08'),55000);
 assert.equal(live(h.list('payments')).length,2,'only one active 9000 payment');
 assert.equal(h.list('bankTransactions').length,1);
 assert.equal(h.list('bankTransactions')[0].status,'照合済');
});

test('staff cannot cancel a pending payment',async()=>{
 const h=await harness('staff');
 await assert.rejects(h.exec({type:'cancelPendingBankPayment',saleId:'x',paymentId:'y',reason:'test',expectedRevision:1}),/管理者のみ/);
 assert.equal(h.list('payments').length,0);
});

const evidence=(externalId,date,incoming,description='試験顧客')=>({bankTxnId:'csv_'+externalId,externalId,bankTransactionDate:date,incoming,outgoing:0,amount:incoming,description,bankAccount:'GMO あおぞら'});
const importEvidence=(h,row)=>h.exec({type:'importBank',bank:row,recordedOnly:true});
async function checkRecorded(h,row){
 const b=h.list('bankTransactions').find(b=>b.externalId===row.externalId&&b.bankTransactionDate===row.bankTransactionDate);
 if(!b||b.status!=='未照合')return {matched:false};
 const plan=A.bankReviewPlan(b,Object.fromEntries(['bankTransactions','sales','receivables','documents','payments','settings'].map(n=>[n,h.list(n)])));
 if(!plan.token)return {matched:false};
 return {...await h.exec({type:'confirmBankProposal',bankTxnId:b.id,expectedRevision:b.unmatchReason?3:1,token:plan.token}),matched:true};
}
const issue=(h,id=invoice.documentId)=>h.exec({type:'saveDocument',snapshot:{...invoice,documentId:id,...(id===invoice.documentId?{}:{invoiceDate:'2026-10-01',salesDate:'2026-10-01'})},expectedRevision:0});

test('registered payment matches only its actual date and preserves one payment on reimport',async()=>{
 const h=await harness(),r=await issue(h);await register(h,r.saleId,'known','2026-11-20');
 const wrong=evidence('near','2026-11-19',55000),right=evidence('actual','2026-11-20',55000);
 await importEvidence(h,wrong);assert.equal((await checkRecorded(h,wrong)).matched,false);
 await importEvidence(h,right);assert.equal((await checkRecorded(h,right)).matched,true);
 await importEvidence(h,right);assert.equal((await checkRecorded(h,right)).matched,false);
 assert.equal(h.list('payments').length,1);assert.equal(h.list('payments')[0].paymentDate,'2026-11-20');
 assert.equal(h.list('bankTransactions').filter(b=>b.status==='照合済').length,1);
});
test('late registration and a retired automatic command never match without confirmation',async()=>{
 const h=await harness(),r=await issue(h);const b=evidence('late','2026-11-20',55000);
 await importEvidence(h,b);assert.equal(h.list('payments').length,0);
 const saved=await register(h,r.saleId,'latepay','2026-11-20');assert.equal(saved.bankTxnId,undefined);
 assert.equal((await h.exec({type:'recheckRecordedBank',bank:b})).requiresConfirmation,true);
 assert.equal(h.list('payments')[0].bankTxnId,undefined);
 const matched=await checkRecorded(h,b);assert.equal(matched.matched,true);
 assert.equal(h.list('payments').length,1);assert.equal(h.list('payments')[0].bankTxnId,matched.bankTxnId);
});
test('two separate equal bank transactions remain manual even with one existing payment',async()=>{
 const h=await harness(),r=await issue(h);await register(h,r.saleId,'known','2026-11-20');
 const a=evidence('a','2026-11-20',55000),b=evidence('b','2026-11-20',55000);
 await importEvidence(h,a);await importEvidence(h,b);
 assert.equal((await checkRecorded(h,a)).matched,false);assert.equal((await checkRecorded(h,b)).matched,false);
 assert.equal(h.list('payments').length,1);assert.equal(h.list('bankTransactions').length,2);
});
test('two exact recorded payments or an invoice without a recorded payment do not auto-confirm',async()=>{
 const h=await harness(),r=await issue(h),q=await issue(h,'invoice_two');
 const b=evidence('for-two','2026-11-20',55000);
 await register(h,r.saleId,'known1','2026-11-20');await register(h,q.saleId,'known2','2026-11-20');
 await importEvidence(h,b);assert.equal((await checkRecorded(h,b)).matched,false);
 const fresh=await harness();await issue(fresh);
 await fresh.exec({type:'saveBankRule',ruleType:'bankPartyAlias',key:'試験顧客',customer:'試験顧客'});
 await importEvidence(fresh,b);assert.equal(fresh.list('payments').length,0);
 assert.equal((await checkRecorded(fresh,b)).matched,true);assert.equal(fresh.list('payments').length,1);
});
test('a recorded outgoing match reuses its expense; a card total cannot be linked as a purchase',async()=>{
 const h=await harness();
 const e=await h.exec({type:'saveExpense',expenseId:'existing_parking',expense:{expenseDate:'2026-11-20',category:'旅費交通費',amount:800,vendor:'試験駐車場',description:'試験駐車場',paymentMethod:'法人銀行デビット'}});
 const b={...evidence('expense','2026-11-20',0,'試験駐車場'),outgoing:800,amount:800};
 await importEvidence(h,b);assert.equal((await checkRecorded(h,b)).matched,false);
 await h.exec({type:'bankMatch',bankTxnId:h.list('bankTransactions')[0].id,targetType:'expense',targetId:e.expenseId,expectedRevision:1});
 assert.equal(h.list('expenses').length,1);assert.equal(h.list('bankTransactions')[0].matchId,e.expenseId);
 const card={...b,externalId:'card',bankTxnId:'card',description:'VISAカード一括引落'};
 await importEvidence(h,card);assert.equal((await checkRecorded(h,card)).matched,false);
 assert.equal(h.list('expenses').length,1);
});
test('pre-October bank evidence, untrusted payer and weak evidence stay untouched',async()=>{
 const h=await harness(),r=await issue(h);await register(h,r.saleId,'known','2026-11-20');
 for(const b of [evidence('old','2026-09-30',55000),evidence('other-payer','2026-11-20',55000,'振込 カ）別の振込人'),evidence('','2026-11-20',55000)]){
  await importEvidence(h,b);assert.equal((await checkRecorded(h,b)).matched,false);
 }
 assert.ok(h.list('bankTransactions').every(b=>b.status==='未照合'));
});

const carryDate='2026-11-28';
async function setupCarry(h,{old=true,second=false,oldPending=false,oldBooked=false}={}){
 const name='架空原状回復会社';
 const source=async(id)=>h.exec({type:'saveDocument',expectedRevision:0,snapshot:{...invoice,
  docType:'onoda',documentId:id,customerName:name,paymentMethod:'銀行振込',invoiceDate:id==='test_carry_other'?'2026-07-29':'2026-07-31',salesDate:id==='test_carry_other'?'2026-07-29':'2026-07-31',
  items:[{content:'旧施工',qty:1,price:59200,taxable:false}]}});
 let july;
 if(old){
  july=await source('test_carry_july');
  await register(h,july.saleId,'test_july_part','2026-10-08',50000);
  if(oldPending||oldBooked)await h.exec({type:'payment',saleId:july.saleId,amount:9200,paymentDate:oldPending?'2026-10-02':carryDate,method:'銀行振込',paymentId:'older_pending'});
 }
 if(second){
  const duplicate=await source('test_carry_other');
  await register(h,duplicate.saleId,'test_other_part','2026-10-08',50000);
 }
 const current=await h.exec({type:'saveDocument',expectedRevision:0,snapshot:{...invoice,
  docType:'onoda',documentId:'test_carry_current',customerName:name,paymentMethod:'銀行振込',invoiceDate:'2026-10-31',salesDate:'2026-10-31',
  carryoverMonth:'7月分',carryoverAmount:9200,items:[{content:'今回施工',qty:1,price:810000,taxable:false}]}});
 await register(h,current.saleId,'test_current_booked',carryDate,810000);
 const row=evidence('carry_wire',carryDate,819200,name);
 await importEvidence(h,row);
 return {row,current,july};
}
test('one bank line clears the verified July carry without adding sales, restores balance on unlink, and can rematch',async()=>{
 const h=await harness(),{row,current,july}=await setupCarry(h);
 const written=await checkRecorded(h,row);
 assert.equal(written.matched,true);
 const invoices=h.list('documents');
 const untouched=h.list('sales').map(s=>[s.id,s.amount]);
 assert.equal(invoices.length,2);
 assert.deepEqual(untouched.map(x=>x[1]).sort((a,b)=>a-b),[59200,810000]);
 assert.equal(h.list('bankTransactions')[0].matchType,'invoiceBatch');
 assert.deepEqual(h.list('bankTransactions')[0].invoiceAllocations.map(a=>a.amount),[810000,9200]);
 assert.equal(h.list('payments').find(p=>p.amount===9200).saleId,july.saleId);
 assert.equal(h.list('payments').find(p=>p.amount===810000).saleId,current.saleId);
 assert.equal(h.list('payments').find(p=>p.amount===9200).confirmation,'bank-confirmed');
 assert.equal((await checkRecorded(h,row)).matched,false);
 assert.equal(live(h.list('payments')).length,3);assert.equal(h.list('cashLedger').length,0);
 await h.exec({type:'bankUnmatch',bankTxnId:written.bankTxnId,expectedRevision:2,reason:'テスト検証'});
 assert.equal(live(h.list('payments')).length,2);
 assert.equal((await checkRecorded(h,row)).matched,true);
 assert.equal(live(h.list('payments')).length,3);
 assert.deepEqual(h.list('sales').map(s=>[s.id,s.amount]),untouched);
});
test('existing same-day July receipt is reused rather than created',async()=>{
 const h=await harness(),{row}=await setupCarry(h,{oldBooked:true});
 assert.equal((await checkRecorded(h,row)).matched,true);
 assert.equal(h.list('payments').filter(p=>p.amount===9200).length,1);
 assert.equal(h.list('payments').find(p=>p.id==='older_pending').confirmation,'bank-confirmed');
});
for(const [name,scenario] of [['two plausible original rows',{second:true}],['earlier unresolved pending amount',{oldPending:true}]])test('carryover remains untouched with '+name,async()=>{
 const h=await harness(),{row}=await setupCarry(h,scenario), before=h.list('payments');
 assert.equal((await checkRecorded(h,row)).matched,false);
 assert.deepEqual(h.list('payments'),before);
 assert.equal(h.list('bankTransactions')[0].status,'未照合');
});
test('exact legal-form abbreviation matches; a different legal form does not',async()=>{
 const h=await harness(),r=await h.exec({type:'saveDocument',snapshot:{...invoice,customerName:'合同会社ABC'},expectedRevision:0});
 await register(h,r.saleId,'abc_pay','2026-11-20');
 const wrong=evidence('wrong_form','2026-11-20',55000,'振込 ユ） ＡＢＣ'),right=evidence('exact_form','2026-11-20',55000,'振込 ド） ＡＢＣ');
 await importEvidence(h,wrong);assert.equal((await checkRecorded(h,wrong)).matched,false);
 await importEvidence(h,right);assert.equal((await checkRecorded(h,right)).matched,true);
 assert.equal(h.list('payments').length,1);
});

test('missing July invoice: one confirmation books the opening balance from the current invoice and never new sales',async()=>{
 const h=await harness(),{row,current}=await setupCarry(h,{old:false});
 assert.equal(h.list('documents').length,1);assert.equal(h.list('receivables').length,0);
 const result=await checkRecorded(h,row);assert.equal(result.matched,true);
 assert.equal(h.list('documents').length,1);assert.equal(h.list('sales').length,1);
 assert.equal(h.list('sales')[0].amount,810000);
 const [opening]=h.list('receivables');assert.equal(opening.receivableOnly,true);assert.equal(opening.amount,9200);
 assert.equal(opening.carryoverDocumentId,current.documentId);assert.equal(opening.carryoverMonth,'2026-07');
 assert.equal(live(h.list('payments')).reduce((total,p)=>total+p.amount,0),819200);
 assert.equal((await checkRecorded(h,row)).matched,false);
 await h.exec({type:'bankUnmatch',bankTxnId:result.bankTxnId,expectedRevision:2,reason:'検証'});
 assert.equal(live(h.list('receivables')).length,0);assert.equal(live(h.list('payments')).length,1);
 assert.equal((await checkRecorded(h,row)).matched,true);assert.equal(live(h.list('receivables')).length,1);
 assert.equal(h.list('documents').length,1);assert.equal(h.list('cashLedger').length,0);
});
test('reviewed carryover is refused if the bank revision or selected amounts changed',async()=>{
 const h=await harness(),{row}=await setupCarry(h,{old:false});
 const b=h.list('bankTransactions').find(b=>b.externalId===row.externalId);
 const plan=A.bankReviewPlan(b,Object.fromEntries(['bankTransactions','sales','receivables','documents','payments','settings'].map(n=>[n,h.list(n)])));
 assert.ok(plan.token);
 for(const [expectedRevision,token] of [[2,plan.token],[1,plan.token.replace('9200','1')]]){
  await assert.rejects(h.exec({type:'confirmBankProposal',bankTxnId:b.id,expectedRevision,token}),/再確認/);
 }
 assert.equal(h.list('receivables').length,0);
 assert.equal(h.list('payments').length,1);
 assert.equal(h.list('bankTransactions')[0].status,'未照合');
});

test('GMO debit cashback, deposit interest and transfer fees use one routine flow without sales or duplicate posting',async()=>{
 const h=await harness(),day='2026-11-24';
 const cashback=evidence('routine-cashback',day,1346,'振込 ＧＭＯアオゾラネット　ＶＩＳＡデビットキャッシュバック');
 const interest=evidence('routine-interest',day,23,'普通預金 利息');
 const fee={...evidence('routine-fee',day,0,'振込手数料'),outgoing:100,amount:100};
 for(const b of [cashback,interest,fee]){
  const result=await importEvidence(h,b);assert.equal(result.routineMatched,true,b.description);
  assert.equal((await importEvidence(h,b)).unchanged,true);
 }
 const rows=h.list('bankTransactions');
 assert.deepEqual(rows.map(b=>[b.status,b.matchType,b.category]),[['照合済','bankIncome','雑収入'],['照合済','bankIncome','受取利息'],['照合済','expense',undefined]]);
 assert.equal(h.list('expenses')[0].category,'支払手数料');
 for(const n of ['sales','payments','cashLedger'])assert.equal(h.list(n).length,0,n);
});

test('old cashback uses existing authorized routine review; lookalikes and weak evidence stay unmatched',async()=>{
 const h=await harness(),day='2026-11-24',desc='振込 GMOアオゾラネット VISAデビットキャッシュバック';
 const old=await h.exec({type:'importBank',bank:evidence('legacy-cashback',day,1346,desc)});
 assert.equal(h.list('bankTransactions')[0].status,'未照合');
 await h.exec({type:'confirmRoutineBank',bankTxnId:old.bankTxnId,expectedRevision:1});
 assert.equal(h.list('bankTransactions')[0].category,'雑収入');
 const weak=evidence('',day,1346,desc),fake=evidence('lookalike',day,1346,'振込 テスト会社 VISAデビットキャッシュバック');
 const otherAccount={...evidence('wrong-account',day,1346,desc),bankAccount:'試験銀行'};
 const refund=evidence('refund-cashback',day,1346,desc+' 取消');
 const possibleDuplicate=evidence('possible-duplicate',day,1346,desc);
 for(const row of [weak,fake,otherAccount,refund,possibleDuplicate]){
  const r=await importEvidence(h,row);assert.notEqual(r.routineMatched,true,row.description);
  assert.equal(h.list('bankTransactions').find(b=>b.id===r.bankTxnId).status,'未照合');
 }
});


test('a weak historical fee is not silently duplicated by a new CSV line',async()=>{
 const h=await harness(),day='2026-11-04';
 const fee={...evidence('',day,0,'振込手数料'),outgoing:100,amount:100};
 await importEvidence(h,fee);
 const next=await importEvidence(h,{...fee,externalId:'verified-fee',bankTxnId:'verified-fee'});
 assert.equal(next.routineMatched,false);
 assert.equal(h.list('expenses').length,0);
 const data={bankTransactions:h.list('bankTransactions')};
 const row=data.bankTransactions.find(b=>b.id===next.bankTxnId);
 assert.equal(A.routineBankCandidate(row,data).blocked,'重複候補を確認');
});
