'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {z,str}=require('./schema.cjs'),{policy,adId}=require('./core.cjs');
const hookFile=z.object({adUrl:z.string().url(),file:z.string().refine(path.isAbsolute),reviewNote:str}).strict();
function bin(name){return process.env[name.toUpperCase()+'_PATH']||['/opt/homebrew/bin/'+name,'/usr/local/bin/'+name].find(p=>fs.existsSync(p))||name;}
function exec(name,args){const r=spawnSync(bin(name),args,{encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});if(r.status!==0)throw Error(name+' failed: '+String(r.stderr||r.error||'').slice(0,400));return r.stdout;}
function info(f){const p=JSON.parse(exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',f]));const v=p.streams.find(s=>s.codec_type==='video');if(!v)throw Error('Expected moving video');const duration=Number(v.duration||p.format.duration);if(!Number.isFinite(duration)||duration<=0)throw Error('Unknown video duration');return {v,duration,format:p.format,audio:p.streams.find(s=>s.codec_type==='audio')};}
function cut(v){return v.hookSeconds||3;}
function checked(v,hash){if(hash(v.file)!==v.sha256)throw Error('Reviewed source changed');const p=info(v.file);if(p.duration<=cut(v)+0.5)throw Error('French video needs real body after hook; review hookSeconds');return p;}
function plan(versions,root,hash){
 if(!versions.length)throw Error('No reviewed French originals; use the English/new angle route');
 if(fs.existsSync(path.join(root,'flow-video-plan.json')))throw Error('A Flow insert budget was already reserved for this revision; reconcile existing plan');
 const file=path.join(root,'french-hooks-plan.json'),sources=versions.map(v=>({adUrl:v.adUrl,sha256:v.sha256,seconds:cut(v),description:v.hookDescription||v.reviewNote}));
 if(fs.existsSync(file)){const saved=JSON.parse(fs.readFileSync(file));if(JSON.stringify(saved.sources)!==JSON.stringify(sources))throw Error('Existing French hook plan differs; do not generate twice');return {...saved,status:'resume_existing_plan',planFile:file,next:'Find saved Flow job IDs/assets before dispatching anything again.'};}
 const cap=Math.floor(policy.maxFlowVideoCreditsPerProductRevision/versions.length);if(cap<1)throw Error('No included Flow budget available');
 const scenes=versions.map((v,i)=>{const p=checked(v,hash),ref=path.join(root,'french-hook-reference-'+(i+1)+'.jpg');exec('ffmpeg',['-nostdin','-v','error','-y','-ss','0.25','-i',v.file,'-frames:v','1',ref]);return {type:'video',model:'Omni 1.2 Flash',resolution:'360p',duration:cut(v),aspect_ratio:p.v.height>=p.v.width?'9:16':'16:9',reference_images:[ref],variants:1,retries:0,max_credits:cap,prompt:'Create a newly filmed opening shot with the SAME truthful problem, product, benefit and hook idea as this authorized French source. Original visual execution with fresh camera angle, lighting or setting. Exact product appearance, no invented results, silent video (existing authorized French audio will be retained), no added prices, subtitles or claims. Reviewed opening: '+(v.hookDescription||v.reviewNote)};});
 const result={sources,tool:'google_flow.flow_generate',args:{project:'afircano-french-'+versions[0].sha256.slice(0,12),max_credits:0,scenes},totalMaximumCredits:cap*versions.length};
 fs.writeFileSync(file,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});return {...result,status:'plan_only',planFile:file,next:'Check included credits, call Flow once using these scenes (per-scene caps), wait, inspect each hook, then pass frenchHooks by adUrl to start_video. No automatic retries.'};
}
function refresh(v,h,root,hash){
 const p=checked(v,hash),q=info(h.file),seconds=cut(v);if(q.duration+0.05<seconds)throw Error('Flow hook is too short; do not stretch or regenerate automatically');
 const hookHash=hash(h.file);if(hookHash===v.sha256)throw Error('A newly generated hook is required');
 const out=path.join(root,'french-refresh-'+adId(v.adUrl)+'-'+hookHash.slice(0,12)+'.mp4');
 const w=Math.floor(p.v.width/2)*2,ht=Math.floor(p.v.height/2)*2;
 const fps=p.v.avg_frame_rate==='0/0'?'30':p.v.avg_frame_rate;
 // Preserve all body frames and the original audio timeline; only the first reviewed hook window changes.
 const filter=`[0:v]setpts=PTS-STARTPTS[body];[1:v]scale=${w}:${ht}:force_original_aspect_ratio=increase,crop=${w}:${ht},setsar=1,fps=${fps},setpts=PTS-STARTPTS[hook];[body][hook]overlay=0:0:enable='lt(t,${seconds})':eof_action=pass[out]`;
 const args=['-nostdin','-v','error','-y','-i',v.file,'-i',h.file,'-filter_complex',filter,'-map','[out]','-map','0:a?','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-map_metadata','-1','-map_chapters','-1','-movflags','+faststart'];
 // Preserve explicit ownership/attribution tags; remove incidental authoring/device/location tags only.
 for(const [k,val] of Object.entries(p.format.tags||{}))if(/^(copyright|artist|license|attribution)$/i.test(k))args.push('-metadata',k+'='+val);
 args.push(out);exec('ffmpeg',args);const actual=info(out);if(Math.abs(actual.duration-p.duration)>0.12||!!actual.audio!==!!p.audio)throw Error('Refreshed duration/audio verification failed');
 const result={...v,file:out,sourceFile:v.file,sourceSha256:v.sha256,sha256:hash(out),hookFile:h.file,hookSha256:hookHash,hookSeconds:seconds,hookReviewNote:h.reviewNote,mode:'french_hook_refresh'};
 fs.writeFileSync(out+'.provenance.json',JSON.stringify(result,null,2),{mode:0o600});return result;
}
function validate(versions,hooks,root,hash){if(versions.length!==hooks.length)throw Error('Supply one inspected Google Flow hook per French original via frenchHooks');if(!versions.length)return;const f=path.join(root,'french-hooks-plan.json');if(!fs.existsSync(f))throw Error('Call plan_french_hooks before generating/importing hooks');const saved=JSON.parse(fs.readFileSync(f));if(saved.sources.length!==versions.length)throw Error('French hook plan count changed');const ids=new Set();for(const v of versions){const h=hooks.find(h=>adId(h.adUrl)===adId(v.adUrl));if(!h||!saved.sources.some(s=>adId(s.adUrl)===adId(v.adUrl)&&s.sha256===v.sha256&&s.seconds===cut(v)))throw Error('Hook source mismatch');const sha=hash(h.file);if(ids.has(sha)||sha===v.sha256)throw Error('Each French original needs a separate new hook');ids.add(sha);checked(v,hash);if(info(h.file).duration+0.05<cut(v))throw Error('Flow hook shorter than replacement window');}}
module.exports={hookFile,plan,refresh,validate};
