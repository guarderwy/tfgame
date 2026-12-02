import { ENEMY_CONFIG } from './config';
import { LEVELS } from './levels';
import type { EnemyType, LevelDef, PathKind, SpawnGroup, Wave } from './types';

/** 测试关卡的可配置项：所有数值均可在界面中直接修改并即时生效 */
export interface TestLevelConfig {
  enemyTypes: EnemyType[];
  gold: number;
  goldInfinite: boolean;
  lives: number;
  livesInfinite: boolean;
  troopInfinite: boolean;
  count: number;
  waves: number;
  hpScale: number;
  randomBase: boolean;
  seed: number;
}

export const ENEMY_ORDER: EnemyType[] = [
  'infantry', 'truck', 'tank', 'mech', 'strider',
  'plane', 'drone', 'helicopter', 'bomber',
  'ship', 'hovercraft', 'submarine', 'destroyer',
];

export const DEFAULT_TEST_CONFIG: TestLevelConfig = {
  enemyTypes: ['infantry', 'truck', 'plane'],
  gold: 800,
  goldInfinite: false,
  lives: 40,
  livesInfinite: false,
  troopInfinite: false,
  count: 10,
  waves: 6,
  hpScale: 1,
  randomBase: false,
  seed: 1,
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const finite = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) : fallback;

/** 读取本地配置时逐项校验，避免旧版/损坏的存档带入非法值 */
export function normalizeTestConfig(value: unknown): TestLevelConfig {
  const raw = value && typeof value === 'object' ? value as Partial<TestLevelConfig> : {};
  const types = Array.isArray(raw.enemyTypes)
    ? ENEMY_ORDER.filter((t) => raw.enemyTypes!.includes(t))
    : [...DEFAULT_TEST_CONFIG.enemyTypes];
  return {
    enemyTypes: types,
    gold: finite(raw.gold, DEFAULT_TEST_CONFIG.gold, 0, 999999),
    goldInfinite: raw.goldInfinite === true,
    lives: finite(raw.lives, DEFAULT_TEST_CONFIG.lives, 1, 9999),
    livesInfinite: raw.livesInfinite === true,
    troopInfinite: raw.troopInfinite === true,
    count: finite(raw.count, DEFAULT_TEST_CONFIG.count, 1, 40),
    waves: finite(raw.waves, DEFAULT_TEST_CONFIG.waves, 1, 30),
    hpScale: typeof raw.hpScale === 'number' && Number.isFinite(raw.hpScale)
      ? clamp(Math.round(raw.hpScale * 10) / 10, 0.1, 20)
      : DEFAULT_TEST_CONFIG.hpScale,
    randomBase: raw.randomBase === true,
    seed: finite(raw.seed, DEFAULT_TEST_CONFIG.seed, 1, 2147483647),
  };
}

export function loadTestConfig(): TestLevelConfig {
  try {
    return normalizeTestConfig(JSON.parse(localStorage.getItem('tfgame:testConfig') ?? 'null'));
  } catch {
    return { ...DEFAULT_TEST_CONFIG, enemyTypes: [...DEFAULT_TEST_CONFIG.enemyTypes] };
  }
}

export function saveTestConfig(config: TestLevelConfig) {
  try {
    localStorage.setItem('tfgame:testConfig', JSON.stringify(config));
  } catch { /* 忽略隐私模式限制 */ }
}

/** 可复现的伪随机序列：同一 seed 的测试关卡布局/主题/基地生命保持一致 */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function spawnInterval(type: EnemyType): number {
  if (type === 'ship') return 2.5;
  if (type === 'destroyer') return 2.6;
  if (type === 'hovercraft') return 1.4;
  if (type === 'submarine') return 1.5;
  if (type === 'strider' || type === 'mech' || type === 'bomber') return 2.4;
  if (type === 'tank') return 2;
  if (type === 'drone') return 1.1;
  return 1.3;
}

export function randomizeTestConfig(current: TestLevelConfig): TestLevelConfig {
  const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];
  const shuffled = [...ENEMY_ORDER].sort(() => Math.random() - 0.5);
  return {
    ...current,
    enemyTypes: shuffled.slice(0, 2 + Math.floor(Math.random() * 5)),
    gold: pick([100, 300, 500, 800, 1200, 2000, 5000]),
    lives: 10 + Math.floor(Math.random() * 100),
    count: 4 + Math.floor(Math.random() * 25),
    waves: 3 + Math.floor(Math.random() * 10),
    hpScale: Math.round((0.5 + Math.random() * 2.5) * 10) / 10,
    randomBase: true,
    seed: 1 + Math.floor(Math.random() * 2147483646),
  };
}

export function testConfigSummary(config: TestLevelConfig): string {
  const names = config.enemyTypes.length
    ? config.enemyTypes.map((t) => ENEMY_CONFIG[t].name).join('、')
    : '未选择（默认步兵）';
  const gold = config.goldInfinite ? '∞' : String(config.gold);
  const lives = config.livesInfinite ? '∞' : config.randomBase ? '随机' : String(config.lives);
  return `出兵 ${names} · 每波 ${config.count} × ${config.waves} 波 · 金币 ${gold} · 基地 ${lives} · 生命 ×${config.hpScale}${config.troopInfinite ? ' · 无限兵力' : ''}`;
}

/** 按配置构造测试关卡：路线/主题来自现有关卡模板，波次完全由配置决定 */
export function createTestLevel(config: TestLevelConfig): LevelDef {
  const cfg = normalizeTestConfig(config);
  const random = rng(cfg.seed);
  const types = cfg.enemyTypes.length ? cfg.enemyTypes : ['infantry' as EnemyType];
  const wantsWater = types.some((t) => ENEMY_CONFIG[t].kind === 'water');
  const templates = wantsWater ? LEVELS.filter((l) => l.water.length > 0) : LEVELS;
  const template = templates[Math.floor(random() * templates.length)] ?? LEVELS[0];
  const themeSource = cfg.randomBase ? LEVELS[Math.floor(random() * LEVELS.length)] : LEVELS[0];
  const lives = cfg.randomBase ? 12 + Math.floor(random() * 90) : cfg.lives;

  const groundLanes = Math.max(1, template.ground.length);
  const waterLanes = Math.max(1, template.water.length);

  /** 同一兵种类别内按类型排队：出完一批再隔 1~2 秒出下一批；海/陆/空之间互不等待 */
  const buildGroups = (): SpawnGroup[] => {
    const groups: SpawnGroup[] = [];
    const nextAt: Record<PathKind, number> = { ground: 0, water: 0, air: 0 };
    const kindIndex: Record<PathKind, number> = { ground: 0, water: 0, air: 0 };
    types.forEach((type) => {
      const kind = ENEMY_CONFIG[type].kind;
      const interval = spawnInterval(type);
      const gap = kindIndex[kind] > 0 ? Math.round((1 + random()) * 10) / 10 : 0;
      const delay = nextAt[kind] + gap;
      const laneCount = kind === 'ground' ? groundLanes : kind === 'water' ? waterLanes : 1;
      groups.push({
        type,
        count: cfg.count,
        interval,
        delay,
        lane: kindIndex[kind] % laneCount,
        hpScale: cfg.hpScale,
      });
      nextAt[kind] = delay + Math.max(0, cfg.count - 1) * interval;
      kindIndex[kind]++;
    });
    return groups;
  };

  const waves: Wave[] = [];
  for (let i = 0; i < cfg.waves; i++) waves.push({ groups: buildGroups() });

  return {
    id: 0,
    name: '测试关卡',
    desc: testConfigSummary(cfg),
    theme: { ...themeSource.theme },
    ground: template.ground.map((path) => path.map((point) => [...point])),
    water: template.water.map((path) => path.map((point) => [...point])),
    waves,
    gold: cfg.goldInfinite ? 999999 : cfg.gold,
    lives: cfg.livesInfinite ? 999999 : lives,
  };
}
