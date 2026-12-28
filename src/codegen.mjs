import {validate} from "./validator.mjs";
import {parseExpr} from "./expr.mjs";
import fs from "node:fs";import path from "node:path";
import {BUILTINS,BUILTIN_JS} from "./builtins.mjs";
import {fileURLToPath} from "node:url";
const stdCache=new Map();
const STD_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
// Jerusalem -> native JS codegen for the programming core.
// Reference interpreter stays truth; codegen must match it identically.
const PROG=new Set(["SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF"]);
const SKIP=new Set(["ASL","GOAL","HOLD","REPORT","JSD","CONTEXT","TARGET","COST","INTERFACE"]);
// EXAM-001 F-01/F-03/F-08: codegen must match interpreter semantics:
// unknown variables/functions and wrong arity throw, FN locals do not
// leak, nested FN has its own frame, &&/|| yield booleans.
let scopeStack=[],fnSeq=0;
const curFrame=()=>scopeStack[scopeStack.length-1]||null;
// Lexical capture: reads search enclosing FN frames (unique JS names per
// frame, so shadowing cannot TDZ/collide); writes stay in current frame.
function readVar(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))return i===scopeStack.length-1
      ?`__chk(__l${f.id}_${name},${JSON.stringify(name)})`
      :`__chkCap(__l${f.id}_${name},${JSON.stringify(name)})`;}
  return `__getv(${JSON.stringify(name)})`;
}
function writeVar(name){
  const f=curFrame();
  if(f&&f.params.has(name))return `__p${f.id}_${name}`;
  if(f&&f.locals.has(name))return `__l${f.id}_${name}`;
  return `__v.${name}`;
}
function capturedInit(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))
      return `(__l${f.id}_${name}!==__UNDEF?__l${f.id}_${name}:(${JSON.stringify(name)} in __v?__v.${name}:__UNDEF))`;}
  return `(${JSON.stringify(name)} in __v ? __v.${name} : __UNDEF)`;
}
function lookupDef(name){
  for(let i=scopeStack.length-1;i>=0;i--)
    if(scopeStack[i].defs.has(name))return scopeStack[i].defs.get(name);
  return null;
}
function exprJs(src){
  const gen=n=>{
    if("lit"in n)return JSON.stringify(n.lit);
    if(n.var)return readVar(n.var);
    if(n.call){
      if(n.call==="get")return `__get(${gen(n.args[0])},${gen(n.args[1])})`;
      if(n.call==="getf")return `__getf(${gen(n.args[0])},${gen(n.args[1])})`;
      if(n.call==="len")return `__len(${gen(n.args[0])})`;
      if(n.call==="sum")return `__sum(${gen(n.args[0])})`;
      if(n.call in BUILTINS)return `__b.${n.call}(${n.args.map(gen).join(",")})`;
      const def=lookupDef(n.call);
      if(def)return `__callFn(${def.fname},${def.arity},${JSON.stringify(n.call)},[${n.args.map(gen).join(",")}])`;
      return `__call(${JSON.stringify(n.call)},[${n.args.map(gen).join(",")}])`;}
    if(n.op==="neg")return `(-${gen(n.l)})`;
    if(n.op==="not")return `(!${gen(n.l)})`;
    if(n.op==="&&")return `(Boolean(${gen(n.l)}) && Boolean(${gen(n.r)}))`;
    if(n.op==="||")return `(Boolean(${gen(n.l)}) || Boolean(${gen(n.r)}))`;
    const op=n.op==="=="?"===":n.op==="!="?"!==":n.op;
    if(n.op==="+")return `__add(${gen(n.l)},${gen(n.r)})`;
    if(n.op==="/"||n.op==="%")
      return `__div(${gen(n.l)},${gen(n.r)},${JSON.stringify(n.op)})`;
    return `(${gen(n.l)} ${op} ${gen(n.r)})`;
  };
  return gen(parseExpr(src));
}
export function compileToJs(text,{maxSteps=10000000,importDir=null}={}){
  const expand=(src,seen)=>{
    return src.split(/\r?\n/).flatMap(line=>{
      const m=line.trim().match(/^IMPORT \[([a-z][a-z0-9_-]*)\]$/);
      if(!m)return [line];
      if(seen.has(m[1]))throw new Error(`import cycle ${m[1]}`);
      let file=importDir?path.join(importDir,`${m[1]}.jerusalem`):null;
      if(file&&!path.resolve(file).startsWith(path.resolve(importDir)))
        throw new Error("import escapes importDir");
      if(!file||!fs.existsSync(file)){
        const stdFile=path.join(STD_DIR,`${m[1]}.jerusalem`);
        if(fs.existsSync(stdFile))file=stdFile;
        else throw new Error(`import not found ${m[1]}`);
      }
      let imported=stdCache.get(file);if(!imported){imported=fs.readFileSync(file,"utf8");stdCache.set(file,imported);}
      {let depth=0;
       for(const line of imported.split(/\r?\n/)){
         const hm=line.trim().match(/^([A-Z]+)/); if(!hm)continue;
         const head=hm[1];
         if(["ACT","DELEGATE","ASK"].includes(head))
           throw new Error(`import ${m[1]} cannot act: detained`);
         if(depth===0&&!["ASL","GOAL","HOLD","SHK","TNQ","JSD","MODULE","FN","IMPORT","END"].includes(head))
           throw new Error(`import ${m[1]} is declaration-only: ${head} detained`);
         if(["MODULE","FN","WHEN","LOOP"].includes(head))depth++;
         if(head==="END")depth=Math.max(0,depth-1);
       }}
      return expand(imported,new Set([...seen,m[1]])).split(/\r?\n/);
    }).join("\n");
  };
  text=expand(text,new Set());
  scopeStack=[];fnSeq=0;
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const out=[BUILTIN_JS,"const __out=[];const __v={};let __steps=0;",
    `const __cap=()=>{if((++__steps&1023)===0&&__steps>${maxSteps})throw new Error("step cap exceeded");};`,
    'const __add=(a,b)=>(typeof a==="string"||typeof b==="string")?String(a)+String(b):a+b;',
    'const __div=(a,b,op)=>{if(b===0)throw new Error(op==="/"?"division by zero":"modulo by zero");return op==="/"?a/b:a%b;};',
    'const __get=(a,i)=>{if(!Array.isArray(a))throw new Error("get needs a list");if(i<0||i>=a.length)throw new Error(`index ${i} out of bounds len ${a.length}`);return a[i];};',
    'const __len=a=>{if(!Array.isArray(a))throw new Error("len needs a list");return a.length;};',
    'const __sum=a=>{if(!Array.isArray(a))throw new Error("sum needs a list");return a.reduce((x,y)=>x+Number(y),0);};',
    'const __setat=(a,i,v)=>{if(!Array.isArray(a))throw new Error("SETAT needs a list");if(i<0||i>=a.length)throw new Error(`index ${i} out of bounds len ${a.length}`);a[i]=v;};',
    'const __getf=(o,f)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("getf needs a record");if(!Object.prototype.hasOwnProperty.call(o,f))throw new Error(`no field ${f}`);return o[f];};',
    'const __UNDEF=Symbol("undef");',
    'const __getv=n=>{if(!(n in __v))throw new Error(`unknown variable ${n}`);return __v[n];};',
    'const __chk=(v,n)=>{if(v===__UNDEF)throw new Error(`unknown variable ${n}`);return v;};',
    'const __chkCap=(v,n)=>v!==__UNDEF?v:__getv(n);',
    'const __fns={};',
    'const __callFn=(fn,arity,name,args)=>{if(args.length!==arity)throw new Error(`${name} expects ${arity} args, got ${args.length}`);return fn(...args);};',
    'const __call=(name,args)=>{const e=__fns[name];if(!e)throw new Error(`unknown function ${name}`);'+
    'return __callFn(e.fn,e.arity,name,args);};'];
  let depth=0;const blocks=[];let moduleName=null;let loopSeq=0;
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    if(cur.trim())out.push(cur.trim());return out;};
  const emit=s=>out.push("  ".repeat(depth)+s);
  for(let li=0;li<v.ast.lines.length;li++){const l=v.ast.lines[li];
    if(SKIP.has(l.head))continue;
    if(l.head==="VERIFY"&&!/^last\s*==/.test(l.frame)&&!/^contains:/.test(l.frame)){
      emit(`if (!(${exprJs(l.frame)})) throw new Error("VERIFY failed");`);continue;}
    if(!PROG.has(l.head))
      throw new Error(`codegen does not cover ${l.head}; use interpreter`);
    switch(l.head){
      case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
        emit(`${writeVar(m[1])} = ${exprJs(m[2])};`);break;}
      case "PRINT":emit(`__out.push(${exprJs(l.frame)});`);break;
      case "WHEN":emit(`if (${exprJs(l.frame)}) {`);depth++;blocks.push("WHEN");break;
      case "ELSE":depth--;emit("} else {");depth++;break;
      case "LOOP":{
        const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/);
        if(m){// EXAM-001 F-02: interpreter fixes bound/counter at entry;
          // body mutation of bound or loop var does not move the counter.
          const id=loopSeq++,cur=`__cur${id}`,endVar=`__end${id}`,lv=writeVar(m[1]);
          emit(`{ let ${cur} = Number(${exprJs(m[2])}), ${endVar} = Number(${exprJs(m[3])}); ${lv} = ${cur};`);
          emit(`while (${cur} <= ${endVar}) { __cap(); ${lv} = ${cur};`);
          depth++;blocks.push({loopFor:{cur,lv}});break;}
        else emit(`while (${exprJs(l.frame.replace(/^while\s+/,""))}) { __cap();`);
        depth++;blocks.push("LOOP");break;}
      case "MODULE":moduleName=l.frame.trim();blocks.push("MODULE");break;
      case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/);
        const items=m[2].trim()?splitTop(m[2]).map(exprJs):[];
        emit(`${writeVar(m[1])} = [${items.join(",")}];`);break;}
      case "PUSH":{const parts=splitTop(l.frame);
        emit(`${readVar(parts[0].trim())}.push(${exprJs(parts.slice(1).join(","))});`);break;}
      case "SETAT":{const parts=splitTop(l.frame);
        emit(`__setat(${readVar(parts[0].trim())},${exprJs(parts[1])},${exprJs(parts.slice(2).join(","))});`);break;}
      case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/);
        const fields=m[2].trim()?splitTop(m[2]).map(part=>{
          const fm=part.match(/^([a-z][a-z0-9_]*)\s*:\s*(.+)$/);
          return `${fm[1]}:${exprJs(fm[2])}`;}):[];
        emit(`${writeVar(m[1])} = {${fields.join(",")}};`);break;}
      case "SETF":{const parts=splitTop(l.frame);
        emit(`${readVar(parts[0].trim())}.${parts[1].trim()} = ${exprJs(parts.slice(2).join(","))};`);break;}
      case "FN":{const parts=l.frame.trim().split(/\s+/);
        const inModule=moduleName&&scopeStack.length===0;
        const id=fnSeq++;
        const fname=inModule?`${moduleName}_${parts[0]}`
          :scopeStack.length?`__fn${id}_${parts[0]}`:parts[0];
        const display=inModule?`${moduleName}.${parts[0]}`:parts[0];
        const params=new Set(parts.slice(1)),locals=new Set();
        // Pre-scan this FN's own locals (not nested FN/MODULE bodies):
        // SET/LIST/RECORD targets and LOOP variables are FN-local in the
        // interpreter and must not leak into __v (EXAM-001 F-03).
        const scanStack=[];
        for(let j=li+1;j<v.ast.lines.length;j++){const s=v.ast.lines[j];
          if(scanStack.length===0&&s.head==="END")break;
          if(["WHEN","LOOP","FN","MODULE"].includes(s.head)){
            if(s.head==="LOOP"&&!scanStack.some(x=>x==="FN"||x==="MODULE")){
              const lm0=s.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);
              if(lm0&&!params.has(lm0[1]))locals.add(lm0[1]);}
            scanStack.push(s.head);continue;}
          if(s.head==="END"){scanStack.pop();continue;}
          if(scanStack.some(x=>x==="FN"||x==="MODULE"))continue;
          const tm=s.frame.match(/^([a-z][a-z0-9_]*)\s*=/);
          if(["SET","LIST","RECORD"].includes(s.head)&&tm&&!params.has(tm[1]))
            locals.add(tm[1]);
          const lm=s.head==="LOOP"&&s.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);
          if(lm&&!params.has(lm[1]))locals.add(lm[1]);
        }
        // Register lexically before entering: calls in the defining frame
        // (and deeper frames) resolve to this closure, not the global
        // registry a recursive outer call would overwrite.
        if(scopeStack.length)
          curFrame().defs.set(parts[0],{fname,arity:parts.length-1});
        emit(`function ${fname}(${parts.slice(1).map(p=>`__p${id}_${p}`).join(",")}) {`);
        for(const name of locals)
          emit(`let __l${id}_${name} = ${capturedInit(name)};`);
        const frame={id,params,locals,defs:new Map()};
        frame.defs.set(parts[0],{fname,arity:parts.length-1});
        scopeStack.push(frame);
        blocks.push({fn:{fname,display,arity:parts.length-1}});break;}
      case "RETURN":emit(`return ${exprJs(l.frame)};`);break;
      case "END":{const kind=blocks.pop();
        if(kind==="MODULE"){moduleName=null;break;}
        if(kind&&kind.fn){scopeStack.pop();emit("}");
          emit(`__fns[${JSON.stringify(kind.fn.display)}] = {fn:${kind.fn.fname},arity:${kind.fn.arity}};`);}
        else if(kind&&kind.loopFor){depth--;
          emit(`${kind.loopFor.cur}++; ${kind.loopFor.lv} = ${kind.loopFor.cur}; } }`);}
        else {depth--;emit("}");}break;}
    }
  }
  out.push("return {output:__out,vars:__v,steps:__steps};");
  const code=out.join("\n");
  const fn=new Function(code);
  return {code,run:()=>fn()};
}
