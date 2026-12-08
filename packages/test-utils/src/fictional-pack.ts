import { fileURLToPath } from 'node:url';

/**
 * The folder of a small fictional pack (no campaign content) for tests of pack loading and drawn maps. Its two
 * drawings, `fictional/rooms` (hall, annex, a vault that can be hidden, and a `barricade` overlay) and
 * `fictional/rooms-without-vault`, draw the markers `VAULT-MARKER` and `BARRICADE-MARKER` only inside the vault
 * and the barricade, so a test can search for them.
 */
export const fictionalPackDir = fileURLToPath(new URL('./fictional-pack/', import.meta.url));

export const fictionalPackMarkers = {
  /** Drawn only inside the vault. */
  vault: 'VAULT-MARKER',
  /** Drawn only inside the barricade overlay. */
  barricade: 'BARRICADE-MARKER',
  /** Region and overlay labels as the GM sees them. */
  vaultLabel: 'Hidden vault',
  barricadeLabel: 'Barricade in the annex',
} as const;
