// Reviewed bank-row rules: 入金 摘要→顧客 (bankPartyAlias) and 出金 摘要→科目 (expenseCategoryRule) + 法定福利費. Synthetic data only.
const test=require('node:test'),assert=require('node:assert/strict'),A=require('../js/accounting.js');
const bank=(o)=>({id:o.id,bankTxnId:o.id,bankAccount:'メイン口座',bankTransactionDate:'2026-11-20',status:'未照合',deletedAt:null,incoming:0,outgoing:0,externalId:'x-'+o.id,...o});
const rule=(key,category,extra={})=>({id:'r_'+key,type:'expenseCategoryRule',vendor:key,key:A.classificationKey(key),category,enabled:true,deletedAt:null,...extra});
const sale=(id,customer,amount)=>({id,customer,amount,salesDate:'2026-11-10',invoiceDate:'2026-11-10',dueDate:'2026-11-30',paymentMethod:'銀行振込',paymentIds:[],deletedAt:null});
test('法定福利費 is an ordinary expense category',()=>{
 assert.ok(A.CATEGORIES.includes('法定福利費'));
 assert.equal(A.expenseInput({expenseDate:'2026-11-20',category:'法定福利費',amount:50000,paymentMethod:'銀行振込',vendor:'社会保険',description:'社会保険料'}).category,'法定福利費');
 assert.equal(A.classifyExpense('社会保険料','',[rule('社会保険料','法定福利費')]).category,'法定福利費');
 assert.throws(()=>A.expenseInput({expenseDate:'2026-11-20',category:'未知科目',amount:1,paymentMethod:'銀行振込'}));
});
test('出金 rule matches a pattern contained in the 摘要; longest wins, ambiguous/short/disabled/deleted/入金 never match',()=>{
 const b=bank({id:'b1',outgoing:41000,description:'ｼﾔｶｲﾎｹﾝﾘﾖｳ ﾄｳｷﾖｳ'});
 assert.equal(A.bankExpenseRule(b,[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費')]).category,'法定福利費');
 assert.equal(A.bankExpenseRule(b,[rule('ｼﾔｶｲ','その他'),rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費')]).category,'法定福利費');
 assert.equal(A.bankExpenseRule(b,[rule('ｼﾔｶｲ','その他'),rule('ﾎｹﾝﾘ','法定福利費')]).ambiguous,true);
 assert.equal(A.bankExpenseRule(b,[rule('ｼ','法定福利費')]),null);
 assert.equal(A.bankExpenseRule(b,[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費',{enabled:false})]),null);
 assert.equal(A.bankExpenseRule(b,[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費',{deletedAt:'2026-11-21T00:00:00Z'})]),null);
 assert.equal(A.bankExpenseRule({...b,outgoing:0,incoming:41000},[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費')]),null);
 // CSV / manual classification stays exact-match
 assert.equal(A.classifyExpense('ｼﾔｶｲﾎｹﾝﾘﾖｳ ﾄｳｷﾖｳ','',[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費')]).category,'');
});
test('bulk work lists matching 未照合 出金 once and is idempotent',()=>{
 const rules=[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費'),rule('openai','通信費'),rule('下請','外注費')];
 const rows=[bank({id:'s1',outgoing:41000,description:'ｼﾔｶｲﾎｹﾝﾘﾖｳ'}),bank({id:'s2',outgoing:3000,description:'Visaデビット OPENAI',bankTransactionDate:'2026-11-21'}),bank({id:'s3',outgoing:90000,description:'振込 下請工務店',bankTransactionDate:'2026-11-22'}),bank({id:'s4',outgoing:500,description:'無関係'}),bank({id:'s5',outgoing:41000,description:'ｼﾔｶｲﾎｹﾝﾘﾖｳ',status:'照合済'}),bank({id:'s6',outgoing:10000,description:'ｶｰﾄﾞ ｼﾔｶｲﾎｹﾝﾘﾖｳ'})];
 const w=A.bankRuleWork({settings:rules,bankTransactions:rows,expenses:[],sales:[]},rows);
 assert.deepEqual(w.expense.map(x=>[x.bank.id,x.category,x.paymentMethod,!!x.review]).filter(r=>r[0]!=='s6'),[['s1','法定福利費','銀行振込',false],['s2','通信費','法人銀行デビット',false],['s3','外注費','銀行振込',true]]);
 assert.ok(!w.expense.some(x=>x.bank.id==='s6'),'card-settlement-like row is never bulk registered');
 const ids=w.expense.map(x=>x.bank.id);assert.deepEqual(ids.filter(i=>['s1','s2','s3'].includes(i)),['s1','s2','s3']);
 assert.ok(!ids.includes('s4')&&!ids.includes('s5'),'unrelated / already matched rows are never listed');
 // once the 支出 exists (or the row is matched), a rerun lists nothing for it
 const done=rows.map(b=>b.id==='s1'?{...b,status:'照合済'}:b),exp=[{id:'e2',expenseId:'e2',expenseDate:'2026-11-21',category:'通信費',amount:3000,vendor:'Visaデビット OPENAI',description:'Visaデビット OPENAI',paymentMethod:'法人銀行デビット',bankAccount:'メイン口座',deletedAt:null}];
 const again=A.bankRuleWork({settings:rules,bankTransactions:done,expenses:exp,sales:[]},done);
 assert.ok(!again.expense.some(x=>['s1','s2'].includes(x.bank.id)));
 assert.ok(again.skipped.some(x=>x.bank.id==='s2'));
});
test('two identical 出金 rows never produce two 支出',()=>{
 const rows=[bank({id:'d1',outgoing:41000,description:'ｼﾔｶｲﾎｹﾝﾘﾖｳ'}),bank({id:'d2',outgoing:41000,description:'ｼﾔｶｲﾎｹﾝﾘﾖｳ'})];
 const w=A.bankRuleWork({settings:[rule('ｼﾔｶｲﾎｹﾝﾘﾖｳ','法定福利費')],bankTransactions:rows,expenses:[],sales:[]},rows);
 assert.equal(w.expense.length,1);assert.equal(w.skipped.length,1);
});
test('入金 alias matches only with exactly one equal-amount open sale; otherwise nothing is proposed for auto',()=>{
 const alias=(desc,customer)=>({id:'a_'+desc,type:'bankPartyAlias',key:A.classificationKey(desc),customerKey:A.classificationKey(customer),enabled:true,deletedAt:null});
 const b=bank({id:'i1',incoming:100000,description:'振込 カタヒラ クルミ'});
 const base={bankTransactions:[b],payments:[],documents:[],expenses:[]};
 assert.equal(A.bankRuleWork({...base,settings:[],sales:[sale('s1','片平 胡桃',100000)]}).income.length,0,'no alias: suggest only');
 const ok=A.bankRuleWork({...base,settings:[alias('振込 カタヒラ クルミ','片平 胡桃')],sales:[sale('s1','片平 胡桃',100000)]});
 assert.equal(ok.income.length,1);assert.equal(ok.income[0].target.targetId,'s1');
 assert.equal(A.bankRuleWork({...base,settings:[alias('振込 カタヒラ クルミ','片平 胡桃')],sales:[sale('s1','片平 胡桃',100000),sale('s2','別の客',100000)]}).income.length,0,'two equal-amount candidates: suggest only');
 assert.equal(A.bankRuleWork({...base,settings:[alias('振込 カタヒラ クルミ','片平 胡桃')],sales:[sale('s1','片平 胡桃',90000)]}).income.length,0,'amount differs');
 assert.equal(A.bankRuleWork({...base,settings:[alias('振込 カタヒラ クルミ','別の客')],sales:[sale('s1','片平 胡桃',100000)]}).income.length,0,'alias points at another customer');
 assert.equal(A.bankRuleWork({...base,settings:[{...alias('振込 カタヒラ クルミ','片平 胡桃'),deletedAt:'2026-11-21T00:00:00Z'}],sales:[sale('s1','片平 胡桃',100000)]}).income.length,0,'deleted rule');
});
