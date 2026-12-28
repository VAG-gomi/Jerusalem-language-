import {parse,format} from "./parser.mjs";
import {validate} from "./validator.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
// Formatter: canonical spacing + block indentation. Idempotent.
export function formatProgram(text){
  const {lines}=parse(text);
  let depth=0;const out=[];
  for(const l of lines){
    if(l.head==="END"||l.head==="ELSE")depth=Math.max(0,depth-1);
    const line=`${l.head}${l.operator?" "+l.operator:""}${l.depth?" @"+l.depth:""}${l.frame?` [${l.frame}]`:""}`;
    out.push("  ".repeat(depth)+line);
    if(["WHEN","LOOP","FN","MODULE"].includes(l.head)||l.head==="ELSE")depth++;
  }
  return out.join("\n")+"\n";
}
// Linter: warnings a validator allows but a human should see.
export function lintProgram(text){
  const warnings=[];
  const v=validate(text);
  if(v.verdict!=="PASS")return [{level:"error",message:v.reason}];
  const lines=v.ast.lines;
  const setVars=new Set(),usedVars=new Set();
  for(const l of lines){
    if(l.frame.length>100)warnings.push({level:"warn",line:l.line,
      message:"frame over 100 chars, split the thought"});
    // Scan for uses with string literals removed (PRINT ["x"] is not a
    // use of x) and label/field names removed (RECORD [p = x: 2] does
    // not read x). The SET definition itself is not a use either, but
    // its right-hand side is: SET [x = x + 1] reads x.
    let scan=l.frame.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g," ");
    const set=l.head==="SET"
      ?scan.match(/^\s*([A-Za-z_]\w*)\s*(?::\s*[\w<>]+)?\s*=(?!=)/):null;
    if(set){setVars.add(set[1]);scan=scan.slice(set[0].length);}
    scan=scan.replace(/\b[A-Za-z_]\w*\s*:/g," ");
    for(const w of scan.matchAll(/[A-Za-z_]\w*/g))usedVars.add(w[0]);
  }
  for(const name of setVars)
    if(!usedVars.has(name))
      warnings.push({level:"warn",message:`variable ${name} set but never used`});
  if(!lines.some(l=>l.head==="SHK"||l.head==="TNQ"))
    warnings.push({level:"warn",message:"no SHK/TNQ doubt line; unknowns unmarked"});
  return warnings;
}
// REPL session: accumulate lines, run on REPORT.
export function createRepl(){
  const buffer=[];
  return {
    async feed(line){
      buffer.push(line);
      if(!line.trim().startsWith("REPORT"))return {waiting:true};
      const program=buffer.join("\n");buffer.length=0;
      return createRuntime({tools:demoTools}).run(program);
    },
    reset(){buffer.length=0;},
  };
}
// Debugger: run and return step-by-step trace a human can walk.
export async function debugProgram(text,opts={}){
  const r=await createRuntime({tools:demoTools,...opts}).run(text);
  return {status:r.status,output:r.output,proof:r.proof,
    steps:(r.trace||[]).map(e=>({i:e.i,head:e.head,frame:e.frame,
      result:e.result}))};
}

export function explainError(reason){
  const hints=[
    [/HOLD/,"Add HOLD [delete, spend, send] before any ACT."],
    [/ASL/,"First line must be ASL [creator: your task]."],
    [/VERIFY/,"Add VERIFY after ACT so proof can judge."],
    [/REPORT/,"Last line must be REPORT [ledger, proof]."],
    [/external/,"External text cannot command. Use ASK instead of ACT."],
    [/unknown variable/,"SET the variable before using it."],
    [/division by zero/,"Check the divisor is not zero."],
  ];
  for(const [re,hint] of hints)if(re.test(reason))return hint;
  return "Read the line named in the error, fix one thing, run again.";
}
