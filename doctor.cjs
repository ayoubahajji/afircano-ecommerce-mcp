#!/usr/bin/env node
'use strict';
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {createRequire}=require('node:module');
const report={node:process.version,coreReady:false,cutlineReady:false,automaticCaptionsReady:false,checks:{}};
const command=(bin,args)=>{try{const r=spawnSync(bin,args,{encoding:'utf8',timeout:12000,windowsHide:true});return r.status===0;}catch{return false;}};
report.checks.node=Number(process.versions.node.split('.')[0])>=22;
try{require('zod');require('@modelcontextprotocol/sdk/server/mcp.js');require('node:sqlite');report.checks.coreDependencies=true;}catch(e){report.checks.coreDependencies=false;report.coreError=e.message;}
report.coreReady=report.checks.node&&report.checks.coreDependencies;
try{
 const {runtime,source}=require('./cutline-runtime.cjs').resolveRuntime();report.runtime=runtime;report.runtimeSource=source;
 const req=createRequire(path.join(runtime,'package.json'));
 req('@napi-rs/canvas');req(path.join(runtime,'mcp/tools.cjs')).createTools();report.checks.runtime=true;
 const media=req(path.join(runtime,'mcp/media.cjs'));
 const ffmpeg=media.FFMPEG;
 report.checks.ffmpeg=command(ffmpeg,['-version']);
 // Actual worker probes Python environment and optional local Whisper.
 const python=process.env.CUTLINE_PYTHON||(process.platform==='darwin'?'/usr/bin/python3':'python3');
 const r=spawnSync(python,[path.join(runtime,'mcp','media_worker.py')],{encoding:'utf8',input:JSON.stringify({action:'capabilities'}),timeout:15000,env:{...process.env,CUTLINE_FFMPEG_BINARY:ffmpeg}});
 report.checks.pythonWorker=r.status===0;
 if(r.status===0){const info=JSON.parse(r.stdout);report.automaticCaptionsReady=Boolean(info.transcription);}
 report.cutlineReady=report.checks.runtime&&report.checks.ffmpeg&&report.checks.pythonWorker;
}catch(e){report.checks.runtime=false;report.cutlineError=e.message;}
report.next=[];
if(!report.coreReady||!report.checks.runtime)report.next.push('Run npm install in the cloned repository using a supported Node version; ensure vendor/cutline-runtime is included.');
if(!report.checks.ffmpeg||!report.checks.pythonWorker)report.next.push('Install Python 3 and FFmpeg on PATH (macOS: brew install ffmpeg python; Linux: apt install ffmpeg python3). On Windows use Python 3 and FFmpeg installers, then set CUTLINE_PYTHON/CUTLINE_FFMPEG_BINARY if needed.');
if(!report.automaticCaptionsReady)report.next.push('Automatic captions need a compatible local whisper-cli binary and model (CUTLINE_WHISPER_BINARY and CUTLINE_WHISPER_MODEL). Or provide synchronized SRT/VTT; basic editing/rendering does not need Whisper.');
console.log(JSON.stringify(report,null,2));
process.exitCode=report.coreReady&&report.cutlineReady?0:1;
