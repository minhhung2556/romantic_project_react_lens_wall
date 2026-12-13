import { describe, expect, it } from 'vitest';
import { TILE_WIDTH, applyLens, clamp, computeGrid, computeLens, nearestIndex, planLevels, tileCentre } from '../src/core.js';

const plan = (total: number, width = 1200, height = 700) =>
  planLevels({ total, width, height, aspectRatio: 1.5, levelFactors: [1, 0.62, 0.4], minTileWidth: 72, maxTileWidth: 150 });

describe('planLevels', () => {
  it('ends with every item and grows from level to level', () => {
    const counts = plan(624);
    expect(counts[counts.length - 1]).toBe(624);
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeGreaterThan(counts[i - 1]!);
  });

  it('shows as many tiles as fit at the base size on the first level', () => {
    // base = 150, so 8 columns of 150 and 7 rows of 100 fit into 1200 x 700.
    expect(plan(624)[0]).toBe(56);
  });

  it('has a single level when every item already fits', () => {
    expect(plan(10)).toEqual([10]);
  });

  it('returns one empty level for an empty wall', () => {
    expect(plan(0)).toEqual([0]);
  });

  it('never makes the base tile narrower than minTileWidth', () => {
    // 300 / 4.2 is below 72, so the base is 72: 4 columns and 6 rows.
    expect(plan(1000, 300, 300)[0]).toBe(24);
  });

  it('ignores level factors that are not positive', () => {
    const counts = planLevels({ total: 500, width: 1200, height: 700, aspectRatio: 1.5, levelFactors: [1, 0, -1], minTileWidth: 72, maxTileWidth: 150 });
    expect(counts).toEqual([56, 500]);
  });
});

describe('computeGrid', () => {
  const input = { stageWidth: 1000, stageHeight: 600, aspectRatio: 1.5, padding: 0.05, tileFill: 0.86, maxCellWidth: 220 };

  it.each([1, 7, 56, 300, 624])('fits %i tiles inside the padded stage', (count) => {
    const grid = computeGrid({ ...input, count });
    expect(grid.columns * grid.rows).toBeGreaterThanOrEqual(count);
    expect(grid.columns * grid.cellWidth).toBeLessThanOrEqual(1000 - 2 * 30 + 0.001);
    expect(grid.rows * grid.cellHeight).toBeLessThanOrEqual(600 - 2 * 30 + 0.001);
    expect(grid.cellWidth / grid.cellHeight).toBeCloseTo(1.5);
  });

  it('centres the matrix in the stage', () => {
    const grid = computeGrid({ ...input, count: 56 });
    expect(grid.originX + (grid.columns * grid.cellWidth) / 2).toBeCloseTo(500);
    expect(grid.originY + (grid.rows * grid.cellHeight) / 2).toBeCloseTo(300);
  });

  it('caps the cell width for a handful of tiles', () => {
    const grid = computeGrid({ ...input, count: 2 });
    expect(grid.cellWidth).toBe(220);
    expect(grid.scale).toBeCloseTo((220 * 0.86) / TILE_WIDTH);
  });

  it('places tiles row by row', () => {
    const grid = computeGrid({ ...input, count: 56 });
    const first = tileCentre(grid, 0);
    const second = tileCentre(grid, 1);
    const nextRow = tileCentre(grid, grid.columns);
    expect(second.x - first.x).toBeCloseTo(grid.cellWidth);
    expect(second.y).toBeCloseTo(first.y);
    expect(nextRow.x).toBeCloseTo(first.x);
    expect(nextRow.y - first.y).toBeCloseTo(grid.cellHeight);
  });
});

describe('lens', () => {
  const lens = computeLens({ stageWidth: 1000, stageHeight: 600, cellWidth: 60, tileFill: 0.86, lensRadius: 0.25, lensMaxSize: 260 });

  it('is a quarter of the shorter side wide by default', () => {
    expect(lens.radius).toBe(150);
  });

  it('grows the middle tile up to lensMaxSize', () => {
    // min(150 * 1.3, 260) = 195 pixels wide, from a resting width of 60 * 0.86.
    expect(lens.peak).toBeCloseTo(195 / (60 * 0.86));
  });

  it('never grows less than 1.25x, even for tiles that are already large', () => {
    const large = computeLens({ stageWidth: 400, stageHeight: 400, cellWidth: 220, tileFill: 0.86, lensRadius: 0.25, lensMaxSize: 200 });
    // 200 / (220 * 0.86) is only 1.06, so the floor of 1.25 applies.
    expect(large.peak).toBe(1.25);
    // The lens is never smaller than 1.2 cells, whatever the stage size.
    expect(large.radius).toBeCloseTo(220 * 1.2);
  });

  it('leaves tiles alone when the lens is off or out of reach', () => {
    const tile = { x: 100, y: 100, s: 0.4 };
    expect(applyLens(tile, 100, 100, lens, 0)).toBe(tile);
    expect(applyLens(tile, 400, 100, lens, 1)).toBe(tile);
  });

  it('enlarges the tile in the middle to the peak without moving it', () => {
    const placed = applyLens({ x: 100, y: 100, s: 0.4 }, 100, 100, lens, 1);
    expect(placed.s).toBeCloseTo(0.4 * lens.peak);
    expect(placed.x).toBe(100);
    expect(placed.y).toBe(100);
  });

  it('pushes neighbours away from the middle, never past the edge of the lens', () => {
    for (const distance of [10, 40, 80, 120, 149]) {
      const placed = applyLens({ x: 100 + distance, y: 100, s: 0.4 }, 100, 100, lens, 1);
      expect(placed.x - 100).toBeGreaterThanOrEqual(distance);
      expect(placed.x - 100).toBeLessThan(lens.radius);
      expect(placed.s).toBeGreaterThanOrEqual(0.4);
      expect(placed.y).toBe(100);
    }
  });

  it('keeps tiles in the same order along a line through the middle', () => {
    let last = -Infinity;
    for (let distance = 1; distance < 150; distance += 3) {
      const placed = applyLens({ x: 100 + distance, y: 100, s: 0.4 }, 100, 100, lens, 1);
      expect(placed.x).toBeGreaterThan(last);
      last = placed.x;
    }
  });

  it('scales the effect with the lens power', () => {
    const half = applyLens({ x: 130, y: 100, s: 0.4 }, 100, 100, lens, 0.5);
    const full = applyLens({ x: 130, y: 100, s: 0.4 }, 100, 100, lens, 1);
    expect(half.s).toBeLessThan(full.s);
    expect(half.x).toBeLessThan(full.x);
  });
});

describe('nearestIndex', () => {
  const points = [{ tx: 0, ty: 0 }, { tx: 100, ty: 0 }, { tx: 0, ty: 100 }];

  it('finds the closest point', () => {
    expect(nearestIndex(points, 3, 90, 10)).toBe(1);
    expect(nearestIndex(points, 3, 10, 80)).toBe(2);
  });

  it('only looks at the shown points', () => {
    expect(nearestIndex(points, 2, 0, 100)).toBe(0);
  });

  it('returns -1 when nothing is shown', () => {
    expect(nearestIndex(points, 0, 0, 0)).toBe(-1);
  });
});

describe('clamp', () => {
  it('keeps a value inside the range', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });
});
