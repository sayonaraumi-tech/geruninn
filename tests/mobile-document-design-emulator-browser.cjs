const {start,assert}=require('./emulator-ui-harness.cjs');
const path=require('node:path');
const openSavedActions=require('./saved-actions.cjs');
const out=process.env.MOBILE_DOC_PREVIEWS;
const screenshot=(page,name,fullPage=false)=>out? page.screenshot({path:path.join(out,name+'.png'),fullPage,animations:'disabled'}):Promise.resolve();
const widthFits=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
(async()=>{const h=await start();try{
 const admin=await h.login(1280);
 const record=await admin.evaluate(async()=>{const svc=TsukinowaBusiness.createService(TsukinowaBusinessUI.getClient());
   const seal=document.createElement('canvas');seal.width=seal.height=100;const ctx=seal.getContext('2d');ctx.strokeStyle=ctx.fillStyle='#ad3434';ctx.lineWidth=3;ctx.strokeRect(5,5,90,90);ctx.font='30px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('見本',50,50);
   await svc.execute({type:'saveCompanyProfile',operationId:'preview_issuer',expectedRevision:0,profile:{sealImage:seal.toDataURL('image/png'),postalCode:'000-0000',address:'東京都サンプル区 1-2-3',phone:'00-0000-0000',email:'info@example.com',bankName:'サンプル銀行',bankBranch:'本店営業部',bankAccountNumber:'0000000',bankAccountHolder:'サンプル会社'}});
   return svc.execute({type:'saveDocument',operationId:'preview_invoice',expectedRevision:0,snapshot:{documentId:'mobile_design_example',docType:'invoice',customerName:'サンプル管理株式会社',invoiceDate:'2026-11-30',salesDate:'2026-11-30',paymentMethod:'銀行振込',remarks:'プレビュー用の架空データです',items:[{content:'洋室のクロス張替え',qty:30,unit:'m',price:1400,taxable:true}]}});
 });
 assert.ok(record.documentId);
 for(const width of [320,390,768,1280]){
   const staff=await h.login(width,{role:'staff'});
   await staff.locator('#bizNav [data-page=savedDocs]').click();
   const list=staff.locator('#allSavedDocsList');
   await list.getByText('サンプル管理株式会社',{exact:true}).waitFor();
   assert.ok(await widthFits(staff),'saved documents must fit '+width);
   assert.deepEqual(await staff.locator('#ddSavedFilters select').evaluateAll(es=>es.map(e=>e.dataset.ddf)),['fy','month','kind','state']);
   assert.deepEqual(await list.locator('thead th').allTextContents(),['発行日','書類','取引先','番号','状態','操作']);
   assert.ok(await list.locator('.dd-month-group').isVisible());
   if(width===390)await screenshot(staff,'03-手机390-保存帳票');
   if(width===1280)await screenshot(staff,'04-电脑1280-保存帳票');
   await staff.locator('#ddSavedFilters select[data-ddf="kind"]').selectOption('receipt');
   await staff.getByText('該当する帳票はありません',{exact:true}).waitFor();
   await staff.locator('#ddSavedFilters [data-ddf-reset]').click();
   await staff.locator('#savedDocSearch').fill('見つからない');
   await staff.getByText('該当する帳票はありません',{exact:true}).waitFor();
   await staff.locator('#savedDocSearch').clear();
   const ledgerRow=list.locator('[data-saved-row]');
   await openSavedActions(ledgerRow);
   assert.equal(await ledgerRow.locator('button').filter({hasText:'訂正版を作成'}).count(),0);
   assert.ok(await ledgerRow.getByRole('button',{name:'再ダウンロード',exact:true}).isVisible());
   await ledgerRow.getByRole('button',{name:'開く',exact:true}).click();
   await staff.waitForFunction(()=>document.querySelector('#pageChohyo.active')&&document.querySelector('#customerName').value==='サンプル管理株式会社');
   assert.ok(await widthFits(staff),'invoice editor must fit '+width);
   assert.ok(await staff.locator('#ddChohyoHead').isVisible());
   assert.ok(await staff.locator('#ddInvoiceReg').isVisible());
   assert.ok(await staff.locator('#ddDiscountCheck').isVisible());
   assert.equal(await staff.locator('#confirmedHistoryCard').count(),0,'one saved document list only');
   if(width<=800){
     assert.ok(await staff.locator('#ddPreviewPlaceholder').isVisible());
     assert.ok((await staff.locator('.btn-preview').boundingBox()).height>=44);
     if(width===390)await screenshot(staff,'01-手机390-帳票',true);
     await staff.locator('.btn-preview').click();
   }
   await staff.locator('#previewArea').waitFor({state:'visible'});
   assert.match(await staff.locator('#leftCard').textContent(),/サンプル銀行/);
   assert.ok(await widthFits(staff),'invoice preview must fit '+width);
   if(width===1280)await screenshot(staff,'02-电脑1280-帳票');
   await staff.context().close();
   console.log('PASS document theme, saved list, search and preview at '+width+'px');
 }
 assert.deepEqual(h.errors,[]);
}finally{await h.stop()}})().catch(e=>{console.error(e);process.exitCode=1;});
