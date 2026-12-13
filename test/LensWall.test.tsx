import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LensWall } from '../src/index.js';
import type { LensWallHandle, LensWallItem, LensWallLevel } from '../src/index.js';

const WIDTH = 1200;
const HEIGHT = 700;

function makeItems(count: number, withHref = false): LensWallItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    src: `https://example.com/${i}.jpg`,
    label: `Photo ${i + 1}`,
    href: withHref ? `/photos/${i}` : undefined,
  }));
}

/** Runs the animation frames the wall asked for. */
function runFrames(count = 80) {
  act(() => {
    for (let i = 0; i < count; i++) vi.advanceTimersByTime(16);
  });
}

function tiles(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-rlw-tile]'));
}

function shown(container: HTMLElement) {
  return tiles(container).filter((t) => t.hasAttribute('data-shown')).length;
}

/** Centre of a tile, read back from the transform the wall wrote. */
function centre(tile: HTMLElement) {
  const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(tile.style.transform)!;
  return { x: Number(m[1]) + 75, y: Number(m[2]) + 50 };
}

function scale(tile: HTMLElement) {
  return Number(/scale\(([\d.]+)\)/.exec(tile.style.transform)![1]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('LensWall', () => {
  it('renders one tile per item inside a focusable region', () => {
    const { container, getByRole } = render(<LensWall items={makeItems(200)} aria-label="Team photos" />);
    expect(tiles(container)).toHaveLength(200);
    const region = getByRole('region', { name: 'Team photos' });
    expect(region.tabIndex).toBe(0);
  });

  it('shows only the first level and requests only those photos', () => {
    const { container } = render(<LensWall items={makeItems(624)} />);
    runFrames();
    // 1200 x 700 minus 5% padding leaves 1130 x 630, where 7 by 6 tiles of 150 x 100 fit.
    expect(shown(container)).toBe(42);
    expect(container.querySelectorAll('img')).toHaveLength(42);
  });

  it('zooming out loads more photos into the same matrix and keeps the earlier ones', () => {
    const ref = createRef<LensWallHandle>();
    const levels: LensWallLevel[] = [];
    const { container } = render(<LensWall ref={ref} items={makeItems(624)} onLevelChange={(s) => levels.push(s)} />);
    runFrames();
    const before = shown(container);
    let moved = false;
    act(() => {
      moved = ref.current!.zoomOut();
    });
    runFrames();
    expect(moved).toBe(true);
    expect(shown(container)).toBeGreaterThan(before);
    expect(container.querySelectorAll('img')).toHaveLength(shown(container));
    expect(levels.map((l) => l.level)).toEqual([0, 1]);
    expect(levels[1]!.shown).toBe(shown(container));
    expect(levels[1]!.total).toBe(624);
  });

  it('reaches every item at the last level and stops there', () => {
    const ref = createRef<LensWallHandle>();
    const levels: LensWallLevel[] = [];
    const { container } = render(<LensWall ref={ref} items={makeItems(624)} onLevelChange={(s) => levels.push(s)} />);
    act(() => ref.current!.setLevel(99));
    runFrames();
    expect(shown(container)).toBe(624);
    const last = levels[levels.length - 1]!;
    expect(last.level).toBe(last.levelCount - 1);
    let moved = true;
    act(() => {
      moved = ref.current!.zoomOut();
    });
    expect(moved).toBe(false);
  });

  it('zooming in hides the extra tiles but keeps their photos mounted', () => {
    const ref = createRef<LensWallHandle>();
    const { container } = render(<LensWall ref={ref} items={makeItems(624)} defaultLevel={1} />);
    runFrames();
    const many = shown(container);
    act(() => {
      ref.current!.zoomIn();
    });
    runFrames();
    expect(shown(container)).toBe(42);
    expect(container.querySelectorAll('img')).toHaveLength(many);
  });

  it('enlarges the tile under the pointer and reports it', () => {
    const onFocusChange = vi.fn();
    const items = makeItems(624);
    const { container, getByRole } = render(<LensWall items={items} onFocusChange={onFocusChange} />);
    runFrames();
    const target = tiles(container)[10]!;
    const resting = scale(target);
    const at = centre(target);
    fireEvent.pointerMove(getByRole('region'), { clientX: at.x, clientY: at.y, pointerType: 'mouse', pointerId: 1 });
    runFrames();
    expect(target.hasAttribute('data-focused')).toBe(true);
    expect(scale(target)).toBeGreaterThan(resting * 1.25 - 0.01);
    expect(onFocusChange).toHaveBeenLastCalledWith(items[10], 10);
  });

  it('returns to rest when the mouse leaves', () => {
    const { container, getByRole } = render(<LensWall items={makeItems(624)} />);
    runFrames();
    const target = tiles(container)[10]!;
    const resting = scale(target);
    const at = centre(target);
    const region = getByRole('region');
    fireEvent.pointerMove(region, { clientX: at.x, clientY: at.y, pointerType: 'mouse', pointerId: 1 });
    runFrames();
    fireEvent.pointerLeave(region, { pointerType: 'mouse', pointerId: 1 });
    runFrames(200);
    expect(scale(target)).toBeCloseTo(resting, 2);
  });

  it('opens the tile that was clicked', () => {
    const onOpen = vi.fn();
    const items = makeItems(624, true);
    const { container, getByRole } = render(<LensWall items={items} onOpen={onOpen} />);
    runFrames();
    const at = centre(tiles(container)[5]!);
    fireEvent.click(getByRole('region'), { clientX: at.x, clientY: at.y, button: 0 });
    expect(onOpen).toHaveBeenCalledWith(items[5], 5);
  });

  it('leaves modified clicks to the browser', () => {
    const onOpen = vi.fn();
    const { container, getByRole } = render(<LensWall items={makeItems(624, true)} onOpen={onOpen} />);
    runFrames();
    const at = centre(tiles(container)[5]!);
    fireEvent.click(getByRole('region'), { clientX: at.x, clientY: at.y, button: 0, ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('renders links for items with an address', () => {
    const { container } = render(<LensWall items={makeItems(3, true)} />);
    const first = tiles(container)[0]!;
    expect(first.tagName).toBe('A');
    expect(first.getAttribute('href')).toBe('/photos/0');
    expect(first.getAttribute('aria-label')).toBe('Photo 1');
  });

  it('moves the lens with the arrow keys and opens with Enter', () => {
    const onOpen = vi.fn();
    const onFocusChange = vi.fn();
    const items = makeItems(624);
    const { getByRole } = render(<LensWall items={items} onOpen={onOpen} onFocusChange={onFocusChange} />);
    runFrames();
    const region = getByRole('region');
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    runFrames();
    expect(onFocusChange).toHaveBeenLastCalledWith(items[0], 0);
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    runFrames();
    fireEvent.keyDown(region, { key: 'ArrowDown' });
    runFrames();
    // 42 tiles in 8 columns, so one row down from the second tile is the tenth.
    expect(onFocusChange).toHaveBeenLastCalledWith(items[9], 9);
    fireEvent.keyDown(region, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(items[9], 9);
  });

  it('changes the level with the minus and plus keys', () => {
    const levels: LensWallLevel[] = [];
    const { getByRole } = render(<LensWall items={makeItems(624)} onLevelChange={(s) => levels.push(s)} />);
    const region = getByRole('region');
    fireEvent.keyDown(region, { key: '-' });
    fireEvent.keyDown(region, { key: '+' });
    expect(levels.map((l) => l.level)).toEqual([0, 1, 0]);
  });

  it('changes the level with the mouse wheel, and not when wheelZoom is off', () => {
    const levels: LensWallLevel[] = [];
    const first = render(<LensWall items={makeItems(624)} onLevelChange={(s) => levels.push(s)} />);
    fireEvent.wheel(first.getByRole('region'), { deltaY: 100 });
    expect(levels.map((l) => l.level)).toEqual([0, 1]);
    first.unmount();

    const off: LensWallLevel[] = [];
    const second = render(<LensWall items={makeItems(624)} wheelZoom={false} onLevelChange={(s) => off.push(s)} />);
    fireEvent.wheel(second.getByRole('region'), { deltaY: 100 });
    expect(off.map((l) => l.level)).toEqual([0]);
  });

  it('builds tiles with renderTile', () => {
    const { container } = render(
      <LensWall items={makeItems(100)} renderTile={(item, index) => <span data-testid="custom">{`${index}:${item.label}`}</span>} />,
    );
    runFrames();
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="custom"]')).toHaveLength(42);
    expect(tiles(container)[3]!.textContent).toBe('3:Photo 4');
  });

  it('uses the aspect ratio for the tile box', () => {
    const { container } = render(<LensWall items={makeItems(10)} aspectRatio={1} />);
    const first = tiles(container)[0]!;
    expect(first.style.width).toBe('150px');
    expect(first.style.height).toBe('150px');
  });

  it('renders nothing but the region for an empty list', () => {
    const { container, getByRole } = render(<LensWall items={[]} />);
    runFrames();
    expect(tiles(container)).toHaveLength(0);
    expect(getByRole('region')).toBeTruthy();
  });

  it('shows new items when the list grows', () => {
    const { container, rerender } = render(<LensWall items={makeItems(10)} />);
    runFrames();
    expect(shown(container)).toBe(10);
    rerender(<LensWall items={makeItems(30)} />);
    runFrames();
    expect(shown(container)).toBe(30);
  });
});
