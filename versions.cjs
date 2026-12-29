'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {z,str}=require('./schema.cjs'),{adId}=require('./core.cjs');
const version=z.object({adUrl:z.string().url().refine(v=>!!adId(v),'Exact Facebook Ad Library ID required'),file:z.string().refine(path.isAbsolute),language:z.enum(['fr','en']),exactProduct:z.boolean(),rightsNote:str,reviewNote:str,creativeKey:str.optional(),hookDescription:str.optional(),hookSeconds:z.number().int().min(3).max(5).optional()}).strict();
function plan(versions,probe,hash){
 const seen=new Set(),keys=new Set(),ids=new Set(),pool=[];
 for(const v of versions){
  if(!v.exactProduct)continue;
  probe(v.file);
  const sha256=hash(v.file),id=adId(v.adUrl);
  if(seen.has(sha256)||ids.has(id)||v.creativeKey&&keys.has(v.language+':'+v.creativeKey))continue;
  seen.add(sha256);ids.add(id);if(v.creativeKey)keys.add(v.language+':'+v.creativeKey);
  pool.push({...v,sha256});
 }
 const originals=pool.filter(v=>v.language==='fr').slice(0,2);
 return {pool,originals,newAngles:2-originals.length};
}
function describe(p){
 return {...(p.saturation?{saturation:p.saturation}:{}),keepFrench:p.originals.map(v=>v.file),refreshFrenchHooks:p.originals.map(v=>({adUrl:v.adUrl,file:v.file,seconds:v.hookSeconds||3})),newFrenchAngles:p.newAngles,distinctVideos:p.pool.length,next:!p.pool.length?'Find exact authorized product footage.':p.originals.length?'Call plan_french_hooks; generate only the same-concept opening(s) in Flow. Pass inspected frenchHooks and '+p.newAngles+' new French angle brief(s) to start_video. Preserve original French audio and body.':'Create two distinct French angles from English footage.'};
}
function segments(v,root){
 const dir=path.join(root,'shots-'+v.sha256),marker=path.join(dir,'ready.json');
 if(fs.existsSync(marker)){const list=JSON.parse(fs.readFileSync(marker));if(list.every(f=>fs.existsSync(f)))return list;}
 fs.mkdirSync(dir,{recursive:true});
 const r=spawnSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-y','-i',v.file,'-map','0:v:0','-an','-vf','fps=30','-c:v','libx264','-preset','veryfast','-crf','17','-bf','0','-g','75','-sc_threshold','0','-f','segment','-segment_time','2.5','-segment_time_delta','0.02','-reset_timestamps','1',path.join(dir,'shot-%05d.mp4')],{timeout:120000});
 if(r.status!==0)throw Error('Could not prepare the authorized ad footage');
 const list=fs.readdirSync(dir).filter(f=>/^shot-\d+\.mp4$/.test(f)).sort().map(f=>path.join(dir,f));
 if(list.length<2)throw Error('Need another usable shot for a distinct opening');
 fs.writeFileSync(marker,JSON.stringify(list));return list;
}
function prepare(p,briefs,root,hash){
 if(!p.pool.length)throw Error('No exact product match');
 if(briefs.length!==p.newAngles)throw Error('Expected '+p.newAngles+' new French angles after preserving originals');
 for(const v of p.pool)if(hash(v.file)!==v.sha256)throw Error('Reviewed file changed. Inspect it again.');
 const fr=p.pool.filter(v=>v.language==='fr'),en=p.pool.filter(v=>v.language==='en');
 const sources=p.saturation?.similar!=null&&fr.length?fr:[...en,...fr];
 return briefs.map((b,i)=>{
  const v=sources[i%sources.length];
  if(b.footage?.length){
   if(!b.source||!b.rightsNote)throw Error('Document source and rights for manually selected footage');
   return b;
  }
  const shots=segments(v,root);
  const offset=v.language==='fr'?(Math.max(1,Math.floor(shots.length/2))+i)%shots.length:i?Math.floor(shots.length/2):0;
  return {...b,source:{origin:'facebook_ad_library',adUrl:v.adUrl,reviewNote:v.reviewNote},rightsNote:v.rightsNote,footage:[...shots.slice(offset),...shots.slice(0,offset)]};
 });
}
module.exports={version,plan,describe,prepare};
