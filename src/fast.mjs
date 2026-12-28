import {compileToJs} from "./codegen.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
const cache=new Map();
export function runFast(text){
  // A10: a text-keyed cache cannot see imported files change, so
  // IMPORT programs always compile fresh (compileToJs reads fresh).
  if(/^\s*IMPORT\b/m.test(text))return compileToJs(text).run();
  let c=cache.get(text);if(!c){c=compileToJs(text);cache.set(text,c)}return c.run();
}
export async function runAuto(text){
 try{const r=runFast(text);return {route:"fast",output:r.output,vars:r.vars}}
 catch(e){const r=await createRuntime({tools:demoTools}).run(text);return {route:"runtime",...r}}
}
export function warmFast(texts){for(const t of texts)try{runFast(t)}catch{}return cache.size}
