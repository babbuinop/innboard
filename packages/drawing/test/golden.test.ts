import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { fictionalPackDir } from '@innboard/test-utils';
import { englishDrawingTexts, loadPack, type LoadedPack } from '../src/index.js';

// Golden pictures of the demo drawing, one per viewer. To accept a deliberate change to a drawing, run
// `UPDATE_GOLDEN=1 pnpm --filter @innboard/drawing test -- golden`, then review the diff of test/golden/.
const dir = fileURLToPath(new URL('./golden/', import.meta.url));

describe('the demo drawing, rendered', () => {
  let pack: LoadedPack;
  beforeAll(async () => {
    pack = await loadPack(fictionalPackDir);
  });

  it.each(['gm', 'table'] as const)('looks the same for the %s as its golden file', (viewer) => {
    const { svg } = pack.render(
      'fictional/rooms',
      {
        areas: {},
        overlays: { barricade: true },
        options: { grid: true, coords: true, lights: true },
        name: 'Golden map',
        caption: 'Golden caption',
      },
      viewer,
      englishDrawingTexts,
    );
    const file = `${dir}rooms-${viewer}.svg`;
    if (process.env.UPDATE_GOLDEN) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, svg);
    }
    expect(
      svg === readFileSync(file, 'utf8'),
      `The ${viewer} picture of the demo drawing changed. If that is intended, run: UPDATE_GOLDEN=1 pnpm --filter @innboard/drawing test -- golden, and commit test/golden/.`,
    ).toBe(true);
  });
});
