import assert from 'node:assert/strict';
import test from 'node:test';
import { frequency } from '../../instrument-practice/music.js';
import { LongTone, trumpetNotes } from '../../instrument-practice/trumpet.js';

test('B-flat trumpet drills pair written notes with concert pitches and valve fingerings', () => {
  assert.deepEqual(trumpetNotes.map(({ label, concert, valves }) => [label, concert, valves]), [
    ['C4', 'B♭3', []],
    ['D4', 'C4', [1, 3]],
    ['E4', 'D4', [1, 2]],
    ['F4', 'E♭4', [1]],
    ['G4', 'F4', []]
  ]);
});

const target = 58;
const pitch = cents => frequency(target) * 2 ** (cents / 1200);

test('brief gaps do not count toward a long tone, and a longer gap resets it', () => {
  const hold = new LongTone();
  for (const time of [0, 100, 200]) assert.equal(hold.sample(pitch(0), target, time), null);
  assert.equal(hold.elapsed, 200);

  assert.equal(hold.sample(null, target, 300), null);
  assert.equal(hold.sample(pitch(0), target, 350), null);
  assert.equal(hold.elapsed, 200);

  assert.equal(hold.sample(pitch(0), target, 450), null);
  assert.equal(hold.elapsed, 300);
  assert.equal(hold.sample(frequency(target - 1), target, 650), null);
  assert.equal(hold.elapsed, 0);
});

test('long tones report range and average after three voiced seconds and trim brief outliers', () => {
  const hold = new LongTone();

  for (let now = 0; now < 3000; now += 50) {
    const cents = now === 1000 ? 65 : now < 1550 ? -10 : 10;
    assert.equal(hold.sample(pitch(cents), target, now), null);
  }
  assert.deepEqual(hold.sample(pitch(10), target, 3000), { range: 20, average: 0 });
});
