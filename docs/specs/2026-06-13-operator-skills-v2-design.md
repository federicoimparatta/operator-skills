# operator-skills v2 — design

Date: 2026-06-13
Status: approved for planning
Source of truth repo: `federicoimparatta/operator-skills` (Claude)
Generated variant: `federicoimparatta/operator-skills-codex` (Codex)

## Goal

Take operator-skills from a polished v1 snapshot (19 skills, one "wave 4" commit) to a
maintainable, tested, broader v2. Three workstreams: new-skill coverage, depth on the
existing skills, and a quality harness. Plus a generator that makes the Codex variant a
build artifact of this repo instead of a hand-maintained parallel copy.

## Non-goals

- Packaging as a Claude Code plugin / marketplace (`plugin.json`). Deferred to a later round.
- Auto-pushing the generated Codex repo from CI. This round generates to `dist/` for manual push.
- Worked client examples or real artifacts. The repo stays "templates and rules only".
- Changing the voice rules, the 10-concept philosophy, or the bilingual EN/ES contract.

## Constraints (inherited, must not break)

- Every skill is self-contained: its own voice rules, bilingual handling, templates. No shared imports.
- Every template ships in English and Rioplatense Spanish.
- No buzzwords (leverage, empower, synergy, resonate, tapestry, delve, elevate, captivate,
  explore, dynamic, testament), no em dashes, no filler openings.
- Every skill names the philosophy concepts it operationalizes.

---

## Workstream A — New skills (9), adds a `comms/` category

Repo goes 19 -> 28 skills, 4 -> 5 categories. Each new skill follows the existing
`prd-authoring` structure exactly: frontmatter (`name` == folder, `description` with >=2
trigger phrases incl. ES phrases), anchor line, `When to use` (with a "Do not use when"
list pointing to sibling skills), `Philosophy`, `Voice rules`, `Bilingual handling`,
`Method` (numbered steps), bilingual templates under `templates/en` + `templates/es`,
`Anti-patterns`, `Checklist before delivery`, and a `Related skills` section (see Workstream B).

| Category | Skill | One-line | Philosophy anchors | Templates (en/es) |
|---|---|---|---|---|
| comms *(new)* | `status-update` | Weekly/cycle status update, outcomes-first | Output vs outcomes; Rituals serve results | `weekly-update.md`, `cycle-update.md` |
| comms | `exec-brief` | One-page board/exec brief: the bet, the number, the ask | Output vs outcomes; Leading without title | `exec-brief.md`, `board-update.md` |
| comms | `stakeholder-update` | Async 1:N delivery-status update to a client/sponsor | Roadmap as conversation; Cultural signals are delivery | `delivery-update.md`, `escalation-note.md` |
| comms | `incident-comms` | Stakeholder-facing comms during an incident (pairs with `post-mortem`) | No heroes no blame; Cultural signals are delivery | `incident-update.md`, `resolution-note.md` |
| product | `okr-drafting` | Goals/OKRs as outcomes tied to bets, with kill criteria | Output vs outcomes; Portfolio of bets | `okr-set.md`, `goal-brief.md` |
| ops | `sprint-planning` | Capacity, sequencing, commitment vs forecast | Rituals serve results; Reduce uncertainty | `sprint-plan.md`, `capacity-worksheet.md` |
| analysis | `decision-record` | Lightweight ADR for product/ops decisions | Portfolio of bets; PM as anthropologist | `decision-record.md`, `decision-log-entry.md` |
| product | `interview-synthesis` | User-interview notes -> patterns, jobs, killed assumptions | Discovery is a practice; PM as anthropologist | `synthesis-report.md`, `pattern-card.md` |
| product | `competitive-teardown` | Structured competitor/product teardown | Discovery is a practice | `teardown-report.md`, `feature-matrix.md` |

Boundary notes (to keep each skill distinct):

- `status-update` is recurring and internal; `exec-brief` is one-page and upward; `stakeholder-update`
  is outward to a client/sponsor; `incident-comms` is event-driven. Each `When to use` cross-points
  to the others so the model picks correctly.
- `okr-drafting` sets goals; `roadmap-from-data` (existing) sequences work toward them; `feature-proposal`
  (existing) pitches a single bet. `okr-drafting` references both.
- `decision-record` captures a decision already made; `red-team-review` (existing) stress-tests one before.
- `interview-synthesis` feeds `feature-proposal` and `prd-authoring`. `competitive-teardown` feeds
  `feature-proposal` and `roadmap-from-data`.

Build order within this workstream: comms (4) -> product (3) -> ops/analysis (2). Each skill must
pass the linter and the LLM judge before merge.

## Workstream B — Depth pass on the existing 19

Targeted, not bloat.

1. **`## Related skills`** section on every skill (new and existing). Replaces the ad-hoc inline
   prose links ("use `feature-proposal` instead") with a uniform, machine-checkable list of
   `skill-name` links. The linter verifies each link resolves to a real skill folder.
2. **Anchor audit.** Confirm every skill names its philosophy concepts; add the anchor line where missing.
3. **`references/` deepening doc** only where a skill carries real method weight. Initial set:
   - `analysis/red-team-review/references/` — failure-mode library
   - `analysis/data-reconciliation/references/` — root-cause decision tree
   - `product/ux-audit/references/` — heuristic set (already has `rubric` refs in candidate-evaluation; mirror that pattern)
   No worked client examples (violates "templates and rules only").

## Workstream C — Single source -> generate Codex

`operator-skills` is the source of truth. The two repos differ ONLY structurally (verified by diff):
Codex is flat (`prd-authoring/`) vs Claude's nested (`product/prd-authoring/`); Codex ships
`bootstrap.sh`; README/PHILOSOPHY differ only in title + link paths. SKILL.md and templates are byte-identical.

`scripts/build-codex.mjs` (zero-dependency Node, native `fs`):
- flatten `category/skill/` -> `skill/` into `dist/codex/`;
- copy a templated `bootstrap.sh`;
- emit `README.md` / `README.es.md` / `PHILOSOPHY*.md` with the codex title and flat link paths
  (rewrite is a deterministic string transform of the source docs);
- `--check` mode: regenerate into a temp dir and diff against a local checkout of the codex repo
  (path via `--codex-repo=<path>`), exit non-zero on drift. Used in CI.

This round: generate to `dist/codex/`; the user reviews and pushes to `operator-skills-codex` manually.
The codex repo stops being hand-edited.

## Workstream D — Eval / quality harness

### D1. `scripts/lint.mjs` (deterministic, no API, runs on every push)

Per skill, fail the build if any check fails:
- frontmatter parses; `name` present and equals folder name; `description` present and contains >=2 trigger phrases;
- required sections present: `When to use`, `Voice rules`, `Method`, `Anti-patterns`, `Checklist`, `Related skills`;
- banned-word grep (the voice-rule buzzword list + em dash `—`) across SKILL.md AND every template;
- EN/ES template parity: identical filename set under `templates/en` and `templates/es`;
- every `Related skills` link resolves to an existing skill folder.

Output: a per-skill pass/fail table and a non-zero exit on any failure.

### D2. `evals/` (LLM judge, run locally against the operator's CLI session)

- `evals/<skill>/prompts.jsonl` — sample requests per skill (EN and ES), each with the expected artifact type.
- `scripts/eval.mjs` — for each prompt: feed SKILL.md + the prompt to the operator's signed-in CLI
  (`claude -p --append-system-prompt --output-format json` by default; `EVAL_CLI=codex` uses `codex exec`),
  capture the artifact, then run a judge prompt that scores the artifact against that skill's own
  `Checklist` + voice rules (0..1 per criterion). No API key: it reuses the user's existing Claude or
  Codex session, the same way these skills run. `EVAL_GEN_MODEL` / `EVAL_JUDGE_MODEL` override the model
  per step; otherwise the session default is used.
- Output: `evals/eval-report.md` with per-skill scores and the failing criteria.
- Skips gracefully (warn, exit 0) if the chosen CLI is not on PATH, so the linter path is unaffected.

### D3. `.github/workflows/ci.yml`

- on PR / push: run `lint.mjs` + `build-codex.mjs` (verify the generator runs and produces `dist/codex`).
- The LLM judge is NOT a CI job: it needs the operator's interactive CLI session, which does not exist on
  a CI runner. It is run by hand locally (`node scripts/eval.mjs`).

## Tooling decision

Zero-dependency Node `.mjs` scripts (native `fs`, `fetch`). Keeps the repo dependency-free, makes the
judge HTTP call clean, cross-platform. Rejected: Python (adds a runtime/dep contract for contributors),
Bash for the linter (brittle frontmatter/section parsing).

## Resulting repo layout (additions only)

```
operator-skills/
  comms/                         # new category
    status-update/SKILL.md + templates/{en,es}/
    exec-brief/...
    stakeholder-update/...
    incident-comms/...
  product/okr-drafting/ ...
  product/interview-synthesis/ ...
  product/competitive-teardown/ ...
  ops/sprint-planning/ ...
  analysis/decision-record/ ...
  scripts/
    build-codex.mjs
    lint.mjs
    eval.mjs
    bootstrap.sh.tmpl
  evals/
    <skill>/prompts.jsonl
    eval-report.md               # generated
  dist/codex/                    # generated, gitignored
  .github/workflows/ci.yml
  docs/specs/2026-06-13-operator-skills-v2-design.md
```

README.md updated: new `comms` section, new skills listed under their categories, a short
"Maintenance" note explaining the Codex variant is generated and how to run lint/build/eval.

## Sequencing (independent waves, each shippable)

1. **Harness + generator** — `lint.mjs`, `build-codex.mjs`, CI, `bootstrap.sh.tmpl`. Lint the existing 19;
   fix any violations surfaced. Everything after is guarded.
2. **Depth pass** — `Related skills` on all 19, anchor audit, the three `references/` docs.
3. **New skills** — comms (4) -> product (3) -> ops/analysis (2). Each passes lint + judge before merge.
4. **Generate + manual push** of the Codex variant; update READMEs.

## Open questions

None blocking. Plugin packaging and CI auto-push are explicitly deferred.
