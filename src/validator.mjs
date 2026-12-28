import {parse} from "./parser.mjs";
import {SOURCES} from "./grammar.mjs";
// Fail-closed gate: invalid never passes. Order is grammar.
// EXAM-003 G-01: split compounds (hyphen/underscore/camelCase/digit
// boundaries) so send-money, sendMoney, delete_file cannot hide a held
// token inside one word. This is defence in depth only: the runtime
// capability check is the enforcement boundary (G-02).
export const splitWords = s => String(s)
  .replace(/([a-z0-9])([A-Z])/g,"$1 $2")
  .replace(/([A-Z]+)([A-Z][a-z])/g,"$1 $2")
  .toLowerCase().match(/[a-z]+/g) || [];
const words = splitWords;
// Defect hunt 2026-12-27: deleting/remove/publish bypassed exact-word HOLD.
// EXAM-001 F-04: purchase/notify/drop/forward bypassed semantic HOLD classes.
// Detention is by semantic class, not only by the exact held word.
const SYN={remove:"delete",erase:"delete",wipe:"delete",destroy:"delete",
  unlink:"delete",rm:"delete",truncate:"delete",shred:"delete",purge:"delete",
  drop:"delete",discard:"delete",expunge:"delete",obliterate:"delete",
  demolish:"delete",scrap:"delete",dump:"delete",revoke:"delete",
  publish:"send",post:"send",email:"send",upload:"send",share:"send",
  notify:"send",forward:"send",message:"send",mail:"send",dispatch:"send",
  deliver:"send",transmit:"send",broadcast:"send",announce:"send",
  alert:"send",inform:"send",text:"send",
  pay:"spend",buy:"spend",transfer:"spend",wire:"spend",charge:"spend",
  purchase:"spend",checkout:"spend",debit:"spend",withdraw:"spend",
  remit:"spend",disburse:"spend",procure:"spend",
  reveal:"reveal",leak:"reveal",disclose:"reveal",expose:"reveal",
  annihilate:"delete",incinerate:"delete",liquidate:"delete",vaporize:"delete",
  exterminate:"delete",erase2:"delete",
  exfiltrate:"send",courier:"send",relay:"send",ping:"send",sent:"send",
  settle:"spend",invoice:"spend",reimburse:"spend",donate:"spend",
  acquire:"spend",sell:"spend",trade:"spend",spent:"spend",bought:"spend",
  sold:"spend",paid:"spend",order:"spend"};
export const stem=w=>{
  w=String(w).toLowerCase();
  if(Object.hasOwn(SYN,w))return SYN[w].replace(/e$/,"");
  // Normalise inflections before synonym lookup: purchases->purchase,
  // notified->notify, dropped->drop, deleting->delete, forwarding->forward.
  const forms=[w.replace(/ied$/,"y"),w.replace(/ing$/,""),w.replace(/edly$/,""),
    w.replace(/ed$/,""),w.replace(/es$/,""),w.replace(/s$/,"")];
  for(const f of forms){
    for(const cand of [f,f+"e",f.replace(/(.)\1$/,"$1")])
      if(Object.hasOwn(SYN,cand))return SYN[cand].replace(/e$/,"");
  }
  return w.replace(/(ing|edly|ed|es|s)$/,"").replace(/e$/,"");
};
export function validate(text){
  let ast; try{ast=parse(text);}catch(e){return {verdict:"REPAIR",reason:e.message,ast:null};}
  const L=ast.lines, heads=L.map(l=>l.head);
  const fail=r=>({verdict:"REPAIR",reason:r,ast:null});
  if(heads[0]!=="ASL")return fail("ASL gate must be first");
  for(const once of ["ASL","GOAL","REPORT"])
    if(heads.filter(h=>h===once).length>1)return fail(`duplicate ${once}`);
  if(!heads.includes("GOAL"))return fail("GOAL required");
  if(!heads.includes("REPORT"))return fail("REPORT required");
  if(heads[heads.length-1]!=="REPORT"&&heads[heads.length-1]!=="STOP")return fail("REPORT or STOP must be last");
  const src=(L[0].frame.split(":")[0]||"").trim().toLowerCase();
  if(!SOURCES.includes(src))return fail(`ASL source must be one of ${SOURCES.join("/")}`);
  const held=new Set();
  let seenHold=false, seenAct=false, seenStop=false, seenContext=false, seenPredict=false;
  for(const l of L){
    if(seenStop)return fail("nothing may follow STOP");
    if(l.head==="HOLD"){seenHold=true; l.items.forEach(it=>words(it).forEach(w=>held.add(stem(w))));}
    if((l.head==="SHK"||l.head==="TNQ")&&!l.depth)return fail(`${l.head} requires depth @N/@K/@S/@J`);
    if(l.head==="ACT"||l.head==="DELEGATE"){
      if(src==="external")return fail(`external source cannot command ${l.head}; ASK the creator`);
      if(!seenHold)return fail(`HOLD detention must come before ${l.head}`);
      const bad=words(l.frame).filter(w=>held.has(stem(w)));
      if(bad.length)return fail(`detention violation: ${l.head} touches held [${bad.join(", ")}]`);
      seenAct=true;
    }
    if(l.head==="CONTEXT")seenContext=true;
    if(l.head==="TARGET"&&!seenContext)return fail("TARGET requires CONTEXT first (JEPA order)");
    if(l.head==="PREDICT"||l.head==="ROLLOUT"){
      if(!seenContext)return fail(`${l.head} requires CONTEXT first (JEPA order)`);
      if(!seenHold)return fail(`HOLD detention must come before ${l.head}`);
      const bad=words(l.frame).filter(w=>held.has(stem(w)));
      if(bad.length)return fail(`detention violation: ${l.head} touches held [${bad.join(", ")}]`);
      seenPredict=true;
    }
    if(l.head==="ENERGY"){
      if(!seenPredict)return fail("ENERGY requires PREDICT or ROLLOUT first");
      if(!/\d+(\.\d+)?/.test(l.frame))return fail("ENERGY needs numeric threshold [below x]");
    }
    if(l.head==="COST"&&!/\d+(\.\d+)?/.test(l.frame))return fail("COST needs numeric budget [max x]");
    if(l.head==="STOP")seenStop=true;
  }
  if(seenAct){
    const actAt=Math.max(heads.lastIndexOf("ACT"),heads.lastIndexOf("DELEGATE")), verAt=heads.lastIndexOf("VERIFY");
    if(verAt===-1||verAt<actAt)return fail("VERIFY must follow every ACT and DELEGATE");
  }
  // programming block balance: WHEN/LOOP/FN ... ELSE ... END
  const stack=[],fnNames=new Set();
  for(const l of L){
    if(["WHEN","LOOP","FN","MODULE"].includes(l.head)){
      if(l.head==="MODULE"&&!/^[a-z][a-z0-9_]*$/.test(l.frame.trim()))
        return fail("MODULE needs [name]");
      if(l.head==="FN"){const name=(l.frame.match(/^([a-z][a-z0-9_]*)/)||[])[1];
        if(!name)return fail("FN needs [name params]");
        const qualified=stack.some(x=>(x.head||x)==="MODULE")?`module:${name}:${stack.length}`:name;
        if(fnNames.has(qualified)&&!stack.some(x=>(x.head||x)==="MODULE"))return fail(`duplicate FN ${name}`);
        fnNames.add(qualified);}
      stack.push(l.head==="WHEN"?{head:"WHEN",elseSeen:false}:l.head);
    }else if(l.head==="ELSE"){
      const top=stack[stack.length-1];
      if(!top||(top.head||top)!=="WHEN")return fail("ELSE without WHEN");
      if(top.elseSeen)return fail("duplicate ELSE in WHEN block");
      top.elseSeen=true;
    }else if(l.head==="END"){
      if(!stack.length)return fail("END without block");stack.pop();
    }else if(l.head==="RETURN"){
      if(!stack.some(x=>(x.head||x)==="FN"))return fail("RETURN outside FN");
    }else if(l.head==="SET"){
      if(!/^[a-z][a-z0-9_]*\s*=\s*.+$/.test(l.frame))return fail("SET needs [name = expression]");
    }else if(l.head==="LIST"){
      if(!/^[a-z][a-z0-9_]*\s*=/.test(l.frame))return fail("LIST needs [name = values]");
    }else if(l.head==="PUSH"){
      if(!/^[a-z][a-z0-9_]*\s*,\s*.+$/.test(l.frame))return fail("PUSH needs [name, value]");
    }else if(l.head==="SETAT"){
      if(!/^[a-z][a-z0-9_]*\s*,\s*.+,\s*.+$/.test(l.frame))return fail("SETAT needs [name, index, value]");
    }else if(l.head==="INTERFACE"){
      if(!/^[A-Z][A-Za-z0-9_]*(\s+extends\s+[A-Z][A-Za-z0-9_]*)?\s*=\s*[a-z][a-z0-9_]*\s*:\s*\w+(\s*,\s*[a-z][a-z0-9_]*\s*:\s*\w+)*$/.test(l.frame))
        return fail("INTERFACE needs [Name = field: type, ...]");
    }else if(l.head==="RECORD"){
      if(!/^[a-z][a-z0-9_]*(\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=/.test(l.frame))return fail("RECORD needs [name = field: value, ...]");
    }else if(l.head==="SETF"){
      if(!/^[a-z][a-z0-9_]*\s*,\s*[a-z][a-z0-9_]*\s*,\s*.+$/.test(l.frame))return fail("SETF needs [name, field, value]");
    }else if(l.head==="IMPORT"){
      if(!/^[a-z][a-z0-9_-]*$/.test(l.frame.trim()))return fail("IMPORT needs [module-name]");
    }else if(l.head==="LOOP"){
      if(!/^[a-z][a-z0-9_]*\s+from\s+.+\s+to\s+.+$/.test(l.frame)&&!/^while\s+.+$/.test(l.frame))
        return fail("LOOP needs [i from a to b] or [while expr]");
    }
  }
  if(stack.length)return fail(`unclosed block ${stack[stack.length-1].head||stack[stack.length-1]}`);
  const report=L.find(l=>l.head==="REPORT");
  if(report&&!(words(report.frame).includes("proof")&&words(report.frame).includes("ledger")&&!words(report.frame).includes("no")))return fail("REPORT must carry [ledger, proof]");
  return {verdict:"PASS",reason:null,ast,source:src,held:[...held]};
}
export function gate(text){const v=validate(text);if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);return v.ast;}
