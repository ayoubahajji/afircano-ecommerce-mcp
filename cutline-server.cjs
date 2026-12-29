#!/usr/bin/env node
'use strict';
const path=require('node:path'), fs=require('node:fs/promises'), os=require('node:os');
const {runtime}=require('./cutline-runtime.cjs').resolveRuntime();
const {createRequire}=require('node:module');
const req=createRequire(path.join(runtime,'package.json'));
const {z}=req('zod');
const {McpServer}=req('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport}=req('@modelcontextprotocol/sdk/server/stdio.js');
const {createTools}=require(path.join(runtime,'mcp/tools.cjs'));
const engine=createTools();
const defs=new Map(engine.definitions.map(t=>[t.name,t]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ratio=z.enum(['9:16','1:1','16:9','4:5']);
const uuid=z.string().uuid(), num=z.number().finite(), absolute=z.string().min(1).refine(path.isAbsolute,'Absolute local path required');
const ref={projectId:uuid,expectedRevision:z.number().int().min(0)};
const schema=(fields)=>z.object(fields).strict();
const get=id=>engine.store.get(id);
async function call(name,args) {
 const d=defs.get(name); if(!d)throw Error('Unknown Cutline tool: '+name);
 const r=await d.handler(schema(d.schema).parse(args));
 if(r?.isError)throw Error(r.content?.[0]?.text||'Cutline tool failed');
 return r?.structuredContent||r;
}
function brief(d){const p=d.project;return {projectId:d.id,revision:d.revision,name:p.name,ratio:p.ratio,duration:Math.round(Math.max(0,...p.clips.map(c=>c.start+c.duration))*1000)/1000,assets:d.assets.length,tracks:Object.fromEntries(['video','overlay','audio','blur','text'].map(t=>[t,p.clips.filter(c=>c.track===t).length]))};}
async function checkRevision(id,revision){const d=await get(id);if(d.revision!==revision)throw Error('Stale revision; inspect current project before editing. Current: '+d.revision);return d;}
function compactJob(j){return {jobId:j.id||j.jobId,status:j.status,percent:j.percent||0,...(j.phase?{phase:j.phase}:{}),...(j.error?{error:j.error}:{}),...(j.result?{result:j.result}:{})};}
function aborted(signal){if(signal?.aborted)throw Error('Cancelled');}
async function waitJob(id,signal,progress){while(true){if(signal.aborted){await engine.jobs.cancel(id);throw Error('Cancelled');}const j=await engine.jobs.get(id);if(j.status==='done')return j.result;if(j.status!=='running')throw Error(j.error||j.status);progress?.(j);await sleep(500);}}
async function importFile(id,revision,file){const a=await call('cutline_media_import',{projectId:id,expectedRevision:revision,path:file});return {revision:a.revision,asset:a.result.asset};}
const mcp=new McpServer({name:'cutline-fast',version:'0.3.0'},{instructions:'Use brief tools for ordinary edits. Drafts are not final: inspect contact sheet and source check before delivery; no claims are added. Use job status only when necessary. Existing Cutline engine and projects are supported. All creative content is supplied by the user. For detailed custom work use batch with the native tool names. Do not treat a failed or partial job as a completed edit.'});
function register(name,description,fields,fn,readOnly=false){mcp.registerTool(name,{description,inputSchema:fields,annotations:{readOnlyHint:readOnly,destructiveHint:false,openWorldHint:false}},async args=>{try{return engine.textResult(await fn(schema(fields).parse(args)));}catch(e){return {isError:true,content:[{type:'text',text:e.message}]};}});}
register('draft_hook_refresh','Create editable Cutline project: original video and authorized audio remain on the base track; mute the new Flow hook overlay and use it only for the opening. Return source check and contact sheet before deliver.',{name:z.string().min(1).max(200),source:absolute,hook:absolute,seconds:num.min(3).max(5),ratio:ratio.default('9:16')},async a=>{
 const p=await call('cutline_project_create',{name:a.name,ratio:a.ratio}),id=p.id;
 const job=engine.jobs.start('draft-hook-refresh',id,async(signal,progress)=>{
  aborted(signal);const original=await importFile(id,p.revision,a.source),replacement=await importFile(id,original.revision,a.hook);
  const src=original.asset,hook=replacement.asset;
  if(src.type!=='video'||hook.type!=='video'||src.duration<=a.seconds+.5||hook.duration+.001<a.seconds)throw Error('Require motion videos, full hook duration, and original body after the cut');
  await call('cutline_project_edit',{projectId:id,expectedRevision:replacement.revision,operations:[{type:'add',assetId:src.id,track:'video',start:0,duration:src.duration,patch:{fit:'contain',audioMuted:false,volume:100,audioPreset:'original'}},{type:'add',assetId:hook.id,track:'overlay',start:0,duration:a.seconds,patch:{fit:'cover',audioMuted:true,layer:1}}]});
  progress({phase:'review',progress:.8});aborted(signal);const source=await call('cutline_source_check',{projectId:id}),sheet=await call('cutline_contact_sheet',{projectId:id,times:[.1,a.seconds/2,a.seconds-.1,a.seconds+.1,(a.seconds+src.duration)/2,src.duration-.1],height:360});
  return {...brief(await get(id)),sourceOk:source.ok,sourceError:source.error,contactSheet:sheet.path,warnings:[],reviewRequired:true};
 });return {projectId:id,...job};
});
register('source_reference','Create a Cutline project and preview a source frame for a same-concept Flow opening. No source mutation or video export.',{source:absolute,time:num.min(0).max(5).default(.25),ratio:ratio.default('9:16')},async a=>{
 const p=await call('cutline_project_create',{name:'Hook reference',ratio:a.ratio}),r=await importFile(p.id,p.revision,a.source);if(r.asset.type!=='video')throw Error('Video required');await call('cutline_project_edit',{projectId:p.id,expectedRevision:r.revision,operations:[{type:'add',assetId:r.asset.id,track:'video',start:0,duration:r.asset.duration,patch:{fit:'contain'}}]});const frame=await call('cutline_preview',{projectId:p.id,time:a.time,height:360});return {path:frame.path,projectId:p.id};
},false);
register('draft_ad','Create a new ad project from local media in supplied order; voice-over, optional silence cleanup, captions, blur and imported music in one background job. Returns project ID and job ID. No new product claims, footage, or music generated.',{
 name:z.string().min(1).max(200),ratio:ratio.default('9:16'),footage:z.array(absolute).min(1).max(100),footageRanges:z.array(z.object({in:num.min(0),duration:num.min(.05).max(3600)}).strict().nullable()).max(100).optional(),voiceover:absolute.optional(),removeSilence:z.boolean().default(false),reuseFootage:z.boolean().default(false),shotLength:num.min(.1).max(60).default(4),framing:z.enum(['contain','cover']).default('contain'),motionOnly:z.boolean().default(false),captions:z.enum(['none','auto']).default('none'),language:z.enum(['auto','fr','en','ar','es','pt','de','it']).default('fr'),subtitleFile:absolute.optional(),blur:z.enum(['none','top','bottom']).default('none'),musicFile:absolute.optional(),musicVolume:num.min(0).max(100).default(7),cta:z.object({text:z.string().min(1).max(200),seconds:num.min(.5).max(15).default(3)}).strict().optional()
},async a=>{
 if(a.footageRanges&&a.footageRanges.length!==a.footage.length)throw Error('One source range per footage item');
 if(a.subtitleFile&&a.captions==='auto')throw Error('Choose supplied subtitles or automatic captions, not both.');
 if(a.removeSilence&&!a.voiceover)throw Error('Silence cleanup requires a separate voiceover.');
 if(a.subtitleFile&&a.removeSilence)throw Error('Supplied subtitles must be synchronized to edited narration; run silence cleanup first then import retimed subtitles.');
 for(const f of [...a.footage,a.voiceover,a.subtitleFile,a.musicFile].filter(Boolean)){if(!(await fs.stat(f)).isFile())throw Error('Not a file: '+f);}
 // The new project isolates failures from existing work.
 const p=await call('cutline_project_create',{name:a.name,ratio:a.ratio}),id=p.id;
 try{
 const job=engine.jobs.start('draft-ad',id,async(signal,progress)=>{
  let revision=p.revision;const assets=[],imported=new Map();let voice, music;const warnings=[];
  const mutate=async(name,args)=>{aborted(signal);const r=await call(name,{projectId:id,expectedRevision:revision,...args});if(Number.isInteger(r.revision))revision=r.revision;return r;};
  progress({phase:'importing',progress:.05});
  for(const f of a.footage){aborted(signal);const r=imported.has(f)?{revision,asset:imported.get(f)}:await importFile(id,revision,f);revision=r.revision;imported.set(f,r.asset);if(!['video','image'].includes(r.asset.type)||a.motionOnly&&r.asset.type!=='video')throw Error('Footage must match requested motion-only / visual mode: '+f);assets.push(r.asset);}
  if(a.voiceover){const r=await importFile(id,revision,a.voiceover);revision=r.revision;voice=r.asset;if(voice.type!=='audio'||!voice.hasAudio)throw Error('Voiceover must be an audio file.');}
  if(a.musicFile){const r=await importFile(id,revision,a.musicFile);revision=r.revision;music=r.asset;if(music.type!=='audio'||!music.hasAudio)throw Error('Music must be an audio file.');}
  progress({phase:'arranging',progress:.2});
  let target;
  if(voice){const v=await mutate('cutline_replace_voiceover',{assetId:voice.id,removeSilence:a.removeSilence,keepMusic:false});target=v.result.narrationDuration;if(v.result.removedSilence)warnings.push('Silence removed: '+v.result.removedSilence.toFixed(2)+' seconds; audition narration.');}
  // With narration, use footage in supplied sequence, trim at voice end, and optionally reuse.
  const ops=[];let t=0;
  for(const [i,asset] of assets.entries()){if(target!==undefined&&t>=target-.05)break;const range=a.footageRanges?.[i],sourceIn=range?.in||0;if(range&&sourceIn+range.duration>asset.duration+.05)throw Error('Source range exceeds actual footage');const duration=Math.min(asset.duration-sourceIn,range?.duration??(target===undefined?3600:a.shotLength),target===undefined?Infinity:target-t);if(duration<.05)continue;ops.push({type:'add',assetId:asset.id,track:'video',start:t,duration,in:sourceIn,patch:{fit:a.framing,audioMuted:!!voice}});t+=duration;}
  if(!ops.length)throw Error('No usable visual footage.');
  await mutate('cutline_project_edit',{operations:ops});
  if(target!==undefined&&t<target-.05){await mutate('cutline_fit_footage',{assetIds:assets.filter(a=>a.type==='video').map(a=>a.id),target,shotLength:a.shotLength,reuse:a.reuseFootage});}
  let d=await get(id);if(a.framing==='cover'){const contained=d.project.clips.filter(c=>c.track==='video'&&c.fit!=='cover').map(c=>c.id);if(contained.length){await mutate('cutline_project_edit',{operations:[{type:'update',clipIds:contained,patch:{fit:'cover'}}]});d=await get(id);}}const visualEnd=Math.max(0,...d.project.clips.filter(c=>c.track==='video').map(c=>c.start+c.duration));if(target!==undefined&&visualEnd<target-.05)throw Error('Insufficient footage for narration; add footage or explicitly allow reuse.');
  if(voice){progress({phase:'voice-level',progress:.45});const r=await mutate('cutline_audio_loudness',{scope:'voice',apply:true});if(!r.targetReached)warnings.push('Voice peak ceiling prevented full loudness target.');}
  if(a.subtitleFile||a.captions==='auto'){
   progress({phase:'captions',progress:.55});
   if(a.subtitleFile){const stat=await fs.stat(a.subtitleFile);if(stat.size>2_000_000)throw Error('Subtitle file exceeds 2 MB.');await mutate('cutline_captions_import',{subtitles:await fs.readFile(a.subtitleFile,'utf8')});}
   else{const child=await mutate('cutline_captions_generate',{language:a.language,apply:true});const result=await waitJob(child.jobId,signal);if(result.applyError)throw Error(result.applyError);revision=result.revision;}
   await mutate('cutline_captions_format',{maxChars:28});
  }
  if(a.blur!=='none')await mutate('cutline_blur_region',{preset:a.blur,start:0,duration:visualEnd});
  if(a.cta){const start=Math.max(0,visualEnd-a.cta.seconds);await mutate('cutline_project_edit',{operations:[{type:'text',isCaption:false,text:a.cta.text,start,duration:visualEnd-start,style:{y:-30,fontSize:44,fontWeight:800,color:'#FFFFFF',background:true,bgColor:'#101918',bgOpacity:95}}]});}
  if(music)await mutate('cutline_background_music',{assetId:music.id,volume:a.musicVolume,replace:true});
  progress({phase:'review',progress:.85});aborted(signal);
  const source=await call('cutline_source_check',{projectId:id});
  const sheet=await call('cutline_contact_sheet',{projectId:id,count:6,height:360});
  return {...brief(await get(id)),sourceOk:source.ok,...(source.error?{sourceError:source.error}:{}),contactSheet:sheet.path,warnings,reviewRequired:true};
 });
 return {projectId:id,...job};
 }catch(e){throw Error('Draft project '+id+' was created but could not start: '+e.message);}
});
register('inspect','Get a compact project summary, optional clip/asset details and contact sheet. Use details only for custom edits.',{projectId:uuid,details:z.boolean().default(false),full:z.boolean().default(false),contactSheet:z.boolean().default(false)},async a=>{const d=await get(a.projectId);return {...brief(d),...(a.full?{project:d.project,assets:d.assets}:a.details?{assets:d.assets.map(({id,name,type,duration,width,height,hasAudio})=>({id,name,type,duration,width,height,hasAudio})),clips:d.project.clips.map(({id,name,track,assetId,start,duration,in:sourceIn,text,audioRole,fit})=>({id,name,track,assetId,start,duration,sourceIn,text,audioRole,fit}))}:{}),...(a.contactSheet?{contactSheet:(await call('cutline_contact_sheet',{projectId:a.projectId,count:6,height:360})).path}:{})};},true);
const batchNames=['cutline_project_edit','cutline_media_import','cutline_project_open','cutline_project_save','cutline_history','cutline_layer_add','cutline_replace_voiceover','cutline_fit_footage','cutline_captions_import','cutline_captions_export','cutline_captions_generate','cutline_captions_format','cutline_blur_region','cutline_audio_silence','cutline_audio_loudness','cutline_audio_normalize','cutline_background_music','cutline_media_inspect','cutline_source_check','cutline_contact_sheet','cutline_export_verify','cutline_preview'];
// Only project-scoped calls; prohibit open (creates unrelated project).
const allowed=batchNames.filter(n=>n!=='cutline_project_open');
register('batch','Execute a sequence of native project-scoped operations with one initial revision, auto revision forwarding, and compact results. Each native mutation is separately undoable; on failure stops and reports completed steps. Use native project_edit for atomic multi-operation edits. Native argument schemas are available via reference.',{...ref,steps:z.array(z.object({tool:z.enum(allowed),args:z.record(z.string(),z.unknown()).default({})}).strict()).min(1).max(50)},async a=>{
 await checkRevision(a.projectId,a.expectedRevision);let revision=a.expectedRevision;const completed=[];
 // Validate all args before applying any mutations.
 for(const s of a.steps){const d=defs.get(s.tool);if('projectId'in s.args||'expectedRevision'in s.args)throw Error('projectId and revision are supplied by batch.');schema(d.schema).parse({...s.args,projectId:a.projectId,...('expectedRevision'in d.schema?{expectedRevision:revision}:{})});}
 for(const s of a.steps){try{aborted();await checkRevision(a.projectId,revision);const d=defs.get(s.tool),r=await call(s.tool,{...s.args,projectId:a.projectId,...('expectedRevision'in d.schema?{expectedRevision:revision}:{})});
  if(Number.isInteger(r.revision))revision=r.revision;
  completed.push({tool:s.tool,...(r.result?{result:r.result}:{}),...Object.fromEntries(['jobId','status','path','ok','error','targetReached','appliedGainDb','integratedLUFS','truePeakDb','removed','allSilent','retained','revision'].filter(k=>r[k]!==undefined).map(k=>[k,r[k]]))});
  if(r.jobId)return {...brief(await get(a.projectId)),completed,stopped:'Background job started; wait before further edits.',remaining:a.steps.length-completed.length};
 }catch(e){return {...brief(await get(a.projectId)),completed,failed:s.tool,error:e.message,remaining:a.steps.length-completed.length};}}
 return {...brief(await get(a.projectId)),completed};
});
register('deliver','Start verified delivery ZIP or MP4. Requires explicit review confirmation, source check and current revision. No automatic music is added. Poll job for final artifact paths.',{...ref,reviewApproved:z.literal(true),format:z.enum(['bundle','mp4','wav']).default('bundle'),height:z.number().int().min(180).max(2160).optional()},async a=>{let d=await checkRevision(a.projectId,a.expectedRevision);const source=await call('cutline_source_check',{projectId:a.projectId});if(!source.ok)throw Error(source.error);return engine.store.lock(a.projectId,async()=>{d=await checkRevision(a.projectId,a.expectedRevision);const height=a.height??({'9:16':1920,'4:5':1350,'1:1':1080,'16:9':1080}[d.project.ratio]);return {projectId:a.projectId,...await call(a.format==='bundle'?'cutline_delivery_bundle':'cutline_render',{projectId:a.projectId,height,music:false,...(a.format==='bundle'?{}:{format:a.format})})};});});
register('job','Check concise background job status or cancel. Only done means success.',{jobId:uuid,action:z.enum(['status','cancel']).default('status'),waitSeconds:z.number().int().min(0).max(25).default(0)},async a=>{if(a.action==='cancel')return engine.jobs.cancel(a.jobId);const deadline=Date.now()+a.waitSeconds*1000;let j=await engine.jobs.get(a.jobId);while(j.status==='running'&&Date.now()<deadline){await sleep(Math.min(500,Math.max(0,deadline-Date.now())));j=await engine.jobs.get(a.jobId);}return compactJob(j);});
register('reference','Read native tool argument JSON schemas on demand rather than loading all tool descriptions.',{tool:z.enum(allowed)},async a=>{const d=defs.get(a.tool);return {tool:a.tool,description:d.description,inputSchema:z.toJSONSchema(schema(d.schema))};},true);
register('projects','List saved projects, create an empty project or import a portable .cutline project. Existing desktop autosave is never read.',{open:absolute.optional(),create:z.object({name:z.string().min(1).max(200),ratio:ratio.default('9:16')}).strict().optional()},async a=>{if(a.open&&a.create)throw Error('Choose open or create.');return a.open?brief(await call('cutline_project_open',{path:a.open})):a.create?brief(await call('cutline_project_create',a.create)):await call('cutline_project_list',{});});
async function main(){await engine.store.init();await mcp.connect(new StdioServerTransport());}
process.once('SIGTERM',()=>{engine.jobs.stop();process.exit(0);});process.once('SIGINT',()=>{engine.jobs.stop();process.exit(0);});
main().catch(e=>{console.error(e.message);process.exitCode=1;});
