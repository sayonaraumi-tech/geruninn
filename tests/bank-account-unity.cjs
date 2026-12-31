// メイン口座 and GMOあおぞらネット銀行 are the same real account. Synthetic data only; no stored rows are rewritten.
const test=require('node:test'),assert=require('node:assert/strict'),A=require('../js/accounting.js');
const bank=(o)=>({id:o.id,bankTxnId:o.id,bankAccount:o.bankAccount,bankTransactionDate:'2026-11-20',description:'振込 テスト',incoming:80000,outgoing:0,balance:1000000,status:'未照合',deletedAt:null,occurrence:1,...o});
test('メイン口座 and GMO names share one account key and one display label, without a saved rule',()=>{
 for(const name of ['メイン口座','GMOあおぞら','GMO あおぞら','GMOあおぞらネット銀行','GMO(あおぞらネット銀行)']){
  assert.equal(A.bankAccountKey(name),'gmoあおぞら',name);
  assert.equal(A.bankAccountLabel(name),'GMOあおぞらネット銀行',name);
  assert.equal(A.isGmoAccountName(name),true,name);
 }
 assert.equal(A.bankAccountKey('カード用VISA'),A.classificationKey('カード用VISA'));
 assert.notEqual(A.bankAccountKey('カード用VISA'),A.bankAccountKey('メイン口座'));
 assert.equal(A.bankAccountLabel('カード用VISA'),'カード用VISA');
});
test('a reviewed alias still wins over the built-in synonym',()=>{
 const rules=[{type:'bankAccountAlias',key:A.classificationKey('予備口座'),canonical:'gmoあおぞら',enabled:true,deletedAt:null}];
 assert.equal(A.bankAccountKey('予備口座',rules),'gmoあおぞら');
 assert.equal(A.bankAccountLabel('予備口座',rules),'GMOあおぞらネット銀行');
});
test('same evidence under メイン口座 and GMO is one visible row; other accounts stay separate',()=>{
 const a=bank({id:'a',bankAccount:'メイン口座'}),b=bank({id:'b',bankAccount:'GMOあおぞらネット銀行'}),c=bank({id:'c',bankAccount:'カード用VISA',incoming:100});
 assert.equal(A.bankIdentity(a),A.bankIdentity(b));
 assert.notEqual(A.bankIdentity(a),A.bankIdentity(c));
 const rows=A.bankDisplayRows([a,b,c],[]);
 assert.equal(rows.length,2);
 const main=rows.find(r=>r.incoming===80000);
 assert.equal(main.accountLabel,'GMOあおぞらネット銀行');
 assert.match(main.duplicateNotice,/同一証拠 2件/);
 assert.equal(main.id,'a'); // first / unmatched keeper; stored ids unchanged
 assert.equal(a.bankAccount,'メイン口座','stored label is not rewritten');
});
test('a GMO CSV is recognized from the bank name in the preamble',()=>{
 assert.equal(A.isGmoBankCsv('GMOあおぞらネット銀行\n取引日,摘要,入金,出金,残高\n'),true);
 assert.equal(A.isGmoBankCsv('日付,摘要,入金,出金,残高\n2026-11-01,テスト,1,,1\n'),false);
});

test('repeated verified CSV row is skipped only with unique unchanged strong evidence',()=>{
 const A=require('../js/accounting'),b={bankTxnId:'new',bankAccount:'GMOあおぞら',bankTransactionDate:'2026-12-01',description:'振込 A',incoming:1000,outgoing:0,externalId:'original',balance:2000};
 const old={...b,id:'prior',bankTxnId:'prior',status:'照合済',matchType:'sale',matchId:'sale_1'};
 assert.equal(A.verifiedBankImport(b,[old]),old);
 assert.equal(A.verifiedBankImport(b,[old,{...old,id:'duplicate'}]),null);
 assert.equal(A.verifiedBankImport({...b,bankTransactionDate:'2026-12-02'},[old]),null);
 assert.equal(A.verifiedBankImport({...b,incoming:1001},[old]),null);
 assert.equal(A.verifiedBankImport({...b,balance:3000},[old]),null);
 assert.equal(A.verifiedBankImport({...b,description:'別の摘要'},[old]),null);
 assert.equal(A.verifiedBankImport(b,[{...old,status:'未照合'}]),null);
 assert.equal(A.verifiedBankImport(b,[{...old,matchId:''}]),null);
 assert.equal(A.verifiedBankImport({...b,externalId:'',balance:''},[{...old,externalId:'',balance:''}]),null);
 assert.equal(A.verifiedBankImport(b,[{...old,status:'除外',excludeReason:'確認済'}]).status,'除外');
});
