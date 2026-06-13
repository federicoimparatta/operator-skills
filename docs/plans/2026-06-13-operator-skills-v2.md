# operator-skills v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 9 new skills, deepen the existing 19, and add a deterministic linter + LLM-judge + a Codex generator so operator-skills is broad, tested, and maintained from one source.

**Architecture:** Zero-dependency Node `.mjs` tooling sits in `scripts/`. The linter (`lint.mjs`) is the executable contract for skill structure and is built first, so every later task is gated by it. `build-codex.mjs` flattens the category tree into `dist/codex/` (the Codex variant becomes generated output). `eval.mjs` runs an LLM judge against each skill's own checklist. New skills follow the exact `prd-authoring` template.

**Tech Stack:** Markdown skills, Node 18+ (native `fs`, `fetch`, `child_process`), GitHub Actions, Anthropic API (judge).

**Spec:** `docs/specs/2026-06-13-operator-skills-v2-design.md`

**Working branch:** `v2-improvements`

---

## File structure

Created in this plan:

```
scripts/
  lint.mjs              # deterministic structural + voice linter (the gate)
  build-codex.mjs       # generate dist/codex/ ; --check diffs against a codex checkout
  eval.mjs              # LLM-judge runner over evals/<skill>/prompts.jsonl
  bootstrap.sh.tmpl     # copied verbatim into dist/codex/bootstrap.sh
comms/                  # NEW category (4 skills)
  status-update/        exec-brief/   stakeholder-update/   incident-comms/
product/                # +3 skills
  okr-drafting/   interview-synthesis/   competitive-teardown/
ops/sprint-planning/    # +1
analysis/decision-record/   # +1
evals/
  <skill>/prompts.jsonl
.github/workflows/ci.yml
.gitignore              # add dist/
```

Each new skill folder mirrors `product/prd-authoring/`:
```
<skill>/SKILL.md
<skill>/templates/en/<a>.md
<skill>/templates/en/<b>.md
<skill>/templates/es/<a>.md
<skill>/templates/es/<b>.md
```

---

## Wave 1 — Harness + generator (the gate)

### Task 1: Structural + voice linter

**Files:**
- Create: `scripts/lint.mjs`

The linter enforces, per skill: frontmatter `name` == folder and `description` with >=2 quoted
trigger phrases; required sections present; no em dash in `SKILL.md`; `Related skills` links
resolve; EN/ES template filename parity; and no banned words / em dashes in any template file.
Banned-word and template em-dash checks run on `templates/**` only (artifacts), never on the
Voice-rules declaration line inside `SKILL.md`.

- [ ] **Step 1: Write `scripts/lint.mjs`**

```js
#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = ['product', 'delivery', 'analysis', 'ops', 'comms'];
const BANNED = ['leverage','empower','synergy','resonate','tapestry','delve',
  'elevate','captivate','explore','dynamic','testament'];
const REQUIRED_SECTIONS = ['When to use','Voice rules','Method','Anti-patterns','Checklist','Related skills'];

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
```

- [ ] **Step 2: Run the linter against the current repo**

Run: `node scripts/lint.mjs`
Expected: FAIL. Existing skills have no `## Related skills` section yet, so every skill reports
`missing section: Related skills`. This confirms the linter detects the gap Task 3 fixes.

- [ ] **Step 3: Temporarily relax to confirm the rest passes (sanity check)**

Run: `node -e "const s=require('fs').readFileSync('scripts/lint.mjs','utf8'); process.stdout.write(s.includes('Related skills')?'rule-present\n':'missing\n')"`
Expected: `rule-present`. (No code change; just confirms the rule is wired. Do not remove it.)

- [ ] **Step 4: Commit**

```bash
git add scripts/lint.mjs
git commit -m "feat: add structural + voice linter for skills"
```

---

### Task 2: Codex generator

**Files:**
- Create: `scripts/build-codex.mjs`
- Create: `scripts/bootstrap.sh.tmpl`
- Create/Modify: `.gitignore`

- [ ] **Step 1: Create `scripts/bootstrap.sh.tmpl`** (verbatim copy of the current codex bootstrap)

```bash
#!/usr/bin/env bash
# Bootstrap: symlink every top-level skill in this repo into ~/.codex/skills.
# Idempotent. Backs up existing non-matching paths to *.backup-<timestamp>.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="$HOME/.codex/skills"
TS="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$TARGET_DIR"

for skill_dir in "$REPO_DIR"/*; do
  [[ -d "$skill_dir" ]] || continue
  [[ -f "$skill_dir/SKILL.md" ]] || continue

  name="$(basename "$skill_dir")"
  dst="$TARGET_DIR/$name"

  if [[ -L "$dst" ]]; then
    if [[ "$(readlink "$dst")" == "$skill_dir" ]]; then
      echo "ok       $dst -> $skill_dir"
      continue
    fi
    rm "$dst"
  elif [[ -e "$dst" ]]; then
    mv "$dst" "$dst.backup-$TS"
    echo "backup   $dst -> $dst.backup-$TS"
  fi

  ln -s "$skill_dir" "$dst"
  echo "link     $dst -> $skill_dir"
done

echo
echo "Done. Restart Codex to load newly installed skills."
```

Note: keep this byte-identical to the file currently in `operator-skills-codex` so `--check` is clean.
Verify with: `diff scripts/bootstrap.sh.tmpl /tmp/osc/bootstrap.sh` after cloning the codex repo to `/tmp/osc`.

- [ ] **Step 2: Create `scripts/build-codex.mjs`**

```js
#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = ['product', 'delivery', 'analysis', 'ops', 'comms'];
const DOCS = ['README.md','README.es.md','PHILOSOPHY.md','PHILOSOPHY.es.md','CONTRIBUTING.md','CONTRIBUTING.es.md'];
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
  for (const f of DOCS) {
    const p = join(ROOT, f);
    if (existsSync(p)) writeFileSync(join(dest, f), rewriteDoc(readFileSync(p, 'utf8')));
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
```

- [ ] **Step 3: Add `dist/` to `.gitignore`**

```
dist/
```

- [ ] **Step 4: Run the generator and verify it matches the live codex repo**

```bash
node scripts/build-codex.mjs
rm -rf /tmp/osc && gh repo clone federicoimparatta/operator-skills-codex /tmp/osc
node scripts/build-codex.mjs --check --codex-repo=/tmp/osc
```
Expected: `OK: codex repo matches generated output.` (Before Wave 3 adds skills, the generated
output should equal the current codex repo. If diffs appear, they are doc-rewrite bugs — fix
`rewriteDoc` until clean.)

- [ ] **Step 5: Commit**

```bash
git add scripts/build-codex.mjs scripts/bootstrap.sh.tmpl .gitignore
git commit -m "feat: generate codex variant from this repo (build-codex.mjs)"
```

---

### Task 3: Add `Related skills` to the existing 19 and turn the linter green

This pulls the most mechanical part of the depth pass forward so the linter passes. Each existing
skill already names sibling skills in prose ("use `feature-proposal` instead"); convert those into a
uniform section.

**Files:**
- Modify: every existing `*/SKILL.md` (19 files)

- [ ] **Step 1: For each existing skill, append a `## Related skills` section** before `## Anti-patterns`

Format (example for `prd-authoring`):

```markdown
## Related skills

- `feature-proposal`: pitch a feature before it is ready to spec.
- `proposal-scoping`: scope the delivery work once the PRD is settled.
- `analytics-instrumentation`: build the event taxonomy the PRD references.
- `ticket-triage`: triage existing tickets instead of authoring a PRD.
```

Use the existing inline cross-references in each SKILL.md's "Do not use" list and body as the source.
Every referenced name must be an existing skill folder (linter enforces this).

- [ ] **Step 2: Run the linter**

Run: `node scripts/lint.mjs`
Expected: it now lists only non-`Related skills` issues, if any (e.g. a section heading the regex
does not match). Fix each reported issue in the named file until output is `OK: 19 skills passed lint.`

- [ ] **Step 3: Commit**

```bash
git add */*/SKILL.md
git commit -m "feat: add uniform Related skills sections; pass linter"
```

---

### Task 4: CI workflow

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Write `.github/workflows/ci.yml`**

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Lint skills
        run: node scripts/lint.mjs
      - name: Verify codex generator runs
        run: node scripts/build-codex.mjs
  evals:
    if: github.event_name == 'schedule' || contains(github.event.pull_request.labels.*.name, 'run-evals')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Run LLM judge
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
        run: node scripts/eval.mjs
```

- [ ] **Step 2: Validate YAML locally**

Run: `node -e "require('fs').readFileSync('.github/workflows/ci.yml','utf8')" && echo ok`
Expected: `ok` (file readable; GitHub validates schema on push).

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: lint + codex generator on PR, gated LLM judge job"
```

---

## Wave 2 — Depth pass on the existing 19

### Task 5: Anchor audit

**Files:**
- Modify: any existing `SKILL.md` missing an anchor line or philosophy naming.

- [ ] **Step 1: Check each skill names its philosophy anchors**

Run: `for f in */*/SKILL.md; do grep -q "Anchor:" "$f" || echo "no anchor: $f"; done`
Expected: list of skills lacking an `> **Anchor:**` line (mechanical skills may legitimately have one
anchor line only; product/process skills must also have a `## Philosophy` section naming concepts).

- [ ] **Step 2: Add the missing anchor line / philosophy naming**

For each flagged skill, add a one-line anchor drawn from `PHILOSOPHY.md` matching the skill's intent
(e.g. `> **Anchor:** Rituals serve results.` for `ticket-triage`). Do not invent new concepts; use the
ten in `PHILOSOPHY.md`.

- [ ] **Step 3: Lint and commit**

```bash
node scripts/lint.mjs
git add */*/SKILL.md
git commit -m "feat: anchor audit across existing skills"
```

### Task 6: `references/` deepening docs (three skills)

**Files:**
- Create: `analysis/red-team-review/references/failure-modes.md`
- Create: `analysis/data-reconciliation/references/root-cause-tree.md`
- Create: `product/ux-audit/references/heuristics.md`
- Modify: the three parent `SKILL.md` files to link the reference under their Method.

- [ ] **Step 1: Write `analysis/red-team-review/references/failure-modes.md`**

A categorized library of failure modes the skill's method already alludes to (e.g. for agent systems:
prompt injection, tool-permission overreach, unbounded loops, silent truncation, hallucinated
citations; for proposals: hidden single point of failure, unfunded dependency, optimistic timeline,
no rollback). Bilingual is not required for `references/` (they are method aids, not artifacts), but
keep the voice rules: no buzzwords, no em dashes.

- [ ] **Step 2: Write `analysis/data-reconciliation/references/root-cause-tree.md`**

A decision tree from symptom (two sources disagree) to root-cause class: schema mismatch, time-window
mismatch, definition mismatch, sampling/dedup, late-arriving data, timezone, join fan-out.

- [ ] **Step 3: Write `product/ux-audit/references/heuristics.md`**

The heuristic set the audit method scores against (visibility of system status, match to real world,
user control, consistency, error prevention, recognition over recall, flexibility, minimalist design,
error recovery, help). One line of "what a violation looks like" each.

- [ ] **Step 4: Link each reference from its SKILL.md Method**

Add a line in each skill's Method: `See \`references/<file>.md\` for the full set.`

- [ ] **Step 5: Lint and commit**

```bash
node scripts/lint.mjs
git add analysis/red-team-review analysis/data-reconciliation product/ux-audit
git commit -m "docs: add reference method docs to red-team, reconciliation, ux-audit"
```

---

## Wave 3 — New skills

**Authoring contract for every Task 7-15.** Copy `product/prd-authoring/SKILL.md` as the structural
model and produce, in order: frontmatter (`name` == folder; `description` listing >=2 quoted trigger
phrases including at least one ES phrase); `> **Anchor:**` line; `## When to use` (with a "Do not use
when" list pointing to the named sibling skills); `## Philosophy` (name the anchor concepts);
`## Voice rules (apply to all outputs)` (copy verbatim from `prd-authoring`); `## Bilingual handling`;
`## Method` (the numbered steps given in the task); `## Templates` (list the four template paths);
`## Related skills`; `## Anti-patterns`; `## Checklist before delivery`. Then write the four templates
(`templates/en/<a>.md`, `templates/en/<b>.md`, and the ES mirrors with identical filenames). No
buzzwords, no em dashes anywhere in templates. **Acceptance for every task: `node scripts/lint.mjs`
prints OK and the new skill appears in the count.**

### Task 7: `comms/status-update`

- [ ] **Step 1: Create the skill** at `comms/status-update/`
  - Triggers: `"weekly update"`, `"status update"`, `"cycle update"`, `"armemos el update"`, `"update de producto"`.
  - Anchor: `Output is what you did; outcomes are what changed. A status update reports outcomes.`
  - Method steps: (1) state the one outcome that moved this period; (2) progress against the bet/goal, not a task list; (3) what is blocked and the decision needed, with an owner; (4) what changed in the plan and why; (5) next period's single most important bet; (6) cut anything that is activity without consequence.
  - Templates: `weekly-update.md`, `cycle-update.md` (en + es).
- [ ] **Step 2:** `node scripts/lint.mjs` -> OK
- [ ] **Step 3:** `git add comms/status-update && git commit -m "feat: add status-update skill"`

### Task 8: `comms/exec-brief`

- [ ] **Step 1:** Create `comms/exec-brief/`
  - Triggers: `"exec brief"`, `"board update"`, `"one-pager for leadership"`, `"resumen para el board"`.
  - Anchor: `One page. The bet, the number, the ask. Leading without title.`
  - Method: (1) lead with the decision or ask, not background; (2) the single metric that matters and its trend; (3) the bet and its current state; (4) top risk and what you are doing about it; (5) the specific ask (decision, resource, air cover); (6) one-page limit, everything else is an appendix link.
  - Templates: `exec-brief.md`, `board-update.md`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add exec-brief skill`

### Task 9: `comms/stakeholder-update`

- [ ] **Step 1:** Create `comms/stakeholder-update/`
  - Triggers: `"client update"`, `"stakeholder update"`, `"delivery status update"`, `"update para el cliente"`.
  - Anchor: `A roadmap is a conversation, not a contract. Cultural signals are delivery.`
  - Method: (1) what shipped since last update, in their terms not yours; (2) what is on track vs at risk, named plainly; (3) any change to scope/date and the reason; (4) what you need from them, with a date; (5) next milestone and its date; (6) escalation note variant when a date will slip.
  - Templates: `delivery-update.md`, `escalation-note.md`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add stakeholder-update skill`

### Task 10: `comms/incident-comms`

- [ ] **Step 1:** Create `comms/incident-comms/`
  - Triggers: `"incident update"`, `"status page update"`, `"comms during an incident"`, `"comunicado de incidente"`.
  - Anchor: `No heroes, no blame, during the incident too. Say what is known, when you will say more.`
  - Method: (1) impact in user terms, scope, start time; (2) current status and what is being done, no speculation; (3) next update time, always commit to one; (4) workaround if any; (5) resolution note variant: what was affected, duration, what is confirmed fixed, pointer to forthcoming post-mortem; (6) never assign blame in real time.
  - Templates: `incident-update.md`, `resolution-note.md`.
  - Related skills must include `post-mortem`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add incident-comms skill`

### Task 11: `product/okr-drafting`

- [ ] **Step 1:** Create `product/okr-drafting/`
  - Triggers: `"draft OKRs"`, `"write objectives and key results"`, `"set goals for the quarter"`, `"armar los OKRs"`.
  - Anchor: `Objectives are outcomes, key results are evidence the outcome happened. Every objective is a bet.`
  - Method: (1) objective is a outcome statement, not a project; (2) each key result is a measurable change with a baseline and a target; (3) name the bet and its size; (4) kill/rethink criteria per objective; (5) at most 3 objectives; (6) separate committed from aspirational; (7) reject KRs that are task lists.
  - Templates: `okr-set.md`, `goal-brief.md`.
  - Related skills: `roadmap-from-data` (sequences work toward goals), `feature-proposal` (a single bet).
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add okr-drafting skill`

### Task 12: `product/interview-synthesis`

- [ ] **Step 1:** Create `product/interview-synthesis/`
  - Triggers: `"synthesize user interviews"`, `"interview notes to patterns"`, `"research synthesis"`, `"sintetizar entrevistas"`.
  - Anchor: `PM as anthropologist. Discovery is a practice. Kill the assumption you loved.`
  - Method: (1) separate observed behavior from stated preference; (2) cluster into patterns with frequency; (3) name the job-to-be-done per pattern; (4) list assumptions confirmed and assumptions killed; (5) quote sparingly and only as evidence; (6) end with the next cheapest validation, not a feature list.
  - Templates: `synthesis-report.md`, `pattern-card.md`.
  - Related skills: `feature-proposal`, `prd-authoring`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add interview-synthesis skill`

### Task 13: `product/competitive-teardown`

- [ ] **Step 1:** Create `product/competitive-teardown/`
  - Triggers: `"competitive teardown"`, `"competitor analysis"`, `"teardown of X"`, `"análisis de competencia"`.
  - Anchor: `Discovery is a practice. Study what they shipped, not what they claim.`
  - Method: (1) scope: which surface/flow, not the whole company; (2) walk the actual flow and note decisions; (3) feature matrix vs your product on the dimensions that matter to the user; (4) what they bet on and what they ignored; (5) the gap you can credibly own; (6) what not to copy and why.
  - Templates: `teardown-report.md`, `feature-matrix.md`.
  - Related skills: `feature-proposal`, `roadmap-from-data`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add competitive-teardown skill`

### Task 14: `ops/sprint-planning`

- [ ] **Step 1:** Create `ops/sprint-planning/`
  - Triggers: `"plan the sprint"`, `"sprint planning"`, `"capacity planning"`, `"planificar el sprint"`.
  - Anchor: `Rituals serve results. A commitment is a forecast, not a promise. Reduce uncertainty first.`
  - Method: (1) real capacity after meetings/leave/on-call; (2) the one outcome the sprint exists to produce; (3) sequence by uncertainty: do the riskiest learning first; (4) commitment vs stretch, explicitly separated; (5) named owner per item; (6) what is explicitly not in this sprint; (7) the carry-over rule.
  - Templates: `sprint-plan.md`, `capacity-worksheet.md`.
  - Related skills: `ticket-triage`, `roadmap-from-data`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add sprint-planning skill`

### Task 15: `analysis/decision-record`

- [ ] **Step 1:** Create `analysis/decision-record/`
  - Triggers: `"write a decision record"`, `"ADR for X"`, `"document this decision"`, `"registrar la decisión"`.
  - Anchor: `Every decision is a bet under uncertainty. Record the bet so the next person knows you knew.`
  - Method: (1) context and the forcing function; (2) the decision in one sentence; (3) options considered and why each was rejected; (4) the bet and its size; (5) consequences accepted, including the bad ones; (6) revisit trigger (what would make us reopen this); (7) status (proposed/accepted/superseded).
  - Templates: `decision-record.md`, `decision-log-entry.md`.
  - Related skills: `red-team-review` (stress-test before deciding), `post-mortem`.
- [ ] **Step 2:** lint OK
- [ ] **Step 3:** commit `feat: add decision-record skill`

---

## Wave 4 — LLM judge, generate, docs

### Task 16: LLM-judge runner

**Files:**
- Create: `scripts/eval.mjs`
- Create: `evals/<skill>/prompts.jsonl` for each skill (at least the 9 new ones).

- [ ] **Step 1: Write `scripts/eval.mjs`**

```js
#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = process.env.ANTHROPIC_API_KEY;
const GEN_MODEL = 'claude-sonnet-4-6';
const JUDGE_MODEL = 'claude-opus-4-8';
const API = 'https://api.anthropic.com/v1/messages';

if (!KEY) { console.warn('ANTHROPIC_API_KEY not set; skipping LLM judge.'); process.exit(0); }

async function call(model, system, user) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 2000, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) throw new Error(`${model} ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.content.map(c => c.text || '').join('');
}

function findSkillDir(name) {
  for (const cat of ['product','delivery','analysis','ops','comms']) {
    const d = join(ROOT, cat, name);
    if (existsSync(join(d, 'SKILL.md'))) return d;
  }
  return null;
}

const rows = [];
const evalsDir = join(ROOT, 'evals');
for (const name of readdirSync(evalsDir)) {
  const pf = join(evalsDir, name, 'prompts.jsonl');
  if (!existsSync(pf)) continue;
  const dir = findSkillDir(name);
  if (!dir) { console.warn(`no skill for eval ${name}`); continue; }
  const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  for (const line of readFileSync(pf, 'utf8').split('\n').filter(Boolean)) {
    const { prompt } = JSON.parse(line);
    const artifact = await call(GEN_MODEL, `You are following this skill exactly:\n\n${skill}`, prompt);
    const judgePrompt =
      `SKILL:\n${skill}\n\nUSER REQUEST:\n${prompt}\n\nARTIFACT:\n${artifact}\n\n` +
      `Score the artifact 0..1 against the skill's "Checklist before delivery" and Voice rules. ` +
      `Return only JSON: {"score": <0..1>, "failures": ["..."]}.`;
    const verdict = await call(JUDGE_MODEL, 'You are a strict reviewer. Output only JSON.', judgePrompt);
    let parsed; try { parsed = JSON.parse(verdict.match(/\{[\s\S]*\}/)[0]); } catch { parsed = { score: 0, failures: ['unparseable verdict'] }; }
    rows.push({ name, prompt, score: parsed.score, failures: parsed.failures || [] });
    console.log(`${name}  score=${parsed.score}`);
  }
}

const report = ['# Eval report', '', '| skill | score | failures |', '|---|---|---|',
  ...rows.map(r => `| ${r.name} | ${r.score} | ${(r.failures).join('; ') || '-'} |`)].join('\n');
writeFileSync(join(evalsDir, 'eval-report.md'), report + '\n');
const min = rows.length ? Math.min(...rows.map(r => r.score)) : 1;
console.log(`\nWrote evals/eval-report.md. min score = ${min}`);
process.exit(min < 0.7 ? 1 : 0);
```

- [ ] **Step 2: Create `evals/<skill>/prompts.jsonl`** for each new skill (and optionally the existing ones)

Each line is one JSON object. Example `evals/status-update/prompts.jsonl`:

```json
{"prompt": "Write this week's product status update. We shipped the new onboarding flow; activation is up from 41% to 47%; the billing migration is blocked on a vendor API key; next week we focus on retention."}
{"prompt": "Armá el update de cierre de ciclo: lanzamos el rediseño del dashboard, el NPS subió de 32 a 38, quedó pendiente la integración con Slack por falta de scopes, y el próximo ciclo arrancamos con performance."}
```

Provide at least one EN and one ES prompt per skill.

- [ ] **Step 3: Run the judge locally (requires a key)**

Run: `ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY node scripts/eval.mjs`
Expected: per-skill scores print; `evals/eval-report.md` is written; exit 0 if min score >= 0.7.
If any skill scores < 0.7, read the `failures` column, fix that skill's SKILL.md/templates, re-run.

- [ ] **Step 4: Commit**

```bash
git add scripts/eval.mjs evals
git commit -m "feat: add LLM-judge eval harness with per-skill prompts"
```

### Task 17: Generate the Codex variant and update docs

**Files:**
- Modify: `README.md`, `README.es.md` (new `comms` section + new skills + Maintenance note)
- Generate: `dist/codex/` (gitignored)

- [ ] **Step 1: Add the new skills and `comms` section to `README.md`**

Add a `### comms` block after `### ops` listing the four comms skills, and add `okr-drafting`,
`interview-synthesis`, `competitive-teardown` under `### product`, `sprint-planning` under `### ops`,
`decision-record` under `### analysis`. Mirror the existing bullet format. Update `README.es.md` to match.

- [ ] **Step 2: Add a Maintenance note to `README.md`**

```markdown
## Maintenance

This repo is the source of truth. The Codex variant (`operator-skills-codex`) is generated:

- `node scripts/lint.mjs` validates every skill.
- `node scripts/build-codex.mjs` writes the flat Codex layout to `dist/codex/`.
- `node scripts/eval.mjs` runs the LLM judge (needs `ANTHROPIC_API_KEY`).

Do not hand-edit the Codex repo. Regenerate and push.
```

- [ ] **Step 3: Lint, generate, and sanity-check the Codex output**

```bash
node scripts/lint.mjs
node scripts/build-codex.mjs
ls dist/codex            # 28 skill folders, flat, plus README/PHILOSOPHY/bootstrap.sh
grep -rl "product/" dist/codex/README.md && echo "BAD: category paths leaked" || echo "links flattened ok"
```
Expected: `links flattened ok` and 28 skill folders present.

- [ ] **Step 4: Commit**

```bash
git add README.md README.es.md
git commit -m "docs: list new skills, comms category, and maintenance/generation notes"
```

- [ ] **Step 5: Manual push of the Codex variant (operator runs this)**

The generated `dist/codex/` is copied over a checkout of `operator-skills-codex`, reviewed, and pushed
by the operator. Not automated this round (per spec non-goals).

```bash
# example, run by the operator after review:
# rsync -a --delete --exclude=.git dist/codex/ /path/to/operator-skills-codex/
# cd /path/to/operator-skills-codex && git add -A && git commit -m "sync from operator-skills v2" && git push
```

---

## Final verification

- [ ] `node scripts/lint.mjs` -> `OK: 28 skills passed lint.`
- [ ] `node scripts/build-codex.mjs` -> `dist/codex/` has 28 flat skill folders + flattened docs.
- [ ] `node scripts/eval.mjs` (with key) -> all skills score >= 0.7; `evals/eval-report.md` written.
- [ ] README lists all 28 skills across 5 categories with the Maintenance note.
- [ ] Open a PR from `v2-improvements` to `main`; CI `lint` job is green.

## Spec coverage check

- Workstream A (9 new skills + comms category): Tasks 7-15. Covered.
- Workstream B (Related skills, anchor audit, references): Tasks 3, 5, 6. Covered.
- Workstream C (single-source codex generator + --check): Task 2; generate/push Task 17. Covered.
- Workstream D (linter, LLM judge, CI): Tasks 1, 16, 4. Covered.
- Non-goals (plugin packaging, CI auto-push): not implemented, by design. Covered.
