// Test fixture: turns the real 2026-11-28 snapshot in the prototype's data.js
// (compact keys: n name, rg region, lead leader party, tcp two-candidate rows
// [party, pct, name], prim primary %, p22 2022 result, pr booths reported/total)
// into Row objects (see src/lib/electionVisual.js) and the statewide comparison.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'prototypes/elections-visual-2026-11-29/data.js'), 'utf8');
const vic = JSON.parse(source.slice(source.indexOf('=') + 1).trim().replace(/;$/, ''));

export const rows88 = vic.seats.map((seat, index) => {
  const leader = seat.tcp?.find(([party]) => party === seat.lead);
  return {
    seatId: seat.id,
    name: { en: seat.n, zh: seat.n },
    areaId: seat.rg,
    index,
    status: seat.lead ? 'leading' : 'none',
    stale: false,
    party: seat.lead || null,
    leadPct: leader ? leader[1] : null,
    tcp: seat.tcp ? seat.tcp.map(([party, pct, name]) => ({ party, pct, name })) : null,
    primary: seat.prim,
    prior: { winner: seat.p22.w || null, primary: seat.p22.prim },
    laborDelta: seat.prim.labor - seat.p22.prim.labor,
    changed: Boolean(seat.p22.w && seat.lead && seat.p22.w !== seat.lead),
    progress: { reported: seat.pr[0], total: seat.pr[1] },
  };
});

export const statewide = vic.statewide.parties;
