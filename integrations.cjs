'use strict';
const footagePolicy=require('./footage.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {policy}=require('./core.cjs');
const schema=require('./youcan-schema-keys.json');
const {validatePage}=require('./landing.cjs');
const lower=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
const pricePattern=/\b(?:FCFA|XAF|XOF|GNF|USD|CFA|francs?\s*(?:cfa)?|prix\s*[:=]|\d[\d\s.,]*\s*(?:€|\$|euros?|dollars?))\b|[€$]\s*\d/i;
const refs={
 youcan:{mode:'connected Codex store connector',status:'Optional; connect and verify your own store',read:['get_store_info','get_product_by_sku','get_product','get_page_builder_schema','get_page_builder','list_store_images','get_checkout_fields','get_checkout_settings','get_market_countries','list_orders','get_order','get_profits'],write:['upload_store_image','create_product','create_builder_page','update_page_builder','update_page','update_product','update_order_status'],guard:'Confirm seller before every create/update/delete. Hidden creation requires authorization; preview existing page with preview_page_builder; visible update publishes immediately. Return saved IDs.'},
 chatgpt_images:{mode:'Built-in Codex image generation for every landing visual',tools:['image_gen.imagegen']},
 google_flow:{mode:'registered local MCP',status:'Optional; sign in and check project and credits',tools:['flow_status','flow_generate','flow_wait','flow_assets','flow_download'],guard:'Use Flow directly for user-directed footage; same-concept French hooks are a default, not a restriction. Use quote-capped included credits; requested extra scenes may be generated directly, single output per scene, explicit credit caps. Generated product footage is not evidence of real product performance. Review every asset.'},
 google_voice:{mode:'registered local MCP and shared module used by voice_batch',status:'Optional; configure and verify local session',tools:['voice_status','voice_generate'],guard:'Use validated scripts; check no-key state; no billing change or alternate voice provider.'},
 cutline_fast:{mode:'registered local MCP',status:'configured and fixture-tested',tools:['draft_ad','draft_hook_refresh','source_reference','job','inspect','deliver','batch','projects','reference'],guard:'Review actual audio, captions, footage and contact sheet before delivery. Current revision required.'},
 cutline_studio:{mode:'registered native editor MCP',status:'configured',guard:'Use only when detailed native editing exceeds Cutline Fast; read capabilities/guide.'},
 afircano_engine:{mode:'local policy, queue and orchestration',tools:['workflow_run','media_run','product_start','alibaba_browser','alibaba_source','weight_check','pricing','qa_check','submit_batch','pipeline','creative_queue','landing_design','landing_assets','landing_draft','landing_validate','video_plan','media_handoff','voice_batch','youcan_handoff','research','campaign','integrations'],guard:'supply pass current evidence automatically queues creative claims; no routine owner review.'}
};
function integrations({workflow='overview'}={}){
 const routes={
  overview:['workflow_run(start/advance) → automatic supply pass queue → media_run jobs; legacy tools for exceptions','landing: media_run(start_landings) → per-market TD/BF/CI prices and image jobs → ChatGPT Images → import_images per market → resume batch → youcan_run for each distinct product/page; single requested market uses start_images','video: direct Flow/Voice/Cutline for targeted production; full pipeline is optional','campaign: YouCan order data + authorized ad metrics → campaign'],
  landing:['For full product launch/test call media_run(start_landings) with candidateId, imageBrief and landingBatch: default TD/BF/CI; use existing country slugs when observed; single-market request overrides','Use returned common prompt and two shared price-free visuals only if suitable; generate hero and offer separately for each computed country price using ChatGPT Images','Import four local files per imageJobId; inspect actual images and price; resume same batch','Drive each afterVisualQA through youcan_run with distinct slug, product/variant price, correct checkout binding, market settings, and mobile preview; publish for authorized product test/launch, hidden only if explicitly requested draft. Do not claim live completion without readback'],
  video:['media_run(footage) → inspect Facebook Ad Library videos, document rights and run destination saturation → real product footage first. French originals: same-concept Flow hook refresh; otherwise optional Flow clips; 5s default, model-supported longer clips and multiple scenes on request','Direct Google Flow for specific user requests; optional media_handoff for repeatable automation. Verify included credit balance and quoted caps','Validate two distinct scripts → voice_batch (or direct Google Voice) → local WAVs','video_plan → Cutline Fast draft_ad → job → inspect(contactSheet:true) → review actual audio/captions → deliver'],
  orders:['Read YouCan list_orders/get_order only for necessary records; verify current status and country','Use campaign metrics only for same cohort, never infer paid/delivered orders from leads','No automatic fulfillment, status changes, refunds or customer messages; seller confirmation required'],
  research:['research(begin) → authorized research → research(finish) → alibaba_browser(lookup) → alibaba_source(evaluate) → submit_batch → QA evidence review','Reject overweight offers immediately; hold missing supplier packaging specs. Use Flow only after automatic eligibility and within configured included credits; synthetic footage is never QA evidence']
 };
 if(!routes[workflow])throw Error('Unknown workflow');
 return {version:'0.9.9',workflow,connections:refs,steps:routes[workflow],note:'Verified observations are dated, not live health checks. Codex calls connected YouCan/Flow/Cutline tools directly using the handoff; voice_batch invokes the shared local Google Voice module. No remote YouCan credentials are stored.'};
}
function verifyScripts(scripts){
 if(scripts.length!==2)throw Error('Exactly two angle scripts required.');
 const [a,b]=scripts;
 for(const s of scripts){if(!s.script.trim()||!s.angle.trim()||pricePattern.test(s.script+' '+s.angle))throw Error('Voice scripts must be price-free.');}
 const tokens=s=>new Set(lower(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean));
 const x=tokens(a.script),y=tokens(b.script),common=[...x].filter(w=>y.has(w)).length;
 if(lower(a.angle)===lower(b.angle)||common/Math.max(1,new Set([...x,...y]).size)>.75)throw Error('Two distinct angles/scripts required.');
}
function makeMediaHandoff(operations,a){
 const mode=a.mode,kind=mode==='images'?'landing_page':'video';
 const {r,c}=operations.task(a.taskId,a.worker,kind);
 const base='afircano-'+r.id.slice(0,8)+'-r'+r.revision;
 if(mode==='images'){
  if(a.scenes.length!==4||new Set(a.scenes.map(s=>lower(s.prompt))).size!==4)throw Error('Exactly four distinct image prompts required.');
  if(a.scenes.some(s=>s.maxCredits!==undefined&&s.maxCredits!==0))throw Error('Images must not allocate video credits.');
  const reference=a.referenceImage;
  if(!reference||!path.isAbsolute(reference)||!fs.statSync(reference).isFile())throw Error('Provide a real authorized local exact-product reference image.');
  return {status:'plan_only',tool:'image_gen.imagegen',calls:a.scenes.map(s=>({prompt:'Portrait 2:3. Preserve the exact reference product. '+s.prompt,referenced_image_paths:[reference]})),next:'Codex runs each call using ChatGPT Images. Inspect and pass the four files to landing_assets.'};
 }
 const saved=operations.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reviewed_videos'").get()&&operations.db.prepare('SELECT plan FROM reviewed_videos WHERE candidate_id=? AND revision=?').get(r.id,r.revision);
 if(saved){const sat=require('./saturation.cjs');sat.init(operations.db);const plan=sat.adapt(JSON.parse(saved.plan),sat.read(operations.db,r,a.country));c.reviewedAds=plan.pool;}
 footagePolicy.check(c,a.source);
 footagePolicy.purpose.parse(a.purpose);
 if(!a.reason?.trim()||!a.scenes.length)throw Error('Provide the creative goal and requested scenes');
 const cap=a.totalCreditCap??policy.maxFlowVideoCreditsPerProductRevision;
 if(!Number.isInteger(cap)||cap<0)throw Error('Total credit cap exceeds configured per-product policy or is invalid.');
 if(a.scenes.some(s=>!Number.isInteger(s.maxCredits)||s.maxCredits<0))throw Error('Each video scene requires a credit cap.');
 const total=a.scenes.reduce((n,s)=>n+s.maxCredits,0);
 if(total>cap)throw Error('Sum of per-scene caps exceeds total credit cap.');
 const scenes=a.scenes.map(s=>({prompt:s.prompt,type:'video',aspect_ratio:'9:16',duration:s.duration||5,resolution:s.resolution||'720p',model:s.model||'Omni 1.2 Flash',max_credits:s.maxCredits,variants:1,retries:0}));
 if(scenes.some(s=>s.model==='Veo 3.1 - Lite'&&![4,6,8].includes(s.duration)))throw Error('Veo Lite requires 4, 6 or 8 seconds.');
 const plan={purpose:a.purpose,reason:a.reason,source:a.source,tool:'google_flow.flow_generate',args:{project:base+'-motion',max_credits:0,scenes},totalMaximumCredits:total,policyCreditCap:cap};
 const planFile=path.join(operations.folder(r),'flow-video-plan-'+require('node:crypto').createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0,16)+'.json');
 // Each distinct requested plan is deduplicated; do not repeat an uncertain dispatch.
 try{fs.writeFileSync(planFile,JSON.stringify(plan,null,2),{flag:'wx'});}
 catch(e){if(e.code!=='EEXIST')throw e;const existing=JSON.parse(fs.readFileSync(planFile,'utf8'));if(JSON.stringify(existing)!==JSON.stringify(plan))throw Error('Identical plan conflict; inspect existing jobs.');return {status:'resume_existing_plan',planFile,totalMaximumCredits:total,next:'Check existing project jobs/assets before any further call; do not enqueue duplicate jobs.'};}
 return {status:'plan_only',...plan,planFile,approvedBudgetRequired:false,next:'Check Flow status and included-credit balance; queue within policy cap without routine user confirmation; wait for job IDs and inspect every shot. Do not submit the same plan twice. No auto retries. Do not use synthetic product demo as verified performance evidence.'};
}
function handoffYoucan(operations,a){
 const {r}=operations.task(a.taskId,a.worker,'landing_page');
 const root=fs.realpathSync(operations.folder(r)),file=fs.realpathSync(a.pageImport);
 if(!file.startsWith(root+path.sep)||path.basename(file)!=='youcan-import.json')throw Error('Use this candidate revision’s generated landing draft.');
 const manifest=JSON.parse(fs.readFileSync(path.join(path.dirname(file),'manifest.json'),'utf8'));
 if(manifest.candidateId!==r.id||manifest.revision!==r.revision||fs.realpathSync(manifest.pageImport)!==file)throw Error('Draft manifest/revision mismatch.');
 const page=JSON.parse(fs.readFileSync(file,'utf8'));
 const config=JSON.parse(fs.readFileSync(manifest.config,'utf8'));
 const bad=[];
 for(const k of Object.keys(page.settings))if(!schema.settings[k])bad.push('settings.'+k);
 for(const [i,s] of page.sections.entries()){
  const def=schema.sections[s.name];if(!def){bad.push('sections.'+i+'.'+s.name);continue;}
  for(const [b,v] of Object.entries(s.blocks))for(const k of Object.keys(v))if(!def[b]?.[k])bad.push('sections.'+i+'.'+b+'.'+k);
 }
 if(bad.length)throw Error('Unrecognized schema keys: '+bad.join(', '));
 const checkout=page.sections.find(s=>s.name==='express-checkout-form')?.blocks?.parameters;
 if(checkout?.['product-id']!==config.product_id||checkout?.['show-variants-selector']!==false||checkout?.['show-bundles']!==false)throw Error('Checkout product or single-offer binding mismatch.');
 const localQA=validatePage(page,config);if(localQA.status!=='LOCAL_PASS_LIVE_QA_PENDING')throw Error('Local page QA failed: '+localQA.checks.filter(x=>!x.pass).map(x=>x.name).join(', '));
 const args={name:config.name.slice(0,60),slug:manifest.slug,visibility:false,settings:page.settings,sections:page.sections};
 const payloadFile=path.join(path.dirname(file),'youcan-create-hidden.json');
 fs.writeFileSync(payloadFile,JSON.stringify(args,null,2));
 return {status:'prepared_not_sent',tool:'youcan.create_builder_page',payloadFile,schemaObservedOn:schema.observedOn,sectionCount:page.sections.length,price:manifest.price,currency:manifest.currency,productId:config.product_id,visibility:false,knownKeysValidated:true,providerAuthorizationRequired:true,next:'Verify store/product/backend price and live schema; honor the connected provider’s seller-authorization requirement before create. Read the exact payload file and pass it to the connected YouCan tool. Preview returned page ID and verify checkout/visuals; schema key validation is not a live API acceptance or publication.' ,...(a.includePayload?{args}:{})};
}
let voiceBusy=false;
async function voiceBatch(operations,a,adapter){
 operations.task(a.taskId,a.worker,'video');verifyScripts(a.scripts);
 if(voiceBusy)throw Error('Voice batch already running.');
 voiceBusy=true;const results=[];
 try{
  if(!adapter)adapter=require(path.resolve(__dirname,'voice-server.cjs'));
  const st=await adapter.status();if(!st.ready)throw Error(st.hint||'Google Voice not ready.');
  for(const [i,s] of a.scripts.entries()){
   operations.task(a.taskId,a.worker,'video');
   const result=await adapter.generate({script:s.script,name:'afircano-'+a.taskId.slice(0,8)+'-angle'+(i+1),allowGeneration:true});
   if(result.status!=='complete'||!result.file||!fs.statSync(result.file).isFile())throw Error('Voice generation did not return a verified local WAV.');
   results.push({angle:s.angle,voiceover:result.file,durationSeconds:result.durationSeconds,voiceSource:'google_ai_voice'});
  }
  return {status:'complete',results,next:'Supply each WAV plus authorized distinct opening footage to video_plan. Review spoken French before delivery.'};
 }catch(e){return {status:results.length?'partial':'blocked',results,error:String(e.message).slice(0,500),next:'Do not retry successful angles. Resolve the stated issue; use direct Google Voice MCP only for missing validated scripts.'};}
 finally{voiceBusy=false;}
}
module.exports={integrations,makeMediaHandoff,handoffYoucan,verifyScripts,voiceBatch};
