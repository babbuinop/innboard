import type { PhoneHandout } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import {
  Button,
  HandoutDocument,
  HandoutPicture,
  Sheet,
  SheetContent,
  SheetTitle,
} from '@innboard/ui';

export interface HandoutReaderProps {
  handout: PhoneHandout | null;
  onClose(): void;
}

/**
 * One handout read full screen on a phone. Every target is at least 44 px (`touch`), nothing needs hover, and
 * the layer scrolls so it works in portrait and landscape. A large Close sits at the thumb.
 */
export function HandoutReader({ handout, onClose }: HandoutReaderProps) {
  const { t } = useTranslation('table');
  return (
    <Sheet open={handout !== null} onOpenChange={(open) => !open && onClose()}>
      {handout && (
        <SheetContent
          closeLabel={t('handouts.dismiss')}
          aria-describedby={undefined}
          data-testid="handout-reading"
          // A handout is read on paper (card), not on the slate of the controls (DESIGN_SYSTEM §9.6.1).
          className="inset-0 z-50 max-w-none gap-0 border-0 bg-card p-0 text-card-foreground"
        >
          <SheetTitle className="sr-only">{handout.title}</SheetTitle>
          <div className="flex-1 overflow-y-auto p-4">
            {handout.contentType === 'IMAGE' ? (
              <HandoutPicture
                key={handout.id}
                title={handout.title}
                description={handout.description}
                image={handout.image}
                zoom={{
                  zoomIn: t('handouts.zoomIn'),
                  zoomOut: t('handouts.zoomOut'),
                  reset: t('handouts.fit'),
                }}
              />
            ) : (
              <HandoutDocument
                title={handout.title}
                description={handout.description}
                document={handout.document}
              />
            )}
          </div>
          <div className="border-t border-border p-4">
            <Button
              size="touch"
              className="h-14 w-full text-lg"
              data-testid="handout-close"
              onClick={onClose}
            >
              {t('handouts.close')}
            </Button>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}
