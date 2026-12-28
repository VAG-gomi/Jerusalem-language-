import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {classifyTool} from "./runtime.mjs";
import {PACKAGE_NAME,PACKAGE_VERSION} from "./version.mjs";
// Minimal MCP stdio client: JSON-RPC 2.0, newline-delimited.
// Bridge law: only allowlisted MCP tools become runtime tools.
export async function connectMcpServer(command,args=[],{timeoutMs=10000}={}){
  const proc=spawn(command,args,{stdio:["pipe","pipe","pipe"]});
  const pending=new Map(); let nextId=1,dead=null;
  proc.on("error",e=>{dead=e; for(const p of pending.values())p.reject(e); pending.clear();});
  proc.on("exit",code=>{dead=dead||new Error(`MCP server exited ${code}`);
    for(const p of pending.values())p.reject(dead); pending.clear();});
  createInterface({input:proc.stdout}).on("line",line=>{
    let msg; try{msg=JSON.parse(line);}catch{return;}
    const p=pending.get(msg.id); if(!p)return; pending.delete(msg.id);
    if(msg.error)p.reject(new Error(msg.error.message||"MCP error")); else p.resolve(msg.result);
  });
  const send=o=>proc.stdin.write(JSON.stringify(o)+"\n");
  const request=(method,params={})=>new Promise((resolve,reject)=>{
    if(dead)return reject(dead);
    const id=nextId++;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`MCP timeout ${method}`));},timeoutMs);
    pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},
                    reject:e=>{clearTimeout(timer);reject(e);}});
    send({jsonrpc:"2.0",id,method,params});
  });
  const init=await request("initialize",{protocolVersion:"2024-11-05",
    capabilities:{},clientInfo:{name:PACKAGE_NAME,version:PACKAGE_VERSION}});
  send({jsonrpc:"2.0",method:"notifications/initialized"});
  return {init,proc,
    listTools:async()=>(await request("tools/list")).tools||[],
    callTool:(name,args={})=>request("tools/call",{name,arguments:args}),
    close:()=>{try{proc.stdin.end();proc.kill();}catch{}}};
}
// Convert allowlisted MCP tools into runtime tools. Positional ACT args map
// onto inputSchema properties in order; numbers coerced when schema says so.
// MCP tools are unclassified by default and detained under HOLD; the host
// must declare canonical capabilities per tool, e.g.
// mcpToolsAsRuntime(client,{allow:["add_numbers"],capabilities:{add_numbers:["compute"]}})
export async function mcpToolsAsRuntime(client,{allow=null,capabilities={}}={}){
  const tools=await client.listTools();
  const out={};
  for(const t of tools){
    if(allow&&!allow.includes(t.name))continue;
    const props=Object.entries(t.inputSchema?.properties||{});
    const fn=async(args)=>{
      const obj={};
      props.forEach(([key,schema],i)=>{
        let v=args[i];
        if(schema.type==="number"||schema.type==="integer")v=Number(v);
        if(schema.type==="boolean")v=(v==="true");
        obj[key]=v;
      });
      const r=await client.callTool(t.name,obj);
      const text=(r.content||[]).filter(c=>c.type==="text").map(c=>c.text).join("\n");
      if(r.isError)throw new Error(text||`MCP tool ${t.name} error`);
      const num=Number(text);
      return text.trim()!==""&&Number.isFinite(num)?num:text;
    };
    if(Object.hasOwn(capabilities,t.name))classifyTool(fn,capabilities[t.name]);
    Object.defineProperty(out,t.name,{value:fn,enumerable:true,writable:true,configurable:true});
  }
  return out;
}
