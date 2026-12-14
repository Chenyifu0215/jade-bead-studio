// A workspace is saved together with its unsent changes so a reload can retry them.
class Workspace {
  constructor(owner, saved, defaults) {
    this.key = Workspace.key(owner);
    this.disk = saved?.disk || new Map();
    this.projects = saved?.projects ?? defaults.projects;
    this.palettes = saved?.palettes ?? defaults.palettes;
    this.prefs = { ...defaults.prefs, ...saved?.prefs };
    this.pending = saved?.pending || {
      projects: this.projects.map(p => p.id),
      palettes: saved?.palettes?.map(p => p.id) || [],
      deletedProjectIds: [], deletedPaletteIds: []
    };
    this.full = true;
    this.baseline = {};
    this.remember('projects', this.projects);
    this.remember('palettes', this.palettes);
  }

  static key(owner) { return 'dxj_workspace_v2:' + owner; }

  // Each row and its pending flag share a key. Saving one drawing never rewrites
  // an unrelated drawing from an older tab. The old workspace key holds metadata.
  static read(key, metadata, storage, previous) {
    const data = {
      projects: [], palettes: [], prefs: metadata.prefs, disk: new Map(),
      pending: { projects: [], palettes: [], deletedProjectIds: [], deletedPaletteIds: [] }
    };
    data.disk.set(key, JSON.stringify(metadata));
    const prefix = key + ':';
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith(prefix)) continue;
      const raw = storage.getItem(k);
      if (raw == null) continue;
      data.disk.set(k, raw);
    }
    if (previous && previous.size === data.disk.size &&
        [...data.disk].every(([k, raw]) => previous.get(k) === raw)) return null;
    for (const [k, raw] of data.disk) {
      if (k === key) continue;
      const { kind, id, row, dirty } = JSON.parse(raw);
      if (kind !== 'projects' && kind !== 'palettes') continue;
      if (row) data[kind].push(row);
      if (dirty) {
        const group = row ? kind : (kind === 'projects' ? 'deletedProjectIds' : 'deletedPaletteIds');
        data.pending[group].push(id);
      }
    }
    // localStorage.key() has no guaranteed ordering.
    data.palettes.sort((a, b) => Number(b.id === 'pal_guofeng') - Number(a.id === 'pal_guofeng'));
    return data;
  }

  persist(app, storage) {
    const remaining = new Set(this.disk.keys());
    remaining.delete(this.key);
    const write = (kind, id, row, dirty) => {
      const key = this.key + ':' + kind + ':' + id;
      remaining.delete(key);
      const value = JSON.stringify({ kind, id, row, dirty });
      if (this.disk.get(key) === value) return;
      storage.setItem(key, value);
      this.disk.set(key, value);
    };
    // Write additions before removing obsolete IDs, including recovery copies.
    for (const kind of ['palettes', 'projects']) {
      const dirty = new Set(this.pending[kind]);
      for (const row of app[kind]) write(kind, row.id, row, dirty.has(row.id));
      const deleted = kind === 'projects' ? this.pending.deletedProjectIds : this.pending.deletedPaletteIds;
      for (const id of deleted) write(kind, id, null, true);
    }
    for (const key of remaining) {
      if (storage.getItem(key) === this.disk.get(key)) storage.removeItem(key);
      this.disk.delete(key);
    }
    // Commit the format change only after every legacy row has been saved.
    const meta = JSON.stringify({ version: 3, prefs: app.prefs });
    if (this.disk.get(this.key) !== meta) {
      storage.setItem(this.key, meta);
      this.disk.set(this.key, meta);
    }
  }

  static id(prefix) {
    const unique = globalThis.crypto?.randomUUID?.() || Date.now() + '_' + Math.random().toString(36).slice(2);
    return prefix + '_' + unique;
  }

  static projectName(value, suffix = '') {
    const text = String(value || '').trim() || '未命名画稿';
    return Array.from(text).slice(0, 80 - Array.from(suffix).length).join('') + suffix;
  }

  // Validate everything before showing the confirmation. Never replace an existing project.
  static restore(data, existing) {
    if (data.version !== 1 || !Array.isArray(data.projects) || !Array.isArray(data.palettes)) {
      throw new Error('备份格式不正确');
    }
    const ids = new Map();
    const palettes = [];
    const stamp = Date.now();
    for (const p of data.palettes) {
      if (!p.id || ids.has(p.id) || typeof p.name !== 'string' || !Array.isArray(p.colors) ||
          p.colors.some(c => !c.id || !EditorCore.isValidHex(c.hex) ||
            typeof c.name !== 'string' || typeof c.code !== 'string')) throw new Error('色卡不完整');
      const same = existing.find(other => other.id === p.id && JSON.stringify(other.colors) === JSON.stringify(p.colors));
      if (same) ids.set(p.id, same.id);
      else {
        const id = Workspace.id('pal_restore');
        ids.set(p.id, id);
        palettes.push({ ...p, id, isBuiltIn: false });
      }
    }
    const projects = data.projects.map(p => {
      if (![p.width, p.height].every(n => Number.isInteger(n) && n >= 4 && n <= 200) ||
          !Array.isArray(p.cells) || p.cells.length !== p.width * p.height ||
          p.cells.some(id => id !== null && typeof id !== 'string') ||
          !ids.has(p.paletteId) || !p.name || typeof p.name !== 'string') throw new Error('画稿不完整');
      const paletteId = ids.get(p.paletteId);
      const palette = [...palettes, ...existing].find(pal => pal.id === paletteId);
      const known = new Set(palette.colors.map(c => c.id));
      if (p.cells.some(id => id !== null && !known.has(id))) throw new Error('画稿包含色卡中不存在的颜色');
      return { ...p, id: Workspace.id('proj_restore'), name: Workspace.projectName(p.name), paletteId,
        settings: p.settings || {}, isSample: false, updatedAt: stamp };
    });
    return { projects, palettes };
  }

  remember(kind, rows) {
    this.baseline[kind] = new Map(rows.map(row => [row.id, JSON.stringify(row)]));
  }

  track(kind, rows) {
    const old = this.baseline[kind];
    const deletedKey = kind === 'projects' ? 'deletedProjectIds' : 'deletedPaletteIds';
    const dirty = new Set(this.pending[kind]);
    const deleted = new Set(this.pending[deletedKey]);
    const next = new Map();
    for (const row of rows) {
      let value = JSON.stringify(row);
      if (old.get(row.id) !== value) {
        if (kind === 'projects') {
          delete row.seedOnly;
          row.updatedAt = Date.now();
          value = JSON.stringify(row);
        }
        dirty.add(row.id);
        deleted.delete(row.id);
      }
      next.set(row.id, value);
    }
    for (const id of old.keys()) {
      if (!next.has(id)) {
        dirty.delete(id);
        deleted.add(id);
      }
    }
    this.pending[kind] = [...dirty];
    this.pending[deletedKey] = [...deleted];
    this.baseline[kind] = next;
  }

  payload(app, automatic) {
    const projects = new Set(this.pending.projects);
    const palettes = new Set(this.pending.palettes);
    return {
      incremental: automatic && !this.full,
      projects: app.projects.filter(p => projects.has(p.id)),
      palettes: app.palettes.filter(p => palettes.has(p.id)),
      deletedProjectIds: this.pending.deletedProjectIds,
      deletedPaletteIds: this.pending.deletedPaletteIds
    };
  }

  acknowledge(app, rejected = []) {
    this.full = false;
    for (const key of Object.keys(this.pending)) this.pending[key] = [];
    this.pending.projects = rejected.map(p => p.id);
    this.remember('projects', app.projects);
    this.remember('palettes', app.palettes);
  }

}
