import { describe, expect, it } from 'vitest';
import { splitScenes } from '../src/session-script.js';

describe('splitScenes', () => {
  it('splits at ## headings, body until the next, ignoring the frontmatter, the title and deeper headings', () => {
    const text =
      '---\nkind: session-script\n---\n# Title\nintro\n## Scene 1\nA [[Map]]\n### Detail\nmore\n## Scene 2\n\n## Scene 3\nlast';
    expect(splitScenes(text)).toEqual([
      { title: 'Scene 1', body: 'A [[Map]]\n### Detail\nmore' },
      { title: 'Scene 2', body: '' },
      { title: 'Scene 3', body: 'last' },
    ]);
  });

  it('does not split inside a code fence, and finds none in a note without ## headings', () => {
    expect(splitScenes('## A\n```\n## not a scene\n```')).toEqual([
      { title: 'A', body: '```\n## not a scene\n```' },
    ]);
    expect(splitScenes('# Only a title\ntext')).toEqual([]);
  });
});
