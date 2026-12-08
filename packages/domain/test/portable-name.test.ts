import { describe, expect, it } from 'vitest';
import { brokenNames, matchFolder, portableNameProblem } from '../src/index.js';

const bell = String.fromCharCode(7);
const accented = 'Caf' + String.fromCharCode(0xe9);
const decomposed = 'Cafe' + String.fromCharCode(0x301);

describe('the portable name rule (ADR-038)', () => {
  it.each<[string, string, Record<string, string | number>?]>([
    ...[...'<>:"/\\|?*'].map((c): [string, string, Record<string, string>] => [
      `a${c}b`,
      'BAD_NAME',
      { character: c },
    ]),
    [`a${bell}`, 'BAD_NAME', { character: 'U+0007' }],
    ['a' + String.fromCharCode(0), 'BAD_NAME', { character: 'U+0000' }],
    [' lead', 'BAD_EDGE'],
    ['trail ', 'BAD_EDGE'],
    ['end.', 'BAD_EDGE'],
    ['.', 'BAD_EDGE'],
    ['..', 'BAD_EDGE'],
    ...['CON', 'prn', 'Aux', 'NUL', 'COM1', 'com9', 'LPT1', 'lpt9'].map(
      (w): [string, string, Record<string, string>] => [w, 'RESERVED', { word: w }],
    ),
    ['nul.txt', 'RESERVED', { word: 'nul' }],
    ['', 'REQUIRED'],
    ['x'.repeat(81), 'TOO_LONG', { max: 80 }],
    [String.fromCharCode(0x20ac).repeat(80), 'TOO_LONG', { max: 80 }],
  ])('refuses %j with %s', (name, code, params) => {
    expect(portableNameProblem(name)).toEqual(params ? { code, params } : { code });
  });

  it.each(['x'.repeat(80), 'Console', 'COM10', '.hidden', 'a[b]', accented, 'Torre (piano 2)'])(
    'accepts %j',
    (name) => expect(portableNameProblem(name)).toBeNull(),
  );

  it('keeps one spelling of a folder, whatever the case or Unicode form', () => {
    const existing = [`NPCs/${accented}`];
    expect(matchFolder(`npcs/${decomposed.toUpperCase()}/New`, existing)).toBe(
      `NPCs/${accented}/New`,
    );
    expect(matchFolder('Places', existing)).toBe('Places');
    expect(matchFolder('', existing)).toBe('');
  });

  it('lists what is on disk and breaks the rule, collisions included', () => {
    const entries = [
      'notes',
      `notes/${'x'.repeat(80)}.md`,
      'notes/Why?.md',
      'notes/CON.md',
      'notes/Mira.md',
      'notes/mira.md',
      'pack',
      `pack/${accented}`,
      `pack/${decomposed}`,
    ];
    expect(brokenNames('Keep.', entries).map((b) => [b.path, b.code])).toEqual([
      ['.', 'BAD_EDGE'],
      ['notes/Why?.md', 'BAD_NAME'],
      ['notes/CON.md', 'RESERVED'],
      ['notes/Mira.md', 'COLLIDES'],
      ['notes/mira.md', 'COLLIDES'],
      [`pack/${accented}`, 'COLLIDES'],
      [`pack/${decomposed}`, 'COLLIDES'],
    ]);
  });
});
