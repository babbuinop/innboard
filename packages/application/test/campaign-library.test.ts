import { describe, expect, it } from 'vitest';
import {
  CampaignLibraryService,
  type CampaignLibraryRow,
  type CampaignRecord,
  type OpenedCampaign,
} from '../src/campaign-library.js';
import { StateBus } from '../src/state-bus.js';
import { FakeClock, SequentialIds } from './support/fakes.js';

/** A library whose folder takes a moment to open, as a real one does (lock, then database). */
function setup(
  pack: {
    hasPack?: boolean;
    packConfirmed?: boolean;
    packConfirmedHere?: boolean;
    /** The entry is archived, and still marked open as the last start-up left it. */
    archivedAndOpen?: boolean;
  } = {},
) {
  const record: CampaignRecord = {
    id: 'c-1',
    name: 'One',
    description: null,
    createdAt: 't',
    updatedAt: 't',
  };
  let rows: CampaignLibraryRow[] = [
    {
      id: 'c-1',
      path: '/c1',
      name: 'One',
      description: null,
      open: pack.archivedAndOpen ?? false,
      lastOpenedAt: null,
      createdAt: 't',
      packConfirmed: pack.packConfirmed ?? true,
      archived: pack.archivedAndOpen ?? false,
    },
  ];
  let current: CampaignRecord | null = null;
  const log = { opened: 0, closed: 0, loadPack: [] as boolean[], staleClosed: 0 };
  const slot = {
    record: () => current,
    swap(next: OpenedCampaign | null) {
      current = next?.record ?? null;
    },
  };
  const library = new CampaignLibraryService({
    library: {
      list: async () => rows,
      findById: async (id) => rows.find((row) => row.id === id) ?? null,
      findOpen: async () => rows.find((row) => row.open) ?? null,
      insert: async (row) => {
        rows = [...rows, row];
      },
      confirmPack: async (id) => {
        rows = rows.map((row) => (row.id === id ? { ...row, packConfirmed: true } : row));
      },
      markOpen: async () => {},
      markClosed: async () => {
        rows = rows.map((row) => ({ ...row, open: false }));
      },
      relocate: async () => {},
      rename: async () => {},
      describe: async () => {},
      setArchived: async (id, archived) => {
        rows = rows.map((row) => (row.id === id ? { ...row, archived } : row));
      },
      remove: async (id) => {
        rows = rows.filter((row) => row.id !== id);
      },
    },
    folders: {
      newFolderPath: (name) => '/' + name,
      exists: async () => false,
      normalize: (path) => path,
      inspect: async () => ({
        state: 'CAMPAIGN',
        record,
        version: 'CURRENT',
        lockedByAnother: false,
        hasPack: pack.hasPack ?? false,
        packConfirmedHere: pack.packConfirmedHere ?? false,
      }),
      create: async () => {},
      removeCreated: async () => {},
      demoExport: () => {
        throw new Error('not used');
      },
      demoTried: async () => false,
      markDemoTried: async () => {},
      prepareImport: async () => {
        throw new Error('not used');
      },
      listBackups: async () => [],
      deleteBackup: async () => {},
      backedUp: async () => [],
      prepareRebuild: async () => ({ apply: async () => {}, discard: async () => {} }),
      prepareRestore: async () => ({ apply: async () => {}, discard: async () => {} }),
      async open(_path, loadPack) {
        log.opened += 1;
        log.loadPack.push(loadPack);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return {
          record,
          scope: { sessions: { closeStale: async () => ((log.staleClosed += 1), null) } } as never,
          rename: () => record,
          describe: () => record,
          export: async () => '',
          backup: async () => {},
          close: () => void (log.closed += 1),
        };
      },
    },
    slot: slot as never,
    devices: { sweepOpenCampaign: async () => {} },
    assets: { sweepUnused: async () => 0 },
    session: { mode: () => 'PLANNING' } as never,
    ids: new SequentialIds(),
    clock: new FakeClock(),
    bus: new StateBus(),
  });
  return { library, log, rows: () => rows, isOpen: () => current !== null };
}

describe('CampaignLibraryService changes', () => {
  it('two opens of one campaign together open its folder once', async () => {
    const { library, log } = setup();
    await Promise.all([library.open('c-1'), library.open('c-1')]);
    expect(log.opened).toBe(1);
    expect(log.closed).toBe(0); // the second open must not close what the first opened
  });

  it('an open and a forget together run in the order they came', async () => {
    const { library, rows, isOpen } = setup();
    await Promise.all([library.open('c-1'), library.forget('c-1')]);
    expect(rows()).toEqual([]);
    expect(isOpen()).toBe(false);
  });

  it('a read is not held up by a change under way', async () => {
    const { library } = setup();
    const opening = library.open('c-1');
    await expect(library.requireOpen('c-1')).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_OPEN' });
    await library.list();
    await opening;
  });

  it('closes the records a crash left open as the campaign opens, once per open', async () => {
    const { library, log } = setup();
    await Promise.all([library.open('c-1'), library.open('c-1')]);
    expect(log.staleClosed).toBe(1);
  });

  it('a refused change does not block the next one', async () => {
    const { library } = setup();
    await expect(library.open('nobody')).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_FOUND' });
    await library.open('c-1');
  });
});

describe('CampaignLibraryService archive (release 0.8)', () => {
  it('never reopens an archived campaign at start-up, and the library forgets it was open', async () => {
    const { library, log, rows, isOpen } = setup({ archivedAndOpen: true });
    expect(await library.reopenLast()).toMatchObject({ reopened: null });
    expect(log.opened).toBe(0);
    expect(isOpen()).toBe(false);
    expect(rows()[0]).toMatchObject({ open: false, archived: true });
  });

  it('refuses to archive the open campaign, and archives it once closed', async () => {
    const { library, rows } = setup();
    await library.open('c-1');
    await expect(library.archive('c-1')).rejects.toMatchObject({ code: 'CAMPAIGN_IS_OPEN' });
    expect(rows()[0]!.archived).toBe(false);
    await library.close();
    await library.archive('c-1');
    expect(rows()[0]!.archived).toBe(true);
    await expect(library.open('c-1')).rejects.toMatchObject({ code: 'CAMPAIGN_ARCHIVED' });
  });
});

describe('CampaignLibraryService pack confirmation (ADR-032)', () => {
  it('opens a campaign whose pack is not confirmed without loading the pack', async () => {
    const { library, log } = setup({ hasPack: true, packConfirmed: false });
    await library.open('c-1');
    expect(log.loadPack).toEqual([false]);
    expect((await library.list())[0]).toMatchObject({ hasPack: true, packConfirmed: false });
  });

  it('confirming reopens the open campaign with its pack loaded, and remembers the answer', async () => {
    const { library, log } = setup({ hasPack: true, packConfirmed: false });
    await library.open('c-1');
    await library.confirmPack('c-1');
    expect(log.loadPack).toEqual([false, true]);
    expect((await library.list())[0]).toMatchObject({ packConfirmed: true });
  });

  it('confirming refuses an unknown campaign', async () => {
    await expect(setup().library.confirmPack('nobody')).rejects.toMatchObject({
      code: 'CAMPAIGN_NOT_FOUND',
    });
  });

  it('a folder added from elsewhere asks; one this installation made does not', async () => {
    const elsewhere = setup({ hasPack: true, packConfirmedHere: false });
    await elsewhere.library.forget('c-1');
    expect(await elsewhere.library.addFolder('/other')).toMatchObject({ packConfirmed: false });
    const imported = setup({ hasPack: true, packConfirmedHere: true });
    await imported.library.forget('c-1');
    expect(await imported.library.addFolder('/other')).toMatchObject({ packConfirmed: true });
  });

  it('a campaign created here counts as confirmed', async () => {
    const { library } = setup();
    expect(await library.create('New')).toMatchObject({ packConfirmed: true });
  });
});
