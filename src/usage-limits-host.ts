// The process side of the usage limits: starts `claude` in SDK mode from a neutral folder, so no project settings,
// hooks or transcripts are involved, and stops it (with its process tree on Windows) once it answered.
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import * as os from 'node:os';
import type { SpawnLines } from './usage-limits';

const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];

function start(command: string, shell: boolean): ChildProcess {
  return spawn(command, ARGS, { cwd: os.tmpdir(), windowsHide: true, shell, stdio: ['pipe', 'pipe', 'ignore'] });
}

function kill(child: ChildProcess, shell: boolean): void {
  if (child.exitCode !== null || child.pid === undefined) return;
  // With a shell on Windows the pid is cmd.exe's; taskkill /T ends claude under it too.
  if (shell && process.platform === 'win32') execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else child.kill();
}

export const spawnClaudeLines: SpawnLines = (input, onLine, timeoutMs) => {
  let child: ChildProcess | undefined;
  let shell = false;
  let stopped = false;
  let finish: (v: { code: number | null; error?: string }) => void = () => {};
  const done = new Promise<{ code: number | null; error?: string }>(r => (finish = r));
  const timer = setTimeout(() => {
    stop();
    finish({ code: null });
  }, timeoutMs);

  function stop(): void {
    stopped = true;
    clearTimeout(timer);
    if (child) kill(child, shell);
  }

  function launch(command: string, withShell: boolean, fallback?: () => void): void {
    shell = withShell;
    const c = start(command, withShell);
    child = c;
    let buffer = '';
    c.stdout?.setEncoding('utf8');
    c.stdout?.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim() && !stopped) onLine(line);
    });
    c.stdin?.on('error', () => {});
    c.on('error', err => {
      if (fallback && (err as NodeJS.ErrnoException).code === 'ENOENT') return fallback();
      clearTimeout(timer);
      finish({ code: null, error: 'Claude Code was not found.' });
    });
    c.on('exit', code => {
      clearTimeout(timer);
      finish({ code: code ?? 0 });
    });
    // stdin stays open: the CLI ends a stream-json session when its input closes, before answering.
    c.stdin?.write(input.map(l => l + '\n').join(''));
  }

  // An npm install on Windows exposes claude.cmd, which spawn cannot start without a shell.
  launch('claude', false, process.platform === 'win32' ? () => launch('claude.cmd', true) : undefined);
  return { done, stop };
};
