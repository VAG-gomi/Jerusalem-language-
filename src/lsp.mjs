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
export function completions(prefix=""){
  if(typeof prefix!=="string")
    throw new TypeError("completions prefix must be a string");
  const heads=["ASL","GOAL","PLAN","ACT","ASK","HOLD","LINK","VERIFY",
  "REPORT","REMEMBER","DELEGATE","STOP","CONTEXT","TARGET","PREDICT",
  "ENERGY","ROLLOUT","COST","SET","WHEN","ELSE","LOOP","END","FN",
  "RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","IMPORT"];
  return heads.filter(h=>h.startsWith(prefix.toUpperCase()));
}
