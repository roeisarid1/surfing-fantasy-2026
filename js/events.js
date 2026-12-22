/* ============================================================
   events.js — Admin edits of season events.
   Each event: { id, name, date, order,
     type:      "competition" | "season"
     status:    WSL's own schedule word: "over" | "live" | "on" | "standby"
                | "upcoming" | "canceled" (written by scripts/scrape-wsl.js)
     completed: boolean (true only when status is "over" AND results exist)
     picksCloseAt: optional ISO time — overrides when picks close (picks.js)
     season:   year (Firestore edits only; 2026-era edits have none)
     men: [{rank,name,country}], women: [...] }
   Reading (season JSON merged with Firestore edits) lives in data.js.
   ============================================================ */
import { Data } from './data.js';

const fb = () => import('./firebase.js');

export const Events = {
  /** `season` tags the edit, so it only ever applies to that season's calendar. */
  async save(year, id, data) {
    const { adminDb: db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'events', id), { ...data, season: year });
    Data.invalidate();
  },

  async remove(id) {
    const { adminDb: db, doc, deleteDoc } = await fb();
    await deleteDoc(doc(db, 'events', id));
    Data.invalidate();
  }
};
