import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const TOKENS_CSS_PATH = join(__dirname, '..', '..', 'src', 'styles', 'tokens.css');

export function readTokensCss(): string {
  return readFileSync(TOKENS_CSS_PATH, 'utf8');
}

function extractBlock(css: string, selectorPattern: RegExp): string {
  const match = css.match(selectorPattern);
  if (!match) {
    throw new Error(`parse-tokens: could not find a block matching ${selectorPattern}`);
  }
  return match[1];
}

function extractHexTokens(blockCss: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const pattern = /--([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(blockCss))) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

/** Every hex-valued token declared on the bare :root block (the light/default palette). */
export function getLightTokens(): Record<string, string> {
  // Matches only the bare `:root {` block — `:root:not(...)` and
  // `:root[data-theme="dark"]` both have extra characters before `{`.
  const block = extractBlock(readTokensCss(), /:root\s*\{([^}]*)\}/);
  return extractHexTokens(block);
}

/** Every hex-valued token declared under the explicit :root[data-theme="dark"] toggle. */
export function getDarkTokens(): Record<string, string> {
  const block = extractBlock(readTokensCss(), /:root\[data-theme=['"]dark['"]\]\s*\{([^}]*)\}/);
  return extractHexTokens(block);
}
