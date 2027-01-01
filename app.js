(function () {
  'use strict';
  const C = window.Core;
  const KEY = 'study-application';
  const LOG_LIMIT = 10000;
  const $ = (id) => document.getElementById(id);
  const main = $('main');
  const canSpeak = 'speechSynthesis' in window;

  const MODE_TEXT = {
    flip: ['Flashcards', 'Recall it, then turn the card over'],
    type: ['Type the answer', 'Short answers only, checked for you'],
    choice: ['Multiple choice', 'Needs at least three different answers in the subject'],
    explain: ['Explain it', 'Write it in your own words, then compare'],
    listen: ['Listen', 'Hear the question read aloud'],
  };
  const EXAMPLE = `Osmosis: water moving across a membrane
perro = dog
When did World War I begin? 1914
The {{mitochondria}} produce most of a cell's energy
Q: Why do leaves look green?
A: Chlorophyll reflects green light`;

  // ---------- Saved data ----------

  let state = load();
  let onKey = null;
  let view = showHome;

  function load() {
    const fresh = { decks: [], log: [], modes: [...C.MODES], size: 15 };
    let saved = null;
    try {
      saved = localStorage.getItem(KEY);
      return saved ? C.readBackup(saved) : fresh;
    } catch (error) {
      if (saved) {
        // Keep the unreadable copy rather than overwriting it on the next save.
        try { localStorage.setItem(KEY + '-damaged', saved); } catch (e) { /* nothing more to do */ }
      }
      notify('Your saved subjects could not be read. If you have a backup, restore it below.');
      return fresh;
    }
  }

  function save() {
    state.log = state.log.slice(-LOG_LIMIT);
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (error) {
      notify('This browser could not save your changes. Download a backup before closing the page.');
    }
  }

  // Another tab saved something: use it, so this tab does not overwrite it.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    state = load();
    if (view === showHome || view === showProgress) view();
  });

  // ---------- Page helpers ----------

  // Text is always set as text, never HTML, so notes cannot inject markup.
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) {
      if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
      else if (name in el) el[name] = value;
      else el.setAttribute(name, value);
    }
    el.append(...children.flat().filter((c) => c !== null && c !== false));
    return el;
  }
  const button = (text, onclick, className = '') => h('button', { type: 'button', onclick, className }, text);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function notify(text) {
    $('notice').textContent = text;
    $('notice').hidden = !text;
  }

  function show(nextView, ...content) {
    const moved = view !== nextView;
    view = nextView;
    onKey = null;
    if (canSpeak) speechSynthesis.cancel();
    main.replaceChildren(...content.filter(Boolean));
    if (moved) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
  }

  const dueIn = (deck) => deck.cards.filter((c) => C.isDue(c, Date.now())).length;
  const findDeck = (id) => state.decks.find((d) => d.id === id);

  // ---------- Home ----------

  function showHome() {
    const decks = state.decks.map((deck) => {
      const due = dueIn(deck);
      return h('button', { type: 'button', className: 'index deck', onclick: () => showDeck(deck.id) },
        h('strong', null, deck.name),
        h('span', null, !deck.cards.length ? 'No cards yet' : due ? `${due} of ${deck.cards.length} to study` : 'Done for today'));
    });
    show(showHome,
      h('h1', null, decks.length ? 'Your subjects' : 'What are you studying?'),
      decks.length
        ? h('div', { className: 'decks' }, decks)
        : h('p', null, 'Paste your notes for any subject and they become practice questions. As you study, the app works out which kind of practice helps you remember.'),
      h('div', { className: 'row' },
        button('Add notes', () => showAdd(), 'main'),
        !decks.length && button('Try an example', () => showAdd(null, EXAMPLE, 'Example'))),
      h('h2', null, 'Backup'),
      h('p', { className: 'soft' }, 'Your subjects are saved only in this browser. Download a backup to keep them safe or move them to another device.'),
      h('div', { className: 'row' },
        decks.length > 0 && button('Download backup', downloadBackup),
        filePicker('Restore backup', '.json', restoreBackup)));
  }

  function filePicker(text, accept, onfile) {
    const input = h('input', { type: 'file', accept, onchange: () => {
      if (input.files[0]) onfile(input.files[0]);
      input.value = '';
    } });
    return h('label', { className: 'file', style: 'margin:0' }, text, input);
  }

  function downloadBackup() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    h('a', { href: url, download: 'study-backup.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function restoreBackup(file) {
    try {
      state = C.mergeBackup(state, C.readBackup(await file.text()));
    } catch (error) {
      notify('That file is not a study backup. Choose the study-backup.json you downloaded.');
      return;
    }
    notify('');
    save();
    showHome();
  }

  // ---------- Adding notes ----------

  function showAdd(deckId = null, text = '', name = '') {
    const target = h('select', { onchange: refresh },
      h('option', { value: '' }, 'New subject'),
      state.decks.map((d) => h('option', { value: d.id, selected: d.id === deckId }, d.name)));
    const nameBox = h('input', { type: 'text', value: name, maxLength: 80, placeholder: 'Biology, Spanish, driving test…', oninput: refresh });
    const nameLabel = h('label', null, 'Subject name', nameBox);
    const notes = h('textarea', { rows: 10, value: text, placeholder: EXAMPLE, oninput: refresh,
      ondragover: (e) => { e.preventDefault(); notes.classList.add('drop'); },
      ondragleave: () => notes.classList.remove('drop'),
      ondrop: (e) => {
        notes.classList.remove('drop');
        if (!e.dataTransfer.files[0]) return;
        e.preventDefault();
        readFile(e.dataTransfer.files[0]);
      } });
    const preview = h('div');
    const saveButton = button('Save', commit, 'main');
    let cards = [];

    function refresh() {
      const parsed = C.parseNotes(notes.value);
      cards = parsed.cards;
      nameLabel.hidden = !!target.value;
      saveButton.disabled = !cards.length || (!target.value && !nameBox.value.trim());
      saveButton.textContent = cards.length ? `Save ${count(cards.length, 'card')}` : 'Save';
      preview.replaceChildren(...[
        cards.length > 0 && h('h2', null, 'Your cards'),
        cards.length > 0 && !target.value && !nameBox.value.trim() && h('p', null, 'Name the subject above to save these.'),
        cards.length > 0 && h('ul', { className: 'list index' }, cards.slice(0, 50).map((c) =>
          h('li', null, h('span', null, c.front), h('span', null, c.back)))),
        cards.length > 50 && h('p', { className: 'soft' }, `And ${cards.length - 50} more.`),
        parsed.skipped.length > 0 && h('h2', null, `${count(parsed.skipped.length, 'line')} not used`),
        parsed.skipped.length > 0 && h('p', null, 'Put a colon or dash between the question and the answer, or wrap the key word in {{double braces}}.'),
        ...parsed.skipped.slice(0, 10).map((s) => h('p', { className: 'skipped' }, s)),
      ].filter(Boolean));
    }

    async function readFile(file) {
      if (!/\.(txt|md|csv|tsv)$/i.test(file.name)) {
        notify('Use a .txt, .md, .csv or .tsv file. For PDFs and Word files, copy the text and paste it in.');
        return;
      }
      notify('');
      const content = await file.text();
      const added = /\.csv$/i.test(file.name) ? C.csvToNotes(content) : content;
      notes.value = (notes.value.trim() ? notes.value.trimEnd() + '\n' : '') + added;
      if (!nameBox.value) nameBox.value = file.name.replace(/\.\w+$/, '').slice(0, 80);
      refresh();
    }

    function commit() {
      let deck = target.value && findDeck(target.value);
      if (!deck) {
        deck = { id: C.newCard('', '').id, name: nameBox.value.trim() || 'Untitled', cards: [] };
        state.decks.push(deck);
      }
      const key = (c) => JSON.stringify([c.front, c.back]);
      const have = new Set(deck.cards.map(key));
      for (const c of cards) {
        if (have.has(key(c))) continue;
        have.add(key(c));
        deck.cards.push(C.newCard(c.front, c.back));
      }
      save();
      showDeck(deck.id);
    }

    show(showAdd,
      h('h1', null, 'Add notes'),
      state.decks.length > 0 && h('label', null, 'Add to', h('br'), target),
      nameLabel,
      h('label', null, 'Notes', notes),
      h('p', { className: 'soft' }, 'One fact per line, or drop a file here. Lists copied from Quizlet or a spreadsheet work too.'),
      h('div', { className: 'row' }, saveButton, filePicker('Choose a file', '.txt,.md,.csv,.tsv', readFile)),
      preview);
    refresh();
  }

  // ---------- One subject ----------

  function showDeck(id) {
    const deck = findDeck(id);
    if (!deck) return showHome();
    const due = dueIn(deck);
    const best = C.bestMode(C.retention(state.log));
    const start = button(due ? `Study ${count(Math.min(due, state.size), 'card')}` : 'Practise anyway', () => startSession(id), 'main');
    start.disabled = !deck.cards.length;

    const modes = C.MODES.filter((m) => m !== 'listen' || canSpeak).map((m) => {
      const box = h('input', { type: 'checkbox', checked: state.modes.includes(m), onchange: () => {
        const next = C.MODES.filter((x) => (x === m ? box.checked : state.modes.includes(x)));
        if (!next.length) { box.checked = true; return; } // at least one stays on
        state.modes = next;
        save();
      } });
      return h('label', { className: 'mode' }, box,
        h('span', null, h('b', null, MODE_TEXT[m][0] + (m === best ? ' (working best for you)' : '')),
          h('span', { className: 'soft' }, MODE_TEXT[m][1])));
    });
    const size = h('select', { onchange: () => { state.size = Number(size.value); save(); showDeck(id); } },
      [5, 10, 15, 25, 50].map((n) => h('option', { value: n, selected: n === state.size }, `${n} cards`)));

    show(showDeck,
      h('h1', null, deck.name),
      h('p', { className: 'soft' }, !deck.cards.length ? 'No cards yet. Add some notes to start.'
        : due ? `${due} of ${deck.cards.length} ready to study.`
          : 'Nothing is due. Cards come back just before you would forget them.'),
      h('div', { className: 'row' }, start, button('Add notes', () => showAdd(id))),
      h('fieldset', null, h('legend', null, 'How do you want to practise?'),
        h('p', { className: 'soft' }, 'Leave several on to get a mix that shifts towards what works for you.'), modes),
      h('label', null, 'Session length', h('br'), size),
      deck.cards.length > 0 && h('h2', null, 'Cards'),
      deck.cards.length > 0 && h('ul', { className: 'list index' }, deck.cards.map((card) => cardRow(deck, card))),
      h('div', { className: 'row' },
        button('Rename', () => {
          const name = prompt('Subject name', deck.name);
          if (name && name.trim()) { deck.name = name.trim().slice(0, 80); save(); showDeck(id); }
        }),
        button('Delete subject', () => {
          if (!confirm(`Delete ${deck.name} and its ${count(deck.cards.length, 'card')}? This can't be undone.`)) return;
          state.decks = state.decks.filter((d) => d.id !== id);
          save();
          showHome();
        }, 'plain')));
  }

  function cardRow(deck, card) {
    const field = (side, label) => {
      const box = h('textarea', { rows: 1, value: card[side], 'aria-label': label, onchange: () => {
        if (box.value.trim()) { card[side] = box.value.trim(); save(); }
        else box.value = card[side];
      } });
      return box;
    };
    const row = h('li', null, field('front', 'Question'), field('back', 'Answer'),
      h('button', { type: 'button', className: 'plain', 'aria-label': `Remove ${card.front}`, onclick: () => {
        if (!confirm('Remove this card?')) return;
        deck.cards = deck.cards.filter((c) => c.id !== card.id);
        save();
        showDeck(deck.id);
      } }, 'Remove'));
    return row;
  }

  // ---------- Studying ----------

  function startSession(deckId) {
    const deck = findDeck(deckId);
    const now = Date.now();
    const due = deck.cards.filter((c) => C.isDue(c, now));
    // With nothing due, practise the shakiest cards first.
    const pool = due.length ? C.shuffle(due) : C.shuffle(deck.cards).sort((a, b) => a.interval - b.interval);
    const queue = pool.slice(0, state.size).map((c) => c.id);
    nextCard({ deckId, queue, total: queue.length, missed: new Set() });
  }

  function usableModes(card, options) {
    const fits = (m) => {
      if (m === 'choice') return !!options;
      if (m === 'type') return card.back.length <= 40 && !card.back.includes('\n');
      if (m === 'listen') return canSpeak;
      return true;
    };
    const usable = state.modes.filter(fits);
    return usable.length ? usable : ['flip'];
  }

  function nextCard(session) {
    const deck = findDeck(session.deckId);
    if (!deck) return showHome();
    if (!session.queue.length) return showDone(session);
    const card = deck.cards.find((c) => c.id === session.queue[0]);
    if (!card) { session.queue.shift(); return nextCard(session); }

    const options = C.choices(card, deck.cards);
    const mode = C.pickMode(usableModes(card, options), C.retention(state.log));
    const prompt = h('div', { className: 'prompt' }, mode === 'listen' ? 'Listen to the question' : card.front);
    const body = h('div', { className: 'body' });
    const answer = () => h('p', { className: 'answer' }, card.back);

    function finish(grade) {
      const at = Date.now();
      // Look the card up again in case another tab changed it.
      const current = findDeck(session.deckId);
      const index = current ? current.cards.findIndex((c) => c.id === card.id) : -1;
      session.queue.shift();
      if (index >= 0) {
        current.cards[index] = C.schedule(current.cards[index], grade, at);
        state.log.push({ card: card.id, mode, ok: grade !== C.AGAIN, at });
        save();
        if (grade === C.AGAIN) { session.missed.add(card.id); session.queue.push(card.id); }
      }
      nextCard(session);
    }

    function setBody(keys, ...content) {
      body.replaceChildren(...content.filter(Boolean));
      onKey = keys;
    }

    function rate(...above) {
      const grades = [['Forgot', C.AGAIN], ['Hard', C.HARD], ['Got it', C.GOOD], ['Easy', C.EASY]];
      const buttons = grades.map(([text, grade], i) => button(`${i + 1}  ${text}`, () => finish(grade)));
      setBody((e) => buttons[Number(e.key) - 1], ...above, answer(),
        h('p', { className: 'soft' }, 'How well did you remember it?'), h('div', { className: 'row' }, buttons));
      buttons[0].parentNode.tabIndex = -1;
      buttons[0].parentNode.focus({ preventScroll: true });
    }

    function result(ok, ...content) {
      const go = button('Next', () => finish(ok ? C.GOOD : C.AGAIN), 'main');
      const flip = !ok && mode === 'type' && button('I was right', () => finish(C.GOOD));
      setBody(null, h('p', { className: `verdict ${ok ? 'right' : 'wrong'}`, role: 'status' }, ok ? 'Right' : 'Not this time'),
        ...content, h('div', { className: 'row' }, go, flip));
      go.focus({ preventScroll: true });
    }

    function ask() {
      if (mode === 'flip') {
        const reveal = button('Show answer', () => rate(), 'main');
        setBody((e) => e.key === ' ' && reveal, reveal);
      } else if (mode === 'listen') {
        const speak = () => {
          speechSynthesis.cancel();
          speechSynthesis.speak(new SpeechSynthesisUtterance(card.front.replace(/_{3,}/g, ' blank ')));
        };
        const reveal = button('Show answer', () => { prompt.textContent = card.front; rate(); }, 'main');
        setBody((e) => e.key === ' ' && reveal, h('div', { className: 'row' }, reveal, button('Play again', speak),
          button('Show the question', () => { prompt.textContent = card.front; })));
        speak();
      } else if (mode === 'explain') {
        const box = h('textarea', { rows: 4, 'aria-label': 'Your explanation', placeholder: 'In your own words…' });
        setBody(null, box, h('div', { className: 'row' }, button('Compare', () => rate(
          box.value.trim() && h('p', { className: 'soft', style: 'white-space:pre-wrap' }, `You wrote: ${box.value.trim()}`)), 'main')));
        box.focus({ preventScroll: true });
      } else if (mode === 'choice') {
        const buttons = options.map((text) => button(text, () => {
          const ok = text === card.back;
          const shown = options.map((o) => h('button', { type: 'button', disabled: true,
            className: o === card.back ? 'right' : o === text ? 'wrong' : '' }, o));
          result(ok, h('div', { className: 'options' }, shown));
        }));
        setBody((e) => buttons[Number(e.key) - 1], h('div', { className: 'options' }, buttons));
      } else {
        const box = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Your answer' });
        const submit = (e) => {
          e.preventDefault();
          const typed = box.value.trim();
          const verdict = C.checkAnswer(typed, card.back);
          const wrote = typed && h('p', { className: 'soft' }, `You wrote: ${typed}`);
          if (verdict !== 'close') return result(verdict === 'right', answer(), verdict === 'wrong' && wrote);
          const yes = button('Count it', () => finish(C.GOOD), 'main');
          setBody(null, h('p', { className: 'verdict', role: 'status' }, 'Close. Was that a typo?'), answer(), wrote,
            h('div', { className: 'row' }, yes, button('I got it wrong', () => finish(C.AGAIN))));
          yes.focus({ preventScroll: true });
        };
        setBody(null, h('form', { onsubmit: submit }, box,
          h('div', { className: 'row' }, h('button', { type: 'submit', className: 'main' }, 'Check'))));
        box.focus({ preventScroll: true });
      }
    }

    show(nextCard,
      h('div', { className: 'row', style: 'justify-content:space-between;margin:0' },
        h('span', { className: 'soft' }, `${deck.name}: ${session.queue.length} left`),
        button('Stop', () => showDeck(deck.id), 'plain')),
      h('article', { className: 'index study' }, prompt, body));
    ask();
  }

  function showDone(session) {
    const deck = findDeck(session.deckId);
    const due = deck ? dueIn(deck) : 0;
    const missed = session.missed.size;
    show(showDone,
      h('h1', null, 'Session done'),
      h('p', null, `You remembered ${session.total - missed} of ${session.total} first time.`
        + (missed ? ` You went back over the other ${missed} until you had ${missed === 1 ? 'it' : 'them'}.` : '')),
      h('div', { className: 'row' },
        due > 0 && button('Keep going', () => startSession(session.deckId), 'main'),
        button('Back to subjects', showHome, due ? '' : 'main')));
  }

  // Keyboard shortcuts: Space shows the answer, number keys choose.
  document.addEventListener('keydown', (e) => {
    if (!onKey || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === ' ' && e.target.tagName === 'BUTTON') return;
    const pressed = onKey(e);
    if (pressed) { e.preventDefault(); pressed.click(); }
  });

  // ---------- What works ----------

  function showProgress() {
    const stats = C.retention(state.log);
    const best = C.bestMode(stats);
    show(showProgress,
      h('h1', null, best ? `${MODE_TEXT[best][0]} is working best for you` : 'What works for you'),
      h('p', null, 'This is how often you still remembered a card at least 12 hours after practising it each way.'),
      h('table', null,
        h('thead', null, h('tr', null, ['Practice', 'Remembered later', 'Times checked'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, C.MODES.map((m) => {
          const { kept, checks } = stats[m];
          return h('tr', null, h('th', { scope: 'row' }, MODE_TEXT[m][0]),
            h('td', null, checks >= C.ENOUGH ? `${Math.round(100 * kept / checks)}%` : 'Not enough yet'), h('td', null, String(checks)));
        }))),
      h('p', { className: 'soft' }, `Each kind needs ${C.ENOUGH} checks before it gets a score. Small differences can be chance, so trust the gaps that last.`));
  }

  $('nav-home').onclick = showHome;
  $('nav-add').onclick = () => showAdd();
  $('nav-progress').onclick = showProgress;
  showHome();
})();
