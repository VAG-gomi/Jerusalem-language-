// Safe expression evaluator: numbers, strings, variables, arithmetic,
// comparison, logic, function calls. No eval, no host access.
const cache=new Map();
export function parseExpr(src){
  if(cache.has(src))return cache.get(src);
  const toks=[];let i=0;
  while(i<src.length){
    const c=src[i];
    if(/\s/.test(c)){i++;continue;}
    if(/[0-9]/.test(c)){let j=i;while(j<src.length&&/[0-9.]/.test(src[j]))j++;
      toks.push({t:"num",v:Number(src.slice(i,j))});i=j;continue;}
    if(c==='"'||c==="'"){let j=src.indexOf(c,i+1);if(j<0)throw new Error("unterminated string");
      toks.push({t:"str",v:src.slice(i+1,j)});i=j+1;continue;}
    if(/[A-Za-z_]/.test(c)){let j=i;while(j<src.length&&/[A-Za-z0-9_.]/.test(src[j]))j++;
      toks.push({t:"id",v:src.slice(i,j)});i=j;continue;}
    const two=src.slice(i,i+2);
    if(["==","!=","<=",">=","&&","||"].includes(two)){toks.push({t:"op",v:two});i+=2;continue;}
    if("+-*/%<>()!,".includes(c)){toks.push({t:"op",v:c});i++;continue;}
    throw new Error(`bad character in expression: ${c}`);
  }
  let p=0;const peek=()=>toks[p],next=()=>toks[p++];
  const peekOp=v=>peek()?.t==="op"&&peek()?.v===v;
  const expect=v=>{const t=next();if(!t||t.v!==v)throw new Error(`expected ${v}`);};
  function or(){let l=and();while(peekOp("||")){next();l={op:"||",l,r:and()};}return l;}
  function and(){let l=cmp();while(peekOp("&&")){next();l={op:"&&",l,r:cmp()};}return l;}
  function cmp(){let l=add();while(peek()?.t==="op"&&["==","!=","<",">","<=",">="].includes(peek()?.v)){
    const op=next().v;l={op,l,r:add()};}return l;}
  function add(){let l=mul();while(peek()?.t==="op"&&["+","-"].includes(peek()?.v)){
    const op=next().v;l={op,l,r:mul()};}return l;}
  function mul(){let l=unary();while(peek()?.t==="op"&&["*","/","%"].includes(peek()?.v)){
    const op=next().v;l={op,l,r:unary()};}return l;}
  function unary(){if(peekOp("-")){next();return {op:"neg",l:unary()};}
    if(peekOp("!")){next();return {op:"not",l:unary()};}return atom();}
  function atom(){const t=next();if(!t)throw new Error("unexpected end of expression");
    if(t.t==="num"||t.t==="str")return {lit:t.v};
    if(t.t==="op"&&t.v==="("){const e=or();expect(")");return e;}
    if(t.t==="id"){
      if(t.v==="true")return {lit:true};
      if(t.v==="false")return {lit:false};
      if(peekOp("(")){next();const args=[];
        if(!peekOp(")")){args.push(or());while(peekOp(",")){next();args.push(or());}}
        expect(")");return {call:t.v,args};}
      return {var:t.v};}
    throw new Error(`unexpected token ${t.v}`);}
  const ast=or();
  if(p<toks.length)throw new Error(`trailing tokens in expression: ${src}`);
  cache.set(src,ast);return ast;
}
export async function evalExpr(src,env,callFn){
  const ev=async n=>{
    if("lit"in n)return n.lit;
    if(n.var){if(!env.has(n.var))throw new Error(`unknown variable ${n.var}`);
      return env.get(n.var);}
    if(n.call){const args=[];for(const a of n.args)args.push(await ev(a));
      return callFn(n.call,args);}
    if(n.op==="neg")return -(await ev(n.l));
    if(n.op==="not")return !(await ev(n.l));
    if(n.op==="&&")return Boolean(await ev(n.l))&&Boolean(await ev(n.r));
    if(n.op==="||")return Boolean(await ev(n.l))||Boolean(await ev(n.r));
    const l=await ev(n.l),r=await ev(n.r);
    switch(n.op){
      case "+":return (typeof l==="string"||typeof r==="string")?String(l)+String(r):l+r;
      case "-":return l-r;case "*":return l*r;
      case "/":if(r===0)throw new Error("division by zero");return l/r;
      case "%":if(r===0)throw new Error("modulo by zero");return l%r;
      case "==":return l===r;case "!=":return l!==r;
      case "<":return l<r;case ">":return l>r;
      case "<=":return l<=r;case ">=":return l>=r;
    }
    throw new Error(`bad operator ${n.op}`);
  };
  return ev(parseExpr(src));
}
// Synchronous fast path for call-free expressions (benchmark hardening).
export function evalExprSync(src,env){
  const ev=n=>{
    if("lit"in n)return n.lit;
    if(n.var){if(!env.has(n.var))throw new Error(`unknown variable ${n.var}`);
      return env.get(n.var);}
    if(n.call)throw new Error("__needs_async__");
    if(n.op==="neg")return -ev(n.l);
    if(n.op==="not")return !ev(n.l);
    if(n.op==="&&")return Boolean(ev(n.l))&&Boolean(ev(n.r));
    if(n.op==="||")return Boolean(ev(n.l))||Boolean(ev(n.r));
    const l=ev(n.l),r=ev(n.r);
    switch(n.op){
      case "+":return (typeof l==="string"||typeof r==="string")?String(l)+String(r):l+r;
      case "-":return l-r;case "*":return l*r;
      case "/":if(r===0)throw new Error("division by zero");return l/r;
      case "%":if(r===0)throw new Error("modulo by zero");return l%r;
      case "==":return l===r;case "!=":return l!==r;
      case "<":return l<r;case ">":return l>r;
      case "<=":return l<=r;case ">=":return l>=r;
    }
    throw new Error(`bad operator ${n.op}`);
  };
  return ev(parseExpr(src));
}
