/**
 * 地图布局生成 / 校验工具
 *
 * 用法：
 *   node scripts/maps.ts --dump     从 src/levels.ts 抽取当前布局写入 scripts/maps-seed.json（基准）
 *   node scripts/maps.ts           重新生成 30 关的地面/水路布局并写回 src/levels.ts
 *   node scripts/maps.ts --print   打印布局 ASCII 预览与各项指标（不写文件）
 *   node scripts/maps.ts --check   只做校验（不写文件），用于回归
 *   node scripts/maps.ts --level 20  只处理指定关卡（配合 --print / --check）
 *
 * 布局模型：
 *   一条路线 = 入口行(startY) + 有序折点(列,行) + 出口(endX,endY)。
 *   相邻折点列严格递增、行互不相同，因此每条路线都是横竖交替的正交折线，
 *   折点可落在全图任意行列 —— 即“全图范围内自然拐弯”。
 *
 * 优化目标（对应需求）：
 *   1. 降低陆地与水路的“长段并行”：同线重叠代价最高，贴行其次，相隔两格轻微；
 *   2. 陆地入口固定：沿用基准布局的首个航点；
 *   3. 水路入口不再集中在底部：允许中部进入，并对入口/出口分散度计价；
 *   4. 全图自然拐弯：对超长直段与缺折点计价；
 *   5. 局部不过度拥挤/空旷：路线密度热度图（剔除基地周边固有汇聚）+ 空区相对基准项。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

declare const process: { argv: string[]; exitCode?: number };

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const LEVELS_FILE = resolve(ROOT, 'src/levels.ts');
const SEED_FILE = resolve(HERE, 'maps-seed.json');

const COLS = 24;
const ROWS = 15;
const BASE: [number, number] = [22, 7];

/** 水路入口允许的行区间：中部 5~10、底部 11~14 */
const WATER_ENTRY_MIN = 5;
const WATER_ENTRY_MAX = 14;
/** 水路出口行区间（避开基地格 (22,7)） */
const WATER_END_MIN = 8;
const WATER_END_MAX = 14;
/** 折点列区间 */
const TURN_COL_MIN = 1;
const TURN_COL_MAX = 21;
/** 基地周边视为“天然汇聚区”，不计入拥挤统计 */
const BASE_MERGE_RADIUS = 2;

type Pt = [number, number];
type Kind = 'ground' | 'water';

interface Lane {
  startY: number;
  turns: Pt[];
  endX: number;
  endY: number;
}

interface SeedLevel {
  ground: Pt[][];
  water: Pt[][];
}

// ---------------------------------------------------------------- 布局解析

/** 从基准航点还原为可编辑的路线参数 */
function laneFromWaypoints(pts: Pt[]): Lane {
  const startY = pts[0][1];
  const turns: Pt[] = [];
  for (let j = 1; j < pts.length - 1; j++) {
    const prev = pts[j - 1];
    const cur = pts[j];
    const next = pts[j + 1];
    const inH = prev[1] === cur[1];
    const outH = cur[1] === next[1];
    // 竖段接横段的拐点即折点：(列=竖段所在列, 行=横段所在行)
    if (!inH && outH) turns.push([cur[0], cur[1]]);
  }
  const last = pts[pts.length - 1];
  return { startY, turns, endX: last[0], endY: last[1] };
}

/** 路线参数还原为航点序列 */
function laneToWaypoints(lane: Lane): Pt[] {
  const pts: Pt[] = [[0, lane.startY]];
  let cy = lane.startY;
  for (const [tx, ty] of lane.turns) {
    const last = pts[pts.length - 1];
    if (last[0] !== tx) pts.push([tx, cy]);
    if (cy !== ty) pts.push([tx, ty]);
    cy = ty;
  }
  const last = pts[pts.length - 1];
  if (last[0] !== lane.endX) pts.push([lane.endX, cy]);
  if (cy !== lane.endY) pts.push([lane.endX, lane.endY]);
  return pts;
}

interface Seg {
  h: boolean;
  fixed: number;
  lo: number;
  hi: number;
}

function segmentsOf(pts: Pt[]): Seg[] {
  const segs: Seg[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    if (x1 === x2 && y1 === y2) continue;
    if (y1 === y2) segs.push({ h: true, fixed: y1, lo: Math.min(x1, x2), hi: Math.max(x1, x2) });
    else segs.push({ h: false, fixed: x1, lo: Math.min(y1, y2), hi: Math.max(y1, y2) });
  }
  return segs;
}

function lengthOf(segs: Seg[]): number {
  let sum = 0;
  for (const s of segs) sum += s.hi - s.lo;
  return sum;
}

// ---------------------------------------------------------------- 指标计算

export interface Metrics {
  lanes: number;
  totalLength: number;
  laneLengths: number[];
  /** 陆水路同线重叠格数（真正压在一起） */
  gwOverlap: number;
  /** 陆水路贴行（相隔 1 格）总长度 */
  gwAdjacent: number;
  /** 陆水路相隔 2 格的长段并行长度 */
  gwNear: number;
  /** 同类路线同线重叠长度 */
  sameOverlap: number;
  /** 同类路线贴行长度 */
  sameAdjacent: number;
  /** 陆地跨水（形成桥）次数 */
  gwCross: number;
  /** 同类路线互相穿越次数 */
  sameCross: number;
  /** 路线自身折叠（自己贴近自己的平行长段）长度 */
  fold: number;
  /** 路线拥挤量（3 条以上路线靠近，剔除基地周边） */
  crowd: number;
  /** 空区量：到最近路线的距离超出 3 格的累加 */
  empty: number;
  waterEntries: number[];
}

function evaluate(lanes: Lane[], kinds: Kind[]): Metrics {
  const wps = lanes.map((l) => laneToWaypoints(l));
  const segs = wps.map((p) => segmentsOf(p));
  const m: Metrics = {
    lanes: lanes.length,
    totalLength: 0,
    laneLengths: segs.map(lengthOf),
    gwOverlap: 0,
    gwAdjacent: 0,
    gwNear: 0,
    sameOverlap: 0,
    sameAdjacent: 0,
    gwCross: 0,
    sameCross: 0,
    fold: 0,
    crowd: 0,
    empty: 0,
    waterEntries: [],
  };
  for (const s of segs) m.totalLength += lengthOf(s);
  m.waterEntries = lanes.map((l, i) => (kinds[i] === 'water' ? l.startY : -1)).filter((v) => v >= 0);

  // 路线两两比较：并行贴行 / 同线重叠 / 交叉
  for (let i = 0; i < lanes.length; i++) {
    for (let j = i + 1; j < lanes.length; j++) {
      const crossKind = kinds[i] !== kinds[j];
      for (const a of segs[i]) {
        for (const b of segs[j]) {
          if (a.h !== b.h) {
            const h = a.h ? a : b;
            const v = a.h ? b : a;
            if (h.lo <= v.fixed && v.fixed <= h.hi && v.lo <= h.fixed && h.fixed <= v.hi) {
              if (crossKind) m.gwCross += 1;
              else m.sameCross += 1;
            }
            continue;
          }
          const d = Math.abs(a.fixed - b.fixed);
          const overlap = Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
          if (overlap <= 0) continue;
          if (d === 0) {
            if (crossKind) m.gwOverlap += overlap;
            else m.sameOverlap += overlap;
          } else if (d === 1) {
            if (crossKind) m.gwAdjacent += Math.max(0, overlap - ADJ_FREE);
            else m.sameAdjacent += Math.max(0, overlap - SAME_ADJ_FREE);
          } else if (d === 2) {
            if (crossKind) m.gwNear += Math.max(0, overlap - NEAR_FREE);
            else m.sameAdjacent += Math.max(0, overlap - NEAR_FREE);
          }
        }
      }
    }
  }

  // 路线自身折叠：同一条路线内贴近自己的平行长段
  for (const laneSegs of segs) {
    for (let a = 0; a < laneSegs.length; a++) {
      for (let b = a + 1; b < laneSegs.length; b++) {
        const s1 = laneSegs[a];
        const s2 = laneSegs[b];
        if (s1.h !== s2.h) continue;
        const d = Math.abs(s1.fixed - s2.fixed);
        if (d > 2) continue;
        const overlap = Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo);
        if (overlap > 0) m.fold += overlap;
      }
    }
  }

  // 热度图：每格附近（切比雪夫距离 1）出现的路线条数
  const near = new Int16Array(COLS * ROWS);
  const allTiles = new Set<number>();
  lanes.forEach((lane, li) => {
    const mark = new Uint8Array(COLS * ROWS);
    for (const [x, y] of wps[li]) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          mark[ny * COLS + nx] = 1;
        }
      }
    }
    for (let i = 0; i < near.length; i++) if (mark[i]) near[i] += 1;
    for (const [x, y] of wps[li]) allTiles.add(y * COLS + x);
  });
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (Math.max(Math.abs(x - BASE[0]), Math.abs(y - BASE[1])) <= BASE_MERGE_RADIUS) continue;
      const n = near[y * COLS + x];
      if (n > 2) m.crowd += n - 2;
    }
  }

  // 空区：到最近路线的切比雪夫距离
  const dist = new Int16Array(COLS * ROWS).fill(99);
  const queue: number[] = [];
  for (const t of allTiles) {
    dist[t] = 0;
    queue.push(t);
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % COLS;
    const cy = (cur - cx) / COLS;
    const nd = dist[cur] + 1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const ni = ny * COLS + nx;
        if (dist[ni] > nd) {
          dist[ni] = nd;
          queue.push(ni);
        }
      }
    }
  }
  for (let i = 0; i < dist.length; i++) {
    const d = dist[i] - 3;
    if (d > 0) m.empty += d;
  }
  return m;
}

// ---------------------------------------------------------------- 代价函数

interface Weights {
  gwOverlap: number;
  gwAdjacent: number;
  gwNear: number;
  sameOverlap: number;
  sameAdjacent: number;
  sameCross: number;
  bridge: number;
  fold0: number;
  fold1: number;
  fold2: number;
  fold3: number;
  fold4: number;
  crowd: number;
  empty: number;
  lengthTotal: number;
  lengthLane: number;
  shortSeg: number;
  longRun: number;
  monotone: number;
  turns: number;
  drift: number;
  entryBottom: number;
  entryNear: number;
  exitNear: number;
}

const W: Weights = {
  gwOverlap: 9,
  gwAdjacent: 2.5,
  gwNear: 0.6,
  sameOverlap: 16,
  sameAdjacent: 3,
  sameCross: 6,
  bridge: 1.5,
  fold0: 10,
  fold1: 6,
  fold2: 3.5,
  fold3: 1,
  fold4: 0.3,
  crowd: 2,
  empty: 0.8,
  lengthTotal: 2,
  lengthLane: 0.3,
  shortSeg: 2,
  longRun: 2.5,
  monotone: 1.5,
  turns: 0.35,
  drift: 0.5,
  entryBottom: 26,
  entryNear: 14,
  exitNear: 6,
};

/** 并行贴行的计价：短距离并行不算问题，超过阈值才随长度计价 */
const ADJ_FREE = 3;
const NEAR_FREE = 4;
const SAME_ADJ_FREE = 2;

/** 单关优化上下文 */
interface LevelCtx {
  lanes: Lane[];
  kinds: Kind[];
  seedLanes: Lane[];
  base: Metrics;
  baseLaneLen: number[];
}

/** 计算单关的总代价（越小越好） */
function cost(ctx: LevelCtx): number {
  const m = evaluate(ctx.lanes, ctx.kinds);
  let c = 0;
  c += W.gwOverlap * m.gwOverlap;
  c += W.gwAdjacent * m.gwAdjacent;
  c += W.gwNear * m.gwNear;
  c += W.sameOverlap * m.sameOverlap;
  c += W.sameAdjacent * m.sameAdjacent;
  c += W.sameCross * m.sameCross;
  c += W.bridge * Math.max(0, m.gwCross - 2);
  c += W.crowd * m.crowd;
  // 空区：相对基准，变差按幅度计价，收益封顶（避免为了铺满地图而强行拉长路线）
  const worse = m.empty - ctx.base.empty;
  c += W.empty * (worse > 0 ? worse : -Math.min(-worse, 40));
  // 总长度保持（难度手感），单车道长度允许重新分配
  c += W.lengthTotal * Math.abs(m.totalLength - ctx.base.totalLength);
  for (let i = 0; i < ctx.lanes.length; i++) {
    c += W.lengthLane * Math.abs(m.laneLengths[i] - ctx.baseLaneLen[i]);
  }

  ctx.lanes.forEach((lane, i) => {
    const segs = segmentsOf(laneToWaypoints(lane));
    // 路线自身折叠：同一条路线出现贴近自己的平行长段（U 形折返），按间距计价
    for (let a = 0; a < segs.length; a++) {
      for (let b = a + 1; b < segs.length; b++) {
        const s1 = segs[a];
        const s2 = segs[b];
        if (s1.h !== s2.h) continue;
        const d = Math.abs(s1.fixed - s2.fixed);
        if (d > 4) continue;
        const overlap = Math.min(s1.hi, s2.hi) - Math.max(s1.lo, s2.lo);
        if (overlap <= 0) continue;
        c += (d === 0 ? W.fold0 : d === 1 ? W.fold1 : d === 2 ? W.fold2 : d === 3 ? W.fold3 : W.fold4) * overlap;
      }
    }
    // 过短路段（抖动）：除最后一段外，长度不足 2 格的都算折返噪点
    for (let s = 0; s < segs.length - 1; s++) {
      if (segs[s].hi - segs[s].lo < 2) c += W.shortSeg;
    }
    // 超长直段：折点列间距过大显得单调
    const cols = [0, ...lane.turns.map((t) => t[0]), lane.endX];
    for (let k = 1; k < cols.length; k++) {
      const gap = cols[k] - cols[k - 1];
      if (gap > 6) c += W.longRun * (gap - 6);
    }
    // 单调阶梯：连续三折点同向推进会显得像直线而非自然蛇形
    const rows = lane.turns.map((t) => t[1]);
    for (let k = 1; k + 1 < rows.length; k++) {
      const a = rows[k] - rows[k - 1];
      const b = rows[k + 1] - rows[k];
      if (a !== 0 && b !== 0 && Math.sign(a) === Math.sign(b)) c += W.monotone;
    }
    // 折点数量：过多过密都会显得杂乱
    c += W.turns * Math.abs(lane.turns.length - 4);
    if (lane.turns.length > 6) c += 1.2 * (lane.turns.length - 6);
    if (lane.turns.length < 2) c += 12;

    // 陆地路线尽量贴近原貌（入口已固定，主体形态少改动）
    if (ctx.kinds[i] === 'ground') {
      const seed = ctx.seedLanes[i];
      const n = Math.min(lane.turns.length, seed.turns.length);
      for (let k = 0; k < n; k++) {
        c += W.drift * (Math.abs(lane.turns[k][0] - seed.turns[k][0]) + Math.abs(lane.turns[k][1] - seed.turns[k][1]));
      }
      c += 1.2 * Math.abs(lane.turns.length - seed.turns.length);
    }
  });

  // 水路入口/出口分散度
  const waterIdx = ctx.kinds.map((k, i) => (k === 'water' ? i : -1)).filter((i) => i >= 0);
  if (waterIdx.length) {
    const rows = waterIdx.map((i) => ctx.lanes[i].startY);
    if (rows.every((r) => r >= 11)) c += W.entryBottom;
    for (let a = 0; a < rows.length; a++) {
      for (let b = a + 1; b < rows.length; b++) {
        if (Math.abs(rows[a] - rows[b]) <= 2) c += W.entryNear;
      }
    }
    const groundRows = ctx.kinds.map((k, i) => (k === 'ground' ? ctx.lanes[i].startY : -1)).filter((v) => v >= 0);
    for (const r of rows) {
      for (const g of groundRows) {
        if (Math.abs(r - g) <= 1) c += W.entryNear;
      }
    }
    const ends = waterIdx.map((i) => ctx.lanes[i].endY);
    for (let a = 0; a < ends.length; a++) {
      for (let b = a + 1; b < ends.length; b++) {
        if (Math.abs(ends[a] - ends[b]) <= 1) c += W.exitNear;
      }
    }
  }
  return c;
}

// ---------------------------------------------------------------- 随机与变异

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cloneLanes(lanes: Lane[]): Lane[] {
  return lanes.map((l) => ({ startY: l.startY, turns: l.turns.map((t) => [t[0], t[1]] as Pt), endX: l.endX, endY: l.endY }));
}

function laneValid(lane: Lane, kind: Kind, seedStartY: number): boolean {
  if (kind === 'ground') {
    if (lane.startY !== seedStartY) return false;
    if (lane.endX !== BASE[0] || lane.endY !== BASE[1]) return false;
  } else {
    if (lane.startY < WATER_ENTRY_MIN || lane.startY > WATER_ENTRY_MAX) return false;
    if (lane.endX !== BASE[0]) return false;
    if (lane.endY < WATER_END_MIN || lane.endY > WATER_END_MAX) return false;
    // 水路不得压过基地格：进入最后一列前的行必须已在基地行之下
    const lastRow = lane.turns.length ? lane.turns[lane.turns.length - 1][1] : lane.startY;
    if (lastRow <= BASE[1]) return false;
  }
  let prevCol = 0;
  let prevRow = lane.startY;
  for (const [c, r] of lane.turns) {
    if (c <= prevCol || c > TURN_COL_MAX || c < TURN_COL_MIN) return false;
    if (r < 0 || r >= ROWS) return false;
    if (r === prevRow) return false;
    prevCol = c;
    prevRow = r;
  }
  if (prevCol >= lane.endX) return false;
  return true;
}

/** 对某条路线做一次随机变异，返回 null 表示变异无效 */
function mutate(lane: Lane, kind: Kind, rng: () => number): Lane | null {
  const out: Lane = { startY: lane.startY, turns: lane.turns.map((t) => [t[0], t[1]] as Pt), endX: lane.endX, endY: lane.endY };
  const roll = rng();
  if (kind === 'water' && roll < 0.16) {
    out.startY = lane.startY + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * 3));
    return out;
  }
  if (kind === 'water' && roll < 0.28) {
    out.endY = lane.endY + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * 2));
    return out;
  }
  if (out.turns.length === 0) {
    const col = 3 + Math.floor(rng() * 15);
    let row = Math.floor(rng() * ROWS);
    if (row === lane.startY) row = (row + 1) % ROWS;
    out.turns = [[col, row]];
    return out;
  }
  if (roll < 0.62) {
    // 移动折点的行（横向路段的走线）
    const i = Math.floor(rng() * out.turns.length);
    const delta = (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * 3));
    out.turns[i][1] += delta;
    return out;
  }
  if (roll < 0.86) {
    // 移动折点的列（纵向路段的位置）
    const i = Math.floor(rng() * out.turns.length);
    const delta = (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * 3));
    out.turns[i][0] += delta;
    return out;
  }
  if (roll < 0.94) {
    // 新增折点：在相邻折点之间插入
    const cols = [0, ...out.turns.map((t) => t[0]), lane.endX];
    const k = Math.floor(rng() * (cols.length - 1));
    const lo = cols[k] + 1;
    const hi = cols[k + 1] - 1;
    if (lo > hi) return null;
    const col = lo + Math.floor(rng() * (hi - lo + 1));
    out.turns.push([col, Math.floor(rng() * ROWS)]);
    out.turns.sort((a, b) => a[0] - b[0]);
    return out;
  }
  // 删除折点
  if (out.turns.length <= 2) return null;
  out.turns.splice(Math.floor(rng() * out.turns.length), 1);
  return out;
}

// ---------------------------------------------------------------- 优化

/** 同类路线之间不得共享地块（地面路线的基地汇聚点除外） */
function sameKindConflict(lanes: Lane[], kinds: Kind[], index: number): boolean {
  const mine = new Set(expandTiles(laneToWaypoints(lanes[index])).map(([x, y]) => `${x},${y}`));
  for (let i = 0; i < lanes.length; i++) {
    if (i === index || kinds[i] !== kinds[index]) continue;
    for (const [x, y] of expandTiles(laneToWaypoints(lanes[i]))) {
      if (!mine.has(`${x},${y}`)) continue;
      if (kinds[index] === 'ground' && x === BASE[0] && y === BASE[1]) continue;
      return true;
    }
  }
  return false;
}

function optimizeLevel(ctx: LevelCtx, seed: number, iterations: number): Lane[] {
  const rng = mulberry32(seed);
  let cur = cloneLanes(ctx.lanes);
  let curCost = cost(ctx);
  let best = cloneLanes(cur);
  let bestCost = curCost;
  const t0 = 9;
  for (let it = 0; it < iterations; it++) {
    const temp = t0 * Math.pow(1 - it / iterations, 2) + 0.02;
    const li = Math.floor(rng() * cur.length);
    const mutated = mutate(cur[li], ctx.kinds[li], rng);
    if (!mutated) continue;
    if (!laneValid(mutated, ctx.kinds[li], ctx.seedLanes[li].startY)) continue;
    const trial = cloneLanes(cur);
    trial[li] = mutated;
    const c = cost({ ...ctx, lanes: trial });
    if (c < curCost || rng() < Math.exp((curCost - c) / temp)) {
      cur = trial;
      curCost = c;
      if (c < bestCost) {
        bestCost = c;
        best = cloneLanes(trial);
      }
    }
  }
  // 终局贪心收敛
  for (let pass = 0; pass < 8; pass++) {
    let improved = false;
    for (let li = 0; li < best.length; li++) {
      for (let k = 0; k < 50; k++) {
        const mutated = mutate(best[li], ctx.kinds[li], rng);
        if (!mutated) continue;
        if (!laneValid(mutated, ctx.kinds[li], ctx.seedLanes[li].startY)) continue;
        const trial = cloneLanes(best);
        trial[li] = mutated;
        const c = cost({ ...ctx, lanes: trial });
        if (c < bestCost) {
          bestCost = c;
          best = trial;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return best;
}

// ---------------------------------------------------------------- 数据读写

function readLevelsText(): string {
  return readFileSync(LEVELS_FILE, 'utf8');
}

/** 从 src/levels.ts 抓取每关的 ground / water 原始数组 */
function parseLevels(text: string): Record<number, SeedLevel> {
  const out: Record<number, SeedLevel> = {};
  const lines = text.split(/\r?\n/);
  let id = 0;
  for (const line of lines) {
    const idMatch = /^\s*id:\s*(\d+)/.exec(line);
    if (idMatch) id = Number(idMatch[1]);
    const m = /^\s*(ground|water):\s*\[/.exec(line);
    if (!m || !id) continue;
    const start = line.indexOf('[', line.indexOf(`${m[1]}:`));
    const end = matchBracket(line, start);
    if (end < 0) continue;
    const arr = JSON.parse(line.slice(start, end)) as Pt[][];
    if (!out[id]) out[id] = { ground: [], water: [] };
    out[id][m[1] as Kind] = arr;
  }
  return out;
}

/** 从 start 处的 '[' 开始做括号配平，返回闭合后的下标（不含） */
function matchBracket(line: string, start: number): number {
  let depth = 0;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '[') depth += 1;
    else if (line[i] === ']') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function formatLanes(lanes: Pt[][]): string {
  if (!lanes.length) return '[]';
  return `[${lanes.map((l) => `[${l.map((p) => `[${p[0]},${p[1]}]`).join(',')}]`).join(',')}]`;
}

/** 把新布局写回 src/levels.ts */
function writeLevels(text: string, layouts: Record<number, { ground: Pt[][]; water: Pt[][] }>): string {
  const lines = text.split(/\r?\n/);
  let id = 0;
  for (let li = 0; li < lines.length; li++) {
    const idMatch = /^\s*id:\s*(\d+)/.exec(lines[li]);
    if (idMatch) id = Number(idMatch[1]);
    const m = /^\s*(ground|water):\s*\[/.exec(lines[li]);
    if (!m || !id || !layouts[id]) continue;
    const kind = m[1] as Kind;
    const line = lines[li];
    const start = line.indexOf('[', line.indexOf(`${kind}:`));
    const end = matchBracket(line, start);
    if (end < 0) continue;
    const indent = /^\s*/.exec(line)![0];
    lines[li] = `${indent}${kind}: ${formatLanes(layouts[id][kind])}` + line.slice(end);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- 预览

/** 与游戏内一致的航点→地块展开 */
function expandTiles(raw: Pt[]): Pt[] {
  const out: Pt[] = [];
  const push = (x: number, y: number) => {
    if (!out.some((p) => p[0] === x && p[1] === y)) out.push([x, y]);
  };
  push(raw[0][0], raw[0][1]);
  for (let i = 0; i < raw.length - 1; i++) {
    const [x1, y1] = raw[i];
    const [x2, y2] = raw[i + 1];
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 1; s <= steps; s++) {
      push(Math.round(x1 + ((x2 - x1) * s) / steps), Math.round(y1 + ((y2 - y1) * s) / steps));
    }
  }
  return out;
}

function asciiMap(lanes: Pt[][], kinds: Kind[]): string {
  const grid: string[][] = Array.from({ length: ROWS }, () => new Array<string>(COLS).fill('.'));
  lanes.forEach((lane, li) => {
    const ch = kinds[li] === 'ground' ? 'G' : 'W';
    for (const [x, y] of expandTiles(lane)) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const cur = grid[y][x];
      grid[y][x] = cur === '.' ? ch : cur === ch ? ch : 'X';
    }
  });
  grid[BASE[1]][BASE[0]] = grid[BASE[1]][BASE[0]] === '.' ? 'B' : grid[BASE[1]][BASE[0]] === 'G' ? 'B' : 'X';
  const out = ['    ' + Array.from({ length: COLS }, (_, i) => String(i % 10)).join('')];
  for (let y = 0; y < ROWS; y++) out.push(String(y).padStart(2, ' ') + ' ' + grid[y].join(''));
  return out.join('\n');
}

// ---------------------------------------------------------------- 主流程

function loadSeed(): Record<number, SeedLevel> {
  if (process.argv.includes('--dump')) {
    const parsed = parseLevels(readLevelsText());
    writeFileSync(SEED_FILE, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    console.log(`已写出基准布局：${SEED_FILE}（${Object.keys(parsed).length} 关）`);
    process.exit(0);
  }
  return JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Record<number, SeedLevel>;
}

function buildLaneSets(seedLevel: SeedLevel): { lanes: Lane[]; kinds: Kind[] } {
  const lanes: Lane[] = [];
  const kinds: Kind[] = [];
  for (const p of seedLevel.ground) {
    lanes.push(laneFromWaypoints(p));
    kinds.push('ground');
  }
  for (const p of seedLevel.water) {
    lanes.push(laneFromWaypoints(p));
    kinds.push('water');
  }
  return { lanes, kinds };
}

function toWaypoints(lanes: Lane[], kinds: Kind[]): { ground: Pt[][]; water: Pt[][] } {
  const out: { ground: Pt[][]; water: Pt[][] } = { ground: [], water: [] };
  lanes.forEach((lane, i) => {
    (kinds[i] === 'ground' ? out.ground : out.water).push(laneToWaypoints(lane));
  });
  return out;
}

function laneSignature(pts: Pt[]): string {
  return pts.map((p) => `${p[0]},${p[1]}`).join('|');
}

/** 陆地路线相对基准的整体位移（折点行列差之和），用于衡量“改动幅度” */
function groundDrift(seedLanes: Lane[], lanes: Lane[], kinds: Kind[]): number {
  let sum = 0;
  let gi = 0;
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] !== 'ground') continue;
    const seed = seedLanes[gi];
    const lane = lanes[i];
    gi += 1;
    const n = Math.min(lane.turns.length, seed.turns.length);
    for (let k = 0; k < n; k++) {
      sum += Math.abs(lane.turns[k][0] - seed.turns[k][0]) + Math.abs(lane.turns[k][1] - seed.turns[k][1]);
    }
    sum += Math.abs(lane.turns.length - seed.turns.length) * 6;
  }
  return sum;
}

/** 硬性校验：入口保持、边界、正交性、基地占用、同类互不重叠等 */
function validateLayouts(
  seed: Record<number, SeedLevel>,
  layouts: Record<number, { ground: Pt[][]; water: Pt[][] }>,
): string[] {
  const issues: string[] = [];
  for (const id of Object.keys(layouts).map(Number).sort((a, b) => a - b)) {
    const lv = layouts[id];
    const seedLv = seed[id];
    if (lv.ground.length !== seedLv.ground.length) issues.push(`第 ${id} 关地面路线数量变化`);
    if (lv.water.length !== seedLv.water.length) issues.push(`第 ${id} 关水路路线数量变化`);
    lv.ground.forEach((pts, i) => {
      const seedEntry = seedLv.ground[i]?.[0];
      if (!seedEntry) return;
      if (pts[0][0] !== seedEntry[0] || pts[0][1] !== seedEntry[1]) {
        issues.push(`第 ${id} 关地面路线 ${i + 1} 入口被改动：(${seedEntry[0]},${seedEntry[1]}) → (${pts[0][0]},${pts[0][1]})`);
      }
      const last = pts[pts.length - 1];
      if (last[0] !== BASE[0] || last[1] !== BASE[1]) issues.push(`第 ${id} 关地面路线 ${i + 1} 未抵达基地`);
    });
    lv.water.forEach((pts, i) => {
      if (pts[0][0] !== 0) issues.push(`第 ${id} 关水路路线 ${i + 1} 未从左边界进入`);
      if (pts[0][1] < WATER_ENTRY_MIN || pts[0][1] > WATER_ENTRY_MAX) {
        issues.push(`第 ${id} 关水路路线 ${i + 1} 入口行 ${pts[0][1]} 超出允许区间`);
      }
      const last = pts[pts.length - 1];
      if (last[0] !== BASE[0]) issues.push(`第 ${id} 关水路路线 ${i + 1} 未抵达右边界`);
      if (last[1] < WATER_END_MIN || last[1] > WATER_END_MAX) issues.push(`第 ${id} 关水路路线 ${i + 1} 出口行异常`);
      if (expandTiles(pts).some(([x, y]) => x === BASE[0] && y === BASE[1])) {
        issues.push(`第 ${id} 关水路路线 ${i + 1} 压过基地格`);
      }
    });
    // 通用：边界 + 正交 + 同类不重叠
    const all: { kind: Kind; pts: Pt[] }[] = [
      ...lv.ground.map((pts) => ({ kind: 'ground' as Kind, pts })),
      ...lv.water.map((pts) => ({ kind: 'water' as Kind, pts })),
    ];
    for (const { kind, pts } of all) {
      for (const [x, y] of pts) {
        if (x < 0 || x >= COLS || y < 0 || y >= ROWS) issues.push(`第 ${id} 关 ${kind} 路线越界 (${x},${y})`);
      }
      for (let i = 0; i + 1 < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        if (x1 === x2 && y1 === y2) issues.push(`第 ${id} 关 ${kind} 路线存在重复航点`);
        else if (x1 !== x2 && y1 !== y2) issues.push(`第 ${id} 关 ${kind} 路线存在斜线段`);
      }
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        if (all[i].kind !== all[j].kind) continue;
        const sa = segmentsOf(all[i].pts);
        const sb = segmentsOf(all[j].pts);
        let overlapTiles = 0;
        let crossings = 0;
        for (const a of sa) {
          for (const b of sb) {
            if (a.h !== b.h) {
              const h = a.h ? a : b;
              const v = a.h ? b : a;
              if (h.lo <= v.fixed && v.fixed <= h.hi && v.lo <= h.fixed && h.fixed <= v.hi) crossings += 1;
              continue;
            }
            if (a.fixed !== b.fixed) continue;
            overlapTiles += Math.max(0, Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo));
          }
        }
        if (overlapTiles > 0) {
          issues.push(`第 ${id} 关两条 ${all[i].kind} 路线同线并行 ${overlapTiles} 格`);
        } else if (crossings > 4) {
          issues.push(`第 ${id} 关两条 ${all[i].kind} 路线互相穿越 ${crossings} 次`);
        }
      }
    }
  }
  return issues;
}

function main() {
  const seed = loadSeed();
  const onlyIdx = process.argv.indexOf('--level');
  const only = onlyIdx >= 0 ? Number(process.argv[onlyIdx + 1]) : null;
  const ids = Object.keys(seed).map(Number).sort((a, b) => a - b).filter((id) => only === null || id === only);
  const mode = process.argv.includes('--print') ? 'print' : process.argv.includes('--check') ? 'check' : 'write';

  const layouts: Record<number, { ground: Pt[][]; water: Pt[][] }> = {};
  const report: string[] = [];
  const totals = { gwOverlap: 0, gwAdjacent: 0, gwNear: 0, sameOverlap: 0, sameAdjacent: 0, gwCross: 0, sameCross: 0, fold: 0, crowd: 0, empty: 0, len: 0 };
  const baseTotals = { ...totals };
  const signatures = new Map<string, number>();
  let problems = 0;

  for (const id of ids) {
    const levelSeed = seed[id];
    const { lanes: seedLanes, kinds } = buildLaneSets(levelSeed);
    const baseMetrics = evaluate(seedLanes, kinds);
    const ctx: LevelCtx = {
      lanes: cloneLanes(seedLanes),
      kinds,
      seedLanes,
      base: baseMetrics,
      baseLaneLen: baseMetrics.laneLengths,
    };
    const optimized = optimizeLevel(ctx, 9173 + id * 131, 26000);
    ctx.lanes = optimized;
    const m = evaluate(optimized, kinds);
    layouts[id] = toWaypoints(optimized, kinds);

    totals.gwOverlap += m.gwOverlap;
    totals.gwAdjacent += m.gwAdjacent;
    totals.gwNear += m.gwNear;
    totals.sameOverlap += m.sameOverlap;
    totals.sameAdjacent += m.sameAdjacent;
    totals.gwCross += m.gwCross;
    totals.sameCross += m.sameCross;
    totals.fold += m.fold;
    totals.crowd += m.crowd;
    totals.empty += m.empty;
    totals.len += m.totalLength;
    baseTotals.gwOverlap += baseMetrics.gwOverlap;
    baseTotals.gwAdjacent += baseMetrics.gwAdjacent;
    baseTotals.gwNear += baseMetrics.gwNear;
    baseTotals.sameOverlap += baseMetrics.sameOverlap;
    baseTotals.sameAdjacent += baseMetrics.sameAdjacent;
    baseTotals.gwCross += baseMetrics.gwCross;
    baseTotals.sameCross += baseMetrics.sameCross;
    baseTotals.fold += baseMetrics.fold;
    baseTotals.crowd += baseMetrics.crowd;
    baseTotals.empty += baseMetrics.empty;
    baseTotals.len += baseMetrics.totalLength;

    for (const lane of [...layouts[id].ground, ...layouts[id].water]) {
      const sig = laneSignature(lane);
      if (signatures.has(sig)) {
        report.push(`  ! 第 ${id} 关路线与第 ${signatures.get(sig)} 关重复`);
        problems += 1;
      }
      signatures.set(sig, id);
    }

    report.push(
      `第 ${String(id).padStart(2)} 关 | 长 ${baseMetrics.totalLength}→${m.totalLength}` +
        ` | 同线 ${baseMetrics.gwOverlap}/${baseMetrics.sameOverlap}→${m.gwOverlap}/${m.sameOverlap}` +
        ` | 贴行 ${baseMetrics.gwAdjacent}/${baseMetrics.sameAdjacent}→${m.gwAdjacent}/${m.sameAdjacent}` +
        ` | 隔两格 ${baseMetrics.gwNear}→${m.gwNear}` +
        ` | 交叉 陆水 ${baseMetrics.gwCross}→${m.gwCross} 同类 ${baseMetrics.sameCross}→${m.sameCross}` +
        ` | 折叠 ${baseMetrics.fold}→${m.fold}` +
        ` | 拥挤 ${baseMetrics.crowd}→${m.crowd}` +
        ` | 空区 ${baseMetrics.empty}→${m.empty}` +
        ` | 陆地漂移 ${groundDrift(seedLanes, optimized, kinds)}` +
        ` | 水路入口 [${baseMetrics.waterEntries.join(',')}]→[${m.waterEntries.join(',')}]`,
    );
    if (mode === 'print') report.push(asciiMap([...layouts[id].ground, ...layouts[id].water], kinds));
  }

  console.log(report.join('\n'));
  console.log(
    `\n合计：长度 ${baseTotals.len}→${totals.len} | 同线重叠 ${baseTotals.gwOverlap + baseTotals.sameOverlap}→${totals.gwOverlap + totals.sameOverlap}` +
      ` | 贴行 ${baseTotals.gwAdjacent + baseTotals.sameAdjacent}→${totals.gwAdjacent + totals.sameAdjacent}` +
      ` | 隔两格 ${baseTotals.gwNear}→${totals.gwNear}` +
      ` | 交叉 ${baseTotals.gwCross + baseTotals.sameCross}→${totals.gwCross + totals.sameCross}` +
      ` | 折叠 ${baseTotals.fold}→${totals.fold}` +
      ` | 拥挤 ${baseTotals.crowd}→${totals.crowd} | 空区 ${baseTotals.empty}→${totals.empty}`,
  );

  const issues = validateLayouts(seed, layouts);
  if (issues.length) {
    console.error(`\n校验未通过（${issues.length} 项）：`);
    for (const it of issues.slice(0, 20)) console.error(`  - ${it}`);
    problems += issues.length;
  } else {
    console.log('校验通过：入口保持、路线正交且不越界、同类路线互不重叠、水路不压基地格。');
  }

  if (mode === 'write') {
    writeFileSync(LEVELS_FILE, writeLevels(readLevelsText(), layouts), 'utf8');
    console.log('已写回 src/levels.ts');
  }
  if (problems) {
    console.error(`\n发现 ${problems} 处问题`);
    process.exitCode = 1;
  }
}

main();
