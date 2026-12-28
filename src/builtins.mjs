// Jerusalem standard builtins: one definition, interpreter and
// codegen must agree. BUILTIN_JS is the same table as JS source.
// Builtins are initial bindings in the single namespace: a user
// FN/SET with the same name shadows the builtin (later definition
// wins), and calling a shadowed non-function fails. Arity is exact
// everywhere (BUILTIN_ARITY); extra/missing args never silently drop.
// Numeric builtins coerce with Number() (sum of strings is NaN, the
// established B-06 semantics); list builtins require a list.
const needList = (list, name) => {
  if (!Array.isArray(list)) throw new Error(`${name} needs a list`);
  return list;
};
export const BUILTINS = {
  get: (arr, idx) => {
    needList(arr, "get");
    if (!Number.isInteger(idx) || idx < 0 || idx >= arr.length)
      throw new Error(`index ${idx} out of bounds len ${arr.length}`);
    return arr[idx];
  },
  len: arr => needList(arr, "len").length,
  sum: arr => needList(arr, "sum").reduce((a, x) => a + Number(x), 0),
  getf: (obj, field) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj))
      throw new Error("getf needs a record");
    if (!Object.prototype.hasOwnProperty.call(obj, field))
      throw new Error(`no field ${field}`);
    return obj[field];
  },
  abs: x => Math.abs(Number(x)),
  min: (a, b) => Math.min(Number(a), Number(b)),
  max: (a, b) => Math.max(Number(a), Number(b)),
  sqrt: x => { if (Number(x) < 0) throw new Error("sqrt of negative"); return Math.sqrt(Number(x)); },
  floor: x => Math.floor(Number(x)),
  ceil: x => Math.ceil(Number(x)),
  round: x => Math.round(Number(x)),
  pow: (a, b) => Math.pow(Number(a), Number(b)),
  upper: s => String(s).toUpperCase(),
  lower: s => String(s).toLowerCase(),
  trim: s => String(s).trim(),
  tlen: s => String(s).length,
  contains: (s, part) => String(s).includes(String(part)),
  starts: (s, part) => String(s).startsWith(String(part)),
  ends: (s, part) => String(s).endsWith(String(part)),
  split: (s, sep) => String(s).split(String(sep)),
  join: (list, sep) => needList(list, "join").map(String).join(String(sep)),
  reverse: list => [...needList(list, "reverse")].reverse(),
  sort: list => [...needList(list, "sort")].sort((a, b) => Number(a) - Number(b)),
  avg: list => needList(list, "avg").reduce((a, x) => a + Number(x), 0) / list.length,
  maxlist: list => Math.max(...needList(list, "maxlist").map(Number)),
  minlist: list => Math.min(...needList(list, "minlist").map(Number)),
  tojson: x => JSON.stringify(x),
  fromjson: s => JSON.parse(String(s)),
  substr: (s, a, b) => String(s).slice(a, b),
  indexof: (s, part) => String(s).indexOf(String(part)),
  charat: (s, i) => String(s).charAt(i),
  chr: n => String.fromCharCode(n),
  codeat: (s, i) => String(s).charCodeAt(i),
};
export const BUILTIN_ARITY = Object.fromEntries(
  Object.entries(BUILTINS).map(([k, f]) => [k, f.length]));
export const BUILTIN_JS = `const __needList=(l,n)=>{if(!Array.isArray(l))throw new Error(n+" needs a list");return l;};
const __b={
get:(a,i)=>{__needList(a,"get");if(!Number.isInteger(i)||i<0||i>=a.length)throw new Error("index "+i+" out of bounds len "+a.length);return a[i];},
len:a=>__needList(a,"len").length,
sum:a=>__needList(a,"sum").reduce((x,y)=>x+Number(y),0),
getf:(o,f)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("getf needs a record");if(!Object.prototype.hasOwnProperty.call(o,f))throw new Error("no field "+f);return o[f];},
abs:x=>Math.abs(Number(x)),min:(a,b)=>Math.min(Number(a),Number(b)),
max:(a,b)=>Math.max(Number(a),Number(b)),
sqrt:x=>{if(Number(x)<0)throw new Error("sqrt of negative");return Math.sqrt(Number(x));},
floor:x=>Math.floor(Number(x)),ceil:x=>Math.ceil(Number(x)),
round:x=>Math.round(Number(x)),pow:(a,b)=>Math.pow(Number(a),Number(b)),
upper:s=>String(s).toUpperCase(),lower:s=>String(s).toLowerCase(),
trim:s=>String(s).trim(),tlen:s=>String(s).length,
contains:(s,p)=>String(s).includes(String(p)),
starts:(s,p)=>String(s).startsWith(String(p)),
ends:(s,p)=>String(s).endsWith(String(p)),
split:(s,sep)=>String(s).split(String(sep)),
join:(l,sep)=>__needList(l,"join").map(String).join(String(sep)),
reverse:l=>[...__needList(l,"reverse")].reverse(),
sort:l=>[...__needList(l,"sort")].sort((a,b)=>Number(a)-Number(b)),
substr:(s,a,b)=>String(s).slice(a,b),indexof:(s,p)=>String(s).indexOf(String(p)),
charat:(s,i)=>String(s).charAt(i),chr:n=>String.fromCharCode(n),
codeat:(s,i)=>String(s).charCodeAt(i),
avg:l=>__needList(l,"avg").reduce((a,x)=>a+Number(x),0)/l.length,
maxlist:l=>Math.max(...__needList(l,"maxlist").map(Number)),
minlist:l=>Math.min(...__needList(l,"minlist").map(Number)),
tojson:x=>JSON.stringify(x),fromjson:s=>JSON.parse(String(s))};`;
