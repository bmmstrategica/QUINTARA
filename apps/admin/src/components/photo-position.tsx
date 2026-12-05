'use client';

/**
 * Position: staff drag a photograph inside its frame to choose the part that stays in view wherever a screen crops it
 * (wide headers, square cards, tall phone screens). Nothing is cut away and nothing is uploaded again: the apps hold
 * the photograph on the chosen point. Arrow keys move it too; the smaller frames show how it sits elsewhere.
 */
import { useRef, useState } from 'react';
import { thumb } from '@/components/photo-upload';

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

export function PhotoPosition({ src, alt, focusX = 50, focusY = 50, onSave, onCancel }: {
  src: string; alt: string; focusX?: number; focusY?: number;
  onSave: (focus: { focusX: number; focusY: number }) => Promise<void> | void; onCancel: () => void;
}) {
  const [x, setX] = useState(focusX);
  const [y, setY] = useState(focusY);
  const [saving, setSaving] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const url = thumb(src, 1200);
  const at = `${x}% ${y}%`;

  /** How far the picture overflows the frame each way, in pixels: dragging by that much moves it end to end. */
  const overflow = () => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || !natural) return { w: box?.width ?? 1, h: box?.height ?? 1 };
    const scale = Math.max(box.width / natural.w, box.height / natural.h);
    const w = natural.w * scale - box.width, h = natural.h * scale - box.height;
    // A picture that exactly fits one way still moves for the other frames: then the frame's own size sets the pace.
    return { w: w > 4 ? w : box.width, h: h > 4 ? h : box.height };
  };

  return (
    <div className="position-tool">
      <p className="muted" style={{ margin: 0 }}>Drag the photograph to choose the part that stays in view. The apps keep this point in every frame: wide headers, cards and phone screens. Arrow keys move it too.</p>
      <div
        ref={frame}
        className="position-frame wide"
        role="slider"
        tabIndex={0}
        aria-label="Position of the photograph in its frame"
        aria-valuetext={`${x}% across, ${y}% down`}
        aria-valuenow={x}
        aria-valuemin={0}
        aria-valuemax={100}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { px: event.clientX, py: event.clientY, x, y }; }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d) return;
          const o = overflow();
          // Dragging the picture right shows more of its left side: the point moves the other way.
          setX(clamp(d.x - ((event.clientX - d.px) / o.w) * 100));
          setY(clamp(d.y - ((event.clientY - d.py) / o.h) * 100));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 10 : 2;
          const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
          const m = moves[event.key];
          if (!m) return;
          event.preventDefault();
          setX((v) => clamp(v + m[0])); setY((v) => clamp(v + m[1]));
        }}
      >
        <img src={url} alt={alt} draggable={false} style={{ objectPosition: at }} onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })} />
        <span className="position-dot" aria-hidden="true" />
      </div>
      <div className="position-previews" aria-hidden="true">
        <figure><div className="position-frame square"><img src={url} alt="" style={{ objectPosition: at }} /></div><figcaption>Card</figcaption></figure>
        <figure><div className="position-frame tall"><img src={url} alt="" style={{ objectPosition: at }} /></div><figcaption>Phone</figcaption></figure>
        <figure><div className="position-frame banner"><img src={url} alt="" style={{ objectPosition: at }} /></div><figcaption>Header</figcaption></figure>
      </div>
      <div className="row">
        <button type="button" className="btn" disabled={saving || (x === focusX && y === focusY)} onClick={async () => { setSaving(true); try { await onSave({ focusX: x, focusY: y }); } finally { setSaving(false); } }}>{saving ? 'Saving' : 'Save position'}</button>
        <button type="button" className="btn ghost" disabled={saving || (x === 50 && y === 50)} onClick={() => { setX(50); setY(50); }}>Centre</button>
        <button type="button" className="btn ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
