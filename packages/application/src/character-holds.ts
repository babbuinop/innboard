/** A phone holding one of the open campaign's characters (DOMAIN_MODEL §21.2a, GLOSSARY "Hold and Free"). */
export interface CharacterHold {
  characterId: string;
  /** A device of the installation database: no foreign key across the two databases. */
  deviceId: string;
}

/**
 * The open campaign's holds. A campaign keeps its own, so a phone can hold a character in each of two campaigns and
 * switching campaign and back restores them. The character is the key and the device is unique: one phone, one
 * character, in a campaign.
 */
export interface CharacterHoldRepository {
  list(): Promise<CharacterHold[]>;
  findByDevice(deviceId: string): Promise<CharacterHold | null>;
  findByCharacter(characterId: string): Promise<CharacterHold | null>;
  /**
   * Pairs the phone with the character, in place of the phone's earlier hold here. `CHARACTER_TAKEN` if another
   * phone holds that character, and then nothing changes: run it in the campaign's unit of work.
   */
  set(hold: CharacterHold): Promise<void>;
  /** The phone lets go, in this campaign. Idempotent. */
  clearDevice(deviceId: string): Promise<void>;
}
