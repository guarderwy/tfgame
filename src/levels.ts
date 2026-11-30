import { difficultyScale, ENEMY_CONFIG } from './config';
import type { EnemyType, LevelDef, LevelTheme, SpawnGroup, Wave } from './types';

const g = (
  type: EnemyType,
  count: number,
  interval = 0.8,
  delay = 0,
  lane = 0,
  hpScale = 1,
  boss = false,
): SpawnGroup => ({ type, count, interval, delay, lane, hpScale, boss });

const w = (...groups: SpawnGroup[]): Wave => ({ groups });

const WATER_LEVELS = new Set([3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);

// 威胁权重：用于按强度分配每波兵种构成，避免高级兵种过早扎堆
const THREAT: Record<EnemyType, number> = {
  infantry: 1, truck: 2, tank: 5, ship: 4, plane: 2.5,
  mech: 7, drone: 2.5, hovercraft: 5, strider: 11,
  bomber: 8.5, helicopter: 6, destroyer: 10, submarine: 7,
};

// 兵种首次登场关卡，用于计算"成熟度"：新兵种先少量试探，再逐步成为主力
const INTRO: Record<EnemyType, number> = {
  infantry: 1, truck: 2, ship: 3, tank: 4, plane: 5,
  mech: 11, drone: 12, hovercraft: 13, strider: 16,
  bomber: 9, helicopter: 7, destroyer: 14, submarine: 10,
};

function unlockedTypes(level: number): EnemyType[] {
  const types: EnemyType[] = ['infantry'];
  if (level >= 2) types.push('truck');
  if (level >= 4) types.push('tank');
  if (level >= 3 && WATER_LEVELS.has(level)) types.push('ship');
  if (level >= 5) types.push('plane');
  if (level >= 7) types.push('helicopter');
  if (level >= 11) types.push('mech');
  if (level >= 12) types.push('drone');
  if (level >= 9) types.push('bomber');
  if (level >= 10 && WATER_LEVELS.has(level)) types.push('submarine');
  if (level >= 13 && WATER_LEVELS.has(level)) types.push('hovercraft');
  if (level >= 14 && WATER_LEVELS.has(level)) types.push('destroyer');
  if (level >= 16) types.push('strider');
  return types;
}

const LANES_PER_LEVEL: Record<number, { ground: number; water: number }> = {
  1: { ground: 1, water: 0 }, 2: { ground: 1, water: 0 }, 3: { ground: 1, water: 1 },
  4: { ground: 1, water: 1 }, 5: { ground: 1, water: 1 }, 6: { ground: 1, water: 1 },
  7: { ground: 2, water: 1 }, 8: { ground: 1, water: 1 }, 9: { ground: 1, water: 1 },
  10: { ground: 2, water: 1 }, 11: { ground: 2, water: 0 }, 12: { ground: 2, water: 1 },
  13: { ground: 2, water: 2 }, 14: { ground: 1, water: 3 }, 15: { ground: 2, water: 1 },
  16: { ground: 3, water: 1 }, 17: { ground: 2, water: 2 }, 18: { ground: 3, water: 2 },
  19: { ground: 2, water: 2 }, 20: { ground: 3, water: 3 },
  21: { ground: 2, water: 1 }, 22: { ground: 2, water: 2 }, 23: { ground: 3, water: 1 },
  24: { ground: 2, water: 3 }, 25: { ground: 3, water: 2 }, 26: { ground: 3, water: 3 },
  27: { ground: 3, water: 2 }, 28: { ground: 3, water: 3 }, 29: { ground: 3, water: 3 },
  30: { ground: 3, water: 3 },
};

// 逐关微调：统一生成器负责兵力与生命基线，这里只保留小幅关卡特色差异。
// count 调兵力密度，hp 调整整波生命预算，boss 只影响压轴首领。
const LEVEL_TUNING: Record<number, { count?: number; hp?: number; boss?: number }> = {
  1: { count: 1.05, hp: 1.3 }, 2: { count: 1.0, hp: 1.25 }, 3: { count: 0.95, hp: 1.0 },
  4: { count: 1.05, hp: 1.3 }, 5: { count: 0.95, hp: 1.0 }, 6: { count: 1.0, hp: 1.35 },
  7: { count: 1.05, hp: 0.9 }, 8: { count: 1.0, hp: 0.75 }, 9: { count: 0.95, hp: 1.0 },
  10: { count: 1.05, hp: 0.95 }, 11: { count: 1.1, hp: 1.2 }, 12: { count: 1.0, hp: 0.95 },
  13: { count: 1.05, hp: 1.0 }, 14: { count: 1.0, hp: 1.6 }, 15: { count: 1.05, hp: 1.3 },
  16: { count: 1.1, hp: 1.0 }, 17: { count: 1.05, hp: 1.0 }, 18: { count: 0.95, hp: 0.9 },
  19: { count: 1.0, hp: 1.0 }, 20: { count: 1.05, hp: 1.0 }, 21: { count: 0.95, hp: 0.95 },
  22: { count: 1.0, hp: 0.8 }, 23: { count: 1.05, hp: 0.8 }, 24: { count: 1.1, hp: 1.0 },
  25: { count: 1.0, hp: 0.95 }, 26: { count: 1.05, hp: 0.95 }, 27: { count: 1.0, hp: 0.85 },
  28: { count: 1.05, hp: 1.0 }, 29: { count: 1.05, hp: 1.0 }, 30: { count: 1.1, hp: 0.95, boss: 1.1 },
};

const MIN_GROUP_COUNT = 5;
const MAX_GROUP_COUNT = 14;

// 波次生成器：保证三条递进曲线
//   1. 跨关卡：波次数量、兵种池、兵力总量随 level 增长，再叠加 difficultyScale 的生命放大
//   2. 关卡内：威胁上限随波次逐级放开，首波只有最弱兵种，压轴波覆盖本关全部兵种并附带首领
//   3. 编组规模：每波按总兵力预算分配给各兵种，每个普通编组至少 5 个敌人，不再出现 2~3 人的小队
function wavesFor(level: number): Wave[] {
  const waveCount = Math.min(12, 4 + Math.floor(level / 2));
  const pool = unlockedTypes(level);
  const laneInfo = LANES_PER_LEVEL[level] ?? { ground: 1, water: 0 };
  const tuning = LEVEL_TUNING[level] ?? {};
  const byKind = (kind: 'ground' | 'air' | 'water') =>
    pool.filter((t) => ENEMY_CONFIG[t].kind === kind)
      .sort((a, b) => THREAT[a] - THREAT[b] || INTRO[a] - INTRO[b]);
  const ground = byKind('ground');
  const air = byKind('air');
  const water = byKind('water');
  const lanes = [ground, air, water].filter((list) => list.length > 0);
  const sortedThreats = pool.map((t) => THREAT[t]).sort((a, b) => a - b);
  const seen = new Set<EnemyType>();
  const waves: Wave[] = [];

  for (let i = 0; i < waveCount; i++) {
    const boss = i === waveCount - 1;
    const progress = waveCount > 1 ? i / (waveCount - 1) : 1;
    // 本波威胁上限：从全池最弱逐级放开到最强（系数 1.3 让中段过渡更平缓）
    const capIdx = boss
      ? sortedThreats.length - 1
      : Math.min(sortedThreats.length - 1, Math.floor(progress * sortedThreats.length * 1.3));
    const threatCap = sortedThreats[capIdx];

    const selected: EnemyType[] = [];
    const add = (type?: EnemyType) => { if (type && !selected.includes(type)) selected.push(type); };

    // 每条通路的主力兵种：随波次从弱到强推进
    lanes.forEach((list, laneIdx) => {
      const candidates = list.filter((t) => THREAT[t] <= threatCap);
      if (candidates.length === 0) return;
      const pick = Math.min(candidates.length - 1, Math.floor(progress * candidates.length * 1.25 + laneIdx * 0.2));
      add(candidates[pick]);
    });

    // 第 3 波起补充低威胁步兵系护卫，维持兵力密度（首领波让位给首领）
    if (i >= 2 && !boss) {
      const escorts = ground.filter((t) => THREAT[t] <= 2.5);
      if (escorts.length) add(escorts[(i + Math.floor(level / 2)) % escorts.length]);
    }

    // 本关解锁的每种敌人都至少登场一次（不超过当前威胁上限）
    for (const type of pool) {
      if (selected.length >= 4) break;
      if (!seen.has(type) && THREAT[type] <= threatCap) add(type);
    }
    selected.forEach((type) => seen.add(type));

    // 总兵力按关卡/波次递增，再按编组数分配；不足时以每组 5 个为硬下限
    const waveBudget = Math.max(
      selected.length * MIN_GROUP_COUNT,
      Math.min(26, Math.round((6 + level / 4 + i * 0.9) * (tuning.count ?? 1))),
    );
    let remaining = waveBudget;
    const groups = selected.map((type, idx) => {
      const kind = ENEMY_CONFIG[type].kind;
      const lanesFor = kind === 'ground' ? laneInfo.ground : kind === 'water' ? laneInfo.water : 1;
      const slots = selected.length - idx;
      let count = idx === selected.length - 1
        ? remaining
        : Math.max(MIN_GROUP_COUNT, Math.round(remaining / slots));
      count = Math.max(MIN_GROUP_COUNT, Math.min(MAX_GROUP_COUNT, count));
      remaining -= count;
      const interval = type === 'ship' || type === 'hovercraft' || type === 'destroyer' ? 1.8
        : type === 'submarine' ? 1.5
        : type === 'strider' || type === 'mech' || type === 'bomber' ? 2.4
        : type === 'tank' ? 2
        : type === 'drone' ? 1.1 : 1.3;
      return g(type, count, interval, idx * 1.2, idx % Math.max(1, lanesFor), 1);
    });

    // 统一生命预算：人数提高后按整波总血量折算单体强度，避免后期变成血墙。
    // 首领不参与折算，仍按关底强化规则单独生成。
    const rawHp = groups.reduce((sum, item) => sum + item.count * ENEMY_CONFIG[item.type].hp, 0);
    const targetHp = (1400 + level * 90 + i * (60 + level * 6)) * (tuning.hp ?? 1);
    const baseScale = rawHp > 0 ? targetHp / (rawHp * difficultyScale(level)) : 1;
    const hpCap = level <= 6 ? 5 : 3;
    groups.forEach((item) => {
      const threat = THREAT[item.type];
      // 上限防止首波只有基础兵种时被预算公式放大成血墙
      item.hpScale = Math.min(hpCap, baseScale * (threat >= 8 ? 1.12 : threat <= 2.5 ? 0.92 : 1));
    });

    if (boss) {
      // 首领：本关最强兵种的巨型强化版，压轴登场
      const bossType = [...pool].sort((a, b) => THREAT[b] - THREAT[a])[0];
      const bossBaseHp = ENEMY_CONFIG[bossType].hp;
      // 首领血量随关卡放大，并设早期下限：避免直升机/无人机这类高威胁低血量兵种当首领时过脆
      const bossScale = Math.max(1.6 + level * 0.055, (160 + level * 24) / bossBaseHp) * (tuning.boss ?? 1);
      const lastSpawn = Math.max(...groups.map((item) => item.delay + (item.count - 1) * item.interval), 0);
      groups.push(g(bossType, 1, 1, lastSpawn + 1.4, 0, bossScale, true));
    }
    waves.push(w(...groups));
  }
  return waves;
}

const theme = (t: LevelTheme) => t;

export const LEVELS: LevelDef[] = [
  {
    id: 1, name: '前线哨所', desc: '草原前哨，S 形路线适合熟悉炮台射程。', gold: 160, lives: 20,
    theme: theme({ ground: '#36472d', path: '#756746', water: '#235d78', sky: '#1b2619', fog: '#1b2619', deco: 'trees', ambient: 1.05, sun: 1.15 }),
    ground: [[[0,7],[10,7],[10,6],[22,6],[22,7]]],
    water: [], waves: wavesFor(1),
  },
  {
    id: 2, name: '山谷回廊', desc: '岩壁山谷，长折线拉长敌人暴露时间。', gold: 190, lives: 20,
    theme: theme({ ground: '#424137', path: '#847352', water: '#22576f', sky: '#22231d', fog: '#22231d', deco: 'rocks', ambient: 1.0, sun: 1.2 }),
    ground: [[[0,7],[6,7],[6,3],[14,3],[14,11],[22,11],[22,7]]],
    water: [], waves: wavesFor(2),
  },
  {
    id: 3, name: '河畔防线', desc: '河网地带，地面与水路首次并行推进。', gold: 260, lives: 20,
    theme: theme({ ground: '#344c36', path: '#726346', water: '#1e6c8a', sky: '#182821', fog: '#182821', deco: 'reeds', ambient: 1.05, sun: 1.1 }),
    ground: [[[0,6],[6,6],[6,10],[13,10],[13,4],[20,4],[20,7],[22,7]]],
    water: [[[0,13],[22,13]]],
    waves: wavesFor(3),
  },
  {
    id: 4, name: '丛林绕行', desc: '密林回环，多层弯道与坦克威胁并存。', gold: 270, lives: 22,
    theme: theme({ ground: '#29452e', path: '#5f5339', water: '#1d6479', sky: '#14231a', fog: '#14231a', deco: 'forest', ambient: 1.15, sun: 0.95 }),
    ground: [[[0,7],[4,7],[4,3],[9,3],[9,12],[15,12],[15,5],[20,5],[20,10],[22,10],[22,7]]],
    water: [[[0,13],[8,13],[8,11],[16,11],[16,13],[22,13]]],
    waves: wavesFor(4),
  },
  {
    id: 5, name: '港口城市', desc: '港区街区，地面、水路、空中三线交汇。', gold: 280, lives: 22,
    theme: theme({ ground: '#414038', path: '#786d56', water: '#1c607c', sky: '#22262b', fog: '#22262b', deco: 'crates', ambient: 0.95, sun: 1.05 }),
    ground: [[[0,5],[5,5],[5,11],[10,11],[10,3],[15,3],[15,10],[20,10],[20,6],[22,6],[22,7]]],
    water: [[[0,13],[9,13],[9,10],[17,10],[17,13],[22,13]]],
    waves: wavesFor(5),
  },
  {
    id: 6, name: '铁路枢纽', desc: '交错轨道，高速折线考验火力覆盖。', gold: 290, lives: 22,
    theme: theme({ ground: '#454137', path: '#7c6b49', water: '#235c74', sky: '#23241e', fog: '#23241e', deco: 'rails', ambient: 1.0, sun: 1.15 }),
    ground: [[[0,8],[4,8],[4,2],[9,2],[9,12],[14,12],[14,5],[19,5],[19,13],[22,13],[22,7]]],
    water: [[[0,13],[6,13],[6,9],[12,9],[12,14],[18,14],[18,11],[22,11],[22,13]]],
    waves: wavesFor(6),
  },
  {
    id: 7, name: '分岔河口', desc: '双地面路线加水路，敌人从三个方向推进。', gold: 300, lives: 24,
    theme: theme({ ground: '#384e3a', path: '#746647', water: '#206a84', sky: '#1a2a25', fog: '#1a2a25', deco: 'reeds', ambient: 1.05, sun: 1.05 }),
    ground: [[[0,3],[5,3],[5,9],[10,9],[10,2],[15,2],[15,10],[20,10],[20,7],[22,7]],[[0,11],[5,11],[5,5],[10,5],[10,13],[16,13],[16,7],[22,7]]],
    water: [[[0,13],[8,13],[8,10],[14,10],[14,13],[22,13]]],
    waves: wavesFor(7),
  },
  {
    id: 8, name: '夜间突袭', desc: '夜色长蛇阵，视野与火力分配同样重要。', gold: 310, lives: 24,
    theme: theme({ ground: '#2b3a33', path: '#696349', water: '#20566e', sky: '#111a1f', fog: '#111a1f', deco: 'rocks', ambient: 0.72, sun: 0.68, night: true }),
    ground: [[[0,7],[3,7],[3,13],[8,13],[8,3],[13,3],[13,12],[18,12],[18,4],[21,4],[21,7],[22,7]]],
    water: [[[0,12],[6,12],[6,9],[12,9],[12,12],[18,12],[18,14],[22,14],[22,13]]],
    waves: wavesFor(8),
  },
  {
    id: 9, name: '要塞外围', desc: '石砌要塞迷宫，首领级单位压轴登场。', gold: 320, lives: 24,
    theme: theme({ ground: '#413b33', path: '#806e4c', water: '#1e5b72', sky: '#26221d', fog: '#26221d', deco: 'ruins', ambient: 0.95, sun: 1.1 }),
    ground: [[[0,6],[3,6],[3,2],[7,2],[7,11],[12,11],[12,3],[16,3],[16,12],[20,12],[20,5],[22,5],[22,7]]],
    water: [[[0,13],[9,13],[9,10],[15,10],[15,13],[20,13],[20,12],[22,12],[22,13]]],
    waves: wavesFor(9),
  },
  {
    id: 10, name: '最终防线', desc: '三线并行决战，全部兵种与首领混编。', gold: 340, lives: 26,
    theme: theme({ ground: '#46382f', path: '#8c6c47', water: '#225f7d', sky: '#2b1d19', fog: '#2b1d19', deco: 'ruins', ambient: 1.0, sun: 1.25 }),
    ground: [[[0,2],[4,2],[4,8],[9,8],[9,1],[14,1],[14,9],[19,9],[19,6],[22,6],[22,7]],[[0,12],[4,12],[4,6],[8,6],[8,14],[13,14],[13,7],[18,7],[18,11],[22,11],[22,7]]],
    water: [[[0,13],[6,13],[6,10],[11,10],[11,14],[17,14],[17,12],[22,12],[22,13]]],
    waves: wavesFor(10),
  },
  {
    id: 11, name: '荒漠前线', desc: '沙海双线，机甲首次登场。', gold: 360, lives: 26,
    theme: theme({ ground: '#5a4a33', path: '#8c7348', water: '#2a6a80', sky: '#3a2a1c', fog: '#3a2a1c', deco: 'desert', ambient: 1.15, sun: 1.3 }),
    ground: [[[0,4],[5,4],[5,10],[10,10],[10,2],[15,2],[15,9],[20,9],[20,6],[22,6],[22,7]],[[0,12],[4,12],[4,6],[9,6],[9,13],[14,13],[14,8],[19,8],[19,12],[22,12],[22,7]]],
    water: [], waves: wavesFor(11),
  },
  {
    id: 12, name: '密林深处', desc: '密林与溪流，无人机群开始骚扰。', gold: 380, lives: 26,
    theme: theme({ ground: '#2e4a33', path: '#67583c', water: '#1f6a7e', sky: '#16271d', fog: '#16271d', deco: 'forest', ambient: 1.1, sun: 1.0 }),
    ground: [[[0,3],[4,3],[4,9],[9,9],[9,2],[14,2],[14,10],[19,10],[19,6],[22,6],[22,7]],[[0,11],[5,11],[5,5],[10,5],[10,13],[16,13],[16,8],[21,8],[21,11],[22,11],[22,7]]],
    water: [[[0,13],[7,13],[7,10],[13,10],[13,13],[19,13],[22,13]]],
    waves: wavesFor(12),
  },
  {
    id: 13, name: '滨海新城', desc: '城市街区，气垫船沿水道突进。', gold: 400, lives: 28,
    theme: theme({ ground: '#484947', path: '#7d7768', water: '#226884', sky: '#2b3138', fog: '#2b3138', deco: 'city', ambient: 1.0, sun: 1.05 }),
    ground: [[[0,4],[5,4],[5,11],[10,11],[10,3],[15,3],[15,10],[20,10],[20,7],[22,7]],[[0,12],[4,12],[4,6],[8,6],[8,13],[13,13],[13,7],[18,7],[18,11],[22,11],[22,7]]],
    water: [[[0,13],[6,13],[6,11],[10,11],[10,14],[15,14],[15,12],[22,12],[22,13]],[[0,12],[3,12],[3,9],[9,9],[9,13],[14,13],[14,11],[22,11],[22,13]]],
    waves: wavesFor(13),
  },
  {
    id: 14, name: '深水航道', desc: '三条水道并行，舰船与气垫船混合推进。', gold: 420, lives: 28,
    theme: theme({ ground: '#33505a', path: '#6d745f', water: '#1b78a0', sky: '#17303e', fog: '#17303e', deco: 'reeds', ambient: 1.05, sun: 1.1 }),
    ground: [[[0,7],[4,7],[4,13],[9,13],[9,4],[14,4],[14,12],[19,12],[19,7],[22,7]]],
    water: [[[0,13],[7,13],[7,10],[12,10],[12,14],[18,14],[18,12],[22,12],[22,13]],[[0,12],[4,12],[4,9],[9,9],[9,14],[14,14],[14,11],[22,11],[22,13]],[[0,11],[3,11],[3,8],[8,8],[8,12],[13,12],[13,10],[22,10],[22,13]]],
    waves: wavesFor(14),
  },
  {
    id: 15, name: '峡谷要塞', desc: '狭长峡谷，电磁轨道炮的理想战场。', gold: 460, lives: 36,
    theme: theme({ ground: '#514433', path: '#927449', water: '#215f73', sky: '#2e2018', fog: '#2e2018', deco: 'rocks', ambient: 1.0, sun: 1.25 }),
    ground: [[[0,2],[4,2],[4,8],[9,8],[9,1],[14,1],[14,7],[19,7],[19,3],[22,3],[22,7]],[[0,12],[4,12],[4,5],[9,5],[9,14],[14,14],[14,8],[19,8],[19,12],[22,12],[22,7]]],
    water: [[[0,13],[6,13],[6,8],[12,8],[12,14],[18,14],[18,10],[22,10],[22,13]]],
    waves: wavesFor(15),
  },
  {
    id: 16, name: '极寒边境', desc: '雪原三线，步行者踏雪而来。', gold: 460, lives: 28,
    theme: theme({ ground: '#6b7b7d', path: '#a39c86', water: '#3d7f96', sky: '#3b4a55', fog: '#3b4a55', deco: 'snow', ambient: 1.2, sun: 1.0 }),
    ground: [[[0,2],[4,2],[4,7],[9,7],[9,1],[14,1],[14,8],[19,8],[19,5],[22,5],[22,7]],[[0,8],[4,8],[4,12],[9,12],[9,6],[14,6],[14,13],[19,13],[19,9],[22,9],[22,7]],[[0,13],[3,13],[3,6],[8,6],[8,14],[13,14],[13,7],[18,7],[18,11],[22,11],[22,7]]],
    water: [[[0,14],[6,14],[6,11],[12,11],[12,14],[18,14],[18,12],[22,12],[22,13]]],
    waves: wavesFor(16),
  },
  {
    id: 17, name: '陨石荒原', desc: '陨坑密布，机械与空中单位混编。', gold: 480, lives: 30,
    theme: theme({ ground: '#4a3f3a', path: '#8a6d50', water: '#2a6076', sky: '#30211d', fog: '#30211d', deco: 'space', ambient: 0.95, sun: 1.1 }),
    ground: [[[0,3],[5,3],[5,9],[10,9],[10,2],[15,2],[15,10],[20,10],[20,6],[22,6],[22,7]],[[0,11],[5,11],[5,5],[10,5],[10,13],[16,13],[16,8],[21,8],[21,12],[22,12],[22,7]]],
    water: [[[0,13],[5,13],[5,11],[10,11],[10,14],[16,14],[16,12],[22,12],[22,13]],[[0,12],[4,12],[4,8],[9,8],[9,13],[14,13],[14,10],[22,10],[22,13]]],
    waves: wavesFor(17),
  },
  {
    id: 18, name: '轨道空间站', desc: '未来战场，无人机与步行者高密度来袭。', gold: 500, lives: 30,
    theme: theme({ ground: '#3d4150', path: '#7b7f92', water: '#2c6f9a', sky: '#1c2133', fog: '#1c2133', deco: 'space', ambient: 0.95, sun: 1.05 }),
    ground: [[[0,2],[4,2],[4,6],[9,6],[9,1],[14,1],[14,9],[19,9],[19,4],[22,4],[22,7]],[[0,8],[4,8],[4,12],[9,12],[9,5],[14,5],[14,13],[19,13],[19,9],[22,9],[22,7]],[[0,13],[3,13],[3,5],[8,5],[8,14],[13,14],[13,6],[18,6],[18,12],[22,12],[22,7]]],
    water: [[[0,14],[6,14],[6,12],[12,12],[12,14],[18,14],[18,11],[22,11],[22,13]],[[0,12],[3,12],[3,8],[9,8],[9,13],[14,13],[14,10],[22,10],[22,13]]],
    waves: wavesFor(18),
  },
  {
    id: 19, name: '星门守卫', desc: '星门前哨，首领级步行者压轴。', gold: 520, lives: 30,
    theme: theme({ ground: '#423a4f', path: '#8b7896', water: '#356f9c', sky: '#241d33', fog: '#241d33', deco: 'space', ambient: 1.0, sun: 1.15 }),
    ground: [[[0,3],[4,3],[4,10],[9,10],[9,2],[14,2],[14,9],[19,9],[19,4],[22,4],[22,7]],[[0,12],[4,12],[4,5],[9,5],[9,14],[14,14],[14,7],[19,7],[19,12],[22,12],[22,7]]],
    water: [[[0,13],[5,13],[5,9],[11,9],[11,14],[17,14],[17,11],[22,11],[22,13]],[[0,14],[4,14],[4,10],[10,10],[10,13],[16,13],[16,12],[22,12],[22,13]]],
    waves: wavesFor(19),
  },
  {
    id: 20, name: '终极防线', desc: '三地面三水道、全兵种首领混编的最终决战。', gold: 540, lives: 32,
    theme: theme({ ground: '#4a2f3a', path: '#9a6f57', water: '#3a7ba6', sky: '#341824', fog: '#341824', deco: 'space', ambient: 1.05, sun: 1.3 }),
    ground: [[[0,2],[4,2],[4,8],[9,8],[9,1],[14,1],[14,9],[19,9],[19,5],[22,5],[22,7]],[[0,8],[4,8],[4,13],[9,13],[9,4],[14,4],[14,12],[19,12],[19,10],[22,10],[22,7]],[[0,13],[4,13],[4,6],[9,6],[9,14],[14,14],[14,8],[19,8],[19,11],[22,11],[22,7]]],
    water: [[[0,14],[7,14],[7,11],[13,11],[13,14],[19,14],[19,12],[22,12],[22,13]],[[0,12],[3,12],[3,9],[9,9],[9,13],[14,13],[14,10],[22,10],[22,13]],[[0,11],[5,11],[5,8],[11,8],[11,12],[17,12],[17,10],[22,10],[22,13]]],
    waves: wavesFor(20),
  },
  {
    id: 21, name: '轨道前哨', desc: '废弃要塞外缘，双地面与水路交错推进。', gold: 560, lives: 32,
    theme: theme({ ground: '#47504a', path: '#8b8470', water: '#2c7895', sky: '#26302e', fog: '#26302e', deco: 'ruins', ambient: 1.0, sun: 1.1 }),
    ground: [[[0,4],[4,4],[4,10],[9,10],[9,3],[14,3],[14,11],[19,11],[19,6],[22,6],[22,7]],[[0,11],[3,11],[3,5],[8,5],[8,12],[13,12],[13,4],[18,4],[18,9],[22,9],[22,7]]],
    water: [[[0,13],[6,13],[6,10],[12,10],[12,14],[18,14],[18,12],[22,12],[22,13]]],
    waves: wavesFor(21),
  },
  {
    id: 22, name: '霓虹街区', desc: '立体城市战场，双水道迫使火力分组覆盖。', gold: 900, lives: 70,
    theme: theme({ ground: '#3f4551', path: '#7d8390', water: '#2c74a0', sky: '#222838', fog: '#222838', deco: 'city', ambient: 1.0, sun: 1.05, night: true }),
    ground: [[[0,1],[5,1],[5,7],[10,7],[10,13],[15,13],[15,4],[20,4],[20,8],[22,8],[22,7]],[[0,9],[3,9],[3,3],[8,3],[8,11],[13,11],[13,2],[18,2],[18,12],[22,12],[22,7]]],
    water: [[[0,14],[5,14],[5,11],[11,11],[11,13],[17,13],[17,9],[22,9],[22,13]],[[0,12],[4,12],[4,10],[10,10],[10,14],[16,14],[16,12],[22,12],[22,13]]],
    waves: wavesFor(22),
  },
  {
    id: 23, name: '赤沙回廊', desc: '三段地面长廊，穿甲火力成为突破关键。', gold: 700, lives: 38,
    theme: theme({ ground: '#634d33', path: '#a1814e', water: '#39788a', sky: '#402c1c', fog: '#402c1c', deco: 'desert', ambient: 1.15, sun: 1.3 }),
    ground: [[[0,1],[3,1],[3,6],[7,6],[7,13],[12,13],[12,3],[17,3],[17,9],[22,9],[22,7]],[[0,6],[5,6],[5,11],[10,11],[10,4],[15,4],[15,12],[20,12],[20,8],[22,8],[22,7]],[[0,14],[4,14],[4,9],[9,9],[9,2],[14,2],[14,14],[19,14],[19,11],[22,11],[22,7]]],
    water: [[[0,13],[7,13],[7,10],[13,10],[13,14],[19,14],[19,12],[22,12],[22,13]]],
    waves: wavesFor(23),
  },
  {
    id: 24, name: '深泽矩阵', desc: '三水道环绕双地面，水雷与岸防协同布防。', gold: 590, lives: 34,
    theme: theme({ ground: '#2e5146', path: '#658170', water: '#1e83a8', sky: '#16352f', fog: '#16352f', deco: 'reeds', ambient: 1.05, sun: 1.0 }),
    ground: [[[0,2],[6,2],[6,8],[11,8],[11,1],[16,1],[16,10],[21,10],[21,5],[22,5],[22,7]],[[0,11],[4,11],[4,4],[9,4],[9,14],[14,14],[14,6],[19,6],[19,12],[22,12],[22,7]]],
    water: [[[0,14],[5,14],[5,12],[10,12],[10,14],[16,14],[16,10],[22,10],[22,13]],[[0,13],[3,13],[3,10],[8,10],[8,14],[13,14],[13,9],[22,9],[22,13]],[[0,11],[6,11],[6,7],[11,7],[11,13],[17,13],[17,8],[22,8],[22,13]]],
    waves: wavesFor(24),
  },
  {
    id: 25, name: '裂岩要塞', desc: '岩层三重折线，机甲与舰队混编压境。', gold: 600, lives: 34,
    theme: theme({ ground: '#4c4a41', path: '#8b8268', water: '#2a718b', sky: '#29291f', fog: '#29291f', deco: 'rocks', ambient: 1.0, sun: 1.15 }),
    ground: [[[0,1],[4,1],[4,9],[9,9],[9,3],[14,3],[14,12],[19,12],[19,4],[22,4],[22,7]],[[0,5],[5,5],[5,13],[10,13],[10,6],[15,6],[15,14],[20,14],[20,10],[22,10],[22,7]],[[0,14],[3,14],[3,8],[8,8],[8,1],[13,1],[13,11],[18,11],[18,13],[22,13],[22,7]]],
    water: [[[0,13],[5,13],[5,10],[11,10],[11,14],[17,14],[17,11],[22,11],[22,13]],[[0,12],[4,12],[4,7],[9,7],[9,11],[14,11],[14,13],[22,13]]],
    waves: wavesFor(25),
  },
  {
    id: 26, name: '极夜封锁', desc: '雪原夜战，三地面三水道同时施压。', gold: 650, lives: 42,
    theme: theme({ ground: '#66787a', path: '#9ea795', water: '#4086a0', sky: '#2d3b48', fog: '#2d3b48', deco: 'snow', ambient: 0.85, sun: 0.8, night: true }),
    ground: [[[0,3],[3,3],[3,10],[8,10],[8,2],[13,2],[13,11],[18,11],[18,6],[22,6],[22,7]],[[0,9],[5,9],[5,14],[10,14],[10,5],[15,5],[15,13],[20,13],[20,8],[22,8],[22,7]],[[0,14],[4,14],[4,7],[9,7],[9,13],[14,13],[14,1],[19,1],[19,12],[22,12],[22,7]]],
    water: [[[0,14],[6,14],[6,12],[12,12],[12,14],[18,14],[18,10],[22,10],[22,13]],[[0,13],[4,13],[4,9],[9,9],[9,14],[14,14],[14,8],[22,8],[22,13]],[[0,12],[5,12],[5,8],[11,8],[11,13],[17,13],[17,11],[22,11],[22,13]]],
    waves: wavesFor(26),
  },
  {
    id: 27, name: '雨林枢纽', desc: '密林深处，多线穿插考验区域火力覆盖。', gold: 850, lives: 60,
    theme: theme({ ground: '#315044', path: '#71836a', water: '#247a95', sky: '#1a3329', fog: '#1a3329', deco: 'forest', ambient: 1.1, sun: 0.95 }),
    ground: [[[0,3],[5,3],[5,10],[10,10],[10,2],[15,2],[15,11],[20,11],[20,6],[22,6],[22,7]],[[0,9],[4,9],[4,13],[9,13],[9,5],[14,5],[14,12],[19,12],[19,8],[22,8],[22,7]],[[0,14],[3,14],[3,7],[8,7],[8,13],[13,13],[13,6],[18,6],[18,10],[22,10],[22,7]]],
    water: [[[0,12],[6,12],[6,9],[12,9],[12,14],[18,14],[18,12],[22,12],[22,13]],[[0,11],[4,11],[4,8],[9,8],[9,13],[15,13],[15,10],[22,10],[22,13]]],
    waves: wavesFor(27),
  },
  {
    id: 28, name: '引力环带', desc: '空间站外围，环形折线拉长敌人暴露时间。', gold: 630, lives: 36,
    theme: theme({ ground: '#3c4252', path: '#7f8698', water: '#317ca8', sky: '#1c2338', fog: '#1c2338', deco: 'space', ambient: 0.95, sun: 1.0 }),
    ground: [[[0,2],[5,2],[5,8],[10,8],[10,1],[15,1],[15,9],[20,9],[20,5],[22,5],[22,7]],[[0,7],[3,7],[3,13],[8,13],[8,4],[13,4],[13,14],[18,14],[18,10],[22,10],[22,7]],[[0,13],[5,13],[5,6],[10,6],[10,14],[15,14],[15,3],[20,3],[20,12],[22,12],[22,7]]],
    water: [[[0,14],[6,14],[6,10],[11,10],[11,13],[16,13],[16,9],[22,9],[22,13]],[[0,12],[4,12],[4,8],[9,8],[9,14],[14,14],[14,11],[22,11],[22,13]],[[0,11],[3,11],[3,9],[7,9],[7,12],[12,12],[12,10],[22,10],[22,13]]],
    waves: wavesFor(28),
  },
  {
    id: 29, name: '量子边境', desc: '星门内侧，重装集群与高速舰队同步突入。', gold: 640, lives: 38,
    theme: theme({ ground: '#41394f', path: '#8b7998', water: '#397da8', sky: '#241b35', fog: '#241b35', deco: 'space', ambient: 0.9, sun: 1.1, night: true }),
    ground: [[[0,4],[4,4],[4,11],[9,11],[9,3],[14,3],[14,10],[19,10],[19,6],[22,6],[22,7]],[[0,11],[5,11],[5,5],[10,5],[10,14],[15,14],[15,8],[20,8],[20,13],[22,13],[22,7]],[[0,14],[3,14],[3,8],[8,8],[8,2],[13,2],[13,13],[18,13],[18,9],[22,9],[22,7]]],
    water: [[[0,14],[5,14],[5,11],[10,11],[10,14],[16,14],[16,12],[22,12],[22,13]],[[0,13],[3,13],[3,9],[8,9],[8,14],[13,14],[13,10],[22,10],[22,13]],[[0,12],[4,12],[4,7],[9,7],[9,13],[15,13],[15,8],[22,8],[22,13]]],
    waves: wavesFor(29),
  },
  {
    id: 30, name: '终焉防线', desc: '最终决战，全部路线、全部兵种与强化首领齐至。', gold: 650, lives: 38,
    theme: theme({ ground: '#4b303c', path: '#9c7059', water: '#3f82ad', sky: '#351924', fog: '#351924', deco: 'space', ambient: 1.05, sun: 1.3, night: true }),
    ground: [[[0,1],[5,1],[5,9],[10,9],[10,2],[15,2],[15,12],[20,12],[20,4],[22,4],[22,7]],[[0,6],[4,6],[4,13],[9,13],[9,4],[14,4],[14,11],[19,11],[19,8],[22,8],[22,7]],[[0,14],[3,14],[3,6],[8,6],[8,1],[13,1],[13,14],[18,14],[18,10],[22,10],[22,7]]],
    water: [[[0,14],[7,14],[7,11],[12,11],[12,14],[18,14],[18,9],[22,9],[22,13]],[[0,13],[4,13],[4,10],[10,10],[10,14],[16,14],[16,8],[22,8],[22,13]],[[0,12],[6,12],[6,8],[11,8],[11,13],[17,13],[17,10],[22,10],[22,13]]],
    waves: wavesFor(30),
  },
];
