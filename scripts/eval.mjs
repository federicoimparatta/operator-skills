#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = process.env.ANTHROPIC_API_KEY;
const GEN_MODEL = process.env.EVAL_GEN_MODEL || 'claude-sonnet-4-6';
const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL || 'claude-opus-4-8';
const API = 'https://api.anthropic.com/v1/messages';
const THRESHOLD = Number(process.env.EVAL_THRESHOLD || '0.7');

if (!KEY) { console.warn('ANTHROPIC_API_KEY not set; skipping LLM judge.'); process.exit(0); }

async function call(model, system, user, maxTokens) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) throw new Error(`${model} ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.content.map(c => c.text || '').join('');
}

function findSkillDir(name) {
  for (const cat of ['product', 'delivery', 'analysis', 'ops', 'comms']) {
    const d = join(ROOT, cat, name);
    if (existsSync(join(d, 'SKILL.md'))) return d;
  }
  return null;
}

const rows = [];
const evalsDir = join(ROOT, 'evals');
if (!existsSync(evalsDir)) { console.warn('no evals/ dir; nothing to judge.'); process.exit(0); }

for (const name of readdirSync(evalsDir)) {
  const pf = join(evalsDir, name, 'prompts.jsonl');
  if (!existsSync(pf)) continue;
  const dir = findSkillDir(name);
  if (!dir) { console.warn(`no skill for eval "${name}"`); continue; }
  const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  for (const line of readFileSync(pf, 'utf8').split('\n').filter(Boolean)) {
    const { prompt } = JSON.parse(line);
    const artifact = await call(GEN_MODEL, `You are following this skill exactly:\n\n${skill}`, prompt, 2000);
    const judgePrompt =
      `SKILL:\n${skill}\n\nUSER REQUEST:\n${prompt}\n\nARTIFACT:\n${artifact}\n\n` +
      `Score the artifact 0..1 against the skill's "Checklist before delivery" and Voice rules. ` +
      `Penalize any banned word or em dash. Return only JSON: {"score": <0..1>, "failures": ["..."]}.`;
    const verdict = await call(JUDGE_MODEL, 'You are a strict reviewer. Output only JSON.', judgePrompt, 800);
    let parsed;
    try { parsed = JSON.parse(verdict.match(/\{[\s\S]*\}/)[0]); }
    catch { parsed = { score: 0, failures: ['unparseable verdict'] }; }
    rows.push({ name, score: parsed.score, failures: parsed.failures || [] });
    console.log(`${name}  score=${parsed.score}`);
  }
}

const report = ['# Eval report', '', '| skill | score | failures |', '|---|---|---|',
  ...rows.map(r => `| ${r.name} | ${r.score} | ${(r.failures).join('; ') || '-'} |`)].join('\n');
writeFileSync(join(evalsDir, 'eval-report.md'), report + '\n');
const min = rows.length ? Math.min(...rows.map(r => r.score)) : 1;
console.log(`\nWrote evals/eval-report.md. min score = ${min} (threshold ${THRESHOLD})`);
process.exit(min < THRESHOLD ? 1 : 0);
