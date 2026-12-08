import type { Container } from 'pixi.js';

/**
 * Removes and destroys everything in a layer that is drawn again. `context` matters: without it Pixi keeps each
 * shape's drawing, on the graphics card too, once for every redraw.
 */
export function emptyLayer(layer: Container): void {
  for (const child of layer.removeChildren()) child.destroy({ children: true, context: true });
}
