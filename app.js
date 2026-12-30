/* 星斗抓抓机 · 课堂开抓（纯扭蛋机台，无角色立绘、无音效、无页面标题）
 * 纯原生 JS，无外部依赖。文件结构：
 *   1. 基础工具 / 状态 / 本地存储
 *   2. 彩带 / Toast / 弹窗
 *   3. 路由 / 扭蛋机台 / 星光榜 / 玩家卡册 / 皮肤库空壳
 *   4. 手动抓爪 / 物理堆叠 / 开抓 / 判定 / 撤销
 *   5. 老师设置（名单、清空、确认）
 *   6. 事件绑定与初始化
 */
(function () {
  'use strict';

  const DATA = window.CLAW_DATA;
  const appEl = document.getElementById('app');
  if (!DATA || !appEl) {
    if (appEl) {
      appEl.innerHTML = '<div class="wrap"><div class="not-found"><span class="not-found-art">!</span><h1>机台的资料走丢了</h1><p>没有找到 data.js，请确认所有文件都在一起后再刷新页面。</p></div></div>';
    }
    return;
  }

  const STORE_KEY = DATA.storeKey;
  const BACKUP_KEY = DATA.backupStoreKey || (STORE_KEY + '-backup');
  const RESCUE_KEY = STORE_KEY + '-rescue';
  const CLASS_DEFS = (Array.isArray(DATA.classes) && DATA.classes.length
    ? DATA.classes
    : [{ id: DATA.defaultClassId || 'default', name: DATA.defaultClassName || '我的班级', roster: null }]
  ).map((item) => ({
    id: String(item.id),
    name: String(item.name || DATA.defaultClassName || '我的班级'),
    roster: Array.isArray(item.roster) ? item.roster.slice() : null
  }));
  const DEFAULT_CLASS_ID = CLASS_DEFS.some((def) => def.id === DATA.defaultClassId) ? DATA.defaultClassId : CLASS_DEFS[0].id;
  const CAPSULES = DATA.capsuleMeta || {};

  const modalRoot = document.getElementById('modalRoot');
  const toastRoot = document.getElementById('toastRoot');
  const confettiCanvas = document.getElementById('confettiCanvas');

  const DAY = 24 * 60 * 60 * 1000;
  const HISTORY_LIMIT = 24;
  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const LEGACY_DEFAULT_CLASS_NAMES = ['彩虹班'];

  /** 三批匿名扭蛋：机台里没有名字，只靠壳色、花纹和徽标区分。 */
  const BATCHES = Array.isArray(DATA.batches) ? DATA.batches : [];
  const SKIN_SETS = DATA.skinSets || {};
  const CLAW_CASTS = BATCHES.map((batch) => ({ name: batch.name, keys: batch.keys.slice() }));
  const PILE_SIZE = 40;

  let state = null;
  let classStore = {};        // 所有班级的存档：{ [classId]: { className, lastStudentId, skins, students } }
  let activeClassId = '';     // 当前班级 id，state 永远指向 classStore[activeClassId]
  let pointsUi = { query: '', sort: 'roster' };
  let shopUi = { studentId: null, categoryId: null, skinId: null, picks: {} };
  let activeRoute = { name: 'claw', id: null };
  let rollModal = null;      // { studentId, eventIds, trigger, capsule, phase }
  let settingsModal = null;  // { trigger, confirm, section }
  let awardModal = null;     // { trigger }
  let developerMode = false;
  let developerStudentId = null;
  let saveFailed = false;

  // ============================================================
  // 1. 基础工具 / 状态 / 本地存储
  // ============================================================

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function initialOf(name) {
    const chars = Array.from(String(name == null ? '' : name).trim());
    return chars.length ? chars[0] : '★';
  }

  function icon(name, cls = '') {
    return `<svg class="icon ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
  }

  const GACHA_INK = '#0b1233';
  const GACHA_CREAM = '#fff8e6';
  const GACHA_EMBLEMS = ['star', 'sparkle', 'bolt', 'heart', 'clover', 'sun', 'flame', 'moon', 'diamond', 'crown', 'skull', 'dice', 'claw', 'gift', 'trophy', 'ticket', 'book', 'clock', 'lock', 'users', 'gear'];

  function gachaPattern(pattern, accent) {
    if (pattern === 'dots') {
      let out = '';
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 6; col++) {
          const x = 36 + col * 30 + (row % 2 ? 14 : 0);
          const y = 44 + row * 27;
          out += `<circle cx="${x}" cy="${y}" r="${row % 3 === 0 ? 5 : 3.6}" fill="${accent}" fill-opacity="0.34"/>`;
        }
      }
      return out;
    }
    if (pattern === 'stars') {
      const pts = [[58, 62, 11], [104, 48, 8], [150, 62, 10], [172, 94, 6], [46, 158, 8], [86, 178, 10], [136, 170, 7], [166, 152, 11]];
      return pts.map(([x, y, s]) => `<path d="M0 ${-s} L${s * 0.28} ${-s * 0.28} L${s} 0 L${s * 0.28} ${s * 0.28} L0 ${s} L${-s * 0.28} ${s * 0.28} L${-s} 0 L${-s * 0.28} ${-s * 0.28}Z" transform="translate(${x} ${y})" fill="${accent}" fill-opacity="0.42"/>`).join('');
    }
    if (pattern === 'rings') {
      return `<circle cx="110" cy="112" r="62" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="9"/><circle cx="110" cy="112" r="42" fill="none" stroke="${accent}" stroke-opacity="0.34" stroke-width="6" stroke-dasharray="4 12"/><circle cx="110" cy="112" r="24" fill="none" stroke="${accent}" stroke-opacity="0.36" stroke-width="5"/>`;
    }
    if (pattern === 'checker') {
      let out = '';
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 7; col++) {
          if ((row + col) % 2 === 0) {
            out += `<rect x="${22 + col * 27}" y="${26 + row * 27}" width="27" height="27" fill="${accent}" fill-opacity="0.24"/>`;
          }
        }
      }
      return out;
    }
    return `<path d="M-30 74 L126 -82 M-30 122 L174 -82 M-30 170 L222 -82 M-30 218 L270 -82" stroke="${accent}" stroke-opacity="0.28" stroke-width="22" fill="none"/>`;
  }

  // 同一套瞳环按勾玉数等角分布，小尺寸的机台扭蛋也能看清级别。
  function sharinganSvg(count, uid) {
    const iris = 'iris-' + String(uid).replace(/[^a-zA-Z0-9_-]/g, '');
    const marks = Array.from({ length: count }, (_, i) =>
      `<path class="tomoe" transform="rotate(${i * 360 / count} 110 112)" d="M110 53a14 14 0 1 0 14 15Q127 52 105 42Q111 48 110 53Z"/>`).join('');
    return `<svg class="gacha-svg sharingan" viewBox="0 0 220 220" aria-hidden="true" focusable="false">
      <defs><radialGradient id="${iris}">
        <stop stop-color="#ff9473"/><stop offset=".42" stop-color="#ff493e"/>
        <stop offset=".8" stop-color="#e5152b"/><stop offset="1" stop-color="#840725"/>
      </radialGradient></defs>
      <circle cx="110" cy="112" r="87" fill="#282337" stroke="#100f1b" stroke-width="7"/>
      <path d="M34 92A79 79 0 0 1 151 45M186 132A79 79 0 0 1 69 179" fill="none" stroke="#c3bccc" stroke-width="5" stroke-linecap="round"/>
      <circle cx="110" cy="112" r="72" fill="url(#${iris})" stroke="#130f1d" stroke-width="6"/>
      <circle cx="110" cy="112" r="45" fill="none" stroke="#640b21" stroke-width="3"/>
      <g fill="#120e1b">${marks}<circle cx="110" cy="112" r="21"/></g>
      <path d="M56 91Q63 71 83 60" fill="none" stroke="#fff1e0" stroke-width="8" stroke-linecap="round" opacity=".8"/>
      <circle cx="99" cy="101" r="5" fill="#fff" opacity=".85"/>
    </svg>`;
  }

  /** 扭蛋本体：圆滚滚的双色扭蛋壳 + 中缝带 + 徽标；穿上套装后换成套装涂装与配饰。 */
  function gachaSvg(capsule, uid, skinId) {
    const art = SKIN_SETS[skinId]?.artUrl;
    if (art) return `<svg class="gacha-svg custom-art" viewBox="0 0 512 512" aria-hidden="true"><image href="${esc(art)}" width="512" height="512"/></svg>`;
    if (SKIN_SETS[skinId]?.tomoe) return sharinganSvg(SKIN_SETS[skinId].tomoe, uid);
    const meta = capsule || {};
    const xmas = skinId === 'xmas';
    const newyear = skinId === 'newyear';
    const lantern = skinId === 'lantern';
    const dragon = skinId === 'dragon';
    const skinned = xmas || newyear || lantern || dragon;
    const top = xmas ? '#d6322b' : newyear ? '#dc3a27' : lantern ? '#f07b2e' : dragon ? '#2f9a76' : (meta.top || '#ffd21f');
    const bottom = xmas ? '#1f6b4a' : newyear ? '#c82920' : lantern ? '#c93a20' : dragon ? '#1c6f56' : (meta.bottom || '#ff9d00');
    const accent = meta.accent || GACHA_CREAM;
    const emblem = GACHA_EMBLEMS.includes(meta.emblem) ? meta.emblem : 'star';
    const clipId = 'gacha-' + String(uid || meta.key || 'x').replace(/[^a-zA-Z0-9_-]/g, '') + '-clip';
    const shadeId = clipId + '-shade';
    const rimId = clipId + '-rim';
    const ink = GACHA_INK;
    const loop = skinned
      ? ''
      : `<circle cx="110" cy="27" r="19" fill="${accent}" stroke="${ink}" stroke-width="8"/><circle cx="110" cy="27" r="6" fill="none" stroke="${ink}" stroke-width="5"/>`;
    const pattern = xmas
      ? `<g fill="${GACHA_CREAM}"><circle cx="62" cy="88" r="4"/><circle cx="86" cy="80" r="3"/><circle cx="110" cy="89" r="4.5"/><circle cx="135" cy="80" r="3"/><circle cx="158" cy="89" r="4"/></g>` +
        `<g fill="none" stroke="${GACHA_CREAM}" stroke-width="4" stroke-linecap="round"><path d="M53 150h18M58 141.3l9 17.4M58 158.7l9-17.4"/><path d="M149 150h18M154 141.3l9 17.4M154 158.7l9-17.4"/><path d="M101 168h18M106 159.3l9 17.4M106 176.7l9-17.4"/></g>` +
        `<g fill="${GACHA_CREAM}"><circle cx="84" cy="160" r="3"/><circle cx="136" cy="160" r="3"/></g>`
      : newyear
      ? newyearPattern()
      : lantern
      ? lanternPattern()
      : dragon
      ? dragonPattern()
      : gachaPattern(meta.pattern, accent);
    const band = xmas
      ? `<rect x="29" y="99" width="162" height="26" rx="13" fill="#2a2f3d" stroke="${ink}" stroke-width="8"/>` +
        `<rect x="84" y="92" width="52" height="40" rx="9" fill="#f2b134" stroke="${ink}" stroke-width="8"/>` +
        `<rect x="98" y="104" width="24" height="16" rx="4" fill="#2a2f3d"/>` +
        `<path d="M110 104v16" stroke="#f2b134" stroke-width="5" stroke-linecap="round"/>`
      : newyear
      ? `<rect x="29" y="99" width="162" height="26" rx="13" fill="#f4c24a" stroke="${ink}" stroke-width="8"/>` +
        `<g fill="none" stroke="#b52a1f" stroke-width="4" stroke-linecap="round"><path d="M48 106l10 12M58 106l-10 12"/><path d="M72 106l10 12M82 106l-10 12"/><path d="M128 106l10 12M138 106l-10 12"/><path d="M152 106l10 12M162 106l-10 12"/></g>` +
        `<rect x="86" y="92" width="48" height="40" rx="9" fill="#dc3a27" stroke="${ink}" stroke-width="8"/>` +
        `<circle cx="110" cy="112" r="11" fill="#f4c24a" stroke="${ink}" stroke-width="5"/>` +
        `<path d="M103 112h14M110 105v14" stroke="${ink}" stroke-width="3.5" stroke-linecap="round"/>`
      : lantern
      ? `<rect x="29" y="99" width="162" height="26" rx="13" fill="#f4c24a" stroke="${ink}" stroke-width="8"/>` +
        `<g fill="none" stroke="#c92f1f" stroke-width="4" stroke-linecap="round"><path d="M48 107c6 4 6 10 12 10s6-6 12-10"/><path d="M136 108c6 4 6 10 12 10s6-6 12-10"/></g>` +
        `<rect x="84" y="92" width="52" height="40" rx="10" fill="#c92f1f" stroke="${ink}" stroke-width="8"/>` +
        `<path d="M110 100l11 12-11 12-11-12Z" fill="#ffd76a" stroke="#f4c24a" stroke-width="3"/>` +
        `<path d="M110 124v8" stroke="#f4c24a" stroke-width="4" stroke-linecap="round"/>`
      : dragon
      ? `<rect x="29" y="99" width="162" height="26" rx="13" fill="#f4c24a" stroke="${ink}" stroke-width="8"/>` +
        `<g fill="none" stroke="#1f7a5c" stroke-width="4" stroke-linecap="round"><path d="M44 112c8-10 14-10 22 0s14 10 22 0"/><path d="M132 112c8-10 14-10 22 0s14 10 22 0"/></g>` +
        `<circle cx="110" cy="112" r="21" fill="#1f7a5c" stroke="${ink}" stroke-width="8"/>` +
        `<circle cx="110" cy="112" r="10" fill="#ffd76a" stroke="${ink}" stroke-width="5"/>` +
        `<path d="M104 108c2-4 6-5 9-7" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>`
      : `<rect x="29" y="99" width="162" height="26" rx="13" fill="${accent}" stroke="${ink}" stroke-width="8"/>`;
    const badge = skinned
      ? ''
      : `<circle cx="110" cy="112" r="29" fill="${GACHA_CREAM}" stroke="${ink}" stroke-width="8"/><svg x="92" y="94" width="36" height="36" viewBox="0 0 24 24" style="color:${ink}"><use href="#i-${emblem}"/></svg>`;
    const shine = xmas
      ? `<path d="M40 96 C 48 84, 56 78, 66 76" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" opacity="0.5"/>`
      : newyear
      ? `<path d="M36 98 C 44 74, 64 56, 92 48" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity="0.55"/>`
      : lantern
      ? `<path d="M38 96 C 46 70, 66 54, 94 46" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity="0.55"/>`
      : dragon
      ? `<path d="M36 98 C 44 72, 66 54, 94 46" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity="0.5"/>`
      : `<path d="M30 92 C 52 56, 92 41, 128 41" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity="0.72"/>`;
    const hat = xmas
      ? `<g class="gacha-hat">` +
        `<path d="M58 58C62 24 100 6 136 6C165 6 186 28 196 62L174 62Z" fill="#d6322b" stroke="${ink}" stroke-width="9" stroke-linejoin="round"/>` +
        `<path d="M80 36C92 24 108 17 126 15" fill="none" stroke="#ff8f85" stroke-width="7" stroke-linecap="round"/>` +
        `<rect x="48" y="42" width="124" height="30" rx="15" fill="${GACHA_CREAM}" stroke="${ink}" stroke-width="9"/>` +
        `<circle cx="198" cy="66" r="15" fill="${GACHA_CREAM}" stroke="${ink}" stroke-width="9"/>` +
        `<g transform="translate(76 58) scale(0.85)">` +
        `<path d="M0 0C-14-16-34-12-40-2C-28 8-12 10 0 0Z" fill="#2d8a5e" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `<path d="M0 0C10-20 28-24 40-16C36-2 20 8 0 0Z" fill="#2d8a5e" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>` +
        `<circle cx="-8" cy="5" r="8" fill="#d6322b" stroke="${ink}" stroke-width="4.5"/>` +
        `<circle cx="9" cy="4" r="8" fill="#d6322b" stroke="${ink}" stroke-width="4.5"/>` +
        `<circle cx="0" cy="-9" r="8" fill="#d6322b" stroke="${ink}" stroke-width="4.5"/>` +
        `</g></g>`
      : newyear
      ? `<g class="gacha-hat gacha-hat--newyear">` +
        `<path d="M50 60C54 30 82 8 112 10C144 8 172 30 178 60Z" fill="#dc3a27" stroke="${ink}" stroke-width="9" stroke-linejoin="round"/>` +
        `<path d="M72 42C86 26 110 18 136 24" fill="none" stroke="#ffb36b" stroke-width="7" stroke-linecap="round"/>` +
        `<circle cx="152" cy="30" r="17" fill="#f4c24a" stroke="${ink}" stroke-width="8"/>` +
        `<circle cx="152" cy="30" r="6" fill="#dc3a27"/>` +
        `<path d="M52 46C64 26 84 20 98 22L88 40Z" fill="#f4c24a" stroke="${ink}" stroke-width="6" stroke-linejoin="round"/>` +
        `<path d="M176 46C164 26 144 20 130 22L140 40Z" fill="#f4c24a" stroke="${ink}" stroke-width="6" stroke-linejoin="round"/>` +
        `<rect x="42" y="44" width="144" height="32" rx="16" fill="#f4c24a" stroke="${ink}" stroke-width="9"/>` +
        `<g fill="none" stroke="#dc3a27" stroke-width="5" stroke-linecap="round"><path d="M60 52c8 0 8 8 16 8s8-8 16-8"/><path d="M108 60h40"/><path d="M156 52c8 0 8 8 14 8" opacity="0"/></g>` +
        `<g class="gacha-bell"><circle cx="112" cy="76" r="15" fill="#f4c24a" stroke="${ink}" stroke-width="8"/><path d="M104 78h16" stroke="${ink}" stroke-width="4" stroke-linecap="round"/><circle cx="112" cy="84" r="3.5" fill="${ink}"/></g>` +
        `</g>`
      : lantern
      ? `<g class="gacha-hat gacha-hat--lantern">` +
        `<path d="M52 62C56 36 82 18 110 18C138 18 164 36 168 62Z" fill="#f07b2e" stroke="${ink}" stroke-width="9" stroke-linejoin="round"/>` +
        `<path d="M74 44C86 30 102 24 120 22" fill="none" stroke="#ffd08a" stroke-width="7" stroke-linecap="round"/>` +
        `<circle cx="110" cy="12" r="11" fill="#ffd76a" stroke="${ink}" stroke-width="8"/>` +
        `<g fill="none" stroke-linecap="round"><path d="M48 66C38 78 36 88 38 98" stroke="${ink}" stroke-width="8"/><path d="M172 66C182 78 184 88 182 98" stroke="${ink}" stroke-width="8"/>` +
        `<path d="M48 66C38 78 36 88 38 98" stroke="#f4c24a" stroke-width="4"/><path d="M172 66C182 78 184 88 182 98" stroke="#f4c24a" stroke-width="4"/></g>` +
        `<g fill="#c92f1f" stroke="${ink}" stroke-width="5"><circle cx="37" cy="105" r="8"/><circle cx="183" cy="105" r="8"/></g>` +
        `<rect x="42" y="44" width="136" height="32" rx="16" fill="#f4c24a" stroke="${ink}" stroke-width="9"/>` +
        `<circle cx="110" cy="60" r="12" fill="#c92f1f" stroke="${ink}" stroke-width="7"/>` +
        `<path d="M104 60h12M110 54v12" stroke="#ffd76a" stroke-width="3.5" stroke-linecap="round"/>` +
        `</g>`
      : dragon
      ? `<g class="gacha-hat gacha-hat--dragon">` +
        `<g fill="none" stroke-linecap="round">` +
        `<path d="M70 46C56 38 46 28 42 12M58 34C50 32 44 28 38 22" stroke="${ink}" stroke-width="13"/>` +
        `<path d="M150 46C164 38 174 28 178 12M162 34C170 32 176 28 182 22" stroke="${ink}" stroke-width="13"/>` +
        `<path d="M70 46C56 38 46 28 42 12M58 34C50 32 44 28 38 22" stroke="#f4c24a" stroke-width="7"/>` +
        `<path d="M150 46C164 38 174 28 178 12M162 34C170 32 176 28 182 22" stroke="#f4c24a" stroke-width="7"/>` +
        `</g>` +
        `<path d="M52 62C56 36 82 18 110 18C138 18 164 36 168 62Z" fill="#2f9a76" stroke="${ink}" stroke-width="9" stroke-linejoin="round"/>` +
        `<path d="M74 44C88 28 108 22 130 24" fill="none" stroke="#7fe0bb" stroke-width="7" stroke-linecap="round"/>` +
        `<rect x="42" y="44" width="136" height="32" rx="16" fill="#f4c24a" stroke="${ink}" stroke-width="9"/>` +
        `<circle cx="110" cy="60" r="12" fill="#1f7a5c" stroke="${ink}" stroke-width="7"/>` +
        `<circle cx="110" cy="60" r="5" fill="#ffd76a"/>` +
        `<g fill="none" stroke="#ffd76a" stroke-width="4" stroke-linecap="round"><path d="M60 68C50 76 46 86 48 96"/><path d="M160 68C170 76 174 86 172 96"/></g>` +
        `</g>`
      : '';
    const marks = newyear
      ? `<g class="gacha-firework" fill="none" stroke="${GACHA_CREAM}" stroke-width="4" stroke-linecap="round">` +
        `<path d="M58 168l-8-8M58 168l8-8M58 168l-8 6M58 168l8 6M58 168v-11"/><path d="M164 162l-8-8M164 162l8-8M164 162l-8 6M164 162l8 6M164 162v-11"/>` +
        `</g>` +
        `<g fill="#f4c24a"><circle cx="84" cy="178" r="3"/><circle cx="136" cy="178" r="3"/><circle cx="152" cy="88" r="3.5"/><circle cx="68" cy="88" r="3.5"/></g>`
      : lantern
      ? lanternMarks()
      : dragon
      ? dragonMarks()
      : '';
    return `<svg class="gacha-svg" viewBox="0 0 220 220" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="${clipId}"><circle cx="110" cy="112" r="82"/></clipPath>
        <radialGradient id="${shadeId}" cx="34%" cy="25%" r="88%">
          <stop offset="0" stop-color="#ffffff" stop-opacity="0.3"/>
          <stop offset="0.34" stop-color="#ffffff" stop-opacity="0"/>
          <stop offset="0.58" stop-color="#030a24" stop-opacity="0"/>
          <stop offset="1" stop-color="#030a24" stop-opacity="0.48"/>
        </radialGradient>
        <radialGradient id="${rimId}" cx="68%" cy="86%" r="62%">
          <stop offset="0" stop-color="#8cecff" stop-opacity="0.34"/>
          <stop offset="1" stop-color="#8cecff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      ${loop}
      <circle cx="110" cy="112" r="82" fill="${top}" stroke="${ink}" stroke-width="9"/>
      <g clip-path="url(#${clipId})">
        <g class="gacha-face">
          <rect x="24" y="112" width="172" height="96" fill="${bottom}"/>
          ${pattern}
          ${band}
          ${badge}
          ${marks}
        </g>
        ${shine}
        <path d="M68 180 C 90 192, 132 192, 154 178" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity="0.22"/>
        <circle cx="150" cy="60" r="6" fill="#fff" opacity="0.55"/>
      </g>
      <circle cx="110" cy="112" r="81" fill="url(#${shadeId})" pointer-events="none"/>
      <circle cx="110" cy="112" r="81" fill="url(#${rimId})" pointer-events="none"/>
      <circle cx="110" cy="112" r="82" fill="none" stroke="${ink}" stroke-width="9"/>
      ${hat}
    </svg>`;
  }

  /** 新年套装涂装：金色烟花、菱形炮仗与祥云小点，全为手绘 SVG。 */
  function newyearPattern() {
    const spark = (x, y, r) => `<path d="M${x} ${y - r}L${x + r * 0.28} ${y - r * 0.28}L${x + r} ${y}L${x + r * 0.28} ${y + r * 0.28}L${x} ${y + r}L${x - r * 0.28} ${y + r * 0.28}L${x - r} ${y}L${x - r * 0.28} ${y - r * 0.28}Z" fill="#f7cf63"/>`;
    return `<g fill="none" stroke="#f7cf63" stroke-width="3.5" stroke-linecap="round">` +
      `<path d="M40 82l-9-9M40 82l9-9M40 82l-9 9M40 82l9 9"/><path d="M178 82l-9-9M178 82l9-9M178 82l-9 9M178 82l9 9"/>` +
      `</g>` +
      `<g>${spark(44, 70, 7)}${spark(176, 70, 7)}${spark(64, 92, 4)}${spark(156, 92, 4)}${spark(90, 68, 4)}${spark(132, 68, 4)}${spark(110, 82, 5)}</g>` +
      `<g fill="#f7cf63" fill-opacity="0.85"><path d="M54 146l7 7-7 7-7-7Z"/><path d="M166 146l7 7-7 7-7-7Z"/><path d="M90 186l6 6-6 6-6-6Z"/><path d="M130 186l6 6-6 6-6-6Z"/><circle cx="72" cy="170" r="3.5"/><circle cx="148" cy="170" r="3.5"/><circle cx="110" cy="178" r="4"/></g>`;
  }

  /** 灯笼套装涂装：橙红底上挂满金色小灯笼与红流苏。 */
  function lanternPattern() {
    const lantern = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})">` +
      `<path d="M0 -22v-5" stroke="#ffd76a" stroke-width="3.5" stroke-linecap="round"/>` +
      `<rect x="-9" y="-21" width="18" height="6" rx="2" fill="#f4c24a"/>` +
      `<ellipse cx="0" cy="0" rx="13" ry="16" fill="#ffd76a"/>` +
      `<path d="M-6 -14C-10 -5-10 5-6 14M6 -14C10 -5 10 5 6 14" fill="none" stroke="#c92f1f" stroke-width="2.6"/>` +
      `<rect x="-9" y="15" width="18" height="6" rx="2" fill="#f4c24a"/>` +
      `<path d="M0 21v10M-4 26v5M4 26v5" stroke="#ffd76a" stroke-width="2.8" stroke-linecap="round"/>` +
      `</g>`;
    return `<g>${lantern(62, 86, 0.86)}${lantern(158, 86, 0.86)}${lantern(110, 78, 0.66)}${lantern(86, 160, 0.8)}${lantern(136, 160, 0.8)}</g>` +
      `<g fill="#ffd76a" opacity="0.85"><circle cx="38" cy="128" r="3"/><circle cx="182" cy="128" r="3"/><circle cx="46" cy="168" r="2.6"/><circle cx="174" cy="168" r="2.6"/></g>`;
  }

  /** 舞龙套装涂装：碧绿底上铺满金鳞。 */
  function dragonPattern() {
    let scales = '';
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 8; col++) {
        const x = 22 + col * 26 + (row % 2 ? 13 : 0);
        const y = 100 + row * 17;
        scales += `<path d="M${x} ${y}q13-14 26 0"/>`;
      }
    }
    const spark = (x, y, r) => `<path d="M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z" fill="#ffd76a"/>`;
    return `<g fill="none" stroke="#ffd76a" stroke-width="3" stroke-linecap="round" opacity="0.62">${scales}</g>` +
      `<g>${spark(58, 78, 6)}${spark(162, 78, 6)}${spark(110, 70, 4.5)}${spark(84, 88, 3.5)}${spark(136, 88, 3.5)}</g>` +
      `<g fill="#ffd76a" opacity="0.85"><circle cx="44" cy="144" r="3"/><circle cx="176" cy="144" r="3"/></g>`;
  }

  /** 灯笼套装饰带外的小祥云与金点。 */
  function lanternMarks() {
    return `<g fill="none" stroke="#ffd76a" stroke-width="3.6" stroke-linecap="round"><path d="M44 176c8-11 22-7 24 2c1 8-9 12-14 7"/><path d="M146 180c8-11 22-7 24 2c1 8-9 12-14 7"/></g>` +
      `<g fill="#ffd76a"><circle cx="76" cy="186" r="3"/><circle cx="144" cy="142" r="3"/><circle cx="38" cy="96" r="3"/><circle cx="182" cy="96" r="3"/></g>`;
  }

  /** 舞龙套装饰带外的小云纹与金点。 */
  function dragonMarks() {
    return `<g fill="none" stroke="#ffd76a" stroke-width="4" stroke-linecap="round"><path d="M36 90c8-12 22-10 24 0c2 8-10 12-14 6"/><path d="M160 90c8-12 22-10 24 0c2 8-10 12-14 6"/></g>` +
      `<g fill="#ffd76a"><circle cx="70" cy="188" r="3.5"/><circle cx="110" cy="190" r="3"/><circle cx="150" cy="188" r="3.5"/></g>`;
  }

  function makeEvent(type, delta, note) {
    eventSeq += 1;
    return {
      id: 'ev-' + Date.now().toString(36) + '-' + eventSeq.toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      type,
      delta,
      note,
      ts: Date.now()
    };
  }

  function todayKey(ts = Date.now()) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function formatWhen(ts) {
    const d = new Date(ts);
    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const targetStart = new Date(d);
    targetStart.setHours(0, 0, 0, 0);
    const diffDays = Math.round((dayStart - targetStart) / DAY);
    const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (diffDays === 0) return '今天 ' + hm;
    if (diffDays === 1) return '昨天 ' + hm;
    if (diffDays > 1 && diffDays < 7) return diffDays + ' 天前 ' + hm;
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 ' + hm;
  }

  function classDefById(classId) {
    return CLASS_DEFS.find((def) => def.id === classId) || null;
  }

  function activeClassDef() {
    return classDefById(activeClassId) || CLASS_DEFS[0];
  }

  /** 单个班级的全新存档（0 颗星、无记录、无装扮） */
  function seedClassState(def) {
    return {
      className: def.name,
      lastStudentId: '1',
      skins: {}, drawOrder: [],
      students: DATA.buildSeedStudents(def)
    };
  }

  /** 校验并规范化一个班级的存档；名单长度必须与 data.js 里该班的名单一致。 */
  function normalizeClassState(parsed, def, version) {
    if (!parsed || !Array.isArray(parsed.students)) return null;
    const meta = DATA.buildRoster(def);
    if (parsed.students.length !== meta.length) return null;
    const savedById = new Map();
    parsed.students.forEach((item) => {
      if (item && item.id != null) savedById.set(String(item.id), item);
    });
    const students = meta.map((m) => {
      const saved = savedById.get(m.id);
      const rawPoints = saved && Number.isFinite(Number(saved.points)) ? Number(saved.points) : 0;
      const history = saved && Array.isArray(saved.history)
        ? saved.history
            .filter((e) => e && Number.isFinite(Number(e.delta)) && Number.isFinite(Number(e.ts)))
            .map((e, idx) => {
              const rawType = String(e.type || '');
              let type = ['roll', 'correct', 'wrong', 'award', 'task', 'skin', 'gift', 'sent'].includes(rawType) ? rawType : 'award';
              let delta = Math.round(Number(e.delta) || 0);
              // 自购与代买均保留扣星；代买不计入送礼人的衣柜
              if (type === 'sent') delta = -Math.abs(delta);
              else if (type === 'skin') {
                const skinSet = SKIN_SETS[String(e.skinId || '')];
                // 旧版读写时曾把 -5 这类负数洗成 0，这里按套装价格补回，保证记录里看到的仍是扣星
                delta = delta !== 0 ? -Math.abs(delta) : (skinSet ? -5 : 0);
              } else {
                delta = Math.max(0, delta);
              }
              // 旧存档迁移：以前“抽中即自动 +1”，改名成“回答正确”，已到手的星星不收回
              let legacy = e.legacy === true;
              if (type === 'roll' && delta >= 1) { type = 'correct'; delta = 1; legacy = true; }
              if (type === 'roll' || type === 'wrong' || type === 'gift') delta = 0;
              if (type === 'correct') delta = Math.max(1, Math.min(3, delta));
              const event = {
                id: e.id ? String(e.id) : 'restored-' + m.id + '-' + idx,
                type,
                delta,
                note: String(e.note || ''),
                ts: Number(e.ts)
              };
              if (legacy) event.legacy = true;
              if ((type === 'skin' || type === 'gift' || type === 'sent') && (SKIN_SETS[e.skinId] || customId(e.skinId))) event.skinId = String(e.skinId);
              const capsuleKey = e.capsuleKey;
              if (typeof capsuleKey === 'string' && Object.prototype.hasOwnProperty.call(CAPSULES, capsuleKey)) {
                event.capsuleKey = capsuleKey;
              }
              return event;
            })
        : [];
      const name = saved && typeof saved.name === 'string' && saved.name.trim() ? saved.name.trim().slice(0, 12) : m.name;
      return Object.assign({}, m, { name, points: Math.max(0, Math.round(rawPoints)), history });
    });
    // 旧默认班名“彩虹班”迁移到新的默认班名；老师自定义过的班名保持不动
    const classRaw = typeof parsed.className === 'string' ? parsed.className.trim().slice(0, 16) : '';
    const className = !classRaw || LEGACY_DEFAULT_CLASS_NAMES.includes(classRaw) ? def.name : classRaw;
    const last = savedById.has(String(parsed.lastStudentId)) ? String(parsed.lastStudentId) : '1';
    // 装扮记录：每位同学可以拥有多套装扮（owned），active 是当前穿在身上的那一套。
    // 旧版可以免费指定装扮，穿着不等于购买。用兑换记录找回被换下的款式，不重复扣星。
    const skins = {};
    const entries = parsed.skins || {};
    students.forEach(({ id, history }) => {
      const item = version === 4 ? entries[id] : Object.values(entries).find(s => s && String(s.ownerId) === id);
      const purchased = history.filter(e => e.type === 'gift' || (e.type === 'skin' && e.delta < 0)).map(e => e.skinId);
      const saved = version === 4 && Array.isArray(item?.owned) ? item.owned : [];
      const owned = [...new Set([...saved, ...purchased])].filter(key => customId(key) || SKIN_SET_LIST.some(set => set.id === key));
      // 旧版允许直接买高阶，保留最高等级并补齐低阶，不改历史和余额。
      for (const key of owned) {
        const previous = SKIN_SETS[key]?.requires;
        if (previous && !owned.includes(previous)) owned.push(previous);
      }
      const active = version === 4 ? item?.active : item?.setId;
      if (owned.length) skins[id] = { owned, active: owned.includes(active) ? active : '' };
    });
    const ids = students.map(s=>s.id);
    const order = parsed.drawOrder;
    const valid = Array.isArray(order) && order.length < 2*ids.length && order.every(id=>ids.includes(id)) &&
      [order.slice(0,ids.length),order.slice(ids.length)].every(part=>new Set(part).size===part.length);
    return {
      drawOrder: valid ? order : [...new Set(students.flatMap(s=>s.history.filter(e=>e.type==='roll' && todayKey(e.ts)===todayKey()).map(e=>[e.ts,s.id])).sort((a,b)=>a[0]-b[0]).map(e=>e[1]))],
      className,
      lastStudentId: last,
      skins,
      students
    };
  }

  /**
   * 存档格式 v4：{ version: 4, activeClass, classes: { [classId]: 班级存档 }, savedAt }
   * v4 的 skins 改为 { active, owned: [...] }（可拥有多套装扮）；
   * 同时兼容 v3（两班结构、单套装扮）与 v2（整份只有默认班），读取时自动迁移，星星、记录、装扮都不丢。
   */
  function normalizeEnvelope(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    if ((parsed.version === 3 || parsed.version === 4) && parsed.classes && typeof parsed.classes === 'object') {
      const store = {};
      let anyValid = false;
      CLASS_DEFS.forEach((def) => {
        const normalized = normalizeClassState(parsed.classes[def.id], def, parsed.version);
        if (normalized) {
          store[def.id] = normalized;
          anyValid = true;
        }
      });
      if (!anyValid) return null;
      let active = CLASS_DEFS.some((def) => def.id === parsed.activeClass) ? String(parsed.activeClass) : '';
      if (!active || !store[active]) active = store[DEFAULT_CLASS_ID] ? DEFAULT_CLASS_ID : Object.keys(store)[0];
      return { activeClassId: active, classStore: store };
    }
    if (parsed.version === 2 && Array.isArray(parsed.students)) {
      const def = classDefById(DEFAULT_CLASS_ID);
      const normalized = normalizeClassState(parsed, def, parsed.version);
      if (!normalized) return null;
      return { activeClassId: DEFAULT_CLASS_ID, classStore: { [DEFAULT_CLASS_ID]: normalized } };
    }
    return null;
  }

  function rescueRaw(raw) {
    try { if (raw) localStorage.setItem(RESCUE_KEY, raw); } catch (err) { /* 另存失败不阻塞读取 */ }
  }

  function readStored(key) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (err) { return null; }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      const snapshot = normalizeEnvelope(parsed);
      if (!snapshot) { rescueRaw(raw); return null; }
      return { snapshot, savedAt: Number(parsed.savedAt) || 0 };
    } catch (err) {
      rescueRaw(raw);
      return null;
    }
  }

  function loadState() {
    const primary = readStored(STORE_KEY);
    const backup = readStored(BACKUP_KEY);
    // 主存档和备份都在时取较新的一份；主存档损坏时自然回退到备份。
    if (primary && backup) return primary.savedAt >= backup.savedAt ? primary.snapshot : backup.snapshot;
    if (primary) return primary.snapshot;
    if (backup) return backup.snapshot;
    const legacyKeys = Array.isArray(DATA.legacyStoreKeys) ? DATA.legacyStoreKeys : [];
    for (let i = 0; i < legacyKeys.length; i++) {
      const legacy = readStored(legacyKeys[i]);
      if (legacy) return legacy.snapshot;
    }
    return { activeClassId: DEFAULT_CLASS_ID, classStore: {} };
  }

  /**
   * 每次加星/换肤/点名后立刻保存：主存档写入后回读校验，再写一份备份。
   * 主存档写不进去时退回备份并提示老师；页面隐藏/关闭时再兜底保存一次。
   * 所有班级一起存放在同一个信封里，当前班永远同步回 classStore[activeClassId]。
   */
  function saveState(options = {}) {
    if (locked) return false;
    if (!state || !activeClassId) return false;
    let payload = '';
    try {
      classStore[activeClassId] = state;
      payload = JSON.stringify({
        version: 4,
        activeClass: activeClassId,
        classes: classStore,
        savedAt: Date.now()
      });
      localStorage.setItem(STORE_KEY, payload);
      if (localStorage.getItem(STORE_KEY) !== payload) throw new Error('readback mismatch');
      try { localStorage.setItem(BACKUP_KEY, payload); } catch (backupErr) { /* 主存档已写入，备份失败不阻塞 */ }
      if (saveFailed) {
        saveFailed = false;
        if (!options.silent) showToast('数据已恢复保存', { tone: 'success', icon: 'check' });
      }
      return true;
    } catch (err) {
      if (!saveFailed) {
        saveFailed = true;
        if (!options.silent) {
          showToast('保存失败：浏览器存储不可用，请检查隐私模式或存储空间', { tone: 'warn', icon: 'lock', duration: 5000 });
        }
      }
      if (payload && !options.atomic) {
        try { localStorage.setItem(BACKUP_KEY, payload); } catch (backupErr) { /* ignore */ }
      }
      return false;
    }
  }

  function getStudent(id) {
    const key = String(id == null ? '' : id);
    return state.students.find((s) => s.id === key) || null;
  }

  function totalPoints() {
    return state.students.reduce((sum, s) => sum + s.points, 0);
  }

  function totalRecords() {
    return state.students.reduce((sum, s) => sum + s.history.length, 0);
  }

  function isDrawEvent(event) {
    return event.type === 'roll' || event.type === 'correct' || event.type === 'wrong';
  }

  function calledTodaySet() {
    const key = todayKey();
    const set = new Set();
    state.students.forEach((s) => {
      if (s.history.some((e) => isDrawEvent(e) && todayKey(e.ts) === key)) set.add(s.id);
    });
    return set;
  }

  function rollCallCount(student) {
    // 一次点名只计一次：新记录有 roll + 可选判定，旧记录只有迁移后的 correct
    return student.history.filter((e) => e.type === 'roll' || ((e.type === 'correct' || e.type === 'wrong') && e.legacy)).length;
  }

  function sortedByPoints(list = state.students) {
    return list.slice().sort((a, b) => b.points - a.points || a.no - b.no);
  }

  function rankMap() {
    const map = new Map();
    sortedByPoints().forEach((s, i) => map.set(s.id, i + 1));
    return map;
  }

  // ============================================================
  // 2. 彩带 / Toast / 弹窗
  // ============================================================

  const confetti = (() => {
    const COLORS = ['#27D9FF', '#FF4F9A', '#FFD43B', '#9CFF57', '#A98BFF', '#FFF6E0', '#FF8A3D', '#5FD9FF'];
    let ctx = null;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let particles = [];
    let rafId = 0;
    let running = false;

    function resize() {
      if (!confettiCanvas) return;
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      confettiCanvas.width = Math.max(1, Math.floor(W * dpr));
      confettiCanvas.height = Math.max(1, Math.floor(H * dpr));
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function ensure() {
      if (!confettiCanvas) return false;
      if (!ctx) {
        try { ctx = confettiCanvas.getContext('2d'); } catch (err) { ctx = null; }
      }
      return !!ctx;
    }

    function spawn(count) {
      for (let i = 0; i < count; i++) {
        const size = 6 + Math.random() * 9;
        particles.push({
          x: Math.random() * W,
          y: -20 - Math.random() * Math.min(180, H * 0.28),
          vx: (Math.random() - 0.5) * 2.4,
          vy: 2.2 + Math.random() * 3.2,
          w: size,
          h: size * (0.42 + Math.random() * 0.42),
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.2,
          phase: Math.random() * Math.PI * 2,
          shape: Math.random() < 0.22 ? 'circle' : Math.random() < 0.5 ? 'ribbon' : 'rect'
        });
      }
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const sy = p.shape === 'ribbon' ? 0.35 + Math.abs(Math.sin(p.phase)) * 0.65 : 1;
          ctx.fillRect(-p.w / 2, -p.h * sy / 2, p.w, p.h * sy);
        }
        ctx.restore();
      }
    }

    function tick() {
      if (!ctx) { running = false; return; }
      const next = [];
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += 0.09;
        p.x += p.vx + Math.sin(p.phase) * 0.8;
        p.y += p.vy;
        p.vy += 0.045;
        p.rot += p.vr;
        if (p.y < H + 50) next.push(p);
      }
      particles = next;
      draw();
      if (particles.length) {
        rafId = requestAnimationFrame(tick);
      } else {
        running = false;
        rafId = 0;
        if (confettiCanvas) confettiCanvas.classList.remove('is-active');
        if (ctx) ctx.clearRect(0, 0, W, H);
      }
    }

    function fire(options = {}) {
      if (reducedMotion) return;
      if (!ensure()) return;
      resize();
      if (confettiCanvas) confettiCanvas.classList.add('is-active');
      spawn(Math.max(1, Math.min(160, options.count || 84)));
      if (!running) {
        running = true;
        rafId = requestAnimationFrame(tick);
      }
    }

    window.addEventListener('resize', () => { if (running) resize(); });

    function stop() {
      particles = [];
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      running = false;
      if (confettiCanvas) confettiCanvas.classList.remove('is-active');
      if (ctx) ctx.clearRect(0, 0, W, H);
    }

    return { fire, stop };
  })();

  function showToast(message, options = {}) {
    if (!toastRoot) return;
    const tone = options.tone || 'dark';
    const iconName = options.icon || 'sparkle';
    const action = options.action || null;
    const key = options.key || '';
    if (options.replace) toastRoot.innerHTML = '';
    if (key) $$('.toast[data-toast-key="' + key + '"]', toastRoot).forEach((old) => old.remove());
    const toast = document.createElement('div');
    toast.className = 'toast toast--' + tone + (action ? ' toast--action' : '');
    if (key) toast.dataset.toastKey = key;
    toast.setAttribute('role', tone === 'warn' ? 'alert' : 'status');
    const actionHtml = action
      ? '<button type="button" class="toast-action" data-action="' + esc(action.action) + '">' + icon(action.icon || 'undo') + '<span>' + esc(action.label || '撤销') + '</span></button>'
      : '';
    toast.innerHTML = '<span class="toast-icon">' + icon(iconName) + '</span><span class="toast-text">' + esc(message) + '</span>' + actionHtml;
    toastRoot.appendChild(toast);
    while (toastRoot.children.length > 3) toastRoot.firstElementChild.remove();
    const duration = options.duration == null ? (action ? 5600 : 3200) : options.duration;
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function forgetLastJudgedRoll() {
    lastJudgedRoll = null;
    if (toastRoot) $$('.toast--action', toastRoot).forEach((toast) => toast.remove());
  }

  function focusElement(el) {
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (err) { try { el.focus(); } catch (e) { /* ignore */ } }
  }

  function closeModal(options = {}) {
    const hadRoll = rollModal;
    const hadSettings = settingsModal;
    const hadAward = awardModal;
    const pending = hadRoll && hadRoll.phase === 'pending';
    rollModal = null;
    settingsModal = null;
    awardModal = null;
    if (hadSettings) developerMode = false;
    if (modalRoot) modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (machine) {
      machine.paused = false;
      machine.dragging = false;
      machine.dragId = null;
    }
    if (hadRoll) {
      if (pending) {
        state.drawOrder = hadRoll.beforeDraw;
        updateEligibility();
        const student = getStudent(hadRoll.studentId);
        if (student) {
          const ids = new Set(hadRoll.eventIds);
          const before = student.history.length;
          student.history = student.history.filter((e) => !ids.has(e.id));
          if (student.history.length !== before) {
            saveState();
            syncHeaderStats();
          }
        }
      }
      if (!options.fromNav) eject(hadRoll.capsule);
      if (options.fromNav || options.silent) return;
      if (hadRoll.trigger && hadRoll.trigger.isConnected) focusElement(hadRoll.trigger);
      else focusElement($('#dropClawBtn', appEl));
      if (pending) showToast('已取消这次点名', { tone: 'dark', icon: 'undo' });
    } else if (hadSettings) {
      if (options.fromNav || options.silent) return;
      if (hadSettings.trigger && hadSettings.trigger.isConnected) focusElement(hadSettings.trigger);
      else focusElement($('.settings-trigger'));
    } else if (hadAward) {
      if (options.fromNav || options.silent) return;
      if (hadAward.trigger && hadAward.trigger.isConnected) focusElement(hadAward.trigger);
      else focusElement($('#dropClawBtn', appEl));
    }
  }

  function trapFocus(event) {
    const modal = modalRoot ? modalRoot.querySelector('.modal') : null;
    if (!modal) return;
    const focusables = $$('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
      .filter((el) => el.offsetParent !== null);
    if (!focusables.length) {
      event.preventDefault();
      focusElement(modal);
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !modal.contains(active)) {
        event.preventDefault();
        focusElement(last);
      }
    } else if (active === last || !modal.contains(active)) {
      event.preventDefault();
      focusElement(first);
    }
  }

  // ============================================================
  // 3. 路由 / 页面模板
  // ============================================================

  function parseRoute(hash) {
    const clean = String(hash || '').replace(/^#\/?/, '').split('?')[0];
    const parts = clean.split('/').filter(Boolean).map((part) => {
      try { return decodeURIComponent(part); } catch (err) { return part; }
    });
    const name = parts[0] || 'claw';
    if (name === 'student') return { name: 'student', id: parts[1] || null };
    if (name === 'shop') return { name: 'shop', id: parts[1] || null };
    if (name === 'points') return { name: 'points', id: null };
    return { name: 'claw', id: null };
  }

  function routeTitle(route) {
    if (route.name === 'points') return '星光榜 · 星斗抓抓机';
    if (route.name === 'shop') return '皮肤库 · 星斗抓抓机';
    if (route.name === 'student') {
      const s = getStudent(route.id);
      return s ? s.name + ' 的积分卡 · 星斗抓抓机' : '没找到这位同学 · 星斗抓抓机';
    }
    return '星斗抓抓机 · 课堂开抓';
  }

  function updateNav(route) {
    const active = route.name === 'student' ? 'points' : route.name === 'points' ? 'points' : route.name === 'shop' ? 'shop' : 'claw';
    $$('.nav-link').forEach((link) => {
      const on = link.dataset.nav === active;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function currentCast() {
    return { name: '随机池', keys: Object.keys(CAPSULES) };
  }

  function castKeys(cast) {
    return cast.keys.filter((key) => CAPSULES[key]);
  }

  function capsuleMarkup(key, uid, skinId = '') {
    const meta = CAPSULES[key] || DATA.capsuleMeta[Object.keys(CAPSULES)[0]] || {};
    return `<span class="gacha-art${skinId ? ' gacha-art--skinned' : ''}" aria-hidden="true">${gachaSvg(meta, uid || key, skinId)}</span>`;
  }

  function glassLightsHtml() {
    const colors = ['#ffd76a', '#ff8f7d', '#8fd6cf', '#ffd76a', '#f5b3c4'];
    let bulbs = '';
    for (let i = 0; i < 15; i++) {
      const t = 0.07 + (i / 14) * 0.86;
      const x = 26 + 1148 * t;
      const y = 8 + 176 * t * (1 - t);
      const c = colors[i % colors.length];
      const d = ((i * 0.37) % 2.4).toFixed(2);
      bulbs += `<g class="glass-bulb" style="--c:${c};--d:${d}s">` +
        `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + 16).toFixed(1)}" stroke="#1b2540" stroke-width="4" stroke-linecap="round"/>` +
        `<circle class="glass-bulb-glow" cx="${x.toFixed(1)}" cy="${(y + 26).toFixed(1)}" r="16" fill="${c}"/>` +
        `<circle cx="${x.toFixed(1)}" cy="${(y + 26).toFixed(1)}" r="7.5" fill="${c}" stroke="#1b2540" stroke-width="3.6"/>` +
        `<circle cx="${(x - 2.1).toFixed(1)}" cy="${(y + 23.7).toFixed(1)}" r="2" fill="#fff8e6" opacity="0.9"/>` +
        '</g>';
    }
    return `<svg class="glass-lights" viewBox="0 0 1200 105" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">` +
      `<path d="M26 8 Q600 96 1174 8" fill="none" stroke="#1b2540" stroke-width="6" stroke-linecap="round"/>` +
      bulbs + '</svg>';
  }

  function clawViewHtml() {

    const called = calledTodaySet().size;
    const total = totalPoints();
    const stars = [
      { cls: 'bg-star--1', icon: 'sparkle' },
      { cls: 'bg-star--2', icon: 'star' },
      { cls: 'bg-star--3', icon: 'sparkle' },
      { cls: 'bg-star--4', icon: 'star' },
      { cls: 'bg-star--5', icon: 'sparkle' }
    ].map((s) => `<span class="bg-star ${s.cls}">${icon(s.icon)}</span>`).join('');
    return `<section class="claw-page" aria-label="星斗抓抓机">
      <div class="claw-cabinet">
        <div class="claw-scene" id="clawScene" data-drop="ready" role="group" tabindex="-1" aria-label="扭蛋机台：点击玻璃任意位置移动抓爪，按空格或点击下爪抓取" aria-keyshortcuts="Space">
          <div class="claw-backdrop" aria-hidden="true">
            ${glassLightsHtml()}
            <div class="wall-sign"><b>抓中扭蛋</b><i>就是点名</i></div>
            ${stars}
          </div>

          <div class="claw-rail" id="clawRail" aria-hidden="true">
            <span class="rail-bar"></span>
            <span class="claw-spot"><span class="claw-spot-cone"></span><span class="claw-spot-ring"></span></span>
            <div class="claw-carriage">
              <span class="claw-rope"></span>
              <div class="claw-rig">
                <svg class="claw-rig-svg" viewBox="0 0 140 132" aria-hidden="true" focusable="false">
                  <rect x="38" y="4" width="64" height="30" rx="10" fill="#fff8e6" stroke="#1b2540" stroke-width="6"/>
                  <circle cx="53" cy="19" r="5.5" fill="#e9ac2e" stroke="#1b2540" stroke-width="3"/>
                  <rect x="60" y="30" width="20" height="22" rx="6" fill="#d9482b" stroke="#1b2540" stroke-width="6"/>
                  <path class="claw-arm claw-arm--l" d="M58 50 C 36 64, 26 88, 40 112 C 46 120, 58 122, 66 112" fill="none" stroke="#1b2540" stroke-width="11" stroke-linecap="round"/>
                  <path class="claw-arm claw-arm--l" d="M58 50 C 36 64, 26 88, 40 112 C 46 120, 58 122, 66 112" fill="none" stroke="#e9ac2e" stroke-width="5" stroke-linecap="round"/>
                  <path class="claw-arm claw-arm--r" d="M82 50 C 104 64, 114 88, 100 112 C 94 120, 82 122, 74 112" fill="none" stroke="#1b2540" stroke-width="11" stroke-linecap="round"/>
                  <path class="claw-arm claw-arm--r" d="M82 50 C 104 64, 114 88, 100 112 C 94 120, 82 122, 74 112" fill="none" stroke="#e9ac2e" stroke-width="5" stroke-linecap="round"/>
                  <path class="claw-arm claw-arm--c" d="M70 52 V 102" fill="none" stroke="#1b2540" stroke-width="10" stroke-linecap="round"/>
                  <path class="claw-arm claw-arm--c" d="M70 52 V 102" fill="none" stroke="#fff8e6" stroke-width="4" stroke-linecap="round"/>
                  <circle cx="70" cy="52" r="7" fill="#d9482b" stroke="#1b2540" stroke-width="4"/>
                </svg>
                <span class="claw-holding" data-claw-holding aria-hidden="true"></span>
              </div>
            </div>
          </div>

          <div class="claw-field" id="capsuleField" aria-hidden="true"></div>

          <div class="claw-chute" aria-hidden="true">
            <span class="claw-chute-label">出蛋口</span>
            <span class="claw-chute-door"></span>
          </div>
          <div class="claw-glass" aria-hidden="true"></div>
        </div>

        <div class="claw-console">
          ${locked ? '<div class="rest-sign">课间休息 · 抓抓机已锁定<small>可以查看星光榜和预览皮肤</small></div>' : ''}
          <div class="console-plate">
            <p class="console-kicker" id="castKicker">${esc(priorityHint())}</p>
            <p class="console-count">${esc(state.className)}<span class="dot">·</span>今日已点 <b data-stat="today-called">${called}</b> / ${state.students.length} 人<span class="dot">·</span>全班共 <b data-stat="total-points">${total}</b> 颗星</p>
          </div>
          <div class="claw-controls" role="group" aria-label="抓爪操控">
            <button type="button" class="claw-key claw-key--drop" id="dropClawBtn" data-action="drop-claw" aria-label="下爪抓取（空格）">${icon('claw')}<span>下爪</span></button>
          </div>
          <button type="button" class="console-refill" data-action="reshuffle-cast">${icon('dice')}<span>换一批</span></button>
          <button type="button" class="console-award" data-action="open-award" aria-label="打开加分名单">${icon('plus')}<span>加分</span></button>
        </div>
      </div>
    </section>`;
  }

  function historyCleanNote(type, note) {
    const s = String(note || '').trim();
    if (!s) return '';
    if (/(被幸运抽中|等待回答|盲盒已抓出|扭蛋已出壳)/.test(s)) return '';
    if (type === 'wrong' && /不扣分/.test(s)) return '';
    if (type === 'award' && /老师奖励/.test(s)) return '';
    if (type === 'task' && /小任务/.test(s)) return '';
    if (type === 'correct' && /回答正确/.test(s)) return '';
    return s;
  }

  function historyRowHtml(event) {
    const type = event.type;
    const skinTitle = event.skinId && SKIN_SETS[event.skinId] ? '兑换' + SKIN_SETS[event.skinId].name : '兑换装扮';
    const title = { roll: '抓中扭蛋', correct: '回答正确', wrong: '回答错误', award: '老师奖励', task: '小任务', skin: skinTitle, sent: '送出 · ' + (SKIN_SETS[event.skinId]?.name || '皮肤'), gift: '收到 · ' + (SKIN_SETS[event.skinId]?.name || '皮肤') }[type] || '老师奖励';
    const iconName = { roll: 'claw', correct: 'check', wrong: 'close', award: 'gift', task: 'book', skin: 'gift', gift: 'gift', sent: 'gift' }[type] || 'star';
    const capsule = event.capsuleKey ? CAPSULES[event.capsuleKey] : null;
    const note = historyCleanNote(type, event.note);
    const capsuleTag = capsule
      ? `<span class="history-capsule" title="${esc(capsuleLabel(event.capsuleKey))}">${capsuleMarkup(event.capsuleKey, 'hist-' + event.id)}</span>`
      : '';
    let deltaText = '';
    if (type === 'roll') deltaText = '抓中';
    else if (type === 'wrong' || type === 'gift') deltaText = '不扣分';
    else if (type === 'skin' || type === 'sent') deltaText = String(Number(event.delta) || 0);
    else deltaText = '+' + Math.max(0, Number(event.delta) || 0);
    const deltaClass = type === 'correct' || type === 'award' || type === 'task'
      ? 'is-plus'
      : type === 'skin' || type === 'sent' ? 'is-minus' : type === 'wrong' || type === 'gift' ? 'is-zero' : 'is-roll';
    return `<li class="history-row history-row--${type}">
      <span class="history-icon">${icon(iconName)}</span>
      <div class="history-main">
        <div class="history-line"><strong>${esc(title)}</strong>${capsuleTag}${note ? `<span class="history-note">${esc(note)}</span>` : ''}</div>
        <time class="history-time">${formatWhen(event.ts)}</time>
      </div>
      <span class="history-delta ${deltaClass}">${deltaText}</span>
    </li>`;
  }

  function historyListHtml(student) {
    const items = student.history.slice(-HISTORY_LIMIT).reverse();
    if (!items.length) {
      return `<div class="empty-state empty-state--panel">
        <span class="empty-art">${icon('gift')}</span>
        <h3>还没开抓记录</h3>
      </div>`;
    }
    return `<ol class="history-list">${items.map(historyRowHtml).join('')}</ol>`;
  }

  function studentCountText(count) {
    return pointsUi.query.trim() ? '找到 ' + count + ' 位同学' : '共 ' + count + ' 位同学';
  }

  function filteredStudents() {
    const q = pointsUi.query.trim().toLowerCase();
    const list = state.students.filter((s) => !q || s.name.toLowerCase().includes(q));
    return pointsUi.sort === 'points' ? sortedByPoints(list) : list.slice().sort((a, b) => a.no - b.no);
  }

  function studentCardHtml(student, rank) {
    const podium = rank <= 3 ? ' is-podium rank-' + rank : '';
    const rankHtml = rank <= 3 ? `${icon('crown')}<span>第 ${rank} 名</span>` : `<span>第 ${rank} 名</span>`;
    const skins = ownedSkins(student.id).length;
    return `<a class="student-card theme-${student.theme}${podium}" href="#/student/${encodeURIComponent(student.id)}" aria-label="查看 ${esc(student.name)} 的积分卡">
      <span class="card-ribbon" aria-hidden="true"></span>
      <div class="card-top">
        <span class="card-rank">${rankHtml}</span>
        <span class="card-star">${icon('star')} ${student.points}</span>
      </div>
      <div class="card-main">
        <span class="card-avatar">${studentArt(student)}</span>
        <div class="card-info">
          <strong class="card-name">${esc(student.name)}</strong>
          <span class="card-meta">被点 ${rollCallCount(student)} 次<span class="dot">·</span>${student.history.length} 条记录${skins ? `<span class="dot">·</span>拥有 ${skins} 套` : ''}</span>
        </div>
      </div>
      <div class="card-foot">
        <span class="card-no">No.${pad2(student.no)}</span>
        <span class="card-arrow">${icon('arrow-right')}</span>
      </div>
    </a>`;
  }

  function emptySearchHtml() {
    return `<div class="empty-state empty-state--search">
      <span class="empty-art">${icon('search')}</span>
      <h3>查无此人</h3>
      <button type="button" class="btn btn--primary btn--small" data-action="clear-search">清除搜索</button>
    </div>`;
  }

  function studentGridInnerHtml() {
    const list = filteredStudents();
    if (!list.length) return emptySearchHtml();
    const ranks = rankMap();
    return list.map((s) => studentCardHtml(s, ranks.get(s.id) || 1)).join('');
  }

  function pointsViewHtml() {
    return `<section class="board-page" aria-label="星光榜">
      <header class="page-head">
        <div class="page-head-copy">
          <p class="eyebrow">${esc(state.className)}</p>
          <h1>星光榜</h1>
        </div>
        <div class="board-tools">
          <label class="search-box" for="studentSearch">
            ${icon('search')}
            <input id="studentSearch" type="search" placeholder="搜索同学" value="${esc(pointsUi.query)}" autocomplete="off" aria-label="搜索同学">
            <button type="button" class="search-clear" data-action="clear-search" aria-label="清除搜索" ${pointsUi.query ? '' : 'hidden'}>${icon('close')}</button>
          </label>
          <div class="sort-switch" role="group" aria-label="排序方式">
            <button type="button" class="sort-btn" data-action="sort" data-sort="roster" aria-pressed="${pointsUi.sort === 'roster'}">按名单</button>
            <button type="button" class="sort-btn" data-action="sort" data-sort="points" aria-pressed="${pointsUi.sort === 'points'}">按星星</button>
          </div>
        </div>
      </header>
      <p id="studentCount" class="list-count" role="status" aria-live="polite" aria-atomic="true">${studentCountText(filteredStudents().length)}</p>
      <div id="studentGrid" class="student-grid" aria-live="polite" aria-relevant="additions removals">${studentGridInnerHtml()}</div>
    </section>`;
  }

  function renderStudentGrid() {
    const grid = $('#studentGrid');
    if (!grid) return;
    const list = filteredStudents();
    grid.innerHTML = studentGridInnerHtml();
    const countEl = $('#studentCount');
    if (countEl) countEl.textContent = studentCountText(list.length);
    const clearBtn = $('.search-clear');
    if (clearBtn) clearBtn.hidden = !pointsUi.query;
    $$('.sort-btn').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.sort === pointsUi.sort)));
  }

  function studentViewHtml(student) {
    if (!student) return notFoundHtml();
    const rank = rankMap().get(student.id) || 1;
    const all = state.students;
    const idx = all.findIndex((s) => s.id === student.id);
    const prev = all[(idx - 1 + all.length) % all.length];
    const next = all[(idx + 1) % all.length];
    const countText = student.history.length > HISTORY_LIMIT ? '最近 ' + HISTORY_LIMIT + ' 条' : student.history.length + ' 条';
    const owned = ownedSkins(student.id);
    const equipped = studentSkin(student.id);
    const minPrice = SKIN_SET_LIST.length ? Math.min.apply(null, SKIN_SET_LIST.map((s) => s.price)) : 0;
    const skinsHtml = owned.length
      ? `<div class="player-skins">
          <span class="player-skins-label">已拥有 ${owned.length} 套装扮</span>
          <div class="player-skins-list">${owned.map((set, i) => {
            const on = !!equipped && equipped.setId === set.id;
            return `<span class="player-skin${on ? ' is-equipped' : ''}" title="${esc(set.name)}${on ? '（当前穿着）' : ''}">${capsuleMarkup('cola', 'profile-' + student.id + '-' + i, set.id)}</span>`;
          }).join('')}</div>
          <span class="player-skins-current">当前：${equipped ? esc(SKIN_SETS[equipped.setId].name) : '基础装扮'} <a class="player-skins-link" href="#/shop">去皮肤库切换</a></span>
        </div>`
      : `<div class="player-skins player-skins--empty">
          <span class="player-skins-label">${student.points >= minPrice ? '星星够换装扮了' : '攒够 ' + minPrice + ' 颗星可以换装扮'}</span>
          ${student.points >= minPrice ? '<a class="player-skins-link" href="#/shop">去皮肤库</a>' : ''}
        </div>`;
    return `<section class="profile-page" aria-labelledby="profileName">
      <div class="profile-bar">
        <a class="back-link" href="#/points">${icon('arrow-left')} <span>星光榜</span></a>
        <div class="profile-nav">
          <a class="round-link" href="#/student/${encodeURIComponent(prev.id)}" aria-label="上一位同学">${icon('arrow-left')}</a>
          <span class="profile-no">${idx + 1} / ${all.length}</span>
          <a class="round-link" href="#/student/${encodeURIComponent(next.id)}" aria-label="下一位同学">${icon('arrow-right')}</a>
        </div>
      </div>
      <div class="profile-grid">
        <aside class="player-card theme-${student.theme}">
          <span class="player-card-strip" aria-hidden="true"></span>
          <div class="player-card-top">
            <span class="player-kicker">积分卡</span>
            <span class="player-rank">第 ${rank} 名</span>
          </div>
          <div class="player-avatar-wrap">
            <span class="player-avatar">${studentArt(student)}</span>
            <span class="player-avatar-star">${icon('star')}</span>
          </div>
          <h1 class="player-name" id="profileName">${esc(student.name)}</h1>
          <p class="player-class">${esc(state.className)} <span class="dot">·</span> 名单第 ${student.no} 位</p>
          <div class="player-stars">
            <span class="player-star-icon">${icon('star')}</span>
            <strong>${student.points}</strong>
            <span class="player-star-label">颗星</span>
          </div>
          <div class="player-stats">
            <div><small>被点名</small><strong>${rollCallCount(student)}</strong></div>
            <div><small>答对</small><strong>${correctCount(student)}</strong></div>
            <div><small>记录</small><strong>${student.history.length}</strong></div>
          </div>
          ${skinsHtml}
        </aside>

        <section class="history-panel" aria-labelledby="historyTitle">
          <div class="panel-head">
            <h2 id="historyTitle">点名记录</h2>
            <span class="panel-count">${countText}</span>
          </div>
          ${historyListHtml(student)}
        </section>
      </div>
    </section>`;
  }

  // ---------- 皮肤：装扮查询与兑换 ----------
  const SKIN_SET_LIST = Object.keys(SKIN_SETS).map((id) => SKIN_SETS[id]);
  const SKIN_CATEGORIES = (Array.isArray(DATA.skinCategories) && DATA.skinCategories.length
    ? DATA.skinCategories.map((cat) => ({
        id: String(cat.id),
        name: String(cat.name || ''),
        lastDay: cat.lastDay,
        price: Number(cat.price) || 0,
        skins: (Array.isArray(cat.skins) ? cat.skins : []).filter((id) => SKIN_SETS[id])
      })).filter((cat) => cat.skins.length)
    : [{ id: 'all', name: '全部套装', price: 0, skins: Object.keys(SKIN_SETS) }]
  ).map((cat) => ({
    id: cat.id,
    name: cat.name,
    lastDay: cat.lastDay,
    endsAt: cat.lastDay ? Date.parse(cat.lastDay + 'T00:00:00+08:00') + 86400000 : Infinity,
    price: cat.price || Math.min.apply(null, cat.skins.map((id) => SKIN_SETS[id].price)),
    skins: cat.skins
  }));

  function customId(id) { return typeof id === 'string' && /^custom-[a-f0-9-]{36}$/.test(id); }
  function studentArt(student) {
    const id = studentSkin(student.id)?.setId;
    return SKIN_SETS[id]?.artUrl ? capsuleMarkup('cola', 'avatar-' + student.id, id) : esc(initialOf(student.name));
  }
  const builtInCount = SKIN_SET_LIST.length;
  const categoryCount = SKIN_CATEGORIES.length;
  function updateWorkshop(rows, selected) {
    SKIN_SET_LIST.splice(builtInCount);
    SKIN_CATEGORIES.splice(categoryCount);
    const live = [];
    for (const row of rows) {
      if (row.status === 'draft') continue;
      const { id, name, price, lastDay, color, status } = row;
      const endsAt = status === 'off' ? 0 : lastDay ? Date.parse(lastDay + 'T00:00:00+08:00') + 86400000 : Infinity;
      const set = { id, name, price, color, status, endsAt, lastDay, artUrl: row.url,
        parts: ['班级定制', row.mode === 'cover' ? '全覆盖' : '正面贴纸', row.band ? '彩色腰带' : '无腰带'] };
      SKIN_SETS[id] = set;
      SKIN_SET_LIST.push(set);
      if (status === 'live') live.push(set);
    }
    if (live.length) SKIN_CATEGORIES.push({ id:'custom', name:'自定义皮肤', price:Math.min(...live.map(s=>s.price)), endsAt:Infinity, skins:live.map(s=>s.id) });
    if (selected) { shopUi.skinId = selected; shopUi.panel = 'catalog'; }
    if (!skinCategoryOf(shopUi.skinId)) shopUi.skinId = live[0]?.id || null;
    if (state && activeRoute.name === 'shop') renderApp({keepScroll:true});
  }
  function saleEnd(set) { return set.endsAt ?? skinCategoryOf(set.id)?.endsAt ?? 0; }

  function skinCategoryOf(skinId) {
    return SKIN_CATEGORIES.find((cat) => cat.skins.includes(skinId)) || null;
  }

  // 长时间停留在商店时，跨过截止时间自动更新，不影响拥有装扮。
  let shopTimer;
  function scheduleShopUpdate(now) {
    clearTimeout(shopTimer);
    const next = Math.min(...SKIN_SET_LIST.map(saleEnd).filter(t => t > now));
    if (!Number.isFinite(next)) return;
    shopTimer = setTimeout(() => {
      if (activeRoute.name !== 'shop') return;
      if (Date.now() >= next) renderApp({ keepScroll: true });
      else scheduleShopUpdate(Date.now());
    }, Math.min(next - now, 2147483647));
  }

  /** 初次打开优先选可兑换的分类，过期款仍可预览。 */
  function ensureShopSelection() {
    if (!SKIN_SET_LIST.length) return null;
    if (!SKIN_SETS[shopUi.skinId]) shopUi.skinId = SKIN_CATEGORIES.find(c => Date.now() < c.endsAt)?.skins[0] || SKIN_SET_LIST[0].id;
    let category = skinCategoryOf(shopUi.skinId);
    if (!category && shopUi.categoryId) category = SKIN_CATEGORIES.find((cat) => cat.id === shopUi.categoryId) || null;
    if (!category) category = SKIN_CATEGORIES[0] || null;
    if (!category) return null;
    shopUi.categoryId = category.id;
    if (!category.skins.includes(shopUi.skinId)) {
      const remembered = shopUi.picks && category.skins.includes(shopUi.picks[category.id]) ? shopUi.picks[category.id] : '';
      shopUi.skinId = remembered || category.skins[0];
    }
    return { category, set: SKIN_SETS[shopUi.skinId] };
  }

  function shopPickCategory(categoryId) {
    const category = SKIN_CATEGORIES.find((cat) => cat.id === categoryId);
    if (!category) return;
    shopUi.categoryId = category.id;
    if (!category.skins.includes(shopUi.skinId)) {
      const remembered = shopUi.picks && category.skins.includes(shopUi.picks[category.id]) ? shopUi.picks[category.id] : '';
      shopUi.skinId = remembered || category.skins[0];
    }
    renderApp({ keepScroll: true });
    focusElement($(`[data-action="shop-pick-category"][data-category="${category.id}"]`));
  }

  function shopPickSkin(skinId) {
    if (!SKIN_SETS[skinId]) return;
    const category = skinCategoryOf(skinId);
    shopUi.skinId = skinId;
    if (category) {
      shopUi.categoryId = category.id;
      shopUi.picks = shopUi.picks || {};
      shopUi.picks[category.id] = skinId;
    }
    renderApp({ keepScroll: true });
    focusElement($(`[data-action="shop-pick-skin"][data-skin="${skinId}"]`));
  }

  /** 拥有皮肤 id 列表（按购买顺序，过滤掉已经不存在的套装）。 */
  function ownedSkinIds(studentId) {
    const id = String(studentId == null ? '' : studentId);
    const record = state.skins && state.skins[id];
    if (!record || !Array.isArray(record.owned)) return [];
    return record.owned.filter((setId) => SKIN_SETS[setId]);
  }

  function ownedSkins(studentId) {
    return ownedSkinIds(studentId).map((setId) => SKIN_SETS[setId]);
  }

  function ownsSkin(studentId, setId) {
    return !!setId && ownedSkinIds(studentId).includes(setId);
  }

  /** 当前穿在身上的装扮；只拥有、没穿时返回 null，抽选池按基础蛋处理。 */
  function studentSkin(studentId) {
    const id = String(studentId || '');
    const record = state.skins && state.skins[id];
    const setId = record && record.active;
    return setId && SKIN_SETS[setId] ? { setId, owned: ownedSkinIds(id) } : null;
  }

  /** 取（或建立）某位同学的装扮档案 { active, owned }。 */
  function skinRecordFor(studentId) {
    const id = String(studentId || '');
    if (!state.skins || typeof state.skins !== 'object') state.skins = {};
    let record = state.skins[id];
    if (!record || !Array.isArray(record.owned)) {
      record = { active: '', owned: [] };
      state.skins[id] = record;
    }
    return record;
  }

  function capsuleLabel(key) {
    for (let i = 0; i < BATCHES.length; i++) {
      const idx = BATCHES[i].keys.indexOf(key);
      if (idx >= 0) return BATCHES[i].name + '第 ' + (idx + 1) + ' 颗';
    }
    return '扭蛋';
  }

  function shopStudent() {
    if (shopUi.panel === 'gift') return getStudent(shopUi.recipientId);
    return getStudent(shopUi.studentId) || sortedByPoints()[0] || null;
  }

  function correctCount(student) {
    return student.history.filter((e) => e.type === 'correct').length;
  }

  function missingLevel(studentId, set) {
    return set.requires && !ownsSkin(studentId, set.requires) ? SKIN_SETS[set.requires] : null;
  }

  // 兑换和赠送共享截止时间、等级和去重规则；代买由送礼人扣星，收礼人不自动换穿。
  function skinOffer(student, set, gift, now = Date.now()) {
    if (!student) return { reason: '请选择同学' };
    if (ownsSkin(student.id, set.id)) return { reason: '已拥有' };
    if (now >= saleEnd(set)) return { reason: '已结束' };
    const missing = missingLevel(student.id, set);
    if (missing) return { reason: '请先解锁' + missing.name };
    const payer = gift ? getStudent(shopUi.senderId) : student;
    if (!payer) return { reason: '请选择送礼人' };
    if (gift && payer.id === student.id) return { reason: '不能送给自己' };
    if (payer.points < set.price) return { reason: `${payer.name} 还差 ${set.price - payer.points} 颗星` };
    return { cost:set.price, payer };
  }

  function grantSkin(gift) {
    if (locked || activeRoute.name !== 'shop' || shopUi.panel === 'closet' || gift !== (shopUi.panel === 'gift')) return;
    const student = shopStudent();
    const set = SKIN_SETS[shopUi.skinId];
    if (!student || !set) return;
    const { reason, cost, payer } = skinOffer(student, set, gift);
    if (reason) { showToast(reason); renderApp({ keepScroll:true }); return; }
    if (gift) {
      const text = `${state.className} · 确认赠送「${set.name}」？\n送礼人：${payer.name}（${payer.no} 号）\n收礼人：${student.name}（${student.no} 号）\n从${payer.name}扣除 ${cost} 星，余额 ${payer.points} → ${payer.points-cost} 星。\n收礼人不扣星，皮肤放入衣柜。`;
      if (!window.confirm(text)) return;
      if (Date.now() >= saleEnd(set)) { renderApp({keepScroll:true}); showToast('活动已结束，未扣星'); return; }
    }
    const previous = state.skins[student.id];
    const event = makeEvent(gift ? 'sent' : 'skin', -cost, gift ? `送给 ${student.name}（${student.no} 号）` : '');
    event.skinId = set.id;
    payer.history.push(event);
    payer.points -= cost;
    if (gift) {
      const received = makeEvent('gift', 0, `来自 ${payer.name}（${payer.no} 号）`);
      received.skinId = set.id;
      student.history.push(received);
    }
    state.skins[student.id] = { owned: [...(previous?.owned || []), set.id], active: gift ? previous?.active || '' : set.id };
    if (!saveState({ atomic:true })) {
      payer.history.pop(); payer.points += cost;
      if (gift) student.history.pop();
      if (previous) state.skins[student.id] = previous; else delete state.skins[student.id];
      showToast('发放失败，未扣星，请检查浏览器存储空间', { tone:'warn', replace:true });
      return;
    }
    forgetLastJudgedRoll();
    renderApp({ keepScroll:true });
    confetti.fire({ count:70 });
    showToast(gift ? `${payer.name} 花 ${cost} 星送给${student.name}「${set.name}」` : `${student.name} 用 ${cost} 颗星换上了${set.name}`, { tone:'success', icon:'gift' });
  }

  function switchStudentSkin(studentId, setId) {
    const student = getStudent(studentId);
    if (!student) return;
    const nextId = setId && SKIN_SETS[setId] ? setId : '';
    if (nextId && !ownsSkin(student.id, nextId)) {
      showToast('还没拥有' + SKIN_SETS[nextId].name + '，请先兑换或领取赠送', { tone: 'warn', icon: 'lock' });
      renderApp({ keepScroll: true });
      return;
    }
    const current = studentSkin(student.id);
    if ((current ? current.setId : '') === nextId) return;
    if (nextId) {
      const record = skinRecordFor(student.id);
      if (!record.owned.includes(nextId)) return;
      record.active = nextId;
    } else {
      const record = state.skins && state.skins[student.id];
      if (record) record.active = '';
    }
    const saved = saveState();
    if (saved) {
      showToast(student.name + (nextId ? ' 换上了' + SKIN_SETS[nextId].name : ' 换回了基础装扮'), {
        tone: 'success',
        icon: 'gift',
        key: 'skin-switch',
        duration: 2000
      });
    }
    renderApp({ keepScroll: true });
    focusElement($(`[data-skin-pick][data-student="${student.id}"]`));
  }

  function notFoundHtml() {
    return `<section class="not-found">
      <span class="not-found-art">${icon('search')}</span>
      <h1>没找到这位同学</h1>
      <a class="btn btn--primary" href="#/points">${icon('arrow-left')} 回到星光榜</a>
    </section>`;
  }

  function wardrobeHtml() {
    const dressedCount = state.students.filter((s) => studentSkin(s.id)).length;
    const ownedTotal = state.students.reduce((sum, s) => sum + ownedSkinIds(s.id).length, 0);
    const assignRowsHtml = state.students.map((s) => {
      const ownedIds = ownedSkinIds(s.id);
      const equipped = studentSkin(s.id);
      const nothingOwned = ownedIds.length === 0;
      const options = `<option value="">${nothingOwned ? '暂无皮肤' : '基础装扮'}</option>` + ownedSkins(s.id).map(item =>
        `<option value="${esc(item.id)}" ${equipped?.setId === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('');
      return `<label class="skin-assign-row${equipped ? ' is-dressed' : ''}${nothingOwned ? ' is-empty' : ''}">
        <span class="shop-student-avatar theme-${s.theme}">${esc(initialOf(s.name))}</span>
        <span class="skin-assign-name">${esc(s.name)}</span>
        <span class="skin-assign-pick">
          <select data-skin-pick data-student="${s.id}" aria-label="${esc(s.name)} 切换皮肤" ${nothingOwned ? 'disabled' : ''}>
            ${options}
          </select>
          ${icon('chevron-down', 'select-chevron')}
        </span>
      </label>`;
    }).join('');

    return `<section class="skin-assign" aria-labelledby="skinAssignTitle">
        <div class="skin-assign-head">
          <div>
            <h2 id="skinAssignTitle">同学衣柜</h2>
            <p>兑换和收到的皮肤都在这里。免费换穿，自动保存。</p>
          </div>
          <span class="skin-assign-count">拥有 ${ownedTotal} 套<span class="dot">·</span>已穿 ${dressedCount} 人</span>
        </div>
        <div class="skin-assign-grid">${assignRowsHtml}</div>
      </section>`;
  }

  function shopViewHtml() {
    const closet = shopUi.panel === 'closet';
    const gift = !locked && shopUi.panel === 'gift';
    const tab = (id, label, on) => `<button type="button" class="btn" data-action="shop-panel" data-panel="${id}" aria-pressed="${on}">${label}</button>`;
    return `<section class="shop-page" aria-label="皮肤库">
      <header class="page-head"><div class="page-head-copy"><p class="eyebrow">${esc(state.className)}</p><h1>皮肤库</h1></div>
        <nav class="skinNav" aria-label="皮肤管理">
          ${tab('catalog', '选皮肤', !closet && !gift)}${tab('closet', '同学衣柜', closet)}
          ${locked ? '' : `${tab('gift', icon('gift') + '同学赠送', gift)}<button type="button" class="btn" data-action="workshop">${icon('plus')}皮肤工坊</button>`}
        </nav>
      </header>
      ${closet ? wardrobeHtml() : catalogHtml(gift)}
    </section>`;
  }

  function catalogHtml(gift) {
    const selection = ensureShopSelection();
    if (!selection) return '<section class="shop-page"><p class="page-note">还没有可用的皮肤套装。</p></section>';
    const { category, set } = selection;
    const now = Date.now();
    scheduleShopUpdate(now);
    const ended = now >= saleEnd(set);
    const deadline = (set.lastDay || category.lastDay)?.split('-').map(Number);
    const period = deadline ? `${deadline[0]}年${deadline[1]}月${deadline[2]}日 23:59（北京时间）` : '';
    const student = shopStudent();
    const ownedIds = student ? ownedSkinIds(student.id) : [];
    const actionLabel = gift ? '赠送' : set.requires ? '升级' : '兑换';
    const order = state.students.slice().sort((a,b) => gift ? a.no-b.no : b.points-a.points || a.no-b.no);
    const offers = new Map(order.map(s => [s.id, skinOffer(s, set, gift, now)]));
    const eligible = order.filter(s => !offers.get(s.id).reason).length;
    const studentsHtml = order.map((s) => {
      const on = !!student && s.id === student.id;
      const ok = gift ? !ended && !ownsSkin(s.id,set.id) && !missingLevel(s.id,set) && s.id !== shopUi.senderId : !offers.get(s.id).reason;
      return `<button type="button" class="shop-student${on ? ' is-selected' : ''}${ok ? '' : ' is-short'}" data-action="shop-pick-student" data-student="${s.id}" aria-pressed="${on}">
        <span class="shop-student-avatar theme-${s.theme}">${esc(initialOf(s.name))}</span>
        <span class="shop-student-name">${esc(s.name)}</span>
        <span class="shop-student-stars">${gift ? (ok ? '可收礼' : ownsSkin(s.id,set.id) ? '已拥有' : s.id === shopUi.senderId ? '送礼人' : '不可赠') : icon('star') + ' ' + s.points}</span>
      </button>`;
    }).join('');

    const sender = gift && getStudent(shopUi.senderId);
    const senderPicker = gift ? `<label class="senderPicker">送礼人<select id="giftSender"><option value="">选择付星的同学</option>${order.map(s => `<option value="${s.id}" ${s.id===sender?.id?'selected':''}>${s.no} 号 · ${esc(s.name)} · ${s.points} 星${s.points<set.price?'（不足）':''}</option>`).join('')}</select></label>` : '';
    const { reason, cost } = skinOffer(student, set, gift, now);
    const summaryLine = student ? `<b>${esc(student.name)}</b> · ${esc(set.name)}` : '请选择同学';
    const balanceLine = reason ? esc(reason) : gift ? `${esc(sender.name)} 支付 ${cost} 星，剩余 ${sender.points-cost} 星` : `${student.points} 星 − ${cost} 星，剩余 ${student.points-cost} 星`;

    const skinTabsHtml = SKIN_CATEGORIES.map((cat) => {
      const first = SKIN_SETS[cat.skins[0]];
      const on = cat.id === category.id;
      return `<button type="button" class="skin-tab${on ? ' is-selected' : ''}" data-action="shop-pick-category" data-category="${esc(cat.id)}" aria-pressed="${on}">
        <span class="skin-tab-swatch" style="background:${esc(first ? first.color : '#d99a2b')}" aria-hidden="true"></span>
        <span class="skin-tab-name">${esc(cat.name)}</span>
        <span class="skin-tab-price">${cat.price} 星${first.tomoe || first.artUrl ? '起' : ''}</span>
        <span class="sale-tag" data-state="${now >= cat.endsAt ? 'ended' : cat.lastDay ? 'limited' : 'permanent'}">${first.artUrl ? '班级' : now >= cat.endsAt ? '已结束' : cat.lastDay ? '限时' : '常驻'}</span>
        ${cat.skins.length > 1 ? `<span class="skin-tab-count">${cat.skins.length} ${first.tomoe ? '级' : '款'}</span>` : ''}
      </button>`;
    }).join('');

    const variantsHtml = category.skins.length > 1
      ? `<div class="skin-variants" role="group" aria-label="${esc(category.name)}可选款式">
          <span class="skin-variants-label">${set.tomoe ? '写轮眼 · 逐级解锁（共 35 星）' : esc(category.name) + '可选 ' + category.skins.length + ' 款：'}</span>
          ${category.skins.map((skinId) => {
            const item = SKIN_SETS[skinId];
            const on = skinId === set.id;
            return `<button type="button" class="skin-variant${on ? ' is-selected' : ''}" data-action="shop-pick-skin" data-skin="${esc(skinId)}" aria-pressed="${on}">
              <span class="skin-variant-art" aria-hidden="true">${capsuleMarkup('cola', 'shop-variant-' + skinId, skinId)}</span>
              <span class="skin-variant-copy"><span class="skin-variant-name">${esc(item.name)}</span><span class="skin-variant-price">${item.tomoe && ownedIds.includes(item.id) ? '已解锁' : (item.requires ? '升级 ' : '') + item.price + ' 星'}</span></span>
            </button>`;
          }).join('')}
        </div>`
      : '';

    return `
      ${gift ? '<p class="giftNote">选好皮肤后，先选送礼人，再点收礼人。只扣送礼人的星星，收礼人可在衣柜换穿。</p>' : ''}
      <div class="skin-tabs" role="tablist" aria-label="选择装扮套装">${skinTabsHtml}</div>
      <p class="sale-period" role="status">${deadline ? `${ended ? '兑换已结束' : '限时兑换'} · 截至 ${period}，获得后可永久使用。` : '常驻皮肤 · 随时可兑换，获得后可永久使用。'}</p>
      ${variantsHtml}

      <div class="shop-grid">
        <aside class="skin-card" data-skin="${esc(set.id)}">
          <div class="skin-preview">
            <span class="skin-preview-disc" aria-hidden="true"></span>
            <div class="skin-preview-capsule">${capsuleMarkup('cola', 'shop-preview', set.id)}</div>
            <span class="skin-preview-tag">装扮后</span>
          </div>
          <div class="skin-body">
            <h2>${esc(set.name)}</h2>
            <ul class="skin-parts">${set.parts.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
            <p class="skin-price">${icon('star')}<strong>${set.price}</strong><span>${gift ? '颗星 · 送礼人支付' : '颗星 / 每位同学'}</span></p>
            <p class="skin-note">${gift ? '赠送不会改变双方当前穿搭。升级款要求收礼人已拥有上一等级。' : set.tomoe ? '先用 5 星解锁一勾玉，再花 10 星升二勾玉，最后花 20 星升三勾玉。已解锁的等级可免费换穿。' : '每位同学可以拥有多套装扮；同一款只需兑换一次，兑换后会自动换上。'}</p>
          </div>
        </aside>

        <div class="shop-steps">
          <section class="shop-step">
            <h3><span class="step-no">1</span>${gift ? '选择送礼人和收礼人' : '谁来' + actionLabel}<small>${gift ? (sender ? `可送给 ${eligible} 位同学` : '同班赠送') : `${eligible} 位同学可${actionLabel}`}</small></h3>
            ${senderPicker}
            <div class="shop-students" role="group" aria-label="选择同学">${studentsHtml}</div>
          </section>
          <section class="shop-step shop-step--pay">
            <h3><span class="step-no">2</span>确认${actionLabel}</h3>
            <div class="shop-summary">
              <span class="shop-summary-capsule">${capsuleMarkup('cola', 'shop-summary', set.id)}</span>
              <div class="shop-summary-copy">
                <p class="shop-summary-line">${summaryLine}</p>
                <p class="shop-summary-balance">${balanceLine}</p>
              </div>
              <button type="button" class="btn btn--primary" data-action="${gift ? 'gift-skin' : 'redeem-skin'}" ${reason ? 'disabled' : ''}>${icon(gift ? 'gift' : 'star')} ${reason ? '暂不可' + actionLabel : gift ? '确认赠送' : actionLabel}</button>
            </div>
          </section>
        </div>
      </div>`;
  }

  function renderApp(options = {}) {
    if (rollModal || awardModal || (settingsModal && !options.keepSettings)) closeModal({ fromNav: true, silent: true });
    cleanupMachine();
    activeRoute = parseRoute(location.hash);
    updateNav(activeRoute);
    const keepScroll = !!options.keepScroll;
    const scrollY = window.scrollY;

    if (!locked && activeRoute.name === 'student' && getStudent(activeRoute.id)) {
      state.lastStudentId = String(activeRoute.id);
      saveState();
    }

    let html = '';
    if (activeRoute.name === 'points') html = pointsViewHtml();
    else if (activeRoute.name === 'shop') html = shopViewHtml();
    else if (activeRoute.name === 'student') html = studentViewHtml(getStudent(activeRoute.id));
    else html = clawViewHtml();

    appEl.innerHTML = `<div class="wrap">${html}</div>`;
    if (locked) {
      appEl.querySelectorAll('[data-skin-pick], .claw-console button').forEach(el => { el.disabled = true; });
      const redeem = $('[data-action="redeem-skin"]', appEl);
      if (redeem) {
        redeem.disabled = true;
        redeem.textContent = '课间只读';
      }
    }
    if (!keepScroll && document.activeElement === appEl) {
    }
    document.title = routeTitle(activeRoute);
    syncHeaderStats();
    if (activeRoute.name === 'claw') initMachine();
    if (keepScroll) window.scrollTo(0, scrollY);
    else window.scrollTo(0, 0);
  }

  function syncHeaderStats() {
    if (!state) return;
    const called = calledTodaySet().size;
    const total = totalPoints();
    $$('[data-stat="today-called"]').forEach((el) => { el.textContent = String(called); });
    $$('[data-stat="total-points"]').forEach((el) => { el.textContent = String(total); });
    updateCastKicker();
  }

  // ============================================================
  // 4. 抓娃娃 / 点名 / 判定 / 撤销
  // ============================================================

  // ============================================================
  // 4. 手动抓爪 / 物理堆叠 / 开抓 / 判定 / 撤销
  // ============================================================

  const CAPSULE_FILL = 0.7455; // 扭蛋圆壳占 SVG 宽度比例
  const CLAW_GRAB_OFFSET = 1.1167; // 抓取偏移 = 9 + 该系数 × 抓爪宽度（136px 宽时约 161px）
  const PILE_GRAVITY = 2300;
  const PILE_STEPS = 4;
  const PILE_SOLVER_ITERS = 9;
  const PILE_FREEZE_MS = 3000;
  const DROP_LEAD_MS = 90; // 开场先让霓虹灯/抓爪亮个相，再落第一颗
  const DROP_STAGGER_MS = 8; // 快速铺满扭蛋池
  const DROP_JITTER_MS = 6;
  const DROP_QUIET_SPEED = 62; // 全场速度低于它并持续一小会儿，就算落稳了
  const DROP_QUIET_MS = 180;
  const DROP_MAX_MS = 4200; // 兜底：无论如何不让操作等超过这个时间
  const SHUFFLE_MAX_MS = 1250;
  let machine = null;
  let lastJudgedRoll = null;
  let lastJudgeAt = 0;
  let eventSeq = 0;

  function clampValue(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }

  function drawIds() { return state.students.map(s => s.id); }
  function legalIds() { return new Set(DrawPool.candidates(drawIds(), state.drawOrder)); }

  function cleanupMachine() {
    if (!machine) return;
    const m = machine;
    machine = null;
    m.active = false;
    m.dead = true;
    if (m.raf) cancelAnimationFrame(m.raf);
    if (m.abort) m.abort.abort();
    (m.timers || []).forEach((id) => window.clearTimeout(id));
    m.bodies = [];
    m.holding = null;
  }

  function buildPileCapsules(cast, size) {
    const previous = machine.pool?.visible || [];
    const ids = drawIds();
    const pool = DrawPool.pool(ids, castKeys(cast), size, id=>studentSkin(id)?.setId || '');
    pool.prepare(state.drawOrder);
    // A reshuffle must change membership even with just one reserve.
    if (previous.length && pool.visible.every(c=>previous.some(p=>p.studentId===c.studentId))) {
      const legal = legalIds();
      const i = pool.visible.findIndex(c=>!legal.has(c.studentId));
      const j = i<0 ? 0 : i;
      [pool.visible[j],pool.queue[0]] = [pool.queue[0],pool.visible[j]];
    }
    machine.pool = pool;
    machine.legal = legalIds();
    return pool.visible;
  }

  function updateEligibility() {
    if (!machine?.pool) return;
    const swap = machine.pool.prepare(state.drawOrder);
    if (swap) {
      const body = machine.bodies.find(b=>b.capsule===swap.out);
      if(body) {
        machine.bodies.splice(machine.bodies.indexOf(body),1);
        body.node.remove(); returnCapsule(swap.incoming);
      }
    }
    machine.legal = legalIds();
    for (const b of machine.bodies) b.node.style.opacity = machine.legal.has(b.capsule.studentId) ? '1' : '.38';
  }

  function eject(capsule) {
    const door = $('.claw-chute-door',appEl);
    if (!door || reducedMotion || !door.animate) return;
    const box = door.getBoundingClientRect();
    const ball = document.createElement('span');
    const size = Math.max(52,box.width*.95);
    ball.style.cssText = `position:fixed;pointer-events:none;z-index:9999;left:${box.left+(box.width-size)/2}px;top:${box.top+(box.height-size)/2}px;width:${size}px;height:${size}px`;
    ball.setAttribute('aria-hidden','true');
    ball.innerHTML = gachaSvg(CAPSULES[capsule.key],'out-'+(++eventSeq),capsule.skinId);
    ball.firstElementChild.style.cssText='width:100%;height:100%';
    document.body.append(ball);
    const fx = ball.animate([{transform:'scale(.2)',opacity:0},{transform:'translate(-18px,-30px) rotate(-65deg)',opacity:1,offset:.35},{transform:'translate(-52px,22px) rotate(-185deg)',opacity:1,offset:.73},{transform:'translate(-92px,12px) rotate(-260deg) scale(.6)',opacity:0}],{duration:720,easing:'ease-out'});
    fx.onfinish = fx.oncancel = () => ball.remove();
  }

  // 3D 球堆：x 横向，y 离地高度（向上为正），z 景深（0 = 靠后玻璃，D = 靠前玻璃）。
  // 渲染时按 z 做透视缩放、纵向垫高与 z-index 排序，形成真正的前后堆叠与遮挡。
  function depthScale(z, m) {
    return 0.8 + 0.32 * clampValue(z / m.D, 0, 1);
  }

  function depthFloorScreen(z, m) {
    return m.floorFront - m.floorGap * (1 - clampValue(z / m.D, 0, 1));
  }

  function screenOfBody(body, m) {
    const scale = depthScale(body.z, m);
    return { scale, x: body.x, y: depthFloorScreen(body.z, m) - body.y * scale };
  }

  function topSpawnY(m, z) {
    return (depthFloorScreen(z, m) + m.r * 2.2) / depthScale(z, m);
  }

  function spawnBody(capsule, x, y, z, vx, vy, vz) {
    const m = machine;
    if (!m) return null;
    const { key, skinId } = capsule;
    const meta = CAPSULES[key];
    if (!meta) return null;
    const node = document.createElement('span');
    node.className = 'pile-capsule';
    node.style.width = ((m.r * 2) / CAPSULE_FILL).toFixed(1) + 'px';
    node.dataset.key = key;
    node.style.opacity = m.legal.has(capsule.studentId) ? '1' : '.38';
    node.innerHTML = gachaSvg(meta, 'pile-' + (++eventSeq) + '-' + key, skinId);
    m.field.appendChild(node);
    const body = {
      capsule, node,
      x, y, z,
      vx: vx == null ? 0 : vx,
      vy: vy == null ? 0 : vy,
      vz: vz == null ? 0 : vz,
      asleep: false,
      sleepHits: 0,
      shownDim: -1,
      fxPrevVy: null,
      fxAt: 0
    };
    m.bodies.push(body);
    return body;
  }

  function wakePile() {
    const m = machine;
    if (!m) return;
    m.idleSince = performance.now();
    m.idleSim = 0;
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      if (!b.asleep && b.sleepHits === 0) continue;
      b.asleep = false;
      b.sleepHits = 0;
    }
  }

  function freezePile() {
    const m = machine;
    if (!m) return;
    let changed = false;
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      if (b.asleep) continue;
      b.asleep = true;
      b.sleepHits = 0;
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      changed = true;
    }
    if (changed) renderMachine();
  }

  function setDropBusy(m, on) {
    m.busy = on;
    const page = m.scene.closest('.claw-page');
    if (page) page.classList.toggle('is-busy', on);
    if (on) m.scene.setAttribute('aria-busy', 'true');
    else m.scene.removeAttribute('aria-busy');
    m.scene.dataset.drop = on ? 'dropping' : 'ready';
  }

  function initPile(capsules, options = {}) {
    const m = machine;
    if (!m) return;
    m.bodies = [];
    m.dropIn = null;
    m.sparkPendingUntil = 0;
    m.field.innerHTML = '';
    const r = m.r;
    const xMin = m.bounds.left + r;
    const xMax = m.bounds.right - r;
    const span = Math.max(1, xMax - xMin);
    const cols = Math.max(3, Math.min(11, Math.round(span / (r * 1.9))));
    const zLo = m.D * 0.08;
    const zHi = m.D * 0.92;
    const plan = capsules.map((capsule, i) => {
      const col = i % cols;
      const jitterX = (Math.random() - 0.5) * r * 0.86;
      const x = clampValue(xMin + ((col + 0.5) / cols) * span + jitterX, xMin, xMax);
      const z = clampValue(zLo + Math.random() * (zHi - zLo), 0, m.D);
      return { capsule, x, z };
    });
    if (options.instant || reducedMotion) {
      plan.forEach((p, i) => {
        const y = topSpawnY(m, p.z) + (i % 6) * r * 1.05 + Math.random() * r * 1.8;
        spawnBody(p.capsule, p.x, y, p.z, (Math.random() - 0.5) * 80, 0, (Math.random() - 0.5) * 46);
      });
      for (let i = 0; i < 190; i++) stepPhysics(1 / 60);
      freezePile();
      setDropBusy(m, false);
      return;
    }
    // 开场/换批：先定好每一颗的相对出场时刻；等第一帧真正画出机台后再起算，
    // 这样即使首屏渲染较慢，也总能看到扭蛋逐颗从机台上沿落下，而不是一口气全砸出来。
    const queue = plan.map((p, i) => ({
      capsule: p.capsule,
      x: p.x,
      z: p.z,
      y: (depthFloorScreen(p.z, m) + m.r * (0.55 + Math.random() * 0.5)) / depthScale(p.z, m),
      vx: (Math.random() - 0.5) * 90,
      vy: -(70 + Math.random() * 85),
      vz: (Math.random() - 0.5) * 44,
      at: (options.fast ? 20 : DROP_LEAD_MS) + i * DROP_STAGGER_MS + Math.random() * DROP_JITTER_MS
    })).sort((a, b) => a.at - b.at);
    m.dropIn = { queue, startedAt: 0, quietMs: 0, active: true, maxMs: options.fast ? SHUFFLE_MAX_MS : DROP_MAX_MS };
    setDropBusy(m, true);
  }

  function maxBodySpeed(m) {
    let maxSpeed = 0;
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      if (speed > maxSpeed) maxSpeed = speed;
    }
    return maxSpeed;
  }

  function updateDropIn(now, dt) {
    const m = machine;
    const d = m && m.dropIn;
    if (!m || !d || !d.active) return;
    if (!d.startedAt) {
      d.startedAt = now;
      for (let i = 0; i < d.queue.length; i++) d.queue[i].at += now;
    }
    while (d.queue.length && d.queue[0].at <= now) {
      const e = d.queue.shift();
      spawnBody(e.capsule, e.x, e.y, e.z, e.vx, e.vy, e.vz);
    }
    if (d.queue.length) { d.quietMs = 0; return; }
    if (maxBodySpeed(m) < DROP_QUIET_SPEED) d.quietMs += dt * 1000;
    else d.quietMs = 0;
    if (d.quietMs >= DROP_QUIET_MS) finishDropIn(m);
    else if (now - d.startedAt > d.maxMs) finishDropIn(m, { quiet: false });
  }

  function finishDropIn(m, options = {}) {
    const d = m && m.dropIn;
    if (!m || !d || !d.active) return;
    const quiet = options.quiet !== false;
    d.active = false;
    m.dropIn = null;
    // 只有真正落稳才冻结整池；超时只是先放开操作，没落完的继续按物理落，绝不停在半空。
    if (quiet) freezePile();
    else m.sparkPendingUntil = performance.now() + 2600;
    m.idleSim = 0;
    setDropBusy(m, false);
    if (reducedMotion) return;
    const page = m.scene.closest('.claw-page');
    if (page) {
      page.classList.remove('is-revealing');
      void page.offsetWidth;
      page.classList.add('is-revealing');
      machineLater(1350, () => {
        if (machine === m) page.classList.remove('is-revealing');
      });
    }
    if (quiet) spawnSparkBurst(m.W * 0.5, m.H * 0.58, 14);
  }

  function impactColorFor(meta) {
    const hex = String((meta && meta.accent) || '').replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (r * 0.299 + g * 0.587 + b * 0.114 > 120) return meta.accent;
    }
    return '#ffe45c';
  }

  function spawnImpactFx(body, delta) {
    const m = machine;
    if (!m || reducedMotion || m.dead) return;
    if (m.field.childElementCount > 110) return;
    const s = depthScale(body.z, m);
    const top = Math.min(m.H - 8, Math.max(10, depthFloorScreen(body.z, m) - body.y * s + m.r * s * 0.62));
    const power = clampValue((delta - 260) / 1100, 0, 1);
    const node = document.createElement('span');
    node.className = 'impact-fx' + (power > 0.72 ? ' is-strong' : '');
    node.style.left = body.x.toFixed(1) + 'px';
    node.style.top = top.toFixed(1) + 'px';
    node.style.setProperty('--fx-color', impactColorFor(CAPSULES[body.capsule.key] || {}));
    node.style.setProperty('--fx-w', ((48 + power * 28) * (0.82 + 0.18 * s)).toFixed(1) + 'px');
    m.field.appendChild(node);
    machineLater(760, () => node.remove());
  }

  function updateImpactFx(now) {
    const m = machine;
    if (!m || reducedMotion) return;
    const list = m.bodies;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const prev = b.fxPrevVy;
      b.fxPrevVy = b.vy;
      if (prev == null || b.asleep) continue;
      const delta = b.vy - prev;
      if (prev > -360 || delta < 320) continue;
      if (now - b.fxAt < 260 || now - (m.lastFxAt || 0) < 55) continue;
      b.fxAt = now;
      m.lastFxAt = now;
      spawnImpactFx(b, delta);
    }
  }

  function spawnSparkBurst(cx, cy, count) {
    const m = machine;
    if (!m || reducedMotion || m.dead) return;
    const wrap = document.createElement('span');
    wrap.className = 'spark-burst';
    wrap.style.left = cx.toFixed(1) + 'px';
    wrap.style.top = cy.toFixed(1) + 'px';
    const colors = ['#ffe45c', '#7df3ff', '#ff8ac4', '#fff8e6', '#b8ff6a', '#ffb347'];
    let html = '';
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const dist = 44 + Math.random() * 92;
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist * 0.72 - 14;
      const size = 7 + Math.random() * 9;
      html += '<i style="--dx:' + dx.toFixed(1) + 'px;--dy:' + dy.toFixed(1) + 'px;--sz:' +
        size.toFixed(1) + 'px;--c:' + colors[i % colors.length] + ';--d:' +
        (Math.random() * 0.09).toFixed(2) + 's;--rot:' + Math.round(90 + Math.random() * 140) + 'deg"></i>';
    }
    wrap.innerHTML = html;
    m.field.appendChild(wrap);
    machineLater(1100, () => wrap.remove());
  }

  function priorityHint() {
    const n = state.students.length;
    return `本轮 ${state.drawOrder.length%n} / ${n} · 亮球可抓，自动就近对准`;
  }

  function updateCastKicker() {
    const kicker = $('#castKicker', appEl);
    if (!kicker) return;
    kicker.textContent = priorityHint();
  }

  function resetClawState(full) {
    const m = machine;
    if (!m) return;
    m.rail.classList.remove('is-diving', 'is-closed', 'is-lifting', 'is-holding');
    m.rail.style.setProperty('--claw-y', '0px');
    const hold = $('[data-claw-holding]', m.rail);
    if (hold) hold.innerHTML = '';
    m.holding = null;
    if (full) {
      m.dragging = false;
      m.dragId = null;
      $$('.pile-capsule.is-target', m.field).forEach((node) => {
        node.classList.remove('is-target');
        node.style.removeProperty('z-index');
      });
    }
  }

  function renderHolding(capsule) {
    const m = machine;
    if (!m) return;
    const hold = $('[data-claw-holding]', m.rail);
    if (!hold) return;
    const { key, skinId } = capsule;
    hold.innerHTML = gachaSvg(CAPSULES[key], 'hold-' + key, skinId);
  }

  function machineLater(ms, fn) {
    const m = machine;
    if (!m) return;
    const id = window.setTimeout(() => {
      if (machine !== m || !m.active || m.dead) return;
      fn();
    }, ms);
    m.timers.push(id);
  }

  function initMachine(options = {}) {
    cleanupMachine();
    if (activeRoute.name !== 'claw') return;
    const scene = $('#clawScene', appEl);
    const field = $('#capsuleField', appEl);
    const rail = $('#clawRail', appEl);
    if (!scene || !field || !rail) return;
    const W = Math.max(280, Math.round(scene.clientWidth || 1280));
    const H = Math.max(200, Math.round(scene.clientHeight || W * 0.58));
    const r = Math.round(clampValue(W * 0.038, 26, 54));
    const chute = Math.round(clampValue(W * 0.077, 74, 108));
    const clawW = Math.round(clampValue(W * 0.0919, 60, 136));
    const grabOffset = Math.round(9 + CLAW_GRAB_OFFSET * clawW);
    const pileSize = clampValue(Math.round(PILE_SIZE * Math.pow(W / 1400, 1.3)), 10, PILE_SIZE);
    const floorFront = H - 14;
    const floorGap = Math.round(r * 1.02);
    const D = Math.round(clampValue(r * 1.9, 86, 112));
    const m = {
      scene, field, rail, W, H, r, D, floorFront, floorGap,
      clawW, grabOffset, pileSize,
      bounds: { left: 16, right: W - chute - 4, floor: floorFront },
      bodies: [],
      clawX: W / 2,
      minX: 0,
      maxX: 0,
      holding: null,
      busy: false,
      paused: false,
      dragging: false,
      dragId: null,
      dragX: 0,
      timers: [],
      active: true,
      dead: false,
      idleSince: performance.now(),
      idleSim: 0,
      dropIn: null,
      sparkPendingUntil: 0,
      lastFxAt: 0,
      lastTs: 0,
      raf: 0,
      abort: new AbortController()
    };
    m.minX = m.bounds.left + r + 10;
    m.maxX = m.bounds.right - r - 10;
    m.clawX = clampValue(m.clawX, m.minX, m.maxX);
    m.dragX = m.clawX;
    machine = m;
    scene.style.setProperty('--claw-w', clawW + 'px');
    initPile(buildPileCapsules(currentCast(), pileSize), locked ? { instant: true } : options);
    updateCastKicker();
    if (!locked) bindMachine(m);
    renderMachine();
    if (locked) return;
    m.lastTs = performance.now();
    m.raf = requestAnimationFrame(machineTick);
  }

  function resetCapsulePool(options = { instant: true }) {
    if (!machine || machine.dead) return;
    initPile(buildPileCapsules(currentCast(), machine.pileSize), options);
    renderMachine();
  }

  function bindMachine(m) {
    const scene = m.scene;
    const signal = m.abort.signal;
    const pointToClaw = (event) => {
      const rect = scene.getBoundingClientRect();
      if (!rect.width) return;
      m.dragX = clampValue(((event.clientX - rect.left) / rect.width) * m.W, m.minX, m.maxX);
    };
    scene.addEventListener('pointerdown', (event) => {
      if (machine !== m || m.busy || m.paused || rollModal || settingsModal || awardModal) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointToClaw(event);
      m.dragging = true;
      m.dragId = event.pointerId;
      m.clawX = m.dragX;
      try { scene.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
      // Preserve the focused control while dragging with pointer/touch.
      event.preventDefault();
    }, { signal });
    scene.addEventListener('pointermove', (event) => {
      if (machine !== m || !m.dragging || event.pointerId !== m.dragId) return;
      pointToClaw(event);
    }, { signal });
    const endDrag = (event) => {
      if (!m.dragging) return;
      if (event && m.dragId != null && event.pointerId !== m.dragId) return;
      if (event && Number.isFinite(event.clientX)) pointToClaw(event);
      m.dragging = false;
      m.dragId = null;
      m.clawX = clampValue(m.dragX, m.minX, m.maxX);
    };
    scene.addEventListener('pointerup', endDrag, { signal });
    scene.addEventListener('pointercancel', endDrag, { signal });
    scene.addEventListener('lostpointercapture', () => { m.dragging = false; m.dragId = null; }, { signal });
  }

  function findDropTarget() {
    const m = machine;
    let best = null;
    let bestScore = Infinity;
    // Snap to the nearest eligible capsule, even when the last one is in the back.
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      if (!m.legal.has(b.capsule.studentId)) continue;
      const dx = Math.abs(b.x - m.clawX);

      // 优先爪心正下方、靠上、靠前的扭蛋；越贴近堆顶越容易先夹到。
      const score = dx * 1.35 + (m.D - b.z) * 0.16 - Math.max(0, b.y - m.r) * 0.08;
      if (score < bestScore) {
        best = b;
        bestScore = score;
      }
    }
    return best;
  }

  function dropClaw() {
    if (locked || pinDialog.open) return;
    const m = machine;
    if (!m || !m.active || m.busy || m.paused) return;
    if (rollModal || settingsModal || awardModal || activeRoute.name !== 'claw') return;
    if (Date.now() - lastJudgeAt < 380) return;
    m.busy = true;
    m.dragging = false;
    const page = appEl.querySelector('.claw-page');
    if (page) page.classList.add('is-busy');
    m.scene.setAttribute('aria-busy', 'true');
    const target = findDropTarget();
    if (target) m.clawX = target.x;
    const targetScr = target ? screenOfBody(target, m) : null;
    const dropMax = Math.max(12, m.H + 21 - m.grabOffset);
    const dropY = targetScr
      ? clampValue(targetScr.y - m.grabOffset, 12, dropMax)
      : clampValue(m.H - 110 - m.grabOffset, 12, dropMax);
    resetClawState(true);
    if (target) {
      target.node.classList.add('is-target');
      target.node.style.zIndex = '900';
    }
    m.clawX = clampValue(m.clawX, m.minX, m.maxX);
    m.rail.classList.add('is-diving');
    m.rail.style.setProperty('--claw-y', Math.round(dropY) + 'px');

    if (reducedMotion) {
      if (target) {
        const idx = m.bodies.indexOf(target);
        if (idx >= 0) m.bodies.splice(idx, 1);
        target.node.remove();
        wakePile();
        m.busy = false;
        if (page) page.classList.remove('is-busy');
        m.scene.removeAttribute('aria-busy');
        resetClawState(true);
        openRollCall(target.capsule);
      } else {
        m.busy = false;
        if (page) page.classList.remove('is-busy');
        m.scene.removeAttribute('aria-busy');
        resetClawState(true);
        showToast('抓空了，再挪一下爪', { tone: 'dark', icon: 'claw', duration: 2200 });
      }
      return;
    }

    machineLater(450, () => {
      m.rail.classList.add('is-closed');
      const t = target;
      if (!t) return;
      const idx = m.bodies.indexOf(t);
      if (idx >= 0) m.bodies.splice(idx, 1);
      t.node.remove();
      wakePile();
      const radius = m.r * 3.6;
      m.bodies.forEach((b) => {
        const dx = b.x - t.x;
        const dy = b.y - t.y;
        const dz = b.z - t.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        if (dist >= radius) return;
        const force = (1 - dist / radius) * 215;
        b.vx += (dx / dist) * force * 0.72;
        b.vz += (dz / dist) * force * 0.5;
        b.vy += (1 - dist / radius) * 34 + (dy > 0 ? dy / dist : 0) * force * 0.22;
      });
      m.holding = t.capsule;
      renderHolding(m.holding);
      m.rail.classList.add('is-holding');
    });

    machineLater(760, () => {
      m.rail.classList.remove('is-diving');
      m.rail.classList.add('is-lifting');
      m.rail.style.setProperty('--claw-y', '0px');
    });

    machineLater(1100, () => {
      const capsule = m.holding;
      m.busy = false;
      resetClawState(true);
      if (page) page.classList.remove('is-busy');
      m.scene.removeAttribute('aria-busy');
      if (!capsule) {
        showToast('抓空了，再挪一下爪', { tone: 'dark', icon: 'claw', duration: 2200 });
        focusElement($('#dropClawBtn', appEl));
        return;
      }
      openRollCall(capsule);
    });
  }

  function returnCapsule(capsule) {
    const m = machine;
    if (!m || !m.active || m.dead) return;
    const minX = m.bounds.left + m.r + 2;
    const maxX = m.bounds.right - m.r - 2;
    const x = minX + Math.random() * Math.max(1, maxX - minX);
    const z = clampValue(m.D * (0.1 + Math.random() * 0.8), 0, m.D);
    spawnBody(capsule, x, topSpawnY(m, z) + m.r * 0.4, z, (Math.random() - 0.5) * 70, 0, (Math.random() - 0.5) * 36);
    wakePile();
  }

  function stepPhysics(dt) {
    const m = machine;
    if (!m) return;
    const bodies = m.bodies;
    const count = bodies.length;
    if (!count) return;
    const steps = Math.max(PILE_STEPS, Math.ceil(dt / 0.008));
    const h = dt / steps;
    const r = m.r;
    const minDist = r * 2;
    const xMin = m.bounds.left + r;
    const xMax = m.bounds.right - r;
    const zMax = m.D;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < count; i++) {
        const b = bodies[i];
        if (b.asleep) continue;
        b.vy -= PILE_GRAVITY * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
        b.vx *= 0.9995;
        b.vz *= 0.9985;
        b.vy = clampValue(b.vy, -2600, 2500);
        b.vx = clampValue(b.vx, -1700, 1700);
        b.vz = clampValue(b.vz, -900, 900);
      }

      for (let iter = 0; iter < PILE_SOLVER_ITERS; iter++) {
        for (let i = 0; i < count; i++) {
          const a = bodies[i];
          for (let j = i + 1; j < count; j++) {
            const b = bodies[j];
            if (a.asleep && b.asleep) continue;
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let dz = b.z - a.z;
            let d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= minDist * minDist) continue;
            if (a.asleep) { a.asleep = false; a.sleepHits = 0; }
            if (b.asleep) { b.asleep = false; b.sleepHits = 0; }
            if (d2 < 0.0001) {
              dx = (i % 2 ? 1 : -1) * 0.12;
              dy = 0.08;
              dz = ((i + j) % 2 ? 1 : -1) * 0.08;
              d2 = dx * dx + dy * dy + dz * dz;
            }
            const dist = Math.sqrt(d2);
            const nx = dx / dist;
            const ny = dy / dist;
            const nz = dz / dist;
            const overlap = minDist - dist;
            const push = overlap * 0.5;
            a.x -= nx * push;
            a.y -= ny * push;
            a.z -= nz * push;
            b.x += nx * push;
            b.y += ny * push;
            b.z += nz * push;
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const rvz = b.vz - a.vz;
            const vn = rvx * nx + rvy * ny + rvz * nz;
            if (vn < 0) {
              const jimp = -(1 + 0.07) * vn * 0.5;
              a.vx -= jimp * nx;
              a.vy -= jimp * ny;
              a.vz -= jimp * nz;
              b.vx += jimp * nx;
              b.vy += jimp * ny;
              b.vz += jimp * nz;
              // 切向摩擦：只做推挤减速，不带自转。
              const tx = rvx - vn * nx;
              const ty = rvy - vn * ny;
              const tz = rvz - vn * nz;
              const vt = Math.hypot(tx, ty, tz);
              if (vt > 0.01) {
                const f = Math.min(vt * 0.34, Math.abs(jimp) * 0.5);
                const ux = tx / vt;
                const uy = ty / vt;
                const uz = tz / vt;
                a.vx += f * ux;
                a.vy += f * uy;
                a.vz += f * uz;
                b.vx -= f * ux;
                b.vy -= f * uy;
                b.vz -= f * uz;
              }
            }
          }
        }

      }

      for (let i = 0; i < count; i++) {
        const b = bodies[i];
        if (b.asleep) continue;
        if (b.x < xMin) {
          b.x = xMin;
          if (b.vx < 0) b.vx = -b.vx * 0.3;
        } else if (b.x > xMax) {
          b.x = xMax;
          if (b.vx > 0) b.vx = -b.vx * 0.3;
        }
        if (b.z < 0) {
          b.z = 0;
          if (b.vz < 0) b.vz = -b.vz * 0.24;
        } else if (b.z > zMax) {
          b.z = zMax;
          if (b.vz > 0) b.vz = -b.vz * 0.24;
        }
        if (b.y < r) {
          b.y = r;
          const impact = Math.max(0, -b.vy);
          if (impact > 90) {
            b.vy = impact * 0.24;
            b.vx *= 0.9;
            b.vz *= 0.84;
          } else {
            b.vy = 0;
          }
          // 地板摩擦：落下的扭蛋慢慢停稳，不自转也不翻滚。
          b.vx *= 0.992;
          b.vz *= 0.985;
          if (Math.abs(b.vx) < 3.5) b.vx = 0;
          if (Math.abs(b.vz) < 3.5) b.vz = 0;
        }
        if (Math.abs(b.vx) < 18) b.vx *= 0.94;
        if (Math.abs(b.vy) < 28) b.vy *= 0.94;
        if (Math.abs(b.vz) < 14) b.vz *= 0.93;
        b.vx = clampValue(b.vx, -1700, 1700);
        b.vy = clampValue(b.vy, -2600, 2500);
        b.vz = clampValue(b.vz, -900, 900);
      }


      for (let i = 0; i < count; i++) {
        const b = bodies[i];
        if (b.asleep) continue;
        if (Math.hypot(b.vx, b.vy, b.vz) < 14) {
          b.sleepHits += 1;
          if (b.sleepHits >= 34) {
            b.asleep = true;
            b.vx = 0;
            b.vy = 0;
            b.vz = 0;
          }
        } else {
          b.sleepHits = 0;
        }
      }
    }
  }

  function renderMachine() {
    const m = machine;
    if (!m) return;
    const half = (m.r * 2) / CAPSULE_FILL / 2;
    for (let i = 0; i < m.bodies.length; i++) {
      const b = m.bodies[i];
      const s = depthScale(b.z, m);
      const sy = depthFloorScreen(b.z, m) - b.y * s;
      b.node.style.transform =
        'translate3d(' + (b.x - half).toFixed(1) + 'px,' + (sy - half).toFixed(1) + 'px,0) ' +
        'scale(' + s.toFixed(3) + ')';
      b.node.style.zIndex = String(100 + Math.round(clampValue(b.z / m.D, 0, 1) * 780));
      const dim = Number((0.76 + 0.24 * clampValue(b.z / m.D, 0, 1)).toFixed(2));
      if (b.shownDim !== dim) {
        b.shownDim = dim;
        b.node.style.setProperty('--dim', String(dim));
      }
      const lift = clampValue((b.y - m.r) / (m.r * 3.2), 0, 1);
      const shA = (0.52 - lift * 0.32).toFixed(2);
      const shY = (7 + lift * 7).toFixed(1);
      const shB = (5 + lift * 8).toFixed(1);
      const shTag = shA + '|' + shY + '|' + shB;
      if (b.shownShadow !== shTag) {
        b.shownShadow = shTag;
        b.node.style.setProperty('--sh-a', shA);
        b.node.style.setProperty('--sh-y', shY + 'px');
        b.node.style.setProperty('--sh-b', shB + 'px');
      }
    }
    m.rail.style.setProperty('--claw-x', (m.clawX - m.W / 2).toFixed(1) + 'px');
  }

  function machineTick(ts) {
    const m = machine;
    if (!m || m.dead) return;
    const elapsed = (ts - m.lastTs) / 1000;
    m.lastTs = ts;
    const dt = clampValue(Number.isFinite(elapsed) ? elapsed : 0.016, 0, 0.1);
    if (!m.paused) updateDropIn(performance.now(), dt);
    if (!m.paused && !m.busy && !rollModal && !settingsModal && !awardModal) {
      if (m.dragging) {
        m.clawX += (m.dragX - m.clawX) * Math.min(1, dt * 22);
        m.clawX = clampValue(m.clawX, m.minX, m.maxX);
      }
    }
    if (!m.paused) stepPhysics(dt);
    if (!m.paused) updateImpactFx(performance.now());
    if (!m.paused && m.sparkPendingUntil) {
      const now = performance.now();
      if (maxBodySpeed(m) < DROP_QUIET_SPEED * 1.15 || now >= m.sparkPendingUntil) {
        m.sparkPendingUntil = 0;
        spawnSparkBurst(m.W * 0.5, m.H * 0.58, 14);
      }
    }
    if (!m.paused && !m.busy) {
      m.idleSim += dt * 1000;
      if (m.idleSim > PILE_FREEZE_MS && maxBodySpeed(m) < DROP_QUIET_SPEED) freezePile();
    }
    renderMachine();
    m.raf = requestAnimationFrame(machineTick);
  }

  function openRollCall(capsule) {
    if (rollModal) return;
    if (Date.now() - lastJudgeAt < 380) return;
    const student = getStudent(capsule.studentId);
    if (!student) {
      returnCapsule(capsule);
      return;
    }
    forgetLastJudgedRoll();
    const rollEvent = makeEvent('roll', 0, '');
    rollEvent.capsuleKey = capsule.key;
    const beforeDraw = state.drawOrder;
    state.drawOrder = DrawPool.advance(beforeDraw,student.id,state.students.length);
    const next = machine.pool.replace(capsule,state.drawOrder);
    returnCapsule(next);
    updateEligibility();
    student.history.push(rollEvent);
    saveState();
    syncHeaderStats();
    rollModal = {
      studentId: student.id,
      beforeDraw, eventIds: [rollEvent.id],
      trigger: $('#dropClawBtn', appEl),
      capsule,
      phase: 'pending'
    };
    renderRollModal();
    confetti.fire({ count: 46 });
  }

  function renderRollModal() {
    if (!rollModal || !modalRoot) return;
    modalRoot.innerHTML = rollModalHtml(rollModal);
    document.body.classList.add('modal-open');
    focusElement(modalRoot.querySelector('[data-action="judge-correct"]'));
  }

  function rollModalHtml() {
    const roll = rollModal;
    const student = getStudent(roll.studentId);
    const isPending = roll.phase === 'pending';
    const phase = isPending ? 'pending' : roll.phase === 'correct' ? 'correct' : 'wrong';
    const kicker = isPending ? '抓中扭蛋' : phase === 'correct' ? '回答正确' : '回答错误';
    const nameLen = Array.from(student.name).length;
    const longCls = nameLen > 8 ? ' roll-title--xlong' : nameLen > 4 ? ' roll-title--long' : '';
    const { key, skinId } = roll.capsule;
    const skinSet = SKIN_SETS[skinId];
    const sub = isPending
      ? '老师来判定'
      : phase === 'correct' ? '星星 +1' : '不扣分，下次再来';
    const capsuleHtml = `<div class="roll-capsule roll-capsule--${phase}${skinSet ? ' is-skinned' : ''}">${capsuleMarkup(key, 'roll-' + key, skinId)}${skinSet ? `<span class="roll-skin-badge" data-skin="${esc(skinSet.id)}">${esc(skinSet.name)}</span>` : ''}</div>`;
    const avatarHtml = isPending ? '' : `<span class="roll-avatar theme-${student.theme}">${esc(initialOf(student.name))}</span>`;
    const actionsHtml = isPending
      ? `<button type="button" class="btn btn--primary btn--wide" data-action="judge-correct">${icon('check')} 回答正确</button>
         <button type="button" class="btn btn--ghost btn--wide" data-action="judge-wrong">${icon('close')} 回答错误</button>`
      : `<button type="button" class="btn btn--primary btn--wide" data-action="close-modal">${icon('check')} 好的</button>`;
    return `<div class="modal-overlay roll-overlay is-${phase}">
      <div class="modal roll-modal is-${phase}" role="dialog" aria-modal="true" aria-labelledby="rollTitle" aria-describedby="rollSub" tabindex="-1">
        <div class="roll-capsule-slot">${capsuleHtml}${avatarHtml}</div>
        <p class="roll-kicker">${kicker}</p>
      <h2 class="roll-title${longCls}" id="rollTitle">${esc(student.name)}</h2>
        <p class="roll-sub" id="rollSub">${sub}</p>
        <div class="roll-actions">${actionsHtml}</div>
        <button type="button" class="roll-undo" data-action="undo-roll">${icon('undo')} 抓错了，撤销这次点名</button>
      </div>
    </div>`;
  }

  function judgeRoll(verdictArg) {
    if (!rollModal || rollModal.phase !== 'pending') return;
    if (Date.now() - lastJudgeAt < 250) return;
    const modal = rollModal;
    const student = getStudent(modal.studentId);
    if (!student) return;
    const verdict = verdictArg === 'correct' ? 'correct' : 'wrong';
    const event = makeEvent(verdict, verdict === 'correct' ? 1 : 0, '');
    event.rollId = modal.eventIds[0] || null;
    event.capsuleKey = modal.capsule.key;
    student.history.push(event);
    if (verdict === 'correct') student.points = Math.max(0, student.points + 1);
    lastJudgedRoll = {
      studentId: student.id,
      beforeDraw: modal.beforeDraw, eventIds: modal.eventIds.concat(event.id),
      verdict
    };
    modal.phase = 'judged';
    lastJudgeAt = Date.now();
    saveState();
    closeModal({ silent: true });
    syncHeaderStats();
    focusElement($('#dropClawBtn', appEl));
    if (verdict === 'correct') {
      confetti.fire({ count: 84 });
      showToast(student.name + ' 回答正确 +1 颗星', {
        tone: 'success',
        icon: 'star',
        action: { label: '撤销', action: 'undo-last-roll', icon: 'undo' }
      });
    } else {
      showToast(student.name + ' 回答错误 不扣分', {
        tone: 'warn',
        icon: 'sparkle',
        action: { label: '撤销', action: 'undo-last-roll', icon: 'undo' }
      });
    }
  }

  function undoRoll() {
    if (!rollModal || rollModal.phase !== 'pending') return;
    const modal = rollModal;
    const student = getStudent(modal.studentId);
    if (student) {
      const ids = new Set(modal.eventIds);
      student.history = student.history.filter((e) => !ids.has(e.id));
    }
    state.drawOrder = modal.beforeDraw;
    updateEligibility();
    modal.phase = 'judged';
    closeModal({ silent: true });
    lastJudgeAt = 0;
    saveState();
    syncHeaderStats();
    focusElement($('#dropClawBtn', appEl));
    showToast('已取消这次点名', { tone: 'dark', icon: 'undo' });
  }

  function undoLastRoll() {
    const record = lastJudgedRoll;
    if (!record || machine?.busy) return;
    const student = getStudent(record.studentId);
    if (!student) {
      forgetLastJudgedRoll();
      return;
    }
    const ids = new Set(record.eventIds);
    let removedDelta = 0;
    student.history = student.history.filter((e) => {
      if (ids.has(e.id)) {
        removedDelta += Number(e.delta) || 0;
        return false;
      }
      return true;
    });
    state.drawOrder = record.beforeDraw;
    updateEligibility();
    student.points = Math.max(0, student.points - removedDelta);
    lastJudgedRoll = null;
    lastJudgeAt = 0;
    saveState();
    forgetLastJudgedRoll();
    syncHeaderStats();
    focusElement($('#dropClawBtn', appEl));
    showToast(removedDelta > 0 ? '已撤销，退回 ' + removedDelta + ' 颗星' : '已撤销这次点名', {
      tone: 'dark',
      icon: 'undo'
    });
  }

  function reshuffleCast() {
    if (activeRoute.name !== 'claw' || rollModal || settingsModal || awardModal) return;
    if (machine && (machine.busy || machine.paused)) return;
    forgetLastJudgedRoll();
    lastJudgeAt = 0;
    if (machine) {
      resetClawState(true);
      machine.clawX = clampValue(machine.W / 2, machine.minX, machine.maxX);
      resetCapsulePool({ fast: true });
      showToast('正在打乱扭蛋池', { tone: 'dark', icon: 'dice', duration: 1300 });
    } else {
      renderApp({ keepScroll: true });
    }
  }

  // ---------- 加分名单：点一下 +1 颗星 ----------

  function awardModalHtml() {
    const rows = state.students.map((student) => {
      const equipped = studentSkin(student.id);
      const equippedName = equipped && SKIN_SETS[equipped.setId] ? SKIN_SETS[equipped.setId].name : '';
      return `<button type="button" class="award-student" data-action="award-student" data-student="${student.id}" aria-label="给 ${esc(student.name)} 加 1 颗星，当前 ${student.points} 颗">
        <span class="shop-student-avatar theme-${student.theme}">${esc(initialOf(student.name))}</span>
        <span class="award-student-copy">
          <span class="shop-student-name">${esc(student.name)}</span>
          <span class="award-student-stars">${icon('star')} <b data-award-points="${student.id}">${student.points}</b> 颗${equippedName ? `<span class="award-student-skin">${esc(equippedName)}</span>` : ''}</span>
        </span>
        <span class="award-plus">${icon('plus')}<span>+1</span></span>
      </button>`;
    }).join('');
    return `<div class="modal-overlay award-overlay">
      <div class="modal award-modal" role="dialog" aria-modal="true" aria-labelledby="awardTitle" aria-describedby="awardHint" tabindex="-1">
        <div class="modal-head">
          <h2 id="awardTitle" tabindex="0">加分名单</h2>
          <button type="button" class="modal-close" data-action="close-modal" aria-label="关闭加分名单">${icon('close')}</button>
        </div>
        <p class="award-hint" id="awardHint">${icon('plus')} 点一下同学，立即 +1 颗星；可以连续点，每一次都会立刻保存。</p>
        <div class="award-list" role="group" aria-label="选择加分的同学">${rows}</div>
        <div class="modal-foot award-foot">
          <span class="award-foot-note">共 ${state.students.length} 位同学<span class="dot">·</span>当前共 <b data-award-total>${totalPoints()}</b> 颗星<span class="dot">·</span><span class="award-save-state" data-award-save>已自动保存</span></span>
          <button type="button" class="btn btn--primary" data-action="close-modal">${icon('check')} 完成</button>
        </div>
      </div>
    </div>`;
  }

  function openAwardModal(trigger) {
    if (rollModal || settingsModal || awardModal) return;
    if (machine && (machine.busy || machine.paused)) return;
    if (machine) {
      machine.paused = true;
      machine.dragging = false;
      machine.dragId = null;
    }
    awardModal = { trigger: trigger || document.activeElement };
    if (!modalRoot) return;
    modalRoot.innerHTML = awardModalHtml();
    document.body.classList.add('modal-open');
    focusElement(modalRoot.querySelector('.award-student') || modalRoot.querySelector('.modal'));
  }

  function awardStudent(studentId) {
    const student = getStudent(studentId);
    if (!student) return;
    const event = makeEvent('award', 1, '');
    student.history.push(event);
    student.points = Math.max(0, student.points + 1);
    const saved = saveState();
    syncHeaderStats();
    const pointsEl = modalRoot ? modalRoot.querySelector(`[data-award-points="${student.id}"]`) : null;
    if (pointsEl) pointsEl.textContent = String(student.points);
    const totalEl = modalRoot ? modalRoot.querySelector('[data-award-total]') : null;
    if (totalEl) totalEl.textContent = String(totalPoints());
    const btn = modalRoot ? modalRoot.querySelector(`[data-action="award-student"][data-student="${student.id}"]`) : null;
    if (btn) {
      btn.setAttribute('aria-label', '给 ' + student.name + ' 加 1 颗星，当前 ' + student.points + ' 颗');
      btn.classList.remove('is-flash');
      void btn.offsetWidth;
      btn.classList.add('is-flash');
      window.setTimeout(() => { if (btn.isConnected) btn.classList.remove('is-flash'); }, 420);
    }
    if (saved) {
      const saveEl = modalRoot ? modalRoot.querySelector('[data-award-save]') : null;
      if (saveEl) {
        saveEl.classList.remove('is-pulse');
        void saveEl.offsetWidth;
        saveEl.classList.add('is-pulse');
      }
    }
  }

  // ============================================================
  // 5. 老师设置（名单、清空、确认）
  // ============================================================

  function parseRoster(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*\d{1,3}\s*[.、:：)）\-]?\s*/, '').trim())
      .filter(Boolean);
  }

  function rosterCount() {
    return parseRoster(state.students.map((s) => s.name).join('\n')).length;
  }

  function confirmBoxHtml() {
    return `<div class="confirm-card" role="alertdialog" aria-labelledby="confirmTitle" aria-describedby="confirmText" tabindex="-1">
      <span class="confirm-icon">${icon('trash')}</span>
      <h4 id="confirmTitle">清空本班全部积分？</h4>
      <p id="confirmText">本班所有同学的星星、记录和所有装扮（含赠送）都会清零，无法撤销。名单、班级名称和其他班级的数据都会保留。</p>
      <div class="confirm-actions">
        <button type="button" class="btn btn--ghost btn--small" data-action="cancel-clear">先不了</button>
        <button type="button" class="btn btn--danger btn--small" data-action="confirm-clear">清空本班积分</button>
      </div>
    </div>`;
  }

  function developerPanelHtml() {
    const devStudent = getStudent(developerStudentId || (state.students[0] && state.students[0].id));
    if (!devStudent) return '';
    const devSkinId = studentSkin(devStudent.id)?.setId || '';
    const devOwned = ownedSkins(devStudent.id);
    return `<section class="dev-panel" aria-labelledby="devTitle">
      <div class="dev-toolbar">
        <h3 id="devTitle">开发者模式</h3>
        <button type="button" class="btn btn--ghost btn--small" data-action="close-developer">关闭</button>
      </div>
      <div class="dev-student-row">
        <label class="dev-field">选择同学
          <select id="devStudentSelect">${state.students.map((s) => `<option value="${esc(s.id)}" ${s.id === devStudent.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        </label>
        <label class="dev-field">积分数
          <input class="dev-points-input" type="number" id="devPointsInput" min="0" step="1" value="${devStudent.points}">
        </label>
        <label class="dev-field">装扮套装
          <select id="devSkinSelect">
            <option value="" ${devSkinId ? '' : 'selected'}>无装扮</option>
            ${devOwned.map((item) => `<option value="${esc(item.id)}" ${devSkinId === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="btn btn--primary btn--small" data-action="save-dev-student">保存修改</button>
      </div>
    </section>`;
  }

  function settingsModalHtml() {
    const classOptionsHtml = CLASS_DEFS.map((def) => {
      const saved = classStore[def.id];
      const title = saved ? saved.className : def.name;
      const count = saved ? saved.students.length : DATA.buildRoster(def).length;
      const current = def.id === activeClassId;
      return `<option value="${esc(def.id)}" ${current ? 'selected' : ''}>${esc(title)}（${count} 人）${current ? ' · 当前' : ''}</option>`;
    }).join('');
    const totalStudents = state.students.length;
    return `<div class="modal-overlay settings-overlay">
      <div class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settingsTitle" tabindex="-1">
        <div class="modal-head">
          <h2 id="settingsTitle" tabindex="0">老师设置</h2>
          <button type="button" class="modal-close" data-action="close-modal" aria-label="关闭设置">${icon('close')}</button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span>换班</span>
            <span class="select-field">
              <select id="classSelect">${classOptionsHtml}</select>
              ${icon('chevron-down', 'select-chevron')}
            </span>
            <span class="field-hint">选择后立即切换班级（没点保存的名单修改不会保留）。每个班的星星、记录和装扮分开保存。</span>
          </label>
          <label class="field">
            <span>班级名称</span>
            <input type="text" id="classNameInput" maxlength="16" value="${esc(state.className)}" autocomplete="off">
          </label>
          <div id="devPanelSlot" hidden></div>
          <div class="field">
            <strong>全量备份 · 所有班级与皮肤工坊</strong>
            <span class="field-hint">包含已保存的名单、积分、点名记录、衣柜和自制图片。恢复将替换本机数据，请妥善保管备份。</span>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              <button class="btn btn--primary" id="exportAll" type="button" data-action="export-all">导出全部备份</button>
              <label class="btn btn--ghost" style="position:relative;overflow:hidden">导入备份<input style="position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer" id="importAll" type="file" accept=".json,application/json"></label>
            </div>
          </div>
          <label class="field">
            <span class="field-label-row"><span>学生名单</span><span id="rosterCount" class="field-counter">${rosterCount()} / ${totalStudents}</span></span>
            <textarea id="rosterInput" rows="9" spellcheck="false">${esc(state.students.map((s) => s.name).join('\n'))}</textarea>
            <span class="field-hint">每行一个名字，顺序就是名单顺序。必须是 ${totalStudents} 位。</span>
            <span id="rosterError" class="field-error" hidden></span>
          </label>
        </div>
        <div id="confirmBox"></div>
        <div class="modal-foot" id="settingsFoot">
          <button type="button" class="btn btn--danger-ghost" data-action="ask-clear">${icon('trash')} 清空本班积分</button>
          <div class="modal-foot-right">
            <button type="button" class="btn btn--ghost" data-action="close-modal">取消</button>
            <button type="button" class="btn btn--primary" data-action="save-roster">${icon('check')} 保存</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  function unlockDeveloperMode() {
    const password = window.prompt('请输入开发者密码');
    if (password !== 'Ql100310') {
      if (password !== null) showToast('密码错误', { tone: 'dark' });
      return;
    }
    developerMode = true;
    developerStudentId = developerStudentId || (state.students[0] && state.students[0].id);
    const panel = $('#devPanelSlot');
    panel.innerHTML = developerPanelHtml();
    panel.hidden = false;
    $('#devStudentSelect')?.focus();
    showToast('开发者模式已开启', { tone: 'success', icon: 'check' });
  }

  function closeDeveloperMode() {
    developerMode = false;
    const panel = $('#devPanelSlot');
    panel.hidden = true;
    panel.replaceChildren();
    $('#settingsTitle')?.focus();
  }

  function saveDevStudent() {
    if (!developerMode) return;
    const select = $('#devStudentSelect');
    const pointsInput = $('#devPointsInput');
    const skinSelect = $('#devSkinSelect');
    const student = getStudent(select ? select.value : developerStudentId);
    if (!student) return;
    const points = Math.max(0, Math.round(Number(pointsInput && pointsInput.value) || 0));
    student.points = points;
    const previousSkinId = studentSkin(student.id)?.setId;
    const setId = skinSelect ? skinSelect.value : '';
    if (setId && SKIN_SETS[setId] && ownsSkin(student.id, setId)) {
      skinRecordFor(student.id).active = setId;
    } else if (!setId && state.skins && state.skins[student.id]) {
      state.skins[student.id].active = '';
    }
    developerStudentId = student.id;
    saveState();
    pointsInput.value = points;
    if (activeRoute.name === 'claw') {
      if (previousSkinId !== studentSkin(student.id)?.setId) resetCapsulePool();
      syncHeaderStats();
    } else renderApp({ keepScroll: true, keepSettings: true });
    showToast('开发者修改已保存', { tone: 'success', icon: 'check' });
  }

  function openSettingsModal(options = {}) {
    if (rollModal || awardModal || (machine?.busy && !machine.dropIn)) return;
    forgetLastJudgedRoll();
    if (machine) {
      machine.paused = true;
      machine.dragging = false;
      machine.dragId = null;
    }
    settingsModal = {
      trigger: options.trigger || document.activeElement,
      confirm: null,
      section: options.section || null
    };
    if (!modalRoot) return;
    modalRoot.innerHTML = settingsModalHtml();
    document.body.classList.add('modal-open');
    if (options.section === 'data') {
      focusElement(modalRoot.querySelector('[data-action="ask-clear"]'));
    } else {
      focusElement($('#classNameInput'));
    }
  }

  /** 换班：先保存当前班，再切到目标班（首次进入某班时用种子存档），所有班级各自独立保存。 */
  function switchClass(classId) {
    const def = classDefById(classId);
    if (!def || def.id === activeClassId) return;
    if (rollModal || awardModal || (machine?.busy && !machine.dropIn)) {
      const select = $('#classSelect');
      if (select) select.value = activeClassId;
      return;
    }
    saveState({ silent: true });
    activeClassId = def.id;
    if (!classStore[activeClassId]) classStore[activeClassId] = seedClassState(def);
    state = classStore[activeClassId];
    pointsUi = { query: '', sort: 'roster' };
    shopUi = { studentId: null, categoryId: null, skinId: null, picks: {} };
    developerStudentId = null;
    developerMode = false;
    lastJudgedRoll = null;
    lastJudgeAt = 0;
    closeModal({ silent: true });
    saveState();
    if (location.hash && location.hash !== '#/claw') {
      location.hash = '#/claw';
    } else {
      renderApp();
    }
    showToast('已切换到 ' + state.className + '（' + state.students.length + ' 人）', {
      tone: 'success',
      icon: 'users',
      key: 'class-switch'
    });
  }

  function setRosterError(message) {
    const errorEl = $('#rosterError');
    const rosterEl = $('#rosterInput');
    if (errorEl) {
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    }
    if (rosterEl) {
      if (message) rosterEl.setAttribute('aria-invalid', 'true');
      else rosterEl.removeAttribute('aria-invalid');
    }
  }

  function updateRosterCounter() {
    const rosterEl = $('#rosterInput');
    const countEl = $('#rosterCount');
    if (!rosterEl || !countEl) return;
    const count = parseRoster(rosterEl.value).length;
    const expected = state.students.length;
    countEl.textContent = count + ' / ' + expected;
    countEl.classList.toggle('is-ok', count === expected);
  }

  function setSettingsConfirm(mode) {
    if (!settingsModal) return;
    settingsModal.confirm = mode === 'clear' ? 'clear' : null;
    const box = $('#confirmBox');
    const foot = $('#settingsFoot');
    if (box) box.innerHTML = settingsModal.confirm ? confirmBoxHtml() : '';
    if (foot) foot.hidden = !!settingsModal.confirm;
    if (settingsModal.confirm) {
      focusElement(box ? box.querySelector('[data-action="cancel-clear"]') : null);
    } else {
      focusElement(modalRoot ? modalRoot.querySelector('[data-action="ask-clear"]') : null);
    }
  }

  function saveRoster() {
    const classInput = $('#classNameInput');
    const rosterInput = $('#rosterInput');
    if (!classInput || !rosterInput) return;
    const rawClass = classInput.value.trim();
    const names = parseRoster(rosterInput.value);
    setRosterError('');
    if (!rawClass) {
      setRosterError('班级名称不能为空。');
      focusElement(classInput);
      return;
    }
    if (Array.from(rawClass).length > 16) {
      setRosterError('班级名称最多 16 个字。');
      focusElement(classInput);
      return;
    }
    const expected = state.students.length;
    if (names.length !== expected) {
      setRosterError('名单需要正好 ' + expected + ' 位，现在是 ' + names.length + ' 位。');
      focusElement(rosterInput);
      return;
    }
    const tooLong = names.find((name) => Array.from(name).length > 12);
    if (tooLong) {
      setRosterError('每位玩家名字最多 12 个字：' + tooLong);
      focusElement(rosterInput);
      return;
    }
    const seen = new Set();
    const duplicate = names.find((name) => {
      if (seen.has(name)) return true;
      seen.add(name);
      return false;
    });
    if (duplicate) {
      setRosterError('名字不能重复：' + duplicate);
      focusElement(rosterInput);
      return;
    }
    state.className = rawClass;
    state.students.forEach((student, i) => { student.name = names[i]; });
    saveState();
    closeModal({ silent: true });
    renderApp({ keepScroll: true });
    showToast('名单已保存', { tone: 'success', icon: 'check' });
  }

  function applyClearPoints() {
    if (!settingsModal || settingsModal.confirm !== 'clear') return;
    state.students.forEach((student) => {
      student.points = 0;
      student.history = [];
    });
    state.skins = {};
    state.drawOrder = [];
    lastJudgedRoll = null;
    lastJudgeAt = 0;
    saveState();
    forgetLastJudgedRoll();
    closeModal({ silent: true });
    renderApp({ keepScroll: true });
    showToast('本班的星星、记录和装扮都已清空', { tone: 'dark', icon: 'undo' });
  }

  // ============================================================
  // 6. 事件绑定与初始化
  // ============================================================

  function setSort(sort) {
    if (sort !== 'roster' && sort !== 'points') return;
    pointsUi.sort = sort;
    renderStudentGrid();
  }

  function clearSearch() {
    pointsUi.query = '';
    const input = $('#studentSearch');
    if (input) {
      input.value = '';
      renderStudentGrid();
      focusElement(input);
    }
  }

  function handleAction(action, el) {
    if (locked && !['sort', 'clear-search', 'shop-pick-student', 'shop-pick-category', 'shop-pick-skin', 'shop-panel'].includes(action)) return;
    switch (action) {
      case 'export-all':
        backups.exportAll();
        break;
      case 'workshop':
        workshop.open();
        break;
      case 'close-developer':
        closeDeveloperMode();
        break;
      case 'save-dev-student':
        saveDevStudent();
        break;
      case 'open-settings':
        openSettingsModal({ trigger: el });
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'ask-clear':
        setSettingsConfirm('clear');
        break;
      case 'cancel-clear':
        setSettingsConfirm(null);
        break;
      case 'confirm-clear':
        applyClearPoints();
        break;
      case 'save-roster':
        saveRoster();
        break;
      case 'drop-claw':
        dropClaw();
        break;
      case 'reshuffle-cast':
        reshuffleCast();
        break;
      case 'open-award':
        openAwardModal(el);
        break;
      case 'award-student':
        awardStudent(el ? el.dataset.student : '');
        break;
      case 'judge-correct':
        judgeRoll('correct');
        break;
      case 'judge-wrong':
        judgeRoll('wrong');
        break;
      case 'undo-roll':
        undoRoll();
        break;
      case 'undo-last-roll':
        undoLastRoll();
        break;
      case 'sort':
        setSort(el ? el.dataset.sort : '');
        break;
      case 'clear-search':
        clearSearch();
        break;
      case 'shop-pick-student':
        if (shopUi.panel === 'gift') shopUi.recipientId = el.dataset.student;
        else shopUi.studentId = el.dataset.student;
        renderApp({ keepScroll: true });
        focusElement($(`[data-action="shop-pick-student"][data-student="${el.dataset.student}"]`));
        break;
      case 'shop-pick-category':
        shopPickCategory(el ? el.dataset.category : '');
        break;
      case 'shop-pick-skin':
        shopPickSkin(el ? el.dataset.skin : '');
        break;
      case 'shop-panel':
        if (!['catalog','closet','gift'].includes(el.dataset.panel) || (locked && el.dataset.panel === 'gift')) return;
        if (shopUi.panel !== el.dataset.panel) shopUi.senderId = shopUi.recipientId = null;
        shopUi.panel = el.dataset.panel;
        renderApp({ keepScroll:true });
        break;
      case 'gift-skin':
      case 'redeem-skin':
        grantSkin(action === 'gift-skin');
        break;
      default:
        break;
    }
  }

  function onRouteChange() {
    workshop.close();
    if (rollModal || settingsModal || awardModal) closeModal({ fromNav: true, silent: true });
    forgetLastJudgedRoll();
    renderApp();
  }

  function bindEvents() {
    let settingsTitleClicks = 0;
    let settingsTitleTimer = 0;
    document.addEventListener('click', (event) => {
      const overlay = event.target && event.target.classList ? event.target.classList.contains('modal-overlay') : false;
      if (overlay) {
        closeModal();
        return;
      }
      const actionEl = event.target.closest ? event.target.closest('[data-action]') : null;
      const titleEl = event.target.closest ? event.target.closest('#settingsTitle') : null;
      if (titleEl && !developerMode) {
        settingsTitleClicks += 1;
        window.clearTimeout(settingsTitleTimer);
        settingsTitleTimer = window.setTimeout(() => { settingsTitleClicks = 0; }, 1200);
        if (settingsTitleClicks >= 5) {
          settingsTitleClicks = 0;
          unlockDeveloperMode();
        }
      }
      if (!actionEl) return;
      if (actionEl.disabled) return;
      event.preventDefault();
      handleAction(actionEl.dataset.action, actionEl);
    });

    document.addEventListener('change', (event) => {
      if (locked) return;
      const target = event.target;
      if (!target) return;
      if (target.id === 'importAll') {
        const file = target.files[0];
        target.value = '';
        if (file) backups.importFile(file);
        return;
      }
      if (target.id === 'giftSender' && shopUi.panel === 'gift') {
        shopUi.senderId = target.value;
        shopUi.recipientId = null;
        renderApp({keepScroll:true});
        focusElement($('#giftSender'));
        return;
      }
      if (target.id === 'classSelect') {
        switchClass(target.value);
        return;
      }
      if (target.id === 'devStudentSelect' && developerMode) {
        const student = getStudent(target.value);
        if (!student) return;
        developerStudentId = student.id;
        $('#devPointsInput').value = student.points;
        $('#devSkinSelect').value = studentSkin(student.id)?.setId || '';
        return;
      }
      if (target.hasAttribute('data-skin-pick')) {
        switchStudentSkin(target.dataset.student, target.value);
      }
    });

    document.addEventListener('input', (event) => {
      const target = event.target;
      if (!target || !target.id) return;
      if (target.id === 'studentSearch') {
        pointsUi.query = target.value;
        renderStudentGrid();
      } else if (target.id === 'rosterInput') {
        setRosterError('');
        updateRosterCounter();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (pinDialog.open || locked) return;
      if (event.key === 'Escape') {
        if (settingsModal && settingsModal.confirm) {
          event.preventDefault();
          setSettingsConfirm(null);
          return;
        }
        if (rollModal || settingsModal || awardModal) {
          event.preventDefault();
          closeModal();
          return;
        }
      }
      if (event.key === 'Tab' && (rollModal || settingsModal || awardModal)) {
        trapFocus(event);
        return;
      }
      if (!machine || rollModal || settingsModal || awardModal || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      const tag = target && target.tagName ? target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;
      const key = event.key;
      if (key === ' ' || key === 'Spacebar' || key === 'Enter') {
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return;
        event.preventDefault();
        if (!event.repeat && !machine.busy && !machine.paused) dropClaw();
      }
    });

    window.addEventListener('blur', () => {
      if (!machine) return;
      machine.dragging = false;
      machine.dragId = null;
    });

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      if (!machine || rollModal || settingsModal || awardModal) return;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!machine || rollModal || settingsModal || awardModal || activeRoute.name !== 'claw' || machine.busy) return;
        initMachine({ instant: true });
      }, 180);
    });

    window.addEventListener('hashchange', onRouteChange);

    // 关闭页面、切到后台时再兜底保存一次，避免刚加完星就切走丢数据。
    const saveOnLeave = () => { if (state) saveState({ silent: true }); };
    window.addEventListener('pagehide', saveOnLeave);
    window.addEventListener('beforeunload', saveOnLeave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveOnLeave();
    });
  }

  // 解锁仅在当前页面有效。跨页共享输错次数和手动锁定通知，不共享解锁权限。
  const lockKey = STORE_KEY + ':teacher-lock';
  const lockButton = $('#teacherLock');
  const pinDialog = $('#pinDialog');
  let locked = true;
  let digits = '', verifying = false;
  const pinSalt = [73,31,118,213,2,188,12,157,125,157,249,54,146,58,169,155];
  const pinVerifier = 'Gy7lPz9luvV7pTxqcMN1pKpaCFF15akbgT5+kK8SwDg=';

  function readLock() {
    return JSON.parse(localStorage.getItem(lockKey) || 'null') || {};
  }

  function setLockView(value) {
    if (value) { workshop.close(); if (shopUi.panel === 'gift') shopUi.panel = 'catalog'; }
    locked = value;
    document.body.classList.toggle('recess', value);
    lockButton.title = value ? '教师解锁' : '课间锁定';
    lockButton.setAttribute('aria-label', lockButton.title);
    lockButton.querySelector('span').textContent = value ? '解锁' : '锁定';
  }

  function syncLock(next, external = false) {
    if (next === locked) return;
    pinDialog.close();
    setLockView(next);
    forgetLastJudgedRoll();
    $('#toastRoot').replaceChildren();
    if (external) {
      if (rollModal || settingsModal || awardModal) closeModal({ fromNav: true, silent: true });
      const loaded = loadState();
      if (loaded.classStore[loaded.activeClassId]) {
        classStore = loaded.classStore;
        activeClassId = loaded.activeClassId;
        state = classStore[activeClassId];
      }
    }
    renderApp({ keepScroll: true });
  }

  function storeLock(record) {
    localStorage.setItem(lockKey, JSON.stringify(record));
  }

  async function pinHash(pin, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(salt), iterations: 600000, hash: 'SHA-256' }, key, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  }

  function pinStatus(message = '') {
    $('#pinDots').textContent = '●'.repeat(digits.length) + '○'.repeat(6 - digits.length);
    $('#pinError').textContent = message;
    $('#pinConfirm').disabled = verifying || digits.length !== 6;
  }

  function typePin(key) {
    if (verifying) return;
    if (key === '退格') digits = digits.slice(0, -1);
    else if (key === '清空') digits = '';
    else if (/^\d$/.test(key) && digits.length < 6) digits += key;
    pinStatus();
  }

  async function confirmPin() {
    if (verifying || digits.length !== 6) return;
    verifying = true;
    const pin = digits;
    digits = '';
    pinStatus();
    try {
      const record = readLock();
      if (!locked) return;
      if (record?.until > Date.now()) return pinStatus(`请 ${Math.ceil((record.until - Date.now()) / 1000)} 秒后再试`);
      const hash = await pinHash(pin, pinSalt);
      if (!pinDialog.open || JSON.stringify(record) !== JSON.stringify(readLock())) return;
      if (pinVerifier !== hash) {
        const fails = (record.fails || 0) + 1;
        const wait = fails >= 5;
        storeLock({ ...record, fails: wait ? 0 : fails, until: wait ? Date.now() + 60000 : 0 });
        return pinStatus(wait ? '连续输错 5 次，请 60 秒后再试' : `密码错误，还可尝试 ${5 - fails} 次`);
      }
      storeLock({});
      syncLock(false, true);
    } catch {
      pinStatus('操作失败，请检查浏览器存储和安全连接');
    } finally {
      verifying = false;
    }
  }

  lockButton.addEventListener('click', () => {
    if (verifying || rollModal || settingsModal || awardModal) return;
    if (machine?.busy && !machine.dropIn) return showToast('请先完成本次点名');
    try {
      if (!locked) {
        syncLock(true);
        return storeLock({ ...readLock(), locked: true, lockedAt: Date.now() });
      }
      $('#pinTitle').textContent = '教师解锁';
      $('#pinHint').textContent = '输入 6 位数字密码';
      $('#pinConfirm').textContent = '解锁';
      const keys = Array.from('1234567890');
      for (let i = 9; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [keys[i], keys[j]] = [keys[j], keys[i]];
      }
      keys.splice(9, 0, '清空');
      keys.push('退格');
      $('#pinKeys').innerHTML = keys.map(k => `<button type="button" class="btn">${k}</button>`).join('');
      pinStatus();
      pinDialog.showModal();
    } catch { showToast('无法使用课间锁，请检查浏览器存储'); }
  });
  $('#pinKeys').onclick = e => { if (e.target.matches('button')) typePin(e.target.textContent); };
  $('#pinCancel').onclick = () => pinDialog.close();
  $('#pinConfirm').onclick = confirmPin;
  pinDialog.onclose = () => { digits = ''; };
  pinDialog.onkeydown = e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (/^\d$/.test(e.key)) typePin(e.key);
    else if (e.key === 'Backspace') typePin('退格');
    else if (e.key === 'Enter') { if (!e.repeat) confirmPin(); }
    else return;
    e.preventDefault();
  };
  window.addEventListener('storage', e => {
    if (e.key === lockKey && e.newValue && JSON.parse(e.newValue).locked) syncLock(true, true);
  });

  function init() {
    setLockView(true);
    const loaded = loadState();
    activeClassId = loaded.activeClassId || DEFAULT_CLASS_ID;
    classStore = loaded.classStore || {};
    CLASS_DEFS.forEach((def) => {
      if (!classStore[def.id]) classStore[def.id] = seedClassState(def);
    });
    if (!classStore[activeClassId]) activeClassId = DEFAULT_CLASS_ID;
    state = classStore[activeClassId];
    saveState();
    bindEvents();
    renderApp();
  }

  const workshop = window.createWorkshop({ allowed: () => !locked && activeRoute.name === 'shop', update: updateWorkshop, notify: showToast });
  const backups = window.classBackup?.({ workshop, allowed: () => !locked && !!settingsModal, notify: showToast,
    normalizeEnvelope, STORE_KEY, BACKUP_KEY,
    snapshot: () => ({version:4, activeClass:activeClassId, classes:{...classStore,[activeClassId]:state}, savedAt:Date.now()}),
    restored: () => { locked = true; location.reload(); }
  }) || {exportAll:()=>showToast('备份模块未加载，请刷新'),importFile:()=>showToast('备份模块未加载，请刷新')};
  workshop.load().then(init);
})();
