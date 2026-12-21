/* ============================================================
   rankings.js — Admin overrides of the WSL rankings.
   Reading the rankings for display lives in data.js
   (Firestore override → scraped JSON). Firestore: "overrides/men|women".
   ============================================================ */
import { Data } from './data.js';

const fb = () => import('./firebase.js');

export const Rankings = {

  async setOverride(gender, data) {
    const { db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'overrides', gender), { updatedAt: new Date().toISOString(), data });
    Data.invalidate();
  },

  async clearOverride(gender) {
    const { db, doc, deleteDoc } = await fb();
    await deleteDoc(doc(db, 'overrides', gender));
    Data.invalidate();
  },

  async getOverride(gender) {
    const { db, doc, getDoc } = await fb();
    const snap = await getDoc(doc(db, 'overrides', gender));
    return snap.exists() ? snap.data() : null;
  }
};
