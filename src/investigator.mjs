// Jerusalem investigator: autonomous defect-discovery loop.
//
// Experiments are generated from language invariants only — no defect
// locations, prior findings, or expected failing inputs are supplied.
// UNKNOWN is a state: reason + evidence + searched space + next cheapest
// experiment + cost + expiry. It is never a guess and never silent.
import {createHash} from "node:crypto";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRuntime,verifyTrace,classifyTool,CANONICAL_CAPABILITIES} from "./runtime.mjs";
import {compileToJs} from "./codegen.mjs";
import {compileToC} from "./codegen-c.mjs";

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

export function createInvestigator({budget=60,seed=1,useC=true}={}){
  if(!Number.isInteger(budget)||budget<3)throw new Error("budget must be an integer >= 3");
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
        // Allocation: parity 60%, detention 25%, proof 15% of budget.
        const nParity=Math.max(1,Math.round(budget*0.6));
        const nHold=Math.max(1,Math.round(budget*0.25));
        const nProof=Math.max(1,budget-nParity-nHold);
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
        reason:"Domains not generated: MCP/delegate pathways, imports/modules, concurrency, resource limits, JEPA verbs, package manager.",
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
