/* 星斗抓抓机 · 玩家名单与匿名扭蛋
 * 名单来自老师提供的班级名单：高二三班 36 人、高二4班 41 人，两个班的数据分开保存、互不影响。
 * 机台里只有不命名的扭蛋：三组配色 16 / 15 / 15 款，共 46 款，只靠壳色、花纹与徽标区分。
 * 扭蛋与同学没有固定对应：每次铺池时把今天还没被抽到的同学随机装进扭蛋。
 * 抽中不加分，回答正确才 +1 颗星；回答错误不扣分；也可以从加分名单直接 +1 星。积分从 0 开始。
 * 旧版存档（roll 事件曾自带 +1）会在加载时自动改写成“回答正确”，积分不丢。
 */
(function () {
  'use strict';

  // 玩家卡主题色循环：6 种配色，按行错开，避免整列同色
  const THEMES = ['volt', 'inferno', 'lime', 'aqua', 'violet', 'gold'];

  // 扭蛋品质只是数据标记，界面上不显示
  const TIERS = {
    common: { color: '#58d84a' },
    rare: { color: '#2f8bff' },
    epic: { color: '#b05cff' },
    mythic: { color: '#ff3b4e' },
    legendary: { color: '#ffd21f' }
  };

  /**
   * 46 款匿名扭蛋：
   * [key, 品质, 徽标, 上半壳, 下半壳, 中缝带, 花纹]
   * 徽标引用 index.html 的 SVG sprite（i-heart / i-moon / i-sun / i-flame / i-clover / i-diamond 等）。
   */
  const CAPSULE_DEFS = [
    // ---------- 街头乱斗 · STREET BRAWL（16） ----------
    ['cola', 'rare', 'bolt', '#ff6b4a', '#8e1b2d', '#ffd21f', 'stripes'],
    ['soda', 'common', 'sparkle', '#7fe8ff', '#1f6bff', '#fff8e6', 'dots'],
    ['peach', 'common', 'heart', '#ffb6cc', '#ff4f8b', '#fff8e6', 'stars'],
    ['mint', 'common', 'clover', '#b8ffd8', '#0fb88a', '#fff8e6', 'stripes'],
    ['lemon', 'rare', 'sun', '#fff36b', '#ffb300', '#0b1233', 'stripes'],
    ['grape', 'rare', 'sparkle', '#c9a6ff', '#6a2bd9', '#fff8e6', 'dots'],
    ['orange', 'common', 'sun', '#ffc46b', '#ff7a00', '#fff8e6', 'rings'],
    ['berry', 'epic', 'heart', '#ff85bd', '#a8005a', '#ffe45c', 'stars'],
    ['melon', 'common', 'clover', '#c2ff85', '#31b84a', '#fff8e6', 'stripes'],
    ['cherry', 'mythic', 'flame', '#ff7585', '#b00024', '#ffe45c', 'stars'],
    ['lime', 'rare', 'bolt', '#ddff63', '#4fbf00', '#0b1233', 'dots'],
    ['coco', 'common', 'moon', '#f2fff9', '#79c9bd', '#0b1233', 'rings'],
    ['mango', 'rare', 'sun', '#ffd978', '#ff9a1c', '#fff8e6', 'dots'],
    ['lychee', 'epic', 'star', '#ffd9e8', '#ff5f9f', '#fff8e6', 'rings'],
    ['pop', 'epic', 'dice', '#86e8ff', '#ff5fb0', '#ffe45c', 'checker'],
    ['star', 'legendary', 'crown', '#ffe867', '#ff9d00', '#b1005c', 'stars'],

    // ---------- 午夜派对 · MIDNIGHT RIOT（15） ----------
    ['cocoa', 'rare', 'moon', '#b17dff', '#3a1c7a', '#ffe45c', 'stripes'],
    ['vanilla', 'common', 'sparkle', '#fff6dc', '#c9b8ff', '#0b1233', 'dots'],
    ['caramel', 'rare', 'crown', '#ffd27a', '#9a4b1e', '#fff8e6', 'rings'],
    ['coffee', 'common', 'bolt', '#a77a5e', '#2f1b17', '#ffd21f', 'stripes'],
    ['coconut', 'common', 'moon', '#c8fff2', '#008f8a', '#fff8e6', 'dots'],
    ['yogurt', 'common', 'sparkle', '#ffffff', '#bfe1ff', '#ff5fa8', 'stars'],
    ['pear', 'common', 'clover', '#e8ffa0', '#6fae2a', '#fff8e6', 'stripes'],
    ['grapefruit', 'rare', 'heart', '#ffb0a0', '#d81b60', '#fff8e6', 'dots'],
    ['guava', 'epic', 'star', '#ffbfc5', '#17a673', '#ffe45c', 'rings'],
    ['blackcurrant', 'epic', 'moon', '#b49cff', '#2b0a4f', '#ffd21f', 'stars'],
    ['kiwi', 'rare', 'clover', '#cfff85', '#3b9c22', '#0b1233', 'dots'],
    ['watermelon', 'common', 'sun', '#ff8585', '#1ca35a', '#fff8e6', 'stripes'],
    ['pomelo', 'rare', 'sun', '#fff2a8', '#f0a100', '#fff8e6', 'rings'],
    ['passionfruit', 'mythic', 'flame', '#ffdc66', '#a13bff', '#0b1233', 'stars'],
    ['midnight', 'legendary', 'star', '#7773ff', '#0b1233', '#ffd21f', 'stars'],

    // ---------- 星辉限定 · STARR LIMITED（15） ----------
    ['ruby', 'epic', 'diamond', '#ff8595', '#98001f', '#ffe45c', 'checker'],
    ['topaz', 'rare', 'sun', '#ffec75', '#cc8500', '#fff8e6', 'stripes'],
    ['emerald', 'epic', 'clover', '#80ffb6', '#007f4f', '#fff8e6', 'rings'],
    ['sapphire', 'epic', 'star', '#83ccff', '#0a3fc4', '#ffe45c', 'dots'],
    ['amethyst', 'epic', 'moon', '#d9adff', '#591aad', '#ffe45c', 'stars'],
    ['pearl', 'rare', 'sparkle', '#ffffff', '#b7d6ff', '#ff74b7', 'rings'],
    ['coral', 'rare', 'heart', '#ffc0aa', '#ff4d4f', '#fff8e6', 'stripes'],
    ['onyx', 'mythic', 'skull', '#6f6f95', '#111126', '#ffd21f', 'stars'],
    ['aurora', 'legendary', 'sparkle', '#6affd8', '#7333ff', '#ffe45c', 'rings'],
    ['nebula', 'mythic', 'moon', '#ff91dd', '#352cff', '#ffe45c', 'stars'],
    ['comet', 'rare', 'bolt', '#fff89a', '#6f45ff', '#fff8e6', 'stripes'],
    ['eclipse', 'mythic', 'sun', '#ffd21f', '#0b1233', '#ff5a3c', 'rings'],
    ['prism', 'legendary', 'diamond', '#ffa6e8', '#2fd9ff', '#0b1233', 'checker'],
    ['starr', 'legendary', 'crown', '#ffe968', '#ff3b4e', '#0b1233', 'stars'],
    ['galaxy', 'mythic', 'star', '#7d7dff', '#a8005a', '#ffe45c', 'dots']
  ];

  // 老师提供的 36 人班级名单（高二三班）
  const ROSTER_NAMES = [
    '杜伊依', '顾妙竹', '黄如斯', '刘静宜', '刘思怡', '卢允雯',
    '钱辰祎', '沈玥', '施雁琳', '唐睿琦', '陶佳琪', '薛涵钰',
    '张嘉怡', '张羽乔', '陈玮玮', '陈之阳', '董名轩', '龚屹',
    '顾智俊', '韩琰青', '江宗衡', '李润文', '秦朗', '沈奕辰',
    '施嘉杰', '王嘉翎', '魏诣', '奚王之', '肖晨希', '徐甦逸',
    '薛文昊', '杨徐豪', '张家睿', '章厚君', '查焕鸿', '赵翊廷'
  ];

  // 高二4班 41 人名单（来自老师提供的《高二4.xlsx》，按表格序号排列）
  const ROSTER_NAMES_4 = [
    '郭一阳', '黄丽莎', '寇今', '李慧怡', '王媛可', '颜孜寅',
    '郁妍', '赵瑾夕', '朱佳欣', '程梓晟', '顾博轩', '黄俊文',
    '黄申生', '黄彦博', '李世恩', '罗凯文', '濮瑞麟', '钱奕轩',
    '任清波', '施逸辰', '宋致远', '田陆', '王炜翔', '王一帆',
    '王胤珺', '王子信', '吴玉璞', '徐靖轩', '宣懿宸', '严正霖',
    '颜志顺', '杨嘉艺', '赵凯文', '赵屹博', '周煦晨', '朱俊霖',
    '朱祉帆', '刘励阳', '钱叶泊', '徐玮恒', '张鑫杰'
  ];

  /** 班级列表：后续再加班级时，在这里补一项即可（id 一旦启用就不要改，存档按 id 区分）。 */
  const CLASSES = [
    { id: 'g2-3', name: '高二三班', roster: ROSTER_NAMES },
    { id: 'g2-4', name: '高二4班', roster: ROSTER_NAMES_4 }
  ];

  const DEFAULT_CLASS_ID = 'g2-3';

  function startOfDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  /** 三批扭蛋（机台里每次只放一批；皮肤库里按批展示） */
  const BATCHES = [
    { name: '汽水果味', keys: ['cola', 'soda', 'peach', 'mint', 'lemon', 'grape', 'orange', 'berry', 'melon', 'cherry', 'lime', 'coco', 'mango', 'lychee', 'pop', 'star'] },
    { name: '午夜特调', keys: ['cocoa', 'vanilla', 'caramel', 'coffee', 'coconut', 'yogurt', 'pear', 'grapefruit', 'guava', 'blackcurrant', 'kiwi', 'watermelon', 'pomelo', 'passionfruit', 'midnight'] },
    { name: '星辉限定', keys: ['ruby', 'topaz', 'emerald', 'sapphire', 'amethyst', 'pearl', 'coral', 'onyx', 'aurora', 'nebula', 'comet', 'eclipse', 'prism', 'starr', 'galaxy'] }
  ];

  /**
   * 皮肤套装：用星星兑换后，归属于兑换的同学。
   * 装扮只改变展示外表，不影响点名规则。
   */
  const SKIN_SETS = {
    xmas: {
      id: 'xmas',
      name: '圣诞套装',
      price: 5,
      category: 'xmas',
      parts: ['圣诞帽', '冬青果', '黑皮带与金扣', '红绿雪花涂装'],
      color: '#d6322b'
    },
    newyear: {
      id: 'newyear',
      name: '新年套装',
      price: 5,
      category: 'newyear',
      parts: ['醒狮帽', '金铃铛', '红绸金边腰封', '朱红鎏金烟花涂装'],
      color: '#e0a82e'
    },
    lantern: {
      id: 'lantern',
      name: '灯笼套装',
      price: 5,
      category: 'newyear',
      parts: ['灯笼帽', '红流苏', '金边红锦腰带', '橙红灯笼涂装'],
      color: '#ec7a2c'
    },
    dragon: {
      id: 'dragon',
      name: '舞龙套装',
      price: 5,
      category: 'newyear',
      parts: ['龙角帽', '金龙须', '青绿金鳞腰封', '碧绿龙鳞涂装'],
      color: '#2f9a76'
    },
    ...Object.fromEntries([
      ['babyBear', '小熊', '#ffc365', '#ae562b'],
      ['babyBunny', '垂耳兔', '#ffadc7', '#b4446b'],
      ['babyKitten', '小猫', '#91def3', '#307893']
    ].map(([id, animal, color, trim]) => [id, {
      id, category: 'baby', name: animal + '奶娃', price: 5, color, trim,
      parts: [animal + '软帽', '奶油色围兜', '星星奶嘴', '蜜桃腮红']
    }])),
    ...Object.fromEntries(['一', '二', '三'].map((number, index) => {
      const id = 'sharingan' + (index + 1);
      return [id, {
        id, category: 'sharingan', tomoe: index + 1,
        name: number + '勾玉写轮眼', price: 5, color: '#cf2236',
        parts: [number + '枚墨黑勾玉', '绯红瞳环', '黑曜石外壳', '银色光边']
      }];
    }))
  };

  /**
   * 皮肤库的分栏：圣诞 1 款、新年、写轮眼、奶娃各 3 款，每款都是 5 颗星。
   * 栏目标题与价格显示在皮肤库顶部 tab；每款的具体套装仍用各自的 skin id 记录在同学身上。
   */
  const SKIN_CATEGORIES = [
    { id: 'xmas', name: '圣诞套装', price: 5, lastDay: '2027-01-10', skins: ['xmas'] },
    { id: 'newyear', name: '新年套装', price: 5, lastDay: '2027-02-05', skins: ['newyear', 'lantern', 'dragon'] },
    { id: 'sharingan', name: '写轮眼', price: 5, skins: ['sharingan1', 'sharingan2', 'sharingan3'] },
    { id: 'baby', name: '奶娃', price: 5, skins: ['babyBear', 'babyBunny', 'babyKitten'] }
  ];

  /** 只包含基础信息的名单（不含积分/记录） */
  function rosterNamesOf(source) {
    if (Array.isArray(source)) return source;
    if (source && Array.isArray(source.roster)) return source.roster;
    return ROSTER_NAMES;
  }

  function buildRoster(source) {
    return rosterNamesOf(source).map(function (name, i) {
      return {
        id: String(i + 1),
        no: i + 1,
        name: name,
        theme: THEMES[(i + Math.floor(i / 6) * 2) % THEMES.length]
      };
    });
  }

  /** 扭蛋没有名称，只保留配色、花纹、徽标与内部品质。 */
  function buildCapsuleMeta() {
    const meta = {};
    CAPSULE_DEFS.forEach(function (row) {
      const tier = TIERS[row[1]] || TIERS.common;
      meta[row[0]] = {
        key: row[0],
        tier: row[1],
        tierColor: tier.color,
        emblem: row[2],
        top: row[3],
        bottom: row[4],
        accent: row[5],
        pattern: row[6]
      };
    });
    return meta;
  }

  /** 每位同学都从 0 颗星开始。 */
  function buildSeedStudents(source) {
    return buildRoster(source).map(function (base) {
      return Object.assign({}, base, { points: 0, history: [] });
    });
  }

  window.CLAW_DATA = {
    classes: CLASSES,
    defaultClassId: DEFAULT_CLASS_ID,
    defaultClassName: '高二三班',
    classOptions: CLASSES.map(function (item) { return item.name; }),
    storeKey: 'starr-claw-v2',
    backupStoreKey: 'starr-claw-v2-backup',
    legacyStoreKeys: ['sunny-valley-farm-v2'],
    themes: THEMES,
    tiers: TIERS,
    batches: BATCHES,
    skinSets: SKIN_SETS,
    skinCategories: SKIN_CATEGORIES,
    capsuleKeys: CAPSULE_DEFS.map(function (row) { return row[0]; }),
    capsuleMeta: buildCapsuleMeta(),
    buildRoster: buildRoster,
    buildSeedStudents: buildSeedStudents,
    startOfDay: startOfDay
  };
})();
