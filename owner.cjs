#!/usr/bin/env node
'use strict';
const path=require('node:path'),readline=require('node:readline/promises'),{Engine}=require('./core.cjs');
const engine=new Engine(path.resolve(process.env.AFIRCANO_DB||path.join(__dirname,'data','afircano.sqlite')));
(async()=>{
 const [command,id,revision,...reason]=process.argv.slice(2);
 if(command==='list'){console.log(JSON.stringify(engine.stats(100),null,2));return;}
 if(command==='inspect'){console.log(JSON.stringify(engine.view(id,true),null,2));return;}
 if(!['approve','reject'].includes(command)||!id||!/^\d+$/.test(revision||'')||!reason.length)throw Error('Usage: owner.cjs list | inspect ID | approve/reject ID REVISION "reason"');
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Run approval in your interactive terminal.');
 const item=engine.view(id,true);console.log(JSON.stringify(item,null,2));
 const rl=readline.createInterface({input:process.stdin,output:process.stdout});
 let response;try{response=await rl.question('Type '+command.toUpperCase()+' to confirm decision: ');}finally{rl.close();}
 if(response!==command.toUpperCase())throw Error('Decision cancelled.');
 console.log(JSON.stringify(engine.review(id,Number(revision),'local-owner',command,reason.join(' ')),null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
