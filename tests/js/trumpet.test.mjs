import assert from 'node:assert/strict';
import test from 'node:test';
import { readChart } from '../../instrument-practice/charts.js';
import { frequency } from '../../instrument-practice/music.js';
import { LongTone, trumpetNotes, trumpetSongChart } from '../../instrument-practice/trumpet.js';

test('B-flat trumpet drills pair written notes with concert pitches and valve fingerings', () => {
  assert.deepEqual(trumpetNotes.map(({ label, concert, valves }) => [label, concert, valves]), [
    ['C4', 'B♭3', []],
    ['D4', 'C4', [1, 3]],
    ['E4', 'D4', [1, 2]],
    ['F4', 'E♭4', [1]],
    ['G4', 'F4', []]
  ]);
});

test('song drills transpose chart roots to written trumpet notes and keep repeats and rests', () => {
  const chart = readChart('Verse 1\nG/B Em N.C.\nChorus\nBb G7', ['Chorus', 'Verse 1', 'Chorus']);
  const song = trumpetSongChart(chart);

  assert.deepEqual(song.required.map(note => note.label), ['C4', 'A4', 'F♯4']);
  assert.deepEqual(song.steps.map(({ chord }) => chord.label), ['C4', 'A4', 'A4', 'F♯4', 'N.C.', 'C4', 'A4']);
  assert.equal(song.steps[2].chord.chordLabel, 'G/B');
  assert.equal(song.steps[2].chord.midi, 67);
  assert.deepEqual(song.steps[2].chord.valves, [1, 2]);
  assert.equal(song.steps[4].chord.rest, true);
});

test('the trumpet song chart assigns fingerings to all twelve pitch classes', () => {
  const chart = readChart('Bb B C Db D Eb E F Gb G Ab A\n[C7x]');
  const song = trumpetSongChart(chart);
  const playable = song.required.filter(note => !note.unsupported);

  assert.deepEqual(playable.map(note => note.midi), [58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69]);
  assert.deepEqual(playable.map(note => note.valves), [
    [], [1, 2, 3], [1, 3], [2, 3], [1, 2], [1], [2], [], [2, 3], [1, 2], [1], [2]
  ]);
  assert.equal(song.steps.at(-1).chord.unsupported, true);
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
