import fs from "node:fs";import path from "node:path";
import {createHash,sign,verify} from "node:crypto";
import {parse} from "./parser.mjs";
// Jerusalem package manager: local registry, signed packages.
// Detention law: a package may define modules, never ACT/DELEGATE/ASK.
// Install verifies hash + Ed25519 signature before writing anything.
const sha=s=>createHash("sha256").update(s).digest("hex");
const NAME=/^[a-z][a-z0-9_-]*$/;
export function publishPackage({name,version,source,registryDir,identity,dependencies={}}){
  if(!NAME.test(name))throw new Error(`bad package name ${name}`);
  if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error(`bad version ${version}`);
  const lines=parse(source).lines;
  for(const l of lines)
    if(["ACT","DELEGATE","ASK"].includes(l.head))
      throw new Error(`package cannot act: ${l.head} detained`);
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
export function listPackages(registryDir){
  if(!fs.existsSync(registryDir))return [];
  const out=[];
  for(const name of fs.readdirSync(registryDir))
    for(const version of fs.readdirSync(path.join(registryDir,name)))
      out.push({name,version});
  return out;
}
export function installPackage({name,version,registryDir,installDir}){
  if(!NAME.test(name))throw new Error(`bad package name ${name}`);
  const dir=path.join(registryDir,name,version);
  const manifest=JSON.parse(fs.readFileSync(
    path.join(dir,"manifest.json"),"utf8"));
  const source=fs.readFileSync(path.join(dir,"package.jerusalem"),"utf8");
  if(sha(source)!==manifest.hash)throw new Error("package hash mismatch");
  const payload=JSON.stringify({name:manifest.name,
    version:manifest.version,hash:manifest.hash,
    dependencies:manifest.dependencies||{}});
  const ok=verify(null,Buffer.from(payload),manifest.publicKey,
    Buffer.from(manifest.signature,"base64"));
  if(!ok)throw new Error("package signature invalid");
  const installedDeps=[];
  for(const [dep,range] of Object.entries(manifest.dependencies||{})){
    const versions=fs.readdirSync(path.join(registryDir,dep))
      .filter(v=>satisfies(v,range)).sort(compareVersions);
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
