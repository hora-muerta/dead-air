// Minimal fake Web Audio graph: enough to check what the mixer builds, without a browser.
class Param { value = 0; target: number | null = null; setTargetAtTime(v: number) { this.target = v; this.value = v; return this; } }
export class FakeNode {
  out: FakeNode[] = [];
  constructor(public kind: string) {}
  connect<T extends FakeNode>(n: T): T { this.out.push(n); return n; }
  disconnect() { this.out = []; }
}
export class FakeGain extends FakeNode { gain = new Param(); constructor() { super('gain'); } }
export class FakePanner extends FakeNode {
  panningModel = 'equalpower'; distanceModel = 'inverse'; refDistance = 1; rolloffFactor = 1;
  positionX = new Param(); positionY = new Param(); positionZ = new Param();
  constructor() { super('panner'); }
}
export class FakeStereo extends FakeNode { pan = new Param(); constructor() { super('stereo'); } }
export class FakeFilter extends FakeNode { type = 'lowpass'; frequency = new Param(); Q = new Param(); gain = new Param(); constructor() { super('biquad'); } }
export class FakeConvolver extends FakeNode { buffer: FakeBuffer | null = null; constructor() { super('convolver'); } }
export class FakeBuffer { data: Float32Array[]; constructor(public numberOfChannels: number, public length: number, public sampleRate: number) { this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length)); } copyToChannel(d: Float32Array, c: number) { this.data[c]!.set(d); } }
export class FakeSource extends FakeNode { buffer: FakeBuffer | null = null; loop = false; started = false; stopped = false; onended: (() => void) | null = null; constructor() { super('source'); } start() { this.started = true; } stop() { this.stopped = true; } }
export class FakeContext {
  sampleRate = 8000; currentTime = 0; state = 'running'; destination = new FakeNode('destination');
  created: FakeNode[] = [];
  private track<T extends FakeNode>(n: T): T { this.created.push(n); return n; }
  createGain() { return this.track(new FakeGain()); }
  createPanner() { return this.track(new FakePanner()); }
  createStereoPanner() { return this.track(new FakeStereo()); }
  createBiquadFilter() { return this.track(new FakeFilter()); }
  createConvolver() { return this.track(new FakeConvolver()); }
  createBufferSource() { return this.track(new FakeSource()); }
  createBuffer(c: number, l: number, sr: number) { return new FakeBuffer(c, l, sr); }
  async resume() {} async suspend() {} async close() {}
}
export function installFakeAudio(): FakeContext {
  const ctx = new FakeContext();
  const g = globalThis as Record<string, unknown>;
  g.AudioContext = function () { return ctx; } as unknown;
  g.PannerNode = FakePanner;
  return ctx;
}
