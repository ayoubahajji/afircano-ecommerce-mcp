'use strict';
const footagePolicy=require('./footage.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {policy,price,qa,currentEligibility,validDate,ageDays,adId}=require('./core.cjs');
const {validatePage}=require('./landing.cjs');
const ops=JSON.parse(fs.readFileSync(process.env.AFIRCANO_OPERATIONS||path.join(__dirname,'operating-policy.json'),'utf8'));
const dateNow=()=>new Intl.DateTimeFormat('en-CA',{timeZone:process.env.AFIRCANO_TIMEZONE||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const now=()=>new Date().toISOString();
const round=n=>Math.round(n*100)/100;
const ratio=(a,b)=>b>0?round(a/b):null;
const topics=[['réparation vêtement sans couture','fermeture éclair réparation','bouton fixation'],['moustiquaire réparation','protection insectes maison','joint porte poussière'],['ustensile cuisine manuel','couper légumes sans électricité','aiguisage couteau'],['outil entretien maison','réparer sans outils','accessoire quotidien']];
const targets=['TD','BF','ML','CI'],sourceMarkets=['FR','BE','US'];
const norm=s=>String(s).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
function researchQueries(day,slot){const index=Math.floor(Date.parse(day)/86400000),topic=topics[(index+slot-1)%topics.length];const markets=[targets[(index+2*(slot-1))%4],targets[(index+2*(slot-1)+1)%4],sourceMarkets[(index+slot-1)%3]];return markets.flatMap((m,i)=>{const city=ops.cities[m],q=city?topic[i]+' paiement à la livraison '+city:topic[i];return [{market:m,query:q,url:'https://www.facebook.com/ads/library/?'+new URLSearchParams({active_status:'active',ad_type:'all',country:m,is_targeted_country:'false',media_type:'video',q,search_type:'keyword_unordered'}).toString()}];});}
function performance(a){
 const t=ops.test,spend=a.spendUsd,leads=a.leads;
 if(!Number.isFinite(spend)||spend<0||!Number.isInteger(leads)||leads<0)throw Error('Invalid spend or leads');
 const counts=['impressions','linkClicks','lpv','confirmed','shipped','deliveredPaid'];
 for(const k of counts)if(a[k]!==undefined&&(!Number.isInteger(a[k])||a[k]<0))throw Error('Invalid '+k);
 for(const [x,y] of [['linkClicks','impressions'],['confirmed','leads'],['shipped','confirmed'],['deliveredPaid','shipped']]){
  const denominator=y==='leads'?leads:a[y];if(a[x]!==undefined&&denominator!==undefined&&a[x]>denominator)throw Error('Inconsistent same-cohort counts: '+x+' exceeds '+y);
 }
 if(a.deliveredPaid!==undefined&&a.deliveredPaid>leads)throw Error('Delivered exceeds leads');
 const ctr=a.impressions!==undefined&&a.linkClicks!==undefined?ratio(a.linkClicks*100,a.impressions):null,cpc=a.linkClicks!==undefined?ratio(spend,a.linkClicks):null,costLpv=a.lpv!==undefined?ratio(spend,a.lpv):null,cpl=ratio(spend,leads),cpd=a.deliveredPaid===undefined?null:ratio(spend,a.deliveredPaid);
 // Precisely distinguish modeled CPL test vs measured delivered profitability.
 const signals=[];
 if(ctr!==null&&ctr<t.minCtrPct)signals.push('CTR below '+t.minCtrPct+'%');
 if(cpc!==null&&cpc>t.maxCpcUsd)signals.push('CPC above $'+t.maxCpcUsd);
 if(costLpv!==null&&costLpv>t.maxCostLpvUsd)signals.push('Cost/LPV above $'+t.maxCostLpvUsd);
 let recommendation='COLLECT_DATA';
 if(a.fulfillmentOpen===false)recommendation='PAUSE_FULFILLMENT_CLOSED';
 else if(spend>=t.totalCapUsd)recommendation='STOP_AT_TEST_CAP_REVIEW';
 else if(spend>=t.earlyReviewSpendUsd&&spend<=t.earlyReviewEndUsd&&signals.length)recommendation='EARLY_REVIEW_WEAK_TRAFFIC';
 else if(spend>=t.leadReviewSpendUsd&&a.lpv!==undefined&&a.lpv>=t.minLpv){recommendation=cpl!==null&&cpl<=t.promisingCplUsd?'PROMISING_LEAD_TEST_NOT_SALES_WINNER':'REVIEW_WEAK_OR_ZERO_LEADS';}
 else if(spend>=t.leadReviewSpendUsd)recommendation='REVIEW_INSUFFICIENT_LPV';
 const fees=a.actualCosts;
 let contribution=null;
 // Revenue is gross collected, not payout after service. All non-ad actual costs required.
 if(a.grossCollectedUsd!==undefined&&fees&&['productAndFreightUsd','serviceUsd','failedShipmentUsd','otherUsd','refundsUsd'].every(k=>Number.isFinite(fees[k])&&fees[k]>=0)){
  contribution=round(a.grossCollectedUsd-spend-Object.values(fees).reduce((s,v)=>s+v,0));
 }
 return {recommendation:a.historical?'HISTORICAL_REPORT':recommendation,...(a.historical?{historicalDiagnostic:recommendation}:{}),...(a.sourceNote?{sourceNote:a.sourceNote}:{}),signals,spendUsd:spend,leads,ctrPct:ctr,cpcUsd:cpc,costLpvUsd:costLpv,cplUsd:cpl,cpdUsd:cpd,confirmationPct:a.confirmed===undefined?null:ratio(100*a.confirmed,leads),deliveryOfShippedPct:a.deliveredPaid===undefined||a.shipped===undefined?null:ratio(100*a.deliveredPaid,a.shipped),leadToDeliveryPct:a.deliveredPaid===undefined?null:ratio(100*a.deliveredPaid,leads),measuredContributionUsd:contribution,remainingTestBudgetUsd:Math.max(0,round(t.totalCapUsd-spend)),note:'Same-cohort metrics; no automatic ad actions. A cheap lead is not a delivered-paid sale. Contribution remains unknown without complete actual costs.'};
}
class Operations{
 constructor(engine,root){this.engine=engine;this.db=engine.db;this.root=path.resolve(root);this.db.exec(`
 CREATE TABLE IF NOT EXISTS research_runs(id TEXT PRIMARY KEY,day TEXT NOT NULL,slot INTEGER NOT NULL,status TEXT NOT NULL,queries TEXT NOT NULL,started TEXT NOT NULL,ended TEXT,note TEXT,UNIQUE(day,slot));
 CREATE TABLE IF NOT EXISTS ad_observations(ad_id TEXT NOT NULL,market TEXT NOT NULL,observed_on TEXT NOT NULL,launch_date TEXT NOT NULL,active INTEGER NOT NULL,video INTEGER NOT NULL,advertiser TEXT NOT NULL,job TEXT NOT NULL,landing_url TEXT NOT NULL,source_url TEXT NOT NULL,reviewer TEXT NOT NULL,notes TEXT,PRIMARY KEY(ad_id,market,observed_on));
 CREATE TABLE IF NOT EXISTS campaign_snapshots(snapshot_id TEXT PRIMARY KEY,campaign_key TEXT NOT NULL,country TEXT NOT NULL,as_of TEXT NOT NULL,payload TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(campaign_key,country,as_of));
 `);}
 research(a){
  if(a.action==='status')return {runs:this.db.prepare('SELECT id,day,slot,status,ended,note FROM research_runs ORDER BY day DESC,slot DESC LIMIT 14').all(),observations:this.db.prepare('SELECT COUNT(*) AS n FROM ad_observations').get().n,policy:ops.research};
  if(a.action==='begin')return this.engine.transaction(()=>{const day=dateNow();const runs=this.db.prepare('SELECT * FROM research_runs WHERE day=? ORDER BY slot').all(day);const open=runs.find(r=>r.status==='running');if(open)return {runId:open.id,status:'already_running',queries:JSON.parse(open.queries)};if(runs.some(r=>r.status==='blocked'))return {status:'paused_after_block',day,note:'Do not retry or bypass provider limit today.'};if(runs.length>=ops.research.maxRunsPerMalaysiaDay)return {status:'daily_limit',day};const slot=runs.length+1,id=crypto.randomUUID(),queries=researchQueries(day,slot);this.db.prepare('INSERT INTO research_runs(id,day,slot,status,queries,started) VALUES(?,?,?,?,?,?)').run(id,day,slot,'running',JSON.stringify(queries),now());return {runId:id,day,slot,queries,brief:'Use authorized Ad Library access only. Record observed ads, not copied media. Track launch dates/advertisers/pages. Find distinct SKUs doing the same job. Empty or blocked response: stop. Do not fabricate evidence or bypass restrictions.'};});
  if(a.action==='finish')return this.engine.transaction(()=>{const r=this.db.prepare('SELECT * FROM research_runs WHERE id=?').get(a.runId);if(!r||r.status!=='running')throw Error('Research run not open');if(!['complete','empty','blocked'].includes(a.outcome))throw Error('Invalid outcome');if(a.outcome!=='complete'&&(a.observations||[]).length)throw Error('Use complete when observed ads are present.');let saved=0;for(const o of a.observations||[]){const aid=adId(o.adUrl);if(!aid||!validDate(o.launchDate)||ageDays(o.launchDate,r.day)<0||ageDays(o.launchDate,r.day)===Infinity)throw Error('Invalid ad ID or launch date');this.db.prepare('INSERT INTO ad_observations(ad_id,market,observed_on,launch_date,active,video,advertiser,job,landing_url,source_url,reviewer,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ad_id,market,observed_on) DO UPDATE SET active=excluded.active,video=excluded.video,advertiser=excluded.advertiser,job=excluded.job,landing_url=excluded.landing_url,source_url=excluded.source_url,reviewer=excluded.reviewer,notes=excluded.notes').run(aid,o.market,r.day,o.launchDate,+o.active,+o.video,o.advertiser,o.job,o.landingPageUrl,o.adUrl,o.reviewer,o.notes||'');saved++;}
   this.db.prepare('UPDATE research_runs SET status=?,ended=?,note=? WHERE id=?').run(a.outcome,now(),a.note||'',r.id);return {runId:r.id,status:a.outcome,observationsSaved:saved};});
  if(a.action==='signals'){
   const list=this.db.prepare('SELECT ad_id,market,observed_on,launch_date,active,video,advertiser,job,landing_url FROM ad_observations ORDER BY observed_on DESC').all(),map=new Map(),seen=new Set();
   for(const r of list){const unique=r.ad_id+'|'+r.market;if(seen.has(unique))continue;seen.add(unique);const k=norm(r.job);let x=map.get(k);if(!x){x={job:r.job,activeAds:new Set(),advertisers:new Set(),markets:new Set(),maxObservedAgeDays:0,latestObservation:r.observed_on};map.set(k,x);}if(r.active&&r.video){x.activeAds.add(r.ad_id);x.advertisers.add(r.advertiser);x.markets.add(r.market);x.maxObservedAgeDays=Math.max(x.maxObservedAgeDays,ageDays(r.launch_date,r.observed_on));}}
   return {signals:[...map.values()].map(x=>({...x,activeAds:x.activeAds.size,advertisers:x.advertisers.size,markets:[...x.markets]})).sort((a,b)=>b.activeAds-a.activeAds).slice(0,50),note:'Reported observations, not current live status; active ads/longevity are demand clues, not spend, revenue, profitability, or guaranteed sales.'};}
  throw Error('Invalid research action');
 }
 campaign(a){
  if(a.action==='list')return {snapshots:this.db.prepare('SELECT campaign_key,country,as_of,payload FROM campaign_snapshots ORDER BY as_of DESC LIMIT 50').all().map(r=>({campaignKey:r.campaign_key,country:r.country,asOf:r.as_of,metrics:performance(JSON.parse(r.payload))}))};
  if(!a.metrics)throw Error('Metrics required');const measured=performance(a.metrics);if(a.action==='evaluate')return measured;
  if(!a.campaignKey||!a.country||!validDate(a.asOf)||ageDays(a.asOf,dateNow())<0)throw Error('Campaign key, country, valid nonfuture date required');
  // Store immutable daily snapshots; exact duplicates are idempotent, differing snapshots require distinct cohort keys.
  return this.engine.transaction(()=>{const existing=this.db.prepare('SELECT payload,snapshot_id FROM campaign_snapshots WHERE campaign_key=? AND country=? AND as_of=?').get(a.campaignKey,a.country,a.asOf);const encoded=JSON.stringify(a.metrics);if(existing){if(existing.payload!==encoded)throw Error('A different snapshot already exists; use a distinct cohort key, do not overwrite history.');return {snapshotId:existing.snapshot_id,...measured,duplicate:true};}const id=crypto.randomUUID();this.db.prepare('INSERT INTO campaign_snapshots(snapshot_id,campaign_key,country,as_of,payload,created) VALUES(?,?,?,?,?,?)').run(id,a.campaignKey,a.country,a.asOf,encoded,now());return {snapshotId:id,...measured};});
 }
 task(taskId,worker,kind){const t=this.db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId);if(!t||t.status!=='claimed'||t.worker!==worker||t.kind!==kind)throw Error('Claim the matching creative task first.');const r=this.engine.row(t.candidate_id),c=JSON.parse(r.payload),q=qa(c);if(!currentEligibility(r,q)||t.candidate_revision!==r.revision)throw Error('Automatic eligibility or evidence no longer current.');return {r,c,q,t};}
 folder(r){const d=path.join(this.root,r.id,'revision-'+r.revision);fs.mkdirSync(d,{recursive:true,mode:0o700});return d;}
 landing(a){
  const {r,c,q}=this.task(a.taskId,a.worker,'landing_page'),m=q.pricing.markets[a.country];if(!m)throw Error('Unsupported country');
  if(!a.images||new Set(Object.values(a.images)).size!==4)throw Error('Four unique hosted visual URLs required.');
  if(a.offerLabel.trim().length===0||!new RegExp('(?:^|[^0-9])'+c.piecesPerOffer+'(?:[^0-9]|$)').test(a.offerLabel))throw Error('Offer label must include approved quantity.');
  const helper=path.join(__dirname,'build_page.py');if(!fs.existsSync(helper))throw Error('Existing AFIRCANO landing-page helper not found.');
  const folder=this.folder(r),dest=path.join(folder,a.country);fs.mkdirSync(dest,{recursive:true});
  const config={product_id:a.productId,slug:a.slug,name:a.name,offer_label:a.offerLabel,price_fcfa:m.price,currency_label:['XAF','XOF'].includes(m.currency)?'FCFA':m.currency,brand:process.env.AFIRCANO_BRAND||'AFIRCANO',images:a.images,faq:a.faq,hook:a.hook,accent_color:a.accentColor??'#087A88'};
  // Unique build revision keeps prior drafts intact.
  const build=path.join(dest,'landing-'+crypto.randomUUID().slice(0,8));fs.mkdirSync(build,{recursive:true});
  const cfg=path.join(build,'config.json'),output=path.join(build,'youcan-import.json');fs.writeFileSync(cfg,JSON.stringify(config,null,2));
  const result=spawnSync(process.env.PYTHON||'python3',[helper,cfg,output],{encoding:'utf8',timeout:30000});if(result.status!==0)throw Error('Template generation failed: '+String(result.stderr||result.error||'unknown').slice(0,500));
  const page=JSON.parse(fs.readFileSync(output,'utf8')),checkout=page.sections.find(s=>s.name==='express-checkout-form');if(checkout?.blocks?.parameters?.['product-id']!==a.productId||page.settings['page-product-ids'][0]!==a.productId)throw Error('Wrong checkout binding');
  const manifest={candidateId:r.id,revision:r.revision,country:a.country,currency:m.currency,price:m.price,quantity:c.piecesPerOffer,slug:a.slug,pageImport:output,config:cfg,city:ops.cities[a.country],status:'local_draft_not_published',qaRequired:['Inspect same exact product on every visual','Verify four images load at mobile width','Verify actual backend price and one offer, no variants','Verify real checkout product binding and city restriction','Verify mobile 3-field checkout and CTA, without placing real order','Verify no contradictory country-specific slug or price'],note:'Generated using existing saved AFIRCANO YouCan builder. City restriction and single-offer product state require live YouCan verification; no store change made.'};
  const localQA=validatePage(page,config);
  fs.writeFileSync(path.join(build,'local-qa.json'),JSON.stringify(localQA,null,2));
  fs.writeFileSync(path.join(build,'manifest.json'),JSON.stringify(manifest,null,2));return {...manifest,localQA:{status:localQA.status,passed:localQA.passed,total:localQA.total,report:path.join(build,'local-qa.json')}};
 }
 video(a){
  const {r,c}=this.task(a.taskId,a.worker,'video');
  if(a.angles.length+(a.originals?.length||0)!==2)throw Error('Exactly two final versions required');
  const reviewed=this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reviewed_videos'").get()&&this.db.prepare('SELECT plan FROM reviewed_videos WHERE candidate_id=? AND revision=?').get(r.id,r.revision);
  if(reviewed)c.reviewedAds=JSON.parse(reviewed.plan).pool;
  footagePolicy.validate(c,a.angles);
  const [x,y]=a.angles;
  const forbidden=/\b(?:FCFA|XAF|XOF|GNF|USD|CFA|francs?\s*(?:cfa)?|prix\s*[:=]|\d[\d\s.,]*\s*(?:€|\$|euros?|dollars?))\b|[€$]\s*\d/i;
  const uniqueWords=s=>new Set(norm(s).split(/\W+/).filter(Boolean));
  if(y){const X=uniqueWords(x.script),Y=uniqueWords(y.script),intersection=[...X].filter(w=>Y.has(w)).length,union=new Set([...X,...Y]).size;
  if(norm(x.hook)===norm(y.hook)||norm(x.angle)===norm(y.angle)||intersection/Math.max(1,union)>.75)throw Error('Angles or scripts are too similar.');}
  const hash=f=>{const h=crypto.createHash('sha256'),fd=fs.openSync(f,'r'),buf=Buffer.allocUnsafe(1024*1024);try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}};
  const file=(f)=>{if(!path.isAbsolute(f)||!fs.statSync(f).isFile())throw Error('Local file missing: '+f);return f;};
  for(const t of a.angles){if(forbidden.test([t.script,t.hook,t.cta].join(' ')))throw Error('Country or currency-dependent pricing found in script/hook/CTA');for(const f of [...t.footage,t.voiceover,...(t.musicFile?[t.musicFile]:[])])file(f);if(t.voiceSource!=='google_ai_voice')throw Error('Use supplied French Google AI Voice recording.');if(!t.rightsNote.trim())throw Error('Source rights note required.');}
  if(y&&hash(x.footage[0])===hash(y.footage[0])&&(x.footageRanges?.[0]?.in||0)===(y.footageRanges?.[0]?.in||0))throw Error('Two angles must have different opening footage.');
  const folder=this.folder(r),dest=path.join(folder,'video-'+crypto.randomUUID().slice(0,8));fs.mkdirSync(dest,{recursive:true});
  const jobs=a.angles.map((t,i)=>({angle:t.angle,hook:t.hook,script:t.script,voiceSource:t.voiceSource,rightsNote:t.rightsNote,source:t.source,flowInsert:t.flowInsert,tool:'cutline_fast.draft_ad',args:{name:c.name+' — Angle '+(i+1),ratio:'9:16',...footagePolicy.compose(t),voiceover:t.voiceover,removeSilence:false,shotLength:2.5,reuseFootage:false,captions:'auto',language:'fr',motionOnly:true,framing:'cover',cta:{text:t.cta,seconds:3},...(t.musicFile?{musicFile:t.musicFile,musicVolume:7}:{})}}));
  const manifest={candidateId:r.id,revision:r.revision,status:'plan_only',originals:a.originals||[],jobs,qaRequired:['Verify first 3–5 seconds are fresh moving hooks; French refreshed versions retain original body','Verify no prices/currencies in actual voice, captions or baked-in footage','Verify 1080x1920 full frame without hiding product/demonstrations','Verify newly edited angles use authorized narration; French hook refresh preserves only authorized original French audio','Verify actual footage matches script and ad claims; manually review crops','Verify caption readability, music below voice, safe CTA and complete exports'],note:'This writes job plans, not videos. Use existing Cutline Fast MCP; inspect each draft and export at height 1920. Script text checks do not verify audio content.'};
  const manifestPath=path.join(dest,'video-plan.json');fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2));return {manifestPath,...manifest};
 }
}
module.exports={Operations,performance,ops,researchQueries};
