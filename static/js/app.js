(function () {
  'use strict';

  // ==================== STORAGE KEYS ====================
  const STORE_PROJECTS = 'dxj_bead_projects_v1';
  const STORE_PALETTES = 'dxj_bead_palettes_v1';
  const STORE_PREFS = 'dxj_bead_prefs_v1';
  const STORE_AUTH = 'dxj_bead_auth_v1';
  const STORE_LOCAL_USERS = 'dxj_local_users_v1';
  const STORE_LOCAL_SHARES = 'dxj_local_shares_v1';
  // Migrate legacy storage keys once if present
  try {
    if (!localStorage.getItem(STORE_PROJECTS) && localStorage.getItem('zhuji_bead_projects_v1')) {
      localStorage.setItem(STORE_PROJECTS, localStorage.getItem('zhuji_bead_projects_v1'));
    }
    if (!localStorage.getItem(STORE_PALETTES) && localStorage.getItem('zhuji_bead_palettes_v1')) {
      localStorage.setItem(STORE_PALETTES, localStorage.getItem('zhuji_bead_palettes_v1'));
    }
    if (!localStorage.getItem(STORE_PREFS) && localStorage.getItem('zhuji_bead_prefs_v1')) {
      localStorage.setItem(STORE_PREFS, localStorage.getItem('zhuji_bead_prefs_v1'));
    }
  } catch (e) {}

  const unreadable = new Set();
  function safeGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      unreadable.add(key);
      return fallback;
    }
  }
  const failedWrites = new Set();
  function safeSet(key, val) {
    try {
      if (unreadable.has(key)) throw new Error('保留无法读取的原始数据');
      localStorage.setItem(key, JSON.stringify(val));
      failedWrites.delete(key);
    } catch (err) {
      failedWrites.add(key);
    }
    document.getElementById('save-warning')?.classList.toggle('hidden', !failedWrites.size);
    return !failedWrites.has(key);
  }

  // ==================== APP STATE ====================
  const DEFAULT_PREFS = {
    theme: 'xuanzhi',
    beadSizeMm: 2.6,
    guideInterval: 10,
    soundOn: false,
    sealText: '宣姬雅制',
    sealStyle: 'zhuwen'
  };

  const initialAuth = safeGet(STORE_AUTH, null);
  const ownerOf = auth => auth?.user?.id || 'guest';
  // Bind old unscoped data only once, never copy it into every subsequent login.
  const legacyOwner = safeGet('dxj_legacy_owner', ownerOf(initialAuth));
  safeSet('dxj_legacy_owner', legacyOwner);
  function loadWorkspace(auth) {
    const owner = ownerOf(auth);
    const key = Workspace.key(owner);
    let saved = safeGet(key, null);
    if (saved?.version === 3) {
      try { saved = Workspace.read(key, saved, localStorage); }
      catch (err) { unreadable.add(key); saved = null; }
    }
    if (!saved && legacyOwner === owner) {
      saved = { projects: safeGet(STORE_PROJECTS, null), palettes: safeGet(STORE_PALETTES, null), prefs: safeGet(STORE_PREFS, {}) };
    }
    if (auth && !window.DXJ_API_BASE && !saved?.projects) {
      const user = safeGet(STORE_LOCAL_USERS, {})[auth.user.username];
      if (user?.projects?.length || user?.palettes?.length) saved = user;
    }
    return new Workspace(owner, saved, {
      projects: buildSampleProjects().map(p => ({ ...p, seedOnly: true })),
      palettes: JSON.parse(JSON.stringify(BUILTIN_PALETTES)),
      prefs: { ...DEFAULT_PREFS, ...auth?.user?.prefs }
    });
  }

  let workspace = loadWorkspace(initialAuth);
  function newState() {
    return {
      view: 'home',
      prefs: workspace.prefs,
      palettes: workspace.palettes,
      projects: workspace.projects,
      projectSearch: '',
      paletteView: {
        activeId: 'pal_guofeng',
        search: '',
        group: 'ALL'
      },
      editor: {
        projectId: null,
        tool: 'brush',
        currentColorId: 'gf_07',
        zoom: 22,
        panX: 0,
        panY: 0,
        history: [],
        historyIdx: -1,
        selection: null,
        rightPanelOpen: true,
        progressMode: false,
        highlightColorId: null,
        hoverCell: null,
        dirty: false,
        saveState: 'saved',
        isPointerDown: false,
        strokeChanged: false,
        spacePressed: false,
        dragStart: null,
        selStart: null
      },
      converter: {
        img: null,
        imgTitle: '',
        crop: { x: 0, y: 0, w: 1, h: 1 },
        targetW: 32,
        targetH: 32,
        lockRatio: true,
        paletteId: 'pal_guofeng',
        maxColors: 16,
        dither: 'floyd',
        transparentMode: 'keep',
        brightness: 0,
        contrast: 0,
        saturation: 8,
        removeBg: false,
        bgTolerance: 28,
        denoiseMin: 2,
        replaceProjectId: null,
        previewCells: null,
        previewWidth: 32,
        previewHeight: 32,
        stats: null,
        computing: false
      }
    };
  }
  const APP = newState();
  function persistWorkspace() {
    try {
      if (unreadable.has(workspace.key)) throw new Error('无法读取原始数据');
      workspace.persist(APP, localStorage);
      failedWrites.delete(workspace.key);
    } catch (err) {
      failedWrites.add(workspace.key);
    }
    document.getElementById('save-warning')?.classList.toggle('hidden', !failedWrites.size);
    return !failedWrites.has(workspace.key);
  }
  persistWorkspace();

  // ==================== WEB AUDIO (SUBTLE GUOFENG CHIME) ====================
  let audioCtx = null;
  function playBeadSound(type) {
    if (!APP.prefs.soundOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0];
      const freq = type === 'erase' ? 280 : pentatonic[Math.floor(Math.random() * pentatonic.length)];
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.055, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0008, audioCtx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.085);
    } catch (e) {}
  }

  // ==================== COLOR / CIELAB UTILITIES ====================
  const { hexToRgb, rgbToLab, contrastText, isValidHex, nearestInList } = EditorCore;
  // ==================== DATA HELPERS ====================
  function getPalette(id) {
    return APP.palettes.find(p => p.id === id) || APP.palettes[0];
  }
  function getColorMap(paletteId, pal = getPalette(paletteId)) {
    const map = {};
    if (pal) pal.colors.forEach(c => { map[c.id] = c; });
    return map;
  }
  function getProject(id) {
    return APP.projects.find(p => p.id === id) || null;
  }
  // ==================== BACKEND DATABASE API CLIENT ====================
  const DB_API = {
    base: (typeof window !== 'undefined' && window.DXJ_API_BASE) ? String(window.DXJ_API_BASE) : '',
    auth: initialAuth, // { token, user: { id, username, nickname, prefs } }
    syncTimer: null,
    syncQueue: Promise.resolve(),
    editRevision: 0,

    isLiveServer() {
      return Boolean(this.base);
    },
    isLoggedIn() {
      return Boolean(this.auth && this.auth.token && this.auth.user);
    },
    saveAuth(authObj) {
      const changed = ownerOf(authObj) !== ownerOf(this.auth);
      if (authObj !== this.auth) clearTimeout(this.syncTimer);
      this.auth = authObj;
      if (!authObj) {
        try { localStorage.removeItem(STORE_AUTH); } catch (e) { safeSet(STORE_AUTH, null); }
      } else {
        safeSet(STORE_AUTH, authObj);
      }
      if (changed) {
        failedWrites.delete(workspace.key);
        workspace = loadWorkspace(authObj);
        Object.assign(APP, newState());
        persistWorkspace();
        applyTheme(APP.prefs.theme, false);
        updateSoundUI();
        navigate('home');
      }
      updateAuthHeaderUI();
    },
    async request(method, path, body) {
      if (!this.isLiveServer()) {
        throw new Error('NO_LIVE_SERVER');
      }
      const headers = { 'Content-Type': 'application/json' };
      if (this.auth && this.auth.token) {
        headers['Authorization'] = 'Bearer ' + this.auth.token;
      }
      const res = await fetch(this.base + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw Object.assign(new Error(data.detail || data.message || ('请求失败 (' + res.status + ')')), { status: res.status });
      }
      return data;
    },

    // Local simulated DB fallback when opened in standalone preview without server.py
    _localUsers() { return safeGet(STORE_LOCAL_USERS, {}); },
    _saveLocalUsers(u) { if (!safeSet(STORE_LOCAL_USERS, u)) throw new Error('本地账号保存失败'); },
    _localShares() { return safeGet(STORE_LOCAL_SHARES, {}); },
    _saveLocalShares(sh) { if (!safeSet(STORE_LOCAL_SHARES, sh)) throw new Error('分享保存失败'); },

    async register(username, password, nickname) {
      if (this.isLiveServer()) {
        const data = await this.request('POST', '/auth/register', { username, password, nickname });
        this.saveAuth(data);
        return data;
      }
      const users = this._localUsers();
      const key = username.trim();
      if (users[key]) throw new Error('该账号名已被注册，请换一个或直接登录');
      const user = {
        id: 'u_' + Date.now(),
        username: key,
        nickname: (nickname || '').trim() || key,
        password,
        prefs: { ...DEFAULT_PREFS },
        projects: [],
        palettes: []
      };
      users[key] = user;
      this._saveLocalUsers(users);
      const auth = { token: 'local_' + user.id, user: { id: user.id, username: user.username, nickname: user.nickname, prefs: user.prefs } };
      this.saveAuth(auth);
      return auth;
    },

    async login(username, password) {
      if (this.isLiveServer()) {
        const data = await this.request('POST', '/auth/login', { username, password });
        this.saveAuth(data);
        return data;
      }
      const users = this._localUsers();
      const u = users[username.trim()];
      if (!u || u.password !== password) throw new Error('账号或密码错误');
      const auth = { token: 'local_' + u.id, user: { id: u.id, username: u.username, nickname: u.nickname, prefs: u.prefs || APP.prefs } };
      this.saveAuth(auth);
      return auth;
    },

    async verifySession() {
      if (!this.isLoggedIn()) return null;
      if (this.isLiveServer()) {
        const auth = this.auth;
        try {
          const data = await this.request('GET', '/auth/me');
          if (auth !== this.auth) return null;
          this.auth.user = data.user;
          APP.prefs = { ...APP.prefs, ...data.user.prefs };
          applyTheme(APP.prefs.theme, false);
          updateSoundUI();
          this.saveAuth(this.auth);
          return data.user;
        } catch (e) {
          if (auth === this.auth && e.status === 401) this.saveAuth(null);
          return null;
        }
      }
      return this.auth.user;
    },

    // Serialize manual and automatic syncs. Build the payload only when the request starts.
    syncAll(scheduledRevision) {
      const auth = this.auth;
      const task = this.syncQueue.then(() => {
        if (auth !== this.auth) return null;
        if (scheduledRevision !== undefined && scheduledRevision !== this.editRevision) return null;
        return this.syncOnce(scheduledRevision !== undefined);
      });
      this.syncQueue = task.catch(() => {});
      return task;
    },

    async syncOnce(automatic) {
      // Pointerup will save and schedule the complete stroke.
      if (!this.isLoggedIn() || APP.editor.strokeChanged) return null;
      refreshFromStorage();
      const auth = this.auth;
      const revision = this.editRevision;
      const stillCurrent = () => this.auth === auth && revision === this.editRevision && !APP.editor.strokeChanged;
      if (this.isLiveServer()) {
        const sentDisk = workspace.disk;
        const payload = workspace.payload(APP, automatic);
        const data = await this.request('POST', '/projects/batch-sync', payload);
        if (!stillCurrent()) return null;
        if (sentDisk !== workspace.disk || refreshFromStorage()) {
          scheduleCloudSync();
          return null;
        }
        const rejected = data.rejectedProjects || [];
        const rejectedIds = new Set(rejected.map(p => p.id));
        const recovered = data.recoveredProjects || {};
        const returned = new Set(data.projects.map(p => p.id));
        for (const p of payload.projects) {
          if (!p.seedOnly && !rejectedIds.has(p.id) && !returned.has(recovered[p.id] || p.id)) {
            throw new Error('未收到画稿保存确认，已保留本地更改');
          }
        }
        const included = new Set(payload.projects.map(p => p.id));
        const retained = APP.projects.filter(p => rejectedIds.has(p.id) ||
          (payload.incremental && !included.has(p.id) && !returned.has(p.id)));
        for (const [id, newId] of Object.entries(recovered)) {
          const project = getProject(id);
          if (project) project.id = newId;
          if (APP.editor.projectId === id) APP.editor.projectId = newId;
          if (APP.converter.replaceProjectId === id) APP.converter.replaceProjectId = newId;
        }
        const palettes = new Map(APP.palettes.filter(p => payload.incremental || p.isBuiltIn).map(p => [p.id, p]));
        for (const p of data.palettes) {
          const current = palettes.get(p.id);
          palettes.set(p.id, current ? Object.assign(current, p) : p);
        }
        APP.palettes = [...palettes.values()];
        mergeSyncedProjects([...retained, ...data.projects.filter(p => !rejectedIds.has(p.id))]);
        workspace.acknowledge(APP, rejected);
        persistWorkspace();
        if (Object.keys(recovered).length) {
          showToast('原画稿已在其他设备删除，已将本次编辑保存为冲突副本', 'success');
        }
        if (rejected.length) {
          showToast('未同步：' + rejected.map(p => p.name + '（' + p.reason + '）').join('、'), 'error');
        }
        return data;
      }
      // Standalone mode uses the same scoped workspace without duplicating grids in the user list.
      workspace.acknowledge(APP);
      if (!persistWorkspace()) throw new Error('本地保存失败');
      return { projects: APP.projects, palettes: APP.palettes };
    },

    async createShare(proj) {
      const snapshot = {
        name: proj.name,
        width: proj.width,
        height: proj.height,
        paletteId: proj.paletteId,
        palette: getPalette(proj.paletteId),
        cells: proj.cells,
        settings: proj.settings
      };
      if (this.isLiveServer()) {
        return await this.request('POST', '/shares', { projectId: proj.id, snapshot });
      }
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 10; i++) code += chars[Math.floor(Math.random() * chars.length)];
      const shares = this._localShares();
      shares[code] = { code, snapshot, viewCount: 0, forkCount: 0, createdAt: Date.now() };
      this._saveLocalShares(shares);
      return { code, shareUrl: '?sharecode=' + code };
    },

    async getShare(code) {
      const clean = String(code || '').trim().toUpperCase();
      if (!clean) throw new Error('请输入有效的分享码');
      if (this.isLiveServer()) {
        return await this.request('GET', '/shares/' + encodeURIComponent(clean));
      }
      const shares = this._localShares();
      const hit = shares[clean];
      if (!hit) throw new Error('未找到该分享码对应的图纸');
      hit.viewCount = (hit.viewCount || 0) + 1;
      this._saveLocalShares(shares);
      return hit;
    },

    async forkShare(code) {
      const clean = String(code || '').trim().toUpperCase();
      if (this.isLiveServer()) {
        await this.request('POST', '/shares/' + encodeURIComponent(clean) + '/fork').catch(() => {});
        return;
      }
      const shares = this._localShares();
      if (shares[clean]) {
        shares[clean].forkCount = (shares[clean].forkCount || 0) + 1;
        this._saveLocalShares(shares);
      }
    }
  };

  function mergeSyncedProjects(projects) {
    // Canvas handlers capture the project, and toolbar handlers capture its settings.
    const local = new Map(APP.projects.map(p => [p.id, p]));
    const ed = APP.editor;
    let changed = false;
    APP.projects = projects.map(remote => {
      const current = local.get(remote.id);
      if (!current || current === remote) return remote;
      if (remote.id === ed.projectId) {
        changed = current.paletteId !== remote.paletteId || current.width !== remote.width ||
          current.height !== remote.height || current.cells.some((v, i) => v !== remote.cells[i]);
      }
      const settings = current.settings || {};
      Object.assign(settings, remote.settings);
      return Object.assign(current, remote, { settings });
    });
    const active = getProject(ed.projectId);
    if (!active) {
      if (APP.view === 'editor') navigate('projects');
      return;
    }
    const colors = getPalette(active.paletteId)?.colors || [];
    if (changed || !colors.some(c => c.enabled && c.id === ed.currentColorId)) {
      const color = colors.find(c => c.enabled && c.id === ed.currentColorId) || colors.find(c => c.enabled);
      refreshPaletteControls(active, color?.id || null);
    }
    if (changed) {
      // A remote edit starts a new undo boundary. An echo of our own save does not.
      ed.history = [EditorCore.snapshot(active, ed)];
      ed.historyIdx = 0;
      ed.selection = null;
      updateSelectionUI();
    }
    if (APP.view === 'editor') {
      const title = document.getElementById('ed-title-input');
      if (title && title !== document.activeElement) title.value = active.name;
      drawEditorCanvas();
      updateEditorSideStats();
    }
  }

  function refreshFromStorage() {
    if (APP.editor.strokeChanged || failedWrites.has(workspace.key)) return false;
    const meta = safeGet(workspace.key, null);
    if (meta?.version !== 3) return false;
    let data;
    try {
      data = Workspace.read(workspace.key, meta, localStorage, workspace.disk);
    } catch {
      unreadable.add(workspace.key);
      failedWrites.add(workspace.key);
      document.getElementById('save-warning')?.classList.remove('hidden');
      return false;
    }
    if (!data) return false;
    workspace.disk = data.disk;
    workspace.pending = data.pending;
    APP.palettes = data.palettes;
    APP.prefs = data.prefs;
    mergeSyncedProjects(data.projects);
    workspace.remember('projects', APP.projects);
    workspace.remember('palettes', APP.palettes);
    return true;
  }

  function scheduleCloudSync() {
    if (!DB_API.isLoggedIn()) return;
    const revision = ++DB_API.editRevision;
    const auth = DB_API.auth;
    clearTimeout(DB_API.syncTimer);
    const badge = document.getElementById('ed-save-badge');
    if (badge) badge.textContent = '正在同步数据库...';
    DB_API.syncTimer = setTimeout(async () => {
      try {
        const result = await DB_API.syncAll(revision);
        if (!result || auth !== DB_API.auth || revision !== DB_API.editRevision) return;
        const b = document.getElementById('ed-save-badge');
        if (b) b.textContent = result.rejectedProjects?.length ? '部分画稿未同步' :
          (DB_API.isLiveServer() ? '已同步 · 云端数据库' : '已同步 · 本地账号库');
      } catch (e) {
        if (auth !== DB_API.auth || revision !== DB_API.editRevision) return;
        const b = document.getElementById('ed-save-badge');
        if (b) b.textContent = failedWrites.has(workspace.key) ? '保存失败，请下载备份' : '已保存 · 本地';
      }
    }, 650);
  }

  function saveProjects() {
    workspace.track('projects', APP.projects);
    const ok = persistWorkspace();
    const badge = document.getElementById('ed-save-badge');
    if (badge) badge.textContent = ok ? '已保存 · 本地' : '保存失败，请下载备份';
    scheduleCloudSync();
    return ok;
  }
  function savePalettes() {
    workspace.track('palettes', APP.palettes);
    persistWorkspace();
    scheduleCloudSync();
  }
  function savePrefs() {
    persistWorkspace();
    if (DB_API.isLoggedIn()) {
      if (DB_API.isLiveServer()) {
        DB_API.request('PUT', '/user/prefs', { prefs: APP.prefs }).catch(() => {});
      } else {
        scheduleCloudSync();
      }
    }
  }
  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }
  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function computeProjectStats(proj) {
    const colorMap = getColorMap(proj.paletteId);
    const counts = {};
    let used = 0;
    for (let i = 0; i < proj.cells.length; i++) {
      const cid = proj.cells[i];
      if (cid && colorMap[cid]) {
        counts[cid] = (counts[cid] || 0) + 1;
        used++;
      }
    }
    const list = Object.keys(counts).map(cid => ({
      color: colorMap[cid],
      count: counts[cid]
    })).sort((a, b) => b.count - a.count);
    const beadMm = APP.prefs.beadSizeMm || 2.6;
    const cmW = ((proj.width * beadMm) / 10).toFixed(1);
    const cmH = ((proj.height * beadMm) / 10).toFixed(1);
    const boardsX = Math.ceil(proj.width / 29);
    const boardsY = Math.ceil(proj.height / 29);
    const weightG = (used * (beadMm === 5 ? 0.065 : 0.011)).toFixed(1);
    return {
      total: proj.width * proj.height,
      used,
      empty: proj.width * proj.height - used,
      colorCount: list.length,
      list,
      cmW, cmH,
      boards: boardsX * boardsY,
      boardsDesc: `${boardsX}×${boardsY}`,
      weightG
    };
  }

  // ==================== TOAST & MODAL ====================
  function showToast(msg, type) {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    const bg = type === 'error' ? 'bg-red-700 text-white' : (type === 'success' ? 'bg-emerald-800 text-white' : 'panel-bg text-ink border border-ink');
    el.className = `toast-enter pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-xs sm:text-sm font-medium flex items-center gap-2 ${bg}`;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => { el.remove(); }, 2800);
  }

  function openModal(html, onMount) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="paper-card rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 sm:p-6 relative">${html}</div>`;
    root.classList.remove('hidden');
    root.onclick = (e) => { if (e.target === root) closeModal(); };
    if (onMount) onMount(root);
  }
  function closeModal() {
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  // ==================== THEME & HEADER SYNC ====================
  const THEME_NAMES = {
    xuanzhi: '宣纸朱砂',
    ruyao: '天青汝窑',
    songyan: '松烟墨韵',
    gongdeng: '缃绮宫灯'
  };
  function applyTheme(theme, save = true) {
    APP.prefs.theme = THEME_NAMES[theme] ? theme : 'xuanzhi';
    document.documentElement.setAttribute('data-theme', APP.prefs.theme);
    document.getElementById('theme-label').textContent = THEME_NAMES[APP.prefs.theme];
    if (save) savePrefs();
    if (APP.view === 'editor') drawEditorCanvas();
  }
  function updateSoundUI() {
    const icon = document.getElementById('sound-icon');
    const btn = document.getElementById('sound-toggle-btn');
    icon.textContent = APP.prefs.soundOn ? '🔔' : '🔇';
    btn.title = APP.prefs.soundOn ? '落豆雅音：已开启（点击静音）' : '落豆雅音：已静音（点击开启）';
  }

  // ==================== THUMBNAIL RENDERER ====================
  function renderProjectThumb(canvas, proj, palette) {
    const ctx = canvas.getContext('2d');
    const cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    const colorMap = getColorMap(proj.paletteId, palette);
    const cellSize = Math.min((cw - 12) / proj.width, (ch - 12) / proj.height);
    const ox = (cw - cellSize * proj.width) / 2;
    const oy = (ch - cellSize * proj.height) / 2;
    // Subtle paper bg
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg-subtle').trim() || '#EDE5D6';
    ctx.fillRect(0, 0, cw, ch);
    for (let y = 0; y < proj.height; y++) {
      for (let x = 0; x < proj.width; x++) {
        const cid = proj.cells[y * proj.width + x];
        if (!cid || !colorMap[cid]) continue;
        ctx.fillStyle = colorMap[cid].hex;
        if (proj.settings && proj.settings.renderMode === 'pixel') {
          ctx.fillRect(ox + x * cellSize, oy + y * cellSize, Math.ceil(cellSize), Math.ceil(cellSize));
        } else {
          ctx.beginPath();
          ctx.arc(ox + (x + 0.5) * cellSize, oy + (y + 0.5) * cellSize, Math.max(1, cellSize * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // ==================== ROUTING ====================
  function navigate(view, opts) {
    APP.view = view;
    document.getElementById('mobile-nav').classList.add('hidden');
    document.querySelectorAll('[data-nav]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === view);
    });
    if (view === 'editor' && opts && opts.projectId) {
      initEditorState(opts.projectId);
    }
    APP.converter.replaceProjectId = view === 'converter' ? opts?.replaceProjectId || null : null;
    APP.converter.loadId = null;
    renderCurrentView();
  }

  function renderCurrentView() {
    const root = document.getElementById('app-root');
    if (APP.view === 'home') renderHome(root);
    else if (APP.view === 'projects') renderProjects(root);
    else if (APP.view === 'editor') renderEditor(root);
    else if (APP.view === 'converter') renderConverter(root);
    else if (APP.view === 'palettes') renderPalettes(root);
    else if (APP.view === 'help') renderHelp(root);
  }

  // ==================== VIEW 1: HOME ====================
  function renderHome(root) {
    const recent = [...APP.projects].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4);
    root.innerHTML = `
      <div class="max-w-6xl mx-auto w-full px-4 sm:px-6 py-7 sm:py-10 space-y-8">
        <!-- Hero -->
        <section class="guofeng-frame rounded-2xl p-6 sm:p-10 overflow-hidden">
          <div class="relative z-10 grid md:grid-cols-12 gap-6 items-center">
            <div class="md:col-span-8 space-y-4">
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full subtle-bg text-xs text-accent font-medium">
                <span>丹青落豆 · 匠心成画</span>
                <span class="text-ink-3">|</span>
                <span class="text-ink-2">纯本地运行 · 自动留存</span>
              </div>
              <h1 class="font-guofeng text-3xl sm:text-4xl font-bold text-ink leading-snug">
                把心中的风雅画卷，<br/>落成一颗颗温润拼豆
              </h1>
              <p class="text-sm sm:text-base text-ink-2 leading-relaxed max-w-2xl">
                支持图片一键转图纸（CIELAB 感知色差 + 抖动 + 智能抠底 + 杂色归并），或从空白画布挥毫创作。内置中国传统丹青色卡、四象对称绘制、拼搭进度高亮打卡与篆印施工图导出。
              </p>
              <div class="flex flex-wrap gap-3 pt-1">
                <button id="home-new-blank" class="btn-primary px-5 py-2.5 rounded-xl text-sm font-medium shadow-sm">新建空白画布</button>
                <button id="home-go-convert" class="btn-secondary px-5 py-2.5 rounded-xl text-sm font-medium">上传图片转图纸</button>
                <button id="home-open-sample" class="btn-ghost px-4 py-2.5 rounded-xl text-sm border border-ink">体验青花示例</button>
              </div>
            </div>
            <div class="md:col-span-4 flex flex-col items-center justify-center">
              <div class="paper-card rounded-2xl p-4 w-full max-w-[240px] text-center space-y-2.5">
                <canvas id="hero-preview-canvas" width="180" height="180" class="w-44 h-44 mx-auto rounded-xl border border-ink"></canvas>
                <div class="flex items-center justify-between text-xs text-ink-2 px-1">
                  <span class="font-guofeng font-bold text-ink">青花缠枝杯垫</span>
                  <span class="seal-stamp px-1.5 py-0.5 rounded text-[10px]">四象对称</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Feature Cards -->
        <section class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="paper-card rounded-xl p-4 space-y-1.5">
            <div class="text-accent font-guofeng font-bold text-base">一 · 七器精修工作台</div>
            <p class="text-xs text-ink-2 leading-relaxed">画笔、橡皮、填充、吸管、选区、平移、缩放齐全，独增左右/上下/四象对称绘制与玉豆质感渲染。</p>
          </div>
          <div class="paper-card rounded-xl p-4 space-y-1.5">
            <div class="text-accent font-guofeng font-bold text-base">二 · 智能画卷转图纸</div>
            <p class="text-xs text-ink-2 leading-relaxed">自由裁剪取景，CIELAB 精确配色，支持 Floyd 抖动、亮度饱和度微调、边缘一键抠底与杂色自动归并。</p>
          </div>
          <div class="paper-card rounded-xl p-4 space-y-1.5">
            <div class="text-accent font-guofeng font-bold text-base">三 · 拼搭打卡与实寸</div>
            <p class="text-xs text-ink-2 leading-relaxed">点击色卡高亮单色定位、逐色勾选打卡，自动换算 2.6mm/5mm 成品厘米尺寸、克重与豆板分块线。</p>
          </div>
          <div class="paper-card rounded-xl p-4 space-y-1.5">
            <div class="text-accent font-guofeng font-bold text-base">四 · 篆印施工图导出</div>
            <p class="text-xs text-ink-2 leading-relaxed">一键导出含行列坐标、色号标注、色卡用量表与自定义朱砂篆印落款的高清施工图，及 JSON 备份。</p>
          </div>
        </section>

        <!-- Recent Projects -->
        <section class="space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="font-guofeng text-xl font-bold text-ink">近期画稿</h2>
            <button id="home-see-all" class="text-xs sm:text-sm text-accent hover:underline">查看全部 (${APP.projects.length}) →</button>
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4" id="home-recent-grid">
            ${recent.map(p => projectCardHtml(p)).join('')}
          </div>
        </section>
      </div>
    `;

    // Render hero preview & thumbs
    const qh = getProject('sample_qinghua') || APP.projects[0];
    if (qh) renderProjectThumb(document.getElementById('hero-preview-canvas'), qh);
    recent.forEach(p => {
      const c = document.getElementById(`thumb-${p.id}`);
      if (c) renderProjectThumb(c, p);
    });

    document.getElementById('home-new-blank').onclick = () => openNewProjectModal('blank');
    document.getElementById('home-go-convert').onclick = () => navigate('converter', { replaceProjectId: null });
    document.getElementById('home-open-sample').onclick = () => {
      if (qh) navigate('editor', { projectId: qh.id });
      else openNewProjectModal('blank');
    };
    document.getElementById('home-see-all').onclick = () => navigate('projects');
    bindProjectCardEvents(root);
  }

  function projectCardHtml(p) {
    const stats = computeProjectStats(p);
    return `
      <div class="paper-card rounded-xl overflow-hidden flex flex-col hover:border-[var(--accent-primary)] transition group">
        <div class="p-3 subtle-bg flex items-center justify-center cursor-pointer relative" data-open-proj="${p.id}">
          <canvas id="thumb-${p.id}" width="180" height="140" class="w-full h-36 object-contain rounded-lg"></canvas>
          ${p.isSample ? '<span class="absolute top-2 left-2 text-[10px] px-1.5 py-0.5 rounded bg-black/55 text-white">内置示例</span>' : ''}
        </div>
        <div class="p-3.5 flex-1 flex flex-col justify-between gap-2">
          <div>
            <div class="font-medium text-sm text-ink truncate" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
            <div class="text-[11px] text-ink-3 mt-0.5">${p.width}×${p.height} 豆 · 用豆 ${stats.used} 颗 · ${stats.colorCount} 色</div>
          </div>
          <div class="flex items-center justify-between pt-1.5 border-t border-ink text-[11px]">
            <span class="text-ink-3">${formatTime(p.updatedAt)}</span>
            <div class="flex items-center gap-1">
              <button data-open-proj="${p.id}" class="btn-ghost px-2 py-1 rounded text-accent font-medium">打开</button>
              <button data-rename-proj="${p.id}" class="btn-ghost px-1.5 py-1 rounded" title="重命名">改名</button>
              <button data-dup-proj="${p.id}" class="btn-ghost px-1.5 py-1 rounded" title="复制画稿">复制</button>
              <button data-del-proj="${p.id}" class="btn-ghost px-1.5 py-1 rounded hover:text-red-600" title="删除">删</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function bindProjectCardEvents(container) {
    container.querySelectorAll('[data-open-proj]').forEach(el => {
      el.onclick = () => navigate('editor', { projectId: el.getAttribute('data-open-proj') });
    });
    container.querySelectorAll('[data-rename-proj]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const p = getProject(el.getAttribute('data-rename-proj'));
        if (!p) return;
        openModal(`
          <h3 class="font-guofeng text-lg font-bold mb-1">重命名画稿</h3>
          <p class="text-xs text-ink-2 mb-4">为画稿取一个更容易辨认的雅称。</p>
          <input id="rename-input" type="text" class="input-gf w-full px-3 py-2 text-sm mb-4" value="${escapeHtml(p.name)}" maxlength="80" />
          <div class="flex justify-end gap-2">
            <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
            <button id="m-ok" class="btn-primary px-4 py-1.5 rounded-lg text-sm">保存</button>
          </div>
        `, () => {
          const inp = document.getElementById('rename-input');
          inp.focus(); inp.select();
          document.getElementById('m-cancel').onclick = closeModal;
          document.getElementById('m-ok').onclick = () => {
            const v = inp.value.trim();
            if (!v) return showToast('名称不能为空', 'error');
            p.name = Workspace.projectName(v); p.updatedAt = Date.now();
            saveProjects(); closeModal(); renderCurrentView(); showToast('已更新名称', 'success');
          };
        });
      };
    });
    container.querySelectorAll('[data-dup-proj]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const p = getProject(el.getAttribute('data-dup-proj'));
        if (!p) return;
        const copy = JSON.parse(JSON.stringify(p));
        copy.id = Workspace.id('proj');
        copy.name = Workspace.projectName(p.name, '（副本）');
        copy.isSample = false;
        copy.updatedAt = Date.now();
        APP.projects.unshift(copy);
        saveProjects(); renderCurrentView(); showToast('已复制画稿', 'success');
      };
    });
    container.querySelectorAll('[data-del-proj]').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const p = getProject(el.getAttribute('data-del-proj'));
        if (!p) return;
        openModal(`
          <h3 class="font-guofeng text-lg font-bold mb-2">删除画稿</h3>
          <p class="text-sm text-ink-2 mb-5">确定要删除「${escapeHtml(p.name)}」吗？删除后无法恢复。</p>
          <div class="flex justify-end gap-2">
            <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
            <button id="m-ok" class="bg-red-700 hover:bg-red-800 text-white px-4 py-1.5 rounded-lg text-sm">确认删除</button>
          </div>
        `, () => {
          document.getElementById('m-cancel').onclick = closeModal;
          document.getElementById('m-ok').onclick = () => {
            APP.projects = APP.projects.filter(x => x.id !== p.id);
            saveProjects(); closeModal(); renderCurrentView(); showToast('已删除画稿');
          };
        });
      };
    });
  }

  // ==================== VIEW 2: PROJECTS ====================
  function renderProjects(root) {
    const q = (APP.projectSearch || '').trim().toLowerCase();
    const filtered = [...APP.projects]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter(p => !q || p.name.toLowerCase().includes(q));

    root.innerHTML = `
      <div class="max-w-6xl mx-auto w-full px-4 sm:px-6 py-7 space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-guofeng text-2xl font-bold text-ink">藏稿阁</h1>
            <p class="text-xs text-ink-2 mt-0.5">共 ${APP.projects.length} 个项目 · 数据保存在本地浏览器中</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input id="proj-search" type="text" placeholder="搜索画稿名称..." value="${escapeHtml(APP.projectSearch)}" class="input-gf px-3 py-1.5 text-sm w-44 sm:w-56" />
            <button id="proj-open-share-btn" class="btn-secondary px-3 py-1.5 rounded-lg text-xs sm:text-sm">分享码打开</button>
            <button id="backup-all" class="btn-secondary px-3 py-1.5 rounded-lg text-xs sm:text-sm">备份画稿与色卡</button>
            <label class="btn-secondary px-3 py-1.5 rounded-lg text-xs sm:text-sm cursor-pointer">
              导入工程或备份
              <input id="import-json-input" type="file" accept=".json,application/json" class="hidden" />
            </label>
            <button id="proj-new-btn" class="btn-primary px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium">＋ 新建项目</button>
          </div>
        </div>

        ${filtered.length === 0 ? `
          <div class="paper-card rounded-2xl p-12 text-center space-y-3">
            <div class="text-ink-2 text-sm">暂无匹配的画稿，新建一个空白画布或导入图片开始创作吧。</div>
            <button id="proj-empty-new" class="btn-primary px-4 py-2 rounded-xl text-sm">新建画稿</button>
          </div>
        ` : `
          <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${filtered.map(p => projectCardHtml(p)).join('')}
          </div>
        `}
      </div>
    `;

    filtered.forEach(p => {
      const c = document.getElementById(`thumb-${p.id}`);
      if (c) renderProjectThumb(c, p);
    });

    const sInp = document.getElementById('proj-search');
    sInp.oninput = () => {
      APP.projectSearch = sInp.value;
      renderProjects(root);
      const again = document.getElementById('proj-search');
      if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
    };
    document.getElementById('proj-new-btn').onclick = () => openNewProjectModal('blank');
    const emptyBtn = document.getElementById('proj-empty-new');
    if (emptyBtn) emptyBtn.onclick = () => openNewProjectModal('blank');
    document.getElementById('backup-all').onclick = exportBackup;
    document.getElementById('import-json-input').onchange = handleImportJson;
    document.getElementById('proj-open-share-btn').onclick = openShareLookupModal;
    bindProjectCardEvents(root);
  }

  function exportBackup() {
    const backup = { app: 'dxj-backup', version: 1, projects: APP.projects, palettes: APP.palettes };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
    downloadDataUrl(url, '拼豆备份-' + Date.now() + '.json');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function restoreBackup(data) {
    const restored = Workspace.restore(data, APP.palettes);
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-3">恢复备份</h3>
      <p class="text-sm mb-4">将新增 ${restored.projects.length} 幅画稿、${restored.palettes.length} 套色卡，保留现有作品。</p>
      <div class="flex justify-end gap-2">
        <button id="m-cancel" class="btn-secondary px-4 py-2 rounded-xl text-sm">取消</button>
        <button id="m-ok" class="btn-primary px-4 py-2 rounded-xl text-sm">确认恢复</button>
      </div>
    `, () => {
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = () => {
        APP.palettes = APP.palettes.concat(restored.palettes);
        APP.projects = restored.projects.concat(APP.projects);
        workspace.track('palettes', APP.palettes);
        const saved = saveProjects();
        closeModal();
        renderCurrentView();
        if (saved) showToast('已恢复备份', 'success');
      };
    });
  }

  // Resolve embedded palettes before changing the workspace. Preview never imports data.
  function prepareDrawing(data, suffix) {
    const palette = data.palette || APP.palettes.find(p => p.id === (data.paletteId || 'pal_guofeng'));
    if (!palette) throw new Error('画稿缺少对应色卡');
    const drawing = {
      name: Workspace.projectName(data.name || '未命名画稿', suffix),
      paletteId: palette.id, width: data.width, height: data.height, cells: data.cells,
      completedColors: data.completedColors || {},
      settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'bead',
        drawMode: 'continuous', symmetry: 'none', guideInterval: 10, ...data.settings }
    };
    const result = Workspace.restore({ version: 1, projects: [drawing], palettes: [palette] }, APP.palettes);
    return { project: result.projects[0], palettes: result.palettes };
  }

  function addDrawing(data, suffix) {
    const { project, palettes } = prepareDrawing(data, suffix);
    if (palettes.length) {
      APP.palettes.push(...palettes);
      workspace.track('palettes', APP.palettes);
    }
    APP.projects.unshift(project);
    const saved = saveProjects();
    closeModal();
    navigate('editor', { projectId: project.id });
    if (saved) showToast('画稿已加入藏稿阁', 'success');
  }

  function openSharePreviewModal(shareData) {
    const snap = shareData.snapshot;
    try { prepareDrawing(snap, '（复刻）'); }
    catch (err) { return showToast('分享图纸数据不完整，无法复刻', 'error'); }
    openModal(`
      <div class="flex items-center justify-between mb-2">
        <h3 class="font-guofeng text-lg font-bold text-ink truncate">${escapeHtml(snap.name || '分享图纸')}</h3>
        <span class="text-[11px] font-mono px-2 py-0.5 rounded subtle-bg text-accent">${escapeHtml(shareData.code)}</span>
      </div>
      <div class="subtle-bg rounded-xl p-4 flex items-center justify-center mb-3">
        <canvas id="share-preview-canvas" width="240" height="240" class="w-56 h-56 rounded-lg"></canvas>
      </div>
      <div class="text-xs text-ink-2 flex items-center justify-between mb-4">
        <span>尺寸：${snap.width}×${snap.height} 豆</span>
        <span>浏览 ${shareData.viewCount || 1} 次 · 复刻 ${shareData.forkCount || 0} 次</span>
      </div>
      <div class="flex justify-end gap-2">
        <button id="sp-close" class="btn-secondary px-4 py-2 rounded-xl text-sm">关闭</button>
        <button id="sp-fork" class="btn-primary px-5 py-2 rounded-xl text-sm font-medium">复刻到我的藏稿阁</button>
      </div>
    `, () => {
      const c = document.getElementById('share-preview-canvas');
      if (c) renderProjectThumb(c, snap, snap.palette);
      document.getElementById('sp-close').onclick = closeModal;
      document.getElementById('sp-fork').onclick = () => {
        try {
          addDrawing(snap, '（复刻）');
          DB_API.forkShare(shareData.code).catch(() => {});
        } catch (err) { showToast(err.message, 'error'); }
      };
    });
  }

  function handleImportJson(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return showToast('工程文件过大（超过 20MB）', 'error');
    const reader = new FileReader();
    const origin = workspace;
    reader.onload = () => {
      if (origin !== workspace) return;
      try {
        const data = JSON.parse(reader.result);
        if (data?.app === 'dxj-backup') return restoreBackup(data);
        addDrawing(data, '（导入）');
      } catch (err) {
        showToast(err instanceof SyntaxError ? '文件格式不正确，导入失败' : err.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  // ==================== NEW PROJECT MODAL ====================
  function openNewProjectModal(defaultTab) {
    let tab = defaultTab || 'blank';
    let w = 29, h = 29;
    openModal(`
      <h3 class="font-guofeng text-xl font-bold text-ink">新建拼豆画稿</h3>
      <p class="text-xs text-ink-2 mt-0.5 mb-4">从空白画布起稿，或上传图片一键转换图纸。</p>
      <div class="grid grid-cols-2 gap-2 p-1 rounded-xl subtle-bg mb-4">
        <button id="np-tab-blank" class="py-1.5 rounded-lg text-sm font-medium transition">空白画布</button>
        <button id="np-tab-img" class="py-1.5 rounded-lg text-sm font-medium transition">图片转图纸</button>
      </div>
      <div id="np-body"></div>
    `, () => {
      function renderBody() {
        const b1 = document.getElementById('np-tab-blank');
        const b2 = document.getElementById('np-tab-img');
        b1.className = `py-1.5 rounded-lg text-sm font-medium transition ${tab === 'blank' ? 'panel-bg text-accent shadow-sm' : 'text-ink-2'}`;
        b2.className = `py-1.5 rounded-lg text-sm font-medium transition ${tab === 'img' ? 'panel-bg text-accent shadow-sm' : 'text-ink-2'}`;
        const body = document.getElementById('np-body');
        if (tab === 'blank') {
          body.innerHTML = `
            <div class="space-y-4">
              <div>
                <label class="block text-xs text-ink-2 mb-1">项目名称</label>
                <input id="np-name" type="text" maxlength="80" class="input-gf w-full px-3 py-2 text-sm" placeholder="例如：岁寒三友杯垫" value="未命名国风画稿" />
              </div>
              <div>
                <label class="block text-xs text-ink-2 mb-1.5">预设画布尺寸</label>
                <div class="grid grid-cols-4 gap-2 text-xs">
                  <button data-preset="16" class="np-preset btn-secondary py-2 rounded-lg">小 · 16×16</button>
                  <button data-preset="29" class="np-preset btn-secondary py-2 rounded-lg">单板 · 29×29</button>
                  <button data-preset="48" class="np-preset btn-secondary py-2 rounded-lg">大 · 48×48</button>
                  <button data-preset="64" class="np-preset btn-secondary py-2 rounded-lg">特大 · 64×64</button>
                </div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs text-ink-2 mb-1">画布宽度（4-200 豆）</label>
                  <input id="np-w" type="number" min="4" max="200" value="${w}" class="input-gf w-full px-3 py-1.5 text-sm" />
                </div>
                <div>
                  <label class="block text-xs text-ink-2 mb-1">画布高度（4-200 豆）</label>
                  <input id="np-h" type="number" min="4" max="200" value="${h}" class="input-gf w-full px-3 py-1.5 text-sm" />
                </div>
              </div>
              <div>
                <label class="block text-xs text-ink-2 mb-1">选用色卡</label>
                <select id="np-pal" class="input-gf w-full px-3 py-2 text-sm">
                  ${APP.palettes.map(p => `<option value="${p.id}">${escapeHtml(p.name)}（${p.colors.filter(c=>c.enabled).length} 色可用）</option>`).join('')}
                </select>
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button id="np-cancel" class="btn-secondary px-4 py-2 rounded-xl text-sm">取消</button>
                <button id="np-create" class="btn-primary px-5 py-2 rounded-xl text-sm font-medium">创建并打开工作台</button>
              </div>
            </div>
          `;
          body.querySelectorAll('.np-preset').forEach(btn => {
            btn.onclick = () => {
              const s = parseInt(btn.getAttribute('data-preset'), 10);
              document.getElementById('np-w').value = s;
              document.getElementById('np-h').value = s;
            };
          });
          document.getElementById('np-cancel').onclick = closeModal;
          document.getElementById('np-create').onclick = () => {
            const name = document.getElementById('np-name').value.trim() || '未命名画稿';
            const ww = Math.max(4, Math.min(200, parseInt(document.getElementById('np-w').value, 10) || 29));
            const hh = Math.max(4, Math.min(200, parseInt(document.getElementById('np-h').value, 10) || 29));
            const palId = document.getElementById('np-pal').value;
            const proj = {
              id: Workspace.id('proj'),
              name: Workspace.projectName(name), width: ww, height: hh, paletteId: palId,
              cells: new Array(ww * hh).fill(null),
              updatedAt: Date.now(),
              isSample: false,
              settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'bead', drawMode: 'continuous', symmetry: 'none', guideInterval: APP.prefs.guideInterval || 10 }
            };
            APP.projects.unshift(proj);
            saveProjects();
            closeModal();
            navigate('editor', { projectId: proj.id });
          };
        } else {
          body.innerHTML = `
            <div class="space-y-4 py-2">
              <div class="subtle-bg rounded-xl p-4 text-xs sm:text-sm text-ink-2 leading-relaxed">
                上传图片、拖动裁剪框取景、选择国风或通用色卡、调节亮度/饱和度、开启智能抠底与杂色归并，实时预览前后对比后一键生成可逐格精修的结构化拼豆图纸。
              </div>
              <div class="flex justify-end gap-2">
                <button id="np-cancel" class="btn-secondary px-4 py-2 rounded-xl text-sm">取消</button>
                <button id="np-go-conv" class="btn-primary px-5 py-2 rounded-xl text-sm font-medium">进入画卷转换工作台 →</button>
              </div>
            </div>
          `;
          document.getElementById('np-cancel').onclick = closeModal;
          document.getElementById('np-go-conv').onclick = () => {
            closeModal();
            navigate('converter', { replaceProjectId: null });
          };
        }
      }
      document.getElementById('np-tab-blank').onclick = () => { tab = 'blank'; renderBody(); };
      document.getElementById('np-tab-img').onclick = () => { tab = 'img'; renderBody(); };
      renderBody();
    });
  }

  // ==================== VIEW 3: STUDIO EDITOR ====================
  function initEditorState(projectId) {
    const proj = getProject(projectId);
    if (!proj) return;
    const pal = getPalette(proj.paletteId);
    const firstColor = pal.colors.find(c => c.enabled) || pal.colors[0];
    APP.editor.projectId = projectId;
    APP.editor.currentColorId = firstColor ? firstColor.id : null;
    APP.editor.history = [EditorCore.snapshot(proj, APP.editor)];
    APP.editor.historyIdx = 0;
    APP.editor.selection = null;
    APP.editor.progressMode = false;
    APP.editor.highlightColorId = null;

    APP.editor.dirty = false;
    APP.editor.saveState = 'saved';
    APP.editor.panX = 0;
    APP.editor.panY = 0;
    APP.editor.zoom = Math.max(8, Math.min(34, Math.floor(460 / Math.max(proj.width, proj.height))));
  }

  function pushHistory(proj) {
    const ed = APP.editor;
    ed.history = ed.history.slice(0, ed.historyIdx + 1);
    ed.history.push(EditorCore.snapshot(proj, ed));
    if (ed.history.length > 50) ed.history.shift();
    ed.historyIdx = ed.history.length - 1;
    proj.updatedAt = Date.now();
    ed.dirty = true;
    ed.saveState = 'saving';
    saveProjects();
    ed.dirty = false;
    ed.saveState = 'saved';
    updateEditorSideStats();
  }

  function setColorCompleted(proj, cid, done) {
    proj.completedColors ??= {};
    if (done) proj.completedColors[cid] = true;
    else delete proj.completedColors[cid];
    proj.updatedAt = Date.now();
    saveProjects();
  }

  function refreshPaletteControls(proj, colorId) {
    const ed = APP.editor;
    ed.currentColorId = colorId;
    ed.highlightColorId = null;
    const select = document.getElementById('ed-pal-switch');
    if (select) {
      select.innerHTML = paletteOptions(proj.paletteId);
      select.value = proj.paletteId;
      document.getElementById('ed-color-search').value = '';
      renderEditorSwatches();
    }
  }

  function paletteOptions(selected) {
    return APP.palettes.map(p =>
      `<option value="${escapeHtml(p.id)}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.name.split('·')[0].trim())}</option>`
    ).join('');
  }

  function moveHistory(step) {
    const ed = APP.editor;
    const proj = getProject(ed.projectId);
    const state = ed.history[ed.historyIdx + step];
    if (!proj || !state || ed.strokeChanged) return;
    const changePalette = proj.paletteId !== state.paletteId;
    const resize = proj.width !== state.width || proj.height !== state.height;
    if (changePalette) {
      ed.history[ed.historyIdx] = EditorCore.snapshot(proj, ed);
      proj.paletteId = state.paletteId;
      proj.completedColors = { ...state.completedColors };
      refreshPaletteControls(proj, state.currentColorId);
    }
    ed.historyIdx += step;
    proj.cells = state.cells.slice();
    proj.width = state.width;
    proj.height = state.height;
    proj.updatedAt = Date.now();
    saveProjects();
    if (resize) resetTransformedView(proj);
    drawEditorCanvas();
    updateEditorSideStats();
    showToast(step < 0 ? '已撤销' : '已重做');
  }
  function undoEditor() { moveHistory(-1); }
  function redoEditor() { moveHistory(1); }

  function resetTransformedView(proj) {
    APP.editor.selection = null;
    updateSelectionUI();
    fitEditorCanvas(proj);
  }

  function previewPaletteSwitch(proj, targetId) {
    const from = APP.palettes.find(p => p.id === proj.paletteId);
    const to = APP.palettes.find(p => p.id === targetId);
    if (!from || !to) return showToast('找不到色卡，已保留原画稿', 'error');
    if (from === to) return;
    let plan;
    try { plan = EditorCore.matchPalette(proj, from, to); }
    catch (err) { return showToast(err.message, 'error'); }
    const before = EditorCore.snapshot(proj, APP.editor);
    const paletteData = JSON.stringify([from, to]);
    const preview = { ...proj, paletteId: to.id, cells: plan.cells };
    const stats = computeProjectStats(preview);
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-3">切换画稿色卡</h3>
      <div class="grid grid-cols-2 gap-3 text-center text-xs">
        <div><canvas id="pal-before" width="400" height="400" class="w-full rounded-xl mb-2"></canvas>${escapeHtml(from.name)}</div>
        <div><canvas id="pal-after" width="400" height="400" class="w-full rounded-xl mb-2"></canvas>${escapeHtml(to.name)}</div>
      </div>
      <p class="text-sm mt-4">按 Lab 色差匹配近似色，用色从 ${plan.mapping.size} 色变为 ${stats.colorCount} 色，保留 ${stats.used} 颗豆。切换后可撤销。</p>
      <div class="flex justify-end gap-2 mt-4">
        <button id="m-cancel" class="btn-secondary px-4 py-2 rounded-xl text-sm">取消</button>
        <button id="m-ok" class="btn-primary px-4 py-2 rounded-xl text-sm">确认切换</button>
      </div>
    `, () => {
      renderProjectThumb(document.getElementById('pal-before'), proj);
      renderProjectThumb(document.getElementById('pal-after'), preview);
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = () => {
        closeModal();
        const ed = APP.editor;
        if (getProject(ed.projectId) !== proj || proj.paletteId !== before.paletteId ||
            before.width !== proj.width || before.height !== proj.height ||
            before.cells.some((v, i) => proj.cells[i] !== v) ||
            JSON.stringify([getPalette(from.id), getPalette(to.id)]) !== paletteData) {
          return showToast('画稿或色卡已更新，请重新预览', 'error');
        }
        ed.history[ed.historyIdx] = EditorCore.snapshot(proj, ed);
        proj.paletteId = to.id;
        proj.cells = plan.cells;
        proj.completedColors = EditorCore.mapProgress(plan.mapping, proj.completedColors || {});
        refreshPaletteControls(proj, plan.mapping.get(ed.currentColorId) || plan.first);
        pushHistory(proj);
        drawEditorCanvas();
      };
    });
  }

  function renderEditor(root) {
    const proj = getProject(APP.editor.projectId);
    if (!proj) {
      root.innerHTML = `<div class="p-12 text-center space-y-3"><div class="text-ink-2">找不到这个画稿，可能已被删除。</div><button id="back-to-projs" class="btn-primary px-4 py-2 rounded-lg text-sm">返回藏稿阁</button></div>`;
      document.getElementById('back-to-projs').onclick = () => navigate('projects');
      return;
    }
    const ed = APP.editor;
    const st = proj.settings;
    const pal = getPalette(proj.paletteId);

    root.innerHTML = `
      <div class="flex-1 flex flex-col h-[calc(100vh-56px)] overflow-hidden select-none">
        <!-- Editor Top Bar -->
        <div class="panel-bg border-b border-ink px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <button id="ed-back" class="btn-ghost px-2 py-1 rounded-lg text-xs">← 返回</button>
            <input id="ed-title-input" type="text" maxlength="80" value="${escapeHtml(proj.name)}" class="font-guofeng font-bold text-sm sm:text-base bg-transparent border border-transparent hover:border-ink focus:border-[var(--accent-primary)] rounded px-2 py-0.5 outline-none text-ink w-40 sm:w-56 truncate" title="点击修改项目名称" />
            <span id="ed-save-badge" class="hidden sm:inline text-[11px] px-2 py-0.5 rounded-full subtle-bg text-ink-2">${failedWrites.has(workspace.key) ? '保存失败，请下载备份' : '已保存 · 本地'}</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button id="ed-undo" class="btn-secondary px-2.5 py-1 rounded-lg text-xs" title="撤销 (Ctrl+Z)">↶ 撤销</button>
            <button id="ed-redo" class="btn-secondary px-2.5 py-1 rounded-lg text-xs" title="重做 (Ctrl+Shift+Z)">↷ 重做</button>
            <button id="ed-replace-img" class="btn-secondary px-2.5 py-1 rounded-lg text-xs hidden sm:inline-flex" title="用图片转换替换当前画布">🖼 图片覆写</button>
            <button id="ed-progress-toggle" class="btn-secondary px-2.5 py-1 rounded-lg text-xs ${ed.progressMode ? 'active' : ''}" title="拼搭打卡高亮模式">✓ 拼搭打卡</button>
            <button id="ed-export-btn" class="btn-primary px-3 py-1 rounded-lg text-xs font-medium">导出图纸</button>
            <button id="ed-toggle-right" class="btn-secondary px-2 py-1 rounded-lg text-xs" title="展开/收起右侧面板">${ed.rightPanelOpen ? '收起栏' : '展开栏'}</button>
          </div>
        </div>

        <!-- Secondary Control Bar -->
        <div class="subtle-bg border-b border-ink px-3 py-1.5 flex items-center justify-between gap-2 overflow-x-auto text-xs">
          <div class="flex items-center gap-1.5 shrink-0">
            <button id="opt-grid" class="btn-ghost px-2 py-1 rounded ${st.showGrid ? 'active' : ''}">网格</button>
            <button id="opt-coords" class="btn-ghost px-2 py-1 rounded ${st.showCoords ? 'active' : ''}">坐标</button>
            <button id="opt-codes" class="btn-ghost px-2 py-1 rounded ${st.showCodes ? 'active' : ''}">色号</button>
            <span class="text-ink-3">|</span>
            <select id="opt-render" class="input-gf px-2 py-0.5 text-xs" title="拼豆渲染风格">
              <option value="bead" ${st.renderMode === 'bead' ? 'selected' : ''}>圆形拼豆</option>
              <option value="jade" ${st.renderMode === 'jade' ? 'selected' : ''}>温润玉豆</option>
              <option value="pixel" ${st.renderMode === 'pixel' ? 'selected' : ''}>像素方块</option>
            </select>
            <select id="opt-drawmode" class="input-gf px-2 py-0.5 text-xs" title="单豆/连续落豆">
              <option value="continuous" ${st.drawMode === 'continuous' ? 'selected' : ''}>连续铺豆</option>
              <option value="single" ${st.drawMode === 'single' ? 'selected' : ''}>单豆精修</option>
            </select>
            <select id="opt-symmetry" class="input-gf px-2 py-0.5 text-xs" title="国风对称绘制模式">
              <option value="none" ${st.symmetry === 'none' ? 'selected' : ''}>对称：关闭</option>
              <option value="h" ${st.symmetry === 'h' ? 'selected' : ''}>左右对称</option>
              <option value="v" ${st.symmetry === 'v' ? 'selected' : ''}>上下对称</option>
              <option value="quad" ${st.symmetry === 'quad' ? 'selected' : ''}>四象对称</option>
            </select>
            <select id="opt-guide" class="input-gf px-2 py-0.5 text-xs" title="豆板分块辅助线">
              <option value="0" ${!st.guideInterval ? 'selected' : ''}>分块线：无</option>
              <option value="5" ${st.guideInterval === 5 ? 'selected' : ''}>每 5 格</option>
              <option value="10" ${st.guideInterval === 10 ? 'selected' : ''}>每 10 格</option>
              <option value="29" ${st.guideInterval === 29 ? 'selected' : ''}>29 豆板线</option>
            </select>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button id="tf-fliph" class="btn-ghost px-1.5 py-1 rounded" title="水平翻转画布">⇄</button>
            <button id="tf-flipv" class="btn-ghost px-1.5 py-1 rounded" title="垂直翻转画布">⇅</button>
            <button id="tf-rot" class="btn-ghost px-1.5 py-1 rounded" title="顺时针旋转 90°">↻</button>
            <span class="text-ink-3">|</span>
            <button id="ed-zoom-out" class="btn-ghost px-2 py-0.5 rounded font-bold">－</button>
            <span id="ed-zoom-label" class="w-11 text-center font-mono text-[11px]">${Math.round(ed.zoom / 22 * 100)}%</span>
            <button id="ed-zoom-in" class="btn-ghost px-2 py-0.5 rounded font-bold">＋</button>
            <button id="ed-zoom-fit" class="btn-ghost px-2 py-0.5 rounded">适应</button>
          </div>
        </div>

        <!-- Main Workspace Split -->
        <div class="flex-1 flex overflow-hidden relative">
          <!-- Left Vertical Tool Strip -->
          <aside class="w-14 panel-bg border-r border-ink flex flex-col items-center py-2.5 gap-1.5 shrink-0 z-10">
            ${[
              ['brush', '✎', '画笔 (B)'],
              ['eraser', '⌫', '橡皮 (E)'],
              ['fill', '🪣', '填充 (G)'],
              ['eyedropper', '💧', '吸管 (I)'],
              ['select', '⬚', '选区 (M)'],
              ['pan', '✋', '平移 (H)'],
              ['zoom', '🔍', '缩放 (Z)']
            ].map(([id, ico, tip]) => `
              <button data-tool="${id}" title="${tip}" class="tool-btn btn-ghost w-10 h-10 rounded-xl flex flex-col items-center justify-center text-sm ${ed.tool === id ? 'active' : ''}">
                <span>${ico}</span>
                <span class="text-[9px] leading-none mt-0.5">${tip.slice(0,2)}</span>
              </button>
            `).join('')}
            <div class="flex-1"></div>
            <button id="ed-clear-sel-btn" class="hidden btn-ghost w-10 py-1 rounded-lg text-[10px] text-red-600" title="清空选区内容">清选</button>
          </aside>

          <!-- Center Canvas Stage -->
          <div id="canvas-stage" class="flex-1 relative overflow-hidden" style="background:var(--bg-canvas)">
            <canvas id="bead-canvas" class="w-full h-full block"></canvas>
            ${ed.progressMode ? `
              <div id="progress-banner" class="absolute top-3 left-1/2 -translate-x-1/2 paper-card px-4 py-1.5 rounded-full text-xs flex items-center gap-3 shadow-md">
                <span class="text-accent font-medium">拼搭打卡模式</span>
                <span id="progress-summary" class="text-ink-2">点击右侧色卡可高亮对应拼豆</span>
                <button id="clear-highlight-btn" class="text-accent underline hidden">显示全部</button>
              </div>
            ` : ''}
          </div>

          <!-- Right Inspector Panel -->
          <aside id="ed-right-panel" class="${ed.rightPanelOpen ? 'flex' : 'hidden'} w-72 sm:w-80 panel-bg border-l border-ink flex-col overflow-hidden shrink-0">
            <!-- Tabs inside right panel -->
            <div class="grid grid-cols-2 border-b border-ink text-xs font-medium shrink-0">
              <button id="rp-tab-palette" class="py-2.5 text-accent border-b-2 border-[var(--accent-primary)]">色卡选色</button>
              <button id="rp-tab-bom" class="py-2.5 text-ink-2">材料统计与实寸</button>
            </div>

            <!-- Subpanel 1: Palette Picker -->
            <div id="rp-panel-palette" class="flex-1 flex flex-col overflow-hidden p-3 space-y-3">
              <div id="ed-current-color-box" class="subtle-bg rounded-xl p-2.5 flex items-center gap-2.5"></div>
              <div class="flex items-center gap-1.5">
                <input id="ed-color-search" type="text" placeholder="搜色号或名称..." class="input-gf flex-1 px-2.5 py-1 text-xs" />
                <select id="ed-pal-switch" class="input-gf px-1.5 py-1 text-xs max-w-[110px]" title="切换项目色卡">
                  ${paletteOptions(proj.paletteId)}
                </select>
              </div>
              <div id="ed-swatch-grid" class="flex-1 overflow-y-auto grid grid-cols-5 gap-1.5 content-start pr-0.5"></div>
            </div>

            <!-- Subpanel 2: BOM & Physical Info -->
            <div id="rp-panel-bom" class="hidden flex-1 flex-col overflow-hidden p-3 space-y-3">
              <div class="subtle-bg rounded-xl p-2.5 space-y-1.5 text-xs">
                <div class="flex items-center justify-between">
                  <span class="text-ink-2">拼豆规格</span>
                  <div class="flex gap-1">
                    <button data-beadmm="2.6" class="beadmm-btn px-2 py-0.5 rounded border ${APP.prefs.beadSizeMm === 2.6 ? 'btn-primary' : 'btn-secondary'}">2.6mm</button>
                    <button data-beadmm="5" class="beadmm-btn px-2 py-0.5 rounded border ${APP.prefs.beadSizeMm === 5 ? 'btn-primary' : 'btn-secondary'}">5.0mm</button>
                  </div>
                </div>
                <div id="ed-info-metrics" class="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 border-t border-ink text-[11px]"></div>
              </div>
              <div class="text-xs font-medium text-ink flex items-center justify-between">
                <span>各色用量统计（点击高亮）</span>
                <span id="bom-progress-pct" class="text-accent font-mono"></span>
              </div>
              <div id="ed-bom-list" class="flex-1 overflow-y-auto space-y-1.5 pr-0.5"></div>
            </div>
          </aside>
        </div>

        <!-- Bottom Status Bar -->
        <footer class="panel-bg border-t border-ink px-3 py-1 text-[11px] text-ink-2 flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-3">
            <span id="st-tool">工具：画笔</span>
            <span id="st-coords">坐标：—</span>
            <span id="st-sel" class="hidden text-accent"></span>
          </div>
          <div class="flex items-center gap-3">
            <span id="st-size">${proj.width}×${proj.height} 格</span>
            <span id="st-used">用豆 0 颗</span>
          </div>
        </footer>
      </div>
    `;

    // Bind editor controls
    document.getElementById('ed-back').onclick = () => navigate('projects');
    const titleInp = document.getElementById('ed-title-input');
    titleInp.onchange = () => {
      const v = titleInp.value.trim();
      if (v) { proj.name = Workspace.projectName(v); titleInp.value = proj.name; proj.updatedAt = Date.now(); saveProjects(); showToast('已保存项目名称'); }
    };
    document.getElementById('ed-undo').onclick = undoEditor;
    document.getElementById('ed-redo').onclick = redoEditor;
    document.getElementById('ed-replace-img').onclick = () => navigate('converter', { replaceProjectId: proj.id });
    document.getElementById('ed-export-btn').onclick = () => openExportModal(proj);
    document.getElementById('ed-toggle-right').onclick = () => {
      ed.rightPanelOpen = !ed.rightPanelOpen;
      renderEditor(root);
    };
    document.getElementById('ed-progress-toggle').onclick = () => {
      ed.progressMode = !ed.progressMode;
      if (!ed.progressMode) ed.highlightColorId = null;
      renderEditor(root);
      if (ed.progressMode) {
        // Switch right panel to BOM tab automatically
        switchRightTab('bom');
      }
    };
    const clearHl = document.getElementById('clear-highlight-btn');
    if (clearHl) clearHl.onclick = () => { ed.highlightColorId = null; drawEditorCanvas(); updateEditorSideStats(); };

    // Secondary toolbar
    document.getElementById('opt-grid').onclick = () => { st.showGrid = !st.showGrid; saveProjects(); renderEditor(root); };
    document.getElementById('opt-coords').onclick = () => { st.showCoords = !st.showCoords; saveProjects(); renderEditor(root); };
    document.getElementById('opt-codes').onclick = () => { st.showCodes = !st.showCodes; saveProjects(); renderEditor(root); };
    document.getElementById('opt-render').onchange = (e) => { st.renderMode = e.target.value; saveProjects(); drawEditorCanvas(); };
    document.getElementById('opt-drawmode').onchange = (e) => { st.drawMode = e.target.value; saveProjects(); };
    document.getElementById('opt-symmetry').onchange = (e) => { st.symmetry = e.target.value; saveProjects(); drawEditorCanvas(); };
    document.getElementById('opt-guide').onchange = (e) => {
      st.guideInterval = parseInt(e.target.value, 10) || 0;
      APP.prefs.guideInterval = st.guideInterval;
      savePrefs(); saveProjects(); drawEditorCanvas();
    };

    // Quick Canvas Transforms
    document.getElementById('tf-fliph').onclick = () => transformCanvas(proj, 'fliph');
    document.getElementById('tf-flipv').onclick = () => transformCanvas(proj, 'flipv');
    document.getElementById('tf-rot').onclick = () => transformCanvas(proj, 'rot90');

    // Zoom buttons
    document.getElementById('ed-zoom-in').onclick = () => setEditorZoom(ed.zoom * 1.2);
    document.getElementById('ed-zoom-out').onclick = () => setEditorZoom(ed.zoom / 1.2);
    document.getElementById('ed-zoom-fit').onclick = () => fitEditorCanvas(proj);

    // Tool buttons
    root.querySelectorAll('[data-tool]').forEach(btn => {
      btn.onclick = () => selectTool(btn.getAttribute('data-tool'));
    });
    document.getElementById('ed-clear-sel-btn').onclick = () => clearSelectionCells(proj);

    // Right panel tabs
    function switchRightTab(tab) {
      const p1 = document.getElementById('rp-panel-palette');
      const p2 = document.getElementById('rp-panel-bom');
      const t1 = document.getElementById('rp-tab-palette');
      const t2 = document.getElementById('rp-tab-bom');
      if (!p1 || !p2) return;
      if (tab === 'palette') {
        p1.classList.remove('hidden'); p2.classList.add('hidden'); p2.classList.remove('flex');
        t1.className = 'py-2.5 text-accent border-b-2 border-[var(--accent-primary)]';
        t2.className = 'py-2.5 text-ink-2';
      } else {
        p1.classList.add('hidden'); p2.classList.remove('hidden'); p2.classList.add('flex');
        t2.className = 'py-2.5 text-accent border-b-2 border-[var(--accent-primary)]';
        t1.className = 'py-2.5 text-ink-2';
      }
    }
    document.getElementById('rp-tab-palette').onclick = () => switchRightTab('palette');
    document.getElementById('rp-tab-bom').onclick = () => switchRightTab('bom');

    document.getElementById('ed-color-search').oninput = () => renderEditorSwatches();
    document.getElementById('ed-pal-switch').onchange = (e) => {
      const target = e.target.value;
      e.target.value = proj.paletteId;
      previewPaletteSwitch(proj, target);
    };

    root.querySelectorAll('.beadmm-btn').forEach(btn => {
      btn.onclick = () => {
        APP.prefs.beadSizeMm = parseFloat(btn.getAttribute('data-beadmm'));
        savePrefs();
        root.querySelectorAll('.beadmm-btn').forEach(b => {
          const active = parseFloat(b.getAttribute('data-beadmm')) === APP.prefs.beadSizeMm;
          b.className = `beadmm-btn px-2 py-0.5 rounded border ${active ? 'btn-primary' : 'btn-secondary'}`;
        });
        updateEditorSideStats();
      };
    });

    renderEditorSwatches();
    updateEditorSideStats();
    setupCanvasInteractions(proj);
    requestAnimationFrame(() => {
      resizeEditorCanvas();
      fitEditorCanvas(proj);
    });
  }

  function transformCanvas(proj, op) {
    const w = proj.width, h = proj.height;
    const old = proj.cells;
    if (op === 'fliph') {
      const next = new Array(w * h).fill(null);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) next[y * w + (w - 1 - x)] = old[y * w + x];
      proj.cells = next;
    } else if (op === 'flipv') {
      const next = new Array(w * h).fill(null);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) next[(h - 1 - y) * w + x] = old[y * w + x];
      proj.cells = next;
    } else if (op === 'rot90') {
      const nw = h, nh = w;
      const next = new Array(nw * nh).fill(null);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) next[x * nw + (nw - 1 - y)] = old[y * w + x];
      proj.width = nw; proj.height = nh; proj.cells = next;
      resetTransformedView(proj);
    }
    pushHistory(proj);
    drawEditorCanvas();
    showToast(op === 'fliph' ? '已水平翻转' : (op === 'flipv' ? '已垂直翻转' : '已顺时针旋转 90°'));
  }

  function selectTool(tool) {
    APP.editor.tool = tool;
    const names = { brush: '画笔', eraser: '橡皮擦', fill: '油漆桶填充', eyedropper: '吸管取色', select: '矩形选区', pan: '移动画布', zoom: '缩放视图' };
    const st = document.getElementById('st-tool');
    if (st) st.textContent = '工具：' + (names[tool] || tool);
    document.querySelectorAll('[data-tool]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tool') === tool);
    });
    const canvas = document.getElementById('bead-canvas');
    if (canvas) {
      canvas.style.cursor = tool === 'pan' ? 'grab' : (tool === 'zoom' ? 'zoom-in' : (tool === 'eyedropper' ? 'crosshair' : 'cell'));
    }
  }

  function renderEditorSwatches() {
    const proj = getProject(APP.editor.projectId);
    if (!proj) return;
    const pal = getPalette(proj.paletteId);
    const curBox = document.getElementById('ed-current-color-box');
    const grid = document.getElementById('ed-swatch-grid');
    const q = (document.getElementById('ed-color-search')?.value || '').trim().toLowerCase();
    const cur = pal.colors.find(c => c.id === APP.editor.currentColorId);

    if (curBox) {
      if (cur) {
        curBox.innerHTML = `
          <div class="w-9 h-9 rounded-lg border border-black/15 shrink-0 shadow-inner" style="background:${cur.hex}"></div>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-semibold text-ink truncate">${escapeHtml(cur.name)} <span class="font-mono text-accent">${escapeHtml(cur.code)}</span></div>
            <div class="text-[11px] text-ink-3 font-mono">${cur.hex} · ${escapeHtml(cur.group || '通用')}</div>
          </div>
        `;
      } else {
        curBox.innerHTML = `<div class="text-xs text-ink-3">请在下方点击选择颜色</div>`;
      }
    }

    if (grid) {
      const list = pal.colors.filter(c => c.enabled && (!q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.hex.toLowerCase().includes(q)));
      grid.innerHTML = list.map(c => {
        const active = c.id === APP.editor.currentColorId;
        return `
          <button data-pick-color="${c.id}" title="${escapeHtml(c.code + ' ' + c.name + ' ' + c.hex)}"
            class="h-11 rounded-lg border transition flex flex-col items-center justify-center text-[9px] font-mono ${active ? 'ring-2 ring-[var(--accent-primary)] scale-105 z-10' : 'border-black/15 hover:scale-105'}"
            style="background:${c.hex};color:${contrastText(c.hex)}">
            <span class="font-bold leading-none">${escapeHtml(c.code)}</span>
            <span class="truncate max-w-[90%] leading-tight mt-0.5 opacity-90">${escapeHtml(c.name.slice(0,3))}</span>
          </button>
        `;
      }).join('');
      grid.querySelectorAll('[data-pick-color]').forEach(btn => {
        btn.onclick = () => {
          APP.editor.currentColorId = btn.getAttribute('data-pick-color');
          if (APP.editor.tool === 'eraser' || APP.editor.tool === 'pan') selectTool('brush');
          renderEditorSwatches();
        };
      });
    }
  }

  function updateEditorSideStats() {
    const proj = getProject(APP.editor.projectId);
    if (!proj) return;
    const stats = computeProjectStats(proj);
    const size = document.getElementById("st-size");
    if (size) size.textContent = `${proj.width}×${proj.height} 格`;
    const stUsed = document.getElementById('st-used');
    if (stUsed) stUsed.textContent = `用豆 ${stats.used} 颗 · ${stats.colorCount} 色`;

    const metrics = document.getElementById('ed-info-metrics');
    if (metrics) {
      metrics.innerHTML = `
        <div>成品尺寸：<b class="text-ink">${stats.cmW}×${stats.cmH} cm</b></div>
        <div>参考克重：<b class="text-ink">约 ${stats.weightG} g</b></div>
        <div>标准豆板：<b class="text-ink">${stats.boards} 块 (${stats.boardsDesc})</b></div>
        <div>用豆 / 空位：<b class="text-ink">${stats.used}</b> / ${stats.empty}</div>
      `;
    }

    const ed = APP.editor;
    const doneBeads = stats.list.reduce((acc, item) => acc + (proj.completedColors?.[item.color.id] ? item.count : 0), 0);
    const pct = stats.used ? Math.round(doneBeads / stats.used * 100) : 0;
    const pctEl = document.getElementById('bom-progress-pct');
    if (pctEl) pctEl.textContent = ed.progressMode ? `${pct}% (${doneBeads}/${stats.used})` : `${stats.colorCount} 色`;

    const progSum = document.getElementById('progress-summary');
    const clearHl = document.getElementById('clear-highlight-btn');
    if (progSum) {
      const hlColor = ed.highlightColorId ? getColorMap(proj.paletteId)[ed.highlightColorId] : null;
      progSum.textContent = hlColor
        ? `当前高亮：${hlColor.code} ${hlColor.name} · 总进度 ${pct}%`
        : `总进度：${doneBeads} / ${stats.used} 颗 (${pct}%)`;
    }
    if (clearHl) clearHl.classList.toggle('hidden', !ed.highlightColorId);

    const bom = document.getElementById('ed-bom-list');
    if (bom) {
      if (stats.list.length === 0) {
        bom.innerHTML = `<div class="text-xs text-ink-3 py-6 text-center">画布上还没有拼豆，绘制后这里会实时统计用量。</div>`;
      } else {
        bom.innerHTML = stats.list.map(item => {
          const c = item.color;
          const isHl = ed.highlightColorId === c.id;
          const isDone = !!proj.completedColors?.[c.id];
          return `
            <div data-bom-color="${c.id}" class="flex items-center gap-2 p-1.5 rounded-lg border cursor-pointer transition ${isHl ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]' : 'border-ink hover:bg-black/5'} ${isDone ? 'opacity-60' : ''}">
              <input type="checkbox" data-bom-check="${c.id}" ${isDone ? 'checked' : ''} class="w-3.5 h-3.5 shrink-0" title="标记此色已拼完" />
              <span class="w-5 h-5 rounded border border-black/15 shrink-0" style="background:${c.hex}"></span>
              <div class="min-w-0 flex-1 leading-tight">
                <div class="text-xs font-medium text-ink truncate">${escapeHtml(c.code)} ${escapeHtml(c.name)}</div>
              </div>
              <span class="text-xs font-mono font-semibold text-ink">${item.count}</span>
            </div>
          `;
        }).join('');
        bom.querySelectorAll('[data-bom-check]').forEach(chk => {
          chk.onclick = (e) => {
            e.stopPropagation();
            const cid = chk.getAttribute('data-bom-check');
            setColorCompleted(proj, cid, chk.checked);
            updateEditorSideStats();
            drawEditorCanvas();
          };
        });
        bom.querySelectorAll('[data-bom-color]').forEach(row => {
          row.onclick = () => {
            const cid = row.getAttribute('data-bom-color');
            ed.highlightColorId = (ed.highlightColorId === cid) ? null : cid;
            ed.currentColorId = cid;
            renderEditorSwatches();
            updateEditorSideStats();
            drawEditorCanvas();
          };
        });
      }
    }
  }

  // ==================== CANVAS DRAWING & INTERACTION ====================
  function resizeEditorCanvas() {
    const stage = document.getElementById('canvas-stage');
    const canvas = document.getElementById('bead-canvas');
    if (!stage || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = stage.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    drawEditorCanvas();
  }

  function fitEditorCanvas(proj) {
    const stage = document.getElementById('canvas-stage');
    if (!stage || !proj) return;
    const rect = stage.getBoundingClientRect();
    const pad = proj.settings.showCoords ? 64 : 36;
    const z = Math.max(6, Math.min(44, Math.floor(Math.min((rect.width - pad) / proj.width, (rect.height - pad) / proj.height))));
    APP.editor.zoom = z;
    APP.editor.panX = Math.floor((rect.width - proj.width * z) / 2);
    APP.editor.panY = Math.floor((rect.height - proj.height * z) / 2);
    const lbl = document.getElementById('ed-zoom-label');
    if (lbl) lbl.textContent = Math.round(z / 22 * 100) + '%';
    drawEditorCanvas();
  }

  function setEditorZoom(newZoom, anchorX, anchorY) {
    const stage = document.getElementById('canvas-stage');
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const ax = anchorX !== undefined ? anchorX : rect.width / 2;
    const ay = anchorY !== undefined ? anchorY : rect.height / 2;
    const oldZ = APP.editor.zoom;
    const z = Math.max(5, Math.min(64, newZoom));
    APP.editor.panX = ax - (ax - APP.editor.panX) * (z / oldZ);
    APP.editor.panY = ay - (ay - APP.editor.panY) * (z / oldZ);
    APP.editor.zoom = z;
    const lbl = document.getElementById('ed-zoom-label');
    if (lbl) lbl.textContent = Math.round(z / 22 * 100) + '%';
    drawEditorCanvas();
  }

  function drawBeadCell(ctx, x, y, size, hex, mode) {
    if (mode === 'pixel') {
      ctx.fillStyle = hex;
      ctx.fillRect(x, y, size, size);
    } else if (mode === 'jade') {
      const cx = x + size / 2, cy = y + size / 2, r = size * 0.46;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.fill();
      // Soft jade sheen
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.48)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.05)');
      grad.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = grad;
      ctx.fill();
      // Small center hole
      if (size >= 10) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fill();
      }
    } else {
      // Classic round perler bead
      const cx = x + size / 2, cy = y + size / 2, r = size * 0.45;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = Math.max(0.6, size * 0.04);
      ctx.stroke();
      if (size >= 9) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.42)';
        ctx.fill();
      }
    }
  }

  let framePending = false;
  function drawEditorCanvas() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(() => {
      framePending = false;
      paintEditorFrame();
    });
  }

  function paintEditorFrame() {
    const proj = getProject(APP.editor.projectId);
    const canvas = document.getElementById('bead-canvas');
    if (!proj || !canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.width / dpr, ch = canvas.height / dpr;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cw, ch);

    const ed = APP.editor;
    const st = proj.settings;
    const z = ed.zoom;
    const ox = ed.panX, oy = ed.panY;
    const boardW = proj.width * z, boardH = proj.height * z;
    const colorMap = getColorMap(proj.paletteId);

    // Board paper shadow & checkerboard
    ctx.save();
    ctx.shadowColor = 'rgba(30, 20, 10, 0.16)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#FBF8F2';
    ctx.fillRect(ox, oy, boardW, boardH);
    ctx.restore();

    const x0 = Math.max(0, Math.floor(-ox / z) - 1);
    const y0 = Math.max(0, Math.floor(-oy / z) - 1);
    const x1 = Math.min(proj.width, Math.ceil((cw - ox) / z) + 1);
    const y1 = Math.min(proj.height, Math.ceil((ch - oy) / z) + 1);
    // Subtle checkerboard for empty cells
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#F9F5EC' : '#EFE9DC';
        ctx.fillRect(ox + x * z, oy + y * z, z, z);
      }
    }

    // Draw beads
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const cid = proj.cells[y * proj.width + x];
        if (!cid || !colorMap[cid]) continue;
        const col = colorMap[cid];
        const px = ox + x * z, py = oy + y * z;
        const dimmed = (ed.highlightColorId && ed.highlightColorId !== cid) || (ed.progressMode && proj.completedColors?.[cid] && !ed.highlightColorId);
        ctx.save();
        if (dimmed) ctx.globalAlpha = 0.16;
        drawBeadCell(ctx, px, py, z, col.hex, st.renderMode);
        if (ed.highlightColorId && ed.highlightColorId === cid) {
          ctx.strokeStyle = '#B33A2E';
          ctx.lineWidth = Math.max(1.5, z * 0.08);
          ctx.strokeRect(px + 1, py + 1, z - 2, z - 2);
        }
        if (st.showCodes && z >= 18 && !dimmed) {
          ctx.fillStyle = contrastText(col.hex);
          ctx.font = `600 ${Math.max(8, Math.floor(z * 0.30))}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(col.code, px + z / 2, py + z / 2);
        }
        ctx.restore();
      }
    }

    // Grid lines
    if (st.showGrid && z >= 6) {
      ctx.strokeStyle = 'rgba(70, 54, 42, 0.14)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let x = 0; x <= proj.width; x++) {
        ctx.moveTo(ox + x * z, oy); ctx.lineTo(ox + x * z, oy + boardH);
      }
      for (let y = 0; y <= proj.height; y++) {
        ctx.moveTo(ox, oy + y * z); ctx.lineTo(ox + boardW, oy + y * z);
      }
      ctx.stroke();
    }

    // Major guide lines (5 / 10 / 29 pegboard)
    if (st.guideInterval && st.guideInterval > 0) {
      ctx.strokeStyle = st.guideInterval === 29 ? 'rgba(179, 58, 46, 0.55)' : 'rgba(184, 135, 61, 0.45)';
      ctx.lineWidth = st.guideInterval === 29 ? 1.8 : 1.2;
      ctx.beginPath();
      for (let x = st.guideInterval; x < proj.width; x += st.guideInterval) {
        ctx.moveTo(ox + x * z, oy); ctx.lineTo(ox + x * z, oy + boardH);
      }
      for (let y = st.guideInterval; y < proj.height; y += st.guideInterval) {
        ctx.moveTo(ox, oy + y * z); ctx.lineTo(ox + boardW, oy + y * z);
      }
      ctx.stroke();
    }

    // Symmetry axes
    if (st.symmetry && st.symmetry !== 'none') {
      ctx.save();
      ctx.strokeStyle = 'rgba(179, 58, 46, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (st.symmetry === 'h' || st.symmetry === 'quad') {
        ctx.moveTo(ox + boardW / 2, oy - 6);
        ctx.lineTo(ox + boardW / 2, oy + boardH + 6);
      }
      if (st.symmetry === 'v' || st.symmetry === 'quad') {
        ctx.moveTo(ox - 6, oy + boardH / 2);
        ctx.lineTo(ox + boardW + 6, oy + boardH / 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Outer border
    ctx.strokeStyle = 'rgba(70, 54, 42, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox, oy, boardW, boardH);

    // Coordinates
    if (st.showCoords && z >= 10) {
      const step = z >= 16 ? 1 : (z >= 10 ? 5 : 10);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink-secondary').trim() || '#685B52';
      ctx.font = `${Math.min(11, Math.max(8, Math.floor(z * 0.42)))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let x = 0; x < proj.width; x++) {
        if (step === 1 || (x + 1) % step === 0 || x === 0) {
          ctx.fillText(String(x + 1), ox + (x + 0.5) * z, oy - 11);
        }
      }
      ctx.textAlign = 'right';
      for (let y = 0; y < proj.height; y++) {
        if (step === 1 || (y + 1) % step === 0 || y === 0) {
          ctx.fillText(String(y + 1), ox - 7, oy + (y + 0.5) * z);
        }
      }
    }

    // Selection marquee
    if (ed.selection) {
      const s = ed.selection;
      ctx.save();
      ctx.fillStyle = 'rgba(179, 58, 46, 0.12)';
      ctx.strokeStyle = '#B33A2E';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(ox + s.x * z, oy + s.y * z, s.w * z, s.h * z);
      ctx.strokeRect(ox + s.x * z, oy + s.y * z, s.w * z, s.h * z);
      ctx.restore();
    }

    // Hover cell indicator
    if (ed.hoverCell && ed.tool !== 'pan') {
      const { x, y } = ed.hoverCell;
      ctx.strokeStyle = '#B33A2E';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ox + x * z + 0.5, oy + y * z + 0.5, z - 1, z - 1);
    }

    ctx.restore();
  }

  function getSymmetricCoords(proj, x, y) {
    const pts = [[x, y]];
    const sym = proj.settings.symmetry;
    const mx = proj.width - 1 - x;
    const my = proj.height - 1 - y;
    if (sym === 'h') pts.push([mx, y]);
    else if (sym === 'v') pts.push([x, my]);
    else if (sym === 'quad') pts.push([mx, y], [x, my], [mx, my]);
    return pts;
  }

  function applyCellPaint(proj, x, y, val) {
    let changed = false;
    const pts = getSymmetricCoords(proj, x, y);
    for (const [px, py] of pts) {
      if (px < 0 || py < 0 || px >= proj.width || py >= proj.height) continue;
      const idx = py * proj.width + px;
      if (proj.cells[idx] !== val) {
        proj.cells[idx] = val;
        changed = true;
      }
    }
    return changed;
  }

  function floodFill(proj, sx, sy, targetVal) {
    const startIdx = sy * proj.width + sx;
    const orig = proj.cells[startIdx];
    if (orig === targetVal) return false;
    const stack = [[sx, sy]];
    const visited = new Uint8Array(proj.width * proj.height);
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= proj.width || y >= proj.height) continue;
      const idx = y * proj.width + x;
      if (visited[idx] || proj.cells[idx] !== orig) continue;
      visited[idx] = 1;
      proj.cells[idx] = targetVal;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    return true;
  }

  function clearSelectionCells(proj) {
    const s = APP.editor.selection;
    if (!s) return;
    let changed = false;
    for (let y = s.y; y < s.y + s.h; y++) {
      for (let x = s.x; x < s.x + s.w; x++) {
        const idx = y * proj.width + x;
        if (proj.cells[idx] !== null) { proj.cells[idx] = null; changed = true; }
      }
    }
    if (changed) { pushHistory(proj); drawEditorCanvas(); showToast('已清空选区拼豆'); }
  }

  function setupCanvasInteractions(proj) {
    const canvas = document.getElementById('bead-canvas');
    if (!canvas) return;
    const ed = APP.editor;

    function clientToCell(e) {
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const gx = Math.floor((cx - ed.panX) / ed.zoom);
      const gy = Math.floor((cy - ed.panY) / ed.zoom);
      return { cx, cy, gx, gy, inBounds: gx >= 0 && gy >= 0 && gx < proj.width && gy < proj.height };
    }

    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      const pos = clientToCell(e);
      ed.isPointerDown = true;
      ed.strokeChanged = false;

      if (ed.tool === 'pan' || ed.spacePressed || e.button === 1) {
        ed.dragStart = { x: e.clientX, y: e.clientY, panX: ed.panX, panY: ed.panY };
        canvas.style.cursor = 'grabbing';
        return;
      }
      if (ed.tool === 'zoom') {
        setEditorZoom(e.altKey || e.button === 2 ? ed.zoom / 1.25 : ed.zoom * 1.25, pos.cx, pos.cy);
        return;
      }
      if (!pos.inBounds) return;

      if (ed.tool === 'brush') {
        if (!ed.currentColorId) return showToast('请先在右侧色卡选择颜色');
        if (applyCellPaint(proj, pos.gx, pos.gy, ed.currentColorId)) {
          ed.strokeChanged = true;
          playBeadSound('place');
          drawEditorCanvas();
        }
      } else if (ed.tool === 'eraser') {
        if (applyCellPaint(proj, pos.gx, pos.gy, null)) {
          ed.strokeChanged = true;
          playBeadSound('erase');
          drawEditorCanvas();
        }
      } else if (ed.tool === 'fill') {
        if (!ed.currentColorId) return showToast('请先选择颜色');
        const orig = proj.cells[pos.gy * proj.width + pos.gx];
        if (orig === ed.currentColorId) return;
        let changed = false;
        for (const [px, py] of getSymmetricCoords(proj, pos.gx, pos.gy)) {
          if (proj.cells[py * proj.width + px] !== orig) continue;
          if (floodFill(proj, px, py, ed.currentColorId)) changed = true;
        }
        if (changed) {
          pushHistory(proj);
          playBeadSound('place');
          drawEditorCanvas();
        }
      } else if (ed.tool === 'eyedropper') {
        const picked = proj.cells[pos.gy * proj.width + pos.gx];
        if (picked) {
          ed.currentColorId = picked;
          selectTool('brush');
          renderEditorSwatches();
          const col = getColorMap(proj.paletteId)[picked];
          showToast(`已吸取：${col ? col.code + ' ' + col.name : picked}`);
        } else {
          showToast('该格为空位');
        }
      } else if (ed.tool === 'select') {
        ed.selStart = { x: pos.gx, y: pos.gy };
        ed.selection = { x: pos.gx, y: pos.gy, w: 1, h: 1 };
        updateSelectionUI();
        drawEditorCanvas();
      }
    };

    canvas.onpointermove = (e) => {
      const pos = clientToCell(e);
      ed.hoverCell = pos.inBounds ? { x: pos.gx, y: pos.gy } : null;
      const stC = document.getElementById('st-coords');
      if (stC) stC.textContent = pos.inBounds ? `坐标：第 ${pos.gy + 1} 行，第 ${pos.gx + 1} 列` : '坐标：—';

      if (!ed.isPointerDown) {
        drawEditorCanvas();
        return;
      }
      if (ed.dragStart) {
        ed.panX = ed.dragStart.panX + (e.clientX - ed.dragStart.x);
        ed.panY = ed.dragStart.panY + (e.clientY - ed.dragStart.y);
        drawEditorCanvas();
        return;
      }
      if (ed.tool === 'select' && ed.selStart) {
        const cx = Math.max(0, Math.min(proj.width - 1, pos.gx));
        const cy = Math.max(0, Math.min(proj.height - 1, pos.gy));
        const x0 = Math.min(ed.selStart.x, cx), y0 = Math.min(ed.selStart.y, cy);
        const x1 = Math.max(ed.selStart.x, cx), y1 = Math.max(ed.selStart.y, cy);
        ed.selection = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        updateSelectionUI();
        drawEditorCanvas();
        return;
      }
      if (proj.settings.drawMode === 'continuous' && pos.inBounds) {
        if (ed.tool === 'brush' && ed.currentColorId) {
          if (applyCellPaint(proj, pos.gx, pos.gy, ed.currentColorId)) {
            ed.strokeChanged = true;
            drawEditorCanvas();
          }
        } else if (ed.tool === 'eraser') {
          if (applyCellPaint(proj, pos.gx, pos.gy, null)) {
            ed.strokeChanged = true;
            drawEditorCanvas();
          }
        }
      }
    };

    // A canceled touch also ends the stroke, so it cannot block subsequent syncs.
    canvas.onpointerup = canvas.onpointercancel = () => {
      if (ed.strokeChanged) {
        pushHistory(proj);
        ed.strokeChanged = false;
      }
      ed.isPointerDown = false;
      ed.dragStart = null;
      ed.selStart = null;
      if (ed.tool === 'pan') canvas.style.cursor = 'grab';
    };

    canvas.onwheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setEditorZoom(ed.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
    };
  }

  function updateSelectionUI() {
    const s = APP.editor.selection;
    const el = document.getElementById('st-sel');
    const btn = document.getElementById('ed-clear-sel-btn');
    if (el) {
      if (s) { el.textContent = `选区：${s.w}×${s.h}`; el.classList.remove('hidden'); }
      else el.classList.add('hidden');
    }
    if (btn) btn.classList.toggle('hidden', !s);
  }

  // ==================== EXPORT MODAL (BLUEPRINT + SEAL + JSON) ====================
  function openExportModal(proj) {
    const stats = computeProjectStats(proj);
    const live = DB_API.isLiveServer();
    openModal(`
      <h3 class="font-guofeng text-xl font-bold text-ink">导出图纸与落款设置</h3>
      <p class="text-xs text-ink-2 mt-0.5 mb-4">${escapeHtml(proj.name)} · ${proj.width}×${proj.height} 豆 · 共用豆 ${stats.used} 颗（${stats.cmW}×${stats.cmH} cm）</p>

      <div class="subtle-bg rounded-xl p-3.5 mb-4 space-y-2.5">
        <div class="text-xs font-semibold text-ink">个性化国风印章落款（将钤印于施工图右上角）</div>
        <div class="flex items-center gap-2">
          <input id="exp-seal-text" type="text" maxlength="4" value="${escapeHtml(APP.prefs.sealText || '宣姬雅制')}" placeholder="2-4字落款" class="input-gf px-2.5 py-1.5 text-sm w-32" />
          <select id="exp-seal-style" class="input-gf px-2.5 py-1.5 text-xs">
            <option value="zhuwen" ${APP.prefs.sealStyle === 'zhuwen' ? 'selected' : ''}>白文红底印</option>
            <option value="baiwen" ${APP.prefs.sealStyle === 'baiwen' ? 'selected' : ''}>朱文白底印</option>
            <option value="none" ${APP.prefs.sealStyle === 'none' ? 'selected' : ''}>不加印章</option>
          </select>
          <div id="exp-seal-preview" class="seal-stamp w-9 h-9 rounded text-[11px] ml-auto"></div>
        </div>
      </div>

      <div class="space-y-2.5">
        <button id="exp-blueprint" class="w-full text-left p-3.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] hover:brightness-95 transition">
          <div class="font-semibold text-sm text-accent">导出高清施工图 PNG（推荐）</div>
          <div class="text-xs text-ink-2 mt-0.5">含国风卷首标题、行列坐标、每格色号、分块线、自定义篆印与底部色卡用量清单</div>
        </button>
        <button id="exp-finished" class="w-full text-left p-3.5 rounded-xl border border-ink panel-bg hover:bg-black/5 transition">
          <div class="font-semibold text-sm text-ink">导出成品效果图 PNG</div>
          <div class="text-xs text-ink-2 mt-0.5">按当前渲染模式（圆形拼豆/温润玉豆/像素方块）导出纯净高清成品图</div>
        </button>
        <button id="exp-share" class="w-full text-left p-3.5 rounded-xl border border-ink panel-bg hover:bg-black/5 transition">
          <div class="font-semibold text-sm text-jade">${live ? '生成短码分享链接（?sharecode=...）' : '生成本地分享码'}</div>
          <div class="text-xs text-ink-2 mt-0.5">${live
            ? '将当前图纸存入数据库快照并生成 10 位分享码，好友可预览或一键复刻'
            : '当前为本地单机模式，分享码仅在本机当前浏览器有效。启动后端后，请在好友也能访问的页面上重新生成分享码。'}</div>
        </button>
        <div id="exp-share-result" class="hidden subtle-bg rounded-xl p-3 text-xs space-y-2 border border-ink"></div>
        <button id="exp-json" class="w-full text-left p-3.5 rounded-xl border border-ink panel-bg hover:bg-black/5 transition">
          <div class="font-semibold text-sm text-ink">导出 JSON 工程备份</div>
          <div class="text-xs text-ink-2 mt-0.5">保存完整画布网格、色卡与设置，随时可在藏稿阁重新导入编辑</div>
        </button>
      </div>

      <div class="flex justify-end mt-5">
        <button id="exp-close" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">关闭</button>
      </div>
    `, () => {
      const sInp = document.getElementById('exp-seal-text');
      const sSty = document.getElementById('exp-seal-style');
      const sPrev = document.getElementById('exp-seal-preview');
      function syncSeal() {
        APP.prefs.sealText = sInp.value.trim() || '宣姬雅制';
        APP.prefs.sealStyle = sSty.value;
        savePrefs();
        if (APP.prefs.sealStyle === 'none') {
          sPrev.classList.add('hidden');
        } else {
          sPrev.classList.remove('hidden');
          sPrev.className = `seal-stamp w-9 h-9 rounded text-[10px] ml-auto text-center ${APP.prefs.sealStyle === 'baiwen' ? 'baiwen' : ''}`;
          const t = APP.prefs.sealText;
          sPrev.innerHTML = t.length >= 4 ? `${escapeHtml(t.slice(0,2))}<br>${escapeHtml(t.slice(2,4))}` : escapeHtml(t);
        }
      }
      sInp.oninput = syncSeal;
      sSty.onchange = syncSeal;
      syncSeal();

      document.getElementById('exp-close').onclick = closeModal;
      document.getElementById('exp-blueprint').onclick = () => { exportBlueprintPng(proj); closeModal(); };
      document.getElementById('exp-finished').onclick = () => { exportFinishedPng(proj); closeModal(); };
      document.getElementById('exp-json').onclick = () => { exportProjectJson(proj); closeModal(); };
      document.getElementById('exp-share').onclick = async () => {
        try {
          const res = await DB_API.createShare(proj);
          const fullUrl = live
            ? (window.location.origin + res.shareUrl)
            : res.shareUrl;
          const box = document.getElementById('exp-share-result');
          box.classList.remove('hidden');
          box.innerHTML = `
            <div class="flex items-center justify-between gap-2">
              <span>分享码：<b class="font-mono text-accent text-sm">${escapeHtml(res.code)}</b></span>
              <button id="copy-share-btn" class="btn-primary px-2.5 py-1 rounded text-[11px]">复制分享码</button>
            </div>
            <div class="text-[11px] text-ink-3 break-all">链接：${escapeHtml(fullUrl)}</div>
          `;
          document.getElementById('copy-share-btn').onclick = () => copyTextFallback(res.code, '已复制分享码：' + res.code);
          showToast('分享快照已生成', 'success');
        } catch (err) {
          showToast('生成分享失败：' + err.message, 'error');
        }
      };
    });
  }

  function downloadDataUrl(url, filename) {
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }

  function exportBlueprintPng(proj) {
    const stats = computeProjectStats(proj);
    const colorMap = getColorMap(proj.paletteId);
    const cell = proj.width > 80 ? 22 : 30;
    const padX = 56, headerH = 92, coordPad = 32;
    const boardW = proj.width * cell, boardH = proj.height * cell;
    const colsPerRow = Math.max(3, Math.min(6, Math.floor(Math.max(boardW, 560) / 140)));
    const legendRows = Math.max(1, Math.ceil(stats.list.length / colsPerRow));
    const legendH = 68 + legendRows * 34;

    const totalW = Math.max(640, boardW + padX * 2 + coordPad);
    const totalH = headerH + coordPad + boardH + 40 + legendH;

    const c = document.createElement('canvas');
    c.width = totalW; c.height = totalH;
    const ctx = c.getContext('2d');

    // Rice paper background
    ctx.fillStyle = '#F7F2E8';
    ctx.fillRect(0, 0, totalW, totalH);
    ctx.strokeStyle = 'rgba(74, 58, 46, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, totalW - 24, totalH - 24);

    // Header title & metadata
    ctx.fillStyle = '#26201D';
    ctx.font = 'bold 24px "Songti SC", "STSong", serif';
    ctx.fillText(`拼豆施工图 · ${proj.name}`, 32, 46);
    ctx.fillStyle = '#685B52';
    ctx.font = '13px "PingFang SC", sans-serif';
    ctx.fillText(`尺寸：${proj.width}×${proj.height} 格（${stats.cmW}×${stats.cmH} cm · ${APP.prefs.beadSizeMm}mm 豆）  |  用豆：${stats.used} 颗  |  颜色：${stats.colorCount} 色`, 32, 72);

    // Seal stamp top right
    if (APP.prefs.sealStyle !== 'none') {
      const sx = totalW - 84, sy = 26, ss = 48;
      ctx.save();
      if (APP.prefs.sealStyle === 'zhuwen') {
        ctx.fillStyle = '#B33A2E';
        ctx.fillRect(sx, sy, ss, ss);
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx + 3, sy + 3, ss - 6, ss - 6);
        ctx.fillStyle = '#FDFBF7';
      } else {
        ctx.strokeStyle = '#B33A2E';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(sx, sy, ss, ss);
        ctx.fillStyle = '#B33A2E';
      }
      ctx.font = 'bold 16px "Songti SC", "STSong", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const t = APP.prefs.sealText || '宣姬雅制';
      if (t.length >= 4) {
        ctx.fillText(t.slice(0, 2), sx + ss / 2, sy + 16);
        ctx.fillText(t.slice(2, 4), sx + ss / 2, sy + 34);
      } else {
        ctx.fillText(t, sx + ss / 2, sy + ss / 2);
      }
      ctx.restore();
    }

    // Grid area centered
    const ox = Math.floor((totalW - boardW) / 2) + 12;
    const oy = headerH + coordPad;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ox, oy, boardW, boardH);

    // Cells + Codes
    for (let y = 0; y < proj.height; y++) {
      for (let x = 0; x < proj.width; x++) {
        const cid = proj.cells[y * proj.width + x];
        const px = ox + x * cell, py = oy + y * cell;
        if (cid && colorMap[cid]) {
          const col = colorMap[cid];
          ctx.fillStyle = col.hex;
          ctx.fillRect(px, py, cell, cell);
          ctx.fillStyle = contrastText(col.hex);
          ctx.font = `bold ${Math.floor(cell * 0.34)}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(col.code, px + cell / 2, py + cell / 2);
        } else {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#FAF7F0' : '#F2ECE0';
          ctx.fillRect(px, py, cell, cell);
        }
      }
    }

    // Grid lines
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = 0; x <= proj.width; x++) { ctx.moveTo(ox + x * cell, oy); ctx.lineTo(ox + x * cell, oy + boardH); }
    for (let y = 0; y <= proj.height; y++) { ctx.moveTo(ox, oy + y * cell); ctx.lineTo(ox + boardW, oy + y * cell); }
    ctx.stroke();

    // Major interval lines
    const gi = proj.settings.guideInterval || 5;
    ctx.strokeStyle = 'rgba(179, 58, 46, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = gi; x < proj.width; x += gi) { ctx.moveTo(ox + x * cell, oy); ctx.lineTo(ox + x * cell, oy + boardH); }
    for (let y = gi; y < proj.height; y += gi) { ctx.moveTo(ox, oy + y * cell); ctx.lineTo(ox + boardW, oy + y * cell); }
    ctx.stroke();

    // Coordinates
    ctx.fillStyle = '#5B4E45';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let x = 0; x < proj.width; x++) ctx.fillText(String(x + 1), ox + (x + 0.5) * cell, oy - 12);
    ctx.textAlign = 'right';
    for (let y = 0; y < proj.height; y++) ctx.fillText(String(y + 1), ox - 8, oy + (y + 0.5) * cell);

    // Legend BOM
    const ly = oy + boardH + 34;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#26201D';
    ctx.font = 'bold 15px "Songti SC", serif';
    ctx.fillText(`色卡用量清单（合计 ${stats.used} 颗）`, 32, ly);

    const itemW = Math.floor((totalW - 64) / colsPerRow);
    stats.list.forEach((item, i) => {
      const r = Math.floor(i / colsPerRow), colIdx = i % colsPerRow;
      const ix = 32 + colIdx * itemW, iy = ly + 22 + r * 32;
      ctx.fillStyle = item.color.hex;
      ctx.fillRect(ix, iy, 20, 20);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.strokeRect(ix, iy, 20, 20);
      ctx.fillStyle = '#26201D';
      ctx.font = '12px "PingFang SC", sans-serif';
      ctx.fillText(`${item.color.code} ${item.color.name} × ${item.count}`, ix + 26, iy + 14);
    });

    downloadDataUrl(c.toDataURL('image/png'), `${proj.name}_施工图.png`);
    showToast('已导出高清施工图 PNG', 'success');
  }

  function exportFinishedPng(proj) {
    const colorMap = getColorMap(proj.paletteId);
    const cell = 24;
    const pad = 28;
    const c = document.createElement('canvas');
    c.width = proj.width * cell + pad * 2;
    c.height = proj.height * cell + pad * 2;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#F7F2E8';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let y = 0; y < proj.height; y++) {
      for (let x = 0; x < proj.width; x++) {
        const cid = proj.cells[y * proj.width + x];
        if (!cid || !colorMap[cid]) continue;
        drawBeadCell(ctx, pad + x * cell, pad + y * cell, cell, colorMap[cid].hex, proj.settings.renderMode);
      }
    }
    downloadDataUrl(c.toDataURL('image/png'), `${proj.name}_成品图.png`);
    showToast('已导出成品图 PNG', 'success');
  }

  function exportProjectJson(proj) {
    const payload = {
      app: 'douzi-xuanji-danfang',
      version: 1,
      name: proj.name,
      width: proj.width,
      height: proj.height,
      paletteId: proj.paletteId,
      palette: getPalette(proj.paletteId),
      cells: proj.cells,
      settings: proj.settings,
      completedColors: proj.completedColors || {},
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, `${proj.name}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已导出 JSON 工程备份', 'success');
  }

  // ==================== VIEW 4: IMAGE-TO-BEAD CONVERTER ====================
  function makeProceduralSampleImage(kind) {
    const c = document.createElement('canvas');
    c.width = 400; c.height = 400;
    const ctx = c.getContext('2d');
    if (kind === 'landscape') {
      // 青绿山水
      const sky = ctx.createLinearGradient(0, 0, 0, 400);
      sky.addColorStop(0, '#F1E8D6'); sky.addColorStop(1, '#DCE7EA');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, 400, 400);
      // Sun
      ctx.fillStyle = '#C6382E'; ctx.beginPath(); ctx.arc(310, 88, 34, 0, Math.PI * 2); ctx.fill();
      // Distant mountains
      ctx.fillStyle = '#7AA6BF';
      ctx.beginPath(); ctx.moveTo(0, 260); ctx.quadraticCurveTo(95, 110, 195, 220); ctx.quadraticCurveTo(295, 120, 400, 240); ctx.lineTo(400, 400); ctx.lineTo(0, 400); ctx.fill();
      // Mid mountains (qinglv)
      ctx.fillStyle = '#418B72';
      ctx.beginPath(); ctx.moveTo(0, 310); ctx.quadraticCurveTo(110, 175, 225, 285); ctx.quadraticCurveTo(330, 190, 400, 295); ctx.lineTo(400, 400); ctx.lineTo(0, 400); ctx.fill();
      // Foreground ochre hills
      ctx.fillStyle = '#285C4B';
      ctx.beginPath(); ctx.moveTo(0, 350); ctx.quadraticCurveTo(160, 270, 290, 340); ctx.quadraticCurveTo(350, 310, 400, 355); ctx.lineTo(400, 400); ctx.lineTo(0, 400); ctx.fill();
      // Water & boat
      ctx.fillStyle = '#9BC4C6'; ctx.fillRect(0, 350, 400, 50);
      ctx.fillStyle = '#633927'; ctx.fillRect(160, 360, 62, 10);
    } else if (kind === 'koi') {
      ctx.fillStyle = '#2B4462'; ctx.fillRect(0, 0, 400, 400);
      ctx.fillStyle = '#285C4B'; ctx.beginPath(); ctx.arc(90, 310, 85, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#E38A96'; ctx.beginPath(); ctx.arc(95, 290, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#E8B93A'; ctx.beginPath(); ctx.arc(95, 290, 12, 0, Math.PI * 2); ctx.fill();
      // Red koi
      ctx.fillStyle = '#C6382E'; ctx.beginPath(); ctx.ellipse(235, 175, 95, 48, -0.45, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#F7F3E9'; ctx.beginPath(); ctx.ellipse(245, 165, 36, 22, -0.45, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#E08434';
      ctx.beginPath(); ctx.moveTo(155, 220); ctx.lineTo(105, 250); ctx.lineTo(135, 185); ctx.fill();
    } else {
      // 踏雪红梅
      ctx.fillStyle = '#F7F3E9'; ctx.fillRect(0, 0, 400, 400);
      ctx.fillStyle = '#F5DF8A'; ctx.beginPath(); ctx.arc(200, 195, 125, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3D3B38'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(40, 360); ctx.quadraticCurveTo(170, 240, 330, 120); ctx.stroke();
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(160, 250); ctx.quadraticCurveTo(120, 160, 175, 100); ctx.stroke();
      [[145,150],[180,115],[235,180],[290,140],[260,210],[120,280],[200,220]].forEach(([bx, by]) => {
        ctx.fillStyle = '#C6382E'; ctx.beginPath(); ctx.arc(bx, by, 18, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#E8B93A'; ctx.beginPath(); ctx.arc(bx, by, 5, 0, Math.PI * 2); ctx.fill();
      });
    }
    return c.toDataURL('image/png');
  }

  function invalidatePreview() {
    const cv = APP.converter;
    cv.previewCells = null;
    cv.previewKey = null;
    const button = document.getElementById('cv-confirm-btn');
    if (button) button.disabled = true;
    const preview = document.getElementById('cv-preview-canvas');
    if (preview) preview.width = preview.width;
    const stats = document.getElementById('cv-stats-bar');
    if (stats) stats.textContent = '暂无可用预览';
  }

  function conversionKey(cv) {
    const pal = APP.palettes.find(p => p.id === cv.paletteId);
    return JSON.stringify([cv.paletteId, pal?.colors, cv.crop, cv.targetW, cv.targetH,
      cv.maxColors, cv.dither, cv.transparentMode, cv.brightness, cv.contrast, cv.saturation,
      cv.removeBg, cv.bgTolerance, cv.denoiseMin, cv.replaceProjectId]);
  }

  function startImageLoad() {
    invalidatePreview();
    APP.converter.img = null;
    APP.converter.loadId = Symbol();
    return APP.converter.loadId;
  }

  function loadConverterImageFromUrl(url, title, loadId = startImageLoad()) {
    const img = new Image();
    img.onload = () => {
      if (loadId !== APP.converter.loadId) return;
      APP.converter.img = img;
      APP.converter.imgTitle = title || '转换画稿';
      const minSide = Math.min(img.width, img.height);
      APP.converter.crop = {
        x: (img.width - minSide) / (2 * img.width),
        y: (img.height - minSide) / (2 * img.height),
        w: minSide / img.width,
        h: minSide / img.height
      };
      if (APP.converter.replaceProjectId) {
        const rp = getProject(APP.converter.replaceProjectId);
        if (rp) { APP.converter.targetW = rp.width; APP.converter.targetH = rp.height; }
      }
      renderConverter(document.getElementById('app-root'));
    };
    img.onerror = () => {
      if (loadId === APP.converter.loadId) showToast('图片解码失败，请更换图片', 'error');
    };
    img.src = url;
  }

  function renderConverter(root) {
    const cv = APP.converter;
    const replaceProj = cv.replaceProjectId ? getProject(cv.replaceProjectId) : null;
    const pal = getPalette(cv.paletteId);

    root.innerHTML = `
      <div class="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-guofeng text-2xl font-bold text-ink">画卷转拼豆图纸</h1>
            <p class="text-xs text-ink-2 mt-0.5">CIELAB 感知色差量化 · 支持自由裁剪、调色、智能抠底与杂色自动归并</p>
          </div>
          <div class="flex items-center gap-2">
            ${replaceProj ? `<span class="text-xs px-2.5 py-1 rounded-full subtle-bg text-accent">覆写模式：${escapeHtml(replaceProj.name)}</span>` : ''}
            <button id="cv-back" class="btn-secondary px-3 py-1.5 rounded-lg text-xs">← 返回</button>
          </div>
        </div>

        <div class="grid lg:grid-cols-12 gap-5 items-start">
          <!-- Left: Upload / Crop + Preview -->
          <div class="lg:col-span-7 space-y-4">
            <!-- Upload / Sample bar -->
            <div class="paper-card rounded-2xl p-4 space-y-3">
              <div id="cv-dropzone" class="border-2 border-dashed border-ink rounded-xl p-5 text-center cursor-pointer hover:border-[var(--accent-primary)] transition">
                <div class="text-sm font-medium text-ink">点击或拖拽图片到此处上传</div>
                <div class="text-xs text-ink-3 mt-1">支持 PNG / JPG / WebP，建议不超过 30MB</div>
                <input id="cv-file-input" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" />
              </div>
              <div class="flex flex-wrap items-center gap-2 text-xs">
                <span class="text-ink-3">快速试一试内置国风范图：</span>
                <button data-sample-img="landscape" class="btn-secondary px-2.5 py-1 rounded-lg">青绿山水</button>
                <button data-sample-img="koi" class="btn-secondary px-2.5 py-1 rounded-lg">锦鲤荷塘</button>
                <button data-sample-img="plum" class="btn-secondary px-2.5 py-1 rounded-lg">踏雪红梅</button>
              </div>
            </div>

            ${cv.img ? `
              <!-- Crop & Before/After -->
              <div class="grid sm:grid-cols-2 gap-4">
                <div class="paper-card rounded-2xl p-3.5 space-y-2">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-medium text-ink">原图裁剪取景</span>
                    <button id="cv-reset-crop" class="text-accent hover:underline">重置正方形</button>
                  </div>
                  <div id="crop-box-wrap" class="relative w-full aspect-square subtle-bg rounded-xl overflow-hidden flex items-center justify-center select-none">
                    <canvas id="cv-orig-canvas" class="max-w-full max-h-full block"></canvas>
                    <div id="cv-crop-rect" class="absolute border-2 border-[var(--accent-primary)] bg-white/10 cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]">
                      <div id="cv-crop-handle" class="crop-handle"></div>
                    </div>
                  </div>
                  <div class="text-[11px] text-ink-3">拖动选框移动，拖动右下角圆点缩放</div>
                </div>

                <div class="paper-card rounded-2xl p-3.5 space-y-2">
                  <div class="flex items-center justify-between text-xs">
                    <span class="font-medium text-ink">拼豆转换预览</span>
                    <span id="cv-stats-mini" class="text-ink-2 font-mono">${cv.targetW}×${cv.targetH}</span>
                  </div>
                  <div class="w-full aspect-square subtle-bg rounded-xl overflow-hidden flex items-center justify-center p-2">
                    <canvas id="cv-preview-canvas" width="320" height="320" class="max-w-full max-h-full rounded-lg"></canvas>
                  </div>
                  <div id="cv-stats-bar" class="text-[11px] text-ink-2 flex items-center justify-between">
                    <span>等待计算...</span>
                  </div>
                </div>
              </div>
            ` : ''}
          </div>

          <!-- Right: Settings Panel -->
          <div class="lg:col-span-5 paper-card rounded-2xl p-5 space-y-4">
            <div class="font-guofeng font-bold text-base text-ink border-b border-ink pb-2">转换参数设置</div>

            <!-- Grid Size -->
            <div class="space-y-2">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-ink">网格尺寸</span>
                <label class="flex items-center gap-1 text-ink-2 cursor-pointer">
                  <input id="cv-lock-ratio" type="checkbox" ${cv.lockRatio ? 'checked' : ''} />
                  <span>固定比例</span>
                </label>
              </div>
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="text-[11px] text-ink-3">横向网格数</label>
                  <input id="cv-w" type="number" min="4" max="200" value="${cv.targetW}" class="input-gf w-full px-2.5 py-1.5 text-sm" />
                </div>
                <div>
                  <label class="text-[11px] text-ink-3">纵向网格数</label>
                  <input id="cv-h" type="number" min="4" max="200" value="${cv.targetH}" class="input-gf w-full px-2.5 py-1.5 text-sm" />
                </div>
              </div>
              <div class="flex gap-1.5 text-[11px]">
                ${[16, 29, 32, 48, 64].map(n => `<button data-cv-size="${n}" class="btn-secondary px-2 py-1 rounded flex-1">${n}</button>`).join('')}
              </div>
            </div>

            <!-- Palette & Max Colors -->
            <div class="space-y-2 pt-2 border-t border-ink">
              <label class="block text-xs font-medium text-ink">目标色卡</label>
              <select id="cv-palette" class="input-gf w-full px-2.5 py-1.5 text-xs">
                ${APP.palettes.map(p => `<option value="${p.id}" ${p.id === cv.paletteId ? 'selected' : ''}>${escapeHtml(p.name)}（${p.colors.filter(c=>c.enabled).length} 色）</option>`).join('')}
              </select>
              <div class="flex items-center justify-between text-xs pt-1">
                <span class="text-ink-2">最大颜色数量上限</span>
                <span id="cv-maxc-val" class="font-mono font-semibold text-accent">${cv.maxColors} 色</span>
              </div>
              <input id="cv-maxc" type="range" min="2" max="${Math.max(4, pal.colors.filter(c=>c.enabled).length)}" value="${Math.min(cv.maxColors, pal.colors.filter(c=>c.enabled).length)}" class="w-full" />
            </div>

            <!-- Dithering & Transparency -->
            <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-ink text-xs">
              <div>
                <label class="block text-ink-2 mb-1">抖动算法</label>
                <select id="cv-dither" class="input-gf w-full px-2 py-1.5 text-xs">
                  <option value="none" ${cv.dither === 'none' ? 'selected' : ''}>关闭（色块平整）</option>
                  <option value="floyd" ${cv.dither === 'floyd' ? 'selected' : ''}>Floyd 细腻过渡</option>
                  <option value="bayer" ${cv.dither === 'bayer' ? 'selected' : ''}>复古点阵抖动</option>
                </select>
              </div>
              <div>
                <label class="block text-ink-2 mb-1">透明区域处理</label>
                <select id="cv-trans" class="input-gf w-full px-2 py-1.5 text-xs">
                  <option value="keep" ${cv.transparentMode === 'keep' ? 'selected' : ''}>保留透明空位</option>
                  <option value="white" ${cv.transparentMode === 'white' ? 'selected' : ''}>转为宣纸白填充</option>
                </select>
              </div>
            </div>

            <!-- Personalized Enhancement: Image Tuning + Background Removal + Denoise -->
            <div class="space-y-2.5 pt-2 border-t border-ink text-xs">
              <div class="font-medium text-accent">进阶便捷精修</div>
              <div class="grid grid-cols-3 gap-2">
                <div>
                  <div class="flex justify-between text-[11px] text-ink-2"><span>亮度</span><span id="cv-br-v">${cv.brightness}</span></div>
                  <input id="cv-br" type="range" min="-50" max="50" value="${cv.brightness}" class="w-full" />
                </div>
                <div>
                  <div class="flex justify-between text-[11px] text-ink-2"><span>对比度</span><span id="cv-ct-v">${cv.contrast}</span></div>
                  <input id="cv-ct" type="range" min="-50" max="50" value="${cv.contrast}" class="w-full" />
                </div>
                <div>
                  <div class="flex justify-between text-[11px] text-ink-2"><span>饱和度</span><span id="cv-st-v">${cv.saturation}</span></div>
                  <input id="cv-st" type="range" min="-50" max="60" value="${cv.saturation}" class="w-full" />
                </div>
              </div>
              <div class="flex items-center justify-between">
                <label class="flex items-center gap-1.5 cursor-pointer text-ink">
                  <input id="cv-rmbg" type="checkbox" ${cv.removeBg ? 'checked' : ''} />
                  <span>智能抠除边缘纯色背景</span>
                </label>
                <span class="text-[11px] text-ink-3">容差 ${cv.bgTolerance}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-2 shrink-0">杂色自动归并（少于 N 颗）</span>
                <input id="cv-denoise" type="range" min="0" max="15" value="${cv.denoiseMin}" class="flex-1" />
                <span id="cv-denoise-v" class="font-mono text-accent w-8 text-right">${cv.denoiseMin}颗</span>
              </div>
            </div>

            <!-- Action Button -->
            <div class="pt-3 border-t border-ink space-y-2">
              <button id="cv-confirm-btn" disabled class="btn-primary w-full py-2.5 rounded-xl text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed">
                ${replaceProj ? `确认覆写「${escapeHtml(replaceProj.name)}」` : '确认生成拼豆图纸并进入工作台'}
              </button>
              <div class="text-[11px] text-ink-3 text-center">预览不会写入项目，点击确认后生成可逐格编辑的图纸</div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind events
    document.getElementById('cv-back').onclick = () => navigate(replaceProj ? 'editor' : 'home', replaceProj ? { projectId: replaceProj.id } : null);
    const drop = document.getElementById('cv-dropzone');
    const fInp = document.getElementById('cv-file-input');
    drop.onclick = () => fInp.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('border-[var(--accent-primary)]'); };
    drop.ondragleave = () => drop.classList.remove('border-[var(--accent-primary)]');
    drop.ondrop = (e) => {
      e.preventDefault(); drop.classList.remove('border-[var(--accent-primary)]');
      if (e.dataTransfer.files[0]) handleConverterFile(e.dataTransfer.files[0]);
    };
    fInp.onchange = () => { if (fInp.files[0]) handleConverterFile(fInp.files[0]); };

    root.querySelectorAll('[data-sample-img]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.getAttribute('data-sample-img');
        const titles = { landscape: '千里江山图', koi: '锦鲤荷塘', plum: '踏雪红梅' };
        loadConverterImageFromUrl(makeProceduralSampleImage(k), titles[k]);
      };
    });

    const wInp = document.getElementById('cv-w');
    const hInp = document.getElementById('cv-h');
    const lockChk = document.getElementById('cv-lock-ratio');
    lockChk.onchange = () => { cv.lockRatio = lockChk.checked; };
    wInp.onchange = () => {
      cv.targetW = Math.max(4, Math.min(200, parseInt(wInp.value, 10) || 32));
      if (cv.lockRatio && cv.img) {
        const ratio = (cv.crop.h * cv.img.height) / Math.max(1, cv.crop.w * cv.img.width);
        cv.targetH = Math.max(4, Math.min(200, Math.round(cv.targetW * ratio)));
        hInp.value = cv.targetH;
      }
      runImageQuantization();
    };
    hInp.onchange = () => {
      cv.targetH = Math.max(4, Math.min(200, parseInt(hInp.value, 10) || 32));
      if (cv.lockRatio && cv.img) {
        const ratio = (cv.crop.w * cv.img.width) / Math.max(1, cv.crop.h * cv.img.height);
        cv.targetW = Math.max(4, Math.min(200, Math.round(cv.targetH * ratio)));
        wInp.value = cv.targetW;
      }
      runImageQuantization();
    };
    root.querySelectorAll('[data-cv-size]').forEach(btn => {
      btn.onclick = () => {
        const n = parseInt(btn.getAttribute('data-cv-size'), 10);
        cv.targetW = n; cv.targetH = n;
        wInp.value = n; hInp.value = n;
        runImageQuantization();
      };
    });

    document.getElementById('cv-palette').onchange = (e) => {
      cv.paletteId = e.target.value;
      renderConverter(root);
    };
    document.getElementById('cv-maxc').oninput = (e) => {
      cv.maxColors = parseInt(e.target.value, 10);
      document.getElementById('cv-maxc-val').textContent = cv.maxColors + ' 色';
    };
    document.getElementById('cv-maxc').onchange = runImageQuantization;
    document.getElementById('cv-dither').onchange = (e) => { cv.dither = e.target.value; runImageQuantization(); };
    document.getElementById('cv-trans').onchange = (e) => { cv.transparentMode = e.target.value; runImageQuantization(); };

    ['br', 'ct', 'st'].forEach(k => {
      const map = { br: 'brightness', ct: 'contrast', st: 'saturation' };
      const el = document.getElementById('cv-' + k);
      el.oninput = () => {
        cv[map[k]] = parseInt(el.value, 10);
        document.getElementById(`cv-${k}-v`).textContent = el.value;
      };
      el.onchange = runImageQuantization;
    });
    document.getElementById('cv-rmbg').onchange = (e) => { cv.removeBg = e.target.checked; runImageQuantization(); };
    document.getElementById('cv-denoise').oninput = (e) => {
      cv.denoiseMin = parseInt(e.target.value, 10);
      document.getElementById('cv-denoise-v').textContent = cv.denoiseMin + '颗';
    };
    document.getElementById('cv-denoise').onchange = runImageQuantization;

    document.getElementById('cv-confirm-btn').onclick = () => {
      if (!cv.img || !cv.previewCells || cv.previewKey !== conversionKey(cv) ||
          (replaceProj && getProject(replaceProj.id) !== replaceProj)) {
        invalidatePreview();
        return showToast('预览已失效，请重新生成后再确认', 'error');
      }
      if (replaceProj) {
        replaceProj.width = cv.previewWidth;
        replaceProj.height = cv.previewHeight;
        replaceProj.paletteId = cv.paletteId;
        replaceProj.cells = cv.previewCells.slice();
        replaceProj.completedColors = {};
        replaceProj.updatedAt = Date.now();
        saveProjects();
        showToast('已用转换结果覆写画布', 'success');
        navigate('editor', { projectId: replaceProj.id });
      } else {
        const proj = {
          id: Workspace.id('proj'),
          name: Workspace.projectName(cv.imgTitle || '画卷转换', '·拼豆图'),
          width: cv.previewWidth,
          height: cv.previewHeight,
          paletteId: cv.paletteId,
          cells: cv.previewCells.slice(),
          updatedAt: Date.now(),
          isSample: false,
          settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'bead', drawMode: 'continuous', symmetry: 'none', guideInterval: APP.prefs.guideInterval || 10 }
        };
        APP.projects.unshift(proj);
        saveProjects();
        showToast('拼豆图纸已生成', 'success');
        navigate('editor', { projectId: proj.id });
      }
    };

    if (cv.img) {
      setupCropUI();
      runImageQuantization();
    }
  }

  function handleConverterFile(file) {
    const loadId = startImageLoad();
    if (!file.type.startsWith('image/')) return showToast('请选择 PNG / JPG / WebP 图片', 'error');
    if (file.size > 30 * 1024 * 1024) return showToast('图片超过 30MB，请压缩后重试', 'error');
    const reader = new FileReader();
    reader.onload = () => {
      if (loadId === APP.converter.loadId) loadConverterImageFromUrl(reader.result, file.name.replace(/\.[^.]+$/, ''), loadId);
    };
    reader.onerror = () => showToast('图片读取失败，请重新选择', 'error');
    reader.readAsDataURL(file);
  }

  function setupCropUI() {
    const cv = APP.converter;
    const origC = document.getElementById('cv-orig-canvas');
    const wrap = document.getElementById('crop-box-wrap');
    const rectEl = document.getElementById('cv-crop-rect');
    const handle = document.getElementById('cv-crop-handle');
    if (!origC || !wrap || !rectEl || !cv.img) return;

    const box = 280;
    const scale = Math.min(box / cv.img.width, box / cv.img.height);
    const dw = Math.round(cv.img.width * scale);
    const dh = Math.round(cv.img.height * scale);
    origC.width = dw; origC.height = dh;
    origC.getContext('2d').drawImage(cv.img, 0, 0, dw, dh);

    function syncRect() {
      const wRect = wrap.getBoundingClientRect();
      const cRect = origC.getBoundingClientRect();
      const offX = cRect.left - wRect.left;
      const offY = cRect.top - wRect.top;
      rectEl.style.left = (offX + cv.crop.x * cRect.width) + 'px';
      rectEl.style.top = (offY + cv.crop.y * cRect.height) + 'px';
      rectEl.style.width = (cv.crop.w * cRect.width) + 'px';
      rectEl.style.height = (cv.crop.h * cRect.height) + 'px';
    }
    requestAnimationFrame(syncRect);

    let mode = null, sx = 0, sy = 0, startCrop = null;
    rectEl.onpointerdown = (e) => {
      if (e.target === handle) return;
      e.stopPropagation();
      rectEl.setPointerCapture(e.pointerId);
      mode = 'move'; sx = e.clientX; sy = e.clientY;
      startCrop = Object.assign({}, cv.crop);
    };
    handle.onpointerdown = (e) => {
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      mode = 'resize'; sx = e.clientX; sy = e.clientY;
      startCrop = Object.assign({}, cv.crop);
    };
    function onMove(e) {
      if (!mode) return;
      const cRect = origC.getBoundingClientRect();
      const dx = (e.clientX - sx) / Math.max(1, cRect.width);
      const dy = (e.clientY - sy) / Math.max(1, cRect.height);
      if (mode === 'move') {
        cv.crop.x = Math.max(0, Math.min(1 - startCrop.w, startCrop.x + dx));
        cv.crop.y = Math.max(0, Math.min(1 - startCrop.h, startCrop.y + dy));
      } else {
        cv.crop.w = Math.max(0.1, Math.min(1 - startCrop.x, startCrop.w + dx));
        cv.crop.h = Math.max(0.1, Math.min(1 - startCrop.y, startCrop.h + dy));
      }
      syncRect();
    }
    function onUp() {
      if (!mode) return;
      mode = null;
      runImageQuantization();
    }
    rectEl.onpointermove = onMove; rectEl.onpointerup = onUp;
    handle.onpointermove = onMove; handle.onpointerup = onUp;

    const resetBtn = document.getElementById('cv-reset-crop');
    if (resetBtn) resetBtn.onclick = () => {
      const m = Math.min(cv.img.width, cv.img.height);
      cv.crop = { x: (cv.img.width - m) / (2 * cv.img.width), y: (cv.img.height - m) / (2 * cv.img.height), w: m / cv.img.width, h: m / cv.img.height };
      syncRect();
      runImageQuantization();
    };
  }

  function runImageQuantization() {
    invalidatePreview();
    try {
      computePreview();
    } catch (err) {
      invalidatePreview();
      showToast('转换失败，请检查图片和色卡', 'error');
    }
  }

  function computePreview() {
    const cv = APP.converter;
    if (!cv.img) return;
    const w = cv.targetW, h = cv.targetH;
    const pal = APP.palettes.find(p => p.id === cv.paletteId);
    if (!pal) return showToast('请重新选择色卡', 'error');
    const enabledColors = pal.colors.filter(c => c.enabled && isValidHex(c.hex));
    if (!enabledColors.length) return showToast('所选色卡无可用颜色', 'error');

    // Sample cropped region into an offscreen w x h canvas
    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const octx = off.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    const sx = cv.crop.x * cv.img.width;
    const sy = cv.crop.y * cv.img.height;
    const sw = Math.max(1, cv.crop.w * cv.img.width);
    const sh = Math.max(1, cv.crop.h * cv.img.height);
    octx.drawImage(cv.img, sx, sy, sw, sh, 0, 0, w, h);

    const imgData = octx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Apply brightness / contrast / saturation
    const br = cv.brightness * 1.8;
    const ctFactor = (259 * (cv.contrast * 1.8 + 255)) / (255 * (259 - cv.contrast * 1.8));
    const satFactor = 1 + cv.saturation / 100;

    const pixels = new Array(w * h);
    for (let i = 0; i < w * h; i++) {
      let r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
      if (a < 128) {
        if (cv.transparentMode === 'keep') { pixels[i] = null; continue; }
        r = 247; g = 243; b = 233; a = 255;
      }
      r = ctFactor * (r + br - 128) + 128;
      g = ctFactor * (g + br - 128) + 128;
      b = ctFactor * (b + br - 128) + 128;
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = Math.max(0, Math.min(255, gray + (r - gray) * satFactor));
      g = Math.max(0, Math.min(255, gray + (g - gray) * satFactor));
      b = Math.max(0, Math.min(255, gray + (b - gray) * satFactor));
      pixels[i] = [r, g, b];
    }

    // Optional smart edge background removal
    if (cv.removeBg) {
      const bgRef = pixels[0] || pixels[w - 1] || pixels[(h - 1) * w];
      if (bgRef) {
        const tolSq = (cv.bgTolerance * 2.2) ** 2;
        const vis = new Uint8Array(w * h);
        const q = [[0,0],[w-1,0],[0,h-1],[w-1,h-1]];
        while (q.length) {
          const [x, y] = q.pop();
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const idx = y * w + x;
          if (vis[idx] || !pixels[idx]) continue;
          const p = pixels[idx];
          const d2 = (p[0]-bgRef[0])**2 + (p[1]-bgRef[1])**2 + (p[2]-bgRef[2])**2;
          if (d2 <= tolSq) {
            vis[idx] = 1;
            pixels[idx] = null;
            q.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
          }
        }
      }
    }

    // Precompute LAB for palette
    const palItems = enabledColors.map(c => {
      const rgb = hexToRgb(c.hex);
      return { id: c.id, hex: c.hex, rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
    });

    // Pass 1: find frequency to cap maxColors
    const freq = {};
    for (let i = 0; i < pixels.length; i++) {
      if (!pixels[i]) continue;
      const m = nearestInList(pixels[i][0], pixels[i][1], pixels[i][2], palItems);
      freq[m.id] = (freq[m.id] || 0) + 1;
    }
    let activePal = palItems;
    if (Object.keys(freq).length > cv.maxColors) {
      const topIds = new Set(Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, cv.maxColors).map(e => e[0]));
      activePal = palItems.filter(p => topIds.has(p.id));
    }

    // Pass 2: Quantize with optional dithering
    const work = pixels.map(p => p ? [p[0], p[1], p[2]] : null);
    const cells = new Array(w * h).fill(null);
    const bayer4 = [
      [0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]
    ];

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = work[idx];
        if (!p) continue;
        let r = p[0], g = p[1], b = p[2];
        if (cv.dither === 'bayer') {
          const bias = ((bayer4[y & 3][x & 3] / 16) - 0.5) * 28;
          r = Math.max(0, Math.min(255, r + bias));
          g = Math.max(0, Math.min(255, g + bias));
          b = Math.max(0, Math.min(255, b + bias));
        }
        const matched = nearestInList(r, g, b, activePal);
        cells[idx] = matched.id;
        if (cv.dither === 'floyd') {
          const er = r - matched.rgb[0], eg = g - matched.rgb[1], eb = b - matched.rgb[2];
          const spread = [
            [x + 1, y, 7 / 16], [x - 1, y + 1, 3 / 16],
            [x, y + 1, 5 / 16], [x + 1, y + 1, 1 / 16]
          ];
          for (const [nx, ny, f] of spread) {
            if (nx >= 0 && ny >= 0 && nx < w && ny < h && work[ny * w + nx]) {
              work[ny * w + nx][0] = Math.max(0, Math.min(255, work[ny * w + nx][0] + er * f));
              work[ny * w + nx][1] = Math.max(0, Math.min(255, work[ny * w + nx][1] + eg * f));
              work[ny * w + nx][2] = Math.max(0, Math.min(255, work[ny * w + nx][2] + eb * f));
            }
          }
        }
      }
    }

    // Pass 3: Denoise rare colors (< denoiseMin)
    if (cv.denoiseMin > 0) {
      const counts = {};
      cells.forEach(cid => { if (cid) counts[cid] = (counts[cid] || 0) + 1; });
      const keepIds = Object.keys(counts).filter(id => counts[id] >= cv.denoiseMin);
      if (keepIds.length >= 1) {
        const keepPal = activePal.filter(p => keepIds.includes(p.id));
        const remap = {};
        activePal.forEach(p => {
          if (!keepIds.includes(p.id)) {
            const target = nearestInList(p.rgb[0], p.rgb[1], p.rgb[2], keepPal);
            remap[p.id] = target.id;
          }
        });
        for (let i = 0; i < cells.length; i++) {
          if (cells[i] && remap[cells[i]]) cells[i] = remap[cells[i]];
        }
      }
    }

    // Render preview canvas
    const prevC = document.getElementById('cv-preview-canvas');
    if (prevC) {
      renderProjectThumb(prevC, { width: w, height: h, paletteId: cv.paletteId, cells, settings: { renderMode: 'bead' } });
    }
    const usedSet = new Set();
    let usedCount = 0;
    cells.forEach(cid => { if (cid) { usedCount++; usedSet.add(cid); } });
    const bar = document.getElementById('cv-stats-bar');
    if (bar) {
      bar.innerHTML = `<span>用豆 <b>${usedCount}</b> 颗 · 空位 ${w * h - usedCount}</span><span>实耗 <b>${usedSet.size}</b> 色（上限 ${cv.maxColors}）</span>`;
    }
    const mini = document.getElementById('cv-stats-mini');
    if (mini) mini.textContent = `${w}×${h} 格`;
    if (!usedCount) return showToast('转换结果为空，请调整裁剪或背景设置', 'error');
    cv.previewCells = cells;
    cv.previewWidth = w;
    cv.previewHeight = h;
    cv.previewKey = conversionKey(cv);
    document.getElementById('cv-confirm-btn').disabled = false;
  }

  // ==================== VIEW 5: PALETTE MANAGER ====================
  function renderPalettes(root) {
    const pv = APP.paletteView;
    let activePal = getPalette(pv.activeId);
    if (!activePal) { activePal = APP.palettes[0]; pv.activeId = activePal.id; }
    const q = (pv.search || '').trim().toLowerCase();
    const groups = ['ALL', ...Array.from(new Set(activePal.colors.map(c => c.group || '其他')))];
    const colors = activePal.colors.filter(c => {
      if (pv.group !== 'ALL' && (c.group || '其他') !== pv.group) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.hex.toLowerCase().includes(q);
    });

    root.innerHTML = `
      <div class="max-w-6xl mx-auto w-full px-4 sm:px-6 py-7 space-y-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="font-guofeng text-2xl font-bold text-ink">丹青色卡管理</h1>
            <p class="text-xs text-ink-2 mt-0.5">共 ${APP.palettes.length} 套色卡 · 支持搜索、启停单色、自建色卡与全局颜色替换</p>
          </div>
          <div class="flex items-center gap-2">
            <button id="pal-replace-btn" class="btn-secondary px-3 py-1.5 rounded-lg text-xs sm:text-sm">全局颜色替换</button>
            <button id="pal-new-btn" class="btn-primary px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium">＋ 新建自定义色卡</button>
          </div>
        </div>

        <div class="grid lg:grid-cols-12 gap-5">
          <!-- Left: Palette list -->
          <div class="lg:col-span-4 space-y-2.5">
            ${APP.palettes.map(p => {
              const isAct = p.id === activePal.id;
              return `
                <div data-sel-pal="${p.id}" class="paper-card rounded-xl p-3.5 cursor-pointer transition ${isAct ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]' : 'hover:border-strong'}">
                  <div class="flex items-center justify-between gap-2">
                    <div class="font-medium text-sm text-ink truncate">${escapeHtml(p.name)}</div>
                    <span class="text-[10px] px-1.5 py-0.5 rounded subtle-bg text-ink-2 shrink-0">${p.isBuiltIn ? '内置' : '自定义'}</span>
                  </div>
                  <div class="text-[11px] text-ink-3 mt-1">${p.colors.filter(c=>c.enabled).length} / ${p.colors.length} 色启用</div>
                  <div class="flex gap-1 mt-2 overflow-hidden">
                    ${p.colors.slice(0, 12).map(c => `<span class="w-4 h-4 rounded-sm border border-black/10" style="background:${c.hex}"></span>`).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Right: Active palette details -->
          <div class="lg:col-span-8 paper-card rounded-2xl p-5 space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3 border-b border-ink pb-3">
              <div>
                <h2 class="font-guofeng text-lg font-bold text-ink">${escapeHtml(activePal.name)}</h2>
                <p class="text-xs text-ink-2 mt-0.5">${escapeHtml(activePal.desc || '自定义拼豆色卡')}</p>
              </div>
              <div class="flex items-center gap-2">
                ${!activePal.isBuiltIn ? `<button id="pal-add-color" class="btn-primary px-3 py-1.5 rounded-lg text-xs">＋ 添加颜色</button>` : ''}
                ${!activePal.isBuiltIn ? `<button id="pal-del-btn" class="btn-secondary px-3 py-1.5 rounded-lg text-xs text-red-700">删除色卡</button>` : ''}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <input id="pal-search" type="text" value="${escapeHtml(pv.search)}" placeholder="搜索色号 / 名称 / 色值..." class="input-gf px-3 py-1.5 text-xs w-48 sm:w-56" />
              <div class="flex flex-wrap gap-1">
                ${groups.map(g => `<button data-pal-group="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg text-xs ${pv.group === g ? 'btn-primary' : 'btn-secondary'}">${g === 'ALL' ? '全部' : escapeHtml(g)}</button>`).join('')}
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-[520px] overflow-y-auto pr-1">
              ${colors.map(c => `
                <div class="rounded-xl border border-ink p-2.5 flex flex-col gap-2 ${c.enabled ? 'panel-bg' : 'opacity-50 subtle-bg'}">
                  <div class="h-12 rounded-lg border border-black/15 flex items-end justify-between p-1.5 text-[10px] font-mono" style="background:${c.hex};color:${contrastText(c.hex)}">
                    <span class="font-bold">${escapeHtml(c.code)}</span>
                    <span>${c.hex}</span>
                  </div>
                  <div class="flex items-center justify-between gap-1">
                    <span class="text-xs font-medium text-ink truncate">${escapeHtml(c.name)}</span>
                    <div class="flex items-center gap-1 shrink-0">
                      <button data-toggle-col="${c.id}" class="text-[11px] px-1.5 py-0.5 rounded subtle-bg hover:text-accent">${c.enabled ? '停用' : '启用'}</button>
                      ${!activePal.isBuiltIn ? `<button data-del-col="${c.id}" class="text-[11px] px-1 py-0.5 rounded text-red-600">删</button>` : ''}
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-sel-pal]').forEach(el => {
      el.onclick = () => { pv.activeId = el.getAttribute('data-sel-pal'); pv.group = 'ALL'; renderPalettes(root); };
    });
    root.querySelectorAll('[data-pal-group]').forEach(btn => {
      btn.onclick = () => { pv.group = btn.getAttribute('data-pal-group'); renderPalettes(root); };
    });
    const ps = document.getElementById('pal-search');
    ps.oninput = () => {
      pv.search = ps.value;
      renderPalettes(root);
      const a = document.getElementById('pal-search');
      if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
    };
    root.querySelectorAll('[data-toggle-col]').forEach(btn => {
      btn.onclick = () => {
        const col = activePal.colors.find(c => c.id === btn.getAttribute('data-toggle-col'));
        if (col) { col.enabled = !col.enabled; savePalettes(); renderPalettes(root); }
      };
    });
    root.querySelectorAll('[data-del-col]').forEach(btn => {
      btn.onclick = () => {
        const colorId = btn.getAttribute('data-del-col');
        if (APP.projects.some(p => p.paletteId === activePal.id && p.cells.includes(colorId))) {
          return showToast('画稿正在使用此颜色，请先替换或停用', 'error');
        }
        activePal.colors = activePal.colors.filter(c => c.id !== colorId);
        savePalettes(); renderPalettes(root); showToast('已移除颜色');
      };
    });

    document.getElementById('pal-new-btn').onclick = () => openNewPaletteModal();
    document.getElementById('pal-replace-btn').onclick = () => openGlobalReplaceModal(activePal);
    const addColBtn = document.getElementById('pal-add-color');
    if (addColBtn) addColBtn.onclick = () => openAddColorModal(activePal);
    const delPalBtn = document.getElementById('pal-del-btn');
    if (delPalBtn) delPalBtn.onclick = () => {
      const delId = activePal.id;
      if (APP.projects.some(p => p.paletteId === delId)) {
        return showToast('画稿正在使用此色卡，请先切换画稿色卡', 'error');
      }
      APP.palettes = APP.palettes.filter(p => p.id !== delId);
      pv.activeId = APP.palettes[0].id;
      savePalettes(); renderPalettes(root); showToast('已删除自定义色卡');
    };
  }

  function openNewPaletteModal() {
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-3">新建自定义色卡</h3>
      <div class="space-y-3">
        <div>
          <label class="block text-xs text-ink-2 mb-1">色卡名称</label>
          <input id="cp-name" type="text" class="input-gf w-full px-3 py-2 text-sm" placeholder="如：我的手头常用色" />
        </div>
        <div>
          <label class="block text-xs text-ink-2 mb-1">起点模板</label>
          <select id="cp-base" class="input-gf w-full px-3 py-2 text-sm">
            <option value="blank">空白色卡</option>
            ${APP.palettes.map(p => `<option value="${p.id}">复制自：${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
          <button id="m-ok" class="btn-primary px-4 py-1.5 rounded-lg text-sm">创建</button>
        </div>
      </div>
    `, () => {
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = () => {
        const name = document.getElementById('cp-name').value.trim() || '我的自定义色卡';
        const base = document.getElementById('cp-base').value;
        const basePal = base === 'blank' ? null : getPalette(base);
        const id = 'pal_custom_' + Date.now();
        const colors = basePal ? basePal.colors.map((c, i) => Object.assign({}, c, { id: `${id}_c${i}` })) : [];
        APP.palettes.push({ id, name, desc: '用户自建色卡', isBuiltIn: false, colors });
        APP.paletteView.activeId = id;
        savePalettes(); closeModal(); renderCurrentView(); showToast('已创建自定义色卡', 'success');
      };
    });
  }

  function openAddColorModal(pal) {
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-3">添加颜色到「${escapeHtml(pal.name)}」</h3>
      <div class="space-y-3">
        <div class="flex items-center gap-3">
          <input id="ac-picker" type="color" value="#C6382E" class="w-12 h-10 rounded cursor-pointer border border-ink" />
          <input id="ac-hex" type="text" value="#C6382E" class="input-gf flex-1 px-3 py-2 text-sm font-mono" />
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="block text-xs text-ink-2 mb-1">颜色名称</label>
            <input id="ac-name" type="text" placeholder="如：朱槿红" class="input-gf w-full px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label class="block text-xs text-ink-2 mb-1">色号</label>
            <input id="ac-code" type="text" placeholder="如：M01" class="input-gf w-full px-3 py-1.5 text-sm" />
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
          <button id="m-ok" class="btn-primary px-4 py-1.5 rounded-lg text-sm">添加</button>
        </div>
      </div>
    `, () => {
      const pk = document.getElementById('ac-picker');
      const hx = document.getElementById('ac-hex');
      pk.oninput = () => { hx.value = pk.value.toUpperCase(); };
      hx.oninput = () => { if (isValidHex(hx.value)) pk.value = hx.value; };
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = () => {
        const hex = hx.value.trim().toUpperCase();
        if (!isValidHex(hex)) return showToast('请输入合法的 #RRGGBB 色值', 'error');
        const name = document.getElementById('ac-name').value.trim() || '自定色';
        const code = document.getElementById('ac-code').value.trim() || `U${pal.colors.length + 1}`;
        pal.colors.push({ id: `${pal.id}_${Date.now()}`, code, name, hex, group: '自定义', enabled: true });
        savePalettes(); closeModal(); renderCurrentView(); showToast('已添加颜色', 'success');
      };
    });
  }

  function openGlobalReplaceModal(pal) {
    if (pal.colors.length < 2) return showToast('该色卡颜色不足，无法替换', 'error');
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-1">全局颜色替换</h3>
      <p class="text-xs text-ink-2 mb-4">将所有使用「${escapeHtml(pal.name)}」的画稿中的源颜色一键替换为目标颜色。</p>
      <div class="space-y-3">
        <div>
          <label class="block text-xs text-ink-2 mb-1">源颜色</label>
          <select id="gr-src" class="input-gf w-full px-3 py-2 text-sm">
            ${pal.colors.map(c => `<option value="${c.id}">${escapeHtml(c.code + ' ' + c.name + ' (' + c.hex + ')')}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-xs text-ink-2 mb-1">目标颜色</label>
          <select id="gr-dst" class="input-gf w-full px-3 py-2 text-sm">
            ${pal.colors.map((c, i) => `<option value="${c.id}" ${i === 1 ? 'selected' : ''}>${escapeHtml(c.code + ' ' + c.name + ' (' + c.hex + ')')}</option>`).join('')}
          </select>
        </div>
        <label class="flex items-center gap-2 text-xs text-ink-2 cursor-pointer">
          <input id="gr-disable" type="checkbox" />
          <span>替换后停用源颜色</span>
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
          <button id="m-ok" class="btn-primary px-4 py-1.5 rounded-lg text-sm">执行替换</button>
        </div>
      </div>
    `, () => {
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = () => {
        const src = document.getElementById('gr-src').value;
        const dst = document.getElementById('gr-dst').value;
        if (src === dst) return showToast('源颜色和目标颜色不能相同', 'error');
        let projCount = 0, beadCount = 0;
        APP.projects.forEach(p => {
          if (p.paletteId !== pal.id) return;
          let hit = false;
          for (let i = 0; i < p.cells.length; i++) {
            if (p.cells[i] === src) { p.cells[i] = dst; beadCount++; hit = true; }
          }
          if (hit) {
            if (p.completedColors) {
              if (!p.completedColors[src]) delete p.completedColors[dst];
              delete p.completedColors[src];
            }
            projCount++;
            p.updatedAt = Date.now();
          }
        });
        if (document.getElementById('gr-disable').checked) {
          const sc = pal.colors.find(c => c.id === src);
          if (sc) sc.enabled = false;
          savePalettes();
        }
        saveProjects(); closeModal(); renderCurrentView();
        showToast(`已在 ${projCount} 个画稿中替换 ${beadCount} 颗拼豆`, 'success');
      };
    });
  }

  // ==================== VIEW 6: HELP CENTER ====================
  function renderHelp(root) {
    root.innerHTML = `
      <div class="max-w-4xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 class="font-guofeng text-2xl font-bold text-ink">雅集指南 · 使用说明与快捷键</h1>
          <p class="text-xs text-ink-2 mt-1">快速掌握 Jade Bead Studio 的国风拼豆创作技巧</p>
        </div>

        <div class="grid sm:grid-cols-2 gap-4">
          <div class="paper-card rounded-2xl p-5 space-y-2.5">
            <h2 class="font-guofeng font-bold text-base text-accent">工作台快捷键</h2>
            <div class="text-xs space-y-1.5 text-ink-2">
              <div class="flex justify-between"><span>画笔 / 橡皮 / 填充</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">B / E / G</kbd></div>
              <div class="flex justify-between"><span>吸管 / 选区 / 平移 / 缩放</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">I / M / H / Z</kbd></div>
              <div class="flex justify-between"><span>按住临时拖动画布</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">Space + 拖拽</kbd></div>
              <div class="flex justify-between"><span>以光标为中心缩放</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">鼠标滚轮</kbd></div>
              <div class="flex justify-between"><span>撤销 / 重做</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">Ctrl+Z / Ctrl+Shift+Z</kbd></div>
              <div class="flex justify-between"><span>清空选区 / 取消选区</span><kbd class="px-1.5 py-0.5 rounded subtle-bg font-mono text-ink">Delete / Esc</kbd></div>
            </div>
          </div>

          <div class="paper-card rounded-2xl p-5 space-y-2.5">
            <h2 class="font-guofeng font-bold text-base text-accent">特色个性化功能</h2>
            <ul class="text-xs space-y-1.5 text-ink-2 list-disc pl-4 leading-relaxed">
              <li><b>国风四套主题皮肤：</b>顶栏随时切换宣纸朱砂、天青汝窑、松烟墨韵（暗夜护眼）、缃绮宫灯。</li>
              <li><b>对称绘制模式：</b>画青花杯垫、团扇、灯笼时开启「四象对称」或「左右对称」，落一豆成四豆。</li>
              <li><b>拼搭打卡高亮：</b>真正拼豆时开启「拼搭打卡」，点击右侧色卡即可单独高亮该色位置并勾选完成进度。</li>
              <li><b>篆印施工图：</b>导出施工图时可定制 2-4 字个人落款，自动加盖传统红底白文/白底朱文印章。</li>
            </ul>
          </div>
        </div>

        <div class="paper-card rounded-2xl p-5 space-y-3">
          <h2 class="font-guofeng font-bold text-base text-ink">常见问题</h2>
          <div class="text-xs space-y-2.5 text-ink-2 leading-relaxed">
            <div><b class="text-ink">问：作品保存在哪里？会丢失吗？</b><br/>答：画稿与自定义色卡自动保存在浏览器的本地存储中。清理浏览器缓存前，建议在编辑器右上角点击「导出图纸 → 导出 JSON 工程备份」留存副本。</div>
            <div><b class="text-ink">问：为什么图片转图纸会出现零星一两颗杂色？</b><br/>答：在「画卷转图纸」右侧面板中，调高「杂色自动归并」滑块（如设为 3~5 颗），系统会自动将极少出现的零星色按 CIELAB 色差合并到最相近的主色中，省去额外备豆烦恼。</div>
            <div><b class="text-ink">问：2.6mm 与 5.0mm 拼豆实寸如何换算？</b><br/>答：在编辑器右侧切换到「材料统计与实寸」标签，可一键切换 2.6mm（迷你豆）或 5.0mm（标准豆），自动给出成品厘米尺寸、参考克重及 29×29 标准豆板分块数。</div>
          </div>
        </div>
      </div>
    `;
  }

  // ==================== GLOBAL EVENTS & KEYBOARD ====================
  document.getElementById('brand-home-btn').onclick = () => navigate('home');
  document.getElementById('header-new-btn').onclick = () => openNewProjectModal('blank');
  document.getElementById('mobile-menu-btn').onclick = () => {
    document.getElementById('mobile-nav').classList.toggle('hidden');
  };
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.onclick = () => navigate(btn.getAttribute('data-nav'));
  });

  // Theme dropdown
  const themeBtn = document.getElementById('theme-btn');
  const themeMenu = document.getElementById('theme-menu');
  themeBtn.onclick = (e) => { e.stopPropagation(); themeMenu.classList.toggle('hidden'); };
  document.addEventListener('click', () => themeMenu.classList.add('hidden'));
  themeMenu.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.onclick = () => {
      applyTheme(btn.getAttribute('data-set-theme'));
      themeMenu.classList.add('hidden');
      showToast('已切换主题：' + THEME_NAMES[APP.prefs.theme]);
    };
  });

  // Sound toggle
  document.getElementById('sound-toggle-btn').onclick = () => {
    APP.prefs.soundOn = !APP.prefs.soundOn;
    savePrefs();
    updateSoundUI();
    if (APP.prefs.soundOn) playBeadSound('place');
    showToast(APP.prefs.soundOn ? '已开启落豆雅音' : '已静音');
  };

  // Keyboard shortcuts in editor
  window.addEventListener('keydown', (e) => {
    if (APP.view !== 'editor') return;
    if (document.getElementById('pal-after')) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const proj = getProject(APP.editor.projectId);
    if (!proj) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoEditor(); else undoEditor();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault(); if (saveProjects()) showToast('已立即保存到本地', 'success'); return;
    }
    const k = e.key.toLowerCase();
    if (k === 'b') selectTool('brush');
    else if (k === 'e') selectTool('eraser');
    else if (k === 'g') selectTool('fill');
    else if (k === 'i') selectTool('eyedropper');
    else if (k === 'm') selectTool('select');
    else if (k === 'h') selectTool('pan');
    else if (k === 'z') selectTool('zoom');
    else if (k === ' ') { e.preventDefault(); APP.editor.spacePressed = true; }
    else if (k === 'escape') { APP.editor.selection = null; updateSelectionUI(); drawEditorCanvas(); }
    else if (k === 'delete' || k === 'backspace') { clearSelectionCells(proj); }
    else if (k === '+' || k === '=') setEditorZoom(APP.editor.zoom * 1.15);
    else if (k === '-') setEditorZoom(APP.editor.zoom / 1.15);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') APP.editor.spacePressed = false;
  });
  window.addEventListener('resize', () => {
    if (APP.view === 'editor') resizeEditorCanvas();
  });


  // ==================== AUTH & SHARE MODALS ====================
  function copyTextFallback(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(okMsg || '已复制', 'success')).catch(() => {
        fallbackCopy(text, okMsg);
      });
    } else {
      fallbackCopy(text, okMsg);
    }
  }
  function fallbackCopy(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); showToast(okMsg || '已复制', 'success'); } catch (e) {}
    ta.remove();
  }

  function updateAuthHeaderUI() {
    const dot = document.getElementById('auth-status-dot');
    const lbl = document.getElementById('auth-header-label');
    const mName = document.getElementById('auth-menu-name');
    const mMode = document.getElementById('auth-menu-mode');
    if (!dot || !lbl) return;
    if (DB_API.isLoggedIn()) {
      dot.className = 'w-2 h-2 rounded-full bg-emerald-600';
      lbl.textContent = DB_API.auth.user.nickname || DB_API.auth.user.username;
      if (mName) mName.textContent = `${DB_API.auth.user.nickname} (@${DB_API.auth.user.username})`;
      if (mMode) mMode.textContent = DB_API.isLiveServer() ? '已连接后端 SQLite 数据库' : '本地模拟数据库（预览模式）';
    } else {
      dot.className = 'w-2 h-2 rounded-full bg-stone-400';
      lbl.textContent = '登录 / 注册';
      if (mName) mName.textContent = '未登录';
      if (mMode) mMode.textContent = DB_API.isLiveServer() ? '登录后自动云端同步' : '本地离线存储';
    }
  }

  function openAuthModal(defaultTab) {
    if (failedWrites.has(workspace.key) && !confirm('本地保存失败，切换账号会丢失未备份的更改。仍要继续吗？')) return;
    let tab = defaultTab || 'login';
    openModal(`
      <div class="flex items-center gap-2.5 mb-1">
        <div class="seal-stamp w-7 h-7 rounded text-[11px]">宣姬</div>
        <h3 class="font-guofeng text-xl font-bold text-ink">Jade Bead Studio · 账号中心</h3>
      </div>
      <p class="text-xs text-ink-2 mb-4">${DB_API.isLiveServer() ? '自定义账号密码登录，画稿、色卡与偏好将自动同步到后端数据库。' : '自定义账号密码登录（当前为预览模式，使用本地模拟数据库；运行后端服务后自动接入 SQLite 数据库）。'}</p>
      <p class="text-xs text-ink-2 mb-3">游客画稿单独保留，退出账号可找回。可通过 JSON 导出和导入转移画稿。</p>
      <div class="grid grid-cols-2 gap-2 p-1 rounded-xl subtle-bg mb-4">
        <button id="auth-tab-login" class="py-1.5 rounded-lg text-sm font-medium transition">账号登录</button>
        <button id="auth-tab-reg" class="py-1.5 rounded-lg text-sm font-medium transition">注册新账号</button>
      </div>
      <div class="space-y-3">
        <div>
          <label class="block text-xs text-ink-2 mb-1">账号名（2-32 位字母/数字/汉字）</label>
          <input id="auth-username" type="text" class="input-gf w-full px-3 py-2 text-sm" placeholder="请输入自定义账号名" autocomplete="username" />
        </div>
        <div id="auth-nick-row" class="hidden">
          <label class="block text-xs text-ink-2 mb-1">画师雅称（选填）</label>
          <input id="auth-nickname" type="text" class="input-gf w-full px-3 py-2 text-sm" placeholder="例如：宣姬小画师" />
        </div>
        <div>
          <label class="block text-xs text-ink-2 mb-1">密码（至少 4 位）</label>
          <input id="auth-password" type="password" class="input-gf w-full px-3 py-2 text-sm" placeholder="请输入密码" autocomplete="current-password" />
        </div>
        <div id="auth-err" class="hidden text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"></div>
        <div class="flex justify-end gap-2 pt-2">
          <button id="auth-cancel" class="btn-secondary px-4 py-2 rounded-xl text-sm">取消</button>
          <button id="auth-submit" class="btn-primary px-5 py-2 rounded-xl text-sm font-medium">立即登录</button>
        </div>
      </div>
    `, () => {
      const tLogin = document.getElementById('auth-tab-login');
      const tReg = document.getElementById('auth-tab-reg');
      const nickRow = document.getElementById('auth-nick-row');
      const submitBtn = document.getElementById('auth-submit');
      const errBox = document.getElementById('auth-err');

      function syncTab() {
        tLogin.className = `py-1.5 rounded-lg text-sm font-medium transition ${tab === 'login' ? 'panel-bg text-accent shadow-sm' : 'text-ink-2'}`;
        tReg.className = `py-1.5 rounded-lg text-sm font-medium transition ${tab === 'register' ? 'panel-bg text-accent shadow-sm' : 'text-ink-2'}`;
        nickRow.classList.toggle('hidden', tab !== 'register');
        submitBtn.textContent = tab === 'register' ? '注册并同步数据' : '立即登录';
        errBox.classList.add('hidden');
      }
      tLogin.onclick = () => { tab = 'login'; syncTab(); };
      tReg.onclick = () => { tab = 'register'; syncTab(); };
      syncTab();
      document.getElementById('auth-cancel').onclick = closeModal;

      submitBtn.onclick = async () => {
        const username = document.getElementById('auth-username').value.trim();
        const password = document.getElementById('auth-password').value;
        const nickname = document.getElementById('auth-nickname').value.trim();
        if (username.length < 2) { errBox.textContent = '账号名至少需要 2 个字符'; errBox.classList.remove('hidden'); return; }
        if (password.length < 4) { errBox.textContent = '密码至少需要 4 位'; errBox.classList.remove('hidden'); return; }
        errBox.classList.add('hidden');
        submitBtn.disabled = true;
        try {
          if (tab === 'register') {
            await DB_API.register(username, password, nickname);
          } else {
            await DB_API.login(username, password);
          }
          if (DB_API.isLiveServer() && DB_API.auth?.user?.prefs) {
            APP.prefs = Object.assign({}, APP.prefs, DB_API.auth.user.prefs);
            applyTheme(APP.prefs.theme, false);
            updateSoundUI();
          }
          const synced = await DB_API.syncAll().catch(() => null);
          closeModal();
          if (!synced) return showToast('已登录，尚未同步，请稍后手动同步', 'error');
          renderCurrentView();
          if (synced.rejectedProjects?.length) return;
          showToast((tab === 'register' ? '注册成功，已同步账号：' : '欢迎回来，') + DB_API.auth.user.nickname, 'success');
        } catch (err) {
          errBox.textContent = err.message || '操作失败';
          errBox.classList.remove('hidden');
        } finally {
          submitBtn.disabled = false;
        }
      };
    });
  }

  function openShareLookupModal() {
    openModal(`
      <h3 class="font-guofeng text-lg font-bold mb-1">通过分享码打开图纸</h3>
      <p class="text-xs text-ink-2 mb-4">输入 10 位图纸分享码，预览并一键复刻到自己的藏稿阁。</p>
      <input id="share-code-input" type="text" placeholder="例如：GXSR25BAF6" class="input-gf w-full px-3 py-2 text-sm font-mono uppercase mb-4" />
      <div class="flex justify-end gap-2">
        <button id="m-cancel" class="btn-secondary px-4 py-1.5 rounded-lg text-sm">取消</button>
        <button id="m-ok" class="btn-primary px-4 py-1.5 rounded-lg text-sm">查找图纸</button>
      </div>
    `, () => {
      const inp = document.getElementById('share-code-input');
      inp.focus();
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('m-ok').onclick = async () => {
        const code = inp.value.trim();
        if (!code) return showToast('请输入分享码', 'error');
        try {
          const data = await DB_API.getShare(code);
          openSharePreviewModal(data);
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  }

  // Header auth button & dropdown wiring
  const authHeaderBtn = document.getElementById('auth-header-btn');
  const authMenu = document.getElementById('auth-menu');
  authHeaderBtn.onclick = (e) => {
    e.stopPropagation();
    if (!DB_API.isLoggedIn()) {
      openAuthModal('login');
    } else {
      authMenu.classList.toggle('hidden');
    }
  };
  document.addEventListener('click', () => authMenu.classList.add('hidden'));
  document.getElementById('auth-sync-now-btn').onclick = async () => {
    authMenu.classList.add('hidden');
    try {
      const result = await DB_API.syncAll();
      if (!result) return;
      if (!APP.editor.isPointerDown) renderCurrentView();
      if (!result.rejectedProjects?.length && !Object.keys(result.recoveredProjects || {}).length) {
        showToast('已与数据库完成同步', 'success');
      }
    } catch (err) {
      showToast('同步失败：' + err.message, 'error');
    }
  };
  document.getElementById('auth-logout-btn').onclick = () => {
    authMenu.classList.add('hidden');
    if (failedWrites.has(workspace.key) && !confirm('本地保存失败，退出会丢失未备份的更改。仍要退出吗？')) return;
    DB_API.saveAuth(null);
    showToast('已退出登录');
  };

  document.getElementById('save-backup').onclick = exportBackup;
  window.addEventListener('storage', e => {
    if (e.key !== workspace.key && !e.key?.startsWith(workspace.key + ':')) return;
    if (refreshFromStorage() && ['home', 'projects', 'palettes'].includes(APP.view)) renderCurrentView();
  });
  window.addEventListener('beforeunload', e => {
    if (failedWrites.has(workspace.key)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ==================== BOOT ====================
  applyTheme(APP.prefs.theme, false);
  updateSoundUI();
  updateAuthHeaderUI();
  navigate('home');

  // Auto-verify existing session & check ?sharecode= on load
  (async () => {
    if (DB_API.isLoggedIn()) {
      const u = await DB_API.verifySession();
      if (u) {
        const result = await DB_API.syncAll().catch(() => null);
        if (result && !APP.editor.isPointerDown) renderCurrentView();
      }
    }
    try {
      const sc = new URLSearchParams(window.location.search).get('sharecode');
      if (sc) {
        const shareData = await DB_API.getShare(sc);
        openSharePreviewModal(shareData);
      }
    } catch (e) {}
  })();
})();
