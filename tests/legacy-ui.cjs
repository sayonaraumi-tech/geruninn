// Older tests drive the original (pre-design) controls by id. On desktop those sections now live in dialogs (.dd-parked),
// so for those tests we show the parked sections in place (html.dd-show-parked); handlers, ids and logic are the same nodes either way.
// The dialog flows themselves are covered by ui-structure-browser.cjs.
exports.showParked=async page=>{
 await page.addInitScript(()=>{const add=()=>document.documentElement.classList.add('dd-show-parked');if(document.documentElement)add();else document.addEventListener('DOMContentLoaded',add);});
 await page.evaluate(()=>document.documentElement.classList.add('dd-show-parked')).catch(()=>{}); // page already loaded when this is called after goto
};
