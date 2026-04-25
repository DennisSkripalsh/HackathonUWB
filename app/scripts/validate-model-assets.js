#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const modelsDir = path.join(repoRoot, 'app', 'ios', 'Hestia', 'Models');

const whisperTinyCandidates = ['ggml-tiny.en.bin', 'tiny.en.bin', 'tiny.en.gguf'];
const whisperBaseCandidates = ['ggml-base.en.bin', 'base.en.bin', 'base.en.gguf'];

// Gemma-first text-risk assets (strict JSON contract runtime).
// We keep candidate names explicit to avoid silent mismatches in demo setup.
const gemmaModelCandidates = [
  'gemma-4-q4.gguf',
  'gemma-2b-q4.gguf',
  'gemma-2b-it-q4.gguf',
];
const gemmaTokenizerCandidates = ['tokenizer.model', 'gemma-tokenizer.model'];

function existsAtModelsDir(name) {
  return fs.existsSync(path.join(modelsDir, name));
}

function findFirstExisting(candidates) {
  return candidates.find((name) => existsAtModelsDir(name)) || null;
}

function candidateList(candidates) {
  return candidates.map((name) => `- ${name}`).join('\n');
}

function fail(messageLines) {
  console.error('[model-assets] FAIL');
  for (const line of messageLines) {
    console.error(line);
  }
  process.exit(1);
}

function main() {
  if (!fs.existsSync(modelsDir)) {
    fail([
      `Models directory missing: ${modelsDir}`,
      'Create the directory and add required assets before running iOS build.',
    ]);
  }

  const tinyFound = findFirstExisting(whisperTinyCandidates);
  const baseFound = findFirstExisting(whisperBaseCandidates);

  const gemmaModelFound = findFirstExisting(gemmaModelCandidates);
  const gemmaTokenizerFound = findFirstExisting(gemmaTokenizerCandidates);

  const errors = [];

  if (!tinyFound && !baseFound) {
    errors.push(
      'Missing Whisper model. Add at least one accepted tiny/base filename to app/ios/Hestia/Models/:',
      candidateList(whisperTinyCandidates),
      candidateList(whisperBaseCandidates)
    );
  }

  if (!gemmaModelFound) {
    errors.push(
      'Missing Gemma model file (.gguf). Add one of:',
      candidateList(gemmaModelCandidates)
    );
  }

  if (!gemmaTokenizerFound) {
    errors.push(
      'Missing Gemma tokenizer file. Add one of:',
      candidateList(gemmaTokenizerCandidates)
    );
  }

  if (errors.length > 0) {
    fail(errors);
  }

  console.log('[model-assets] PASS');
  console.log(`Models directory: ${modelsDir}`);
  console.log(
    `Whisper: ${tinyFound ? `tiny=${tinyFound}` : 'tiny=(not present)'}; ${
      baseFound ? `base=${baseFound}` : 'base=(not present)'
    }`
  );
  console.log(
    `Gemma: model=${gemmaModelFound ?? '(missing)'} tokenizer=${
      gemmaTokenizerFound ?? '(missing)'
    }`
  );
}

main();
