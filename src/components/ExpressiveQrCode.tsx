import { useMemo, useState } from 'react';
import { buildExpressiveQrGeometry, getQrPalette } from '../lib/qr-geometry';
import { triggerHapticImpact, triggerHapticNotification } from '../lib/telegram';
import type { ResolvedTheme } from '../lib/theme';

interface ExpressiveQrCodeProps {
  value: string;
  initialLightSurface?: boolean;
  resolvedTheme?: ResolvedTheme;
}

/** Кастомный SVG QR-код в стиле Android 17 / Material Design 3 Expressive. */
export function ExpressiveQrCode({
  value,
  initialLightSurface,
  resolvedTheme = 'dark',
}: ExpressiveQrCodeProps) {
  const [manualOverride, setManualOverride] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);

  const lightSurface =
    manualOverride ?? initialLightSurface ?? resolvedTheme === 'light';
  const geometry = useMemo(() => buildExpressiveQrGeometry(value), [value]);
  const palette = getQrPalette(lightSurface);

  async function handleCopy() {
    triggerHapticImpact('light');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      triggerHapticNotification('success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      triggerHapticNotification('error');
    }
  }

  function handleToggleSurface() {
    triggerHapticImpact('light');
    setManualOverride(!lightSurface);
  }

  return (
    <div className="qr-card" data-qr-theme={palette.mode}>
      <div className="qr-frame">
        <svg
          className="qr-svg"
          viewBox={`0 0 ${geometry.canvasSize} ${geometry.canvasSize}`}
          role="img"
          aria-label="QR-код семейной фразы-пароля"
        >
          <path
            d={geometry.silhouettePath}
            fill={palette.container}
            data-testid="qr-container-shape"
          />

          <g aria-hidden="true">
            {geometry.decorItems.map((item, idx) =>
              item.kind === 'rect' ? (
                <rect
                  key={`decor-${idx}`}
                  x={item.x}
                  y={item.y}
                  width={item.size}
                  height={item.size}
                  rx={0.28}
                  fill={palette.foreground}
                  opacity={item.opacity}
                />
              ) : (
                <circle
                  key={`decor-${idx}`}
                  cx={item.x}
                  cy={item.y}
                  r={item.size}
                  fill={palette.foreground}
                  opacity={item.opacity}
                />
              ),
            )}
          </g>

          <g data-testid="qr-finder-tl" data-finder="top-left">
            <circle
              cx={geometry.finders.topLeft.cx}
              cy={geometry.finders.topLeft.cy}
              r={3}
              fill="none"
              stroke={palette.foreground}
              strokeWidth={1}
            />
            <path d={geometry.finders.topLeft.innerPath} fill={palette.foreground} />
          </g>

          <g data-testid="qr-finder-tr" data-finder="top-right">
            <circle
              cx={geometry.finders.topRight.cx}
              cy={geometry.finders.topRight.cy}
              r={3}
              fill="none"
              stroke={palette.foreground}
              strokeWidth={1}
            />
            <path d={geometry.finders.topRight.innerPath} fill={palette.foreground} />
          </g>

          <g data-testid="qr-finder-bl" data-finder="bottom-left">
            <circle
              cx={geometry.finders.bottomLeft.cx}
              cy={geometry.finders.bottomLeft.cy}
              r={3}
              fill="none"
              stroke={palette.foreground}
              strokeWidth={1}
            />
            <circle
              cx={geometry.finders.bottomLeft.cx}
              cy={geometry.finders.bottomLeft.cy}
              r={geometry.finders.bottomLeft.radius}
              fill={palette.foreground}
            />
          </g>

          <g data-testid="qr-modules" fill={palette.foreground}>
            {geometry.pills.map((pill, idx) => (
              <rect
                key={`pill-${idx}`}
                x={pill.x}
                y={pill.y}
                width={pill.width}
                height={pill.height}
                rx={pill.rx}
                ry={pill.rx}
              />
            ))}
            {geometry.dots.map((dot, idx) => (
              <circle key={`dot-${idx}`} cx={dot.cx} cy={dot.cy} r={dot.r} />
            ))}
            {geometry.joints.map((d, idx) => (
              <path key={`joint-${idx}`} d={d} />
            ))}
          </g>
        </svg>
      </div>

      <code className="qr-phrase-caption">{value}</code>

      <div className="qr-actions">
        <button
          type="button"
          className="md-outlined-pill-btn"
          onClick={() => void handleCopy()}
        >
          {copied ? 'Скопировано' : 'Скопировать фразу'}
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={lightSurface}
          className={lightSurface ? 'md-tonal-pill-btn is-active' : 'md-tonal-pill-btn'}
          onClick={handleToggleSurface}
        >
          Светлая подложка
        </button>
      </div>
    </div>
  );
}
