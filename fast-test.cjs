'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {Engine,qa}=require('./core.cjs'),{Operations}=require('./operations.cjs'),{Workflow}=require('./workflow.cjs'),{MediaRun}=require('./media-run.cjs'),{alibabaSource}=require('./alibaba.cjs'),{req}=require('./schema.cjs');
const {Client}=req('@modelcontextprotocol/sdk/client/index.js'),{StdioClientTransport}=req('@modelcontextprotocol/sdk/client/stdio.js');
const date=new Intl.DateTimeFormat('en-CA',{timeZone:process.env.AFIRCANO_TIMEZONE||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ev={attestedBy:'SYNTHETIC FIXTURE ONLY',checkedOn:date,note:'Mock evidence, not actual sales/supplier facts.'};
const supply={supplierUrl:'https://www.alibaba.com/product-detail/Fixture_1234500001.html',sku:'FIXTURE-ONE',exactSkuConfirmed:true,packedGramsPerPiece:60,grossWeightConfirmed:true,packagedDimensionsCm:{length:10,width:5,height:5},dimensionsConfirmed:true,moq:10,quote:{unitCostUsd:1.55,minimumQuantity:10,productOnlyPriceConfirmed:true},evidence:ev};
const evidence={jobToBeDone:'Mock daily job',universalDailyPain:true,urgentPain:true,demandEvidence:ev,restrictions:{battery:false,solar:false,liquid:false,cream:false,powder:false,supplement:false},completeInBox:true,boxContents:'Mock fixture',supplierEvidence:ev,instantDaylightDemo:true,hook:'Mock demo',demoEvidence:ev,singleUniversalSku:true,ads:[{url:'https://www.facebook.com/ads/library/?id=123456789',landingPageUrl:'https://example.com/fixture',launchDate:date,active:true,video:true,exactProduct:true,evidence:ev}],notCommonLocally:true,localMarketEvidence:ev,localMarketsChecked:['TD','BF','ML','CI'],upsellIdea:'Second fixture',upsellPriceDelta:10000,upsellExtraPieces:1,sameCourierFee:true};
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const content=x=>({content:[{type:'text',text:JSON.stringify(x)}]});
const legacyContent=x=>({...content(x),structuredContent:x});
async function main(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'afircano-fast-test-')),engine=new Engine(path.join(tmp,'new.sqlite')),operations=new Operations(engine,path.join(tmp,'drafts')),workflow=new Workflow(engine);
 let legacy;
 try{
  const start={action:'start',products:[{name:'Synthetic lightweight object'},{name:'Synthetic overweight object'}]};
  const run=workflow.run(start);assert.equal(run.counts.LOOKUP,2);assert.equal(workflow.run(start).runId,run.runId);
  const light=run.items[0].itemId,heavy=run.items[1].itemId;
  const s=workflow.run({action:'advance',runId:run.runId,updates:[{itemId:light,offers:[supply]},{itemId:heavy,offers:[{...supply,supplierUrl:'https://www.alibaba.com/product-detail/Heavy_1234500002.html',packedGramsPerPiece:350}]}]});
  assert.equal(s.items[0].status,'ELIGIBLE');assert(!('score' in s.items[0]));assert.equal(s.items[1].status,'REJECTED_SUPPLY');assert.equal(s.items[0].supply.prices.TD,22000);
  assert.equal(engine.db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n,2);
  // Attach only a subset and then the remaining facts; ads must survive a later partial evidence update.
  const {ads,...remaining}=evidence;
  remaining.restrictions={...remaining.restrictions,cosmetic:true,liquid:true};
  workflow.run({action:'advance',runId:run.runId,updates:[{itemId:light,evidence:{ads}}]});
  const ready=workflow.run({action:'advance',runId:run.runId,updates:[{itemId:light,evidence:remaining}]});
  assert.equal(ready.items[0].status,'ELIGIBLE',JSON.stringify(ready.items[0]));assert.equal(ready.items[0].tasks.length,2);
  const cid=ready.items[0].candidateId;
  assert.equal(workflow.run({action:'advance',runId:run.runId,updates:[{itemId:light,evidence:remaining}]}).items[0].candidateId,cid);
  assert.equal(engine.db.prepare('SELECT COUNT(*) AS n FROM tasks').get().n,2);
  assert.equal(new Workflow(engine).run({action:'status',runId:run.runId}).items[0].candidateId,cid);
  assert.equal(workflow.run({action:'detail',runId:run.runId,itemId:light}).evidence.ads.length,1);
  console.log('PASS durable sourcing, reject-before-pricing, partial evidence merge, resume, automatic supply pass and idempotent queue');

  // Compare same one-product sourcing/QA path using JSON payload bytes; not actual model token billing.
  legacy=new Engine(path.join(tmp,'legacy.sqlite'));
  const name='Synthetic benchmark object',product={name},old1={action:'search',products:[product]},old2={action:'evaluate',products:[{...product,offers:[{...supply,supplierUrl:'https://www.alibaba.com/product-detail/Bench_1234500003.html'}]}]};
  const old1r=alibabaSource(old1,{provider:''}),old2r=alibabaSource(old2,{provider:''});
  const old3={actor:'benchmark',entries:[{candidate:{name,...old2r.results[0].bestOffer.candidatePatch,...evidence,ads:[{...ads[0],url:'https://www.facebook.com/ads/library/?id=123456790'}]}}]};
  const old3r={results:legacy.submit(old3.entries,old3.actor)};
  const new1={action:'start',products:[product]},new1r=workflow.run(new1);
  const new2={action:'advance',runId:new1r.runId,updates:[{itemId:new1r.items[0].itemId,offers:old2.products[0].offers,evidence:{...evidence,ads:[{...ads[0],url:'https://www.facebook.com/ads/library/?id=123456790'}]}}]};
  const new2r=workflow.run(new2);assert.equal(new2r.items[0].status,'ELIGIBLE');
  const oldSize=bytes(old1)+bytes(legacyContent(old1r))+bytes(old2)+bytes(legacyContent(old2r))+bytes(old3)+bytes(legacyContent(old3r));
  const newSize=bytes(new1)+bytes(content(new1r))+bytes(new2)+bytes(content(new2r));
  console.log('SOURCING PAYLOAD BENCHMARK bytes: legacy='+oldSize+', fast='+newSize+', reduction='+Math.round(100*(1-newSize/oldSize))+'%; 3 calls → 2 calls (excludes external search)');
  assert(newSize<oldSize);

  const files=[];for(let i=0;i<4;i++){
   const f=path.join(tmp,'scene-0'+(i+1)+'.png');
   const r=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c='+['red','green','blue','yellow'][i]+':s=64x96','-frames:v','1','-y',f],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);files.push(f);
  }
  const footage=[path.join(tmp,'a.mp4'),path.join(tmp,'b.mp4')];footage.forEach((f,i)=>fs.writeFileSync(f,'mock motion '+i));
  const wave=path.join(tmp,'mock.wav');fs.writeFileSync(wave,'mock voice');
  let voiceCount=0,flowCount=0,draftCount=0,renderCount=0,blocked=true;
  const projects=new Map(),jobs=new Map();
  const mockProviders={call:async(kind,name,args)=>{
   if(kind==='flow'){flowCount++;throw Error('Unexpected Flow image request');}
   if(name==='source_reference')return {path:files[0]};
   if(name==='draft_ad'||name==='draft_hook_refresh'){draftCount++;const projectId=crypto.randomUUID(),jobId=crypto.randomUUID();projects.set(projectId,{revision:1,clips:[],assets:[],...(name==='draft_hook_refresh'?{source:args.source}: {})});jobs.set(jobId,{sourceOk:true,revision:1,contactSheet:files[0],duration:5});return {projectId,jobId};}
   if(name==='job')return {status:'done',result:jobs.get(args.jobId)};
   if(name==='inspect')return projects.get(args.projectId);
   if(name==='deliver'){renderCount++;const jobId=crypto.randomUUID();const src=projects.get(args.projectId).source,out=src?path.join(tmp,jobId+'.mp4'):footage[(renderCount-1)%2];if(src)fs.copyFileSync(src,out);jobs.set(jobId,{path:out,width:1080,height:1920,revision:1,duration:5,verification:{fixture:true}});return {jobId};}
   throw Error('Unexpected provider '+name);
  }};
  const voice={status:async()=>({ready:!blocked,hint:'Synthetic blocked preflight'}),generate:async()=>{voiceCount++;return {status:'complete',file:wave,durationSeconds:5};}};
  const media=new MediaRun(operations,{providers:mockProviders,voice,probeFile:()=>{}});
  const imageInput={action:'start_images',candidateId:cid,imageBrief:{country:'TD',referenceImage:files[0],productIdentity:'Fixture',hook:'Un geste simple',benefits:['Un détail','Un autre détail'],steps:['Première étape','Seconde étape']}};
  const im=await media.run(imageInput);
  assert.equal(im.status,'AWAITING_CHATGPT_IMAGES',JSON.stringify(im));
  assert.equal(im.generation.tool,'image_gen.imagegen');
  assert.deepEqual(im.generation.referenced_image_paths,[files[0]]);
  const batchInput={action:'start_landings',candidateId:cid,imageBrief:imageInput.imageBrief,landingBatch:{baseSlug:'fixture-product',publish:false}};
  const batch=await media.run(batchInput);
  assert.deepEqual(batch.markets.map(m=>m.country),['TD','BF','CI']);
  const prices=qa(JSON.parse(engine.row(cid).payload)).pricing.markets;
  assert.deepEqual(batch.markets.map(m=>m.price),['TD','BF','CI'].map(k=>prices[k].price));
  assert.equal(batch.markets[0].imageJobId,im.jobId);
  assert.equal(new Set(batch.markets.map(m=>m.draft.slug)).size,3);
  assert.equal(batch.imageGenerationBudget,8);
  assert(batch.markets.every(m=>m.draft.price===m.price&&m.draft.publish===false&&m.pricedRoles.hero.includes(String(m.price).replace(/\B(?=(\d{3})+(?!\d))/g,' '))));
  assert.deepEqual((await media.run(batchInput)).markets.map(m=>m.imageJobId),batch.markets.map(m=>m.imageJobId));
  await assert.rejects(media.run({...batchInput,landingBatch:{...batchInput.landingBatch,baseSlug:'different-fixture'}}),/different landing batch/);

  const generatedImages=Object.fromEntries(['hero','benefits','use','offer'].map((k,i)=>[k,files[i]]));
  const receive={action:'import_images',jobId:im.jobId,generatedImages};
  await assert.rejects(media.run(receive),/original reference/);
  generatedImages.hero=path.join(tmp,'new-hero.png');
  assert.equal(spawnSync('ffmpeg',['-v','error','-i',files[0],'-vf','negate',generatedImages.hero]).status,0);
  await assert.rejects(media.run({...receive,generatedImages:{...generatedImages,use:files[1]}}),/distinct/);
  const ir=await media.run(receive);assert.equal(ir.status,'REVIEW_IMAGES');assert.equal(Object.keys(ir.images).length,4);
  assert.deepEqual((await media.run(receive)).images,ir.images);
  const resumedBatch=await media.run(batchInput),td=resumedBatch.markets[0];
  assert.equal(td.status,'REVIEW_IMAGES');assert.equal(td.afterVisualQA.draft.price,prices.TD.price);assert.equal(td.afterVisualQA.draft.slug,'fixture-product-td');assert.deepEqual(td.afterVisualQA.files,ir.images);assert.equal(resumedBatch.markets[1].status,'AWAITING_CHATGPT_IMAGES');
  console.log('PASS three-country landing batch, per-market formula prices and slugs, shared neutral visuals, resumable YouCan handoff');
  assert.equal((await media.run(imageInput)).jobId,im.jobId);assert.equal(flowCount,0);
  const landing=await media.run({action:'prepare_landing',candidateId:cid,landing:{country:'TD',productId:crypto.randomUUID(),slug:'synthetic-fixture',name:'Fixture test',images:{hero:'https://example.com/h.webp',benefits:'https://example.com/b.webp',use:'https://example.com/u.webp',offer:'https://example.com/o.webp'},faq:[{question:'Question ?',answer:'Réponse.'}],hook:'Un geste simple'}});
  assert.equal(landing.status,'LANDING_READY');assert.equal(landing.landing.price,22000);assert(fs.existsSync(landing.landing.payloadFile));assert.equal(JSON.parse(fs.readFileSync(landing.landing.payloadFile)).visibility,false);
  require('./footage.cjs').check({ads:[]},{origin:'supplier',reviewNote:'Checked Facebook',fallbackReason:'No usable licensed ad'});
  const lookup=await media.run({action:'footage',candidateId:cid});assert.deepEqual(lookup.ads,[ads[0].url]);assert.equal(lookup.flow,'off_by_default');
  const source={origin:'facebook_ad_library',adUrl:ads[0].url,reviewNote:'Mock ad reviewed'};
  const synthetic=path.join(tmp,'five.mp4');
  const generated=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x160:rate=30:duration=5','-f','lavfi','-i','anullsrc=d=5','-metadata','comment=private fixture','-metadata','copyright=Fixture rights','-shortest','-y',synthetic]);assert.equal(generated.status,0);
  const fp=require('./footage.cjs');
  for(const purpose of ['stronger_hook','missing_insert']){
   const seq=fp.compose({footage,flowInsert:{file:synthetic,purpose,reason:'Test'}},tmp);
   assert.equal(seq.footage.length,4);const i=purpose==='stronger_hook'?0:1;assert.equal(seq.footage[i],synthetic);assert.deepEqual(seq.footageRanges.slice(i,i+2),[{in:0,duration:2.5},{in:2.5,duration:2.5}]);
  }
  const multi=fp.compose({footage,flowInserts:[{file:synthetic,purpose:'stronger_hook',duration:8,reason:'Fixture only'},{file:synthetic,purpose:'missing_insert',duration:6,reason:'Fixture only'}]});assert.equal(multi.footageRanges.filter(Boolean).reduce((n,r)=>n+r.duration,0),14);
  console.log('PASS five-second insert represented as native Cutline source ranges, no intermediary edits');
  const startVideo={action:'start_video',candidateId:cid,angles:[{source,angle:'Frustration',hook:'Le tissu résiste ?',script:'Découvrez un geste pratique pour votre quotidien.',cta:'Découvrez le produit',footage:[footage[0]]},{source,angle:'Rapidité',hook:'Terminé en un geste',script:'Préparez votre journée autrement. Regardez cette démonstration.',cta:'Commandez maintenant',footage:[footage[1]],rightsNote:'Synthetic fixture'}]};
  for(const bad of [{...source,origin:'supplier'},{...source,adUrl:'https://www.facebook.com/ads/library/?id=888'}]){
   const invalid=structuredClone(startVideo);invalid.angles[0].source=bad;await assert.rejects(media.run(invalid),/Facebook/);
  }
  assert.equal(voiceCount,0);
  const v=await media.run(startVideo);await media.active.get(v.jobId);assert.equal((await media.run({action:'status',jobId:v.jobId})).status,'BLOCKED');assert.equal(voiceCount,0);
  blocked=false;await media.run({action:'resume',jobId:v.jobId});await media.active.get(v.jobId);
  const drafts=await media.run({action:'status',jobId:v.jobId});assert.equal(drafts.status,'REVIEW_DRAFTS',JSON.stringify(drafts));assert.equal(voiceCount,2);assert.equal(draftCount,2);assert.equal((await media.run(startVideo)).jobId,v.jobId);
  await media.run({action:'review_video',jobId:v.jobId,reviewed:true,reviewNote:'Synthetic fixture review only; not actual video QA.'});await media.active.get(v.jobId);
  const exp=await media.run({action:'status',jobId:v.jobId});assert.equal(exp.status,'REVIEW_EXPORTS',JSON.stringify(exp));assert.equal(renderCount,2);
  const done=await media.run({action:'finish_video',jobId:v.jobId,reviewed:true,reviewNote:'Synthetic fixture export review only.'});assert.equal(done.status,'DONE');assert.match(done.next,/Deliver the files; no additional engine or owner approval/);assert.equal(engine.db.prepare("SELECT status FROM tasks WHERE candidate_id=? AND kind='video'").get(cid).status,'done');
  console.log('PASS ChatGPT Images handoff and import, zero Flow calls, mocked Voice/Cutline, preflight-only resume, no repeated generation, real WebP/static landing and review-gated exports');

  const second=path.join(tmp,'alternate.mp4');
  assert.equal(spawnSync('ffmpeg',['-v','error','-i',synthetic,'-vf','hflip','-an',second]).status,0);
  const hookA=path.join(tmp,'hook-a.mp4'),hookB=path.join(tmp,'hook-b.mp4');
  for(const [f,c] of [[hookA,'red'],[hookB,'blue']])assert.equal(spawnSync('ffmpeg',['-v','error','-f','lavfi','-i',`color=${c}:s=96x160:r=30:d=4`,'-y',f]).status,0);
  const scripts=startVideo.angles.map(({angle,script,hook,cta})=>({angle,script,hook,cta}));
  for(const [id,french,similar] of [[2,2],[1,1],[0,0],[3,2,4],[4,2,0],[5,2,3],[6,2,8]]){
   const fixture={...JSON.parse(engine.row(cid).payload),name:'Language fixture '+id,sourceNote:'https://example-shop.test/products/test',supplierUrl:'https://www.alibaba.com/product-detail/Other_123450005'+id+'.html',ads:[]};
   const candidateId=engine.submit([{candidate:fixture}],'fixture')[0].id;
   const search=await media.run({action:'footage',candidateId});
   assert.equal(new URL(search.search[0]).searchParams.get('q'),'example-shop');
   const ref={file:synthetic,adUrl:'https://www.facebook.com/ads/library/?id=33333',language:id?'fr':'en',exactProduct:true,reviewNote:'Fixture'};
   const versions=[ref,{...ref,adUrl:ref.adUrl+'4'},{...ref,adUrl:ref.adUrl+'5',file:second,exactProduct:id>=2}];
   assert.equal(search.saturation.similar,null);
   assert.equal(new URL(search.destinationSearch[0]).searchParams.get('country'),'CI');
   let plan=await media.run({action:'footage',candidateId,versions});
   if(similar!==undefined){
    const reference={hook:'DÉMO',demo:'cable',angle:'easy'};
    const ads=Array.from({length:similar},(_,i)=>({...reference,hook:'demo',angle:'speed',advertiser:'Shop '+i,adUrl:ref.adUrl+i,exactProduct:true,active:true,video:true}));
    if(ads.length)ads.push(ads[0],{...ads[0],adUrl:ref.adUrl+'999'});
    const survey={status:'complete',reference,queries:['fixture'],checkedOn:date,ads,alternatives:['speed','precision']};
    const run=survey=>media.run({action:'saturation',candidateId,survey});
    for(const status of ['blocked','partial'])assert.equal((await run({...survey,status})).saturation.similar,null);
    plan=await run(survey);
    assert.equal(plan.saturation.similar,similar);
    assert.equal(plan.saturation.level,({0:'low',3:'moderate',4:'high',8:'crowded'})[similar]);
    assert.equal(plan.saturation.advertisers,similar);
    if(similar)assert.deepEqual(plan.saturation.unobservedAngles,['precision']);
    assert.equal((await media.run({action:'footage',candidateId,country:'TD'})).keepFrench.length,2);
    assert.equal(require('./saturation.cjs').analyze({...survey,checkedOn:'2020-01-01'},'CI').similar,null);
   }
   assert.equal(plan.keepFrench.length,french);assert.equal(plan.newFrenchAngles,2-french);
   const before=voiceCount,prevDrafts=draftCount;
   const frenchHooks=versions.filter(x=>x.exactProduct&&x.language==='fr').filter((x,i,a)=>a.findIndex(y=>y.file===x.file)===i).map((x,i)=>({adUrl:x.adUrl,file:[hookA,hookB][i],reviewNote:'Synthetic visual fixture'}));
   if(french){
    await assert.rejects(media.run({action:'start_video',candidateId,angles:scripts.slice(0,2-french)}),/one inspected/);
    const hookPlan=await media.run({action:'plan_french_hooks',candidateId});assert.equal(hookPlan.args.scenes.length,french);assert(hookPlan.totalMaximumCredits<=20);assert.equal((await media.run({action:'plan_french_hooks',candidateId})).status,'resume_existing_plan');
   }
   const created=await media.run({action:'start_video',candidateId,angles:scripts.slice(0,2-french),frenchHooks});
   await media.active.get(created.jobId);const st=await media.run({action:'status',jobId:created.jobId});
   assert.equal(st.status,'REVIEW_DRAFTS',JSON.stringify(st));
   assert.equal(voiceCount-before,2-french);assert.equal(draftCount-prevDrafts,2);
   {
    await media.run({action:'review_video',jobId:created.jobId,reviewed:true,reviewNote:'Fixture'});await media.active.get(created.jobId);
   }
   const finals=await media.run({action:'status',jobId:created.jobId});
   assert.equal(finals.exports.length,2);assert.deepEqual(finals.exports.slice(0,french).map(o=>o.sourceFile),[synthetic,second].slice(0,french));
   for(const x of finals.exports.slice(0,french)){assert.notEqual(x.file,x.sourceFile);assert.equal(x.hookSeconds,3);assert(fs.existsSync(x.file+'.provenance.json'));assert.equal(x.mode,'french_hook_refresh');
    assert.equal(x.editor,'cutline_fast');if(x.sourceFile===synthetic)assert.equal(x.attribution.copyright,'Fixture rights');
   }
   assert.equal((await media.run({action:'finish_video',jobId:created.jobId,reviewed:true,reviewNote:'Fixture'})).status,'DONE');
  }
  console.log('PASS saturation 0/3/4/8, dedup, country isolation, unknown/stale, store lookup, exact-match filtering, duplicate files, 2 FR / 1 FR / English-only and two final outputs with refreshed French openings');
  // Actual MCP transport: compare default compact surface vs old complete schema exposure.
  const lists={};
  for(const surface of ['compact','full']){
   const client=new Client({name:'fast-surface-test',version:'1'});
   try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(__dirname,'server.cjs')],env:{...process.env,AFIRCANO_DB:path.join(tmp,surface+'.sqlite'),AFIRCANO_ALIBABA_PROVIDER:'',AFIRCANO_SURFACE:surface}}));
    const tools=await client.listTools();lists[surface]=bytes(tools);
    assert.equal(tools.tools.length,surface==='compact'?9:26);
    if(surface==='compact'){
     const res=await client.callTool({name:'workflow_run',arguments:{action:'start',products:[{name:'Synthetic MCP transport'}]}});assert(!res.isError,res.content?.[0]?.text);assert(!res.structuredContent);assert.equal(JSON.parse(res.content[0].text).counts.LOOKUP,1);
     const legacy=await client.callTool({name:'advanced',arguments:{tool:'pricing',args:{unitCostUsd:1.55,packedGramsPerPiece:60}}});assert(!legacy.isError,legacy.content?.[0]?.text);assert.equal(JSON.parse(legacy.content[0].text).markets.TD.suggestedPrice,22000);
     const reference=await client.callTool({name:'reference',arguments:{tool:'pricing'}});assert(!reference.isError,reference.content?.[0]?.text);
    }
   }finally{await client.close();}
  }
  console.log('TOOL SCHEMA BENCHMARK bytes: full='+lists.full+', compact='+lists.compact+', reduction='+Math.round(100*(1-lists.compact/lists.full))+'%; 26 → 9 visible tools');
  assert(lists.compact<lists.full);
 }finally{legacy?.db.close();engine.db.close();fs.rmSync(tmp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
