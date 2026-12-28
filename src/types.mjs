import {parse} from "./parser.mjs";
// Bounded static type checker: infers literal/variable types, flags
// arithmetic on non-numbers and type-changing reassignment. Not generics,
// classes, or full inference — unknown stays unknown, never guessed.
const lit=s=>/^-?\d+(\.\d+)?$/.test(s)?"number":/^".*"$/.test(s)?"string":/^(true|false)$/.test(s)?"bool":null;
export function checkTypes(text){
  const errors=[],types={};
  let lines; try{lines=parse(text).lines;}catch(e){return {ok:false,types,errors:[e.message]};}
  const typeOf=expr=>{
    expr=expr.trim(); const l=lit(expr); if(l)return l;
    if(/^[A-Za-z_]\w*$/.test(expr))return types[expr]||"unknown";
    if(/==|!=|<=|>=|<|>/.test(expr))return "bool";
    if(/[+\-*/%]/.test(expr)){
      for(const id of expr.match(/[A-Za-z_]\w*/g)||[])
        if(types[id]&&types[id]!=="number")errors.push(`${id} is ${types[id]}, used in arithmetic`);
      for(const s of expr.match(/"[^"]*"/g)||[])errors.push(`string literal used in arithmetic`);
      return "number";
    }
    return "unknown";
  };
  for(const l of lines){
    if(l.head==="SET"){const m=l.frame.match(/^(\w+)\s*=\s*(.+)$/);if(!m)continue;
      const t=typeOf(m[2]);
      if(types[m[1]]&&t!=="unknown"&&types[m[1]]!==t)errors.push(`${m[1]} changes type ${types[m[1]]} -> ${t}`);
      if(t!=="unknown")types[m[1]]=t;}
    if(l.head==="LIST"){const m=l.frame.match(/^(\w+)/);if(m)types[m[1]]="list";}
    if(l.head==="RECORD"){const m=l.frame.match(/^(\w+)/);if(m)types[m[1]]="record";}
    if(l.head==="VERIFY")typeOf(l.frame);
  }
  return {ok:errors.length===0,types,errors};
}
