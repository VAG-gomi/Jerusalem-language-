import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {createRuntime} from "./runtime.mjs";
import {validate} from "./validator.mjs";
import {FROZEN_CORPUS,FROZEN_CORPUS_SHA256} from "../selfhost/corpus.mjs";

// Full self-host road: selfhost/full.jerusalem is a parser+compiler
// written in Jerusalem. It reads Jerusalem source lines and emits
// JavaScript for the programming-core subset. The host (Node) only
// feeds source lines in and runs the emitted JS; parsing/compiling
// decisions are made by the Jerusalem program itself.
//
// Bootstrap proof: the compiler, fed its own source (with a corpus
// program as its input), emits JS which when executed produces
// byte-identical JS for that corpus program as the stage-1 compile.
//
// Honest subset bounds: ASL/GOAL/HOLD/REPORT/INTERFACE declarations,
// SET, PRINT, LIST, PUSH, SETAT, RECORD, SETF, WHEN/ELSE, LOOP
// counted+while, FN/RETURN (nested, conditional, in MODULE),
// top-level MODULE, VERIFY (expression/last/contains forms). No
// ACT/DELEGATE/IMPORT/JEPA/agent lines (unsupported heads emit a
// throw). Expressions are parsed by the Jerusalem compiler itself
// and emitted through strict helpers: no host identifier, field or
// operator passthrough (eval/globalThis/constructor cannot leak),
// exact arity, integer indices, strict arithmetic, single
// namespace with renamed slots. Seed still runs on Node: this is
// self parse/compile parity, not a native no-Node binary.
export const SELFHOST_SUBSET = Object.freeze([
  "ASL","GOAL","HOLD","REPORT","SET","PRINT","LIST","PUSH","SETAT",
  "RECORD","SETF","WHEN","ELSE","LOOP","END","FN","RETURN","VERIFY","MODULE","INTERFACE"]);
const COMPILER_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),"..","selfhost","full.jerusalem");
export function loadSelfCompiler(){
  return fs.readFileSync(COMPILER_PATH,"utf8");
}
// Source lines cannot be embedded as string literals directly: the
// frame parser rejects literal [ ] inside a frame, and Jerusalem
// strings have no escapes. Encode those chars (and ') as chr() joins.
function encodeLine(line){
  const parts=[];let cur="";
  const flush=()=>{if(cur){parts.push(`'${cur}'`);cur="";}};
  for(const ch of line){
    if(ch==="["||ch==="]"||ch==="'"){
      flush();parts.push(`chr(${ch.charCodeAt(0)})`);
    }else cur+=ch;
  }
  flush();
  return parts.length?parts.join(" + "):"''";
}
// Compiler program with `source` lines as its input_lines.
export function selfCompilerProgram(source){
  const lines=String(source).split(/\r?\n/);
  const encoded=lines.map(encodeLine).join(", ");
  let replaced=false;
  const program=loadSelfCompiler().split(/\r?\n/).map(line=>{
    if(line.startsWith("LIST [input_lines =")){
      replaced=true;
      return `LIST [input_lines = ${encoded}]`;
    }
    return line;
  }).join("\n");
  if(!replaced)throw new Error("self compiler input marker missing");
  return program;
}
// Stage 1: host interpreter runs the Jerusalem compiler on `source`.
export async function compileWithSelfhost(source){
  const v=validate(source);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const r=await createRuntime({maxSteps:50000000,traceMode:"none"})
    .run(selfCompilerProgram(source));
  if(r.status!=="DONE")
    throw new Error(`self compiler failed: ${r.status} ${r.reason||""}`);
  if(typeof r.output[0]!=="string")
    throw new Error("self compiler produced no JavaScript");
  return r.output[0];
}
export function runCompiledJs(js){
  return new Function(`${js}\nreturn __out;`)();
}
export async function runWithSelfhost(source){
  return runCompiledJs(await compileWithSelfhost(source));
}
// Bootstrap: compile the compiler itself (carrying `source` as its
// input) with the stage-1 self compiler, execute that JS, and check
// it emits byte-identical JS for `source`.
export async function bootstrapSelfhost(source){
  const stage1=await compileWithSelfhost(source);
  const compilerJs=await compileWithSelfhost(selfCompilerProgram(source));
  const stage2Output=runCompiledJs(compilerJs);
  const stage2=stage2Output[0];
  return {stage1,stage2,identical:stage1===stage2,
    output:runCompiledJs(stage1)};
}
export function frozenCorpusHash(){
  return createHash("sha256")
    .update(JSON.stringify(FROZEN_CORPUS)).digest("hex");
}
export {FROZEN_CORPUS,FROZEN_CORPUS_SHA256};
