import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const TOKENS_CSS_PATH = join(__dirname, '..', '..', 'src', 'styles', 'tokens.css');

export function readTokensCss(): string {
  return readFileSync(TOKENS_CSS_PATH, 'utf8');
}

/** Every hex-valued token declared on the bare :root block (the one palette). */
export function getTokens(): Record<string, string> {
  const match = readTokensCss().match(/:root\s*\{([^}]*)\}/);
  if (!match) throw new Error('parse-tokens: no bare :root block in tokens.css');
  const tokens: Record<string, string> = {};
  for (const [, name, hex] of match[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    tokens[name] = hex;
  }
  return tokens;
}
