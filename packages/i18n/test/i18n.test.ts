import { describe, expect, it } from 'vitest';
import { ERROR_CODES, SUPPORTED_LOCALES } from '@innboard/domain';
import {
  createI18n,
  formatDate,
  formatDateTime,
  formatNumber,
  normalizeLocale,
  resolveLocale,
  translateError,
} from '../src/i18n.js';
import { NAMESPACES, resources } from '../src/resources.js';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value as object)) {
    Object.assign(out, flatten(child, prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

const params = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe('catalog parity', () => {
  for (const namespace of NAMESPACES) {
    it(`${namespace}: every locale has exactly the keys and parameters of English`, () => {
      const source = flatten(resources.en[namespace]);
      for (const locale of SUPPORTED_LOCALES) {
        const other = flatten(resources[locale][namespace]);
        expect(Object.keys(other).sort(), `${locale}/${namespace} keys`).toEqual(
          Object.keys(source).sort(),
        );
        for (const [key, text] of Object.entries(source)) {
          expect(params(other[key]!), `${locale}/${namespace}/${key} parameters`).toEqual(
            params(text),
          );
        }
      }
    });

    it(`${namespace}: no catalog entry is empty`, () => {
      for (const locale of SUPPORTED_LOCALES) {
        for (const [key, text] of Object.entries(flatten(resources[locale][namespace]))) {
          expect(text.trim(), `${locale}/${namespace}/${key}`).not.toBe('');
        }
      }
    });
  }

  it('every stable error code has a message in every language', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const messages = flatten(resources[locale].errors);
      for (const code of ERROR_CODES)
        expect(messages[`code.${code}`], `${locale}/${code}`).toBeTruthy();
    }
  });
});

describe('resolveLocale (LOCALIZATION §5.2)', () => {
  it('prefers the stored choice, then the system, then the campaign, then English', () => {
    expect(resolveLocale({ stored: 'it', system: 'en-US', campaign: 'en' })).toBe('it');
    expect(resolveLocale({ system: 'it-IT', campaign: 'en' })).toBe('it');
    expect(resolveLocale({ system: 'fr-FR', campaign: 'it' })).toBe('it');
    expect(resolveLocale({ system: 'fr-FR', campaign: 'de' })).toBe('en');
    expect(resolveLocale({})).toBe('en');
  });

  it('ignores an unsupported stored value instead of failing', () => {
    expect(resolveLocale({ stored: 'klingon', system: 'it' })).toBe('it');
  });

  it('normalizes region tags', () => {
    expect(normalizeLocale('IT_it')).toBe('it');
    expect(normalizeLocale('')).toBeUndefined();
  });
});

describe('translation', () => {
  it('translates in the chosen language and keeps instances independent', () => {
    const en = createI18n('en');
    const it = createI18n('it');
    expect(en.t('join.title')).toBe('Waiting for the GM');
    expect(it.t('join.title')).toBe('In attesa del GM');
    expect(en.language).toBe('en');
  });

  it('translates an error code with field details', () => {
    const t = createI18n('it').t;
    const result = translateError(t, 'VALIDATION_ERROR', [
      { field: 'name', code: 'TOO_LONG', params: { max: 120 } },
    ]);
    expect(result.message).toBe('Alcuni campi vanno corretti.');
    expect(result.fields.name).toBe('Usa al massimo 120 caratteri.');
  });

  it('names the culprit of a refused name, on its field', () => {
    for (const locale of ['en', 'it'] as const) {
      for (const code of ['BAD_NAME', 'BAD_EDGE', 'RESERVED', 'NAME_TAKEN', 'COLLIDES']) {
        const params = { character: '?', word: '?' };
        const { fields } = translateError(createI18n(locale).t, 'VALIDATION_ERROR', [
          { field: 'name', code, params },
        ]);
        expect(fields.name, code).not.toContain('validation.');
        expect(fields.name, code).not.toContain('{{');
      }
    }
  });

  // Every detail the map and handout rules can return (domain `map.ts` / `image.ts` / `handout.ts`,
  // application `map-service.ts`).
  // A detail without a catalog entry would reach the GM as a vague generic message.
  const FIELD_DETAILS = [
    'NOT_WHOLE',
    'CELL_SIZE_RANGE',
    'ORIGIN_OUTSIDE',
    'GRID_RANGE',
    'OUTSIDE_GRID',
    'UNKNOWN',
    'INVALID',
    'REQUIRED',
    'TOO_LONG',
    'TOO_MANY',
  ];
  const PLAIN_DETAILS = [
    'NOT_AN_IMAGE',
    'IMAGE_TOO_SMALL',
    'IMAGE_TOO_LARGE',
    'TOO_LARGE',
    'PLAYER_SIZE_MISMATCH',
    'REMOVE_PLAYER_VERSION_FIRST',
    'TOO_MANY_AREAS',
    'IS_ACTIVE',
    'DRAWING_IN_USE',
    'NOT_EMPTY',
    'NO_PLAYER_VERSION',
    'CANNOT_PUBLISH',
    'CANNOT_ARCHIVE',
    'CANNOT_UNARCHIVE',
    'NOT_A_PICTURE',
    // The campaign library (API §8).
    'FOLDER_EXISTS',
    'MISSING',
  ];

  it('has a message, in every language, for every detail the map and handout rules can return', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const errors = flatten(resources[locale].errors);
      for (const code of FIELD_DETAILS)
        expect(errors[`validation.${code}`], `${locale} ${code}`).toBeTruthy();
      for (const code of PLAIN_DETAILS)
        expect(errors[`detail.${code}`], `${locale} ${code}`).toBeTruthy();
    }
  });

  it('answers with the specific reason when there is one, and with the generic message when there is not', () => {
    const t = createI18n('en').t;
    expect(translateError(t, 'CONFLICT', [{ code: 'IS_ACTIVE' }]).message).toBe(
      'This map is on the table. Show another map (or none) first.',
    );
    expect(translateError(t, 'CONFLICT', [{ code: 'NOT_EMPTY' }]).message).toBe(
      'Delete or move its maps first.',
    );
    expect(translateError(t, 'CONFLICT').message).toBe('That conflicts with the current state.');
    // a routing hint the server adds (`join`, `gm-key`) is not a reason to show the person
    expect(translateError(t, 'FORBIDDEN', [{ code: 'join' }]).message).toBe(
      'You are not allowed to do that.',
    );
  });

  it('puts the numbers of a refusal into the sentence, in either language', () => {
    const detail = [
      {
        code: 'PLAYER_SIZE_MISMATCH',
        params: { width: 1400, height: 1050, playerWidth: 1400, playerHeight: 1000 },
      },
    ];
    expect(translateError(createI18n('en').t, 'BUSINESS_RULE_VIOLATION', detail).message).toContain(
      '1400 × 1050',
    );
    expect(translateError(createI18n('it').t, 'BUSINESS_RULE_VIOLATION', detail).message).toContain(
      '1400 × 1000',
    );
  });

  it('says the size limit in megabytes, whatever the server counts in', () => {
    const detail = [{ code: 'TOO_LARGE', params: { maxBytes: 30 * 1024 * 1024 } }];
    expect(translateError(createI18n('en').t, 'PAYLOAD_TOO_LARGE', detail).message).toContain(
      '30 MB',
    );
  });

  it('translates a calibration refusal on its field', () => {
    const t = createI18n('en').t;
    const result = translateError(t, 'BUSINESS_RULE_VIOLATION', [
      { field: 'grid', code: 'GRID_RANGE', params: { columns: 250, rows: 37, max: 200 } },
    ]);
    expect(result.fields.grid).toBe(
      'That would make 250 × 37 squares. A map can have at most 200 in each direction.',
    );
  });

  it('falls back to a generic message for a code this version does not know', () => {
    const t = createI18n('en').t;
    expect(translateError(t, 'FROM_THE_FUTURE').message).toBe('Something went wrong on our side.');
  });
});

describe('formatting', () => {
  it('formats numbers and dates for the locale', () => {
    expect(formatNumber('en', 12345.5)).toBe('12,345.5');
    expect(formatNumber('it', 12345.5)).toBe('12.345,5');
    expect(formatDateTime('it', '2026-11-23T15:30:00.000Z')).toMatch(/2026/);
    expect(formatDate('en', '2026-11-23T12:00:00.000Z')).toBe('Nov 23, 2026');
    expect(formatDate('it', '2026-11-23T12:00:00.000Z')).toBe('23 nov 2026');
  });
});
