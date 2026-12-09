// The demo campaign's pack (ADR-032). It ships with InnBoard and runs unconfirmed: review it like application code.
// Its labels are in `texts.js`, which the builder writes next to this file, so both languages share the code.
// The fills below mark one element each: tests search for them (`demoMarkers` in @innboard/test-utils).
import texts from './texts.js';

export default function drawings({ draw }) {
  const { Ci, R, barrel, crate, layer, wood } = draw;

  return {
    'demo/gallery': {
      regions: [
        { id: 'hall', floors: [[2, 2, 10, 8]], lights: [[7, 6, 5]] },
        { id: 'annex', floors: [[12, 2, 8, 8]], lights: [[16, 6, 4, 'cool']] },
        { id: 'vault', floors: [[2, 10, 10, 6]], lights: [[7, 13, 4]] },
      ],
      connections: [
        { regs: ['hall', 'annex'], x1: 12, y1: 5, x2: 12, y2: 6, kind: 'wood', swing: 1 },
        { regs: ['hall', 'vault'], x1: 6, y1: 10, x2: 7, y2: 10, kind: 'wood', swing: 1 },
      ],
      draw: {
        hall(g) {
          crate(g, 3, 3);
          crate(g, 4, 3);
          barrel(g, 10.5, 3.5, 0.34);
          wood(g, 5, 6, 4, 1, { fill: '#6b5236' });
        },
        annex(g) {
          Ci(g, 16, 6, 2, { fill: '#4a7a8c' }); // a flooded basin
          barrel(g, 13, 3, 0.34);
        },
        vault(g) {
          Ci(g, 7, 13, 0.8, { fill: '#e8c861' }); // the reliquary
          crate(g, 3, 14);
          crate(g, 10, 14);
        },
      },
      layers(g, mode) {
        layer(
          g,
          'barricade',
          (p) => {
            wood(p, 15, 3, 1, 5, { fill: '#6b5236' });
            R(p, 15, 5, 1, 0.5, { fill: '#a8432f' });
          },
          mode,
        );
      },
      seed: 7,
      spawn: [4, 5],
      reveals: [{ id: 'barricade', label: texts.barricade }],
      labels: texts.labels,
    },
  };
}
