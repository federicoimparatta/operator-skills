#!/usr/bin/env node
// LLM judge for the skills. Uses the operator's existing CLI session
// (`claude` by default, or `codex`) so there is no API key to manage.
// Generates an artifact by running each skill against sample prompts,
// then judges it against that skill's own checklist and voice rules.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = process.env.EVAL_CLI || 'claude';
const GEN_MODEL = process.env.EVAL_GEN_MODEL || '';
const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL || '';
const THRESHOLD = Number(process.env.EVAL_THRESHOLD || '0.7');

function cliAvailable(bin) {
  try { execFileSync('which', [bin], { stdio: 'ignore' }); return true; }
  catch { return false; }
}

if (!cliAvailable(CLI)) {
  console.warn(`"${CLI}" CLI not found on PATH; skipping LLM judge. ` +
    `Run this locally where your claude or codex session is signed in, ` +
    `or set EVAL_CLI to an available CLI.`);
  process.exit(0);
}

// Run one turn through the operator's CLI session. system is prepended as
// guidance; user is the request. Returns the model's text reply.
function run(system, user, model) {
  if (CLI === 'claude') {
    const args = ['-p', user, '--append-system-prompt', system, '--output-format', 'json'];
    if (model) args.push('--model', model);
    const out = execFileSync('claude', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(out).result || '';
  }
  if (CLI === 'codex') {
    // codex exec has no system-prompt flag; prepend the guidance to the request.
    const args = ['exec', '--skip-git-repo-check'];
    if (model) args.push('--model', model);
    args.push(`${system}\n\n---\n\n${user}`);
    return execFileSync('codex', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  }
  throw new Error(`unsupported EVAL_CLI "${CLI}" (use "claude" or "codex")`);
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
    let parsed;
    try {
      const artifact = run(`You are following this skill exactly:\n\n${skill}`, prompt, GEN_MODEL);
      const judgePrompt =
        `SKILL:\n${skill}\n\nUSER REQUEST:\n${prompt}\n\nARTIFACT:\n${artifact}\n\n` +
        `Score the artifact 0..1 against the skill's "Checklist before delivery" and Voice rules. ` +
        `Penalize any banned word or em dash. Reply with only JSON: {"score": <0..1>, "failures": ["..."]}.`;
      const verdict = run('You are a strict reviewer. Output only JSON.', judgePrompt, JUDGE_MODEL);
      parsed = JSON.parse(verdict.match(/\{[\s\S]*\}/)[0]);
    } catch (e) {
      parsed = { score: 0, failures: [`run failed: ${String(e.message || e).slice(0, 200)}`] };
    }
    rows.push({ name, score: parsed.score, failures: parsed.failures || [] });
    console.log(`${name}  score=${parsed.score}`);
  }
}

const report = ['# Eval report', '', `Run via the \`${CLI}\` CLI session.`, '',
  '| skill | score | failures |', '|---|---|---|',
  ...rows.map(r => `| ${r.name} | ${r.score} | ${(r.failures).join('; ') || '-'} |`)].join('\n');
writeFileSync(join(evalsDir, 'eval-report.md'), report + '\n');
const min = rows.length ? Math.min(...rows.map(r => r.score)) : 1;
console.log(`\nWrote evals/eval-report.md. min score = ${min} (threshold ${THRESHOLD})`);
process.exit(min < THRESHOLD ? 1 : 0);
