import { describe, expect, it } from 'vitest';
import {
  campaignFolderName,
  cleanCampaignDescription,
  createCampaign,
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_NAME_MAX,
} from '../src/campaign.js';
import { DomainError } from '../src/errors.js';
import { DEVICE_CLASSES, isSupportedLocale } from '../src/enums.js';

const context = {
  id: 'a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23',
  now: new Date('2026-11-23T15:30:00.000Z'),
};

function failure(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

describe('createCampaign', () => {
  it('creates an ACTIVE campaign with default settings and ISO timestamps', () => {
    const campaign = createCampaign({ name: 'The Forgotten Keep' }, context);
    expect(campaign).toMatchObject({
      id: context.id,
      name: 'The Forgotten Keep',
      description: null,
      status: 'ACTIVE',
      rulesetId: null,
      createdAt: '2026-11-23T15:30:00.000Z',
      updatedAt: '2026-11-23T15:30:00.000Z',
      deletedAt: null,
      settings: {
        defaultVisibility: 'PRIVATE',
        allowPlayerCharacterEditing: false,
        defaultLocale: 'en',
      },
    });
  });

  it('trims the name and merges partial settings', () => {
    const campaign = createCampaign(
      { name: '  Keep  ', settings: { defaultLocale: 'it' } },
      context,
    );
    expect(campaign.name).toBe('Keep');
    expect(campaign.settings.defaultLocale).toBe('it');
    expect(campaign.settings.defaultVisibility).toBe('PRIVATE');
  });

  it('rejects an empty or blank name with a stable detail code', () => {
    for (const name of ['', '   ']) {
      const error = failure(() => createCampaign({ name }, context));
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.details).toEqual([{ field: 'name', code: 'REQUIRED' }]);
    }
  });

  it('enforces the maximum lengths', () => {
    const longName = failure(() =>
      createCampaign({ name: 'x'.repeat(CAMPAIGN_NAME_MAX + 1) }, context),
    );
    expect(longName.details).toEqual([
      { field: 'name', code: 'TOO_LONG', params: { max: CAMPAIGN_NAME_MAX } },
    ]);

    expect(createCampaign({ name: 'x'.repeat(CAMPAIGN_NAME_MAX) }, context).name).toHaveLength(
      CAMPAIGN_NAME_MAX,
    );

    const longDescription = failure(() =>
      createCampaign(
        { name: 'Keep', description: 'x'.repeat(CAMPAIGN_DESCRIPTION_MAX + 1) },
        context,
      ),
    );
    expect(longDescription.details[0]).toMatchObject({ field: 'description', code: 'TOO_LONG' });
  });

  it('reports every problem at once', () => {
    const error = failure(() =>
      createCampaign({ name: '', description: 'x'.repeat(CAMPAIGN_DESCRIPTION_MAX + 1) }, context),
    );
    expect(error.details.map((d) => d.field)).toEqual(['name', 'description']);
  });
});

describe('campaignFolderName (a new campaign folder under <data>/campaigns/, ADR-030)', () => {
  it('keeps an ordinary name as it is, accents and spaces included', () => {
    expect(campaignFolderName('The Forgotten Keep')).toBe('The Forgotten Keep');
    expect(campaignFolderName('Le rovine: città')).toBe('Le rovine- città');
  });

  it('never lets a name leave the campaigns folder or name a hidden one', () => {
    expect(campaignFolderName('../../etc')).toBe('etc');
    expect(campaignFolderName('a/b\\c')).toBe('a-b-c');
    expect(campaignFolderName('.hidden')).toBe('hidden');
    expect(campaignFolderName('..')).toBe('campaign');
  });

  it('replaces what macOS, Windows and Linux refuse, and control characters', () => {
    expect(campaignFolderName('Who? <me> * "you" | tab\there')).toBe(
      'Who- -me- - -you- - tab-here',
    );
  });

  it('falls back to a plain word when nothing usable is left', () => {
    expect(campaignFolderName('///')).toBe('campaign');
    expect(campaignFolderName('   ')).toBe('campaign');
  });

  it('keeps the folder name short enough for every file system', () => {
    expect([...campaignFolderName('é'.repeat(120))].length).toBeLessThanOrEqual(80);
  });
});

describe('enumerations', () => {
  it('never lets a browser device be assigned the GM role', () => {
    expect(DEVICE_CLASSES).not.toContain('GM');
  });

  it('recognises supported locales only', () => {
    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale('it')).toBe(true);
    expect(isSupportedLocale('fr')).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
  });
});

describe('cleanCampaignDescription', () => {
  it('trims, and takes none or blank as no description', () => {
    expect(cleanCampaignDescription('  A siege  ')).toBe('A siege');
    expect(cleanCampaignDescription(null)).toBeNull();
    expect(cleanCampaignDescription('  \n ')).toBeNull();
  });

  it('refuses a non-text value and a text over the cap, and allows the cap itself', () => {
    const code = (value: unknown) => {
      try {
        cleanCampaignDescription(value);
      } catch (error) {
        return (error as DomainError).details?.[0]?.code;
      }
      return 'ALLOWED';
    };
    expect(code(42)).toBe('REQUIRED');
    expect(code(undefined)).toBe('REQUIRED');
    expect(code('x'.repeat(CAMPAIGN_DESCRIPTION_MAX + 1))).toBe('TOO_LONG');
    expect(code('x'.repeat(CAMPAIGN_DESCRIPTION_MAX))).toBe('ALLOWED');
  });
});
