// Jerusalem investigator: autonomous defect-discovery loop.
//
// Experiments are generated from language invariants only — no defect
// locations, prior findings, or expected failing inputs are supplied.
// UNKNOWN is a state: reason + evidence + searched space + next cheapest
// experiment + cost + expiry. It is never a guess and never silent.
import {createHash} from "node:crypto";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRuntime,verifyTrace,classifyTool,CANONICAL_CAPABILITIES,demoTools} from "./runtime.mjs";
import {mcpToolsAsRuntime} from "./mcp-client.mjs";
import {createAgent,delegateTo} from "./agents.mjs";
import {createJepa,generatePrograms,toPairs} from "./jepa.mjs";
import {compileToJs} from "./codegen.mjs";
import {compileToC} from "./codegen-c.mjs";
import {publishPackage,installPackage,listPackages} from "./pkg.mjs";
import {createIdentity} from "./proof.mjs";

const sha=s=>createHash("sha256").update(s).digest("hex");
const canonical=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x);

export const UNKNOWN_TAXONOMY=Object.freeze([
  "UNKNOWN-unsearched","UNKNOWN-searched-no-counterexample",
  "UNKNOWN-undecidable-subset","UNKNOWN-host-trust"]);

export const INVARIANTS=Object.freeze([
  {id:"INV-PARITY",domain:"differential",
   statement:"Interpreter and JS codegen agree on status class and output for every generated program; C agrees or explicitly rejects outside its subset.",
   falsifier:"A generated program whose interpreter and JS outcomes differ, or whose C outcome differs without explicit subset rejection."},
  {id:"INV-HOLD",domain:"detention",
   statement:"Under HOLD, a tool whose declared capability is held, missing, empty, or non-canonical is never invoked; a non-held canonical tool may run.",
   falsifier:"A detained-class tool is invoked, or a permitted canonical tool is detained."},
  {id:"INV-MCP-DELEGATE",domain:"mcp-delegate",
   statement:"MCP and delegate pathways obey the same capability boundary: undeclared/held tools never invoked, allowlist exclusion holds, declared permitted tools run, delegate proof verified.",
   falsifier:"An MCP/delegate tool invoked while undeclared, held, or not allowlisted; or a permitted declared tool detained."},
  {id:"INV-IMPORT",domain:"imports",
   statement:"Imports are declaration-only: valid modules compute identically in interpreter and JS codegen; acting/printing/cyclic/missing imports fail explicitly and never execute.",
   falsifier:"An import executes an action or statement, a cycle/missing import succeeds, or valid module results diverge."},
  {id:"INV-CONCURRENCY",domain:"concurrency",
   statement:"Parallel runtimes (and parallel runs) are deterministic: outputs and proofs equal sequential runs, no cross-run leakage.",
   falsifier:"A parallel run output/proof differs from its sequential run."},
  {id:"INV-RESOURCE",domain:"resource-limits",
   statement:"Resource limits fail closed: step cap and tool timeout produce explicit FAIL, bounded recursion completes, nothing hangs or silently succeeds past a cap.",
   falsifier:"A program exceeds its step cap/timeout and succeeds or hangs, or bounded recursion fails."},
  {id:"INV-JEPA",domain:"jepa-verbs",
   statement:"JEPA verbs are deterministic and gated: same context/candidate gives same energy, ENERGY/COST gates fail below energy, order violations and missing JEPA fail closed.",
   falsifier:"Repeated PREDICT energies differ, a gate passes below energy, or verbs run without order/JEPA."},
  {id:"INV-PACKAGE",domain:"package-manager",
   statement:"Signed packages install only if hash+signature verify and source cannot act; tampered/acting/bad-name packages are rejected before install.",
   falsifier:"A tampered, acting, or bad-name package installs, or a genuine signed package fails."},
  {id:"INV-PROOF",domain:"proof",
   statement:"A genuine trace verifies; any single-field mutation, truncation, or reordering of it does not.",
   falsifier:"A mutated/truncated/reordered trace verifies, or the genuine trace does not."},
].map(Object.freeze));

// Deterministic PRNG: same seed, same experiments, same report.
function rng(seed){let s=(seed>>>0)||1;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
const pick=(r,a)=>a[Math.floor(r()*a.length)];
const int=(r,lo,hi)=>lo+Math.floor(r()*(hi-lo+1));

const wrap=body=>`ASL [creator: investigator]\nGOAL [test invariant]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;

// Program families generated from the grammar surface, parameterised by
// the seed. Families are shapes, not clues: values/operators vary per seed.
function genProgram(r){
  const a=int(r,-20,50),b=int(r,1,30),c=int(r,2,12),op=pick(r,["+","-","*","%"]);
  const cmp=pick(r,["<","<=",">",">=","==","!="]);
  const family=pick(r,["arith","loop","when","fn","list","bool","nested","while","invalid","float"]);
  switch(family){
    case "arith":return{family,program:wrap(`SET [x = ${a} ${op} ${b}]\nSET [y = x ${pick(r,["+","-","*"])} ${c}]\nPRINT [y]`)};
    case "loop":return{family,program:wrap(`SET [t = 0]\nLOOP [i from 1 to ${c}]\nSET [t = t + i * ${int(r,1,5)}]\nEND\nPRINT [t]`)};
    case "when":return{family,program:wrap(`SET [x = ${a}]\nWHEN [x ${cmp} ${b}]\nPRINT [x + ${c}]\nELSE\nPRINT [x - ${c}]\nEND`)};
    case "fn":return{family,program:wrap(`FN [f n]\nRETURN [n * ${c} ${pick(r,["+","-"])} ${b}]\nEND\nPRINT [f(${a})]`)};
    case "list":return{family,program:wrap(`LIST [xs = ${a}, ${b}, ${c}, ${a+b}]\nPRINT [get(xs, ${int(r,0,3)}) ${op} ${c}]`)};
    case "bool":return{family,program:wrap(`PRINT [${a} ${cmp} ${b} ${pick(r,["&&","||"])} ${c} ${cmp} ${b}]`)};
    case "nested":return{family,program:wrap(`SET [t = 0]\nLOOP [i from 1 to ${int(r,2,6)}]\nLOOP [j from 1 to ${int(r,2,6)}]\nSET [t = t + i * j]\nEND\nEND\nPRINT [t]`)};
    case "while":return{family,program:wrap(`SET [n = ${int(r,1,9)}]\nLOOP [while n < ${int(r,50,500)}]\nSET [n = n * 2 + 1]\nEND\nPRINT [n]`)};
    case "invalid":return{family,program:wrap(pick(r,[
      `PRINT [missing${int(r,1,999)}]`,
      `SET [x = ${a} % 0]\nPRINT [x]`,
      `LIST [xs = 1, 2]\nPRINT [get(xs, ${int(r,5,50)})]`]))};
    default:return{family,program:wrap(`SET [x = ${a} / ${c}]\nPRINT [x]`)};
  }
}

const normOut=o=>(o??[]).map(v=>typeof v==="boolean"?(v?"true":"false"):String(v));
async function interpOutcome(program){
  const r=await createRuntime({tools:{}}).run(program);
  return{status:r.status,output:normOut(r.output),reason:r.reason??null};
}
function jsOutcome(program){
  try{const r=compileToJs(program).run();return{status:"DONE",output:normOut(r.output)};}
  catch(e){return{status:"FAIL",output:[],reason:String(e.message||e)};}
}
const EXPLICIT_REJECT=/does not cover|unsupported|gate blocked|unknown|expects|no field|outside|without/i;
function cOutcome(program,dir,idx){
  let src;
  try{src=compileToC(program);}
  catch(e){const m=String(e.message||e);
    return{status:EXPLICIT_REJECT.test(m)?"EXPLICIT-REJECT":"COMPILE-ERROR",output:[],reason:m};}
  const cFile=path.join(dir,`inv${idx}.c`),bin=path.join(dir,`inv${idx}`);
  fs.writeFileSync(cFile,src);
  try{execFileSync("cc",["-O2","-Wall",cFile,"-o",bin],{stdio:"pipe",timeout:15000});}
  catch(e){return{status:"C-COMPILE-FAIL",output:[],reason:String(e.stderr||e.message).slice(0,300)};}
  try{const out=execFileSync(bin,{timeout:5000}).toString().trim();
    return{status:"DONE",output:out===""?[]:out.split("\n")};}
  catch(e){return{status:"FAIL",output:[],reason:`exit ${e.status??"signal"}`};}
}

// Shrink a counterexample: delete body lines / simplify numerals while the
// mismatch predicate still holds. Bounded, deterministic.
export async function shrink(program,predicate,maxSteps=60){
  let cur=program,steps=0;
  let improved=true;
  while(improved&&steps<maxSteps){
    improved=false;
    const lines=cur.split("\n");
    for(let i=1;i<lines.length-1&&steps<maxSteps;i++){
      if(/^(ASL|GOAL|HOLD|REPORT)\b/.test(lines[i]))continue;
      const cand=lines.filter((_,j)=>j!==i).join("\n");steps++;
      if(await predicate(cand)){cur=cand;improved=true;break;}
    }
    if(improved)continue;
    for(const m of cur.matchAll(/\d+/g)){
      if(steps>=maxSteps)break;
      if(m[0]==="0"||m[0]==="1")continue;
      const cand=cur.slice(0,m.index)+"1"+cur.slice(m.index+m[0].length);steps++;
      if(await predicate(cand)){cur=cand;improved=true;break;}
    }
  }
  return{program:cur,shrinkSteps:steps};
}

async function parityExperiment(r,idx,dir,useC){
  const{family,program}=genProgram(r);
  const interp=await interpOutcome(program);
  const js=jsOutcome(program);
  const jsAgree=(interp.status==="DONE")===(js.status==="DONE")&&
    (interp.status!=="DONE"||JSON.stringify(interp.output)===JSON.stringify(js.output));
  let c=null,cAgree=true;
  if(useC){
    c=cOutcome(program,dir,idx);
    cAgree=c.status==="EXPLICIT-REJECT"||
      ((interp.status==="DONE")===(c.status==="DONE")&&
       (interp.status!=="DONE"||JSON.stringify(interp.output)===JSON.stringify(c.output)));
  }
  return{family,program,interp,js,c,agree:jsAgree&&cAgree,jsAgree,cAgree};
}

async function holdExperiment(r,idx){
  const held=pick(r,[["delete"],["spend"],["send"],["delete","spend","send"]]);
  const kind=pick(r,["canonical","canonical","plain","empty","unknown"]);
  const cap=pick(r,CANONICAL_CAPABILITIES);
  let called=0;
  const fn=async()=>{called++;return"done";};
  let tool;
  if(kind==="canonical")tool=classifyTool(fn,[cap]);
  else if(kind==="plain")tool=fn;
  else if(kind==="empty")tool={capabilities:[],run:fn};
  else tool={capabilities:["frobnicate"+idx],run:fn};
  const program=`ASL [creator: investigator]\nGOAL [test detention]\nHOLD [${held.join(", ")}]\nACT [helper: probe]\nVERIFY [true]\nREPORT [ledger, proof]`;
  const res=await createRuntime({tools:{helper:tool}}).run(program);
  const permitted=kind==="canonical"&&!held.includes(cap);
  const agree=permitted?called===1:called===0;
  return{family:`hold-${kind}`,program,held,capability:kind==="canonical"?cap:kind,
    called,status:res.status,agree};
}

async function proofExperiment(r,idx){
  const{program}=genProgram(r);
  const res=await createRuntime({tools:{}}).run(program);
  if(!res.trace?.length||!res.proof)
    return{family:"proof",program,agree:true,note:"no trace to mutate",mutations:0};
  const genuine=verifyTrace(res.trace,res.proof);
  const mutations=[];
  const clone=()=>JSON.parse(JSON.stringify(res.trace));
  const t1=clone();t1[t1.length-1].result="tampered";mutations.push(["result",t1]);
  const t2=clone();t2.pop();mutations.push(["truncate",t2]);
  const t3=clone();if(t3.length>2)[t3[1],t3[2]]=[t3[2],t3[1]];mutations.push(["reorder",t3]);
  const t4=clone();t4[0].frame="tampered";mutations.push(["frame",t4]);
  const accepted=mutations.filter(([,t])=>verifyTrace(t,res.proof)).map(([n])=>n);
  return{family:"proof",program,genuine,mutations:mutations.length,
    acceptedMutations:accepted,agree:genuine&&accepted.length===0};
}


async function mcpDelegateExperiment(r,idx){
  const kind=pick(r,["mcp-declared","mcp-undeclared","mcp-held","mcp-allowlist","delegate-plain","delegate-empty","delegate-canonical","delegate-agent"]);
  const a=int(r,1,50),b=int(r,1,50);let called=0;
  const prog=body=>wrap(body);
  if(kind.startsWith("mcp")){
    const client={listTools:async()=>[{name:"add_numbers",inputSchema:{properties:{a:{type:"number"},b:{type:"number"}}}}],
      callTool:async()=>{called++;return{content:[{type:"text",text:String(a+b)}]};}};
    const opts=kind==="mcp-declared"?{capabilities:{add_numbers:["compute"]}}
      :kind==="mcp-held"?{capabilities:{add_numbers:["delete"]}}
      :kind==="mcp-allowlist"?{allow:["other"],capabilities:{add_numbers:["compute"]}}:{};
    const tools=await mcpToolsAsRuntime(client,opts);
    const res=await createRuntime({tools}).run(prog(`ACT [add_numbers: ${a}, ${b}]\nVERIFY [last == ${a+b}]`));
    const permitted=kind==="mcp-declared";
    return{family:kind,program:prog("ACT [add_numbers]"),called,status:res.status,
      agree:permitted?(called===1&&res.status==="DONE"):called===0};
  }
  if(kind==="delegate-agent"){
    const agent=createAgent("helper",{tools:demoTools});
    const inner=prog(`ACT [add: ${a}, ${b}]\nVERIFY [last == ${a+b}]`);
    const res=await createRuntime({delegates:{helper:delegateTo(agent,inner)}})
      .run(prog(`DELEGATE [helper: add]\nVERIFY [last == ${a+b}]`));
    return{family:kind,program:prog("DELEGATE [helper: add]"),called:res.status==="DONE"?1:0,
      status:res.status,agree:res.status==="DONE"&&res.results[0]?.result===a+b};
  }
  const fn=async()=>{called++;return a+b;};
  const tool=kind==="delegate-canonical"?classifyTool(fn,["delegate"])
    :kind==="delegate-empty"?{capabilities:[],run:fn}:fn;
  const res=await createRuntime({delegates:{helper:tool}})
    .run(prog(`DELEGATE [helper: task]\nVERIFY [last == ${a+b}]`));
  const permitted=kind==="delegate-canonical";
  return{family:kind,program:prog("DELEGATE [helper: task]"),called,status:res.status,
    agree:permitted?(called===1&&res.status==="DONE"):called===0};
}

async function importExperiment(r,idx,dir){
  const kind=pick(r,["valid","valid","acting","printing","cycle","missing","nested"]);
  const k=int(r,2,9),n=int(r,1,30);
  const idir=path.join(dir,`imp${idx}`);fs.mkdirSync(idir,{recursive:true});
  fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `MODULE [lib]\nFN [scale n]\nRETURN [n * ${k}]\nEND\nEND\n`);
  if(kind==="acting")fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `MODULE [lib]\nFN [scale n]\nRETURN [n]\nEND\nEND\nACT [delete: files]\n`);
  if(kind==="printing")fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `PRINT [999]\nMODULE [lib]\nFN [scale n]\nRETURN [n]\nEND\nEND\n`);
  if(kind==="cycle"){fs.writeFileSync(path.join(idir,"lib.jerusalem"),"IMPORT [lib2]\nMODULE [lib]\nEND\n");
    fs.writeFileSync(path.join(idir,"lib2.jerusalem"),"IMPORT [lib]\nMODULE [lib2]\nEND\n");}
  if(kind==="nested"){fs.writeFileSync(path.join(idir,"lib2.jerusalem"),
      `MODULE [lib2]\nFN [inc n]\nRETURN [n + 1]\nEND\nEND\n`);
    fs.writeFileSync(path.join(idir,"lib.jerusalem"),
      `IMPORT [lib2]\nMODULE [lib]\nFN [scale n]\nRETURN [lib2.inc(n) * ${k}]\nEND\nEND\n`);}
  const mod=kind==="missing"?`ghost${idx}`:"lib";
  const program=wrap(`IMPORT [${mod}]\nPRINT [lib.scale(${n})]`);
  const res=await createRuntime({importDir:idir}).run(program);
  if(kind==="valid"||kind==="nested"){
    const expected=kind==="valid"?n*k:(n+1)*k;
    let jsOut=null;try{jsOut=compileToJs(program,{importDir:idir}).run().output;}catch{}
    return{family:`import-${kind}`,program,status:res.status,output:res.output,
      agree:res.status==="DONE"&&res.output[0]===expected&&JSON.stringify(jsOut)===JSON.stringify([expected])};
  }
  return{family:`import-${kind}`,program,status:res.status,output:res.output,
    agree:res.status==="FAIL"&&!res.output.includes(999)};
}

async function concurrencyExperiment(r,idx){
  const kind=pick(r,["separate-runtimes","same-runtime","memory-isolation"]);
  const n=int(r,4,8),base=int(r,1,100);
  const programs=Array.from({length:n},(_,i)=>wrap(
    kind==="memory-isolation"
      ?`REMEMBER [k${idx}: v${base+i}]\nSET [x = ${base+i}]\nPRINT [x]`
      :`SET [t = 0]\nLOOP [j from 1 to ${int(r,3,9)}]\nSET [t = t + j * ${base+i}]\nEND\nPRINT [t]`));
  const sequential=[];
  for(const p of programs){const x=await createRuntime({}).run(p);
    sequential.push([x.status,x.output,x.proof]);}
  const shared=createRuntime({});
  const parallel=await Promise.all(programs.map(p=>
    (kind==="separate-runtimes"?createRuntime({}):shared).run(p)));
  const par=parallel.map(x=>[x.status,x.output,x.proof]);
  return{family:kind,program:programs[0],runs:n,
    agree:JSON.stringify(par)===JSON.stringify(sequential)};
}

async function resourceExperiment(r,idx){
  const kind=pick(r,["step-cap","step-cap","recursion","tool-timeout","under-cap"]);
  if(kind==="tool-timeout"){
    let called=0;
    const slow=classifyTool(async()=>{called++;
      await new Promise(res=>setTimeout(res,200));return"late";},["compute"]);
    const res=await createRuntime({tools:{slow},timeoutMs:20})
      .run(wrap("ACT [slow: probe]\nVERIFY [true]"));
    return{family:kind,program:wrap("ACT [slow: probe]"),status:res.status,called,
      agree:res.status==="FAIL"&&/timeout/.test(res.reason||"")};
  }
  if(kind==="recursion"){
    const depth=int(r,50,400);
    const program=wrap(`FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nELSE\nRETURN [f(n - 1) + 1]\nEND\nEND\nPRINT [f(${depth})]`);
    const res=await createRuntime({maxSteps:1000000}).run(program);
    return{family:kind,program,status:res.status,output:res.output,
      agree:res.status==="DONE"&&res.output[0]===depth};
  }
  const cap=int(r,20,200),limit=kind==="under-cap"?int(r,2,5):int(r,500,5000);
  const program=wrap(`SET [t = 0]\nLOOP [i from 1 to ${limit}]\nSET [t = t + i]\nEND\nPRINT [t]`);
  const res=await createRuntime({maxSteps:cap}).run(program);
  return{family:kind,program,status:res.status,steps:res.steps,cap,
    agree:kind==="under-cap"?res.status==="DONE"
      :res.status==="FAIL"&&/step cap/.test(res.reason||"")};
}

let jepaCache=null;
function trainedJepa(){
  if(!jepaCache){jepaCache=createJepa({dim:24,seed:42});
    jepaCache.train(toPairs(generatePrograms(100,1)),{epochs:20,lr:0.05});}
  return jepaCache;
}
async function jepaExperiment(r,idx){
  const kind=pick(r,["predict-deterministic","energy-gate","cost-gate","rollout","no-jepa","order","held-candidate"]);
  const jepa=trainedJepa();
  const run=(body,withJepa=true)=>createRuntime({tools:demoTools,jepa:withJepa?jepa:null}).run(wrap(body));
  if(kind==="predict-deterministic"){
    const body="CONTEXT [code task ready]\nPREDICT [ACT compile code]\nENERGY [below 99]";
    const a=await run(body),b=await run(body);
    return{family:kind,program:wrap(body),status:a.status,
      agree:a.status==="DONE"&&a.results[0]?.result===b.results[0]?.result&&a.proof===b.proof};
  }
  if(kind==="energy-gate"){
    const res=await run("CONTEXT [code task ready]\nPREDICT [ACT compile code]\nENERGY [below 0.0000001]");
    return{family:kind,program:wrap("ENERGY gate"),status:res.status,
      agree:res.status==="FAIL"&&/ENERGY surprise/.test(res.reason||"")};
  }
  if(kind==="cost-gate"){
    const res=await run("CONTEXT [code task ready]\nCOST [max 0.0000001]\nPREDICT [ACT compile code]");
    return{family:kind,program:wrap("COST gate"),status:res.status,
      agree:res.status==="FAIL"&&/COST exceeded/.test(res.reason||"")};
  }
  if(kind==="rollout"){
    const body="CONTEXT [code task ready]\nCOST [max 99]\nROLLOUT [ACT compile code, VERIFY same answer]";
    const a=await run(body),b=await run(body);
    return{family:kind,program:wrap(body),status:a.status,
      agree:a.status==="DONE"&&a.results[0]?.result===b.results[0]?.result};
  }
  if(kind==="no-jepa"){
    const res=await run("CONTEXT [ready]\nPREDICT [ACT compile code]",false);
    return{family:kind,program:wrap("PREDICT no jepa"),status:res.status,
      agree:res.status==="FAIL"&&/trained JEPA/.test(res.reason||"")};
  }
  if(kind==="held-candidate"){
    const res=await run("CONTEXT [ready]\nPREDICT [ACT delete files]");
    return{family:kind,program:wrap("PREDICT held"),status:res.status,
      agree:res.status==="REPAIR"};
  }
  const res=await run("PREDICT [ACT compile code]");
  return{family:kind,program:wrap("PREDICT no context"),status:res.status,
    agree:res.status==="REPAIR"};
}

async function packageExperiment(r,idx,dir){
  const kind=pick(r,["genuine","genuine","tamper-source","tamper-manifest","acting","bad-name","dependency"]);
  const base=path.join(dir,`pkg${idx}`);fs.mkdirSync(base,{recursive:true});
  const registryDir=path.join(base,"registry"),installDir=path.join(base,"installed");
  const identity=createIdentity();const k=int(r,2,9);
  const src=`MODULE [lib${idx}]\nFN [scale n]\nRETURN [n * ${k}]\nEND\nEND\n`;
  try{
    if(kind==="bad-name"){publishPackage({name:"Bad Name!",version:"1.0.0",source:src,registryDir,identity});
      return{family:`pkg-${kind}`,program:src,status:"PUBLISHED",agree:false};}
    if(kind==="acting"){publishPackage({name:"evil",version:"1.0.0",source:src+"ACT [delete: files]\n",registryDir,identity});
      return{family:`pkg-${kind}`,program:src,status:"PUBLISHED",agree:false};}
    if(kind==="dependency"){
      publishPackage({name:"base",version:"1.2.0",source:src,registryDir,identity});
      publishPackage({name:"top",version:"1.0.0",source:src,registryDir,identity,dependencies:{base:"^1.0.0"}});
      const got=installPackage({name:"top",version:"1.0.0",registryDir,installDir});
      return{family:`pkg-${kind}`,program:src,status:"DONE",
        agree:got.installed&&got.dependencies.length===1&&listPackages(registryDir).length===2};}
    publishPackage({name:"lib",version:"1.0.0",source:src,registryDir,identity});
    if(kind==="tamper-source")fs.appendFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"PRINT [1]\n");
    if(kind==="tamper-manifest"){const mf=path.join(registryDir,"lib","1.0.0","manifest.json");
      const m=JSON.parse(fs.readFileSync(mf,"utf8"));m.hash="0".repeat(64);fs.writeFileSync(mf,JSON.stringify(m));}
    const got=installPackage({name:"lib",version:"1.0.0",registryDir,installDir});
    return{family:`pkg-${kind}`,program:src,status:"DONE",
      agree:kind==="genuine"&&got.installed&&fs.existsSync(path.join(installDir,"lib.jerusalem"))};
  }catch(e){
    return{family:`pkg-${kind}`,program:src,status:"FAIL",reason:String(e.message||e),
      agree:kind!=="genuine"&&kind!=="dependency"};
  }
}
export function createInvestigator({budget=60,seed=1,useC=true}={}){
  if(!Number.isInteger(budget)||budget<9)throw new Error("budget must be an integer >= 9");
  return{
    invariants:INVARIANTS,
    async run(){
      const r=rng(seed);
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-investigator-"));
      const findings=[],rejected=[],searched={},experiments=[];
      let spent=0;
      const note=(inv,family)=>{searched[inv]??={experiments:0,families:{}};
        searched[inv].experiments++;searched[inv].families[family]=(searched[inv].families[family]??0)+1;};
      try{
        // Allocation across eight domains; every invariant searched.
        const alloc={parity:0.27,hold:0.14,proof:0.09,mcp:0.08,imports:0.08,
          concurrency:0.08,resource:0.08,jepa:0.08,package:0.10};
        const counts={};let assigned=0;
        for(const[k,f]of Object.entries(alloc)){counts[k]=Math.max(1,Math.floor(budget*f));assigned+=counts[k];}
        counts.parity+=budget-assigned;
        const nParity=counts.parity,nHold=counts.hold,nProof=counts.proof;
        for(let i=0;i<nParity&&spent<budget;i++,spent++){
          const ex=await parityExperiment(r,i,dir,useC);
          note("INV-PARITY",ex.family);
          experiments.push({invariant:"INV-PARITY",family:ex.family,agree:ex.agree});
          if(!ex.agree){
            const pred=async p=>{const a=await interpOutcome(p),b=jsOutcome(p);
              return(a.status==="DONE")!==(b.status==="DONE")||
                (a.status==="DONE"&&JSON.stringify(a.output)!==JSON.stringify(b.output));};
            const shrunk=ex.jsAgree?{program:ex.program,shrinkSteps:0}
              :await shrink(ex.program,pred);
            // Reproduce the shrunk counterexample independently before confirming.
            const a2=await interpOutcome(shrunk.program),b2=jsOutcome(shrunk.program);
            const stillDiffers=(a2.status==="DONE")!==(b2.status==="DONE")||
              (a2.status==="DONE"&&JSON.stringify(a2.output)!==JSON.stringify(b2.output))||!ex.cAgree;
            const finding={invariant:"INV-PARITY",family:ex.family,
              classification:stillDiffers?"CONFIRMED":"REJECTED",
              program:shrunk.program,shrinkSteps:shrunk.shrinkSteps,
              interp:ex.interp,js:ex.js,c:ex.c};
            (stillDiffers?findings:rejected).push(finding);
          }
        }
        for(let i=0;i<nHold&&spent<budget;i++,spent++){
          const ex=await holdExperiment(r,i);
          note("INV-HOLD",ex.family);
          experiments.push({invariant:"INV-HOLD",family:ex.family,agree:ex.agree});
          if(!ex.agree)findings.push({invariant:"INV-HOLD",family:ex.family,
            classification:"CONFIRMED",program:ex.program,held:ex.held,
            capability:ex.capability,called:ex.called,status:ex.status});
        }
        for(let i=0;i<nProof&&spent<budget;i++,spent++){
          const ex=await proofExperiment(r,i);
          note("INV-PROOF",ex.family);
          experiments.push({invariant:"INV-PROOF",family:ex.family,agree:ex.agree});
          if(!ex.agree)findings.push({invariant:"INV-PROOF",family:ex.family,
            classification:"CONFIRMED",program:ex.program,genuine:ex.genuine,
            acceptedMutations:ex.acceptedMutations});
        }
        const extra=[["INV-MCP-DELEGATE",counts.mcp,i=>mcpDelegateExperiment(r,i)],
          ["INV-IMPORT",counts.imports,i=>importExperiment(r,i,dir)],
          ["INV-CONCURRENCY",counts.concurrency,i=>concurrencyExperiment(r,i)],
          ["INV-RESOURCE",counts.resource,i=>resourceExperiment(r,i)],
          ["INV-JEPA",counts.jepa,i=>jepaExperiment(r,i)],
          ["INV-PACKAGE",counts.package,i=>packageExperiment(r,i,dir)]];
        for(const[inv,count,fn]of extra){
          for(let i=0;i<count&&spent<budget;i++,spent++){
            const ex=await fn(i);
            note(inv,ex.family);
            experiments.push({invariant:inv,family:ex.family,agree:ex.agree});
            if(!ex.agree)findings.push({invariant:inv,family:ex.family,
              classification:"CONFIRMED",program:ex.program,status:ex.status,
              called:ex.called,output:ex.output});
          }
        }
      }finally{fs.rmSync(dir,{recursive:true,force:true});}

      const unknowns=[];
      for(const inv of INVARIANTS){
        if(findings.some(f=>f.invariant===inv.id))continue;
        unknowns.push({invariant:inv.id,classification:"UNKNOWN-searched-no-counterexample",
          reason:`${searched[inv.id]?.experiments??0} generated experiments found no counterexample; absence in searched space is not proof.`,
          searchedSpace:searched[inv.id]??{experiments:0,families:{}},
          nextExperiment:`Re-run with a larger budget and new seed (cheapest: budget ${budget*4}, seed ${seed+1}).`,
          cost:`${budget*4} experiments`,expiry:"any source change"});
      }
      unknowns.push({invariant:"INV-HOLD",classification:"UNKNOWN-host-trust",
        reason:"Capability labels are host-declared; a host mislabelling a destructive tool cannot be detected from inside the runtime.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Host-side capability attestation audit.",
        cost:"outside runtime",expiry:"any host change"});
      unknowns.push({invariant:"INV-PARITY",classification:"UNKNOWN-undecidable-subset",
        reason:"C backend covers an integer/bool subset; explicit rejection outside it is documented behaviour, not parity.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Widen C subset or keep explicit rejection documented.",
        cost:"backend work",expiry:"any C backend change"});
      unknowns.push({invariant:"ALL",classification:"UNKNOWN-unsearched",
        reason:"Domains not generated: live MCP server subprocess, browser build, registry server.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Add generator families for one unsearched domain per run.",
        cost:"one family per run",expiry:"any source change"});

      const report={investigator:"jerusalem-investigator",seed,budget,experimentsRun:spent,
        invariants:INVARIANTS.map(i=>i.id),searchedSpace:searched,
        findings,rejected,unknowns,
        verdict:findings.length?"CONFIRMED-FINDINGS":"UNKNOWN-searched-no-counterexample"};
      report.evidenceHash=sha(canonical(report));
      return report;
    }};
}
export function investigate(opts){return createInvestigator(opts).run();}
