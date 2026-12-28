import test from "node:test";import assert from "node:assert";
import {createRuntime,compileToJs,compileWithSelfhost,runWithSelfhost,
  bootstrapSelfhost,frozenCorpusHash,FROZEN_CORPUS,FROZEN_CORPUS_SHA256}
  from "../src/index.mjs";

test("frozen corpus hash is locked",()=>{
  assert.equal(frozenCorpusHash(),FROZEN_CORPUS_SHA256);
  assert.equal(FROZEN_CORPUS.length,8);
});

test("self parse/compile parity on frozen corpus",async()=>{
  for(const c of FROZEN_CORPUS){
    const host=await createRuntime().run(c.source);
    assert.equal(host.status,"DONE",c.name);
    assert.deepEqual(host.output,c.expected,c.name+" interpreter");
    assert.deepEqual(await runWithSelfhost(c.source),c.expected,
      c.name+" self-compiled");
  }
});

test("bootstrap: compiler compiles itself, byte-identical JS",async()=>{
  for(const name of ["fn-recursion","loops-nested"]){
    const c=FROZEN_CORPUS.find(x=>x.name===name);
    const b=await bootstrapSelfhost(c.source);
    assert.equal(b.identical,true,name);
    assert.deepEqual(b.output,c.expected,name);
  }
});

test("selfhost bounds: gate rejects, unsupported head throws",async()=>{
  await assert.rejects(()=>compileWithSelfhost("PRINT [1]"),/gate blocked/);
  const act=`ASL [creator: t]\nGOAL [t]\nHOLD [delete]\nACT [echo: hi]\nVERIFY [true]\nREPORT [ledger, proof]`;
  const js=await compileWithSelfhost(act);
  assert.match(js,/selfhost unsupported head ACT/);
  await assert.rejects(()=>runWithSelfhost(act),/unsupported head ACT/);
});

test("string builtins parity interpreter vs JS codegen",async()=>{
  const src=`ASL [creator: t]\nGOAL [t]\nHOLD [delete]\nPRINT [substr("jerusalem", 4, 7)]\nPRINT [indexof("jerusalem", "sal")]\nPRINT [charat("abc", 1)]\nPRINT [chr(66)]\nPRINT [codeat("B", 0)]\nREPORT [ledger, proof]`;
  const host=await createRuntime().run(src);
  assert.deepEqual(host.output,["sal",4,"b","B",66]);
  assert.deepEqual(compileToJs(src).run().output,host.output);
  assert.deepEqual(await runWithSelfhost(src),host.output);
});
