import { describe, expect, it } from 'vitest';
import {
  claimCharacterRequestSchema,
  displayCharactersModuleSchema,
  moveTokenAckSchema,
  moveTokenMessageSchema,
  patchInstanceRequestSchema,
  pickerCharactersModuleSchema,
  placeTokensRequestSchema,
  tableTokensModuleSchema,
} from '../src/tokens.js';

const token = {
  id: 't-1',
  label: 'Goblin 2',
  glyph: 'G',
  color: '#b23a3a',
  column: 3,
  row: 4,
  own: false,
};

describe('what the table may receive of the tokens', () => {
  it('accepts anonymous tokens', () => {
    expect(tableTokensModuleSchema.safeParse({ tokens: [token] }).success).toBe(true);
    expect(tableTokensModuleSchema.safeParse({ tokens: [] }).success).toBe(true);
  });

  it('REFUSES any extra field: a definition, a number, a character, a hidden flag, a count', () => {
    for (const extra of [
      { definitionId: 'def-1' },
      { number: 2 },
      { characterId: 'char-1' },
      { hidden: false },
      { mapId: 'map-1' },
      { names: ['Goblin'] },
    ]) {
      expect(
        tableTokensModuleSchema.safeParse({ tokens: [{ ...token, ...extra }] }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
    expect(tableTokensModuleSchema.safeParse({ tokens: [token], hiddenCount: 2 }).success).toBe(
      false,
    );
    expect(tableTokensModuleSchema.safeParse({ tokens: [token], definitions: [] }).success).toBe(
      false,
    );
  });
});

describe('what a TV may receive of the characters', () => {
  const character = { name: 'Mira', held: true, portrait: null };

  it('accepts a token with the name written under it, and the names with whether each is held', () => {
    expect(
      tableTokensModuleSchema.safeParse({ tokens: [{ ...token, name: 'Mira' }] }).success,
    ).toBe(true);
    expect(displayCharactersModuleSchema.safeParse({ characters: [character] }).success).toBe(true);
  });

  it('REFUSES an id, who holds a character, a code, and anything else', () => {
    for (const module of [
      { characters: [{ ...character, id: 'c-1' }] },
      { characters: [{ ...character, heldBy: { deviceId: 'd', shortId: 'K7P2' } }] },
      { characters: [{ ...character, token: 'secret' }] },
      { characters: [character], ownCharacterId: 'c-1' },
    ]) {
      expect(displayCharactersModuleSchema.safeParse(module).success, JSON.stringify(module)).toBe(
        false,
      );
    }
  });
});

describe("what a phone's picker may receive", () => {
  it('accepts the characters with a taken flag and the phone’s own', () => {
    expect(
      pickerCharactersModuleSchema.safeParse({
        characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null }],
        ownCharacterId: null,
      }).success,
    ).toBe(true);
  });

  it('REFUSES to say who holds a character', () => {
    for (const extra of [{ heldBy: { deviceId: 'd', shortId: 'K7P2' } }, { deviceId: 'd' }]) {
      expect(
        pickerCharactersModuleSchema.safeParse({
          characters: [{ id: 'c-1', name: 'Mira', taken: true, portrait: null, ...extra }],
          ownCharacterId: null,
        }).success,
      ).toBe(false);
    }
  });
});

describe('map.token.move', () => {
  it('carries an instance and a square', () => {
    expect(moveTokenMessageSchema.safeParse({ instanceId: 't-1', column: 2, row: 3 }).success).toBe(
      true,
    );
  });

  it('REFUSES a forged character, class or device: the server knows who asks from the connection', () => {
    for (const forged of [
      { characterId: 'char-1' },
      { deviceClass: 'INTERACTIVE' },
      { deviceId: 'd-1' },
      { as: 'GM' },
    ]) {
      expect(
        moveTokenMessageSchema.safeParse({ instanceId: 't-1', column: 2, row: 3, ...forged })
          .success,
        JSON.stringify(forged),
      ).toBe(false);
    }
  });

  it('refuses squares that are not whole numbers and a missing instance', () => {
    expect(
      moveTokenMessageSchema.safeParse({ instanceId: 't-1', column: 1.5, row: 3 }).success,
    ).toBe(false);
    expect(moveTokenMessageSchema.safeParse({ column: 1, row: 3 }).success).toBe(false);
    expect(moveTokenMessageSchema.safeParse({ instanceId: '', column: 1, row: 3 }).success).toBe(
      false,
    );
  });

  it('is acknowledged with success or a stable error code, and nothing else', () => {
    expect(moveTokenAckSchema.safeParse({ ok: true }).success).toBe(true);
    expect(moveTokenAckSchema.safeParse({ ok: false, code: 'NOT_FOUND' }).success).toBe(true);
    expect(moveTokenAckSchema.safeParse({ ok: false, code: 'SOMETHING_NEW' }).success).toBe(false);
  });
});

describe('requests', () => {
  it('placing tokens takes a definition, a square and optionally hidden and a count', () => {
    expect(
      placeTokensRequestSchema.safeParse({
        definitionId: 'def-1',
        column: 2,
        row: 2,
        hidden: true,
        count: 4,
      }).success,
    ).toBe(true);
    expect(placeTokensRequestSchema.safeParse({ definitionId: 'def-1' }).success).toBe(true);
    expect(
      placeTokensRequestSchema.safeParse({ definitionId: 'def-1', column: 2, row: 2, extra: 1 })
        .success,
    ).toBe(false);
  });

  it('claiming a character takes only its id', () => {
    expect(claimCharacterRequestSchema.safeParse({ characterId: 'c-1' }).success).toBe(true);
    expect(
      claimCharacterRequestSchema.safeParse({ characterId: 'c-1', deviceId: 'other' }).success,
    ).toBe(false);
  });

  it('changing an instance takes a square and whether it is hidden', () => {
    expect(patchInstanceRequestSchema.safeParse({ hidden: true }).success).toBe(true);
    expect(patchInstanceRequestSchema.safeParse({ column: 1.5 }).success).toBe(false);
  });
});
