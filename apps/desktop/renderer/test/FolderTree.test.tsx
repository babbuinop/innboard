// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FolderTree, type FolderTreeProps } from '../src/FolderTree.js';
import { withLocale } from './support/testing.js';

const notes: Record<string, string[]> = { NPCs: ['Ada', 'Bo'], Places: ['Hall'] };

function tree(over: Partial<FolderTreeProps> = {}) {
  return withLocale(
    'en',
    <FolderTree
      campaignId="c1"
      scope="test"
      label="Notes by folder"
      testId="tree"
      folders={['NPCs', 'Places']}
      folderLabel={(folder) => folder}
      count={(folder) => notes[folder]?.length ?? 0}
      activeFolder={null}
      renderNotes={(folder) =>
        (notes[folder] ?? []).map((name) => (
          <li key={name}>
            <button type="button" data-tree-row>
              {name}
            </button>
          </li>
        ))
      }
      {...over}
    />,
  );
}

const folder = (name: string) => screen.getByTestId(`tree-folder-${name}`);

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('the folder tree', () => {
  it('starts collapsed and opens and closes a folder on activation', () => {
    render(tree());
    expect(folder('NPCs').getAttribute('aria-expanded')).toBe('false');
    expect(folder('NPCs').textContent).toContain('2');
    fireEvent.click(folder('NPCs'));
    expect(folder('NPCs').getAttribute('aria-expanded')).toBe('true');
    expect(folder('Places').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(folder('NPCs'));
    expect(folder('NPCs').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the folder of the focused note by itself', () => {
    render(tree({ activeFolder: 'Places' }));
    expect(folder('Places').getAttribute('aria-expanded')).toBe('true');
  });

  it('remembers open folders and the rail for this campaign only', () => {
    const first = render(tree());
    fireEvent.click(folder('NPCs'));
    fireEvent.click(screen.getByTestId('tree-rail'));
    first.unmount();
    render(tree());
    expect(screen.getByTestId('tree').getAttribute('data-rail')).toBe('true');
    cleanup();
    render(tree({ campaignId: 'c2' }));
    expect(screen.getByTestId('tree').getAttribute('data-rail')).toBe('false');
    expect(folder('NPCs').getAttribute('aria-expanded')).toBe('false');
  });

  it('moves between rows with the arrows, Home and End, skipping closed folders', () => {
    render(tree());
    fireEvent.click(folder('NPCs'));
    const nav = screen.getByTestId('tree');
    const rail = screen.getByTestId('tree-rail');
    rail.focus();
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(folder('NPCs'));
    fireEvent.keyDown(nav, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Ada');
    fireEvent.keyDown(nav, { key: 'End' });
    expect(document.activeElement).toBe(folder('Places'));
    fireEvent.keyDown(nav, { key: 'Home' });
    expect(document.activeElement).toBe(rail);
  });

  it('shrinks to icons and opens the clicked folder', () => {
    render(tree());
    fireEvent.click(screen.getByTestId('tree-rail'));
    expect(screen.queryByText('Ada')).toBeNull();
    // A mouse hovers first, so the peek is already open when the click comes.
    fireEvent.pointerEnter(screen.getByTestId('tree').parentElement as HTMLElement, {
      pointerType: 'mouse',
    });
    fireEvent.click(folder('Places'));
    expect(screen.getByTestId('tree').getAttribute('data-rail')).toBe('false');
    expect(folder('Places').getAttribute('aria-expanded')).toBe('true');
  });

  it('peeks open on mouse hover and on focus, but not on touch', () => {
    render(tree());
    fireEvent.click(screen.getByTestId('tree-rail'));
    const nav = screen.getByTestId('tree');
    fireEvent.pointerEnter(nav.parentElement as HTMLElement, { pointerType: 'touch' });
    expect(nav.getAttribute('data-rail')).toBe('true');
    fireEvent.pointerEnter(nav.parentElement as HTMLElement, { pointerType: 'mouse' });
    expect(nav.getAttribute('data-rail')).toBe('false');
    fireEvent.pointerLeave(nav.parentElement as HTMLElement);
    expect(nav.getAttribute('data-rail')).toBe('true');
    fireEvent.focus(folder('NPCs'));
    expect(nav.getAttribute('data-rail')).toBe('false');
  });
});
