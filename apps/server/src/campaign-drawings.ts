import { DomainError } from '@innboard/domain';
import type {
  DrawingClass,
  DrawingGeometry,
  DrawingSource,
  DrawnMapInput,
} from '@innboard/application';
import { englishDrawingTexts, type LoadedPack } from '@innboard/drawing';

/**
 * The SVG is rasterised by the browser at its own size, and a texture is not sharper than that: twice the size
 * keeps a drawing sharp when a screen zooms in. The map keeps its size in drawing units; the picture is scaled
 * back to it where it is drawn.
 */
const RASTER_SCALE = 2;
const MEMORY = 8;

/**
 * A campaign's pack code as the application sees it (ADR-032). Every failure is the stable `DRAWING_UNAVAILABLE`:
 * what went wrong goes to `onFailure` (the server's log) and never to a caller, because it names files and code.
 */
export class PackDrawings implements DrawingSource {
  /** The last few renderings, so a tablet, a TV and three phones asking at once cost one drawing. */
  private readonly drawn = new Map<string, string>();

  constructor(
    private readonly pack: LoadedPack | null,
    private readonly onFailure: (error: unknown) => void = () => undefined,
  ) {}

  /** Whether each drawing could be drawn at all, found out once: the pack never changes during a session. */
  private readonly available = new Map<string, boolean>();

  drawingIds(): string[] {
    return this.guard(() => this.pack!.drawingIds());
  }

  /**
   * A drawing that is missing, malformed, or throws when drawn (everything shown, then nothing shown) is not available.
   * It is tried here, not left to the first device that asks, so the GM sees a broken map at once and the table never
   * is sent to fetch a picture that cannot exist.
   */
  isAvailable(drawingRef: string): boolean {
    const known = this.available.get(drawingRef);
    if (known !== undefined) return known;
    let ok = false;
    try {
      const { rooms, overlays } = this.describe(drawingRef);
      const everything = {
        revealed: Object.fromEntries(rooms.map((room) => [room.id, true])),
        overlays: Object.fromEntries(overlays.map((overlay) => [overlay.id, true])),
        options: { grid: true, coords: true, lights: true },
      };
      const nothing = { revealed: {}, overlays: {}, options: everything.options };
      const map = { drawingRef, name: '', caption: '' };
      this.draw({ ...map, settings: everything }, 'gm');
      this.draw({ ...map, settings: nothing }, 'table');
      ok = true;
    } catch {
      // Already logged where it was thrown (`guard`); the answer is only "not available".
    }
    this.available.set(drawingRef, ok);
    return ok;
  }

  describe(drawingRef: string): DrawingGeometry {
    const info = this.guard(() => this.pack!.describe(drawingRef));
    return {
      width: info.width,
      height: info.height,
      columns: info.columns,
      rows: info.rows,
      squareSize: info.squareSize,
      spawn: info.spawn,
      rooms: info.areas,
      overlays: info.overlays,
    };
  }

  render(map: DrawnMapInput, viewer: DrawingClass): string {
    const memory = JSON.stringify([
      viewer,
      map.drawingRef,
      viewer === 'gm' ? map.name : null,
      map.caption,
      map.settings,
    ]);
    const known = this.drawn.get(memory);
    if (known !== undefined) return known;

    const svg = this.draw(map, viewer);
    if (this.drawn.size >= MEMORY) this.drawn.delete(this.drawn.keys().next().value!);
    this.drawn.set(memory, svg);
    return svg;
  }

  private draw(map: DrawnMapInput, viewer: DrawingClass): string {
    return this.guard(() => {
      const pack = this.pack!;
      const info = pack.describe(map.drawingRef);
      const settings = map.settings;
      const rendered = pack.render(
        map.drawingRef,
        {
          // A room the GM has not revealed, and one the drawing has but the settings never mention, are hidden.
          areas: Object.fromEntries(
            info.areas.map((area) => [area.id, settings.revealed[area.id] === true]),
          ),
          overlays: Object.fromEntries(
            info.overlays.map((o) => [o.id, settings.overlays[o.id] === true]),
          ),
          options: settings.options,
          // The GM's name for the map is for the GM's drawing only: the table's never even receives it.
          name: viewer === 'gm' ? map.name : '',
          caption: map.caption,
        },
        viewer,
        englishDrawingTexts,
      );
      // Both classes get the whole picture at one size, so a token's square is the same on every screen. The table's
      // own viewBox is a crop of the rooms revealed: it would move the grid under the tokens.
      const { width, height } = info;
      return `<svg xmlns="http://www.w3.org/2000/svg" class="map-svg" width="${width * RASTER_SCALE}" height="${height * RASTER_SCALE}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${englishDrawingTexts.ariaLabel}">${rendered.inner}</svg>`;
    });
  }

  private guard<T>(work: () => T): T {
    if (this.pack === null) throw new DomainError('DRAWING_UNAVAILABLE');
    try {
      return work();
    } catch (error) {
      this.onFailure(error);
      throw new DomainError('DRAWING_UNAVAILABLE');
    }
  }
}
