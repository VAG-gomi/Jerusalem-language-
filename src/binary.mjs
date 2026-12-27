import {parse,format} from "./parser.mjs";
import {HEAD_CODES,CODE_HEADS} from "./grammar.mjs";
// Binary face: magic JERU, version, line count, then per line
// head code (uint16), operator byte, depth byte, frame length + utf8.
const OPS={"":0,"!":1,">":2,"?":3,"~":4,"&":5};
const OP_BY_BYTE=Object.fromEntries(Object.entries(OPS).map(([k,v])=>[v,k]));
const DEPTHS={"":0,N:1,K:2,S:3,J:4};
const DEPTH_BY_BYTE=Object.fromEntries(Object.entries(DEPTHS).map(([k,v])=>[v,k]));
export function encodeBinary(text){
  const {lines}=parse(text);
  const chunks=[Buffer.from("JERU"),Buffer.from([1])];
  const count=Buffer.alloc(2);count.writeUInt16BE(lines.length);chunks.push(count);
  for(const l of lines){
    const head=Buffer.alloc(4);
    head.writeUInt16BE(HEAD_CODES[l.head],0);
    head[2]=OPS[l.operator||""];head[3]=DEPTHS[l.depth||""];
    const frame=Buffer.from(l.frame,"utf8");
    const len=Buffer.alloc(2);len.writeUInt16BE(frame.length);
    chunks.push(head,len,frame);
  }
  return Buffer.concat(chunks);
}
export function decodeBinary(buf){
  if(buf.subarray(0,4).toString()!=="JERU")throw new Error("bad magic");
  if(buf[4]!==1)throw new Error("bad version");
  const count=buf.readUInt16BE(5);let off=7;const lines=[];
  for(let i=0;i<count;i++){
    const code=buf.readUInt16BE(off);
    const head=CODE_HEADS[code];
    if(!head)throw new Error(`unknown head code ${code}`);
    const operator=OP_BY_BYTE[buf[off+2]]||null;
    const depth=DEPTH_BY_BYTE[buf[off+3]]||null;
    const len=buf.readUInt16BE(off+4);off+=6;
    const frame=buf.subarray(off,off+len).toString("utf8");off+=len;
    lines.push({head,operator,depth,frame});
  }
  if(off!==buf.length)throw new Error("trailing bytes");
  return format({lines});
}
