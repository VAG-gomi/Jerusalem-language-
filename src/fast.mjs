import {compileToJs} from "./codegen.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
export function runFast(text){return compileToJs(text).run();}
export async function runAuto(text){
 try{const r=runFast(text);return {route:"fast",output:r.output,vars:r.vars}}
 catch(e){const r=await createRuntime({tools:demoTools}).run(text);return {route:"runtime",...r}}
}
