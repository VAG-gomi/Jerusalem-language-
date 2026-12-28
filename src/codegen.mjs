import {validate} from "./validator.mjs";
import {parseExpr} from "./expr.mjs";
import fs from "node:fs";import path from "node:path";
import {BUILTINS,BUILTIN_JS} from "./builtins.mjs";
import {fileURLToPath} from "node:url";
const STD_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
// Jerusalem -> native JS codegen for the programming core.
// Reference interpreter stays truth; codegen must match it identically.
const PROG=new Set(["SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF"]);
const SKIP=new Set(["ASL","GOAL","HOLD","REPORT","JSD","CONTEXT","TARGET","COST"]);
function exprJs(src){
  const gen=n=>{
    if("lit"in n)return JSON.stringify(n.lit);
    if(n.var)return `__v.${n.var}`;
    if(n.call){
      if(n.call==="get")return `__get(${gen(n.args[0])},${gen(n.args[1])})`;
      if(n.call==="getf")return `__getf(${gen(n.args[0])},${gen(n.args[1])})`;
      if(n.call==="len")return `(${gen(n.args[0])}).length`;
      if(n.call==="sum")return `(${gen(n.args[0])}).reduce((a,x)=>a+Number(x),0)`;
      if(n.call in BUILTINS)return `__b.${n.call}(${n.args.map(gen).join(",")})`;
      return `${n.call.replace(".","_")}(${n.args.map(gen).join(",")})`;}
    if(n.op==="neg")return `(-${gen(n.l)})`;
    if(n.op==="not")return `(!${gen(n.l)})`;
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
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const out=[BUILTIN_JS,"const __out=[];const __v={};let __steps=0;",
    `const __cap=()=>{if((++__steps&1023)===0&&__steps>${maxSteps})throw new Error("step cap exceeded");};`,
    'const __add=(a,b)=>(typeof a==="string"||typeof b==="string")?String(a)+String(b):a+b;',
    'const __div=(a,b,op)=>{if(b===0)throw new Error(op==="/"?"division by zero":"modulo by zero");return op==="/"?a/b:a%b;};',
    'const __get=(a,i)=>{if(i<0||i>=a.length)throw new Error(`index ${i} out of bounds len ${a.length}`);return a[i];};',
    'const __setat=(a,i,v)=>{if(i<0||i>=a.length)throw new Error(`index ${i} out of bounds len ${a.length}`);a[i]=v;};',
    'const __getf=(o,f)=>{if(!(f in o))throw new Error(`no field ${f}`);return o[f];};'];
  let depth=0;const blocks=[];let moduleName=null;
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    if(cur.trim())out.push(cur.trim());return out;};
  const emit=s=>out.push("  ".repeat(depth)+s);
  for(const l of v.ast.lines){
    if(SKIP.has(l.head))continue;
    if(l.head==="VERIFY"&&!/^last\s*==/.test(l.frame)&&!/^contains:/.test(l.frame)){
      emit(`if (!(${exprJs(l.frame)})) throw new Error("VERIFY failed");`);continue;}
    if(!PROG.has(l.head))
      throw new Error(`codegen does not cover ${l.head}; use interpreter`);
    switch(l.head){
      case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
        emit(`__v.${m[1]} = ${exprJs(m[2])};`);break;}
      case "PRINT":emit(`__out.push(${exprJs(l.frame)});`);break;
      case "WHEN":emit(`if (${exprJs(l.frame)}) {`);depth++;blocks.push("WHEN");break;
      case "ELSE":depth--;emit("} else {");depth++;break;
      case "LOOP":{
        const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/);
        if(m)emit(`for (__v.${m[1]} = ${exprJs(m[2])}; __v.${m[1]} <= ${exprJs(m[3])}; __v.${m[1]}++) { __cap();`);
        else emit(`while (${exprJs(l.frame.replace(/^while\s+/,""))}) { __cap();`);
        depth++;blocks.push("LOOP");break;}
      case "MODULE":moduleName=l.frame.trim();blocks.push("MODULE");break;
      case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/);
        const items=m[2].trim()?splitTop(m[2]).map(exprJs):[];
        emit(`__v.${m[1]} = [${items.join(",")}];`);break;}
      case "PUSH":{const parts=splitTop(l.frame);
        emit(`__v.${parts[0]}.push(${exprJs(parts.slice(1).join(","))});`);break;}
      case "SETAT":{const parts=splitTop(l.frame);
        emit(`__setat(__v.${parts[0]},${exprJs(parts[1])},${exprJs(parts.slice(2).join(","))});`);break;}
      case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/);
        const fields=m[2].trim()?splitTop(m[2]).map(part=>{
          const fm=part.match(/^([a-z][a-z0-9_]*)\s*:\s*(.+)$/);
          return `${fm[1]}:${exprJs(fm[2])}`;}):[];
        emit(`__v.${m[1]} = {${fields.join(",")}};`);break;}
      case "SETF":{const parts=splitTop(l.frame);
        emit(`__v.${parts[0]}.${parts[1].trim()} = ${exprJs(parts.slice(2).join(","))};`);break;}
      case "FN":{const parts=l.frame.trim().split(/\s+/);
        const fname=moduleName?`${moduleName}_${parts[0]}`:parts[0];
        emit(`function ${fname}(${parts.slice(1).map(p=>`__p_${p}`).join(",")}) {`);
        depth++;
        emit("const __save={...__v};");
        for(const p of parts.slice(1))emit(`__v.${p}=__p_${p};`);
        emit("try {");depth++;blocks.push("FN");break;}
      case "RETURN":emit(`return ${exprJs(l.frame)};`);break;
      case "END":{const kind=blocks.pop();
        if(kind==="MODULE"){moduleName=null;break;}
        depth--;
        if(kind==="FN"){emit("} finally { for(const k of Object.keys(__v)) if(!(k in __save)) delete __v[k]; Object.assign(__v,__save); }");depth--;emit("}");}
        else emit("}");break;}
    }
  }
  out.push("return {output:__out,vars:__v,steps:__steps};");
  const code=out.join("\n");
  const fn=new Function(code);
  return {code,run:()=>fn()};
}
