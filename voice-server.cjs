#!/usr/bin/env node
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {createRequire}=require('node:module');
const req=require;
const {chromium}=req('playwright-core');
const {McpServer}=req('@modelcontextprotocol/sdk/server/mcp.js');
const {StdioServerTransport}=req('@modelcontextprotocol/sdk/server/stdio.js');
const {z}=req('zod');
const URL='https://aistudio.google.com/generate-speech';
const host='https://aistudio.google.com';
const port=Number(process.env.FLOW_MCP_CDP_PORT||9333);
if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid dedicated Flow port');
const output=path.resolve(process.env.GOOGLE_VOICE_OUTPUT||path.join(os.homedir(),'flow-mcp-out','voice'));
let browser, busy=false;
async function context(){
  if(!browser?.isConnected()){
    try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:8000});}catch(e){throw Error('Cannot reach dedicated Flow Chrome on localhost:'+port+'. Keep its window open and run from the registered Codex MCP; '+String(e.message).split('\n')[0]);}
  }
  const c=browser.contexts()[0];
  if(!c||!c.pages().some(p=>p.url().startsWith('https://flow.google.com/'))) throw Error('Open your dedicated Flow Chrome window with a Flow project first.');
  return c;
}
const say=(p,n)=>p.getByRole('button',{name:n,exact:true});
function speechPage(p){return p.url().startsWith(host+'/generate-speech')}
async function openPage(c){
  const p=await c.newPage();
  await p.goto(URL,{waitUntil:'domcontentloaded',timeout:30000});
  await p.getByText(/Turn text into natural-sounding speech|No API key selected/).first().waitFor({timeout:30000}).catch(()=>{});
  return p;
}
async function prepareDialog(p){
  if(!speechPage(p))return;
  const create=say(p,'Create new dialog');
  const textbox=p.getByRole('textbox',{name:'Speech block text'});
  await create.or(textbox).first().waitFor({timeout:25000}).catch(()=>{});
  if(await create.isVisible().catch(()=>false))await create.click({timeout:15000});
  await textbox.first().waitFor({timeout:15000}).catch(()=>{});
}
async function pageStatus(p){
  if(!speechPage(p))return {ready:false,hint:'Sign into Google manually in the dedicated Chrome window; reopen AI Studio speech.'};
  // The key indicator is an icon-only button in some AI Studio layouts.
  // Match its accessible label/title, not only visible text.
  const indicator=p.getByText('No API key selected',{exact:true})
    .or(p.getByRole('button',{name:/no api key selected/i}))
    .or(p.getByRole('combobox',{name:/no api key selected/i}))
    .or(p.getByLabel(/no api key selected/i))
    .or(p.locator('[title*="No API key selected" i],[aria-label*="No API key selected" i]'));
  const noKey=await indicator.count()>0;
  const login=await p.getByRole('button',{name:/Google Account:/}).count()>0;
  const dialog=await p.getByRole('textbox',{name:'Speech block text'}).count()>0;
  return {ready:noKey&&login&&dialog,signedIn:login,noApiKeySelected:noKey,dialogOpen:dialog,defaultModel:'Google AI Studio current speech model',hint:noKey&&login&&dialog?undefined:'Open Create new dialog and check the crossed-key button tooltip says No API key selected. This MCP will never select a key or enable billing.'};
}
async function status(){
  if(busy)return {ready:false,busy:true};
  const c=await context();
  const p=c.pages().find(speechPage)||await openPage(c);
  await prepareDialog(p);
  return {...await pageStatus(p),outputDirectory:output,busy:false};
}
function wavInfo(b){
  if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')throw Error('Downloaded file is not a valid RIFF WAV');
  let byteRate=0,data=0;
  for(let i=12;i+8<=b.length;){
    const n=b.readUInt32LE(i+4),end=i+8+n;
    if(end>b.length)throw Error('Truncated WAV');
    const tag=b.toString('ascii',i,i+4);
    if(tag==='fmt '&&n>=16) byteRate=b.readUInt32LE(i+16);
    if(tag==='data')data+=n;
    i=end+(n%2);
  }
  if(!byteRate||!data)throw Error('WAV has no audio data');
  return {bytes:b.length,durationSeconds:Math.round(data/byteRate*100)/100};
}
async function generate({script,name,allowGeneration}){
  if(!allowGeneration)throw Error('Explicit generation authorization required.');
  if(busy)throw Error('Another voice job is running.');
  busy=true;
  let p,keep=false,temp;
  try{
    const c=await context();
    p=await openPage(c);
    await prepareDialog(p);
    const st=await pageStatus(p);
    if(!st.ready){keep=true;throw Error(st.hint);}
    const entry=p.getByRole('textbox',{name:'Speech block text'});
    await entry.waitFor({timeout:15000});
    await entry.fill(script,{timeout:15000});
    const run=say(p,'Run');
    if(!speechPage(p)||!(await pageStatus(p)).ready)throw Error('Refusing to run outside the signed-in, no-key AI Studio speech page.');
    await run.click({timeout:15000});
    const download=say(p,'Download');
    await download.waitFor({timeout:120000});
    // Locator click auto-waits until the actual download control is enabled.
    await fs.mkdir(output,{recursive:true});
    const final=path.join(output,name+'-'+crypto.randomUUID().slice(0,8)+'.wav');
    temp=final+'.part';
    const [file]=await Promise.all([p.waitForEvent('download',{timeout:125000}),download.click({timeout:120000})]);
    await file.saveAs(temp);
    const info=wavInfo(await fs.readFile(temp));
    await fs.rename(temp,final);
    temp=null;
    return {status:'complete',file:final,...info,source:'google_ai_voice',authentication:'signed-in browser, no API key selected'};
  }finally{
    if(temp)await fs.unlink(temp).catch(()=>{});
    if(p&&!keep)await p.close().catch(()=>{});
    busy=false;
  }
}
const mcp=new McpServer({name:'google-voice-mcp',version:'0.1.0'},{instructions:'Generate speech only in the signed-in AI Studio public UI using the dedicated Google Flow Chrome session. No API keys, billing changes, cookie extraction, or fallback provider. First call voice_status; use voice_generate only for an approved script. A generation may count against Google usage limits. The returned WAV path can feed Cutline Fast.'});
function register(name,description,fields,fn){
  mcp.registerTool(name,{description,inputSchema:fields},async a=>{
    try{const result=await fn(z.object(fields).strict().parse(a));return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};}
    catch(e){return {isError:true,content:[{type:'text',text:String(e.message||e)}]};}
  });
}
register('voice_status','Check signed-in Google AI Studio speech and no-key availability in dedicated Flow Chrome; opens AI Studio if needed, no generation.',{},status);
register('voice_generate','Generate one speech WAV with the default Google AI Studio voice; no API key or billing changes. French or other natural-language scripts. Returns compact local path and audio duration; explicit authorization required.',{script:z.string().trim().min(1).max(3000),name:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),allowGeneration:z.literal(true)},generate);
if(require.main===module)mcp.connect(new StdioServerTransport()).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={wavInfo,status,generate};
