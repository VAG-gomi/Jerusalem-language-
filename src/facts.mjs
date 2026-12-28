// Eve-inspired fact/reactive layer, Jerusalem-native code.
// Idea borrowed: facts + relationships react. No Eve code copied.
import {createHash} from "node:crypto";
export function createFacts(){
 const facts=new Map(),rules=[];
 // Distinct encoding: JSON.stringify collides NaN/Infinity with null
 // and drops undefined (Levels P09); tag non-JSON values explicitly.
 const enc=v=>v===undefined?["undef"]:typeof v==="number"&&!Number.isFinite(v)?
   ["num",String(v)]:typeof v==="bigint"?["bigint",String(v)]:["json",v];
 const proof=()=>createHash("sha256").update(
   JSON.stringify([...facts].sort().map(([k,v])=>[k,enc(v)]))).digest("hex");
 return {
  set(k,v){facts.set(k,v);for(const r of rules)r(Object.fromEntries(facts));return v},
  get(k){return facts.get(k)},
  rule(fn){rules.push(fn);fn(Object.fromEntries(facts))},
  commit(){return {facts:Object.fromEntries(facts),proof:proof()}}
 };
}
