'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const {spawn}=require('node:child_process');
const storeName=process.env.YOUCAN_STORE_NAME;
const HOST='https://seller-area.youcan.shop',FORM=HOST+'/admin/products/create?approved=1';
const port=Number(process.env.YOUCAN_CDP_PORT||9344);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid dedicated Chrome port');
const profile=path.resolve(process.env.YOUCAN_PROFILE||path.join(__dirname,'private','chrome'));
function login(){
 fs.mkdirSync(profile,{recursive:true,mode:0o700});
 const chrome=process.env.YOUCAN_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 const child=spawn(chrome,['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--no-first-run',HOST+'/admin'],{detached:true,stdio:'ignore'});child.unref();
 return {status:'LOGIN_WINDOW',instruction:'Sign in manually to your store in this dedicated Chrome window, then keep it open.'};
}
let browser;
async function context(){
 const req=require;
 if(!browser?.isConnected())browser=await req('playwright-core').chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:5000});
 const c=browser.contexts()[0];if(!c)throw Error('Dedicated browser not available');return c;
}
async function status(){
 try{const c=await context();const pages=c.pages();const p=pages.find(p=>p.url().startsWith(HOST+'/admin'));
 if(!p)return {ready:false,next:'Sign into YouCan in dedicated Chrome'};
 const title=await p.title();return {ready:Boolean(storeName&&title.toLowerCase().includes(storeName.toLowerCase())),title,next:Boolean(storeName&&title.toLowerCase().includes(storeName.toLowerCase()))?'Ready to upload':'Select the configured store manually'};
 }catch{return {ready:false,next:'Run node youcan-mcp/login.cjs and sign in once'}}
}
async function upload(files,root){
 const roles=['hero','benefits','use','offer'];
 const hashes=roles.map(k=>{
 const f=files[k];if(!path.isAbsolute(f)||!fs.statSync(f).isFile()||! /\.(png|jpe?g|webp)$/i.test(f)||fs.statSync(f).size>20*1024*1024)throw Error('Expected existing PNG/JPEG/WebP under 20MB for '+k);
 return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 });
 if(new Set(hashes).size!==4)throw Error('Four distinct files required');
 const names=roles.map(k=>path.basename(files[k],path.extname(files[k])));
 if(new Set(names).size!==4)throw Error('Use distinct basenames (hero, benefits, use, offer)');
 const key=crypto.createHash('sha256').update(hashes.join(':')).digest('hex');
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 const receipt=path.join(root,key+'.json');
 if(fs.existsSync(receipt)){const previous=JSON.parse(fs.readFileSync(receipt));if(previous.images)return previous;throw Error('Previous upload outcome uncertain. Inspect YouCan image library before retrying. Receipt '+receipt)}
 if(!(await status()).ready)throw Error('Open dedicated Chrome and sign into your configured store first');
 const c=await context(),p=await c.newPage();
 await p.goto(FORM,{waitUntil:'domcontentloaded'});
 await p.getByPlaceholder('Name ( Ex: blue summer shirt.. )').waitFor({timeout:20000});
 if(!(await p.title()).toLowerCase().includes(storeName.toLowerCase()))throw Error('Wrong seller account');
 // File chooser is part of the normal seller image-library UI.
 const open=p.getByRole('button',{name:/Choose from library/});
 await open.click();
 await p.getByRole('heading',{name:'Upload images'}).waitFor();
 const record={status:'UPLOADING',key,files,images:null};
 fs.writeFileSync(receipt,JSON.stringify(record),{flag:'wx',mode:0o600});
 try{
 const picker=p.waitForEvent('filechooser',{timeout:15000});
 await p.getByRole('button',{name:'Choose files'}).click();
 await (await picker).setFiles(roles.map(k=>files[k]));
 // Check the actual visible product form image cards. Preserve source order only
 // if the UI exposes each expected unique filename; otherwise return for reconciliation.
 await p.waitForFunction(({names})=>names.every(n=>Array.from(document.images).some(i=>i.currentSrc.includes(n)&&i.currentSrc.startsWith('https://assets.youcan.shop/'))),{names},{timeout:45000});
 const src=await p.locator('img').evaluateAll((els,names)=>names.map(n=>[...new Set(els.map(e=>e.currentSrc).filter(u=>u.startsWith('https://assets.youcan.shop/')&&u.includes(n)))]),names);
 if(src.some(x=>x.length!==1)||new Set(src.flat()).size!==4)throw Error('Could not unambiguously match uploaded files');
 const result={status:'UPLOADED',key,images:Object.fromEntries(roles.map((k,i)=>[k,src[i][0]]))};
 fs.writeFileSync(receipt,JSON.stringify(result),{mode:0o600});return result;
 }catch(e){throw Error('Upload may have happened; inspect the dedicated product form/image library. '+String(e.message).slice(0,300))}
}
module.exports={login,status,upload};
