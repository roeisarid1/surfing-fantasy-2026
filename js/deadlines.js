/* ============================================================
   deadlines.js — The deadlines the database enforces.

   firestore.rules can't read the season JSON, so each event's picks
   deadline is published as deadlines/<year>__<eventId> { closesAt }.
   Saving picks is allowed only before it, and others' picks are
   readable only after it. The admin page publishes them (and again
   after any event edit); the times come from picks.js, the same
   function the app uses to show "Picks close …".
   ============================================================ */
import { Picks } from './picks.js';

const fb = () => import('./firebase.js');

export const Deadlines = {
  id: (year, eventId) => `${year}__${eventId}`,

  /** { id → ms } for every event that takes picks and has a known date. */
  wanted(year, events) {
    const out = {};
    for (const ev of events) {
      if (ev.status === 'canceled') continue;
      const t = Picks.closesAt(ev, events);
      if (t !== null) out[this.id(year, ev.id)] = t;
    }
    return out;
  },

  /** Published deadlines of the season: { id → ms }. */
  async published(year) {
    const { adminDb, collection, getDocs, query, where } = await fb();
    const snap = await getDocs(query(collection(adminDb, 'deadlines'), where('season', '==', year)));
    const out = {};
    snap.forEach(d => { out[d.id] = d.data().closesAt?.toMillis?.() ?? null; });
    return out;
  },

  /** Admin: publish what changed. Resolves with the number of deadlines written. */
  async sync(year, events) {
    const { adminDb, doc, writeBatch, Timestamp } = await fb();
    const want = this.wanted(year, events);
    const have = await this.published(year);
    const batch = writeBatch(adminDb);
    let n = 0;
    for (const [id, ms] of Object.entries(want)) {
      if (have[id] === ms) continue;
      batch.set(doc(adminDb, 'deadlines', id), { season: year, eventId: id.slice(String(year).length + 2), closesAt: Timestamp.fromMillis(ms) });
      n++;
    }
    if (n) await batch.commit();
    return n;
  }
};
