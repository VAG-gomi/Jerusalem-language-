#!/usr/bin/env node
// MCP stdio server exposing the agent language to other agents.
// Tools: validate_program, narrate_program, add_numbers, echo.
import {createInterface} from "node:readline";
import {validate,narrate} from "./index.mjs";
const TOOLS=[
 {name:"validate_program",description:"Validate a GRIM agent language program; returns PASS or REPAIR reason",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"narrate_program",description:"Narrate a GRIM agent language program in plain English",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"add_numbers",description:"Add two numbers",
  inputSchema:{type:"object",properties:{a:{type:"number"},b:{type:"number"}},required:["a","b"]}},
 {name:"echo",description:"Echo text back",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
];
function call(name,args={}){
  switch(name){
    case "validate_program":{const v=validate(args.text||"");
      return v.verdict==="PASS"?"PASS":"REPAIR: "+v.reason;}
    case "narrate_program":{const v=validate(args.text||"");
      if(v.verdict!=="PASS")throw new Error("REPAIR: "+v.reason); return narrate(v.ast);}
    case "add_numbers":return String(Number(args.a)+Number(args.b));
    case "echo":return String(args.text??"");
    default:throw new Error(`unknown tool ${name}`);
  }
}
const send=o=>process.stdout.write(JSON.stringify(o)+"\n");
createInterface({input:process.stdin}).on("line",line=>{
  let msg; try{msg=JSON.parse(line);}catch{return;}
  if(msg.id===undefined)return; // notification
  try{
    let result;
    if(msg.method==="initialize")result={protocolVersion:"2024-11-05",
      capabilities:{tools:{}},serverInfo:{name:"grim-agent-language",version:"0.3.0"}};
    else if(msg.method==="tools/list")result={tools:TOOLS};
    else if(msg.method==="tools/call"){
      try{result={content:[{type:"text",text:call(msg.params.name,msg.params.arguments)}]};}
      catch(e){result={content:[{type:"text",text:e.message}],isError:true};}
    }
    else if(msg.method==="ping")result={};
    else throw new Error(`unknown method ${msg.method}`);
    send({jsonrpc:"2.0",id:msg.id,result});
  }catch(e){send({jsonrpc:"2.0",id:msg.id,error:{code:-32601,message:e.message}});}
});
