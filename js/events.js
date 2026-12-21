/* ============================================================
   events.js — Admin edits of season events.
   Each event: { id, name, date, order,
     type:      "competition" | "season"
     status:    WSL's own schedule word: "over" | "live" | "on" | "standby"
                | "upcoming" | "canceled" (written by scripts/scrape-wsl.js)
     completed: boolean (true only when status is "over" AND results exist)
     men: [{rank,name,country}], women: [...] }
   Reading (season JSON merged with Firestore edits) lives in data.js.
   ============================================================ */
import { Data } from './data.js';

const fb = () => import('./firebase.js');

export const Events = {
  async save(id, data) {
    const { db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'events', id), data);
    Data.invalidate();
  },

  async remove(id) {
    const { db, doc, deleteDoc } = await fb();
    await deleteDoc(doc(db, 'events', id));
    Data.invalidate();
  }
};
