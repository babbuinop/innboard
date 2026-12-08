import { defaultDrawnSettings, type GameMap } from '@innboard/domain';
import type { DrawingClass, DrawingSource } from './drawing-source.js';

/** Two 32-bit FNV-1a hashes with different offsets, as 16 hex digits. A fingerprint for an address, not a secret. */
function fingerprintOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x050c5d1f;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x01000193) >>> 0;
    b = (b + a) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * The render key of a drawn map for one class (ADR-032): it changes when what that class sees changes, and only
 * then. It is made of what the drawing is drawn from for that class, so it says nothing the picture does not:
 * the table's key counts only the rooms revealed and the overlays on, and never the GM's name for the map or the
 * calibration (which change tokens, not the picture). Ids the drawing does not have are ignored. If the drawing
 * cannot be described, the key falls back to the settings as stored, so it still changes with them.
 */
export function renderKey(map: GameMap, viewer: DrawingClass, drawings: DrawingSource): string {
  const settings = map.drawn ?? defaultDrawnSettings();
  const ref = map.drawingRef ?? '';
  let rooms: string[];
  let overlays: string[];
  try {
    const geometry = drawings.describe(ref);
    rooms = geometry.rooms.map((room) => room.id);
    overlays = geometry.overlays.map((overlay) => overlay.id);
  } catch {
    rooms = Object.keys(settings.revealed).sort();
    overlays = Object.keys(settings.overlays).sort();
  }
  const roomsSeen =
    viewer === 'gm'
      ? rooms.map((id) => [id, settings.revealed[id] === true])
      : rooms.filter((id) => settings.revealed[id] === true);
  const overlaysOn = overlays.filter((id) => settings.overlays[id] === true);
  return fingerprintOf(
    JSON.stringify([
      viewer,
      ref,
      viewer === 'gm' ? map.name : null,
      map.caption,
      roomsSeen,
      overlaysOn,
      [settings.options.grid, settings.options.coords, settings.options.lights],
    ]),
  );
}
