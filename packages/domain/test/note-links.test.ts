import { describe, expect, it } from 'vitest';
import { frontmatterList, parseLinks, rewriteLinks } from '../src/note-links.js';

describe('note links', () => {
  it('parses both forms, trims the target, and ignores the frontmatter and broken brackets', () => {
    const text =
      '---\naliases: [[odd]]\n---\nA [[Mira]], [[ Torre |the tower]], [[a]b]], [[]] and [[x\ny]].';
    expect(parseLinks(text)).toEqual([{ target: 'Mira' }, { target: 'Torre', text: 'the tower' }]);
  });

  it('rewrites links to the old name, whatever its case, keeps the shown text, and leaves alias links and the frontmatter alone', () => {
    const text =
      '---\naliases: [Sage]\ntitle: [[Mira]]\n---\n[[Mira]] [[ mira |her]] [[Sage]] [[Miranda]]';
    expect(rewriteLinks(text, 'Mira', 'Mirelle')).toBe(
      '---\naliases: [Sage]\ntitle: [[Mira]]\n---\n[[Mirelle]] [[Mirelle|her]] [[Sage]] [[Miranda]]',
    );
    expect(rewriteLinks('no links', 'Mira', 'X')).toBe('no links');
  });

  it('reads a frontmatter list written inline, quoted, as one value or as lines; missing reads as empty', () => {
    const note = (block: string) => `---\n${block}\n---\nbody`;
    expect(frontmatterList(note('aliases: [a, "b c", \'d\']'), 'aliases')).toEqual([
      'a',
      'b c',
      'd',
    ]);
    expect(frontmatterList(note('aliases:\n  - a\n  - b\nkind: npc'), 'aliases')).toEqual([
      'a',
      'b',
    ]);
    expect(frontmatterList(note('aliases: solo'), 'aliases')).toEqual(['solo']);
    expect(frontmatterList(note('aliases: []\nkind: npc'), 'aliases')).toEqual([]);
    expect(frontmatterList('- not frontmatter', 'aliases')).toEqual([]);
  });
});
