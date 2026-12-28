#!/usr/bin/env node
import {readFileSync,existsSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
// Direct module imports, not index.mjs: cold CLI must not parse
// investigator/host/ml/app/selfhost to run one program.
import {validate} from "./validator.mjs";
import {narrate} from "./narrator.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
const USAGE="jerusalem [--run] <program-file> [--import-dir <dir>]\n"+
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
// Optional --import-dir <dir> after the program file (--run only).
let importDirFlag=null;
const rest=args.slice((runMode||doctorMode)?2:1);
if(rest.length){
  if(!runMode||rest[0]!=="--import-dir"||!rest[1]||rest.length>2)
    usageError("unexpected extra arguments");
  importDirFlag=rest[1];
}
let text;
try{text=readFileSync(file,"utf8");}
catch(e){console.error(`error: cannot read ${file}: ${e.code||e.message}`);
  process.exit(2);}
if(doctorMode){
  const {doctor}=await import("./doctor.mjs");
  const d=await doctor(text);
  console.log(JSON.stringify(d));
  // Doctor gates like validate/--run: exit 0 only when every check
  // passes, so CI/scripts can rely on the exit code.
  const checks=["format","lint","debug","lsp","completions","explain"];
  process.exit(checks.every(k=>d[k]===true)?0:1);
}
if(!runMode){
  const v=validate(text);
  if(v.verdict!=="PASS"){console.log("REPAIR:",v.reason);process.exit(1);}
  console.log("PASS");console.log(narrate(v.ast));
}else{
  // Import resolution: an explicit --import-dir wins. Otherwise the
  // first candidate directory that actually holds the program's
  // non-std imports: <program-dir>/lib (the shipped examples layout,
  // examples/lib/mathlib.jerusalem), <program-dir>, then packages/
  // (installed packages). Std imports always resolve from std/.
  const stdDir=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
  const imports=[...text.matchAll(/^[ \t]*IMPORT(?:\s+[!?>~&])?(?:\s+@[NKSJ])?\s*\[([a-z][a-z0-9_-]*)\]/gm)]
    .map(m=>m[1])
    .filter(name=>!existsSync(path.join(stdDir,`${name}.jerusalem`)));
  const programDir=path.dirname(path.resolve(file));
  const candidates=[path.join(programDir,"lib"),programDir,
    path.resolve("packages")];
  const importDir=importDirFlag||
    candidates.find(dir=>imports.length&&
      imports.every(name=>existsSync(path.join(dir,`${name}.jerusalem`))))||
    "packages";
  const r=await createRuntime({tools:demoTools,importDir}).run(text);
  console.log("STATUS:",r.status);
  for(const o of r.output||[])console.log("PRINT:",o);
  for(const x of r.results)console.log(`${x.tool}(${x.args.join(", ")}) = ${x.result}`);
  console.log("MEMORY:",JSON.stringify(r.memory));
  console.log("PROOF:",r.proof,"traceValid:",r.traceValid);
  if(r.reason)console.log("REASON:",r.reason);
  process.exit(r.status==="DONE"?0:1);
}
