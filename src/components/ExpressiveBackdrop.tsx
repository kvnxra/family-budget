function createScallopedPath(
  cx: number,
  cy: number,
  lobes: number,
  innerR: number,
  outerR: number,
  rotationOffset = 0,
): string {
  const steps = lobes * 12;
  const midR = (innerR + outerR) / 2;
  const amp = (outerR - innerR) / 2;
  const points: string[] = [];

  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2 + rotationOffset;
    const radius = midR + amp * Math.cos(lobes * (angle - rotationOffset));
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }

  points.push('Z');
  return points.join(' ');
}

const COOKIE_12_PATH = createScallopedPath(100, 100, 12, 74, 96);
const CLOVER_4_PATH = createScallopedPath(100, 100, 4, 58, 94, Math.PI / 4);

interface ExpressiveBackdropProps {
  variant: 'card' | 'screen';
}

/** Декоративные анимированные фигуры Material 3 Expressive (`cookie-12` и `clover-4`). */
export function ExpressiveBackdrop({ variant }: ExpressiveBackdropProps) {
  if (variant === 'card') {
    return (
      <div className="expressive-backdrop-card" aria-hidden="true">
        <svg viewBox="0 0 200 200" className="expressive-shape-card">
          <path d={COOKIE_12_PATH} fill="currentColor" />
        </svg>
      </div>
    );
  }

  return (
    <div className="expressive-backdrop-screen" aria-hidden="true">
      <svg viewBox="0 0 200 200" className="expressive-shape-screen shape-top">
        <path d={COOKIE_12_PATH} fill="currentColor" />
      </svg>
      <svg viewBox="0 0 200 200" className="expressive-shape-screen shape-bottom">
        <path d={CLOVER_4_PATH} fill="currentColor" />
      </svg>
    </div>
  );
}
