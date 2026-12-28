'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
function resolveRuntime(){
 const bundled=path.join(__dirname,'vendor','cutline-runtime');
 const installed=path.join(os.homedir(),'Library/Application Support/Cutline Studio MCP/runtime');
 const runtime=path.resolve(process.env.CUTLINE_RUNTIME||bundled);
 if(!fs.existsSync(path.join(runtime,'package.json'))||!fs.existsSync(path.join(runtime,'mcp','tools.cjs')))
  throw Error('Cutline runtime not found at '+runtime+'. Run npm install from a complete AFIRCANO clone (includes vendor/cutline-runtime), or set CUTLINE_RUNTIME to a valid compatible installed runtime.');
 // Desktop backend is only an explicit override; bundled runtime works on another computer.
 return {runtime,source:process.env.CUTLINE_RUNTIME?'configured':'bundled',installedRuntimeAvailable:fs.existsSync(path.join(installed,'mcp','tools.cjs'))};
}
module.exports={resolveRuntime};
