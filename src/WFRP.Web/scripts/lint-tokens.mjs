#!/usr/bin/env node
// Enforced gate: fails the build/test run if a hex literal, rgb(), or hsl()
// value shows up anywhere outside src/styles/tokens.css. Tailwind's default
// colour palette is wiped, so an unnamed colour has nowhere else to come
// from (verification.md §5, frontend.md §5).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCANNED_EXTENSIONS = new Set(['.css', '.ts', '.tsx', '.js', '.jsx']);
const ALLOWED_FILE = join('src', 'styles', 'tokens.css');

// Built from character classes, not the literal substrings, so this file
// never trips its own scan.
const HEX_PATTERN = /#(?:[0-9a-fA-F]{3,4}){1,2}\b/;
const FUNCTION_PATTERN = new RegExp('\\b' + ['r', 'g', 'b'].join('') + 'a?\\(|\\b' + ['h', 's', 'l'].join('') + 'a?\\(');

/**
 * Scans every file under rootDir with a scanned extension for a hex/rgb()/hsl()
 * literal, skipping `allowedRelativePath` (tokens.css). Returns a list of
 * violations: { file, line, lineNumber, match }.
 */
export function scanForTokenViolations(rootDir, { allowedRelativePath = ALLOWED_FILE } = {}) {
  const violations = [];

  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      const full = join(dir, entry);
      const stats = statSync(full);
      if (stats.isDirectory()) {
        walk(full);
        continue;
      }
      const ext = full.slice(full.lastIndexOf('.'));
      if (!SCANNED_EXTENSIONS.has(ext)) continue;

      const relPath = relative(rootDir, full);
      if (relPath.split(sep).join('/') === allowedRelativePath.split(sep).join('/')) continue;

      const text = readFileSync(full, 'utf8');
      text.split('\n').forEach((line, index) => {
        const hexMatch = line.match(HEX_PATTERN);
        const fnMatch = line.match(FUNCTION_PATTERN);
        const match = hexMatch?.[0] ?? fnMatch?.[0];
        if (match) {
          violations.push({ file: relPath, lineNumber: index + 1, line: line.trim(), match });
        }
      });
    }
  };

  walk(rootDir);
  return violations;
}

function runCli() {
  const projectRoot = fileURLToPath(new URL('..', import.meta.url));
  const srcRoot = join(projectRoot, 'src');
  const violations = scanForTokenViolations(srcRoot, {
    allowedRelativePath: join('styles', 'tokens.css'),
  });

  if (violations.length > 0) {
    console.error('lint-tokens: found colour literal(s) outside tokens.css:\n');
    for (const v of violations) {
      console.error(`  ${join('src', v.file)}:${v.lineNumber}  ${v.match}  |  ${v.line}`);
    }
    console.error(`\n${violations.length} violation(s). Move these values into src/styles/tokens.css.`);
    process.exit(1);
  }

  console.log('lint-tokens: clean — no colour literal outside tokens.css.');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runCli();
}
