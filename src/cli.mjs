#!/usr/bin/env node
import {readFileSync} from "node:fs";
import {validate,narrate,createRuntime,demoTools,doctor} from "./index.mjs";
const args=process.argv.slice(2);
if(args[0]==="--help"||args[0]==="-h"||!args[0]){console.log("jerusalem [--run] <program-file>\ntools: format lint debug lsp completions explain (library API)\ndoctor: jerusalem --doctor <program-file>\nexample: jerusalem --run examples/first-user.jerusalem");process.exit(0);}
const runMode=args[0]==="--run";const doctorMode=args[0]==="--doctor";
const file=(runMode||doctorMode)?args[1]:args[0];
if(!file){console.error("usage: node src/cli.mjs [--run] <program-file>");process.exit(2);}
const text=readFileSync(file,"utf8");if(doctorMode){console.log(JSON.stringify(doctor(text)));process.exit(0);}
if(!runMode){
  const v=validate(text);
  if(v.verdict!=="PASS"){console.log("REPAIR:",v.reason);process.exit(1);}
  console.log("PASS"); console.log(narrate(v.ast));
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
