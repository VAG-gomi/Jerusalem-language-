import {validate} from "./validator.mjs";
import {parseExpr} from "./expr.mjs";
import fs from "node:fs";import path from "node:path";
import {BUILTIN_JS} from "./builtins.mjs";
import {fileURLToPath} from "node:url";
// A5: explicit call-depth bound for native-JS recursion. The
// interpreter (async) and browser (stack machine) recurse far
// deeper; fast/selfhost fail deterministically here instead of
// overflowing the host stack at a host-dependent threshold.
// Use runAuto/interpreter for deeper recursion.
export const MAX_CALL_DEPTH=1000;
const STD_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
// Jerusalem -> native JS codegen for the programming core.
// Reference interpreter stays truth; codegen must match it identically:
// single namespace (builtins are initial bindings in __b, shadowed by
// user definitions in __v / FN-local slots; later definition wins),
// exact arity, integer indices, strict operators, own-field access,
// executable top-level MODULE, FN with no RETURN yields null.
const PROG=new Set(["SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","VERIFY"]);
const SKIP=new Set(["ASL","GOAL","HOLD","REPORT","JSD","CONTEXT","TARGET","COST","INTERFACE"]);
let scopeStack=[],fnSeq=0;
const curFrame=()=>scopeStack[scopeStack.length-1]||null;
// Lexical capture: reads search enclosing FN frames (unique JS names
// per frame, so shadowing cannot TDZ/collide); writes stay in the
// current frame. A local slot holding __UNDEF means "not set yet in
// this frame": reads fall through to the global/builtin binding,
// matching the interpreter's environment chain.
function readVar(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))
      return `__chkCap(__l${f.id}_${name},${JSON.stringify(name)})`;}
  return `__getv(${JSON.stringify(name)})`;
}
function writeVar(name){
  const f=curFrame();
  if(f&&f.params.has(name))return `__p${f.id}_${name}`;
  if(f&&f.locals.has(name))return `__l${f.id}_${name}`;
  return `__v[${JSON.stringify(name)}]`;
}
function capturedInit(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))
      return `(__l${f.id}_${name}!==__UNDEF?__l${f.id}_${name}:__getvOrUndef(${JSON.stringify(name)}))`;}
  return `__getvOrUndef(${JSON.stringify(name)})`;
}
function exprJs(src){
  const gen=n=>{
    if("lit"in n){
      // A2: JSON.stringify(Infinity) is "null"; emit the value.
      if(typeof n.lit==="number"&&!Number.isFinite(n.lit))
        return n.lit>0?"Infinity":"(-Infinity)";
      return JSON.stringify(n.lit);}
    if(n.var)return readVar(n.var);
    if(n.field)return `__field(${gen(n.field)},${JSON.stringify(n.name)})`;
    if(n.call)
      return `__invoke(${gen(n.call)},${JSON.stringify(n.name)},[${n.args.map(gen).join(",")}])`;
    if(n.op==="neg")return `__neg(${gen(n.l)})`;
    if(n.op==="not")return `(!(${gen(n.l)}))`;
    if(n.op==="&&")return `(Boolean(${gen(n.l)}) && Boolean(${gen(n.r)}))`;
    if(n.op==="||")return `(Boolean(${gen(n.l)}) || Boolean(${gen(n.r)}))`;
    return `__bin(${JSON.stringify(n.op)},${gen(n.l)},${gen(n.r)})`;
  };
  return gen(parseExpr(src));
}
export function compileToJs(text,{maxSteps=10000000,importDir=null}={}){
  // A13: never interpolate an unvalidated option into generated JS.
  if(typeof maxSteps!=="number"||!Number.isFinite(maxSteps)||maxSteps<0)
    throw new Error(`compileToJs: maxSteps must be a finite non-negative number, got ${typeof maxSteps==="string"?JSON.stringify(maxSteps):String(maxSteps)}`);
  if(importDir!==null&&typeof importDir!=="string")
    throw new Error("compileToJs: importDir must be a string or null");
  const expand=(src,seen)=>{
    return src.split(/\r?\n/).flatMap(line=>{
      const m=line.trim().match(/^IMPORT(?:\s+[!?>~&])?(?:\s+@[NKSJ])?\s*\[([a-z][a-z0-9_-]*)\]$/);
      if(!m)return [line];
      if(seen.has(m[1]))throw new Error(`import cycle ${m[1]}`);
      // A9: containment on real paths (symlink cannot escape).
      let file=null;
      if(importDir){
        const candidate=path.join(importDir,`${m[1]}.jerusalem`);
        let exists=true;try{fs.lstatSync(candidate);}catch{exists=false;}
        if(exists){
          let real,root;
          try{real=fs.realpathSync(candidate);root=fs.realpathSync(importDir);}
          catch{throw new Error(`import not found ${m[1]}`);}
          if(real!==root&&!real.startsWith(root+path.sep))
            throw new Error("import escapes importDir");
          if(!fs.statSync(real).isFile())
            throw new Error(`import not found ${m[1]}`);
          file=real;
        }
      }
      if(!file){
        const stdFile=path.join(STD_DIR,`${m[1]}.jerusalem`);
        if(fs.existsSync(stdFile))file=stdFile;
        else throw new Error(`import not found ${m[1]}`);
      }
      // A10: read fresh every compile; no cache to go stale when
      // an imported file changes in a long-lived process.
      const imported=fs.readFileSync(file,"utf8");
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
  const out=[BUILTIN_JS,
    "const __out=[];const __v=Object.create(null);let __steps=0;let __last=null;",
    `const __cap=()=>{if(++__steps>${maxSteps})throw new Error("step cap exceeded");};`,
    "let __depth=0;",
    'const __display=v=>{if(typeof v==="function")return "<function>";'+
    'if(v!==null&&typeof v==="object"){const seen=new Set();try{return JSON.stringify(v,(k,x)=>{'+
    'if(typeof x==="function")return "<function>";'+
    'if(x!==null&&typeof x==="object"){if(seen.has(x))return "<circular>";seen.add(x);}return x;});}'+
    'catch{return "<unserializable>";}}return String(v);};',
    'const __tn=v=>v===null?"null":Array.isArray(v)?"list":typeof v;',
    'const __bin=(op,a,b)=>{switch(op){'+
    'case "+":if(typeof a==="number"&&typeof b==="number")return a+b;'+
    'if((typeof a==="string"||typeof b==="string")&&["string","number","boolean"].includes(typeof a)&&["string","number","boolean"].includes(typeof b))return String(a)+String(b);'+
    'throw new Error("+ needs numbers or string concatenation, got "+__tn(a)+" + "+__tn(b));'+
    'case "-":case "*":case "/":case "%":'+
    'if(typeof a!=="number"||typeof b!=="number")throw new Error(op+" needs numbers, got "+__tn(a)+" "+op+" "+__tn(b));'+
    'if((op==="/"||op==="%")&&b===0)throw new Error(op==="/"?"division by zero":"modulo by zero");'+
    'return op==="-"?a-b:op==="*"?a*b:op==="/"?a/b:a%b;'+
    'case "==":return a===b;case "!=":return a!==b;'+
    'default:if(!((typeof a==="number"&&typeof b==="number")||(typeof a==="string"&&typeof b==="string")))'+
    'throw new Error(op+" needs two numbers or two strings, got "+__tn(a)+" "+op+" "+__tn(b));'+
    'return op==="<"?a<b:op===">"?a>b:op==="<="?a<=b:a>=b;}};',
    'const __neg=a=>{if(typeof a!=="number")throw new Error("unary - needs a number, got "+__tn(a));return -a;};',
    'const __field=(o,f)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("field access ."+f+" needs a record");'+
    'if(!Object.prototype.hasOwnProperty.call(o,f))throw new Error("no field "+f);return o[f];};',
    'const __push=(a,v)=>{if(!Array.isArray(a))throw new Error("PUSH needs a list");a.push(v);return a;};',
    'const __setat=(a,i,v)=>{if(!Array.isArray(a))throw new Error("SETAT needs a list");'+
    'if(!Number.isInteger(i)||i<0||i>=a.length)throw new Error("index "+i+" out of bounds len "+a.length);a[i]=v;return a;};',
    'const __record=(...kv)=>{const o={};for(let i=0;i<kv.length;i+=2)'+
    'Object.defineProperty(o,kv[i],{value:kv[i+1],enumerable:true,writable:true,configurable:true});return o;};',
    'const __setf=(o,f,v)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("SETF needs a record");'+
    'Object.defineProperty(o,f,{value:v,enumerable:true,writable:true,configurable:true});return o;};',
    'const __loopNum=v=>{if(typeof v!=="number")throw new Error("LOOP bounds must be numbers");return v;};',
    'const __UNDEF=Symbol("undef");',
    'const __getv=n=>{if(Object.prototype.hasOwnProperty.call(__v,n))return __v[n];'+
    'if(Object.prototype.hasOwnProperty.call(__b,n))return __b[n];'+
    'throw new Error("unknown variable "+n);};',
    'const __getvOrUndef=n=>Object.prototype.hasOwnProperty.call(__v,n)?__v[n]:'+
    'Object.prototype.hasOwnProperty.call(__b,n)?__b[n]:__UNDEF;',
    'const __chkCap=(v,n)=>v!==__UNDEF?v:__getv(n);',
    'const __invoke=(fn,name,args)=>{if(typeof fn!=="function")throw new Error("not callable: "+name);'+
    'if(args.length!==fn.length)throw new Error(name+" expects "+fn.length+" args, got "+args.length);'+
    `if(++__depth>${MAX_CALL_DEPTH}){__depth--;throw new Error("call depth cap ${MAX_CALL_DEPTH} exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}`+
    'try{return fn(...args);}finally{__depth--;}};'];
  let depth=0;const blocks=[];let loopSeq=0;
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    out.push(cur.trim());return out;};
  const emit=s=>out.push("  ".repeat(depth)+s);
  const currentModule=()=>{
    for(let i=blocks.length-1;i>=0;i--){
      if(blocks[i].fn)return null;
      if(blocks[i].module)return blocks[i].module;
    }
    return null;
  };
  for(let li=0;li<v.ast.lines.length;li++){const l=v.ast.lines[li];
    if(SKIP.has(l.head))continue;
    if(!PROG.has(l.head))
      throw new Error(`codegen does not cover ${l.head}; use interpreter`);
    switch(l.head){
      case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/s);
        emit(`__last = (${writeVar(m[1])} = ${exprJs(m[2])});`);break;}
      case "PRINT":emit(`__last = ${exprJs(l.frame)}; __out.push(__last);`);break;
      case "VERIFY":{
        if(l.operator==="?"){emit(`throw new Error("VERIFY ? natural-language assertion cannot be mechanically verified");`);break;}
        const eq=l.frame.match(/^last\s*==\s*(.*)$/s);
        const has=l.frame.match(/^contains:\s*(.*)$/s);
        if(eq)emit(`if (__display(__last) !== ${JSON.stringify(eq[1].trim())}) throw new Error("VERIFY failed");`);
        else if(has)emit(`if (!__display(__last).includes(${JSON.stringify(has[1].trim())})) throw new Error("VERIFY failed");`);
        else emit(`if (!(${exprJs(l.frame)})) throw new Error("VERIFY failed");`);
        break;}
      case "WHEN":emit(`if (${exprJs(l.frame)}) {`);depth++;blocks.push({kind:"WHEN"});break;
      case "ELSE":depth--;emit("} else {");depth++;break;
      case "LOOP":{
        const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/s);
        if(m){// Bound/counter fixed at entry; body mutation of the
          // bound or loop var does not move the counter.
          const id=loopSeq++,cur=`__cur${id}`,endVar=`__end${id}`,lv=writeVar(m[1]);
          emit(`{ let ${cur} = __loopNum(${exprJs(m[2])}), ${endVar} = __loopNum(${exprJs(m[3])}); ${lv} = ${cur};`);
          emit(`while (${cur} <= ${endVar}) { __cap(); ${lv} = ${cur};`);
          depth++;blocks.push({loopFor:{cur,lv}});break;}
        emit(`while (${exprJs(l.frame.replace(/^while\s+/,""))}) { __cap();`);
        depth++;blocks.push({kind:"LOOP"});break;}
      case "MODULE":{
        const name=l.frame.trim();
        emit(`__v[${JSON.stringify(name)}] = {};`);
        blocks.push({module:name});break;}
      case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/s);
        const items=m[2].trim()?splitTop(m[2]).map(exprJs):[];
        emit(`__last = (${writeVar(m[1])} = [${items.join(",")}]);`);break;}
      case "PUSH":{const parts=splitTop(l.frame);
        emit(`__last = __push(${readVar(parts[0].trim())}, ${exprJs(parts[1])});`);break;}
      case "SETAT":{const parts=splitTop(l.frame);
        emit(`__last = __setat(${readVar(parts[0].trim())}, ${exprJs(parts[1])}, ${exprJs(parts[2])});`);break;}
      case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s);
        const fields=m[2].trim()?splitTop(m[2]).flatMap(part=>{
          const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s);
          return [JSON.stringify(fm[1]),exprJs(fm[2])];}):[];
        emit(`__last = (${writeVar(m[1])} = __record(${fields.join(",")}));`);break;}
      case "SETF":{const parts=splitTop(l.frame);
        emit(`__last = __setf(${readVar(parts[0].trim())}, ${JSON.stringify(parts[1].trim())}, ${exprJs(parts[2])});`);break;}
      case "FN":{const parts=l.frame.trim().split(/\s+/);
        const id=fnSeq++;
        const params=new Set(parts.slice(1)),locals=new Set();
        // Pre-scan this FN's own locals (not nested FN bodies):
        // SET/LIST/RECORD targets, LOOP variables and nested FN
        // names are FN-local and must not leak into __v.
        const scanStack=[];
        for(let j=li+1;j<v.ast.lines.length;j++){const s=v.ast.lines[j];
          if(scanStack.length===0&&s.head==="END")break;
          if(["WHEN","LOOP","FN","MODULE"].includes(s.head)){
            if(!scanStack.some(x=>x==="FN"||x==="MODULE")){
              if(s.head==="LOOP"){
                const lm0=s.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);
                if(lm0&&!params.has(lm0[1]))locals.add(lm0[1]);}
              if(s.head==="FN"){
                const fn0=s.frame.trim().split(/\s+/)[0];
                if(!params.has(fn0))locals.add(fn0);}
            }
            scanStack.push(s.head);continue;}
          if(s.head==="END"){scanStack.pop();continue;}
          if(scanStack.some(x=>x==="FN"||x==="MODULE"))continue;
          const tm=s.frame.match(/^([a-z][a-z0-9_]*)\s*=/);
          if(["SET","LIST","RECORD"].includes(s.head)&&tm&&!params.has(tm[1]))
            locals.add(tm[1]);
        }
        const mod=currentModule();
        const target=mod
          ?`__setf(__v[${JSON.stringify(mod)}], ${JSON.stringify(parts[0])}, `
          :`${writeVar(parts[0])} = `;
        emit(`${target}function(${parts.slice(1).map(p=>`__p${id}_${p}`).join(",")}) {`);
        for(const name of locals)
          emit(`let __l${id}_${name} = ${capturedInit(name)};`);
        scopeStack.push({id,params,locals});
        blocks.push({fn:{mod}});depth++;break;}
      case "RETURN":emit(`return ${exprJs(l.frame)};`);break;
      case "END":{const kind=blocks.pop();
        if(kind.module)break;
        if(kind.fn){scopeStack.pop();depth--;
          emit(kind.fn.mod?"return null; });":"return null; };");}
        else if(kind.loopFor){depth--;
          emit(`${kind.loopFor.cur}++; ${kind.loopFor.lv} = ${kind.loopFor.cur}; } }`);}
        else {depth--;emit("}");}break;}
    }
  }
  out.push("return {output:__out,vars:__v,steps:__steps};");
  const code=out.join("\n");
  const fn=new Function(code);
  return {code,run:()=>fn()};
}
