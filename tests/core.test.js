const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const one = (text) => {
  const { cards, skipped } = C.parseNotes(text);
  assert.deepEqual(skipped, []);
  assert.equal(cards.length, 1);
  return [cards[0].front, cards[0].back];
};

test('reads the common ways of writing notes', () => {
  assert.deepEqual(one('Osmosis: water moving'), ['Osmosis', 'water moving']);
  assert.deepEqual(one('- hola - hello'), ['hola', 'hello']);
  assert.deepEqual(one('2. perro = dog'), ['perro', 'dog']);
  assert.deepEqual(one('a b\tc: d'), ['a b', 'c: d']);
  assert.deepEqual(one('When did WWI start? 1914'), ['When did WWI start?', '1914']);
  assert.deepEqual(one('What is DNA? - a molecule'), ['What is DNA?', 'a molecule']);
  assert.deepEqual(one('Capital of Peru?\nLima'), ['Capital of Peru?', 'Lima']);
  assert.deepEqual(one('Q: Why?\nA: Because\nof this'), ['Why?', 'Because\nof this']);
  assert.deepEqual(one('Pythagoras: a^2 + b^2 = c^2'), ['Pythagoras', 'a^2 + b^2 = c^2']);
});

test('makes one card per blank', () => {
  assert.deepEqual(C.parseNotes('{{Paris}} is in {{France}}').cards, [
    { front: '_____ is in France', back: 'Paris' },
    { front: 'Paris is in _____', back: 'France' },
  ]);
});

test('ignores headings and reports lines it cannot use', () => {
  const r = C.parseNotes('# Biology\n\nCell: unit of life\njust a thought\nQ: no answer');
  assert.equal(r.cards.length, 1);
  assert.deepEqual(r.skipped, ['just a thought', 'Q: no answer']);
});

test('reads CSV with quotes, headers and semicolons', () => {
  const csv = 'term,definition\n"Smith, Adam","Said ""hi""\nonce"\nx,y,extra\n';
  assert.deepEqual(C.parseNotes(C.csvToNotes(csv)).cards, [
    { front: 'Smith, Adam', back: 'Said "hi" once' }, { front: 'x', back: 'y' },
  ]);
  assert.deepEqual(C.parseNotes(C.csvToNotes('un;one')).cards, [{ front: 'un', back: 'one' }]);
});

test('checks typed answers', () => {
  const check = C.checkAnswer;
  assert.equal(check(' the Mitochondria. ', 'mitochondria'), 'right');
  assert.equal(check('cafe', 'café'), 'right');
  assert.equal(check('dog', 'dog / hound'), 'right');
  assert.equal(check('mitocondria', 'mitochondria'), 'close');
  assert.equal(check('1915', '1914'), 'wrong');
  assert.equal(check('35', '3.5'), 'wrong');
  assert.equal(check('5', '-5'), 'wrong');
  assert.equal(check('', 'x'), 'wrong');
});

test('spaces reviews out, and brings misses back', () => {
  let now = new Date(2026, 0, 5, 20).getTime();
  let card = C.newCard('a', 'b');
  const gaps = [];
  for (let i = 0; i < 4; i++) {
    card = C.schedule(card, C.GOOD, now);
    assert.equal(C.isDue(card, now), false);
    gaps.push(card.interval);
    now = card.due;
  }
  assert.deepEqual(gaps, [...gaps].sort((a, b) => a - b));
  assert.ok(gaps[0] === 1 && gaps[3] > 7);
  card = C.schedule(card, C.AGAIN, now);
  assert.equal(C.isDue(card, now), true);
});

test('early practice does not push a card further out', () => {
  const now = Date.now();
  const card = C.schedule(C.newCard('a', 'b'), C.GOOD, now);
  assert.deepEqual(C.schedule(card, C.EASY, now), card);
});

test('credits the method used before a gap, not same-session answers', () => {
  const s = C.retention([
    { card: '1', mode: 'flip', ok: false, at: 0 },
    { card: '1', mode: 'type', ok: true, at: 1000 },
    { card: '1', mode: 'choice', ok: true, at: C.DAY },
  ]);
  assert.deepEqual(s.type, { kept: 1, checks: 1 });
  assert.equal(s.flip.checks + s.choice.checks, 0);
});

test('names a best method only with enough evidence', () => {
  const s = C.retention([]);
  s.type = { kept: 9, checks: 10 };
  assert.equal(C.bestMode(s), null);
  s.flip = { kept: 5, checks: 10 };
  assert.equal(C.bestMode(s), 'type');
});

test('choices hold the answer once and no duplicates', () => {
  const cards = ['a', 'b', 'b', 'c', 'd', 'e'].map((x, i) => C.newCard('q' + i, x));
  const options = C.choices(cards[0], cards);
  assert.equal(options.length, 4);
  assert.equal(new Set(options).size, 4);
  assert.ok(options.includes('a'));
  assert.equal(C.choices(cards[0], cards.slice(0, 2)), null);
});

test('backups survive a round trip and reject other files', () => {
  const state = { decks: [{ id: 'd', name: 'N', cards: [C.newCard('a', 'b')] }],
    log: [{ card: 'x', mode: 'flip', ok: true, at: 5 }], modes: ['flip'], size: 10 };
  const back = C.readBackup(JSON.stringify(state));
  assert.deepEqual(back, state);
  assert.deepEqual(C.mergeBackup(state, back), state);
  assert.throws(() => C.readBackup('{"a":1}'));
  assert.throws(() => C.readBackup('nope'));
});
