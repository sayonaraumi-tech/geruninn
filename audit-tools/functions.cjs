// Read-only static scan: function definitions, duplicates, apparent unused names.
const fs=require('fs'),path=require('path');
const files=['index.html',...fs.readdirSync('js').filter(f=>f.endsWith('.js')).map(f=>'js/'+f)];
const src={};for(const f of files)src[f]=fs.readFileSync(f,'utf8');
const lineOf=(s,i)=>s.slice(0,i).split('\n').length;
const defs=[];
const re=/(?:^|[^.\w$])(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var|,)\s*([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>/g;
for(const f of files){const s=src[f];let m;while(m=re.exec(s)){defs.push({name:m[1]||m[2],file:f,line:lineOf(s,m.index)});}}
const all=Object.values(src).join('\n');
const tests=fs.readdirSync('tests').map(f=>fs.readFileSync('tests/'+f,'utf8')).join('\n');
const count=(name,text)=>{const r=new RegExp('(?<![\\w$])'+name.replace(/\$/g,'\\$')+'(?![\\w$])','g');return (text.match(r)||[]).length;};
const byName={};for(const d of defs)(byName[d.name]=byName[d.name]||[]).push(d);
const dup=Object.entries(byName).filter(([n,a])=>a.length>1&&n.length>2);
const unused=[];for(const [n,a] of Object.entries(byName)){const c=count(n,all);if(c<=a.length){unused.push({name:n,defs:a.map(d=>d.file+':'+d.line).join(','),appRefs:c-a.length,testRefs:count(n,tests),stringRef:/['"`]/.test(all.match(new RegExp("['\"`]"+n+"['\"`(]"))?.[0]||'')});}}
console.log('TOTAL defs',defs.length,'distinct',Object.keys(byName).length);
console.log('\n## Duplicate names ('+dup.length+')');for(const [n,a] of dup)console.log(n,'=>',a.map(d=>d.file+':'+d.line).join(' | '));
console.log('\n## Apparently unused ('+unused.length+')');for(const u of unused)console.log(u.name,'|',u.defs,'| testRefs',u.testRefs);
