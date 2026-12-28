import {formatProgram,lintProgram,debugProgram} from "./tools.mjs";
import {diagnostics} from "./lsp.mjs";
export function doctor(p){return {format:!!formatProgram(p),lint:Array.isArray(lintProgram(p)),debug:debugProgram(p)!==undefined,lsp:Array.isArray(diagnostics(p))}}
