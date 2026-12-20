import assert from 'node:assert/strict';
import test from 'node:test';
import { inputLevel, makePitchDetector, makeStrumDetector, quietInput } from '../../instrument-practice/audio.js';
import { centsFrom, frequency } from '../../instrument-practice/music.js';

const sampleRate = 48_000;

function tone(midi, size) {
  const cycles = 2 * Math.PI * frequency(midi) / sampleRate;
  return Float32Array.from({ length: size }, (_, i) =>
    .1 * Math.sin(cycles * i) + .04 * Math.sin(2 * cycles * i) + .015);
}

test('steady offsets and silence do not register as a pitch', () => {
  const samples = new Float32Array(4096).fill(.04);
  const detect = makePitchDetector(sampleRate, samples.length);

  assert.ok(inputLevel(samples) < quietInput);
  assert.equal(detect(samples), null);
  assert.equal(detect(samples.fill(0)), null);
});

test('pitch detection resolves low E on guitar and low B on five-string bass', () => {
  const guitar = makePitchDetector(sampleRate, 4096);
  const bass = makePitchDetector(sampleRate, 8192, { lowestHz: 24, analysisRate: 8000 });
  const guitarHz = guitar(tone(40, 4096));
  const bassHz = bass(tone(23, 8192));

  assert.ok(guitarHz && Math.abs(centsFrom(guitarHz, 40)) < 4, `Guitar pitch was ${guitarHz} Hz`);
  assert.ok(bassHz && Math.abs(centsFrom(bassHz, 23)) < 4, `Bass pitch was ${bassHz} Hz`);
});

const binWidth = sampleRate / 8192;
const gMajor = [43, 47, 50, 55, 59, 67];

function spectrumWithPitches(pitches) {
  const spectrum = new Float32Array(4096).fill(-110);
  for (const midi of pitches) {
    const center = frequency(midi) / binWidth;
    for (let bin = Math.floor(center) - 2; bin <= Math.ceil(center) + 2; bin++) {
      spectrum[bin] = Math.max(spectrum[bin], -30 - 14 * (bin - center) ** 2);
    }
  }
  return spectrum;
}

test('a strum requires every note of the chord in the same audio frame', () => {
  const detect = makeStrumDetector(gMajor, binWidth);

  for (const midi of gMajor) assert.equal(detect(spectrumWithPitches([midi])), false);
  assert.equal(detect(spectrumWithPitches(gMajor.slice(0, -1))), false);
  assert.equal(detect(spectrumWithPitches(gMajor)), true);
});

test('the strum check ignores expected harmonics and rejects a loud unrelated pitch or steady noise', () => {
  const detect = makeStrumDetector(gMajor, binWidth);
  const complete = spectrumWithPitches(gMajor);
  const thirdHarmonicOfLowG = 62;

  assert.equal(detect(spectrumWithPitches([...gMajor, thirdHarmonicOfLowG])), true);
  assert.equal(detect(spectrumWithPitches([...gMajor, 60])), false);
  assert.equal(detect(complete, complete), false);
});
