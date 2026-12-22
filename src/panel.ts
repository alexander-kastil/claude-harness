import * as crypto from 'crypto';
import * as os from 'os';
import { openTerminal, claudeCommand } from './terminals';
import { coworkShown, listLimits } from './settings';
import * as vscode from 'vscode';
import { OPEN_EXTENSION_SETTINGS } from './extension-settings';
import { parseMarkdown } from './harness';
import { Asset, COWORK_ID, COWORK_URL_CAPABILITIES, COWORK_URL_CONNECTORS, COWORK_URL_PLUGINS, COWORK_URL_SKILLS, Field, KindInfo, ScopeView, coworkBlock, fromFields, globalScope, isPluginCopy, kindInfo, mcpToken, readMarkdown, readText, toFields, writeMarkdown, writeText } from './harness';
import { McpInfo, StdioConfig, expand, probeHttp, probeStdio, readResource } from './probe';
import { analyzeSkill } from './slim';
import * as fs from 'fs';
import * as path from 'path';
import { envWriteProblem, loadEnvCatalog, readEnvVars, revealEnvVar, writeEnvVar } from './env-vars';
import { buildForm, docsUrl, findRow, loadSchema, validateSettingValue, writeSetting } from './settings-form';
import { bearerFor, discover, isVarSet, oauthState, setUserVar, signIn as oauthSignIn, signOut as oauthSignOut, varRefs } from './mcp-auth';
import { sessionToolsOf } from './mcp-session-tools';
import { scanElicitation } from './mcp-elicitation';
import type { CheckSummary } from './constitution';
import type { ScaffoldForm } from './standard';
import type { SessionSummary } from './sessions';
import type { WorktreesReply, WorktreesRequest } from './worktrees';
import type { SlimReport } from './shared/slim';
import type { HuntInfo, HuntProposal } from './shared/hunt';
import type { BrowserCard, BrowserHuntInfo } from './shared/browser-hunt';
import type { Answer, Confirm, ConsolidateRoute,Detail, ModActivity, Page, EnvVarsData, PanelAsk, Pending, Progress, RepoTrace, SettingsForm, ShareChoice, ShareOption, Standard, StyleDraft, ToHost, ToWebview, UsageMoreReply, UsageReply, UsageTotal } from './shared/messages';
import { pickTools, splitTools } from './tools';
import { SCHEDULED_TEMPLATES_URL, SCHEDULED_URL, projectUrl, runUrl, taskUrl } from './cowork-scheduled';
import type { ScheduledList, ScheduledRuns } from './cowork-scheduled';
// routines
import type { RoutinesList, WriteResult } from './routines';
import type { PermissionsData, PermissionsWrite, PromptedResult } from './permissions';
import type { SecurityReport } from './security';
import type { SyncToolsHost } from './sync-tools-host';
import { CHANGELOG_PAGE_URL, type ClaudeStatus } from './claude-status';
import { CONSOLE_LIMITS_URL, UNAVAILABLE, type UsageLimits } from './usage-limits';
import type { CatalogResult } from './skills-catalog';
import { chatById, insideData, loadChat, loadChats } from './cowork-chats';
import type { DownloadFile, HandoverCard, HandoverRepo, HandoverSeed, HandoverSource } from './cowork-handover';
import type { CloudSessions } from './cowork-chats';

export type { Detail, Page } from './shared/messages';

/** Requests a page makes for its own data; none of them is an action the owner is waiting on. */
const BACKGROUND = new Set<ToHost['type']>(['sessions', 'weekly', 'usage', 'usageMore', 'usageTotals', 'repoTrace', 'modActivity', 'slim', 'drawing', 'ruleInfo', 'effective', 'repos', 'worktreesRead', 'scheduled', 'scheduledRuns', 'coworkChats', 'coworkSessions', 'coworkChat', 'handoverInbox', 'handoverSeed', 'routinesRead', 'usageHistory']);

/** What a `panel` card answered: the button, and the text and the picked ids when the card had an input or choices. */
export interface PanelAnswer {
  choice: 'ok' | 'alt' | 'cancel';
  text?: string;
  picked?: string[];
  values?: Record<string, string>;
}

/** The Browser Automation Hunter page's side of the host. */
export interface HandoverHost {
  inbox(): { downloads: DownloadFile[]; repos: HandoverRepo[]; cwd: string };
  /** What a source puts on the card; a source the host cannot read answers with `error`. */
  seed(m: { source: HandoverSource; id?: string; title?: string; link?: string }): Promise<{ type: 'handoverSeed'; seed?: HandoverSeed; error?: string }>;
  /** A file picker for a missing file; none when cancelled. */
  locate(): Promise<string | undefined>;
  /** Claude's draft of the card's task, rules and what exists; asks first like the Plugin Hunter. */
  draft(card: HandoverCard | undefined, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void): Promise<void>;
  /** Continue in terminal: with the card it asks, listing every file and the first prompt; confirmed, it copies and opens Claude Code. */
  run(card: HandoverCard | undefined, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void): Promise<void>;
}

export interface BrowserHuntHost {
  info(): BrowserHuntInfo;
  save(cards: BrowserCard[]): void;
  /** Starts the conversation over; the cards stay. */
  clear(): void;
  run(prompt: string, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void, card?: string): Promise<void>;
  /** Writes the card's procedure into the skill: its table row and its leaf; asks first, backs up what it changes. */
  create(id: string, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void): Promise<void>;
}

/** The Plugin Hunter page's side of the host. Results come back through `post`; a question goes through `ask`. */
export interface HuntHost {
  info(): HuntInfo;
  save(proposals: HuntProposal[], market?: string): void;
  /** Starts the conversation over; the cards stay. */
  clear(): void;
  run(prompt: string, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void, card?: string): Promise<void>;
  create(id: string, market: string, answer: Answer, ask: (c: Confirm) => void, post: (m: ToWebview) => void): Promise<void>;
  merge(kind: 'skill' | 'agent', file: string, ask: (c: Confirm) => void): Promise<void>;
}

const colorBelowTools = (fields: Field[]): Field[] => {
  const color = fields.find(f => f.key === 'color');
  const tools = fields.find(f => f.key === 'tools');
  if (!color || !tools || fields.indexOf(color) > fields.indexOf(tools)) return fields;
  const rest = fields.filter(f => f !== color);
  rest.splice(rest.indexOf(tools) + 1, 0, color);
  return rest;
};

/** The commands that only look at a Cowork item or open its page; every other command is refused for the Cowork scope. */
/** The Cowork region's Memory entry is not on disk: the claude.ai settings page it opens. */
export const COWORK_URL_MEMORY = 'https://claude.ai/new#settings/memory';

export const COWORK_READ_COMMANDS = ['openFile', 'reveal', 'refresh', 'openCowork', 'openConnectors', 'pullToCode'];

export interface PanelHost {
  views(): ScopeView[];
  /** The Cowork scope (synced skills and plugins, claude.ai connectors): read-only, not one of `views`. */
  cowork?(): ScopeView | undefined;
  find(id: string): Asset | undefined;
  refresh(): void;
  /** Reads the harness again a few milliseconds at a time, for a change nobody is waiting on. */
  refreshSoon?(): Promise<void>;
  checks?(): Record<string, CheckSummary>;
  standard?(): Standard | undefined;
  ensureChecks?(scopeIds: string[]): void;
  repoOverview?(): unknown;
  effective?(scopeId: string): unknown;
  ruleInfo?(id: string): unknown;
  marketplaces?(): unknown;
  initForm?(dir: string): Promise<unknown>;
  initRun?(dir: string, form: ScaffoldForm, apply: boolean): Promise<unknown>;
  sessions?(scopeId: string): Promise<SessionSummary[]>;
  session?(scopeId: string, id: string): Promise<unknown>;
  // teams
  /** The task list and the messages of the session's agent team. */
  teams?(scopeId: string, id: string): Promise<unknown>;
  /** The last 7 days of every account by model, over all repos. */
  weekly?(): Promise<unknown>;
  // usage-history
  /** Cost per day and project of every account over the last 12 months, at API list prices. */
  usageHistory?(): Promise<unknown>;
  /** The current usage limits, read through the `claude` CLI and cached for 2 minutes; `force` reads again. */
  usageLimits?(force?: boolean): Promise<UsageLimits>;
  /** `quota.warnPercent` and `quota.criticalPercent`, for the Current limits bars. */
  usageThresholds?(): { warn: number; crit: number };
  /** The Cowork sessions claude.ai lists, read with one GET. */
  coworkSessions?(): Promise<CloudSessions>;
  /** The Handover tool: inbox, sources, Claude's draft and Continue in terminal. */
  handover?: HandoverHost;
  /** The Cowork scheduled tasks, read from claude.ai with one GET. */
  scheduled?(): Promise<ScheduledList>;
  /** Every run of one scheduled task, read from claude.ai. */
  scheduledRuns?(id: string): Promise<ScheduledRuns>;
  // worktrees
  /** The git worktrees of a repo; Remove and Prune ask on a card in the panel first. */
  worktrees?(req: WorktreesRequest): Promise<WorktreesReply>;
  // routines
  /** The Claude Code routines (one GET) and the durable scheduled tasks of every repo. */
  routines?(): Promise<RoutinesList>;
  /** Changes a cloud routine or a durable task, already confirmed in the panel. */
  routinesWrite?(m: Extract<ToHost, { type: 'routinesCloudUpdate' | 'routinesLocalUpdate' }>): Promise<WriteResult>;
  // statusline
  /** The Status line builder: reads, saves or removes the status line of a scope; the answer carries a note for a write. */
  statusline?(m: Extract<ToHost, { type: 'statuslineRead' | 'statuslineSave' | 'statuslineRemove' }>): Promise<{ state: import('./shared/messages').StatuslineState; note?: string }>;
  // permissions
  /** The Permissions page: rules per scope, the prompted tools, and one confirmed change at a time. */
  permissions?: {
    read(dir?: string): PermissionsData;
    prompted(days: number): Promise<PromptedResult>;
    /** Asks in the panel, then writes; the data to show afterwards, with a note when the write was refused. */
    write(m: PermissionsWrite): Promise<PermissionsData>;
  };
  // security
  /** The security check's findings, read from the Claude configuration on this PC. */
  securityScan?(): SecurityReport;
  /** Resolve for one finding: asks through `ask` until confirmed, then edits the file and returns the new report. */
  securityResolve?(id: string, answer: Answer, ask: (c: Confirm) => void): SecurityReport | undefined;
  // syncTools
  syncTools?: SyncToolsHost;
  // claude status
  /** The Claude CLI page: the last check, a check (`force` skips the cache), and Update. */
  claudeStatus?: {
    cached(): ClaudeStatus | undefined;
    check(force?: boolean): Promise<ClaudeStatus>;
    update(): Promise<void>;
  };
  // skills-catalog
  /** Searches the public skills on skills.sh; called only when a search runs. */
  skillsCatalogSearch?(query: string): Promise<CatalogResult>;
  /** Asks first, then drafts an output style from the session's style scan; `started` fires once the user agreed. */
  /** Without a confirmed answer and a remembered one, asks in the panel through `ask` and returns idle. */
  draftStyle?(scopeId: string, id: string, model: string, started: () => void, answer: Answer, ask: (c: Confirm) => void): Promise<StyleDraft>;
  exportSession?(scopeId: string, id: string): Promise<void>;
  /** The files Claude changed after the checkpoint at a prompt, and what restoring each does. */
  checkpointFiles?(scopeId: string, id: string, checkpoint: string): Promise<{ path: string; action: 'overwrite' | 'remove' | 'recreate' }[]>;
  /** Opens one of those files in the diff editor: the checkpoint's copy against the file now. */
  checkpointDiff?(scopeId: string, id: string, checkpoint: string, file: string): Promise<void>;
  /** Asks in the panel, then puts the files back as the checkpoint had them; none when the owner cancelled. */
  checkpointRestore?(scopeId: string, id: string, checkpoint: string): Promise<{ count: number; failed: string[] } | undefined>;
  /** Opens a terminal in the session's repo with a new Claude that is a copy of the session; asks first like draftStyle. */
  analyzeSession?(scopeId: string, id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal that resumes the session itself (no copy); asks first like analyzeSession. */
  continueSession?(scopeId: string, id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  // remote
  /** Opens a terminal that resumes the session with Remote Control on; asks first like continueSession. */
  remoteSession?(scopeId: string, id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal in the asset's repo with Claude asked to review the file; asks first like analyzeSession. */
  reviewAsset?(id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal in the skill's repo with Claude asked to slim it, given what its size report found; asks first like reviewAsset. */
  slimAsset?(id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal in the skill's repo with Claude asked to resolve one finding of the Size card; asks first like slimAsset. */
  resolveFinding?(id: string, finding: 'description' | 'house' | 'body', answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Repair of a skill's reference files: asks its questions as cards in the panel, then opens one Claude in a terminal. */
  repairReferences?(id: string): Promise<void>;
  /** The stored drawing of an element when it was made from its source as it is now (a skill's SKILL.md, a plugin's folder). */
  drawing?(id: string): string | undefined;
  /**
   * Has the user's claude draw what the element is and stores it; asks first. Every element is drawn in both perspectives, whichever the
   * id names: `started` fires for each drawing as the run begins, `done` for each as it is ready or fails.
   */
  drawAsset?(id: string, answer: Answer, ask: (c: Confirm) => void, started: (id: string) => void, done: (id: string, result: { svg: string } | { error: string }) => void): Promise<void>;
  /** The size and spread of a skill, measured from its files. */
  slim?(id: string): SlimReport | undefined;
  /** The issue words of every skill with a folder that has any, by skill id. */
  slimList?(): Record<string, string[]>;
  /** Consolidates a repo skill into global or its plugin: always asks in the panel, then retires, moves, opens the diff editor or starts Claude on the merge. */
  consolidateAsset?(id: string, answer: Answer & { target?: string; route?: ConsolidateRoute }, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal with Claude started on the agent, skill or command. */
  tryAsset?(id: string, answer: Answer, ask: (c: Confirm) => void): Promise<void>;
  /** Opens a terminal at the repo with Claude asked to fix one finding of the standard check. */
  fixFinding?(scopeId: string, finding: { text: string; file?: string; line?: number }): Promise<void>;
  /** Picks a transcript and copies it into the repo; returns the session id, or nothing when cancelled or failed. */
  importSession?(scopeId: string): Promise<string | undefined>;
  /** The sessions that used an agent or skill, from the transcript index; `build` builds the index when there is none yet. */
  usage?(id: string, build: boolean, progress: (p: Progress) => void): Promise<UsageReply | undefined>;
  /** What the repo's newest session loaded and which hooks failed in its recent sessions. */
  repoTrace?(scopeId: string): Promise<RepoTrace>;
  /** The events a plugin with an events manifest produced across the newest sessions. */
  modActivity?(id: string): Promise<ModActivity>;
  /** The 7-day strip and the per-element or per-tool counts of an element, from the same index. */
  usageMore?(id: string, build: boolean, progress: (p: Progress) => void): Promise<UsageMoreReply | undefined>;
  /** The uses of every agent, skill or command; reads an index that exists, never builds one. */
  usageTotals?(kind: string, build?: boolean): Promise<Record<string, UsageTotal> | undefined>;
  /** The Plugin Hunter. */
  hunt?: HuntHost;
  /** The Browser Automation Hunter. */
  browserHunt?: BrowserHuntHost;
}

export class HarnessPanel {
  private static current: HarnessPanel | undefined;
  /** Drawing runs by drawing id: running, or how the last one failed; the entry of a drawing that was made is gone. */
  private static readonly draws = new Map<string, { running: boolean; error?: string }>();
  private selected: string | undefined;
  private page: Page | undefined;
  /** Run once when the panel closes: puts back the side bar the activity bar click closed. */
  private closed: (() => void) | undefined;

  static show(context: vscode.ExtensionContext, host: PanelHost, id?: string): void {
    if (HarnessPanel.current) {
      HarnessPanel.current.panel.reveal(vscode.ViewColumn.One);
      if (id) HarnessPanel.current.select(id);
      void HarnessPanel.placeFirst();
      return;
    }
    const panel = vscode.window.createWebviewPanel('claudeHarness.panel', 'Claude Harness', vscode.ViewColumn.One, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media'), vscode.Uri.joinPath(context.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist')],
    });
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'harness-tab.svg');
    HarnessPanel.current = new HarnessPanel(context, panel, host, id);
    void HarnessPanel.placeFirst();
  }

  /** Something to run once when the open panel closes; a panel opened later starts with none. */
  static onClosed(run: () => void): boolean {
    const panel = HarnessPanel.current;
    if (!panel || panel.closed) return false;
    panel.closed = run;
    return true;
  }

  /** Whether the open panel already has something to run when it closes. */
  static hasOnClosed(): boolean {
    return !!HarnessPanel.current?.closed;
  }

  /** Whether the panel is open and the tab in front of the active editor group. Not `panel.active`: that is whether the panel
   *  has the focus, which a click in the activity bar has already taken away. */
  static isActive(): boolean {
    if (!HarnessPanel.current) return false;
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    return tab?.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('claudeHarness.panel');
  }

  /** The status bar Usage item: opens the panel on the overview, shows the overview when the panel is behind another tab,
   *  and when it is the active tab lets the webview decide, since only it knows the page: close on the overview, else go there. */
  static toggleUsage(context: vscode.ExtensionContext, host: PanelHost): void {
    const current = HarnessPanel.current;
    if (current && HarnessPanel.isActive()) {
      current.post({ type: 'usageToggle' });
      return;
    }
    if (current) {
      HarnessPanel.show(context, host);
      current.selected = undefined;
      current.page = undefined;
      current.post({ type: 'usageToggle', reveal: true });
      return;
    }
    HarnessPanel.show(context, host);
    // A new webview is not listening yet: it goes to the overview once it says it is ready.
    if (HarnessPanel.current) HarnessPanel.current.overviewOnReady = true;
  }

  private overviewOnReady = false;

  /** Closes the open panel; its close callback runs as when the tab is closed by hand. */
  static close(): void {
    HarnessPanel.current?.panel.dispose();
  }

  /** Moves the panel's tab to the first position of its group, so it sits on the left like an activity bar view. It is not
   *  pinned, so it closes like any tab; new tabs open to the right of the active one, so nothing lands before it.
   *  The workbench command acts on the active editor, so nothing moves unless that editor is this panel. */
  private static async placeFirst(): Promise<void> {
    const ours = () => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      return tab?.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('claudeHarness.panel') ? tab : undefined;
    };
    // A panel just created or revealed becomes the active tab a moment later.
    if (!ours()) {
      await new Promise<void>(done => {
        const timer = setTimeout(() => (sub.dispose(), done()), 1000);
        const sub = vscode.window.tabGroups.onDidChangeTabs(() => ours() && (clearTimeout(timer), sub.dispose(), done()));
      });
    }
    const tab = ours();
    if (!tab || !HarnessPanel.current) return;
    await vscode.commands.executeCommand('moveActiveEditor', { to: 'first', by: 'tab' });
  }

  static update(): void {
    HarnessPanel.current?.postState();
  }

  /** A check started or finished: the panel gets the checks alone, not every view of the harness again. */
  static updateChecks(): void {
    const panel = HarnessPanel.current;
    panel?.post({ type: 'checks', checks: panel.host.checks?.() ?? {} });
  }

  static showPage(context: vscode.ExtensionContext, host: PanelHost, page: Page): void {
    if (!HarnessPanel.current) HarnessPanel.show(context, host);
    else {
      HarnessPanel.current.panel.reveal(vscode.ViewColumn.One);
      void HarnessPanel.placeFirst();
    }
    HarnessPanel.current!.selected = undefined;
    HarnessPanel.current!.page = page;
    HarnessPanel.current!.post({ type: 'page', ...page });
  }

  static post(message: ToWebview): void {
    HarnessPanel.current?.post(message);
  }

  private asks = new Map<string, (answer: PanelAnswer) => void>();

  /** Whether the panel is open: the distributor commands report in it, or in a notification when it is not. */
  static isOpen(): boolean {
    return !!HarnessPanel.current;
  }

  /** Asks in the open panel and waits for the owner's button; nothing when no panel is open, so the caller uses its own dialog. */
  static ask(ask: Omit<PanelAsk, 'kind' | 'token'>): Promise<'ok' | 'alt' | 'cancel'> | undefined {
    return HarnessPanel.askFull(ask)?.then(a => a.choice);
  }

  /** Like `ask`, with what the card's input and choices held when the owner pressed the button. */
  static askFull(ask: Omit<PanelAsk, 'kind' | 'token'>): Promise<PanelAnswer> | undefined {
    const panel = HarnessPanel.current;
    if (!panel) return undefined;
    const token = crypto.randomBytes(8).toString('hex');
    return new Promise(resolve => {
      panel.asks.set(token, answer => {
        panel.asks.delete(token);
        resolve(answer);
      });
      panel.post({ type: 'confirm', ask: { kind: 'panel', token, ...ask } });
    });
  }

  /** Share's question for an item from a plugin: the picked option, or nothing when cancelled or no panel is open. */
  static askShare(ask: Omit<ShareChoice, 'kind' | 'token'>): Promise<ShareOption['id'] | undefined> | undefined {
    const panel = HarnessPanel.current;
    if (!panel) return undefined;
    const token = crypto.randomBytes(8).toString('hex');
    return new Promise(resolve => {
      panel.asks.set(token, answer => {
        panel.asks.delete(token);
        resolve(answer.choice === 'ok' ? (answer.picked?.[0] as ShareOption['id'] | undefined) : undefined);
      });
      panel.post({ type: 'confirm', ask: { kind: 'shareChoice', token, ...ask } });
    });
  }

  private constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: vscode.WebviewPanel,
    private readonly host: PanelHost,
    initial?: string
  ) {
    this.selected = initial;
    panel.webview.html = this.html();
    panel.onDidDispose(() => {
      HarnessPanel.current = undefined;
      const closed = this.closed;
      this.closed = undefined;
      closed?.();
      // A question still open is cancelled, so the command that waits on it cleans up.
      [...this.asks.values()].forEach(answer => answer({ choice: 'cancel' }));
    });
    panel.onDidChangeViewState(e => e.webviewPanel.visible && (host.refreshSoon ? void host.refreshSoon() : host.refresh()));
    panel.webview.onDidReceiveMessage((m: ToHost) => this.dispatch(m));
  }

  private background: { key: string; urgent: boolean; m: ToHost }[] = [];
  private draining = false;

  /**
   * An owner's action (a click on a row, a save, a command) is answered at once. What a page asks for around it (sessions of
   * every repo, usage counts, a mod's activity) reads transcripts on this thread, and the overview alone asks for dozens: a
   * click arriving behind them waited for all of them. Those requests run one per turn of the event loop, so a click is
   * answered after at most one of them; the ones for the open element first, and a request already waiting is not queued twice.
   */
  private dispatch(m: ToHost): void {
    if (!BACKGROUND.has(m.type)) return void this.run(m);
    const key = JSON.stringify(m);
    if (this.background.some(b => b.key === key)) return;
    const urgent = 'id' in m && m.id === this.selected;
    const at = urgent ? this.background.findIndex(b => !b.urgent) : -1;
    this.background.splice(at < 0 ? this.background.length : at, 0, { key, urgent, m });
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    while (this.background.length) {
      this.run(this.background.shift()!.m);
      await new Promise(resolve => setImmediate(resolve));
    }
    this.draining = false;
  }

  private run(m: ToHost): void {
    this.receive(m).catch(() => undefined);
  }

  private post(message: ToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  private postedState = '';

  /** A refresh that found nothing new posts nothing: the panel would only rebuild its sidebar from 1.6 MB it already has. A panel that just loaded asks with `force`. */
  private postState(force = false): void {
    const state: ToWebview = { type: 'state', views: this.host.views(), cowork: this.host.cowork?.(), checks: this.host.checks?.() ?? {}, standard: this.host.standard?.(), claudeStatus: this.host.claudeStatus?.cached(), lists: listLimits(), coworkShow: coworkShown() };
    const key = JSON.stringify(state);
    if (!force && key === this.postedState) return;
    this.postedState = key;
    this.post(state);
    if (this.selected) this.post({ type: 'detail', detail: this.detail(this.selected), external: true });
  }

  /** A skill an MCP server serves, by the id its page opens by: the asset the webview shows and its SKILL.md once fetched. */
  private remoteSkills = new Map<string, { asset: Asset; server: Asset; text?: string; error?: string }>();

  private findAny(id: string): Asset | undefined {
    return this.remoteSkills.get(id)?.asset ?? this.host.find(id);
  }

  select(id: string | undefined, saved?: boolean): void {
    this.selected = id && this.findAny(id) ? id : undefined;
    this.post({ type: 'detail', detail: this.selected ? this.detail(this.selected) : undefined, saved });
  }

  private detail(id: string): Detail | undefined {
    const remote = this.remoteSkills.get(id);
    if (remote) {
      if (remote.text === undefined && !remote.error) void this.fetchRemote(id);
      const doc = parseMarkdown(remote.text ?? '');
      return { asset: remote.asset, mode: 'markdown', fields: toFields(doc.data), knownFields: [], body: remote.error ? `The server did not return SKILL.md: ${remote.error}` : doc.body };
    }
    const asset = this.host.find(id);
    if (!asset) return undefined;
    // A hook script has no entry in KINDS: reading `markdown` off nothing threw, no page came back, and its row opened nothing.
    const info = kindInfo(asset.kind) as KindInfo | undefined;
    if (info?.markdown) {
      const doc = readMarkdown(asset.file);
      return { asset, mode: 'markdown', fields: colorBelowTools(toFields(doc.data)), knownFields: info.fields, body: doc.body };
    }
    if (asset.kind === 'workflow' || asset.kind === 'hookScript') return { asset, mode: 'code', fields: [], knownFields: [], body: readText(asset.file) };
    if (asset.kind === 'settings') {
      const body = fs.existsSync(asset.file) ? readText(asset.file) : '';
      return { asset, mode: 'settings', fields: [], knownFields: [], body, form: this.settingsForm(asset, body) };
    }
    if (asset.kind === 'plugin') return { asset, mode: 'plugin', fields: [], knownFields: [], body: '' };
    if (asset.kind === 'mcp') {
      void this.probe(asset);
      return { asset, mode: 'mcp', fields: [], knownFields: [], body: asset.file ? this.jsonExcerpt(asset) : '' };
    }
    return { asset, mode: 'json', fields: [], knownFields: [], body: this.jsonExcerpt(asset) };
  }

  // settings form
  private settingsWriteError: { key: string; message: string } | undefined;

  /** The settings.json of the global harness folder: the only settings file that gets the form. */
  private isGlobalSettings(asset: Asset): boolean {
    return asset.kind === 'settings' && asset.scope === 'global' && path.basename(asset.file ?? '') === 'settings.json';
  }

  /** The schema and its supplement bundled with the extension; both are refreshed with each release, never at run time. */
  private schemaFiles(): [schema: string, extra: string] {
    const at = (name: string) => vscode.Uri.joinPath(this.context.extensionUri, 'assets', 'schema', name).fsPath;
    return [at('claude-code-settings.json'), at('claude-code-settings.extra.json')];
  }

  private settingsForm(asset: Asset, body: string): SettingsForm | undefined {
    if (!this.isGlobalSettings(asset)) return undefined;
    try {
      const form = buildForm(loadSchema(...this.schemaFiles()), fs.existsSync(asset.file) ? body : undefined);
      if (this.settingsWriteError) form.writeError = this.settingsWriteError;
      return form;
    } catch (e) {
      return { rows: [], error: `The settings schema could not be read: ${(e as Error).message}` };
    }
  }

  /** One key of the global settings.json from the form, checked against its row first; the page gets the file as it is now. */
  private settingsWrite(id: string, key: string, value: unknown, remove: boolean): void {
    const asset = this.host.find(id);
    if (!asset || !this.isGlobalSettings(asset)) return;
    const form = this.settingsForm(asset, fs.existsSync(asset.file) ? readText(asset.file) : '');
    const next = remove ? undefined : value;
    let problem: string | undefined;
    if (!form || form.error) problem = form?.error ?? 'The file has no form.';
    else {
      const row = findRow(form, key);
      problem = row ? validateSettingValue(row, next) : `${key} is not in the form.`;
    }
    this.settingsWriteError = problem ? { key, message: problem } : undefined;
    if (!problem) {
      try {
        writeSetting(asset.file, key.split('.'), next);
      } catch (e) {
        this.settingsWriteError = { key, message: (e as Error).message };
      }
    }
    this.host.refresh();
    if (this.selected === id) this.post({ type: 'detail', detail: this.detail(id), external: true });
    this.settingsWriteError = undefined;
  }

  // env vars
  private envVarsWriteError: { name: string; message: string } | undefined;

  /** The global settings.json, as the Settings category lists it (it is listed even before it exists). */
  private globalSettingsFile(): string {
    const global = this.host.views().find(v => v.id === 'global');
    const asset = global?.categories.find(c => c.kind === 'settings')?.items.find(a => a.name === 'settings.json');
    return asset?.file ?? path.join(globalScope().root, 'settings.json');
  }

  private envCatalog() {
    return loadEnvCatalog(vscode.Uri.joinPath(this.context.extensionUri, 'assets', 'env-vars', 'catalog.json').fsPath);
  }

  private envVarsData(): EnvVarsData {
    const file = this.globalSettingsFile();
    const text = fs.existsSync(file) ? readText(file) : undefined;
    try {
      const data = readEnvVars(this.envCatalog(), file, text, process.env);
      if (this.envVarsWriteError) data.writeError = this.envVarsWriteError;
      return data;
    } catch (e) {
      return { file, exists: text !== undefined, error: `The environment variables catalog could not be read: ${(e as Error).message}`, rows: [] };
    }
  }

  /** One variable of the global env block, checked first; the page gets the file as it is now. */
  private envVarsWrite(name: string, value: string | undefined): void {
    const file = this.globalSettingsFile();
    let problem: string | undefined;
    try {
      problem = envWriteProblem(this.envCatalog(), name, value);
      if (!problem) writeEnvVar(file, name, value);
    } catch (e) {
      problem = (e as Error).message;
    }
    this.envVarsWriteError = problem ? { name, message: problem } : undefined;
    this.host.refresh();
    this.post({ type: 'envVarsData', data: this.envVarsData() });
    this.envVarsWriteError = undefined;
  }

  private probes = new Map<string, Promise<McpInfo>>();

  /** Values the owner typed for keys, kept for this run only: the probe expands them, nothing persists them. */
  private runEnv: Record<string, string> = {};

  private configOf(asset: Asset): { url?: string; headers?: Record<string, string> } & Partial<StdioConfig> {
    if (asset.file) {
      try {
        return JSON.parse(this.jsonExcerpt(asset));
      } catch {
        return {};
      }
    }
    if (/^https?:\/\//.test(asset.target ?? '')) return { url: asset.target };
    if (asset.target) {
      const [command, ...args] = asset.target.split(/\s+/);
      return { command, args };
    }
    return {};
  }

  private serverUrl(asset: Asset): string | undefined {
    const url = this.configOf(asset).url;
    return url && /^https?:\/\//.test(url) ? expand(url, { ...process.env, ...this.runEnv }) : undefined;
  }

  private reprobe(asset: Asset): void {
    this.probes.delete(asset.id);
    this.post({ type: 'mcpInfo', id: asset.id, info: undefined });
    void this.probe(asset);
  }

  /** Elicitation is read from the server's own source when it lies beside a project's config file; nothing else is reliable, so the rest stays unknown. */
  private elicitationOf(asset: Asset, info: McpInfo): void {
    if (asset.source !== 'project' || !asset.file) return;
    const hit = scanElicitation(path.dirname(asset.file));
    if (hit) info.elicitation = { state: 'supported', source: `Its source calls elicitation: ${hit.file}:${hit.line}` };
  }

  /** The tools a Claude Code session knew, for a server this panel cannot ask. */
  private fromSession(asset: Asset, info: McpInfo): void {
    const found = sessionToolsOf(asset.name, path.join(globalScope().root, 'projects'));
    if (!found) return;
    info.sessionTools = found.tools;
    info.sessionFrom = `your session of ${new Date(found.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  }

  private async probeOne(asset: Asset): Promise<McpInfo> {
    // A claude.ai connector is signed in at claude.ai, never here: its own server would answer 401 to a probe. Its tools are what a session loaded.
    if (asset.source === 'claude.ai') {
      const info: McpInfo = { auth: { keys: [], managed: true } };
      this.fromSession(asset, info);
      return info;
    }
    const config = this.configOf(asset);
    const env = { ...process.env, ...this.runEnv };
    const names = varRefs(JSON.stringify({ url: config.url, headers: config.headers, env: config.env, args: config.args }));
    const keys = await Promise.all(names.map(async name => ({ name, set: await isVarSet(name, env) })));
    const view = this.host.views().find(v => v.id === asset.scope);
    const cwd = asset.scope !== 'global' && view?.path ? view.path : os.homedir();
    const url = config.url && /^https?:\/\//.test(config.url) ? expand(config.url, env) : undefined;
    let info: McpInfo;
    if (url) {
      const headers = Object.fromEntries(Object.entries(config.headers ?? {}).map(([k, v]) => [k, expand(String(v), env)]));
      const bearer = Object.keys(headers).some(h => h.toLowerCase() === 'authorization') ? undefined : await bearerFor(url, this.context.secrets);
      const sent = bearer ? { ...headers, Authorization: `Bearer ${bearer}` } : this.withToken(asset, url, headers);
      this.connections.set(asset.id, { url, headers: sent });
      info = await probeHttp(url, sent);
    } else if (config.command) info = await probeStdio({ command: config.command, args: config.args, env: config.env }, cwd);
    else info = { error: 'Its config names neither a URL nor a command.' };
    let oauth: NonNullable<McpInfo['auth']>['oauth'];
    if (url) {
      const state = await oauthState(url, this.context.secrets);
      // Asked of every HTTP server, whether or not it answered a 401: the server's metadata says whether it offers OAuth.
      const meta = await discover(url, info.wwwAuthenticate);
      if (meta || state !== 'signed-out') oauth = { host: new URL(meta?.authServer ?? url).host, state, registrable: !!meta?.registration_endpoint };
    }
    info.auth = { keys, oauth };
    this.elicitationOf(asset, info);
    this.registerSkills(asset, info);
    if (info.error) this.fromSession(asset, info);
    return info;
  }

  /** Reads a remote skill's SKILL.md over the connection and headers of the server's probe, then shows the page and its size report again. */
  private async fetchRemote(id: string): Promise<void> {
    const entry = this.remoteSkills.get(id);
    if (!entry) return;
    const link = this.connections.get(entry.server.id);
    try {
      if (!link) throw new Error('Only a server reached over HTTP can be read here.');
      entry.text = await readResource(link.url, link.headers, entry.asset.remote!.uri);
    } catch (e) {
      entry.error = (e as Error).message;
    }
    if (this.selected === id) {
      this.post({ type: 'detail', detail: this.detail(id) });
      this.post({ type: 'slim', id, report: this.remoteReport(id) });
    }
  }

  /** The size checks on a remote skill's description and SKILL.md; its other files are not read. */
  private remoteReport(id: string): SlimReport | undefined {
    const entry = this.remoteSkills.get(id);
    if (!entry || entry.text === undefined) return undefined;
    const doc = parseMarkdown(entry.text);
    return analyzeSkill({ id, name: entry.asset.name, description: typeof doc.data.description === 'string' ? doc.data.description : entry.asset.description, body: doc.body, files: ['SKILL.md'], read: () => undefined, house: false });
  }

  /** The connections the probes opened, kept for reading a resource later (never persisted). */
  private connections = new Map<string, { url: string; headers: Record<string, string> }>();

  /** Gives each skill a server lists an id and an asset, so its row opens the shared skill page. */
  private registerSkills(server: Asset, info: McpInfo): void {
    for (const [id, e] of this.remoteSkills) if (e.server.id === server.id) this.remoteSkills.delete(id);
    info.skills = info.skills?.map(s => {
      const id = `mcp-skill:${server.id}:${s.name}`;
      const asset = { id, scope: server.scope, kind: 'skill', name: s.name, description: s.description, file: s.uri, files: s.resources ?? [], mtime: 0, remote: { server: server.id, serverName: server.name, uri: s.uri } } as Asset;
      this.remoteSkills.set(id, { asset, server });
      return { ...s, id };
    });
  }

  private async probe(asset: Asset): Promise<void> {
    if (!this.probes.has(asset.id)) this.probes.set(asset.id, this.probeOne(asset));
    const info = await this.probes.get(asset.id)!;
    this.post({ type: 'mcpInfo', id: asset.id, info });
  }

  /** The key card: a masked input per missing variable; the values become Windows user variables and are used for this run's probe. */
  private async useKey(asset: Asset): Promise<void> {
    const info = await this.probes.get(asset.id);
    const missing = (info?.auth?.keys ?? []).filter(k => !k.set).map(k => k.name);
    if (!missing.length) return;
    let error: string | undefined;
    for (;;) {
      const answer = await HarnessPanel.askFull({
        key: 'click',
        glyph: 'key',
        title: `Use a key for ${asset.name}`,
        sub: 'stored as a Windows user variable',
        facts: [
          'The value is kept as a Windows user environment variable, never in a file and never in the config.',
          'Claude Code sessions started before now need a restart to pick it up.',
        ],
        fields: missing.map(name => ({ name, label: name, secret: true })),
        fieldsError: error,
        action: 'Save',
      });
      if (!answer || answer.choice !== 'ok' || !answer.values) return;
      try {
        for (const name of missing) {
          const value = answer.values[name];
          if (!value) throw new Error(`${name} is empty.`);
          await setUserVar(name, value);
          this.runEnv[name] = value;
        }
        this.reprobe(asset);
        return;
      } catch (e) {
        error = (e as Error).message;
      }
    }
  }

  /** The browser sign-in of a server with OAuth; a server without a registration endpoint signs in through a Claude terminal. */
  private async oauth(asset: Asset): Promise<void> {
    const url = this.serverUrl(asset);
    if (!url) return;
    const info = await this.probes.get(asset.id);
    const meta = await discover(url, info?.wwwAuthenticate);
    if (!meta?.registration_endpoint) return this.signIn(asset);
    try {
      await oauthSignIn(url, meta, this.context.secrets, target => vscode.env.openExternal(vscode.Uri.parse(target)));
    } catch (e) {
      await HarnessPanel.askFull({ key: 'click', glyph: 'error', title: 'The sign-in did not finish', sub: asset.name, facts: [(e as Error).message], action: 'OK' });
    }
    this.reprobe(asset);
  }

  private withToken(asset: Asset, url: string, headers: Record<string, string>): Record<string, string> {
    if (Object.keys(headers).some(h => h.toLowerCase() === 'authorization')) return headers;
    const token = mcpToken(globalScope().root, asset.name, url);
    return token ? { ...headers, Authorization: `Bearer ${token}` } : headers;
  }

  private signIn(asset: Asset): void {
    if (asset.source === 'claude.ai') {
      void vscode.env.openExternal(vscode.Uri.parse('https://claude.ai/new#customize/connectors/yours'));
      return;
    }
    const view = this.host.views().find(v => v.id === asset.scope);
    const terminal = openTerminal({ name: `Sign in: ${asset.name}`, cwd: asset.scope !== 'global' && view?.path ? view.path : os.homedir() });
    terminal.sendText(claudeCommand('"/mcp"'));
  }

  private jsonExcerpt(asset: Asset): string {
    try {
      const json = JSON.parse(readText(asset.file));
      const value = (asset.jsonPath ?? []).reduce<unknown>((node, key) => (node as Record<string | number, unknown> | undefined)?.[key], json);
      return JSON.stringify(value ?? {}, null, 2);
    } catch {
      return readText(asset.file);
    }
  }

  private save(pending: Pending): boolean {
    const asset = this.host.find(pending.id);
    if (!asset) return false;
    const cowork = coworkBlock(asset.scope, 'saved');
    if (cowork) {
      void vscode.window.showErrorMessage(cowork);
      return false;
    }
    if (isPluginCopy(asset)) {
      void vscode.window.showErrorMessage(`${asset.name} comes from a plugin and is read-only: an update overwrites the installed copy.`);
      return false;
    }
    try {
      if (kindInfo(asset.kind).markdown) writeMarkdown(asset.file, fromFields(pending.fields), pending.body);
      else if (asset.kind === 'workflow' || asset.kind === 'hookScript') writeText(asset.file, pending.body);
      else if (asset.kind === 'settings') {
        JSON.parse(pending.body);
        writeText(asset.file, pending.body);
      }
      else return false;
      this.host.refresh();
      vscode.window.setStatusBarMessage(`$(check) Saved ${asset.name}`, 2500);
      return true;
    } catch (e) {
      void vscode.window.showErrorMessage(`Could not save ${asset.name}: ${(e as Error).message}`);
      return false;
    }
  }

  private async receive(m: ToHost): Promise<void> {
    switch (m.type) {
      case 'ready':
        this.postState(true);
        this.post({ type: 'detail', detail: this.selected ? this.detail(this.selected) : undefined });
        if (this.page && !this.selected) this.post({ type: 'page', ...this.page });
        if (this.overviewOnReady) this.post({ type: 'usageToggle', reveal: true });
        this.overviewOnReady = false;
        return;
      // settings form
      case 'settingsWrite':
        this.settingsWrite(m.id, m.key, m.value, m.remove === true);
        return;
      // env vars
      case 'claudeStatusRead': {
        const service = this.host.claudeStatus;
        if (!service) break;
        this.post({ type: 'claudeStatus', status: service.cached(), checking: true });
        const status = await service.check(m.force).catch(() => service.cached());
        this.post({ type: 'claudeStatus', status });
        break;
      }
      case 'claudeUpdate':
        await this.host.claudeStatus?.update();
        break;
      case 'envVarsRead':
        this.post({ type: 'envVarsData', data: this.envVarsData() });
        return;
      case 'envVarsWrite':
        this.envVarsWrite(m.name, m.remove ? undefined : m.value ?? '');
        return;
      case 'envVarsReveal': {
        const file = this.globalSettingsFile();
        this.post({ type: 'envVarsRevealed', name: m.name, ...revealEnvVar(fs.existsSync(file) ? readText(file) : undefined, process.env, m.name) });
        return;
      }
      case 'select': {
        let saved = false;
        if (m.pending) {
          const name = this.host.find(m.pending.id)?.name ?? m.pending.id;
          const answer = await HarnessPanel.ask({ key: 'click', glyph: 'save', title: `Save changes to ${name}?`, sub: 'You have unsaved edits', facts: m.view ? ['Save writes them to the file, then shows the page.', "Don't Save drops them and shows the page."] : ['Save writes them to the file, then opens the next page.', "Don't Save drops them and opens the next page."], action: 'Save', alt: "Don't Save" });
          if (!answer || answer === 'cancel') return;
          if (answer === 'ok') {
            if (!this.save(m.pending)) return;
            saved = true;
          }
        }
        this.select(m.id, saved || m.view);
        return;
      }
      case 'save':
        if (this.save(m.pending)) this.post({ type: 'detail', detail: this.detail(m.pending.id), saved: true });
        return;
      case 'mcpSignIn': {
        const asset = this.host.find(m.id);
        if (asset) this.signIn(asset);
        return;
      }
      case 'mcpUseKey': {
        const asset = this.host.find(m.id);
        if (asset) await this.useKey(asset);
        return;
      }
      case 'mcpOAuth': {
        const asset = this.host.find(m.id);
        if (asset) await this.oauth(asset);
        return;
      }
      case 'mcpSignOut': {
        const asset = this.host.find(m.id);
        if (asset) {
          await oauthSignOut(this.serverUrl(asset) ?? '', this.context.secrets);
          this.reprobe(asset);
        }
        return;
      }
      case 'mcpRetry': {
        const asset = this.host.find(m.id);
        if (!asset) return;
        this.probes.delete(asset.id);
        this.post({ type: 'mcpInfo', id: asset.id, info: undefined });
        void this.probe(asset);
        return;
      }
      case 'configureTools': {
        const tools = await pickTools(this.host.views(), this.host.find(m.id), splitTools(m.value));
        if (tools) this.post({ type: 'tools', id: m.id, key: m.key, value: tools.join(', ') });
        return;
      }
      case 'repos':
        this.post({ type: 'repos', rows: this.host.repoOverview?.() ?? [] });
        return;
      case 'effective':
        this.host.ensureChecks?.([m.scope]);
        this.post({ type: 'effective', scope: m.scope, data: this.host.effective?.(m.scope) });
        return;
      case 'ruleInfo':
        this.post({ type: 'ruleInfo', id: m.id, info: this.host.ruleInfo?.(m.id) });
        return;
      case 'marketplaces':
        this.post({ type: 'marketplaces', list: this.host.marketplaces?.() ?? [] });
        return;
      case 'initForm':
        this.post({ type: 'initForm', dir: m.dir, data: await this.host.initForm?.(m.dir) });
        return;
      case 'initRun':
        this.post({ type: 'initResult', dir: m.dir, apply: m.apply, data: await this.host.initRun?.(m.dir, m.form, m.apply) });
        return;
      case 'sessions':
        this.post({ type: 'sessions', scope: m.scope, list: (await this.host.sessions?.(m.scope)) ?? [] });
        return;
      // worktrees
      case 'worktreesRead':
      case 'worktreesRemove':
      case 'worktreesPrune': {
        const op = m.type === 'worktreesRead' ? 'read' : m.type === 'worktreesRemove' ? 'remove' : 'prune';
        let reply: WorktreesReply;
        try {
          reply = (await this.host.worktrees?.({ op, scope: m.scope, days: m.days, path: m.type === 'worktreesRemove' ? m.path : undefined })) ?? { scope: m.scope, days: m.days, list: [], note: 'Worktrees are not available here.', failed: true };
        } catch (e) {
          reply = { scope: m.scope, days: m.days, list: [], note: (e as Error).message, failed: true };
        }
        this.post({ type: 'worktrees', ...reply });
        return;
      }
      case 'scheduled': {
        let list: ScheduledList;
        try {
          list = (await this.host.scheduled?.()) ?? { state: 'error', note: 'Scheduled tasks are not available here.', tasks: [], fetchedAt: Date.now() };
        } catch {
          list = { state: 'error', note: 'claude.ai could not be reached, so the tasks are not listed here.', tasks: [], fetchedAt: Date.now() };
        }
        this.post({ type: 'scheduled', list });
        return;
      }
      // statusline
      case 'statuslineRead':
      case 'statuslineSave':
      case 'statuslineRemove': {
        const reply = await this.host.statusline?.(m);
        if (reply) this.post({ type: 'statuslineState', ...reply });
        return;
      }
      case 'scheduledRuns': {
        let runs: ScheduledRuns;
        try {
          runs = (await this.host.scheduledRuns?.(m.id)) ?? { taskId: m.id, state: 'error', note: 'Runs are not available here.', runs: [], more: false, fetchedAt: Date.now() };
        } catch {
          runs = { taskId: m.id, state: 'error', note: 'claude.ai could not be reached, so the runs are not listed here.', runs: [], more: false, fetchedAt: Date.now() };
        }
        this.post({ type: 'scheduledRuns', id: m.id, runs });
        return;
      }
      // routines
      case 'routinesRead': {
        let list: RoutinesList;
        try {
          list = (await this.host.routines?.()) ?? { cloud: 'error', note: 'Routines are not available here.', routines: [], local: [], fetchedAt: Date.now() };
        } catch {
          list = { cloud: 'error', note: 'The routines could not be read.', routines: [], local: [], fetchedAt: Date.now() };
        }
        this.post({ type: 'routinesList', list });
        return;
      }
      case 'routinesCloudUpdate':
      case 'routinesLocalUpdate': {
        const key = m.type === 'routinesCloudUpdate' ? m.id : `${m.dir}|${m.id}`;
        let res: WriteResult;
        try {
          res = (await this.host.routinesWrite?.(m)) ?? { ok: false, error: 'Routines cannot be changed here.' };
        } catch {
          res = { ok: false, error: 'The change failed, nothing was changed.' };
        }
        this.post({ type: 'routinesResult', key, ok: res.ok, error: res.error });
        if (res.ok) {
          try {
            const list = await this.host.routines?.();
            if (list) this.post({ type: 'routinesList', list });
          } catch {
            // the next read shows the state
          }
        }
        return;
      }
      // permissions
      case 'permissionsRead':
      case 'permissionsPrompted':
      case 'permissionsWrite': {
        const perms = this.host.permissions;
        if (!perms) return;
        if (m.type === 'permissionsRead') this.post({ type: 'permissionsData', data: perms.read(m.dir) });
        else if (m.type === 'permissionsPrompted') this.post({ type: 'permissionsPrompted', days: m.days, result: await perms.prompted(m.days).catch(() => ({ rows: [], sessions: 0 })) });
        else this.post({ type: 'permissionsData', data: await perms.write({ dir: m.dir, scope: m.scope, change: m.change }) });
        return;
      }
      // security
      case 'securityRead':
        this.post({ type: 'securityReport', report: this.host.securityScan?.() ?? { findings: [], scanned: 0, at: Date.now() } });
        return;
      case 'securityResolve': {
        const report = this.host.securityResolve?.(m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        if (report) this.post({ type: 'securityReport', report });
        return;
      }
      // syncTools
      case 'syncToolsRead':
      case 'syncToolsDiff':
      case 'syncToolsWrite': {
        const h = this.host.syncTools;
        if (!h) return;
        if (m.type === 'syncToolsDiff') return void (await h.diff(m.scope, m.target));
        this.post({ type: 'syncToolsData', data: m.type === 'syncToolsWrite' ? await h.write(m.scope, m.targets) : h.read(m.scope) });
        return;
      }
      // skills-catalog
      case 'skillsCatalogSearch':
        this.post({ type: 'skillsCatalogResults', result: (await this.host.skillsCatalogSearch?.(m.query)) ?? { query: m.query, skills: [], error: 'The skills catalog is not available here.' } });
        return;
      case 'skillsCatalogInstall':
        await vscode.commands.executeCommand('claudeHarness.addSkillFromUrl', { fromPanel: true, source: m.address, anchor: m.anchor });
        return;
      case 'coworkChats':
        this.post({ type: 'coworkChats', ...loadChats() });
        return;
      case 'coworkSessions': {
        let data: CloudSessions;
        try {
          data = (await this.host.coworkSessions?.()) ?? { state: 'error', note: 'Cowork sessions are not available here.', sessions: [] };
        } catch {
          data = { state: 'error', note: 'claude.ai could not be reached, so the Cowork sessions are not listed here.', sessions: [] };
        }
        this.post({ type: 'coworkSessions', data });
        return;
      }
      case 'coworkChat': {
        const chat = chatById(m.id);
        this.post({ type: 'coworkChat', id: m.id, data: chat ? loadChat(chat) : undefined });
        return;
      }
      case 'openChatFile':
        if (insideData(m.file)) await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(m.file));
        return;
      case 'handoverInbox':
        if (this.host.handover) this.post({ type: 'handoverInbox', ...this.host.handover.inbox() });
        return;
      case 'handoverSeed':
        this.post(await this.host.handover!.seed(m));
        return;
      case 'handoverLocate':
        this.post({ type: 'handoverLocated', index: m.index, file: await this.host.handover?.locate() });
        return;
      case 'handoverDraft':
        await this.host.handover?.draft(m.card, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg));
        return;
      case 'handoverRun':
        await this.host.handover?.run(m.card, { confirmed: m.confirmed }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg));
        return;
      case 'weekly': {
        let list: unknown = [];
        try {
          list = (await this.host.weekly?.()) ?? [];
        } catch {
          // an unreadable account folder shows no summary
        }
        this.post({ type: 'weekly', list });
        return;
      }
      // usage-history
      case 'usageHistory': {
        let data: unknown = { until: Date.now(), accounts: [] };
        try {
          data = (await this.host.usageHistory?.()) ?? data;
        } catch {
          // an unreadable account folder shows no history
        }
        this.post({ type: 'usageHistory', data });
        return;
      }
      case 'usageLimitsRead': {
        if (!this.host.usageLimits) return;
        const limits = await this.host.usageLimits(m.force).catch(
          (): UsageLimits => ({ auth: 'unknown', windows: [], checkedAt: Date.now(), error: UNAVAILABLE })
        );
        this.post({ type: 'usageLimits', limits, thresholds: this.host.usageThresholds?.() ?? { warn: 75, crit: 90 } });
        return;
      }
      case 'session': {
        let data: unknown;
        try {
          data = await this.host.session?.(m.scope, m.id);
        } catch (e) {
          data = { error: (e as Error).message };
        }
        this.post({ type: 'session', scope: m.scope, id: m.id, data: data ?? { error: 'The session transcript is gone.' } });
        return;
      }
      // teams
      case 'teamsRead': {
        let data: unknown;
        try {
          data = await this.host.teams?.(m.scope, m.id);
        } catch {
          data = undefined;
        }
        this.post({ type: 'teams', scope: m.scope, id: m.id, data: data ?? { lead: 'team-lead', tasks: [], messages: [], source: 'transcript' } });
        return;
      }
      case 'draftStyle': {
        const reply = (data: StyleDraft) => this.post({ type: 'styleDraft', scope: m.scope, id: m.id, ...data });
        try {
          const answer = { confirmed: m.confirmed, remember: m.remember };
          reply((await this.host.draftStyle?.(m.scope, m.id, m.model, () => reply({ state: 'running', model: m.model }), answer, ask => this.post({ type: 'confirm', ask }))) ?? { state: 'idle' });
        } catch (e) {
          reply({ state: 'error', error: (e as Error).message });
        }
        return;
      }
      case 'exportSession':
        await this.host.exportSession?.(m.scope, m.id);
        return;
      case 'checkpointFiles': {
        const files = (await this.host.checkpointFiles?.(m.scope, m.id, m.checkpoint)) ?? [];
        this.post({ type: 'checkpointFiles', scope: m.scope, id: m.id, checkpoint: m.checkpoint, files });
        return;
      }
      case 'checkpointDiff':
        await this.host.checkpointDiff?.(m.scope, m.id, m.checkpoint, m.file);
        return;
      case 'checkpointRestore': {
        const restored = await this.host.checkpointRestore?.(m.scope, m.id, m.checkpoint);
        if (!restored) return;
        const files = (await this.host.checkpointFiles?.(m.scope, m.id, m.checkpoint)) ?? [];
        this.post({ type: 'checkpointFiles', scope: m.scope, id: m.id, checkpoint: m.checkpoint, files, restored });
        return;
      }
      case 'analyzeSession':
        await this.host.analyzeSession?.(m.scope, m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'continueSession':
        await this.host.continueSession?.(m.scope, m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      // remote
      case 'remoteSession':
        await this.host.remoteSession?.(m.scope, m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'reviewAsset':
        await this.host.reviewAsset?.(m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'slimAsset':
        await this.host.slimAsset?.(m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'repairReferences':
        await this.host.repairReferences?.(m.id);
        return;
      case 'resolveFinding':
        await this.host.resolveFinding?.(m.id, m.finding, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'drawing': {
        let svg: string | undefined;
        try {
          svg = this.host.drawing?.(m.id);
        } catch {
          svg = undefined;
        }
        // A page that asks again after a page change gets the run's real state: still running, or how the last run failed.
        const run = HarnessPanel.draws.get(m.id);
        this.post({ type: 'drawing', id: m.id, svg, ...(run?.running ? { running: true } : run?.error ? { error: run.error } : {}) });
        return;
      }
      case 'drawAsset': {
        // The run belongs to the extension, not to the panel that started it: its end is posted to the panel open then.
        const to = (message: ToWebview) => (HarnessPanel.current ?? this).post(message);
        await this.host.drawAsset?.(
          m.id,
          { confirmed: m.confirmed, remember: m.remember },
          ask => this.post({ type: 'confirm', ask }),
          id => {
            HarnessPanel.draws.set(id, { running: true });
            to({ type: 'drawing', id, running: true });
          },
          (id, result) => {
            if ('svg' in result) HarnessPanel.draws.delete(id);
            else HarnessPanel.draws.set(id, { running: false, error: result.error });
            to('svg' in result ? { type: 'drawing', id, svg: result.svg } : { type: 'drawing', id, error: result.error });
          }
        );
        return;
      }
      case 'slimList': {
        let issues: Record<string, string[]> = {};
        try {
          issues = this.host.slimList?.() ?? {};
        } catch {
          issues = {};
        }
        this.post({ type: 'slimList', issues });
        return;
      }
      case 'slim': {
        let report: SlimReport | undefined;
        try {
          report = this.remoteSkills.has(m.id) ? this.remoteReport(m.id) : this.host.slim?.(m.id);
        } catch {
          report = undefined;
        }
        this.post({ type: 'slim', id: m.id, report });
        return;
      }
      case 'consolidateAsset':
        await this.host.consolidateAsset?.(m.id, { confirmed: m.confirmed, target: m.target, route: m.route }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'tryAsset':
        await this.host.tryAsset?.(m.id, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }));
        return;
      case 'fixFinding':
        await this.host.fixFinding?.(m.scope, { text: m.text, file: m.file, line: m.line });
        return;
      case 'answer':
        this.asks.get(m.token)?.({ choice: m.choice, text: m.text, picked: m.picked, values: m.values });
        return;
      case 'importSession': {
        const id = await this.host.importSession?.(m.scope);
        if (!id) return;
        this.post({ type: 'sessions', scope: m.scope, list: (await this.host.sessions?.(m.scope)) ?? [] });
        this.post({ type: 'page', page: 'session', repo: m.scope, session: id });
        return;
      }
      case 'usage': {
        let reply: UsageReply | undefined;
        try {
          reply = await this.host.usage?.(m.id, m.build, indexing => this.post({ type: 'usageInfo', id: m.id, indexing }));
        } catch {
          reply = { built: false };
        }
        if (reply) this.post({ type: 'usageInfo', id: m.id, ...reply });
        return;
      }
      case 'repoTrace': {
        let data: RepoTrace = { failures: [], scanned: 0 };
        try {
          data = (await this.host.repoTrace?.(m.scope)) ?? data;
        } catch {
          // an unreadable transcript shows no trace
        }
        this.post({ type: 'repoTrace', scope: m.scope, data });
        return;
      }
      case 'modActivity': {
        let data: ModActivity = { sessions: 0, groups: [] };
        try {
          data = (await this.host.modActivity?.(m.id)) ?? data;
        } catch {
          // an unreadable transcript shows no activity
        }
        this.post({ type: 'modActivity', id: m.id, data });
        return;
      }
      case 'usageMore': {
        let reply: UsageMoreReply | undefined;
        try {
          reply = await this.host.usageMore?.(m.id, m.build, indexing => this.post({ type: 'usageMore', id: m.id, indexing }));
        } catch {
          reply = { built: false };
        }
        if (reply) this.post({ type: 'usageMore', id: m.id, ...reply });
        return;
      }
      case 'usageTotals': {
        let totals: Record<string, UsageTotal> | undefined;
        try {
          totals = await this.host.usageTotals?.(m.kind, m.build);
        } catch {
          totals = undefined;
        }
        this.post(totals ? { type: 'usageTotals', kind: m.kind, totals } : { type: 'usageTotals', kind: m.kind, built: false });
        return;
      }
      case 'huntInfo':
        if (this.host.hunt) this.post({ type: 'hunt', info: this.host.hunt.info() });
        return;
      case 'huntSave':
        this.host.hunt?.save(m.proposals, m.market);
        return;
      case 'huntClear':
        this.host.hunt?.clear();
        if (this.host.hunt) this.post({ type: 'hunt', info: this.host.hunt.info() });
        return;
      case 'huntRun':
        await this.host.hunt?.run(m.prompt, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg), m.card);
        return;
      case 'huntCreate':
        await this.host.hunt?.create(m.id, m.market, { confirmed: m.confirmed }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg));
        return;
      case 'browserHuntInfo':
        if (this.host.browserHunt) this.post({ type: 'browserHunt', info: this.host.browserHunt.info() });
        return;
      case 'browserHuntSave':
        this.host.browserHunt?.save(m.cards);
        return;
      case 'browserHuntClear':
        this.host.browserHunt?.clear();
        if (this.host.browserHunt) this.post({ type: 'browserHunt', info: this.host.browserHunt.info() });
        return;
      case 'browserHuntCreate':
        await this.host.browserHunt?.create(m.id, { confirmed: m.confirmed }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg));
        return;
      case 'browserHuntRun':
        await this.host.browserHunt?.run(m.prompt, { confirmed: m.confirmed, remember: m.remember }, ask => this.post({ type: 'confirm', ask }), msg => this.post(msg), m.card);
        return;
      case 'huntMerge':
        await this.host.hunt?.merge(m.kind, m.path, ask => this.post({ type: 'confirm', ask: ask.kind === 'consolidate' ? { ...ask, key: 'click' } : ask }));
        return;
      case 'openAt': {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(m.file));
        const line = Math.max(0, (m.line ?? 1) - 1);
        await vscode.window.showTextDocument(doc, { selection: new vscode.Range(line, 0, line, 0) });
        return;
      }
      case 'command':
        if (m.command === 'closePanel') {
          HarnessPanel.close();
          return;
        }
        if (m.command === 'openFile' && m.id && m.rel) {
          const asset = this.host.find(m.id);
          if (asset?.dir) await vscode.commands.executeCommand('vscode.open', vscode.Uri.joinPath(vscode.Uri.file(asset.dir), ...m.rel.split('/')));
          return;
        }
        if (m.command === 'openScheduled') {
          // Only a plain id reaches a URL.
          const id = m.id && /^[\w-]+$/.test(m.id) ? m.id : undefined;
          const url = m.target === 'templates' ? SCHEDULED_TEMPLATES_URL : id && m.target === 'task' ? taskUrl(id) : id && m.target === 'project' ? projectUrl(id) : id && m.target === 'run' ? runUrl(id) : SCHEDULED_URL;
          void vscode.env.openExternal(vscode.Uri.parse(url));
          return;
        }
        // settings form and env vars: the official documentation page; the host owns the URL, the webview only names the page.
        if (m.command === 'openDocs') {
          if (m.target === 'settings' || m.target === 'envVars') void vscode.env.openExternal(vscode.Uri.parse(docsUrl(m.target)));
          // claude status: the Claude Code changelog, when the page could not read it
          if (m.target === 'claudeChangelog') void vscode.env.openExternal(vscode.Uri.parse(CHANGELOG_PAGE_URL));
          // usage limits: the Console's spend limits, and the API key cap settings
          if (m.target === 'console') void vscode.env.openExternal(vscode.Uri.parse(CONSOLE_LIMITS_URL));
          if (m.target === 'apiCaps') void vscode.commands.executeCommand('workbench.action.openSettings', 'claudeHarness.apiCaps');
          return;
        }
        // the top bar's gear: the extension's own settings
        if (m.command === 'openExtensionSettings') {
          void vscode.commands.executeCommand(OPEN_EXTENSION_SETTINGS);
          return;
        }
        if (m.command === 'openCowork') {
          const url = { skills: COWORK_URL_SKILLS, plugins: COWORK_URL_PLUGINS, connectors: COWORK_URL_CONNECTORS, memory: COWORK_URL_MEMORY }[m.target as string] ?? COWORK_URL_CAPABILITIES;
          void vscode.env.openExternal(vscode.Uri.parse(url));
          return;
        }
        // Cowork items are managed by Claude.ai: only the read commands reach the extension for them.
        if (!COWORK_READ_COMMANDS.includes(m.command) && (m.scope === COWORK_ID || (m.id && this.host.find(m.id)?.scope === COWORK_ID))) {
          void vscode.window.showInformationMessage(coworkBlock(COWORK_ID, `changed (${m.command})`)!);
          return;
        }
        // These ask in the panel; the same commands from the left nav or a tree menu keep their dialog.
        if (['delete', 'uninstallPlugin', 'installPlugin', 'removeMarketplace', 'retire', 'retireCopies', 'addSkillFromUrl', 'connectSkillSource', 'updateSkill', 'restoreSkills', 'linkSkillToRepo', 'share', 'syncFromGlobal', 'syncPlugin', 'syncMarketplace', 'syncMcp', 'pullToCode', 'compareCowork'].includes(m.command) || /^import[A-Z]/.test(m.command)) {
          await vscode.commands.executeCommand(`claudeHarness.${m.command}`, { fromPanel: true, id: m.id, scope: m.scope, plugin: m.plugin, market: m.market, kind: m.kind, into: m.into });
          return;
        }
        await vscode.commands.executeCommand(`claudeHarness.${m.command}`, m.id ?? m.market ?? (m.kind || m.scope ? { kind: m.kind, scope: m.scope } : undefined));
        return;
    }
  }

  private html(): string {
    const webview = this.panel.webview;
    const nonce = crypto.randomBytes(16).toString('base64');
    const media = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', f));
    const codicons = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.css'));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; font-src ${webview.cspSource}; img-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${codicons}">
<link rel="stylesheet" href="${media('panel.css')}">
<title>Claude Harness</title>
</head>
<body data-logo="${media('harness-tab.svg')}">
<div id="app"></div>
<script nonce="${nonce}" src="${media('panel.js')}"></script>
</body>
</html>`;
  }
}
