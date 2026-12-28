import test from "node:test";import assert from "node:assert/strict";
import {createRuntime,demoTools,runAuto} from "../src/index.mjs";
const wrap=b=>`ASL [creator: levels]\nGOAL [x]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("Levels L1/L2: unbounded recursion fails closed, no host OOM",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap(
    "FN [f n]\nRETURN [f(n + 1)]\nEND\nPRINT [f(0)]"));
  assert.equal(r.status,"FAIL");assert.match(r.reason,/call depth cap 50000/);
});
test("Levels: mutual unbounded recursion fails closed",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap(
    "FN [a n]\nRETURN [b(n + 1)]\nEND\nFN [b n]\nRETURN [a(n + 1)]\nEND\nPRINT [a(0)]"));
  assert.equal(r.status,"FAIL");assert.match(r.reason,/call depth cap/);
});
test("Levels: legit deep recursion 20000 still DONE",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap(
    "FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nEND\nRETURN [f(n - 1) + 1]\nEND\nPRINT [f(20000)]"));
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[20000]);
});
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {buildNativeRuntime,createFacts} from "../src/index.mjs";
test("Levels P07: file appearing during native build is not clobbered",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-levels-"));
  const out=path.join(dir,"bin");
  const building=buildNativeRuntime(out);
  await new Promise(r=>setTimeout(r,100));
  fs.writeFileSync(out,"SENTINEL");
  await assert.rejects(building,/refusing overwrite/);
  assert.equal(fs.readFileSync(out,"utf8"),"SENTINEL");
});
test("Levels P09: facts proof distinguishes NaN/null/undefined/absent",()=>{
  const proofOf=v=>{const f=createFacts();if(v!==undefined||arguments.length)f.set("x",v);return f.commit().proof;};
  const nan=(()=>{const f=createFacts();f.set("x",NaN);return f.commit().proof;})();
  const nul=(()=>{const f=createFacts();f.set("x",null);return f.commit().proof;})();
  const und=(()=>{const f=createFacts();f.set("x",undefined);return f.commit().proof;})();
  const absent=createFacts().commit().proof;
  assert.equal(new Set([nan,nul,und,absent]).size,4);
});
import {classifyTool} from "../src/index.mjs";
test("Levels P03: restore during active run refused, memory intact",async()=>{
  const slow=classifyTool(async()=>{await new Promise(r=>setTimeout(r,200));return "ok";},["compute"]);
  const rt=createRuntime({tools:{slow}});
  const p=rt.run(wrap("REMEMBER [city: run1]\nACT [slow: x]\nVERIFY [true]\nPRINT [1]"));
  await new Promise(r=>setTimeout(r,50));
  assert.throws(()=>rt.restore({memory:{city:"restored"},links:{}}),/active or queued/);
  const r=await p;assert.equal(r.status,"DONE");assert.equal(r.memory.city,"run1");
  rt.restore({memory:{city:"restored"},links:{}}); // idle: allowed
  assert.equal(rt.snapshot().memory.city,"restored");
});
