/* ============================================================
   participants.js — Participants & predictions.
   Reads come from data.js (fast REST + cache); writes load the
   Firebase SDK on demand, so pages that only show data never pay for it.
   Collections: "participants", "predictions"
   ============================================================ */
import { Data } from './data.js';
import { Picks } from './picks.js';

const fb = () => import('./firebase.js');

export const Participants = {

  LOCK_MS: 60 * 60 * 1000,

  async add(name) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { db, doc, setDoc } = await fb();
    const id = Date.now().toString();
    const p = { id, name: trimmed, createdAt: new Date().toISOString() };
    await setDoc(doc(db, 'participants', id), p);
    Data.invalidate();
    return p;
  },

  async update(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'participants', id), { name: trimmed }, { merge: true });
    Data.invalidate();
  },

  /** Removes the participant and every pick they ever made (all seasons). */
  async delete(id) {
    const { db, doc, deleteDoc, collection, getDocs, query, where } = await fb();
    const perEvent = await getDocs(query(collection(db, 'predictions'), where('participantId', '==', id)));
    await Promise.all(perEvent.docs.map(d => deleteDoc(d.ref)));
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
    const { db, doc, getDoc, setDoc, serverTimestamp } = await fb();
    const ref = doc(db, 'predictions', Picks.docId(year, eventId, participantId));
    const snap = await getDoc(ref);
    const createdAt = snap.exists() && snap.data().createdAt ? snap.data().createdAt : new Date().toISOString();
    await setDoc(ref, { season: year, eventId, participantId, men, women, createdAt, updatedAt: serverTimestamp() });
    Data.invalidate();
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
