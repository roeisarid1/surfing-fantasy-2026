/* ============================================================
   storage.js — The admin flags: this tab is in Admin (sessionStorage),
   and this device is the admin's (localStorage).
   All app data now lives in Firestore.
   ============================================================ */
export const Storage = {
  isAdmin() {
    return !!sessionStorage.getItem('_sa');
  },
  setAdmin() {
    sessionStorage.setItem('_sa', '1');
  },
  clearAdmin() {
    sessionStorage.removeItem('_sa');
  },

  // "The admin signs in on this device": lets any page on it keep the
  // database's picks deadlines in step with the schedule (see app.js).
  // Only a hint: publishing still needs the admin's Firebase session.
  isAdminDevice() {
    try { return localStorage.getItem('sfl:admin-device') === '1'; } catch { return false; }
  },
  setAdminDevice(on) {
    try { on ? localStorage.setItem('sfl:admin-device', '1') : localStorage.removeItem('sfl:admin-device'); } catch { /* private mode */ }
  }
};
