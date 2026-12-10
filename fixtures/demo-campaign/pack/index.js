// The demo campaign's pack (ADR-032). It ships with InnBoard and runs unconfirmed: review it like application code.
// Its labels are in `texts.js`, which the builder writes next to this file, so both languages share the code.
// The marker fills below mark one element each, and are used nowhere else: tests search for them (`demoMarkers`
// in @innboard/test-utils). Reliquary gold #e8c861, annex floodwater #4a7a8c, barricade bindings #a8432f.
import texts from './texts.js';

export default function drawings({ draw }) {
  const {
    Ci,
    Ln,
    R,
    S,
    barrel,
    basin,
    candle,
    chair,
    crate,
    el,
    layer,
    pillar,
    rot,
    rug,
    sack,
    sconce,
    shadowed,
    shelf,
    stairCorner,
    wood,
  } = draw;

  const PAPER = '#d8d2b8';
  const PUDDLE = '#2b4651';

  /** Loose pages on the floor, each turned a little. */
  function pages(g, list) {
    list.forEach(([c, r, deg]) =>
      R(g, c, r, 0.34, 0.26, {
        fill: PAPER,
        stroke: 'rgba(0,0,0,.35)',
        'stroke-width': 1,
        transform: rot(deg, c + 0.17, r + 0.13),
      }),
    );
  }
  /** An open book on a table. */
  function book(g, c, r) {
    R(g, c, r, 0.5, 0.34, { fill: '#e6dfc6', stroke: '#3d2f1e', 'stroke-width': 1.2 });
    Ln(g, c + 0.25, r + 0.02, c + 0.25, r + 0.32, { stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1 });
  }
  /** A still puddle: dark water, a pale rim of light. */
  function puddle(g, c, r, rx, ry) {
    el('ellipse', { cx: c * S, cy: r * S, rx: rx * S, ry: ry * S, fill: PUDDLE, opacity: 0.55 }, g);
    el(
      'ellipse',
      {
        cx: (c - rx * 0.2) * S,
        cy: (r - ry * 0.25) * S,
        rx: rx * 0.45 * S,
        ry: ry * 0.3 * S,
        fill: 'rgba(255,255,255,.07)',
      },
      g,
    );
  }
  /** A long table with a bench on each side. */
  function readingTable(g, c, r, w) {
    wood(g, c, r - 0.75, w, 0.45, { fill: '#58442e' });
    wood(g, c, r + 1.3, w, 0.45, { fill: '#58442e' });
    wood(g, c, r, w, 1, { fill: '#6e5337' });
  }

  const gallery = {
    regions: [
      {
        id: 'hall',
        floors: [[2, 2, 18, 9]],
        lights: [
          [8, 2.6, 5],
          [14, 2.6, 5],
          [2.6, 8, 4.5],
          [11, 9, 4],
        ],
      },
      {
        id: 'annex',
        style: 'tile',
        floors: [[20, 2, 14, 9]],
        lights: [
          [24, 4, 4.5, 'cool'],
          [30, 8, 4.5, 'cool'],
        ],
      },
      {
        id: 'vault',
        floors: [[8, 11, 12, 6]],
        lights: [
          [14, 14, 5],
          [9.5, 12.5, 2.5],
          [18.5, 12.5, 2.5],
        ],
      },
    ],
    connections: [
      { regs: ['hall', 'annex'], x1: 20, y1: 6, x2: 20, y2: 7, kind: 'wood', swing: 1 },
      { regs: ['hall', 'vault'], x1: 13, y1: 11, x2: 15, y2: 11, kind: 'gate', swing: 1 },
    ],
    draw: {
      hall(g) {
        stairCorner(g, 2, 2, 'up');
        [
          [7, 4],
          [12, 4],
          [17, 4],
          [7, 8],
          [12, 8],
          [17, 8],
        ].forEach(([c, r]) => pillar(g, c, r));
        shelf(g, 5.4, 2.08, 1.4, 0.6);
        shelf(g, 8.2, 2.08, 3.6, 0.6);
        shelf(g, 13.2, 2.08, 3.6, 0.6);
        shelf(g, 2.08, 5.4, 0.6, 4.4);
        shelf(g, 3, 10.32, 5, 0.6);
        shelf(g, 15.8, 10.32, 3.6, 0.6);
        readingTable(g, 8.4, 5.9, 8.2);
        book(g, 9.2, 6.2);
        book(g, 14.6, 6.25);
        candle(g, 11, 6.5);
        candle(g, 13.6, 6.4);
        // A shelf that fell against a pillar, its books across the floor.
        const fallen = shadowed(g, { transform: rot(-24, 18.5, 6) });
        shelf(fallen, 17.4, 5.7, 2.4, 0.6);
        pages(g, [
          [16.8, 6.6, 20],
          [18.2, 7.3, -35],
          [17.5, 7.0, 70],
          [19, 6.4, 5],
          [16.2, 7.5, -12],
        ]);
        puddle(g, 5.2, 8.4, 1.3, 0.7);
        puddle(g, 14.8, 9.5, 1.6, 0.5);
        crate(g, 18.7, 9.1);
        sack(g, 18.2, 2.9);
        [
          [8, 2],
          [14, 2],
          [2, 8],
        ].forEach(([c, r]) => sconce(g, c, r));
      },
      annex(g) {
        // The flood: one sheet of standing water, deeper towards the east wall.
        const water = el('g', {}, g);
        el(
          'path',
          {
            d: `M ${21.2 * S} ${2 * S} L ${34 * S} ${2 * S} L ${34 * S} ${11 * S} L ${22.4 * S} ${11 * S} Q ${20.6 * S} ${9 * S} ${21.6 * S} ${7 * S} Q ${22.4 * S} ${4.6 * S} ${21.2 * S} ${2 * S} Z`,
            fill: '#4a7a8c',
            opacity: 0.62,
          },
          water,
        );
        el(
          'path',
          {
            d: `M ${26 * S} ${2 * S} L ${34 * S} ${2 * S} L ${34 * S} ${11 * S} L ${27.5 * S} ${11 * S} Q ${25.2 * S} ${6.5 * S} ${26 * S} ${2 * S} Z`,
            fill: '#1d3640',
            opacity: 0.45,
          },
          water,
        );
        [
          [24, 5.5, 0.5],
          [24, 5.5, 0.9],
          [29.5, 8.4, 0.6],
          [29.5, 8.4, 1.1],
          [31.5, 4, 0.4],
        ].forEach(([c, r, rad]) =>
          Ci(water, c, r, rad, {
            fill: 'none',
            stroke: 'rgba(220,235,240,.18)',
            'stroke-width': 1.4,
          }),
        );
        // Shelves standing in the water, and what floated off them.
        shelf(g, 22.6, 2.08, 3.2, 0.6);
        shelf(g, 27, 2.08, 3.2, 0.6);
        shelf(g, 33.32, 4, 0.6, 5);
        barrel(g, 25.2, 7.8, 0.36);
        barrel(g, 31.4, 9.6, 0.34);
        crate(g, 21, 9.6);
        basin(g, 21.5, 3.2);
        pages(g, [
          [23.6, 6.2, 15],
          [28.2, 5.2, -40],
          [30.4, 6.8, 65],
        ]);
        stairCorner(g, 30.6, 7.6, 'down');
      },
      vault(g) {
        rug(g, 10.2, 12.6, 7.6, 3, '#4a2a2a', '#8a6a3a');
        [
          [8.4, 11.4],
          [18.6, 11.4],
          [8.4, 15.6],
          [18.6, 15.6],
        ].forEach(([c, r]) => pillar(g, c, r));
        const dais = shadowed(g);
        R(dais, 12.4, 13.1, 3.2, 1.8, {
          rx: 3,
          fill: '#5c6070',
          stroke: '#1d1f26',
          'stroke-width': 2,
        });
        const chest = shadowed(g);
        R(chest, 13.1, 13.5, 1.8, 1, {
          rx: 3,
          fill: '#5a3a22',
          stroke: '#1e150c',
          'stroke-width': 2,
        });
        R(chest, 13.1, 13.5, 1.8, 1, { rx: 3, fill: 'none', stroke: '#e8c861', 'stroke-width': 3 });
        Ln(chest, 14, 13.5, 14, 14.5, { stroke: '#e8c861', 'stroke-width': 3 });
        Ci(chest, 14, 14, 0.12, { fill: '#e8c861', stroke: '#1e150c', 'stroke-width': 1 });
        [
          [12.6, 13.3],
          [15.4, 13.3],
          [12.6, 14.7],
          [15.4, 14.7],
        ].forEach(([c, r]) => candle(g, c, r));
        // Niches along the south wall, each with an urn.
        [10, 12, 16, 18].forEach((c) => {
          R(g, c - 0.45, 16.3, 0.9, 0.62, {
            fill: '#17191d',
            stroke: '#4b4d54',
            'stroke-width': 1.5,
          });
          Ci(g, c, 16.62, 0.22, { fill: '#7a5a38', stroke: '#2b2217', 'stroke-width': 1.5 });
        });
        wood(g, 8.6, 13.2, 0.6, 1.6, { fill: '#5d4630' });
        sconce(g, 11, 11);
        sconce(g, 17, 11);
      },
    },
    layers(g, mode) {
      // The fallen shelves: a whole bookcase down across the annex, blocking the way to the stair.
      layer(
        g,
        'barricade',
        (p) => {
          const heap = shadowed(p, { transform: rot(58, 27.5, 7) });
          wood(heap, 25.2, 6.5, 4.8, 0.9, { fill: '#4e3a26' });
          [0, 1, 2, 3, 4, 5, 6].forEach((i) =>
            R(heap, 25.45 + i * 0.62, 6.68, 0.4, 0.55, {
              fill: '#a8432f',
              stroke: 'rgba(0,0,0,.45)',
              'stroke-width': 1,
            }),
          );
          wood(p, 28.6, 4.6, 0.5, 3.4, { fill: '#5d4630', transform: rot(-18, 28.85, 6.3) });
          crate(p, 26.2, 8.6);
        },
        mode,
      );
    },
    seed: 7,
    spawn: [4, 5],
    reveals: [{ id: 'barricade', label: texts.barricade }],
    labels: texts.labels,
  };

  const readingRoom = {
    regions: [
      {
        id: 'reading',
        style: 'plank',
        floors: [[2, 2, 16, 10]],
        lights: [
          [6, 4, 5],
          [13, 4, 5],
          [10, 9.5, 4],
        ],
      },
      {
        id: 'stacks',
        style: 'plank',
        floors: [[18, 2, 12, 10]],
        lights: [
          [21, 6, 3.6],
          [27, 6, 3.6],
        ],
      },
      { id: 'study', floors: [[9, 12, 8, 6]], lights: [[13, 15, 4]] },
    ],
    connections: [
      { regs: ['reading', 'stacks'], x1: 18, y1: 6, x2: 18, y2: 8, kind: 'wood', swing: 1 },
      { regs: ['reading', 'study'], x1: 12, y1: 12, x2: 13, y2: 12, kind: 'wood', swing: 1 },
    ],
    draw: {
      reading(g) {
        // The hearth, cold, on the north wall.
        const hearth = shadowed(g);
        R(hearth, 8.6, 2.04, 2.8, 0.9, {
          rx: 2,
          fill: '#46484f',
          stroke: '#14151a',
          'stroke-width': 2,
        });
        R(hearth, 9, 2.3, 2, 0.5, { fill: '#17191d' });
        [
          [9.5, 2.55],
          [10.2, 2.5],
          [10.8, 2.6],
        ].forEach(([c, r]) => Ci(hearth, c, r, 0.09, { fill: '#6a2f1a' }));
        readingTable(g, 4.2, 4.6, 10);
        readingTable(g, 4.2, 8.4, 10);
        [
          [5, 4.9],
          [8.4, 4.85],
          [12.6, 4.95],
          [6.2, 8.7],
          [11, 8.65],
        ].forEach(([c, r]) => book(g, c, r));
        [
          [7.2, 5.1],
          [13.3, 5.1],
          [9.4, 8.9],
          [13.2, 8.9],
        ].forEach(([c, r]) => candle(g, c, r));
        chair(g, 14.3, 4.6, 90);
        // The water came in under the east door and stayed: the south strip of the room is under it.
        el(
          'path',
          {
            d: `M ${2 * S} ${10.4 * S} Q ${7 * S} ${9.2 * S} ${11 * S} ${10 * S} T ${18 * S} ${9.4 * S} L ${18 * S} ${12 * S} L ${2 * S} ${12 * S} Z`,
            fill: PUDDLE,
            opacity: 0.6,
          },
          g,
        );
        puddle(g, 16.6, 7.2, 1, 0.6);
        pages(g, [
          [6, 10.6, 25],
          [12.4, 10.9, -30],
          [15.2, 10.4, 50],
        ]);
        shelf(g, 2.08, 3, 0.6, 5);
        stairCorner(g, 14.92, 9, 'down');
        [
          [5, 2],
          [14, 2],
          [2, 9],
        ].forEach(([c, r]) => sconce(g, c, r));
      },
      stacks(g) {
        [19.4, 22.2, 25, 27.8].forEach((c) => shelf(g, c, 3, 0.8, 7.4));
        // A rolling ladder left against a stack, and a book cart.
        const ladder = shadowed(g);
        R(ladder, 21.2, 4, 0.5, 2.6, { fill: 'none', stroke: '#8a6a3a', 'stroke-width': 2.5 });
        [0.4, 0.9, 1.4, 1.9, 2.4].forEach((d) =>
          Ln(ladder, 21.2, 4 + d, 21.7, 4 + d, { stroke: '#8a6a3a', 'stroke-width': 2 }),
        );
        wood(g, 23.4, 10.6, 1.4, 0.8, { fill: '#6b5236' });
        [23.6, 23.9, 24.2, 24.5].forEach((c) =>
          R(g, c, 10.75, 0.22, 0.5, {
            fill: '#5a3a6a',
            stroke: 'rgba(0,0,0,.4)',
            'stroke-width': 0.8,
          }),
        );
        crate(g, 28.8, 10.8);
        pages(g, [
          [26.5, 9.2, 12],
          [20.6, 10.4, -20],
        ]);
        sconce(g, 24, 2);
      },
      study(g) {
        rug(g, 10.2, 13.2, 5.6, 3.6, '#3b4560', '#9aa6bd');
        const desk = wood(g, 11.6, 14.1, 2.8, 1.2, { fill: '#5d4630' });
        R(desk, 11.9, 14.3, 0.7, 0.5, { fill: PAPER, stroke: 'rgba(0,0,0,.4)', 'stroke-width': 1 });
        Ci(desk, 13.7, 14.5, 0.1, { fill: '#14151a' }); // the inkwell
        candle(g, 14, 14.95);
        chair(g, 12.5, 15.3, 180);
        shelf(g, 9.08, 13, 0.6, 4);
        crate(g, 15.8, 16.8);
        barrel(g, 16.3, 12.7, 0.32);
        sconce(g, 17, 15);
      },
    },
    layers() {},
    seed: 11,
    spawn: [7, 7],
    labels: texts.readingLabels,
  };

  return { 'demo/gallery': gallery, 'demo/reading-room': readingRoom };
}
