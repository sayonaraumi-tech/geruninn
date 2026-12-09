// Read-only: selectors styled in more than one <style> block, and !important per block.
const s=require('fs').readFileSync('index.html','utf8');
const blocks=[...s.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)].map((m,i)=>({id:(m[1].match(/id="(\w+)"/)||[])[1]||'style#'+i,css:m[2]}));
const map={};
for(const b of blocks){const flat=b.css.replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g,'$1');
 for(const m of flat.matchAll(/([^{}]+)\{[^{}]*\}/g))for(const sel of m[1].split(',').map(x=>x.trim()).filter(Boolean))(map[sel]=map[sel]||new Set()).add(b.id);}
const multi=Object.entries(map).filter(([k,v])=>v.size>1);
console.log('selectors styled in >1 style block:',multi.length);
console.log(multi.slice(0,30).map(([k,v])=>k+' <- '+[...v].join('+')).join('\n'));
for(const b of blocks)console.log(b.id,'!important',(b.css.match(/!important/g)||[]).length,'chars',b.css.length);
