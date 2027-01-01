// Study logic with no DOM access. Loaded as a plain script in the browser
// (so index.html works when double-clicked) and via require() in tests.
(function (root) {
  'use strict';

  const MINUTE = 60 * 1000;
  const DAY = 24 * 60 * MINUTE;

  // ---------- Turning notes into cards ----------

  const SEPARATOR = /\s+(?:=|->|→|-|–|—)\s+|:\s+|\?\s+/;
  const HEADERS = [
    ['front', 'back'], ['term', 'definition'], ['question', 'answer'], ['word', 'meaning'],
  ];

  function splitLine(line) {
    for (const strong of ['\t', '::']) {
      const at = line.indexOf(strong);
      if (at > 0) return pair(line.slice(0, at), line.slice(at + strong.length));
    }
    const match = SEPARATOR.exec(line);
    if (!match) return null;
    const keepsMark = match[0][0] === '?' ? 1 : 0;
    // "What is DNA? - a molecule": drop the dash left over after the question mark.
    const back = line.slice(match.index + match[0].length);
    return pair(
      line.slice(0, match.index + keepsMark),
      keepsMark ? back.replace(/^(?:=|->|→|-|–|—)\s+/, '') : back
    );
  }

  function pair(front, back) {
    front = front.trim();
    back = back.trim();
    return front && back ? { front, back } : null;
  }

  function blanks(line) {
    const pattern = /\{\{(.+?)\}\}/g;
    return [...line.matchAll(pattern)].map((target) => ({
      front: line.replace(pattern, (whole, word, at) => (at === target.index ? '_____' : word)),
      back: target[1].trim(),
    })).filter((card) => card.back);
  }

  // Returns the cards found, plus the lines that could not be understood.
  function parseNotes(text) {
    const cards = [];
    const skipped = [];
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((raw) => raw.trimEnd());

    for (let i = 0; i < lines.length; i++) {
      // Trim spaces only: a leading tab means an empty first column.
      const line = lines[i].trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '');
      if (!line || /^#{1,6}\s/.test(line)) continue;

      const question = /^q(?:uestion)?\s*[:.]\s*(.+)/i.exec(line);
      if (question) {
        const front = [question[1]];
        const back = [];
        let j = i + 1;
        for (; j < lines.length; j++) {
          const next = lines[j].trim();
          if (!next || /^q(?:uestion)?\s*[:.]/i.test(next)) break;
          const answer = /^a(?:nswer)?\s*[:.]\s*(.*)/i.exec(next);
          if (answer && !back.length) back.push(answer[1]);
          else (back.length ? back : front).push(next);
        }
        const card = pair(front.join('\n'), back.join('\n'));
        if (card) cards.push(card);
        else skipped.push(line);
        i = j - 1;
        continue;
      }

      if (/\{\{.+?\}\}/.test(line)) {
        cards.push(...blanks(line));
        continue;
      }

      const card = splitLine(line);
      if (card) {
        const isHeader = !cards.length && HEADERS.some(
          ([f, b]) => card.front.toLowerCase() === f && card.back.toLowerCase() === b);
        if (!isHeader) cards.push(card);
        continue;
      }

      // A question on its own line, answered on the next.
      if (line.endsWith('?') && lines[i + 1] && lines[i + 1].trim()) {
        cards.push({ front: line, back: lines[++i].trim() });
        continue;
      }
      skipped.push(line);
    }
    return { cards, skipped };
  }

  // First two columns of a CSV file as tab-separated lines for parseNotes.
  function csvToNotes(text) {
    const rows = [[]];
    let cell = '';
    let quoted = false;
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const firstLine = text.split('\n', 1)[0];
    const comma = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ',';
    const endCell = () => {
      rows[rows.length - 1].push(cell.replace(/\s+/g, ' ').trim());
      cell = '';
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === comma) endCell();
      else if (c === '\n') { endCell(); rows.push([]); }
      else cell += c;
    }
    endCell();
    return rows.filter((r) => r[0] || r[1]).map((r) => r[0] + '\t' + (r[1] || '')).join('\n');
  }

  // ---------- Checking typed answers ----------

  function normalize(text) {
    return text.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[‘’]/g, "'")
      .replace(/[.,](?!\d)/g, ' ') // keeps 3.5 distinct from 35
      .replace(/[!?;:"'“”()]/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/^(?:the|an?|to) (?=.)/, '');
  }

  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
      }
      row = next;
    }
    return row[b.length];
  }

  // 'right', 'close' (probably a typo: the learner decides) or 'wrong'.
  function checkAnswer(given, expected) {
    const typed = normalize(given);
    if (!typed) return 'wrong';
    const accepted = [expected, ...expected.split(/\s+\/\s+|\s+or\s+/)].map(normalize);
    if (accepted.includes(typed)) return 'right';
    const close = accepted.some((a) => a.length >= 5 && !/\d/.test(a) && distance(typed, a) <= 2);
    return close ? 'close' : 'wrong';
  }

  // ---------- Spaced repetition (a simplified SM-2) ----------

  const AGAIN = 0, HARD = 1, GOOD = 2, EASY = 3;

  function newCard(front, back) {
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return { id, front, back, interval: 0, ease: 2.5, due: 0 };
  }

  function isDue(card, now) {
    return card.interval === 0 || card.due <= now;
  }

  function schedule(card, grade, now) {
    if (grade === AGAIN) {
      return { ...card, interval: 0, ease: Math.max(1.3, card.ease - 0.2), due: now };
    }
    // Practising ahead of time says little about long-term memory, so leave the plan alone.
    if (!isDue(card, now)) return card;

    let { interval, ease } = card;
    if (grade === HARD) {
      interval = Math.max(1, Math.round(interval * 1.2));
      ease = Math.max(1.3, ease - 0.15);
    } else if (interval === 0) {
      interval = grade === EASY ? 3 : 1;
    } else {
      interval = Math.max(interval + 1, Math.round(interval * ease * (grade === EASY ? 1.3 : 1)));
      if (grade === EASY) ease += 0.1;
    }
    interval = Math.min(interval, 365);
    // Due from the start of that day, whatever time of day you study.
    const due = new Date(now);
    due.setHours(0, 0, 0, 0);
    due.setDate(due.getDate() + interval);
    return { ...card, interval, ease, due: due.getTime() };
  }

  // ---------- Finding what works ----------

  const MODES = ['flip', 'type', 'choice', 'explain', 'listen'];
  const ENOUGH = 10; // checks needed before a method is ranked

  // A method earns credit when a card last practised that way is remembered
  // at least 12 hours later. Same-session answers only show short-term memory.
  function retention(log) {
    const stats = Object.fromEntries(MODES.map((m) => [m, { kept: 0, checks: 0 }]));
    const last = new Map();
    for (const entry of log) {
      const before = last.get(entry.card);
      if (before && entry.at - before.at >= DAY / 2 && stats[before.mode]) {
        stats[before.mode].checks++;
        if (entry.ok) stats[before.mode].kept++;
      }
      last.set(entry.card, entry);
    }
    return stats;
  }

  function bestMode(stats) {
    const ranked = MODES.filter((m) => stats[m].checks >= ENOUGH)
      .sort((a, b) => stats[b].kept / stats[b].checks - stats[a].kept / stats[a].checks);
    return ranked.length >= 2 ? ranked[0] : null;
  }

  // Picks a method at random, leaning towards those with better retention
  // while still trying the others.
  function pickMode(modes, stats, random = Math.random) {
    const weights = modes.map((m) => ((stats[m].kept + 2) / (stats[m].checks + 3)) ** 2);
    let roll = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < modes.length; i++) {
      roll -= weights[i];
      if (roll < 0) return modes[i];
    }
    return modes[modes.length - 1];
  }

  function shuffle(list, random = Math.random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // Up to four options including the answer, or null if the subject has too few.
  function choices(card, cards, random = Math.random) {
    const seen = new Set([normalize(card.back)]);
    const others = [];
    for (const other of shuffle(cards, random)) {
      const key = normalize(other.back);
      // Another answer to the same prompt would also be correct.
      if (seen.has(key) || normalize(other.front) === normalize(card.front)) continue;
      seen.add(key);
      others.push(other.back);
    }
    if (others.length < 2) return null;
    return shuffle([card.back, ...others.slice(0, 3)], random);
  }

  // ---------- Backups ----------

  // Rebuilds state from untrusted JSON; throws if it is not a backup.
  function readBackup(json) {
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.decks)) throw new Error('Not a study backup');
    const number = (v, fallback) => (Number.isFinite(v) ? v : fallback);
    const decks = data.decks.filter((d) => d && d.id && Array.isArray(d.cards)).map((d) => ({
      id: String(d.id),
      name: String(d.name || 'Untitled'),
      cards: d.cards.filter((c) => c && c.front && c.back).map((c) => {
        const card = newCard(String(c.front), String(c.back));
        return {
          ...card,
          id: String(c.id || card.id),
          interval: number(c.interval, 0),
          ease: number(c.ease, 2.5),
          due: number(c.due, 0),
        };
      }),
    }));
    const log = (Array.isArray(data.log) ? data.log : [])
      .filter((e) => e && e.card && MODES.includes(e.mode) && Number.isFinite(e.at))
      .map((e) => ({ card: String(e.card), mode: e.mode, ok: !!e.ok, at: e.at }));
    const modes = (Array.isArray(data.modes) ? data.modes : MODES).filter((m) => MODES.includes(m));
    return { decks, log, modes: modes.length ? modes : [...MODES], size: number(data.size, 15) };
  }

  // Adds a backup to existing data. Subjects in both are taken from the backup.
  function mergeBackup(state, backup) {
    const incoming = new Set(backup.decks.map((d) => d.id));
    const entries = new Map([...state.log, ...backup.log].map((e) => [e.card + '|' + e.at, e]));
    return {
      ...state,
      decks: [...state.decks.filter((d) => !incoming.has(d.id)), ...backup.decks],
      log: [...entries.values()].sort((a, b) => a.at - b.at),
    };
  }

  const Core = {
    DAY, AGAIN, HARD, GOOD, EASY, MODES, ENOUGH,
    parseNotes, csvToNotes, normalize, checkAnswer, newCard, isDue, schedule,
    retention, bestMode, pickMode, shuffle, choices, readBackup, mergeBackup,
  };
  if (typeof module !== 'undefined') module.exports = Core;
  else root.Core = Core;
})(this);
