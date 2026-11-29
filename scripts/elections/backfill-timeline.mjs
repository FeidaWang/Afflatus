#!/usr/bin/env node
/* Build the whole timeline.json from a local snapshot store.
     node scripts/elections/backfill-timeline.mjs <store-dir> [--write]
   Without --write it only prints the entry count and byte size. --write replaces the
   public file and needs the same credentials as the publisher (VEC_PUBLIC_RESULTS=1 and
   the writer storage settings). */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { seatCatalogue } from '../../src/lib/electionCatalogue.js';
import { timelineDocument, timelineEntry, validTimeline } from './timeline.mjs';
import { publicFeedOpen, publicStorage, validPublicDocument, MAX_PUBLIC_BYTES, VEC_EVENT } from './vec-public-store.mjs';

const { values, positionals } = parseArgs({ options: { write: { type: 'boolean' } }, allowPositionals: true });
if (positionals.length !== 1) {
  console.error('Usage: backfill-timeline.mjs <store-dir> [--write]');
  process.exit(2);
}
const [store] = positionals;
const readLocal = async (name) => {
  const bytes = await readFile(join(store, VEC_EVENT, name));
  if (bytes.length > MAX_PUBLIC_BYTES) throw new Error(`${name} exceeds the size limit`);
  const data = JSON.parse(bytes.toString('utf8'));
  if (!validPublicDocument(name, data)) throw new Error(`Invalid local document ${name}`);
  return data;
};

const { history } = await readLocal('latest.json');
const seats = seatCatalogue(VEC_EVENT, 'assembly');
const entries = [];
for (const { snapshotId } of history) entries.push(timelineEntry(await readLocal(`snapshots/${snapshotId}.json`), 'assembly', seats));
const doc = timelineDocument(entries);
if (!validTimeline(doc)) throw new Error('The generated timeline is invalid');
const body = JSON.stringify(doc);
console.log(`${entries.length} entries, ${Buffer.byteLength(body)} bytes (history has ${history.length} snapshots)`);

if (values.write) {
  if (!publicFeedOpen(process.env)) throw new Error('VEC public publication is disabled');
  const storage = publicStorage(process.env, { write: true });
  const current = await storage.get(`${VEC_EVENT}/timeline.json`, { maxBytes: MAX_PUBLIC_BYTES }).catch((error) => {
    if (error.kind === 'gone') return null;
    throw error;
  });
  const condition = current ? { 'If-Match': current.etag } : { 'If-None-Match': '*' };
  if (!await storage.put(`${VEC_EVENT}/timeline.json`, body, condition)) throw new Error('The public timeline changed; retry');
  console.log('Written.');
}
