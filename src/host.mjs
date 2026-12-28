import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {Worker} from "node:worker_threads";
import {createRuntime} from "./runtime.mjs";

// Real host layer (Node). Bounds: single-process, no TLS/auth/ORM/framework;
// Jerusalem programs still run under HOLD/proof via createRuntime.
export function createHttpHost({routes={},tools={}}={}){
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,"http://localhost");
    const route=routes[url.pathname];
    const send=(code,obj)=>{res.writeHead(code,{"content-type":"application/json"});res.end(JSON.stringify(obj));};
    if(!route)return send(404,{error:"not found",path:url.pathname});
    try{
      const body=await new Promise((resolve,reject)=>{let d="";req.on("data",c=>d+=c);req.on("end",()=>resolve(d));req.on("error",reject);});
      const input=body?JSON.parse(body):{};
      const program=typeof route==="function"?route({method:req.method,query:Object.fromEntries(url.searchParams),input}):route;
      const r=await createRuntime({tools,memory:{input:JSON.stringify(input)}}).run(program);
      send(r.status==="DONE"?200:422,{status:r.status,output:r.output,proof:r.proof,reason:r.reason||null});
    }catch(e){send(500,{error:e.message});}
  });
  return {server,
    listen:()=>new Promise(resolve=>server.listen(0,"127.0.0.1",()=>resolve(server.address().port))),
    close:()=>new Promise(resolve=>server.close(resolve))};
}

export function createFileDb(file){
  const load=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{};
  const save=data=>{fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});
    const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(data,null,2));fs.renameSync(tmp,file);};
  return {
    insert(table,row){const d=load();(d[table]??=[]).push(row);save(d);return row;},
    find(table,where={}){return (load()[table]||[]).filter(r=>Object.entries(where).every(([k,v])=>r[k]===v));},
    update(table,where,patch){const d=load();let n=0;
      for(const r of d[table]||[])if(Object.entries(where).every(([k,v])=>r[k]===v)){Object.assign(r,patch);n++;}
      save(d);return n;},
    count(table){return (load()[table]||[]).length;}
  };
}

const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function renderUi(node){
  if(node==null)return "";
  if(typeof node!=="object")return esc(node);
  const tag=/^[a-z][a-z0-9-]*$/i.test(node.tag||"div")?node.tag||"div":"div";
  const attrs=Object.entries(node.attrs||{}).map(([k,v])=>` ${esc(k)}="${esc(v)}"`).join("");
  const kids=(node.children||[]).map(renderUi).join("");
  return `<${tag}${attrs}>${node.text?esc(node.text):""}${kids}</${tag}>`;
}

// Closed-form linear regression (real training, tiny model class).
export function trainLinear(xs,ys){
  if(xs.length!==ys.length||xs.length<2)throw new Error("trainLinear needs paired xs/ys, n>=2");
  const n=xs.length,mx=xs.reduce((a,b)=>a+b,0)/n,my=ys.reduce((a,b)=>a+b,0)/n;
  let num=0,den=0;for(let i=0;i<n;i++){num+=(xs[i]-mx)*(ys[i]-my);den+=(xs[i]-mx)**2;}
  if(!den)throw new Error("trainLinear: zero variance");
  const w=num/den,b=my-w*mx;
  const predict=x=>w*x+b;
  const mse=ys.reduce((a,y,i)=>a+(y-predict(xs[i]))**2,0)/n;
  return {w,b,predict,mse,n};
}

export function runInWorker(program,{timeoutMs=10000}={}){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./worker-entry.mjs",import.meta.url),{workerData:{program}});
    const timer=setTimeout(()=>{worker.terminate();reject(new Error("worker timeout"));},timeoutMs);
    worker.once("message",m=>{clearTimeout(timer);worker.terminate();resolve(m);});
    worker.once("error",e=>{clearTimeout(timer);reject(e);});
  });
}
