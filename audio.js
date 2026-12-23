// Zero-dependency Web Audio API procedural winter SFX & snow-roll synthesizer.
import bgmUrl from './assets/audio/the-candle-and-the-sparrow.mp3'

const STORAGE_KEY = 'wintergenjam_muted'
const VOLUME_STORAGE_KEY = 'wick_snow_volume'
const BGM_BASE_VOLUME = 0.48

let ctx = null
let masterGain = null
let noiseBuffer = null
let rollSource = null
let rollFilter = null
let rollGain = null
let rollSubOsc = null
let rollSubGain = null
let bgmAudio = null
let bgmDesired = true
let bgmFadeTimer = null
let muted = false
let volume = 0.8

try {
  muted = localStorage.getItem(STORAGE_KEY) === '1'
  const savedVol = parseFloat(localStorage.getItem(VOLUME_STORAGE_KEY))
  if (Number.isFinite(savedVol)) volume = Math.max(0, Math.min(1, savedVol))
} catch {}

function ensureContext() {
  if (typeof window === 'undefined') return null
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  if (!AudioCtx) return null
  if (!ctx) {
    try {
      ctx = new AudioCtx()
      masterGain = ctx.createGain()
      masterGain.gain.value = muted ? 0 : 0.42 * volume
      masterGain.connect(ctx.destination)

      // Precompute 2s noise buffer for snow crunch, whooshes, and shatters
      const sampleRate = ctx.sampleRate
      const length = Math.floor(sampleRate * 2)
      noiseBuffer = ctx.createBuffer(1, length, sampleRate)
      const data = noiseBuffer.getChannelData(0)
      let b0 = 0
      let b1 = 0
      let b2 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4))
      }
    } catch {
      ctx = null
      return null
    }
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {})
  }
  return ctx
}

function ensureRollNodes(ac) {
  if (rollSource) return
  rollSource = ac.createBufferSource()
  rollSource.buffer = noiseBuffer
  rollSource.loop = true

  rollFilter = ac.createBiquadFilter()
  rollFilter.type = 'bandpass'
  rollFilter.frequency.value = 650
  rollFilter.Q.value = 1.1

  rollGain = ac.createGain()
  rollGain.gain.value = 0

  rollSource.connect(rollFilter)
  rollFilter.connect(rollGain)
  rollGain.connect(masterGain)
  rollSource.start()

  rollSubOsc = ac.createOscillator()
  rollSubOsc.type = 'triangle'
  rollSubOsc.frequency.value = 64

  rollSubGain = ac.createGain()
  rollSubGain.gain.value = 0

  rollSubOsc.connect(rollSubGain)
  rollSubGain.connect(masterGain)
  rollSubOsc.start()
}

function clearBgmFade() {
  if (bgmFadeTimer != null) {
    clearInterval(bgmFadeTimer)
    bgmFadeTimer = null
  }
}

function getTargetBgmVolume() {
  return muted ? 0 : Math.max(0, Math.min(1, BGM_BASE_VOLUME * volume))
}

function ensureBgmAudio() {
  if (typeof Audio === 'undefined') return null
  if (!bgmAudio) {
    bgmAudio = new Audio(bgmUrl)
    bgmAudio.loop = true
    bgmAudio.preload = 'auto'
    bgmAudio.volume = getTargetBgmVolume()
  }
  return bgmAudio
}

function tryPlayBgm() {
  if (!bgmDesired || muted) return
  const audio = ensureBgmAudio()
  if (!audio) return
  clearBgmFade()
  audio.volume = getTargetBgmVolume()
  if (audio.paused) {
    audio.play().catch(() => {})
  }
}

export function startBgm(restart = false) {
  bgmDesired = true
  clearBgmFade()
  const audio = ensureBgmAudio()
  if (!audio) return
  if (restart) audio.currentTime = 0
  if (muted) {
    audio.volume = 0
    return
  }
  tryPlayBgm()
}

export function stopBgm(fadeMs = 500) {
  bgmDesired = false
  clearBgmFade()
  if (!bgmAudio) return
  if (bgmAudio.paused || fadeMs <= 0 || bgmAudio.volume <= 0.001) {
    bgmAudio.pause()
    bgmAudio.currentTime = 0
    bgmAudio.volume = 0
    return
  }
  const startVol = bgmAudio.volume
  const stepMs = 25
  const totalSteps = Math.max(1, Math.ceil(fadeMs / stepMs))
  let step = 0
  bgmFadeTimer = setInterval(() => {
    if (bgmDesired || !bgmAudio) {
      clearBgmFade()
      return
    }
    step += 1
    const t = Math.min(1, step / totalSteps)
    bgmAudio.volume = Math.max(0, startVol * (1 - t))
    if (t >= 1) {
      bgmAudio.pause()
      bgmAudio.currentTime = 0
      bgmAudio.volume = 0
      clearBgmFade()
    }
  }, stepMs)
}

export function unlockAudio() {
  ensureContext()
  if (bgmDesired && !muted) tryPlayBgm()
}

export function isMuted() {
  return muted
}

export function getVolume() {
  return volume
}

export function setVolume(nextVolume) {
  const clamped = Math.max(0, Math.min(1, Number(nextVolume)))
  volume = Number.isFinite(clamped) ? clamped : 0.8
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(volume))
  } catch {}
  if (volume > 0 && muted) {
    muted = false
    try { localStorage.setItem(STORAGE_KEY, '0') } catch {}
  } else if (volume === 0 && !muted) {
    muted = true
    try { localStorage.setItem(STORAGE_KEY, '1') } catch {}
  }
  if (masterGain && ctx) {
    masterGain.gain.setTargetAtTime(muted ? 0 : 0.42 * volume, ctx.currentTime, 0.02)
  }
  if (bgmAudio) {
    if (muted || !bgmDesired) {
      clearBgmFade()
      bgmAudio.volume = 0
      if (muted && !bgmAudio.paused) bgmAudio.pause()
    } else {
      clearBgmFade()
      bgmAudio.volume = getTargetBgmVolume()
      if (bgmAudio.paused) tryPlayBgm()
    }
  }
  if (muted) setRollSound(0, 0)
  return volume
}

export function setMuted(nextMuted) {
  muted = Boolean(nextMuted)
  try {
    localStorage.setItem(STORAGE_KEY, muted ? '1' : '0')
  } catch {}
  if (masterGain && ctx) {
    masterGain.gain.setTargetAtTime(muted ? 0 : 0.42 * volume, ctx.currentTime, 0.02)
  }
  if (bgmAudio) {
    if (muted) {
      clearBgmFade()
      bgmAudio.volume = 0
      bgmAudio.pause()
    } else if (bgmDesired) {
      tryPlayBgm()
    }
  }
  if (muted) setRollSound(0, 0)
  return muted
}

export function toggleMute() {
  unlockAudio()
  return setMuted(!muted)
}

export function setRollSound(intensity = 0, sizeRatio = 0) {
  if (!ctx || !masterGain) return
  const clampedInt = muted ? 0 : Math.max(0, Math.min(1, intensity))
  if (clampedInt <= 0.005 && !rollSource) return
  ensureRollNodes(ctx)
  const now = ctx.currentTime
  const sr = Math.max(0, Math.min(1, sizeRatio))
  const targetFreq = 820 - sr * 520
  const targetGain = clampedInt * (0.11 + sr * 0.14)
  const subGain = clampedInt * Math.max(0, sr - 0.28) * 0.16
  rollFilter.frequency.setTargetAtTime(targetFreq, now, 0.05)
  rollGain.gain.setTargetAtTime(targetGain, now, 0.045)
  rollSubOsc.frequency.setTargetAtTime(76 - sr * 30, now, 0.06)
  rollSubGain.gain.setTargetAtTime(subGain, now, 0.05)
}

export function playThrow(kind = 'light') {
  if (muted) return
  const ac = ensureContext()
  if (!ac || !noiseBuffer) return
  const now = ac.currentTime

  // Filtered noise whoosh
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer
  const filter = ac.createBiquadFilter()
  filter.type = 'bandpass'
  const gain = ac.createGain()

  const dur = kind === 'heavy' ? 0.34 : kind === 'medium' ? 0.22 : 0.15
  const startF = kind === 'heavy' ? 320 : kind === 'medium' ? 560 : 880
  const endF = kind === 'heavy' ? 110 : kind === 'medium' ? 240 : 420
  const peak = kind === 'heavy' ? 0.34 : kind === 'medium' ? 0.22 : 0.16

  filter.frequency.setValueAtTime(startF, now)
  filter.frequency.exponentialRampToValueAtTime(endF, now + dur)
  filter.Q.value = kind === 'heavy' ? 1.4 : 1.8

  gain.gain.setValueAtTime(0.001, now)
  gain.gain.linearRampToValueAtTime(peak, now + 0.025)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(masterGain)
  src.start(now)
  src.stop(now + dur + 0.02)

  // Heavy throw adds a deep frost-boom thump
  if (kind === 'heavy') {
    const osc = ac.createOscillator()
    const oscGain = ac.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(125, now)
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.26)
    oscGain.gain.setValueAtTime(0.32, now)
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28)
    osc.connect(oscGain)
    oscGain.connect(masterGain)
    osc.start(now)
    osc.stop(now + 0.3)
  }
}

export function playImpact(heavy = false) {
  if (muted) return
  const ac = ensureContext()
  if (!ac || !noiseBuffer) return
  const now = ac.currentTime

  // Snow/ice shatter burst
  const src = ac.createBufferSource()
  src.buffer = noiseBuffer
  const filter = ac.createBiquadFilter()
  filter.type = heavy ? 'lowpass' : 'bandpass'
  filter.frequency.setValueAtTime(heavy ? 1800 : 1400, now)
  filter.frequency.exponentialRampToValueAtTime(heavy ? 240 : 380, now + (heavy ? 0.32 : 0.16))

  const gain = ac.createGain()
  const dur = heavy ? 0.34 : 0.17
  gain.gain.setValueAtTime(heavy ? 0.42 : 0.24, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(masterGain)
  src.start(now)
  src.stop(now + dur + 0.02)

  // Low thump
  const osc = ac.createOscillator()
  const oscGain = ac.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(heavy ? 115 : 150, now)
  osc.frequency.exponentialRampToValueAtTime(heavy ? 32 : 58, now + (heavy ? 0.30 : 0.12))
  oscGain.gain.setValueAtTime(heavy ? 0.44 : 0.2, now)
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.32 : 0.14))
  osc.connect(oscGain)
  oscGain.connect(masterGain)
  osc.start(now)
  osc.stop(now + (heavy ? 0.34 : 0.16))

  // Crystalline frost ring on heavy impact
  if (heavy) {
    const chime = ac.createOscillator()
    const chimeGain = ac.createGain()
    chime.type = 'triangle'
    chime.frequency.setValueAtTime(1180, now)
    chime.frequency.exponentialRampToValueAtTime(620, now + 0.24)
    chimeGain.gain.setValueAtTime(0.11, now)
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26)
    chime.connect(chimeGain)
    chimeGain.connect(masterGain)
    chime.start(now)
    chime.stop(now + 0.28)
  }
}

export function playHit() {
  if (muted) return
  const ac = ensureContext()
  if (!ac || !noiseBuffer) return
  const now = ac.currentTime

  // Ember sizzle + impact thud
  const osc = ac.createOscillator()
  const oscGain = ac.createGain()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(190, now)
  osc.frequency.exponentialRampToValueAtTime(62, now + 0.22)
  oscGain.gain.setValueAtTime(0.24, now)
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
  osc.connect(oscGain)
  oscGain.connect(masterGain)
  osc.start(now)
  osc.stop(now + 0.26)

  const src = ac.createBufferSource()
  src.buffer = noiseBuffer
  const hp = ac.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 1800
  const nGain = ac.createGain()
  nGain.gain.setValueAtTime(0.18, now)
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
  src.connect(hp)
  hp.connect(nGain)
  nGain.connect(masterGain)
  src.start(now)
  src.stop(now + 0.2)
}

export function playShield() {
  if (muted) return
  const ac = ensureContext()
  if (!ac) return
  const now = ac.currentTime

  for (const [freq, detune, amp] of [[860, 0, 0.16], [1290, 6, 0.11]]) {
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    osc.detune.value = detune
    osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.22)
    g.gain.setValueAtTime(amp, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    osc.connect(g)
    g.connect(masterGain)
    osc.start(now)
    osc.stop(now + 0.26)
  }
}

export function playRicochet() {
  if (muted) return
  const ac = ensureContext()
  if (!ac) return
  const now = ac.currentTime
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(1040, now)
  osc.frequency.exponentialRampToValueAtTime(1780, now + 0.11)
  g.gain.setValueAtTime(0.18, now)
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
  osc.connect(g)
  g.connect(masterGain)
  osc.start(now)
  osc.stop(now + 0.16)
}

export function playGuardBreak() {
  if (muted) return
  const ac = ensureContext()
  if (!ac || !noiseBuffer) return
  const now = ac.currentTime

  // Crystalline shatter crack + sub crunch
  for (const [freq, delay] of [[1480, 0], [1120, 0.03], [780, 0.06]]) {
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(freq, now + delay)
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + delay + 0.18)
    g.gain.setValueAtTime(0.14, now + delay)
    g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.2)
    osc.connect(g)
    g.connect(masterGain)
    osc.start(now + delay)
    osc.stop(now + delay + 0.22)
  }

  const osc = ac.createOscillator()
  const og = ac.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(140, now)
  osc.frequency.exponentialRampToValueAtTime(40, now + 0.24)
  og.gain.setValueAtTime(0.35, now)
  og.gain.exponentialRampToValueAtTime(0.001, now + 0.26)
  osc.connect(og)
  og.connect(masterGain)
  osc.start(now)
  osc.stop(now + 0.28)
}

export function playUpgrade() {
  if (muted) return
  const ac = ensureContext()
  if (!ac) return
  const now = ac.currentTime
  const notes = [523.25, 659.25, 783.99, 1046.5]
  for (let i = 0; i < notes.length; i++) {
    const t = now + i * 0.055
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(notes[i], t)
    g.gain.setValueAtTime(0.001, t)
    g.gain.linearRampToValueAtTime(0.16, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24)
    osc.connect(g)
    g.connect(masterGain)
    osc.start(t)
    osc.stop(t + 0.26)
  }
}

export function playWaveClear(isBoss = false) {
  if (muted) return
  const ac = ensureContext()
  if (!ac) return
  const now = ac.currentTime
  const notes = isBoss
    ? [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66]
    : [440.0, 554.37, 659.25, 880.0]
  const step = isBoss ? 0.085 : 0.07
  for (let i = 0; i < notes.length; i++) {
    const t = now + i * step
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(notes[i], t)
    g.gain.setValueAtTime(0.001, t)
    g.gain.linearRampToValueAtTime(isBoss ? 0.2 : 0.16, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, t + (isBoss ? 0.55 : 0.34))
    osc.connect(g)
    g.connect(masterGain)
    osc.start(t)
    osc.stop(t + (isBoss ? 0.58 : 0.36))
  }
}
