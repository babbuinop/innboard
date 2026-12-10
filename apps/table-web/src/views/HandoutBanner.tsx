import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import type { HandoutAnnouncement } from '../handout-inbox.js';

export interface HandoutBannerProps {
  announcement: HandoutAnnouncement | null;
  onRead(id: string): void;
  onLater(): void;
}

/**
 * Says that a handout arrived, without opening it (DESIGN_SYSTEM §9.6.1). The live region is always there, so a
 * screen reader hears what is put into it.
 */
export function HandoutBanner({ announcement, onRead, onLater }: HandoutBannerProps) {
  const { t } = useTranslation('table');
  return (
    <div aria-live="polite" className="shrink-0">
      {announcement && (
        <div
          data-testid="handout-banner"
          // A brass edge, so a note slid across the table is seen at a glance in a dim room.
          className="flex flex-col gap-2 border-b-2 border-primary bg-card px-3 py-2"
        >
          <p className="line-clamp-2 break-words font-heading text-base">
            {t('handouts.banner.text', {
              count: announcement.count,
              title: announcement.handout.title,
            })}
          </p>
          <div className="flex justify-end gap-2">
            <Button size="touch" variant="ghost" onClick={onLater}>
              {t('handouts.banner.later')}
            </Button>
            <Button size="touch" onClick={() => onRead(announcement.handout.id)}>
              {t('handouts.banner.read')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
