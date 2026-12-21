/* ============================================================
   participants.js — Participants & predictions.
   Reads come from data.js (fast REST + cache); writes load the
   Firebase SDK on demand, so pages that only show data never pay for it.
   Collections: "participants", "predictions"
   ============================================================ */
import { Data } from './data.js';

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

  async delete(id) {
    const { db, doc, deleteDoc } = await fb();
    await deleteDoc(doc(db, 'participants', id));
    await deleteDoc(doc(db, 'predictions', id));
    Data.invalidate();
  },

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
