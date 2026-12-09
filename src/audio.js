/**
 * "Misty Mountains" inspired Middle-earth Musical Score + Spatial Ambience (Web Audio API).
 *
 * Composed in solemn, brooding D Aeolian (natural D minor, slow stately 4/4 / 12/8 march):
 *  - Deep Resonant Dwarven Baritone-Bass Male Choir (6-voice unison + octave/fifth doubling,
 *    calibrated LOW MALE chest-voice vocal formant bank: Mm / Oh / Oo / Ah with dark woody warmth,
 *    subtle throat-breath aspiration, and wide stereo spread inside a 5.6s mountain-hall reverb!)
 *  - Solo Deep Bass-Baritone Lead Voice (ancient brooding pentatonic-Aeolian rising-fifth phrases
 *    with solemn legato portamento and slow grave vibrato)
 *  - Distant Booming Mountain Frame-Drum / Taiko Heartbeat (sub-resonant 54->35 Hz canyon pulse)
 *  - Deep Bowed Contrabass & Cello Fifth Drone (D1 / D2 + A2 earthy rosin bed)
 *  - Noble Low French Horn Choir & Brass Fifths (swelling powerfully at the 360m Argonath Gate!)
 *  - Spare Dark Folk Harp / Hammered String Fifth Plucks
 *  - Spatial River Anduin current, waterfall proximity rush, high-altitude Eagle wind,
 *    wooden oar splashes, and an ethereal crystalline chord chime when discovering hidden caves!
 */

import { WATERFALL_SPECS } from './river.js';

const NOTE_HZ = {
  D1: 36.71, F1: 43.65, G1: 49.00, A1: 55.00, Bb1: 58.27, C2: 65.41,
  D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.00, A2: 110.00, Bb2: 116.54, C3: 130.81,
  D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, Bb3: 233.08, C4: 261.63,
  D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, D5: 587.33,
};

// Calibrated deep MALE bass-baritone chest-voice formants [F1, F2, F3] Hz (rich, dark, cavernous!)
const MALE_VOWELS = {
  mm: [240, 680, 2120],
  oo: [295, 610, 2240],
  oh: [410, 745, 2360],
  uh: [495, 1080, 2390],
  ah: [620, 1040, 2460],
};

// 16 slow 4-beat measures in solemn D Aeolian (64 beats * 0.86s = 55.04s seamless evolving cycle!)
const PROGRESSION = [
  // Section A — Quiet, stark solo bass-baritone humming over deep mountain drone (measures 0-3)
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3'],       harp: ['D2', 'A2', 'D3', 'F3'], drums: 0.0, brass: 0.0 },
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3'],       harp: ['D2', 'A2', 'F3', 'D3'], drums: 0.0, brass: 0.0 },
  { bass: 'C2', drone5: 'G2', choir: ['C2', 'G2', 'C3', 'E3'], harp: ['C2', 'G2', 'C3', 'G2'], drums: 0.0, brass: 0.0 },
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3'],       harp: ['D2', 'A2', 'D3', 'A2'], drums: 0.15, brass: 0.0 },

  // Section A' — Full brotherhood of deep baritones joins with soft heartbeat frame-drum (measures 4-7)
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3', 'F3'], harp: ['D2', 'A2', 'D3', 'A3'], drums: 0.45, brass: 0.15 },
  { bass: 'Bb1', drone5: 'F2',choir: ['Bb1','F2', 'Bb2','D3'], harp: ['Bb2','F2', 'D3', 'F3'], drums: 0.50, brass: 0.25 },
  { bass: 'C2', drone5: 'G2', choir: ['C2', 'G2', 'C3', 'G3'], harp: ['C2', 'G2', 'C3', 'E3'], drums: 0.45, brass: 0.20 },
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3'],       harp: ['D2', 'A2', 'D3', 'A2'], drums: 0.55, brass: 0.25 },

  // Section B — Monumental soaring "Over the Cold Peaks" modal rise with deep French horns (measures 8-11)
  { bass: 'F2', drone5: 'C3', choir: ['F2', 'C3', 'F3', 'A3'], harp: ['F2', 'C3', 'F3', 'A3'], drums: 0.82, brass: 0.72 },
  { bass: 'C2', drone5: 'G2', choir: ['C2', 'G2', 'C3', 'G3'], harp: ['C2', 'G2', 'C3', 'G3'], drums: 0.78, brass: 0.62 },
  { bass: 'G2', drone5: 'D3', choir: ['G2', 'D3', 'G3', 'Bb3'],harp: ['G2', 'D3', 'G3', 'D3'], drums: 0.85, brass: 0.78 },
  { bass: 'A1', drone5: 'E2', choir: ['A1', 'E2', 'A2', 'E3'], harp: ['A2', 'E3', 'A3', 'E3'], drums: 0.90, brass: 0.85 },

  // Section C — Ancient somber descent echoing back into hollow stone caverns (measures 12-15)
  { bass: 'Bb1',drone5: 'F2', choir: ['Bb1','F2', 'Bb2','D3'], harp: ['Bb2','F3', 'D3', 'F2'], drums: 0.62, brass: 0.52 },
  { bass: 'C2', drone5: 'G2', choir: ['C2', 'G2', 'C3', 'E3'], harp: ['C2', 'G2', 'C3', 'G2'], drums: 0.48, brass: 0.35 },
  { bass: 'A1', drone5: 'E2', choir: ['A1', 'E2', 'A2', 'D3'], harp: ['A2', 'E2', 'A2', 'E2'], drums: 0.28, brass: 0.18 },
  { bass: 'D2', drone5: 'A2', choir: ['D2', 'A2', 'D3'],       harp: ['D2', 'A2', 'D3', 'A2'], drums: 0.12, brass: 0.05 },
];

// Original brooding bass-baritone lead melody in the unmistakable solemn D Aeolian "Misty Mountains" vein
// Format: [startBeat, durBeats, noteName, startVowel, endVowel, dynamic, octaveDouble]
const BARITONE_MELODY = [
  // Verse 1 — Low solemn call ("Far beneath the ancient stone...")
  [0.5, 1.0, 'A2', 'mm', 'oh', 0.62, false],
  [1.5, 2.5, 'D3', 'oh', 'oo', 0.84, false],
  [4.0, 1.5, 'F3', 'uh', 'oh', 0.78, false],
  [5.5, 1.0, 'E3', 'oh', 'mm', 0.68, false],
  [6.5, 1.5, 'D3', 'oo', 'mm', 0.74, false],
  [8.0, 2.0, 'C3', 'oh', 'oo', 0.72, false],
  [10.0, 1.5, 'A2', 'oo', 'mm', 0.64, false],
  [12.0, 3.6, 'D3', 'mm', 'oo', 0.76, false],

  // Verse 2 — Deep brotherhood unison + octave bass rising fifth!
  [16.0, 1.0, 'D3', 'oh', 'ah', 0.82, true],
  [17.0, 2.0, 'A3', 'ah', 'oh', 0.96, true],
  [19.0, 1.0, 'G3', 'oh', 'oo', 0.82, true],
  [20.0, 2.5, 'F3', 'ah', 'oh', 0.90, true],
  [22.5, 1.5, 'D3', 'oh', 'oo', 0.78, true],
  [24.0, 1.5, 'E3', 'uh', 'oh', 0.82, true],
  [25.5, 1.5, 'G3', 'oh', 'ah', 0.88, true],
  [27.0, 1.0, 'E3', 'oh', 'mm', 0.74, true],
  [28.0, 3.6, 'D3', 'oh', 'mm', 0.86, true],

  // Chorus — Noble heroic mountain swell (full low choir + octave!)
  [32.0, 1.5, 'F3', 'oh', 'ah', 0.94, true],
  [33.5, 2.5, 'A3', 'ah', 'oh', 1.00, true],
  [36.0, 1.5, 'G3', 'oh', 'oo', 0.90, true],
  [37.5, 1.5, 'E3', 'oh', 'uh', 0.82, true],
  [39.0, 1.0, 'C3', 'oh', 'oh', 0.78, true],
  [40.0, 1.5, 'G3', 'ah', 'oh', 0.95, true],
  [41.5, 1.5, 'Bb3', 'ah', 'oh', 0.98, true],
  [43.0, 1.0, 'A3', 'oh', 'ah', 0.92, true],
  [44.0, 3.6, 'A3', 'ah', 'oo', 0.94, true],

  // Cadence — Grave descent fading into mist & humming drone
  [48.0, 2.0, 'F3', 'oh', 'oo', 0.84, true],
  [50.0, 1.5, 'D3', 'oh', 'oo', 0.78, true],
  [51.5, 0.5, 'F3', 'uh', 'oh', 0.68, false],
  [52.0, 2.0, 'G3', 'oh', 'oo', 0.76, true],
  [54.0, 2.0, 'E3', 'oo', 'mm', 0.68, false],
  [56.0, 2.5, 'E3', 'oh', 'oo', 0.64, false],
  [58.5, 1.5, 'A2', 'oo', 'mm', 0.58, false],
  [60.0, 3.8, 'D3', 'mm', 'mm', 0.66, true],
];

/**
 * Create a vast 5.6-second stereo mountain-cavern convolution reverb impulse response.
 */
function createCavernReverbIR(ctx, duration = 5.6, decay = 2.65) {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * duration);
  const ir = ctx.createBuffer(2, length, sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      // Warm dark granite damping preserving deep bass choir resonance
      const damp = 0.055 + (1 - t) * 0.32;
      lp += (white - lp) * damp;
      const attack = Math.min(1, i / (sr * 0.052));
      const env = Math.pow(1 - t, decay) * attack;
      data[i] = lp * env * 0.44;
    }

    // Distinct distant mountain-wall & deep cavern early echo reflections
    const taps = ch === 0 ? [0.085, 0.168, 0.290, 0.44] : [0.105, 0.198, 0.335, 0.49];
    for (let k = 0; k < taps.length; k++) {
      const idx = Math.floor(taps[k] * sr);
      if (idx < length) data[idx] += (0.24 / (k + 1)) * (k % 2 === 0 ? 1 : -1);
    }
  }
  return ir;
}

export function createRiverAudio() {
  let ctx = null;
  let masterGain = null;
  let musicBus = null;
  let reverbSend = null;
  let ambienceBus = null;
  let riverGain = null;
  let riverFilter = null;
  let windGain = null;
  let hornDroneGain = null;
  let caveShimmerGain = null;
  let noiseBuffer = null;

  let enabled = false;
  let schedulerTimer = null;
  const BEAT_SEC = 0.86; // Heavy, solemn Misty Mountains cadence (~70 BPM)
  const LOOP_BEATS = PROGRESSION.length * 4; // 64 beats = 55.04s
  let nextBeatTime = 0;
  let currentBeat = 0;
  let prevLeadHz = NOTE_HZ.D3;
  let lastCaveName = '';

  function init() {
    if (ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 20;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.035;
    comp.release.value = 0.38;
    comp.connect(masterGain);

    musicBus = ctx.createGain();
    musicBus.gain.value = 0.72;
    musicBus.connect(comp);

    // Enormous 5.6s mountain hall & stone gorge convolution reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = createCavernReverbIR(ctx, 5.6, 2.65);
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.80;
    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 2400;
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 1.0;
    reverbSend.connect(convolver).connect(wetFilter).connect(wetGain).connect(comp);

    // 4-second looping smooth pink noise buffer
    const len = ctx.sampleRate * 4;
    noiseBuffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = noiseBuffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.153852;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
        b6 = w * 0.115926;
      }
    }

    ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 0.34;
    ambienceBus.connect(comp);

    const riverSrc = ctx.createBufferSource();
    riverSrc.buffer = noiseBuffer;
    riverSrc.loop = true;
    riverFilter = ctx.createBiquadFilter();
    riverFilter.type = 'lowpass';
    riverFilter.frequency.value = 360;
    riverFilter.Q.value = 0.65;
    riverGain = ctx.createGain();
    riverGain.gain.value = 0.20;
    riverSrc.connect(riverFilter).connect(riverGain).connect(ambienceBus);
    riverSrc.start();

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 230;
    windFilter.Q.value = 2.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0.05;
    windSrc.connect(windFilter).connect(windGain).connect(ambienceBus);
    windSrc.start();

    // Persistent brooding deep D1/D2 + A2 mountain horn-bass fifth drone (swells under the Gate!)
    hornDroneGain = ctx.createGain();
    hornDroneGain.gain.value = 0.018;
    const droneLP = ctx.createBiquadFilter();
    droneLP.type = 'lowpass';
    droneLP.frequency.value = 340;
    droneLP.Q.value = 1.0;
    droneLP.connect(hornDroneGain);
    hornDroneGain.connect(musicBus);
    hornDroneGain.connect(reverbSend);

    for (const [f, g, det] of [
      [NOTE_HZ.D2, 0.34, -4],
      [NOTE_HZ.D2, 0.32, 4],
      [NOTE_HZ.A2, 0.24, -2.5],
      [NOTE_HZ.D3, 0.12, 3],
    ]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(droneLP);
      o.start();
    }

    // Mystical crystal cavern shimmer bed (audible only when exploring inside hidden Easter-egg caves!)
    caveShimmerGain = ctx.createGain();
    caveShimmerGain.gain.value = 0.0001;
    caveShimmerGain.connect(reverbSend);
    for (const [f, det] of [[NOTE_HZ.D4, -3], [NOTE_HZ.A4, 3], [NOTE_HZ.D5, -2]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.detune.value = det;
      const g = ctx.createGain();
      g.gain.value = 0.045;
      o.connect(g).connect(caveShimmerGain);
      o.start();
    }

    nextBeatTime = ctx.currentTime + 0.12;
    currentBeat = 0;
  }

  /**
   * Deep resonant Dwarven Bass-Baritone solo / brotherhood lead note.
   * Layered detuned glottal pulse sources routed through calibrated low-male chest formants.
   */
  function triggerBaritoneVoice(time, duration, hz, vStart = 'oh', vEnd = 'oo', dyn = 0.85, octaveDouble = false) {
    const fStart = MALE_VOWELS[vStart] || MALE_VOWELS.oh;
    const fEnd = MALE_VOWELS[vEnd] || MALE_VOWELS.oo;

    const sourceSum = ctx.createGain();
    sourceSum.gain.value = 1.0;

    const glideDur = Math.min(0.18, duration * 0.22);
    const startPitch = Math.abs(hz - prevLeadHz) < hz * 0.72 ? prevLeadHz : hz * 0.95;
    prevLeadHz = hz;

    // 4 slightly detuned rich male baritone voices (plus deep sub-octave bass brotherhood when octaveDouble=true!)
    const voiceSpecs = [
      { mult: 1.0, det: -6.5, gain: 0.28, type: 'sawtooth' },
      { mult: 1.0, det: 0.0,  gain: 0.34, type: 'sawtooth' },
      { mult: 1.0, det: 6.8,  gain: 0.28, type: 'sawtooth' },
      { mult: 1.0, det: 2.0,  gain: 0.38, type: 'triangle' },
    ];
    if (octaveDouble) {
      voiceSpecs.push(
        { mult: 0.5, det: -4.5, gain: 0.38, type: 'sawtooth' },
        { mult: 0.5, det: 4.5,  gain: 0.36, type: 'sawtooth' }
      );
    }

    // Slow grave chest vibrato (4.2 Hz fading in after steady ancient attack)
    const vibOsc = ctx.createOscillator();
    vibOsc.frequency.value = 4.15 + (Math.random() - 0.5) * 0.2;
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0.001, time);
    vibGain.gain.linearRampToValueAtTime(0.001, time + Math.min(0.48, duration * 0.35));
    vibGain.gain.linearRampToValueAtTime(hz * 0.0072, time + Math.min(1.25, duration * 0.75));
    vibOsc.connect(vibGain);

    const stopAt = time + duration + 0.65;
    const oscs = [];
    for (const vs of voiceSpecs) {
      const o = ctx.createOscillator();
      o.type = vs.type;
      o.detune.value = vs.det;
      o.frequency.setValueAtTime(startPitch * vs.mult, time);
      o.frequency.exponentialRampToValueAtTime(hz * vs.mult, time + glideDur);
      vibGain.connect(o.frequency);
      const g = ctx.createGain();
      g.gain.value = vs.gain;
      o.connect(g).connect(sourceSum);
      o.start(time);
      o.stop(stopAt);
      oscs.push(o);
    }
    vibOsc.start(time);
    vibOsc.stop(stopAt);

    // Subtle gritty breathy throat air
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = noiseBuffer;
    breathSrc.loop = true;
    const breathBP = ctx.createBiquadFilter();
    breathBP.type = 'bandpass';
    breathBP.frequency.value = 1180;
    breathBP.Q.value = 1.3;
    const breathG = ctx.createGain();
    breathG.gain.value = 0.075;
    breathSrc.connect(breathBP).connect(breathG).connect(sourceSum);
    breathSrc.start(time, Math.random() * 2.0);
    breathSrc.stop(stopAt);

    // Warm dark vocal amplitude envelope
    const env = ctx.createGain();
    const atk = Math.min(0.28, duration * 0.24);
    const rel = Math.min(0.65, duration * 0.32);
    const peak = 0.24 * dyn;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + atk);
    env.gain.setValueAtTime(peak * 0.90, Math.max(time + atk, time + duration - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.45);

    // 3-band male bass-baritone formant filter bank morphing dark vowel colors
    const fWeights = [1.15, 0.58, 0.16];
    const fQs = [4.4, 6.2, 9.0];
    for (let i = 0; i < 3; i++) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = fQs[i];
      bp.frequency.setValueAtTime(fStart[i], time);
      bp.frequency.exponentialRampToValueAtTime(fEnd[i], time + duration * 0.80);
      const fg = ctx.createGain();
      fg.gain.value = fWeights[i];
      sourceSum.connect(bp).connect(fg).connect(env);
    }

    // Deep resonant chest fundamental cushion (the signature "Misty Mountains" rumble!)
    const chestLP = ctx.createBiquadFilter();
    chestLP.type = 'lowpass';
    chestLP.frequency.value = Math.max(190, hz * 1.45);
    const chestG = ctx.createGain();
    chestG.gain.value = 0.52;
    sourceSum.connect(chestLP).connect(chestG).connect(env);

    const dryG = ctx.createGain();
    dryG.gain.value = 0.46;
    const wetG = ctx.createGain();
    wetG.gain.value = 1.25;
    env.connect(dryG).connect(musicBus);
    env.connect(wetG).connect(reverbSend);
  }

  /**
   * Lush, cavernous low male humming choir pad + bowed contrabass + noble French horns.
   */
  function triggerMountainChoir(time, dur, chord) {
    // 1. Stereo deep male bass/baritone choir humming dark "Mm -> Oh -> Mm" open fifths
    chord.choir.forEach((nName, idx) => {
      const hz = NOTE_HZ[nName];
      if (!hz) return;
      const oA = ctx.createOscillator();
      oA.type = 'sawtooth';
      oA.frequency.value = hz;
      oA.detune.value = -8 + idx * 2.2;
      const oB = ctx.createOscillator();
      oB.type = 'sawtooth';
      oB.frequency.value = hz;
      oB.detune.value = 8 - idx * 1.8;

      const form = ctx.createBiquadFilter();
      form.type = 'bandpass';
      form.frequency.setValueAtTime(270, time);
      form.frequency.linearRampToValueAtTime(420, time + dur * 0.50);
      form.frequency.linearRampToValueAtTime(260, time + dur);
      form.Q.value = 2.1;

      const subLP = ctx.createBiquadFilter();
      subLP.type = 'lowpass';
      subLP.frequency.value = 290;

      const vg = ctx.createGain();
      const lvl = 0.068 / Math.sqrt(chord.choir.length);
      vg.gain.setValueAtTime(0.0001, time);
      vg.gain.linearRampToValueAtTime(lvl, time + dur * 0.30);
      vg.gain.setValueAtTime(lvl * 0.92, time + dur * 0.72);
      vg.gain.exponentialRampToValueAtTime(0.0001, time + dur + 1.35);

      const pan = ctx.createStereoPanner();
      pan.pan.value = (idx / Math.max(1, chord.choir.length - 1) - 0.5) * 0.88;

      const sum = ctx.createGain();
      oA.connect(sum);
      oB.connect(sum);
      sum.connect(form).connect(vg);
      const sg = ctx.createGain();
      sg.gain.value = 0.42;
      sum.connect(subLP).connect(sg).connect(vg);
      vg.connect(pan);
      pan.connect(musicBus);
      pan.connect(reverbSend);

      const end = time + dur + 1.45;
      oA.start(time); oB.start(time);
      oA.stop(end); oB.stop(end);
    });

    // 2. Deep noble low French Horn brass fifths during rising sections
    if (chord.brass > 0.02) {
      const bHz = NOTE_HZ[chord.bass];
      const fHz = NOTE_HZ[chord.drone5];
      for (const hz of [bHz * 2, fHz * 2]) {
        if (!hz) continue;
        const o1 = ctx.createOscillator();
        o1.type = 'sawtooth'; o1.frequency.value = hz; o1.detune.value = -3;
        const o2 = ctx.createOscillator();
        o2.type = 'sawtooth'; o2.frequency.value = hz; o2.detune.value = 3;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(220, time);
        lp.frequency.exponentialRampToValueAtTime(680 + chord.brass * 360, time + dur * 0.42);
        lp.frequency.exponentialRampToValueAtTime(240, time + dur);
        lp.Q.value = 1.4;

        const bg = ctx.createGain();
        const peak = 0.048 * chord.brass;
        bg.gain.setValueAtTime(0.0001, time);
        bg.gain.linearRampToValueAtTime(peak, time + dur * 0.36);
        bg.gain.exponentialRampToValueAtTime(0.0001, time + dur + 1.15);

        o1.connect(lp); o2.connect(lp);
        lp.connect(bg);
        bg.connect(musicBus);
        bg.connect(reverbSend);

        const end = time + dur + 1.25;
        o1.start(time); o2.start(time);
        o1.stop(end); o2.stop(end);
      }
    }
  }

  /**
   * Distant booming mountain frame-drum / taiko heartbeat.
   */
  function triggerMountainDrum(time, vel = 0.6) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, time);
    osc.frequency.exponentialRampToValueAtTime(36, time + 0.34);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.24 * vel, time + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 1.05);

    // Soft wool-mallet skin thud noise transient
    const n = ctx.createBufferSource();
    n.buffer = noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 190;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, time);
    ng.gain.linearRampToValueAtTime(0.14 * vel, time + 0.014);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);

    osc.connect(g);
    n.connect(lp).connect(ng);
    g.connect(musicBus);
    g.connect(reverbSend);
    ng.connect(reverbSend);

    osc.start(time); osc.stop(time + 1.15);
    n.start(time, Math.random() * 2.0, 0.32);
  }

  /**
   * Spare, earthy dark folk harp / lute bass pluck (low warm fifths, subtle under the male choir).
   */
  function triggerDarkHarp(time, hz, panPos = 0, vel = 0.65) {
    const o1 = ctx.createOscillator();
    o1.type = 'triangle'; o1.frequency.value = hz;
    const o2 = ctx.createOscillator();
    o2.type = 'sine'; o2.frequency.value = hz * 2.0;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(1400, hz * 4.5), time);
    lp.frequency.exponentialRampToValueAtTime(Math.max(180, hz * 1.2), time + 1.8);

    const env = ctx.createGain();
    const peak = 0.048 * vel;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 2.8);

    const g2 = ctx.createGain(); g2.gain.value = 0.22;
    const pan = ctx.createStereoPanner(); pan.pan.value = panPos;

    o1.connect(lp); o2.connect(g2).connect(lp);
    lp.connect(env).connect(pan);
    pan.connect(musicBus);
    pan.connect(reverbSend);

    o1.start(time); o2.start(time);
    o1.stop(time + 2.9); o2.stop(time + 2.9);
  }

  function playCaveDiscoveryChime() {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes = [NOTE_HZ.D4, NOTE_HZ.A4, NOTE_HZ.D5, NOTE_HZ.F4 * 2];
    notes.forEach((hz, i) => {
      const t = now + i * 0.22;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.085, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.2);
      o.connect(g).connect(reverbSend);
      o.start(t); o.stop(t + 4.4);
    });
  }

  function scheduleBeat(beatIdx, time) {
    const measureIdx = Math.floor(beatIdx / 4) % PROGRESSION.length;
    const subBeat = beatIdx % 4;
    const chord = PROGRESSION[measureIdx];

    if (subBeat === 0) {
      triggerMountainChoir(time, BEAT_SEC * 4, chord);
      if (chord.drums > 0.05) triggerMountainDrum(time, chord.drums);
    } else if (subBeat === 2 && chord.drums > 0.38) {
      triggerMountainDrum(time, chord.drums * 0.56);
    } else if (subBeat === 3 && chord.drums > 0.72) {
      // Heavy triplet pick-up drum roll leading into next heroic bar!
      triggerMountainDrum(time + BEAT_SEC * 0.66, chord.drums * 0.36);
    }

    // Sparse low plucked fifths on beats 0 and 2
    if (subBeat === 0 || subBeat === 2) {
      const hName = chord.harp[subBeat % chord.harp.length];
      const hHz = NOTE_HZ[hName];
      if (hHz) triggerDarkHarp(time, hHz, subBeat === 0 ? -0.35 : 0.35, subBeat === 0 ? 0.75 : 0.52);
    }

    // Solo / brotherhood deep baritone-bass melody
    for (let i = 0; i < BARITONE_MELODY.length; i++) {
      const [sBeat, durB, nName, vA, vB, dyn, oct] = BARITONE_MELODY[i];
      if (sBeat >= beatIdx && sBeat < beatIdx + 1) {
        const offset = (sBeat - beatIdx) * BEAT_SEC;
        const hz = NOTE_HZ[nName];
        if (hz) triggerBaritoneVoice(time + offset, durB * BEAT_SEC, hz, vA, vB, dyn, oct);
      }
    }
  }

  function runScheduler() {
    if (!ctx || !enabled || ctx.state !== 'running') return;
    const lookAhead = 0.30;
    while (nextBeatTime < ctx.currentTime + lookAhead) {
      scheduleBeat(currentBeat, nextBeatTime);
      nextBeatTime += BEAT_SEC;
      currentBeat = (currentBeat + 1) % LOOP_BEATS;
    }
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    if (enabled) {
      init();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().then(() => {
          nextBeatTime = ctx.currentTime + 0.08;
          runScheduler();
        }).catch(() => {});
      } else if (ctx) {
        nextBeatTime = Math.max(nextBeatTime, ctx.currentTime + 0.06);
      }
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(0.80, ctx.currentTime, 0.55);
      }
      if (!schedulerTimer) {
        schedulerTimer = window.setInterval(runScheduler, 80);
      }
    } else {
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.35);
      }
      if (schedulerTimer) {
        window.clearInterval(schedulerTimer);
        schedulerTimer = null;
      }
    }
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function playOarSplash(intensity = 0.50) {
    if (!enabled || !ctx || !noiseBuffer || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(580, now);
    filter.frequency.exponentialRampToValueAtTime(200, now + 0.45);
    filter.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08 * intensity, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.50);

    src.connect(filter).connect(g).connect(ambienceBus);
    src.start(now, Math.random() * 2.5, 0.55);
  }

  function update(listenerX, listenerZ, speed, { isEagle = false, altitude = 0, caveName = '' } = {}) {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    if (caveName && caveName !== lastCaveName) {
      playCaveDiscoveryChime();
    }
    lastCaveName = caveName;

    const inCave = caveName ? 1.0 : 0.0;
    const gateNear = Math.exp(-(listenerZ * listenerZ) / (225 * 225));
    const speedFactor = isEagle ? Math.min(1, Math.abs(speed) / 90) : Math.min(1, Math.abs(speed) / 11);
    const altDamp = isEagle ? Math.max(0.18, 1.0 - altitude / 420) : 1.0;

    let wfNear = 0;
    for (const wf of WATERFALL_SPECS) {
      const d = Math.hypot(listenerX - wf.x, listenerZ - wf.z);
      wfNear = Math.max(wfNear, Math.exp(-(d * d) / (115 * 115)));
    }

    const eagleWind = isEagle ? 0.07 + speedFactor * 0.22 + Math.min(0.08, altitude / 2400) : 0;
    riverFilter.frequency.setTargetAtTime(inCave ? 210 : (320 + speedFactor * 200 + wfNear * 720), now, 0.30);
    riverGain.gain.setTargetAtTime((0.15 + speedFactor * 0.09 + wfNear * 0.25) * altDamp * (inCave ? 0.48 : 1.0), now, 0.30);
    windGain.gain.setTargetAtTime(inCave ? 0.025 : (0.045 + gateNear * 0.08 + eagleWind), now, 0.45);
    hornDroneGain.gain.setTargetAtTime(0.016 + gateNear * 0.068 + inCave * 0.022, now, 1.1);
    caveShimmerGain.gain.setTargetAtTime(inCave ? 0.38 : 0.0001, now, 0.85);
  }

  /**
   * Ensure Web Audio context is awake for interactive player cues (Horn of Gondor, Eagle Scream, footsteps)
   * even when ambient music is toggled off!
   */
  function wakeSfxOut() {
    init();
    if (!ctx) return null;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const out = ctx.createGain();
    out.gain.value = 0.88;
    out.connect(ctx.destination);
    return out;
  }

  /**
   * Monumental Horn of Gondor (Boromir's cloven great-horn):
   * Deep heroic brassy saw/triangle fundamental cadence (D3 -> F3 -> A3) with breath chiff attack,
   * formant brass bell resonance, and 4 rolling stereo canyon slapback echoes off the 360m Argonath walls!
   */
  let lastHornAt = -10;
  function playHornOfGondor() {
    const sfxOut = wakeSfxOut();
    if (!sfxOut || !ctx) return false;
    const now = ctx.currentTime;
    if (now - lastHornAt < 1.2) return false;
    lastHornAt = now;

    // Classic Gondorian noble minor-triad rising horn call: D3 (short) -> F3 (short) -> A3 (long swell) -> D3 tail?
    // Even more iconic: deep resolute D2/D3 resonant blast rising cleanly a heroic fifth to A3 and settling on D3!
    const notes = [
      { off: 0.00, dur: 0.58, hz: 146.83, amp: 0.24 }, // D3 call
      { off: 0.52, dur: 2.35, hz: 220.00, amp: 0.30 }, // A3 mighty heroic sustained peak!
      { off: 2.68, dur: 1.45, hz: 174.61, amp: 0.21 }, // F3 noble mournful Gondor bend
    ];

    const hornBus = ctx.createGain();
    hornBus.gain.value = 1.0;
    hornBus.connect(sfxOut);

    // 4 stereo canyon cliff slapback echoes bouncing left <-> right across the River Anduin gorge!
    const echoes = [
      { delay: 0.54, gain: 0.36, pan: -0.68, cutoff: 820 },
      { delay: 1.18, gain: 0.23, pan:  0.72, cutoff: 600 },
      { delay: 1.92, gain: 0.14, pan: -0.52, cutoff: 430 },
      { delay: 2.75, gain: 0.08, pan:  0.44, cutoff: 310 },
    ];
    for (const ec of echoes) {
      const d = ctx.createDelay(4.0);
      d.delayTime.value = ec.delay;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = ec.cutoff;
      const g = ctx.createGain();
      g.gain.value = ec.gain;
      const p = ctx.createStereoPanner();
      p.pan.value = ec.pan;
      hornBus.connect(d).connect(lp).connect(g).connect(p).connect(sfxOut);
    }

    for (const n of notes) {
      const t = now + n.off;
      const sum = ctx.createGain();
      // Slightly detuned unison sawtooth brass + sub-octave carved-ivory horn chest body + subtle lip bend
      const partials = [
        { type: 'sawtooth', mul: 1.0, det: -5.5, g: 0.45 },
        { type: 'sawtooth', mul: 1.0, det:  5.5, g: 0.45 },
        { type: 'sawtooth', mul: 0.5, det:  0.0, g: 0.32 }, // deep booming D2/A2 body!
        { type: 'triangle', mul: 2.0, det:  2.2, g: 0.16 },
      ];
      for (const pt of partials) {
        const osc = ctx.createOscillator();
        osc.type = pt.type;
        // Authentic lip-embouchure pitch scoop at note onset!
        osc.frequency.setValueAtTime(n.hz * pt.mul * 0.968, t);
        osc.frequency.exponentialRampToValueAtTime(n.hz * pt.mul, t + 0.14);
        osc.frequency.setValueAtTime(n.hz * pt.mul, t + n.dur * 0.78);
        osc.frequency.exponentialRampToValueAtTime(n.hz * pt.mul * 0.985, t + n.dur + 0.35);
        osc.detune.value = pt.det;
        const pg = ctx.createGain();
        pg.gain.value = pt.g;
        osc.connect(pg).connect(sum);
        osc.start(t);
        osc.stop(t + n.dur + 0.55);
      }

      // Soft warm air breath chiff transient at attack
      if (noiseBuffer) {
        const ns = ctx.createBufferSource();
        ns.buffer = noiseBuffer;
        const nbp = ctx.createBiquadFilter();
        nbp.type = 'bandpass'; nbp.frequency.value = n.hz * 3.1; nbp.Q.value = 1.8;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.11, t + 0.05);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        ns.connect(nbp).connect(ng).connect(sum);
        ns.start(t, Math.random() * 2.0, 0.38);
      }

      // Dynamic brass bell filter flare (blossoms warmly mid-note!)
      const bellLP = ctx.createBiquadFilter();
      bellLP.type = 'lowpass';
      bellLP.Q.value = 1.9;
      bellLP.frequency.setValueAtTime(280, t);
      bellLP.frequency.exponentialRampToValueAtTime(1180, t + Math.min(0.32, n.dur * 0.35));
      bellLP.frequency.exponentialRampToValueAtTime(640, t + n.dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(n.amp, t + 0.13);
      env.gain.setValueAtTime(n.amp * 0.92, t + n.dur * 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, t + n.dur + 0.45);

      sum.connect(bellLP).connect(env).connect(hornBus);
    }

    if (enabled && reverbSend) hornBus.connect(reverbSend);
    return true;
  }

  /**
   * Fierce soaring raptor cry of Landroval, Prince of Eagles:
   * Iconic piercing downward-gliding golden/red-tail eagle scream (`kree-ee-aaar!`)
   * with avian syrinx FM rasp, dual upper harmonic formants, and wide mountain canyon echo!
   */
  let lastScreamAt = -10;
  function playEagleScream() {
    const sfxOut = wakeSfxOut();
    if (!sfxOut || !ctx) return false;
    const now = ctx.currentTime;
    if (now - lastScreamAt < 0.85) return false;
    lastScreamAt = now;

    const cryBus = ctx.createGain();
    cryBus.gain.value = 0.85;
    cryBus.connect(sfxOut);

    // Mountain sky stereo echoes
    for (const [delay, gVal, panV, cut] of [[0.42, 0.32, -0.62, 2600], [0.95, 0.18, 0.65, 1900], [1.62, 0.09, -0.4, 1400]]) {
      const dl = ctx.createDelay(3.0); dl.delayTime.value = delay;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut;
      const g = ctx.createGain(); g.gain.value = gVal;
      const p = ctx.createStereoPanner(); p.pan.value = panV;
      cryBus.connect(dl).connect(lp).connect(g).connect(p).connect(sfxOut);
    }

    const dur = 1.48;
    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    // Signature soaring raptor pitch sweep: sharp rise 2250 -> 3220 Hz, fierce descending wail -> 1620 Hz!
    carrier.frequency.setValueAtTime(2220, now);
    carrier.frequency.exponentialRampToValueAtTime(3240, now + 0.14);
    carrier.frequency.exponentialRampToValueAtTime(2720, now + 0.56);
    carrier.frequency.exponentialRampToValueAtTime(1640, now + dur);

    // Dual slightly-detuned harmonic syrinx voice for wild realistic hoarse eagle edge
    const carrier2 = ctx.createOscillator();
    carrier2.type = 'triangle';
    carrier2.frequency.setValueAtTime(1110, now);
    carrier2.frequency.exponentialRampToValueAtTime(1620, now + 0.14);
    carrier2.frequency.exponentialRampToValueAtTime(820, now + dur);

    // Rapid vocal-tract rasp FM modulation (~48 Hz trill!)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(46, now);
    lfo.frequency.linearRampToValueAtTime(28, now + dur);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(145, now);
    lfoGain.gain.exponentialRampToValueAtTime(45, now + dur);
    lfo.connect(lfoGain).connect(carrier.frequency);

    // Dual nasal raptor formant bandpass filters
    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass'; bp1.Q.value = 3.6;
    bp1.frequency.setValueAtTime(2950, now);
    bp1.frequency.exponentialRampToValueAtTime(1850, now + dur);

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass'; bp2.Q.value = 4.8;
    bp2.frequency.setValueAtTime(4400, now);
    bp2.frequency.exponentialRampToValueAtTime(2700, now + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.08);
    env.gain.setValueAtTime(0.21, now + 0.42);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const sum = ctx.createGain();
    const g2 = ctx.createGain(); g2.gain.value = 0.28;
    carrier.connect(sum);
    carrier2.connect(g2).connect(sum);

    // Breathy rasp noise hiss inside the beak shriek
    if (noiseBuffer) {
      const ns = ctx.createBufferSource();
      ns.buffer = noiseBuffer;
      const nbp = ctx.createBiquadFilter();
      nbp.type = 'bandpass'; nbp.frequency.setValueAtTime(3400, now); nbp.Q.value = 2.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.18, now + 0.10);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.9);
      ns.connect(nbp).connect(ng).connect(sum);
      ns.start(now, Math.random() * 2.0, dur);
    }

    sum.connect(bp1).connect(env);
    const f2g = ctx.createGain(); f2g.gain.value = 0.42;
    sum.connect(bp2).connect(f2g).connect(env);
    env.connect(cryBus);

    carrier.start(now); carrier2.start(now); lfo.start(now);
    carrier.stop(now + dur + 0.1); carrier2.stop(now + dur + 0.1); lfo.stop(now + dur + 0.1);
    if (enabled && reverbSend) cryBus.connect(reverbSend);
    return true;
  }

  /** Soft natural boot footstep tap on ancient Overlook timber & Gondorian marble */
  function playStoneFootstep(isSprint = false) {
    if (!enabled || !ctx || !noiseBuffer || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420 + Math.random() * 190;
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    const amp = isSprint ? 0.055 : 0.032;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    src.connect(bp).connect(g).connect(ambienceBus);
    src.start(now, Math.random() * 2.5, 0.11);
  }

  return {
    toggle,
    setEnabled,
    isEnabled: () => enabled,
    playOarSplash,
    playHornOfGondor,
    playEagleScream,
    playStoneFootstep,
    update,
  };
}
