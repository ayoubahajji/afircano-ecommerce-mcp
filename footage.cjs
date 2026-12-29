'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {z,str}=require('./schema.cjs');
const {adId,ageDays,policy}=require('./core.cjs');
const source=z.object({adUrl:z.string().url().optional(),origin:z.enum(['facebook_ad_library','owned','supplier','licensed']),reviewNote:str,fallbackReason:str.optional()}).strict();
const purpose=z.enum(['stronger_hook','missing_insert']);
const insert=z.object({file:z.string().refine(path.isAbsolute),purpose,reason:str}).strict();
function ads(c){
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return (c.ads||[]).filter(a=>adId(a.url)&&a.exactProduct&&a.video&&a.active&&ageDays(a.launchDate,day)>=0&&ageDays(a.launchDate,day)<policy.freshAdDaysExclusive&&a.evidence?.attestedBy&&a.evidence.note&&ageDays(a.evidence.checkedOn,day)>=0&&ageDays(a.evidence.checkedOn,day)<=30).sort((a,b)=>b.launchDate.localeCompare(a.launchDate));
}
function lookup(c,storeName,db){
 const links=ads(c).map(a=>a.url);
 const names=new Set();
 if(storeName)names.add(storeName);
 for(const a of c.ads||[]){
  const row=db?.prepare('SELECT advertiser FROM ad_observations WHERE ad_id=? ORDER BY observed_on DESC LIMIT 1').get(adId(a.url));
  if(row?.advertiser)names.add(row.advertiser);
 }
 for(const link of [c.sourceNote?.match(/https?:\/\/[^\s|]+/)?.[0],...(c.ads||[]).map(a=>a.landingPageUrl)]){
  try{const host=new URL(link).hostname.replace(/^www\./,'');if(!/(^|\.)(facebook|alibaba)\.com$/.test(host))names.add(host.split('.')[0]);}catch{}
 }
 const url=(country,q)=>'https://www.facebook.com/ads/library/?'+new URLSearchParams({country,active_status:'active',ad_type:'all',media_type:'video',q,search_type:'keyword_unordered'});
 const stores=[...names].slice(0,4);
 return {priority:'facebook_ad_library',stores,search:(stores.length?stores:[c.name]).flatMap(q=>['FR','US'].map(m=>url(m,q))),ads:links,flow:'off_by_default',next:'Search store first, verify advertiser and exact SKU visually. Review language and reuse rights. Register distinct authorized videos via footage(versions). Check destination saturation. Use plan_french_hooks for each authorized French original, preserving body and French audio; generate only missing French angles.'};
}
function check(c,s){
 const v=source.parse(s);
 if(v.origin==='facebook_ad_library'&&!ads(c).some(a=>adId(a.url)===adId(v.adUrl))&&!c.reviewedAds?.some(a=>adId(a.adUrl)===adId(v.adUrl)))throw Error('Review a current exact-product Facebook Ad Library video from this candidate first');
 if(v.origin!=='facebook_ad_library'&&!v.fallbackReason)throw Error('Explain why reviewed Facebook footage could not be used');
 return v;
}
function validate(c,angles){
 if(angles.filter(a=>a.flowInsert).length>1)throw Error('Only one optional Flow insert across the two angles');
 for(const a of angles){
  check(c,a.source);
  if(!a.rightsNote?.trim()||!a.footage?.length)throw Error('Real product footage and documented usage rights required');
  if(a.flowInsert){
   const extra=insert.parse(a.flowInsert);
   if(angles.some(b=>b.footage.some(f=>path.resolve(f)===extra.file)))throw Error('Flow cannot substitute for real product footage');
  }
 }
}
function compose(a,folder){
 if(!a.flowInsert)return a.footage;
 const extra=a.flowInsert,files=[];
 // Cutline consumes 2.5s per input. Split the insert so the second half is retained.
 const dir=fs.mkdtempSync(path.join(folder,'insert-'));
 for(let i=0;i<2;i++){
  const f=path.join(dir,i+'.mp4');
  const r=spawnSync(process.env.FFMPEG_PATH||'ffmpeg',['-nostdin','-v','error','-ss',String(i*2.5),'-i',extra.file,'-t','2.5','-an','-map','0:v:0','-c:v','libx264','-pix_fmt','yuv420p',f],{timeout:30000});
  if(r.status!==0||!fs.existsSync(f)||!fs.statSync(f).size)throw Error('Unreadable Flow insert');
  const q=spawnSync(process.env.FFPROBE_PATH||'ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',f],{encoding:'utf8',timeout:10000});
  if(q.status!==0||!(Number(q.stdout)>=2.4))throw Error('Supply a complete five-second Flow clip');
  files.push(f);
 }
 const order=[...a.footage];order.splice(extra.purpose==='stronger_hook'?0:1,0,...files);return order;
}
module.exports={source,purpose,insert,lookup,check,validate,compose};
