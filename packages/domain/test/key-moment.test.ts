import { describe, expect, it } from 'vitest';
import { keyMomentOf, orderBetween, setNoteField, sortKeyMoments } from '../src/key-moment.js';

const moment = (name: string, order: number) => ({ name, when: '', order, locked: true });

describe('keyMomentOf', () => {
  it('reads when, order and the lock; absent means locked, order 0', () => {
    expect(
      keyMomentOf(
        'A',
        '---\nkind: key-moment\nwhen: "Forty years ago"\norder: 1.5\nlocked: false\n---\n# A',
      ),
    ).toEqual({ name: 'A', when: 'Forty years ago', order: 1.5, locked: false });
    expect(keyMomentOf('B', '---\nkind: key-moment\nwhen:\n---\n')).toEqual({
      name: 'B',
      when: '',
      order: 0,
      locked: true,
    });
    expect(keyMomentOf('C', 'no frontmatter').locked).toBe(true);
    expect(keyMomentOf('D', '---\norder: soon\nlocked: maybe\n---\n')).toMatchObject({
      order: 0,
      locked: true,
    });
  });
});

describe('sortKeyMoments', () => {
  it('sorts by order, then by name', () => {
    const sorted = sortKeyMoments([moment('b', 2), moment('z', 1), moment('a', 2)]);
    expect(sorted.map((m) => m.name)).toEqual(['z', 'a', 'b']);
  });
});

describe('orderBetween', () => {
  it('is a fraction between the neighbours, and goes past the first and last place', () => {
    expect(orderBetween(1, 2)).toBe(1.5);
    expect(orderBetween(undefined, 1)).toBe(0);
    expect(orderBetween(3, undefined)).toBe(4);
    expect(orderBetween(undefined, undefined)).toBe(1);
  });
});

describe('setNoteField', () => {
  it('replaces one line and leaves the others as written', () => {
    const text = '---\nkind: key-moment\norder: 1\ntags: []\n---\n# A\n';
    expect(setNoteField(text, 'order', '2.5')).toBe(
      '---\nkind: key-moment\norder: 2.5\ntags: []\n---\n# A\n',
    );
  });
  it('adds a missing field, removes one with null, and makes a block when there is none', () => {
    expect(setNoteField('---\nkind: key-moment\n---\nx', 'locked', 'false')).toBe(
      '---\nkind: key-moment\nlocked: false\n---\nx',
    );
    expect(setNoteField('---\nkind: key-moment\nlocked: false\n---\nx', 'locked', null)).toBe(
      '---\nkind: key-moment\n---\nx',
    );
    expect(setNoteField('body', 'order', '1')).toBe('---\norder: 1\n---\nbody');
  });
  it('removing a field that is not there changes nothing', () => {
    const text = '---\nkind: key-moment\norder: 1\n---\nx';
    expect(setNoteField(text, 'locked', null)).toBe(text);
  });
  it('keeps CRLF files CRLF', () => {
    expect(setNoteField('---\r\norder: 1\r\n---\r\nx', 'order', '2')).toBe(
      '---\r\norder: 2\r\n---\r\nx',
    );
  });
});
