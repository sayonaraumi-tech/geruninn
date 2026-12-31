const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const fn=Function(html.slice(html.indexOf('function invoicePagePlan('),html.indexOf('async function doPrint()'))+'; return invoicePagePlan')();
const args={height:3144,pageHeight:2246,topMargin:106,bottomMargin:91,
  rowPixels:Array.from({length:15},(_,i)=>947+i*95),headerH:66,breaks:[...Array.from({length:15},(_,i)=>947+i*95),2380]};
test('actual 15-row-like geometry uses two normal-ratio pages; no row clipping',()=>{
 const p=fn(args);
 assert.equal(p.length,2);assert.equal(p[0].start,0);assert.equal(p[0].end,p[1].start);
 assert.equal(p[1].end,args.height);assert.ok(args.rowPixels.includes(p[1].start));assert.equal(p[1].repeat,args.headerH);
 assert.ok(p.every(x=>x.end-x.start+x.top+x.repeat<=args.pageHeight));
});
test('one page remains one and never crops small overflow',()=>{
 assert.deepEqual(fn({...args,height:2246}),[{start:0,end:2246,top:0,repeat:0}]);
 const p=fn({...args,height:2247});assert.equal(p.length,2);assert.equal(p.at(-1).end,2247);
});
test('footer begins on next page as one intact block',()=>{
 const p=fn({...args,height:2600,breaks:[500,1500,2000],rowPixels:[500,1500]});
 assert.equal(p[1].start,2000);assert.equal(p[1].repeat,0);
});
test('reject impossible row instead of silent clipping',()=>assert.throws(()=>fn({...args,height:4000,breaks:[]}),/A4/));
test('download uses normal source proportions and removes old forced row-count rule',()=>{
 const f=html.slice(html.indexOf('async function doPrint()'),html.indexOf('// ==================== PDF確定保存履歴'));
 assert.match(f,/const allowMultiPage = type !== 'receipt';/);assert.doesNotMatch(f,/tolerancePx|rowCount > 16/);
 assert.match(f,/pagebreak: \{mode: \[\]\}/);assert.match(f,/invoicePagePlan\(/);
});
