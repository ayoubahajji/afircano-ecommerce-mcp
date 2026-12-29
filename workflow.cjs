'use strict';
const crypto=require('node:crypto');
const {z,str,c}=require('./schema.cjs');
const {policy,qa,ageDays,supplierId,adId,currentEligibility}=require('./core.cjs');
const {alibabaSource,supplierOffer,product,queryPlan}=require('./alibaba.cjs');
const uuid=z.string().uuid();
const patch=c.omit({name:true,sku:true,supplierUrl:true,unitCostUsd:true,packedGramsPerPiece:true,netGramsPerPiece:true,packagedDimensionsCm:true,grossWeightConfirmed:true,dimensionsConfirmed:true,volumetricDivisor:true,piecesPerOffer:true,moq:true,testPieces:true,exactSupplierSku:true}).partial().extend({ads:c.shape.ads.removeDefault().optional()}).strict();
const inputProduct=product.omit({offers:true}).extend({offers:z.array(supplierOffer).max(5).optional()}).strict();
const fields={
 action:z.enum(['start','advance','status','detail']),
 runId:uuid.optional(),
 products:z.array(inputProduct).min(1).max(20).optional(),
 updates:z.array(z.object({itemId:uuid,offers:z.array(supplierOffer).max(5).optional(),evidence:patch.optional()}).strict()).min(1).max(20).optional(),
 itemId:uuid.optional(),
};
const json=JSON.stringify,parse=JSON.parse,now=()=>new Date().toISOString();
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const normalized=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hash=o=>crypto.createHash('sha256').update(json(o)).digest('hex');
const terminal=new Set(['ELIGIBLE','DUPLICATE','REJECTED_POLICY','REJECTED_QA']);
function sourceFingerprint(o){return o?.candidatePatch?json([supplierId(o.candidatePatch.supplierUrl),o.candidatePatch.sku]):null;}
function shortSource(result){
 return {status:result.status,bestOffer:result.bestOffer,offers:result.offers,reasons:result.reasons};
}
class Workflow{
 constructor(engine,{source=alibabaSource}={}){
  this.engine=engine;this.db=engine.db;this.source=source;
  this.db.exec(`
    CREATE TABLE IF NOT EXISTS workflow_runs(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, created TEXT NOT NULL, policy TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workflow_items(id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES workflow_runs(id), position INTEGER NOT NULL, input TEXT NOT NULL, stage TEXT NOT NULL, source TEXT, evidence TEXT NOT NULL DEFAULT '{}', candidate_id TEXT, outcome TEXT, updated TEXT NOT NULL, UNIQUE(run_id,position));
    CREATE INDEX IF NOT EXISTS workflow_items_run ON workflow_items(run_id,position);
  `);
 }
 rows(id){if(!this.db.prepare('SELECT id FROM workflow_runs WHERE id=?').get(id))throw Error('Unknown workflow run');return this.db.prepare('SELECT * FROM workflow_items WHERE run_id=? ORDER BY position').all(id);}
 item(run,id){const row=this.db.prepare('SELECT * FROM workflow_items WHERE run_id=? AND id=?').get(run,id);if(!row)throw Error('Unknown workflow item');return row;}
 knownProduct(p){
  const rows=this.db.prepare('SELECT id,name,identity,payload FROM candidates').all();
  const identity=p.supplierUrl?'supplier:'+supplierId(p.supplierUrl):null;
  const found=rows.find(r=>(identity&&r.identity===identity)||normalized(r.name)===normalized(p.name));
  if(found)return {candidateId:found.id,reason:'Existing candidate; resume by ID, do not regenerate'};
  const historical=this.engine.historyMatch({name:p.name,ads:[]});if(historical)return {reason:'Historical/burned product match',historical:historical.name};
  return null;
 }
 save(row,stage,source,evidence,outcome,candidateId=null){
  this.db.prepare('UPDATE workflow_items SET stage=?,source=?,evidence=?,outcome=?,candidate_id=?,updated=? WHERE id=?').run(stage,source?json(source):null,json(evidence??{}),outcome?json(outcome):null,candidateId,now(),row.id);
 }
 start(products){
  const clean=products.map(p=>inputProduct.parse(p));
  for(const p of clean)if(p.supplierUrl&&!supplierId(p.supplierUrl))throw Error('Exact Alibaba product URL required for '+p.name);
  const keys=clean.map(p=>normalized(p.name));if(new Set(keys).size!==keys.length)throw Error('Duplicate product names in batch');
  const sid=clean.filter(p=>p.supplierUrl).map(p=>supplierId(p.supplierUrl));if(new Set(sid).size!==sid.length)throw Error('Duplicate supplier links in batch');
  // Same submitted batch is a resume, not a new research run or new creative job.
  const fingerprint=hash([policy.version,clean.map(p=>{const {offers,...base}=p;return base;})]);
  const old=this.db.prepare('SELECT id FROM workflow_runs WHERE fingerprint=?').get(fingerprint);
  if(old)return {...this.summary(old.id),resumed:true};
  const runId=crypto.randomUUID();
  this.engine.transaction(()=>{
   this.db.prepare('INSERT INTO workflow_runs VALUES(?,?,?,?)').run(runId,fingerprint,now(),policy.version);
   for(const [position,p]of clean.entries()){
    const {offers,...base}=p,existing=this.knownProduct(base),excluded=qa({name:p.name}).status==='REJECTED';
    const stage=existing?'DUPLICATE':excluded?'REJECTED_POLICY':'LOOKUP';
    this.db.prepare('INSERT INTO workflow_items(id,run_id,position,input,stage,evidence,candidate_id,outcome,updated) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(),runId,position,json(base),stage,'{}',existing?.candidateId??null,existing?json(existing):excluded?json({reason:'Excluded by existing product policy'}):null,now());
   }
  });
  const rows=this.rows(runId).filter(r=>r.stage==='LOOKUP');
  const withOffers=rows.filter(r=>clean[r.position].offers?.length);
  if(withOffers.length)this.advance(runId,withOffers.map(r=>({itemId:r.id,offers:clean[r.position].offers})));
  const missing=this.rows(runId).filter(r=>r.stage==='LOOKUP'&&!clean[r.position].offers?.length);
  // Optional authorized provider is called once; its lookup never silently retries.
  if(missing.length&&process.env.AFIRCANO_ALIBABA_PROVIDER){
   const found=this.source({action:'search',products:missing.map(r=>parse(r.input))});
   if(found.status==='EVALUATED')this.engine.transaction(()=>found.results.forEach((r,i)=>this.apply(missing[i],shortSource(r),{})));
  }
  return this.summary(runId);
 }
 apply(row,source,evidence){
  const input=parse(row.input);
  if(source?.status!=='SUPPLY_PASS'){
   this.save(row,source?.status==='REJECTED'?'REJECTED_SUPPLY':source?'HOLD_SUPPLY':'LOOKUP',source,evidence,null);
   return;
  }
  const {supplierEvidence:quoteAttestation,...authoritative}=source.bestOffer.candidatePatch;
  // Quote evidence is for sourcing only; it cannot stand in for composition/box-content evidence.
  if(ageDays(quoteAttestation?.checkedOn,today())<0||ageDays(quoteAttestation?.checkedOn,today())>30){
   this.save(row,'HOLD_SUPPLY',source,evidence,{reason:'Refresh actual supplier quote and packaging evidence'});return;
  }
  if(evidence.supplierEvidence?.sourceUrl&&supplierId(evidence.supplierEvidence.sourceUrl)&&supplierId(evidence.supplierEvidence.sourceUrl)!==supplierId(authoritative.supplierUrl))throw Error('Supplier evidence refers to a different Alibaba listing');
  const candidate=c.parse({...evidence,...authoritative,name:input.name});
  const q=qa(candidate);
  const issues=q.gates.filter(g=>g.status!=='PASS').map(g=>({gate:g.name,status:g.status,reasons:g.reasons}));
  const outcome={qa:q.status,issues};
  if(row.stage==='ELIGIBLE'&&row.candidate_id){
   const current=this.engine.row(row.candidate_id);
   if(!currentEligibility(current,qa(parse(current.payload)))||current.revision!==0)throw Error('Candidate changed, use current revision');
   if(this.db.prepare("SELECT 1 FROM tasks WHERE candidate_id=? AND status!='ready'").get(current.id))throw Error('Draft already started. Submit a candidate revision for material changes.');
   if(q.status!=='ELIGIBLE'){
    this.engine.submit([{id:current.id,expectedRevision:current.revision,candidate}],'workflow:update');
    this.save(row,'REJECTED_QA',source,evidence,outcome,current.id);return;
   }
   const ids=new Set(candidate.ads.map(a=>adId(a.url)).filter(Boolean));
   if(ids.size&&this.db.prepare('SELECT payload FROM candidates WHERE id<>?').all(current.id).some(r=>parse(r.payload).ads?.some(a=>ids.has(adId(a.url)))))throw Error('Duplicate ad on another candidate');
   this.db.prepare('UPDATE candidates SET payload=?,updated=? WHERE id=?').run(json(candidate),now(),current.id);
   this.save(row,'ELIGIBLE',source,evidence,{draftReady:true},current.id);return;
  }
  if(q.status==='ELIGIBLE'){
   const result=this.engine.submit([{candidate}],'workflow:auto')[0];
   if(result.qa==='ELIGIBLE')this.save(row,'ELIGIBLE',source,evidence,{draftReady:true},result.id);
   else this.save(row,'DUPLICATE',source,evidence,{reason:result.status??'Existing candidate',historical:result.historical?.name},result.id??null);
  }else this.save(row,q.status==='REJECTED'?'REJECTED_QA':'HOLD_QA',source,evidence,outcome);
 }
 advance(runId,updates){
  this.rows(runId);
  if(new Set(updates.map(u=>u.itemId)).size!==updates.length)throw Error('One update per item per call');
  this.engine.transaction(()=>{
   for(const u of updates){
    const row=this.item(runId,u.itemId);
    const oldFormBlock=row.stage==='REJECTED_QA'&&parse(row.outcome||'{}').issues?.some(g=>g.gate==='customs_restrictions'&&g.reasons.some(x=>['Prohibited: liquid','Prohibited: cream','Prohibited: powder'].includes(x)));
    if(terminal.has(row.stage)&&!oldFormBlock&&!(row.stage==='ELIGIBLE'&&u.evidence&&!u.offers))continue; // explicit new candidate revision is the legacy update path
    let source=row.source?parse(row.source):null,evidence=parse(row.evidence);
    if(u.offers!==undefined){
     const result=this.source({action:'evaluate',products:[{...parse(row.input),offers:u.offers}]}).results[0];
     const next=shortSource(result);
     if(sourceFingerprint(source)!==sourceFingerprint(next))evidence={}; // never carry SKU evidence to another supplier
     source=next;
    }
    if(u.evidence!==undefined){
     if(source?.status!=='SUPPLY_PASS'){this.apply(row,source,evidence);continue;}
     const delta=patch.parse(u.evidence);
     if(delta.restrictions)delta.restrictions={...evidence.restrictions,...delta.restrictions};
     evidence={...evidence,...delta};
    }
    if(row.stage==='ELIGIBLE'&&json(evidence)===row.evidence)continue;
    this.apply(row,source,evidence);
   }
  });
  return this.summary(runId);
 }
 summary(runId){
  const result=this.rows(runId).map(row=>{
   const p=parse(row.input),src=row.source?parse(row.source):null,out=row.outcome?parse(row.outcome):null;
   const o={itemId:row.id,name:p.name,status:row.stage};
   if(row.candidate_id)o.candidateId=row.candidate_id;
   if(row.stage==='ELIGIBLE'){
    const r=this.engine.row(row.candidate_id),q=qa(parse(r.payload));
    o.status=currentEligibility(r,q)?'ELIGIBLE':'STALE_QA';
    o.tasks=this.db.prepare('SELECT id,kind,status FROM tasks WHERE candidate_id=? AND candidate_revision=? ORDER BY kind').all(r.id,r.revision);
   }else if(row.stage==='LOOKUP')o.search=queryPlan(p);
   else if(['HOLD_SUPPLY','REJECTED_SUPPLY'].includes(row.stage)){
    o.reasons=out?.reason?[out.reason]:(src?.offers||[]).map(x=>({supplierUrl:x.supplierUrl,status:x.status,reasons:x.reasons,grams:x.weight?.minimumKnownGramsPerOffer??null}));
    if(!o.reasons.length)o.reasons=src?.reasons||['No actual supplier evidence'];
    if(row.stage==='HOLD_SUPPLY')o.search=queryPlan(p);
   }else if(out){if(out.issues)o.issues=out.issues;else if(out.reason)o.reason=out.reason;}
   if(src?.bestOffer){const b=src.bestOffer;o.supply={url:b.supplierUrl,sku:b.sku,grams:b.weight.billableGramsPerOffer,unitCostUsd:b.unitCostUsd,prices:Object.fromEntries(Object.entries(b.markets).map(([k,m])=>[k,m.suggestedPrice]))};}
   return o;
  });
  const counts={};for(const r of result)counts[r.status]=(counts[r.status]||0)+1;
  return {runId,counts,items:result,next:'LOOKUP/HOLD_SUPPLY: inspect real Alibaba offers, advance by itemId. ELIGIBLE: start drafts now. Research is optional. Advance old HOLD_QA items once to refresh. REJECTED*: stop offer. DUPLICATE: reuse existing. No routine owner approval.'};
 }
 run(input){
  const a=z.object(fields).strict().parse(input);
  if(a.action==='start'){if(!a.products||a.runId||a.updates||a.itemId)throw Error('start requires products only');return this.start(a.products);}
  if(!a.runId||a.products)throw Error('runId required');
  if(a.action==='status')return this.summary(a.runId);
  if(a.action==='advance'){if(!a.updates||a.itemId)throw Error('advance requires updates');return this.advance(a.runId,a.updates);}
  if(!a.itemId)throw Error('detail requires itemId');
  const r=this.item(a.runId,a.itemId);return {...r,input:parse(r.input),source:r.source?parse(r.source):null,evidence:parse(r.evidence),outcome:r.outcome?parse(r.outcome):null};
 }
}
module.exports={Workflow,fields,patch};
