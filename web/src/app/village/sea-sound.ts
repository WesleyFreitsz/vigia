const CALM = { volume: 0.05, tone: 420 };
const ROUGH = { volume: 0.13, tone: 900 };
const NOISE_SECONDS = 4;

export class SeaSound {
  private context?: AudioContext;
  private volume?: GainNode;
  private filter?: BiquadFilterNode;
  private rough = false;

  start(): void {
    const context = new AudioContext();
    const noise = context.createBufferSource();
    noise.buffer = context.createBuffer(1, NOISE_SECONDS * context.sampleRate, context.sampleRate);
    const samples = noise.buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
    noise.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    const wave = context.createGain();
    const swell = context.createOscillator();
    const depth = context.createGain();
    swell.frequency.value = 0.11;
    wave.gain.value = 0.6;
    depth.gain.value = 0.4;
    swell.connect(depth).connect(wave.gain);
    const volume = context.createGain();
    volume.gain.value = 0;
    noise.connect(filter).connect(wave).connect(volume).connect(context.destination);
    noise.start();
    swell.start();
    Object.assign(this, { context, volume, filter });
    this.roughen(this.rough);
  }

  stop(): void {
    void this.context?.close();
    this.context = undefined;
  }

  roughen(rough: boolean): void {
    this.rough = rough;
    if (!this.context) return;
    const { volume, tone } = rough ? ROUGH : CALM;
    this.volume?.gain.setTargetAtTime(volume, this.context.currentTime, 0.8);
    this.filter?.frequency.setTargetAtTime(tone, this.context.currentTime, 0.8);
  }

  play(tune: 'horn' | 'bell'): void {
    if (tune === 'horn') {
      this.note(98, 'sawtooth', 1.7, 0.16, 0.12);
      this.note(147, 'triangle', 1.7, 0.1, 0.12);
    } else {
      this.note(880, 'sine', 2.2, 0.12, 0.005);
      this.note(2217, 'sine', 1.1, 0.04, 0.005);
    }
  }

  private note(pitch: number, type: OscillatorType, seconds: number, loudness: number, attack: number): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime;
    const tone = context.createOscillator();
    const muffler = context.createBiquadFilter();
    const envelope = context.createGain();
    tone.type = type;
    tone.frequency.value = pitch;
    muffler.type = 'lowpass';
    muffler.frequency.value = type === 'sawtooth' ? 380 : 6000;
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(loudness, now + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    tone.connect(muffler).connect(envelope).connect(context.destination);
    tone.start(now);
    tone.stop(now + seconds);
  }
}
