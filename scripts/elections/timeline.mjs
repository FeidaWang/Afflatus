import { firstSeatPerArea } from '../../src/lib/electionCatalogue.js';
import { raceIndex, regionLeaderParty, seatStates, vicOfficeCount } from '../../src/lib/electionResults.js';
import { PARTIES } from '../../src/lib/electionRules.js';

const VEC_EVENT = 'vic-2026';
// Assembly: one leader per district. Council: one first-preference leader per region (8 regions of 5 seats;
// VEC does not allocate the seats while counting).
const OFFICES = Object.freeze({
  assembly: { file: 'timeline.json', places: 88 },
  council: { file: 'timeline-council.json', places: 8 },
});

/** The public file name of an office's timeline. */
export const timelineFile = (officeId = 'assembly') => OFFICES[officeId]?.file ?? null;

/** One compact row per snapshot: places by leader, plus each place's leader as an index into PARTIES.au.
    `seats` is the office's catalogue; the Council is read one region at a time. */
export function timelineEntry(snapshot, officeId, seats) {
  const council = officeId === 'council';
  const places = council ? firstSeatPerArea(seats) : seats;
  const states = council ? null : seatStates(snapshot);
  const races = council ? raceIndex(snapshot) : null;
  const counts = { ...Object.fromEntries(PARTIES.au.map((party) => [party.id, 0])), none: 0 };
  const lead = places.map((seat) => {
    const party = council ? regionLeaderParty(races.get(seat.seatId)) : states[seat.seatId]?.party;
    const index = PARTIES.au.findIndex(({ id }) => id === party);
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

export const timelineDocument = (entries, officeId = 'assembly') => ({ schemaVersion: 1, eventId: VEC_EVENT, office: officeId, entries });

export function validTimeline(doc, officeId = 'assembly') {
  const places = OFFICES[officeId]?.places;
  return Boolean(places) && doc?.schemaVersion === 1 && doc.eventId === VEC_EVENT && doc.office === officeId && Array.isArray(doc.entries) &&
    doc.entries.every((entry, i) =>
      typeof entry?.snapshotId === 'string' && Number.isFinite(Date.parse(entry.publishedAt)) &&
      (i === 0 || Date.parse(doc.entries[i - 1].publishedAt) <= Date.parse(entry.publishedAt)) &&
      Number.isFinite(entry.formal) && Array.isArray(entry.lead) && entry.lead.length === places &&
      entry.lead.every((index) => Number.isInteger(index) && index >= -1 && index < PARTIES.au.length) &&
      entry.seats && Object.values(entry.seats).every(Number.isInteger) &&
      Object.values(entry.seats).reduce((sum, count) => sum + count, 0) === places);
}
