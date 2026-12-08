import * as React from 'react';
import * as SheetPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../lib/utils.js';

/*
 * shadcn/ui Sheet (a side drawer, DESIGN_SYSTEM §7.4) on Radix Dialog. The stock component has an
 * English screen-reader label for the close button; here it is a REQUIRED prop, so a caller can
 * only pass a translated one (DESIGN_SYSTEM §16.6 rule 8), or `null` to draw no such button.
 * Also local: `lockScroll={false}`, for a page whose CSP refuses the scroll lock's `<style>` element.
 */
export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;

const backdrop = 'fixed inset-0 z-40 bg-background/80';

export const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Overlay ref={ref} className={cn(backdrop, className)} {...props} />
));
SheetOverlay.displayName = 'SheetOverlay';

export interface SheetContentProps extends React.ComponentPropsWithoutRef<
  typeof SheetPrimitive.Content
> {
  /**
   * The accessible name of the corner close button, already translated; `null` for a sheet with no such button,
   * whose own buttons close it.
   */
  closeLabel: string | null;
  /**
   * `false` draws a plain backdrop in place of Radix's overlay, whose scroll lock adds a `<style>` element that a
   * strict CSP (the GM console's, ADR-025) refuses. Only for a page that does not scroll the document itself.
   * The sheet stays modal.
   */
  lockScroll?: boolean;
}

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ className, children, closeLabel, lockScroll = true, ...props }, ref) => (
  <SheetPrimitive.Portal>
    {lockScroll ? (
      <SheetOverlay />
    ) : (
      <div className={backdrop} aria-hidden="true" data-testid="sheet-backdrop" />
    )}
    <SheetPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-border bg-popover p-6 text-popover-foreground shadow-lg',
        className,
      )}
      {...props}
    >
      {children}
      {closeLabel !== null && (
        <SheetPrimitive.Close className="absolute right-3 top-3 inline-flex size-11 items-center justify-center rounded-md text-foreground-secondary hover:bg-accent">
          <X className="size-5" aria-hidden="true" />
          <span className="sr-only">{closeLabel}</span>
        </SheetPrimitive.Close>
      )}
    </SheetPrimitive.Content>
  </SheetPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';

export const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col gap-1 pr-10', className)} {...props} />
);

export const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title ref={ref} className={cn('text-xl font-semibold', className)} {...props} />
));
SheetTitle.displayName = 'SheetTitle';

export const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn('text-sm text-foreground-secondary', className)}
    {...props}
  />
));
SheetDescription.displayName = 'SheetDescription';
