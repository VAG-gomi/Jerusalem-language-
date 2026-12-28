#!/usr/bin/env node
import {readFileSync} from "node:fs";
import {validate,narrate,createRuntime,demoTools,doctor} from "./index.mjs";
const USAGE="jerusalem [--run] <program-file>\n"+
  "tools: format lint debug lsp completions explain (library API)\n"+
  "doctor: jerusalem --doctor <program-file>\n"+
  "example: jerusalem --run examples/first-user.jerusalem";
const args=process.argv.slice(2);
const usageError=message=>{
  console.error(`error: ${message}\nusage: ${USAGE}`);process.exit(2);};
if(args[0]==="--help"||args[0]==="-h"||!args[0]){
  if(args.length>1)usageError("unexpected extra arguments");
  console.log(USAGE);process.exit(0);}
const runMode=args[0]==="--run",doctorMode=args[0]==="--doctor";
if(args[0].startsWith("-")&&!runMode&&!doctorMode)
  usageError(`unknown option ${args[0]}`);
const file=(runMode||doctorMode)?args[1]:args[0];
if(!file)usageError(`missing program file after ${args[0]}`);
if(args.length>((runMode||doctorMode)?2:1))
  usageError("unexpected extra arguments");
let text;
try{text=readFileSync(file,"utf8");}
catch(e){console.error(`error: cannot read ${file}: ${e.code||e.message}`);
  process.exit(2);}
if(doctorMode){console.log(JSON.stringify(doctor(text)));process.exit(0);}
if(!runMode){
  const v=validate(text);
  if(v.verdict!=="PASS"){console.log("REPAIR:",v.reason);process.exit(1);}
  console.log("PASS");console.log(narrate(v.ast));
}else{
  const r=await createRuntime({tools:demoTools,importDir:"packages"}).run(text);
  console.log("STATUS:",r.status);
  for(const o of r.output||[])console.log("PRINT:",o);
  for(const x of r.results)console.log(`${x.tool}(${x.args.join(", ")}) = ${x.result}`);
  console.log("MEMORY:",JSON.stringify(r.memory));
  console.log("PROOF:",r.proof,"traceValid:",r.traceValid);
  if(r.reason)console.log("REASON:",r.reason);
  process.exit(r.status==="DONE"?0:1);
}
