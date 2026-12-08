import type { ReactNode } from 'react';
import type { Api, ApiError } from '@innboard/client';
import { translateError } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@innboard/ui';

/** What an editor needs to change something through the console. */
export interface StudioActions {
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}

/**
 * The side sheet a studio card opens its editor in (DESIGN_SYSTEM §9.3.1). It covers the page, the console's
 * error notice included, so a refusal is said in here too.
 */
export function StudioSheet({
  title,
  error,
  onClose,
  children,
}: {
  title: string;
  error: ApiError | null;
  onClose(): void;
  children: ReactNode;
}) {
  const { t } = useTranslation(['tokens', 'errors']);
  const failure = error ? translateError(t, error.code, error.details) : null;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      {/* The console's CSP: no scroll lock. The page scrolls in its own box, which the backdrop covers. */}
      <SheetContent closeLabel={t('sheet.close')} lockScroll={false} aria-describedby={undefined}>
        <SheetHeader>
          <SheetTitle className="break-words">{title}</SheetTitle>
        </SheetHeader>
        {failure && (
          <p role="alert" className="rounded-md border border-destructive p-3 text-sm">
            {[failure.message, ...Object.values(failure.fields)].join(' ')}
          </p>
        )}
        {children}
      </SheetContent>
    </Sheet>
  );
}
