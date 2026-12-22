// The side bar view put back when the main panel, opened from the Claude Harness icon in the activity bar, closes. VS Code
// has no API for the active view container or for whether the side bar is hidden, so the view is read from the window's
// workspace state (state.vscdb). VS Code (1.148) writes those keys only when the window closes, so during a session this is
// the view saved by the previous session, or the Explorer.
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const ACTIVE = 'workbench.sidebar.activeviewletid';
const HIDDEN = 'workbench.sideBar.hidden';
const EXPLORER = 'workbench.view.explorer';

export interface SideBarChoice {
  view: string;
  hidden: boolean;
}

/** The side bar's view container and whether the side bar is hidden; a missing key is VS Code's default, the Explorer shown. */
export function readSideBar(db: string): SideBarChoice | undefined {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const conn = new DatabaseSync(db, { readOnly: true, timeout: 200 });
    try {
      const rows: { key: string; value: string }[] = conn.prepare('SELECT key, value FROM ItemTable WHERE key IN (?, ?)').all(ACTIVE, HIDDEN);
      const get = (key: string) => rows.find(r => r.key === key)?.value;
      return { view: get(ACTIVE) || EXPLORER, hidden: get(HIDDEN) === 'true' };
    } finally {
      conn.close();
    }
  } catch {
    return undefined;
  }
}

/** Opens the side bar view of a snapshot again; no snapshot or a view that fails is the Explorer. A snapshot's `hidden` is
 *  not followed: it is the state of the previous session, not of the moment of the click, so the side bar is always shown. */
export function restoreSideBar(choice: SideBarChoice | undefined): Promise<void> {
  const run = (command: string) => Promise.resolve(vscode.commands.executeCommand(command)).then(() => undefined);
  return run(choice?.view ?? EXPLORER).catch(() => run(EXPLORER));
}

export interface SideBarTracker {
  /** The user's last side bar choice other than `own`, taken now so later side bar use does not change it. */
  snapshot(): SideBarChoice | undefined;
  /** Opens the snapshot's view again, or the Explorer. */
  restore(choice: SideBarChoice | undefined): Promise<void>;
}

/** Keeps the user's last side bar choice other than `own`. */
export function trackSideBar(context: vscode.ExtensionContext, own: string): SideBarTracker {
  const db = context.storageUri ? path.join(path.dirname(context.storageUri.fsPath), 'state.vscdb') : undefined;
  let last: SideBarChoice | undefined;
  const update = () => {
    const now = db ? readSideBar(db) : undefined;
    if (now && now.view !== own) last = now;
  };
  update();
  if (db && fs.existsSync(db)) {
    let timer: NodeJS.Timeout | undefined;
    const watcher = fs.watch(db, () => {
      clearTimeout(timer);
      timer = setTimeout(update, 150);
    });
    context.subscriptions.push({ dispose: () => (clearTimeout(timer), watcher.close()) });
  }
  return {
    snapshot: () => (last ? { ...last } : undefined),
    restore: restoreSideBar,
  };
}
