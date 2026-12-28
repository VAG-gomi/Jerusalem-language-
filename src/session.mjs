import {createRuntime} from "./runtime.mjs";
import {compactTokenCount} from "./compact.mjs";
// Session header: ASL/GOAL/HOLD ceremony is paid ONCE per agent session,
// not once per task. Each task body is still fully validated and proofed:
// header + body + REPORT goes through the normal runtime gate every run.
export const DEFAULT_HEADER=`ASL [creator: code task]
GOAL [finish code work]
HOLD [delete, spend, send]`;
export function createSession({tools={},header=DEFAULT_HEADER}={}){
  const runtime=createRuntime({tools});
  let runs=0,bodyTokens=0;
  return {
    header,
    headerTokens:compactTokenCount(header),
    async run(body){
      const text=/\nREPORT \[/.test(body)?`${header}\n${body}`
        :`${header}\n${body}\nREPORT [ledger, proof]`;
      runs++; bodyTokens+=compactTokenCount(body);
      return runtime.run(text);
    },
    tokenCost(){return compactTokenCount(header)+bodyTokens;},
    stats(){return {runs,headerTokens:compactTokenCount(header),
      bodyTokens,totalTokens:this.tokenCost()};}
  };
}
