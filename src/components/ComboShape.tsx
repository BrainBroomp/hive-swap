import type { Combo } from '../lib/combos';
import { BEE_ICON } from '../lib/beeAssets';
import { cellBackground } from '../lib/beeVisual';
import { BEE_BY_ID } from '../data/bees';

function W(col1: number, row1: number): number {
  return col1 % 2 === 0 ? row1 * 2 + 1 : row1 * 2;
}

interface ComboShapeProps {
  combo: Combo;
  maxW?: number;
  maxH?: number;
  frame?: string;
}

/** Small honeycomb preview of a combo's exact shape (no rotation/flip). */
export function ComboShape({ combo, maxW = 124, maxH = 92, frame = '#f3b31a' }: ComboShapeProps) {
  const H = 44;
  const Wd = H * 1.442;
  const dx = 0.75 * Wd;
  const points = combo.slots.map((s) => ({
    x: (s.col - 1) * dx,
    y: W(s.col, s.row) * (H / 2),
    slot: s,
  }));
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxX = Math.max(...points.map((p) => p.x)) + Wd;
  const maxY = Math.max(...points.map((p) => p.y)) + H;
  const rawW = maxX - minX;
  const rawH = maxY - minY;
  const k = Math.min(maxW / rawW, maxH / rawH, 1.35);

  return (
    <div className="combo-shape" style={{ width: rawW * k, height: rawH * k }}>
      <div
        className="combo-shape-inner"
        style={{ width: rawW, height: rawH, transform: `scale(${k})` }}
      >
        {points.map((p, i) => {
          const bee = BEE_BY_ID[p.slot.bee];
          return (
            <div
              key={i}
              className="mini-hex"
              style={{
                left: p.x - minX,
                top: p.y - minY,
                width: Wd,
                height: H,
                ['--frame' as string]: frame,
              }}
              title={`${bee?.ru ?? p.slot.bee}${p.slot.gifted ? ' · подарочная ★' : ''}`}
            >
              <div className="mini-hex-inner" style={{ background: cellBackground(p.slot.bee) }}>
                <img src={BEE_ICON[p.slot.bee]} alt="" draggable={false} />
                {p.slot.gifted && <span className="mini-star">★</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
