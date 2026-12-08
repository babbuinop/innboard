import { describe, expect, it } from 'vitest';
import { viewFromPath } from '../src/router.js';

describe('viewFromPath', () => {
  it('maps the four paths to their views', () => {
    expect(viewFromPath('/interactive')).toBe('interactive');
    expect(viewFromPath('/display')).toBe('display');
    expect(viewFromPath('/player')).toBe('player');
    expect(viewFromPath('/join')).toBe('join');
  });

  it('treats the root and anything unknown as the join page, which sees nothing of the game', () => {
    for (const path of ['/', '', '/gm', '/gm/', '/admin', '/interactive-evil', '/x/interactive']) {
      expect(viewFromPath(path), path).toBe('join');
    }
  });

  it('looks only at the first segment, and tolerates a trailing slash', () => {
    expect(viewFromPath('/player/')).toBe('player');
    expect(viewFromPath('/display/anything')).toBe('display');
  });
});
