// PII guard: fails if the 印影, the company phone / postal code / address, or replaced real client names
// reappear in any tracked file. Only salted hashes are stored here (short names remain guessable by brute force;
// this prevents accidental re-commit, it is not a secrecy mechanism). The real values live in settings/companyProfile.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const ROOT=path.join(__dirname,'..'),SALT='geruninn-pii-guard-v1:';
const TOKENS=[[13, 148123253, "ed9ee9e4f5fa68476f938958"], [11, 931452819, "98a3163a866e6cbf3b229121"], [8, 4003782134, "e561b54113a81670e050a169"], [7, 3290043363, "aeefb748b9bd3665d57c05ea"], [3, 3406312779, "17fe0415506a4c3ec510e898"], [12, 1200499526, "74f3ee949102f1bc0cec3b09"], [9, 3823310360, "4be135058f86864860f613fa"], [2, 359939744, "30ecff00bef0ead66f16a020"], [2, 2340268952, "3c9018e0b3ec4c65396a86ea"], [4, 3163482667, "8c0e1908a7ab422eb1bedea4"], [2, 455722377, "b68caaab18bf3ef8aa17d096"], [4, 2343892077, "b56a93a3cda150048590ad93"], [4, 710050242, "7faaf4917f38b76349e2b1c4"], [2, 427902031, "c003c7cb53efee99c787708e"], [2, 2597218417, "1d574344f0de4e9179b83640"], [2, 990185946, "792faba07dcf1a72260e2afb"], [4, 4185933511, "7e495e17783204373be4415c"], [5, 642528622, "00819ee68a54cf1537847224"], [3, 3068693099, "3b382455ff25bb51288f26f8"], [5, 1193941040, "848fb3e48baa1bc485d139a8"], [7, 2749302702, "9b5435b4c647a2f74fb1b451"], [14, 1020231856, "fa085b9f61fcc51c9b12d418"], [24, 1890083213, "cd00bf30dd1787d5d4217682"], [5, 2548057669, "a79afffd6ed0512f48c0bf7f"], [4, 3042877032, "d539f4e1f9f941bed1112cde"]];
const SEAL_PNG_SHA256='dd88ad6e37fb721ba62bf0e19f2e4b004dad6dff48cd1907683a2ff1eb5ef5c2',SEAL_ANCHOR=[...'A7AdEBpdDb6qr8Dw'].reverse().join(''),KNOWN_PII_IMAGES=["da7ddc67cf914b025252ff997305fc3687b5b0f601a5a7df667427eee118d1e4"];
const norm=s=>s.normalize('NFKC').toLowerCase();
const fnv=(s,i,n)=>{let h=0x811c9dc5;for(let k=i;k<i+n;k++){h^=s.charCodeAt(k);h=Math.imul(h,0x01000193)>>>0;}return h;};
const sha=s=>crypto.createHash('sha256').update(SALT+s).digest('hex').slice(0,24);
const sha256=b=>crypto.createHash('sha256').update(b).digest('hex');
const files=execFileSync('git',['ls-files','-z'],{cwd:ROOT}).toString().split('\0').filter(Boolean).filter(f=>fs.existsSync(path.join(ROOT,f)));
const binary=f=>/\.(png|jpe?g|gif|webp|ico|pdf)$/i.test(f);
function hits(text,tokens=TOKENS){const t=norm(text),found=new Set();const byLen=new Map();for(const [n,f,h] of tokens){if(!byLen.has(n))byLen.set(n,new Map());byLen.get(n).set(f,h);}
 for(const [n,m] of byLen)for(let i=0;i+n<=t.length;i++){const h=m.get(fnv(t,i,n));if(h&&sha(t.slice(i,i+n))===h)found.add(h);}return [...found];}
test('pii guard self-check: the hash scan detects a planted token',()=>{
 const probe=norm('ＰＲＯＢＥ-東京'),planted=[[probe.length,fnv(probe,0,probe.length),sha(probe)]];
 assert.equal(hits('x probe-東京 y',planted).length,1,'NFKC/case-normalised token is found');assert.equal(hits('probe-京東',planted).length,0);
 assert.equal(hits('plain text only').length,0);
});
test('no company phone / postal / address or replaced real client names in tracked text files',()=>{
 const bad=[];for(const f of files){if(binary(f)||f==='tests/pii-guard.cjs'||f.startsWith('js/vendor/'))continue;const h=hits(fs.readFileSync(path.join(ROOT,f),'utf8'));if(h.length)bad.push(f+' -> '+h.join(','));}
 assert.deepEqual(bad,[],'PII reintroduced (see token hashes in tests/pii-guard.cjs)');
});
test('the 印影 image is not embedded in any tracked file and known PII screenshots stay removed',()=>{
 const bad=[];for(const f of files){const buf=fs.readFileSync(path.join(ROOT,f));
  if(binary(f)){const h=sha256(buf);if(h===SEAL_PNG_SHA256||KNOWN_PII_IMAGES.includes(h))bad.push(f);continue;}
  if(f==='tests/pii-guard.cjs')continue;const s=buf.toString('utf8');if(s.includes(SEAL_ANCHOR))bad.push(f+' (seal base64)');
  for(const m of s.matchAll(/data:image\/[a-z+]+;base64,([A-Za-z0-9+\/=]{100,})/g))if(sha256(Buffer.from(m[1],'base64'))===SEAL_PNG_SHA256)bad.push(f+' (seal data URI)');}
 assert.deepEqual(bad,[]);
});
test('invoice template carries no static issuer contact or seal: they come from settings/companyProfile',()=>{
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
 for(const id of ['dCoPostal','dCoAddress','dCoPhone'])assert.match(html,new RegExp('<div class="contact-line" id="'+id+'"></div>'));
 assert.match(html,/<img class="seal-classic" id="sealMid" alt="seal" style="visibility:hidden">/);
 assert.match(html,/<img class="seal-bottom" id="sealBottom" alt="seal" style="visibility:hidden">/);
 assert.doesNotMatch(html,/id="seal(Mid|Bottom)"[^>]*src=/);
 // bank details and contact email also come from the profile: the template has no static rows and an empty MAIL placeholder
 assert.match(html,/<div class="contact-line" id="dCoEmail"><\/div>/);
 assert.equal((html.match(/leftCard: \{\n\s+label: 'お振込先 \/ REMIT TO'[^\n]*\n\s+\}/g)||[]).length,2,'invoice and onoda configs define only the card label');
 assert.doesNotMatch(html,/\['(銀行|支店|口座番号|口座名義)',\s*'[^']+'\]/);
 for(const f of fs.readdirSync(path.join(ROOT,'js')).filter(x=>x.endsWith('.js')))assert.doesNotMatch(fs.readFileSync(path.join(ROOT,'js',f),'utf8'),/leftCard\.rows/,f+': bank rows come from companyBankRows()');
});
