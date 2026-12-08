import { describe, expect, it } from 'vitest';
import { createCharacter } from '../src/character.js';
import { DomainError } from '../src/errors.js';
import {
  authorizeMove,
  clampInstances,
  createDefinition,
  createPcDefinition,
  defaultGlyph,
  instanceLabel,
  moveInstance,
  nextPcColorIndex,
  PC_COLORS,
  placeInstances,
  updateDefinition,
  type TokenActor,
  type TokenDefinition,
  type TokenInstance,
} from '../src/token.js';

const now = new Date('2026-11-24T10:00:00.000Z');
const later = new Date('2026-11-24T11:00:00.000Z');

function failure(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

const sequence = () => {
  let n = 0;
  return () => `id-${++n}`;
};

const goblin = createDefinition({ id: 'def-goblin', name: 'Goblin' }, now);
const pcDefinition = (characterId = 'char-1'): TokenDefinition => ({
  ...createDefinition({ id: 'def-pc', name: 'Arannis' }, now),
  characterId,
});
const instance = (patch: Partial<TokenInstance> = {}): TokenInstance => ({
  id: 'inst-1',
  definitionId: 'def-goblin',
  mapId: 'map-1',
  number: 1,
  column: 2,
  row: 3,
  hidden: false,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  ...patch,
});

describe('createDefinition', () => {
  it('starts with a glyph from the name, the default colour and counter 1', () => {
    expect(goblin).toMatchObject({
      name: 'Goblin',
      glyph: 'G',
      color: '#b23a3a',
      characterId: null,
      nextNumber: 1,
    });
  });

  it('refuses an empty name, a long glyph and a colour that is not #rrggbb', () => {
    expect(failure(() => createDefinition({ id: 'x', name: '  ' }, now)).details[0]?.field).toBe(
      'name',
    );
    expect(
      failure(() => createDefinition({ id: 'x', name: 'A', glyph: 'ABCD' }, now)).details[0]?.code,
    ).toBe('TOO_LONG');
    expect(
      failure(() => createDefinition({ id: 'x', name: 'A', color: 'red' }, now)).details[0]?.field,
    ).toBe('color');
  });

  it('takes the first letter of a name that starts with an accent or an emoji', () => {
    expect(defaultGlyph('élan')).toBe('É');
    expect(defaultGlyph('🐉 Dragon')).toBe('🐉');
  });
});

describe('a player character token', () => {
  it('is named after the character and coloured by its order, wrapping around the palette', () => {
    const character = createCharacter({ id: 'char-9', name: 'Mira' }, now);
    const first = createPcDefinition({ id: 'd', character, colorIndex: 0 }, now);
    const wrapped = createPcDefinition({ id: 'd', character, colorIndex: PC_COLORS.length }, now);
    expect(first).toMatchObject({ name: 'Mira', characterId: 'char-9', color: PC_COLORS[0] });
    expect(wrapped.color).toBe(PC_COLORS[0]);
  });

  it('takes the first palette colour nobody uses, and wraps only when the palette is full', () => {
    expect(nextPcColorIndex([])).toBe(0);
    expect(nextPcColorIndex([PC_COLORS[0], PC_COLORS[2]])).toBe(1);
    expect(nextPcColorIndex([PC_COLORS[0].toUpperCase(), '#112233'])).toBe(1);
    expect(nextPcColorIndex([...PC_COLORS])).toBe(PC_COLORS.length);
  });

  it('cannot be renamed on its own, but its glyph and colour can change', () => {
    const pc = pcDefinition();
    expect(failure(() => updateDefinition(pc, { name: 'Other' }, later)).details[0]?.code).toBe(
      'NAMED_BY_CHARACTER',
    );
    // A form that sends the whole definition back, name unchanged, is not a rename.
    expect(
      updateDefinition(pc, { name: pc.name, glyph: 'A', color: '#112233' }, later),
    ).toMatchObject({ name: pc.name, glyph: 'A', color: '#112233' });
    expect(updateDefinition(pc, { glyph: 'A', color: '#112233' }, later)).toMatchObject({
      glyph: 'A',
      color: '#112233',
    });
  });
});

describe('labels', () => {
  it('numbers an ordinary token and leaves a PC with its name', () => {
    expect(instanceLabel(goblin, instance({ number: 3 }))).toBe('Goblin 3');
    expect(instanceLabel(pcDefinition(), instance({ number: 1 }))).toBe('Arannis');
  });
});

describe('placeInstances', () => {
  const context = (patch = {}) => ({
    mapId: 'map-1',
    columns: 5,
    rows: 4,
    alreadyOnMap: 0,
    nextId: sequence(),
    ...patch,
  });

  it('makes N numbered instances from ONE definition, on consecutive squares in reading order', () => {
    const { definition, instances } = placeInstances(
      goblin,
      { column: 3, row: 0, count: 4 },
      context(),
      later,
    );
    expect(instances.map((i) => [i.number, i.column, i.row])).toEqual([
      [1, 3, 0],
      [2, 4, 0],
      [3, 0, 1],
      [4, 1, 1],
    ]);
    expect(new Set(instances.map((i) => i.definitionId))).toEqual(new Set(['def-goblin']));
    expect(definition.nextNumber).toBe(5);
  });

  it('never reuses a number: the counter continues after earlier instances were deleted', () => {
    const afterFour = { ...goblin, nextNumber: 5 };
    const { instances } = placeInstances(afterFour, { column: 0, row: 0 }, context(), later);
    expect(instances[0]?.number).toBe(5);
  });

  it('places nothing at all when the last one would leave the grid', () => {
    const error = failure(() =>
      placeInstances(goblin, { column: 3, row: 3, count: 4 }, context(), later),
    );
    expect(error.code).toBe('BUSINESS_RULE_VIOLATION');
    expect(error.details[0]?.code).toBe('OUTSIDE_GRID');
  });

  it('refuses a count that is zero, fractional or above the limit', () => {
    for (const count of [0, 1.5, 21, '3']) {
      expect(
        failure(() => placeInstances(goblin, { column: 0, row: 0, count }, context(), later)).code,
      ).toBe('VALIDATION_ERROR');
    }
  });

  it('allows a player character once per map, and only one at a time', () => {
    const pc = pcDefinition();
    expect(placeInstances(pc, { column: 0, row: 0 }, context(), later).instances).toHaveLength(1);
    expect(
      failure(() => placeInstances(pc, { column: 0, row: 0 }, context({ alreadyOnMap: 1 }), later))
        .details[0]?.code,
    ).toBe('PC_ALREADY_PLACED');
    expect(
      failure(() => placeInstances(pc, { column: 0, row: 0, count: 2 }, context(), later)).code,
    ).toBe('VALIDATION_ERROR');
  });

  it('can place hidden instances, and visible is the default', () => {
    expect(
      placeInstances(goblin, { column: 0, row: 0, hidden: true }, context(), later).instances[0]
        ?.hidden,
    ).toBe(true);
    expect(
      placeInstances(goblin, { column: 0, row: 0 }, context(), later).instances[0]?.hidden,
    ).toBe(false);
  });
});

describe('moveInstance', () => {
  const grid = { columns: 5, rows: 4 };

  it('moves to a square inside the grid', () => {
    expect(moveInstance(instance(), { column: 4, row: 3 }, grid, later)).toMatchObject({
      column: 4,
      row: 3,
    });
  });

  it.each([[{ column: 5, row: 0 }], [{ column: 0, row: 4 }], [{ column: -1, row: 0 }]])(
    'refuses a square outside the grid: %j',
    (to) => {
      expect(failure(() => moveInstance(instance(), to, grid, later)).details[0]?.code).toBe(
        'OUTSIDE_GRID',
      );
    },
  );

  it.each([[{ column: 1.5, row: 0 }], [{ column: '1', row: 0 }], [{ column: NaN, row: 0 }]])(
    'refuses a position that is not whole numbers: %j',
    (to) => {
      expect(failure(() => moveInstance(instance(), to, grid, later)).code).toBe(
        'VALIDATION_ERROR',
      );
    },
  );
});

describe('clampInstances', () => {
  it('pulls tokens outside a smaller grid to the nearest square and reports only those that moved', () => {
    const inside = instance({ id: 'in', column: 1, row: 1 });
    const outside = instance({ id: 'out', column: 9, row: 7 });
    const changed = clampInstances([inside, outside], { columns: 4, rows: 3 }, later);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ id: 'out', column: 3, row: 2 });
  });
});

describe('authorizeMove: who may move what', () => {
  const gm: TokenActor = { kind: 'GM' };
  const tablet: TokenActor = { kind: 'DEVICE', deviceClass: 'INTERACTIVE', characterId: null };
  const tv: TokenActor = { kind: 'DEVICE', deviceClass: 'DISPLAY', characterId: null };
  const phone = (characterId: string | null): TokenActor => ({
    kind: 'DEVICE',
    deviceClass: 'PLAYER',
    characterId,
  });
  const visibleGoblin = { definition: goblin, instance: instance() };
  const visiblePc = { definition: pcDefinition('char-1'), instance: instance({ id: 'pc-inst' }) };
  const hiddenGoblin = { definition: goblin, instance: instance({ hidden: true }) };
  const otherMap = { definition: goblin, instance: instance({ mapId: 'map-2' }) };

  it('lets the GM move anything, hidden or on another map', () => {
    for (const target of [visibleGoblin, hiddenGoblin, otherMap]) {
      expect(authorizeMove(gm, target, 'map-1')).toBe(target);
    }
  });

  it("lets the tablet move any character's visible token on the active map", () => {
    expect(authorizeMove(tablet, visiblePc, 'map-1')).toBe(visiblePc);
    const other = { definition: pcDefinition('char-2'), instance: instance({ id: 'pc-2' }) };
    expect(authorizeMove(tablet, other, 'map-1')).toBe(other);
  });

  it('forbids the tablet a visible token that is not a PC', () => {
    expect(failure(() => authorizeMove(tablet, visibleGoblin, 'map-1')).code).toBe('FORBIDDEN');
  });

  it('answers the tablet NOT_FOUND for a hidden PC or a PC on another map', () => {
    const definition = pcDefinition('char-1');
    for (const unseen of [instance({ hidden: true }), instance({ mapId: 'map-2' })]) {
      const target = { definition, instance: unseen };
      expect(failure(() => authorizeMove(tablet, target, 'map-1')).code).toBe('NOT_FOUND');
    }
  });

  it('lets a phone move only the token of the character it holds', () => {
    expect(authorizeMove(phone('char-1'), visiblePc, 'map-1')).toBe(visiblePc);
    expect(failure(() => authorizeMove(phone('char-2'), visiblePc, 'map-1')).code).toBe(
      'FORBIDDEN',
    );
    expect(failure(() => authorizeMove(phone(null), visiblePc, 'map-1')).code).toBe('FORBIDDEN');
    expect(failure(() => authorizeMove(phone('char-1'), visibleGoblin, 'map-1')).code).toBe(
      'FORBIDDEN',
    );
  });

  it('refuses a TV everything, and the same way whatever it asks about', () => {
    for (const target of [visibleGoblin, hiddenGoblin, null]) {
      expect(failure(() => authorizeMove(tv, target, 'map-1')).code).toBe('FORBIDDEN');
    }
  });

  it('answers a hidden token, a token on another map and one that does not exist identically for a tablet and a phone', () => {
    for (const actor of [tablet, phone('char-1')]) {
      const answers = [hiddenGoblin, otherMap, null].map((target) => {
        const error = failure(() => authorizeMove(actor, target, 'map-1'));
        return [error.code, error.message, JSON.stringify(error.details)];
      });
      expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
      expect(answers[0]?.[0]).toBe('NOT_FOUND');
    }
  });

  it('does not let a phone move its OWN token when the GM hid it: hidden wins over ownership', () => {
    const hiddenPc = { definition: pcDefinition('char-1'), instance: instance({ hidden: true }) };
    expect(failure(() => authorizeMove(phone('char-1'), hiddenPc, 'map-1')).code).toBe('NOT_FOUND');
  });

  it('refuses a non-GM when no map is shown', () => {
    expect(failure(() => authorizeMove(tablet, visiblePc, null)).code).toBe('NOT_FOUND');
  });
});
