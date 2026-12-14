/**
 * Kleine WebAudio-Attrappe für Vitest (jsdom kennt kein AudioContext).
 * Zählt erzeugte Knoten, Verbindungen, gestartete und gestoppte Quellen – nur für Tests.
 */

export interface FakeParamCall { method: string; value: number; time: number }

class FakeParam {
  value: number;
  calls: FakeParamCall[] = [];
  constructor(value = 0) { this.value = value; }
  setValueAtTime(v: number, t: number) { this.value = v; this.calls.push({ method: 'setValueAtTime', value: v, time: t }); return this; }
  linearRampToValueAtTime(v: number, t: number) { this.value = v; this.calls.push({ method: 'linearRampToValueAtTime', value: v, time: t }); return this; }
  exponentialRampToValueAtTime(v: number, t: number) { this.value = v; this.calls.push({ method: 'exponentialRampToValueAtTime', value: v, time: t }); return this; }
  setTargetAtTime(v: number, t: number) { this.value = v; this.calls.push({ method: 'setTargetAtTime', value: v, time: t }); return this; }
  cancelScheduledValues(t: number) { this.calls.push({ method: 'cancelScheduledValues', value: this.value, time: t }); return this; }
}

export class FakeNode {
  readonly kind: string;
  readonly ctx: FakeAudioContext;
  outputs = new Set<FakeNode | FakeParam>();
  disconnected = false;
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  gain = new FakeParam(1);
  frequency = new FakeParam(440);
  detune = new FakeParam(0);
  Q = new FakeParam(1);
  type = '';
  buffer: unknown = null;
  loop = false;
  constructor(ctx: FakeAudioContext, kind: string) { this.ctx = ctx; this.kind = kind; ctx.nodes.push(this); }
  connect<T>(target: T): T { this.outputs.add(target as unknown as FakeNode); this.disconnected = false; return target; }
  disconnect() { this.outputs.clear(); this.disconnected = true; }
  start() { this.started = true; }
  stop() { if (!this.stopped) { this.stopped = true; this.onended?.(); } }
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  nodes: FakeNode[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state: 'suspended' | 'running' | 'closed' = 'running';
  destination: FakeNode;
  constructor() { FakeAudioContext.instances.push(this); this.destination = new FakeNode(this, 'destination'); }
  createGain() { return new FakeNode(this, 'gain'); }
  createOscillator() { return new FakeNode(this, 'osc'); }
  createBiquadFilter() { return new FakeNode(this, 'filter'); }
  createBufferSource() { return new FakeNode(this, 'buffer'); }
  createConvolver() { return new FakeNode(this, 'convolver'); }
  createStereoPanner() { const n = new FakeNode(this, 'panner'); (n as unknown as { pan: FakeParam }).pan = new FakeParam(0); return n; }
  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, numberOfChannels: channels, getChannelData: (c: number) => data[c]! };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  /** Quellen (Oszillatoren, Puffer), die gestartet und nicht gestoppt sind. */
  runningSources() { return this.nodes.filter((n) => (n.kind === 'osc' || n.kind === 'buffer') && n.started && !n.stopped); }
  /** Knoten mit offenen Ausgängen (außer dem festen Grundgerüst, das der Aufrufer ausnimmt). */
  connectedNodes() { return this.nodes.filter((n) => n.outputs.size > 0); }
}
