/** Every sound is synthesised here: engines, impacts, chimes and a slow four-chord score. */
import { clamp, lerp } from './rng.js';

const BPM = 92;
const STEP = 60 / BPM / 4;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// Dm9, Bbmaj7, Gm9, A7sus: bass note, then the pad above it.
const CHORDS = [[38, [57, 60, 64, 65]], [34, [57, 58, 62, 65]], [31, [58, 62, 65, 69]], [33, [57, 62, 64, 67]]];
const LEAD = [0, null, null, 2, null, null, 3, null, 1, null, null, 2, null, 3, null, null];

export function createAudio() {
  let ctx = null;
  let nodes = null;
  let muted = false;
  let timer = 0;
  let step = 0;
  let next = 0;
  let heat = 0;

  const env = (param, t, peak, attack, release) => {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + release);
  };

  function start() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    master.connect(limiter).connect(ctx.destination);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Room: a short noise tail and a dotted-eighth echo.
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2.4, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.34;
    verb.connect(wet).connect(master);
    const echo = ctx.createDelay(1);
    echo.delayTime.value = STEP * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    echo.connect(fb).connect(echo);
    echo.connect(verb);
    echo.connect(master);

    const music = ctx.createGain();
    music.gain.value = 0.5;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1400;
    tone.connect(music);
    music.connect(master);
    music.connect(verb);

    // Engine: two detuned saws under a filter, plus rushing air.
    const engine = ctx.createGain();
    engine.gain.value = 0;
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 240;
    body.Q.value = 3;
    const saws = [52, 52.7, 104.6].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = [0.3, 0.3, 0.12][i];
      o.connect(g).connect(body);
      o.start();
      return [o, f];
    });
    body.connect(engine);
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const airBand = ctx.createBiquadFilter();
    airBand.type = 'bandpass';
    airBand.frequency.value = 500;
    airBand.Q.value = 0.6;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.18;
    air.connect(airBand).connect(airGain).connect(engine);
    air.start();
    engine.connect(master);

    // The city: a low roar of traffic, and a siren that swells when a chase comes by.
    const street = ctx.createBufferSource();
    street.buffer = noise;
    street.loop = true;
    street.playbackRate.value = 0.7;
    const streetTone = ctx.createBiquadFilter();
    streetTone.type = 'lowpass';
    streetTone.frequency.value = 220;
    const roar = ctx.createGain();
    roar.gain.value = 0;
    street.connect(streetTone).connect(roar).connect(master);
    street.start();
    const siren = ctx.createGain();
    siren.gain.value = 0;
    const wail = ctx.createOscillator();
    wail.type = 'triangle';
    wail.frequency.value = 780;
    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.42;
    const depth = ctx.createGain();
    depth.gain.value = 260;
    sweep.connect(depth).connect(wail.frequency);
    wail.connect(siren);
    siren.connect(verb);
    siren.connect(master);
    wail.start();
    sweep.start();

    nodes = { roar, streetTone, siren, wail, master, noise, verb, echo, tone, music, engine, body, saws, airBand, airGain };
    next = ctx.currentTime + 0.1;
    timer = setInterval(schedule, 60);
  }

  function voice(type, f, t, peak, attack, release, out, detune = 0) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    env(g.gain, t, peak, attack, release);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + attack + release + 0.05);
    return o;
  }

  function hiss(t, { from, to, peak, attack, release, q = 1, type = 'bandpass', out = nodes.master }) {
    const s = ctx.createBufferSource();
    s.buffer = nodes.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + attack + release);
    const g = ctx.createGain();
    env(g.gain, t, peak, attack, release);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random());
    s.stop(t + attack + release + 0.05);
  }

  function schedule() {
    if (ctx.state !== 'running') return;
    if (next < ctx.currentTime - 0.5) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.2) {
      const s = step % 16;
      const bar = Math.floor(step / 16);
      const [root, pad] = CHORDS[Math.floor(bar / 2) % 4];
      if (step % 32 === 0) {
        for (const n of pad) for (const d of [-7, 7]) voice('sawtooth', hz(n), next, 0.022, 1.4, STEP * 32 - 0.6, nodes.tone, d);
      }
      if (s % 2 === 0) voice('sawtooth', hz(root + (s === 14 ? 12 : 0)), next, 0.15 * (s % 4 ? 0.65 : 1), 0.008, 0.20, nodes.tone);
      if (s % 8 === 0) {
        const k = voice('sine', 120, next, 0.55, 0.004, 0.22, nodes.music);
        k.frequency.exponentialRampToValueAtTime(42, next + 0.12);
      }
      if (heat > 0.12 && s % 4 === 2) hiss(next, { from: 9000, to: 7000, peak: 0.05 * Math.min(1, heat * 2), attack: 0.002, release: 0.05, type: 'highpass', out: nodes.music });
      if (heat > 0.3 && s % 16 === 8) hiss(next, { from: 1900, to: 900, peak: 0.16, attack: 0.002, release: 0.16, q: 0.7, out: nodes.music });
      const l = LEAD[(s + bar * 3) % 16];
      if (l !== null && bar % 4 !== 3) voice('triangle', hz(pad[l] + 12), next, 0.045, 0.006, 0.34, nodes.echo);
      next += STEP;
      step++;
    }
  }

  const ready = () => ctx && ctx.state === 'running' && !muted;

  return {
    start,
    get muted() { return muted; },
    setMuted(v) {
      muted = v;
      if (nodes) nodes.master.gain.setTargetAtTime(v ? 0 : 0.8, ctx.currentTime, 0.05);
    },
    suspend() { ctx?.suspend(); },
    resume() { ctx?.resume(); },
    /** @param speed 0..1 of the fastest the ship goes  @param level engine loudness */
    engine(speed, boost, level, combo) {
      if (!ctx || !nodes) return;
      const t = ctx.currentTime;
      heat = clamp((combo - 1) / 4, 0, 1);
      for (const [o, f] of nodes.saws) o.frequency.setTargetAtTime(f * lerp(0.8, 1.5, speed) * (boost ? 1.22 : 1), t, 0.18);
      nodes.body.frequency.setTargetAtTime(lerp(180, 420, speed) + (boost ? 520 : 0), t, 0.12);
      nodes.airBand.frequency.setTargetAtTime(lerp(320, 900, speed) + (boost ? 700 : 0), t, 0.2);
      nodes.airGain.gain.setTargetAtTime(boost ? 0.42 : 0.18, t, 0.12);
      nodes.engine.gain.setTargetAtTime(level * 0.30, t, 0.15);
      nodes.tone.frequency.setTargetAtTime(1000 + heat * 2600, t, 0.6);
    },
    /** @param low 1 at street level, 0 far above  @param chase 1 with a patrol car alongside  @param shift Doppler, about 1 */
    town(low, chase, shift) {
      if (!ctx || !nodes) return;
      const t = ctx.currentTime;
      nodes.roar.gain.setTargetAtTime(0.05 + low * 0.34, t, 0.4);
      nodes.streetTone.frequency.setTargetAtTime(150 + low * 420, t, 0.4);
      nodes.siren.gain.setTargetAtTime(chase * chase * 0.10, t, 0.15);
      nodes.wail.detune.setTargetAtTime(1200 * Math.log2(shift), t, 0.1);
    },
    firework(near) {
      if (!ready()) return;
      const t = ctx.currentTime + 1.2 + (1 - near) * 1.6;
      hiss(t, { from: 700, to: 70, peak: 0.05 + near * 0.16, attack: 0.004, release: 0.9, q: 0.4, type: 'lowpass', out: nodes.verb });
    },
    cell(combo) {
      if (!ready()) return;
      const t = ctx.currentTime;
      const n = [74, 77, 79, 81, 84, 86, 89, 91][Math.min(7, combo - 1)];
      voice('sine', hz(n), t, 0.12, 0.004, 0.26, nodes.echo);
      voice('sine', hz(n + 12), t, 0.04, 0.004, 0.16, nodes.master);
    },
    repair() {
      if (!ready()) return;
      [62, 69, 74, 81].forEach((n, i) => voice('triangle', hz(n), ctx.currentTime + i * 0.07, 0.14, 0.01, 0.4, nodes.echo));
    },
    near() {
      if (!ready()) return;
      hiss(ctx.currentTime, { from: 2600, to: 320, peak: 0.55, attack: 0.05, release: 0.36, q: 1.4 });
    },
    roll() {
      if (!ready()) return;
      hiss(ctx.currentTime, { from: 500, to: 2400, peak: 0.34, attack: 0.12, release: 0.3, q: 1.1 });
    },
    boost() {
      if (!ready()) return;
      const t = ctx.currentTime;
      hiss(t, { from: 260, to: 1500, peak: 0.5, attack: 0.05, release: 0.7, q: 0.5 });
      voice('sine', 64, t, 0.4, 0.01, 0.4, nodes.master).frequency.exponentialRampToValueAtTime(34, t + 0.4);
    },
    hit(final) {
      if (!ready()) return;
      const t = ctx.currentTime;
      hiss(t, { from: 3200, to: 110, peak: 0.95, attack: 0.003, release: final ? 1.7 : 0.6, q: 0.4, type: 'lowpass' });
      voice('sine', 110, t, 0.8, 0.003, final ? 1.2 : 0.45, nodes.master).frequency.exponentialRampToValueAtTime(28, t + 0.4);
      if (final) hiss(t + 0.12, { from: 900, to: 60, peak: 0.6, attack: 0.02, release: 2.4, q: 0.4, type: 'lowpass', out: nodes.verb });
    },
    stop() { clearInterval(timer); ctx?.close(); },
  };
}
