import { useState } from 'react';
import type { PhoneHandout } from '@innboard/contracts';

/** What the banner says: the newest of the handouts being announced, and how many they are. */
export interface HandoutAnnouncement {
  handout: PhoneHandout;
  count: number;
}

/**
 * Decides, from the snapshots alone, which handouts are new, which of those are still unread, and which are
 * still to be announced. Immutable: `receive`, `markRead` and `putOff` return the next inbox, so they can run
 * while rendering and a replayed render gives the same answer.
 *
 * The first snapshot the phone gets is what it already holds, so none of it is new. After that, an id it has not
 * seen is new, and unread until it is read. An edit keeps the handout's id (only its `updatedAt` moves), so it
 * is never new: the phone shows the new content in place, silently. An id that is gone is forgotten, so a
 * handout granted again is new again. Taking or changing a character is a new start: what that character
 * already holds is not new, whatever the phone saw before.
 */
export class HandoutInbox {
  constructor(
    private readonly seen: ReadonlySet<string> = new Set(),
    private readonly started = false,
    private readonly character: string | null | undefined = undefined,
    /** The ids that arrived and have not been read, oldest first. */
    readonly unread: ReadonlySet<string> = new Set(),
    /** The unread ids the banner still speaks of, oldest first: it names the last. */
    readonly announced: ReadonlySet<string> = new Set(),
  ) {}

  /** The one the banner names. */
  get newestAnnounced(): string | undefined {
    return [...this.announced].at(-1);
  }

  /** The next inbox, and the ids that arrived since this one, oldest first. */
  receive(
    handouts: readonly PhoneHandout[],
    characterId: string | null = null,
  ): { inbox: HandoutInbox; arrived: string[] } {
    const restarted = this.character !== undefined && this.character !== characterId;
    const known = restarted || !this.started ? new Set<string>() : this.seen;
    const counts = !restarted && this.started;
    const arrived = counts
      ? handouts.filter((handout) => !known.has(handout.id)).map((handout) => handout.id)
      : [];
    const present = new Set(handouts.map((handout) => handout.id));
    // What was there before and still is, then what has just arrived.
    const carried = (ids: ReadonlySet<string>) =>
      new Set([...(restarted ? [] : [...ids].filter((id) => present.has(id))), ...arrived]);
    const next = new HandoutInbox(
      present,
      true,
      characterId,
      carried(this.unread),
      carried(this.announced),
    );
    return { inbox: next, arrived };
  }

  /** The inbox with that handout read. Reading the one the banner names ends the announcement. */
  markRead(id: string): HandoutInbox {
    if (!this.unread.has(id)) return this;
    const unread = new Set(this.unread);
    unread.delete(id);
    const announced = new Set(this.announced);
    if (id === this.newestAnnounced) announced.clear();
    else announced.delete(id);
    return new HandoutInbox(this.seen, this.started, this.character, unread, announced);
  }

  /** The inbox with nothing left to announce. What was announced is still unread. */
  putOff(): HandoutInbox {
    return new HandoutInbox(this.seen, this.started, this.character, this.unread);
  }
}

/**
 * The phone's handouts: the ones still unread, the ones to announce, and the one being read full screen.
 * `handouts` is `null` while the snapshot has no valid handouts slice. A new handout never opens by itself: it
 * is announced until it is read or put off (DESIGN_SYSTEM §9.6.1). A handout that disappears (revoked,
 * archived, deleted) closes if it was being read. The inbox moves forward while rendering, once per new
 * snapshot (React's "adjust state on a change" pattern).
 */
export function useHandoutInbox(
  handouts: readonly PhoneHandout[] | null,
  /** Whoever the phone plays. */
  characterId: string | null,
) {
  const [inbox, setInbox] = useState(() => new HandoutInbox());
  const [lastSeen, setLastSeen] = useState<{
    handouts: readonly PhoneHandout[] | null;
    characterId: string | null;
  }>({ handouts: null, characterId });
  // What is open belongs to the character that opened it: another character starts with nothing open.
  const [open, setOpen] = useState<{ id: string | null; owner: string | null }>({
    id: null,
    owner: characterId,
  });

  if (
    handouts !== null &&
    (handouts !== lastSeen.handouts || characterId !== lastSeen.characterId)
  ) {
    setLastSeen({ handouts, characterId });
    setInbox(inbox.receive(handouts, characterId).inbox);
  }

  const openId = open.owner === characterId ? open.id : null;
  const reading = handouts?.find((item) => item.id === openId) ?? null;

  const newest = handouts?.find((item) => item.id === inbox.newestAnnounced);
  const announcement: HandoutAnnouncement | null = newest
    ? { handout: newest, count: inbox.announced.size }
    : null;

  return {
    unread: inbox.unread,
    announcement,
    putOff: () => setInbox((current) => current.putOff()),
    reading,
    read: (id: string) => {
      setInbox((current) => current.markRead(id));
      setOpen({ id, owner: characterId });
    },
    close: () => setOpen({ id: null, owner: characterId }),
  };
}
