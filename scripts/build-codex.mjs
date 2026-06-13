#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = ['product', 'delivery', 'analysis', 'ops', 'comms'];
// Docs auto-derived from the Claude source by a title + link-path transform.
const DERIVED_DOCS = ['PHILOSOPHY.md', 'PHILOSOPHY.es.md', 'CONTRIBUTING.md', 'CONTRIBUTING.es.md'];
// Docs that are genuinely tool-specific (install section references ~/.codex, bootstrap.sh).
// Maintained verbatim as fixtures; the skills below are still fully generated.
const OVERRIDE_DOCS = ['README.md', 'README.es.md'];
const args = process.argv.slice(2);
const checkMode = args.includes('--check');
const codexRepoArg = args.find(a => a.startsWith('--codex-repo='));
const OUT = join(ROOT, 'dist', 'codex');

function rewriteDoc(text) {
  return text
    .replace(/^# operator-skills\b/m, '# operator-skills-codex')
    .replace(/\]\((product|delivery|analysis|ops|comms)\//g, '](');
}

function build(dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const cat of CATEGORIES) {
    const catPath = join(ROOT, cat);
    if (!existsSync(catPath)) continue;
    for (const name of readdirSync(catPath)) {
      const src = join(catPath, name);
      if (!existsSync(join(src, 'SKILL.md'))) continue;
      cpSync(src, join(dest, name), { recursive: true });
    }
  }
  for (const f of DERIVED_DOCS) {
    const p = join(ROOT, f);
    if (existsSync(p)) writeFileSync(join(dest, f), rewriteDoc(readFileSync(p, 'utf8')));
  }
  for (const f of OVERRIDE_DOCS) {
    const p = join(ROOT, 'scripts', 'codex-docs', f);
    if (existsSync(p)) cpSync(p, join(dest, f));
  }
  if (existsSync(join(ROOT, 'LICENSE'))) cpSync(join(ROOT, 'LICENSE'), join(dest, 'LICENSE'));
  cpSync(join(ROOT, 'scripts', 'bootstrap.sh.tmpl'), join(dest, 'bootstrap.sh'));
}

if (checkMode) {
  if (!codexRepoArg) { console.error('--check requires --codex-repo=<path>'); process.exit(2); }
  const codexRepo = codexRepoArg.split('=')[1];
  const tmp = join(ROOT, 'dist', '_codex_check');
  build(tmp);
  try {
    execSync(`diff -ru --exclude=.git "${codexRepo}" "${tmp}"`, { stdio: 'inherit' });
    console.log('OK: codex repo matches generated output.');
  } catch {
    console.error('FAIL: codex repo has drifted from generated output.');
    process.exit(1);
  }
} else {
  build(OUT);
  console.log(`Generated codex variant at ${OUT}`);
}
