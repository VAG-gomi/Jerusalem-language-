import {compileToJs} from "./codegen.mjs";
export function runFast(text){return compileToJs(text).run();}
