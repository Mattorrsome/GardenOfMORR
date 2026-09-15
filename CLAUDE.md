@AGENTS.md

## CodeGraph (applies to every agent, including BMad agents and subagents)

Repo root has no `.codegraph/`, so codegraph has no default project here — every call
MUST pass `projectPath` explicitly.

`Core Bench Automation Client`, `Core Bench Automation API`, and `Core Bench Automation Spec`
are all indexed. For code exploration in any of them, use `codegraph_explore`
(or `codegraph explore` shell) with the matching `projectPath`, e.g.
`projectPath: "C:\Projects\Core Team\Core-Bench-Automation\Core Bench Automation Client"`
BEFORE grep/find/reading files to locate code.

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
3. Stdlib or Angular built-in does it? Use it.
4. Native platform feature covers it? CSS over JS, `input()`/`computed()` over hand-rolled state.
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
