// The drawing toolkit handed to a campaign's drawings (`drawings({ draw })`): every primitive, every piece of
// furniture and the floor styles. A campaign never imports engine files by path: it receives this object.
// `ctx` (the internal render state) is deliberately not exposed.
import * as primitives from './primitives.js';

export function drawingKit() {
  const { ctx: _ctx, ...kit } = primitives;
  return Object.freeze({ ...kit });
}

export type DrawingKit = ReturnType<typeof drawingKit>;
