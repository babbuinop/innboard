import { useTranslation } from '@innboard/i18n/react';
import { cn, QrCode } from '@innboard/ui';
import type { JoinCode } from '../useJoinCode.js';
import { CharacterInitial } from './CharacterInitial.js';

/** More names than this are set in two columns, so a full party still fits the height of the screen. */
const ONE_COLUMN = 8;

export interface IdleScreenProps {
  /** `null` until the server has answered. */
  code: JoinCode | null;
  /** The characters no phone holds yet: their names, and their portraits when they have one. */
  unheld: ReadonlyArray<{ name: string; portrait: string | null }>;
}

/** The TV's sizes are read from the sofa; the tablet's fit its 1180 x 820 without scrolling. */
const SIZES = {
  large: {
    gap: 'gap-x-32',
    code: 'w-104',
    title: 'text-7xl',
    address: 'text-5xl',
    waiting: 'text-4xl',
    name: 'text-5xl',
    // Brass rims, like the tablet's plates: the TV is read from a dim sofa.
    initial: 'size-20 text-4xl border-2 border-input',
    qr: 'ring-8 ring-input',
  },
  compact: {
    gap: 'gap-x-16',
    code: 'w-80',
    title: 'text-5xl',
    address: 'text-2xl',
    waiting: 'text-2xl',
    name: 'text-2xl',
    initial: 'size-12 text-2xl',
    qr: '',
  },
} as const;

/**
 * A screen with no map on the table (DESIGN_SYSTEM §9.7.1): the code a phone scans, large enough for the sofa, and
 * beside it who has not joined yet. It never shows a character's own code, which would be a join token.
 */
export function IdleScreen({
  code,
  unheld,
  compact = false,
}: IdleScreenProps & { compact?: boolean }) {
  const { t } = useTranslation('table');
  const size = SIZES[compact ? 'compact' : 'large'];
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-y-12', size.gap)}>
      <div className="flex flex-col items-center gap-8">
        {code && (
          <QrCode
            size={code.qr.size}
            path={code.qr.path}
            label={t('idle.scan')}
            className={cn('rounded-xl shadow-lg', size.code, size.qr)}
          />
        )}
        <h1 className={cn('font-semibold', size.title)}>{t('idle.scan')}</h1>
        {code && (
          <p
            data-testid="idle-address"
            className={cn('tabular-nums text-foreground-secondary', size.address)}
          >
            {new URL(code.url).origin}
          </p>
        )}
      </div>
      {unheld.length > 0 && (
        <section data-testid="idle-waiting" className="flex flex-col items-start gap-8 text-left">
          <h2 className={cn('text-foreground-secondary', size.waiting)}>{t('idle.waiting')}</h2>
          <ul className={cn('grid gap-x-12 gap-y-4', unheld.length > ONE_COLUMN && 'grid-cols-2')}>
            {unheld.map(({ name, portrait }, index) => (
              // Two characters may share a name, and a screen is told no id.
              <li key={index} className={cn('flex items-center gap-5 font-semibold', size.name)}>
                <CharacterInitial
                  name={name}
                  portrait={portrait}
                  className={cn('rounded-full', size.initial)}
                />
                <span data-name className="max-w-md truncate">
                  {name}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
