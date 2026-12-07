#!/usr/bin/env node
/**
 * Enforces architectural boundaries between packages.
 * Fails the build when a package imports code it does not own.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();

const PACKAGES = [
  {
    name: 'contracts',
    dir: 'packages/contracts',
    src: 'packages/contracts/src',
    forbidden: [
      '@wta/engine',
      '@wta/backend',
      '@wta/frontend',
      'express',
      'socket.io',
      '@prisma/client',
      'prisma',
      'playwright',
      'axe-core',
      'react',
      'react-dom',
    ],
  },
  {
    name: 'engine',
    dir: 'packages/engine',
    src: 'packages/engine/src',
    forbidden: [
      '@wta/backend',
      '@wta/frontend',
      '@prisma/client',
      'prisma',
      'express',
      'socket.io',
      'react',
      'react-dom',
    ],
  },
  {
    name: 'backend',
    dir: 'backend',
    src: 'backend/src',
    forbidden: ['@wta/frontend', 'react', 'react-dom', '@wta/engine/', 'packages/engine/src'],
  },
  {
    name: 'frontend',
    dir: 'frontend',
    src: 'frontend/src',
    forbidden: [
      '@wta/engine',
      '@wta/backend',
      '@prisma/client',
      'prisma',
      'express',
      '@wta/contracts/src',
    ],
  },
];

const IMPORT_PATTERNS = [
  /^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm,
  /^\s*import\s*['"]([^'"]+)['"]/gm,
  /import\(\s*['"]([^'"]+)['"]\s*\)/g,
];

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)));
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      files.push(full);
    }
  }
  return files;
}

function importsOf(source) {
  const found = new Set();
  for (const pattern of IMPORT_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      found.add(match[1]);
    }
  }
  return [...found];
}

function isForbidden(specifier, forbidden) {
  return forbidden.some((rule) => specifier === rule || specifier.startsWith(`${rule}/`));
}

function escapesPackage(file, specifier, packageDir) {
  if (!specifier.startsWith('.')) return false;
  const resolved = path.resolve(path.dirname(file), specifier);
  const boundary = path.resolve(ROOT, packageDir);
  return !resolved.startsWith(boundary + path.sep) && resolved !== boundary;
}

const violations = [];

for (const pkg of PACKAGES) {
  let files;
  try {
    files = await collectFiles(path.join(ROOT, pkg.src));
  } catch {
    continue;
  }
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const specifier of importsOf(source)) {
      if (isForbidden(specifier, pkg.forbidden) || escapesPackage(file, specifier, pkg.dir)) {
        violations.push({
          file: path.relative(ROOT, file),
          specifier,
          package: pkg.name,
        });
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Architecture boundary violations:\n');
  for (const violation of violations) {
    console.error(`  [${violation.package}] ${violation.file} -> ${violation.specifier}`);
  }
  process.exit(1);
}

console.log('Architecture boundaries: OK');
