# Romantic Project - React Lens Wall

A photo wall for React. The tiles fill the parent as one matrix, the tiles near the pointer grow under a round lens and push their neighbours aside, and zooming out shrinks the tiles so more of them load into the same matrix.

![Demo](./demo.gif)

## Features

- **Lens:** the tile under the pointer grows up to `lensMaxSize`, the tiles around it grow less and move outward so nothing important is covered.
- **Zoom levels:** the wheel, a pinch, the `-` and `+` keys or the ref handle switch between levels. Each level out shows more, smaller tiles; the last level shows every item.
- **Lazy loading:** a photo is requested only when its tile first enters the matrix, so the first level of a wall of 500 photos loads a few dozen.
- **Fits any box:** the matrix is computed from the size of the parent and follows it when it resizes.
- **Touch:** the first tap puts the lens on a tile, the second tap on the same tile opens it.
- **Keyboard:** the arrow keys move the lens, Enter opens the tile.
- **Reduced motion:** with `prefers-reduced-motion: reduce` tiles jump to their place instead of gliding.
- **Bring your own tile:** `renderTile` replaces the photo with any React node.
- **No dependencies:** only React 18 or newer. No stylesheet to import.

## Usage samples

```
npm install react-lens-wall
```

The wall fills its parent, so the parent needs a size.

```tsx
import { LensWall } from 'react-lens-wall';

const items = photos.map((photo) => ({
  id: photo.id,
  src: photo.thumbnailUrl, // about 600 px wide is enough
  label: photo.title,
}));

export function Gallery() {
  return (
    <div style={{ height: '100vh' }}>
      <LensWall items={items} aria-label="Gallery" onOpen={(item) => openPhoto(item.id)} />
    </div>
  );
}
```

The [example](./example) adds a bar with the focused photo, zoom buttons and a counter. The samples below cover options that the example does not show.

**Tiles that are links**

Give each item an `href` and leave `onOpen` out. Tiles render as `<a>` elements and opening one navigates to its address.

```tsx
<LensWall items={posts.map((post) => ({ id: post.slug, src: post.cover, label: post.title, href: `/posts/${post.slug}` }))} />
```

**Use a router instead of a full page load**

```tsx
const router = useRouter();

<LensWall items={items} onOpen={(item) => router.push(item.href!)} />
```

**Start with every item on screen**

`defaultLevel` is clamped, so a large number means the last level.

```tsx
<LensWall items={items} defaultLevel={99} />
```

**Square tiles and a larger lens**

```tsx
<LensWall items={items} aspectRatio={1} lensRadius={0.35} lensMaxSize={360} />
```

**Your own tile content**

```tsx
<LensWall
  items={items}
  renderTile={(item) => (
    <figure className="tile">
      <img src={item.src} alt="" />
      <figcaption>{item.label}</figcaption>
    </figure>
  )}
/>
```

`renderTile` is called only for tiles that have entered the matrix. A tile is 150 px wide before scaling, so lay the content out for that width.

**Keep page scroll on the wheel**

```tsx
<LensWall items={items} wheelZoom={false} />
```

**Colors**

```css
.my-wall {
  --rlw-tile-background: #1d1a18; /* shown while a photo loads */
  --rlw-focus-shadow: 0 0 0 2px #ffd166; /* ring of the tile under the lens */
}
```

**Next.js App Router**

The component file starts with `'use client'`, so it can be imported from a Server Component. Callbacks such as `onOpen` must come from a Client Component.

## Customization

**`LensWall` props**

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `items` | `readonly LensWallItem[]` | required | Items of the wall, in the order they enter the matrix. |
| `onOpen` | `(item, index) => void` | `undefined` | Called on a click, a second tap on touch screens, or Enter. Without it, a tile with `href` navigates to that address. |
| `onFocusChange` | `(item \| null, index) => void` | `undefined` | Called when the tile under the lens changes. `null` and `-1` mean no tile. |
| `onLevelChange` | `(state: LensWallLevel) => void` | `undefined` | Called when the zoom level or the number of shown tiles changes. |
| `defaultLevel` | `number` | `0` | Zoom level on first render. |
| `aspectRatio` | `number` | `1.5` | Tile width divided by tile height. |
| `levelFactors` | `readonly number[]` | `[1, 0.62, 0.4]` | Tile size of each zoom level, as a fraction of the base tile size. One more level always shows every item. |
| `minTileWidth` | `number` | `72` | Smallest base tile width, in pixels. |
| `maxTileWidth` | `number` | `150` | Largest base tile width, in pixels. |
| `lensRadius` | `number` | `0.25` | Radius of the lens, as a fraction of the shorter side of the wall. |
| `lensMaxSize` | `number` | `260` | Largest width, in pixels, of the tile in the middle of the lens. |
| `tileFill` | `number` | `0.86` | Part of a grid cell that a tile covers. The rest is the gap between tiles. |
| `padding` | `number` | `0.05` | Empty border around the matrix, as a fraction of the shorter side of the wall. |
| `wheelZoom` | `boolean` | `true` | Lets the mouse wheel change the zoom level while the pointer is over the wall. |
| `renderTile` | `(item, index) => ReactNode` | `undefined` | Builds the content of a tile. The default is the photo in `item.src`. |
| `className` | `string` | `undefined` | Extra class on the root element. |
| `style` | `CSSProperties` | `undefined` | Inline style of the root element. |
| `aria-label` | `string` | `undefined` | Accessible name of the wall. |

**`LensWallItem`**

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string \| number` | Stable, unique key of the item. |
| `src` | `string` | Photo address. It is requested only when the tile first enters the matrix. |
| `alt` | `string` | Text alternative of the photo. |
| `label` | `string` | Accessible name of the tile. |
| `href` | `string` | Makes the tile a link. |

**Ref handle (`LensWallHandle`)**

| Method | Description |
| --- | --- |
| `zoomIn()` | Shows fewer, larger tiles. Returns `false` at the first level. |
| `zoomOut()` | Shows more, smaller tiles. Returns `false` at the last level. |
| `setLevel(level)` | Jumps to a zoom level. Out of range values are clamped. |

**`LensWallLevel`** (argument of `onLevelChange`): `level` (0 shows the fewest, largest tiles), `levelCount`, `shown` and `total`.

## Development environment

```
Node 24.12.0, npm 11.6.2, TypeScript 6.0.3, React 19.3.1
```

Requires React >= 18. The package is ESM only and ships its own type declarations.

- `npm run example` starts the example app.
- `npm run check` runs lint, type check, tests, the build and the package checks.
