// Read-only UI probe on the synthetic local fixture (no cloud, no production data).
// Per page and width: page errors, horizontal overflow, duplicated visible button labels, tiny tap targets on phone.
const F=require('../tests/ui-structure-fixture.cjs'),path=require('node:path'),fs=require('node:fs');
const out='/workspace/ui-compare/shots-gb5';fs.mkdirSync(out,{recursive:true});
const pages=['dashboard','calendar','estimates','chohyo','savedDocs','sales','expenses','bank','settings'];
(async()=>{const server=F.serve(path.resolve(__dirname,'..'));await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const browser=await F.chromium.launch();const report=[];
 for(const width of [1440,1024,390])for(const target of pages){
  const {page,errors}=await F.open(browser,port,{width,height:width<=500?844:900,page:target});await page.waitForTimeout(300);
  const r=await page.evaluate(()=>{const vis=e=>{const b=e.getBoundingClientRect(),s=getComputedStyle(e);return b.width>0&&b.height>0&&s.visibility!=='hidden'&&!e.closest('[hidden],dialog:not([open])');};
   const btns=[...document.querySelectorAll('button,a.biz-btn,[role=button]')].filter(vis);const c={};for(const b of btns){const t=b.innerText.trim().replace(/\s+/g,' ');if(t)c[t]=(c[t]||0)+1;}
   const dups=Object.entries(c).filter(([t,n])=>n>1&&!/^(開く|削除|確認|照合・補録|編集|入金確認|詳細|操作 ▾|再ダウンロード|呼び出す)$/.test(t)).map(([t,n])=>t+'×'+n);
   const small=innerWidth<=500?btns.filter(b=>{const r=b.getBoundingClientRect();return r.height<32||r.width<32;}).map(b=>b.innerText.trim().slice(0,12)).slice(0,8):[];
   const overflow=document.documentElement.scrollWidth-document.documentElement.clientWidth;
   const wide=[...document.querySelectorAll('body *')].filter(vis).filter(e=>e.getBoundingClientRect().right>innerWidth+2&&!e.closest('.biz-table-wrap,[style*="overflow"]')).slice(0,5).map(e=>e.tagName+(e.id?'#'+e.id:'')+'.'+String(e.className).slice(0,30));
   return {overflow,dups,small,wide,buttons:btns.length};});
  await page.screenshot({path:path.join(out,`${target}-${width}.png`),fullPage:false});
  report.push({width,target,errors,...r});await page.close();}
 await browser.close();server.close();fs.writeFileSync(path.join(out,'probe.json'),JSON.stringify(report,null,1));
 for(const x of report)console.log(x.width,x.target,'btns',x.buttons,'overflow',x.overflow,'errors',x.errors.length,x.errors.slice(0,2).join('|'),'dups',x.dups.join(', '),'small',x.small.join(','),'wide',x.wide.join(','));
})().catch(e=>{console.error(e);process.exit(1);});
