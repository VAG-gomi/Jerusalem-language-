import {formatProgram,lintProgram,debugProgram,explainError} from "./tools.mjs";
import {diagnostics,completions} from "./lsp.mjs";
export function doctor(p){return {format:!!formatProgram(p),lint:Array.isArray(lintProgram(p)),debug:debugProgram(p)!==undefined,lsp:Array.isArray(diagnostics(p)),completions:Array.isArray(completions(p)),explain:typeof explainError("ASL gate must be first")==="string"}}
