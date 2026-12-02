import {
  BASE_TILE, COLS, difficultyScale, DIFFICULTY_TUNING, ENEMY_CONFIG, HEIGHT, MAX_LEVEL, ROWS, SELL_REFUND,
  normalizeDifficulty, TARGET_MODE_LABEL, TARGET_MODES, TILE, TOWER_CONFIG, TOWER_ORDER, TOWER_UNLOCK, UPGRADE_FACTOR, isTowerUnlocked,
  WAVE_BREAK_BONUS, WAVE_BREAK_SECONDS, WAVE_CLEAR_BONUS_BASE,
  WAVE_CLEAR_BONUS_PER_LEVEL, WIDTH, queueGap, starsFor, tileToPixel, towerTargetsKind,
} from './config';
import { LEVELS } from './levels';
import { Renderer3D } from './renderer3d';
import type { GraphicsQuality } from './renderer3d';
import type { Difficulty } from './config';
import { AudioKit } from './audio';
import type { Enemy, Effect, NavalMine, Particle, PathData, Projectile, SpawnTask, Tower } from './gameTypes';
import type { EnemyType, LevelDef, Point, SpawnGroup, TargetMode, TowerType, WeatherKind } from './types';
import {
  createTestLevel, DEFAULT_TEST_CONFIG, ENEMY_ORDER, loadTestConfig, normalizeTestConfig,
  randomizeTestConfig, saveTestConfig, testConfigSummary,
} from './testLevel';
import type { TestLevelConfig } from './testLevel';

const $ = (id: string) => document.getElementById(id)!;

/** 触屏/移动设备检测：主输入为手指（coarse pointer）即视为触屏 */
const isTouchDevice = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

const WEATHER_LABELS: Record<WeatherKind, string> = {
  snow: '飘雪', rain: '细雨', sandstorm: '沙暴', thunderstorm: '雷暴', fireflies: '萤火虫', fog: '浓雾',
  hail: '冰雹', aurora: '极光', ash: '火山灰', acidrain: '酸雨', meteor: '陨石雨',
};

const icon = (body: string) => `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const UNIT_ICONS: Record<string, string> = {
  machinegun: icon('<rect x="18" y="43" width="28" height="11" rx="3"/><path d="M26 43V32h10v11"/><rect x="35" y="25" width="21" height="5" rx="2"/><rect x="35" y="33" width="21" height="5" rx="2"/>'),
  howitzer: icon('<rect x="12" y="44" width="40" height="10" rx="3"/><circle cx="21" cy="49" r="3.5"/><circle cx="43" cy="49" r="3.5"/><path d="M28 44L45 20"/><rect x="41" y="14" width="11" height="9" rx="2" transform="rotate(-35 46.5 18.5)"/>'),
  aa: icon('<rect x="18" y="44" width="28" height="10" rx="3"/><path d="M32 44L45 16"/><rect x="41" y="10" width="10" height="9" rx="2" transform="rotate(-22 46 14.5)"/><path d="M22 44V34h9"/>'),
  coastal: icon('<rect x="10" y="44" width="44" height="10" rx="3"/><path d="M24 44L46 22"/><rect x="42" y="15" width="14" height="9" rx="2"/><path d="M14 44V30h11"/>'),
  laser: icon('<rect x="16" y="43" width="32" height="11" rx="3"/><rect x="28" y="29" width="11" height="14" rx="2"/><path d="M39 36h12"/><path d="M56 36l-7-4v8z" fill="currentColor" stroke="none"/>'),
  flak: icon('<rect x="16" y="44" width="32" height="10" rx="3"/><path d="M27 44l9-20M35 44l7-18"/><circle cx="47" cy="17" r="7" stroke-dasharray="3 3"/>'),
  railgun: icon('<rect x="12" y="44" width="36" height="10" rx="3"/><rect x="24" y="32" width="32" height="4" rx="1"/><rect x="24" y="40" width="32" height="4" rx="1"/><path d="M30 36v4M38 36v4M46 36v4"/><path d="M58 34l5 4-5 4"/>'),
  tesla: icon('<path d="M23 54h18l-4-24H27z"/><path d="M32 30V18"/><circle cx="32" cy="14" r="4"/><path d="M26 12l-6-6M38 12l6-6M32 10V3"/>'),
  mine: icon('<rect x="10" y="42" width="44" height="11" rx="3"/><rect x="20" y="30" width="24" height="12" rx="2"/><path d="M32 30V14h16"/><circle cx="50" cy="14" r="5"/><path d="M8 56c6-3 12-3 18 0s12 3 18 0 12-3 14 0"/><circle cx="50" cy="14" r="2" fill="currentColor" stroke="none"/>'),
  infantry: icon('<circle cx="32" cy="17" r="7"/><path d="M32 24v19M22 31l10 5 10-5M26 43l-4 12M38 43l4 12"/>'),
  truck: icon('<rect x="8" y="30" width="32" height="17" rx="3"/><path d="M40 35h9l7 8v4H40z"/><circle cx="19" cy="49" r="4.5"/><circle cx="45" cy="49" r="4.5"/><path d="M14 35h18"/>'),
  tank: icon('<rect x="7" y="38" width="50" height="12" rx="6"/><circle cx="18" cy="44" r="3"/><circle cx="32" cy="44" r="3"/><circle cx="46" cy="44" r="3"/><path d="M19 38l4-12h18l4 12"/><path d="M32 26V14h16"/>'),
  plane: icon('<path d="M32 7l4 20 22 8v5l-22-3-2 11 6 4v3l-8-2-8 2v-3l6-4-2-11-22 3v-5l22-8z"/>'),
  ship: icon('<path d="M7 37h50l-9 15H16z"/><path d="M20 37V23h24v14"/><path d="M28 23V15h8v8"/><path d="M12 55h40"/>'),
  mech: icon('<rect x="22" y="13" width="20" height="14" rx="3"/><path d="M18 27h28l4 16H40l-2-9H26l-2 9H14z"/><path d="M24 43l-4 12M40 43l4 12"/><path d="M28 20h2M34 20h2"/>'),
  drone: icon('<rect x="26" y="26" width="12" height="10" rx="3"/><path d="M26 30H13M38 30h13M32 26V14"/><circle cx="11" cy="30" r="5"/><circle cx="53" cy="30" r="5"/><circle cx="32" cy="12" r="4"/>'),
  hovercraft: icon('<path d="M9 33h46l-7 12H16z"/><path d="M22 33V21h20v12"/><path d="M12 50c8 4 32 4 40 0"/><path d="M20 17h24"/>'),
  strider: icon('<path d="M32 9l12 12-4 19H24l-4-19z"/><path d="M24 40l-10 15M40 40l10 15M32 40v15"/><circle cx="32" cy="22" r="4"/>'),
  bomber: icon('<path d="M32 6l3 18 24 10v5l-24-4-2 14 7 5v3l-8-2-8 2v-3l7-5-2-14-24 4v-5l24-10z"/><rect x="27" y="30" width="10" height="5"/><path d="M22 22h20"/>'),
  helicopter: icon('<path d="M8 18h48"/><path d="M32 18v8"/><circle cx="32" cy="32" r="10"/><path d="M22 32H12M42 32h10M32 42v8"/><path d="M26 48h12"/><circle cx="32" cy="32" r="3"/>'),
  destroyer: icon('<path d="M6 36h52l-8 14H14z"/><path d="M18 36V24h20v12"/><path d="M26 24v-8h6"/><path d="M40 36V28h8v8"/><path d="M12 55h40"/><path d="M30 20h8"/>'),
  submarine: icon('<path d="M10 34c8-9 36-9 44 0-8 9-36 9-44 0z"/><path d="M26 25v-6h10v6"/><path d="M30 19v-5h6"/><circle cx="22" cy="34" r="2"/><circle cx="32" cy="34" r="2"/><circle cx="42" cy="34" r="2"/><path d="M54 34h6"/>'),
  default: icon('<circle cx="32" cy="32" r="18"/><path d="M32 20v24M20 32h24"/>'),
};

function key(x: number, y: number) { return `${x},${y}`; }

/** 出兵点比路径起点略靠内，保证模型整体位于入口黑洞前方，不被洞口平面切开 */
const SPAWN_ADVANCE = 24;

/** 队列间距的统一口径见 config.ts 的 queueGap()：入口净空与行进中的排队共用同一把尺子 */

function expandTiles(raw: number[][]): number[][] {
  const out: number[][] = [];
  const push = (x: number, y: number) => {
    if (!out.some((p) => p[0] === x && p[1] === y)) out.push([x, y]);
  };
  push(raw[0][0], raw[0][1]);
  for (let i = 0; i < raw.length - 1; i++) {
    const [x1, y1] = raw[i];
    const [x2, y2] = raw[i + 1];
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 1; s <= steps; s++) {
      push(
        Math.round(x1 + ((x2 - x1) * s) / steps),
        Math.round(y1 + ((y2 - y1) * s) / steps),
      );
    }
  }
  return out;
}

function makePath(raw: number[][]): PathData {
  const tiles = expandTiles(raw);
  const points = tiles.map(([x, y]) => tileToPixel(x, y));
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return { tiles, points, length };
}

function makeAirPath(): PathData {
  // 空中单位不需要入口黑洞，仍从地图外飞入
  const start: Point = { x: -40, y: 70 + Math.random() * 320 };
  const end = tileToPixel(BASE_TILE[0], BASE_TILE[1]);
  return { tiles: [], points: [start, end], length: Math.hypot(end.x - start.x, end.y - start.y) };
}

export class Game {
  private canvas: HTMLCanvasElement;
  private view: Renderer3D;
  private audio = new AudioKit();
  private levelIndex = 0;
  private gold = 0;
  private lives = 0;
  private waveIndex = -1;
  private status: 'ready' | 'wave' | 'cleared' | 'won' | 'lost' = 'ready';
  private towers: Tower[] = [];
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private mines: NavalMine[] = [];
  private effects: Effect[] = [];
  private particles: Particle[] = [];
  private schedule: SpawnTask[] = [];
  private waveTime = 0;
  private countdown = 0;
  private speed = 1;
  private paused = false;
  private screenMode: 'standard' | 'wide' = 'standard';
  private highContrast = false;
  private weatherMode: 'auto' | 'off' | WeatherKind = 'auto';
  private dayCycle = false;
  private showFps = false;
  private quality: GraphicsQuality = 'standard';
  private difficulty: Difficulty = 'standard';
  // 测试关卡：配置 + 由配置生成的关卡定义，normal 关卡进度与其完全隔离
  private testConfig: TestLevelConfig = loadTestConfig();
  private testLevel: LevelDef | null = null;
  private endlessSpawn: { tasks: SpawnTask[]; index: number; cycleStart: number; cycleLength: number } | null = null;
  private endlessSpawned = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private buildType: TowerType | null = null;
  private selected: Tower | null = null;
  private targetDefaults: Partial<Record<TowerType, TargetMode>> = {};
  private hoverTile: [number, number] | null = null;
  private towerAt = new Map<string, Tower>();
  private groundPaths: PathData[] = [];
  private waterPaths: PathData[] = [];
  private pathTiles = new Set<string>();
  private id = 0;
  private lastTime = 0;
  private bannerTimer = 0;
  private rafId = 0;
  private killCombo = 0;
  private lastKillTime = 0;
  private lastGold = -1;
  // 单次作战统计：结算弹窗战报（击杀 / 漏怪 / 用时）
  private runKills = 0;
  private runLeaked = 0;
  private runStartTime = 0;
  // 进度持久化：最高解锁关卡 + 各关最佳星级
  private unlocked = 1;
  private stars: Record<number, number> = {};
  // UI 优化：元素引用缓存 + 脏标记，每帧仅在数值变化时写 DOM
  private elCache = new Map<string, HTMLElement>();
  private towerCards: HTMLButtonElement[] = [];
  private uiCache = {
    level: '', gold: '', lives: '', wave: '', status: '', progress: -1,
    remaining: -1, startState: '', upgradeKey: '', towerKey: '', weather: '',
  };
  private readonly onVisibility = () => {
    // 切出页面时自动暂停作战，避免后台空跑模拟与音乐调度
    if (document.hidden && this.status === 'wave' && !this.paused) this.togglePause();
  };

  private el(id: string): HTMLElement {
    let node = this.elCache.get(id);
    if (!node) {
      node = document.getElementById(id)!;
      this.elCache.set(id, node);
    }
    return node;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.loadProgress();
    this.targetDefaults = this.loadTargetDefaults();
    this.restoreAudioSettings();
    this.restoreWeatherSettings();
    this.screenMode = this.restoreScreenMode();
    this.setScreenMode(this.screenMode, false);
    this.showFps = this.restoreShowFps();
    this.quality = this.restoreQuality();
    this.restoreDifficulty();
    this.view = new Renderer3D(canvas);
    this.view.setQuality(this.quality);
    this.highContrast = this.restoreHighContrast();
    this.view.setHighContrast(this.highContrast);
    this.view.setWeatherMode(this.weatherMode);
    this.view.setDayCycle(this.dayCycle);
    this.view.setThunderSound(() => this.audio.thunder());
    this.view.setHailSound(() => this.audio.hailTick());
    this.view.setMeteorSound(() => this.audio.meteorImpact());
    this.buildTowerList();
    this.buildPriorityOptions();
    this.buildEnemyCodex();
    this.buildTestConfigUI();
    this.fillLevelSelect();
    this.bindTabs();
    this.showTab('build');
    this.bindModals();
    this.bindEvents();
    // 触屏设备把键盘提示换成手势提示
    if (isTouchDevice()) {
      const hint = document.querySelector('.view-hint');
      if (hint) hint.textContent = '双指缩放 · 双指旋转视角 · 点选建造 · 再点取消';
    }
    // 上次停留在测试关卡则继续测试，否则从最高解锁关卡继续
    if (this.restoreTestActive()) this.enterTestLevel(false);
    else this.loadLevel(this.unlocked);
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
    window.addEventListener('pagehide', this.destroy);
    window.addEventListener('beforeunload', this.destroy);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.syncAudioButtons();
    this.syncContrastButton();
    this.syncWeatherControls();
    this.syncDisplaySettings();
    this.syncDifficultySelect();
  }

  destroy = () => {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('pagehide', this.destroy);
    window.removeEventListener('beforeunload', this.destroy);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.view.destroy();
    this.audio.dispose();
  };

  private get level(): LevelDef { return this.testLevel ?? LEVELS[this.levelIndex]; }
  private get isTest() { return this.testLevel !== null; }
  /** 测试关卡开放全部武器，方便自由验证任意兵种与防御组合 */
  private get unlockLevel() { return this.isTest ? LEVELS.length : this.level.id; }
  private get infiniteGold() { return this.isTest && this.testConfig.goldInfinite; }
  private get infiniteLives() { return this.isTest && this.testConfig.livesInfinite; }
  private canAfford(cost: number) { return this.infiniteGold || this.gold >= cost; }
  private spendGold(cost: number) { if (!this.infiniteGold) this.gold -= cost; }
  private addGold(amount: number) { if (!this.infiniteGold) this.gold += amount; }

  private restoreTestActive() {
    try { return localStorage.getItem('tfgame:testActive') === '1'; } catch { return false; }
  }

  private persistTestActive() {
    try { localStorage.setItem('tfgame:testActive', this.isTest ? '1' : '0'); } catch { /* 忽略隐私模式限制 */ }
  }

  private nextTestSeed() {
    return 1 + Math.floor(Math.random() * 2147483646);
  }

  private loadProgress() {
    try {
      this.unlocked = Math.max(1, Number(localStorage.getItem('tfgame:unlocked')) || 1);
      this.stars = JSON.parse(localStorage.getItem('tfgame:stars') ?? '{}');
    } catch {
      this.unlocked = 1;
      this.stars = {};
    }
  }

  private saveProgress() {
    try {
      localStorage.setItem('tfgame:unlocked', String(this.unlocked));
      localStorage.setItem('tfgame:stars', JSON.stringify(this.stars));
    } catch { /* 忽略隐私模式限制 */ }
  }

  private loadTargetDefaults(): Partial<Record<TowerType, TargetMode>> {
    try {
      const raw = JSON.parse(localStorage.getItem('tfgame:targetModes') ?? '{}') as Record<string, string>;
      const out: Partial<Record<TowerType, TargetMode>> = {};
      for (const type of Object.keys(TOWER_CONFIG) as TowerType[]) {
        const mode = raw[type];
        if (TARGET_MODES.some((m) => m.id === mode)) out[type] = mode as TargetMode;
      }
      return out;
    } catch {
      return {};
    }
  }

  private saveTargetDefaults() {
    try {
      localStorage.setItem('tfgame:targetModes', JSON.stringify(this.targetDefaults));
    } catch { /* 忽略隐私模式限制 */ }
  }

  private restoreAudioSettings() {
    try {
      this.audio.setMusicMuted(localStorage.getItem('tfgame:musicMuted') === '1');
      this.audio.setMuted(localStorage.getItem('tfgame:sfxMuted') === '1');
    } catch { /* 忽略隐私模式限制 */ }
  }

  private persistAudioSettings() {
    try {
      localStorage.setItem('tfgame:musicMuted', this.audio.musicMuted ? '1' : '0');
      localStorage.setItem('tfgame:sfxMuted', this.audio.muted ? '1' : '0');
    } catch { /* 忽略隐私模式限制 */ }
  }

  private restoreHighContrast() {
    try {
      // 默认开启高对比度，用户手动关闭后持久化为 '0'
      return localStorage.getItem('tfgame:highContrast') !== '0';
    } catch {
      return true;
    }
  }

  private syncContrastButton() {
    document.documentElement.dataset.contrast = this.highContrast ? 'high' : 'normal';
    const btn = $('btn-contrast') as HTMLButtonElement;
    btn.textContent = this.highContrast ? '高对比 开' : '高对比 关';
    btn.classList.toggle('active', this.highContrast);
    btn.setAttribute('aria-pressed', String(this.highContrast));
  }

  private restoreWeatherSettings() {
    try {
      const mode = localStorage.getItem('tfgame:weatherMode') ?? 'auto';
      const valid: string[] = ['auto', 'off', ...Object.keys(WEATHER_LABELS)];
      this.weatherMode = valid.includes(mode) ? mode as 'auto' | 'off' | WeatherKind : 'auto';
      // 默认开启昼夜循环，用户手动关闭后持久化为 '0'
      this.dayCycle = localStorage.getItem('tfgame:dayCycle') !== '0';
    } catch {
      this.weatherMode = 'auto';
      this.dayCycle = true;
    }
  }

  private persistWeatherSettings() {
    try {
      localStorage.setItem('tfgame:weatherMode', this.weatherMode);
      localStorage.setItem('tfgame:dayCycle', this.dayCycle ? '1' : '0');
    } catch { /* 忽略隐私模式限制 */ }
  }

  private syncWeatherControls() {
    ($('weather-select') as HTMLSelectElement).value = this.weatherMode;
    const btn = $('btn-daycycle') as HTMLButtonElement;
    btn.textContent = `昼夜循环 ${this.dayCycle ? '开' : '关'}`;
    btn.classList.toggle('active', this.dayCycle);
    btn.setAttribute('aria-pressed', String(this.dayCycle));
  }

  private restoreShowFps() {
    try {
      // 默认开启 FPS 显示，用户手动关闭后持久化为 '0'
      return localStorage.getItem('tfgame:showFps') !== '0';
    } catch {
      return true;
    }
  }

  private restoreQuality(): GraphicsQuality {
    try {
      const mode = localStorage.getItem('tfgame:graphicsQuality');
      if (mode === 'low' || mode === 'high' || mode === 'standard') return mode;
    } catch { /* 忽略隐私模式限制 */ }
    // 首次进入（无存档）默认标准画质；用户在菜单里手动选择后会持久化
    return 'standard';
  }

  private restoreDifficulty() {
    try {
      this.difficulty = normalizeDifficulty(localStorage.getItem('tfgame:difficulty'));
    } catch {
      this.difficulty = 'standard';
    }
  }

  private syncDifficultySelect() {
    ($('difficulty-select') as HTMLSelectElement).value = this.difficulty;
  }

  private persistDisplaySettings() {
    try {
      localStorage.setItem('tfgame:showFps', this.showFps ? '1' : '0');
      localStorage.setItem('tfgame:graphicsQuality', this.quality);
    } catch { /* 忽略隐私模式限制 */ }
  }

  private syncDisplaySettings() {
    const btn = $('btn-fps') as HTMLButtonElement;
    btn.textContent = `FPS 显示 ${this.showFps ? '开' : '关'}`;
    btn.classList.toggle('active', this.showFps);
    btn.setAttribute('aria-pressed', String(this.showFps));
    ($('quality-select') as HTMLSelectElement).value = this.quality;
    this.el('fps-counter').classList.toggle('hidden', !this.showFps);
  }

  private togglePause() {
    if (this.status === 'won' || this.status === 'lost') return;
    this.paused = !this.paused;
    this.audio.setPaused(this.paused);
    $('btn-pause').textContent = this.paused ? '继续' : '暂停';
    $('btn-pause').classList.toggle('active', this.paused);
  }

  /** 启动时按持久化设置同步音乐/音效按钮文案与划线态 */
  private syncAudioButtons() {
    $('btn-music').textContent = this.audio.musicMuted ? '音乐 关' : '音乐 开';
    $('btn-music').classList.toggle('active', this.audio.musicMuted);
    $('btn-audio').textContent = this.audio.muted ? '音效 关' : '音效 开';
    $('btn-audio').classList.toggle('active', this.audio.muted);
  }

  private burst(x: number, y: number, z: number, count: number, color: string, speed = 70, size = 0.09, life = 0.5) {
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 280);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        id: ++this.id,
        x, y, z,
        vx: Math.cos(a) * s,
        vy: 40 + Math.random() * 90,
        vz: Math.sin(a) * s,
        life: life * (0.7 + Math.random() * 0.6),
        maxLife: life,
        color,
        size: size * (0.6 + Math.random() * 0.8),
      });
    }
  }

  private dust(x: number, y: number, color: string, count = 3) {
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 280);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 6 + Math.random() * 16;
      this.particles.push({
        id: ++this.id,
        x, y, z: 0.1 + Math.random() * 0.08,
        vx: Math.cos(a) * s,
        vy: 4 + Math.random() * 10,
        vz: Math.sin(a) * s,
        life: 0.5 + Math.random() * 0.3,
        maxLife: 0.8,
        color,
        size: 0.08 + Math.random() * 0.08,
      });
    }
  }

  private smokePuff(x: number, y: number, z: number, density = 5) {
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 280);
    const life = 0.55 + density * 0.02;
    this.particles.push({
      id: ++this.id,
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      life, maxLife: life,
      color: '#d3d9d2',
      size: 0.16 + density * 0.012,
      smoke: true,
    });
  }

  private fillLevelSelect() {
    $('level-grid').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('.lv-btn') as HTMLButtonElement | null;
      if (!btn || btn.disabled) return;
      const id = Number(btn.dataset.level);
      if (id !== this.level.id) this.loadLevel(id);
      ($('level-menu') as HTMLDetailsElement).open = false;
    });
    this.refreshLevelOptions();
  }

  /** 关卡选择网格：编号 + 星级，全部关卡可自由选择，同时同步顶栏当前关卡文案 */
  private refreshLevelOptions() {
    $('level-grid').innerHTML = LEVELS.map((l) => {
      const stars = this.stars[l.id] ?? 0;
      const active = l.id === this.level.id ? ' active' : '';
      const starHtml = stars > 0
        ? `<span class="lv-stars">${'★'.repeat(stars)}<i>${'★'.repeat(3 - stars)}</i></span>`
        : '<span class="lv-stars none">···</span>';
      return `<button type="button" class="lv-btn${active}" data-level="${l.id}" title="第 ${l.id} 关 · ${l.name}"><strong>${l.id}</strong>${starHtml}</button>`;
    }).join('');
    $('level-label').textContent = this.isTest ? '测试关卡' : `第 ${this.level.id} 关 · ${this.level.name}`;
  }

  private buildTowerList() {
    const list = $('tower-list');
    list.innerHTML = TOWER_ORDER.map((type, i) => {
      const c = TOWER_CONFIG[type];
      const locked = !isTowerUnlocked(type, this.unlockLevel);
      const targetText = c.targets.map((t) => t === 'ground' ? '地面' : t === 'air' ? '空中' : '水路').join('/');
      const features = [c.pierceArmor ? '穿甲' : '', c.splash ? `溅射${c.splash}` : '', c.chain ? `连锁${c.chain}` : '', c.minelayer ? '定时布雷' : ''].filter(Boolean).join('·');
      return `<button class="tower-card${locked ? ' locked' : ''}" data-type="${type}" data-key="${i + 1}" style="--swatch:${c.color}"${locked ? ' disabled aria-disabled="true"' : ''}>
        <span class="tower-swatch"></span>
        <span class="tower-main">
          <span class="tower-title"><strong>${c.name}</strong><span class="tower-cost">${c.cost}</span></span>
          <span class="tower-desc">${locked ? `第 ${TOWER_UNLOCK[type]} 关解锁 · ` : ''}${c.desc}</span>
          <span class="tower-stats">伤害 ${c.damage} · 射程 ${c.range} · ${c.fireRate.toFixed(1)}/秒</span>
          <span class="tower-tags"><span class="minitag">${targetText}</span>${features ? `<span class="minitag alt">${features}</span>` : ''}</span>
        </span>
        <span class="tower-key">${locked ? '锁' : i + 1}</span>
      </button>`;
    }).join('');
    this.towerCards = Array.from(list.querySelectorAll<HTMLButtonElement>('.tower-card'));
    for (const btn of this.towerCards) {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type as TowerType;
        if (!isTowerUnlocked(type, this.unlockLevel)) { this.flash(`第 ${TOWER_UNLOCK[type]} 关解锁`); return; }
        this.buildType = this.buildType === type ? null : type;
        if (this.buildType) this.selected = null;
        this.uiCache.towerKey = ''; // 卡片重建后强制刷新一次高亮/可负担态
        this.syncTowerList();
        this.syncInfo();
      });
      btn.addEventListener('mouseenter', () => {
        if (!this.selected && !this.buildType) this.showWeaponPreview(btn.dataset.type as TowerType);
      });
    }
  }

  private buildPriorityOptions() {
    const box = $('priority-options');
    box.innerHTML = TARGET_MODES.map((m) =>
      `<button type="button" class="priority-btn" data-mode="${m.id}" title="${m.desc}" aria-pressed="false">${m.label}</button>`,
    ).join('');
    box.querySelectorAll<HTMLButtonElement>('.priority-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.setTargetMode(btn.dataset.mode as TargetMode));
    });
  }

  private showTab(name: 'build' | 'codex') {
    document.querySelectorAll<HTMLElement>('.build-panel .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $('tab-build').classList.toggle('hidden', name !== 'build');
    $('tab-codex').classList.toggle('hidden', name !== 'codex');
  }

  private setInfoIcon(type: string, color: string, kind: string) {
    const gallery = $('info-gallery');
    gallery.style.setProperty('--icon-color', color);
    gallery.style.setProperty('--icon-glow', `${color}33`);
    $('info-icon').innerHTML = UNIT_ICONS[type] ?? UNIT_ICONS.default;
    $('info-kind').textContent = kind;
  }

  private showWeaponPreview(type: TowerType) {
    const c = TOWER_CONFIG[type];
    this.setInfoIcon(type, c.color, '武器图鉴');
    $('info-empty').classList.add('hidden');
    $('info-detail').classList.remove('hidden');
    const labels = c.minelayer ? ['等级', '伤害', '爆炸半径', '布雷周期', '探测范围'] : ['等级', '伤害', '射程', '射速', '目标'];
    labels.forEach((label, i) => { $(`info-k${i + 1}`).textContent = label; });
    $('info-desc').classList.remove('counter');
    $('info-name').textContent = c.name;
    $('info-tags').innerHTML = `<span class="tag">造价 ${c.cost}</span>${c.pierceArmor ? '<span class="tag alt">穿甲</span>' : ''}${c.chain ? `<span class="tag alt">连锁 ${c.chain}</span>` : ''}${c.minelayer ? '<span class="tag alt">定时布雷</span>' : ''}`;
    $('info-level').textContent = c.minelayer ? '3~5 颗' : '-';
    $('info-damage').textContent = String(c.damage);
    $('info-range').textContent = c.minelayer ? String(c.splash) : String(c.range);
    $('info-rate').textContent = c.minelayer ? `${(1 / c.fireRate).toFixed(1)} 秒` : `${c.fireRate.toFixed(1)} /秒`;
    $('info-target').textContent = c.minelayer ? String(c.range) : c.targets.map((x) => x === 'ground' ? '地面' : x === 'air' ? '空中' : '水路').join('/');
    $('info-desc').textContent = c.desc;
    $('info-actions').classList.add('hidden');
    $('info-priority').classList.add('hidden');
  }

  private bindTabs() {
    document.querySelectorAll<HTMLElement>('.build-panel .tab').forEach((tab) => {
      tab.addEventListener('click', () => this.showTab(tab.dataset.tab as 'build' | 'codex'));
    });
  }

  private openModal(id: string) {
    $(id).classList.remove('hidden');
  }

  private closeModal(id: string) {
    $(id).classList.add('hidden');
  }

  private bindModals() {
    document.querySelectorAll<HTMLElement>('[data-close]').forEach((el) => {
      el.addEventListener('click', () => this.closeModal(el.dataset.close as string));
    });
  }

  private buildEnemyCodex() {
    const box = $('enemy-codex');
    const order: EnemyType[] = [
      'infantry', 'truck', 'tank', 'mech', 'strider',
      'plane', 'drone', 'helicopter', 'bomber',
      'ship', 'hovercraft', 'submarine', 'destroyer',
    ];
    const kindText = (k: string) => k === 'ground' ? '地面' : k === 'air' ? '空中' : '水路';
    box.innerHTML = order.map((type, i) => {
      const c = ENEMY_CONFIG[type];
      const threat = c.bounty >= 60 ? '首领级' : c.bounty >= 30 ? '重装' : c.bounty >= 15 ? '进阶' : '基础';
      return `<button class="enemy-card" data-type="${type}" style="--swatch:${c.color}">
        <span class="enemy-swatch"></span>
        <span class="enemy-main">
          <span class="enemy-title"><strong>${c.name}</strong><span class="enemy-bounty">${c.bounty}</span></span>
          <span class="enemy-desc">${kindText(c.kind)}目标 · 对基地伤害 ${c.damage}</span>
          <span class="enemy-stats">生命 ${c.hp} · 速 ${c.speed} · 甲 ${c.armor}</span>
          <span class="enemy-tags"><span class="minitag">${kindText(c.kind)}</span><span class="minitag alt">${threat}</span></span>
        </span>
        <span class="enemy-key">${i + 1}</span>
      </button>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('.enemy-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type as EnemyType;
        box.querySelectorAll('.enemy-card').forEach((b) => b.classList.toggle('active', b === btn));
        this.showEnemyDetail(type);
        this.openModal('detail-modal');
      });
    });
  }

  /** 测试关卡配置面板：兵种多选、资源输入、无限开关与实时预览 */
  private buildTestConfigUI() {
    const kindText = (kind: string) => kind === 'ground' ? '地面' : kind === 'air' ? '空中' : '水路';
    const grid = $('test-enemy-grid');
    grid.innerHTML = ENEMY_ORDER.map((type) => {
      const c = ENEMY_CONFIG[type];
      return `<button type="button" class="test-enemy-chip" data-type="${type}" style="--swatch:${c.color}" aria-pressed="false"><strong>${c.name}</strong><small>${kindText(c.kind)}</small></button>`;
    }).join('');
    grid.querySelectorAll<HTMLButtonElement>('.test-enemy-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.type as EnemyType;
        const list = [...this.testConfig.enemyTypes];
        const i = list.indexOf(type);
        if (i >= 0) list.splice(i, 1); else list.push(type);
        this.testConfig.enemyTypes = list;
        this.applyTestForm(true);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-test-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.testPreset;
        if (preset === 'all') this.testConfig.enemyTypes = [...ENEMY_ORDER];
        else if (preset === 'ground' || preset === 'air' || preset === 'water') {
          this.testConfig.enemyTypes = ENEMY_ORDER.filter((t) => ENEMY_CONFIG[t].kind === preset);
        } else this.testConfig.enemyTypes = ['infantry'];
        this.applyTestForm(true);
      });
    });

    const liveGold = () => this.updateLiveResource('gold');
    const liveLives = () => this.updateLiveResource('lives');
    $('test-gold').addEventListener('input', liveGold);
    $('test-gold-infinite').addEventListener('change', liveGold);
    $('test-lives').addEventListener('input', liveLives);
    $('test-lives-infinite').addEventListener('change', liveLives);
    (['test-count', 'test-waves', 'test-hp', 'test-troop-infinite', 'test-random-base'] as const)
      .forEach((id) => $(id).addEventListener('change', () => this.applyTestForm(true)));
    $('test-randomize').addEventListener('click', () => {
      this.testConfig = randomizeTestConfig(this.testConfig);
      saveTestConfig(this.testConfig);
      this.syncTestForm();
      if (this.isTest) this.enterTestLevel(true);
      else this.flash('测试配置已随机，点击「应用并进入测试」生效');
    });
    $('test-reset').addEventListener('click', () => {
      this.testConfig = { ...DEFAULT_TEST_CONFIG, enemyTypes: [...DEFAULT_TEST_CONFIG.enemyTypes] };
      saveTestConfig(this.testConfig);
      this.syncTestForm();
      if (this.isTest) this.enterTestLevel(false);
      else this.flash('测试配置已重置为默认值');
    });
    $('test-apply').addEventListener('click', () => {
      this.enterTestLevel(this.testConfig.randomBase);
      this.closeModal('test-modal');
    });
    this.syncTestForm();
  }

  private syncTestForm(includeInputs = true) {
    const c = this.testConfig;
    if (includeInputs) {
      ($('test-gold') as HTMLInputElement).value = String(c.gold);
      ($('test-count') as HTMLInputElement).value = String(c.count);
      ($('test-waves') as HTMLInputElement).value = String(c.waves);
      ($('test-hp') as HTMLInputElement).value = String(c.hpScale);
      ($('test-lives') as HTMLInputElement).value = String(c.lives);
      ($('test-gold-infinite') as HTMLInputElement).checked = c.goldInfinite;
      ($('test-troop-infinite') as HTMLInputElement).checked = c.troopInfinite;
      ($('test-lives-infinite') as HTMLInputElement).checked = c.livesInfinite;
      ($('test-random-base') as HTMLInputElement).checked = c.randomBase;
    }
    $('test-enemy-grid').querySelectorAll<HTMLButtonElement>('.test-enemy-chip').forEach((btn) => {
      const active = c.enemyTypes.includes(btn.dataset.type as EnemyType);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    ($('test-gold') as HTMLInputElement).disabled = c.goldInfinite;
    ($('test-lives') as HTMLInputElement).disabled = c.livesInfinite || c.randomBase;
    $('test-summary').textContent = testConfigSummary(c);
    $('test-effective').textContent = this.testLevel
      ? `已生效：${this.testLevel.desc}`
      : '尚未进入测试关卡 · 点击「应用并进入测试」后，所有修改都会实时生效';
  }

  private readTestForm(): TestLevelConfig {
    const num = (id: string, min: number, max: number, fallback: number) => {
      const value = Number(($(`${id}`) as HTMLInputElement).value);
      return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
    };
    const hp = Number(($('test-hp') as HTMLInputElement).value);
    return normalizeTestConfig({
      ...this.testConfig,
      gold: num('test-gold', 0, 999999, this.testConfig.gold),
      count: num('test-count', 1, 40, this.testConfig.count),
      waves: num('test-waves', 1, 30, this.testConfig.waves),
      lives: num('test-lives', 1, 9999, this.testConfig.lives),
      hpScale: Number.isFinite(hp) ? Math.max(0.1, Math.min(20, Math.round(hp * 10) / 10)) : this.testConfig.hpScale,
      goldInfinite: ($('test-gold-infinite') as HTMLInputElement).checked,
      livesInfinite: ($('test-lives-infinite') as HTMLInputElement).checked,
      troopInfinite: ($('test-troop-infinite') as HTMLInputElement).checked,
      randomBase: ($('test-random-base') as HTMLInputElement).checked,
    });
  }

  private openTestConfig() {
    this.syncTestForm();
    this.openModal('test-modal');
  }

  private applyTestForm(restart: boolean) {
    this.testConfig = this.readTestForm();
    saveTestConfig(this.testConfig);
    this.syncTestForm(false);
    if (this.isTest && restart) this.enterTestLevel(this.testConfig.randomBase);
    else if (this.isTest) this.syncAll();
  }

  /** 金币/生命输入即时改当前测试局，不重置已建造的炮塔 */
  private updateLiveResource(kind: 'gold' | 'lives') {
    this.testConfig = this.readTestForm();
    saveTestConfig(this.testConfig);
    if (this.isTest) {
      // 重新生成关卡描述，保证预览与 HUD 在切换无限开关后立即一致
      this.testLevel = createTestLevel(this.testConfig);
      if (kind === 'gold') {
        this.gold = this.infiniteGold ? 0 : this.testConfig.gold;
        this.uiCache.gold = '';
      } else {
        this.lives = this.infiniteLives ? 999999 : this.testLevel.lives;
        this.uiCache.lives = '';
      }
      this.uiCache.towerKey = '';
      this.syncAll();
    }
    this.syncTestForm(false);
  }

  /** 进入测试关卡；randomBase 开启时每轮重新生成基地生命、地形与主题 */
  private enterTestLevel(reroll = false) {
    this.testConfig = this.readTestForm();
    if (reroll && this.testConfig.randomBase) this.testConfig.seed = this.nextTestSeed();
    saveTestConfig(this.testConfig);
    this.testLevel = createTestLevel(this.testConfig);
    this.loadLevel(this.levelIndex + 1, true);
    this.syncTestForm();
  }

  private syncTestModeUI() {
    $('btn-test-edit').classList.toggle('hidden', !this.isTest);
    $('btn-test-stop').classList.toggle('hidden', !this.isTest);
    $('btn-test-open').classList.toggle('active', this.isTest);
  }

  private buildEndlessTasks(groups: SpawnGroup[], start: number): SpawnTask[] {
    const tasks: SpawnTask[] = [];
    groups.forEach((group) => {
      const count = this.effectiveCount(group);
      for (let i = 0; i < count; i++) tasks.push({ time: start + group.delay + i * group.interval, group });
    });
    tasks.sort((a, b) => a.time - b.time);
    return tasks;
  }

  private startEndless() {
    const groups = this.level.waves[this.waveIndex]?.groups ?? [];
    const start = this.waveTime + 0.25;
    const tasks = this.buildEndlessTasks(groups, start);
    const last = tasks.length ? tasks[tasks.length - 1].time : start;
    this.endlessSpawn = {
      tasks,
      index: 0,
      cycleStart: start,
      cycleLength: Math.max(1, last - start + 2),
    };
  }

  private completeWaveIfIdle() {
    if (this.status !== 'wave' || this.schedule.length || this.endlessSpawn || this.enemies.length) return;
    if (this.waveIndex + 1 >= this.level.waves.length) {
      this.status = 'won';
      this.showResult(true);
    } else {
      this.status = 'cleared';
      this.countdown = WAVE_BREAK_SECONDS;
      this.addGold(WAVE_CLEAR_BONUS_BASE + this.level.id * WAVE_CLEAR_BONUS_PER_LEVEL);
    }
  }

  private finishTest() {
    if (!this.isTest) return;
    this.endlessSpawn = null;
    this.schedule = [];
    this.enemies = [];
    this.projectiles = [];
    this.status = 'won';
    this.showResult(true);
  }

  private showEnemyDetail(type: EnemyType) {
    const c = ENEMY_CONFIG[type];
    const kindText = c.kind === 'ground' ? '地面' : c.kind === 'air' ? '空中' : '水路';
    const threat = c.bounty >= 60 ? '首领级' : c.bounty >= 30 ? '重装' : c.bounty >= 15 ? '进阶' : '基础';
    this.setInfoIcon(type, c.color, '敌军图鉴');
    $('info-empty').classList.add('hidden');
    $('info-detail').classList.remove('hidden');
    const labels = ['类型', '生命', '速度', '护甲', '对基地伤害'];
    const values = [kindText, String(c.hp), String(c.speed), String(c.armor), String(c.damage)];
    labels.forEach((label, i) => { $(`info-k${i + 1}`).textContent = label; });
    $('info-name').textContent = c.name;
    $('info-tags').innerHTML = `<span class="tag">赏金 ${c.bounty} 金</span><span class="tag alt">${threat}</span>`;
    ['info-level', 'info-damage', 'info-range', 'info-rate', 'info-target'].forEach((id, i) => { $(id).textContent = values[i]; });
    $('info-desc').textContent = this.enemyCounterNote(type);
    $('info-desc').classList.add('counter');
    $('info-actions').classList.add('hidden');
    $('info-priority').classList.add('hidden');
  }

  private enemyCounterNote(type: EnemyType): string {
    const notes: Partial<Record<EnemyType, string>> = {
      infantry: '轻甲或无甲，机枪炮台与激光炮可高效清理。',
      truck: '轻装甲，机枪可压制，榴弹炮群伤更省。',
      tank: '厚重装甲，优先电磁轨道炮穿甲或榴弹炮集火。',
      plane: '高速空中单位，需防空炮、防空爆破炮或激光炮拦截。',
      ship: '高生命水路单位，使用岸防炮或电磁轨道炮攻击。',
      mech: '重甲且可自我修复，电磁轨道炮穿甲与持续集火最有效。',
      drone: '极快并会周期性冲刺，防空炮与激光炮的高射速更可靠。',
      hovercraft: '高速水路单位，岸防炮配合电磁轨道炮拦截。',
      strider: '超高生命且持续恢复，集中穿甲与连锁火力快速压制。',
      bomber: '重装轰炸机并带自我修复，需多台防空炮与激光炮持续集火。',
      helicopter: '灵活直升机且会冲刺加速，防空爆破炮的范围伤害尤为有效。',
      destroyer: '重型驱逐舰，装甲厚实且能修复，优先穿甲与岸防炮集火。',
      submarine: '高速潜艇并会冲刺，岸防炮射速与电磁轨道炮穿甲可有效拦截。',
    };
    return notes[type] || '根据类型选择合适的武器拦截。';
  }

  private syncTowerList() {
    // 缓存卡片引用 + 变化去重：金币未变且建造模式未变时跳过 DOM 写入
    const key = `${this.level.id}|${this.buildType ?? ''}|${this.gold}`;
    if (this.uiCache.towerKey === key) return;
    this.uiCache.towerKey = key;
    for (const btn of this.towerCards) {
      const type = btn.dataset.type as TowerType;
      const locked = !isTowerUnlocked(type, this.unlockLevel);
      btn.classList.toggle('locked', locked);
      btn.disabled = locked;
      btn.classList.toggle('active', !locked && type === this.buildType);
      btn.classList.toggle('unaffordable', !locked && !this.canAfford(TOWER_CONFIG[type].cost));
      const desc = btn.querySelector('.tower-desc');
      if (desc) desc.textContent = `${locked ? `第 ${TOWER_UNLOCK[type]} 关解锁 · ` : ''}${TOWER_CONFIG[type].desc}`;
      const keyEl = btn.querySelector('.tower-key');
      if (keyEl) keyEl.textContent = locked ? '锁' : (btn.dataset.key ?? '');
    }
  }

  private restoreScreenMode(): 'standard' | 'wide' {
    try {
      return localStorage.getItem('tfgame:screenMode') === 'wide' ? 'wide' : 'standard';
    } catch {
      return 'standard';
    }
  }

  private setScreenMode(mode: 'standard' | 'wide', persist = true) {
    this.screenMode = mode;
    document.documentElement.dataset.screen = mode;
    const standardBtn = $('btn-screen-standard');
    const wideBtn = $('btn-screen-wide');
    standardBtn.classList.toggle('active', mode === 'standard');
    wideBtn.classList.toggle('active', mode === 'wide');
    standardBtn.setAttribute('aria-pressed', String(mode === 'standard'));
    wideBtn.setAttribute('aria-pressed', String(mode === 'wide'));
    if (persist) {
      try { localStorage.setItem('tfgame:screenMode', mode); } catch { /* 忽略隐私模式限制 */ }
    }
    if (this.view) requestAnimationFrame(() => this.view.resize());
  }

  private bindEvents() {
    this.canvas.addEventListener('mousemove', (e) => {
      this.hoverTile = this.view.getTileFromEvent(e);
    });
    // 触屏没有 hover：单指拖动时同步建造预览位置
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') this.hoverTile = this.view.getTileFromEvent(e);
    });
    this.canvas.addEventListener('mouseleave', () => { this.hoverTile = null; });
    this.canvas.addEventListener('click', (e) => {
      const tile = this.view.getTileFromEvent(e);
      if (!tile) return;
      const [tx, ty] = tile;
      if (this.buildType) {
        this.tryBuild(tx, ty, this.buildType);
        return;
      }
      const tower = this.towerAt.get(key(tx, ty));
      this.selected = tower ?? null;
      this.syncInfo();
      if (tower) this.openModal('detail-modal');
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.buildType = null;
      this.syncTowerList();
    });

    $('btn-test-open').addEventListener('click', () => this.openTestConfig());
    $('btn-test-edit').addEventListener('click', () => this.openTestConfig());
    $('btn-test-stop').addEventListener('click', () => this.finishTest());
    $('btn-start').addEventListener('click', () => this.startWave(true));
    $('btn-speed').addEventListener('click', () => {
      this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 3 : 1;
      $('btn-speed').textContent = `速度 ${this.speed}x`;
    });
    $('btn-pause').addEventListener('click', () => this.togglePause());
    $('btn-screen-standard').addEventListener('click', () => this.setScreenMode('standard'));
    $('btn-screen-wide').addEventListener('click', () => this.setScreenMode('wide'));
    $('btn-rot-left').addEventListener('click', () => this.view.rotateBy(-Math.PI / 8));
    $('btn-rot-right').addEventListener('click', () => this.view.rotateBy(Math.PI / 8));
    $('btn-cam-reset').addEventListener('click', () => this.view.resetCamera());
    $('btn-music').addEventListener('click', () => {
      const muted = !this.audio.musicMuted;
      this.audio.setMusicMuted(muted);
      $('btn-music').textContent = muted ? '音乐 关' : '音乐 开';
      $('btn-music').classList.toggle('active', muted);
      if (!muted) this.audio.unlock();
      this.persistAudioSettings();
    });
    $('btn-audio').addEventListener('click', () => {
      const muted = !this.audio.muted;
      this.audio.setMuted(muted);
      $('btn-audio').textContent = muted ? '音效 关' : '音效 开';
      $('btn-audio').classList.toggle('active', muted);
      if (!muted) this.audio.unlock();
      this.persistAudioSettings();
    });
    $('btn-contrast').addEventListener('click', () => {
      this.highContrast = !this.highContrast;
      this.view.setHighContrast(this.highContrast);
      this.syncContrastButton();
      try { localStorage.setItem('tfgame:highContrast', this.highContrast ? '1' : '0'); } catch { /* 忽略隐私模式限制 */ }
    });
    $('btn-fps').addEventListener('click', () => {
      this.showFps = !this.showFps;
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
      this.persistDisplaySettings();
      this.syncDisplaySettings();
    });
    ($('quality-select') as HTMLSelectElement).addEventListener('change', (e) => {
      const mode = (e.target as HTMLSelectElement).value;
      this.quality = mode === 'low' || mode === 'high' ? mode : 'standard';
      this.view.setQuality(this.quality);
      this.persistDisplaySettings();
      this.syncDisplaySettings();
    });
    ($('difficulty-select') as HTMLSelectElement).addEventListener('change', (e) => {
      const mode = normalizeDifficulty((e.target as HTMLSelectElement).value);
      this.difficulty = mode;
      try { localStorage.setItem('tfgame:difficulty', mode); } catch { /* 忽略隐私模式限制 */ }
      const label = mode === 'easy' ? '简单' : mode === 'standard' ? '标准' : '困难';
      this.flash(`难度已切换为「${label}」，敌人数量与生命立即生效`);
    });
    ($('weather-select') as HTMLSelectElement).addEventListener('change', (e) => {
      const mode = (e.target as HTMLSelectElement).value as 'auto' | 'off' | WeatherKind;
      this.weatherMode = mode;
      this.view.setWeatherMode(mode);
      this.persistWeatherSettings();
    });
    $('btn-daycycle').addEventListener('click', () => {
      this.dayCycle = !this.dayCycle;
      this.view.setDayCycle(this.dayCycle);
      this.syncWeatherControls();
      this.persistWeatherSettings();
    });
    document.addEventListener('click', () => this.audio.unlock(), { once: true });
    $('btn-upgrade').addEventListener('click', () => {
      this.upgradeSelected();
      this.closeModal('detail-modal');
    });
    $('btn-sell').addEventListener('click', () => {
      this.sellSelected();
      this.closeModal('detail-modal');
    });
    $('btn-retry').addEventListener('click', () => {
      if (this.isTest) this.enterTestLevel(this.testConfig.randomBase);
      else this.loadLevel(this.level.id);
    });
    $('btn-next').addEventListener('click', () => this.loadLevel(Math.min(LEVELS.length, this.level.id + 1)));

    window.addEventListener('keydown', (e) => {
      const type = TOWER_ORDER[Number(e.key) - 1];
      if (e.key >= '1' && e.key <= '9' && type) {
        if (isTowerUnlocked(type, this.unlockLevel)) {
          this.buildType = type;
          this.showTab('build');
          this.syncTowerList();
        } else {
          this.flash(`第 ${TOWER_UNLOCK[type]} 关解锁`);
        }
      }
      if (e.key === 'Escape') {
        this.closeModal('detail-modal');
        this.buildType = null;
        this.selected = null;
        this.syncTowerList();
        this.syncInfo();
      }
      if (e.key === 'q' || e.key === 'Q') this.view.rotateBy(-Math.PI / 8);
      if (e.key === 'e' || e.key === 'E') this.view.rotateBy(Math.PI / 8);
      if (e.key === 'f' || e.key === 'F') this.setScreenMode(this.screenMode === 'standard' ? 'wide' : 'standard');
      if (e.key === 'r' || e.key === 'R') {
        const t = this.selected;
        if (t && !TOWER_CONFIG[t.type].minelayer && !this.el('detail-modal').classList.contains('hidden')) {
          const modes = TARGET_MODES.map((m) => m.id);
          this.setTargetMode(modes[(modes.indexOf(t.targetMode) + 1) % modes.length]);
        }
      }
      if (e.key === 'p' || e.key === 'P') this.togglePause();
      if (e.code === 'Space') { e.preventDefault(); if (this.status !== 'wave') this.startWave(true); }
    });
  }

  private loadLevel(id: number, keepTest = false) {
    if (!keepTest) this.testLevel = null;
    this.endlessSpawn = null;
    this.endlessSpawned = 0;
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, id - 1));
    const lv = this.level;
    this.groundPaths = lv.ground.map(makePath);
    this.waterPaths = lv.water.map(makePath);
    this.pathTiles = new Set<string>();
    [...this.groundPaths, ...this.waterPaths].forEach((p) => p.tiles.forEach(([x, y]) => this.pathTiles.add(key(x, y))));

    if (this.isTest) {
      // 测试关卡严格使用配置值，不叠加难度补偿；无限选项以 0 表示"不扣减"
      this.gold = this.infiniteGold ? 0 : this.testConfig.gold;
      this.lives = this.infiniteLives ? 999999 : lv.lives;
    } else {
      // 难度补偿：简单/标准难度提高初始金币与基地生命，困难保持原值
      const bonus = DIFFICULTY_TUNING[this.difficulty];
      this.gold = Math.round(lv.gold * bonus.gold);
      this.lives = Math.round(lv.lives * bonus.lives);
    }
    this.waveIndex = -1;
    this.status = 'ready';
    this.towers = [];
    this.enemies = [];
    this.projectiles = [];
    this.mines = [];
    this.effects = [];
    this.particles = [];
    this.schedule = [];
    this.towerAt.clear();
    this.selected = null;
    this.buildType = null;
    this.countdown = 0;
    this.paused = false;
    this.lastGold = -1;
    this.uiCache.status = '';
    this.uiCache.startState = '';
    this.uiCache.wave = '';
    this.killCombo = 0;
    this.runKills = 0;
    this.runLeaked = 0;
    this.runStartTime = performance.now();
    $('fx-layer').replaceChildren();
    $('btn-pause').textContent = '暂停';
    $('btn-pause').classList.remove('active');
    this.refreshLevelOptions();
    this.syncTestModeUI();
    this.persistTestActive();
    $('result').classList.add('hidden');
    this.view.buildLevel(this.groundPaths, this.waterPaths, this.pathTiles, lv.theme);
    this.audio.setPaused(false);
    this.audio.playMusicForLevel(lv.id);
    this.showBanner(this.isTest ? '测试关卡 · 自定义配置' : `第 ${lv.id} 关 · ${lv.name}`, lv.desc);
    this.syncAll();
  }

  private showBanner(title: string, sub: string) {
    const b = $('banner');
    b.innerHTML = `<strong>${title}</strong><span>${sub}</span>`;
    b.classList.remove('hidden');
    this.bannerTimer = 3.2;
  }

  private canBuild(tx: number, ty: number) {
    return tx >= 0 && tx < COLS && ty >= 0 && ty < ROWS && !this.pathTiles.has(key(tx, ty)) && !this.towerAt.has(key(tx, ty));
  }

  private tryBuild(tx: number, ty: number, type: TowerType) {
    const cfg = TOWER_CONFIG[type];
    if (!isTowerUnlocked(type, this.unlockLevel)) { this.flash(`第 ${TOWER_UNLOCK[type]} 关解锁`); return; }
    if (!this.canBuild(tx, ty)) { this.flash('此处无法建造'); return; }
    const pos = tileToPixel(tx, ty);
    if (cfg.minelayer && !this.nearestWaterPoint(pos.x, pos.y, cfg.range)) {
      this.flash('射程内没有水路，水雷布设器无法工作');
      return;
    }
    if (!this.canAfford(cfg.cost)) { this.flash('金币不足'); return; }
    const tower: Tower = {
      id: ++this.id, type, targetMode: this.targetDefaults[type] ?? 'first',
      level: 1, tx, ty, x: pos.x, y: pos.y,
      damage: cfg.damage, range: cfg.range, fireRate: cfg.fireRate,
      cooldown: 0, totalCost: cfg.cost, angle: -Math.PI / 2,
    };
    this.towers.push(tower);
    this.towerAt.set(key(tx, ty), tower);
    this.spendGold(cfg.cost);
    this.selected = tower;
    this.buildType = null;
    this.audio.build();
    this.burst(pos.x, pos.y, 0.3, 8, cfg.color, 45, 0.08, 0.45);
    if (cfg.minelayer) this.layMines(tower);
    this.syncAll();
  }

  private upgradeCost(t: Tower) {
    return Math.round(TOWER_CONFIG[t.type].cost * (UPGRADE_FACTOR.cost + 0.6 * (t.level - 1)));
  }

  private upgradeSelected() {
    const t = this.selected;
    if (!t || t.level >= MAX_LEVEL) return;
    const cost = this.upgradeCost(t);
    if (!this.canAfford(cost)) { this.flash('金币不足'); return; }
    this.spendGold(cost);
    t.totalCost += cost;
    t.level += 1;
    t.damage *= UPGRADE_FACTOR.damage;
    t.range *= UPGRADE_FACTOR.range;
    t.fireRate *= UPGRADE_FACTOR.fireRate;
    if (TOWER_CONFIG[t.type].minelayer) {
      t.refillAll = true;
      this.layMines(t);
    }
    this.audio.upgrade();
    this.burst(t.x, t.y, 0.6, 12, '#ffe9a8', 55, 0.08, 0.6);
    this.syncAll();
  }

  private sellSelected() {
    const t = this.selected;
    if (!t) return;
    this.addGold(Math.round(t.totalCost * SELL_REFUND));
    this.towers = this.towers.filter((x) => x.id !== t.id);
    this.mines = this.mines.filter((m) => m.ownerId !== t.id);
    this.towerAt.delete(key(t.tx, t.ty));
    this.selected = null;
    this.syncAll();
  }

  private setTargetMode(mode: TargetMode) {
    const t = this.selected;
    if (!t || TOWER_CONFIG[t.type].minelayer || !TARGET_MODES.some((m) => m.id === mode) || t.targetMode === mode) return;
    t.targetMode = mode;
    this.targetDefaults[t.type] = mode;
    this.saveTargetDefaults();
    this.syncInfo();
  }

  private flash(msg: string) {
    const b = $('banner');
    b.innerHTML = `<strong>${msg}</strong>`;
    b.classList.remove('hidden');
    this.bannerTimer = 1.2;
  }

  private panOf(x: number) {
    return (x / WIDTH) * 1.6 - 0.8;
  }

  private floatText(x: number, y: number, z: number, text: string, color: string, big = false) {
    const pos = this.view.worldToScreen(x, y, z);
    if (!pos) return;
    const layer = $('fx-layer');
    if (layer.childElementCount > 28) layer.firstElementChild?.remove();
    const el = this.acquireFx(big ? 'float-dmg big' : 'float-dmg');
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
    layer.appendChild(el);
    this.releaseFx(el, 760);
  }

  private showCombo(count: number) {
    const layer = $('fx-layer');
    const el = this.acquireFx('combo-toast');
    el.innerHTML = `<strong>${count}</strong><span>连杀</span>`;
    layer.appendChild(el);
    this.releaseFx(el, 900);
  }

  // 浮动文字元素池：命中高峰期避免高频 createElement / GC
  private fxPool: HTMLSpanElement[] = [];

  private acquireFx(cls: string): HTMLSpanElement {
    const el = this.fxPool.pop() ?? document.createElement('span');
    el.className = cls;
    el.style.cssText = ''; // 清除上一轮残留的行内 left/top/color，避免污染下一次用途的定位
    return el;
  }

  private releaseFx(el: HTMLSpanElement, delay: number) {
    window.setTimeout(() => {
      el.remove();
      if (this.fxPool.length < 24) this.fxPool.push(el);
    }, delay);
  }

  /** 按难度折算编组数量；非首领编组保底 5 个，保证任意难度下每支编队都有足够的兵力 */
  private effectiveCount(group: SpawnGroup): number {
    // 测试关卡严格采用配置的兵力数值，不受全局难度缩放与 5 人保底影响
    if (this.isTest) return group.count;
    const scale = DIFFICULTY_TUNING[this.difficulty].count;
    if (group.boss) return group.count;
    return Math.max(5, Math.round(group.count * scale));
  }

  private startWave(manual: boolean) {
    if (this.status === 'wave' || this.status === 'won' || this.status === 'lost') return;
    if (manual && this.status === 'cleared') {
      this.addGold(WAVE_BREAK_BONUS);
      this.flash(this.infiniteGold ? '提前出击（金币无限）' : `提前出击 +${WAVE_BREAK_BONUS} 金币`);
    }
    if (this.waveIndex + 1 >= this.level.waves.length) return; // 波次已耗尽，防止重复点击溢出计数
    this.waveIndex += 1;
    const wave = this.level.waves[this.waveIndex];
    if (!wave) return;
    const tasks: SpawnTask[] = [];
    wave.groups.forEach((group) => {
      const count = this.effectiveCount(group);
      for (let i = 0; i < count; i++) tasks.push({ time: group.delay + i * group.interval, group });
    });
    tasks.sort((a, b) => a.time - b.time);
    const endless = this.isTest && this.testConfig.troopInfinite;
    this.schedule = endless ? [] : tasks;
    this.waveTime = 0;
    this.endlessSpawn = null;
    this.endlessSpawned = 0;
    this.status = 'wave';
    if (endless) this.startEndless();
    this.audio.wave();
    this.syncAll();
  }

  /** 入口有单位尚未走出最小净空时保留任务，下一帧重试 */
  private spawn(group: SpawnGroup): boolean {
    const cfg = ENEMY_CONFIG[group.type];
    let path: PathData;
    if (cfg.kind === 'ground') {
      path = this.groundPaths[group.lane % this.groundPaths.length];
    } else if (cfg.kind === 'water') {
      path = this.waterPaths[group.lane % this.waterPaths.length];
    } else {
      path = makeAirPath();
    }
    if (!path) return false;
    const footprint = (cfg.footprint ?? cfg.size * 2) * (group.boss ? 1.3 : 1);
    for (const e of this.enemies) {
      if (e.dead || e.kind === 'air' || e.path !== path) continue;
      const gap = queueGap(e.kind, e.footprint, cfg.kind, footprint);
      if (e.traveled < SPAWN_ADVANCE + gap) return false;
    }
    const start = path.points[0];
    const nextPoint = path.points[1];
    const angle = nextPoint ? Math.atan2(nextPoint.y - start.y, nextPoint.x - start.x) : 0;
    // 测试关卡的生命倍率完全由配置决定，不叠加全局难度/关卡成长
    const hpMul = this.isTest ? 1 : DIFFICULTY_TUNING[this.difficulty].hp;
    const levelScale = this.isTest ? 1 : difficultyScale(this.level.id);
    const strength = group.hpScale * levelScale * hpMul;
    const hp = cfg.hp * strength;
    const enemy: Enemy = {
      id: ++this.id, type: group.type, kind: cfg.kind, x: start.x, y: start.y,
      hp, maxHp: hp, armor: cfg.armor, speed: cfg.speed,
      bounty: Math.round(cfg.bounty * (0.85 + 0.25 * Math.sqrt(Math.max(0, strength - 1)))),
      damage: Math.max(1, Math.round(cfg.damage * Math.min(1, group.hpScale))), size: cfg.size * (group.boss ? 1.5 : 1),
      footprint,
      color: cfg.color, boss: !!group.boss,
      ability: cfg.ability,
      dashTimer: cfg.ability === 'dash' ? 2 + Math.random() * 2 : 0,
      dashActive: 0,
      path, index: 0, traveled: 0, angle, dead: false,
    };
    this.enemies.push(enemy);
    this.placeOnPath(enemy, SPAWN_ADVANCE);
    return true;
  }

  private placeOnPath(e: Enemy, traveled: number) {
    const pts = e.path.points;
    if (pts.length < 2) {
      if (pts[0]) { e.x = pts[0].x; e.y = pts[0].y; }
      e.index = 0;
      e.traveled = traveled;
      return;
    }
    if (traveled < 0) {
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const len = Math.hypot(dx, dy) || 1;
      e.x = pts[0].x + (dx / len) * traveled;
      e.y = pts[0].y + (dy / len) * traveled;
      e.index = 0;
      e.traveled = traveled;
      return;
    }
    let remain = traveled;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (remain <= seg) {
        const r = seg > 0 ? remain / seg : 0;
        e.x = a.x + (b.x - a.x) * r;
        e.y = a.y + (b.y - a.y) * r;
        e.index = i;
        e.traveled = traveled;
        return;
      }
      remain -= seg;
    }
    const last = pts[pts.length - 1];
    e.x = last.x;
    e.y = last.y;
    e.index = pts.length - 2;
    e.traveled = traveled;
  }

  /** 同一路线按占位长度排队，追上前方单位时退回到最小净空处 */
  private enforceSpacing() {
    const lanes = new Map<PathData, Enemy[]>();
    for (const e of this.enemies) {
      if (e.dead || e.kind === 'air') continue;
      let list = lanes.get(e.path);
      if (!list) { list = []; lanes.set(e.path, list); }
      list.push(e);
    }
    for (const list of lanes.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => b.traveled - a.traveled);
      for (let i = 1; i < list.length; i++) {
        const leader = list[i - 1];
        const follower = list[i];
        const gap = queueGap(leader.kind, leader.footprint, follower.kind, follower.footprint);
        const limit = leader.traveled - gap;
        if (follower.traveled > limit) this.placeOnPath(follower, limit);
      }
    }
  }

  private findTarget(t: Tower): Enemy | null {
    let best: Enemy | null = null;
    let bestScore = Infinity;
    let bestRemaining = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.x < 0 || e.x > WIDTH || e.y < 0 || e.y > HEIGHT) continue;
      if (!towerTargetsKind(t.type, e.kind)) continue;
      const dist = Math.hypot(e.x - t.x, e.y - t.y);
      if (dist > t.range) continue;
      const remaining = e.path.length - e.traveled;
      let score: number;
      switch (t.targetMode) {
        case 'close': score = dist; break;
        case 'weak': score = e.hp; break;
        case 'strong': score = -e.hp; break;
        case 'bounty': score = -e.bounty; break;
        default: score = remaining;
      }
      // 同分时优先更接近基地的目标，避免「高血/高赏金」漏掉即将到达的敌人
      if (score < bestScore || (score === bestScore && remaining < bestRemaining)) {
        bestScore = score;
        bestRemaining = remaining;
        best = e;
      }
    }
    return best;
  }

  private fire(t: Tower, target: Enemy) {
    const cfg = TOWER_CONFIG[t.type];
    const dx = target.x - t.x;
    const dy = target.y - t.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = cfg.projectileSpeed;
    t.angle = Math.atan2(dy, dx);
    t.recoil = 1;
    const edgeX = dx > 0 ? (WIDTH - t.x) * d / dx : dx < 0 ? -t.x * d / dx : Infinity;
    const edgeY = dy > 0 ? (HEIGHT - t.y) * d / dy : dy < 0 ? -t.y * d / dy : Infinity;
    const maxDistance = Math.min(d + 6, Math.min(edgeX, edgeY) + 2);
    this.projectiles.push({
      x: t.x, y: t.y, target, lastX: t.x, lastY: t.y,
      vx: dx / d, vy: dy / d, distance: 0, maxDistance,
      speed, damage: t.damage, splash: cfg.splash,
      pierceArmor: !!cfg.pierceArmor, chain: cfg.chain || 0,
      color: cfg.color, alive: true,
      type: t.type, originX: t.x, originY: t.y,
    });
    this.audio.fire(t.type, this.panOf(t.x));
    this.burst(
      t.x + Math.cos(t.angle) * 24,
      t.y + Math.sin(t.angle) * 24,
      0.55, 3, cfg.color, 34, 0.055, 0.11,
    );
  }

  private damageEnemy(e: Enemy, amount: number, pierce = false) {
    if (e.dead) return;
    const armorConstant = 50;
    const dealt = pierce ? amount : amount * (1 - e.armor / (e.armor + armorConstant));
    e.hp -= dealt;
    const now = performance.now();
    if (now - (e.lastFloat ?? 0) > 85) {
      e.lastFloat = now;
      this.floatText(
        e.x, e.y, e.kind === 'air' ? 1.7 : 1,
        `-${Math.round(dealt)}`, e.boss ? '#f2c66a' : '#fff2d2', dealt >= 60,
      );
    }
    if (e.hp <= 0) {
      e.dead = true;
      this.addGold(e.bounty);
      this.runKills++;
      this.floatText(e.x, e.y, e.kind === 'air' ? 2 : 1.3, `+${e.bounty}`, '#ffd36e', true);
      this.burst(e.x, e.y, 0.35, e.size > 12 ? 12 : 5, '#ffcf82', 65, 0.1, 0.45);
      if (e.size > 12) {
        this.audio.explode(true, this.panOf(e.x));
        this.view.shake(0.07);
        this.effects.push({
          x: e.x, y: e.y, z: 0.3, r: 6, maxR: e.size * 2.4,
          life: 0.32, maxLife: 0.32, color: e.color, kind: 'ring',
        });
      }
      this.killCombo = now - this.lastKillTime < 1500 ? this.killCombo + 1 : 1;
      this.lastKillTime = now;
      if (this.killCombo >= 3) this.showCombo(this.killCombo);
    }
  }

  private segmentHitT(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, r: number): number | null {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + dx * t, py = y1 + dy * t;
    return (cx - px) * (cx - px) + (cy - py) * (cy - py) <= r * r ? t : null;
  }

  private nearestWaterPoint(x: number, y: number, maxDist: number): { point: Point; tangent: Point } | null {
    let best: { point: Point; tangent: Point; dist: number } | null = null;
    for (const path of this.waterPaths) {
      for (let i = 0; i < path.points.length; i++) {
        const p = path.points[i];
        const d = Math.hypot(p.x - x, p.y - y);
        if (best && d >= best.dist) continue;
        const prev = path.points[Math.max(0, i - 1)];
        const next = path.points[Math.min(path.points.length - 1, i + 1)];
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const len = Math.hypot(tx, ty) || 1;
        best = { point: p, tangent: { x: tx / len, y: ty / len }, dist: d };
      }
    }
    return best && best.dist <= maxDist ? { point: best.point, tangent: best.tangent } : null;
  }

  private placeMine(t: Tower, spot: { point: Point; tangent: Point }) {
    const cfg = TOWER_CONFIG[t.type];
    t.angle = Math.atan2(spot.point.y - t.y, spot.point.x - t.x);
    for (let slot = 0; slot < 5; slot++) {
      const offset = (slot - 2) * 26;
      const x = spot.point.x + spot.tangent.x * offset;
      const y = spot.point.y + spot.tangent.y * offset;
      if (this.mines.some((m) => Math.hypot(m.x - x, m.y - y) < 10)) continue;
      this.mines.push({
        id: ++this.id, ownerId: t.id, x, y,
        damage: t.damage, splash: cfg.splash, color: cfg.color,
      });
      return true;
    }
    return false;
  }

  private layMines(t: Tower) {
    const cfg = TOWER_CONFIG[t.type];
    const existing = this.mines.filter((m) => m.ownerId === t.id).length;
    const capacity = t.level + 2;
    if (existing >= capacity) return;
    const full = !t.initialized || t.refillAll;
    const need = full ? capacity - existing : 1;
    t.initialized = true;
    t.refillAll = false;
    const spot = this.nearestWaterPoint(t.x, t.y, t.range);
    if (!spot) return;
    let placed = 0;
    for (let i = 0; i < need; i++) {
      if (!this.placeMine(t, spot)) break;
      placed++;
    }
    if (!placed) return;
    this.burst(spot.point.x, spot.point.y, 0.3, 6, cfg.color, 55, 0.1, 0.4);
    this.audio.fire('coastal');
  }

  private detonateMine(mine: NavalMine) {
    let triggered = false;
    for (const e of this.enemies) {
      if (e.dead || !towerTargetsKind('mine', e.kind)) continue;
      if (Math.hypot(e.x - mine.x, e.y - mine.y) <= mine.splash) {
        this.damageEnemy(e, mine.damage);
        triggered = true;
      }
    }
    if (!triggered) return;
    this.effects.push({
      x: mine.x, y: mine.y, z: 0.45, r: 6, maxR: mine.splash, life: 0.42, maxLife: 0.42,
      color: mine.color, kind: 'ring',
    });
    this.effects.push({
      x: mine.x, y: mine.y, z: 0.45, r: 2, maxR: Math.min(mine.splash * 0.5, 18), life: 0.2, maxLife: 0.2,
      color: '#fff0c8', kind: 'flash',
    });
    this.burst(mine.x, mine.y, 0.45, 16, mine.color, 95, 0.12, 0.5);
    for (let i = 0; i < 6; i++) {
      this.particles.push({
        id: ++this.id,
        x: mine.x + (Math.random() - 0.5) * 12,
        y: mine.y + (Math.random() - 0.5) * 12,
        z: 0.2,
        vx: 0, vy: 160 + Math.random() * 120, vz: 0,
        life: 0.45, maxLife: 0.45,
        color: '#bfe6f2', size: 0.12 + Math.random() * 0.1,
      });
    }
    this.view.shake(0.06);
    this.audio.explode(false, this.panOf(mine.x));
  }

  private hit(p: Projectile) {
    p.alive = false;
    const px = p.lastX;
    const py = p.lastY;
    const hitZ = p.target?.kind === 'air' ? 1.3 : 0.5;
    this.audio.hit(this.panOf(px));

    if (p.type === 'laser') {
      this.effects.push({
        x: px, y: py, z: hitZ, r: 0, maxR: 0, life: 0.14, maxLife: 0.14,
        color: '#ffffff', color2: '#79e2d6', kind: 'beam',
        points: [{ x: p.originX, y: p.originY }, { x: px, y: py }], width: 0.1,
      });
    }

    const arcPoints: Point[] = p.type === 'tesla'
      ? [{ x: p.originX, y: p.originY }, { x: px, y: py }]
      : [];

    if (p.splash > 0) {
      for (const e of this.enemies) {
        if (e.dead || !towerTargetsKind(p.type, e.kind)) continue;
        if (Math.hypot(e.x - px, e.y - py) <= p.splash) this.damageEnemy(e, p.damage, p.pierceArmor);
      }
      this.effects.push({
        x: px, y: py, z: hitZ, r: p.splash * 0.55, maxR: p.splash,
        life: 0.18, maxLife: 0.18, color: p.color, kind: 'ring',
      });
      this.burst(px, py, hitZ, 6, '#fff0c8', 80, 0.07, 0.3);
      this.smokePuff(px, py, hitZ, 7);
      this.audio.explode(false, this.panOf(px));
      this.view.shake(0.03);
    } else {
      let hitAny = false;
      if (p.target && !p.target.dead && towerTargetsKind(p.type, p.target.kind)
          && Math.hypot(p.target.x - px, p.target.y - py) <= 18) {
        this.damageEnemy(p.target, p.damage, p.pierceArmor);
        hitAny = true;
      }
      if (p.chain > 0) {
        const candidates = this.enemies
          .filter((e) => !e.dead && towerTargetsKind(p.type, e.kind) && e !== p.target
            && Math.hypot(e.x - px, e.y - py) <= 95)
          .sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))
          .slice(0, p.chain);
        candidates.forEach((e) => {
          this.damageEnemy(e, p.damage * 0.6, p.pierceArmor);
          if (arcPoints.length) arcPoints.push({ x: e.x, y: e.y });
        });
        hitAny = true;
      }
      if (arcPoints.length > 1) {
        this.effects.push({
          x: px, y: py, z: hitZ, r: 0, maxR: 0, life: 0.3, maxLife: 0.3,
          color: '#f0e6ff', color2: p.color, kind: 'arc', points: arcPoints, width: 0.07,
        });
        this.burst(px, py, hitZ, 4, p.color, 60, 0.06, 0.24);
        this.smokePuff(px, py, hitZ, 5);
      } else if (hitAny) {
        this.burst(px, py, hitZ, 3, p.color, 55, 0.055, 0.22);
        this.smokePuff(px, py, hitZ, p.type === 'railgun' ? 6 : 4);
      }
    }
  }

  private reachBase(e: Enemy) {
    e.dead = true;
    this.runLeaked++;
    this.effects.push({ x: e.x, y: e.y, z: 0.5, r: 6, maxR: 30, life: 0.5, maxLife: 0.5, color: '#e35d5d', kind: 'ring' });
    this.burst(e.x, e.y, 0.5, 10, '#e35d5d', 80, 0.12, 0.6);
    this.audio.leak();
    if (this.infiniteLives) return;
    this.lives -= e.damage;
    if (this.lives <= 0) {
      this.lives = 0;
      this.status = 'lost';
      this.showResult(false);
    }
  }

  private update(dt: number) {
    const sdt = dt * this.speed;
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) $('banner').classList.add('hidden');
    }
    if (this.paused) return;

    // 胜负已定：冻结波次/单位模拟，仅保留特效与烟雾余韵（结果面板背景仍有动画）
    if (this.status === 'won' || this.status === 'lost') {
      this.decayVisuals(sdt);
      return;
    }

    if (this.status === 'cleared') {
      this.countdown -= sdt;
      if (this.countdown <= 0) this.startWave(false);
    }

    if (this.status === 'wave') {
      this.waveTime += sdt;
      for (let i = 0; i < this.schedule.length && this.schedule[i].time <= this.waveTime;) {
        if (this.spawn(this.schedule[i].group)) this.schedule.splice(i, 1);
        else i++; // 入口被占，保留任务下一帧重试，不阻塞其它路线
      }
      if (this.endlessSpawn) {
        const stream = this.endlessSpawn;
        if (!stream.tasks.length) this.endlessSpawn = null;
        for (let i = stream.index; this.endlessSpawn && i < stream.tasks.length && stream.tasks[i].time <= this.waveTime;) {
          if (this.spawn(stream.tasks[i].group)) {
            this.endlessSpawned++;
            if (i === stream.index) stream.index++;
            else stream.tasks.splice(i, 1);
          } else i++;
        }
        if (this.endlessSpawn && stream.index >= stream.tasks.length && this.waveTime >= stream.cycleStart + stream.cycleLength) {
          stream.tasks.forEach((task) => { task.time += stream.cycleLength; });
          stream.cycleStart += stream.cycleLength;
          stream.index = 0;
        }
      }

      const deco = this.level.theme.deco;
      const groundDust = deco === 'space' ? '#9fb6d8'
        : deco === 'city' || deco === 'rails' ? '#9a9a92'
        : deco === 'snow' ? '#e2edf0'
        : deco === 'desert' ? '#c6a878' : '#8c795c';

      for (const e of this.enemies) {
        if (e.dead) continue;
        const eCfg = ENEMY_CONFIG[e.type];
        if (eCfg.ability === 'regen' && e.hp < e.maxHp) {
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.008 * sdt);
        }
        let moveSpeed = e.speed;
        if (eCfg.ability === 'dash') {
          e.dashTimer = (e.dashTimer ?? 0) - sdt;
          if (e.dashTimer <= 0) { e.dashTimer = 4.5; e.dashActive = 1.1; }
          if ((e.dashActive ?? 0) > 0) {
            e.dashActive = Math.max(0, e.dashActive - sdt);
            moveSpeed *= 1.7;
          }
        }
        const before = e.traveled;
        const next = e.path.points[e.index + 1];
        if (!next) { this.reachBase(e); continue; }
        const dx = next.x - e.x;
        const dy = next.y - e.y;
        const d = Math.hypot(dx, dy);
        const step = moveSpeed * sdt;
        e.angle = Math.atan2(dy, dx);
        if (d <= step) {
          e.x = next.x; e.y = next.y;
          e.traveled += d;
          e.index += 1;
          if (e.index >= e.path.points.length - 1) this.reachBase(e);
        } else {
          e.x += (dx / d) * step;
          e.y += (dy / d) * step;
          e.traveled += step;
        }
        if (e.kind === 'ground' && e.type !== 'infantry'
          && Math.floor(e.traveled / 11) !== Math.floor(before / 11)) {
          this.dust(e.x, e.y, groundDust, 3);
        } else if (e.kind === 'water'
          && Math.floor(e.traveled / 14) !== Math.floor(before / 14)) {
          this.dust(e.x, e.y, '#bfe6f2', 2);
        }
      }

      this.enforceSpacing();

      for (const t of this.towers) {
        if (t.recoil && t.recoil > 0) t.recoil = Math.max(0, t.recoil - sdt * 7);
        t.cooldown -= sdt;
        if (t.cooldown > 0) continue;
        const cfg = TOWER_CONFIG[t.type];
        if (cfg.minelayer) {
          this.layMines(t);
          t.cooldown = 1 / t.fireRate;
          continue;
          
        }
        const target = this.findTarget(t);
        if (target) { this.fire(t, target); t.cooldown = 1 / t.fireRate; }
      }

      const detonated = new Set<number>();
      for (const mine of this.mines) {
        for (const e of this.enemies) {
          if (e.dead || !towerTargetsKind('mine', e.kind)) continue;
          if (Math.hypot(e.x - mine.x, e.y - mine.y) <= Math.max(12, e.size * 0.6)) {
            this.detonateMine(mine);
            detonated.add(mine.id);
            break;
          }
        }
      }
      if (detonated.size) this.mines = this.mines.filter((m) => !detonated.has(m.id));

      for (const p of this.projectiles) {
        if (!p.alive) continue;
        const step = p.speed * sdt;
        const segX = p.x, segY = p.y;
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.distance += step;
        p.lastX = p.x;
        p.lastY = p.y;
        if (p.x < 0 || p.x > WIDTH || p.y < 0 || p.y > HEIGHT) { p.alive = false; continue; }
        let hitT: number | null = null;
        let hitEnemy: Enemy | null = null;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const reach = Math.max(9, e.size * 0.6 + 3);
          const t = this.segmentHitT(segX, segY, p.x, p.y, e.x, e.y, reach);
          if (t !== null) { hitT = t; hitEnemy = e; break; }
        }
        if (hitT !== null) {
          p.x = segX + (p.x - segX) * hitT;
          p.y = segY + (p.y - segY) * hitT;
          p.lastX = p.x;
          p.lastY = p.y;
          if (hitEnemy) p.target = hitEnemy;
          this.hit(p);
          continue;
        }
        if (p.distance >= p.maxDistance) this.hit(p);
      }

      this.compact(this.enemies, (e) => !e.dead);
      this.compact(this.projectiles, (p) => p.alive);

      this.completeWaveIfIdle();
    }

    this.decayVisuals(sdt);
  }

  /** 特效生命衰减与粒子物理：抽出共用，胜负冻结时同样维持余韵动画 */
  private decayVisuals(sdt: number) {
    for (const ef of this.effects) ef.life -= sdt;
    this.compact(this.effects, (ef) => ef.life > 0);
    for (const p of this.particles) {
      p.life -= sdt;
      if (!p.smoke) {
        p.x += p.vx * sdt;
        p.y += p.vz * sdt;
        p.z += p.vy * sdt;
        p.vy -= 190 * sdt;
        p.vx *= 0.97;
        p.vz *= 0.97;
        if (p.z < 0) { p.z = 0; p.vy *= -0.25; }
      }
    }
    this.compact(this.particles, (p) => p.life > 0);
  }

  /** 原地压实数组：避免 filter 产生中间数组，热路径零 GC 分配 */
  private compact<T>(arr: T[], keep: (item: T) => boolean) {
    let w = 0;
    for (let i = 0; i < arr.length; i++) {
      if (keep(arr[i])) arr[w++] = arr[i];
    }
    arr.length = w;
  }

  private loop = (now: number) => {
    const rawDt = (now - this.lastTime) / 1000;
    const dt = Math.min(0.05, rawDt);
    this.lastTime = now;
    this.update(dt);
    this.render();
    const weather = this.view.getWeatherState();
    this.audio.setWeather(weather.kind, weather.weight, weather.wind);
    this.syncUI();
    if (this.showFps && rawDt > 0 && rawDt < 1) {
      this.fpsFrames++;
      this.fpsElapsed += rawDt;
      if (this.fpsElapsed >= 0.5) {
        this.el('fps-counter').textContent = `${Math.round(this.fpsFrames / this.fpsElapsed)} FPS`;
        this.fpsFrames = 0;
        this.fpsElapsed = 0;
      }
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private render() {
    this.view.render({
      towers: this.towers,
      enemies: this.enemies,
      projectiles: this.projectiles,
      effects: this.effects,
      particles: this.particles,
      selected: this.selected,
      buildType: this.buildType,
      hoverTile: this.hoverTile,
      pathTiles: this.pathTiles,
      mines: this.mines,
      gold: this.infiniteGold ? Number.MAX_SAFE_INTEGER : this.gold,
    });
  }

  private showResult(win: boolean) {
    const base = tileToPixel(BASE_TILE[0], BASE_TILE[1]);
    this.view.cinematicFocus(base.x, base.y);
    this.view.shake(win ? 0.05 : 0.18);
    $('result-title').textContent = win ? '防线守住了' : '基地失守';
    // 战报统计：击杀 / 漏怪 / 用时（胜负通用）
    const secs = Math.max(1, Math.round((performance.now() - this.runStartTime) / 1000));
    $('rstat-kills').textContent = String(this.runKills);
    $('rstat-leaked').textContent = String(this.runLeaked);
    $('rstat-time').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const starsEl = $('result-stars');
    if (this.isTest) {
      // 测试关卡不写入解锁进度与星级，结算只展示本轮配置与战报
      starsEl.hidden = true;
      $('result-title').textContent = win ? '测试结束' : '基地失守';
      $('result-desc').textContent = `${testConfigSummary(this.testConfig)} · 本轮漏怪 ${this.runLeaked}`;
      ($('btn-next') as HTMLButtonElement).style.display = 'none';
      $('result').classList.remove('hidden');
      if (win) this.audio.win(); else this.audio.lose();
      this.syncAll();
      return;
    }
    if (win) {
      // 解锁下一关并记录最佳星级（按剩余生命比例评定）
      this.unlocked = Math.max(this.unlocked, Math.min(LEVELS.length, this.level.id + 1));
      const stars = starsFor(this.lives, this.level.lives);
      this.stars[this.level.id] = Math.max(this.stars[this.level.id] ?? 0, stars);
      this.saveProgress();
      this.refreshLevelOptions();
      this.uiCache.towerKey = '';
      this.syncTowerList();
      // 星星逐个「砸落」入场，空星静态置灰
      starsEl.hidden = false;
      starsEl.innerHTML = Array.from({ length: 3 }, (_, i) =>
        i < stars
          ? `<span class="star lit" style="animation-delay:${(0.15 + i * 0.2).toFixed(2)}s">★</span>`
          : '<span class="star dim">★</span>',
      ).join('');
      $('result-desc').textContent = `第 ${this.level.id} 关「${this.level.name}」完成，剩余基地生命 ${this.lives}。`;
    } else {
      starsEl.hidden = true;
      $('result-desc').textContent = `第 ${this.level.id} 关作战失败，调整部署后再试一次。`;
    }
    ($('btn-next') as HTMLButtonElement).style.display = win && this.level.id < LEVELS.length ? '' : 'none';
    $('result').classList.remove('hidden');
    if (win) this.audio.win(); else this.audio.lose();
    this.syncAll();
  }

  private syncAll() {
    this.syncTowerList();
    this.syncInfo();
    this.syncUI();
  }

  private syncInfo() {
    const t = this.selected;
    if (!t) {
      $('info-priority').classList.add('hidden');
      if (this.buildType) {
        this.showWeaponPreview(this.buildType);
      } else {
        $('info-empty').classList.remove('hidden');
        $('info-detail').classList.add('hidden');
      }
      return;
    }
    $('info-empty').classList.add('hidden');
    $('info-detail').classList.remove('hidden');
    const cfg = TOWER_CONFIG[t.type];
    const labels = cfg.minelayer ? ['等级', '伤害', '爆炸半径', '布雷周期', '探测范围'] : ['等级', '伤害', '射程', '射速', '目标'];
    labels.forEach((label, i) => { $(`info-k${i + 1}`).textContent = label; });
    $('info-desc').classList.remove('counter');
    $('info-actions').classList.remove('hidden');
    $('info-priority').classList.toggle('hidden', !!cfg.minelayer);
    this.setInfoIcon(t.type, cfg.color, '防御塔图鉴');
    $('info-name').textContent = `${cfg.name} Lv.${t.level}`;
    $('info-tags').innerHTML = `<span class="tag">造价 ${t.totalCost}</span>${cfg.minelayer ? '' : `<span class="tag alt">优先 ${TARGET_MODE_LABEL[t.targetMode]}</span>`}${cfg.minelayer ? `<span class="tag alt">每次布雷 ${t.level + 2} 颗</span>` : ''}${cfg.pierceArmor ? '<span class="tag alt">穿甲</span>' : ''}${cfg.chain ? `<span class="tag alt">连锁 ${cfg.chain}</span>` : ''}${cfg.splash && !cfg.minelayer ? `<span class="tag alt">溅射 ${cfg.splash}</span>` : ''}`;
    $('info-level').textContent = `${t.level} / ${MAX_LEVEL}`;
    $('info-damage').textContent = Math.round(t.damage).toString();
    $('info-range').textContent = cfg.minelayer ? Math.round(TOWER_CONFIG.mine.splash).toString() : Math.round(t.range).toString();
    $('info-rate').textContent = cfg.minelayer ? `${(1 / t.fireRate).toFixed(1)} 秒` : `${t.fireRate.toFixed(1)} /秒`;
    $('info-target').textContent = cfg.minelayer ? Math.round(t.range).toString() : cfg.targets.map((x) => x === 'ground' ? '地面' : x === 'air' ? '空中' : '水路').join('/');
    $('info-desc').textContent = cfg.desc;
    $('priority-options').querySelectorAll<HTMLButtonElement>('.priority-btn').forEach((btn) => {
      const active = btn.dataset.mode === t.targetMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.syncUpgradeButton();
    ($('btn-sell') as HTMLButtonElement).textContent = `出售 +${Math.round(t.totalCost * SELL_REFUND)}`;
  }

  private syncUpgradeButton() {
    const t = this.selected;
    if (!t || this.el('detail-modal').classList.contains('hidden')) return;
    const cost = this.upgradeCost(t);
    const key = `${t.id}|${t.level}|${this.gold}`;
    if (this.uiCache.upgradeKey === key) return; // 选中塔与金币未变则跳过
    this.uiCache.upgradeKey = key;
    const up = this.el('btn-upgrade') as HTMLButtonElement;
    up.textContent = t.level >= MAX_LEVEL ? '已满级' : `升级 ${cost}`;
    up.disabled = t.level >= MAX_LEVEL || !this.canAfford(cost);
  }

  /** 下一波兵种组成预告：按兵种聚合数量，如「机甲×3 坦克×6」 */
  private nextWaveText(): string | null {
    const wave = this.level.waves[this.waveIndex + 1];
    if (!wave) return null;
    const counts = new Map<EnemyType, number>();
    for (const g of wave.groups) counts.set(g.type, (counts.get(g.type) ?? 0) + this.effectiveCount(g));
    return [...counts.entries()].map(([t, n]) => `${ENEMY_CONFIG[t].name}×${n}`).join(' ');
  }

  private syncUI() {
    const c = this.uiCache;
    const levelText = this.isTest ? '测' : String(this.level.id);
    if (c.level !== levelText) {
      c.level = levelText;
      this.el('stat-level').textContent = levelText;
    }
    const goldText = this.infiniteGold ? '∞' : String(this.gold);
    if (c.gold !== goldText) {
      const goldEl = this.el('stat-gold');
      goldEl.textContent = goldText;
      if (c.gold) {
        goldEl.classList.remove('pop');
        void goldEl.offsetWidth;
        goldEl.classList.add('pop');
      }
      c.gold = goldText;
    }
    const livesText = this.infiniteLives ? '∞' : String(this.lives);
    if (c.lives !== livesText) {
      this.el('stat-lives').textContent = livesText;
      c.lives = livesText;
    }
    const waveText = this.isTest && this.testConfig.troopInfinite
      ? `${Math.max(1, this.waveIndex + 1)} / ∞`
      : `${Math.max(0, this.waveIndex + 1)} / ${this.level.waves.length}`;
    if (c.wave !== waveText) {
      this.el('stat-wave').textContent = waveText;
      c.wave = waveText;
    }
    const state = this.view.getWeatherState();
    const badge = this.weatherMode === 'off' ? '无天气' : state.kind ? WEATHER_LABELS[state.kind] : '晴朗';
    if (c.weather !== badge) {
      c.weather = badge;
      this.el('weather-badge').textContent = badge;
    }

    const wave = this.level.waves[this.waveIndex];
    const totalEnemies = wave ? wave.groups.reduce((sum, g) => sum + this.effectiveCount(g), 0) : 0;
    let progress = 0;
    if (this.status === 'wave' && totalEnemies > 0) {
      const remaining = this.enemies.length + this.schedule.length;
      progress = (this.waveIndex + 1 - remaining / totalEnemies) / this.level.waves.length;
    } else if (this.status === 'cleared' || this.status === 'won') {
      progress = (this.waveIndex + 1) / this.level.waves.length;
    } else if (this.status === 'lost') {
      progress = this.waveIndex / this.level.waves.length;
    }
    const progressPct = Math.round(Math.max(0, Math.min(100, progress * 100)) * 10) / 10;
    if (c.progress !== progressPct) {
      this.el('wave-progress-bar').style.width = `${progressPct}%`;
      c.progress = progressPct;
    }

    const prevStatus = c.status;
    if (c.status !== this.status) {
      const hudLabels: Record<string, string> = { ready: '待命', wave: '作战中', cleared: '整备', won: '胜利', lost: '失败' };
      this.el('stage-hud').setAttribute('data-state', this.status);
      this.el('hud-status').textContent = hudLabels[this.status];
      c.status = this.status;
      c.remaining = -1;
    }

    const info = this.el('wave-info');
    const start = this.el('btn-start') as HTMLButtonElement;
    if (this.endlessSpawn) {
      c.remaining = -1;
      info.textContent = `无限出兵中 · 已生成 ${this.endlessSpawned} · 点击「结束测试」收尾`;
    } else if (this.status === 'wave') {
      const remaining = this.enemies.length + this.schedule.length;
      if (c.remaining !== remaining) {
        info.textContent = `第 ${this.waveIndex + 1} 波进行中 · 剩余敌人 ${remaining}`;
        c.remaining = remaining;
      }
    } else if (this.status === 'cleared') {
      // 倒计时逐秒变化，保持每帧刷新（textContent 同值写入代价可忽略）
      const next = this.nextWaveText();
      info.textContent = next
        ? `本波清空 · ${Math.ceil(this.countdown)} 秒后开始 · ${next}`
        : `本波清空 · ${Math.ceil(this.countdown)} 秒后自动开始下一波`;
    } else if (prevStatus !== this.status) {
      if (this.status === 'won') info.textContent = '全部波次完成，防线守住了';
      else if (this.status === 'lost') info.textContent = '基地失守，作战失败';
      else {
        const next = this.nextWaveText();
        const action = this.isTest && this.testConfig.troopInfinite ? '开始无限出兵' : '开始波次';
        info.textContent = next ? `准备部署，点击「${action}」 · ${next}` : `准备部署，点击「${action}」`;
      }
    }
    const startState = this.endlessSpawn ? 'endless' : this.status;
    if (c.startState !== startState) {
      c.startState = startState;
      if (startState === 'endless') { start.textContent = '持续出兵中'; start.disabled = true; }
      else if (this.status === 'wave') { start.textContent = '作战中'; start.disabled = true; }
      else if (this.status === 'cleared') {
        start.textContent = this.infiniteGold ? '提前开始' : `提前开始 +${WAVE_BREAK_BONUS}`;
        start.disabled = false;
      }
      else if (this.status === 'won' || this.status === 'lost') { start.disabled = true; }
      else {
        start.textContent = this.isTest && this.testConfig.troopInfinite ? '开始无限出兵' : '开始波次';
        start.disabled = false;
      }
    }
    this.syncTowerList();
    this.syncUpgradeButton();
  }
}
