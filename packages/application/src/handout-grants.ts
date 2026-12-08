/**
 * A grant: the unique pair (handout, character) that lets the phone holding the character receive the handout
 * while it is published (ADR-028). No timestamps and no history: revoking deletes it.
 */
export interface HandoutGrant {
  handoutId: string;
  characterId: string;
}

export interface HandoutGrantRepository {
  /** Every grant, in the order they were made. */
  list(): Promise<HandoutGrant[]>;
  /** Idempotent: granting twice leaves one grant. */
  add(grant: HandoutGrant): Promise<void>;
  /** Idempotent: revoking what is not there changes nothing. */
  remove(grant: HandoutGrant): Promise<void>;
}
