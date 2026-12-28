import {validate} from "./validator.mjs";
import {lintProgram,explainError} from "./tools.mjs";
// Language server core: diagnostics an editor can show live.
// Transport-agnostic; editor wraps it in LSP JSON-RPC.
export function diagnostics(text){
  const v=validate(text);
  if(v.verdict!=="PASS")
    return [{severity:"error",message:v.reason,hint:explainError(v.reason)}];
  return lintProgram(text).map(w=>({severity:w.level==="error"?"error":"warning",
    line:w.line||null,message:w.message}));
}
// Completions for a head being typed: `prefix` is either the partial
// head itself ("VE") or document text up to the cursor, in which case
// the partial head is whatever starts the last line. A last line that
// already carries a frame ("REPORT [ledger, proof]") is not a head
// position, so it completes to [] — callers must not read that (or any
// array result) as proof completions work; doctor probes a real prefix.
export function completions(prefix=""){
  if(typeof prefix!=="string")
    throw new TypeError("completions prefix must be a string");
  const heads=["ASL","GOAL","PLAN","ACT","ASK","HOLD","LINK","VERIFY",
  "REPORT","REMEMBER","DELEGATE","STOP","CONTEXT","TARGET","PREDICT",
  "ENERGY","ROLLOUT","COST","SET","WHEN","ELSE","LOOP","END","FN",
  "RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","IMPORT"];
  const lastLine=prefix.split(/\r?\n/).at(-1).trimStart();
  if(!/^[A-Za-z]*$/.test(lastLine))return [];
  return heads.filter(h=>h.startsWith(lastLine.toUpperCase()));
}
