import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyetech-test-'));

try {
  const tsBundlePath = path.join(tmpDir, 'engine.test.mjs');
  await build({
    entryPoints: [path.join(rootDir, 'tests', 'engine.test.ts')],
    outfile: tsBundlePath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: 'inline',
  });

  const apiTestPath = path.join(rootDir, 'tests', 'api.test.mjs');
  const res = spawnSync(
    process.execPath,
    ['--test', tsBundlePath, apiTestPath],
    {
      cwd: rootDir,
      stdio: 'inherit',
    }
  );
  process.exitCode = res.status ?? 1;
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
