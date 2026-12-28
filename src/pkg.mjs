import fs from "node:fs";import path from "node:path";
import {createHash,sign,verify} from "node:crypto";
import {parse} from "./parser.mjs";
// Jerusalem package manager: local registry, signed packages.
// Detention law: a package may define modules, never ACT/DELEGATE/ASK.
// Install verifies hash + Ed25519 signature + cannot-act before writing.
const sha=s=>createHash("sha256").update(s).digest("hex");
const NAME=/^[a-z][a-z0-9_-]*$/;
const VERSION=/^\d+\.\d+\.\d+$/;
export const isValidPackageName=n=>typeof n==="string"&&NAME.test(n);
export const isValidPackageVersion=v=>typeof v==="string"&&VERSION.test(v);
export function assertPackageCannotAct(source){
  for(const l of parse(source).lines)
    if(["ACT","DELEGATE","ASK"].includes(l.head))
      throw new Error(`package cannot act: ${l.head} detained`);
}
export function verifyPackageManifest(manifest,source){
  try{
    if(!manifest||typeof manifest!=="object")return false;
    if(!isValidPackageName(manifest.name)||
       !isValidPackageVersion(manifest.version))return false;
    if(typeof manifest.hash!=="string"||sha(source)!==manifest.hash)
      return false;
    const payload=JSON.stringify({name:manifest.name,
      version:manifest.version,hash:manifest.hash,
      dependencies:manifest.dependencies||{}});
    return verify(null,Buffer.from(payload),manifest.publicKey,
      Buffer.from(manifest.signature,"base64"));
  }catch{return false;}
}
export function publishPackage({name,version,source,registryDir,identity,dependencies={}}){
  if(!isValidPackageName(name))throw new Error(`bad package name ${name}`);
  if(!isValidPackageVersion(version))throw new Error(`bad version ${version}`);
  assertPackageCannotAct(source);
  const hash=sha(source);
  const payload=JSON.stringify({name,version,hash,dependencies});
  const signature=sign(null,Buffer.from(payload),identity.privateKey)
    .toString("base64");
  const dir=path.join(registryDir,name,version);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,"package.jerusalem"),source);
  const manifest={name,version,hash,dependencies,signature,publicKey:identity.publicKey};
  fs.writeFileSync(path.join(dir,"manifest.json"),
    JSON.stringify(manifest,null,2));
  return manifest;
}
function isRegularFile(p){
  try{return fs.lstatSync(p).isFile();}catch{return false;}
}
// Only complete packages are listed: valid name/version directories
// holding both files as regular files, manifest matching its location.
// Stray, incomplete, or malformed entries are skipped, never thrown on.
export function listPackages(registryDir){
  const out=[];
  let names;
  try{names=fs.readdirSync(registryDir,{withFileTypes:true});}
  catch{return out;}
  for(const nameEnt of names){
    if(!nameEnt.isDirectory()||!isValidPackageName(nameEnt.name))continue;
    let versions;
    try{versions=fs.readdirSync(path.join(registryDir,nameEnt.name),
      {withFileTypes:true});}catch{continue;}
    for(const verEnt of versions){
      if(!verEnt.isDirectory()||!isValidPackageVersion(verEnt.name))continue;
      const dir=path.join(registryDir,nameEnt.name,verEnt.name);
      if(!isRegularFile(path.join(dir,"manifest.json"))||
         !isRegularFile(path.join(dir,"package.jerusalem")))continue;
      try{
        const manifest=JSON.parse(fs.readFileSync(
          path.join(dir,"manifest.json"),"utf8"));
        if(manifest.name!==nameEnt.name||
           manifest.version!==verEnt.name)continue;
      }catch{continue;}
      out.push({name:nameEnt.name,version:verEnt.name});
    }
  }
  return out;
}
export function installPackage({name,version,registryDir,installDir}){
  if(!isValidPackageName(name))throw new Error(`bad package name ${name}`);
  if(!isValidPackageVersion(version))throw new Error(`bad version ${version}`);
  const dir=path.join(registryDir,name,version);
  const manifest=JSON.parse(fs.readFileSync(
    path.join(dir,"manifest.json"),"utf8"));
  const source=fs.readFileSync(path.join(dir,"package.jerusalem"),"utf8");
  if(manifest.name!==name||manifest.version!==version)
    throw new Error("package manifest does not match name/version");
  if(sha(source)!==manifest.hash)throw new Error("package hash mismatch");
  const payload=JSON.stringify({name:manifest.name,
    version:manifest.version,hash:manifest.hash,
    dependencies:manifest.dependencies||{}});
  const ok=verify(null,Buffer.from(payload),manifest.publicKey,
    Buffer.from(manifest.signature,"base64"));
  if(!ok)throw new Error("package signature invalid");
  // Detention law is re-checked at install: a signed package that acts
  // (however it was produced or fetched) is still detained.
  assertPackageCannotAct(source);
  const installedDeps=[];
  for(const [dep,range] of Object.entries(manifest.dependencies||{})){
    if(!isValidPackageName(dep))throw new Error(`bad package name ${dep}`);
    const versions=fs.readdirSync(path.join(registryDir,dep))
      .filter(v=>isValidPackageVersion(v)&&satisfies(v,range))
      .sort(compareVersions);
    if(!versions.length)throw new Error(`no version of ${dep} satisfies ${range}`);
    installedDeps.push(installPackage({name:dep,
      version:versions[versions.length-1],registryDir,installDir}));
  }
  fs.mkdirSync(installDir,{recursive:true});
  fs.writeFileSync(path.join(installDir,`${name}.jerusalem`),source);
  return {name,version,hash:manifest.hash,installed:true,dependencies:installedDeps};
}

const parts=v=>v.split(".").map(Number);
export function compareVersions(a,b){
  const x=parts(a),y=parts(b);
  for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];
  return 0;
}
export function satisfies(version,range){
  if(range.startsWith("^")){
    const base=range.slice(1);
    return parts(version)[0]===parts(base)[0]&&compareVersions(version,base)>=0;
  }
  if(range.startsWith(">="))return compareVersions(version,range.slice(2))>=0;
  return version===range;
}
