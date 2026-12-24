/* ============================================================
   pins.js — Who is who: a personal 4-digit PIN per participant,
   and the admin's password. Both are real Firebase Auth sign-ins,
   so the database rules (firestore.rules) can check them: nobody
   saves picks in someone else's name or sees picks before they
   close, not even from the browser's developer tools.

   A participant's account is  p<id>-<pinVersion>@players.<domain>
   with the password  sfl-<PIN>-<id>. No email is ever sent: the
   address is just a name for the account. Resetting a PIN (admin)
   bumps pinVersion, which points the participant at a new, empty
   account; the next PIN set creates it.

   Sessions persist on the device (Firebase keeps them), so a PIN is
   asked once per device, not on every save.
   ============================================================ */
import { UI } from './ui.js';

const fb = () => import('./firebase.js');

export const DOMAIN = 'sfl.example.com';
export const ADMIN_EMAIL = `admin@${DOMAIN}`;
export const playerEmail = (pid, version = 0) => `p${pid}-${version || 0}@players.${DOMAIN}`;
export const playerPassword = (pid, pin) => `sfl-${pin}-${pid}`;
export const validPin = pin => /^\d{4}$/.test(pin);

/** The participant id an account belongs to, or null. */
export function pidOf(email) {
  const m = /^p(.+)-\d+@players\./.exec(email || '');
  return m ? m[1] : null;
}

const ME_KEY = 'sfl:me';
const setMe = pid => { try { pid ? localStorage.setItem(ME_KEY, pid) : localStorage.removeItem(ME_KEY); } catch { /* private mode */ } };

/** Who uses this device — a hint for the dashboard; the real check is the session. */
export const Me = {
  id() { try { return localStorage.getItem(ME_KEY); } catch { return null; } },
  async clear() {
    setMe(null);
    const { auth, signOut } = await fb();
    await signOut(auth);
  }
};

function authError(e) {
  const code = e?.code || '';
  if (code.includes('too-many-requests')) return 'Too many tries. Wait a few minutes and try again.';
  if (code.includes('network')) return 'No connection. Try again.';
  if (code.includes('operation-not-allowed') || code.includes('configuration-not-found')) return 'PINs are not switched on yet. Ask the admin.';
  return null;
}

/** The participant doc straight from the database (pinVersion, hasPin). */
async function freshParticipant(pid) {
  const { db, doc, getDoc } = await fb();
  const snap = await getDoc(doc(db, 'participants', pid));
  return snap.exists() ? { id: pid, ...snap.data() } : null;
}

export const Pins = {
  /** Signed in on this device as this participant (their current PIN)? */
  async isSignedInAs(participant) {
    const { auth } = await fb();
    await auth.authStateReady();
    const u = auth.currentUser;
    return !!u && u.email === playerEmail(participant.id, participant.pinVersion);
  },

  /**
   * Resolves true once this device may act for the participant: they set a PIN
   * (first time), typed the right one, or are already signed in here.
   * Resolves false if they cancel.
   */
  async unlock(participantOrId, name) {
    const pid = typeof participantOrId === 'string' ? participantOrId : participantOrId.id;
    const p = await freshParticipant(pid);
    if (!p) throw new Error('Participant not found');
    if (await this.isSignedInAs(p)) { setMe(pid); return true; }

    const { auth, db, doc, setDoc, signInWithEmailAndPassword, createUserWithEmailAndPassword } = await fb();
    const email = playerEmail(pid, p.pinVersion);
    const who = name || p.name;

    if (!p.hasPin) {
      const pin = await UI.pinDialog({
        title: 'Choose your PIN',
        message: `Pick a 4-digit PIN for ${who}, so nobody else can pick for you. You type it once on each phone or computer; after that this device remembers you and won't ask again.`,
        confirm: true,
        check: async (a, b) => {
          if (!validPin(a)) return 'The PIN is 4 digits';
          if (a !== b) return "The two PINs don't match";
          try {
            await createUserWithEmailAndPassword(auth, email, playerPassword(pid, a));
          } catch (e) {
            if (!String(e?.code).includes('email-already-in-use')) return authError(e) || "Couldn't set the PIN. Try again.";
            // The account exists (an earlier attempt stopped half way): the same PIN signs in.
            try { await signInWithEmailAndPassword(auth, email, playerPassword(pid, a)); }
            catch (e2) { return authError(e2) || 'This name already has a PIN. Ask the admin to reset it.'; }
          }
          return null;
        }
      });
      if (pin === null) return false;
      await setDoc(doc(db, 'participants', pid), { hasPin: true }, { merge: true });
      setMe(pid);
      UI.toast('🔑 PIN set');
      return true;
    }

    const pin = await UI.pinDialog({
      title: `${who}'s PIN`,
      message: 'Enter your 4-digit PIN. This device will remember you after this. Forgot it? Ask the admin to reset it.',
      check: async a => {
        if (!validPin(a)) return 'The PIN is 4 digits';
        try { await signInWithEmailAndPassword(auth, email, playerPassword(pid, a)); return null; }
        catch (e) { return authError(e) || 'Wrong PIN'; }
      }
    });
    if (pin === null) return false;
    setMe(pid);
    return true;
  },

  /** The signed-in participant picks a new PIN. */
  async change(participant) {
    if (!(await this.isSignedInAs(participant))) throw new Error('Enter your PIN first');
    const { auth, updatePassword } = await fb();
    const pin = await UI.pinDialog({
      title: 'Change your PIN',
      message: 'Pick a new 4-digit PIN.',
      confirm: true,
      check: async (a, b) => {
        if (!validPin(a)) return 'The PIN is 4 digits';
        if (a !== b) return "The two PINs don't match";
        try { await updatePassword(auth.currentUser, playerPassword(participant.id, a)); return null; }
        catch (e) {
          if (String(e?.code).includes('requires-recent-login')) return 'For safety, sign in again: tap "Not you?" on the home page, then enter your current PIN.';
          return authError(e) || "Couldn't change the PIN. Try again.";
        }
      }
    });
    if (pin !== null) UI.toast('🔑 PIN changed');
  },

  /* ---------- Admin ---------- */

  /** Admin: forget the PIN. The participant (or the admin) sets a new one. */
  async reset(participant) {
    const { adminDb, doc, setDoc } = await fb();
    await setDoc(doc(adminDb, 'participants', participant.id),
      { pinVersion: (participant.pinVersion || 0) + 1, hasPin: false }, { merge: true });
  },

  /** Admin: set a participant's PIN for them (then tell them privately). */
  async setFor(participant, pin) {
    if (!validPin(pin)) throw new Error('The PIN is 4 digits');
    const { adminDb, doc, setDoc, scratchAuth, createUserWithEmailAndPassword, signOut } = await fb();
    let version = participant.pinVersion || 0;
    // An existing PIN can't be overwritten from here: start a fresh account.
    if (participant.hasPin) version += 1;
    const tmp = scratchAuth();
    try {
      try {
        await createUserWithEmailAndPassword(tmp, playerEmail(participant.id, version), playerPassword(participant.id, pin));
      } catch (e) {
        if (!String(e?.code).includes('email-already-in-use')) throw new Error(authError(e) || e.message);
        version += 1;   // left over from an earlier attempt: skip it
        await createUserWithEmailAndPassword(tmp, playerEmail(participant.id, version), playerPassword(participant.id, pin));
      }
    } finally {
      signOut(tmp).catch(() => {});
    }
    await setDoc(doc(adminDb, 'participants', participant.id), { pinVersion: version, hasPin: true }, { merge: true });
  },

  async adminSignedIn() {
    const { adminAuth } = await fb();
    await adminAuth.authStateReady();
    return adminAuth.currentUser?.email === ADMIN_EMAIL;
  },

  /** Admin sign-in; resolves with an error message, or null when signed in. */
  async adminSignIn(password) {
    const { adminAuth, signInWithEmailAndPassword } = await fb();
    try { await signInWithEmailAndPassword(adminAuth, ADMIN_EMAIL, password); return null; }
    catch (e) { return authError(e) || 'Incorrect password'; }
  },

  async adminSignOut() {
    const { adminAuth, signOut } = await fb();
    await signOut(adminAuth);
  }
};
