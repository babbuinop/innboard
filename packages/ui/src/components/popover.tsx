import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../lib/utils.js';

/*
 * A small card that opens from a button and leaves the page usable: Radix Dialog, non-modal, so it closes on Escape,
 * on its close button and on a tap outside, with no scroll lock (whose `<style>` the console's CSP refuses, ADR-025).
 * The close button's label is a REQUIRED translated prop, as in Sheet (DESIGN_SYSTEM §16.6 rule 8).
 * shortcut: the caller places the card (no anchoring to the trigger); move to @radix-ui/react-popover when one must follow it.
 */
export function Popover(props: Omit<React.ComponentProps<typeof PopoverPrimitive.Root>, 'modal'>) {
  return <PopoverPrimitive.Root modal={false} {...props} />;
}
export const PopoverTrigger = PopoverPrimitive.Trigger;

export interface PopoverContentProps extends React.ComponentPropsWithoutRef<
  typeof PopoverPrimitive.Content
> {
  /** The accessible name of the corner close button, already translated. */
  closeLabel: string;
}

export const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  PopoverContentProps
>(({ className, children, closeLabel, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      className={cn(
        'fixed z-50 flex w-80 flex-col gap-3 rounded-lg border border-border bg-popover p-4 pr-12 text-popover-foreground shadow-lg',
        className,
      )}
      {...props}
    >
      {children}
      <PopoverPrimitive.Close className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-md text-foreground-secondary hover:bg-accent">
        <X className="size-5" aria-hidden="true" />
        <span className="sr-only">{closeLabel}</span>
      </PopoverPrimitive.Close>
    </PopoverPrimitive.Content>
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = 'PopoverContent';

export const PopoverTitle = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Title>
>(({ className, ...props }, ref) => (
  <PopoverPrimitive.Title ref={ref} className={cn('text-lg font-semibold', className)} {...props} />
));
PopoverTitle.displayName = 'PopoverTitle';

export const PopoverDescription = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Description>
>(({ className, ...props }, ref) => (
  <PopoverPrimitive.Description
    ref={ref}
    className={cn('text-sm text-foreground-secondary', className)}
    {...props}
  />
));
PopoverDescription.displayName = 'PopoverDescription';
