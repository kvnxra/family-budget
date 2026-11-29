import { useEffect, useRef, useState } from 'react';

export type ExpressiveLoaderSize = 'sm' | 'md' | 'lg';

interface Point {
  x: number;
  y: number;
}

const SAMPLE_COUNT = 56;
const STEP_DURATION_MS = 900;
const ROTATION_PERIOD_MS = 4200;

function samplePolarShape(
  radiusAt: (angle: number) => number,
): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const angle = (i / SAMPLE_COUNT) * Math.PI * 2 - Math.PI / 2;
    const r = radiusAt(angle);
    points.push({
      x: 50 + r * Math.cos(angle),
      y: 50 + r * Math.sin(angle),
    });
  }
  return points;
}

const SHAPE_SEQUENCE: Point[][] = [
  // cookie-8
  samplePolarShape((a) => 38 + 6.5 * Math.cos(8 * a)),
  // clover-4
  samplePolarShape((a) => 33 + 11 * Math.cos(4 * (a - Math.PI / 4))),
  // rounded oval
  samplePolarShape((a) => 36 + 7 * Math.cos(2 * a)),
  // cookie-7
  samplePolarShape((a) => 38 + 6.5 * Math.cos(7 * a)),
];

function springEase(t: number): number {
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }
  const raw = 1 - Math.exp(-5.5 * t) * Math.cos(Math.PI * 1.25 * t);
  const end = 1 - Math.exp(-5.5) * Math.cos(Math.PI * 1.25);
  return raw / end;
}

function interpolatePoints(from: Point[], to: Point[], progress: number): Point[] {
  return from.map((p, idx) => {
    const target = to[idx]!;
    return {
      x: p.x + (target.x - p.x) * progress,
      y: p.y + (target.y - p.y) * progress,
    };
  });
}

function pointsToSmoothBezierPath(points: Point[]): string {
  const len = points.length;
  const commands: string[] = [];

  for (let i = 0; i < len; i += 1) {
    const p0 = points[(i - 1 + len) % len]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % len]!;
    const p3 = points[(i + 2) % len]!;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    if (i === 0) {
      commands.push(`M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`);
    }
    commands.push(
      `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    );
  }

  commands.push('Z');
  return commands.join(' ');
}

const INITIAL_COOKIE_PATH = pointsToSmoothBezierPath(SHAPE_SEQUENCE[0]!);

const SIZE_MAP: Record<ExpressiveLoaderSize, { box: number; svg: number }> = {
  sm: { box: 20, svg: 13 },
  md: { box: 48, svg: 30 },
  lg: { box: 64, svg: 40 },
};

interface ExpressiveLoaderProps {
  size?: ExpressiveLoaderSize;
  contained?: boolean;
  label?: string;
}

/** Индикатор загрузки Material Design 3 Expressive с морфингом и вращением фигур. */
export function ExpressiveLoader({
  size = 'md',
  contained = true,
  label = 'Загрузка',
}: ExpressiveLoaderProps) {
  const [pathD, setPathD] = useState(INITIAL_COOKIE_PATH);
  const [rotationDeg, setRotationDeg] = useState(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let startTime: number | null = null;

    const tick = (timestamp: number) => {
      if (startTime === null) {
        startTime = timestamp;
      }
      const elapsed = timestamp - startTime;
      const totalCycleMs = STEP_DURATION_MS * SHAPE_SEQUENCE.length;
      const cyclePos = elapsed % totalCycleMs;
      const stepIndex = Math.floor(cyclePos / STEP_DURATION_MS);
      const localT = (cyclePos % STEP_DURATION_MS) / STEP_DURATION_MS;

      const fromShape = SHAPE_SEQUENCE[stepIndex]!;
      const toShape = SHAPE_SEQUENCE[(stepIndex + 1) % SHAPE_SEQUENCE.length]!;
      const morphed = interpolatePoints(fromShape, toShape, springEase(localT));

      setPathD(pointsToSmoothBezierPath(morphed));
      setRotationDeg((elapsed / ROTATION_PERIOD_MS) * 360);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const dims = SIZE_MAP[size];

  return (
    <div
      className={
        contained
          ? `md-expressive-loader size-${size} is-contained`
          : `md-expressive-loader size-${size}`
      }
      style={{ width: dims.box, height: dims.box }}
      role="status"
      aria-label={label}
    >
      <svg
        className="md-expressive-loader-svg"
        viewBox="0 0 100 100"
        width={dims.svg}
        height={dims.svg}
        style={{ transform: `rotate(${rotationDeg.toFixed(1)}deg)` }}
        aria-hidden="true"
      >
        <path d={pathD} fill="currentColor" />
      </svg>
    </div>
  );
}
