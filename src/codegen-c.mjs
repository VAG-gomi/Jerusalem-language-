import {parse} from "./parser.mjs";
import {validate} from "./validator.mjs";
// Native codegen: Jerusalem programming core -> C -> machine code.
// Integer subset (SET/PRINT/WHEN/ELSE/LOOP/FN/RETURN/END).
// Interpreter remains truth; native must match identical answers.
export function compileToC(text){
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const lines=v.ast.lines;const fns=[];const body=[];
  const expr=e=>e.replace(/\btrue\b/g,"1").replace(/\bfalse\b/g,"0")
    .replace(/get\(([a-z][a-z0-9_]*),\s*([^(),]+)\)/g,"$1[$2]")
    .replace(/len\(([a-z][a-z0-9_]*)\)/g,"(long long)(sizeof($1)/sizeof($1[0]))")
    .replace(/\b([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*)\(/g,"$1_$2(")
    .replace(/getf\(([a-z][a-z0-9_]*),\s*"([a-z][a-z0-9_]*)"\)/g,"$1_$2");
  let i=0;
  const emit=(arr,l)=>{
    switch(l.head){
      case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
        arr.push(`long long ${m[1]} = ${expr(m[2])};`);break;}
      case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
        arr.push(`long long ${m[1]}[] = {${m[2]}};`);break;}
      case "PRINT":
        if(/^".*"$/.test(l.frame.trim()))
          arr.push(`puts(${l.frame.trim()});`);
        else if(/^'.*'$/.test(l.frame.trim()))
          arr.push(`puts("${l.frame.trim().slice(1,-1).replace(/"/g,'\\"')}");`);
        else arr.push(`printf("%lld\\n",(long long)(${expr(l.frame)}));`);
        break;
      case "WHEN":arr.push(`if(${expr(l.frame)}){`);break;
      case "ELSE":arr.push("}else{");break;
      case "LOOP":{const w=l.frame.match(/^while (.+)$/);
        if(w){arr.push(`while(${expr(w[1])}){`);break;}
        const m=l.frame.match(/^([a-z][a-z0-9_]*) from (.+) to (.+)$/);
        if(!m)throw new Error("C codegen: bad LOOP");
        arr.push(`for(long long ${m[1]}=${expr(m[2])};${m[1]}<=${expr(m[3])};${m[1]}++){`);
        break;}
      case "SETAT":{const m=l.frame.match(/^([a-z][a-z0-9_]*),\s*(.+),\s*(.+)$/);
        arr.push(`${m[1]}[${expr(m[2])}] = ${expr(m[3])};`);break;}
      case "VERIFY":arr.push(`if(!(${expr(l.frame)}))return 1;`);break;
      case "RETURN":arr.push(`return ${expr(l.frame)};`);break;
      case "END":arr.push("}");break;
      case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
        for(const part of m[2].split(",")){const kv=part.trim().match(/^([a-z][a-z0-9_]*):\s*(.+)$/);
          if(kv&&/^-?[0-9]+$/.test(kv[2].trim()))arr.push(`long long ${m[1]}_${kv[1]} = ${kv[2].trim()};`);}
        break;}
      case "SETF":{const m=l.frame.match(/^([a-z][a-z0-9_]*),\s*([a-z][a-z0-9_]*),\s*(.+)$/);
        arr.push(`${m[1]}_${m[2]} = ${expr(m[3])};`);break;}
      case "MODULE":case "IMPORT":break;
      case "ASL":case "GOAL":case "HOLD":case "REPORT":case "SHK":
      case "TNQ":case "JSD":break;
      default:throw new Error(`C codegen does not cover ${l.head}`);
    }
  };
  // SET inside loop redeclares in C: track declared, assign after first
  const declared=new Set();
  const emitTracked=(arr,l)=>{
    if(l.head==="SET"){
      const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
      if(declared.has(m[1])){arr.push(`${m[1]} = ${expr(m[2])};`);return;}
      declared.add(m[1]);
    }
    emit(arr,l);
  };
  let moduleName=null;
  while(i<lines.length){
    const l=lines[i];
    if(l.head==="MODULE"){moduleName=l.frame.trim();i++;continue;}
    if(l.head==="END"&&moduleName&&!body.length||l.head==="END"&&moduleName&&i>0&&lines[i-1].head==="END"){moduleName=null;i++;continue;}
    if(l.head==="FN"){
      const m=l.frame.match(/^([a-z][a-z0-9_]*)((?: [a-z][a-z0-9_]*)*)$/);
      const fnBody=[];const saved=new Set(declared);declared.clear();
      m[2].trim().split(/\s+/).filter(Boolean).forEach(p=>declared.add(p));
      i++;
      let depth=1;
      while(i<lines.length&&depth){
        if(["WHEN","LOOP","FN"].includes(lines[i].head))depth++;
        if(lines[i].head==="END"){depth--;if(!depth)break;}
        emitTracked(fnBody,lines[i]);i++;
      }
      declared.clear();saved.forEach(x=>declared.add(x));
      const params=m[2].trim()?m[2].trim().split(/\s+/)
        .map(p=>fnBody.join(" ").includes(p+"[")?`long long *${p}`:`long long ${p}`).join(","):"void";
      fns.push(`static long long ${moduleName?moduleName+"_"+m[1]:m[1]}(${params}){\n${fnBody.join("\n")}\n}`);
    }else emitTracked(body,l);
    i++;
  }
  return `#include <stdio.h>\n${fns.join("\n")}\nint main(void){\n${body.join("\n")}\nreturn 0;\n}\n`;
}
