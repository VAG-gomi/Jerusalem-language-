import {parse} from "./parser.mjs";
// Bounded static type checker: infers literal/variable types, flags
// arithmetic on non-numbers and type-changing reassignment, plus
// generics/classes-lite annotations checked statically:
//   SET [x: number = 1]  LIST [xs: number = 1, 2]  PUSH [xs, "s"] (error)
//   RECORD [p = age: 30]  SETF [p, age, "old"] (error, fixed shape)
//   INTERFACE [Shape = area: number, name: string]
//   INTERFACE [Named extends Shape = label: string]  (extends merges fields)
//   RECORD [p: Shape = area: 30, name: "x"]  (conformance checked)
// Checker-level only: no runtime classes/methods/full inference —
// unknown stays unknown.
const lit=s=>/^-?\d+(\.\d+)?$/.test(s)?"number":/^".*"$/.test(s)||/^'.*'$/.test(s)?"string":/^(true|false)$/.test(s)?"bool":null;
export function checkTypes(text){
  const errors=[],types={},elem={},shapes={},interfaces={};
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
    if(l.head==="SET"){const m=l.frame.match(/^(\w+)(?:\s*:\s*([\w<>]+))?\s*=\s*(.+)$/);if(!m)continue;
      const t=typeOf(m[3]);
      if(m[2]){const ann=m[2].match(/^list<(.+)>$/)?"list":m[2];
        if(t!=="unknown"&&ann!==t)errors.push(`${m[1]} annotated ${m[2]}, assigned ${t}`);
        const g=m[2].match(/^list<(.+)>$/);if(g)elem[m[1]]=g[1];
        types[m[1]]=ann;continue;}
      if(types[m[1]]&&t!=="unknown"&&types[m[1]]!==t)errors.push(`${m[1]} changes type ${types[m[1]]} -> ${t}`);
      if(t!=="unknown")types[m[1]]=t;}
    if(l.head==="LIST"){const m=l.frame.match(/^(\w+)(?:\s*:\s*(\w+))?\s*=\s*(.+)$/);
      if(m){types[m[1]]="list";if(m[2]){elem[m[1]]=m[2];
        for(const v of m[3].split(",")){const t=lit(v.trim());
          if(t&&t!==m[2])errors.push(`${m[1]} is list<${m[2]}>, element ${v.trim()} is ${t}`);}}}}
    if(l.head==="PUSH"){const m=l.frame.match(/^(\w+)\s*,\s*(.+)$/);
      if(m&&elem[m[1]]){const t=typeOf(m[2]);
        if(t!=="unknown"&&t!==elem[m[1]])errors.push(`push ${t} into list<${elem[m[1]]}> ${m[1]}`);}}
    if(l.head==="INTERFACE"){const m=l.frame.match(/^(\w+)(?:\s+extends\s+(\w+))?\s*=\s*(.+)$/);
      if(!m)errors.push(`bad INTERFACE declaration: ${l.frame}`);
      else{interfaces[m[1]]={};
        if(m[2]){if(!interfaces[m[2]])errors.push(`${m[1]} extends unknown interface ${m[2]}`);
          else Object.assign(interfaces[m[1]],interfaces[m[2]]);}
        for(const f of m[3].split(",")){const fm=f.match(/^\s*(\w+)\s*:\s*(\w+)\s*$/);
          if(fm)interfaces[m[1]][fm[1]]=fm[2];
          else errors.push(`bad interface field: ${f.trim()}`);}}}
    if(l.head==="RECORD"){const m=l.frame.match(/^(\w+)(?:\s*:\s*(\w+))?\s*=\s*(.+)$/);
      if(m){types[m[1]]="record";shapes[m[1]]={};
        for(const f of m[3].split(",")){const fm=f.match(/^\s*(\w+)\s*:\s*(.+)$/);
          if(fm)shapes[m[1]][fm[1]]=typeOf(fm[2]);}
        if(m[2]){const want=interfaces[m[2]];
          if(!want)errors.push(`${m[1]} annotated unknown interface ${m[2]}`);
          else{
            for(const [field,t] of Object.entries(want)){
              if(!(field in shapes[m[1]]))errors.push(`${m[1]} missing ${m[2]}.${field}`);
              else if(shapes[m[1]][field]!=="unknown"&&shapes[m[1]][field]!==t)
                errors.push(`${m[1]}.${field} is ${shapes[m[1]][field]}, interface ${m[2]} wants ${t}`);}
            for(const field of Object.keys(shapes[m[1]]))
              if(!(field in want))errors.push(`${m[1]}.${field} not in interface ${m[2]}`);
            shapes[m[1]]={...want};}}}}
    if(l.head==="SETF"){const m=l.frame.match(/^(\w+)\s*,\s*(\w+)\s*,\s*(.+)$/);
      if(m&&shapes[m[1]]){const want=shapes[m[1]][m[2]];
        if(!want)errors.push(`${m[1]} has no field ${m[2]} (fixed shape)`);
        else{const t=typeOf(m[3]);if(t!=="unknown"&&t!==want)
          errors.push(`${m[1]}.${m[2]} is ${want}, assigned ${t}`);}}}
    if(l.head==="VERIFY")typeOf(l.frame);
  }
  return {ok:errors.length===0,types,elem,shapes,interfaces,errors};
}
