// npm run check:languages. Finds every phrase the signed-in app shows, and fails if Hindi or Gujarati lacks one or lost a {placeholder}.
import { readFileSync, readdirSync, statSync } from "node:fs";
const out = new Map(), root = new URL("../apps/web/src", import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = `${d}/${f}`; return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
const skip = /landing|preview|site\.tsx|prose|\(site\)|\/app\/page\.tsx$|admin|reactbits|lang\/|theme-script|razorpay/;
const files = walk(root).filter((p) => !(skip.test(p) && !p.endsWith("app/app/page.tsx")));
const add = (s, p) => { s = s.replace(/&apos;/g, "'").replace(/\\"/g, '"').trim(); if (/[A-Za-z]{2}/.test(s) && !/^[a-z-]+$/.test(s) && !/className|=>|^\/|https?:|\bpx-|\bflex\b/.test(s)) out.set(s, (out.get(s) ?? new Set()).add(p.replace(root + "/", ""))); };
for (const p of files) {
  const s = readFileSync(p, "utf8");
  for (const m of s.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) out.set(m[1].replace(/\\"/g, '"'), new Set([p.replace(root + "/", "")]));
  for (const m of s.matchAll(/\bt\([^()"]*\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) { out.set(m[1], new Set([p])); out.set(m[2], new Set([p])); }
  for (const m of s.matchAll(/\bplural\([^,()]+(?:\([^()]*\))?[^,()]*,\s*"([^"]+)"/g)) out.set(`{n} ${m[1]}`, new Set([p]));
  for (const m of s.matchAll(/\b(?:label|title|sub|hint|placeholder|action|note|search)(?:=|:\s*)"((?:[^"\\]|\\.)*)"/g)) add(m[1], p);
  for (const m of s.matchAll(/\b(?:label|title|sub|hint|action|note)=?:?\s*\{?[^"{}<>]*\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) { add(m[1], p); add(m[2], p); }
  for (const m of s.matchAll(/<(?:Button|LinkButton|MenuItem|MenuLink|MenuLabel|Badge)\b(?:[^<>]|=>|<[A-Z]\w+ ?\/>)*>(?:<[A-Z]\w+[^<>]*\/>)*([^<>{}]+)<\//g)) add(m[1], p);
  for (const m of s.matchAll(/<(?:Button|MenuItem|Badge)\b[^\n]*?>(?:<[A-Z]\w+[^<>]*\/>)*\{[^{}<>"]*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\}/g)) { add(m[1], p); add(m[2], p); }
}
// Shown on the pages before signing in, or only while developing. Those are in English.
const ENGLISH = new Set(["Send reset link", "Create an account", "I already have one", "Create account", "Save password", "Open VyaparFlow", "No mail yet", "Open the link", "VyaparFlow", "Open local inbox"]);
let bad = 0;
const marks = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
for (const lang of ["hi", "gu"]) {
  const words = Object.fromEntries([...readFileSync(`${root}/lib/lang/${lang}.ts`, "utf8").matchAll(/^ {2}("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"),$/gm)].map((m) => [JSON.parse(m[1]), JSON.parse(m[2])]));
  for (const s of out.keys()) if (!words[s] && !ENGLISH.has(s)) { bad++; console.error(`${lang}: no translation for "${s}" (${[...out.get(s)].join(", ").replaceAll(`${root}/`, "")})`); }
  for (const [k, v] of Object.entries(words)) if (marks(k) !== marks(v)) { bad++; console.error(`${lang}: placeholders differ in "${k}"`); }
  console.log(`${lang}: ${Object.keys(words).length} phrases`);
}
process.exitCode = bad ? 1 : 0;
