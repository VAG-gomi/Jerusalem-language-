import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {Worker} from "node:worker_threads";
import {createRuntime} from "./runtime.mjs";

// Real host layer (Node). Bounds: single-process, no ORM/framework.
// Optional TLS (caller supplies key/cert; no ACME/cert issuance) and
// account sessions (scrypt passwords, rotating refresh, revocation;
// single-host store, no email reset/OAuth/MFA/rate-limit service).
// Jerusalem programs still run under HOLD/proof via createRuntime.
const b64u=s=>Buffer.from(s).toString("base64url");
export function signAuthToken(subject,secret,{ttlSeconds=3600,now=Date.now(),claims={}}={}){
  if(!subject||!secret)throw new Error("signAuthToken needs subject and secret");
  const payload=b64u(JSON.stringify({...claims,sub:String(subject),exp:Math.floor(now/1000)+ttlSeconds}));
  const sig=crypto.createHmac("sha256",secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
export function verifyAuthToken(token,secret,{now=Date.now()}={}){
  try{
    const parts=String(token).split(".");
    if(parts.length!==2||!secret)return null;
    const [payload,sig]=parts;
    if(!/^[A-Za-z0-9_-]+$/.test(payload)||!/^[A-Za-z0-9_-]+$/.test(sig))return null;
    const want=crypto.createHmac("sha256",secret).update(payload).digest();
    const got=Buffer.from(sig,"base64url");
    if(got.length!==want.length||!crypto.timingSafeEqual(got,want))return null;
    const claims=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    if(!claims.sub||claims.exp<=Math.floor(now/1000))return null;
    return claims;
  }catch{return null;}
}

// Account/session store. Passwords: scrypt + per-user salt. Refresh
// tokens: opaque random, only SHA-256 hash stored, rotated on every use;
// presenting an already-rotated refresh token revokes the whole session
// (reuse detection). Access tokens are short-lived HMAC tokens carrying
// the session id, so revocation takes effect immediately at verify time.
// Optional JSON file persistence (atomic rename); single host only.
const sha256=s=>crypto.createHash("sha256").update(s).digest("hex");
export function createAccountStore({secret,file=null,accessTtlSeconds=900,
  refreshTtlSeconds=7*24*3600,now=()=>Date.now()}={}){
  if(!secret)throw new Error("createAccountStore needs secret");
  let data={users:{},sessions:{}};
  // Usernames are case-insensitive: canonical key/subject is lowercase,
  // display name preserved on the user record. Legacy files with mixed
  // case keys (or case duplicates) migrate on load, first record wins.
  const canon=name=>String(name||"").trim().toLowerCase();
  const load=()=>{if(file&&fs.existsSync(file))data=JSON.parse(fs.readFileSync(file,"utf8"));
    data.users??={};data.sessions??={};
    const users={};
    for(const[name,user]of Object.entries(data.users)){
      const key=canon(name);
      if(!(key in users))users[key]={...user,displayName:user.displayName||name};}
    data.users=users;
    for(const s of Object.values(data.sessions))s.subject=canon(s.subject);};
  const save=()=>{if(!file)return;
    fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});
    const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600});
    fs.renameSync(tmp,file);};
  load();
  const hashPassword=(password,salt)=>
    crypto.scryptSync(String(password),salt,64).toString("hex");
  const issue=(subject)=>{
    const sid=crypto.randomUUID();
    const refreshToken=crypto.randomBytes(32).toString("base64url");
    data.sessions[sid]={subject,refreshHash:sha256(refreshToken),usedHashes:[],
      expiresAt:now()+refreshTtlSeconds*1000,revoked:false,createdAt:now()};
    save();
    return{subject,sessionId:sid,
      accessToken:signAuthToken(subject,secret,{ttlSeconds:accessTtlSeconds,now:now(),claims:{sid}}),
      refreshToken,accessTtlSeconds,refreshTtlSeconds};};
  return{
    register(username,password){
      const name=String(username||"").trim();
      if(!/^[A-Za-z0-9_.-]{3,64}$/.test(name))throw new Error("register: bad username");
      if(String(password||"").length<8)throw new Error("register: password needs 8+ chars");
      load();
      const key=canon(name);
      if(data.users[key])throw new Error("register: username taken");
      const salt=crypto.randomBytes(16).toString("hex");
      data.users[key]={salt,passwordHash:hashPassword(password,salt),
        createdAt:now(),displayName:name};
      save();return issue(key);},
    login(username,password){
      load();
      const name=canon(username),user=data.users[name];
      // Same error + same scrypt cost for unknown user and wrong password.
      const salt=user?user.salt:"0".repeat(32);
      const got=Buffer.from(hashPassword(password||"",salt),"hex");
      const want=user?Buffer.from(user.passwordHash,"hex"):Buffer.alloc(64);
      if(!user||got.length!==want.length||!crypto.timingSafeEqual(got,want))
        throw new Error("login: invalid credentials");
      return issue(name);},
    refresh(refreshToken){
      load();
      const h=sha256(String(refreshToken||""));
      for(const[sid,s]of Object.entries(data.sessions)){
        if(s.usedHashes.includes(h)){s.revoked=true;save();
          throw new Error("refresh: token reuse detected, session revoked");}
        if(s.refreshHash!==h)continue;
        if(s.revoked)throw new Error("refresh: session revoked");
        if(s.expiresAt<=now()){s.revoked=true;save();throw new Error("refresh: session expired");}
        s.usedHashes.push(h);
        const next=crypto.randomBytes(32).toString("base64url");
        s.refreshHash=sha256(next);s.expiresAt=now()+refreshTtlSeconds*1000;save();
        return{subject:s.subject,sessionId:sid,
          accessToken:signAuthToken(s.subject,secret,{ttlSeconds:accessTtlSeconds,now:now(),claims:{sid}}),
          refreshToken:next,accessTtlSeconds,refreshTtlSeconds};}
      throw new Error("refresh: invalid token");},
    verifyAccess(accessToken){
      load();
      const claims=verifyAuthToken(accessToken,secret,{now:now()});
      if(!claims?.sid)return null;
      const s=data.sessions[claims.sid];
      if(!s||s.revoked||s.expiresAt<=now()||s.subject!==canon(claims.sub))return null;
      return claims;},
    revoke(sessionId){load();const s=data.sessions[sessionId];
      if(s){s.revoked=true;save();}return!!s;},
    logout(refreshToken){
      load();const h=sha256(String(refreshToken||""));
      for(const s of Object.values(data.sessions))
        if(s.refreshHash===h||s.usedHashes.includes(h)){s.revoked=true;save();return true;}
      return false;},
    revokeAll(subject){load();let n=0;const key=canon(subject);
      for(const s of Object.values(data.sessions))
        if(s.subject===key&&!s.revoked){s.revoked=true;n++;}
      save();return n;},
    sessionCount(subject){load();const key=subject?canon(subject):null;
      return Object.values(data.sessions)
        .filter(s=>!s.revoked&&s.expiresAt>now()&&(!key||s.subject===key)).length;}
  };
}

export function createHttpHost({routes={},tools={},authSecret=null,authToken=null,
  accounts=null,authRoutes=false,tls=null,methods=["GET","POST"]}={}){
  if(tls&&(!tls.key||!tls.cert))
    throw new Error("createHttpHost tls needs {key, cert} (PEM string/Buffer)");
  // Method allowlist (defence in depth like registry R-01): routes run
  // only on declared methods, default GET/POST. A host that truly needs
  // PUT/DELETE opts in explicitly via methods:[...].
  if(!Array.isArray(methods)||!methods.length||
     methods.some(m=>typeof m!=="string"||!/^[A-Za-z]+$/.test(m)))
    throw new Error("createHttpHost methods must be a non-empty array of method names");
  const allowedMethods=new Set(methods.map(m=>m.toUpperCase()));
  const handler=async(req,res)=>{
    const url=new URL(req.url,"http://localhost");
    const send=(code,obj,headers={})=>{res.writeHead(code,{"content-type":"application/json",...headers});res.end(JSON.stringify(obj));};
    const readBody=async()=>{const body=await new Promise((resolve,reject)=>{
      let d="";req.on("data",c=>d+=c);req.on("end",()=>resolve(d));req.on("error",reject);});
      return body?JSON.parse(body):{};};
    try{
      // Account endpoints (opt-in): register/login/refresh/logout.
      if(accounts&&authRoutes&&url.pathname.startsWith("/auth/")){
        if(req.method!=="POST")
          return send(405,{error:"method not allowed"},{allow:"POST"});
        const input=await readBody();
        try{
          if(url.pathname==="/auth/register")return send(201,accounts.register(input.username,input.password));
          if(url.pathname==="/auth/login")return send(200,accounts.login(input.username,input.password));
          if(url.pathname==="/auth/refresh")return send(200,accounts.refresh(input.refreshToken));
          if(url.pathname==="/auth/logout")return send(200,{revoked:accounts.logout(input.refreshToken)});
        }catch(e){return send(401,{error:e.message});}
        return send(404,{error:"not found",path:url.pathname});
      }
      if(!allowedMethods.has(String(req.method||"").toUpperCase()))
        return send(405,{error:"method not allowed"},
          {allow:[...allowedMethods].join(", ")});
      let auth=null;
      if(authSecret||authToken||accounts){
        const m=/^Bearer (.+)$/.exec(req.headers.authorization||"");
        if(accounts)auth=m?accounts.verifyAccess(m[1]):null;
        else if(authSecret)auth=m?verifyAuthToken(m[1],authSecret):null;
        else if(m){const a=Buffer.from(m[1]),b=Buffer.from(authToken);
          auth=a.length===b.length&&crypto.timingSafeEqual(a,b)?{sub:"token"}:null;}
        if(!auth)return send(401,{error:"unauthorized"});
      }
      const route=routes[url.pathname];
      if(!route)return send(404,{error:"not found",path:url.pathname});
      const input=await readBody();
      const program=typeof route==="function"?route({method:req.method,query:Object.fromEntries(url.searchParams),input,auth}):route;
      const r=await createRuntime({tools,memory:{input:JSON.stringify(input)}}).run(program);
      send(r.status==="DONE"?200:422,{status:r.status,output:r.output,proof:r.proof,reason:r.reason||null});
    }catch(e){send(500,{error:e.message});}
  };
  const server=tls?https.createServer(
    {key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:!!tls.requestCert,
     rejectUnauthorized:tls.rejectUnauthorized!==false,minVersion:tls.minVersion||"TLSv1.2"},
    handler):http.createServer(handler);
  return {server,protocol:tls?"https":"http",
    listen:(port=0,hostName="127.0.0.1")=>new Promise(resolve=>
      server.listen(port,hostName,()=>resolve(server.address().port))),
    close:()=>new Promise(resolve=>{server.closeAllConnections?.();server.close(resolve);})};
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
    count(table){return (load()[table]||[]).length;},
    // SQL-like subset only: SELECT/INSERT/UPDATE/DELETE, AND-ed WHERE
    // comparisons, ORDER BY, LIMIT. No JOIN/GROUP/subquery/transaction.
    query(sql){
      const s=String(sql).trim().replace(/;$/,"");
      if(!s||s.includes(";")||s.includes("--"))throw new Error("query: one statement only");
      const val=t=>{t=t.trim();
        if(/^-?\d+(\.\d+)?$/.test(t))return Number(t);
        if(/^'([^']*)'$/.test(t))return t.slice(1,-1);
        if(t==="true")return true;if(t==="false")return false;if(t==="null")return null;
        throw new Error(`query: bad value ${t}`);};
      const ident=t=>{if(!/^[A-Za-z_]\w*$/.test(t))throw new Error(`query: bad identifier ${t}`);return t;};
      const conds=w=>!w?[]:w.split(/\s+AND\s+/i).map(c=>{
        const m=c.trim().match(/^(\w+)\s*(>=|<=|!=|=|>|<)\s*(.+)$/);
        if(!m)throw new Error(`query: bad condition ${c}`);
        return {col:ident(m[1]),op:m[2],value:val(m[3])};});
      const match=(r,cs)=>cs.every(({col,op,value})=>{
        const v=r[col];
        return op==="="?v===value:op==="!="?v!==value:op===">"?v>value:
          op==="<"?v<value:op===">="?v>=value:v<=value;});
      let m;
      if(m=s.match(/^SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(\w+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i)){
        let rows=(load()[ident(m[2])]||[]).filter(r=>match(r,conds(m[3])));
        if(m[4]){const c=ident(m[4]),dir=(m[5]||"ASC").toUpperCase()==="DESC"?-1:1;
          rows=[...rows].sort((a,b)=>(a[c]<b[c]?-1:a[c]>b[c]?1:0)*dir);}
        if(m[6])rows=rows.slice(0,Number(m[6]));
        if(m[1].trim()==="*")return rows.map(r=>({...r}));
        const cols=m[1].split(",").map(c=>ident(c.trim()));
        return rows.map(r=>Object.fromEntries(cols.map(c=>[c,r[c]])));
      }
      if(m=s.match(/^INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\((.+)\)$/i)){
        const cols=m[2].split(",").map(c=>ident(c.trim()));
        const vals=m[3].split(",").map(val);
        if(cols.length!==vals.length)throw new Error("query: insert arity");
        const row=Object.fromEntries(cols.map((c,i)=>[c,vals[i]]));
        const d=load();(d[ident(m[1])]??=[]).push(row);save(d);return row;
      }
      if(m=s.match(/^UPDATE\s+(\w+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i)){
        const patch=Object.fromEntries(m[2].split(",").map(p=>{
          const pm=p.trim().match(/^(\w+)\s*=\s*(.+)$/);
          if(!pm)throw new Error(`query: bad assignment ${p}`);
          return [ident(pm[1]),val(pm[2])];}));
        const d=load();let n=0;
        for(const r of d[ident(m[1])]||[])if(match(r,conds(m[3]))){Object.assign(r,patch);n++;}
        save(d);return n;
      }
      if(m=s.match(/^DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?$/i)){
        const d=load(),t=ident(m[1]),before=(d[t]||[]).length;
        d[t]=(d[t]||[]).filter(r=>!match(r,conds(m[2])));save(d);
        return before-d[t].length;
      }
      throw new Error("query: unsupported SQL-like statement");
    }
  };
}

const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// renderUi is a safe-subset renderer, not an HTML passthrough: tag
// allowlist (script/iframe/object/embed/style/link/meta/base/form-less
// active content becomes div), on*/style/srcdoc attrs dropped, and URL
// attributes scheme-checked (javascript:/vbscript:/data:text/html etc.
// never pass; data:image/* raster only for src/poster).
const SAFE_TAGS=new Set(("a abbr article aside audio b blockquote br button "+
  "caption code dd details div dl dt em figcaption figure footer h1 h2 h3 "+
  "h4 h5 h6 header hr i img input label li main nav ol option p pre section "+
  "select small source span strong sub summary sup table tbody td textarea "+
  "tfoot th thead tr track u ul video").split(" "));
const URL_ATTRS=new Set(["href","src","action","formaction","poster","cite",
  "background","data","xlink:href","ping","manifest"]);
function safeUrl(attr,value){
  const raw=String(value);
  const compact=raw.replace(/[\u0000-\u0020\u007f]/g,"");
  const m=compact.match(/^([a-z][a-z0-9+.-]*):/i);
  if(!m)return raw; // relative / fragment / query
  const scheme=m[1].toLowerCase();
  if(["http","https","mailto","tel"].includes(scheme))return raw;
  if(scheme==="data"&&(attr==="src"||attr==="poster")&&
     /^data:image\/(png|jpe?g|gif|webp);/i.test(compact))return raw;
  return null;
}
export function renderUi(node){
  if(node==null)return "";
  if(typeof node!=="object")return esc(node);
  const wanted=String(node.tag||"div").toLowerCase();
  const tag=SAFE_TAGS.has(wanted)?wanted:"div";
  // Fail closed on attribute names: a name with spaces/quotes would inject
  // new attributes (e.g. "x onload"), and on* handlers are code, not data.
  const attrs=Object.entries(node.attrs||{})
    .filter(([k])=>/^[a-zA-Z][a-zA-Z0-9_.:-]*$/.test(k)&&!/^on/i.test(k)&&
      !["style","srcdoc"].includes(k.toLowerCase()))
    .map(([k,v])=>{
      if(URL_ATTRS.has(k.toLowerCase())){
        const url=safeUrl(k.toLowerCase(),v);
        if(url===null)return "";
        return ` ${k}="${esc(url)}"`;}
      return ` ${k}="${esc(v)}"`;}).join("");
  const kids=(Array.isArray(node.children)?node.children:[]).map(renderUi).join("");
  return `<${tag}${attrs}>${node.text?esc(node.text):""}${kids}</${tag}>`;
}

// Closed-form linear regression (real training, tiny model class).
export function trainLinear(xs,ys){
  if(!Array.isArray(xs)||!Array.isArray(ys)||xs.length!==ys.length||xs.length<2||
     [...xs,...ys].some(v=>typeof v!=="number"||!Number.isFinite(v)))
    throw new Error("trainLinear needs paired finite xs/ys, n>=2");
  const n=xs.length,mx=xs.reduce((a,b)=>a+b,0)/n,my=ys.reduce((a,b)=>a+b,0)/n;
  let num=0,den=0;for(let i=0;i<n;i++){num+=(xs[i]-mx)*(ys[i]-my);den+=(xs[i]-mx)**2;}
  if(!den)throw new Error("trainLinear: zero variance");
  const w=num/den,b=my-w*mx;
  const predict=x=>w*x+b;
  const mse=ys.reduce((a,y,i)=>a+(y-predict(xs[i]))**2,0)/n;
  return {w,b,predict,mse,n};
}

// Binary logistic regression, deterministic full-batch gradient descent.
// Bound: numeric features only, no regularisation/feature scaling/deep ML.
export function trainLogistic(X,y,{epochs=500,lr=0.1}={}){
  if(!Array.isArray(X)||X.length<2||X.length!==y.length)throw new Error("trainLogistic needs paired X/y, n>=2");
  const d=X[0].length;
  if(!d||X.some(r=>!Array.isArray(r)||r.length!==d||r.some(v=>typeof v!=="number"||!Number.isFinite(v))))
    throw new Error("trainLogistic: finite numeric feature rows of equal length");
  if(y.some(v=>v!==0&&v!==1))throw new Error("trainLogistic: labels must be 0/1");
  let w=Array(d).fill(0),b=0;
  const sig=z=>1/(1+Math.exp(-z));
  for(let e=0;e<epochs;e++){
    const gw=Array(d).fill(0);let gb=0;
    for(let i=0;i<X.length;i++){
      const p=sig(w.reduce((a,wj,j)=>a+wj*X[i][j],b)),err=p-y[i];
      for(let j=0;j<d;j++)gw[j]+=err*X[i][j];gb+=err;
    }
    for(let j=0;j<d;j++)w[j]-=lr*gw[j]/X.length;
    b-=lr*gb/X.length;
  }
  const predictProba=x=>{const row=Array.isArray(x)?x:[x];return sig(w.reduce((a,wj,j)=>a+wj*row[j],b));};
  const predict=x=>predictProba(x)>=0.5?1:0;
  const accuracy=X.reduce((a,x,i)=>a+(predict(x)===y[i]?1:0),0)/X.length;
  return {w,b,predict,predictProba,accuracy,n:X.length};
}

// Multiclass nearest-centroid classifier. Bound: Euclidean, unscaled.
export function trainClassifier(X,y){
  if(!Array.isArray(X)||X.length<2||X.length!==y.length)throw new Error("trainClassifier needs paired X/y, n>=2");
  const d=X[0].length;
  if(!d||X.some(r=>!Array.isArray(r)||r.length!==d||r.some(v=>typeof v!=="number"||!Number.isFinite(v))))
    throw new Error("trainClassifier: finite numeric feature rows of equal length");
  const groups={};
  X.forEach((x,i)=>(groups[String(y[i])]??=[]).push(x));
  const centroids=Object.entries(groups).map(([label,rows])=>({
    label:isNaN(Number(label))?label:Number(label),
    center:Array.from({length:d},(_,j)=>rows.reduce((a,r)=>a+r[j],0)/rows.length)}));
  const predict=x=>centroids
    .map(c=>({label:c.label,dist:c.center.reduce((a,cj,j)=>a+(cj-x[j])**2,0)}))
    .sort((a,b)=>a.dist-b.dist)[0].label;
  const accuracy=X.reduce((a,x,i)=>a+(predict(x)===y[i]?1:0),0)/X.length;
  return {centroids,predict,accuracy,n:X.length,classes:centroids.map(c=>c.label)};
}

export function runInWorker(program,{timeoutMs=10000}={}){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./worker-entry.mjs",import.meta.url),{workerData:{program}});
    const timer=setTimeout(()=>{worker.terminate();reject(new Error("worker timeout"));},timeoutMs);
    worker.once("message",m=>{clearTimeout(timer);worker.terminate();resolve(m);});
    worker.once("error",e=>{clearTimeout(timer);reject(e);});
  });
}
