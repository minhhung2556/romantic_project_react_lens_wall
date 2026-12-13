/** Width of a tile in CSS pixels before any scaling. The height follows from the aspect ratio. */
export const TILE_WIDTH = 150;

export interface LevelPlanInput {
  /** Number of items in the wall. */
  total: number;
  /** Usable width of the stage, in pixels. */
  width: number;
  /** Usable height of the stage, in pixels. */
  height: number;
  /** Tile width divided by tile height. */
  aspectRatio: number;
  /** Tile size of each zoom level, as a fraction of the base tile size. */
  levelFactors: readonly number[];
  minTileWidth: number;
  maxTileWidth: number;
}

/**
 * How many items each zoom level shows: as many as fit at that tile size, then all of them.
 * The result is strictly increasing and always ends with `total`.
 */
export function planLevels(input: LevelPlanInput): number[] {
  const { total, width, height, aspectRatio, levelFactors, minTileWidth, maxTileWidth } = input;
  const base = Math.max(minTileWidth, Math.min(maxTileWidth, Math.min(width, height) / 4.2));
  const counts: number[] = [];
  for (const factor of levelFactors) {
    const cellWidth = base * factor;
    if (!(cellWidth > 0)) continue;
    const fit = Math.floor(width / cellWidth) * Math.floor(height / (cellWidth / aspectRatio));
    const count = Math.min(total, fit);
    if (count > (counts[counts.length - 1] ?? 0) && count < total) counts.push(count);
  }
  counts.push(total);
  return counts;
}

export interface GridInput {
  /** Number of tiles to place. */
  count: number;
  stageWidth: number;
  stageHeight: number;
  aspectRatio: number;
  /** Empty border around the matrix, as a fraction of the shorter side of the stage. */
  padding: number;
  /** Part of a cell that the tile covers; the rest is the gap between tiles. */
  tileFill: number;
  /** Cells never grow wider than this, so a few tiles do not become huge. */
  maxCellWidth: number;
}

export interface Grid {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  /** Left and top edge of the first cell. */
  originX: number;
  originY: number;
  /** Scale that brings a tile of `TILE_WIDTH` to its resting size. */
  scale: number;
}

/** The matrix that fits `count` tiles into the stage, centred. */
export function computeGrid(input: GridInput): Grid {
  const { count, stageWidth, stageHeight, aspectRatio, padding, tileFill, maxCellWidth } = input;
  const pad = Math.min(stageWidth, stageHeight) * padding;
  const width = Math.max(1, stageWidth - pad * 2);
  const height = Math.max(1, stageHeight - pad * 2);
  const ratio = 1 / aspectRatio;
  const n = Math.max(1, count);
  let columns = Math.max(1, Math.ceil(Math.sqrt((n * width * ratio) / height)));
  let rows = Math.ceil(n / columns);
  while (rows * (width / columns) * ratio > height) {
    columns++;
    rows = Math.ceil(n / columns);
  }
  const cellWidth = Math.min(width / columns, maxCellWidth);
  const cellHeight = cellWidth * ratio;
  return {
    columns,
    rows,
    cellWidth,
    cellHeight,
    originX: (stageWidth - columns * cellWidth) / 2,
    originY: (stageHeight - rows * cellHeight) / 2,
    scale: (cellWidth * tileFill) / TILE_WIDTH,
  };
}

/** Centre of the tile at `index` in the grid. */
export function tileCentre(grid: Grid, index: number): { x: number; y: number } {
  return {
    x: grid.originX + ((index % grid.columns) + 0.5) * grid.cellWidth,
    y: grid.originY + (Math.floor(index / grid.columns) + 0.5) * grid.cellHeight,
  };
}

export interface LensInput {
  stageWidth: number;
  stageHeight: number;
  cellWidth: number;
  tileFill: number;
  /** Radius of the lens, as a fraction of the shorter side of the stage. */
  lensRadius: number;
  /** Largest width, in pixels, that the tile in the middle of the lens grows to. */
  lensMaxSize: number;
}

export interface Lens {
  /** Radius of the lens in pixels. */
  radius: number;
  /** Scale factor of a tile in the exact middle of the lens. */
  peak: number;
  /** How far neighbours are pushed away from the middle. */
  spread: number;
}

/** Size and strength of the lens for the current stage and tile size. */
export function computeLens(input: LensInput): Lens {
  const { stageWidth, stageHeight, cellWidth, tileFill, lensRadius, lensMaxSize } = input;
  const radius = Math.max(Math.min(stageWidth, stageHeight) * lensRadius, cellWidth * 1.2);
  // The tile under the lens grows to about two thirds of the circle, never below 1.25x.
  const peak = Math.max(1.25, Math.min(radius * 1.3, lensMaxSize) / (cellWidth * tileFill));
  // The larger the tiles grow, the further their neighbours have to move away.
  const spread = Math.max(1, Math.min(3.2, peak * 0.62));
  return { radius, peak, spread };
}

export interface Placement {
  x: number;
  y: number;
  /** Scale of the tile. */
  s: number;
}

/**
 * Where a tile is drawn once the lens is applied.
 * `power` runs from 0 (lens off) to 1 (lens fully on).
 */
export function applyLens(tile: Placement, lensX: number, lensY: number, lens: Lens, power: number): Placement {
  if (power <= 0.002) return tile;
  const dx = tile.x - lensX;
  const dy = tile.y - lensY;
  const distance = Math.hypot(dx, dy);
  if (distance >= lens.radius) return tile;
  const k = 1 - distance / lens.radius;
  const s = tile.s * (1 + (lens.peak - 1) * Math.pow(k, 2.6) * power);
  if (distance <= 0.01) return { x: tile.x, y: tile.y, s };
  // Neighbours are pushed outwards so the enlarged tiles fan out instead of stacking.
  const far = Math.min(
    distance * (1 + (lens.spread - 1) * Math.pow(k, 1.5)),
    distance + (lens.radius - distance) * 0.92,
  );
  const push = ((far - distance) * power) / distance;
  return { x: tile.x + dx * push, y: tile.y + dy * push, s };
}

/** Index of the point nearest to (x, y) among the first `count` points, or -1 when there are none. */
export function nearestIndex(points: readonly { tx: number; ty: number }[], count: number, x: number, y: number): number {
  let best = -1;
  let bestDistance = Infinity;
  const n = Math.min(count, points.length);
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const d = (p.tx - x) ** 2 + (p.ty - y) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
