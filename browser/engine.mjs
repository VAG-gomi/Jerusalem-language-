// Jerusalem browser engine: programming core, no eval, no host access.
// Supports SET PRINT WHEN/ELSE LOOP (counted + while) FN/RETURN (recursion,
// lexical scope) LIST/PUSH/SETAT + get/len/sum (bounds checked),
// MODULE namespaces, RECORD/SETF/getf, VERIFY. Agent lines (ASL/GOAL/HOLD/
// REPORT) are declarations here; ACT and other host lines fail closed.
const STEP_CAP = 100000;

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
      let j = i + 1, out = "";
      while (j < s.length && s[j] !== c) { if (s[j] === "\\") j++; out += s[j]; j++; }
      if (j >= s.length) throw new Error("unterminated string");
      toks.push({ t: "str", v: out }); i = j + 1; continue;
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
  set(name, value) {
    for (let e = this; e; e = e.parent) if (e.vars.has(name)) { e.vars.set(name, value); return; }
    this.vars.set(name, value);
  }
  define(name, value) { this.vars.set(name, value); }
}

export function runJerusalem(source) {
  const lines = source.split("\n").map(s => s.trim()).filter(Boolean)
    .map(line => {
      const m = line.match(/^([A-Z]+)(?:\s*\[([\s\S]*)\])?$/);
      if (!m) throw new Error("bad line: " + line);
      return { head: m[1], frame: (m[2] ?? "").trim() };
    });
  const out = []; let steps = 0;
  const step = () => { if (++steps > STEP_CAP) throw new Error("step cap exceeded (possible infinite loop)"); };

  const global = new Env();
  const bounds = (a, i) => { if (!Array.isArray(a)) throw new Error("not a list"); if (!Number.isInteger(i) || i < 0 || i >= a.length) throw new Error("index out of bounds: " + i); };
  global.define("get", (a, i) => { bounds(a, i); return a[i]; });
  global.define("len", a => { if (!Array.isArray(a)) throw new Error("len of non-list"); return a.length; });
  global.define("sum", a => { if (!Array.isArray(a)) throw new Error("sum of non-list"); return a.reduce((x, y) => x + y, 0); });
  global.define("getf", (r, f) => { if (!r || typeof r !== "object" || !(f in r)) throw new Error("missing field: " + f); return r[f]; });

  function evalNode(node, env) {
    step();
    switch (node.k) {
      case "lit": return node.v;
      case "var": return env.get(node.name);
      case "field": { const o = evalNode(node.a, env); if (!o || typeof o !== "object" || !(node.name in o)) throw new Error("missing field: " + node.name); return o[node.name]; }
      case "un": { const v = evalNode(node.a, env); return node.op === "!" ? !v : -v; }
      case "call": {
        const fn = evalNode(node.fn, env);
        if (typeof fn !== "function") throw new Error("not callable");
        return fn(...node.args.map(a => evalNode(a, env)));
      }
      case "bin": {
        if (node.op === "&&") return Boolean(evalNode(node.a, env)) && Boolean(evalNode(node.b, env));
        if (node.op === "||") return Boolean(evalNode(node.a, env)) || Boolean(evalNode(node.b, env));
        const a = evalNode(node.a, env), b = evalNode(node.b, env);
        switch (node.op) {
          case "+": return (typeof a === "string" || typeof b === "string") ? String(a) + String(b) : a + b;
          case "-": return a - b; case "*": return a * b;
          case "/": if (b === 0) throw new Error("division by zero"); return a / b;
          case "%": if (b === 0) throw new Error("division by zero"); return a % b;
          case "==": return a === b; case "!=": return a !== b;
          case "<": return a < b; case "<=": return a <= b;
          case ">": return a > b; case ">=": return a >= b;
        }
      }
    }
    throw new Error("bad expression node");
  }
  const ev = (s, env) => evalNode(parseExpr(s), env);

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

  const RETURN = Symbol("return");
  function exec(start, end, env, moduleObj = null) {
    let pc = start;
    while (pc < end) {
      step();
      const { head, frame } = lines[pc];
      if (["ASL", "GOAL", "HOLD", "REPORT", "DOUBT"].includes(head)) { pc++; continue; }
      if (head === "SET") {
        const m = frame.match(/^(\w+)\s*=\s*(.+)$/); if (!m) throw new Error("bad SET: " + frame);
        env.set(m[1], ev(m[2], env)); pc++;
      } else if (head === "PRINT") { out.push(ev(frame, env)); pc++; }
      else if (head === "VERIFY") { if (!ev(frame, env)) throw new Error("VERIFY failed: " + frame); pc++; }
      else if (head === "LIST") {
        const m = frame.match(/^(\w+)\s*=\s*(.*)$/); if (!m) throw new Error("bad LIST: " + frame);
        env.define(m[1], m[2] ? splitTop(m[2]).map(e => ev(e, env)) : []); pc++;
      } else if (head === "PUSH") {
        const [name, e] = splitTop(frame); const a = env.get(name.trim());
        if (!Array.isArray(a)) throw new Error("PUSH on non-list"); a.push(ev(e, env)); pc++;
      } else if (head === "SETAT") {
        const [name, ie, e] = splitTop(frame); const a = env.get(name.trim()); const i = ev(ie, env);
        bounds(a, i); a[i] = ev(e, env); pc++;
      } else if (head === "RECORD") {
        const m = frame.match(/^(\w+)\s*=\s*(.*)$/); if (!m) throw new Error("bad RECORD: " + frame);
        const rec = {};
        for (const part of splitTop(m[2])) {
          const fm = part.match(/^(\w+)\s*:\s*(.+)$/); if (!fm) throw new Error("bad RECORD field: " + part);
          rec[fm[1]] = ev(fm[2], env);
        }
        env.define(m[1], rec); pc++;
      } else if (head === "SETF") {
        const [name, field, e] = splitTop(frame); const r = env.get(name.trim());
        if (!r || typeof r !== "object") throw new Error("SETF on non-record");
        r[field.trim()] = ev(e, env); pc++;
      } else if (head === "WHEN") {
        const { elseAt, end: e2 } = block(pc);
        if (ev(frame, env)) { const r = exec(pc + 1, elseAt >= 0 ? elseAt : e2, env, moduleObj); if (r) return r; }
        else if (elseAt >= 0) { const r = exec(elseAt + 1, e2, env, moduleObj); if (r) return r; }
        pc = e2 + 1;
      } else if (head === "LOOP") {
        const { end: e2 } = block(pc);
        const counted = frame.match(/^(\w+)\s+from\s+(.+)\s+to\s+(.+)$/);
        const wh = frame.match(/^while\s+(.+)$/);
        if (counted) {
          const from = ev(counted[2], env), to = ev(counted[3], env);
          for (let i = from; i <= to; i++) { step(); env.define(counted[1], i); const r = exec(pc + 1, e2, env, moduleObj); if (r) return r; }
        } else if (wh) {
          while (ev(wh[1], env)) { step(); const r = exec(pc + 1, e2, env, moduleObj); if (r) return r; }
        } else throw new Error("bad LOOP: " + frame);
        pc = e2 + 1;
      } else if (head === "FN") {
        const { end: e2 } = block(pc);
        const parts = frame.split(/\s+/); const name = parts[0], params = parts.slice(1);
        const bodyStart = pc + 1, defEnv = env;
        const fn = (...args) => {
          if (args.length !== params.length) throw new Error(name + " expects " + params.length + " args, got " + args.length);
          const local = new Env(defEnv);
          params.forEach((p, i) => local.define(p, args[i]));
          const r = exec(bodyStart, e2, local);
          return r && r[RETURN] ? r.value : undefined;
        };
        if (moduleObj) moduleObj[name] = fn; else env.define(name, fn);
        pc = e2 + 1;
      } else if (head === "MODULE") {
        const { end: e2 } = block(pc);
        const obj = {}; env.define(frame, obj);
        exec(pc + 1, e2, env, obj);
        pc = e2 + 1;
      } else if (head === "RETURN") {
        return { [RETURN]: true, value: frame ? ev(frame, env) : undefined };
      } else {
        throw new Error("browser engine fails closed on: " + head);
      }
    }
    return null;
  }
  exec(0, lines.length, global);
  return out;
}
