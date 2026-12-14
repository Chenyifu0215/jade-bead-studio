// Shared by the image converter, editor and automated tests.
const EditorCore = (() => {
  'use strict';
  function hexToRgb(hex) {
    const h = (hex || '#000000').replace('#', '');
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToLab(r, g, b) {
    let R = r / 255, G = g / 255, B = b / 255;
    R = R > 0.04045 ? Math.pow((R + 0.055) / 1.055, 2.4) : R / 12.92;
    G = G > 0.04045 ? Math.pow((G + 0.055) / 1.055, 2.4) : G / 12.92;
    B = B > 0.04045 ? Math.pow((B + 0.055) / 1.055, 2.4) : B / 12.92;
    let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    let Y = (R * 0.2126 + G * 0.7152 + B * 0.0722) / 1.00000;
    let Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const f = v => v > 0.008856 ? Math.cbrt(v) : (7.787 * v) + 16 / 116;
    X = f(X); Y = f(Y); Z = f(Z);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  }
  function labDistSq(a, b) {
    const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
    return dl * dl + da * da + db * db;
  }
  function contrastText(hex) {
    const [r, g, b] = hexToRgb(hex);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.58 ? '#1B1A18' : '#FDFBF7';
  }
  function isValidHex(str) {
    return /^#([0-9A-Fa-f]{6})$/.test((str || '').trim());
  }

  function nearestInList(r, g, b, list) {
    const lab = rgbToLab(r, g, b);
    let best = list[0], bestD = Infinity;
    for (let i = 0; i < list.length; i++) {
      const d = labDistSq(lab, list[i].lab);
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    return best;
  }

  function matchPalette(proj, source, target) {
    const candidates = target.colors.filter(c => c.enabled && c.id && isValidHex(c.hex))
      .map(c => ({ id: c.id, lab: rgbToLab(...hexToRgb(c.hex)) }));
    if (!candidates.length) throw new Error('目标色卡没有可用颜色，请先添加或启用颜色');
    const colors = new Map(source.colors.map(c => [c.id, c]));
    const mapping = new Map();
    for (const id of new Set(proj.cells)) {
      if (id == null) continue;
      const color = colors.get(id);
      // Older releases changed the palette ID but left the original cell IDs intact.
      if (!color && candidates.some(c => c.id === id)) {
        mapping.set(id, id);
        continue;
      }
      if (!color || !isValidHex(color.hex)) throw new Error('原色卡中有缺失的颜色，已保留原画稿');
      mapping.set(id, nearestInList(...hexToRgb(color.hex), candidates).id);
    }
    return { mapping, cells: proj.cells.map(id => id == null ? null : mapping.get(id)), first: candidates[0].id };
  }

  // A merged color is complete only if every contributing color was complete.
  function mapProgress(mapping, progress) {
    const done = new Set(mapping.values());
    for (const [from, to] of mapping) if (!progress[from]) done.delete(to);
    return Object.fromEntries(Array.from(done, id => [id, true]));
  }

  function snapshot(proj, ed) {
    return {
      width: proj.width, height: proj.height, cells: proj.cells.slice(), paletteId: proj.paletteId,
      currentColorId: ed.currentColorId, completedColors: { ...proj.completedColors }
    };
  }

  return { hexToRgb, rgbToLab, contrastText, isValidHex, nearestInList, matchPalette, mapProgress, snapshot };
})();
