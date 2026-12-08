// A fictional pack for the repository's own tests: no campaign content. It follows the pack contract (ADR-032):
// `drawings({ draw })` returns drawings keyed by id. Each has regions (rooms the GM can reveal), connections,
// one draw function per region, `layers` (overlays), `seed`, `spawn`, `reveals` (the overlays' labels) and `labels`.
//
// Markers: every string below that must never reach the table is drawn only inside the element it belongs to
// (VAULT-MARKER inside the vault, BARRICADE-MARKER inside the barricade overlay).
export default function drawings({ draw }) {
  const { Ci, Tx, R, barrel, crate, layer, wood } = draw;

  function build(withVault, explodes = false) {
    const regions = [
      { id: 'hall', floors: [[2, 2, 10, 8]], lights: [[7, 6, 5]] },
      { id: 'annex', floors: [[12, 2, 8, 8]], lights: [[16, 6, 4, 'cool']] },
    ];
    // The door between the hall and the vault is drawn whenever the hall is visible, hidden vault or not (the
    // original behaviour, kept for byte parity), so both variants carry it: the table's picture must not differ by anything else.
    const connections = [
      { regs: ['hall', 'annex'], x1: 12, y1: 5, x2: 12, y2: 6, kind: 'wood', swing: 1 },
      { regs: ['hall', 'vault'], x1: 6, y1: 10, x2: 7, y2: 10, kind: 'wood', swing: 1 },
    ];
    const drawRoom = {
      hall(g) {
        crate(g, 3, 3);
        Tx(g, 7, 9, 'Entrance hall');
      },
      annex(g) {
        barrel(g, 14, 4, 0.34);
        Tx(g, 16, 9, 'Annex');
      },
    };
    if (explodes) {
      // A drawing with a bug in it: the error's text names a path and a secret, and must reach no device.
      drawRoom.hall = () => {
        throw new Error('BOOM-DETAIL at /fictional/private/path/pack.js');
      };
    }
    if (withVault) {
      regions.push({ id: 'vault', floors: [[2, 10, 10, 6]], lights: [[7, 13, 4]] });
      drawRoom.vault = (g) => {
        Ci(g, 7, 13, 0.6, { fill: '#e8c860' });
        Tx(g, 7, 15, 'VAULT-MARKER');
      };
    }
    return {
      regions,
      connections,
      draw: drawRoom,
      layers(g, mode) {
        layer(
          g,
          'barricade',
          (p) => {
            wood(p, 15, 5, 1, 3, { fill: '#6b5236' });
            R(p, 15, 5, 0.4, 0.4, { fill: '#a33' });
            Tx(p, 16, 4.6, 'BARRICADE-MARKER');
          },
          mode,
        );
      },
      seed: 7,
      spawn: [4, 5],
      reveals: [{ id: 'barricade', label: 'Barricade in the annex' }],
      labels: { hall: 'Entrance hall', annex: 'Annex', vault: 'Hidden vault' },
    };
  }

  return {
    'fictional/rooms': build(true),
    // The same drawing without the vault: what the table must see when the vault is hidden.
    'fictional/rooms-without-vault': build(false),
    // A drawing that throws when it is drawn: its map is broken, the campaign is not.
    'fictional/throws': build(false, true),
  };
}
