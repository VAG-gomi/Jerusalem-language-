import {parse,format} from "./parser.mjs";
import {HEAD_CODES,CODE_HEADS} from "./grammar.mjs";
// Compact model form: every head is ONE token (its head code),
// common frame words are one token each from a fixed dictionary,
// numbers and unknown words stay literal. This is the form a
// JEPA model reads/writes; humans read the text form. Same meaning.
export const WORD_CODES={};
const WORDS=["creator","system","agent","external","task","code","math",
"os","memory","research","writing","data","security","planning",
"translation","testing","design","history","business","science",
"social","health","finance","robotics","language","add","numbers",
"delete","spend","send","ledger","proof","last","contains","echo",
"upper","count","compile","same","answer","unknown","explicit",
"fate","locked","result","file","files","read","write","run","test",
"fix","build","check","report","goal","work","done","true","false"];
WORDS.forEach((w,i)=>WORD_CODES[w]=3000+i);
export const CODE_WORDS=Object.fromEntries(
  Object.entries(WORD_CODES).map(([w,c])=>[c,w]));
// Phrase codes: whole common frames are ONE token. This is dictionary
// compression, same meaning, round-trip exact. Gate 2 road.
export const PHRASE_CODES={};
const PHRASES=["delete, spend, send","ledger, proof","add numbers",
"creator: math task","creator: code task","evidence over surface",
"unknowns stay explicit","finish code work","same answer",
"creator: first user","begin global road","global use not yet proven"];
PHRASES.forEach((p,i)=>PHRASE_CODES[p]=4000+i);
export const CODE_PHRASES=Object.fromEntries(
  Object.entries(PHRASE_CODES).map(([p,c])=>[c,p]));
export function encodeCompact(text){
  const {lines}=parse(text);const tokens=[];
  for(const l of lines){
    tokens.push(HEAD_CODES[l.head]);
    if(l.operator)tokens.push(l.operator);
    if(l.depth)tokens.push("@"+l.depth);
    if(PHRASE_CODES[l.frame]!==undefined){tokens.push(PHRASE_CODES[l.frame]);continue;}
    for(const w of l.frame.split(/\s+/).filter(Boolean)){
      const clean=w.replace(/[:,]$/,"");
      const suffix=w.slice(clean.length);
      if(clean==="=="&&tokens.length){const prev=tokens.pop();
        tokens.push(Array.isArray(prev)?[prev[0],prev[1]+" =="]:[prev," =="]);continue;}
      const code=WORD_CODES[clean]??clean;
      tokens.push(suffix?[code,suffix]:code);
    }
  }
  return tokens;
}
export function decodeCompact(tokens){
  const lines=[];let cur=null;
  for(const t of tokens){
    if(typeof t==="number"&&CODE_HEADS[t]){
      if(cur)lines.push(cur);
      cur={head:CODE_HEADS[t],operator:null,depth:null,words:[]};continue;}
    if(!cur)throw new Error("compact token outside line");
    if([">","!","?","&","~"].includes(t)){cur.operator=t;continue;}
    if(typeof t==="string"&&t.startsWith("@")){cur.depth=t[1];continue;}
    if(Array.isArray(t)){cur.words.push((CODE_WORDS[t[0]]??String(t[0]))+t[1]);continue;}
    cur.words.push(CODE_PHRASES[t]??CODE_WORDS[t]??String(t));
  }
  if(cur)lines.push(cur);
  return format({lines:lines.map((l,i)=>({line:i+1,head:l.head,
    operator:l.operator,depth:l.depth,frame:l.words.join(" ")}))});
}
export function compactTokenCount(text){return encodeCompact(text).length;}
