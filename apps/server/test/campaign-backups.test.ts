import { describe, expect, it } from 'vitest';
import { backupsToDrop, unlistedUploads } from '../src/campaign-backups.js';

const day = (n: number, kind: string) =>
  `2026-11-${String(n).padStart(2, '0')}T20-00-00.000Z ${kind}.zip`;

describe('backup retention', () => {
  it('keeps the ten newest automatic backups and every manual one', () => {
    const automatic = Array.from({ length: 12 }, (_, i) => day(i + 1, 'auto'));
    const manual = [day(1, 'manual'), day(2, 'manual')];
    const files = [...automatic.slice().reverse(), ...manual, 'uploads', 'notes.txt'];
    expect(backupsToDrop(files).sort()).toEqual([day(1, 'auto'), day(2, 'auto')]);
  });

  it('prunes only the pool files that no remaining backup lists', () => {
    const [kept, gone] = ['a'.repeat(64), 'b'.repeat(64)];
    const remaining = [{ uploads: { 'assets/images/one.png': kept } }, {}];
    expect(unlistedUploads([kept, gone], remaining)).toEqual([gone]);
  });
});
