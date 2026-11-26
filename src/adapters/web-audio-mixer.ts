// Default SpatialMixer: one HRTF PannerNode per source + one ConvolverNode reverb per world.
// Sources keep their world positions; on every listener change we recompute listener-relative
// positions with toListenerSpace, so turning only moves the listener (Req 11.2). No auto-panning (Req 11.5).
import type { Acoustics, Lang, SourceSpec, Vec3 } from '../engine/types.ts';
import type { SpatialMixer } from './mixer.ts';
import { impulseResponse, SOUNDS } from './procedural-sounds.ts';
import { toListenerSpace } from './spatial-math.ts';
import { pickLocalVoice } from './local-voice.ts';
import { sourcePositionAt } from '../engine/radar.ts';

interface Voice { spec: SourceSpec; src: AudioBufferSourceNode; gain: GainNode; pan: PannerNode | StereoPannerNode }

/** Loads narration clips from the Manifest. A missing clip is `null`; the Player then shows the text. */
export interface NarrationSource {
  load(ref: string): Promise<AudioBuffer | null>;
}

/** The only ref that is spoken live by the browser voice: the player's name and city (R13.2). */
export const LIVE_NAME = 'live:name';
const FADE = 0.8;
/** Simultaneous positioned voices; the quietest are dropped first so the scare never saturates. */
export const MAX_VOICES = 8;

export class WebAudioSpatialMixer implements SpatialMixer {
  readonly capabilities = { hrtf: true, reverb: true };
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private ambBus!: GainNode;
  private narrBus!: GainNode;
  private reverb!: ConvolverNode;
  private wet!: GainNode;
  private voices: Voice[] = [];
  private cache = new Map<string, AudioBuffer>();
  private listener: Vec3 = { x: 0, y: 0, z: 0 };
  private yaw = 0;
  private mode: 'binaural' | 'stereo' = 'binaural';
  private narration: AudioBufferSourceNode | null = null;
  private narrIn!: GainNode;
  private style: 'radio' | 'behind' = 'radio';
  private staticBed: AudioBufferSourceNode | null = null;
  private staticGain!: GainNode;
  /** The last `ui/static` cue source, so the next one can replace it (R3.13). */
  private staticCue: AudioBufferSourceNode | null = null;
  private raf = 0;
  private narrationDone: (() => void) | null = null;
  private narrationGen = 0;

  constructor(private narrationSource: NarrationSource | null = null) {}

  get audioContext(): AudioContext | null { return this.ctx; }

  setNarrationSource(n: NarrationSource): void { this.narrationSource = n; }

  private ready = false;

  async init(acoustics: Acoustics): Promise<void> {
    const ctx = this.ctx ?? new AudioContext();
    this.ctx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    if (this.ready) {
      // Station change: same graph, new room.
      this.reverb.buffer = this.irBuffer(acoustics.reverbRef);
      this.wet.gain.setTargetAtTime(acoustics.wetGain, ctx.currentTime, 0.3);
      return;
    }
    this.ready = true;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.irBuffer(acoustics.reverbRef);
    this.wet = ctx.createGain();
    this.wet.gain.value = acoustics.wetGain;
    this.reverb.connect(this.wet).connect(this.master);
    this.ambBus = ctx.createGain();
    this.ambBus.connect(this.master);
    this.ambBus.connect(this.reverb);
    this.narrBus = ctx.createGain();
    this.narrBus.connect(this.master);
    this.narrIn = ctx.createGain();
    this.staticGain = ctx.createGain();
    this.staticGain.gain.value = 0;
    this.staticGain.connect(this.narrBus);
    this.buildNarrationChain();
    const narrWet = ctx.createGain();
    narrWet.gain.value = 0.15;
    this.narrBus.connect(narrWet).connect(this.reverb);
  }

  private irBuffer(ref: string): AudioBuffer {
    const ctx = this.ctx!;
    const [l, r] = impulseResponse(ctx.sampleRate, ref);
    const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    return ir;
  }

  /** narrIn -> (radio band-pass | HRTF panner behind the head) -> narrBus. Rebuilt when the style changes. */
  private buildNarrationChain(): void {
    const ctx = this.ctx;
    if (!ctx || !this.narrIn) return;
    this.narrIn.disconnect();
    if (this.style === 'radio') {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300; hp.Q.value = 0.7;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.7;
      const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1800; mid.gain.value = 4; mid.Q.value = 1;
      this.narrIn.connect(hp).connect(lp).connect(mid).connect(this.narrBus);
    } else {
      const p = ctx.createPanner();
      p.panningModel = this.mode === 'binaural' ? 'HRTF' : 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 0.5;
      p.positionX.value = 0; p.positionY.value = 0.1; p.positionZ.value = 0.6; // right behind the head
      this.narrIn.connect(p).connect(this.narrBus);
    }
  }

  setNarrationStyle(style: 'radio' | 'behind'): void {
    if (style === this.style) return;
    this.style = style;
    this.buildNarrationChain();
  }

  /** Static under the radio voice: part of the fiction (the team proposal), only in radio style. */
  private setStatic(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && this.style === 'radio' && !this.staticBed) {
      const b = this.buffer('ui/static');
      if (b) { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.staticGain); s.start(); this.staticBed = s; }
    }
    this.staticGain.gain.setTargetAtTime(on && this.style === 'radio' ? 0.05 : 0, ctx.currentTime, 0.2);
  }

  /** Moves orbiting sources every animation frame. Fixed sources are not touched. */
  private animate = (): void => {
    this.raf = 0;
    const ctx = this.ctx;
    if (!ctx) return;
    const moving = this.voices.filter((v) => v.spec.orbit);
    for (const v of moving) this.place(v);
    if (moving.length && typeof requestAnimationFrame !== 'undefined') this.raf = requestAnimationFrame(this.animate);
  };

  private buffer(ref: string): AudioBuffer | null {
    if (!this.ctx) return null;
    const hit = this.cache.get(ref);
    if (hit) return hit;
    const synth = SOUNDS[ref];
    if (!synth) return null;
    const data = synth(this.ctx.sampleRate);
    const b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    this.cache.set(ref, b);
    return b;
  }

  private place(v: Voice): void {
    if (!this.ctx) return;
    const rel = toListenerSpace(sourcePositionAt(v.spec, this.ctx.currentTime), this.listener, this.yaw);
    const t = this.ctx.currentTime;
    if (v.pan instanceof PannerNode) {
      v.pan.positionX.setTargetAtTime(rel.x, t, 0.08);
      v.pan.positionY.setTargetAtTime(rel.y, t, 0.08);
      v.pan.positionZ.setTargetAtTime(rel.z, t, 0.08);
    } else {
      const d = Math.hypot(rel.x, rel.y, rel.z);
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, rel.x / Math.max(1, d))), t, 0.08);
      // Inverse distance model, same as the PannerNode default.
      const g = v.spec.refDistance / (v.spec.refDistance + v.spec.rolloff * Math.max(0, d - v.spec.refDistance));
      v.gain.gain.setTargetAtTime(v.spec.gain * g, t, 0.08);
    }
  }

  private makePan(spec: SourceSpec): PannerNode | StereoPannerNode {
    const ctx = this.ctx!;
    if (this.mode === 'stereo') return ctx.createStereoPanner();
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = spec.refDistance;
    p.rolloffFactor = spec.rolloff;
    return p;
  }

  setListener(pos: Vec3, yawDeg: number): void {
    this.listener = { ...pos };
    this.yaw = yawDeg;
    for (const v of this.voices) this.place(v);
  }

  setSources(all: SourceSpec[]): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const sources = [...all].sort((a, b) => b.gain - a.gain).slice(0, MAX_VOICES);
    const t = ctx.currentTime;
    const keep = new Set(sources.map((s) => `${s.id}|${s.soundRef}`));
    for (const v of this.voices) {
      if (keep.has(`${v.spec.id}|${v.spec.soundRef}`)) continue;
      v.gain.gain.setTargetAtTime(0, t, FADE / 3);
      v.src.stop(t + FADE * 2);
    }
    const existing = new Map(this.voices.map((v) => [`${v.spec.id}|${v.spec.soundRef}`, v]));
    const next: Voice[] = [];
    for (const spec of sources) {
      const key = `${spec.id}|${spec.soundRef}`;
      const old = existing.get(key);
      if (old) { old.spec = spec; next.push(old); continue; }
      const b = this.buffer(spec.soundRef);
      if (!b) continue;
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.loop = spec.loop;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = this.makePan(spec);
      src.connect(gain).connect(pan).connect(this.ambBus);
      const v: Voice = { spec, src, gain, pan };
      this.place(v);
      gain.gain.setTargetAtTime(this.mode === 'binaural' ? spec.gain : spec.gain, t, FADE / 3);
      src.start(t + (spec.loop ? Math.random() * 0.01 : 0.3));
      next.push(v);
    }
    this.voices = next;
    if (!this.raf && next.some((v) => v.spec.orbit) && typeof requestAnimationFrame !== 'undefined') this.raf = requestAnimationFrame(this.animate);
  }

  /**
   * Plays one Segment. Clips go through narrIn (the Narration_Chain of the active station). Only the ref
   * 'live:name' reaches speechSynthesis (R13.2, R13.3). Returns 'missing' when there is no clip to play
   * (R13.7); the caller then shows the text. `onStart` fires when the sound starts, so the caption can follow it.
   */
  async playNarration(ref: string, lang: Lang, text: string, onStart: () => void = () => {}): Promise<'played' | 'missing'> {
    this.stopNarration();
    const gen = this.narrationGen;
    const ctx = this.ctx;
    const live = ref === LIVE_NAME;
    let file: AudioBuffer | null = null;
    if (!live) {
      if (!ctx) return 'missing';
      file = this.narrationSource ? await this.narrationSource.load(ref).catch(() => null) : null;
      if (gen !== this.narrationGen) return 'played'; // stopped while loading: neither played nor missing
      if (!file) return 'missing';
    }
    const duck = (on: boolean) => { if (ctx) this.ambBus.gain.setTargetAtTime(on ? 0.45 : 1, ctx.currentTime, 0.3); };
    duck(true);
    this.setStatic(true);
    try {
      if (live) {
        onStart();
        await speakLiveName(text, lang, (cancel) => { this.narrationDone = cancel; });
      } else {
        await new Promise<void>((resolve) => {
          const src = ctx!.createBufferSource();
          src.buffer = file;
          src.connect(this.narrIn);
          this.narration = src;
          this.narrationDone = resolve;
          src.onended = () => resolve();
          src.start();
          onStart();
        });
      }
    } finally {
      this.narration = null;
      this.narrationDone = null;
      this.setStatic(false);
      duck(false);
    }
    return 'played';
  }

  stopNarration(): void {
    this.narrationGen++;
    try { this.narration?.stop(); } catch { /* already stopped */ }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.narrationDone?.();
  }

  playCue(cue: string): void {
    const ctx = this.ctx;
    const b = this.buffer(cue.startsWith('cue/') || cue.startsWith('ui/') ? cue : `cue/${cue}`);
    if (!ctx || !b) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(this.master);
    if (cue === 'ui/static') {
      // At most one Static_Cue at a time (R3.13): the new static replaces the previous one.
      try { this.staticCue?.stop(); } catch { /* already stopped */ }
      this.staticCue = src;
      src.onended = () => { if (this.staticCue === src) this.staticCue = null; };
    }
    src.start();
  }

  setMode(mode: 'binaural' | 'stereo'): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.buildNarrationChain();
    this.capabilities.hrtf = mode === 'binaural';
    const specs = this.voices.map((v) => v.spec);
    for (const v of this.voices) { try { v.src.stop(); } catch { /* noop */ } }
    this.voices = [];
    this.setSources(specs);
  }

  suspend(): void { void this.ctx?.suspend(); }

  resume(): void { void this.ctx?.resume(); }

  /** Pauses the Browser_Voice only while it speaks or has a line queued and is not paused yet (R13.9, R13.11). */
  pauseVoice(): boolean {
    if (typeof speechSynthesis === 'undefined') return false;
    if (!(speechSynthesis.speaking || speechSynthesis.pending) || speechSynthesis.paused) return false;
    speechSynthesis.pause();
    return true;
  }

  /** Resumes the Browser_Voice that pauseVoice() paused (R13.11). */
  resumeVoice(): void {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.resume();
  }

  dispose(): void {
    if (this.raf && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.raf);
    try { this.staticBed?.stop(); } catch { /* noop */ }
    this.staticBed = null;
    try { this.staticCue?.stop(); } catch { /* noop */ }
    this.staticCue = null;
    this.stopNarration();
    for (const v of this.voices) { try { v.src.stop(); } catch { /* noop */ } }
    this.voices = [];
    void this.ctx?.close();
    this.ctx = null;
    this.ready = false;
  }
}

/**
 * Speaks the player's name and city with the browser voice. This is the only call to speechSynthesis (R13.3).
 * Local voices only (R13.13); with none, nothing is spoken and the text stays in #caption.
 */
export function speakLiveName(text: string, lang: Lang, onCancel: (c: () => void) => void): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined' || !text) { resolve(); return; }
    const voice = pickLocalVoice(speechSynthesis.getVoices(), lang);
    if (!voice) { resolve(); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'es' ? 'es-MX' : 'en-US';
    u.rate = 0.92;
    u.pitch = 0.9;
    u.voice = voice;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    onCancel(resolve);
    speechSynthesis.speak(u);
  });
}

/** Loads narration audio from public/audio/manifest.json when the pipeline has produced it. */
export class ManifestNarration implements NarrationSource {
  private manifest: Promise<Map<string, string>>;
  constructor(private readonly ctx: () => AudioContext | null, private readonly base = './audio/') {
    this.manifest = this.fetchManifest();
  }
  private fetchManifest(cache?: RequestCache): Promise<Map<string, string>> {
    return fetch(`${this.base}manifest.json`, cache ? { cache } : undefined)
      .then((r) => (r.ok ? r.json() : []))
      .then((entries: { ref: string; file: string }[]) => new Map(entries.map((e) => [e.ref, e.file])))
      .catch(() => new Map<string, string>());
  }
  /** Requests the Manifest again (the Retry control, R13.7). */
  reload(): Promise<void> {
    this.manifest = this.fetchManifest('no-store');
    return this.manifest.then(() => undefined);
  }
  async hasAudio(): Promise<boolean> {
    return (await this.manifest).size > 0;
  }
  async load(ref: string): Promise<AudioBuffer | null> {
    const file = (await this.manifest).get(ref);
    const ctx = this.ctx();
    if (!file || !ctx) return null;
    const res = await fetch(file);
    if (!res.ok) return null;
    return ctx.decodeAudioData(await res.arrayBuffer());
  }
}
