// The Settings editor query that lists only this extension's own settings (`claudeHarness.*`), as VS Code administers them.
export const OPEN_EXTENSION_SETTINGS = 'claudeHarness.openExtensionSettings';
export const extensionSettingsQuery = (extensionId: string) => `@ext:${extensionId}`;

// Opens VS Code's Settings editor on the extension's settings; `execute` is vscode.commands.executeCommand, passed in for the tests.
export const openExtensionSettings = <T>(execute: (command: string, ...args: unknown[]) => T, extensionId: string): T =>
  execute('workbench.action.openSettings', extensionSettingsQuery(extensionId));
