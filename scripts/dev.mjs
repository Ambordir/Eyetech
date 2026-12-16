import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const children = [];

function startChild(label, command, args) {
  const child = spawn(command, args, {
    cwd: rootDir,
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: isWin && command.endsWith('.cmd'),
  });

  const prefixStream = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) target.write(`[${label}] ${line}\n`);
      }
    });
    stream.on('end', () => {
      if (buffer.trim()) target.write(`[${label}] ${buffer}\n`);
    });
  };

  prefixStream(child.stdout, process.stdout);
  prefixStream(child.stderr, process.stderr);

  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${label}] berhenti dengan kode ${code}`);
    }
  });

  children.push(child);
  return child;
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('Menjalankan EyeTech Full-Stack (API Server + Vite Frontend)...');
startChild('API', process.execPath, ['server/index.mjs']);
startChild('WEB', npmCmd, ['run', 'dev']);
