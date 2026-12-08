// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../src/index.js';

afterEach(cleanup);

function open(onOpenChange = vi.fn(), closeLabel: string | null = 'Chiudi') {
  render(
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent closeLabel={closeLabel}>
        <SheetTitle>Dispositivi</SheetTitle>
        <SheetDescription>Elenco</SheetDescription>
      </SheetContent>
    </Sheet>,
  );
  return onOpenChange;
}

describe('Sheet', () => {
  it('takes the close label from the caller: there is no English one of its own', () => {
    open();
    expect(screen.getByRole('button', { name: 'Chiudi' })).toBeTruthy();
    expect(screen.queryByText('Close')).toBeNull();
  });

  it('is a labelled dialog', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Dispositivi' })).toBeTruthy();
  });

  it('closes from the close button and from the Escape key', () => {
    const onOpenChange = open();
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it('has no corner button when the caller says its own buttons close it', () => {
    open(vi.fn(), null);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives the close button a touch target of at least 44 px', () => {
    open();
    expect(screen.getByRole('button', { name: 'Chiudi' }).className).toContain('size-11');
  });
});
