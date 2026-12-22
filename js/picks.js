/* ============================================================
   picks.js — Per-event picks: when they close, which picks count.
   Pure functions (no DOM, no network) so the rules are testable.

   Firestore: collection "predictions", one doc per
     <year>__<eventId>__<participantId>
     { season, eventId, participantId, men: [5], women: [3],
       createdAt, updatedAt (server timestamp) }
   Docs without a "season" field are the 2026 'classic' picks
   (doc id = participant id) and are read as such.
   ============================================================ */
import { SEASON_BONUS_ID } from './seasons.js';

const HOUR = 60 * 60 * 1000;

/** Picks close 12h before the waiting period's first day (00:00 UTC). That's
 *  before the earliest possible first call anywhere (Australia, UTC+10/11). */
export const CLOSE_BEFORE_MS = 12 * HOUR;

const byOrder = (a, b) => (a.order || 0) - (b.order || 0);

export const Picks = {
  docId(year, eventId, participantId) {
    return `${year}__${eventId}__${participantId}`;
  },

  /** Competitions that will (or did) run, in calendar order. */
  competitions(events) {
    return events.filter(e => e.type !== 'season' && e.status !== 'canceled').sort(byOrder);
  },

  /** WSL has called the first heat (or the event is finished / called off). */
  started(event) {
    return !!event.completed || (!!event.status && event.status !== 'upcoming');
  },

  /** When picks for this event close (ms), or null when the date isn't known yet. */
  closesAt(event, events) {
    if (event.picksCloseAt) {
      const t = Date.parse(event.picksCloseAt);
      if (!isNaN(t)) return t;
    }
    if (event.type === 'season') {
      const first = this.competitions(events)[0];
      return first ? this.closesAt(first, events) : null;
    }
    if (!event.date) return null;
    const start = Date.parse(event.date + 'T00:00:00Z');
    return isNaN(start) ? null : start - CLOSE_BEFORE_MS;
  },

  isOpen(event, events, now = Date.now()) {
    if (event.type === 'season') {
      if (event.completed) return false;
      const first = this.competitions(events)[0];
      if (first && this.started(first)) return false;
    } else if (this.started(event)) {
      return false;
    }
    const t = this.closesAt(event, events);
    return t === null || now < t;
  },

  /** Events still taking picks, soonest deadline first (season picks before the first event). */
  openEvents(events, now = Date.now()) {
    const far = Number.MAX_SAFE_INTEGER;
    return events
      .filter(e => this.isOpen(e, events, now))
      .sort((a, b) =>
        (this.closesAt(a, events) ?? far) - (this.closesAt(b, events) ?? far) ||
        (a.type === 'season' ? -1 : b.type === 'season' ? 1 : byOrder(a, b)));
  },

  /** Saved before the deadline? (updatedAt is a server timestamp.) */
  inTime(doc, event, events) {
    if (!doc) return false;
    const close = this.closesAt(event, events);
    if (close === null || !doc.updatedAt) return true;
    return Date.parse(doc.updatedAt) <= close;
  },

  /**
   * picksOf(participantId, event) → { men, women, carriedFrom? } | null
   * — the picks that count for that participant in that event.
   */
  resolver(snap) {
    if (snap.season.format !== 'per-event') {
      return pid => snap.predictions[pid] || null;
    }
    const byEvent = snap.picks || {};
    const events = snap.events;
    const comps = this.competitions(events);
    const bonus = events.find(e => e.id === SEASON_BONUS_ID);
    // Hidden entries (picks not readable yet) never count.
    const own = (pid, ev) => {
      const d = byEvent[ev.id]?.[pid];
      return d && Array.isArray(d.men) && this.inTime(d, ev, events) ? d : null;
    };

    return (pid, event) => {
      const mine = own(pid, event);
      if (mine || event.type === 'season' || !snap.season.carryOver) return mine;
      // Forgot to pick: the latest earlier picks carry over, then the season picks.
      const earlier = comps.filter(e => (e.order || 0) < (event.order || 0)).reverse();
      for (const ev of earlier) {
        const d = own(pid, ev);
        if (d) return { ...d, carriedFrom: ev };
      }
      const s = bonus && own(pid, bonus);
      return s ? { ...s, carriedFrom: bonus } : null;
    };
  },

  /** Has this participant made any picks that count this season? */
  hasAny(snap, pid) {
    if (snap.season.format !== 'per-event') return !!snap.predictions[pid];
    return snap.events.some(ev => this.inTime(snap.picks?.[ev.id]?.[pid], ev, snap.events));
  }
};
