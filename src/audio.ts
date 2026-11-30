import type { TowerType, WeatherKind } from './types';

interface MusicTrack {
  name: string;
  root: number;
  bpm: number;
  bass: (number | null)[];
  lead: (number | null)[];
  bassType: OscillatorType;
  leadType: OscillatorType;
  /** 鼓点轨：每步 0=无 1=底鼓 2=军鼓 3=踩镲，赋予战斗节奏感 */
  drums: number[];
}

// 战斗风格 BGM：小调为主，鼓点驱动，随关卡阶段由轻到重层层推进
const TRACKS: MusicTrack[] = [
  {
    // 第1阶段：行军节奏，军鼓+镲片铺垫战斗氛围
    name: '钢铁进军', root: 110, bpm: 112,
    bass: [0, null, 0, 0, null, null, 0, null, 3, null, 3, 3, null, null, 5, null],
    lead: [12, null, 15, null, 17, null, 15, null, 12, null, 10, null, 12, null, null, null],
    bassType: 'triangle', leadType: 'sawtooth',
    drums: [1, 0, 2, 0, 3, 0, 2, 0, 1, 0, 2, 0, 3, 0, 2, 2],
  },
  {
    // 第2阶段：紧张十六分低音铺底，暗示突袭逼近
    name: '突袭前夜', root: 98, bpm: 126,
    bass: [0, 0, null, 0, 0, null, 0, null, 5, 5, null, 5, 3, null, 3, null],
    lead: [12, null, 12, 15, 19, null, 15, null, 17, null, 15, null, 12, null, 10, null],
    bassType: 'sawtooth', leadType: 'square',
    drums: [1, 3, 2, 3, 1, 3, 2, 3, 1, 3, 2, 3, 1, 3, 2, 2],
  },
  {
    // 第3阶段：深海猎杀氛围，稀疏鼓点营造压迫感
    name: '深海猎杀', root: 82.4, bpm: 92,
    bass: [0, null, null, 0, null, null, null, null, 8, null, null, 8, null, null, 7, null],
    lead: [12, null, null, null, 15, null, 12, null, 10, null, null, null, 15, null, null, null],
    bassType: 'sine', leadType: 'triangle',
    drums: [1, 0, 0, 3, 0, 0, 3, 0, 1, 0, 0, 3, 0, 0, 2, 0],
  },
  {
    // 第4阶段：全面突击，高速低音+密集鼓组
    name: '装甲冲锋', root: 87.3, bpm: 136,
    bass: [0, 0, 0, null, 7, null, 0, null, 8, 8, 8, null, 7, null, 5, null],
    lead: [12, 12, 15, 12, 17, 15, 12, 15, 20, 20, 19, 20, 17, 15, 12, null],
    bassType: 'sawtooth', leadType: 'square',
    drums: [1, 2, 3, 2, 1, 2, 3, 3, 1, 2, 3, 2, 1, 2, 3, 2],
  },
  {
    // 第5阶段：决战时刻，急促旋律+强鼓点直至终局
    name: '最后防线', root: 73.4, bpm: 144,
    bass: [0, null, 0, 0, 5, null, 5, 5, 3, null, 3, 3, 7, null, 8, null],
    lead: [12, 15, 19, 15, 22, 19, 15, 12, 24, 22, 19, 15, 19, 22, 24, null],
    bassType: 'sawtooth', leadType: 'sawtooth',
    drums: [1, 3, 2, 3, 1, 2, 3, 2, 1, 3, 2, 3, 2, 2, 1, 2],
  },
];

export class AudioKit {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicPaused = false;
  private musicStep = 0;
  private nextNoteTime = 0;
  private currentTrack = -1;
  private ambience: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private weatherAudio: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private lastWeather: { kind: WeatherKind | null; weight: number; wind: number } = { kind: null, weight: 0, wind: 0 };
  private lastHailAt = 0;
  private lastHitAt = 0;
  muted = false;
  musicMuted = false;
  private disposed = false;
  private timers = new Set<number>(); // 延迟衍生的音效定时器，dispose 时统一清理

  private after(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private ensure(): AudioContext | null {
    if (this.disposed || typeof AudioContext === 'undefined') return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicMuted ? 0 : 0.9;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.muted ? 0 : 1;
      this.sfxBus.connect(this.master);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  unlock() {
    const wasSuspended = !this.ctx || this.ctx.state === 'suspended';
    this.ensure();
    if (wasSuspended && this.currentTrack >= 0) this.playMusic(this.currentTrack);
  }

  private startAmbience() {
    const ctx = this.ensure();
    if (!ctx || !this.sfxBus || this.ambience) return;
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.3;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    const gain = ctx.createGain();
    gain.gain.value = this.musicPaused ? 0 : 0.055;
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start();
    this.ambience = { src, gain };
  }

  /** 天气底噪：一条循环白噪声经滤波后按天气类型改变音色与音量 */
  private startWeatherAudio() {
    const ctx = this.ensure();
    if (!ctx || !this.sfxBus || this.weatherAudio) return;
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start();
    this.weatherAudio = { src, filter, gain };
    this.applyWeatherGain();
  }

  private applyWeatherGain() {
    const ctx = this.ctx;
    const audio = this.weatherAudio;
    if (!ctx || !audio) return;
    const { kind, weight, wind } = this.lastWeather;
    let cutoff = 1200;
    let level = 0;
    switch (kind) {
      case 'rain': cutoff = 2200; level = 0.05; break;
      case 'thunderstorm': cutoff = 2600; level = 0.065; break;
      case 'acidrain': cutoff = 2400; level = 0.05; break;
      case 'hail': cutoff = 4800; level = 0.075; break;
      case 'sandstorm': cutoff = 380; level = 0.055 * (0.45 + 0.55 * wind); break;
      case 'ash': cutoff = 700; level = 0.04; break;
      case 'meteor': cutoff = 1000; level = 0.035; break;
      case 'snow': cutoff = 1200; level = 0.018; break;
      default: cutoff = 1200; level = 0;
    }
    const t = ctx.currentTime;
    audio.filter.frequency.setTargetAtTime(cutoff, t, 0.2);
    audio.gain.gain.setTargetAtTime(this.musicPaused ? 0 : level * weight, t, 0.25);
  }

  /** 每帧由 Game 同步天气状态，音量随天气淡入淡出平滑变化 */
  setWeather(kind: WeatherKind | null, weight: number, wind: number) {
    this.lastWeather = { kind, weight, wind };
    if (kind && weight > 0) this.startWeatherAudio();
    this.applyWeatherGain();
  }

  private connectSfx(node: AudioNode, pan: number) {
    if (!this.ctx || !this.sfxBus) return;
    if (pan !== 0) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      node.connect(panner).connect(this.sfxBus);
    } else {
      node.connect(this.sfxBus);
    }
  }

  private musicNote(freq: number, dur: number, type: OscillatorType, gain: number, at: number) {
    if (!this.ctx || !this.musicBus) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.musicBus);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  /** 音乐鼓组：底鼓 / 军鼓 / 踩镲，走 musicBus 统一受暂停与静音控制 */
  private drumHit(kind: number, at: number) {
    if (!this.ctx || !this.musicBus) return;
    if (kind === 1) {
      // 底鼓：正弦下扫，低频冲击
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, at);
      osc.frequency.exponentialRampToValueAtTime(42, at + 0.11);
      g.gain.setValueAtTime(0.4, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
      osc.connect(g).connect(this.musicBus);
      osc.start(at);
      osc.stop(at + 0.17);
    } else if (kind === 2) {
      // 军鼓：噪声瞬态 + 短促鼓身音
      const len = Math.floor(this.ctx.sampleRate * 0.09);
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      src.connect(g).connect(this.musicBus);
      src.start(at);
      src.stop(at + 0.1);
      const body = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(190, at);
      bg.gain.setValueAtTime(0.1, at);
      bg.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
      body.connect(bg).connect(this.musicBus);
      body.start(at);
      body.stop(at + 0.07);
    } else if (kind === 3) {
      // 踩镲：极短高通噪声，提供行进颗粒感
      const len = Math.floor(this.ctx.sampleRate * 0.03);
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.06, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.03);
      src.connect(hp).connect(g).connect(this.musicBus);
      src.start(at);
      src.stop(at + 0.04);
    }
  }

  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || this.currentTrack < 0 || this.musicMuted || this.musicPaused) return;
    if (this.nextNoteTime < ctx.currentTime - 0.1) this.nextNoteTime = ctx.currentTime + 0.03;
    const track = TRACKS[this.currentTrack];
    const stepDur = 60 / track.bpm / 2;
    while (this.nextNoteTime < ctx.currentTime + 0.12) {
      const step = this.musicStep % 16;
      const bass = track.bass[step];
      const lead = track.lead[step];
      const drum = track.drums[step];
      if (bass !== null) this.musicNote(track.root * Math.pow(2, bass / 12), stepDur * 1.8, track.bassType, 0.28, this.nextNoteTime);
      if (lead !== null) this.musicNote(track.root * 2 * Math.pow(2, lead / 12), stepDur * 0.9, track.leadType, 0.14, this.nextNoteTime);
      if (drum) this.drumHit(drum, this.nextNoteTime);
      this.musicStep++;
      this.nextNoteTime += stepDur;
    }
  }

  /** 暂停时停掉调度器并淡出音乐总线与底噪，避免“画面停了音乐还在跑” */
  setPaused(paused: boolean) {
    if (this.musicPaused === paused) return;
    this.musicPaused = paused;
    if (paused) {
      if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
      this.musicTimer = null;
      if (this.ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      if (this.ctx && this.ambience) this.ambience.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      this.applyWeatherGain();
      return;
    }
    const ctx = this.ensure();
    if (!ctx || !this.musicBus) return;
    this.musicBus.gain.setTargetAtTime(this.musicMuted ? 0 : 0.9, ctx.currentTime, 0.04);
    if (this.ambience) this.ambience.gain.gain.setTargetAtTime(0.055, ctx.currentTime, 0.04);
    this.applyWeatherGain();
    if (this.currentTrack >= 0 && !this.musicMuted) {
      this.nextNoteTime = ctx.currentTime + 0.05;
      this.musicTimer = window.setInterval(() => this.scheduleMusic(), 25);
      this.scheduleMusic();
    }
  }

  playMusic(index: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.currentTrack = ((index % TRACKS.length) + TRACKS.length) % TRACKS.length;
    this.musicStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.05;
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    if (!this.musicPaused && !this.musicMuted) {
      this.musicTimer = window.setInterval(() => this.scheduleMusic(), 25);
      this.scheduleMusic();
    }
    this.startAmbience();
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  // 曲目随关卡阶段切换：五段战斗配乐由轻到重（行军→突袭→潜猎→冲锋→决战）
  playMusicForLevel(levelId: number) {
    this.playMusic(levelId <= 6 ? 0 : levelId <= 12 ? 1 : levelId <= 18 ? 2 : levelId <= 24 ? 3 : 4);
  }

  dispose() {
    this.stopMusic();
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers.clear();
    if (this.ambience) {
      try { this.ambience.src.stop(); } catch { /* 已停止 */ }
      this.ambience = null;
    }
    if (this.weatherAudio) {
      try { this.weatherAudio.src.stop(); } catch { /* 已停止 */ }
      this.weatherAudio = null;
    }
    this.disposed = true;
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.sfxBus && this.ctx) this.sfxBus.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  setMusicMuted(muted: boolean) {
    this.musicMuted = muted;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(muted || this.musicPaused ? 0 : 0.9, this.ctx.currentTime, 0.03);
    if (!muted && this.currentTrack >= 0) {
      this.musicStep = 0;
      this.nextNoteTime = this.ctx ? this.ctx.currentTime + 0.05 : 0;
      this.scheduleMusic();
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number, pan = 0) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    this.connectSfx(g, pan);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, gain: number, cutoff: number, sweepTo?: number, pan = 0) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.sfxBus) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const t = ctx.currentTime;
    filter.frequency.setValueAtTime(cutoff, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(60, sweepTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(g);
    this.connectSfx(g, pan);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  build() {
    this.tone(320, 0.08, 'square', 0.18);
    this.tone(480, 0.12, 'square', 0.12);
  }

  upgrade() {
    this.tone(420, 0.1, 'triangle', 0.16);
    this.tone(630, 0.14, 'triangle', 0.14);
    this.tone(840, 0.18, 'triangle', 0.1);
  }

  fire(type: TowerType, pan = 0) {
    if (type === 'machinegun' || type === 'aa') {
      this.noise(0.06, 0.12, 2600, 900, pan);
      this.tone(180, 0.05, 'square', 0.06, 90, pan);
    } else if (type === 'howitzer') {
      this.noise(0.22, 0.28, 1200, 180, pan);
      this.tone(90, 0.2, 'sine', 0.16, 45, pan);
    } else {
      this.noise(0.16, 0.24, 1500, 240, pan);
      this.tone(110, 0.16, 'sine', 0.14, 55, pan);
    }
  }

  explode(big = false, pan = 0) {
    this.noise(big ? 0.42 : 0.24, big ? 0.34 : 0.2, big ? 900 : 1400, 90, pan);
    this.tone(big ? 70 : 100, big ? 0.32 : 0.18, 'sine', 0.12, 40, pan);
  }

  hit(pan = 0) {
    const ctx = this.ensure();
    if (!ctx || this.muted || ctx.currentTime - this.lastHitAt < 0.045) return;
    this.lastHitAt = ctx.currentTime;
    this.noise(0.045, 0.07, 3200, 1200, pan);
    this.tone(760, 0.05, 'triangle', 0.045, 380, pan);
  }

  leak() {
    this.tone(220, 0.3, 'sawtooth', 0.2, 80);
    this.noise(0.25, 0.16, 700, 200);
  }

  wave() {
    this.tone(330, 0.12, 'square', 0.12);
    this.tone(440, 0.12, 'square', 0.12);
    this.tone(550, 0.2, 'square', 0.1);
  }

  /** 雷声：低频轰鸣 + 滤波噪声滚雷，与闪电闪光同步触发 */
  thunder(pan = 0) {
    this.noise(0.9, 0.22, 320, 70, pan);
    this.tone(58, 0.7, 'sine', 0.14, 32, pan);
    // 余震二次滚雷
    this.after(280, () => this.noise(0.6, 0.12, 220, 60, pan));
  }

  /** 冰雹落地敲击：短促高频脆响，由天气系统按落地频率节流调用 */
  hailTick() {
    const ctx = this.ensure();
    if (!ctx || this.muted || ctx.currentTime - this.lastHailAt < 0.06) return;
    this.lastHailAt = ctx.currentTime;
    this.noise(0.05, 0.075, 4200, 1600);
    this.tone(1450, 0.045, 'triangle', 0.03, 720);
  }

  /** 陨石落地：低频冲击 + 尾随噪声，与冲击波同步 */
  meteorImpact() {
    this.noise(0.5, 0.16, 900, 120);
    this.tone(85, 0.4, 'sine', 0.12, 38);
  }

  win() {
    [392, 494, 587, 784].forEach((f, i) => this.after(i * 130, () => this.tone(f, 0.3, 'triangle', 0.16)));
  }

  lose() {
    [330, 262, 196].forEach((f, i) => this.after(i * 180, () => this.tone(f, 0.4, 'sawtooth', 0.16)));
  }
}
