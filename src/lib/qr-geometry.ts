import QRCode from 'qrcode';

export interface QrPalette {
  mode: 'dark' | 'light';
  backdrop: string;
  container: string;
  foreground: string;
}

export const DARK_QR_PALETTE: QrPalette = {
  mode: 'dark',
  backdrop: '#000000',
  container: '#191820',
  foreground: '#F2ECFA',
};

export const LIGHT_QR_PALETTE: QrPalette = {
  mode: 'light',
  backdrop: '#000000',
  container: '#F2ECFA',
  foreground: '#191820',
};

export function getQrPalette(lightSurface: boolean): QrPalette {
  return lightSurface ? LIGHT_QR_PALETTE : DARK_QR_PALETTE;
}

export interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

export interface CircleDot {
  cx: number;
  cy: number;
  r: number;
}

export interface DecorItem {
  kind: 'rect' | 'circle';
  x: number;
  y: number;
  size: number;
  opacity: number;
}

export interface ExpressiveQrGeometry {
  canvasSize: number;
  matrixSize: number;
  padding: number;
  silhouettePath: string;
  decorItems: DecorItem[];
  finders: {
    topLeft: { cx: number; cy: number; innerPath: string };
    topRight: { cx: number; cy: number; innerPath: string };
    bottomLeft: { cx: number; cy: number; radius: number };
  };
  pills: PillRect[];
  dots: CircleDot[];
  joints: string[];
}

const MATRIX_PADDING = 8;
const MODULE_INSET = 0.04;
const MODULE_SPAN = 1 - MODULE_INSET * 2;
const MODULE_RADIUS = MODULE_SPAN / 2;

function isFinderCell(row: number, col: number, size: number): boolean {
  const inTop = row >= 0 && row < 7;
  const inBottom = row >= size - 7 && row < size;
  const inLeft = col >= 0 && col < 7;
  const inRight = col >= size - 7 && col < size;
  return (inTop && inLeft) || (inTop && inRight) || (inBottom && inLeft);
}

function createCushionSilhouettePath(size: number): string {
  const mid = size / 2;
  const corner = 0.6;
  const waist = 2.1;
  const shoulder = size * 0.2;
  const span = mid - shoulder;

  return [
    `M ${corner} ${shoulder}`,
    `C ${corner} ${corner} ${corner} ${corner} ${shoulder} ${corner}`,
    `C ${shoulder + span * 0.45} ${corner} ${mid - span * 0.35} ${waist} ${mid} ${waist}`,
    `C ${mid + span * 0.35} ${waist} ${size - shoulder - span * 0.45} ${corner} ${size - shoulder} ${corner}`,
    `C ${size - corner} ${corner} ${size - corner} ${corner} ${size - corner} ${shoulder}`,
    `C ${size - corner} ${shoulder + span * 0.45} ${size - waist} ${mid - span * 0.35} ${size - waist} ${mid}`,
    `C ${size - waist} ${mid + span * 0.35} ${size - corner} ${size - shoulder - span * 0.45} ${size - corner} ${size - shoulder}`,
    `C ${size - corner} ${size - corner} ${size - corner} ${size - corner} ${size - shoulder} ${size - corner}`,
    `C ${size - shoulder - span * 0.45} ${size - corner} ${mid + span * 0.35} ${size - waist} ${mid} ${size - waist}`,
    `C ${mid - span * 0.35} ${size - waist} ${shoulder + span * 0.45} ${size - corner} ${shoulder} ${size - corner}`,
    `C ${corner} ${size - corner} ${corner} ${size - corner} ${corner} ${size - shoulder}`,
    `C ${corner} ${size - shoulder - span * 0.45} ${waist} ${mid + span * 0.35} ${waist} ${mid}`,
    `C ${waist} ${mid - span * 0.35} ${corner} ${shoulder + span * 0.45} ${corner} ${shoulder}`,
    'Z',
  ].join(' ');
}

function createLobedStarPath(
  cx: number,
  cy: number,
  lobes: number,
  innerR: number,
  outerR: number,
): string {
  const steps = lobes * 12;
  const midR = (innerR + outerR) / 2;
  const amp = (outerR - innerR) / 2;
  const points: string[] = [];

  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const radius = midR + amp * Math.cos(lobes * angle);
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(3)} ${y.toFixed(3)}`);
  }

  points.push('Z');
  return points.join(' ');
}

function buildDecorItems(canvasSize: number): DecorItem[] {
  const far = canvasSize - 3.2;
  const near = 2.0;
  return [
    { kind: 'rect', x: near, y: near, size: 1.1, opacity: 0.11 },
    { kind: 'circle', x: near + 1.5, y: 1.8, size: 0.36, opacity: 0.09 },
    { kind: 'rect', x: far, y: near, size: 1.0, opacity: 0.1 },
    { kind: 'circle', x: canvasSize - 1.9, y: 3.4, size: 0.34, opacity: 0.12 },
    { kind: 'rect', x: near, y: far, size: 1.0, opacity: 0.1 },
    { kind: 'circle', x: 1.9, y: canvasSize - 3.5, size: 0.32, opacity: 0.09 },
    { kind: 'rect', x: far - 0.1, y: far, size: 1.15, opacity: 0.12 },
    { kind: 'circle', x: canvasSize - 3.5, y: canvasSize - 1.9, size: 0.35, opacity: 0.1 },
  ];
}

function createConcaveFillet(cornerX: number, cornerY: number, dx: number, dy: number): string {
  const fillet = 0.22;
  const sx = cornerX + dx * fillet;
  const sy = cornerY;
  const ex = cornerX;
  const ey = cornerY + dy * fillet;
  return `M ${cornerX.toFixed(3)} ${cornerY.toFixed(3)} L ${sx.toFixed(3)} ${sy.toFixed(3)} Q ${cornerX.toFixed(3)} ${cornerY.toFixed(3)} ${ex.toFixed(3)} ${ey.toFixed(3)} Z`;
}

/** Генерирует геометрию кастомного Expressive QR-кода по бинарной матрице уровня коррекции H. */
export function buildExpressiveQrGeometry(value: string): ExpressiveQrGeometry {
  const qr = QRCode.create(value, { errorCorrectionLevel: 'H' });
  const size = qr.modules.size;
  const canvasSize = size + MATRIX_PADDING * 2;

  const isActive = (row: number, col: number): boolean =>
    row >= 0 &&
    row < size &&
    col >= 0 &&
    col < size &&
    !isFinderCell(row, col, size) &&
    qr.modules.get(row, col) === 1;

  const pills: PillRect[] = [];
  const dots: CircleDot[] = [];
  const joints: string[] = [];

  for (let row = 0; row < size; row += 1) {
    let col = 0;
    while (col < size) {
      if (!isActive(row, col)) {
        col += 1;
        continue;
      }
      const start = col;
      while (col < size && isActive(row, col)) {
        col += 1;
      }
      const length = col - start;
      if (length >= 2) {
        pills.push({
          x: MATRIX_PADDING + start + MODULE_INSET,
          y: MATRIX_PADDING + row + MODULE_INSET,
          width: length - MODULE_INSET * 2,
          height: MODULE_SPAN,
          rx: MODULE_RADIUS,
        });
      }
    }
  }

  for (let col = 0; col < size; col += 1) {
    let row = 0;
    while (row < size) {
      if (!isActive(row, col)) {
        row += 1;
        continue;
      }
      const start = row;
      while (row < size && isActive(row, col)) {
        row += 1;
      }
      const length = row - start;
      if (length >= 2) {
        pills.push({
          x: MATRIX_PADDING + col + MODULE_INSET,
          y: MATRIX_PADDING + start + MODULE_INSET,
          width: MODULE_SPAN,
          height: length - MODULE_INSET * 2,
          rx: MODULE_RADIUS,
        });
      }
    }
  }

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!isActive(row, col)) {
        continue;
      }

      const up = isActive(row - 1, col);
      const down = isActive(row + 1, col);
      const left = isActive(row, col - 1);
      const right = isActive(row, col + 1);

      if (!up && !down && !left && !right) {
        dots.push({
          cx: MATRIX_PADDING + col + 0.5,
          cy: MATRIX_PADDING + row + 0.5,
          r: MODULE_RADIUS,
        });
      }

      if (right && down && isActive(row + 1, col + 1)) {
        const jx = MATRIX_PADDING + col + 0.5;
        const jy = MATRIX_PADDING + row + 0.5;
        joints.push(`M ${jx} ${jy} h 1 v 1 h -1 Z`);
      } else {
        if (right && down) {
          joints.push(
            createConcaveFillet(MATRIX_PADDING + col + 1, MATRIX_PADDING + row + 1, 1, 1),
          );
        }
        if (left && down) {
          joints.push(
            createConcaveFillet(MATRIX_PADDING + col, MATRIX_PADDING + row + 1, -1, 1),
          );
        }
        if (right && up) {
          joints.push(
            createConcaveFillet(MATRIX_PADDING + col + 1, MATRIX_PADDING + row, 1, -1),
          );
        }
        if (left && up) {
          joints.push(
            createConcaveFillet(MATRIX_PADDING + col, MATRIX_PADDING + row, -1, -1),
          );
        }
      }
    }
  }

  const tlCx = MATRIX_PADDING + 3.5;
  const tlCy = MATRIX_PADDING + 3.5;
  const trCx = MATRIX_PADDING + size - 3.5;
  const trCy = MATRIX_PADDING + 3.5;
  const blCx = MATRIX_PADDING + 3.5;
  const blCy = MATRIX_PADDING + size - 3.5;

  return {
    canvasSize,
    matrixSize: size,
    padding: MATRIX_PADDING,
    silhouettePath: createCushionSilhouettePath(canvasSize),
    decorItems: buildDecorItems(canvasSize),
    finders: {
      topLeft: {
        cx: tlCx,
        cy: tlCy,
        innerPath: createLobedStarPath(tlCx, tlCy, 6, 1.14, 1.56),
      },
      topRight: {
        cx: trCx,
        cy: trCy,
        innerPath: createLobedStarPath(trCx, trCy, 8, 1.24, 1.54),
      },
      bottomLeft: {
        cx: blCx,
        cy: blCy,
        radius: 1.5,
      },
    },
    pills,
    dots,
    joints,
  };
}
