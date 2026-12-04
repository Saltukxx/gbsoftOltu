#!/usr/bin/env node
/**
 * Rewrites the "@/..." path alias (tsconfig "paths": { "@/*": ["./*"] }) to
 * relative paths in the compiled output, because tsc does not rewrite them
 * and plain `node dist/server.js` cannot resolve "@/...".
 *
 * Usage: node build-aliases.js [outDir]   (default: ./dist)
 * Dependency-free replacement for tsc-alias.
 */
const fs = require('fs');
const path = require('path');

const outDir = path.resolve(__dirname, process.argv[2] || 'dist');

if (!fs.existsSync(outDir)) {
  console.error(`[build-aliases] output directory not found: ${outDir}`);
  process.exit(1);
}

// require("@/x"), import("@/x"), from "@/x" (also in .d.ts files)
const ALIAS_PATTERN = /(\brequire\(\s*|\bimport\(\s*|\bfrom\s+)(['"])@\/([^'"]+)\2/g;

function toRelative(fromFile, target) {
  let rel = path.relative(path.dirname(fromFile), path.join(outDir, target));
  rel = rel.split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel;
}

let filesChanged = 0;
let replacements = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(js|d\.ts)$/.test(entry.name)) {
      const source = fs.readFileSync(full, 'utf8');
      let count = 0;
      const updated = source.replace(ALIAS_PATTERN, (_m, prefix, quote, target) => {
        count++;
        return `${prefix}${quote}${toRelative(full, target)}${quote}`;
      });
      if (count > 0) {
        fs.writeFileSync(full, updated);
        filesChanged++;
        replacements += count;
      }
    }
  }
}

walk(outDir);
console.log(`[build-aliases] rewrote ${replacements} alias imports in ${filesChanged} files`);
