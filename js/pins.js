/* ============================================================
   pins.js — A personal 4-digit PIN per participant, so nobody
   saves picks in someone else's name.

   The PIN is never stored: the participant doc keeps a SHA-256 hash
   of it (salted with the participant id) in `pinHash`. The first save
   sets the PIN; every save after that asks for it, except on a device
   where it was already entered (kept in localStorage). An admin can
   reset it, and the next save sets a new one.

   This stops friends picking for each other through the app. It is not
   real security: the database rules are what would stop someone writing
   to Firestore directly.
   ============================================================ */
import { UI } from './ui.js';

const fb = () => import('./firebase.js');
const deviceKey = pid => 'sfl:pin:' + pid;

export async function hashPin(pid, pin) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`sfl-pin:${pid}:${pin}`));
  return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const validPin = pin => /^\d{4}$/.test(pin);

const ME_KEY = 'sfl:me';
const remember = (pid, hash) => {
  try { localStorage.setItem(deviceKey(pid), hash); localStorage.setItem(ME_KEY, pid); } catch { /* private mode */ }
};
const remembered = pid => { try { return localStorage.getItem(deviceKey(pid)); } catch { return null; } };

/** Who uses this device: the last participant whose PIN was set or entered here. */
export const Me = {
  id() { try { return localStorage.getItem(ME_KEY); } catch { return null; } },
  clear() { try { localStorage.removeItem(ME_KEY); } catch { /* private mode */ } }
};

export const Pins = {
  /**
   * This device has the participant's current PIN (it was set or typed here,
   * and not reset since). `participant` comes from the snapshot, with pinHash.
   */
  isMine(participant) {
    return !!participant?.pinHash && remembered(participant.id) === participant.pinHash;
  },

  /** The stored hash, read fresh from Firestore (never from the cached snapshot). */
  async storedHash(pid) {
    const { db, doc, getDoc } = await fb();
    const snap = await getDoc(doc(db, 'participants', pid));
    return snap.exists() ? snap.data().pinHash || null : null;
  },

  async reset(pid) {
    const { db, doc, setDoc } = await fb();
    await setDoc(doc(db, 'participants', pid), { pinHash: null }, { merge: true });
  },

  /**
   * Resolves true once this person may save picks for `pid`: they set a PIN
   * (first time), typed the right one, or entered it on this device before.
   * Resolves false if they cancel.
   */
  async unlock(pid, name) {
    const stored = await this.storedHash(pid);

    if (!stored) {
      const pin = await UI.pinDialog({
        title: 'Choose your PIN',
        message: `Pick a 4-digit PIN for ${name}. You'll need it to change your picks, so nobody else can pick for you.`,
        confirm: true,
        check: async (a, b) => (!validPin(a) ? 'The PIN is 4 digits' : a !== b ? "The two PINs don't match" : null)
      });
      if (pin === null) return false;
      const hash = await hashPin(pid, pin);
      const { db, doc, setDoc } = await fb();
      await setDoc(doc(db, 'participants', pid), { pinHash: hash }, { merge: true });
      remember(pid, hash);
      UI.toast('🔑 PIN set');
      return true;
    }

    if (remembered(pid) === stored) { remember(pid, stored); return true; }

    const pin = await UI.pinDialog({
      title: `${name}'s PIN`,
      message: 'Enter your 4-digit PIN to save these picks. Forgot it? Ask the admin to reset it.',
      check: async a => (await hashPin(pid, a)) === stored ? null : 'Wrong PIN'
    });
    if (pin === null) return false;
    remember(pid, stored);
    return true;
  }
};
