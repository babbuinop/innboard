import { cn } from '@innboard/ui';
import type { TokenLook } from './token-hand.js';

/** The token as a small coloured disc with its letter. The colour is data from the GM's own definition. */
export function TokenChip({ look, size }: { look: TokenLook; size?: 'large' }) {
  return (
    <span
      aria-hidden="true"
      data-testid="token-chip"
      style={{ backgroundColor: look.color }}
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-border text-sm font-bold text-white',
        size === 'large' && 'size-16 text-2xl',
      )}
    >
      {look.glyph}
    </span>
  );
}
