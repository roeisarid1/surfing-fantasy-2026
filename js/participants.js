/* ============================================================
   participants.js — Participants & predictions.
   Reads come from data.js (fast REST + cache); writes load the
   Firebase SDK on demand, so pages that only show data never pay for it.
   Collections: "participants", "predictions", "picked"
   Adding, renaming and removing people is the admin's (adminDb); saving
   picks is the participant's own session (db). firestore.rules enforces both.
   ============================================================ */
import { Data } from './data.js';
import { Picks } from './picks.js';

const fb = () => import('./firebase.js');

export const Participants = {

  LOCK_MS: 60 * 60 * 1000,

  async add(name) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { adminDb: db, doc, setDoc } = await fb();
    const id = Date.now().toString();
    const p = { id, name: trimmed, createdAt: new Date().toISOString() };
    await setDoc(doc(db, 'participants', id), p);
    Data.invalidate();
    return p;
  },

  async update(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { adminDb: db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'participants', id), { name: trimmed }, { merge: true });
    Data.invalidate();
  },

  /** Removes the participant and every pick they ever made (all seasons). */
  async delete(id) {
    const { adminDb: db, doc, deleteDoc, collection, getDocs, query, where } = await fb();
    for (const coll of ['predictions', 'picked']) {
      const docs = await getDocs(query(collection(db, coll), where('participantId', '==', id)));
      await Promise.all(docs.docs.map(d => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, 'predictions', id));
    await deleteDoc(doc(db, 'participants', id));
    Data.invalidate();
  },

  /**
   * Per-event picks (seasons with format 'per-event'). The caller checks the
   * deadline first (Picks.isOpen); updatedAt is the server's clock, so picks
   * saved after the deadline are ignored by scoring whatever the browser says.
   */
  async saveEventPicks(year, eventId, participantId, men, women) {
    const { db, doc, getDoc, writeBatch, serverTimestamp } = await fb();
    const id = Picks.docId(year, eventId, participantId);
    const ref = doc(db, 'predictions', id);
    const snap = await getDoc(ref);
    const createdAt = snap.exists() && snap.data().createdAt ? snap.data().createdAt : new Date().toISOString();
    // The picks stay private until the deadline; "picked" (no names in it) is
    // public, so everyone sees who has picked.
    const batch = writeBatch(db);
    batch.set(ref, { season: year, eventId, participantId, men, women, createdAt, updatedAt: serverTimestamp() });
    batch.set(doc(db, 'picked', id), { season: year, eventId, participantId, updatedAt: serverTimestamp() });
    try {
      await batch.commit();
    } catch (e) {
      if (String(e?.code).includes('permission-denied')) throw new Error('Not saved: picks have closed, or your PIN session ended. Reload and try again.');
      throw e;
    }
    Data.invalidate();
  },

  /** Remove this participant's picks for an event (theirs, before the deadline), as if they never picked. */
  async clearEventPicks(year, eventId, participantId) {
    const { db, doc, writeBatch } = await fb();
    const id = Picks.docId(year, eventId, participantId);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'predictions', id));
    batch.delete(doc(db, 'picked', id));
    try {
      await batch.commit();
    } catch (e) {
      if (String(e?.code).includes('permission-denied')) throw new Error('Not cleared: picks have closed, or your PIN session ended. Reload and try again.');
      throw e;
    }
    Data.invalidate();
  },

  /** This participant's own saved picks for an event (their session can read them before the deadline). */
  async ownEventPicks(year, eventId, participantId) {
    const { db, doc, getDoc } = await fb();
    const snap = await getDoc(doc(db, 'predictions', Picks.docId(year, eventId, participantId)));
    return snap.exists() ? snap.data() : null;
  },

  // 'classic' seasons (2026): one set of picks, editable for an hour.
  // First save sets submittedAt; later saves inside the lock window keep it.
  // Reads the stored doc straight from Firestore so the lock can't be reset
  // from a stale cache.
  async savePredictions(id, men, women) {
    const { db, doc, getDoc, setDoc } = await fb();
    const snap = await getDoc(doc(db, 'predictions', id));
    const existing = snap.exists() ? snap.data() : null;
    if (existing && this.isLocked(existing.submittedAt)) throw new Error('Picks are locked');
    const submittedAt = existing ? existing.submittedAt : new Date().toISOString();
    await setDoc(doc(db, 'predictions', id), { submittedAt, men, women });
    Data.invalidate();
    return { submittedAt, men, women };
  },

  isLocked(submittedAt) {
    if (!submittedAt) return false;
    return Date.now() - new Date(submittedAt).getTime() >= this.LOCK_MS;
  },

  msUntilLock(submittedAt) {
    if (!submittedAt) return 0;
    const elapsed = Date.now() - new Date(submittedAt).getTime();
    return Math.max(0, this.LOCK_MS - elapsed);
  }
};
