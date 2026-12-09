// Rough unused-CSS scan: class/id tokens in <style> blocks that never appear elsewhere as a string token.
const fs=require('fs');const s=fs.readFileSync('index.html','utf8');
const styles=[...s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
const nonStyle=s.replace(/<style[^>]*>[\s\S]*?<\/style>/g,'')+fs.readdirSync('js').filter(f=>f.endsWith('.js')).map(f=>fs.readFileSync('js/'+f,'utf8')).join('\n');
const sel=styles.replace(/\{[^{}]*\}/g,'{}');
const tokens=new Map();for(const m of sel.matchAll(/([.#])(-?[A-Za-z_][\w-]*)/g)){const k=m[1]+m[2];tokens.set(k,(tokens.get(k)||0)+1);}
const unused=[];for(const [k] of tokens){const name=k.slice(1);if(/^\d/.test(name))continue;const re=new RegExp('(?<![\\w-])'+name.replace(/[-]/g,'\\-')+'(?![\\w-])');if(!re.test(nonStyle))unused.push(k);}
console.log('selector tokens',tokens.size,'unused',unused.length);console.log(unused.join(' '));
// duplicated rule blocks for same selector across style blocks
const rules=[...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m=>m[1].trim());const c={};for(const r of rules)c[r]=(c[r]||0)+1;
const d=Object.entries(c).filter(([k,v])=>v>2&&!k.startsWith('@')).sort((a,b)=>b[1]-a[1]).slice(0,25);console.log('\nselectors defined >2 times:');for(const [k,v] of d)console.log(v,k.slice(0,120));
const imp=(styles.match(/!important/g)||[]).length;console.log('\n!important count',imp);
