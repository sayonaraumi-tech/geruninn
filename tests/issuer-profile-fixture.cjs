// Staff PDF tests need the same issuer setup that a real administrator saves once.
const SEAL='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
async function configureIssuer(admin,staff){
 await admin.evaluate(async sealImage=>{
  const profile={postalCode:'000-0000',address:'東京都テスト区1-2-3',phone:'00-0000-0000',email:'test@example.com',sealImage,bankName:'テスト銀行',bankBranch:'本店営業部',bankAccountType:'普通',bankAccountNumber:'0000000',bankAccountHolder:'テスト株式会社'};
  if(!accountingSaveCompanyProfile(profile))throw Error('Administrator could not queue test issuer settings');
  await TsukinowaBusinessUI.getSync().flush();
 },SEAL);
 await staff.waitForFunction(seal=>{const p=TsukinowaBusinessUI.companyProfileState();return p.loaded&&p.profile?.sealImage===seal&&p.profile?.bankName==='テスト銀行';},SEAL);
}
module.exports={configureIssuer};
