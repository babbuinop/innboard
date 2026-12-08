import {
  BookOpen,
  FileText,
  Map as MapIcon,
  NotebookPen,
  ScrollText,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button } from '@innboard/ui';
import { PANE_IDS, type PaneId } from './pane-layout.js';

const ICONS: Record<PaneId, LucideIcon> = {
  table: MapIcon,
  tokens: UserRound,
  handouts: ScrollText,
  devices: Users,
  script: BookOpen,
  note: FileText,
  sessionNotes: NotebookPen,
};

/**
 * The dock at the bottom left of Session mode (DESIGN_SYSTEM §9.4.1): each button shows or hides its pane. It is
 * above every pane, and says how many devices are waiting for the GM.
 */
export function SessionDock({
  open,
  titles,
  waiting,
  onToggle,
}: {
  open: readonly PaneId[];
  titles: Record<PaneId, string>;
  waiting: number;
  onToggle(id: PaneId): void;
}) {
  const { t } = useTranslation('common');
  return (
    <div
      role="toolbar"
      aria-label={t('session.panes.dock')}
      className="absolute bottom-4 left-4 z-30 flex gap-1 rounded-xl border border-border bg-card p-1 shadow-lg"
      data-testid="session-dock"
    >
      {PANE_IDS.map((id) => {
        const Icon = ICONS[id];
        const shown = open.includes(id);
        return (
          <Button
            key={id}
            size="touch"
            variant={shown ? 'secondary' : 'ghost'}
            aria-pressed={shown}
            data-testid={`dock-${id}`}
            onClick={() => onToggle(id)}
          >
            {/* Without the icons the seven names fit the narrowest window, on one row, also in Italian. */}
            <Icon className="hidden size-4 lg:block" aria-hidden="true" />
            {titles[id]}
            {id === 'devices' && waiting > 0 && (
              <Badge variant="warning" data-testid="waiting-count">
                {waiting}
              </Badge>
            )}
          </Button>
        );
      })}
    </div>
  );
}
