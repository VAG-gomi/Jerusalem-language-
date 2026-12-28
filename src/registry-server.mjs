import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {listPackages,isValidPackageName,isValidPackageVersion,
  verifyPackageManifest,compareVersions,satisfies} from "./pkg.mjs";
// Remote registry: serves signed packages over HTTP, GET only. Only
// complete package files physically inside the registry are served
// (symlink escapes are refused). Install still verifies hash+signature
// + cannot-act locally; the server is never trusted.
function containedRegularFile(registryDir,name,version,file){
  try{
    const root=fs.realpathSync(registryDir);
    const dir=path.join(registryDir,name,version);
    // Both files must be present as regular files: a manifest-only or
    // source-only entry is incomplete and nothing of it is served.
    for(const f of ["manifest.json","package.jerusalem"]){
      const p=path.join(dir,f);
      if(!fs.lstatSync(p).isFile())return null;
      const real=fs.realpathSync(p);
      if(real!==root&&!real.startsWith(root+path.sep))return null;
    }
    return path.join(dir,file);
  }catch{return null;}
}
export function createRegistryServer(registryDir){
  return http.createServer((req,res)=>{
    try{
      if(req.method!=="GET"){
        res.statusCode=405;res.setHeader("allow","GET");
        return res.end("method not allowed");
      }
      const url=new URL(req.url,"http://x");
      if(url.pathname==="/packages"){
        res.setHeader("content-type","application/json");
        return res.end(JSON.stringify(listPackages(registryDir)));
      }
      const m=url.pathname.match(/^\/packages\/([a-z][a-z0-9_-]*)\/(\d+\.\d+\.\d+)\/(manifest\.json|package\.jerusalem)$/);
      if(m){
        const file=containedRegularFile(registryDir,m[1],m[2],m[3]);
        if(file)return res.end(fs.readFileSync(file));
      }
      res.statusCode=404;res.end("not found");
    }catch{
      // A malformed registry or request must never crash the server.
      if(!res.headersSent)res.statusCode=500;
      res.end("registry error");
    }
  });
}
async function download(base,name,version,file){
  const r=await fetch(
    `${base}/packages/${encodeURIComponent(name)}/`+
    `${encodeURIComponent(version)}/${file}`);
  if(!r.ok)throw new Error(`registry fetch failed ${r.status}`);
  return r.text();
}
function writeAtomic(dir,file,text){
  const tmp=path.join(dir,`.tmp-${process.pid}-${randomUUID()}`);
  try{
    fs.writeFileSync(tmp,text);
    fs.renameSync(tmp,path.join(dir,file));
  }catch(e){
    try{fs.rmSync(tmp,{force:true});}catch{}
    throw e;
  }
}
async function fetchInner(base,name,version,registryDir,seen){
  if(!isValidPackageName(name))throw new Error(`bad package name ${name}`);
  if(!isValidPackageVersion(version))
    throw new Error(`bad version ${version}`);
  const key=`${name}@${version}`;
  const dir=path.join(registryDir,name,version);
  if(seen.has(key))return dir;
  seen.add(key);
  // Download fully before writing anything: a failed fetch leaves no
  // partial package behind.
  const manifestText=await download(base,name,version,"manifest.json");
  const source=await download(base,name,version,"package.jerusalem");
  let manifest=null;
  try{manifest=JSON.parse(manifestText);}catch{}
  // Overwriting an existing mirror entry requires the incoming package
  // to verify (matching name/version, hash, signature); unverified
  // content never replaces what is already mirrored. A first fetch is
  // gated at install, which re-verifies everything.
  const existing=["manifest.json","package.jerusalem"].some(f=>{
    try{return fs.lstatSync(path.join(dir,f)).isFile();}
    catch{return false;}});
  if(existing&&(!manifest||manifest.name!==name||
      manifest.version!==version||
      !verifyPackageManifest(manifest,source)))
    throw new Error("registry fetch refused unverified overwrite");
  // Dependencies are fetched too, resolved against the server listing,
  // before this package is committed to the mirror.
  const deps=manifest?.dependencies||{};
  if(typeof deps!=="object"||Array.isArray(deps))
    throw new Error("bad package dependencies");
  const depNames=Object.keys(deps);
  if(depNames.length){
    const r=await fetch(`${base}/packages`);
    if(!r.ok)throw new Error(`registry fetch failed ${r.status}`);
    const listed=await r.json();
    for(const dep of depNames){
      if(!isValidPackageName(dep))
        throw new Error(`bad package name ${dep}`);
      const range=deps[dep];
      if(typeof range!=="string")
        throw new Error(`bad dependency range for ${dep}`);
      const versions=(Array.isArray(listed)?listed:[])
        .filter(p=>p&&p.name===dep&&isValidPackageVersion(p.version)&&
          satisfies(p.version,range))
        .map(p=>p.version).sort(compareVersions);
      if(!versions.length)
        throw new Error(`no version of ${dep} satisfies ${range}`);
      await fetchInner(base,dep,versions[versions.length-1],
        registryDir,seen);
    }
  }
  fs.mkdirSync(dir,{recursive:true});
  writeAtomic(dir,"package.jerusalem",source);
  writeAtomic(dir,"manifest.json",manifestText);
  return dir;
}
export async function fetchPackage(baseUrl,name,version,registryDir){
  const base=String(baseUrl).replace(/\/+$/,"");
  return fetchInner(base,name,version,registryDir,new Set());
}
