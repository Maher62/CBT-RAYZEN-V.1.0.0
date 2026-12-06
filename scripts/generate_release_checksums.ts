/**
 * CBT RAYZEN v1.0.0 — Release Checksum Manifest Generator
 * Brand: ZENPRO for Education | Copyright © 2026 Maher Zen. All Rights Reserved.
 *
 * Generates a deterministic SHA256SUMS.txt manifest for core product, license,
 * source, and documentation files so schools and administrators can verify
 * official release integrity.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PRODUCT_IDENTITY } from '../shared/productIdentity';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const OUTPUT_FILE = path.join(ROOT_DIR, 'SHA256SUMS.txt');

const ROOT_FILES = [
  '.env.example',
  '.gitignore',
  'LICENSE',
  'COPYRIGHT',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'README.md',
  'CHANGELOG.md',
  'package.json',
  'package-lock.json',
  'index.html',
  'public/favicon.svg',
  'public/manifest.json',
  'server.ts',
  'shared/productIdentity.ts'
];

const INCLUDE_DIRS = ['server', 'src', 'docs'];
const ALLOWED_EXTENSIONS = new Set(['.ts', '.tsx', '.css', '.md', '.json', '.svg']);

function collectFiles(dirRel: string, acc: string[]): void {
  const absDir = path.join(ROOT_DIR, dirRel);
  if (!fs.existsSync(absDir)) return;
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = path.posix.join(dirRel.replace(/\\/g, '/'), entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'tests') {
        continue;
      }
      collectFiles(rel, acc);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (ALLOWED_EXTENSIONS.has(ext) && !entry.name.endsWith('.test.ts')) {
        acc.push(rel);
      }
    }
  }
}

function hashFile(relPath: string): string {
  const absPath = path.join(ROOT_DIR, relPath);
  const content = fs.readFileSync(absPath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

function main() {
  const files = new Set<string>();
  for (const rf of ROOT_FILES) {
    if (fs.existsSync(path.join(ROOT_DIR, rf))) {
      files.add(rf);
    }
  }
  for (const dir of INCLUDE_DIRS) {
    const collected: string[] = [];
    collectFiles(dir, collected);
    for (const f of collected) files.add(f);
  }

  const sortedFiles = Array.from(files).sort((a, b) => a.localeCompare(b));
  const header = [
    `# ${PRODUCT_IDENTITY.productReleaseLabel} — Official Release SHA-256 Checksums`,
    `# Brand: ${PRODUCT_IDENTITY.brandName} | Engine: v${PRODUCT_IDENTITY.internalVersion}`,
    `# ${PRODUCT_IDENTITY.copyrightNotice}`,
    `# Files indexed: ${sortedFiles.length}`,
    ''
  ];

  const lines = sortedFiles.map((rel) => `${hashFile(rel)}  ${rel}`);
  fs.writeFileSync(OUTPUT_FILE, [...header, ...lines, ''].join('\n'), 'utf-8');
  console.log(`[Release Integrity] Generated SHA256SUMS.txt (${sortedFiles.length} files).`);
}

main();
