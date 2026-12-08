import { describe, expect, it } from 'vitest';
import type { PhoneHandout } from '@innboard/contracts';
import { HandoutInbox } from '../src/handout-inbox.js';

const handout = (id: string, updatedAt = 't1'): PhoneHandout => ({
  id,
  title: id,
  description: '',
  contentType: 'DOCUMENT',
  document: { heading: id, subtitle: '', sections: [], quote: '' },
  updatedAt,
});

/** A phone receiving snapshots one after the other: each call returns the ids that arrived. */
function phone() {
  let inbox = new HandoutInbox();
  return (handouts: PhoneHandout[], character: string | null = null) => {
    const received = inbox.receive(handouts, character);
    inbox = received.inbox;
    return received.arrived;
  };
}

describe('HandoutInbox', () => {
  it('treats what the phone already holds at the first snapshot as not new', () => {
    const receive = phone();
    expect(receive([handout('a'), handout('b')])).toEqual([]);
    expect(receive([handout('a'), handout('b')])).toEqual([]);
  });

  it('reports a handout that appears later as new, once', () => {
    const receive = phone();
    receive([handout('a')]);
    expect(receive([handout('a'), handout('b')])).toEqual(['b']);
    expect(receive([handout('a'), handout('b')])).toEqual([]);
  });

  it('does not report an edit: the same id with another updatedAt', () => {
    const receive = phone();
    receive([handout('a', 't1')]);
    expect(receive([handout('a', 't2')])).toEqual([]);
  });

  it('reports a handout again when it left and came back (revoked, then granted again)', () => {
    const receive = phone();
    receive([handout('a')]);
    expect(receive([])).toEqual([]);
    expect(receive([handout('a')])).toEqual(['a']);
  });

  it('starts again when the phone takes or changes its character: what that character holds is not new', () => {
    const receive = phone();
    receive([], null);
    expect(receive([handout('a')], 'mira')).toEqual([]);
    expect(receive([handout('a'), handout('b')], 'mira')).toEqual(['b']);
    expect(receive([handout('c')], 'bran')).toEqual([]);
  });

  it('keeps an empty first snapshot as the start: a later handout is new', () => {
    const receive = phone();
    receive([]);
    expect(receive([handout('a')])).toEqual(['a']);
  });

  it('holds what arrived as unread until it is read, and forgets what leaves', () => {
    let inbox = new HandoutInbox().receive([handout('a')]).inbox;
    expect([...inbox.unread]).toEqual([]);

    inbox = inbox.receive([handout('a'), handout('b'), handout('c')]).inbox;
    expect([...inbox.unread]).toEqual(['b', 'c']);
    inbox = inbox.markRead('c');
    expect([...inbox.unread]).toEqual(['b']);
    // Still unread after another snapshot, and an edit of a read one does not make it new again.
    inbox = inbox.receive([handout('a'), handout('b'), handout('c', 't2')]).inbox;
    expect([...inbox.unread]).toEqual(['b']);

    inbox = inbox.receive([handout('a'), handout('c')]).inbox;
    expect([...inbox.unread]).toEqual([]);
  });

  it('drops what was unread when the phone changes its character', () => {
    let inbox = new HandoutInbox().receive([], 'mira').inbox;
    inbox = inbox.receive([handout('a')], 'mira').inbox;
    expect([...inbox.unread]).toEqual(['a']);
    expect([...inbox.receive([handout('a')], 'bran').inbox.unread]).toEqual([]);
  });

  it('announces what arrived, oldest first, until it is put off: the handouts stay unread', () => {
    let inbox = new HandoutInbox().receive([handout('a')]).inbox;
    expect([...inbox.announced]).toEqual([]);
    inbox = inbox.receive([handout('a'), handout('b'), handout('c')]).inbox;
    expect([...inbox.announced]).toEqual(['b', 'c']);

    inbox = inbox.putOff();
    expect([...inbox.announced]).toEqual([]);
    expect([...inbox.unread]).toEqual(['b', 'c']);

    // A later one is announced alone: what was put off stays quiet.
    inbox = inbox.receive([handout('a'), handout('b'), handout('c'), handout('d')]).inbox;
    expect([...inbox.announced]).toEqual(['d']);
  });

  it('ends the announcement when the newest, the one it names, is read', () => {
    const arrived = new HandoutInbox()
      .receive([])
      .inbox.receive([handout('a'), handout('b')]).inbox;
    const read = arrived.markRead('b');
    expect([...read.announced]).toEqual([]);
    expect([...read.unread]).toEqual(['a']);
  });

  it('keeps announcing the newest when an older one is read, or is taken away', () => {
    const arrived = new HandoutInbox()
      .receive([])
      .inbox.receive([handout('a'), handout('b'), handout('c')]).inbox;
    expect([...arrived.markRead('a').announced]).toEqual(['b', 'c']);
    expect([...arrived.receive([handout('a'), handout('b')]).inbox.announced]).toEqual(['a', 'b']);
  });

  it('announces nothing of another character', () => {
    let inbox = new HandoutInbox().receive([], 'mira').inbox;
    inbox = inbox.receive([handout('a')], 'mira').inbox;
    expect([...inbox.receive([handout('a')], 'bran').inbox.announced]).toEqual([]);
  });

  it('gives the same answer when the same snapshot is received twice from the same inbox', () => {
    const inbox = new HandoutInbox().receive([handout('a')]).inbox;
    expect(inbox.receive([handout('a'), handout('b')]).arrived).toEqual(['b']);
    expect(inbox.receive([handout('a'), handout('b')]).arrived).toEqual(['b']);
  });
});
