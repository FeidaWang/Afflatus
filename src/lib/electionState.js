/* ============================================================
   The one view state for the Elections page:
   { event, office, raceId, geographyView, geographyArea, layout, shade, displayMode, snapshotId }.
   `event: null` is the hub. URL values are validated against the rule packs,
   catalogues and verified geography. displayMode and snapshotId cannot be set
   from a URL, so a link can never claim live results or open a chosen snapshot.
   While a feed is on screen, the page tracks refresh and replay itself.
   ============================================================ */
import { eventById, officeById } from './electionRules.js';
import { seatCatalogue } from './electionCatalogue.js';
import { geographyAreas, geographyFor } from './electionGeography.js';

const FIXED = Object.freeze({ displayMode: 'preview', snapshotId: null });
const HUB = Object.freeze({ event: null, office: null, raceId: null, geographyView: 'schematic', geographyArea: null, layout: null, shade: 'result', ...FIXED });
const SHADES = ['result', 'labor', 'onenation'];
// The chart layout is the default for Victoria 2026, the only event whose snapshots carry a 2022
// comparison; layout=classic keeps the earlier layout there. Elsewhere it shows only for layout=v2.
const CHART_DEFAULT = new Set(['vic-2026']);
const layoutFor = (eventId, layout) => {
  if (!CHART_DEFAULT.has(eventId)) return layout === 'v2' ? 'v2' : null;
  return layout === 'classic' ? 'classic' : 'v2';
};

const isRace = (eventId, officeId, raceId) => (
  seatCatalogue(eventId, officeId).some((seat) => seat.seatId === raceId)
);

export function withEvent(eventId, officeId = null, raceId = null, { view = null, area = null, layout = null, shade = 'result' } = {}) {
  const event = eventById(eventId);
  if (!event) return HUB;
  const office = officeById(event, officeId) || event.offices[0];
  const hasMap = Boolean(geographyFor(event.id, office.id));
  const geographyView = hasMap && view !== 'schematic' ? 'map' : 'schematic';
  const known = geographyView === 'map' && geographyAreas(event.id, office.id).some((item) => item.id === area);
  return {
    ...HUB,
    event: event.id,
    office: office.id,
    raceId: isRace(event.id, office.id, raceId) ? raceId : null,
    geographyView,
    geographyArea: known ? area : null,
    layout: layoutFor(event.id, layout),
    shade: SHADES.includes(shade) ? shade : 'result',
  };
}

const geography = (state) => ({ view: state.geographyView, area: state.geographyArea });
const keep = (state) => ({ layout: state.layout, shade: state.shade });

// Changing office always drops the selected race, the zoom and the shading: they belong to one office.
export const withOffice = (state, officeId) => withEvent(state.event, officeId, null, { layout: state.layout });
export const withRace = (state, raceId) => withEvent(state.event, state.office, raceId, { ...geography(state), ...keep(state) });
export const withGeography = (state, change) => withEvent(state.event, state.office, state.raceId, { ...geography(state), ...keep(state), ...change });
export const withShade = (state, shade) => withEvent(state.event, state.office, state.raceId, { ...geography(state), layout: state.layout, shade });

export function parseState(search) {
  const params = new URLSearchParams(search);
  return withEvent(params.get('event'), params.get('office'), params.get('race'), {
    view: params.get('geo') === 'blocks' ? 'schematic' : null,
    area: params.get('area'),
    layout: params.get('layout'),
    shade: params.get('shade'),
  });
}

export function serializeState(state) {
  if (!state.event) return '';
  const params = new URLSearchParams({ event: state.event, office: state.office });
  if (state.raceId) params.set('race', state.raceId);
  if (state.geographyArea) params.set('area', state.geographyArea);
  if (state.geographyView === 'schematic' && geographyFor(state.event, state.office)) params.set('geo', 'blocks');
  if (state.layout === 'v2' && !CHART_DEFAULT.has(state.event)) params.set('layout', 'v2');
  if (state.layout === 'classic') params.set('layout', 'classic');
  if (state.layout === 'v2' && state.shade !== 'result') params.set('shade', state.shade);
  return `?${params}`;
}

// The Victorian Council is drawn region by region (8 regions of 5 seats). Other multi-member houses keep the
// current layout.
const BY_REGION = new Set(['vic-2026/council']);
/** Whether the chart layout draws this office region by region rather than seat by seat. */
export const visualByRegion = (state) => BY_REGION.has(`${state?.event}/${state?.office}`);

/** Whether the chart layout could ever show here: layout=v2 and an office whose every seat is a single-member
    district, or the Victorian Council. */
export function visualPossible(state) {
  const seats = state?.layout === 'v2' && officeById(eventById(state.event), state.office) ? seatCatalogue(state.event, state.office) : [];
  return seats.length > 0 && (visualByRegion(state) || seats.every((seat) => !seat.placeholder && !seat.feature));
}

/** The chart layout shows only for layout=v2, a single-seat office (or the Victorian Council) and a snapshot
    that carries its comparison. */
export function visualEnabled(state, snapshot) {
  if (!visualPossible(state) || !snapshot?.comparison?.offices?.[state.office]) return false;
  const races = (snapshot.races || []).filter((race) => race.office === state.office);
  return races.length > 0 && (visualByRegion(state) || races.every((race) => (race.positions ?? race.seatIds.length) === 1));
}
