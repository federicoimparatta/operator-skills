#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = ['product', 'delivery', 'analysis', 'ops', 'comms'];
const BANNED = ['leverage', 'empower', 'synergy', 'resonate', 'tapestry', 'delve',
  'elevate', 'captivate', 'explore', 'dynamic', 'testament'];
const REQUIRED_SECTIONS = ['When to use', 'Voice rules', 'Method', 'Anti-patterns', 'Checklist', 'Related skills'];

function findSkills() {
  const skills = [];
  for (const cat of CATEGORIES) {
    const catPath = join(ROOT, cat);
    if (!existsSync(catPath)) continue;
    for (const name of readdirSync(catPath)) {
      const dir = join(catPath, name);
      if (existsSync(join(dir, 'SKILL.md'))) skills.push({ cat, name, dir });
    }
  }
  return skills;
}

function parseFrontmatter(md) {
  const m = md.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i === -1) continue;
    fm[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return fm;
}

function listTemplates(dir) {
  const out = [];
  for (const lang of ['en', 'es']) {
    const p = join(dir, 'templates', lang);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) if (f.endsWith('.md')) out.push({ lang, file: f, path: join(p, f) });
  }
  return out;
}

const errors = [];
const skills = findSkills();
const skillNames = new Set(skills.map(s => s.name));

for (const s of skills) {
  const md = readFileSync(join(s.dir, 'SKILL.md'), 'utf8');
  const err = (msg) => errors.push(`${s.cat}/${s.name}: ${msg}`);
  const fm = parseFrontmatter(md);

  if (!fm) { err('missing or malformed frontmatter'); continue; }
  if (fm.name !== s.name) err(`frontmatter name "${fm.name}" != folder "${s.name}"`);
  if (!fm.description) err('missing description');
  else {
    const quoted = (fm.description.match(/"/g) || []).length / 2;
    if (quoted < 2) err(`description has <2 quoted trigger phrases (found ${quoted})`);
  }

  for (const sec of REQUIRED_SECTIONS) {
    if (!new RegExp(`^#+\\s+${sec}`, 'mi').test(md)) err(`missing section: ${sec}`);
  }

  if (md.includes('—')) err('em dash in SKILL.md');

  const relSec = md.split(/^#+\s+Related skills/mi)[1] || '';
  const relBlock = relSec.split(/^#+\s+/m)[0];
  for (const m of relBlock.matchAll(/`([a-z][a-z0-9-]+)`/g)) {
    if (!skillNames.has(m[1])) err(`Related skills references unknown skill "${m[1]}"`);
  }

  const templates = listTemplates(s.dir);
  const en = templates.filter(t => t.lang === 'en').map(t => t.file).sort();
  const es = templates.filter(t => t.lang === 'es').map(t => t.file).sort();
  if (en.length === 0) err('no templates/en files');
  if (JSON.stringify(en) !== JSON.stringify(es)) err(`EN/ES parity mismatch: en=[${en}] es=[${es}]`);
  for (const t of templates) {
    const raw = readFileSync(t.path, 'utf8');
    const lower = raw.toLowerCase();
    for (const w of BANNED) {
      if (new RegExp(`\\b${w}\\b`).test(lower)) err(`banned word "${w}" in templates/${t.lang}/${t.file}`);
    }
    if (raw.includes('—')) err(`em dash in templates/${t.lang}/${t.file}`);
  }
}

if (errors.length) {
  console.error(`FAIL: ${errors.length} issue(s)\n` + errors.map(e => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`OK: ${skills.length} skills passed lint.`);
