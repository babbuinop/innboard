import type { ConnectionStatus } from '@innboard/client';
import { useTranslation } from '@innboard/i18n/react';
import { Badge } from '@innboard/ui';

/** What the badge says for each state that is not simply fine. */
const LABEL = {
  connecting: 'connecting',
  reconnecting: 'reconnecting',
  // Only the screens are told that a session ended, and they show their closing card, not this badge.
  'session-ended': 'reconnecting',
  denied: 'ended',
  ended: 'ended',
} as const satisfies Record<Exclude<ConnectionStatus, 'connected'>, string>;

/** Says what the connection is doing, in words as well as colour. Shown only when it is not simply fine. */
export function ConnectionBadge({
  status,
  className,
}: {
  status: ConnectionStatus;
  className?: string;
}) {
  const { t } = useTranslation('table');
  if (status === 'connected') return null;
  return (
    <Badge variant="warning" role="status" data-testid="connection-status" className={className}>
      {t(`connection.${LABEL[status]}`)}
    </Badge>
  );
}

/**
 * The same words as a bar across the top of a character's phone, over everything, an open handout or sheet
 * included (DESIGN_SYSTEM §9.6.1). It takes no taps.
 */
export function ConnectionBar({ status }: { status: ConnectionStatus }) {
  return (
    <ConnectionBadge
      status={status}
      className="pointer-events-none fixed inset-x-0 top-0 z-60 justify-center rounded-none py-1.5 text-sm"
    />
  );
}
