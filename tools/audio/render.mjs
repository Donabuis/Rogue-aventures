// Renders the game's sound and music from the original synthesis code.
//
// The web edition ships no audio files. acoustics.mjs computes every sample (piano and flute
// notes, ten effects, two landscape beds) and dominion-feedback.mjs plays them through a small
// Web Audio graph: one gain per note with a release, a stereo panner, a music bus with four
// panned early reflections, and a scheduler that walks the two scores in turn.
//
// This script runs those modules unchanged, straight from game/rules:
//   effects    effect(name), written as it is                       -> 16-bit WAV, mono, 24 kHz
//   landscape  landscape(kind, channel), already a seamless loop     -> Ogg Vorbis, stereo, 24 kHz
//   music      the original player (createFeedback) performing both  -> Ogg Vorbis, stereo, 48 kHz
//              scores on the offline stage below
// and writes game/assets/audio with a manifest that the native AudioDirector reads.
//
//   node tools/audio/render.mjs        (Node 22 or newer; ffmpeg with libvorbis on PATH, or FFMPEG=/path/to/ffmpeg)
//
// Every file holds its channel at full level; "gain" in the manifest is the level the original
// gives that channel at its default settings, so the game mixes them exactly as the page does.

import { spawnSync } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const rulesDir = join(here, "../../game/rules");
const outDir = join(here, "../../game/assets/audio");
const ffmpeg = process.env.FFMPEG || "ffmpeg";

/** Sample rate of the music render: what an Android phone's audio context runs at. */
const STAGE_RATE = 48000;
/** Vorbis quality (-q:a) for the score and the landscape loops. */
const QUALITY = 6;
/** Loudest sample a file may hold; a louder render is turned down and its manifest gain raised to match. */
const CEILING = 0.89;

// ---------------------------------------------------------------- offline Web Audio
// The handful of Web Audio nodes the original uses, rendered ahead of time and to the letter of
// the specification: starts placed between frames, linear resampling of buffers (as browsers
// do), per-sample setTargetAtTime curves, equal-power panning with separate laws for mono and
// stereo input, and mono-to-stereo up-mixing.
//
// It is written here rather than taken from a package: node-web-audio-api (2.2) runs a
// setTargetAtTime curve before its start time, which turns the original's note release into a
// blast, and its next release does not load without a sound server's library. With that fault
// worked around and note starts rounded to whole frames (the package keeps time too coarsely
// for more), its render of both scores and this one agree to -84 dB or better.

const QUANTUM = 128;

class Param {
  #steady;
  #curve = null;
  #pending = [];
  constructor(value) {
    this.#steady = value;
  }
  get value() {
    return this.#steady;
  }
  set value(v) {
    this.#steady = v;
    this.#curve = null;
  }
  cancelScheduledValues(time) {
    this.#pending = this.#pending.filter((event) => event.time < time);
  }
  setTargetAtTime(target, time, constant) {
    this.#pending.push({ target, time, constant });
    this.#pending.sort((a, b) => a.time - b.time);
  }
  #valueAt(time) {
    const c = this.#curve;
    return c ? c.target + (c.from - c.target) * Math.exp(-(time - c.time) / c.constant) : this.#steady;
  }
  #at(time) {
    while (this.#pending.length && this.#pending[0].time <= time) {
      const next = this.#pending.shift();
      this.#curve = { ...next, from: this.#valueAt(next.time) };
    }
    // Forty time constants on, the curve equals its target to the last bit.
    if (this.#curve && time - this.#curve.time > 40 * this.#curve.constant) this.value = this.#curve.target;
    return this.#valueAt(time);
  }
  /** One quantum of values: a number while the parameter is steady, otherwise one value per frame. */
  quantum(frame, rate, into) {
    if (!this.#curve && !(this.#pending.length && this.#pending[0].time < (frame + QUANTUM) / rate)) return this.#steady;
    for (let i = 0; i < QUANTUM; i++) into[i] = this.#at((frame + i) / rate);
    return into;
  }
}

class Node {
  inputs = new Set();
  outputs = new Set();
  #frame = -1;
  #output = null;
  #left = new Float64Array(QUANTUM);
  #right = new Float64Array(QUANTUM);
  constructor(stage) {
    this.stage = stage;
  }
  connect(to) {
    this.outputs.add(to);
    to.inputs.add(this);
    return to;
  }
  disconnect() {
    for (const to of this.outputs) to.inputs.delete(this);
    this.outputs.clear();
  }
  /** This quantum's output, computed once however many nodes listen: channel count, and data (null for silence). */
  pull() {
    if (this.#frame !== this.stage.frame) {
      this.#frame = this.stage.frame;
      this.#output = this.process();
    }
    return this.#output;
  }
  /** This node's own cleared buffers for one quantum. */
  fresh(channels) {
    this.#left.fill(0);
    if (channels > 1) this.#right.fill(0);
    return channels > 1 ? [this.#left, this.#right] : [this.#left];
  }
  /** The inputs summed; a mono input goes to both sides of a stereo sum. */
  mix() {
    let channels = 1;
    const heard = [];
    for (const input of this.inputs) {
      const output = input.pull();
      channels = Math.max(channels, output.channels);
      if (output.data) heard.push(output);
    }
    if (!heard.length) return { channels, data: null };
    const data = this.fresh(channels);
    for (const output of heard)
      for (let c = 0; c < channels; c++) {
        const from = output.data[Math.min(c, output.channels - 1)];
        const to = data[c];
        for (let i = 0; i < QUANTUM; i++) to[i] += from[i];
      }
    return { channels, data };
  }
  process() {
    return this.mix();
  }
}

class Gain extends Node {
  gain = new Param(1);
  #values = new Float64Array(QUANTUM);
  process() {
    const mixed = this.mix();
    if (!mixed.data) return mixed;
    const gain = this.gain.quantum(this.stage.frame, this.stage.sampleRate, this.#values);
    for (const channel of mixed.data) {
      if (typeof gain === "number") for (let i = 0; i < QUANTUM; i++) channel[i] *= gain;
      else for (let i = 0; i < QUANTUM; i++) channel[i] *= gain[i];
    }
    return mixed;
  }
}

class BufferSource extends Node {
  buffer = null;
  loop = false;
  onended = null;
  playbackRate = new Param(1);
  #start = Infinity;
  #stop = Infinity;
  #position = null;
  #over = false;
  #samples = null;
  start(when = 0) {
    this.#start = Math.max(when, this.stage.currentTime);
  }
  stop(when = 0) {
    this.#stop = Math.max(when, this.stage.currentTime);
  }
  #end() {
    this.#over = true;
    this.stage.ended.push(this);
  }
  process() {
    const { frame, sampleRate } = this.stage;
    const buffer = this.buffer;
    const channels = buffer ? buffer.numberOfChannels : 1;
    if (this.#over || !buffer || (frame + QUANTUM) / sampleRate <= this.#start) return { channels, data: null };
    const pace = (this.playbackRate.value * buffer.sampleRate) / sampleRate;
    const samples = (this.#samples ??= Array.from({ length: channels }, (_, c) => buffer.getChannelData(c)));
    const data = this.fresh(channels);
    for (let i = 0; i < QUANTUM; i++) {
      const time = (frame + i) / sampleRate;
      if (time < this.#start) continue;
      if (time >= this.#stop) {
        this.#end();
        break;
      }
      // The buffer's first sample sits exactly at the start time, wherever that falls between frames.
      this.#position ??= (time - this.#start) * sampleRate * pace;
      if (this.#position >= buffer.length) {
        if (!this.loop) {
          this.#end();
          break;
        }
        this.#position %= buffer.length;
      }
      const whole = Math.floor(this.#position);
      const part = this.#position - whole;
      const after = whole + 1 < buffer.length ? whole + 1 : this.loop ? 0 : whole;
      for (let c = 0; c < channels; c++) data[c][i] = samples[c][whole] + (samples[c][after] - samples[c][whole]) * part;
      this.#position += pace;
    }
    return { channels, data };
  }
}

class StereoPanner extends Node {
  pan = new Param(0);
  #left = new Float64Array(QUANTUM);
  #right = new Float64Array(QUANTUM);
  process() {
    const input = this.mix();
    if (!input.data) return { channels: 2, data: null };
    const pan = Math.max(-1, Math.min(1, this.pan.value));
    const left = this.#left;
    const right = this.#right;
    if (input.channels === 1) {
      const angle = ((pan + 1) * Math.PI) / 4;
      const toLeft = Math.cos(angle);
      const toRight = Math.sin(angle);
      for (let i = 0; i < QUANTUM; i++) {
        left[i] = input.data[0][i] * toLeft;
        right[i] = input.data[0][i] * toRight;
      }
    } else {
      const angle = ((pan <= 0 ? pan + 1 : pan) * Math.PI) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const [l, r] = input.data;
      for (let i = 0; i < QUANTUM; i++) {
        left[i] = pan <= 0 ? l[i] + r[i] * cos : l[i] * cos;
        right[i] = pan <= 0 ? r[i] * sin : r[i] + l[i] * sin;
      }
    }
    return { channels: 2, data: [left, right] };
  }
}

class Delay extends Node {
  delayTime = new Param(0);
  #line;
  #write = 0;
  #quiet = Infinity;
  #stereo = 0;
  #left = new Float64Array(QUANTUM);
  #right = new Float64Array(QUANTUM);
  constructor(stage, longest) {
    super(stage);
    const size = Math.ceil(longest * stage.sampleRate) + QUANTUM + 2;
    this.#line = [new Float64Array(size), new Float64Array(size)];
  }
  process() {
    const input = this.mix();
    const size = this.#line[0].length;
    const delay = this.delayTime.value * this.stage.sampleRate;
    const whole = Math.floor(delay);
    const part = delay - whole;
    // What is still in the line keeps its channels and is heard out before the node falls silent.
    this.#stereo = input.channels === 2 ? size : Math.max(0, this.#stereo - QUANTUM);
    this.#quiet = input.data ? 0 : this.#quiet + QUANTUM;
    const channels = this.#stereo > 0 ? 2 : 1;
    const out = this.#quiet > whole + 1 + QUANTUM ? null : [this.#left, this.#right].slice(0, channels);
    for (let c = 0; c < 2; c++) {
      const line = this.#line[c];
      const from = input.data ? input.data[Math.min(c, input.channels - 1)] : null;
      for (let i = 0; i < QUANTUM; i++) {
        const at = (this.#write + i) % size;
        line[at] = from ? from[i] : 0;
        if (!out || c >= channels) continue;
        const near = line[(at - whole + size) % size];
        const far = line[(at - whole - 1 + size) % size];
        out[c][i] = near + (far - near) * part;
      }
    }
    this.#write = (this.#write + QUANTUM) % size;
    return { channels, data: out };
  }
}

/** An audio context whose clock moves only when it is told to render. */
class Stage {
  frame = 0;
  state = "running";
  onstatechange = null;
  ended = [];
  constructor(seconds, sampleRate) {
    this.sampleRate = sampleRate;
    const frames = Math.ceil((seconds * sampleRate) / QUANTUM) * QUANTUM;
    this.left = new Float32Array(frames);
    this.right = new Float32Array(frames);
    this.destination = new Node(this);
  }
  get currentTime() {
    return this.frame / this.sampleRate;
  }
  createGain() {
    return new Gain(this);
  }
  createBufferSource() {
    return new BufferSource(this);
  }
  createStereoPanner() {
    return new StereoPanner(this);
  }
  createDelay(longest = 1) {
    return new Delay(this, longest);
  }
  createBuffer(numberOfChannels, length, sampleRate) {
    const channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    return { numberOfChannels, length, sampleRate, duration: length / sampleRate, getChannelData: (c) => channels[c] };
  }
  async suspend() {}
  async resume() {}
  async close() {}
  /** Renders whole quanta until the clock has reached this time. */
  advance(time) {
    while (this.currentTime < time) {
      if (this.frame >= this.left.length) throw new Error("The stage is shorter than the performance.");
      const output = this.destination.pull();
      if (output.data) {
        this.left.set(output.data[0], this.frame);
        this.right.set(output.data[output.channels - 1], this.frame);
      }
      this.frame += QUANTUM;
      for (const source of this.ended.splice(0)) source.onended?.();
    }
  }
}

// ---------------------------------------------------------------- the original player, offline
// As much of a browser as dominion-feedback.mjs touches: saved settings, a visible page, and an
// audio context, which is the stage above.

const browser = { saved: {}, stage: null };
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => JSON.stringify(browser.saved), setItem() {} },
});
globalThis.document = { hidden: false, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.AudioContext = function () {
  return browser.stage;
};

const original = (name) => import(pathToFileURL(join(rulesDir, name)).href);
const { rate, effect, landscape } = await original("acoustics.mjs");
const { createFeedback, scores } = await original("dominion-feedback.mjs");

/**
 * Starts the original player on a fresh stage. Its note scheduler normally runs on a 155 ms
 * interval timer; here the timer is handed back instead, so the caller can run the scheduler in
 * step with the stage's clock.
 */
function openPlayer(saved, seconds) {
  browser.saved = saved;
  browser.stage = new Stage(seconds, STAGE_RATE);
  const timers = [];
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (callback, ms) => timers.push({ callback, every: ms / 1000 });
  let player;
  try {
    player = createFeedback();
    player.unlock();
  } finally {
    globalThis.setInterval = realSetInterval;
  }
  if (player.status().failed) throw new Error("The original player gave up while starting.");
  return { player, stage: browser.stage, scheduler: timers[0] };
}

/**
 * Lets the original player perform every score, and returns each as it sounds once the player is
 * running: the piece it starts cold with (its buses still fading in) is played through and
 * dropped, the following round is kept.
 */
function performScores() {
  // dominion-feedback.mjs: the next score begins this long after the scheduler finds the last one over.
  const REST = 0.16;
  const cold = scores.length - 1;
  const seconds = scores.reduce((sum, score) => sum + score.duration + 1, scores[cold].duration + 1);
  const { player, stage, scheduler } = openPlayer(
    { first: cold, music: true, ambience: false, sound: false, muted: false, volume: 1, scoreLevel: 1 },
    seconds,
  );
  if (!scheduler) throw new Error("The original player did not start its scheduler.");
  const starts = [];
  let track = player.status().track;
  for (let tick = 1; starts.length <= scores.length; tick++) {
    stage.advance(tick * scheduler.every);
    scheduler.callback();
    if (player.status().failed) throw new Error("The original player gave up while performing.");
    if (player.status().track === track) continue;
    track = player.status().track;
    starts.push({ track, at: stage.currentTime + REST });
  }
  return starts.slice(0, scores.length).map(({ track, at }) => {
    const from = Math.round(at * STAGE_RATE);
    const to = from + Math.round(scores[track].duration * STAGE_RATE);
    const quiet = (a, b) => stage.left.subarray(a, b).every((v) => v === 0) && stage.right.subarray(a, b).every((v) => v === 0);
    if (!quiet(from - Math.round(REST * STAGE_RATE), from) || quiet(from, from + STAGE_RATE / 100))
      throw new Error(`"${scores[track].title}" does not start where the original's scheduler should have put it.`);
    return { track, channels: [stage.left.slice(from, to), stage.right.slice(from, to)] };
  });
}

// ---------------------------------------------------------------- files

function interleave(channels) {
  const frames = channels[0].length;
  const mixed = new Float32Array(frames * channels.length);
  for (let c = 0; c < channels.length; c++) for (let i = 0; i < frames; i++) mixed[i * channels.length + c] = channels[c][i];
  return mixed;
}

function run(args, input) {
  const result = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", ...args.map(String)], { input, maxBuffer: 1 << 30 });
  if (result.error) throw new Error(`Could not run ${ffmpeg}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${ffmpeg} failed: ${result.stderr}`);
  return result.stdout;
}

function writeWav(path, samples, sampleRate) {
  const bytes = Buffer.alloc(44 + samples.length * 2);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36 + samples.length * 2, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); // PCM
  bytes.writeUInt16LE(1, 22); // mono
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(path, bytes);
}

function writeOgg(path, channels, sampleRate) {
  const pcm = interleave(channels);
  // -bitexact: no random stream serial and no encoder tag, so an unchanged render gives an unchanged file.
  run(
    ["-y", "-f", "f32le", "-ar", sampleRate, "-ac", channels.length, "-i", "pipe:0", "-c:a", "libvorbis", "-q:a", QUALITY, "-bitexact", path],
    Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  );
}

/** The file as a player will decode it, as interleaved samples. */
function readBack(path, channels, sampleRate) {
  const raw = run(["-i", path, "-f", "f32le", "-ar", sampleRate, "-ac", channels, "pipe:1"]);
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

// ---------------------------------------------------------------- render

const defaults = createFeedback().getSettings();
const level = {
  effect: defaults.effectLevel * defaults.volume,
  ambience: defaults.airLevel * defaults.volume,
  music: defaults.scoreLevel * defaults.volume,
};

// Where the original plays each effect (sound-desk.mjs, dominion-feedback.mjs and the page's script).
const effects = {
  ui: "Any button without a sound of its own.",
  turn: "Time controls: pause and play, next season, play or watch.",
  page: "Turning to another page: history, stories, saves, the file menu, the live view, opening or resuming a world, back to the title.",
  ink: "Season news: a petition or an embassy, or an inquiry sent or answered.",
  seal: "Saving. Season news: peace or an alliance. Switching effects on.",
  flag: "Tapping land on the map. Season news: a revolt, independence or a city taken.",
  rumble: "Season news: a war declared or a nation collapsing.",
  bell: "Tapping a city on the map. Season news: a new charter, a founding, a succession or a marriage.",
  water: "Tapping sea or lake on the map.",
  brush: "Tapping the map while a painting tool is chosen.",
};
const beds = {
  wind: "Always under the game while landscape sound is on.",
  water: "With the wind; louder on the title screen and loudest after tapping water (setScene).",
};

// Files are written in place: Godot keeps its .import settings next to them.
mkdirSync(outDir, { recursive: true });
const sounds = [];

function add(entry, channels, sampleRate) {
  const peak = channels.reduce((most, channel) => channel.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
  const trim = Math.min(1, CEILING / peak);
  if (trim < 1) channels = channels.map((channel) => channel.map((v) => v * trim));
  const path = join(outDir, entry.file);
  if (entry.file.endsWith(".wav")) writeWav(path, channels[0], sampleRate);
  else writeOgg(path, channels, sampleRate);
  const { name, file, kind, trigger, loop = false, ...more } = entry;
  const duration = Number((channels[0].length / sampleRate).toFixed(3));
  sounds.push({ name, file, kind, ...more, trigger, duration, loop, gain: Number((level[kind] / trim).toFixed(4)) });
  return { path, channels, sampleRate };
}

const written = [];
for (const [name, trigger] of Object.entries(effects))
  written.push(add({ name, file: `${name}.wav`, kind: "effect", trigger }, [effect(name)], rate));
for (const [name, trigger] of Object.entries(beds))
  written.push(
    add({ name: `${name}-bed`, file: `${name}-bed.ogg`, kind: "ambience", loop: true, trigger }, [landscape(name, 0), landscape(name, 1)], rate),
  );
for (const { track, channels } of performScores().sort((a, b) => a.track - b.track)) {
  const { title, composer, edition } = scores[track];
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const trigger = `Score ${track + 1} of ${scores.length}: the scores play in turn for as long as music is on.`;
  written.push(add({ name, file: `${name}.ogg`, kind: "music", title, composer, edition, trigger }, channels, STAGE_RATE));
}

const manifest = {
  about: "Rendered by tools/audio/render.mjs from the original synthesis code in game/rules. Do not edit by hand.",
  sounds,
};
writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

// ---------------------------------------------------------------- report and checks

const problems = [];
console.log("file                    kind      rate   ch   seconds  peak dBFS  rms dBFS    gain    bytes");
written.forEach(({ path, channels, sampleRate }, index) => {
  const entry = sounds[index];
  const decoded = readBack(path, channels.length, sampleRate);
  const frames = decoded.length / channels.length;
  let peak = 0;
  let energy = 0;
  for (const v of decoded) {
    peak = Math.max(peak, Math.abs(v));
    energy += v * v;
  }
  const rms = Math.sqrt(energy / decoded.length);
  const dB = (v) => (20 * Math.log10(v)).toFixed(1).padStart(6);
  console.log(
    `${entry.file.padEnd(23)} ${entry.kind.padEnd(9)} ${sampleRate}  ${channels.length}  ${(frames / sampleRate).toFixed(3).padStart(8)}     ${dB(peak)}    ${dB(rms)}  ${entry.gain.toFixed(4)}  ${String(statSync(path).size).padStart(7)}`,
  );
  if (frames !== channels[0].length) problems.push(`${entry.file} decodes to ${frames} frames, not the ${channels[0].length} rendered.`);
  if (!(rms > 1e-4)) problems.push(`${entry.file} is silent.`);
  if (peak >= 1) problems.push(`${entry.file} clips.`);
  if (entry.loop) {
    // A loop is clean when the step from its last frame back to its first is no bigger than the steps inside it.
    let seam = 0;
    let widest = 0;
    for (let c = 0; c < channels.length; c++) {
      seam = Math.max(seam, Math.abs(decoded[c] - decoded[(frames - 1) * channels.length + c]));
      for (let i = 1; i < frames; i++) widest = Math.max(widest, Math.abs(decoded[i * channels.length + c] - decoded[(i - 1) * channels.length + c]));
    }
    console.log(`${"".padEnd(23)} loop seam: a step of ${seam.toFixed(4)}; the widest step inside the loop is ${widest.toFixed(4)}`);
    if (seam > widest) problems.push(`${entry.file} clicks where it loops.`);
  }
});
const total = [...written.map((w) => w.path), join(outDir, "manifest.json")].reduce((sum, path) => sum + statSync(path).size, 0);
console.log(`${sounds.length} sounds, ${(total / 1048576).toFixed(2)} MB in ${outDir}`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
