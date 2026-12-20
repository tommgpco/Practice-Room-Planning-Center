import assert from 'node:assert/strict';
import test from 'node:test';
import { bassSongChart, parseChord, readChart, transposeChordLabel } from '../../instrument-practice/charts.js';
import { basses, guitarNotes, strings, tunings, withCapo } from '../../instrument-practice/music.js';
import { guitarVoicing, keyboardVoicing, placeNote } from '../../instrument-practice/voicing.js';
import { arrangementCapos, capoSongChart } from '../../instrument-practice/capo-presets.js';

test('reads ChordPro and chord lines and uses the saved arrangement order and repeats', () => {
  const chart = readChart(`
    {start_of_verse: Verse 1}
    [G]Hold the [D/F#]note
    {end_of_verse}
    CHORUS
    | Em | C |
    Lyrics without chords
  `, ['Chorus', 'Verse 1', 'Chorus']);

  assert.equal(chart.followsArrangement, true);
  assert.deepEqual(chart.steps.map(({ section }) => section), [
    'Chorus', 'Chorus', 'Verse 1', 'Verse 1', 'Chorus', 'Chorus'
  ]);
  assert.deepEqual(chart.steps.map(({ chord }) => chord.label), ['Em', 'C', 'G', 'D/F♯', 'Em', 'C']);
  assert.deepEqual(chart.required.map(chord => chord.label), ['Em', 'C', 'G', 'D/F♯']);
});

test('falls back to chart order when a saved section is missing and retains rests and unsupported chords', () => {
  const chart = readChart('Intro\nA N.C.\nVerse\n[G7x] [D]', ['Verse', 'Bridge']);

  assert.equal(chart.usedChartOrder, true);
  assert.deepEqual(chart.steps.map(({ chord }) => chord.label), ['A', 'N.C.', 'G7x', 'D']);
  assert.equal(chart.steps[1].chord.rest, true);
  assert.equal(chart.steps[2].chord.unsupported, true);
  assert.deepEqual(chart.required.map(chord => chord.label), ['A', 'G7x', 'D']);
});

test('bass walkthroughs use slash notes and count the same target once', () => {
  const chart = readChart('G   D/F#   G/B   Bm   N.C.');
  const four = bassSongChart(chart, basses.bass4);
  const five = bassSongChart(chart, basses.bass5);

  assert.deepEqual(four.required.map(note => note.label), ['G1', 'F♯1', 'B1']);
  assert.deepEqual(five.required.map(note => note.label), ['G1', 'F♯1', 'B0']);
  assert.equal(five.steps[2].chord.chordLabel, 'G/B');
  assert.equal(five.steps[2].chord.fret, 0);
  assert.equal(five.steps.at(-1).chord.rest, true);
});

test('capo shapes preserve the chart bass and harmony', () => {
  const chart = { key: 'D', ...readChart('D/F#') };
  const chartChord = chart.required[0];
  const shapeChord = capoSongChart(chart, 2).required[0];
  const shape = guitarVoicing(shapeChord, strings, 18);
  const pitches = guitarNotes(shape, withCapo(strings, 2)).map(note => note.midi);

  assert.equal(shapeChord.label, 'C/E');
  assert.equal(Math.min(...pitches) % 12, chartChord.bass);
  assert.deepEqual(new Set(pitches.map(midi => midi % 12)), new Set(chartChord.tones));
  assert.equal(transposeChordLabel(parseChord('E7/G#'), -2), 'D7/F♯');
});

test('saved capo options use the chart key and keep the guitar shape names', () => {
  const presets = arrangementCapos({
    key: 'D',
    keys: [
      { startingKey: 'G', alternateKeys: [{ name: 'Capo 5', key: 'D' }] },
      { startingKey: 'Dm', alternateKeys: [{ name: 'Capo 4', key: 'B♭m' }] },
      {
        startingKey: 'D',
        alternateKeys: [
          { name: 'Capo 2', key: 'C' },
          { name: 'Acoustic', key: 'G' },
          { name: 'Open', key: 'D' },
          { name: 'Invalid', key: 'H' }
        ]
      }
    ]
  });

  assert.deepEqual([...presets], [
    [2, { key: 'C', label: 'Capo 2 · C shapes' }],
    [7, { key: 'G', label: 'Capo 7 · G shapes (Acoustic)' }]
  ]);
  assert.equal(arrangementCapos({ key: 'D' }).size, 0);
});

test('saved capo options match enharmonic keys and distinguish capo 12 from open', () => {
  const presets = arrangementCapos({
    key: 'B♭m',
    keys: [{ startingKey: 'A#m', alternateKeys: [{ key: 'G#m' }, { name: 'Capo 12', key: 'Bbm' }] }]
  });

  assert.deepEqual([...presets], [
    [2, { key: 'G♯m', label: 'Capo 2 · G♯m shapes' }],
    [12, { key: 'B♭m', label: 'Capo 12 · B♭m shapes' }]
  ]);
});

test('capo practice transposes the review and full song while preserving sections, repeats and rests', () => {
  const song = {
    key: 'D',
    ...readChart('Verse 1\nD A/C# D/F# N.C.\nChorus\nBm G', ['Verse 1', 'Chorus', 'Verse 1'])
  };
  const shapes = capoSongChart(song, 2);

  assert.equal(shapes.key, 'C');
  assert.deepEqual(shapes.required.map(chord => chord.label), ['C', 'G/B', 'C/E', 'Am', 'F']);
  assert.deepEqual(shapes.steps.map(({ chord }) => chord.label),
    ['C', 'G/B', 'C/E', 'N.C.', 'Am', 'F', 'C', 'G/B', 'C/E', 'N.C.']);
  assert.deepEqual(shapes.steps.map(({ section }) => section), song.steps.map(({ section }) => section));
  assert.deepEqual(song.required.map(chord => chord.label), ['D', 'A/C♯', 'D/F♯', 'Bm', 'G']);
});

test('capo practice uses flats for a saved flat shape key', () => {
  const shapes = capoSongChart({
    key: 'E',
    keys: [{ startingKey: 'E', alternateKeys: [{ key: 'Eb' }] }],
    ...readChart('E A/C# B/D# C#m')
  }, 1);

  assert.equal(shapes.key, 'E♭');
  assert.deepEqual(shapes.required.map(chord => chord.label), ['E♭', 'A♭/C', 'B♭/D', 'Cm']);
});

test('guitar and keyboard voicings respect their displayed notes', () => {
  const shape = guitarVoicing(parseChord('B'), strings);
  const notes = guitarNotes(shape, strings);

  assert.deepEqual(notes.map(note => note.string), [3, 4, 5]);
  assert.deepEqual(notes.map(note => note.midi), [59, 63, 66]);
  assert.deepEqual(keyboardVoicing(parseChord('C/E')), [52, 55, 60]);
});

test('the capo raises open pitches without changing the underlying tuning or fret limits', () => {
  const dropD = tunings.find(tuning => tuning.id === 'drop-d').strings;
  const capped = withCapo(dropD, 2);
  const lowE = { string: 0, fret: 0, finger: 0, midi: 40 };

  assert.deepEqual(capped.map(string => string.midi), [40, 47, 52, 57, 61, 66]);
  assert.equal(dropD[0].midi, 38);
  assert.deepEqual(placeNote(lowE, dropD, 2), { string: 0, fret: 2, finger: 2, midi: 40 });
  assert.equal(placeNote(lowE, dropD, 1), null);
});
