'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const policy=JSON.parse(fs.readFileSync(process.env.AFIRCANO_POLICY||path.join(__dirname,'policy.json'),'utf8'));
const now=()=>new Date().toISOString();
const dateNow=()=>new Intl.DateTimeFormat('en-CA',{timeZone:process.env.AFIRCANO_TIMEZONE||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const norm=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const id=()=>crypto.randomUUID();
const cents=n=>Math.round(n*100);
function validDate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function ageDays(s,asOf){return validDate(s)&&validDate(asOf)?(Date.parse(asOf)-Date.parse(s))/86400000:Infinity;}
function url(s){try{const u=new URL(s);return u.protocol==='https:'?u:null;}catch{return null;}}
function adId(s){const u=url(s);return u&&/(^|\.)facebook\.com$/.test(u.hostname)&&u.pathname.startsWith('/ads/library')&&/^\d+$/.test(u.searchParams.get('id')||'')?u.searchParams.get('id'):null;}
function supplierId(s){const u=url(s);if(!u||!/(^|\.)alibaba\.(com|fr|co\.uk|co\.th|de|es|it)$/.test(u.hostname))return null;return u.pathname.match(/_(\d+)\.html$/)?.[1]||null;}
function nonempty(s){return typeof s==='string'&&s.trim().length>0;}
function validNumber(n,min=0,max=Infinity){return typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;}
function validInt(n,min=1,max=1000000){return validNumber(n,min,max)&&Number.isInteger(n);}
function requireNumber(n,label,min=0,max=Infinity){if(!validNumber(n,min,max))throw Error('Invalid '+label);return n;}
function requireInt(n,label,min=1,max=1000000){if(!validInt(n,min,max))throw Error('Invalid '+label);return n;}
function price(input){
 const n=requireInt(input.piecesPerOffer??1,'pieces per offer',1,10000);
 const grams=requireNumber(input.packedGramsPerPiece,'packed grams per piece',.01,100000);
 const usd=requireNumber(input.unitCostUsd,'unit cost',.01,100000);
 const costCents=cents(usd);
 if(Math.abs(costCents/100-usd)>1e-8)throw Error('Unit cost must use at most two decimals; use a conservative rounded-up quote.');
 const q=requireInt(input.testPieces??policy.testPieces,'test pieces',1,1000000);
 const cpd=requireNumber(input.cpdUsd??policy.cpdUsd,'CPD',0,100000);
 const target=requireNumber(input.targetContributionUsd??policy.targetContributionUsd,'target contribution',0,100000);
 const list=input.countries??Object.keys(policy.countries);
 if(!Array.isArray(list)||!list.length||new Set(list).size!==list.length)throw Error('Choose unique countries.');
 const markets={};
 for(const key of list){const c=policy.countries[key];if(!c)throw Error('Unsupported market: '+key);
  const product=costCents*n*c.fx/100,freight=grams*n*c.freightPerKg/1000,ad=cpd*c.fx,profit=target*c.fx;
  const total=product+freight+c.service+ad,priceRaw=total+profit;
  const sale=Math.ceil((priceRaw-1e-7)/policy.rounding)*policy.rounding;
  const chosen=input.chosenPrices?.[key]??sale;requireNumber(chosen,'chosen price',0,1e9);
  const round=v=>Math.round(v*100)/100;
  markets[key]={currency:c.currency,fx:c.fx,product:round(product),freight:round(freight),service:c.service,advertising:round(ad),costPerDelivered:round(total),targetPrice:round(priceRaw),suggestedPrice:sale,chosenPrice:chosen,contribution:round(chosen-total),contributionUsd:Math.round((chosen-total)/c.fx*100)/100,withinPriceBand:chosen>=c.minPrice&&chosen<=c.maxPrice,meetsTarget:chosen+1e-7>=priceRaw,upfrontStockAndFreight:round(q*(costCents*c.fx/100+grams*c.freightPerKg/1000)),maxFullOrders:Math.floor(q/n),leftoverPieces:q%n};
 }
 return {policy:policy.version,piecesPerOffer:n,packedGramsPerOffer:grams*n,bundleCostUsd:costCents*n/100,testPieces:q,cpdUsd:cpd,targetContributionUsd:target,markets,qualification:'Contribution after listed costs only; CPD is a planning assumption, not observed performance.'};
}
function attested(evidence,asOf){return !!(evidence?.attestedBy&&validDate(evidence.checkedOn)&&ageDays(evidence.checkedOn,asOf)>=0&&ageDays(evidence.checkedOn,asOf)<=30&&nonempty(evidence.note));}
function qa(c,asOf=dateNow()){
 if(!validDate(asOf))throw Error('Invalid asOf date.');
 const gates=[];
 const gate=(name,fail=[],hold=[],note='')=>gates.push({name,status:fail.length?'FAIL':hold.length?'HOLD':'PASS',reasons:fail.length?fail.concat(hold):hold,...(note?{note}:{})});
 const yes=(v,reason,fail,hold)=>{if(v===false)fail.push(reason);else if(v!==true)hold.push('Unverified: '+reason);};
 let f=[],h=[];
 yes(c.universalDailyPain,'Universal daily pain',f,h);yes(c.urgentPain,'Urgent or recurring meaningful pain',f,h);
 if(!nonempty(c.jobToBeDone))h.push('Describe the job to be done');
 if(!attested(c.demandEvidence,asOf))h.push('Independent demand evidence missing/stale');
 const normalized=norm(c.name+' '+(c.sku||''));
 if([...policy.excludedNames,...policy.excludedJobsOrProducts].some(x=>normalized.includes(norm(x))))f.push('Excluded or burned product');
 gate('market_pain',f,h);
 f=[];h=[];
 for(const k of ['battery','solar','liquid','cream','powder','supplement']){if(c.restrictions?.[k]===true)f.push('Prohibited: '+k);else if(c.restrictions?.[k]!==false)h.push('Unknown: '+k);}
 if(!attested(c.supplierEvidence,asOf))h.push('Supplier product composition not attested');
 gate('customs_restrictions',f,h);
 f=[];h=[];yes(c.completeInBox,'Complete in box',f,h);if(!nonempty(c.boxContents))h.push('Box contents missing');if(!attested(c.supplierEvidence,asOf))h.push('Exact box contents not attested');gate('complete_offer',f,h);
 f=[];h=[];yes(c.instantDaylightDemo,'Immediate daylight demonstration',f,h);if(!nonempty(c.hook))h.push('3-second hook missing');if(!attested(c.demoEvidence,asOf))h.push('Demo evidence missing/stale');gate('visual_demo',f,h);
 f=[];h=[];let pricing;
 if(!supplierId(c.supplierUrl))h.push('Exact Alibaba product URL missing');
 if(!attested(c.supplierEvidence,asOf))h.push('Supplier evidence missing/stale');
 yes(c.exactSupplierSku,'Exact supplier SKU matches the offer',f,h);
 yes(c.grossWeightConfirmed,'Packed gross weight confirmed',f,h);
 if(!validInt(c.moq))h.push('Supplier MOQ missing');
 if(c.packedGramsPerPiece&&c.piecesPerOffer&&c.unitCostUsd){
  try{pricing=price({unitCostUsd:c.unitCostUsd,packedGramsPerPiece:c.packedGramsPerPiece,piecesPerOffer:c.piecesPerOffer,testPieces:c.testPieces??policy.testPieces});
   if(pricing.packedGramsPerOffer>=policy.maxPackedGramsPerOfferExclusive)f.push('Packed offer exceeds configured maximum');
   if(pricing.bundleCostUsd<policy.minBundleCostUsd||pricing.bundleCostUsd>policy.maxBundleCostUsd)f.push('Bundle sourcing cost outside configured range');
   for(const [k,m]of Object.entries(pricing.markets)){if(!m.withinPriceBand||!m.meetsTarget)f.push(k+': required selling price outside band');}
   if(pricing.maxFullOrders<1)f.push('Test stock cannot form one complete bundle');
   if(validInt(c.moq)&&c.moq>pricing.testPieces)h.push('MOQ exceeds planned test pieces; obtain supplier exception or approved test quantity');
   if(pricing.testPieces>policy.testPieces&&!attested(c.testQuantityApproval,asOf))h.push('Larger test buy requires explicit approval evidence');
  }catch(e){h.push(e.message);}
 }else h.push('Packed weight, unit price and offer quantity required');
 gate('pricing_supply',f,h,pricing&&pricing.packedGramsPerOffer>policy.preferredPackedGramsPerOffer?'Above preferred packed weight, within hard limit if other criteria pass.':'');
 f=[];h=[];yes(c.singleUniversalSku,'One universal SKU',f,h);if(!nonempty(c.sku))h.push('Exact SKU identity missing');gate('single_sku',f,h);
 f=[];h=[];
 const ads=(c.ads||[]).filter(a=>adId(a.url)&&url(a.landingPageUrl)&&validDate(a.launchDate)&&ageDays(a.launchDate,asOf)>=0&&ageDays(a.launchDate,asOf)<policy.freshAdDaysExclusive&&a.active===true&&a.video===true&&a.exactProduct===true&&attested(a.evidence,asOf));
 if(!ads.length)h.push('No attested active exact-product video ad launched <30 days ago (same-job ads do not count)');
 yes(c.notCommonLocally,'Not commonly available in target local markets',f,h);
 if(!attested(c.localMarketEvidence,asOf))h.push('Local competition evidence missing/stale');
 if(!Object.keys(policy.countries).every(k=>(c.localMarketsChecked||[]).includes(k)))h.push('Local competition check incomplete across configured destination markets');
 gate('freshness_local',f,h);
 f=[];h=[];
 if(!nonempty(c.upsellIdea))h.push('Upsell idea missing');
 if(!validNumber(c.upsellPriceDelta,1,1e8)||!validInt(c.upsellExtraPieces))h.push('Upsell price delta and additional pieces missing');
 else if(pricing){
  for(const [k,m]of Object.entries(pricing.markets)){const rate=policy.countries[k],extra=c.upsellExtraPieces*(c.unitCostUsd*rate.fx+c.packedGramsPerPiece*rate.freightPerKg/1000);if(c.upsellPriceDelta<=extra)f.push(k+': upsell fails incremental contribution');}
 }
 yes(c.sameCourierFee,'Upsell uses same courier fee',f,h);gate('upsell',f,h);
 const passes=gates.filter(g=>g.status==='PASS').length;
 return {policy:policy.version,asOf,score:passes,total:8,status:gates.some(g=>g.status==='FAIL')?'REJECTED':passes===8?'ELIGIBLE':'HOLD',gates,pricing:pricing?{packedGramsPerOffer:pricing.packedGramsPerOffer,bundleCostUsd:pricing.bundleCostUsd,markets:Object.fromEntries(Object.entries(pricing.markets).map(([k,v])=>[k,{price:v.suggestedPrice,currency:v.currency,contributionUsd:v.contributionUsd}]))}:null,verification:'Deterministic check of submitted evidence and attestations. URLs and claims are not independently verified by this engine.'};
}
const phases=['landing_page','video'];
class Engine {
 constructor(file){fs.mkdirSync(path.dirname(file),{recursive:true});this.db=new DatabaseSync(file);this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS candidates(id TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, decision TEXT NOT NULL DEFAULT 'pending', approved_policy TEXT, approved_revision INTEGER, approved_by TEXT, approval_note TEXT);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,candidate_id TEXT NOT NULL REFERENCES candidates(id),candidate_revision INTEGER NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'ready',worker TEXT,claimed_at TEXT,completed_at TEXT,result TEXT,UNIQUE(candidate_id,candidate_revision,kind));
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, candidate_id TEXT, details TEXT);
 CREATE INDEX IF NOT EXISTS task_status ON tasks(status,kind);
 CREATE TABLE IF NOT EXISTS history(row_key TEXT PRIMARY KEY,name TEXT NOT NULL,normalized_name TEXT NOT NULL,ad_id TEXT,source TEXT NOT NULL,payload TEXT NOT NULL,imported TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS history_ad ON history(ad_id);
 CREATE INDEX IF NOT EXISTS history_name ON history(normalized_name);
 `);}
 transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const x=fn();this.db.exec('COMMIT');return x;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 event(actor,action,candidate,details={}){this.db.prepare('INSERT INTO events(at,actor,action,candidate_id,details) VALUES(?,?,?,?,?)').run(now(),actor,action,candidate,JSON.stringify(details));}
 row(id){const r=this.db.prepare('SELECT * FROM candidates WHERE id=?').get(id);if(!r)throw Error('Candidate not found');return r;}
 importHistory(records){return this.transaction(()=>{let imported=0;for(const r of records){if(!nonempty(r.name)||!nonempty(r.source))throw Error('Invalid historical row');const ad=adId(r.adUrl),key=crypto.createHash('sha256').update(JSON.stringify([norm(r.name),ad,r.source])).digest('hex');const res=this.db.prepare('INSERT OR IGNORE INTO history(row_key,name,normalized_name,ad_id,source,payload,imported) VALUES(?,?,?,?,?,?,?)').run(key,r.name,norm(r.name),ad,r.source,JSON.stringify(r.raw),now());imported+=Number(res.changes);}return {imported,total:this.db.prepare('SELECT COUNT(*) AS count FROM history').get().count};});}
 historyMatch(c){const byName=this.db.prepare('SELECT name,source,ad_id FROM history WHERE normalized_name=? LIMIT 1').get(norm(c.name));if(byName)return byName;for(const a of c.ads||[]){const ad=adId(a.url);if(ad){const match=this.db.prepare('SELECT name,source,ad_id FROM history WHERE ad_id=? LIMIT 1').get(ad);if(match)return match;}}return null;}
 identity(c){const supplier=supplierId(c.supplierUrl);return supplier?'supplier:'+supplier:'name:'+norm(c.name);}
 submit(entries,actor){return this.transaction(()=>entries.map(e=>{
  const c=e.candidate,identity=this.identity(c),existing=e.id?this.row(e.id):this.db.prepare('SELECT * FROM candidates WHERE identity=?').get(identity)||this.db.prepare('SELECT * FROM candidates').all().find(r=>norm(r.name)===norm(c.name));
  if(existing&&!e.id)return {id:existing.id,revision:existing.revision,status:'duplicate',name:existing.name};
  if(!existing){const historical=this.historyMatch(c);if(historical)return {name:c.name,status:'historical_match',historical};}
  const incomingAds=new Set((c.ads||[]).map(a=>adId(a.url)).filter(Boolean));
  if(incomingAds.size){const clash=this.db.prepare('SELECT id,name,payload FROM candidates').all().find(r=>r.id!==existing?.id&&(JSON.parse(r.payload).ads||[]).some(a=>incomingAds.has(adId(a.url))));if(clash)return {id:clash.id,name:clash.name,status:'duplicate_ad'};}
  if(existing&&e.expectedRevision!==existing.revision)throw Error('Stale candidate revision: '+existing.id);
  const t=now(),result=qa(c),cid=existing?.id||id(),revision=existing?existing.revision+1:0;
  if(existing){this.db.prepare('UPDATE candidates SET identity=?,revision=?,name=?,payload=?,updated=?,decision=?,approved_policy=NULL,approved_revision=NULL,approved_by=NULL,approval_note=NULL WHERE id=?').run(identity,revision,c.name,JSON.stringify(c),t,'pending',cid);
   this.db.prepare("UPDATE tasks SET status='superseded' WHERE candidate_id=? AND status IN ('ready','claimed')").run(cid);
  }else this.db.prepare('INSERT INTO candidates(id,identity,revision,name,payload,created,updated) VALUES(?,?,?,?,?,?,?)').run(cid,identity,revision,c.name,JSON.stringify(c),t,t);
  this.event(actor,existing?'update':'submit',cid,{revision,qa:result.status});
  return {id:cid,revision,name:c.name,qa:result.status,score:result.score,pricing:result.pricing,issues:result.gates.filter(g=>g.status!=='PASS').map(g=>({gate:g.name,status:g.status,reasons:g.reasons}))};
 }));}
 view(id,full=false){const r=this.row(id),c=JSON.parse(r.payload),q=qa(c);return {id:r.id,revision:r.revision,name:r.name,decision:r.decision,approvedBy:r.approved_by,qa:q,...(full?{candidate:c,tasks:this.db.prepare('SELECT * FROM tasks WHERE candidate_id=? ORDER BY kind').all(id)}:{})};}
 review(id,expectedRevision,actor,decision,note){if(!['approve','reject'].includes(decision)||!nonempty(actor)||!nonempty(note))throw Error('Approval/rejection requires actor and note');return this.transaction(()=>{const r=this.row(id);if(r.revision!==expectedRevision)throw Error('Stale candidate revision');const q=qa(JSON.parse(r.payload));if(decision==='approve'&&q.status!=='ELIGIBLE')throw Error('QA gate blocked approval: '+q.status+' '+q.score+'/8');if(decision==='approve'&&r.decision==='approved'&&r.approved_policy===policy.version&&r.approved_revision===r.revision)return this.view(id);if(decision==='approve'&&r.decision==='rejected')throw Error('Rejected candidate requires a revised submission before approval');if(decision==='approve'){
  this.db.prepare("UPDATE candidates SET decision='approved',approved_policy=?,approved_revision=?,approved_by=?,approval_note=? WHERE id=?").run(policy.version,r.revision,actor,note,id);
  for(const kind of phases)this.db.prepare("INSERT OR IGNORE INTO tasks(id,candidate_id,candidate_revision,kind,status) VALUES(?,?,?,?,?)").run(crypto.randomUUID(),id,r.revision,kind,'ready');
 }else{
  this.db.prepare("UPDATE candidates SET decision='rejected',approved_policy=NULL,approved_revision=NULL,approved_by=NULL,approval_note=? WHERE id=?").run(note,id);
  this.db.prepare("UPDATE tasks SET status='superseded' WHERE candidate_id=? AND status IN ('ready','claimed')").run(id);
 }
 this.event(actor,decision,id,{note,revision:r.revision});return this.view(id);});}
 queue(kind,action,worker,taskId,result){return this.transaction(()=>{
  if(action==='list')return {tasks:this.db.prepare('SELECT id,candidate_id,candidate_revision,kind,status,worker FROM tasks WHERE (? IS NULL OR kind=?) ORDER BY rowid DESC LIMIT 100').all(kind??null,kind??null)};
  if(action==='claim'){const ts=this.db.prepare("SELECT * FROM tasks WHERE status='ready' AND (? IS NULL OR kind=?) ORDER BY rowid").all(kind??null,kind??null);
   for(const t of ts){const r=this.row(t.candidate_id),q=qa(JSON.parse(r.payload));if(r.decision!=='approved'||r.approved_policy!==policy.version||r.approved_revision!==r.revision||t.candidate_revision!==r.revision||q.status!=='ELIGIBLE'){this.db.prepare("UPDATE tasks SET status='superseded' WHERE id=?").run(t.id);continue;}
    this.db.prepare("UPDATE tasks SET status='claimed',worker=?,claimed_at=? WHERE id=?").run(worker,now(),t.id);this.event(worker,'claim',r.id,{task:t.id,kind:t.kind});
    return {taskId:t.id,kind:t.kind,candidateId:r.id,revision:r.revision,brief:JSON.parse(r.payload),pricing:q.pricing,note:'Creative draft only. No publication, purchasing or paid generation authorized.'};
   }return {task:null};}
  const t=this.db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);if(!t||t.status!=='claimed'||t.worker!==worker)throw Error('Task not claimed by this worker');
  const r=this.row(t.candidate_id);if(r.revision!==t.candidate_revision||r.decision!=='approved'||r.approved_policy!==policy.version||qa(JSON.parse(r.payload)).status!=='ELIGIBLE')throw Error('Candidate no longer eligible');
  if(action==='complete'){if(!nonempty(result))throw Error('Provide a draft artifact path or result note');this.db.prepare("UPDATE tasks SET status='done',completed_at=?,result=? WHERE id=?").run(now(),result,t.id);}
  else if(action==='release'){this.db.prepare("UPDATE tasks SET status='ready',worker=NULL,claimed_at=NULL WHERE id=?").run(t.id);}
  else throw Error('Unknown task action');
  this.event(worker,action,t.candidate_id,{task:t.id,result});return {taskId:t.id,status:action==='complete'?'done':'ready'};
 });}
 stats(limit=25){const rows=this.db.prepare('SELECT id,revision,name,decision,payload FROM candidates ORDER BY updated DESC LIMIT ?').all(limit),counts=this.db.prepare('SELECT decision,COUNT(*) AS count FROM candidates GROUP BY decision').all(),tasks=this.db.prepare('SELECT kind,status,COUNT(*) AS count FROM tasks GROUP BY kind,status').all();return {policy:policy.version,historicalRows:this.db.prepare('SELECT COUNT(*) AS count FROM history').get().count,candidates:counts,tasks,recent:rows.map(r=>{const q=qa(JSON.parse(r.payload));return {id:r.id,revision:r.revision,name:r.name,decision:r.decision,qa:q.status,score:q.score};})};}
}
module.exports={Engine,price,qa,policy,validDate,ageDays,supplierId,adId};
