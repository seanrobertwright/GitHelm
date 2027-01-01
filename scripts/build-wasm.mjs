#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wasmDir = join(root, 'engine-wasm');
const outPublic = join(root, 'public', 'githelm_core.wasm');
const outExtension = join(root, 'extension', 'lib', 'githelm_core.wasm');

function findBloodBin() {
  if (process.env.BLOOD_BIN && existsSync(process.env.BLOOD_BIN)) {
    return process.env.BLOOD_BIN;
  }
  if (process.platform === 'win32') {
    const winDefault = join(
      process.env.LOCALAPPDATA || '',
      'Programs',
      'Blood',
      'bin',
      'blood.exe',
    );
    if (existsSync(winDefault)) return winDefault;
  }
  return 'blood';
}

mkdirSync(dirname(outPublic), { recursive: true });
mkdirSync(dirname(outExtension), { recursive: true });

const blood = findBloodBin();
execFileSync(
  blood,
  ['build', 'githelm_wasm', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', outPublic],
  { cwd: wasmDir, stdio: 'inherit' },
);
copyFileSync(outPublic, outExtension);
console.log(`Built and copied githelm_core.wasm -> ${outPublic} & ${outExtension}`);
