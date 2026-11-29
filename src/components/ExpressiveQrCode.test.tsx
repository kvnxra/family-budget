import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DARK_QR_PALETTE,
  LIGHT_QR_PALETTE,
  buildExpressiveQrGeometry,
  getQrPalette,
} from '../lib/qr-geometry';
import { ExpressiveQrCode } from './ExpressiveQrCode';

describe('ExpressiveQrCode', () => {
  const samplePhrase = 'теплый-дом-осень-2026';

  it('renders valid SVG with organic silhouette, 3 finder patterns, and data modules', () => {
    const html = renderToStaticMarkup(<ExpressiveQrCode value={samplePhrase} />);

    expect(html).toContain('<svg');
    expect(html).toContain('role="img"');
    expect(html).toContain('data-testid="qr-container-shape"');
    expect(html).toContain('data-finder="top-left"');
    expect(html).toContain('data-finder="top-right"');
    expect(html).toContain('data-finder="bottom-left"');
    expect(html).toContain('data-testid="qr-modules"');
    expect(html).toContain(samplePhrase);
    expect(html).toContain('Скопировать фразу');
    expect(html).toContain('Светлая подложка');
    expect(html).toContain(`fill="${DARK_QR_PALETTE.container}"`);
    expect(html).toContain(`fill="${DARK_QR_PALETTE.foreground}"`);
  });

  it('builds three distinct finder geometries and capsule/circle data modules', () => {
    const geometry = buildExpressiveQrGeometry('family-secret-key-42');

    expect(geometry.matrixSize).toBeGreaterThanOrEqual(21);
    expect(geometry.padding).toBe(8);
    expect(geometry.pills.length).toBeGreaterThan(0);
    expect(geometry.dots.length).toBeGreaterThan(0);
    expect(geometry.finders.topLeft.innerPath).not.toBe(
      geometry.finders.topRight.innerPath,
    );
    expect(geometry.finders.bottomLeft.radius).toBe(1.5);
  });

  it('switches palette colors when contrast mode changes to light surface', () => {
    expect(getQrPalette(false)).toEqual(DARK_QR_PALETTE);
    expect(getQrPalette(true)).toEqual(LIGHT_QR_PALETTE);

    const darkHtml = renderToStaticMarkup(<ExpressiveQrCode value={samplePhrase} />);
    const lightHtml = renderToStaticMarkup(
      <ExpressiveQrCode value={samplePhrase} initialLightSurface />,
    );

    expect(darkHtml).toContain('data-qr-theme="dark"');
    expect(darkHtml).toContain(`fill="${DARK_QR_PALETTE.container}"`);
    expect(darkHtml).toContain(`fill="${DARK_QR_PALETTE.foreground}"`);

    expect(lightHtml).toContain('data-qr-theme="light"');
    expect(lightHtml).toContain(`fill="${LIGHT_QR_PALETTE.container}"`);
    expect(lightHtml).toContain(`fill="${LIGHT_QR_PALETTE.foreground}"`);
  });
});
