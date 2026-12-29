'use strict';
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {z,str,weightFields}=require('./schema.cjs');
const {policy,weightCheck,price,supplierId,validDate,ageDays}=require('./core.cjs');
const qty=z.number().int().positive().max(1000000);
const quote=z.object({
 unitCostUsd:z.number().finite().positive(),
 minimumQuantity:qty,
 maximumQuantity:qty.optional(),
 productOnlyPriceConfirmed:z.boolean(),
}).strict();
const sourceEvidence=z.object({
 checkedOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
 attestedBy:str,
 note:str,
}).strict();
const supplierOffer=z.object({
 supplierUrl:z.string().url(),sku:str.optional(),exactSkuConfirmed:z.boolean().optional(),
 packedGramsPerPiece:weightFields.packedGramsPerPiece,netGramsPerPiece:weightFields.netGramsPerPiece,
 packagedDimensionsCm:weightFields.packagedDimensionsCm,grossWeightConfirmed:weightFields.grossWeightConfirmed,
 dimensionsConfirmed:weightFields.dimensionsConfirmed,moq:qty.optional(),quote:quote.optional(),
 evidence:sourceEvidence.optional(),
}).strict();
const product=z.object({
 name:str,searchTerms:z.string().trim().min(1).max(250).optional(),
 supplierUrl:z.string().url().optional(),
 piecesPerOffer:z.number().int().positive().max(policy.testPieces).default(1),
 testPieces:z.number().int().positive().max(policy.testPieces).default(policy.testPieces),
 offers:z.array(supplierOffer).max(5).optional(),
}).strict();
const fields={
 action:z.enum(['search','evaluate']),
 products:z.array(product).min(1).max(20),
};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:process.env.AFIRCANO_TIMEZONE||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function queryPlan(p){
 const term=p.searchTerms||p.name;
 const link=p.supplierUrl;
 if(link&&!supplierId(link))throw Error('supplierUrl must be an exact Alibaba product-detail URL');
 return {
  name:p.name,piecesPerOffer:p.piecesPerOffer,testPieces:p.testPieces,
  alibabaUrl:link||'https://www.alibaba.com/trade/search?SearchText='+encodeURIComponent(term),
  query:link?'site:alibaba.com/product-detail/ '+supplierId(link)+' single gross weight package size MOQ price':'site:alibaba.com/product-detail/ '+term+' single gross weight package size MOQ price',
 };
}
function evaluateOffer(p,o,asOf){
 const base={supplierUrl:o.supplierUrl,sku:o.sku??null,moq:o.moq??null};
 const result=(status,reasons,extra={})=>({...base,status,reasons,...extra});
 if(!supplierId(o.supplierUrl))return result('HOLD',['Exact Alibaba product-detail URL required']);
 if(p.supplierUrl&&supplierId(o.supplierUrl)!==supplierId(p.supplierUrl))return result('HOLD',['Supplier listing does not match requested exact URL']);
 if(o.exactSkuConfirmed!==true||!o.sku)return result('HOLD',['Confirm this listing and exact variant match the advertised product']);
 if(!o.evidence||!validDate(o.evidence.checkedOn)||ageDays(o.evidence.checkedOn,asOf)<0||ageDays(o.evidence.checkedOn,asOf)>30)return result('HOLD',['Current observed supplier evidence required (not inferred)']);
 const w=weightCheck({...o,piecesPerOffer:p.piecesPerOffer});
 const weight={status:w.status,grossGramsPerPiece:w.grossGramsPerPiece,netGramsPerPiece:w.netGramsPerPiece,volumetricGramsPerPiece:w.volumetricGramsPerPiece,billableGramsPerOffer:w.billableGramsPerOffer,minimumKnownGramsPerOffer:w.minimumKnownGramsPerOffer,referenceFreightUsdPerOffer:w.referenceFreightUsdPerOffer,band:w.band};
 if(w.status!=='PASS')return result(w.status,w.reasons,{weight});
 const reasons=[];
 if(p.testPieces<p.piecesPerOffer)reasons.push('Test stock cannot form a complete offer');
 if(o.moq==null)reasons.push('Exact SKU MOQ unknown');
 else if(o.moq>p.testPieces)reasons.push('MOQ exceeds '+p.testPieces+'-piece test; find another observed quote');
 if(!o.quote||o.quote.productOnlyPriceConfirmed!==true)reasons.push('Exact USD product-only price at test quantity unknown; no listing range or sample price guessed');
 else if(o.quote.minimumQuantity>p.testPieces||(o.quote.maximumQuantity!=null&&o.quote.maximumQuantity<p.testPieces))reasons.push('Quote tier does not cover '+p.testPieces+' test pieces');
 if(reasons.length)return result('HOLD',reasons,{weight});
 // Round up unit cost to cents, never use a lower unearned tier.
 const unitCostUsd=Math.ceil((o.quote.unitCostUsd-1e-10)*100)/100;
 const priced=price({...o,unitCostUsd,piecesPerOffer:p.piecesPerOffer,testPieces:p.testPieces});
 const markets=Object.fromEntries(Object.entries(priced.markets).map(([k,m])=>[k,{
  currency:m.currency,suggestedPrice:m.suggestedPrice,product:m.product,freight:m.freight,service:m.service,advertising:m.advertising,contributionUsd:m.contributionUsd,upfrontStockAndFreight:m.upfrontStockAndFreight,withinPriceBand:m.withinPriceBand,meetsTarget:m.meetsTarget,
 }]));
 if(priced.bundleCostUsd<policy.minBundleCostUsd||priced.bundleCostUsd>policy.maxBundleCostUsd)reasons.push('Bundle source cost outside $'+policy.minBundleCostUsd+'–$'+policy.maxBundleCostUsd);
 for(const [k,m]of Object.entries(markets))if(!m.withinPriceBand||!m.meetsTarget)reasons.push(k+': required sale price exceeds or falls outside policy band');
 const details={weight,unitCostUsd,bundleCostUsd:priced.bundleCostUsd,testPieces:p.testPieces,piecesPerOffer:p.piecesPerOffer,cpdUsd:priced.cpdUsd,targetContributionUsd:priced.targetContributionUsd,markets};
 if(reasons.length)return result('REJECTED',reasons,details);
 return result('SUPPLY_PASS',[],{...details,candidatePatch:{
  supplierUrl:o.supplierUrl,sku:o.sku,exactSupplierSku:true,packedGramsPerPiece:o.packedGramsPerPiece,
  ...(o.netGramsPerPiece==null?{}:{netGramsPerPiece:o.netGramsPerPiece}),
  packagedDimensionsCm:o.packagedDimensionsCm,grossWeightConfirmed:true,dimensionsConfirmed:true,
  unitCostUsd,moq:o.moq,piecesPerOffer:p.piecesPerOffer,testPieces:p.testPieces,
  // Source evidence is restricted to these observed sourcing facts; other QA gates still need evidence.
  supplierEvidence:{...o.evidence,sourceUrl:o.supplierUrl},
 }});
}
function evaluate(products,asOf=today()){
 const results=products.map(p=>{
  const offers=(p.offers||[]).map(o=>{try{return evaluateOffer(p,o,asOf);}catch(e){return {supplierUrl:o.supplierUrl,sku:o.sku??null,status:'HOLD',reasons:['Invalid or inconsistent offer facts: '+e.message]};}});
  const passed=offers.filter(o=>o.status==='SUPPLY_PASS').sort((a,b)=>a.bundleCostUsd+ a.weight.billableGramsPerOffer/1000*policy.airCargoReferenceUsdPerKg-b.bundleCostUsd-b.weight.billableGramsPerOffer/1000*policy.airCargoReferenceUsdPerKg);
  return {name:p.name,status:passed.length?'SUPPLY_PASS':offers.length&&offers.every(o=>o.status==='REJECTED')?'REJECTED':'HOLD',bestOffer:passed[0]||null,offers:offers.map(({candidatePatch,...o})=>o),reasons:offers.length?[]:['No observed matching supplier offer yet']};
 });
 return {status:'EVALUATED',policy:policy.version,results,counts:{supplyPass:results.filter(r=>r.status==='SUPPLY_PASS').length,hold:results.filter(r=>r.status==='HOLD').length,rejected:results.filter(r=>r.status==='REJECTED').length},next:'Use only SUPPLY_PASS for optional research. Do not buy inventory or call these proven winners. Pricing uses stored rates and policy CPD/target contribution, not live exchange rates or measured sales.'};
}
// Optional, explicitly configured authorized read-only supplier provider. One batch, no shell,
// no secrets from input, no automatic retries, no scraping/CAPTCHA workaround or paid API fallback.
// Provider takes the lookup plan as JSON stdin and returns {results:[{index,offers}]} as JSON stdout.
function providerSearch(plan,command){
 if(!path.isAbsolute(command))throw Error('AFIRCANO_ALIBABA_PROVIDER must be an absolute executable path');
 const {stdout,status,error}=spawnSync(command,[],{input:JSON.stringify({version:1,action:'search_alibaba',products:plan}),encoding:'utf8',timeout:60000,maxBuffer:1024*1024,windowsHide:true,shell:false});
 if(error||status!==0)throw Error('Configured supplier provider unavailable or blocked; no retry');
 const raw=z.object({results:z.array(z.object({index:z.number().int().min(0).max(plan.length-1),offers:z.array(supplierOffer).max(5)}).strict()).max(plan.length)}).strict().parse(JSON.parse(stdout));
 const byIndex=new Map();
 for(const r of raw.results){if(byIndex.has(r.index))throw Error('Duplicate supplier provider index');byIndex.set(r.index,r.offers);}
 return byIndex;
}
function alibabaSource(input,{provider=process.env.AFIRCANO_ALIBABA_PROVIDER,asOf=today()}={}){
 const {action,products}=z.object(fields).strict().parse(input);
 if(action==='evaluate')return evaluate(products,asOf);
 if(products.some(p=>p.offers?.length))throw Error('Use evaluate for observed offers');
 const plan=products.map((p,index)=>({index,...queryPlan(p)}));
 if(provider){
  try{
   const found=providerSearch(plan,provider);
   return {...evaluate(products.map((p,index)=>({...p,offers:found.get(index)||[]})),asOf),retrieval:'configured_authorized_provider'};
  }catch{return {status:'PROVIDER_BLOCKED',plan,next:'Use authorized Codex public web search and inspect exact listings if permitted; do not retry blocked provider or bypass access controls. Then call alibaba_source evaluate with observed facts.'};}
 }
 return {status:'SEARCH_REQUIRED',retrieval:'codex_public_search',plan,
  webSearchQueries:plan.map(p=>({q:p.query})),
  next:'Codex: run these queries as a batch using your existing web-search tool (group to provider limits); review actual Alibaba product-detail pages/observed supplier facts, then call alibaba_source action=evaluate with the same products and matching offers. No user approval needed. Do not treat search snippets as confirmed SKU weight/price if ambiguous. Stop on inaccessible or missing evidence. No paid key, scraping or fake supplier quotes.'};
}
module.exports={alibabaSource,fields,evaluateOffer,supplierOffer,product,queryPlan};
