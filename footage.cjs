'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {z,str}=require('./schema.cjs');
const {adId,ageDays,policy}=require('./core.cjs');
const source=z.object({adUrl:z.string().url().optional(),origin:z.enum(['facebook_ad_library','owned','supplier','licensed']),reviewNote:str,fallbackReason:str.optional()}).strict();
const purpose=z.enum(['stronger_hook','missing_insert']);
const insert=z.object({file:z.string().refine(path.isAbsolute),purpose,reason:str,duration:z.number().min(0.5).max(15).default(5)}).strict();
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
 return {priority:'facebook_ad_library',stores,search:(stores.length?stores:[c.name]).flatMap(q=>['FR','US'].map(m=>url(m,q))),ads:links,flow:'off_by_default',next:'Search store first, verify advertiser and exact SKU visually. Review language and record source provenance. Register distinct usable videos via footage(versions); for unverified third-party references, select a permitted or original replacement for commercial deliverables. Check destination saturation. Use plan_french_hooks for each authorized French original, preserving body and French audio; generate only missing French angles.'};
}
function check(c,s){
 const v=source.parse(s);
 if(v.origin==='facebook_ad_library'&&!ads(c).some(a=>adId(a.url)===adId(v.adUrl))&&!c.reviewedAds?.some(a=>adId(a.adUrl)===adId(v.adUrl)))throw Error('Review a current exact-product Facebook Ad Library video from this candidate first');
 if(v.origin!=='facebook_ad_library'&&!v.fallbackReason)throw Error('Explain why reviewed Facebook footage could not be used');
 return v;
}
function sourceNote(s,provided){return provided?.trim()||("Source: "+s.origin+". "+s.reviewNote+"; no additional permission claimed.");}
function validate(c,angles){
 for(const a of angles){
  check(c,a.source);
  if(!a.footage?.length)throw Error('Real product footage required');
  a.rightsNote=sourceNote(a.source,a.rightsNote);
  for(const extra of inserts(a).map(x=>insert.parse(x))){
   if(angles.some(b=>b.footage.some(f=>path.resolve(f)===extra.file)))throw Error('Flow cannot substitute for real product footage');
  }
 }
}
function inserts(a){return [...(a.flowInsert?[a.flowInsert]:[]),...(a.flowInserts||[])];}
function compose(a){
 const footage=[...a.footage],footageRanges=a.footageRanges?[...a.footageRanges]:footage.map(()=>null);
 let opening=0,after=1;for(const extra of inserts(a)){const i=extra.purpose==='stronger_hook'?opening:Math.min(footage.length,opening+after),ranges=[];for(let t=0;t<(extra.duration||5)-.001;t+=2.5)ranges.push({in:t,duration:Math.min(2.5,(extra.duration||5)-t)});footage.splice(i,0,...ranges.map(()=>extra.file));footageRanges.splice(i,0,...ranges);if(extra.purpose==='stronger_hook')opening+=ranges.length;else after+=ranges.length;}
 return {footage,...(footageRanges.some(Boolean)?{footageRanges}:{})};
}
module.exports={source,sourceNote,purpose,insert,lookup,check,validate,compose,inserts};
