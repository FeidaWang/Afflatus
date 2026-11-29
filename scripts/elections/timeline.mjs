import { seatStates, vicOfficeCount } from '../../src/lib/electionResults.js';
import { PARTIES } from '../../src/lib/electionRules.js';

const VEC_EVENT = 'vic-2026';
const ASSEMBLY_SEATS = 88;

/** One compact row per snapshot: seats by leader, plus each seat's leader as an index into PARTIES.au. */
export function timelineEntry(snapshot, officeId, seats) {
  const states = seatStates(snapshot, null, { projections: false });
  const counts = { ...Object.fromEntries(PARTIES.au.map((party) => [party.id, 0])), none: 0 };
  const lead = seats.map((seat) => {
    const index = PARTIES.au.findIndex((party) => party.id === states[seat.seatId]?.party);
    counts[index < 0 ? 'none' : PARTIES.au[index].id] += 1;
    return index;
  });
  return {
    snapshotId: snapshot.snapshotId,
    publishedAt: snapshot.publishedAt,
    formal: vicOfficeCount(snapshot, officeId).formal,
    seats: counts,
    lead,
  };
}

export const timelineDocument = (entries) => ({ schemaVersion: 1, eventId: VEC_EVENT, office: 'assembly', entries });

export function validTimeline(doc) {
  return doc?.schemaVersion === 1 && doc.eventId === VEC_EVENT && doc.office === 'assembly' && Array.isArray(doc.entries) &&
    doc.entries.every((entry, i) =>
      typeof entry?.snapshotId === 'string' && Number.isFinite(Date.parse(entry.publishedAt)) &&
      (i === 0 || Date.parse(doc.entries[i - 1].publishedAt) <= Date.parse(entry.publishedAt)) &&
      Number.isFinite(entry.formal) && Array.isArray(entry.lead) && entry.lead.length === ASSEMBLY_SEATS &&
      entry.lead.every((index) => Number.isInteger(index) && index >= -1 && index < PARTIES.au.length) &&
      entry.seats && Object.values(entry.seats).every(Number.isInteger) &&
      Object.values(entry.seats).reduce((sum, count) => sum + count, 0) === ASSEMBLY_SEATS);
}
