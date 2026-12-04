// The extension side of the Claude CLI status: the cache in globalState, the background check and its notification,
// and the Update action that sends the update command to a terminal.
import { execFile } from 'node:child_process';
import * as os from 'node:os';
import * as vscode from 'vscode';
import {
  CHECK_INTERVAL_MS, StatusCache, checkClaude, httpsGetText, isClaudeTerminal, readFileOrUndefined, shouldNotify, updateCommand,
  type ClaudeStatus, type RunResult
} from './claude-status';
import { openTerminal } from './terminals';

const STATUS_KEY = 'claudeHarness.claudeStatus';
const NOTIFIED_KEY = 'claudeHarness.claudeNotified';

function run(command: string, args: string[], options: { shell?: boolean } = {}): Promise<RunResult> {
  return new Promise(resolve =>
    execFile(command, args, { windowsHide: true, timeout: 15000, shell: options.shell }, (err, stdout, stderr) =>
      resolve({ code: err ? -1 : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? err?.message ?? '') })
    )
  );
}

export interface ClaudeStatusDeps {
  /** Asks on a card in the open panel; undefined when no panel is open, so a modal dialog asks instead. */
  ask(title: string, sub: string, facts: string[], action: string): Promise<'ok' | 'alt' | 'cancel'> | undefined;
  /** Opens the Claude CLI page. */
  showPage(): void;
}

export class ClaudeStatusService implements vscode.Disposable {
  private readonly cache: StatusCache;
  private readonly changed = new vscode.EventEmitter<ClaudeStatus | undefined>();
  readonly onDidChange = this.changed.event;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext, private readonly deps: ClaudeStatusDeps) {
    this.cache = new StatusCache(
      { get: () => context.globalState.get<ClaudeStatus>(STATUS_KEY), set: s => context.globalState.update(STATUS_KEY, s) },
      () => {
        // CLAUDE_HARNESS_CLAUDE_STATUS names a JSON file that stands in for the check, for the UI tests and screenshots.
        const fake = process.env.CLAUDE_HARNESS_CLAUDE_STATUS;
        if (fake) return Promise.resolve({ ...(JSON.parse(readFileOrUndefined(fake) ?? '{}') as ClaudeStatus), checkedAt: Date.now() });
        return checkClaude({ run, fetchText: url => httpsGetText(url), readFile: readFileOrUndefined, platform: process.platform, home: os.homedir(), now: Date.now });
      }
    );
  }

  cached(): ClaudeStatus | undefined {
    return this.cache.cached();
  }

  async check(force = false): Promise<ClaudeStatus> {
    const before = this.cache.cached();
    const status = await this.cache.get(force);
    if (status.checkedAt !== before?.checkedAt) this.changed.fire(status);
    return status;
  }

  /** Checks on activation and every 6 hours, and notifies a version not notified before. */
  start(): void {
    const tick = () => void this.check().then(s => this.notify(s), () => undefined);
    tick();
    this.timer = setInterval(tick, CHECK_INTERVAL_MS);
  }

  private async notify(status: ClaudeStatus): Promise<void> {
    const enabled = vscode.workspace.getConfiguration('claudeHarness').get<boolean>('claudeUpdates.notify', true);
    if (!shouldNotify(status, this.context.globalState.get<string>(NOTIFIED_KEY), enabled)) return;
    // Shown once per version, whatever the answer: Ignore this version only makes that choice explicit.
    await this.context.globalState.update(NOTIFIED_KEY, status.latest);
    const pick = await vscode.window.showInformationMessage(
      `Claude Code ${status.latest} is available (installed ${status.installed}).`,
      'View changes',
      'Update',
      'Ignore this version'
    );
    if (pick === 'View changes') this.deps.showPage();
    else if (pick === 'Update') await this.update();
  }

  /** Sends the update command to a new terminal, after a confirm when Claude terminals are open. */
  async update(): Promise<void> {
    const status = this.cache.cached() ?? (await this.check());
    if (!status.installed) {
      void vscode.window.showWarningMessage('Claude Code was not found on the PATH.');
      return;
    }
    const command = updateCommand(status.install);
    const open = vscode.window.terminals.filter(t => isClaudeTerminal(t.name)).map(t => t.name);
    if (open.length) {
      const title = 'Update Claude Code with sessions open?';
      const sub = `${open.length} Claude terminal${open.length === 1 ? ' is' : 's are'} open`;
      const facts = [...open.map(n => `Open: ${n}`), 'A running Claude can block the update on Windows; close them first, or update anyway.', `Runs: ${command}`];
      const asked = this.deps.ask(title, sub, facts, 'Update');
      let confirmed: boolean;
      if (asked === undefined) confirmed = (await vscode.window.showWarningMessage(title, { modal: true, detail: facts.join('\n') }, 'Update')) === 'Update';
      else confirmed = (await asked) === 'ok';
      if (!confirmed) return;
    }
    const terminal = openTerminal({ name: 'Claude update', cwd: os.homedir() });
    terminal.sendText(command);
    const closed = vscode.window.onDidCloseTerminal(async t => {
      if (t !== terminal) return;
      closed.dispose();
      await this.cache.clear();
      this.changed.fire(undefined);
      void this.check(true).catch(() => undefined);
    });
    this.disposables.push(closed);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.changed.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
