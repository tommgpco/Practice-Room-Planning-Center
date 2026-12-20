import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeSongFile, encodeSongFile, songFileSizeLimit } from '../../instrument-practice/song-files.js';

const song = {
  title: 'Évening practice',
  chart: 'Intro\n| D | D/F♯ |\n\nVerse 1\n[B♭m]Encore un accord.\n[N.C.]'
};

test('song files restore the title and editable chart exactly', () => {
  const file = encodeSongFile({ ...song, checks: ['D'], arrangement: 'Practice' });

  assert.deepEqual(JSON.parse(file), { format: 'practice-room-song', version: 1, ...song });
  assert.deepEqual(decodeSongFile(file), song);
  assert.deepEqual(decodeSongFile('\uFEFF' + file), song);
});

test('song files reject unrelated, malformed, unsupported and empty charts', () => {
  const file = JSON.parse(encodeSongFile(song));

  assert.throws(() => decodeSongFile('{'), /exported from Practice Room/);
  assert.throws(() => decodeSongFile(JSON.stringify(song)), /exported from Practice Room/);
  assert.throws(() => decodeSongFile(JSON.stringify({ ...file, version: 2 })), /version is unsupported/);
  assert.throws(() => decodeSongFile(encodeSongFile({ ...song, chart: ' ' })), /needs a title and a chord chart/);
  assert.throws(() => decodeSongFile(encodeSongFile({ ...song, title: 'x'.repeat(151) })), /editor limits/);
  assert.throws(() => decodeSongFile(encodeSongFile({ ...song, chart: 'x'.repeat(60_001) })), /editor limits/);
});

test('a chart at the editor limit fits in a song file', () => {
  const fullSong = { title: '🎶'.repeat(75), chart: '[D]'.padEnd(60_000, '♯') };
  const file = encodeSongFile(fullSong);

  assert.ok(Buffer.byteLength(file) <= songFileSizeLimit);
  assert.deepEqual(decodeSongFile(file), fullSong);
});
