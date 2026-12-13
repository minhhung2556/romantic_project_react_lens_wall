'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { TILE_WIDTH, applyLens, clamp, computeGrid, computeLens, nearestIndex, planLevels, tileCentre } from './core.js';
import type { Grid } from './core.js';

export interface LensWallItem {
  /** Stable, unique key of the item. */
  id: string | number;
  /** Photo address. It is requested only when the tile first enters the matrix. */
  src?: string;
  /** Text alternative of the photo. */
  alt?: string;
  /** Accessible name of the tile. */
  label?: string;
  /** Makes the tile a link. Without `onOpen`, opening the tile navigates to this address. */
  href?: string;
}

export interface LensWallLevel {
  /** Current zoom level. `0` shows the fewest, largest tiles. */
  level: number;
  /** Number of zoom levels for the current stage size. */
  levelCount: number;
  /** Number of tiles the current level shows. */
  shown: number;
  /** Number of items in the wall. */
  total: number;
}

export interface LensWallHandle {
  /** Shows fewer, larger tiles. Returns `false` at the first level. */
  zoomIn(): boolean;
  /** Shows more, smaller tiles. Returns `false` at the last level. */
  zoomOut(): boolean;
  /** Jumps to a zoom level; out of range values are clamped. */
  setLevel(level: number): void;
}

export interface LensWallProps {
  /** Items of the wall, in the order they enter the matrix. */
  items: readonly LensWallItem[];
  /** Called when a tile is opened: a click, a second tap on touch screens, or Enter. */
  onOpen?: (item: LensWallItem, index: number) => void;
  /** Called when the tile under the lens changes. `null` and `-1` mean no tile. */
  onFocusChange?: (item: LensWallItem | null, index: number) => void;
  /** Called when the zoom level or the number of shown tiles changes. */
  onLevelChange?: (state: LensWallLevel) => void;
  /** Zoom level on first render. */
  defaultLevel?: number;
  /** Tile width divided by tile height. */
  aspectRatio?: number;
  /** Tile size of each zoom level, as a fraction of the base tile size. One more level always shows every item. */
  levelFactors?: readonly number[];
  /** Smallest base tile width, in pixels. */
  minTileWidth?: number;
  /** Largest base tile width, in pixels. */
  maxTileWidth?: number;
  /** Radius of the lens, as a fraction of the shorter side of the wall. */
  lensRadius?: number;
  /** Largest width, in pixels, of the tile in the middle of the lens. */
  lensMaxSize?: number;
  /** Part of a grid cell that a tile covers; the rest is the gap between tiles. */
  tileFill?: number;
  /** Empty border around the matrix, as a fraction of the shorter side of the wall. */
  padding?: number;
  /** Lets the mouse wheel change the zoom level while the pointer is over the wall. */
  wheelZoom?: boolean;
  /** Builds the content of a tile. The default is the photo in `item.src`. */
  renderTile?: (item: LensWallItem, index: number) => ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Accessible name of the wall. */
  'aria-label'?: string;
}

const DEFAULT_LEVEL_FACTORS: readonly number[] = [1, 0.62, 0.4];

const STYLES = `
.rlw{position:relative;width:100%;height:100%;overflow:hidden;touch-action:pan-y;cursor:pointer;user-select:none;-webkit-user-select:none}
.rlw:focus-visible{outline-offset:-2px}
.rlw-tile{position:absolute;left:0;top:0;display:block;overflow:hidden;transform-origin:50% 50%;opacity:0;visibility:hidden;transition:opacity 400ms,visibility 0s 400ms;background:var(--rlw-tile-background,rgba(127,127,127,.16));-webkit-touch-callout:none}
.rlw-tile[data-shown]{opacity:1;visibility:visible;transition:opacity 400ms}
.rlw-tile[data-focused]{box-shadow:var(--rlw-focus-shadow,0 0 0 1px rgba(255,255,255,.85),0 4px 14px rgba(0,0,0,.6))}
.rlw-tile img{display:block;width:100%;height:100%;max-width:none;object-fit:cover}
@media (prefers-reduced-motion:reduce){.rlw-tile,.rlw-tile[data-shown]{transition:none}}
`;

interface Tile {
  el: HTMLElement;
  /** Resting place and scale for the current zoom level. */
  tx: number;
  ty: number;
  ts: number;
  /** Where the tile is right now, before the lens is applied. */
  x: number;
  y: number;
  s: number;
  shown: boolean;
  drawn: string;
}

interface Engine {
  zoom(step: number): boolean;
  setLevel(level: number): void;
}

/**
 * A matrix of photo tiles that fills its parent. Tiles near the pointer grow under a lens,
 * and zooming out makes the tiles smaller and loads more items into the same matrix.
 */
export const LensWall = forwardRef<LensWallHandle, LensWallProps>(function LensWall(props, ref) {
  const {
    items,
    defaultLevel = 0,
    aspectRatio = 1.5,
    levelFactors = DEFAULT_LEVEL_FACTORS,
    minTileWidth = 72,
    maxTileWidth = 150,
    lensRadius = 0.25,
    lensMaxSize = 260,
    tileFill = 0.86,
    padding = 0.05,
    wheelZoom = true,
    renderTile,
    className,
    style,
  } = props;

  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const levelRef = useRef(defaultLevel);
  // The newest props, read by the long-lived engine without restarting it.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  // Tiles up to this index have entered the matrix at least once, so their content is mounted.
  const [loaded, setLoaded] = useState(0);

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => engineRef.current?.zoom(-1) ?? false,
      zoomOut: () => engineRef.current?.zoom(1) ?? false,
      setLevel: (level: number) => engineRef.current?.setLevel(level),
    }),
    [],
  );

  const total = items.length;
  const factorsKey = levelFactors.join(',');

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const factors = factorsKey.split(',').map(Number).filter((f) => f > 0);
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tileHeight = TILE_WIDTH / aspectRatio;
    const tiles: Tile[] = Array.from(stage.querySelectorAll<HTMLElement>('[data-rlw-tile]'), (el) => ({
      el, tx: 0, ty: 0, ts: 1, x: 0, y: 0, s: 1, shown: false, drawn: '',
    }));
    let counts: number[] = [total];
    let level = levelRef.current;
    let grid: Grid | null = null;
    let lensX = 0, lensY = 0, aimX = 0, aimY = 0, power = 0, powerAim = 0;
    let current = -1;
    let frame = 0;
    let sized = '';
    let reported = '';

    function shownCount() {
      return counts[level] ?? total;
    }

    function layout(animate: boolean) {
      const width = stage!.clientWidth;
      const height = stage!.clientHeight;
      sized = `${width}x${height}`;
      if (width <= 0 || height <= 0) return;
      const pad = Math.min(width, height) * padding;
      counts = planLevels({
        total, width: width - pad * 2, height: height - pad * 2, aspectRatio, levelFactors: factors, minTileWidth, maxTileWidth,
      });
      level = clamp(level, 0, counts.length - 1);
      levelRef.current = level;
      const n = shownCount();
      grid = computeGrid({ count: n, stageWidth: width, stageHeight: height, aspectRatio, padding, tileFill, maxCellWidth: 220 });
      const scale = grid.scale;
      tiles.forEach((t, i) => {
        const show = i < n;
        const centre = tileCentre(grid!, i);
        t.tx = centre.x;
        t.ty = centre.y;
        t.ts = scale;
        if (show && !t.shown) {
          t.x = t.tx;
          t.y = t.ty;
          t.s = animate ? scale * 0.2 : scale;
        }
        if (!animate) {
          t.x = t.tx;
          t.y = t.ty;
          t.s = t.ts;
        }
        if (show !== t.shown) {
          t.shown = show;
          t.el.toggleAttribute('data-shown', show);
        }
        t.drawn = '';
      });
      if (current >= n) focus(-1);
      setLoaded((value) => Math.max(value, n));
      const state: LensWallLevel = { level, levelCount: counts.length, shown: n, total };
      const key = `${state.level}/${state.levelCount}/${state.shown}/${state.total}`;
      if (key !== reported) {
        reported = key;
        latest.current.onLevelChange?.(state);
      }
      kick();
    }

    function focus(index: number) {
      if (index === current) return;
      tiles[current]?.el.removeAttribute('data-focused');
      current = index;
      tiles[index]?.el.setAttribute('data-focused', '');
      latest.current.onFocusChange?.(latest.current.items[index] ?? null, index);
    }

    function draw() {
      if (!grid) return false;
      const lens = computeLens({
        stageWidth: stage!.clientWidth, stageHeight: stage!.clientHeight, cellWidth: grid.cellWidth, tileFill, lensRadius, lensMaxSize,
      });
      const ease = reduce ? 1 : 0.16;
      let moving = false;
      for (const t of tiles) {
        if (!t.shown) continue;
        t.x += (t.tx - t.x) * ease;
        t.y += (t.ty - t.y) * ease;
        t.s += (t.ts - t.s) * ease;
        if (Math.abs(t.tx - t.x) + Math.abs(t.ty - t.y) > 0.3 || Math.abs(t.ts - t.s) > 0.002) moving = true;
        const p = applyLens(t, lensX, lensY, lens, power);
        const css = `translate(${(p.x - TILE_WIDTH / 2).toFixed(1)}px,${(p.y - tileHeight / 2).toFixed(1)}px) scale(${p.s.toFixed(3)})`;
        if (css !== t.drawn) {
          t.drawn = css;
          t.el.style.transform = css;
          t.el.style.zIndex = String(Math.round((p.s / t.ts) * 100));
        }
      }
      return moving;
    }

    function tick() {
      const ease = reduce ? 1 : 0.22;
      lensX += (aimX - lensX) * ease;
      lensY += (aimY - lensY) * ease;
      power += (powerAim - power) * (reduce ? 1 : 0.12);
      const moving = draw();
      if (power > 0.5) focus(nearestIndex(tiles, shownCount(), lensX, lensY));
      const busy = moving || Math.abs(aimX - lensX) + Math.abs(aimY - lensY) > 0.3 || Math.abs(powerAim - power) > 0.004;
      frame = busy ? requestAnimationFrame(tick) : 0;
    }
    function kick() {
      if (!frame) frame = requestAnimationFrame(tick);
    }

    function aim(clientX: number, clientY: number) {
      const r = stage!.getBoundingClientRect();
      aimX = clientX - r.left;
      aimY = clientY - r.top;
      if (power < 0.05) {
        lensX = aimX;
        lensY = aimY;
      }
      powerAim = 1;
      kick();
    }

    function setLevel(next: number) {
      const target = clamp(Math.round(next), 0, counts.length - 1);
      if (target === level) return false;
      level = target;
      levelRef.current = level;
      layout(true);
      return true;
    }
    function zoom(step: number) {
      return setLevel(level + step);
    }
    engineRef.current = { zoom, setLevel };

    function open(index: number) {
      const item = latest.current.items[index];
      if (!item) return;
      if (latest.current.onOpen) latest.current.onOpen(item, index);
      else if (item.href) window.location.assign(item.href);
    }

    // Pointer: the lens follows the mouse or the finger; two fingers pinch between levels.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchStart = 0;
    let down: { x: number; y: number; focused: number } | null = null;
    function pinchDistance() {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }
    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        pinchStart = pinchDistance();
        down = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY, focused: current };
      aim(e.clientX, e.clientY);
    };
    const onMove = (e: PointerEvent) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinchStart) {
        const ratio = pinchDistance() / pinchStart;
        if (ratio < 0.75 || ratio > 1.33) {
          zoom(ratio < 1 ? 1 : -1);
          pinchStart = pinchDistance();
        }
        return;
      }
      if (e.pointerType === 'mouse' || pointers.has(e.pointerId)) aim(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchStart = 0;
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        powerAim = 0;
        kick();
      }
    };
    // Tiles may be real links, but the wall decides which item a click means: the enlarged one.
    const onClick = (e: MouseEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      const start = down;
      down = null;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
      const r = stage.getBoundingClientRect();
      const hit = nearestIndex(tiles, shownCount(), e.clientX - r.left, e.clientY - r.top);
      const pointerType = (e as PointerEvent).pointerType;
      const touch = pointerType === 'touch' || pointerType === 'pen';
      // On touch the first tap enlarges a tile; a second tap on the same tile opens it.
      if (!touch || (start && start.focused === hit)) open(hit);
    };
    let wheelAt = 0;
    const onWheel = (e: WheelEvent) => {
      const step = e.deltaY > 0 ? 1 : -1;
      const next = level + step;
      if (next < 0 || next >= counts.length) return; // at either end the page scrolls as usual
      e.preventDefault();
      if (e.timeStamp - wheelAt < 380) return;
      wheelAt = e.timeStamp;
      zoom(step);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && current >= 0) {
        open(current);
        return;
      }
      if (e.key === '-' || e.key === '+' || e.key === '=') {
        zoom(e.key === '-' ? 1 : -1);
        e.preventDefault();
        return;
      }
      const columns = grid?.columns ?? 1;
      const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns } as Record<string, number>)[e.key];
      if (!step) return;
      e.preventDefault();
      // The first arrow key starts at the first tile; later ones move from the focused tile.
      const target = tiles[current < 0 ? 0 : clamp(current + step, 0, shownCount() - 1)];
      if (!target) return;
      aimX = target.tx;
      aimY = target.ty;
      powerAim = 1;
      if (power < 0.05) {
        lensX = aimX;
        lensY = aimY;
      }
      kick();
    };
    const onBlur = () => {
      if (pointers.size === 0 && !stage.matches(':hover')) {
        powerAim = 0;
        kick();
      }
    };

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (`${stage.clientWidth}x${stage.clientHeight}` !== sized) layout(false);
      }, 120);
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
    observer?.observe(stage);

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('pointerleave', onLeave);
    stage.addEventListener('click', onClick);
    if (wheelZoom) stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('keydown', onKey);
    stage.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);

    layout(false);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(resizeTimer);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('click', onClick);
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('keydown', onKey);
      stage.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      for (const t of tiles) {
        t.el.removeAttribute('data-shown');
        t.el.removeAttribute('data-focused');
      }
      engineRef.current = null;
    };
  }, [total, aspectRatio, factorsKey, minTileWidth, maxTileWidth, lensRadius, lensMaxSize, tileFill, padding, wheelZoom]);

  const tileStyle: CSSProperties = { width: TILE_WIDTH, height: TILE_WIDTH / aspectRatio };

  return (
    <div
      ref={stageRef}
      className={className ? `rlw ${className}` : 'rlw'}
      style={style}
      tabIndex={0}
      role="region"
      aria-label={props['aria-label'] ?? 'Photo wall. Arrow keys choose a photo, Enter opens it, minus shows more photos.'}
    >
      <style>{STYLES}</style>
      {items.map((item, index) => {
        const content =
          index < loaded
            ? renderTile
              ? renderTile(item, index)
              : item.src
                ? <img src={item.src} alt={item.alt ?? ''} width={TILE_WIDTH} height={Math.round(TILE_WIDTH / aspectRatio)} decoding="async" draggable={false} />
                : null
            : null;
        return item.href ? (
          <a key={item.id} className="rlw-tile" data-rlw-tile="" href={item.href} tabIndex={-1} draggable={false} aria-label={item.label} style={tileStyle}>
            {content}
          </a>
        ) : (
          <div key={item.id} className="rlw-tile" data-rlw-tile="" role={item.label ? 'group' : undefined} aria-label={item.label} style={tileStyle}>
            {content}
          </div>
        );
      })}
    </div>
  );
});
