#!/usr/bin/env node
/**
 * Hard guarantee: the runtime product contains no LLM SDKs or LLM API calls.
 * Documentation and agent configuration are intentionally not scanned.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();

const WORKSPACE_MANIFESTS = [
  'package.json',
  'packages/contracts/package.json',
  'packages/engine/package.json',
  'backend/package.json',
  'frontend/package.json',
];

const FORBIDDEN_DEPENDENCIES = [
  'openai',
  '@anthropic-ai/sdk',
  '@anthropic-ai',
  '@google/generative-ai',
  '@google/genai',
  '@google-cloud/aiplatform',
  'langchain',
  '@langchain/core',
  'llamaindex',
  'cohere-ai',
  'mistralai',
  '@mistralai/mistralai',
  'deepseek',
  'ollama',
  'ai',
  '@ai-sdk/openai',
  '@ai-sdk/anthropic',
  '@ai-sdk/google',
  '@huggingface/inference',
  'replicate',
  'node-llama-cpp',
  'gpt4all',
];

const FORBIDDEN_SOURCE_PATTERNS = [
  /api\.openai\.com/i,
  /api\.anthropic\.com/i,
  /generativelanguage\.googleapis\.com/i,
  /api\.deepseek\.com/i,
  /openai_api_key/i,
  /anthropic_api_key/i,
  /gemini_api_key/i,
  /deepseek_api_key/i,
  /from\s+['"]openai['"]/i,
  /from\s+['"]@anthropic-ai\//i,
  /from\s+['"]@google\/genai['"]/i,
  /from\s+['"]deepseek['"]/i,
  /from\s+['"]ai['"]/i,
];

const SOURCE_DIRS = [
  'packages/contracts/src',
  'packages/engine/src',
  'backend/src',
  'frontend/src',
];

const problems = [];

for (const manifest of WORKSPACE_MANIFESTS) {
  let json;
  try {
    json = JSON.parse(await readFile(path.join(ROOT, manifest), 'utf8'));
  } catch {
    continue;
  }
  const all = {
    ...(json.dependencies ?? {}),
    ...(json.devDependencies ?? {}),
    ...(json.peerDependencies ?? {}),
  };
  for (const dependency of Object.keys(all)) {
    if (FORBIDDEN_DEPENDENCIES.includes(dependency)) {
      problems.push(`${manifest}: forbidden dependency "${dependency}"`);
    }
  }
}

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(full)));
    } else if (/\.(ts|tsx|mts|cts|js|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

for (const dir of SOURCE_DIRS) {
  let files;
  try {
    files = await collectFiles(path.join(ROOT, dir));
  } catch {
    continue;
  }
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const pattern of FORBIDDEN_SOURCE_PATTERNS) {
      if (pattern.test(source)) {
        problems.push(`${path.relative(ROOT, file)}: matches ${pattern}`);
      }
    }
  }
}

for (const envFile of ['.env.example']) {
  try {
    const source = await readFile(path.join(ROOT, envFile), 'utf8');
    for (const key of [
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'GEMINI_API_KEY',
      'DEEPSEEK_API_KEY',
    ]) {
      if (source.includes(key)) {
        problems.push(`${envFile}: forbidden secret key ${key}`);
      }
    }
  } catch {
    // Optional file.
  }
}

if (problems.length > 0) {
  console.error('LLM-free verification failed:\n');
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

console.log('LLM-free verification: OK (no LLM SDKs, endpoints or API keys)');
