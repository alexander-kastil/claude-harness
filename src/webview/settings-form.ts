// The Form tab of the global settings.json: every property the settings schema defines, set or not, with its description. Simple
// properties are edited in place and each change writes one key through the host; properties another page edits link there; the rest
// show their JSON. The host classifies the rows (src/settings-form.ts); this module only draws them and sends the writes.
import type { Detail, SettingsForm, SettingsFormRow, SettingsLink } from '../shared/messages';
import { showPage, state, vscode } from './core';
import { el, icon, iconBtn, stateTag, tag } from './dom';
import { showKindPage } from './kind-page';

type FormUi = NonNullable<typeof state.settingsForm>;
type Parsed = { value: unknown; error?: undefined } | { error: string; value?: undefined };

const LINKS: Record<SettingsLink, [label: string, glyph: string, go: () => void]> = {
  permissions: ['Permissions', 'shield', () => showPage('permissions', undefined)],
  statusLine: ['Status line', 'layout-statusbar', () => showPage('statusline', undefined)],
  plugins: ['Plugins', 'extensions', () => showKindPage('plugin', 'global')],
  marketplaces: ['Marketplaces', 'package', () => showPage('marketplaces', undefined)],
  envVars: ['Environment variables', 'symbol-variable', () => showPage('env-vars', undefined)],
};

const ui = (): FormUi => (state.settingsForm ||= { query: '', definedOnly: false, open: [] });

const json = (v: unknown) => JSON.stringify(v, null, 2);
const short = (v: unknown): string => {
  if (v === undefined) return '';
  if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? 'item' : 'items'}`;
  if (v && typeof v === 'object') {
    const n = Object.keys(v).length;
    return `${n} ${n === 1 ? 'key' : 'keys'}`;
  }
  return String(v);
};
const asText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

// The detail on screen, so a write names its file.
let current: Detail & { form: SettingsForm };

const write = (key: string, value: unknown) => {
  ui().inputError = undefined;
  vscode.postMessage({ type: 'settingsWrite', id: current.asset.id, key, value });
};
const remove = (key: string) => {
  ui().inputError = undefined;
  vscode.postMessage({ type: 'settingsWrite', id: current.asset.id, key, remove: true });
};

const matches = (row: SettingsFormRow, q: string): boolean => !q || row.key.toLowerCase().includes(q) || row.description.toLowerCase().includes(q) || (row.children ?? []).some(c => matches(c, q));

const onEnter = (input: HTMLElement, run: () => void) =>
  input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run();
    }
  });

// One line of text that writes on Enter or when it loses focus, never on each key.
function commitInput(row: SettingsFormRow, attrs: Record<string, unknown>, parse: (raw: string) => Parsed): HTMLInputElement {
  const input = el('input', { 'data-sf-key': row.key, spellcheck: false, 'aria-label': row.key, ...attrs }) as HTMLInputElement;
  const commit = () => {
    const raw = input.value.trim();
    if (raw === (row.defined ? asText(row.value) : '')) return;
    if (!raw) {
      if (row.defined) remove(row.key);
      return;
    }
    const parsed = parse(raw);
    if (parsed.error !== undefined) {
      ui().inputError = { key: row.key, message: parsed.error };
      paint();
      return;
    }
    write(row.key, parsed.value);
  };
  onEnter(input, commit);
  input.addEventListener('change', commit);
  return input;
}

const number =
  (row: SettingsFormRow) =>
  (raw: string): Parsed => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return { error: `${row.key} takes a number.` };
    if (row.control === 'integer' && !Number.isInteger(n)) return { error: `${row.key} takes a whole number.` };
    if (row.minimum !== undefined && n < row.minimum) return { error: `${row.key} is at least ${row.minimum}.` };
    if (row.maximum !== undefined && n > row.maximum) return { error: `${row.key} is at most ${row.maximum}.` };
    return { value: n };
  };

function listControl(row: SettingsFormRow): HTMLElement {
  const items = Array.isArray(row.value) ? row.value.map(asText) : [];
  const field = el('input', { type: 'text', className: 'permissions-input', placeholder: 'A value', 'aria-label': `New ${row.key} entry`, 'data-sf-key': `${row.key}+`, spellcheck: false }) as HTMLInputElement;
  const add = () => {
    const v = field.value.trim();
    if (v && !items.includes(v)) write(row.key, [...items, v]);
  };
  onEnter(field, add);
  return el(
    'div',
    { className: 'sf-list' },
    items.map(v =>
      el(
        'div',
        { className: 'permissions-row' },
        el('code', { className: 'permissions-rule', title: v }, v),
        iconBtn('trash', `Remove\nTakes ${v} out of ${row.key}.`, () => (items.length === 1 ? remove(row.key) : write(row.key, items.filter(x => x !== v))), undefined)
      )
    ),
    el('div', { className: 'permissions-add' }, field, el('button', { type: 'button', className: 'primary', title: `Add\nAdds the value to ${row.key}.`, onclick: add }, icon('add'), 'Add'))
  );
}

function enumControl(row: SettingsFormRow): HTMLElement {
  const options = [...(row.options ?? [])];
  // A value the schema does not list still shows as the current one, instead of reading as Not set.
  if (row.defined && typeof row.value === 'string' && !options.includes(row.value)) options.push(row.value);
  if (options.length <= 6)
    return el(
      'div',
      { className: 'view-tabs sf-chips', role: 'group', 'aria-label': row.key },
      options.map(o =>
        el(
          'button',
          { type: 'button', className: `view-tab${row.defined && o === row.value ? ' active' : ''}`, 'aria-pressed': o === row.value ? 'true' : 'false', 'data-sf-key': `${row.key}=${o}`, onclick: () => o !== row.value && write(row.key, o) },
          el('span', {}, o)
        )
      )
    );
  return el(
    'select',
    {
      'aria-label': row.key,
      'data-sf-key': row.key,
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        if (v) write(row.key, v);
        else remove(row.key);
      },
    },
    el('option', { value: '', selected: !row.defined }, row.default !== undefined ? `Not set (${short(row.default)})` : 'Not set'),
    options.map(o => el('option', { value: o, selected: row.defined && o === row.value }, o))
  );
}

function control(row: SettingsFormRow): HTMLElement | null {
  const effective = row.defined ? row.value : row.default;
  const placeholder = row.default !== undefined ? short(row.default) : '';
  switch (row.control) {
    case 'boolean':
      return el('input', { type: 'checkbox', role: 'switch', checked: effective === true, 'aria-label': row.key, 'data-sf-key': row.key, onchange: (e: Event) => write(row.key, (e.target as HTMLInputElement).checked) });
    case 'enum':
      return enumControl(row);
    case 'string': {
      const list = row.options ? `sf-opts-${row.key.replace(/\W/g, '-')}` : undefined;
      return el(
        'span',
        { className: 'sf-text' },
        commitInput(row, { type: 'text', className: 'permissions-input', value: row.defined ? asText(row.value) : '', placeholder, list }, raw => ({ value: raw })),
        list ? el('datalist', { id: list }, (row.options ?? []).map(o => el('option', { value: o }))) : null
      );
    }
    case 'number':
    case 'integer':
      return commitInput(row, { type: 'text', inputMode: 'decimal', className: 'permissions-input sf-number', value: row.defined ? asText(row.value) : '', placeholder }, number(row));
    case 'stringList':
      return listControl(row);
    case 'link': {
      if (!row.link) return null;
      const [label, glyph, go] = LINKS[row.link];
      return el(
        'span',
        { className: 'sf-link' },
        row.defined ? el('span', { className: 'sf-muted' }, short(row.value)) : null,
        el('button', { type: 'button', className: 'link', title: `Open ${label}\nThis property is edited on the ${label} page.`, onclick: go }, icon(glyph), `Open ${label}`)
      );
    }
    default:
      return row.defined ? el('pre', { className: 'md-pre sf-json', tabindex: '0' }, el('code', {}, json(row.value))) : null;
  }
}

const editable = (row: SettingsFormRow) => !['link', 'readonlyJson', 'group'].includes(row.control);

function errorOf(row: SettingsFormRow): string | undefined {
  const input = ui().inputError;
  if (input?.key === row.key) return input.message;
  const host = current.form.writeError;
  return host?.key === row.key ? host.message : undefined;
}

function rowNode(row: SettingsFormRow): HTMLElement {
  const error = errorOf(row);
  const head = el(
    'div',
    { className: 'sf-head' },
    el('code', { className: 'sf-key' }, row.key),
    row.deprecated ? stateTag('deprecated', 'warn', 'Deprecated\nThe schema marks this property as deprecated; its description names what replaces it.') : null,
    row.control === 'readonlyJson' && row.description ? tag('read only', 'Read only\nThe form does not edit this shape; change it in the JSON tab.') : null,
    el('span', { className: 'dv-spacer' }),
    row.defined && editable(row) ? iconBtn('discard', `Remove\nTakes ${row.key} out of the file, so Claude Code uses its default.`, () => remove(row.key), undefined) : null
  );
  if (row.control === 'group') {
    const q = ui().query.trim().toLowerCase();
    const details = el(
      'details',
      { className: 'sf-group', open: ui().open.includes(row.key) || !!q },
      el('summary', {}, head),
      row.description ? el('div', { className: 'sf-desc' }, row.description) : null,
      el('div', { className: 'sf-children' }, (row.children ?? []).filter(c => !q || matches(c, q) || row.key.toLowerCase().includes(q)).map(rowNode))
    ) as HTMLDetailsElement;
    details.addEventListener('toggle', () => {
      const s = ui();
      s.open = details.open ? [...new Set([...s.open, row.key])] : s.open.filter(k => k !== row.key);
    });
    return el('div', { className: 'sf-row', 'data-row': row.key }, details);
  }
  const def = row.default !== undefined && row.control !== 'boolean' ? el('span', { className: 'sf-muted' }, `Default: ${short(row.default)}`) : null;
  return el(
    'div',
    { className: `sf-row${row.defined ? ' set' : ''}`, 'data-row': row.key },
    head,
    row.description ? el('div', { className: 'sf-desc' }, row.description) : null,
    el('div', { className: 'sf-control' }, control(row), def),
    error ? el('div', { className: 'sf-error', role: 'alert' }, error) : null
  );
}

function section(label: string, glyph: string, rows: SettingsFormRow[]): HTMLElement | null {
  if (!rows.length) return null;
  return el('section', { className: 'sf-section', 'aria-label': label }, el('div', { className: 'group-label permissions-label' }, icon(glyph), el('span', {}, label), el('span', { className: 'tab-count' }, rows.length)), rows.map(rowNode));
}

function sections(): HTMLElement[] {
  const f = current.form;
  const q = ui().query.trim().toLowerCase();
  // Only set narrows the editable properties; the links to other pages stay, since they are how those pages are reached.
  const linked = f.rows.filter(r => r.control === 'link' && matches(r, q));
  const rest = f.rows.filter(r => r.control !== 'link' && matches(r, q) && (!ui().definedOnly || r.defined));
  const parts = [
    section('Set', 'check', rest.filter(r => r.defined)),
    section('Not set', 'circle-large-outline', rest.filter(r => !r.defined)),
    section('Edited on another page', 'link-external', linked),
  ].filter((p): p is HTMLElement => !!p);
  return parts.length ? parts : [el('div', { className: 'sf-muted sf-empty' }, 'No property matches.')];
}

// The element the sections are drawn into, so the search redraws them without losing its focus.
let host: HTMLElement | undefined;

function paint() {
  if (host?.isConnected) host.replaceChildren(...sections());
}

/** The body of the Form tab. */
export function settingsFormBody(d: Detail & { form: SettingsForm }): HTMLElement {
  current = d;
  const f = d.form;
  const s = ui();
  const search = el('input', {
    type: 'search',
    placeholder: 'Search properties',
    'aria-label': 'Search properties',
    value: s.query,
    'data-sf-key': '__search',
    oninput: (e: Event) => {
      s.query = (e.target as HTMLInputElement).value;
      paint();
    },
  });
  const only = el(
    'label',
    { className: 'sf-only', title: 'Only set\nOn: shows only the properties the file defines. Off: shows every property.' },
    el('input', {
      type: 'checkbox',
      role: 'switch',
      checked: s.definedOnly,
      'data-sf-key': '__only',
      onchange: (e: Event) => {
        s.definedOnly = (e.target as HTMLInputElement).checked;
        paint();
      },
    }),
    el('span', {}, 'Only set')
  );
  const bar = el('div', { className: 'sf-bar' }, el('div', { className: 'overview-search sf-search' }, search), only);
  const sectionsHost = el('div', { className: 'sf-sections' }) as HTMLElement;
  host = sectionsHost;
  const card = el('section', { className: 'dv-card sf-card' }, bar, f.error ? el('div', { className: 'sf-muted sf-empty' }, `${f.error} Fix it in the JSON tab.`) : sectionsHost) as HTMLElement;
  card.addEventListener('focusin', (e: FocusEvent) => {
    const key = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-sf-key]')?.dataset.sfKey;
    if (key) s.focus = key;
  });
  if (!f.error) sectionsHost.replaceChildren(...sections());
  // A refresh redraws the page: the control that had focus gets it back.
  const focus = s.focus;
  if (focus)
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (card.querySelector(`[data-sf-key="${CSS.escape(focus)}"]`) as HTMLElement | null)?.focus();
    });
  return card;
}
