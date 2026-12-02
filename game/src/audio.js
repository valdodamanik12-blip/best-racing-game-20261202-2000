// audio.js — Procedural sound for Sunset Ridge: an engine hum that rises
// with speed, a skid hiss when the tyres let go, and countdown beeps. Every
// sound is synthesised with WebAudio; the game ships no audio files and
// stays silent when the browser blocks audio until the first gesture.

export function createAudio() {
  const api = {
    muted: false,
    ctx: null,
    engineOsc: null,
    engineGain: null,
    skidGain: null,
    ensure() {
      if (this.ctx) return true;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        // Engine: a sawtooth plus a sub-octave sine, both through one gain.
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.value = 60;
        const sub = this.ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.value = 30;
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        this.engineOsc.connect(lp);
        sub.connect(lp);
        lp.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc.start();
        sub.start();
        this._sub = sub;
        // Skid: looped white noise through a band-pass.
        const len = this.ctx.sampleRate * 1;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const noise = this.ctx.createBufferSource();
        noise.buffer = buf;
        noise.loop = true;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1100;
        bp.Q.value = 0.8;
        this.skidGain = this.ctx.createGain();
        this.skidGain.gain.value = 0;
        noise.connect(bp);
        bp.connect(this.skidGain);
        this.skidGain.connect(this.ctx.destination);
        noise.start();
      } catch (e) {
        this.ctx = null;
        return false;
      }
      return true;
    },
    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    },
    beep(freq, dur = 0.12, when = 0) {
      if (!this.ensure() || this.muted) return;
      this.resume();
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const gn = this.ctx.createGain();
      gn.gain.setValueAtTime(0.18, t);
      gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(gn);
      gn.connect(this.ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    },
    countdownLights(n) {
      // Three low beeps, then a high GO beep.
      if (n < 3) this.beep(660, 0.12);
      else this.beep(990, 0.3);
    },
    update(speed, sliding, racing) {
      if (!this.ctx || this.muted) {
        if (this.engineGain) this.engineGain.gain.value = 0;
        if (this.skidGain) this.skidGain.gain.value = 0;
        return;
      }
      this.resume();
      const norm = Math.min(1, Math.abs(speed) / 545);
      const freq = 55 + norm * 165;
      this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.06);
      this._sub.frequency.setTargetAtTime(freq / 2, this.ctx.currentTime, 0.06);
      this.engineGain.gain.setTargetAtTime(racing ? 0.05 + norm * 0.05 : 0, this.ctx.currentTime, 0.08);
      this.skidGain.gain.setTargetAtTime(sliding && racing ? 0.06 : 0, this.ctx.currentTime, 0.05);
    },
    toggleMute() {
      this.muted = !this.muted;
      if (this.muted) this.update(0, false, false);
      return this.muted;
    },
  };
  return api;
}
