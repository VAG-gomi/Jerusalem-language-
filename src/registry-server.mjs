import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {listPackages} from "./pkg.mjs";
// Remote registry: serves signed packages over HTTP. Install still
// verifies hash+signature locally; server is never trusted.
export function createRegistryServer(registryDir){
  return http.createServer((req,res)=>{
    const url=new URL(req.url,"http://x");
    if(url.pathname==="/packages"){
      res.setHeader("content-type","application/json");
      return res.end(JSON.stringify(listPackages(registryDir)));
    }
    const m=url.pathname.match(/^\/packages\/([a-z][a-z0-9_-]*)\/(\d+\.\d+\.\d+)\/(manifest\.json|package\.jerusalem)$/);
    if(m){
      const file=path.join(registryDir,m[1],m[2],m[3]);
      if(fs.existsSync(file))return res.end(fs.readFileSync(file));
    }
    res.statusCode=404;res.end("not found");
  });
}
export async function fetchPackage(baseUrl,name,version,registryDir){
  const dir=path.join(registryDir,name,version);
  fs.mkdirSync(dir,{recursive:true});
  for(const f of ["manifest.json","package.jerusalem"]){
    const r=await fetch(`${baseUrl}/packages/${name}/${version}/${f}`);
    if(!r.ok)throw new Error(`registry fetch failed ${r.status}`);
    fs.writeFileSync(path.join(dir,f),await r.text());
  }
  return dir;
}
