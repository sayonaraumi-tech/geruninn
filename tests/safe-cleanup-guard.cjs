// Guards for the 2026-12-09 safe cleanup batches (behavior-preserving refactors only).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const js=Object.fromEntries(fs.readdirSync(path.join(root,'js')).filter(n=>n.endsWith('.js')).map(n=>[n,fs.readFileSync(path.join(root,'js',n),'utf8')]));
const all=[html,...Object.values(js)].join('\n');
const defined=name=>new RegExp(`function\\s+${name}\\s*\\(|(?:root|window|globalThis)\\.${name}\\s*=|(?:const|let|var)\\s+${name}\\s*=|\\b${name}\\s*:\\s*(?:async\\s*)?(?:function|\\()`).test(all);
test('every inline handler (static HTML and generated markup) calls a function that still exists',()=>{
 const names=new Set();
 for(const m of all.matchAll(/on(?:click|change|input|submit|keydown|keyup)=\\?["']\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\(/g))names.add(m[1]);
 assert(names.size>20,'handler scan found '+names.size);
 const missing=[...names].filter(n=>!['event','this','if','return'].includes(n)&&!defined(n));
 assert.deepEqual(missing,[]);
});
test('B1: removed dead code stays removed and the local history list keeps its recall action',()=>{
 for(const name of ['scrollToEl','openFile','kpiCards','deleteConfirmedHistory'])assert(!new RegExp('\\b'+name+'\\b').test(all),name);
 assert.match(html,/onclick="recallConfirmedHistory\(' \+ originalIndex \+ '\)"/);
});
