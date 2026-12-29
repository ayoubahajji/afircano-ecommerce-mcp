'use strict';
const {z}=require('./schema.cjs');
const {adId,validDate,ageDays}=require('./core.cjs');
const tag=z.string().trim().min(1).max(120).regex(/[\p{L}\p{N}]/u);
const concept={hook:tag,demo:tag,angle:tag,creativeKey:tag.optional()};
const survey=z.object({
 status:z.enum(['complete','partial','blocked']),checkedOn:z.string().refine(validDate),
 queries:z.array(tag).min(1).max(20),reference:z.object(concept).strict().optional(),
 alternatives:z.array(tag).max(10).optional(),
 ads:z.array(z.object({...concept,advertiser:tag,adUrl:z.string().url().refine(x=>!!adId(x)),
 exactProduct:z.literal(true),active:z.literal(true),video:z.literal(true)}).strict()).max(200)
}).strict().refine(s=>s.status!=='complete'||!!s.reference,'Supply the source concept for a complete search');
const norm=x=>x.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:process.env.AFIRCANO_TIMEZONE||'UTC'});
const labels=['hook','demo','angle'];
function analyze(s,country,now=today()){
 const reason=!s?'unsearched':ageDays(s.checkedOn,now)>7?'stale':ageDays(s.checkedOn,now)<0?'future':s.status;
 if(reason!=='complete')return {country,level:'unknown',reason,similar:null,...(s&&{checkedOn:s.checkedOn})};
 const ids=new Set(),seen=new Set(),stores=new Set(),angles=new Set(),matches=new Set();
 const counts={hook:0,demo:0,angle:0};
 for(const a of s.ads){
  const id=adId(a.adUrl),store=norm(a.advertiser);
  const key=JSON.stringify([store,a.creativeKey?norm(a.creativeKey):labels.map(k=>norm(a[k]))]);
  if(ids.has(id))continue;
  ids.add(id);
  if(seen.has(key))continue;
  seen.add(key);stores.add(store);angles.add(norm(a.angle));
  const same=labels.filter(k=>norm(a[k])===norm(s.reference[k]));
  for(const k of same)counts[k]++;
  if(same.length>=2||(a.creativeKey&&s.reference.creativeKey&&norm(a.creativeKey)===norm(s.reference.creativeKey)))matches.add(key);
 }
 const n=matches.size;
 return {country,checkedOn:s.checkedOn,level:n>=8?'crowded':n>=4?'high':n?'moderate':'low',
 similar:n,observed:seen.size,advertisers:stores.size,matchingTags:counts,
 unobservedAngles:(s.alternatives||[]).filter(x=>!angles.has(norm(x))).slice(0,3),
 brief:'Fresh 3–5s moving hook, real demo, local French narration, reordered shots and COD close if offered.',
 strategy:n>=8?'Try an unobserved use case or reconsider the offer. Draft two new angles.':
 n>=4?'Two new angles with different problems and openings. Keep real demo proof.':
 n?'Keep one available French control. Replace opening, narration and scene order for challengers.':
 'One available French control plus a fresh challenger. No similar edits observed.'};
}
function init(db){
 db.exec('CREATE TABLE IF NOT EXISTS creative_surveys(candidate_id TEXT,revision INTEGER,country TEXT,survey TEXT NOT NULL,PRIMARY KEY(candidate_id,revision,country))');
}
function read(db,r,country='CI',input){
 const args=[r.id,r.revision,country];
 const old=db.prepare('SELECT survey FROM creative_surveys WHERE candidate_id=? AND revision=? AND country=?').get(...args);
 let s=old&&JSON.parse(old.survey);
 if(input){
  const next=survey.parse(input);
  if(ageDays(next.checkedOn,today())<0||s&&next.checkedOn<s.checkedOn)throw Error('Invalid future or older survey date');
  db.prepare('INSERT OR REPLACE INTO creative_surveys VALUES(?,?,?,?)').run(...args,JSON.stringify(next));
  s=next;
 }
 return analyze(s,country);
}
function adapt(p,d){
 if(!p)return null;
 const originals=p.originals.slice(0,d.similar===null?2:d.similar>=4?0:1);
 return {...p,originals,newAngles:2-originals.length,saturation:d};
}
function links(d,c,stores){
 return [...new Set([c.name,...stores])].map(q=>'https://www.facebook.com/ads/library/?'+new URLSearchParams({country:d.country,active_status:'active',ad_type:'all',media_type:'video',q,search_type:'keyword_unordered'}));
}
module.exports={survey,init,read,adapt,links,analyze};
