/* ============================================================
   scoring.js — Pure deterministic scoring functions.
   ============================================================ */
export const Scoring = {

  // Per-event scores: matrix[predictedRank-1][diff]  diff = 0 (exact), 1, 2, 3+
  EVENT_MEN_SCORES: [
    [10, 7, 5, 3],  // predicted 1st
    [ 8, 5, 3, 2],  // predicted 2nd
    [ 7, 4, 2, 1],  // predicted 3rd
    [ 6, 3, 1, 1],  // predicted 4th
    [ 5, 2, 1, 1],  // predicted 5th
  ],

  EVENT_WOMEN_SCORES: [
    [8, 5, 3],  // predicted 1st
    [6, 3, 2],  // predicted 2nd
    [5, 2, 1],  // predicted 3rd
  ],

  // Season bonus: same decay ratios as per-event, higher exact values
  SEASON_MEN_SCORES: [
    [40, 28, 20, 8],  // predicted 1st
    [32, 20, 12, 4],  // predicted 2nd
    [28, 16,  8, 4],  // predicted 3rd
    [24, 12,  4, 0],  // predicted 4th
    [20,  8,  4, 0],  // predicted 5th
  ],

  SEASON_WOMEN_SCORES: [
    [32, 20, 12],  // predicted 1st
    [24, 12,  4],  // predicted 2nd
    [20,  8,  0],  // predicted 3rd
  ],

  // Converts a raw WSL result rank into the scoring tier used for diff calculation.
  // Men:   1→1, 2→2, 3-4→3, 5-8→5, 9+→null (outside)
  // Women: 1→1, 2→2, 3-4→3, 5+→null (outside)
  _wslTier(actualRank, topN) {
    if (actualRank === 1) return 1;
    if (actualRank === 2) return 2;
    if (actualRank === 3 || actualRank === 4) return 3;
    if (topN === 5 && actualRank >= 5 && actualRank <= 8) return 5;
    return null;
  },

  _scorePick(predictedRank, surferName, results, topN, scoreMatrix, isSeason) {
    // For per-event we normalize the *predicted* position to its WSL tier too, so a
    // pick's target lines up with how the actual result gets tiered. WSL has no
    // unique 4th — #3/#4 collapse into the semifinal tier (3) — so predicting a
    // surfer 4th is treated exactly like predicting them 3rd. Otherwise a correct
    // "4th" pick could never reach an exact match. Season bonus keeps raw, unique ranks.
    const predScoringRank = isSeason ? predictedRank : this._wslTier(predictedRank, topN);
    const rowScores = scoreMatrix[predScoringRank - 1];
    const maxPoints = rowScores[0];
    // Anything but a name (bad data written around the app) scores nothing.
    if (typeof surferName !== 'string' || !surferName.trim()) return { points: 0, actualRank: null, maxPoints };

    const actual = results.find(
      s => s.name.trim().toLowerCase() === surferName.trim().toLowerCase()
    );
    const actualRank = actual ? actual.rank : null;
    if (!actualRank) return { points: 0, actualRank, maxPoints };

    // For per-event: normalize actual rank to WSL scoring tier before computing diff.
    // For season bonus: use raw rank with a simple topN cut-off (rankings are unique).
    const scoringRank = isSeason
      ? (actualRank <= topN ? actualRank : null)
      : this._wslTier(actualRank, topN);

    if (!scoringRank) return { points: 0, actualRank, maxPoints };

    const diff   = Math.abs(predScoringRank - scoringRank);
    const points = rowScores[Math.min(diff, rowScores.length - 1)] || 0;
    return { points, actualRank, maxPoints };
  },

  scoreParticipantForEvent(predictions, eventData) {
    if (!predictions || !eventData) return { total: 0, men: [], women: [] };
    const isSeason    = eventData.type === 'season';
    const menMatrix   = isSeason ? this.SEASON_MEN_SCORES   : this.EVENT_MEN_SCORES;
    const womenMatrix = isSeason ? this.SEASON_WOMEN_SCORES : this.EVENT_WOMEN_SCORES;

    let total = 0;
    const men   = [];
    const women = [];

    // The same surfer twice in one list scores once (the first slot).
    const seen = new Set();
    const once = (prefix, name) => {
      if (typeof name !== 'string') return null;
      const key = prefix + ':' + name.trim().toLowerCase();
      if (seen.has(key)) return null;
      seen.add(key);
      return name;
    };

    (predictions.men || []).forEach((name, i) => {
      const predictedRank = i + 1;
      const { points, actualRank, maxPoints } = this._scorePick(predictedRank, once('men', name), eventData.men || [], 5, menMatrix, isSeason);
      total += points;
      men.push({ predictedRank, name, points, actualRank, maxPoints });
    });

    (predictions.women || []).forEach((name, i) => {
      const predictedRank = i + 1;
      const { points, actualRank, maxPoints } = this._scorePick(predictedRank, once('women', name), eventData.women || [], 3, womenMatrix, isSeason);
      total += points;
      women.push({ predictedRank, name, points, actualRank, maxPoints });
    });

    return { total, men, women };
  },

  /**
   * picksOf: (participantId, event) → picks | null  (see Picks.resolver), or —
   * for one set of picks all season — a { participantId: picks } map.
   * hasPicks: (participantId) → boolean; defaults to "picks for some event".
   */
  buildCumulativeLeaderboard(participants, picksOf, events, hasPicks) {
    if (typeof picksOf !== 'function') {
      const map = picksOf || {};
      picksOf = pid => map[pid] || null;
      hasPicks = hasPicks || (pid => !!map[pid]);
    }
    const completedEvents = events.filter(e => e.completed);

    const rows = participants.map(p => {
      const eventScores = completedEvents.map(event => {
        const picks = picksOf(p.id, event);
        const score = this.scoreParticipantForEvent(picks, event);
        if (picks?.carriedFrom) score.carriedFrom = picks.carriedFrom;
        return { event, score, picked: !!picks };
      });
      const total = eventScores.reduce((sum, es) => sum + es.score.total, 0);
      const has = hasPicks ? hasPicks(p.id) : eventScores.some(es => es.picked);
      return { participant: p, total, eventScores, hasPredictions: has };
    });

    // Ties keep a stable, readable order (alphabetical) and share a rank.
    rows.sort((a, b) => b.total - a.total || a.participant.name.localeCompare(b.participant.name));

    let displayRank = 1;
    rows.forEach((row, i) => {
      if (i > 0 && rows[i].total < rows[i - 1].total) displayRank = i + 1;
      row.displayRank = displayRank;
    });

    return rows;
  },

  /** The season is over once its World Rankings bonus has been scored. */
  isSeasonComplete(events) {
    return events.some(e => e.type === 'season' && e.completed);
  },

  /**
   * Cumulative points after each completed event, for the "season race".
   * Returns { events: [event…], series: [{ participant, points: [n…], cumulative: [n…], ranks: [n…] }] }
   * — one entry per completed event, in season order. Only participants with picks.
   */
  buildSeasonRace(leaderboard) {
    const scored = leaderboard.filter(r => r.hasPredictions);
    if (scored.length === 0) return { events: [], series: [] };
    const events = scored[0].eventScores.map(es => es.event);

    const series = scored.map(row => {
      let run = 0;
      const points = row.eventScores.map(es => es.score.total);
      const cumulative = points.map(p => (run += p));
      return { participant: row.participant, points, cumulative, ranks: [] };
    });

    events.forEach((_, i) => {
      const sorted = [...series].sort((a, b) => b.cumulative[i] - a.cumulative[i]);
      let rank = 1;
      sorted.forEach((s, j) => {
        if (j > 0 && s.cumulative[i] < sorted[j - 1].cumulative[i]) rank = j + 1;
        s.ranks[i] = rank;
      });
    });

    return { events, series };
  },

  /**
   * Headline facts for the season recap. Pure: derived from the leaderboard
   * and the events only.
   */
  buildSeasonSummary(leaderboard, events) {
    const scored = leaderboard.filter(r => r.hasPredictions);
    if (scored.length === 0) return null;

    const bonus = events.find(e => e.type === 'season' && e.completed) || null;

    // Best single competition (the bonus is a different scale, so it's excluded).
    let bestEvent = null;
    for (const row of scored) {
      for (const { event, score } of row.eventScores) {
        if (event.type === 'season') continue;
        if (!bestEvent || score.total > bestEvent.points) {
          bestEvent = { participant: row.participant, event, points: score.total };
        }
      }
    }

    // Most competition wins (top score of an event, ties count for everyone tied).
    const wins = new Map(scored.map(r => [r.participant.id, 0]));
    const comps = scored[0].eventScores.filter(es => es.event.type !== 'season').map(es => es.event.id);
    for (const eid of comps) {
      const totals = scored.map(r => ({ id: r.participant.id, t: r.eventScores.find(es => es.event.id === eid).score.total }));
      const top = Math.max(...totals.map(x => x.t));
      totals.filter(x => x.t === top).forEach(x => wins.set(x.id, wins.get(x.id) + 1));
    }
    const mostWinsCount = Math.max(...wins.values());
    const mostWins = scored.filter(r => wins.get(r.participant.id) === mostWinsCount).map(r => r.participant);

    const bonusScores = bonus
      ? scored.map(r => ({ participant: r.participant, points: r.eventScores.find(es => es.event.id === bonus.id)?.score.total || 0 }))
          .sort((a, b) => b.points - a.points)
      : [];

    return {
      champion: scored[0],
      podium: scored.slice(0, 3),
      margin: scored.length > 1 ? scored[0].total - scored[1].total : null,
      bestEvent,
      mostWins: { participants: mostWins, count: mostWinsCount, of: comps.length },
      bonus,
      bonusWinner: bonusScores[0] || null,
      worldChamps: bonus
        ? { men: (bonus.men || []).find(s => s.rank === 1) || null, women: (bonus.women || []).find(s => s.rank === 1) || null }
        : null
    };
  },

  classify(points, maxPoints) {
    if (points === 0) return 'zero';
    if (points === maxPoints) return 'full';
    return 'partial';
  }
};
