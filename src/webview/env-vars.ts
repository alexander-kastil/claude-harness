// The Environment variables page: the env block of the global settings.json beside every variable Claude Code documents, with
// its purpose. A value is written on Enter or when its field loses focus; secrets arrive masked and are shown on request. The
// host reads the catalog and the file (src/env-vars.ts); this module draws the rows and sends the writes.
import type { EnvVarRow, EnvVarsData } from '../shared/messages';
import { command, state, vscode } from './core';
import { countHead, el, icon, iconBtn, plural, stateTag, tag } from './dom';
import { renderMain } from './main';

type PageUi = NonNullable<typeof state.envVarsPage>;

const ui = (): PageUi => (state.envVarsPage ||= { query: '', definedOnly: false, revealed: {} });

const MASK = '••••••••';

export const askEnvVars = () => vscode.postMessage({ type: 'envVarsRead' });

const write = (name: string, value: string) => {
  ui().inputError = undefined;
  vscode.postMessage({ type: 'envVarsWrite', name, value });
};
const remove = (name: string) => {
  ui().inputError = undefined;
  delete ui().revealed[name];
  vscode.postMessage({ type: 'envVarsWrite', name, remove: true });
};

/** The host's answers: the page's data, or one secret's values in clear. */
export function onEnvVarsMessage(m: { type: 'envVarsData'; data: EnvVarsData } | { type: 'envVarsRevealed'; name: string; file?: string; env?: string }) {
  if (m.type === 'envVarsData') state.envVarsData = m.data;
  else ui().revealed[m.name] = { file: m.file, env: m.env };
  if (state.page === 'env-vars' && !state.detail) renderMain();
}

const onEnter = (input: HTMLElement, run: () => void) =>
  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run();
    }
  });

const isSet = (r: EnvVarRow) => r.file !== undefined || r.env !== undefined;
const matches = (r: EnvVarRow, q: string) => !q || r.name.toLowerCase().includes(q) || (r.purpose ?? '').toLowerCase().includes(q);

// A value of a secret is shown only once the page asked for it in clear.
const shown = (r: EnvVarRow, where: 'file' | 'env') => (r.secret ? ui().revealed[r.name]?.[where] : r[where]);

function valueField(r: EnvVarRow): HTMLElement | null {
  const locked = r.ignored || r.deprecated;
  if (r.file === undefined && locked) return null;
  if (r.file !== undefined && r.secret && shown(r, 'file') === undefined) return el('code', { className: 'permissions-rule env-masked' }, MASK);
  const current = r.file === undefined ? '' : shown(r, 'file') ?? r.file;
  const input = el('input', {
    type: 'text',
    className: 'permissions-input',
    value: current,
    placeholder: r.file === undefined ? 'Value' : '',
    'aria-label': `Value of ${r.name}`,
    'data-env-key': r.name,
    spellcheck: false,
    readOnly: locked,
  }) as HTMLInputElement;
  const commit = () => {
    if (locked || input.value === current) return;
    if (input.value === '' && r.file !== undefined) remove(r.name);
    else if (input.value !== '') write(r.name, input.value);
  };
  onEnter(input, commit);
  input.addEventListener('change', commit);
  return input;
}

function rowNode(r: EnvVarRow): HTMLElement {
  const page = ui();
  const error = (page.inputError?.name === r.name && page.inputError.message) || (state.envVarsData?.writeError?.name === r.name && state.envVarsData.writeError.message) || undefined;
  const envShown = r.env === undefined ? undefined : shown(r, 'env') ?? r.env;
  const head = el(
    'div',
    { className: 'sf-head' },
    el('code', { className: 'sf-key' }, r.name),
    r.secret ? tag('secret', 'Secret\nIts value is a key, a token or a password: it stays masked until you show it.') : null,
    r.ignored ? stateTag('launch only', 'warn', 'Launch only\nClaude Code ignores it in settings files; set it in the environment that launches Claude Code.') : null,
    r.deprecated ? stateTag('deprecated', 'warn', 'Deprecated\nThe documentation says it was removed, is deprecated or has no effect.') : null,
    r.documented ? null : tag('not documented', 'Not documented\nClaude Code does not document this variable; a tool you run may still read it.'),
    r.file !== undefined && r.ignored ? stateTag('no effect', 'fail', 'No effect\nClaude Code ignores this variable in settings.json; remove it and set it where Claude Code is launched.') : null,
    el('span', { className: 'dv-spacer' }),
    r.secret && isSet(r) && !page.revealed[r.name] ? iconBtn('eye', `Show\nShows the value of ${r.name} in clear.`, () => vscode.postMessage({ type: 'envVarsReveal', name: r.name }), undefined) : null,
    r.file === undefined ? null : iconBtn('discard', `Remove\nTakes ${r.name} out of the env block of settings.json.`, () => remove(r.name), undefined)
  );
  const field = valueField(r);
  return el(
    'div',
    { className: `sf-row${r.file === undefined ? '' : ' set'}`, 'data-env': r.name },
    head,
    r.purpose ? el('div', { className: 'sf-desc' }, r.purpose) : null,
    field ? el('div', { className: 'sf-control' }, field, r.file === undefined ? null : el('span', { className: 'sf-muted' }, 'settings.json')) : null,
    envShown === undefined
      ? null
      : el('div', { className: 'sf-control env-from' }, el('code', { className: 'permissions-rule', 'data-env-value': r.name }, envShown), el('span', { className: 'sf-muted' }, r.file === undefined ? 'VS Code environment' : 'VS Code environment, replaced by settings.json')),
    error ? el('div', { className: 'sf-error', role: 'alert' }, error) : null
  );
}

function section(label: string, glyph: string, rows: EnvVarRow[]): HTMLElement | null {
  if (!rows.length) return null;
  return el('section', { className: 'sf-section', 'aria-label': label }, el('div', { className: 'group-label permissions-label' }, icon(glyph), el('span', {}, label), el('span', { className: 'tab-count' }, rows.length)), rows.map(rowNode));
}

function sections(data: EnvVarsData): HTMLElement[] {
  const page = ui();
  const q = page.query.trim().toLowerCase();
  const rows = data.rows.filter(r => matches(r, q));
  const parts = [section('Set', 'check', rows.filter(isSet)), page.definedOnly ? null : section('Documented', 'book', rows.filter(r => !isSet(r)))].filter((p): p is HTMLElement => !!p);
  return parts.length ? parts : [el('div', { className: 'sf-muted sf-empty' }, 'No variable matches.')];
}

// The element the sections are drawn into, so the search redraws them without losing its focus.
let host: HTMLElement | undefined;
const paint = () => {
  if (host?.isConnected && state.envVarsData) host.replaceChildren(...sections(state.envVarsData));
};

function addRow(): HTMLElement {
  const name = el('input', { type: 'text', className: 'permissions-input', placeholder: 'NAME', 'aria-label': 'New variable name', 'data-env-key': '+name', spellcheck: false }) as HTMLInputElement;
  const value = el('input', { type: 'text', className: 'permissions-input', placeholder: 'value', 'aria-label': 'New variable value', 'data-env-key': '+value', spellcheck: false }) as HTMLInputElement;
  const add = () => {
    const n = name.value.trim();
    if (!/^[A-Za-z_]\w*$/.test(n)) {
      ui().inputError = { name: '+', message: `"${n}" is not a variable name: letters, digits and _ only, not starting with a digit.` };
      renderMain();
      return;
    }
    write(n, value.value);
  };
  onEnter(name, add);
  onEnter(value, add);
  const error = ui().inputError?.name === '+' ? ui().inputError?.message : undefined;
  return el(
    'div',
    { className: 'env-add' },
    el('div', { className: 'permissions-add' }, name, value, el('button', { type: 'button', className: 'primary', title: 'Add\nAdds the variable to the env block of settings.json.', onclick: add }, icon('add'), 'Add')),
    error ? el('div', { className: 'sf-error', role: 'alert' }, error) : null
  );
}

export function renderEnvVars(): HTMLElement {
  const data = state.envVarsData;
  const page = ui();
  const set = data ? data.rows.filter(r => r.file !== undefined).length : 0;
  const head = countHead(
    'symbol-variable',
    'Environment variables',
    data ? `${plural(set, 'variable')} in settings.json` : 'Reading...',
    iconBtn('book', 'Documentation\nOpens the environment variables page of the official Claude Code documentation.', () => command('openDocs', { target: 'envVars' }), undefined),
    iconBtn('refresh', 'Reload', askEnvVars, undefined)
  );
  if (!data) return el('section', { className: 'main env-vars-page' }, head, el('div', { className: 'main-body' }, el('div', { className: 'empty flush' }, 'Reading the settings...')));
  const fileLine = el(
    'div',
    { className: 'permissions-line permissions-file' },
    tag(data.exists ? 'on disk' : 'not created yet', data.exists ? 'The file exists.' : 'The first change creates the file.'),
    el('span', { className: 'permissions-path', title: data.file }, data.file)
  );
  if (data.error) return el('section', { className: 'main env-vars-page' }, head, el('div', { className: 'main-body' }, fileLine, el('div', { className: 'sf-muted sf-empty' }, `${data.error} Fix it in the JSON tab of settings.json.`)));
  const search = el('input', {
    type: 'search',
    placeholder: 'Search variables',
    'aria-label': 'Search variables',
    value: page.query,
    oninput: (e: Event) => {
      page.query = (e.target as HTMLInputElement).value;
      paint();
    },
  });
  const only = el(
    'label',
    { className: 'sf-only', title: 'Only set\nOn: shows only the variables settings.json or the VS Code environment sets. Off: shows every documented variable too.' },
    el('input', {
      type: 'checkbox',
      role: 'switch',
      checked: page.definedOnly,
      onchange: (e: Event) => {
        page.definedOnly = (e.target as HTMLInputElement).checked;
        paint();
      },
    }),
    el('span', {}, 'Only set')
  );
  const sectionsHost = el('div', { className: 'sf-sections' }) as HTMLElement;
  host = sectionsHost;
  sectionsHost.replaceChildren(...sections(data));
  const card = el('section', { className: 'dv-card sf-card' }, el('div', { className: 'sf-bar' }, el('div', { className: 'overview-search sf-search' }, search), only), sectionsHost) as HTMLElement;
  card.addEventListener('focusin', (e: FocusEvent) => {
    const key = (e.target as HTMLElement | null)?.closest('[data-env-key]')?.getAttribute('data-env-key');
    if (key) page.focus = key;
  });
  // A refresh redraws the page: the field that had focus gets it back.
  const focus = page.focus;
  if (focus)
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (card.querySelector(`[data-env-key="${CSS.escape(focus)}"]`) as HTMLElement | null)?.focus();
    });
  return el('section', { className: 'main env-vars-page' }, head, el('div', { className: 'main-body' }, fileLine, addRow(), card));
}

/** The nav row under Settings of the global scope, beside Permissions. */
export function envVarsNavRow(treeItem: (node: HTMLElement, key: string, level: number) => HTMLElement, level: number, go: () => void): HTMLElement {
  const selected = !state.detail && state.page === 'env-vars';
  return treeItem(
    el('div', { className: `row${selected ? ' selected' : ''}`, title: 'Environment variables\nThe env block of your settings.json beside every variable Claude Code documents.', onclick: go }, icon('symbol-variable'), el('span', { className: 'name' }, 'Environment variables')),
    'e|env-vars',
    level
  );
}
