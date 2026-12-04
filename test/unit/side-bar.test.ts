import * as assert from 'node:assert/strict';
import { test } from 'node:test';

// side-bar.ts imports vscode, which only exists inside the editor: a stand-in records the commands it is asked to run.
const ran: string[] = [];
const failing = new Set<string>();
const Module = require('node:module');
const load = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === 'vscode') {
    return {
      commands: {
        executeCommand: async (command: string) => {
          ran.push(command);
          if (failing.has(command)) throw new Error(`command '${command}' not found`);
        },
      },
    };
  }
  return load.call(this, request, ...rest);
};
const { restoreSideBar } = require('../../src/side-bar') as typeof import('../../src/side-bar');
Module._load = load;

const restore = async (choice: Parameters<typeof restoreSideBar>[0]) => {
  ran.length = 0;
  await restoreSideBar(choice);
  return [...ran];
};

// The hidden flag comes from the previous session, not from the moment of the click, so the side bar is shown anyway.
test('a hidden snapshot still opens its view', async () => {
  assert.deepEqual(await restore({ view: 'workbench.view.scm', hidden: true }), ['workbench.view.scm']);
});

test("a view snapshot opens that view's container", async () => {
  assert.deepEqual(await restore({ view: 'workbench.view.scm', hidden: false }), ['workbench.view.scm']);
});

test('a view that no longer exists falls back to the Explorer', async () => {
  failing.add('workbench.view.extension.gone');
  try {
    assert.deepEqual(await restore({ view: 'workbench.view.extension.gone', hidden: false }), ['workbench.view.extension.gone', 'workbench.view.explorer']);
  } finally {
    failing.clear();
  }
});

test('no snapshot opens the Explorer', async () => {
  assert.deepEqual(await restore(undefined), ['workbench.view.explorer']);
});
