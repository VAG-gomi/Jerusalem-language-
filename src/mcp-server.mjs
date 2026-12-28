#!/usr/bin/env node
// MCP stdio server exposing the agent language to other agents.
// Tools: validate_program, narrate_program, add_numbers, echo.
import {createInterface} from "node:readline";
import {validate,narrate} from "./index.mjs";
import {PACKAGE_NAME,PACKAGE_VERSION} from "./version.mjs";
const TOOLS=[
 {name:"validate_program",description:"Validate a Jerusalem language program; returns PASS or REPAIR reason",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"narrate_program",description:"Narrate a Jerusalem language program in plain English",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"add_numbers",description:"Add two numbers",
  inputSchema:{type:"object",properties:{a:{type:"number"},b:{type:"number"}},required:["a","b"]}},
 {name:"echo",description:"Echo text back",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
];
function validateArgs(name,args){
  const tool=TOOLS.find(t=>t.name===name);
  if(!tool)throw new Error(`unknown tool ${name}`);
  if(!args||typeof args!=="object"||Array.isArray(args))
    throw new Error(`invalid arguments for ${name}: expected object`);
  for(const key of tool.inputSchema.required||[]){
    const type=tool.inputSchema.properties[key]?.type;
    const value=args[key];
    if(type==="string"&&typeof value!=="string")
      throw new Error(`invalid arguments for ${name}: ${key} must be a string`);
    if(type==="number"&&(typeof value!=="number"||!Number.isFinite(value)))
      throw new Error(`invalid arguments for ${name}: ${key} must be a finite number`);
  }
}
function call(name,args={}){
  validateArgs(name,args);
  switch(name){
    case "validate_program":{const v=validate(args.text);
      return v.verdict==="PASS"?"PASS":"REPAIR: "+v.reason;}
    case "narrate_program":{const v=validate(args.text);
      if(v.verdict!=="PASS")throw new Error("REPAIR: "+v.reason); return narrate(v.ast);}
    case "add_numbers":{const sum=args.a+args.b;
      if(!Number.isFinite(sum))throw new Error("invalid arguments for add_numbers: result must be finite");
      return String(sum);}
    case "echo":return args.text;
    default:throw new Error(`unknown tool ${name}`);
  }
}
const send=o=>process.stdout.write(JSON.stringify(o)+"\n");
createInterface({input:process.stdin}).on("line",line=>{
  if(!line.trim())return;
  let msg; try{msg=JSON.parse(line);}
  catch{send({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Parse error"}});return;}
  if(!msg||typeof msg!=="object"||Array.isArray(msg)){
    send({jsonrpc:"2.0",id:null,error:{code:-32600,message:"Invalid Request"}});return;}
  if(msg.id===undefined)return; // notification
  try{
    let result;
    if(msg.method==="initialize")result={protocolVersion:"2024-11-05",
      capabilities:{tools:{}},serverInfo:{name:PACKAGE_NAME,version:PACKAGE_VERSION}};
    else if(msg.method==="tools/list")result={tools:TOOLS};
    else if(msg.method==="tools/call"){
      try{result={content:[{type:"text",text:call(msg.params?.name,msg.params?.arguments)}]};}
      catch(e){result={content:[{type:"text",text:e.message}],isError:true};}
    }
    else if(msg.method==="ping")result={};
    else throw new Error(`unknown method ${msg.method}`);
    send({jsonrpc:"2.0",id:msg.id,result});
  }catch(e){send({jsonrpc:"2.0",id:msg.id,error:{code:-32601,message:e.message}});}
});
