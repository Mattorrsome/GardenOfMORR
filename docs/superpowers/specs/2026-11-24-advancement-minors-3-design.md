# Advancement minors 3 — design (short)

**Intent.** Clear the minors deferred from the advancement-minors-2 final review (2026-11-24):
- one hardening fix;
- tests for behaviour that already works but is unpinned;
- two tidy-ups.

**Approaches.**
- *Chosen:* do all of it. The person asked for every deferred minor.
- *Alternative:* the code change only, skipping the tests. Rejected because that leaves the behaviour unpinned.

## Goals

1. **Corrupt first career entry.** The `career-options/{slug}/groups` handler reads the starting career
   only when `careerHistory[0]` is a `JsonObject`: `h[0] is JsonObject o ? o["careerSlug"]?.GetValue<string>() : null`.
   A primitive first entry can then no longer throw `InvalidOperationException`, which would surface as a 500.
   - Test: a document whose first career entry is a plain string gets 200 from `/career-options/outlaw/groups`.
   - Fallback: if the write boundary rejects that document, the guard is pinned through Goal 2's test instead.
     Record that in the ledger.
2. **No `careerHistory` key.** Test only: a document without the key gets 200 from the same route.

   *Outcome for Goals 1–2:* not built. The write-boundary schema refuses both documents with a 400
   (`careerHistory` is required, and its entries must be objects), so neither the 500 nor a test is
   reachable through the API. Only a database hand edit could produce such a document.
3. **Refused purchase re-enables Save.** Test only, on the PC builder: hold `/advance`, Save is disabled;
   reply 400, Save is enabled.
4. **Blocked storage below lg.** Test only: with `localStorage.setItem` throwing, toggling below `lg` does not throw.
5. **Resize to lg, then toggle, saves.** Test only:
   - Start below `lg`, flip the stubbed `matchMedia` to match, toggle, and expect `gom.preview` to be written.
   - `stubMatchMedia` gains a mutable `matches`.
6. **Builder test stubs.** In `CharacterBuilder.test.tsx` and `NpcMakerBuilder.test.tsx`, the tests that hold an
   advancement write each repeat one fetch stub.
   - Extract that stub into one helper per file.
   - Test names and assertions stay unchanged.
7. **Doc comment.** Reflow the `usePreviewShown` comment's ragged line break.

## Non-goals

- An end-to-end duplicate-lore test. The seed has no such data, and that ruling stands.
- Any other `careerHistory` reads.

## Constraints

- AD-3: no exception may surface as a 500.
- AD-10: the book-filter exemption stays narrow.
- Web output stays AXE-clean.
- Never regenerate seeds.

## Left to the builder

Helper names and the exact stub shape.
