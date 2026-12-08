import type { BaseEntity } from './entities.js';
import { DomainError } from './errors.js';
import type { CharacterId } from './ids.js';

export const CHARACTER_NAME_MAX = 60;
/** The side, in pixels, of a stored portrait: the server crops square and scales down to it. */
export const PORTRAIT_SIDE = 256;

/**
 * A player character (DOMAIN_MODEL §10): a name and, from release 0.8, a portrait. The player link and
 * ruleset data come with the studio. It belongs to the installation until campaigns exist (ADR-026).
 */
export interface Character extends BaseEntity {
  id: CharacterId;

  name: string;
  /** The portrait's picture (DOMAIN_MODEL §10), or `null` for none: the views then show the initial. */
  avatarAssetId: string | null;
}

export function cleanCharacterName(value: unknown): string {
  if (typeof value !== 'string')
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'name', code: 'REQUIRED' }] });
  const name = value.replace(/\s+/g, ' ').trim();
  if (name.length === 0)
    throw new DomainError('VALIDATION_ERROR', { details: [{ field: 'name', code: 'REQUIRED' }] });
  if ([...name].length > CHARACTER_NAME_MAX) {
    throw new DomainError('VALIDATION_ERROR', {
      details: [{ field: 'name', code: 'TOO_LONG', params: { max: CHARACTER_NAME_MAX } }],
    });
  }
  return name;
}

export function createCharacter(input: { id: string; name: unknown }, now: Date): Character {
  const timestamp = now.toISOString();
  return {
    id: input.id,
    name: cleanCharacterName(input.name),
    avatarAssetId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function setCharacterPortrait(
  character: Character,
  avatarAssetId: string | null,
  now: Date,
): Character {
  return { ...character, avatarAssetId, updatedAt: now.toISOString() };
}

export function renameCharacter(character: Character, name: unknown, now: Date): Character {
  return { ...character, name: cleanCharacterName(name), updatedAt: now.toISOString() };
}
