import { cn } from '../lib/utils.js';

/*
 * Merlin's hat (E20-US06, DESIGN_SYSTEM §6.2): the corner button, the tour's pointer and, later, Merlin's
 * icon. Inline SVG coloured with Lamplight tokens, so it follows the theme. Its idle sway runs only under
 * `motion-safe:`.
 */
export interface MerlinHatProps {
  /** Width and height in px. */
  size?: number;
  className?: string;
}

/** A felt cone sown with brass stars, swaying on its brim. */
export function MerlinHat({ size = 44, className }: MerlinHatProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={cn(
        'shrink-0 origin-bottom overflow-visible motion-safe:animate-hat-sway',
        className,
      )}
    >
      <g className="stroke-glow" strokeWidth={1.5} strokeLinejoin="round">
        <ellipse cx={32} cy={53} rx={27} ry={6.5} className="fill-merlin-hat" />
        <path
          d="M18 52C22 38 26 24 31 14C34 8 39 5 45 6C40 9 38 13 37 19C39 30 43 41 46 52Z"
          className="fill-merlin-hat"
        />
        <path d="M19.5 46Q32 50.5 44.5 46L46 52Q32 57 18 52Z" className="fill-primary" />
        <path
          d="M28 31L29.2 33.8L32 35L29.2 36.2L28 39L26.8 36.2L24 35L26.8 33.8Z"
          className="fill-primary"
          strokeWidth={0}
        />
        <path
          d="M36 22.2L36.84 24.16L38.8 25L36.84 25.84L36 27.8L35.16 25.84L33.2 25L35.16 24.16Z"
          className="fill-primary"
          strokeWidth={0}
        />
        <circle cx={38} cy={39} r={1.2} className="fill-primary" strokeWidth={0} />
      </g>
    </svg>
  );
}
