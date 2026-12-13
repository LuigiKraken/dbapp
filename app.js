// dbapp's window: runs one JS view (a record with the view tag, whose file property names its code)
// and stands in for the parts of Logseq's plugin API the views use. The view to show is in the
// address: #<view title>; without one, the start view of config.toml [views].
//   logseq.DB.datascriptQuery(q, ...inputs)  -> POST /api/q, straight to the graph server (read only)
//   logseq.App.pushState('page', {name})     -> another JS view in this window; any other page opens in Logseq
//   logseq.Editor.getCurrentPage()           -> the JS view shown
//   logseq.UI.showMsg(text, kind)            -> a short message at the bottom
//   logseq.provideStyle({key, style})        -> a <style> in this page
//   jsv.registerFunction(name, fn)           -> handlers for data-on-<event> in the view
// New, only here: dbapp.action(name, args, {redraw}) runs an action of ~/.config/dbapp/actions.toml,
// then shows the view again; with {redraw: false} it does not, and the view redraws itself.
// It resolves to {ok: true, out, err}: the command's stdout and stderr, last 2000 characters each
// (a detached action gives {ok: true} only). On a refused argument or a failed command it shows the
// error and rejects with an Error whose message is the refusal or the command's error output.
// dbapp.refreshViews() reads the list of JS views again (for pushState) without a redraw.
// dbapp.inApp is true. Light or dark follows the system (prefers-color-scheme).

const slot = document.getElementById('slot-dbapp');
const content = slot.querySelector('.jsv-output__content');
const msgBox = document.getElementById('dbapp-msg');

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dbapp': '1' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({ ok: false, error: `${res.status} ${res.statusText}` }));
  if (!out.ok) throw new Error(out.error || out.err || 'failed');
  return out;
}

const config = await (await fetch('/api/config')).json();
const query = async (q, ...inputs) => (await post('/api/q', { query: q, inputs })).result;

// the view records: title, uuid, and their file (absolute, or relative to the home folder)
const VIEWS = `[:find ?t ?u ?f :where [?p :block/tags ?c] [?c :db/ident :${config.views.tag}] [?p :block/title ?t]
  [?p :block/uuid ?u] [?p :${config.views.file} ?fb] [?fb :block/title ?f]]`;
let views = [];
async function readViews() {
  views = ((await query(VIEWS)) ?? []).map(([title, uuid, file]) => ({ title, uuid, file: String(file) }));
}

// theme: the system's light or dark mode
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
dark.addEventListener('change', theme);
theme();

let msgTimer;
function showMsg(text, kind = 'info') {
  msgBox.textContent = String(text);
  msgBox.className = `show ${kind}`;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { msgBox.className = ''; }, kind === 'error' ? 8000 : 3000);
}

const model = new Map();
const jsv = { registerFunction: (name, fn) => model.set(name, fn) };
for (const type of ['click', 'focus', 'blur', 'dblclick', 'keyup', 'keydown', 'change', 'input', 'contextmenu']) {
  slot.addEventListener(type, (e) => {
    const el = e.target.closest(`[data-on-${type}]`);
    if (!el) return;
    const name = el.dataset['on' + type[0].toUpperCase() + type.slice(1)];
    model.get(name)?.({ type, value: el.value, id: el.id, className: el.className, dataset: { ...el.dataset } });
  }, type === 'focus' || type === 'blur');
}

let current = null;
const logseq = {
  provideStyle({ key, style }) {
    let el = document.getElementById(`style-${key}`);
    if (!el) { el = document.createElement('style'); el.id = `style-${key}`; document.head.appendChild(el); }
    el.textContent = style;
  },
  UI: { showMsg },
  App: {
    async pushState(route, params) {
      const name = String(params?.name ?? '');
      const view = views.find((v) => v.title === name || v.uuid === name);
      if (view) { location.hash = encodeURIComponent(view.title); return; }
      try { await post('/api/action', { name: 'open-page', args: { page: name } }); }
      catch (e) { showMsg(`Open in Logseq: ${e.message}`, 'error'); }
    },
  },
  Editor: { getCurrentPage: async () => (current ? { uuid: current.uuid, name: current.title, originalName: current.title } : null) },
  DB: { datascriptQuery: query },
};

window.dbapp = {
  inApp: true,
  actions: config.actions,
  async action(name, args = {}, { redraw = true } = {}) {
    try {
      const out = await post('/api/action', { name, args });
      if (redraw) await show();
      return out;
    } catch (e) { showMsg(`${name}: ${e.message}`, 'error'); throw e; }
  },
  refreshViews: () => readViews(),
};

// a view imports ui.js and data.js by their Logseq address (lsp://logseq.com/external//<absolute path>);
// here they come from /files/<path under the files root>
const root = config.root.replace(/\/$/, '') + '/';
function rewrite(code) {
  return code.replace(/import\((['"])lsp:\/\/logseq\.com\/external\/\/([^'"]+)\1\)/g, (m, q, abs) => {
    const path = '/' + abs.replace(/^\/+/, '');
    if (!path.startsWith(root)) throw new Error(`outside the files root: ${path}`);
    return `import('${new URL('/files/' + path.slice(root.length), location.href)}')`;
  });
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function show() {
  await readViews();
  const start = config.views.start;
  const want = decodeURIComponent(location.hash.slice(1)) || start;
  const view = views.find((v) => v.title === want) ?? views.find((v) => v.title === start) ?? views[0];
  if (!view) { content.textContent = `No records tagged ${config.views.tag} with ${config.views.file}.`; return; }
  current = view;
  document.title = `${view.title} · ${config.title}`;
  const file = view.file.startsWith('/') ? view.file : `${config.home.replace(/\/$/, '')}/${view.file}`;
  if (!file.startsWith(root)) { content.textContent = `Error: ${view.title}: its file is outside the files root.`; return; }
  try {
    const res = await fetch('/files/' + file.slice(root.length), { cache: 'no-store' });
    if (!res.ok) throw new Error(`${view.title}: file not served (${res.status})`);
    model.clear();
    const out = await new AsyncFunction('jsv', 'logseq', 'debug', rewrite(await res.text()))(jsv, logseq, { slotId: 'slot-dbapp', blockUuid: view.uuid, key: 'dbapp' });
    content.innerHTML = String(out);
  } catch (err) {
    content.textContent = `Error: ${err.message}`;
    console.error(err);
  }
}
addEventListener('hashchange', show);
await show();
