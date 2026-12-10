// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTheme, storedTheme } from '../src/lib/theme.js';

/** A system that prefers light or dark, and can change its mind like a real one. */
function fakeSystem(light: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const query = {
    matches: light,
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => query);
  return {
    listeners,
    turn(toLight: boolean) {
      query.matches = toLight;
      for (const listener of listeners) listener({ matches: toLight });
    },
  };
}

const root = document.documentElement;

beforeEach(() => {
  window.localStorage.clear();
  delete root.dataset.theme;
});
afterEach(() => {
  setTheme('dark'); // drops any system listener left by a test
  vi.unstubAllGlobals();
});

describe('the theme a device keeps (DESIGN_SYSTEM §3.3)', () => {
  it('follows the system until the GM chooses, and ignores a stored value it does not know', () => {
    expect(storedTheme()).toBe('system');
    window.localStorage.setItem('innboard.theme', 'sepia');
    expect(storedTheme()).toBe('system');
  });

  it('keeps the choice on this device and shows it at once', () => {
    fakeSystem(false);
    setTheme('light');
    expect(root.dataset.theme).toBe('light');
    expect(storedTheme()).toBe('light');

    setTheme('dark');
    expect(root.dataset.theme).toBeUndefined();
    expect(storedTheme()).toBe('dark');
  });

  it('on "system" follows the system, also when it changes, and stops when the GM picks one', () => {
    const system = fakeSystem(true);
    setTheme('system');
    expect(root.dataset.theme).toBe('light');

    system.turn(false);
    expect(root.dataset.theme).toBeUndefined();

    setTheme('dark');
    expect(system.listeners.size).toBe(0);
    system.turn(true);
    expect(root.dataset.theme).toBeUndefined();
  });
});
