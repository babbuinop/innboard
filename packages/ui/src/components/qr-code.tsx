import { cn } from '../lib/utils.js';

/** The quiet zone a scanner needs around the code, in modules. */
export const QR_QUIET_ZONE = 4;

export interface QrCodeProps {
  /** Modules per side, without the quiet zone. */
  size: number;
  /** SVG path data of the dark modules, in module units (from the server). */
  path: string;
  /** What the code opens, already translated, for screen readers. */
  label: string;
  className?: string;
}

/**
 * Draws a QR code from server-made path data. It is built from SVG elements (never `innerHTML`),
 * and always dark on light with a quiet zone, whatever the theme (DESIGN_SYSTEM §16).
 */
export function QrCode({ size, path, label, className }: QrCodeProps) {
  const start = -QR_QUIET_ZONE;
  const total = size + 2 * QR_QUIET_ZONE;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${start} ${start} ${total} ${total}`}
      shapeRendering="crispEdges"
      className={cn('block aspect-square w-full', className)}
    >
      <rect x={start} y={start} width={total} height={total} className="fill-qr-background" />
      <path d={path} className="fill-qr-foreground" />
    </svg>
  );
}
