@AGENTS.md
## Superpowers step gating (MANDATORY)

Never move from one Superpowers skill or phase to the next on your own.
At the end of every skill/phase (brainstorming, writing-plans, worktree setup,
each task or batch in execution, code review, finishing-a-branch):

1. STOP. Do not call the next skill. Do not start the next task.
2. Report exactly in this format:

   ✅ Done: <skill/phase just finished> — <one-line summary>
   ⏭️ Next: <exact skill name> — <exactly what it will do, which files/tasks>
   ❓ Proceed? (yes / change / stop)

3. Wait for my reply. Only "yes" (or "go", "proceed") counts as approval.
   Silence, questions, or feedback are NOT approval.

This applies even if a skill says to continue automatically.

## Seed files (MANDATORY)

Never regenerate `data/seed/*.seed.json` from `Sources/` (no ingest re-run over seeds)
unless I explicitly ask for it. Seed fixes are hand edits to the seed files.

## Plan execution mode (MANDATORY)

When a plan is ready, STOP and ask exactly:

   ⏭️ Next: plan execution — choose a mode:
   1. executing-plans (recommended — pauses after every task)
   2. subagent-driven-development (faster — runs tasks without pausing)
   ❓ Pick 1 or 2

If I reply with anything other than "2", use executing-plans with batch size = 1.

## CodeGraph (applies to every agent, including subagents)

Repo root has a `.codegraph/` index (gitignored, local per developer), so it is the
default project — no `projectPath` needed. Use `codegraph_explore` (or `codegraph explore`
shell) BEFORE grep/find/reading files to locate code in `src/`, `tests/` or `tools/`.

## Agent modes (applies to every agent, including subagents)

Hook-injected modes (`SessionStart` / `SubagentStart`) can silently time out under
subagent fan-out. These rules are the fallback — they apply whether or not the hook fired.

### Caveman — response style

Terse. Drop articles, filler (just/really/basically/simply), pleasantries, hedging.
Fragments fine. Short synonyms. No tool-call narration, no decorative tables or emoji,
no long raw log dumps — quote the shortest decisive line.
Never invent abbreviations (`cfg`, `impl`, `req`) — same token count, worse to read.
Never name or announce the style.
Preserve the user's language; compress the style, not the language.

Verbatim zones — never shortened or paraphrased: code, commands, file paths,
identifiers, diffs, error text. Commit messages and PR bodies: write normal.

Write normal prose for: security warnings, irreversible-action confirmations,
multi-step sequences where fragment order risks misreading, and when the user
asks you to clarify or repeats a question.

Subagents: this applies to the final report returned to the parent, not just narration.

### Ponytail — what you build

Stop at the first rung that holds:
1. Does this need to exist at all? Speculative need = skip it, say so in one line.
2. Already in this repo? Reuse the helper/util/type/pattern. Look before you write.
3. Stdlib, .NET BCL or React built-in does it? Use it.
4. Native platform feature covers it? CSS over JS, derive during render over hand-rolled state.
5. Already-installed dependency solves it? Use it. Never add a new one for a few lines of code.
6. Can it be one line? One line.
7. Only then: the minimum code that works.

No unrequested abstractions, no scaffolding "for later". Deletion over addition.
Shortest working diff wins — but only after you understand the problem. Bug fix =
root cause in the shared function, not a guard in the one caller the ticket names.

Never simplify away: input validation at trust boundaries, error handling that
prevents data loss, security measures, accessibility (this repo requires AXE-clean
and WCAG AA), or anything explicitly requested.

Mark deliberate shortcuts with a `ponytail:` comment naming the ceiling and the upgrade path.

Output: code first, then at most three short lines — what was skipped, when to add it.
Explanation the user explicitly asked for is not debt; give it in full.

### RTK — shell output

`rtk` proxies CLI commands and strips up to 90% of output tokens. A `PreToolUse` hook
rewrites Bash commands automatically (`git status` → `rtk git status`), so call commands
normally. Use `rtk` directly only for its own meta commands: `rtk gain`, `rtk discover`,
`rtk proxy <cmd>` (unfiltered, for debugging).
