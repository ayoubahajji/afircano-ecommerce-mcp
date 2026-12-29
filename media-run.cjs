'use strict';
const sat=require('./saturation.cjs');
const versions=require('./versions.cjs');
const french=require('./french-hooks.cjs');
const footagePolicy=require('./footage.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {z,req,str}=require('./schema.cjs');
const {qa,currentEligibility}=require('./core.cjs');
const {ops}=require('./operations.cjs');
const marketNames={TD:'Tchad',BF:'Burkina Faso',CI:'Côte d’Ivoire',ML:'Mali'};
const defaultLandingMarkets=['TD','BF','CI'];
const {design,assets,validateDraft}=require('./landing.cjs');
const {verifyScripts,handoffYoucan,makeMediaHandoff}=require('./integrations.cjs');
const {Client}=req('@modelcontextprotocol/sdk/client/index.js'),{StdioClientTransport}=req('@modelcontextprotocol/sdk/client/stdio.js');
const uuid=z.string().uuid(),local=z.string().refine(path.isAbsolute,'Absolute local file path'),url=z.string().url().refine(v=>v.startsWith('https://'),'HTTPS required'),country=z.enum(['TD','BF','ML','CI']);
const roles=['hero','benefits','use','offer'];
const worker='workflow:auto-media';
const angle=z.object({source:footagePolicy.source,flowInsert:footagePolicy.insert.optional(),flowInserts:z.array(footagePolicy.insert).max(12).optional(),angle:str,hook:str,script:z.string().trim().min(1).max(3000),cta:str,footage:z.array(local).min(1).max(100),rightsNote:str.optional(),musicFile:local.optional()}).strict();
const imageInput=z.object({country:country.default('TD'),referenceImage:local,productIdentity:z.string().trim().min(1).max(1500),hook:z.string().trim().min(1).max(180),benefits:z.array(z.string().trim().min(1).max(180)).min(2).max(5),steps:z.array(z.string().trim().min(1).max(180)).min(2).max(5),palette:z.enum(['navy-red','turquoise-orange','gold']).default('turquoise-orange')}).strict();
const landingInput=z.object({country:country.default('TD'),productId:uuid,slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),name:str,images:z.object({hero:url,benefits:url,use:url,offer:url}).strict(),faq:z.array(z.object({question:str,answer:str}).strict()).min(1).max(8),hook:str,accentColor:z.string().regex(/^#[a-fA-F0-9]{6}$/).optional()}).strict();
const landingBatchInput=z.object({baseSlug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(96),name:z.string().trim().min(3).max(60).optional(),faq:z.array(z.object({question:str,answer:str})).max(8).default([]),publish:z.boolean().default(true),countries:z.array(country).min(1).max(4).refine(v=>new Set(v).size===v.length,'Distinct countries required').default(defaultLandingMarkets),slugs:z.partialRecord(country,z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(100)).optional()}).strict();
const fields={landingBatch:landingBatchInput.optional(),country:country.optional(),survey:sat.survey.optional(),storeName:str.optional(),versions:z.array(versions.version).max(30).optional(),flowRequest:z.object({source:footagePolicy.source,purpose:footagePolicy.purpose,reason:str,prompt:str,maxCredits:z.number().int().positive().max(200),duration:z.number().int().min(3).max(15).optional()}).strict().optional(),action:z.enum(['footage','saturation','plan_french_hooks','plan_insert','start_video','start_images','start_landings','import_images','prepare_landing','status','resume','review_video','finish_video']),candidateId:uuid.optional(),jobId:uuid.optional(),frenchHooks:z.array(french.hookFile).max(2).optional(),angles:z.array(angle.partial({source:true,rightsNote:true,footage:true})).max(2).optional(),generatedImages:z.object(Object.fromEntries(roles.map(k=>[k,local]))).strict().optional(),imageBrief:imageInput.optional(),landing:landingInput.optional(),reviewNote:str.optional(),reviewed:z.literal(true).optional(),waitSeconds:z.number().int().min(0).max(20).default(0)};
const now=()=>new Date().toISOString(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),json=JSON.stringify,parse=JSON.parse;
const digest=o=>crypto.createHash('sha256').update(json(o)).digest('hex');
function fileHash(f){const h=crypto.createHash('sha256'),fd=fs.openSync(file(f),'r'),buf=Buffer.allocUnsafe(1024*1024);try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}}
const file=f=>{if(!path.isAbsolute(f)||!fs.statSync(f).isFile()||fs.statSync(f).size===0)throw Error('Missing/empty local artifact: '+f);return f;};
const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){return e.code==='EPERM';}};
const pricePattern=/\b(?:FCFA|XAF|XOF|GNF|USD|CFA|francs?\s*(?:cfa)?|prix\s*[:=]|\d[\d\s.,]*\s*(?:€|\$|euros?|dollars?))\b|[€$]\s*\d/i;
function probe(f){
 file(f);
 const bin=process.env.FFPROBE_PATH||'ffprobe';
 const r=spawnSync(bin,['-v','error','-select_streams','v:0','-show_entries','stream=codec_name:format=duration','-of','json',f],{encoding:'utf8',timeout:15000,maxBuffer:100000});
 if(r.status!==0)throw Error('Unreadable motion footage: '+f);
 const info=parse(r.stdout);
 if(!info.streams?.length||!(Number(info.format?.duration)>0)||/\.(png|jpe?g|webp|gif|heic)$/i.test(f))throw Error('Use genuine video footage, not a still: '+f);
}
function preflight(angles,probeFile=probe){
 if(angles.length===2)verifyScripts(angles);
 if(angles.length===2&&angles[0].hook.trim().toLowerCase()===angles[1].hook.trim().toLowerCase())throw Error('Two distinct hooks required');
 for(const a of angles){
  if(pricePattern.test([a.hook,a.script,a.cta].join(' ')))throw Error('Price-free video required');
  for(const f of new Set(a.footage))probeFile(f);
  if(a.musicFile)file(a.musicFile);
 }
 const first=angles.map(a=>fileHash(a.footage[0])+':'+(a.footageRanges?.[0]?.in||0));
 if(first[0]===first[1])throw Error('Two angles must have distinct opening footage');
}
// Private, fixed allowlist: no arbitrary command, provider or tool invocation from agent input.
class LocalProviders{
 constructor(){this.clients=new Map();}
 async connect(kind){
  if(this.clients.has(kind))return this.clients.get(kind);
  const script=kind==='cutline'?path.resolve(__dirname,'cutline-server.cjs'):null;
  if(!script||!fs.existsSync(script))throw Error('Configured local '+kind+' MCP missing');
  const client=new Client({name:'afircano-media-worker',version:'0.8.0'});
  const env=Object.fromEntries(['CUTLINE_RUNTIME','CUTLINE_MCP_HOME','CUTLINE_FFMPEG_BINARY','CUTLINE_PYTHON','CUTLINE_WHISPER_BINARY','CUTLINE_WHISPER_MODEL','CUTLINE_MEDIA_WORKER'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]));
  const transport=new StdioClientTransport({command:process.execPath,args:[script],env,stderr:'ignore'});
  await client.connect(transport);this.clients.set(kind,client);return client;
 }
 async call(kind,name,args){
  const allowed={cutline:['draft_ad','draft_hook_refresh','source_reference','job','inspect','deliver']};
  if(!allowed[kind]?.includes(name))throw Error('Provider action not allowed');
  const client=await this.connect(kind);
  const result=await client.callTool({name,arguments:args},undefined,{timeout:55000});
  if(result.isError)throw Error((result.content?.[0]?.text||'Provider error').slice(0,600));
  if(result.structuredContent)return result.structuredContent;
  const text=result.content?.find(x=>x.type==='text')?.text;
  if(!text)throw Error('Provider returned no result');
  const data=parse(text);if(data.error)throw Error(String(data.error).slice(0,600));return data;
 }
 async close(){for(const c of this.clients.values())await c.close().catch(()=>{});this.clients.clear();}
}
class MediaRun{
 constructor(operations,{providers=new LocalProviders(),voice,probeFile=probe}={}){
  this.operations=operations;this.engine=operations.engine;this.db=this.engine.db;this.providers=providers;this.voice=voice;this.probeFile=probeFile;this.active=new Map();
  sat.init(this.db);
  this.db.exec("CREATE TABLE IF NOT EXISTS reviewed_videos(candidate_id TEXT, revision INTEGER, plan TEXT NOT NULL, PRIMARY KEY(candidate_id,revision))");
  this.db.exec(`CREATE TABLE IF NOT EXISTS media_runs(id TEXT PRIMARY KEY,candidate_id TEXT NOT NULL REFERENCES candidates(id),revision INTEGER NOT NULL,kind TEXT NOT NULL,slot TEXT NOT NULL,fingerprint TEXT NOT NULL,task_id TEXT NOT NULL REFERENCES tasks(id),status TEXT NOT NULL,stage TEXT NOT NULL,payload TEXT NOT NULL,owner_pid INTEGER,updated TEXT NOT NULL,UNIQUE(candidate_id,revision,kind,slot));`);
 }
 row(id){const r=this.db.prepare('SELECT * FROM media_runs WHERE id=?').get(id);if(!r)throw Error('Unknown media job');return r;}
 assertCurrent(candidateId){const r=this.engine.row(candidateId);if(!currentEligibility(r,qa(parse(r.payload))))throw Error('Candidate is not currently ready for drafting');return r;}
 ensureTask(job){return this.operations.task(job.task_id,worker,job.kind==='video'?'video':'landing_page');}
 update(jobId,status,stage,data){this.db.prepare('UPDATE media_runs SET status=?,stage=?,payload=?,owner_pid=?,updated=? WHERE id=?').run(status,stage,json(data),status==='RUNNING'?process.pid:null,now(),jobId);}
 // Do not dispatch another expensive browser/media job concurrently or replay after a lost result.
 available(){
  for(const r of this.db.prepare("SELECT * FROM media_runs WHERE status='RUNNING'").all()){
   if((r.owner_pid===process.pid&&this.active.has(r.id))||(r.owner_pid!==process.pid&&alive(r.owner_pid)))throw Error('Media worker busy; inspect active job '+r.id);
   this.update(r.id,'INTERRUPTED',r.stage,parse(r.payload));
  }
 }
 claim(r,kind){
  const t=this.db.prepare('SELECT * FROM tasks WHERE candidate_id=? AND candidate_revision=? AND kind=?').get(r.id,r.revision,kind);
  if(t?.status==='claimed'&&t.worker===worker)return t.id;
  if(t?.status!=='ready')throw Error('Matching creative task is not ready (or was claimed by another worker)');
  const got=this.engine.queue(kind,'claim',worker,undefined,undefined,r.id);if(!got.taskId)throw Error('Failed to claim candidate-specific task');return got.taskId;
 }
 create(r,kind,slot,input){
  const fingerprint=digest(input),old=this.db.prepare('SELECT * FROM media_runs WHERE candidate_id=? AND revision=? AND kind=? AND slot=?').get(r.id,r.revision,kind,slot);
  if(old){if(old.fingerprint!==fingerprint)throw Error('A different plan already exists for this candidate revision; inspect job '+old.id+' instead of rerunning');return {jobId:old.id,existing:true};}
  this.available();const taskId=this.claim(r,kind==='video'?'video':'landing_page'),id=crypto.randomUUID();
  this.db.prepare('INSERT INTO media_runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,r.id,r.revision,kind,slot,fingerprint,taskId,'RUNNING','created',json({input}),process.pid,now());return {jobId:id,existing:false};
 }
 startBackground(id,fn){
  const promise=Promise.resolve().then(fn).catch(e=>{
   const r=this.row(id);this.update(id,'BLOCKED',r.stage,{...parse(r.payload),error:String(e.message||e).slice(0,700)});
  }).finally(()=>this.active.delete(id));
  this.active.set(id,promise);
 }
 async waitCutline(jobId){
  const deadline=Date.now()+20*60*1000;
  while(Date.now()<deadline){
   const q=await this.providers.call('cutline','job',{jobId,waitSeconds:20});
   if(q.status==='done')return q.result;
   if(q.status!=='running')throw Error('Cutline job '+jobId+': '+(q.error||q.status));
  }throw Error('Cutline job still unresolved; inspect existing provider job '+jobId+'; no automatic retry');
 }
 async video(id){
  const job=this.row(id),data=parse(job.payload),angles=data.input.angles||data.input;
  data.originals=data.input.originals||[];
  const refreshes=data.input.frenchHooks?data.originals.map(v=>({v,h:data.input.frenchHooks.find(h=>require('./core.cjs').adId(h.adUrl)===require('./core.cjs').adId(v.adUrl))})):[];
  if(!angles.length&&!refreshes.length){this.ensureTask(job);data.exports=data.originals;this.update(id,'REVIEW_EXPORTS','review',data);return;}
  if(angles.length){
  this.ensureTask(job);
  const voice=this.voice||require(path.resolve(__dirname,'voice-server.cjs'));
  this.update(id,'RUNNING','voice_preflight',data);
  const st=await voice.status();if(!st.ready)throw Error(st.hint||'Google Voice unavailable');
  data.voices=[];
  for(const [i,a]of angles.entries()){
   this.ensureTask(job);this.update(id,'RUNNING','voice_'+(i+1)+'_dispatched',data);
   const v=await voice.generate({script:a.script,name:'afircano-'+id.slice(0,8)+'-a'+(i+1),allowGeneration:true});
   if(v.status!=='complete')throw Error('Voice not completed');
   data.voices.push({file:file(v.file),durationSeconds:v.durationSeconds});this.update(id,'RUNNING','voice_'+(i+1)+'_saved',data);
  }
  }
  this.ensureTask(job);
  const p=this.operations.video({taskId:job.task_id,worker,originals:data.originals,angles:angles.map((a,i)=>({...a,voiceover:data.voices[i].file,voiceSource:'google_ai_voice'}))});
  data.manifest=p.manifestPath;data.drafts=[];
  const jobs=[...refreshes.map(({v,h})=>({tool:'draft_hook_refresh',args:french.draft(v,h,fileHash),refresh:{v,h}})),...p.jobs.map(j=>({...j,tool:'draft_ad'}))];
  for(const [i,j]of jobs.entries()){
   this.ensureTask(job);this.update(id,'RUNNING','draft_'+(i+1)+'_dispatched',data);
   const queued=await this.providers.call('cutline',j.tool,j.args);if(!queued.projectId||!queued.jobId)throw Error('Cutline did not return project/job IDs');
   data.drafts.push({projectId:queued.projectId,jobId:queued.jobId,...(j.refresh?{refresh:j.refresh,ratio:j.args.ratio}:{})});this.update(id,'RUNNING','draft_'+(i+1)+'_waiting',data);
   const result=await this.waitCutline(queued.jobId);
   if(!result?.sourceOk||!Number.isInteger(result.revision))throw Error('Cutline draft source check failed');
   const actual=await this.providers.call('cutline','inspect',{projectId:queued.projectId,details:true});
   if(actual.revision!==result.revision)throw Error('Draft revision changed while inspecting');
   const reviewFile=path.join(path.dirname(data.manifest),'draft-'+(i+1)+'-review.json');fs.writeFileSync(reviewFile,json({projectId:queued.projectId,revision:result.revision,clips:actual.clips,assets:actual.assets,warnings:result.warnings}),{mode:0o600});
   Object.assign(data.drafts[i],{revision:result.revision,contactSheet:file(result.contactSheet),reviewFile,duration:result.duration});this.update(id,'RUNNING','draft_'+(i+1)+'_saved',data);
  }
  this.update(id,'REVIEW_DRAFTS','review',data);
 }
 images(id){
  const job=this.row(id),data=parse(job.payload);
  this.ensureTask(job);
  const plan=design(this.operations,{taskId:job.task_id,worker,...data.input});
  data.briefFile=plan.briefFile;data.price=plan.price;
  data.generation=plan.generation;
  data.referenceHash=fileHash(data.input.referenceImage);
  this.update(id,'AWAITING_CHATGPT_IMAGES','image_gen',data);
 }
 importImages(id,images){
  if(!id||!images)throw Error('jobId and four generatedImages required');
  const job=this.row(id),data=parse(job.payload);
  if(job.kind!=='images'||!data.generation)throw Error('Expected a ChatGPT Images job');
  const hashes=roles.map(k=>fileHash(images[k]));
  if(job.status==='REVIEW_IMAGES'&&json(hashes)===json(data.hashes))return this.summary(id);
  if(job.status!=='AWAITING_CHATGPT_IMAGES')throw Error('Image job already processed or unavailable');
  this.ensureTask(job);
  if(fileHash(data.input.referenceImage)!==data.referenceHash)throw Error('Product reference changed');
  if(hashes.includes(data.referenceHash))throw Error('Use generated images instead of the original reference');
  const processed=assets(this.operations,{taskId:job.task_id,worker,images});
  data.hashes=hashes;
  data.assetsManifest=processed.manifest;data.images=Object.fromEntries(roles.map(role=>[role,processed.images[role].file]));
  this.update(id,'REVIEW_IMAGES','review',data);return this.summary(id);
 }
 async render(id){
  const job=this.row(id),data=parse(job.payload);data.exports=[];
  for(const [i,d]of data.drafts.entries()){
   this.ensureTask(job);this.update(id,'RUNNING','render_'+(i+1)+'_dispatched',data);
   const queued=await this.providers.call('cutline','deliver',{projectId:d.projectId,expectedRevision:d.revision,reviewApproved:true,format:'mp4',height:d.refresh&&d.ratio!=='9:16'?1080:1920});
   if(!queued.jobId)throw Error('Render job ID missing');
   data.exports.push({projectId:d.projectId,jobId:queued.jobId});this.update(id,'RUNNING','render_'+(i+1)+'_waiting',data);
   const rendered=await this.waitCutline(queued.jobId);
   if(!rendered?.verification||rendered.revision!==d.revision||(!d.refresh&&(rendered.width!==1080||rendered.height!==1920)))throw Error('Rendered output verification or revision mismatch');
   Object.assign(data.exports[i],{file:file(rendered.path),duration:rendered.duration,width:rendered.width,height:rendered.height},d.refresh?french.provenance(d.refresh.v,d.refresh.h,rendered.path,fileHash):{});this.update(id,'RUNNING','render_'+(i+1)+'_saved',data);
  }
  if(!data.input.frenchHooks)data.exports.unshift(...(data.originals||[]));
  this.update(id,'REVIEW_EXPORTS','review',data);
 }
 prepare(id){
  const job=this.row(id),data=parse(job.payload),{c}=this.ensureTask(job),a=data.input;
  const manifest=this.operations.landing({taskId:job.task_id,worker,...a,offerLabel:'Lot de '+c.piecesPerOffer+' '+(c.piecesPerOffer===1?'pièce':'pièces')});
  const qa=validateDraft(this.operations,{taskId:job.task_id,worker,pageImport:manifest.pageImport});
  if(qa.status!=='LOCAL_PASS_LIVE_QA_PENDING')throw Error('Local landing QA failed');
  const handoff=handoffYoucan(this.operations,{taskId:job.task_id,worker,pageImport:manifest.pageImport,includePayload:false});
  data.landing={payloadFile:handoff.payloadFile,pageImport:manifest.pageImport,price:manifest.price,currency:manifest.currency,checks:qa.passed,total:qa.total,productId:handoff.productId};
  this.update(id,'LANDING_READY','handoff',data);
 }
 summary(id){
  const r=this.row(id),d=parse(r.payload);let status=r.status;
  if(status==='RUNNING'&&((r.owner_pid===process.pid&&!this.active.has(id))||(r.owner_pid!==process.pid&&!alive(r.owner_pid))))status='INTERRUPTED';
  const next={AWAITING_CHATGPT_IMAGES:'Codex: use built-in ChatGPT Images once per missing role. Pass referenced_image_paths and prompt = common + role text. Save four separate files, then call import_images with jobId and generatedImages by role. No Flow or API fallback.',RUNNING:'Work continues in MCP; check status later (no provider polling needed).',INTERRUPTED:'Process ended while work may have executed. Inspect saved provider IDs/files; do not retry.',BLOCKED:'Inspect issue and saved provider IDs; no automatic regeneration.',REVIEW_DRAFTS:'Codex: review contact sheets, actual narration and saved timeline; then call review_video with actual review note. No owner approval.',REVIEW_EXPORTS:'Codex: inspect actual exported videos/audio; finish_video only after visual and audio QA.',REVIEW_IMAGES:'Codex: inspect four optimized images for exact product, French text and price; upload through authorized YouCan tools; prepare_landing once URLs are known.',LANDING_READY:'Use the saved hidden payload through authorized YouCan connector, verify backend and mobile checkout/preview. Not published.',DONE:'Verified exports complete. Deliver the files; no additional engine or owner approval. Technical QA does not establish a license or publish an ad.'};
  return {jobId:id,candidateId:r.candidate_id,revision:r.revision,kind:r.kind,status,stage:r.stage,...(status==='AWAITING_CHATGPT_IMAGES'?{generation:d.generation}:{}),...(d.input?.saturation?{saturation:d.input.saturation}:{}),...(d.exports?.some(v=>v.mode==='french_hook_refresh')?{refreshedFrench:d.exports.filter(v=>v.mode==='french_hook_refresh').map(v=>v.file)}:{}),...(d.error?{error:d.error}:{}),...(d.briefFile?{briefFile:d.briefFile,price:d.price}:{}),...(d.flowJobId?{flowJobId:d.flowJobId}:{}),...(d.flowFiles?{flowFiles:d.flowFiles}:{}),...(d.images?{images:d.images,assetsManifest:d.assetsManifest}:{}),...(d.voices?{voices:d.voices}:{}),...(d.drafts?{drafts:d.drafts}:{}),...(d.exports?{exports:d.exports}:{}),...(d.landing?{landing:d.landing}:{}),next:next[status]};
 }
 startLandings(r,a){
  if(!a.imageBrief||!a.landingBatch)throw Error('imageBrief and landingBatch required');
  file(a.imageBrief.referenceImage);
  const c=parse(r.payload),q=qa(c),b=a.landingBatch,name=b.name||c.name.slice(0,60),quantity=c.piecesPerOffer,offerLabel='Lot de '+quantity+' '+(quantity===1?'pièce':'pièces');
  const markets=b.countries.map(country=>({country,slug:b.slugs?.[country]||b.baseSlug+'-'+country.toLowerCase(),price:q.pricing.markets[country]?.price,currency:q.pricing.markets[country]?.currency}));
  if(markets.some(m=>!Number.isInteger(m.price)||m.price<=0)||new Set(markets.map(m=>m.slug)).size!==markets.length)throw Error('Each country requires a valid price and a unique product/page slug');
  // Persist the batch identity so repeat calls resume the same country jobs and cannot silently create another set of product URLs.
  this.db.exec('CREATE TABLE IF NOT EXISTS landing_batch_plans(candidate_id TEXT,revision INTEGER,fingerprint TEXT,PRIMARY KEY(candidate_id,revision))');
  const fingerprint=digest({markets,name,offerLabel,faq:b.faq,hook:a.imageBrief.hook,publish:b.publish});
  const previous=this.db.prepare('SELECT fingerprint FROM landing_batch_plans WHERE candidate_id=? AND revision=?').get(r.id,r.revision);
  if(previous&&previous.fingerprint!==fingerprint)throw Error('A different landing batch already exists for this revision. Resume its original brief and slugs.');
  this.db.prepare('INSERT OR IGNORE INTO landing_batch_plans VALUES(?,?,?)').run(r.id,r.revision,fingerprint);
  const result=[];let sharedGeneration;
  for(const m of markets){
   const input={...a.imageBrief,country:m.country};
   let job;this.engine.transaction(()=>{job=this.create(r,'images',m.country,input);});
   if(!job.existing){try{this.images(job.jobId);}catch(e){const j=this.row(job.jobId);this.update(j.id,'BLOCKED',j.stage,{...parse(j.payload),error:e.message});}}
   const status=this.summary(job.jobId),g=status.generation;
   if(g&&!sharedGeneration)sharedGeneration={tool:g.tool,referenced_image_paths:g.referenced_image_paths,common:g.common,roles:{benefits:g.roles.benefits+' Do not show any price, currency, country or city.',use:g.roles.use+' Do not show any price, currency, country or city.'}};
   const draft={name,slug:m.slug,price:m.price,country:m.country,offerLabel,hook:a.imageBrief.hook,faq:b.faq,publish:b.publish};
   result.push({...m,market:marketNames[m.country],city:ops.cities[m.country],imageJobId:job.jobId,status:status.status,draft, ...(g?{pricedRoles:{hero:g.roles.hero,offer:g.roles.offer}}:{}),...(status.images?{files:status.images,afterVisualQA:{action:'upload_start',draft,files:status.images}}:{}),...(status.error?{error:status.error}:{})});
  }
  return {candidateId:r.id,revision:r.revision,countryCount:result.length,markets:result,...(sharedGeneration?{sharedGeneration}:{}),imageGenerationBudget:2+2*result.length,next:'Generate shared price-free benefits and use once (only reuse if identical and country-neutral). Generate each market hero and offer using its pricedRoles and common prompt. Import four files per imageJobId, inspect price and product at phone width, then resume start_landings. Follow each afterVisualQA via youcan_run through verified product/variant price, distinct page and correct checkout. Reuse existing exact market slugs; verify destination/city settings and do not claim publication without live readback. Only publish when an authorized product test/launch was requested.'};
 }
 async run(input){
  const a=z.object(fields).strict().parse(input);
  if(a.action==='import_images')return this.importImages(a.jobId,a.generatedImages);
  if(a.action==='status'){if(!a.jobId)throw Error('jobId required');if(a.waitSeconds&&this.active.has(a.jobId)){let timer;try{await Promise.race([this.active.get(a.jobId),new Promise(r=>timer=setTimeout(r,a.waitSeconds*1000))]);}finally{clearTimeout(timer);}}return this.summary(a.jobId);}
  if(a.action==='resume'){
   if(!a.jobId)throw Error('jobId required');const r=this.row(a.jobId),d=parse(r.payload),status=this.summary(r.id).status;
   if(!['BLOCKED','INTERRUPTED'].includes(status)||!['created','voice_preflight','flow_preflight'].includes(r.stage)||!['video','images'].includes(r.kind))throw Error('Only a job blocked before any provider dispatch can safely resume; inspect existing provider IDs for all other cases');
   this.engine.transaction(()=>{this.ensureTask(r);if(r.status==='RUNNING')this.update(r.id,'INTERRUPTED',r.stage,d);this.available();delete d.error;this.update(r.id,'RUNNING','created',d);});
   this.startBackground(r.id,()=>r.kind==='video'?this.video(r.id):this.images(r.id));return this.summary(r.id);
  }
  if(a.action==='review_video'||a.action==='finish_video'){
   if(!a.jobId||!a.reviewed||!a.reviewNote)throw Error('Actual agent inspection, review note and jobId required');
   const r=this.row(a.jobId),d=parse(r.payload);if(r.kind!=='video')throw Error('Video job required');
   if(a.action==='review_video'){
    if(r.status!=='REVIEW_DRAFTS')return this.summary(r.id);
    this.engine.transaction(()=>{const fresh=this.row(r.id);if(fresh.status!=='REVIEW_DRAFTS')throw Error('Video already advanced');this.ensureTask(r);this.available();d.draftReview=a.reviewNote;this.update(r.id,'RUNNING','render_start',d);});this.startBackground(r.id,()=>this.render(r.id));
   }else if(r.status==='REVIEW_EXPORTS'){
    this.ensureTask(r);if(d.exports.length!==2)throw Error('Two final versions required');for(const x of d.exports){file(x.file);if(x.sha256&&fileHash(x.file)!==x.sha256)throw Error('Original changed after review');}
    this.engine.transaction(()=>{this.engine.queue('video','complete',worker,r.task_id,d.exports.map(x=>x.file).join('; '));d.finalReview=a.reviewNote;this.update(r.id,'DONE','complete',d);});
   }
   return this.summary(r.id);
  }
  if(!a.candidateId)throw Error('candidateId required');
  const r=this.assertCurrent(a.candidateId);let job;
  if(a.action==='start_landings')return this.startLandings(r,a);
  const candidate=parse(r.payload);
  const saved=this.db.prepare('SELECT plan FROM reviewed_videos WHERE candidate_id=? AND revision=?').get(r.id,r.revision);
  if(a.survey&&a.action!=='saturation')throw Error('Use saturation for survey data');
  if(a.survey&&this.db.prepare("SELECT 1 FROM media_runs WHERE candidate_id=? AND revision=? AND kind='video'").get(r.id,r.revision))throw Error('Video already dispatched. Use job status.');
  const decision=sat.read(this.db,r,a.country,a.survey);
  const plan=sat.adapt(saved?parse(saved.plan):null,decision);
  if(a.action==='saturation'){
   const stores=footagePolicy.lookup(candidate,a.storeName,this.db).stores;
   return {saturation:decision,...(decision.similar===null?{destinationSearch:sat.links(decision,candidate,stores)}:{}),...(plan?versions.describe(plan):{})};
  }
  if(plan)candidate.reviewedAds=plan.pool;
  if(a.action==='footage'){
   if(a.versions){
    if(this.db.prepare("SELECT 1 FROM media_runs WHERE candidate_id=? AND revision=? AND kind='video'").get(r.id,r.revision))throw Error('Existing video job. Resume it instead of replacing reviewed files.');
    const selected=versions.plan(a.versions,this.probeFile,fileHash);
    this.db.prepare('INSERT OR REPLACE INTO reviewed_videos VALUES(?,?,?)').run(r.id,r.revision,json(selected));
    return versions.describe(sat.adapt(selected,decision));
   }
   const lookup=footagePolicy.lookup(candidate,a.storeName,this.db);
   return {...lookup,destinationSearch:sat.links(decision,candidate,lookup.stores),saturation:decision,...(plan?versions.describe(plan):{})};
  }
  if(a.action==='plan_french_hooks'){
   if(!plan?.originals.length)throw Error('Register reviewed French video versions first');
   if(this.db.prepare("SELECT 1 FROM media_runs WHERE candidate_id=? AND revision=? AND kind='video'").get(r.id,r.revision))throw Error('Existing video job; use status');
   return french.plan(plan.originals,this.operations.folder(r),fileHash,(name,args)=>this.providers.call('cutline',name,args));
  }
  if(a.action==='plan_insert'){
   const x=a.flowRequest;if(!x)throw Error('Document reviewed ad, precise footage gap, purpose and prompt');
   footagePolicy.check(candidate,x.source);
   return this.engine.transaction(()=>{
    const taskId=this.claim(r,'video');
    return makeMediaHandoff(this.operations,{taskId,worker,mode:'video',country:decision.country,source:x.source,purpose:x.purpose,reason:x.reason,scenes:[{prompt:x.prompt,maxCredits:x.maxCredits,duration:x.duration}],totalCreditCap:Math.max(x.maxCredits,20)});
   });
  }
  if(a.action==='start_video'){
   if(plan?.originals.length){french.validate(plan.originals,a.frenchHooks||[],this.operations.folder(r),fileHash);}
   else if(a.frenchHooks?.length)throw Error('No French originals registered');
   const angles=plan?versions.prepare(plan,a.angles||[],this.operations.folder(r),fileHash):z.array(angle).length(2).parse(a.angles);
   footagePolicy.validate(candidate,angles);
   for(const a0 of angles)for(const x of footagePolicy.inserts(a0))this.probeFile(x.file);
   if(angles.length)preflight(angles,this.probeFile);
   this.engine.transaction(()=>{job=this.create(r,'video','default',{angles,originals:plan?.originals||[],...(plan?.originals.length?{frenchHooks:a.frenchHooks}:{}),saturation:decision});});
   if(!job.existing)this.startBackground(job.jobId,()=>this.video(job.jobId));
  }else if(a.action==='start_images'){
   if(!a.imageBrief)throw Error('imageBrief required');file(a.imageBrief.referenceImage);
   this.engine.transaction(()=>{job=this.create(r,'images',a.imageBrief.country,a.imageBrief);});
   if(!job.existing){try{this.images(job.jobId);}catch(e){const j=this.row(job.jobId);this.update(j.id,'BLOCKED',j.stage,{...parse(j.payload),error:e.message});}}
  }else if(a.action==='prepare_landing'){
   if(!a.landing)throw Error('landing input required');
   this.engine.transaction(()=>{job=this.create(r,'landing',a.landing.country,a.landing);});
   if(!job.existing){try{this.prepare(job.jobId);}catch(e){const j=this.row(job.jobId);this.update(j.id,'BLOCKED',j.stage,{...parse(j.payload),error:e.message});}}
  }else throw Error('Unknown action');
  return this.summary(job.jobId);
 }
}
module.exports={MediaRun,LocalProviders,fields};
