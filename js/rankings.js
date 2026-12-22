/* ============================================================
   rankings.js — Admin overrides of the WSL rankings.
   Reading the rankings for display lives in data.js
   (Firestore override → scraped JSON). Firestore: "overrides/men|women" for
   2026, "overrides/<year>-men|women" for later seasons.
   ============================================================ */
import { Data, overrideId } from './data.js';

const fb = () => import('./firebase.js');

export const Rankings = {

  async setOverride(year, gender, data) {
    const { adminDb: db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'overrides', overrideId(year, gender)), { updatedAt: new Date().toISOString(), data });
    Data.invalidate();
  },

  async clearOverride(year, gender) {
    const { adminDb: db, doc, deleteDoc } = await fb();
    await deleteDoc(doc(db, 'overrides', overrideId(year, gender)));
    Data.invalidate();
  },

  async getOverride(year, gender) {
    const { db, doc, getDoc } = await fb();
    const snap = await getDoc(doc(db, 'overrides', overrideId(year, gender)));
    return snap.exists() ? snap.data() : null;
  }
};
