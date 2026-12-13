import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LensWall } from 'react-lens-wall';
import type { LensWallHandle, LensWallItem, LensWallLevel } from 'react-lens-wall';
import { PHOTO_IDS } from './photos.js';

const items: LensWallItem[] = PHOTO_IDS.map((id, index) => ({
  id,
  src: `https://images.unsplash.com/photo-${id}?w=600&q=70&auto=format&fit=crop`,
  label: `Photo ${index + 1}`,
  href: `https://images.unsplash.com/photo-${id}?w=1600&q=80&auto=format`,
}));

function App() {
  const wall = useRef<LensWallHandle>(null);
  const [focused, setFocused] = useState<LensWallItem | null>(null);
  const [level, setLevel] = useState<LensWallLevel | null>(null);

  return (
    <div className="page">
      <div className="stage">
        <LensWall
          ref={wall}
          items={items}
          aria-label="Photos from Unsplash"
          onFocusChange={setFocused}
          onLevelChange={setLevel}
          onOpen={(item) => window.open(item.href, '_blank', 'noopener')}
        />
      </div>
      <div className="bar">
        <strong aria-live="polite">{focused?.label ?? 'Move over a photo'}</strong>
        <button type="button" aria-label="Zoom in" disabled={!level || level.level === 0} onClick={() => wall.current?.zoomIn()}>+</button>
        <span>{level ? `${level.shown}/${level.total}` : ''}</span>
        <button type="button" aria-label="Zoom out to show more" disabled={!level || level.level === level.levelCount - 1} onClick={() => wall.current?.zoomOut()}>−</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
