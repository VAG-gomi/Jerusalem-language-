// Jerusalem browser engine: programming core, no eval, no host access.
// Supports SET PRINT WHEN/ELSE LOOP (counted + while) FN/RETURN (recursion,
// lexical scope) LIST/PUSH/SETAT + get/len/sum (bounds checked),
// MODULE namespaces, RECORD/SETF/getf, VERIFY. Agent lines (ASL/GOAL/HOLD/
// REPORT) are declarations here; ACT and other host lines fail closed.
//
// B-01..B-07 (INV-BROWSER): SET is local to the current scope frame (never
// mutates an enclosing/global variable, matching the interpreter); record
// field access is own-property only (no prototype/host leak); counted LOOP
// variable ends one-past-end; RETURN outside FN throws; execution runs on
// an explicit stack machine so deep recursion does not overflow the JS
// call stack; sum coerces with Number() like the interpreter (NaN for
// non-numeric, never string concatenation); string literals are verbatim
// (no escape processing), matching the interpreter tokenizer.
const STEP_CAP = 100000;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const setOwn = (o, k, v) => Object.defineProperty(o, k,
  { value: v, enumerable: true, writable: true, configurable: true });

function splitTop(s) {
  const parts = []; let depth = 0, quote = null, cur = "";
  for (const ch of s) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim() !== "") parts.push(cur.trim());
  return parts;
}

// --- expression parser (no eval) ---
function tokenize(s) {
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(s[i + 1] || ""))) {
      let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++;
      toks.push({ t: "num", v: Number(s.slice(i, j)) }); i = j; continue;
    }
    if (c === '"' || c === "'") {
      // B-07: verbatim literal, no escape processing (interpreter parity).
      const j = s.indexOf(c, i + 1);
      if (j < 0) throw new Error("unterminated string");
      toks.push({ t: "str", v: s.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      toks.push({ t: "id", v: s.slice(i, j) }); i = j; continue;
    }
    const two = s.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) { toks.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/%<>!(),.".includes(c)) { toks.push({ t: "op", v: c }); i++; continue; }
    throw new Error("bad character in expression: " + c);
  }
  return toks;
}
const PREC = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
function parseExpr(s) {
  const toks = tokenize(s); let pos = 0;
  const peek = () => toks[pos];
  function primary() {
    const tk = toks[pos++];
    if (!tk) throw new Error("empty expression");
    if (tk.t === "num" || tk.t === "str") return { k: "lit", v: tk.v };
    if (tk.t === "op" && tk.v === "(") { const e = binary(0); expect(")"); return e; }
    if (tk.t === "op" && (tk.v === "!" || tk.v === "-")) return { k: "un", op: tk.v, a: primary() };
    if (tk.t === "id") {
      if (tk.v === "true") return { k: "lit", v: true };
      if (tk.v === "false") return { k: "lit", v: false };
      let node = { k: "var", name: tk.v };
      for (;;) {
        if (peek()?.v === ".") { pos++; const f = toks[pos++]; if (!f || f.t !== "id") throw new Error("field name expected after ."); node = { k: "field", a: node, name: f.v }; }
        else if (peek()?.v === "(") {
          pos++; const args = [];
          if (peek()?.v !== ")") { args.push(binary(0)); while (peek()?.v === ",") { pos++; args.push(binary(0)); } }
          expect(")"); node = { k: "call", fn: node, args };
        } else break;
      }
      return node;
    }
    throw new Error("unexpected token: " + tk.v);
  }
  function expect(v) { const tk = toks[pos++]; if (!tk || tk.v !== v) throw new Error("expected " + v); }
  function binary(min) {
    let left = primary();
    for (;;) {
      const tk = peek();
      if (!tk || tk.t !== "op" || !(tk.v in PREC) || PREC[tk.v] < min) break;
      pos++; const right = binary(PREC[tk.v] + 1);
      left = { k: "bin", op: tk.v, a: left, b: right };
    }
    return left;
  }
  const e = binary(0);
  if (pos < toks.length) throw new Error("trailing tokens in expression: " + s);
  return e;
}

// --- environments ---
class Env {
  constructor(parent = null) { this.vars = new Map(); this.parent = parent; }
  get(name) {
    for (let e = this; e; e = e.parent) if (e.vars.has(name)) return e.vars.get(name);
    throw new Error("unknown variable: " + name);
  }
  // B-01: SET writes the current scope frame only (interpreter Env.set).
  set(name, value) { this.vars.set(name, value); }
  define(name, value) { this.vars.set(name, value); }
}

export function runJerusalem(source) {
  const lines = source.split("\n").map(s => s.trim()).filter(Boolean)
    .map(line => {
      const m = line.match(/^([A-Z]+)(?:\s*\[([\s\S]*)\])?$/);
      if (!m) throw new Error("bad line: " + line);
      return { head: m[1], frame: (m[2] ?? "").trim() };
    });
  // B-04: RETURN outside FN fails closed before execution (validator parity).
  {
    const stack = [];
    for (const { head } of lines) {
      if (["LOOP", "WHEN", "FN", "MODULE"].includes(head)) stack.push(head);
      else if (head === "END") stack.pop();
      else if (head === "RETURN" && !stack.includes("FN"))
        throw new Error("RETURN outside FN");
    }
  }
  const out = []; let steps = 0;
  const step = () => { if (++steps > STEP_CAP) throw new Error("step cap exceeded (possible infinite loop)"); };

  const global = new Env();
  const bounds = (a, i) => { if (!Array.isArray(a)) throw new Error("not a list"); if (!Number.isInteger(i) || i < 0 || i >= a.length) throw new Error("index out of bounds: " + i); };
  const fieldOf = (o, name) => {
    // B-02: own properties only; prototype/host values never leak.
    if (!o || typeof o !== "object" || Array.isArray(o) || !hasOwn(o, name))
      throw new Error("missing field: " + name);
    return o[name];
  };
  global.define("get", (a, i) => { bounds(a, i); return a[i]; });
  global.define("len", a => { if (!Array.isArray(a)) throw new Error("len of non-list"); return a.length; });
  // B-06: Number() coercion like the interpreter; strings sum to NaN.
  global.define("sum", a => { if (!Array.isArray(a)) throw new Error("sum of non-list"); return a.reduce((x, y) => x + Number(y), 0); });
  global.define("getf", (r, f) => fieldOf(r, f));
  // Standard builtins, mirroring src/builtins.mjs exactly (browser has
  // no Node imports, so the table is duplicated; parity tests pin it).
  const builtins = {
    abs: x => Math.abs(Number(x)),
    min: (a, b) => Math.min(Number(a), Number(b)),
    max: (a, b) => Math.max(Number(a), Number(b)),
    sqrt: x => { if (Number(x) < 0) throw new Error("sqrt of negative"); return Math.sqrt(Number(x)); },
    floor: x => Math.floor(Number(x)),
    ceil: x => Math.ceil(Number(x)),
    round: x => Math.round(Number(x)),
    pow: (a, b) => Math.pow(Number(a), Number(b)),
    upper: s => String(s).toUpperCase(),
    lower: s => String(s).toLowerCase(),
    trim: s => String(s).trim(),
    tlen: s => String(s).length,
    contains: (s, part) => String(s).includes(String(part)),
    starts: (s, part) => String(s).startsWith(String(part)),
    ends: (s, part) => String(s).endsWith(String(part)),
    split: (s, sep) => String(s).split(String(sep)),
    join: (list, sep) => list.map(String).join(String(sep)),
    reverse: list => [...list].reverse(),
    sort: list => [...list].sort((a, b) => Number(a) - Number(b)),
    avg: list => list.reduce((a, x) => a + Number(x), 0) / list.length,
    maxlist: list => Math.max(...list.map(Number)),
    minlist: list => Math.min(...list.map(Number)),
    tojson: x => JSON.stringify(x),
    fromjson: s => JSON.parse(String(s)),
    substr: (s, a, b) => String(s).slice(a, b),
    indexof: (s, part) => String(s).indexOf(String(part)),
    charat: (s, i) => String(s).charAt(i),
    chr: n => String.fromCharCode(n),
    codeat: (s, i) => String(s).charCodeAt(i),
  };
  for (const [name, fn] of Object.entries(builtins)) global.define(name, fn);

  // matching END / ELSE for block starting at index i
  function block(i) {
    let depth = 0, elseAt = -1;
    for (let j = i; j < lines.length; j++) {
      const h = lines[j].head;
      if (["LOOP", "WHEN", "FN", "MODULE"].includes(h)) depth++;
      else if (h === "ELSE" && depth === 1) elseAt = j;
      else if (h === "END") { depth--; if (depth === 0) return { elseAt, end: j }; }
    }
    throw new Error("missing END for " + lines[i].head);
  }

  // B-05: explicit stack machine. Frames: exec / eval / cont / loop /
  // callReturn. Continuations are closures invoked from the main loop,
  // never nested, so Jerusalem call depth does not grow the JS stack.
  const stack = [];
  const values = [];
  const pushEval = (src, env) => stack.push({ k: "eval", node: parseExpr(src), env, stage: 0 });
  const pushCont = fn => stack.push({ k: "cont", fn });
  // Evaluate src, then run fn(value) as a continuation frame.
  const evalThen = (src, env, fn) => { pushCont(fn); pushEval(src, env); };
  // Evaluate srcs left-to-right, then fn(arrayOfValues).
  const evalAllThen = (srcs, env, fn) => {
    const vals = [];
    const next = i => {
      if (i >= srcs.length) { fn(vals); return; }
      evalThen(srcs[i], env, v => { vals.push(v); next(i + 1); });
    };
    next(0);
  };

  function stepEval(fr) {
    step();
    const { node, env } = fr;
    switch (node.k) {
      case "lit": stack.pop(); values.push(node.v); return;
      case "var": stack.pop(); values.push(env.get(node.name)); return;
      case "field":
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); }
        else { stack.pop(); values.push(fieldOf(values.pop(), node.name)); }
        return;
      case "un":
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); }
        else { stack.pop(); const v = values.pop(); values.push(node.op === "!" ? !v : -v); }
        return;
      case "bin": {
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.a, env, stage: 0 }); return; }
        if (fr.stage === 1) {
          const a = values.pop();
          if (node.op === "&&") {
            if (!a) { stack.pop(); values.push(false); return; }
            fr.stage = 2; stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
          }
          if (node.op === "||") {
            if (a) { stack.pop(); values.push(true); return; }
            fr.stage = 2; stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
          }
          fr.left = a; fr.stage = 2;
          stack.push({ k: "eval", node: node.b, env, stage: 0 }); return;
        }
        stack.pop();
        const b = values.pop();
        if (node.op === "&&" || node.op === "||") { values.push(Boolean(b)); return; }
        const a = fr.left;
        switch (node.op) {
          case "+": values.push((typeof a === "string" || typeof b === "string") ? String(a) + String(b) : a + b); return;
          case "-": values.push(a - b); return;
          case "*": values.push(a * b); return;
          case "/": if (b === 0) throw new Error("division by zero"); values.push(a / b); return;
          case "%": if (b === 0) throw new Error("division by zero"); values.push(a % b); return;
          case "==": values.push(a === b); return;
          case "!=": values.push(a !== b); return;
          case "<": values.push(a < b); return;
          case "<=": values.push(a <= b); return;
          case ">": values.push(a > b); return;
          case ">=": values.push(a >= b); return;
        }
        throw new Error("bad operator " + node.op);
      }
      case "call": {
        if (fr.stage === 0) { fr.stage = 1; stack.push({ k: "eval", node: node.fn, env, stage: 0 }); return; }
        if (fr.stage === 1) {
          fr.fnVal = values.pop(); fr.args = []; fr.argIdx = 0; fr.stage = 2;
        }
        if (fr.stage === 2) {
          if (fr.argIdx > 0) fr.args.push(values.pop());
          if (fr.argIdx < node.args.length) {
            const argNode = node.args[fr.argIdx++];
            stack.push({ k: "eval", node: argNode, env, stage: 0 }); return;
          }
          fr.stage = 3;
        }
        // invoke
        stack.pop();
        const fn = fr.fnVal;
        if (typeof fn !== "function") throw new Error("not callable");
        if (fn.__jerusalem) {
          const { name, params, bodyStart, bodyEnd, defEnv } = fn.__jerusalem;
          if (fr.args.length !== params.length)
            throw new Error(name + " expects " + params.length + " args, got " + fr.args.length);
          const local = new Env(defEnv);
          params.forEach((p, i) => local.define(p, fr.args[i]));
          stack.push({ k: "callReturn" });
          stack.push({ k: "exec", pc: bodyStart, end: bodyEnd, env: local, moduleObj: null });
        } else {
          values.push(fn(...fr.args));
        }
        return;
      }
    }
    throw new Error("bad expression node");
  }

  function stepExec(fr) {
    if (fr.pc >= fr.end) { stack.pop(); return; }
    step();
    const { head, frame } = lines[fr.pc];
    const env = fr.env, moduleObj = fr.moduleObj;
    if (["ASL", "GOAL", "HOLD", "REPORT", "DOUBT"].includes(head)) { fr.pc++; return; }
    if (head === "SET") {
      const m = frame.match(/^(\w+)\s*=\s*(.+)$/); if (!m) throw new Error("bad SET: " + frame);
      fr.pc++; evalThen(m[2], env, v => env.set(m[1], v));
    } else if (head === "PRINT") {
      fr.pc++; evalThen(frame, env, v => out.push(v));
    } else if (head === "VERIFY") {
      fr.pc++; evalThen(frame, env, v => { if (!v) throw new Error("VERIFY failed: " + frame); });
    } else if (head === "LIST") {
      const m = frame.match(/^(\w+)\s*=\s*(.*)$/); if (!m) throw new Error("bad LIST: " + frame);
      fr.pc++;
      evalAllThen(m[2] ? splitTop(m[2]) : [], env, vals => env.define(m[1], vals));
    } else if (head === "PUSH") {
      const [name, e] = splitTop(frame); const a = env.get(name.trim());
      if (!Array.isArray(a)) throw new Error("PUSH on non-list");
      fr.pc++; evalThen(e, env, v => a.push(v));
    } else if (head === "SETAT") {
      const [name, ie, e] = splitTop(frame); const a = env.get(name.trim());
      fr.pc++;
      evalThen(ie, env, i => { bounds(a, i); evalThen(e, env, v => { a[i] = v; }); });
    } else if (head === "RECORD") {
      const m = frame.match(/^(\w+)\s*=\s*(.*)$/); if (!m) throw new Error("bad RECORD: " + frame);
      const fields = (m[2] ? splitTop(m[2]) : []).map(part => {
        const fm = part.match(/^(\w+)\s*:\s*(.+)$/); if (!fm) throw new Error("bad RECORD field: " + part);
        return fm;
      });
      fr.pc++;
      evalAllThen(fields.map(fm => fm[2]), env, vals => {
        const rec = {};
        fields.forEach((fm, i) => setOwn(rec, fm[1], vals[i]));
        env.define(m[1], rec);
      });
    } else if (head === "SETF") {
      const [name, field, e] = splitTop(frame); const r = env.get(name.trim());
      if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("SETF on non-record");
      fr.pc++; evalThen(e, env, v => setOwn(r, field.trim(), v));
    } else if (head === "WHEN") {
      const { elseAt, end: e2 } = block(fr.pc);
      const bodyStart = fr.pc + 1;
      fr.pc = e2 + 1;
      evalThen(frame, env, v => {
        if (v) stack.push({ k: "exec", pc: bodyStart, end: elseAt >= 0 ? elseAt : e2, env, moduleObj });
        else if (elseAt >= 0) stack.push({ k: "exec", pc: elseAt + 1, end: e2, env, moduleObj });
      });
    } else if (head === "LOOP") {
      const { end: e2 } = block(fr.pc);
      const bodyStart = fr.pc + 1;
      const counted = frame.match(/^(\w+)\s+from\s+(.+)\s+to\s+(.+)$/);
      const wh = frame.match(/^while\s+(.+)$/);
      fr.pc = e2 + 1;
      if (counted) {
        evalAllThen([counted[2], counted[3]], env, ([from, to]) => {
          stack.push({ k: "loopCounted", varName: counted[1], cur: from, to,
            bodyStart, bodyEnd: e2, env, moduleObj });
        });
      } else if (wh) {
        stack.push({ k: "loopWhile", expr: wh[1], bodyStart, bodyEnd: e2, env, moduleObj, phase: "cond" });
      } else throw new Error("bad LOOP: " + frame);
    } else if (head === "FN") {
      const { end: e2 } = block(fr.pc);
      const parts = frame.split(/\s+/); const name = parts[0], params = parts.slice(1);
      const fn = function () { throw new Error("Jerusalem FN " + name + " is not a host function"); };
      fn.__jerusalem = { name, params, bodyStart: fr.pc + 1, bodyEnd: e2, defEnv: env };
      if (moduleObj) setOwn(moduleObj, name, fn); else env.define(name, fn);
      fr.pc = e2 + 1;
    } else if (head === "MODULE") {
      const { end: e2 } = block(fr.pc);
      const obj = {}; env.define(frame, obj);
      const bodyStart = fr.pc + 1;
      fr.pc = e2 + 1;
      stack.push({ k: "exec", pc: bodyStart, end: e2, env, moduleObj: obj });
    } else if (head === "RETURN") {
      fr.pc++;
      const unwind = value => {
        // Pop frames until the nearest FN call boundary.
        while (stack.length && stack[stack.length - 1].k !== "callReturn") stack.pop();
        if (!stack.length) throw new Error("RETURN outside FN");
        stack.pop();
        values.push(value);
      };
      if (frame) evalThen(frame, env, unwind);
      else unwind(undefined);
    } else {
      throw new Error("browser engine fails closed on: " + head);
    }
  }

  stack.push({ k: "exec", pc: 0, end: lines.length, env: global, moduleObj: null });
  while (stack.length) {
    const fr = stack[stack.length - 1];
    if (fr.k === "exec") stepExec(fr);
    else if (fr.k === "eval") stepEval(fr);
    else if (fr.k === "cont") { stack.pop(); fr.fn(values.pop()); }
    else if (fr.k === "callReturn") { stack.pop(); values.push(undefined); }
    else if (fr.k === "loopCounted") {
      step();
      // B-03: mirror the interpreter: var = cur before the check, cur
      // increments after each body, so after the loop var is one-past-end
      // (or the from-value when the body never runs).
      fr.env.define(fr.varName, fr.cur);
      if (!(fr.cur <= fr.to)) { stack.pop(); continue; }
      fr.cur++;
      stack.push({ k: "exec", pc: fr.bodyStart, end: fr.bodyEnd, env: fr.env, moduleObj: fr.moduleObj });
    } else if (fr.k === "loopWhile") {
      step();
      if (fr.phase === "cond") {
        fr.phase = "body";
        evalThen(fr.expr, fr.env, v => { fr.cond = v; });
      } else {
        if (!fr.cond) { stack.pop(); continue; }
        fr.phase = "cond";
        stack.push({ k: "exec", pc: fr.bodyStart, end: fr.bodyEnd, env: fr.env, moduleObj: fr.moduleObj });
      }
    } else throw new Error("bad machine frame: " + fr.k);
  }
  return out;
}
