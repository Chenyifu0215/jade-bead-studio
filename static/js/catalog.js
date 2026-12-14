'use strict';
// ==================== BUILT-IN PALETTES ====================
const BUILTIN_PALETTES = [
  {
    id: 'pal_guofeng',
    name: '中国传统色 · 丹青国风色卡',
    desc: '甄选 36 款中国传统丹青色，适合青花、锦鲤、山水、团扇与古风纹样创作',
    isBuiltIn: true,
    colors: [
      { id: 'gf_01', code: 'G01', name: '宣纸白', hex: '#F7F3E9', group: '素色', enabled: true },
      { id: 'gf_02', code: 'G02', name: '月白', hex: '#DCE7EA', group: '素色', enabled: true },
      { id: 'gf_03', code: 'G03', name: '霜灰', hex: '#C7C3BA', group: '素色', enabled: true },
      { id: 'gf_04', code: 'G04', name: '青烟灰', hex: '#8A8B84', group: '素色', enabled: true },
      { id: 'gf_05', code: 'G05', name: '松烟墨', hex: '#3D3B38', group: '素色', enabled: true },
      { id: 'gf_06', code: 'G06', name: '玄黑', hex: '#1B1A18', group: '素色', enabled: true },

      { id: 'gf_07', code: 'G07', name: '朱砂', hex: '#C6382E', group: '赤红', enabled: true },
      { id: 'gf_08', code: 'G08', name: '宫墙红', hex: '#9E2A26', group: '赤红', enabled: true },
      { id: 'gf_09', code: 'G09', name: '胭脂', hex: '#A62C46', group: '赤红', enabled: true },
      { id: 'gf_10', code: 'G10', name: '海棠粉', hex: '#E38A96', group: '赤红', enabled: true },
      { id: 'gf_11', code: 'G11', name: '桃花浅', hex: '#F4C6CB', group: '赤红', enabled: true },
      { id: 'gf_12', code: 'G12', name: '珊瑚橘', hex: '#E6684C', group: '赤红', enabled: true },

      { id: 'gf_13', code: 'G13', name: '丹桂橙', hex: '#E08434', group: '金黄', enabled: true },
      { id: 'gf_14', code: 'G14', name: '琥珀金', hex: '#C98F34', group: '金黄', enabled: true },
      { id: 'gf_15', code: 'G15', name: '藤黄', hex: '#E8B93A', group: '金黄', enabled: true },
      { id: 'gf_16', code: 'G16', name: '鹅黄', hex: '#F5DF8A', group: '金黄', enabled: true },
      { id: 'gf_17', code: 'G17', name: '缃色', hex: '#EED6A5', group: '金黄', enabled: true },
      { id: 'gf_18', code: 'G18', name: '赭石', hex: '#9B5636', group: '棕褐', enabled: true },
      { id: 'gf_19', code: 'G19', name: '栗壳棕', hex: '#633927', group: '棕褐', enabled: true },
      { id: 'gf_20', code: 'G20', name: '沉香褐', hex: '#8C7058', group: '棕褐', enabled: true },

      { id: 'gf_21', code: 'G21', name: '嫩柳绿', hex: '#B9CF84', group: '青绿', enabled: true },
      { id: 'gf_22', code: 'G22', name: '竹青', hex: '#6D9B6E', group: '青绿', enabled: true },
      { id: 'gf_23', code: 'G23', name: '石绿', hex: '#418B72', group: '青绿', enabled: true },
      { id: 'gf_24', code: 'G24', name: '松柏绿', hex: '#285C4B', group: '青绿', enabled: true },
      { id: 'gf_25', code: 'G25', name: '碧玉青', hex: '#71B4A8', group: '青绿', enabled: true },
      { id: 'gf_26', code: 'G26', name: '天青', hex: '#9BC4C6', group: '青绿', enabled: true },

      { id: 'gf_27', code: 'G27', name: '晴山蓝', hex: '#7DA2C4', group: '蓝靛', enabled: true },
      { id: 'gf_28', code: 'G28', name: '石青', hex: '#386A9C', group: '蓝靛', enabled: true },
      { id: 'gf_29', code: 'G29', name: '青花蓝', hex: '#234B82', group: '蓝靛', enabled: true },
      { id: 'gf_30', code: 'G30', name: '花青', hex: '#2B4462', group: '蓝靛', enabled: true },
      { id: 'gf_31', code: 'G31', name: '黛蓝', hex: '#1B2A42', group: '蓝靛', enabled: true },
      { id: 'gf_32', code: 'G32', name: '群青', hex: '#3E4EA3', group: '蓝靛', enabled: true },

      { id: 'gf_33', code: 'G33', name: '藕荷紫', hex: '#CFAEC2', group: '紫韵', enabled: true },
      { id: 'gf_34', code: 'G34', name: '丁香紫', hex: '#9F84B5', group: '紫韵', enabled: true },
      { id: 'gf_35', code: 'G35', name: '紫棠', hex: '#683E6B', group: '紫韵', enabled: true },
      { id: 'gf_36', code: 'G36', name: '绛紫', hex: '#4B223C', group: '紫韵', enabled: true }
    ]
  },
  {
    id: 'pal_standard',
    name: '通用拼豆色卡（常规 32 色）',
    desc: '通用基础色号（非官方示例数据），适合卡通像素、挂饰与日常临摹',
    isBuiltIn: true,
    colors: [
      { id: 'st_01', code: 'A01', name: '纯白', hex: '#FFFFFF', group: '基础色', enabled: true },
      { id: 'st_02', code: 'A02', name: '奶白', hex: '#FAF4E4', group: '基础色', enabled: true },
      { id: 'st_03', code: 'A03', name: '浅灰', hex: '#C6C8CC', group: '中性色', enabled: true },
      { id: 'st_04', code: 'A04', name: '深灰', hex: '#6E7278', group: '中性色', enabled: true },
      { id: 'st_05', code: 'A05', name: '炭灰', hex: '#3A3D42', group: '中性色', enabled: true },
      { id: 'st_06', code: 'A06', name: '墨黑', hex: '#151618', group: '基础色', enabled: true },
      { id: 'st_07', code: 'B01', name: '正红', hex: '#E12B2B', group: '暖色', enabled: true },
      { id: 'st_08', code: 'B02', name: '酒红', hex: '#8F1D2C', group: '暖色', enabled: true },
      { id: 'st_09', code: 'B03', name: '玫红', hex: '#E03E7D', group: '暖色', enabled: true },
      { id: 'st_10', code: 'B04', name: '粉红', hex: '#F6A5BD', group: '暖色', enabled: true },
      { id: 'st_11', code: 'B05', name: '活力橙', hex: '#F47A20', group: '暖色', enabled: true },
      { id: 'st_12', code: 'B06', name: '浅橙', hex: '#FBB06B', group: '暖色', enabled: true },
      { id: 'st_13', code: 'B07', name: '明黄', hex: '#F9D82E', group: '暖色', enabled: true },
      { id: 'st_14', code: 'B08', name: '奶黄', hex: '#FBEBA4', group: '暖色', enabled: true },
      { id: 'st_15', code: 'B09', name: '深黄', hex: '#D9A01E', group: '暖色', enabled: true },
      { id: 'st_16', code: 'B10', name: '肤色', hex: '#F5CCA8', group: '暖色', enabled: true },
      { id: 'st_17', code: 'C01', name: '豆绿', hex: '#A4D65E', group: '冷色', enabled: true },
      { id: 'st_18', code: 'C02', name: '草绿', hex: '#48A942', group: '冷色', enabled: true },
      { id: 'st_19', code: 'C03', name: '浅绿', hex: '#8BD9B8', group: '冷色', enabled: true },
      { id: 'st_20', code: 'C04', name: '墨绿', hex: '#1F5C3B', group: '冷色', enabled: true },
      { id: 'st_21', code: 'C05', name: '青色', hex: '#28B5B5', group: '冷色', enabled: true },
      { id: 'st_22', code: 'C06', name: '天蓝', hex: '#5EB6F0', group: '冷色', enabled: true },
      { id: 'st_23', code: 'C07', name: '宝蓝', hex: '#2661C9', group: '冷色', enabled: true },
      { id: 'st_24', code: 'C08', name: '深蓝', hex: '#1B2D6B', group: '冷色', enabled: true },
      { id: 'st_25', code: 'D01', name: '淡紫', hex: '#CAB0E8', group: '冷色', enabled: true },
      { id: 'st_26', code: 'D02', name: '紫罗兰', hex: '#8856C4', group: '冷色', enabled: true },
      { id: 'st_27', code: 'D03', name: '深紫', hex: '#4A2574', group: '冷色', enabled: true },
      { id: 'st_28', code: 'E01', name: '米色', hex: '#E5D3B3', group: '中性色', enabled: true },
      { id: 'st_29', code: 'E02', name: '浅棕', hex: '#B57C4A', group: '中性色', enabled: true },
      { id: 'st_30', code: 'E03', name: '深棕', hex: '#633B22', group: '中性色', enabled: true },
      { id: 'st_31', code: 'E04', name: '珊瑚红', hex: '#F06458', group: '暖色', enabled: true },
      { id: 'st_32', code: 'E05', name: '湖水青', hex: '#3D8C96', group: '冷色', enabled: true }
    ]
  },
  {
    id: 'pal_qinglv',
    name: '千里江山 · 青绿山水色卡',
    desc: '灵感源自宋代青绿山水，低饱和雅致冷暖过渡',
    isBuiltIn: true,
    colors: [
      { id: 'ql_01', code: 'Q01', name: '绢本素', hex: '#F1E8D6', group: '绢底', enabled: true },
      { id: 'ql_02', code: 'Q02', name: '云雾白', hex: '#E5E7E1', group: '绢底', enabled: true },
      { id: 'ql_03', code: 'Q03', name: '秋香黄', hex: '#D8B772', group: '山石', enabled: true },
      { id: 'ql_04', code: 'Q04', name: '赭黄', hex: '#B9874E', group: '山石', enabled: true },
      { id: 'ql_05', code: 'Q05', name: '浅赭', hex: '#9E6A47', group: '山石', enabled: true },
      { id: 'ql_06', code: 'Q06', name: '焦茶', hex: '#5D4435', group: '山石', enabled: true },
      { id: 'ql_07', code: 'Q07', name: '三绿', hex: '#8DC1A8', group: '青绿', enabled: true },
      { id: 'ql_08', code: 'Q08', name: '二绿', hex: '#519B83', group: '青绿', enabled: true },
      { id: 'ql_09', code: 'Q09', name: '头绿', hex: '#287260', group: '青绿', enabled: true },
      { id: 'ql_10', code: 'Q10', name: '松霜绿', hex: '#1E4C44', group: '青绿', enabled: true },
      { id: 'ql_11', code: 'Q11', name: '三青', hex: '#7AA6BF', group: '青蓝', enabled: true },
      { id: 'ql_12', code: 'Q12', name: '头青', hex: '#2B5B84', group: '青蓝', enabled: true },
      { id: 'ql_13', code: 'Q13', name: '靛青', hex: '#1D3752', group: '青蓝', enabled: true },
      { id: 'ql_14', code: 'Q14', name: '徽墨', hex: '#232422', group: '墨色', enabled: true }
    ]
  }
];

// ==================== PROCEDURAL GUOFENG SAMPLES ====================
function buildSampleProjects() {
  const now = Date.now();
  const samples = [];

  // 1. 青花祥云杯垫 (21x21)
  {
    const w = 21, h = 21;
    const cells = new Array(w * h).fill(null);
    const cx = 10, cy = 10;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r > 10.2) continue;
        let c = 'gf_01'; // 宣纸白
        if (r >= 9.1) c = 'gf_29'; // 青花蓝外环
        else if (r >= 8.0 && ((Math.abs(dx) + Math.abs(dy)) % 2 === 0)) c = 'gf_28';
        else if (r >= 6.8 && r < 7.7) c = 'gf_29';
        else if (Math.abs(dx) === Math.abs(dy) && r >= 2.2 && r <= 6.2) c = 'gf_28';
        else if ((dx === 0 || dy === 0) && r >= 2 && r <= 6.4) c = 'gf_29';
        else if (r <= 2.3) c = r < 1.2 ? 'gf_15' : 'gf_29';
        else if (Math.abs(dx) <= 4 && Math.abs(dy) <= 4 && Math.abs(dx) + Math.abs(dy) === 5) c = 'gf_27';
        cells[y * w + x] = c;
      }
    }
    samples.push({
      id: 'sample_qinghua',
      name: '青花缠枝杯垫（示例）',
      width: w, height: h,
      paletteId: 'pal_guofeng',
      cells,
      updatedAt: now - 3600000,
      isSample: true,
      settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'bead', drawMode: 'continuous', symmetry: 'quad', guideInterval: 5 }
    });
  }

  // 2. 丹桂玉兔团扇 (25x25)
  {
    const w = 25, h = 25;
    const cells = new Array(w * h).fill(null);
    const cx = 12, cy = 11;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = x - cx, dy = y - cy;
        const r = Math.sqrt(dx * dx + dy * dy);
        // Fan handle
        if (y >= 20 && Math.abs(dx) <= 1) {
          cells[y * w + x] = dx === 0 ? 'gf_19' : 'gf_18';
          continue;
        }
        if (r > 10.3) continue;
        let c = 'gf_31'; // 黛蓝夜空
        if (r >= 9.3) c = 'gf_14'; // 琥珀金扇框
        else if (Math.hypot(x - 12, y - 10) <= 5.6) c = 'gf_16'; // 鹅黄明月
        else if (r > 7.5 && y > 13) c = 'gf_30';
        cells[y * w + x] = c;
      }
    }
    // Jade rabbit silhouette inside moon
    const rabbit = [
      [11,6],[12,6],[13,6],[11,7],[13,7],[11,8],[12,8],[13,8],
      [10,9],[11,9],[12,9],[13,9],[14,9],
      [9,10],[10,10],[11,10],[12,10],[13,10],[14,10],
      [9,11],[10,11],[11,11],[12,11],[13,11],[14,11],[15,11],
      [10,12],[11,12],[12,12],[13,12],[14,12],
      [10,13],[11,13],[13,13],[14,13]
    ];
    rabbit.forEach(([rx, ry]) => { cells[ry * w + rx] = 'gf_01'; });
    cells[10 * w + 10] = 'gf_07'; // 朱砂红眼
    // Osmanthus blossoms
    [[6,8],[7,7],[18,7],[19,9],[17,15],[6,14]].forEach(([ox, oy]) => { cells[oy * w + ox] = 'gf_13'; });
    [[5,9],[18,8],[18,14]].forEach(([ox, oy]) => { cells[oy * w + ox] = 'gf_22'; });
    samples.push({
      id: 'sample_tuanshan',
      name: '丹桂玉兔团扇（示例）',
      width: w, height: h,
      paletteId: 'pal_guofeng',
      cells,
      updatedAt: now - 7200000,
      isSample: true,
      settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'jade', drawMode: 'continuous', symmetry: 'none', guideInterval: 5 }
    });
  }

  // 3. 翠竹熊猫书签 (18x26)
  {
    const w = 18, h = 26;
    const cells = new Array(w * h).fill(null);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        cells[y * w + x] = (x === 1 || x === w - 2 || y === 1 || y === h - 2) ? 'gf_24' : 'gf_01';
      }
    }
    // Bamboo stalks on left & right
    for (let y = 2; y < h - 2; y++) {
      cells[y * w + 3] = (y % 5 === 0) ? 'gf_24' : 'gf_22';
      cells[y * w + 14] = (y % 5 === 2) ? 'gf_24' : 'gf_22';
    }
    // Leaves
    [[4,4],[5,3],[4,9],[5,8],[13,5],[12,4],[13,11],[12,10]].forEach(([lx, ly]) => { cells[ly * w + lx] = 'gf_21'; });
    // Panda head (centered x=8.5, y=13)
    for (let y = 10; y <= 17; y++) {
      for (let x = 5; x <= 12; x++) {
        const d = Math.hypot(x - 8.5, y - 13.5);
        if (d <= 3.7) cells[y * w + x] = 'gf_01';
        if (d > 3.2 && d <= 4.1) cells[y * w + x] = 'gf_06';
      }
    }
    // Ears
    [[5,9],[6,9],[5,10],[11,9],[12,9],[12,10]].forEach(([ex, ey]) => { cells[ey * w + ex] = 'gf_06'; });
    // Eyes & blush & nose
    [[6,13],[7,13],[6,14],[10,13],[11,13],[11,14]].forEach(([ex, ey]) => { cells[ey * w + ex] = 'gf_06'; });
    cells[13 * w + 7] = 'gf_01'; cells[13 * w + 10] = 'gf_01';
    cells[15 * w + 8] = 'gf_06'; cells[15 * w + 9] = 'gf_06';
    cells[15 * w + 6] = 'gf_10'; cells[15 * w + 11] = 'gf_10';
    // Body
    for (let y = 18; y <= 22; y++) {
      for (let x = 6; x <= 11; x++) {
        cells[y * w + x] = (y === 18 || x === 6 || x === 11) ? 'gf_06' : 'gf_01';
      }
    }
    samples.push({
      id: 'sample_panda',
      name: '翠竹熊猫书签（示例）',
      width: w, height: h,
      paletteId: 'pal_guofeng',
      cells,
      updatedAt: now - 10800000,
      isSample: true,
      settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'bead', drawMode: 'continuous', symmetry: 'none', guideInterval: 5 }
    });
  }

  // 4. 锦鲤戏莲挂饰 (24x24)
  {
    const w = 24, h = 24;
    const cells = new Array(w * h).fill(null);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const r = Math.hypot(x - 11.5, y - 11.5);
        if (r > 11.2) continue;
        cells[y * w + x] = r > 10.1 ? 'gf_23' : (r > 8.6 ? 'gf_26' : 'gf_02');
      }
    }
    // Lotus leaf
    for (let y = 13; y <= 20; y++) {
      for (let x = 12; x <= 19; x++) {
        if (Math.hypot(x - 15.5, y - 16.5) <= 3.6) cells[y * w + x] = 'gf_23';
      }
    }
    // Lotus flower
    [[15,14],[16,14],[14,15],[15,15],[16,15],[17,15],[15,16],[16,16]].forEach(([x,y]) => { cells[y*w+x] = 'gf_10'; });
    cells[15*w+15] = 'gf_15';
    // Koi fish curving on top-left
    const koiBody = [
      [7,6],[8,6],[9,6],[6,7],[7,7],[8,7],[9,7],[10,7],
      [6,8],[7,8],[8,8],[9,8],[10,8],[11,8],
      [7,9],[8,9],[9,9],[10,9],[11,9],
      [8,10],[9,10],[10,10],[9,11],[10,11],[8,12],[9,12],
      [7,13],[8,13],[6,14],[7,14],[8,14]
    ];
    koiBody.forEach(([x, y], i) => {
      cells[y * w + x] = (i % 4 === 0) ? 'gf_01' : (i % 5 === 0 ? 'gf_13' : 'gf_07');
    });
    cells[7 * w + 7] = 'gf_06'; // eye
    samples.push({
      id: 'sample_koi',
      name: '锦鲤戏莲挂饰（示例）',
      width: w, height: h,
      paletteId: 'pal_guofeng',
      cells,
      updatedAt: now - 14400000,
      isSample: true,
      settings: { showGrid: true, showCoords: true, showCodes: false, renderMode: 'jade', drawMode: 'continuous', symmetry: 'none', guideInterval: 5 }
    });
  }
  return samples;
}
