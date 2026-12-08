import type { ViewNameValue } from '@innboard/contracts';

export type TableView = Exclude<ViewNameValue, 'gm'>;

/** Which view a path opens. One shell serves every device class (ADR-020); anything unknown is the join page. */
export function viewFromPath(pathname: string): TableView {
  const first = pathname.split('/').filter(Boolean)[0];
  switch (first) {
    case 'interactive':
    case 'display':
    case 'player':
      return first;
    default:
      return 'join';
  }
}

/** Moves to another view. A full navigation, so the page and its connection start clean. */
export function navigate(path: string): void {
  window.location.replace(path);
}
