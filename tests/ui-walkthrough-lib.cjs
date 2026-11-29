// Shared interaction walkthrough used by ui-walkthrough-browser.cjs (local) and ui-walkthrough-cloud-browser.cjs (emulator).
const QUIET={};
function track(page){
 const st={errors:[],msgs:[],native:0,chooser:0,download:0,popup:0};
 page.on('pageerror',e=>st.errors.push(e.message));
 page.on('dialog',d=>{st.native++;st.msgs.push(d.type()+': '+d.message().replace(/\s+/g,' ').slice(0,90));(d.type()==='alert'||d.type()==='beforeunload'?d.accept():d.dismiss()).catch(()=>{});});
 page.on('filechooser',()=>st.chooser++);page.on('download',()=>st.download++);page.on('popup',p=>{st.popup++;p.close().catch(()=>{});});
 return st;
}
async function observe(page){await page.evaluate(()=>{if(window.__mutObs)return;window.__mut=0;window.__mutObs=new MutationObserver(m=>{window.__mut+=m.length;});window.__mutObs.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});});}
const SEL='button,summary,select,input[type=checkbox],a.biz-btn';
// list visible controls in scope (excluding navigation, theme switches, the dialog close buttons and the 削除する confirm button
// [data-wk-destructive], which is the in-app equivalent of accepting a native confirm: the walkthrough cancels both, so it writes nothing)
const list=(page,scope)=>page.evaluate(([scope,SEL])=>{document.querySelectorAll('[data-wk^="'+scope+'"]').forEach(e=>{delete e.dataset.wk;});const s=scope==='page'?document.querySelector('.app-page.active'):document.querySelector('dialog[open]');if(!s)return [];
 return [...s.querySelectorAll(SEL)].filter(e=>e.getClientRects().length&&e.checkVisibility({checkVisibilityCSS:true})&&(()=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1;})()&&!e.disabled&&!e.closest('#appNav,#ddThemes,.dd-theme,[data-park-close],[data-wk-destructive]')&&!(e.matches('[data-park-close]'))&&getComputedStyle(e).visibility!=='hidden').map((e,i)=>{e.dataset.wk=scope+i;return {k:scope+i,tag:e.tagName,label:(e.innerText||e.getAttribute('aria-label')||e.title||e.id||e.name||'').replace(/\s+/g,' ').trim().slice(0,40),id:e.id}});},[scope,SEL]);
async function fire(page,st,c){
 const before={mut:await page.evaluate(()=>window.__mut),native:st.native,chooser:st.chooser,download:st.download,popup:st.popup,active:await page.evaluate(()=>document.querySelector('.app-page.active')?.id),scroll:await page.evaluate(()=>window.scrollY),vals:await page.evaluate(()=>[...document.querySelectorAll('.app-page.active input,.app-page.active select,.app-page.active textarea,dialog[open] input,dialog[open] select,dialog[open] textarea')].map(e=>e.type==='checkbox'?e.checked:e.value).join('\u0001')),dlg:await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].map(d=>d.id).join())};
 const loc=page.locator(`[data-wk="${c.k}"]`);
 const val=()=>loc.evaluate(e=>e.type==='checkbox'?String(e.checked):e.value).catch(()=>null);const v0=await val();
 try{
  if(c.tag==='SELECT'){const opts=await loc.evaluate(s=>[...s.options].map(o=>o.value));const cur=await loc.inputValue();const next=opts.find(v=>v!==cur&&v!=='')??opts.find(v=>v!==cur);if(next===undefined)return 'single-option';await loc.selectOption(next);}
  else{if(!(await loc.count()))return 'CLICK-FAILED detached';if(await loc.isDisabled({timeout:2000}).catch(()=>false))return 'disabled-now';await loc.click({timeout:3000});}
 }catch(e){if(/element is not enabled/.test(e.message))return 'disabled-now (busy)';const why=e.message.split('\n').filter(l=>/intercepts|not visible|not stable|outside of the viewport|detached/.test(l)).slice(-1).join('').trim().slice(0,160);return 'CLICK-FAILED '+e.message.split('\n')[0].slice(0,60)+' '+why;}
 await page.waitForTimeout(120);
 const after={mut:await page.evaluate(()=>window.__mut),active:await page.evaluate(()=>document.querySelector('.app-page.active')?.id),dlg:await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].map(d=>d.id).join())};
 const fx=[];if(after.dlg!==before.dlg&&after.dlg)fx.push('dialog:'+after.dlg);if(st.native>before.native)fx.push('native-dialog「'+st.msgs.slice(before.native).join(' / ')+'」');if(st.chooser>before.chooser)fx.push('file-chooser');if(st.download>before.download)fx.push('download');if(st.popup>before.popup)fx.push('new-window');if(after.active!==before.active)fx.push('page:'+after.active);if(!fx.length&&after.mut>before.mut)fx.push('dom');
 // a form field (select / checkbox) whose only job is to hold a value counts when the value changed
 if(!fx.length&&(await page.evaluate(()=>[...document.querySelectorAll('.app-page.active input,.app-page.active select,.app-page.active textarea,dialog[open] input,dialog[open] select,dialog[open] textarea')].map(e=>e.type==='checkbox'?e.checked:e.value).join('\u0001')))!==before.vals&&c.tag==='BUTTON')fx.push('form-filled');
 if(!fx.length){await page.waitForTimeout(400);if((await page.evaluate(()=>window.scrollY))!==before.scroll)fx.push('scroll');}
 if(!fx.length&&(c.tag==='SELECT'||c.tag==='INPUT')&&(await val())!==v0)fx.push('field-value');
 return fx.join(',')||'NO-EFFECT';
}
async function reset(page,target,pageId){
 await page.evaluate(([t,id])=>{for(const d of document.querySelectorAll('dialog[open]')){const c=d.querySelector('[data-park-close]');if(c)c.click();else d.close();}document.querySelectorAll('details[open]').forEach(d=>d.open=false);if(document.querySelector('.app-page.active')?.id!==id)bizSwitchPage(t);},[target,pageId]).catch(()=>{});
 await page.waitForTimeout(60);
}
async function walk(page,st,target,width,dead){
 await observe(page);await page.waitForTimeout(400); // let page-switch transitions finish before listing
    const rows=[];const pageId=await page.evaluate(()=>document.querySelector('.app-page.active').id);const first=await list(page,'page'),total=first.length;if(process.env.WALK_DEBUG)console.log('LIST',width,target,first.map(x=>x.label).join(' | '));
 for(let i=0;i<total;i++){
  await reset(page,target,pageId);const fresh=await list(page,'page');if(i>=fresh.length){rows.push(['(list shrank)','—']);break;}const c=fresh[i];
  const queued=()=>page.evaluate(()=>window.TsukinowaBusinessUI?.isEnabled?.()?(window.TsukinowaBusinessUI.getSync?.()?.getQueue?.()?.length||0):0).catch(()=>0);
  const q0=await queued();
  let fx=await fire(page,st,c);
  // cloud: let a write queued by this control finish syncing before the next control (a second click on a save that is still
  // queued is deduplicated by design and would look like a dead button)
  if(await queued()>q0)await page.waitForFunction(n=>(window.TsukinowaBusinessUI.getSync?.()?.getQueue?.()?.length||0)<=n,q0,{timeout:8000}).catch(()=>{});
  // cloud snapshots can re-render a list between listing and clicking: list again and retry once
  if(/CLICK-FAILED/.test(fx)){await page.waitForTimeout(700);await reset(page,target,pageId);const again=(await list(page,'page'))[i];if(again&&again.label===c.label)fx=await fire(page,st,again);}
  rows.push([c.label||c.tag,fx]);
  if(/^dialog:/.test(fx)&&!fx.includes('ddLocalEvent')||/^dialog:ddLocalEvent/.test(fx)){
   // one level into the dialog
   const inner=await list(page,'dlg');
   for(const d of inner.slice(0,25)){if(!(await page.locator(`[data-wk="${d.k}"]`).count())||!(await page.locator(`[data-wk="${d.k}"]`).isVisible()))continue;const f2=await fire(page,st,d);rows.push(['  ↳ '+(d.label||d.tag),f2]);if(f2==='NO-EFFECT'&&!QUIET[d.label])dead.push(`${width} ${target} [${c.label}] › ${d.label}`);if(!(await page.locator('dialog[open]').count()))break;}
  }
  if(fx==='NO-EFFECT'&&process.env.WALK_DEBUG)console.log('DEAD-STATE',c.label,JSON.stringify(await page.evaluate(()=>({q:window.TsukinowaBusinessUI?.getSync?.()?.getQueue?.().map(x=>[x.command.type,x.blocked,x.error,x.command.saleId||x.command.documentId||'']),btn:[...document.querySelectorAll('[data-formal-edit]')].map(b=>b.textContent+':'+b.disabled)}))));
  if(fx==='NO-EFFECT'&&!QUIET[c.label])dead.push(`${width} ${target} ${c.label||c.tag}`);
  if(/CLICK-FAILED/.test(fx))dead.push(`${width} ${target} ${c.label} ${fx}`);
 }
 return rows;
}
module.exports={track,observe,walk};
