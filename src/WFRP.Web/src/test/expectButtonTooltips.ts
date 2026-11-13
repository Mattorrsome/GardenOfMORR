import { expect } from 'vitest';

/** Fails naming every `button` under `root` that no `Tooltip` wraps (2026-11-13 feedback: a tooltip on every button). */
export function expectEveryButtonHasTooltip(root: HTMLElement): void {
  const bare = [...root.querySelectorAll('button')]
    .filter((b) => !b.closest('[data-tooltip]'))
    .map((b) => b.getAttribute('aria-label') || b.textContent?.trim() || b.outerHTML.slice(0, 80));
  expect(bare, 'buttons without a tooltip').toEqual([]);
}
