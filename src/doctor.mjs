import {formatProgram,lintProgram,debugProgram,explainError} from "./tools.mjs";
import {diagnostics,completions} from "./lsp.mjs";
import {validate} from "./validator.mjs";
// EXAM-001 F-06: doctor reports invalid input, never throws on it.
export function doctor(p){
  const explain=typeof explainError("ASL gate must be first")==="string";
  let v;
  try{v=validate(p);}catch(e){v={verdict:"REPAIR",reason:e.message};}
  if(!v||v.verdict!=="PASS")
    return {format:false,lint:false,debug:false,lsp:false,completions:false,
      explain,error:(v&&v.reason)||"invalid program"};
  const safe=(fn,fallback)=>{try{return fn();}catch{return fallback;}};
  // Completions takes a head prefix / cursor position, not a whole
  // program: completions(p) is [] for a complete program, and merely
  // being an array proved nothing. Probe real positions instead: a
  // partial head, and a fresh line after this program.
  const probe=safe(()=>completions("PRI"),null);
  const freshLine=safe(()=>completions(p+"\n"),null);
  return {format:!!safe(()=>formatProgram(p),null),
    lint:Array.isArray(safe(()=>lintProgram(p),null)),
    debug:safe(()=>debugProgram(p),undefined)!==undefined,
    lsp:Array.isArray(safe(()=>diagnostics(p),null)),
    completions:Array.isArray(probe)&&probe.includes("PRINT")&&
      Array.isArray(freshLine)&&freshLine.includes("REPORT"),explain};
}
