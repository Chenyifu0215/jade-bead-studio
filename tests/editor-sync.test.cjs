// Run with node tests/editor-sync.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../static/index.html'), 'utf8');
const modules = [...html.matchAll(/<script src="(\.\/js\/[^"]+)"/g)].map(m => fs.readFileSync(path.join(__dirname, '../static', m[1]), 'utf8')).join('\n');
const beforeEvents = modules.slice(0, modules.indexOf('// ==================== GLOBAL EVENTS'));

// Run the page's actual pointer handlers, storage and sync code without rendering a DOM.
function editor(storage = new Map(), loggedIn = true) {
  const timers = new Map();
  const canvas = { setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const badge = {};
  const controls = { 'bead-canvas': canvas, 'ed-save-badge': badge, 'm-cancel': {}, 'm-ok': {},
    'ed-pal-switch': {}, 'ed-color-search': {}, 'save-warning': { classList: { toggle(_, hidden) { this.hidden = hidden; } } } };
  const context = {
    window: { DXJ_API_BASE: '/api' },
    document: { getElementById: id => controls[id] },
    localStorage: { get length() { return storage.size; }, key: i => [...storage.keys()][i], getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  };
  vm.runInNewContext(beforeEvents + `
    window.requestDraw = drawEditorCanvas;
    window.paintFrame = paintEditorFrame;
    renderProjectThumb = renderEditorSwatches = closeModal = () => {};
    updateSoundUI = updateAuthHeaderUI = navigate = applyTheme = () => {};
    openModal = (_, mount) => mount();
    drawEditorCanvas = updateEditorSideStats = showToast = () => {};
    const p = getProject('sample_qinghua') || APP.projects[0];
    initEditorState(p.id);
    setupCanvasInteractions(p);
    Object.assign(window, { APP, DB_API, p, saveProjects, getProject, previewPaletteSwitch, EditorCore,
      transformCanvas, initEditorState, undoEditor, redoEditor, setColorCompleted, computeProjectStats, Workspace, refreshFromStorage,
      openSharePreviewModal, handleImportJson, renderConverter, runImageQuantization, startImageLoad });
  })();`, context);
  const { APP, DB_API: api, p, saveProjects, getProject } = context.window;
  if (loggedIn) api.auth = { token: 'test', user: { id: 'test' } };
  const requests = [];
  context.fetch = async (url, options) => {
    if (url === '/api/user/prefs') return { ok: true, json: async () => ({}) };
    assert.equal(url, '/api/projects/batch-sync');
    const data = JSON.parse(options.body);
    return new Promise((resolve, reject) => requests.push({
      data, reject, reply: () => resolve({ ok: true, json: async () => data })
    }));
  };
  function down(x) {
    canvas.onpointerdown({ clientX: x * APP.editor.zoom + 1, clientY: 1, pointerId: 1, button: 0 });
  }
  function paint(x) { down(x); canvas.onpointerup(); }
  function flush() {
    assert.deepEqual([...timers.values()], [650]);
    const [fn] = timers.keys();
    timers.clear();
    return fn();
  }
  return { ...context.window, context, controls, storage, requests, timers, p, api, badge, saveProjects, down, paint, flush,
    up: canvas.onpointerup, cancel: canvas.onpointercancel, current: () => getProject(p.id) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('automatic sync retains editor bindings and subsequent edits survive reload', async () => {
  const e = editor();
  const settings = e.p.settings;
  e.paint(0);
  const first = e.flush();
  await tick();
  e.requests[0].reply();
  await first;
  assert.equal(e.current(), e.p);
  assert.equal(e.current().settings, settings);
  e.paint(1);
  const second = e.flush();
  await tick();
  assert.deepEqual(e.requests[1].data.projects[0].cells.slice(0, 2), ['gf_01', 'gf_01']);
  e.requests[1].reply();
  await second;
  assert.equal(editor(e.storage).current().cells[1], 'gf_01');
});

test('a response during a stroke cannot erase the unsaved first bead', async () => {
  const e = editor();
  const pending = e.api.syncAll();
  await tick();
  e.down(0);
  e.requests[0].reply();
  await pending;
  assert.equal(e.current().cells[0], 'gf_01');
  e.up();
  assert.equal(editor(e.storage).current().cells[0], 'gf_01');
});

test('a canceled touch finishes the stroke and unblocks sync', async () => {
  const e = editor();
  e.down(0);
  assert.equal(await e.api.syncAll(), null);
  e.cancel();
  const pending = e.flush();
  await tick();
  assert.equal(e.requests[0].data.projects[0].cells[0], 'gf_01');
  e.requests[0].reply();
  await pending;
  assert.equal(e.badge.textContent, '已同步 · 云端数据库');
});

test('manual and automatic sync serialize, debounce, and send the latest edits', async () => {
  const e = editor();
  const manual = e.api.syncAll();
  await tick();
  e.paint(0);
  e.paint(1);
  e.p.settings.showGrid = false;
  e.saveProjects();
  const auto = e.flush();
  await tick();
  assert.equal(e.requests.length, 1);
  e.requests[0].reply();
  await manual;
  await tick();
  const latest = e.requests[1].data.projects[0];
  assert.deepEqual(latest.cells.slice(0, 2), ['gf_01', 'gf_01']);
  assert.equal(latest.settings.showGrid, false);
  e.requests[1].reply();
  await auto;
});

test('failed sync does not block the next attempt or discard local changes', async () => {
  const e = editor();
  e.paint(0);
  const first = e.flush();
  await tick();
  e.requests[0].reject(new Error('offline'));
  await first;
  assert.equal(e.badge.textContent, '已保存 · 本地');
  e.paint(1);
  const next = e.flush();
  await tick();
  assert.deepEqual(e.requests[1].data.projects[0].cells.slice(0, 2), ['gf_01', 'gf_01']);
  e.requests[1].reply();
  await next;
});

test('guest editing persists locally without scheduling requests', () => {
  const e = editor(new Map(), false);
  e.paint(0);
  assert.equal(e.timers.size, 0);
  assert.equal(editor(e.storage, false).current().cells[0], 'gf_01');
});

test('a stale response and superseded timer cannot mark a newer drawing synced', async () => {
  const e = editor();
  e.paint(0);
  const first = e.flush();
  await tick();
  e.paint(1);
  const queued = e.flush();
  e.paint(2);
  e.requests[0].reply();
  await Promise.all([first, queued]);
  assert.equal(e.requests.length, 1);
  assert.equal(e.badge.textContent, '正在同步数据库...');
  assert.equal(editor(e.storage).current().cells[2], 'gf_01');
  const last = e.flush();
  await tick();
  assert.deepEqual(e.requests[1].data.projects[0].cells.slice(0, 3), ['gf_01', 'gf_01', 'gf_01']);
  e.requests[1].reply();
  await last;
  assert.equal(e.badge.textContent, '已同步 · 云端数据库');
});

test('an unchanged drawing can receive a newer server version without losing bindings', async () => {
  const e = editor();
  const pending = e.api.syncAll();
  await tick();
  const remote = e.requests[0].data.projects[0];
  remote.updatedAt += 1000;
  remote.cells[0] = 'gf_07';
  remote.settings.showGrid = false;
  e.requests[0].reply();
  await pending;
  assert.equal(e.p.cells[0], 'gf_07');
  assert.equal(e.p.settings.showGrid, false);
  e.paint(1);
  const reloaded = editor(e.storage).current();
  assert.equal(reloaded.cells[0], 'gf_07');
  assert.equal(reloaded.cells[1], 'gf_01');
});

test('palette preview, cancel, commit, undo and redo keep all 333 beads', () => {
  const e = editor(new Map(), false);
  const original = e.p.cells.slice();
  e.previewPaletteSwitch(e.p, 'pal_standard');
  e.controls['m-cancel'].onclick();
  assert.equal(e.p.paletteId, 'pal_guofeng');
  assert.deepEqual(e.p.cells, original);
  e.previewPaletteSwitch(e.p, 'pal_standard');
  e.controls['m-ok'].onclick();
  assert.equal(e.computeProjectStats(e.p).used, 333);
  assert.ok(e.p.cells.every((cid, i) => original[i] ? cid.startsWith('st_') : cid === null));
  const mapped = e.p.cells.slice();
  e.undoEditor();
  assert.deepEqual(e.p.cells, original);
  assert.equal(e.p.paletteId, 'pal_guofeng');
  e.redoEditor();
  assert.deepEqual(e.p.cells, mapped);
  assert.equal(editor(e.storage).current().paletteId, 'pal_standard');
});

test('only valid enabled targets match, and merged colors require all contributors done', () => {
  const { EditorCore: core } = editor();
  const source = { colors: [{ id: 'a', hex: '#ffffff' }, { id: 'b', hex: '#eeeeee' }] };
  const target = { colors: [{ id: 'off', enabled: false, hex: '#ffffff' }] };
  const p = { cells: ['a', 'b', null] };
  assert.throws(() => core.matchPalette(p, source, target));
  target.colors.push({ id: 'white', enabled: true, hex: '#fffffe' }, { id: 'black', enabled: true, hex: '#000000' });
  const plan = core.matchPalette(p, source, target);
  assert.deepEqual([...plan.cells], ['white', 'white', null]);
  assert.equal(core.mapProgress(plan.mapping, { a: true }).white, undefined);
  assert.equal(core.mapProgress(plan.mapping, { a: true, b: true }).white, true);
  assert.throws(() => core.matchPalette({ cells: ['missing'] }, source, target));
});

test('rotation of a non-square canvas restores dimensions and cells', () => {
  const e = editor(new Map(), false);
  const original = Array.from({ length: 24 }, (_, i) => i);
  Object.assign(e.p, { width: 4, height: 6, cells: original.slice() });
  e.initEditorState(e.p.id);
  e.transformCanvas(e.p, 'rot90');
  assert.deepEqual([e.p.width, e.p.height, e.p.cells[5]], [6, 4, 0]);
  e.undoEditor();
  assert.deepEqual([e.p.width, e.p.height], [4, 6]);
  assert.deepEqual([...e.p.cells], original);
  e.redoEditor();
  assert.deepEqual([e.p.width, e.p.height, e.p.cells[5]], [6, 4, 0]);
});

test('progress persists and automatic sync sends just the changed project', async () => {
  const e = editor();
  const initial = e.api.syncAll();
  await tick();
  e.requests[0].reply();
  await initial;
  e.setColorCompleted(e.p, 'gf_01', true);
  assert.equal(editor(e.storage).current().completedColors.gf_01, true);
  const pending = e.flush();
  await tick();
  const body = e.requests[1].data;
  assert.equal(body.incremental, true);
  assert.deepEqual(body.projects.map(p => p.id), [e.p.id]);
  assert.equal(body.projects[0].completedColors.gf_01, true);
  assert.equal(body.palettes.length, 0);
  e.requests[1].reply();
  await pending;
  assert.equal(e.APP.projects.length, 4);
  e.setColorCompleted(e.p, 'gf_01', false);
  assert.equal(editor(e.storage).current().completedColors.gf_01, undefined);
});

test('switching users restores each workspace and ignores late responses', async () => {
  const e = editor(new Map(), false);
  const auth = id => ({ user: { id }, token: id });
  e.paint(0);
  e.api.saveAuth(auth('a'));
  assert.equal(e.current().cells[0], null);
  e.current().name = 'A only';
  e.saveProjects();
  const first = e.flush();
  await tick();
  e.api.saveAuth(auth('b'));
  e.requests[0].reply();
  await first;
  assert.notEqual(e.current().name, 'A only');
  e.api.saveAuth(auth('a'));
  assert.equal(e.current().name, 'A only');
  e.api.saveAuth(null);
  assert.equal(e.current().cells[0], 'gf_01');
  assert.notEqual(e.current().name, 'A only');
});

test('quota failures show a warning, and restoring backup creates independent copies', () => {
  const e = editor(new Map(), false);
  e.storage.set = () => { throw new Error('quota'); };
  e.paint(0);
  assert.equal(e.controls['save-warning'].classList.hidden, false);
  assert.match(e.badge.textContent, /失败/);
  const data = JSON.parse(JSON.stringify({ version: 1, projects: e.APP.projects, palettes: e.APP.palettes }));
  data.palettes[0].colors[0].hex = '#112233';
  const restored = e.Workspace.restore(data, e.APP.palettes);
  assert.equal(restored.projects.length, 4);
  assert.equal(restored.palettes.length, 1);
  assert.notEqual(restored.projects[0].id, e.p.id);
  assert.equal(restored.projects[0].paletteId, restored.palettes[0].id);
  assert.equal(restored.projects[0].cells[0], 'gf_01');
  data.projects[0].cells.pop();
  assert.throws(() => e.Workspace.restore(data, []));
});

test('repeated draws coalesce and a zoomed 200x200 board clips offscreen cells', () => {
  const e = editor();
  Object.assign(e.p, { width: 200, height: 200, cells: Array(40000).fill(null) });
  Object.assign(e.APP.editor, { zoom: 20, panX: -100, panY: -100 });
  e.p.settings.showCoords = false;
  let frames = 0, fills = 0, next;
  e.context.requestAnimationFrame = fn => { frames++; next = fn; };
  const ctx = new Proxy({ fillRect() { fills++; } }, { get: (o, k) => o[k] || (() => {}) });
  Object.assign(e.controls['bead-canvas'], { width: 200, height: 200, getContext: () => ctx });
  for (let i = 0; i < 20; i++) e.requestDraw();
  assert.equal(frames, 1);
  next();
  assert.equal(fills, 145); // 12x12 visible and margin cells plus the board background
});

test('standalone and hosted entry scripts both open the home page and editor', () => {
  for (const base of ['', '/api']) {
    const nodes = new Map();
    const ctx = new Proxy({}, { get: (o, k) => o[k] || (() => {}) });
    const element = () => ({
      classList: { add() {}, remove() {}, toggle() {} },
      getContext: () => ctx, querySelectorAll: () => [], setAttribute() {}, style: {},
      width: 240, height: 240, value: ''
    });
    const get = id => {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    };
    const sandbox = vm.createContext({
      window: { DXJ_API_BASE: base, location: { search: '' }, addEventListener() {} },
      document: { ...element(), getElementById: get, documentElement: element(), addEventListener() {} },
      localStorage: { getItem() {}, setItem() {} },
      getComputedStyle: () => ({ getPropertyValue: () => '' }), URLSearchParams, requestAnimationFrame() {}
    });
    for (const [, file] of html.matchAll(/<script src="(\.\/js\/[^"]+)"/g)) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '../static', file), 'utf8'), sandbox);
    }
    assert.match(get('app-root').innerHTML, /home-open-sample/);
    get('home-open-sample').onclick();
    assert.match(get('app-root').innerHTML, /bead-canvas/);
    const select = get('ed-pal-switch');
    select.value = 'pal_standard';
    select.onchange({ target: select });
    assert.equal(select.value, 'pal_guofeng');
    get('m-ok').onclick();
    assert.equal(select.value, 'pal_standard');
    assert.match(get('st-used').textContent, /333/);
  }
});

test('legacy local projects belong to the first workspace only', () => {
  const storage = new Map();
  const p = editor().p;
  p.name = 'Legacy';
  storage.set('dxj_bead_projects_v1', JSON.stringify([p]));
  const e = editor(storage, false);
  assert.equal(e.current().name, 'Legacy');
  e.api.saveAuth({ user: { id: 'different' }, token: 'test' });
  assert.notEqual(e.current().name, 'Legacy');
  e.api.saveAuth(null);
  assert.equal(e.current().name, 'Legacy');
});

test('two tabs changing separate drawings preserve both rows and pending edits', () => {
  const store = new Map();
  const a = editor(store, false);
  const b = editor(store, false);
  a.paint(0);
  b.setColorCompleted(b.APP.projects[1], 'gf_01', true);
  const reloaded = editor(store, false);
  assert.equal(reloaded.current().cells[0], 'gf_01');
  assert.equal(reloaded.APP.projects[1].completedColors.gf_01, true);
  assert.equal(a.refreshFromStorage(), true);
  assert.equal(a.APP.projects[1].completedColors.gf_01, true);
  assert.equal(b.refreshFromStorage(), true);
  assert.equal(b.current().cells[0], 'gf_01');
  assert.equal(b.refreshFromStorage(), false);
});

test('legacy workspace migrates per drawing without clearing pending changes and deletions', async () => {
  const store = new Map();
  const { APP, Workspace } = editor();
  const key = Workspace.key('guest');
  const pending = { projects: [APP.projects[1].id], palettes: [], deletedProjectIds: ['removed'], deletedPaletteIds: [] };
  store.set(key, JSON.stringify({ projects: APP.projects, palettes: APP.palettes, prefs: APP.prefs, pending }));
  editor(store);
  const e = editor(store);
  const task = e.api.syncAll();
  await tick();
  const req = e.requests[0];
  assert.deepEqual(req.data.projects.map(p => p.id), pending.projects);
  assert.deepEqual(req.data.deletedProjectIds, ['removed']);
  req.data.projects = JSON.parse(JSON.stringify(APP.projects));
  req.reply();
  await task;
  assert.equal(editor(store).APP.projects.length, 4);
});

test('undo after receiving remote content keeps it, while a normal sync keeps local undo', async () => {
  const e = editor();
  const t = e.api.syncAll();
  await tick();
  e.requests[0].data.projects[0].cells[0] = 'gf_07';
  e.requests[0].reply();
  await t;
  e.paint(1);
  const echo = e.flush();
  await tick();
  e.requests[1].reply();
  await echo;
  e.undoEditor();
  assert.equal(e.p.cells[0], 'gf_07');
  assert.equal(e.p.cells[1], null);
});

test('remote palette change updates brush and resets old undo and highlight', async () => {
  const e = editor();
  e.APP.editor.highlightColorId = 'gf_07';
  const t = e.api.syncAll();
  await tick();
  const row = e.requests[0].data.projects[0];
  row.paletteId = 'pal_standard';
  row.cells = row.cells.map(id => id ? 'st_02' : null);
  e.requests[0].reply();
  await t;
  e.paint(0);
  assert.equal(e.p.cells[0], 'st_01');
  assert.equal(e.APP.editor.highlightColorId, null);
  assert.equal(e.computeProjectStats(e.p).used, e.p.cells.filter(Boolean).length);
  e.undoEditor();
  assert.equal(e.p.paletteId, 'pal_standard');
});

test('converter invalidates previous success on empty palette, decoding and pixel read failure', () => {
  const e = editor(new Map(), false);
  const original = JSON.stringify(e.p);
  const cv = e.APP.converter;
  e.APP.palettes.push({ id: 'empty', colors: [], name: 'empty' });
  const dom = new Proxy({}, { get: (o, k) => o[k] ??= {} });
  e.context.document.getElementById = id => id === 'cv-orig-canvas' ? null : dom[id];
  e.context.document.createElement = () => ({ getContext: () => ({
    drawImage() {}, getImageData: () => ({ data: Array(64).fill(255) })
  }) });
  Object.assign(cv, { img: { width: 4, height: 4 }, targetW: 4, targetH: 4, replaceProjectId: e.p.id });
  e.renderConverter({ querySelectorAll: () => [] });
  const button = dom['cv-confirm-btn'];
  assert.equal(button.disabled, false);
  dom['cv-palette'].onchange({ target: { value: 'empty' } });
  assert.equal(button.disabled, true);
  assert.equal(cv.previewCells, null);
  button.onclick();
  assert.equal(JSON.stringify(e.p), original);
  dom['cv-palette'].onchange({ target: { value: 'pal_guofeng' } });
  assert.equal(button.disabled, false);
  e.startImageLoad();
  assert.equal(button.disabled, true);
  cv.img = { width: 4, height: 4 };
  e.runImageQuantization();
  assert.equal(button.disabled, false);
  e.context.document.createElement = () => { throw new Error('pixel read failed'); };
  e.runImageQuantization();
  assert.equal(button.disabled, true);
  button.onclick();
  assert.equal(JSON.stringify(e.p), original);
});

test('recovery ID replaces a cloud-deleted project without detaching the editor', async () => {
  const e = editor();
  e.paint(0);
  const t = e.flush();
  await tick();
  const r = e.requests[0];
  r.data.recoveredProjects = { [e.p.id]: 'recovered' };
  r.data.projects[0].id = 'recovered';
  r.data.projects[0].name = 'test（冲突副本）';
  r.reply();
  await t;
  assert.equal(e.APP.editor.projectId, 'recovered');
  assert.equal(e.p.id, 'recovered');
  e.paint(1);
  assert.equal(e.current().cells[1], 'gf_01');
  assert.equal(editor(e.storage).APP.projects.find(p => p.id === 'recovered').cells[1], 'gf_01');
});

test('missing sync acknowledgement leaves edited draft pending and local', async () => {
  const e = editor();
  e.paint(0);
  const t = e.flush();
  await tick();
  e.requests[0].data.projects = [];
  e.requests[0].reply();
  await t;
  assert.equal(e.badge.textContent, '已保存 · 本地');
  assert.equal(editor(e.storage).current().cells[0], 'gf_01');
});

test('both import and fork preserve conflicting embedded palettes, preview stays read-only', () => {
  const e = editor(new Map(), false);
  const palette = JSON.parse(JSON.stringify(e.APP.palettes[0]));
  palette.colors.push({ id: 'added', hex: '#234567', name: 'added', code: 'Z1', enabled: true });
  const data = { width: 4, height: 4, cells: Array(16).fill('added'), paletteId: palette.id, palette };
  e.controls['sp-close'] = {};
  e.controls['sp-fork'] = {};
  e.api.forkShare = async () => {};
  e.openSharePreviewModal({ snapshot: data, code: 'test' });
  assert.equal(e.APP.palettes.length, 3);
  e.controls['sp-fork'].onclick();
  assert.equal(e.computeProjectStats(e.APP.projects[0]).used, 16);
  e.context.FileReader = class { readAsText(file) { this.result = file; this.onload(); } };
  e.handleImportJson({ target: { files: [JSON.stringify(data)] } });
  assert.equal(e.computeProjectStats(e.APP.projects[0]).used, 16);
  assert.notEqual(e.APP.projects[0].paletteId, palette.id);
  assert.equal(e.APP.palettes[0].colors.length, 36);
});

test('generated names preserve suffix and a rejected legacy project stays pending independently', async () => {
  const e = editor();
  const name = e.Workspace.projectName('🧵'.repeat(90), '（导入）');
  assert.equal(Array.from(name).length, 80);
  assert.ok(name.endsWith('（导入）'));
  e.p.name = '画'.repeat(81);
  e.saveProjects();
  const t = e.flush();
  await tick();
  const req = e.requests[0];
  req.data.rejectedProjects = [{ id: e.p.id, name: e.p.name, reason: 'too long' }];
  req.data.projects.shift();
  req.reply();
  await t;
  assert.equal(e.badge.textContent, '部分画稿未同步');
  assert.equal(e.APP.projects.length, 4);
  e.p.name = 'corrected';
  e.saveProjects();
  const retry = e.flush();
  await tick();
  assert.deepEqual(e.requests[1].data.projects.map(p => p.name), ['corrected']);
  e.requests[1].reply();
  await retry;
});

test('a response cannot clear changes read through a storage event while in flight', async () => {
  const storage = new Map();
  const a = editor(storage);
  const b = editor(storage);
  const first = a.api.syncAll();
  await tick();
  b.paint(0);
  assert.equal(a.refreshFromStorage(), true);
  a.requests[0].reply();
  assert.equal(await first, null);
  assert.equal(a.current().cells[0], 'gf_01');
  const retry = a.flush();
  await tick();
  assert.equal(a.requests[1].data.projects[0].cells[0], 'gf_01');
  a.requests[1].reply();
  await retry;
  assert.equal(editor(storage).current().cells[0], 'gf_01');
});

test('interrupted local migration retains the legacy workspace until all rows are durable', () => {
  const { APP, Workspace } = editor();
  const key = Workspace.key('guest');
  APP.projects[0].cells[0] = 'gf_07';
  const legacy = JSON.stringify({ projects: APP.projects, palettes: APP.palettes, prefs: APP.prefs });
  const store = new Map([[key, legacy]]);
  const set = store.set.bind(store);
  store.set = (k, v) => {
    if (k.includes(':projects:')) throw new Error('quota');
    return set(k, v);
  };
  const interrupted = editor(store, false);
  assert.equal(interrupted.controls['save-warning'].classList.hidden, false);
  assert.equal(store.get(key), legacy);
  store.set = set;
  const retried = editor(store, false);
  assert.equal(retried.current().cells[0], 'gf_07');
  assert.equal(JSON.parse(store.get(key)).version, 3);
  assert.equal(editor(store, false).current().cells[0], 'gf_07');
});
