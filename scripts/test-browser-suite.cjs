// Sequential isolation: each emulator suite resets its own demo database.
const {spawnSync}=require('node:child_process');
const group=process.argv[2];
const files=group==='emulator'?["business-browser","outstanding-browser","historical-import-browser","document-numbering-browser","expense-bank-browser","accounting-events-browser","ledger-cleanup-browser","payment-paths-browser","saved-doc-payment-browser","payment-outbox-stuck-emulator-browser","onoda-bank-transfer-emulator-browser","expense-csv-import-emulator-browser","calendar-save-idempotent-emulator-browser","pending-payment-cancel-emulator-browser","invoice-batch-emulator-browser","recorded-bank-recheck-emulator-browser","duplicate-bank-receipt-emulator-browser","calendar-bank-candidate-emulator-browser","mobile-bank-profile-emulator-browser","routine-bank-emulator-browser","e2e-money-flow-emulator-browser","calendar-sale-delete-emulator-browser","saved-doc-archive-emulator-browser","calendar-import-emulator-browser","ui-walkthrough-cloud-browser","company-profile-emulator-browser","company-profile-pending-emulator-browser"]:group==='local'?["sales-period-browser","onoda-browser","navigation","calendar-sync","cloud-browser","receipt-calendar-browser","business-workflow-browser","estimate-calendar-browser","home-ledger-browser","bank-evidence-browser","supplier-prepayment-browser","integrated-bank-browser","auth-persistence","desktop-design-browser","discount-browser","view-freshness-browser","legacy-visibility-browser","home-register-basis-browser","local-calendar-browser","local-calendar-cloud-browser","calendar-sale-browser","calendar-page-browser","xss-escape-browser","company-profile-browser"]:null;
if(!files)throw Error('Expected local or emulator');
for(const file of files){
 console.log('RUN '+file);
 const r=spawnSync(process.execPath,['tests/'+file+'.cjs'],{stdio:'inherit',env:{...process.env,FIREBASE_SDK_DIR:process.env.FIREBASE_SDK_DIR||'node_modules/firebase'},timeout:file==='ui-walkthrough-cloud-browser'?480000:180000});// the cloud walkthrough clicks every control at three widths
 if(r.error)console.error(r.error);
 if(r.status!==0)process.exit(r.status||1);
}
