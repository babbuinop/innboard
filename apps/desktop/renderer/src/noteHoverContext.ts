import { createContext, use, type FocusEvent, type PointerEvent } from 'react';
import type { NoteIndexEntryResponse } from '@innboard/contracts';

/** What a row, a graph node or a link spreads on itself to open the card of one note. */
export interface HoverProps {
  onPointerEnter(event: PointerEvent<Element>): void;
  onPointerLeave(): void;
  onFocus(event: FocusEvent<Element>): void;
  onBlur(event: FocusEvent<Element>): void;
}

export interface Controller {
  index: NoteIndexEntryResponse[];
  hover(name: string | null): Partial<HoverProps>;
  /** The touch path: opens at once, or closes the card already open for this note. */
  toggle(name: string, anchor: Element): void;
}

export const Context = createContext<Controller | null>(null);

/** Without a provider (a pane on the table side of the console) there is simply no preview. */
export const useNoteHover = () => {
  const controller = use(Context);
  return (name: string | null) => (controller ? controller.hover(name) : {});
};
