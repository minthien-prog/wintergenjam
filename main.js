import { ROOM_LAYOUTS } from './rooms.js'
import { ballContact, drawCandle, drawCandleCutscene, getCandleAssetCount, loadCandle, makeThrow, playerPose, throwKind } from './candle.js'
import { UPGRADES } from './upgrades.js'
import { createRandomSeed, createSeededRandom, shuffleWithRng } from './random.js'
import { drawEnemyWarnings, drawHazards } from './enemy-fx.js'
import { applySnowballAoe, drawBossBar, drawEnemyFallback, hurtEnemy as applyEnemyHit, spawnWaveEnemies, updateEnemies as stepEnemies, updateHazards } from './enemy-ai.js'
import { drawEnemySprite, getEnemySpriteCount, loadEnemySprites } from './enemy-sprites.js'
import {
  createSnowField,
  snowAt as sampleSnowAt,
  carveSnowPath,
  carveBareGroundTrail,
  refillAllSnow,
  getSnowballGroundContact,
  stampFootprint,
  craterSnow,
  updateSnowField,
  drawSnowField,
  drawSnowball
} from './snow-field.js'
import {
  createEnvironment,
  updateEnvironment,
  spawnSnowBurst,
  getEnvironmentLights,
  getEnvironmentProps,
  setEnvironmentFocusPoints,
  drawEnvironmentBackdrop,
  drawCandleGlow,
  drawWallShadow,
  drawWallBody,
  drawEnvironmentForeground
} from './environment.js'
import {
  createShaderVfx,
  triggerVfx,
  updateShaderVfx,
  renderShaderVfx,
  resetShaderVfx
} from './shader-vfx.js'
import {
  unlockAudio,
  startBgm,
  stopBgm,
  isMuted,
  toggleMute,
  getVolume,
  setVolume,
  setRollSound,
  playThrow,
  playImpact,
  playHit,
  playShield,
  playRicochet,
  playGuardBreak,
  playUpgrade,
  playWaveClear
} from './audio.js'
import { createCutscenePlayer, CUTSCENES, getCutsceneCgCount, preloadCutsceneCgs } from './cutscenes.js'

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const hint = document.querySelector('#hint')
const overlay = document.querySelector('#overlay')
const waveUI = document.querySelector('#wave')
const healthUI = document.querySelector('#health')
const volumeHudUI = document.querySelector('#volume-hud')
const volumeValueUI = document.querySelector('#volume-value')
const volumeTierUI = document.querySelector('#volume-tier')
const volumeBarFillUI = document.querySelector('#volume-bar-fill')
const muteBtn = document.querySelector('#mute-btn')
const fullscreenBtn = document.querySelector('#fullscreen-btn')
const pauseBtn = document.querySelector('#pause-btn')
const pauseOverlay = document.querySelector('#pause-overlay')
const resumeBtn = document.querySelector('#resume-btn')
const restartBtn = document.querySelector('#restart-btn')
const pauseMuteBtn = document.querySelector('#pause-mute-btn')
const quitTitleBtn = document.querySelector('#quit-title-btn')
const titleVolumeInput = document.querySelector('#title-volume')
const titleVolumeVal = document.querySelector('#title-volume-val')
const pauseVolumeInput = document.querySelector('#pause-volume')
const pauseVolumeVal = document.querySelector('#pause-volume-val')
const titleScreen = document.querySelector('#title-screen')
const titleBg = document.querySelector('#title-bg')
const titleStartBtn = document.querySelector('#title-start')
const titleBgUrls = import.meta.glob(['./assets/cgs/Wick-and-Snow.png', './assets/title-bg.{png,jpg,jpeg,webp}'], { eager: true, query: '?url', import: 'default' })
const firstTitleBg = titleBgUrls['./assets/cgs/Wick-and-Snow.png'] || Object.values(titleBgUrls)[0]
if (titleBg && firstTitleBg) {
  titleBg.src = firstTitleBg
  titleBg.hidden = false
}
const touchMoveZone = document.querySelector('#touch-move-zone')
const touchMoveBase = document.querySelector('#touch-move-base')
const touchMoveKnob = document.querySelector('#touch-move-knob')
const touchAimZone = document.querySelector('#touch-aim-zone')
const touchAimBase = document.querySelector('#touch-aim-base')
const touchAimKnob = document.querySelector('#touch-aim-knob')

const W = 960
const H = 540
const PLAYER_RADIUS = 15
const PLAYER_MAX_HP = 7
const TOTAL_WAVES = 20
const MAX_BALLS = 5
const MAX_BALL_SIZE = 38
const CAMERA_ZOOM = 1.42
const PLAYER_MAX_SPEED = 176
const PLAYER_ACCEL = 980
const PLAYER_BRAKE = 1450
const BALL_IDLE_FADE_DELAY = 1.5
const BALL_IDLE_FADE_DURATION = 3.5
const BALL_IDLE_TIMEOUT = BALL_IDLE_FADE_DELAY + BALL_IDLE_FADE_DURATION
const THROW_TURN_RATE = 18
const FIXED_STEP = 1 / 60
const MAX_STEPS_PER_FRAME = 5
const WEATHER_RULES = [
  { id: 'powderfall', name: 'Powderfall', description: 'Snow grows faster, and enemies move faster.', growthMultiplier: 1.2, enemySpeedMultiplier: 1.1 },
  { id: 'hard_crust', name: 'Hard Crust', description: 'Snow grows slower, but impacts hit harder.', growthMultiplier: 0.8, enemySpeedMultiplier: 0.95, damageBonus: 1 },
  { id: 'black_ice', name: 'Black Ice', description: 'Thrown snowballs slide farther.', growthMultiplier: 1, enemySpeedMultiplier: 1, shotFriction: 0.38, shotSpeedMultiplier: 1.1 }
]
canvas.width = W * 2
canvas.height = H * 2
ctx.scale(2, 2)
const shaderVfx = createShaderVfx(canvas)
const cutscenes = createCutscenePlayer()
let spritesReady = false

let keys = new Set()
let last = 0
let accumulator = 0
let renderAlpha = 1
let s
const touchState = {
  movePointerId: null,
  moveX: 0,
  moveY: 0,
  aimPointerId: null,
  aimDx: 0,
  aimDy: 0,
  aimActive: false
}

function enableTouchUi() {
  document.body.classList.add('touch-active')
}

let lastHealthKey = ''

function syncMuteUi() {
  const muted = isMuted()
  const pct = muted ? 0 : Math.round(getVolume() * 100)
  if (muteBtn) {
    muteBtn.classList.toggle('is-muted', muted)
    muteBtn.setAttribute('aria-pressed', String(muted))
  }
  if (pauseMuteBtn) {
    pauseMuteBtn.textContent = muted ? 'Sound: Muted' : 'Sound: On'
    pauseMuteBtn.setAttribute('aria-pressed', String(muted))
  }
  if (titleVolumeInput) titleVolumeInput.value = String(pct)
  if (titleVolumeVal) titleVolumeVal.textContent = `${pct}%`
  if (pauseVolumeInput) pauseVolumeInput.value = String(pct)
  if (pauseVolumeVal) pauseVolumeVal.textContent = `${pct}%`
}

function freezeInterpolations() {
  if (!s) return
  if (s.p) {
    s.p.prevX = s.p.x
    s.p.prevY = s.p.y
    s.p.vx = 0
    s.p.vy = 0
  }
  if (s.cam) {
    s.cam.prevX = s.cam.x
    s.cam.prevY = s.cam.y
  }
  for (const e of s.enemies || []) {
    e.prevX = e.x
    e.prevY = e.y
  }
  for (const b of s.balls || []) {
    b.prevX = b.x
    b.prevY = b.y
  }
  for (const h of s.hazards || []) {
    h.prevX = h.x
    h.prevY = h.y
  }
  keys.clear()
  s.shake = 0
}

function setPaused(nextPaused) {
  if (!s) return
  const target = Boolean(nextPaused) && s.mode === 'play'
  s.paused = target
  if (target) {
    cancelRoll()
    freezeInterpolations()
    setRollSound(0, 0)
    touchState.movePointerId = null
    touchState.moveX = 0
    touchState.moveY = 0
    touchState.aimPointerId = null
    touchState.aimActive = false
    touchState.aimDx = 0
    touchState.aimDy = 0
    if (touchMoveKnob) touchMoveKnob.style.transform = ''
    if (touchAimKnob) touchAimKnob.style.transform = ''
    touchMoveZone?.classList.remove('is-active')
    touchMoveBase?.classList.remove('is-active')
    touchAimZone?.classList.remove('is-active')
    touchAimBase?.classList.remove('is-active')
  }
  if (pauseOverlay) pauseOverlay.hidden = !target
  if (pauseBtn) {
    pauseBtn.classList.toggle('is-paused', target)
    pauseBtn.setAttribute('aria-pressed', String(target))
  }
}

function syncFullscreenUi() {
  if (!fullscreenBtn) return
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement)
  fullscreenBtn.classList.toggle('is-fullscreen', active)
  fullscreenBtn.setAttribute('aria-pressed', String(active))
}

function addShake(amount) {
  if (!s) return
  s.shake = Math.min(12, Math.max(s.shake || 0, amount))
}

function showCallout(text, duration = 2.8) {
  if (!hint || !text) return
  hint.textContent = text
  hint.hidden = false
  if (s) s.hintTimer = duration
}

function hideCallout() {
  if (hint) hint.hidden = true
  if (s) s.hintTimer = 0
}

function syncTitleUi() {
  const onTitle = Boolean(s && s.mode === 'title')
  document.body.classList.toggle('mode-title', onTitle)
  if (titleScreen) titleScreen.hidden = !onTitle
}

function startCutscene(idOrScript, onDone = null) {
  if (!s) {
    cutscenes.play(idOrScript, onDone)
    return
  }
  const prevMode = s.mode === 'cutscene' ? 'play' : s.mode
  cancelRoll()
  setRollSound(0, 0)
  setPaused(false)
  freezeInterpolations()
  hideCallout()
  s.mode = 'cutscene'
  overlay.hidden = true
  syncTitleUi()
  cutscenes.play(idOrScript, () => {
    if (s && s.mode === 'cutscene') s.mode = prevMode
    if (onDone) onDone()
    syncTitleUi()
  })
}

if (typeof window !== 'undefined') {
  window.playCutscene = (idOrScript, cb) => startCutscene(idOrScript, cb)
  window.CUTSCENES = CUTSCENES
}

function startTransition(kind, duration, onDone = null) {
  if (!s) {
    if (onDone) onDone()
    return
  }
  cancelRoll()
  setRollSound(0, 0)
  setPaused(false)
  freezeInterpolations()
  hideCallout()
  overlay.hidden = true
  s.mode = 'transition'
  s.transition = { kind, elapsed: 0, duration, onDone, flared: false, windBeat: 0 }
  syncTitleUi()
  if (kind === 'opening_in') {
    if (s.cam) {
      s.cam.zoom = 2.35
      const c = clampCam(s.p.x, s.p.y, s.cam.zoom)
      s.cam.x = s.cam.prevX = c.x
      s.cam.y = s.cam.prevY = c.y
    }
    if (s.env) spawnSnowBurst(s.env, s.p.x - 160, s.p.y - 60, 26, 210, 'wind')
    triggerVfx(shaderVfx, { type: 'beam', x: s.p.x - 280, y: s.p.y - 110, x2: s.p.x + 280, y2: s.p.y + 70, color: '#cfe9ff', width: 22 })
  } else if (kind === 'death_out') {
    triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 135, color: '#8ec8e8', distort: 0.55 })
    if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y - 12, 22, 120, 'ember')
  } else if (kind === 'win_out') {
    if (s.cam) {
      s.cam.zoom = 2.25
      const c = clampCam(s.p.x, s.p.y, s.cam.zoom)
      s.cam.x = s.cam.prevX = c.x
      s.cam.y = s.cam.prevY = c.y
    }
    triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 185, color: '#ffd26a', distort: 0.7, heavy: true })
    triggerVfx(shaderVfx, { type: 'burst', x: s.p.x, y: s.p.y - 8, radius: 96, color: '#ffd26a', count: 16, heavy: true })
    if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y, 32, 150, 'ember')
  }
}

function finishTransition() {
  if (!s || !s.transition) return
  const { onDone } = s.transition
  s.transition = null
  if (s.cam) s.cam.zoom = CAMERA_ZOOM
  if (onDone) onDone()
  syncTitleUi()
}

function addPopup(x, y, text, color = '#f7fcff', scale = 1) {
  if (!s || !text) return
  s.popups.push({
    x: x + (Math.random() - 0.5) * 8,
    y: y - 10,
    text: String(text),
    color,
    scale,
    age: 0,
    duration: scale >= 1.2 ? 0.92 : 0.72,
    vy: -44
  })
  if (s.popups.length > 36) s.popups.shift()
}

function recordKills(delta, x, y) {
  if (!s || delta <= 0) return
  s.multiKillCount = (s.multiKillTimer > 0 ? s.multiKillCount : 0) + delta
  s.multiKillTimer = 0.48
  if (s.multiKillCount >= 2) {
    const label = s.multiKillCount === 2 ? 'DOUBLE!' : s.multiKillCount === 3 ? 'TRIPLE!' : 'AVALANCHE!'
    addPopup(x, y - 18, label, '#ffe28a', 1.32)
  }
}

function clampCam(x, y, zoom = CAMERA_ZOOM) {
  const halfW = (W / zoom) * 0.5
  const halfH = (H / zoom) * 0.5
  return {
    x: Math.max(halfW, Math.min(W - halfW, x)),
    y: Math.max(halfH, Math.min(H - halfH, y))
  }
}

function screenToWorld(sx, sy, cam) {
  if (!cam) return { x: sx, y: sy }
  return {
    x: Math.max(0, Math.min(W, cam.x + (sx - W * 0.5) / cam.zoom)),
    y: Math.max(0, Math.min(H, cam.y + (sy - H * 0.5) / cam.zoom))
  }
}

function runSeedFromUrl() {
  const rawSeed = new URLSearchParams(window.location.search).get('seed')
  if (rawSeed == null || rawSeed.trim() === '') return createRandomSeed()
  const parsedSeed = Number(rawSeed)
  return Number.isSafeInteger(parsedSeed) ? (parsedSeed >>> 0) || 1 : createRandomSeed()
}

function seedLabel() {
  return `0x${s.seed.toString(16).padStart(8, '0')}`
}

function reset(seedOverride = null) {
  const seed = seedOverride == null ? runSeedFromUrl() : (Number(seedOverride) >>> 0) || 1
  const rng = createSeededRandom(seed)
  const weather = WEATHER_RULES[Math.floor(rng() * WEATHER_RULES.length)]
  s = {
    p: { x: W / 2, y: H / 2, prevX: W / 2, prevY: H / 2, vx: 0, vy: 0, hp: 5, inv: 0, faceX: 0, faceY: 1, walking: false, poseMs: 0, stepDist: 0, stepSide: 1 },
    balls: [], nextBallId: 1, enemies: [], hazards: [], icePatches: [], playerShards: [], vacuumFlecks: [], popups: [], seenEnemies: new Set(), walls: [], snowField: null, env: null, pendingThrow: null,
    mouseHeld: false, rollSpawned: false, rollBlocked: false, rollBallId: null, rollPointerId: null,
    cursorX: W / 2, cursorY: H / 2, pointerScreenX: W / 2, pointerScreenY: H / 2,
    cam: { x: W / 2, y: H / 2, prevX: W / 2, prevY: H / 2, zoom: CAMERA_ZOOM },
    scrapeHintTimer: 0,
    gripBallId: null, gripNx: 1, gripNy: 0, gripGapTime: 0,
    seed, rng, weather,
    roomOrder: shuffleWithRng(ROOM_LAYOUTS.map((_, index) => index), rng).slice(0, TOTAL_WAVES),
    room: 0, roomName: '', wave: 1, kills: 0, mode: 'title',
    damage: weather.damageBonus || 0,
    growthMultiplier: weather.growthMultiplier || 1,
    playerSpeedBonus: 0,
    baseSpeedBonus: 0,
    throwBurstTimer: 0,
    shotSpeedMultiplier: weather.shotSpeedMultiplier || 1,
    shotFriction: weather.shotFriction || 0.24,
    knockbackMultiplier: 1,
    stunBonus: 0,
    aoeRadiusMultiplier: 1,
    aoeDamageBonus: 0,
    ballPierce: 0,
    clusterStacks: 0,
    ricochetStacks: 0,
    vortexStacks: 0,
    iceTrailStacks: 0,
    snowpackStacks: 0,
    mineStacks: 0,
    shardsStacks: 0,
    recoilDashStacks: 0,
    hearthWardStacks: 0,
    maxHp: 5,
    upgradeCounts: {}, upgradeChoices: [],
    rollDistance: 0, shotsFired: 0, ballHits: 0,
    shake: 0, hitStop: 0, paused: false,
    waveClearDelay: 0, waveClearStarted: false, slowMoTimer: 0, wasBossWave: false,
    hintTimer: 0, multiKillCount: 0, multiKillTimer: 0, dashTrailTimer: 0
  }
  keys.clear()
  accumulator = 0
  cutscenes.stop()
  setRollSound(0, 0)
  setPaused(false)
  resetShaderVfx(shaderVfx)
  setRoom(s.roomOrder[0])
  overlay.hidden = true
  if (titleStartBtn) {
    titleStartBtn.disabled = !spritesReady
    titleStartBtn.textContent = spritesReady ? 'Start' : 'Loading…'
  }
  syncTitleUi()
  hideCallout()
  hud()
}

function circleHitsWall(x, y, r, w) {
  const qx = Math.max(w.x, Math.min(w.x + w.w, x))
  const qy = Math.max(w.y, Math.min(w.y + w.h, y))
  return (x - qx) ** 2 + (y - qy) ** 2 < r * r
}

function maxBallRadiusAt(ball) {
  let radius = Math.min(ball.x - 1, W - ball.x - 1, ball.y - 1, H - ball.y - 1)
  for (const wall of s.walls) {
    const qx = Math.max(wall.x, Math.min(wall.x + wall.w, ball.x))
    const qy = Math.max(wall.y, Math.min(wall.y + wall.h, ball.y))
    radius = Math.min(radius, Math.hypot(ball.x - qx, ball.y - qy) - 1)
  }
  radius = Math.min(radius, Math.hypot(ball.x - s.p.x, ball.y - s.p.y) - PLAYER_RADIUS - 2)
  for (const other of s.balls) {
    if (other === ball) continue
    radius = Math.min(radius, Math.hypot(ball.x - other.x, ball.y - other.y) - other.size - 2)
  }
  return Math.max(0, radius)
}

function openSpot(x, y, r, avoid = null, gap = 0) {
  return x >= r && x <= W - r && y >= r && y <= H - r &&
    !s.walls.some(w => circleHitsWall(x, y, r, w)) &&
    (!avoid || Math.hypot(x - avoid.x, y - avoid.y) >= r + gap)
}

function findOpenSpot(x, y, r, avoid = null, gap = 0) {
  if (openSpot(x, y, r, avoid, gap)) return { x, y }
  for (let ring = 16; ring <= 420; ring += 16) {
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16
      const cx = x + Math.cos(a) * ring
      const cy = y + Math.sin(a) * ring
      if (openSpot(cx, cy, r, avoid, gap)) return { x: cx, y: cy }
    }
  }
  for (let gy = r + 4; gy < H - r; gy += 20) {
    for (let gx = r + 4; gx < W - r; gx += 20) {
      if (openSpot(gx, gy, r, avoid, gap)) return { x: gx, y: gy }
    }
  }
  return { x: W / 2, y: H / 2 }
}

function spawnBall() {
  if (s.balls.length >= MAX_BALLS) return false
  const r = 5
  const p = s.p
  const sideX = -p.faceY
  const sideY = p.faceX
  const reach = PLAYER_RADIUS + r - 0.7
  const offsets = [0, 5, -5, 10, -10, 15, -15, 20, -20]
  let spot = null
  for (const offset of offsets) {
    const x = p.x + p.faceX * reach + sideX * offset
    const y = p.y + p.faceY * reach + sideY * offset
    const clear = openSpot(x, y, r) &&
      s.enemies.every(e => Math.hypot(x - e.x, y - e.y) >= r + e.r + 2) &&
      s.balls.every(b => Math.hypot(x - b.x, y - b.y) >= r + b.size + 2)
    if (clear) { spot = { x, y }; break }
  }
  if (!spot) return false
  s.balls.push({
    id: s.nextBallId++, x: spot.x, y: spot.y, prevX: spot.x, prevY: spot.y, size: r,
    vx: 0, vy: 0, rotation: 0,
    punched: false, rolling: false, rollMs: 0, idleTime: 0
  })
  s.rollBallId = s.nextBallId - 1
  s.gripBallId = s.rollBallId
  s.gripNx = p.faceX
  s.gripNy = p.faceY
  s.gripGapTime = 0
  hud()
  return true
}

function setRoom(index) {
  if (!s) return
  cancelRoll()
  keys.clear()
  s.balls = []
  s.nextBallId = 1
  s.enemies = []
  s.hazards = []
  s.icePatches = []
  s.playerShards = []
  s.vacuumFlecks = []
  s.popups = []
  s.dashTrailTimer = 0
  s.waveClearDelay = 0
  s.waveClearStarted = false
  s.slowMoTimer = 0
  s.wasBossWave = false
  s.multiKillCount = 0
  s.multiKillTimer = 0
  hideCallout()
  const layout = ROOM_LAYOUTS[index % ROOM_LAYOUTS.length]
  s.room = index % ROOM_LAYOUTS.length
  s.roomName = layout.name
  s.walls = layout.walls.map(w => ({ ...w }))
  s.snowField = createSnowField(W, H, s.walls, s.rng, s.weather)
  s.env = createEnvironment(W, H, s.walls, s.rng, s.weather)
  resetShaderVfx(shaderVfx)
  const playerSpot = findOpenSpot(s.p.x, s.p.y, PLAYER_RADIUS)
  s.p.x = playerSpot.x
  s.p.y = playerSpot.y
  s.p.prevX = s.p.x
  s.p.prevY = s.p.y
  s.p.vx = 0
  s.p.vy = 0
  s.p.stepDist = 0
  s.p.stepSide = 1
  s.gripBallId = null
  s.gripGapTime = 0
  s.p.inv = 0
  s.p.poseMs = 0
  s.p.walking = false
  s.shake = 0
  s.hitStop = 0
  s.scrapeHintTimer = 0
  const initCam = clampCam(s.p.x, s.p.y, CAMERA_ZOOM)
  s.cam = { x: initCam.x, y: initCam.y, prevX: initCam.x, prevY: initCam.y, zoom: CAMERA_ZOOM }
  const worldCursor = screenToWorld(s.pointerScreenX ?? W / 2, s.pointerScreenY ?? H / 2, s.cam)
  s.cursorX = worldCursor.x
  s.cursorY = worldCursor.y
  setRollSound(0, 0)
}

function resolveCircleWalls(body, r, bounce = 0) {
  for (let pass = 0; pass < 3; pass++) {
    for (const w of s.walls) {
      if (!circleHitsWall(body.x, body.y, r, w)) continue
      const qx = Math.max(w.x, Math.min(w.x + w.w, body.x))
      const qy = Math.max(w.y, Math.min(w.y + w.h, body.y))
      const dx = body.x - qx
      const dy = body.y - qy
      const d = Math.hypot(dx, dy)
      let nx, ny, penetration
      if (d > 1e-6) {
        nx = dx / d
        ny = dy / d
        penetration = r - d
      } else {
        const edges = [[body.x - w.x, -1, 0], [w.x + w.w - body.x, 1, 0], [body.y - w.y, 0, -1], [w.y + w.h - body.y, 0, 1]].sort((a, b) => a[0] - b[0])
        ;[, nx, ny] = edges[0]
        penetration = r + edges[0][0]
      }
      body.x += nx * penetration
      body.y += ny * penetration
      if ('vx' in body) {
        const into = body.vx * nx + body.vy * ny
        if (into < 0) {
          body.vx -= (1 + bounce) * into * nx
          body.vy -= (1 + bounce) * into * ny
        }
      }
    }
  }
}

function resolveArenaBounds(body, r, bounce = 0) {
  if (body.x < r) {
    body.x = r
    if ('vx' in body && body.vx < 0) body.vx = -body.vx * bounce
  } else if (body.x > W - r) {
    body.x = W - r
    if ('vx' in body && body.vx > 0) body.vx = -body.vx * bounce
  }
  if (body.y < r) {
    body.y = r
    if ('vy' in body && body.vy < 0) body.vy = -body.vy * bounce
  } else if (body.y > H - r) {
    body.y = H - r
    if ('vy' in body && body.vy > 0) body.vy = -body.vy * bounce
  }
}

function ballVolumeLiters(radius) {
  return (4 / 3) * Math.PI * radius * radius * radius / 1000
}

function volumeBarPercent(radius) {
  if (radius <= 0) return 0
  if (radius < 13) return Math.min(25, (radius / 13) * 25)
  if (radius < 23) return 25 + ((radius - 13) / 10) * 25
  if (radius < 31) return 50 + ((radius - 23) / 8) * 25
  return Math.min(100, 75 + ((radius - 31) / Math.max(1, MAX_BALL_SIZE - 31)) * 25)
}

function tierLabel(radius) {
  if (radius <= 0) return 'Empty'
  if (radius < 13) return 'Toss'
  if (radius < 23) return 'Overhead'
  if (radius < 31) return 'Shove'
  return 'Avalanche'
}

function hud() {
  if (waveUI) waveUI.textContent = `${Math.min(s.wave, TOTAL_WAVES)} / ${TOTAL_WAVES}`
  if (healthUI) {
    const litCount = Math.max(0, s.p.hp)
    const totalPips = Math.max(s.maxHp || 5, litCount)
    const key = `${litCount}/${totalPips}`
    if (key !== lastHealthKey) {
      lastHealthKey = key
      healthUI.replaceChildren()
      healthUI.setAttribute('aria-label', `${litCount} of ${totalPips} flame remaining`)
      for (let i = 0; i < totalPips; i++) {
        const pip = document.createElement('span')
        pip.className = i < litCount ? 'flame-pip lit' : 'flame-pip out'
        healthUI.append(pip)
      }
    }
  }
  const held = s.balls.find(b => b.id === (s.pendingThrow?.ballId ?? s.rollBallId))
  let totalVolume = 0
  let gaugeRadius = 0
  let tier = 'Empty'
  if (held) {
    totalVolume = ballVolumeLiters(held.size)
    gaugeRadius = held.size
    tier = tierLabel(held.size)
  } else if (s.balls.length) {
    let maxRadius = 0
    for (const b of s.balls) {
      totalVolume += ballVolumeLiters(b.size)
      if (b.size > maxRadius) maxRadius = b.size
    }
    gaugeRadius = maxRadius
    tier = tierLabel(maxRadius)
  }
  if (volumeValueUI) {
    const formatted = totalVolume <= 0 ? '0 L' : totalVolume < 10 ? `${totalVolume.toFixed(1)} L` : `${Math.round(totalVolume)} L`
    volumeValueUI.textContent = formatted
  }
  if (volumeTierUI) volumeTierUI.textContent = tier
  if (volumeBarFillUI) volumeBarFillUI.style.width = `${volumeBarPercent(gaugeRadius).toFixed(1)}%`
  if (volumeHudUI) volumeHudUI.classList.toggle('is-colossal', gaugeRadius >= 31)
}

function enemySpot(r) {
  for (let n = 0; n < 100; n++) {
    const a = s.rng() * Math.PI * 2
    const d = 300 + s.rng() * 140
    const x = s.p.x + Math.cos(a) * d
    const y = s.p.y + Math.sin(a) * d
    if (openSpot(x, y, r, s.p, 190) &&
      s.enemies.every(e => Math.hypot(x - e.x, y - e.y) > r + e.r + 42) &&
      s.balls.every(b => Math.hypot(x - b.x, y - b.y) > r + b.size + 40)) return { x, y }
  }
  for (let y = r + 20; y < H - r; y += 24) {
    for (let x = r + 20; x < W - r; x += 24) {
      if (openSpot(x, y, r, s.p, 180) &&
        s.enemies.every(e => Math.hypot(x - e.x, y - e.y) > r + e.r + 36) &&
        s.balls.every(b => Math.hypot(x - b.x, y - b.y) > r + b.size + 36)) return { x, y }
    }
  }
  return findOpenSpot(W / 2, H / 2, r, s.p, 160)
}

function damagePlayer(nx, ny, knockback = 24) {
  if (s.p.inv > 0 || s.mode !== 'play') return
  s.p.hp--
  s.p.inv = 1.2
  s.p.x += nx * knockback
  s.p.y += ny * knockback
  resolveCircleWalls(s.p, PLAYER_RADIUS)
  resolveArenaBounds(s.p, PLAYER_RADIUS)
  playHit()
  addShake(6)
  if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y - 6, 8, 90, 'ember')
  triggerVfx(shaderVfx, { type: 'damage', intensity: 0.9, x: s.p.x, y: s.p.y })
  triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 76, color: '#ff6e6e', distort: 0.72 })
  if ((s.hearthWardStacks || 0) > 0 && s.p.hp > 0) {
    const wardR = 135 + (s.hearthWardStacks - 1) * 35
    triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: wardR, color: '#ffb84d', distort: 1.05, heavy: true })
    triggerVfx(shaderVfx, { type: 'burst', x: s.p.x, y: s.p.y, radius: wardR * 0.72, color: '#ffd27d', count: 14, heavy: true })
    if (s.env) {
      spawnSnowBurst(s.env, s.p.x, s.p.y, 18, 155, 'ember')
      spawnSnowBurst(s.env, s.p.x, s.p.y, 14, 140, 'heavy_shatter')
    }
    for (const e of [...s.enemies]) {
      const dx = e.x - s.p.x
      const dy = e.y - s.p.y
      const dist = Math.hypot(dx, dy)
      if (dist <= wardR + e.r) {
        const ux = dist > 0.001 ? dx / dist : 1
        const uy = dist > 0.001 ? dy / dist : 0
        const kScale = e.boss ? 0.35 : 1
        e.vx += ux * 280 * kScale
        e.vy += uy * 280 * kScale
        e.stun = Math.max(e.stun || 0, e.boss ? 0.35 : 0.9)
        e.flash = 0.2
        e.hp -= 2
        if (e.hp <= 0) {
          s.enemies = s.enemies.filter(enemy => enemy !== e)
          s.kills++
          triggerVfx(shaderVfx, { type: 'burst', x: e.x, y: e.y, radius: e.r + 30, color: '#a8ecff', count: 10 })
        }
      }
    }
  }
  if (s.p.hp <= 0) {
    stopBgm(650)
    startTransition('death_out', 5.0, () => {
      startCutscene('defeat', () => {
        if (!s) return
        finish('lost', 'Out went the flame', 'Little Flame shivered in the winter cold. Keep moving, and watch for enemy attack windups.', 'Play again')
      })
    })
  }
}

const enemyEnv = {
  W,
  H,
  playerRadius: PLAYER_RADIUS,
  openSpot,
  findOpenSpot,
  enemySpot,
  circleHitsWall,
  resolveCircleWalls,
  resolveArenaBounds,
  lineClear,
  damagePlayer,
  onVfx: event => triggerVfx(shaderVfx, event),
  onHint: text => showCallout(text, 3.0),
  onPopup: (x, y, text, color, scale) => {
    addPopup(x, y, text, color, scale)
    if (text === 'BREAK!') playGuardBreak()
  }
}

function spawn() {
  const featured = spawnWaveEnemies(s, enemyEnv)
  s.wasBossWave = s.enemies.some(e => e.boss)
  if (featured?.spec?.boss) {
    showCallout(`${featured.spec.name} — ${featured.spec.role}`, 3.2)
  } else {
    hideCallout()
  }
}

function lineClear(ax, ay, bx, by) {
  const d = Math.hypot(bx - ax, by - ay)
  const steps = Math.max(1, Math.ceil(d / 8))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = ax + (bx - ax) * t
    const y = ay + (by - ay) * t
    if (s.walls.some(w => x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h)) return false
  }
  return true
}

function ballPathClear(ax, ay, bx, by, radius) {
  const distance = Math.hypot(bx - ax, by - ay)
  const steps = Math.max(1, Math.ceil(distance / 3))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const x = ax + (bx - ax) * t
    const y = ay + (by - ay) * t
    if (s.walls.some(w => circleHitsWall(x, y, radius, w))) return false
  }
  return true
}

function begin() {
  if (!spritesReady || s.mode !== 'title') return
  startBgm(false)
  setPaused(false)
  overlay.hidden = true
  hideCallout()
  startCutscene('opening', () => {
    if (!s) return
    spawn()
    hud()
    startTransition('opening_in', 5.0, () => {
      if (!s) return
      s.mode = 'play'
      hud()
    })
  })
}

function finish(mode, title, message, button) {
  if (mode === 'lost') stopBgm(300)
  cancelRoll()
  setRollSound(0, 0)
  setPaused(false)
  freezeInterpolations()
  s.mode = mode
  syncTitleUi()
  overlay.hidden = false
  document.querySelector('#title').textContent = title
  document.querySelector('#message').textContent = message
  document.querySelector('#actions').replaceChildren()
  if (mode === 'upgrade') {
    s.upgradeChoices = shuffleWithRng(UPGRADES.filter(upgrade =>
      (s.upgradeCounts[upgrade.id] || 0) < upgrade.maxStacks &&
      (!upgrade.requiresMissingHealth || s.p.hp < (s.maxHp || 5))
    ), s.rng).slice(0, 3)
    for (const [index, upgrade] of s.upgradeChoices.entries()) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'start upgrade-card'
      b.style.setProperty('--upgrade-accent', upgrade.accent || '#8ee0ff')
      const stacks = s.upgradeCounts[upgrade.id] || 0
      b.innerHTML = `
        <span class="upgrade-stacks">${stacks}/${upgrade.maxStacks}</span>
        <span class="upgrade-key">${index + 1}</span>
        <div class="upgrade-icon" aria-hidden="true">${upgrade.icon || ''}</div>
        <div class="upgrade-copy">
          <span class="upgrade-name">${upgrade.name}</span>
          <span class="upgrade-headline">${upgrade.headline || ''}</span>
          <span class="upgrade-detail">${upgrade.detail || upgrade.description || ''}</span>
        </div>
      `
      b.addEventListener('click', () => chooseUpgrade(index))
      document.querySelector('#actions').append(b)
    }
  } else {
    const b = document.createElement('button')
    b.className = 'start'
    b.id = 'start'
    b.textContent = button
    b.addEventListener('click', () => {
      const replaySeed = s.seed
      reset(replaySeed)
      begin()
    })
    document.querySelector('#actions').append(b)
  }
}

function applyUpgrade(upgrade) {
  switch (upgrade.effect) {
    case 'cluster': s.clusterStacks++; break
    case 'ricochet': s.ricochetStacks++; break
    case 'vortex': s.vortexStacks++; break
    case 'ice_trail': s.iceTrailStacks++; break
    case 'pierce': s.ballPierce += upgrade.amount; break
    case 'aoe': s.aoeRadiusMultiplier += upgrade.amount; s.aoeDamageBonus += 2; break
    case 'snowpack': s.snowpackStacks++; s.growthMultiplier += upgrade.amount; break
    case 'mine': s.mineStacks++; break
    case 'shards': s.shardsStacks++; break
    case 'recoil_dash': s.recoilDashStacks++; break
    case 'hearth_ward':
      s.hearthWardStacks++
      s.maxHp = Math.min(PLAYER_MAX_HP, (s.maxHp || 5) + upgrade.amount)
      s.p.hp = Math.min(s.maxHp, s.p.hp + 1)
      break
    case 'squall_heal':
      s.p.hp = Math.min(s.maxHp || 5, s.p.hp + upgrade.amount)
      if (s.snowField) refillAllSnow(s.snowField, 0.72)
      if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y, 26, 175, 'heavy_shatter')
      triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 185, color: '#c4f2ff', distort: 0.9, heavy: true })
      break
    case 'damage': s.damage += upgrade.amount; break
    case 'growth': s.growthMultiplier += upgrade.amount; break
    case 'speed': s.playerSpeedBonus += upgrade.amount; break
    case 'base_speed': s.baseSpeedBonus += upgrade.amount; break
    case 'shot_speed': s.shotSpeedMultiplier += upgrade.amount; break
    case 'knockback': s.knockbackMultiplier += upgrade.amount; break
    case 'stun': s.stunBonus += upgrade.amount; break
    case 'max_hp':
      s.maxHp = Math.min(PLAYER_MAX_HP, (s.maxHp || 5) + upgrade.amount)
      s.p.hp = Math.min(s.maxHp, s.p.hp + 1)
      break
    case 'heal': s.p.hp = Math.min(s.maxHp || 5, s.p.hp + upgrade.amount); break
  }
  s.upgradeCounts[upgrade.id] = (s.upgradeCounts[upgrade.id] || 0) + 1
}

function chooseUpgrade(index) {
  if (s.mode !== 'upgrade') return
  const upgrade = s.upgradeChoices[index]
  if (!upgrade) return
  playUpgrade()
  applyUpgrade(upgrade)
  s.wave++
  setRoom(s.roomOrder[s.wave - 1])
  overlay.hidden = true
  hideCallout()
  const enterWave = () => {
    if (!s) return
    s.mode = 'play'
    spawn()
    hud()
    const accent = upgrade.accent || '#8ee0ff'
    triggerVfx(shaderVfx, { type: 'burst', x: s.p.x, y: s.p.y, radius: 74, color: accent, count: 12, heavy: true })
    triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 105, color: accent, distort: 0.55 })
    if (upgrade.effect === 'squall_heal') {
      if (s.snowField) refillAllSnow(s.snowField, 0.72)
      if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y, 28, 180, 'heavy_shatter')
      triggerVfx(shaderVfx, { type: 'shockwave', x: s.p.x, y: s.p.y, radius: 195, color: '#a8ecff', distort: 0.95, heavy: true })
      triggerVfx(shaderVfx, { type: 'burst', x: s.p.x, y: s.p.y, radius: 86, color: '#ffb84d', count: 14, heavy: true })
    }
  }
  enterWave()
}

function closestTouchableBall(extra = 4) {
  const candidates = s.balls.filter(b => !b.punched && lineClear(s.p.x, s.p.y, b.x, b.y) &&
    Math.hypot(b.x - s.p.x, b.y - s.p.y) <= PLAYER_RADIUS + b.size + extra)
  candidates.sort((a, b) => Math.hypot(a.x - s.p.x, a.y - s.p.y) - Math.hypot(b.x - s.p.x, b.y - s.p.y))
  return candidates[0] || null
}

function gripBall(b) {
  s.rollBallId = b.id
  s.rollSpawned = true
  s.rollBlocked = false
  s.gripBallId = b.id
  s.gripGapTime = 0
  b._prevVisualPos = null
  const dx = b.x - s.p.x
  const dy = b.y - s.p.y
  const d = Math.hypot(dx, dy) || 1
  s.gripNx = dx / d
  s.gripNy = dy / d
}

function queueThrow(ballId, cursorX, cursorY, isTouch = false) {
  const b = s.balls.find(ball => ball.id === ballId && !ball.punched)
  if (!b) return
  const dx = cursorX - s.p.x
  const dy = cursorY - s.p.y
  const d = Math.hypot(dx, dy)
  const dirX = d > 1 ? dx / d : s.p.faceX
  const dirY = d > 1 ? dy / d : s.p.faceY
  s.pendingThrow = makeThrow(b, dirX, dirY)
  s.pendingThrow.isTouch = isTouch
  s.p.vx = s.p.vy = 0
  b.vx = 0
  b.vy = 0
}

function releaseProjectile(action) {
  const { ballId } = action
  let dirX = action.dirX
  let dirY = action.dirY
  s.pendingThrow = null
  const b = s.balls.find(ball => ball.id === ballId && !ball.punched)
  if (!b) return
  if (!action.isTouch) {
    const cdx = s.cursorX - s.p.x
    const cdy = s.cursorY - s.p.y
    const cd = Math.hypot(cdx, cdy)
    if (cd > 1) {
      dirX = cdx / cd
      dirY = cdy / cd
      const updated = makeThrow(b, dirX, dirY)
      action.dirX = dirX
      action.dirY = dirY
      action.row = updated.row
      action.flipX = updated.flipX
      s.p.faceX = dirX
      s.p.faceY = dirY
    }
  }
  s.recovery = action
  // The collider stays on the ground. Start the drawing at the exact mitten
  // position and let it converge on the projectile over the release frame.
  const offset = ballContact({ ...action, frame: action.releaseColumnIndex }, b.size)
  b.launch = {
    dx: s.p.x + offset.x - b.x, dy: s.p.y + offset.y - b.y,
    age: 0, duration: action.releaseDuration
  }
  b.prevX = b.x
  b.prevY = b.y
  const speed = Math.max(300, 420 - b.size * 1.5) * s.shotSpeedMultiplier
  s.shotsFired++
  if (s.gripBallId === b.id) {
    s.gripBallId = null
    s.gripGapTime = 0
  }
  if (s.rollBallId === b.id) s.rollBallId = null
  b.punched = true
  b.rolling = false
  b.armedMine = false
  b._prevVisualPos = null
  b.vx = dirX * speed
  b.vy = dirY * speed
  b.pierceLeft = b.size >= 13 ? (s.ballPierce || 0) : 0
  b.hitIds = b.pierceLeft > 0 ? new Set() : null
  b.bouncesLeft = (s.ricochetStacks || 0) * 2
  b.bankMultiplier = 1
  if ((s.baseSpeedBonus || 0) > 0) s.throwBurstTimer = 0.22
  if ((s.recoilDashStacks || 0) > 0) {
    const keyDx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
    const keyDy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
    const hasTouch = Math.hypot(touchState.moveX, touchState.moveY) > 0.1
    const rawDx = hasTouch ? touchState.moveX : keyDx
    const rawDy = hasTouch ? touchState.moveY : keyDy
    const rawLen = Math.hypot(rawDx, rawDy)
    const dashDx = rawLen > 0.1 ? rawDx / rawLen : -dirX
    const dashDy = rawLen > 0.1 ? rawDy / rawLen : -dirY
    const dashSpeed = 340 + s.recoilDashStacks * 65
    const startX = s.p.x
    const startY = s.p.y
    s.p.vx = dashDx * dashSpeed
    s.p.vy = dashDy * dashSpeed
    s.p.inv = Math.max(s.p.inv, 0.22 + (s.recoilDashStacks - 1) * 0.08)
    s.dashTrailTimer = 0.22
    if (s.env) spawnSnowBurst(s.env, startX, startY + 8, 9, 105, 'heavy_roll')
    triggerVfx(shaderVfx, { type: 'burst', x: startX, y: startY, radius: 34, color: '#8eeeff', count: 8 })
    triggerVfx(shaderVfx, {
      type: 'beam',
      x0: startX,
      y0: startY,
      x1: startX + dashDx * 54,
      y1: startY + dashDy * 54,
      color: '#a8ecff',
      width: 15,
      duration: 0.24
    })
  }
  const throwX = s.p.x + offset.x
  const throwY = s.p.y + offset.y
  const heavy = action.kind === 'heavy' || b.size >= 22
  playThrow(action.kind)
  triggerVfx(shaderVfx, {
    type: 'burst',
    x: throwX,
    y: throwY,
    radius: Math.max(18, b.size * (heavy ? 1.55 : 1.25)),
    color: heavy ? '#ffe4a3' : '#d4f3ff',
    count: heavy ? 12 : 6,
    duration: heavy ? 0.32 : 0.24,
    intensity: heavy ? 1.05 : 0.85,
    heavy: action.kind === 'heavy'
  })
  triggerVfx(shaderVfx, {
    type: 'trail',
    x: throwX,
    y: throwY,
    vx: b.vx,
    vy: b.vy,
    radius: Math.max(7, b.size * 0.8),
    color: '#ffe09a',
    duration: heavy ? 0.28 : 0.22
  })
  if (heavy) {
    triggerVfx(shaderVfx, {
      type: 'shockwave',
      x: throwX,
      y: throwY,
      radius: Math.max(58, b.size * 2.15),
      color: '#d4f3ff',
      distort: action.kind === 'heavy' ? 0.82 : 0.48,
      heavy: action.kind === 'heavy'
    })
    if (s.env) spawnSnowBurst(s.env, throwX, throwY, action.kind === 'heavy' ? 12 : 6, 95 + b.size, 'heavy_roll')
    addShake(action.kind === 'heavy' ? 5.5 : 2.5)
  }
}

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect()
  const scaleX = W / (rect.width || W)
  const scaleY = H / (rect.height || H)
  const sx = Math.max(0, Math.min(W, (event.clientX - rect.left) * scaleX))
  const sy = Math.max(0, Math.min(H, (event.clientY - rect.top) * scaleY))
  if (s) {
    s.pointerScreenX = sx
    s.pointerScreenY = sy
    return screenToWorld(sx, sy, s.cam)
  }
  return { x: sx, y: sy }
}

function cancelRoll() {
  if (!s) return
  const windingUp = s.balls.find(b => b.id === s.pendingThrow?.ballId)
  if (windingUp) windingUp.vx = windingUp.vy = 0
  s.recovery = null
  s.mouseHeld = false
  s.rollSpawned = false
  s.rollBallId = null
  s.rollPointerId = null
  s.gripBallId = null
  s.gripGapTime = 0
  s.rollBlocked = false
  s.pendingThrow = null
}

function releaseRoll(cursorX, cursorY, fire = true, isTouch = false) {
  if (!s.mouseHeld) return
  const ballId = s.rollBallId
  s.mouseHeld = false
  s.rollSpawned = false
  s.rollPointerId = null
  s.rollBallId = null
  s.gripBallId = null
  s.gripGapTime = 0
  s.rollBlocked = false
  if (fire && s.mode === 'play' && ballId != null) queueThrow(ballId, cursorX, cursorY, isTouch)
}

function snowAt(x, y) {
  return s.snowField ? sampleSnowAt(s.snowField, x, y) : 1
}

function ballVisualCenter(b, pose, playerPos) {
  if (pose && pose.rollId === b.id) {
    const contact = ballContact(pose, b.size)
    return { x: playerPos.x + contact.x, y: playerPos.y + contact.y }
  }
  return { x: b.x, y: b.y }
}

function useSnow(b, fromX, fromY, toX, toY) {
  const pose = playerPose(s)
  const visPos = ballVisualCenter(b, pose, s.p)
  const prevVis = b._prevVisualPos || visPos
  b._prevVisualPos = { x: visPos.x, y: visPos.y }

  const physDist = Math.hypot(toX - fromX, toY - fromY)
  const visDist = Math.hypot(visPos.x - prevVis.x, visPos.y - prevVis.y)
  const distance = Math.max(physDist, visDist)
  if (distance <= 0) return

  const c0 = getSnowballGroundContact(prevVis, b.size)
  const c1 = getSnowballGroundContact(visPos, b.size)
  const scoopRadius = c1.radius * (1 + (s.snowpackStacks || 0) * 0.4)
  const groundSnow = snowAt(c1.x, c1.y)
  const carveStrength = Math.min(0.62, Math.max(0.20, distance * 0.14))
  let available = 1
  if (s.snowField) {
    if (groundSnow < 0.32) {
      carveBareGroundTrail(s.snowField, c0.x, c0.y, c1.x, c1.y, c1.radius, 0.85)
      available = groundSnow
    } else {
      available = carveSnowPath(s.snowField, c0.x, c0.y, c1.x, c1.y, scoopRadius, carveStrength)
    }
  }
  if (s.env) {
    const heavyRoll = b.size >= 23
    b._rollSprayDist = (b._rollSprayDist || 0) + distance
    const threshold = heavyRoll ? 11 : 14
    if (b._rollSprayDist >= threshold) {
      b._rollSprayDist = 0
      if (groundSnow < 0.32) {
        spawnSnowBurst(s.env, c1.x, c1.y, 2, 36, 'step')
      } else if (available > 0.05) {
        if ((s.snowpackStacks || 0) > 0) {
          const fleckCount = 2 + s.snowpackStacks
          for (let f = 0; f < fleckCount; f++) {
            const ang = Math.random() * Math.PI * 2
            const r0 = scoopRadius * (0.75 + Math.random() * 0.55)
            s.vacuumFlecks.push({
              x: c1.x + Math.cos(ang) * r0,
              y: c1.y + Math.sin(ang) * r0,
              tx: c1.x,
              ty: c1.y,
              age: 0,
              duration: 0.22,
              r: 1.8 + Math.random() * 1.4
            })
          }
          if (s.vacuumFlecks.length > 48) s.vacuumFlecks.splice(0, s.vacuumFlecks.length - 48)
        }
        if (heavyRoll) {
          const heavyCount = Math.min(8, 3 + Math.floor((b.size - 20) / 6))
          spawnSnowBurst(s.env, c1.x, c1.y, heavyCount, 68 + b.size * 1.1, 'heavy_roll')
        } else {
          const sprayCount = Math.min(4, 1 + Math.floor(b.size / 16))
          spawnSnowBurst(s.env, c1.x, c1.y, sprayCount, 42 + b.size * 0.75, 'roll')
        }
      }
    }
  }
  if (b.size >= MAX_BALL_SIZE || available <= 0.001) return
  // Add collected snow as volume: larger balls gain radius faster from the same intake.
  const volume = b.size ** 3
  const volumeGrowth = physDist * 0.007 * available * s.growthMultiplier
  const grownSize = Math.cbrt(Math.min(MAX_BALL_SIZE ** 3, volume * (1 + volumeGrowth)))
  const sizeLimit = Math.min(MAX_BALL_SIZE, Math.max(b.size, maxBallRadiusAt(b)))
  const nextSize = Math.min(grownSize, sizeLimit)
  if (nextSize > b.size + 0.0001) {
    b.size = nextSize
  }
}

function spawnIcicleVolley(x, y, dirX, dirY, excludeEnemy = null) {
  if ((s.shardsStacks || 0) <= 0) return
  const count = 4 + (s.shardsStacks - 1) * 2
  const baseAngle = Math.atan2(dirY, dirX)
  const spread = 0.84
  triggerVfx(shaderVfx, {
    type: 'slash',
    x,
    y,
    angle: baseAngle,
    range: 46,
    halfAngle: 0.52,
    color: '#88ecff',
    duration: 0.2
  })
  for (let i = 0; i < count; i++) {
    const frac = count > 1 ? (i / (count - 1)) - 0.5 : 0
    const ang = baseAngle + frac * spread
    s.playerShards.push({
      x: x + Math.cos(ang) * 8,
      y: y + Math.sin(ang) * 8,
      vx: Math.cos(ang) * 460,
      vy: Math.sin(ang) * 460,
      r: 5,
      dmg: 2,
      life: 0.52,
      hitIds: excludeEnemy ? new Set([excludeEnemy]) : new Set()
    })
  }
}

function shatterBallEffects(b, hitEnemy = null) {
  const contact = getSnowballGroundContact(b, b.size)
  const heavy = b.size >= 23
  const effectiveAoeSize = b.armedMine ? Math.max(18, b.size) : b.size
  playImpact(heavy)
  const shouldAoe = !b.mini && (b.armedMine || (b.size >= 13 && (b.punched || hitEnemy != null || Math.hypot(b.vx, b.vy) > 40)))
  let aoeRadius = 0
  if (shouldAoe) {
    const aoeResult = applySnowballAoe(s, contact.x, contact.y, effectiveAoeSize, hitEnemy, enemyEnv)
    aoeRadius = aoeResult.aoeRadius || 0
    for (const h of s.hazards) {
      if (h.kind === 'impact' && !h._snowCratered) h._snowCratered = true
    }
  }
  if (!b.mini && b.size >= 13 && (s.clusterStacks || 0) > 0) {
    const clusterCount = 3 + (s.clusterStacks - 1) * 2
    const baseAng = Math.atan2(b.vy || s.p.faceY, b.vx || s.p.faceX)
    triggerVfx(shaderVfx, { type: 'burst', x: b.x, y: b.y, radius: Math.max(36, b.size * 1.7), color: '#8fe6ff', count: 12 })
    if (s.env) spawnSnowBurst(s.env, b.x, b.y, 12, 125, 'heavy_shatter')
    for (let i = 0; i < clusterCount; i++) {
      const ang = baseAng + (i * Math.PI * 2) / clusterCount + 0.25
      const sx = Math.max(8, Math.min(W - 8, b.x + Math.cos(ang) * (b.size * 0.55 + 6)))
      const sy = Math.max(8, Math.min(H - 8, b.y + Math.sin(ang) * (b.size * 0.55 + 6)))
      s.balls.push({
        id: s.nextBallId++,
        x: sx, y: sy, prevX: sx, prevY: sy,
        size: 7,
        vx: Math.cos(ang) * 330,
        vy: Math.sin(ang) * 330,
        rotation: 0,
        punched: true,
        rolling: false,
        rollMs: 0,
        idleTime: 0,
        mini: true,
        miniDamage: 2,
        bouncesLeft: 0,
        pierceLeft: 0,
        hitIds: hitEnemy ? new Set([hitEnemy]) : null
      })
    }
  }
  if (hitEnemy && !b.mini && (s.shardsStacks || 0) > 0) {
    const spd = Math.hypot(b.vx, b.vy)
    const dx = spd > 1 ? b.vx / spd : (hitEnemy.x - s.p.x)
    const dy = spd > 1 ? b.vy / spd : (hitEnemy.y - s.p.y)
    const dLen = Math.hypot(dx, dy) || 1
    spawnIcicleVolley(b.x, b.y, dx / dLen, dy / dLen, hitEnemy)
  }
  if (s.snowField) {
    const craterR = Math.max(b.size * 1.45, aoeRadius * 0.65, 14)
    const craterDepth = heavy
      ? Math.min(0.92, 0.56 + b.size * 0.009)
      : Math.min(0.78, 0.34 + b.size * 0.012)
    craterSnow(s.snowField, contact.x, contact.y, craterR, craterDepth)
  }
  const aoeUpgraded = (s.aoeRadiusMultiplier || 1) > 1.01
  const heavyVfx = heavy || b.armedMine || aoeUpgraded
  if (s.env) {
    const aoeBoost = Math.round(aoeRadius * 0.14) + (aoeUpgraded ? 8 : 0)
    const count = heavyVfx
      ? Math.min(38, Math.round(14 + b.size * 0.4 + aoeBoost))
      : Math.min(24, Math.round(6 + b.size * 0.35 + aoeBoost))
    const speed = heavyVfx ? 125 + b.size * 2.5 + aoeRadius * 0.4 : 78 + b.size * 2.1 + aoeRadius * 0.35
    spawnSnowBurst(s.env, b.x, b.y, count, speed, heavyVfx ? 'heavy_shatter' : 'shatter')
  }
  if (b.armedMine) {
    triggerVfx(shaderVfx, {
      type: 'rune',
      x: b.x,
      y: b.y,
      radius: Math.max(58, aoeRadius * 1.05),
      color: '#64e5ff',
      duration: 0.42
    })
  }
  triggerVfx(shaderVfx, {
    type: 'burst',
    x: b.x,
    y: b.y,
    radius: Math.max(heavyVfx ? 52 : 24, b.size * (heavyVfx ? 2.1 : 1.55), aoeRadius * 0.9),
    color: b.mini ? '#8fe6ff' : b.armedMine ? '#64e5ff' : heavyVfx ? '#dff7ff' : '#9ee4ff',
    count: b.mini ? 6 : aoeUpgraded ? 14 : heavyVfx ? 12 : Math.min(10, Math.round(6 + b.size * 0.2)),
    heavy: heavyVfx && !b.mini
  })
  if (b.punched || b.size >= 12 || aoeRadius > 0) {
    triggerVfx(shaderVfx, {
      type: 'shockwave',
      x: b.x,
      y: b.y,
      radius: Math.max(b.size * 2.2, aoeRadius, 36),
      color: b.armedMine ? '#64e5ff' : '#9ee4ff',
      distort: heavyVfx ? 1.15 : Math.min(0.95, 0.38 + b.size * 0.016),
      heavy: heavyVfx && !b.mini
    })
  }
  if (heavy) {
    addShake(Math.min(9.5, 4.5 + b.size * 0.12))
    s.hitStop = Math.max(s.hitStop || 0, 0.035)
  }
}

function processImpactCraters() {
  for (const h of s.hazards) {
    if (h.kind === 'impact' && !h._snowCratered) {
      h._snowCratered = true
      if (s.snowField) {
        craterSnow(s.snowField, h.x, h.y, Math.max(24, h.r * 0.85), 0.78)
      }
      if (s.env) {
        const count = Math.min(24, Math.round(10 + h.r * 0.16))
        spawnSnowBurst(s.env, h.x, h.y, count, 115 + h.r * 0.75, 'slam')
      }
    }
  }
}

function stampEnemyFootprints() {
  if (!s.snowField) return
  for (const e of s.enemies) {
    if ((e.airborne || 0) > 0.05) continue
    const move = Math.hypot(e.x - (e.prevX ?? e.x), e.y - (e.prevY ?? e.y))
    if (move <= 0.05) continue
    e._stepDist = (e._stepDist || 0) + move
    const stride = Math.max(14, e.r * 0.95)
    if (e._stepDist >= stride) {
      e._stepDist -= stride
      const side = (e._stepSide = -(e._stepSide || 1))
      const dirX = (e.x - (e.prevX ?? e.x)) / move
      const dirY = (e.y - (e.prevY ?? e.y)) / move
      const footX = e.x - dirY * side * Math.min(6, e.r * 0.25)
      const footY = e.y + e.r * 0.55 + dirX * side * Math.min(4, e.r * 0.18)
      stampFootprint(s.snowField, footX, footY, Math.max(4, Math.min(10, e.r * 0.34)), e.boss ? 0.34 : 0.22)
    }
  }
}

function approach(value, target, maxStep) {
  if (value < target) return Math.min(target, value + maxStep)
  return Math.max(target, value - maxStep)
}

function removeBall(b) {
  if (s.pendingThrow?.ballId === b.id) s.pendingThrow = null
  if (s.gripBallId === b.id) {
    s.gripBallId = null
    s.gripGapTime = 0
  }
  if (s.rollBallId === b.id) s.rollBallId = null
  s.balls = s.balls.filter(ball => ball !== b)
}

function updateBalls(dt, pushing) {
  const breakSet = new Set()
  const shatterSet = new Set()
  const directHitEnemy = new Map()
  if (!pushing) {
    s.gripBallId = null
    s.gripGapTime = 0
  } else if (s.rollBallId != null && !s.balls.some(b => b.id === s.rollBallId && !b.punched)) {
    s.rollBallId = null
    s.gripBallId = null
    s.gripGapTime = 0
  }
  if (pushing && !s.rollBlocked && s.gripBallId == null) {
    const nearby = s.rollBallId != null
      ? s.balls.find(b => b.id === s.rollBallId && !b.punched &&
        lineClear(s.p.x, s.p.y, b.x, b.y) && Math.hypot(b.x - s.p.x, b.y - s.p.y) <= PLAYER_RADIUS + b.size + 8)
      : closestTouchableBall(4)
    if (nearby) gripBall(nearby)
  }
  for (const b of s.balls) {
    b.rolling = false
    if (b.launch) {
      b.launch.age += dt * 1000
      if (b.launch.age > b.launch.duration + dt * 1000) b.launch = null
    }
    const oldX = b.x
    const oldY = b.y
    const pendingThrow = s.pendingThrow?.ballId === b.id
    const following = pendingThrow || (pushing && s.mouseHeld && s.rollBallId === b.id && s.gripBallId === b.id && !b.punched)
    if (following) {
      b.idleTime = 0
      const previousNx = s.gripNx
      const previousNy = s.gripNy
      const currentAngle = Math.atan2(previousNy, previousNx)
      const facingAngle = Math.atan2(s.p.faceY, s.p.faceX)
      const angleDelta = Math.atan2(Math.sin(facingAngle - currentAngle), Math.cos(facingAngle - currentAngle))
      const nextAngle = pendingThrow ? facingAngle : currentAngle + angleDelta * (1 - Math.exp(-30 * dt))
      s.gripNx = Math.cos(nextAngle)
      s.gripNy = Math.sin(nextAngle)
      const reach = PLAYER_RADIUS + b.size + 5
      const target = {
        x: s.p.x + s.gripNx * reach,
        y: s.p.y + s.gripNy * reach,
        vx: 0,
        vy: 0
      }
      resolveCircleWalls(target, b.size)
      resolveArenaBounds(target, b.size)
      // Never show a ball in her hands on the far side of a blocked turn.
      const clearPath = ballPathClear(oldX, oldY, target.x, target.y, b.size)
      if (pendingThrow && (!clearPath ||
          Math.hypot(target.x - s.p.x - s.gripNx * reach, target.y - s.p.y - s.gripNy * reach) > 2)) {
        s.pendingThrow = null
        b.vx = b.vy = 0
        continue
      }
      if (!clearPath) {
        s.gripNx = previousNx
        s.gripNy = previousNy
        target.x = oldX
        target.y = oldY
        if (!pendingThrow) {
          s.gripGapTime += dt
          if (s.gripGapTime >= 0.18) {
            s.gripBallId = null
            s.rollBallId = null
            s.rollBlocked = true
          }
        }
      } else if (!pendingThrow) {
        s.gripGapTime = 0
      }
      b.x = target.x
      b.y = target.y
      const offsetX = b.x - s.p.x
      const offsetY = b.y - s.p.y
      const distance = Math.hypot(offsetX, offsetY) || 1
      const minimumDistance = PLAYER_RADIUS + b.size + 3
      if (distance < minimumDistance) {
        const correction = minimumDistance - distance
        const nx = offsetX / distance
        const ny = offsetY / distance
        s.p.x -= nx * correction
        s.p.y -= ny * correction
        resolveCircleWalls(s.p, PLAYER_RADIUS)
        resolveArenaBounds(s.p, PLAYER_RADIUS)
        const intoBall = s.p.vx * nx + s.p.vy * ny
        if (intoBall > 0) {
          s.p.vx -= nx * intoBall
          s.p.vy -= ny * intoBall
        }
      }
      b.vx = (b.x - oldX) / dt
      b.vy = (b.y - oldY) / dt
      const travel = Math.hypot(b.x - oldX, b.y - oldY)
      const playerTravel = Math.hypot(s.p.x - s.p.prevX, s.p.y - s.p.prevY)
      b.rolling = !pendingThrow && travel > 0.1 && playerTravel > 0.1
      b.rotation += travel / Math.max(b.size, 1)
      if (b.rolling) {
        // Pause in place, including time already spent on the current drawing.
        const stride = Math.min(playerTravel, travel, PLAYER_MAX_SPEED * dt)
        b.rollMs += stride * 1000 / PLAYER_MAX_SPEED
        s.rollDistance += travel
        useSnow(b, oldX, oldY, b.x, b.y)
      } else {
        b._prevVisualPos = null
      }
      continue
    }
    b._prevVisualPos = null
    const nextX = b.x + b.vx * dt
    const nextY = b.y + b.vy * dt
    const hitLeft = nextX < b.size
    const hitRight = nextX > W - b.size
    const hitTop = nextY < b.size
    const hitBottom = nextY > H - b.size
    const outOfBounds = hitLeft || hitRight || hitTop || hitBottom
    const hitWallObj = s.walls.find(w => circleHitsWall(nextX, nextY, b.size, w))
    const hitsWall = Boolean(hitWallObj)
    if (b.punched && (outOfBounds || hitsWall)) {
      if (!b.mini && (b.bouncesLeft || 0) > 0) {
        if (hitLeft || hitRight) b.vx = -b.vx
        if (hitTop || hitBottom) b.vy = -b.vy
        if (hitWallObj) {
          const qx = Math.max(hitWallObj.x, Math.min(hitWallObj.x + hitWallObj.w, b.x))
          const qy = Math.max(hitWallObj.y, Math.min(hitWallObj.y + hitWallObj.h, b.y))
          const rdx = b.x - qx
          const rdy = b.y - qy
          const rd = Math.hypot(rdx, rdy)
          if (rd > 0.001) {
            const nx = rdx / rd
            const ny = rdy / rd
            const dot = b.vx * nx + b.vy * ny
            if (dot < 0) {
              b.vx -= 2 * dot * nx
              b.vy -= 2 * dot * ny
            }
          } else {
            b.vx = -b.vx
            b.vy = -b.vy
          }
        }
        b.x = Math.max(b.size, Math.min(W - b.size, b.x))
        b.y = Math.max(b.size, Math.min(H - b.size, b.y))
        resolveCircleWalls(b, b.size)
        resolveArenaBounds(b, b.size)
        b.vx *= 1.3
        b.vy *= 1.3
        b.bankMultiplier = (b.bankMultiplier || 1) * 1.3
        b.bouncesLeft--
        playRicochet()
        if (s.env) spawnSnowBurst(s.env, b.x, b.y, 9, 120, 'shatter')
        const bounceAng = Math.atan2(b.vy, b.vx)
        triggerVfx(shaderVfx, { type: 'shield', x: b.x, y: b.y, angle: bounceAng, radius: Math.max(24, b.size * 1.5), color: '#ffe08a', duration: 0.28 })
        triggerVfx(shaderVfx, { type: 'burst', x: b.x, y: b.y, radius: Math.max(24, b.size * 1.45), color: '#ffe08a', count: 9 })
        continue
      }
      breakSet.add(b)
      shatterSet.add(b)
      continue
    }
    b.x = Math.max(b.size, Math.min(W - b.size, nextX))
    b.y = Math.max(b.size, Math.min(H - b.size, nextY))
    if (!b.punched) {
      if (nextX < b.size && b.vx < 0 || nextX > W - b.size && b.vx > 0) b.vx = 0
      if (nextY < b.size && b.vy < 0 || nextY > H - b.size && b.vy > 0) b.vy = 0
    }
    resolveCircleWalls(b, b.size, 0.08)
    resolveArenaBounds(b, b.size, 0.04)

    const dx = b.x - s.p.x
    const dy = b.y - s.p.y
    const dist = Math.hypot(dx, dy)
    const nx = dist > 0.001 ? dx / dist : s.p.faceX
    const ny = dist > 0.001 ? dy / dist : s.p.faceY
    const minDist = PLAYER_RADIUS + b.size
    if (dist < minDist) {
      if (b.punched) {
        breakSet.add(b)
        shatterSet.add(b)
        continue
      }
      const overlap = minDist - dist
      s.p.x = Math.max(PLAYER_RADIUS, Math.min(W - PLAYER_RADIUS, s.p.x - nx * overlap))
      s.p.y = Math.max(PLAYER_RADIUS, Math.min(H - PLAYER_RADIUS, s.p.y - ny * overlap))
      resolveCircleWalls(s.p, PLAYER_RADIUS)
      resolveArenaBounds(s.p, PLAYER_RADIUS)
    }

    const travel = Math.hypot(b.x - oldX, b.y - oldY)
    b.rotation += travel / Math.max(b.size, 1)
    if (b.punched && travel > 0.5 && s.snowField) {
      const c0 = getSnowballGroundContact({ x: oldX, y: oldY }, b.size)
      const c1 = getSnowballGroundContact(b, b.size)
      const groundSnow = snowAt(c1.x, c1.y)
      if (groundSnow < 0.32) {
        carveBareGroundTrail(s.snowField, c0.x, c0.y, c1.x, c1.y, Math.max(5, c1.radius * 0.72), 0.85)
      } else {
        carveSnowPath(s.snowField, c0.x, c0.y, c1.x, c1.y, Math.max(5, c1.radius * 0.72), 0.16)
      }
      if (s.env) {
        b._rollSprayDist = (b._rollSprayDist || 0) + travel
        if (b._rollSprayDist >= 26) {
          b._rollSprayDist = 0
          spawnSnowBurst(s.env, c1.x, c1.y, 2, groundSnow < 0.32 ? 36 : 55, groundSnow < 0.32 ? 'step' : 'roll')
        }
      }
    }
    if ((s.iceTrailStacks || 0) > 0 && b.punched && !b.mini && travel > 0.2) {
      b._icePatchDist = (b._icePatchDist || 0) + travel
      if (b._icePatchDist >= 24) {
        b._icePatchDist = 0
        const dur = 3.5 + s.iceTrailStacks * 1.2
        s.icePatches.push({ x: b.x, y: b.y, r: Math.max(18, b.size * 1.15), time: dur, maxTime: dur })
        if (s.icePatches.length > 48) s.icePatches.shift()
      }
    }
    resolveCircleWalls(b, b.size, 0.04)
    resolveArenaBounds(b, b.size, 0.02)
    const friction = Math.pow(b.punched ? s.shotFriction : b.rolling ? 0.34 : 0.12, dt)
    b.vx *= friction
    b.vy *= friction
    if (Math.hypot(b.vx, b.vy) < 3) { b.vx = 0; b.vy = 0 }
  }

  // Resolve enemy impacts first so a ball crossing an enemy damages it before any other contact removes the ball.
  for (const b of s.balls) {
    if (breakSet.has(b)) continue
    const speed = Math.hypot(b.vx, b.vy)
    for (const e of [...s.enemies]) {
      if (b.hitIds?.has(e)) continue
      const d = Math.hypot(b.x - e.x, b.y - e.y)
      if (d < b.size + e.r) {
        const hit = applyEnemyHit(s, e, b, speed, enemyEnv)
        if (hit.blocked) {
          playShield()
          if (s.env) spawnSnowBurst(s.env, b.x, b.y, 7, 95, 'shatter')
          if (s.gripBallId === b.id) {
            s.gripBallId = null
            s.gripGapTime = 0
          }
          if (s.rollBallId === b.id) s.rollBallId = null
          break
        } else if (b.punched && !b.mini && b.size >= 13 && (b.pierceLeft || 0) > 0) {
          b.pierceLeft--
          if (!b.hitIds) b.hitIds = new Set()
          b.hitIds.add(e)
          const contact = getSnowballGroundContact(b, b.size)
          const aoeRes = applySnowballAoe(s, contact.x, contact.y, b.size, e, enemyEnv)
          for (const h of s.hazards) {
            if (h.kind === 'impact' && !h._snowCratered) h._snowCratered = true
          }
          if ((s.shardsStacks || 0) > 0) {
            const spd = Math.hypot(b.vx, b.vy) || 1
            spawnIcicleVolley(b.x, b.y, b.vx / spd, b.vy / spd, e)
          }
          playImpact(b.size >= 23)
          if (s.env) spawnSnowBurst(s.env, b.x, b.y, 10, 105, b.size >= 23 ? 'heavy_shatter' : 'shatter')
          const pierceSpd = Math.hypot(b.vx, b.vy) || 1
          const pUx = b.vx / pierceSpd
          const pUy = b.vy / pierceSpd
          triggerVfx(shaderVfx, {
            type: 'slash',
            x: b.x,
            y: b.y,
            angle: Math.atan2(pUy, pUx),
            range: Math.max(38, b.size * 1.8),
            halfAngle: 0.62,
            color: '#e8fbff',
            duration: 0.22
          })
          triggerVfx(shaderVfx, {
            type: 'beam',
            x0: b.x - pUx * 24,
            y0: b.y - pUy * 24,
            x1: b.x + pUx * 42,
            y1: b.y + pUy * 42,
            color: '#e8fbff',
            width: Math.max(10, b.size * 0.7),
            duration: 0.2
          })
          triggerVfx(shaderVfx, {
            type: 'burst',
            x: b.x,
            y: b.y,
            radius: Math.max(28, b.size * 1.6, (aoeRes.aoeRadius || 0) * 0.8),
            color: '#9ee4ff',
            count: 10,
            heavy: b.size >= 23
          })
          triggerVfx(shaderVfx, {
            type: 'shockwave',
            x: b.x,
            y: b.y,
            radius: Math.max(b.size * 2.0, aoeRes.aoeRadius || 38),
            color: '#9ee4ff',
            distort: 0.65,
            heavy: b.size >= 23
          })
          continue
        } else {
          breakSet.add(b)
          shatterSet.add(b)
          directHitEnemy.set(b, e)
          break
        }
      }
    }
  }

  // Any contact ends a punched ball, including contact with another ball.
  for (let i = 0; i < s.balls.length; i++) {
    const a = s.balls[i]
    if (breakSet.has(a)) continue
    for (let j = i + 1; j < s.balls.length; j++) {
      const b = s.balls[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d = Math.hypot(dx, dy)
      const min = a.size + b.size
      if (d >= min) continue
      const angle = ((a.id * 37 + b.id * 73) % 360) * Math.PI / 180
      const nx = d > 0.001 ? dx / d : Math.cos(angle)
      const ny = d > 0.001 ? dy / d : Math.sin(angle)
      if (a.punched) { breakSet.add(a); shatterSet.add(a) }
      if (b.punched) { breakSet.add(b); shatterSet.add(b) }
      if (!a.punched && !b.punched) {
        const overlap = min - d
        const aFollowing = s.mouseHeld && s.rollBallId === a.id && s.gripBallId === a.id
        const bFollowing = s.mouseHeld && s.rollBallId === b.id && s.gripBallId === b.id
        if (aFollowing && !bFollowing) {
          b.x += nx * overlap
          b.y += ny * overlap
          b.vx += nx * 36
          b.vy += ny * 36
        } else if (bFollowing && !aFollowing) {
          a.x -= nx * overlap
          a.y -= ny * overlap
          a.vx -= nx * 36
          a.vy -= ny * 36
        } else {
          a.x -= nx * overlap * 0.5
          a.y -= ny * overlap * 0.5
          b.x += nx * overlap * 0.5
          b.y += ny * overlap * 0.5
        }
        const av = a.vx * nx + a.vy * ny
        const bv = b.vx * nx + b.vy * ny
        if (av > bv) {
          a.vx += nx * (bv - av) * 0.35
          a.vy += ny * (bv - av) * 0.35
          b.vx += nx * (av - bv) * 0.35
          b.vy += ny * (av - bv) * 0.35
        }
        resolveCircleWalls(a, a.size)
        resolveCircleWalls(b, b.size)
        resolveArenaBounds(a, a.size)
        resolveArenaBounds(b, b.size)
      }
    }
  }
  // Blizzard Vortex pull for Medium+ rolling/flying snowballs
  if ((s.vortexStacks || 0) > 0) {
    const pullR = 95 + s.vortexStacks * 35
    const pullForce = (145 + s.vortexStacks * 65) * dt
    for (const b of s.balls) {
      if (breakSet.has(b) || b.mini || b.size < 13 || (!b.rolling && !b.punched)) continue
      for (const e of s.enemies) {
        const dx = b.x - e.x
        const dy = b.y - e.y
        const dist = Math.hypot(dx, dy)
        if (dist < pullR && dist > b.size + e.r + 4) {
          const falloff = 1 - dist / pullR
          const kScale = e.boss ? 0.35 : 1
          e.x += (dx / dist) * pullForce * falloff * kScale
          e.y += (dy / dist) * pullForce * falloff * kScale
          resolveCircleWalls(e, e.r)
          resolveArenaBounds(e, e.r)
          if (Math.random() < 0.16 && s.vacuumFlecks.length < 48) {
            s.vacuumFlecks.push({
              x: e.x + (Math.random() - 0.5) * e.r,
              y: e.y + (Math.random() - 0.5) * e.r,
              tx: b.x,
              ty: b.y,
              age: 0,
              duration: 0.26,
              r: 1.7 + Math.random() * 1.2
            })
          }
        }
      }
    }
  }

  for (const b of s.balls) {
    if (breakSet.has(b)) continue
    const moving = b.rolling || Math.hypot(b.vx, b.vy) > 4
    const touchingPlayer = Math.hypot(b.x - s.p.x, b.y - s.p.y) <= b.size + PLAYER_RADIUS + 1
    const touchingEnemy = s.enemies.some(e => Math.hypot(b.x - e.x, b.y - e.y) <= b.size + e.r + 1)
    const touchingBall = s.balls.some(other => other !== b &&
      Math.hypot(b.x - other.x, b.y - other.y) <= b.size + other.size + 1)
    const touchingWall = s.walls.some(w => circleHitsWall(b.x, b.y, b.size + 1, w))
    const touchingArenaEdge = b.x <= b.size + 1 || b.x >= W - b.size - 1 ||
      b.y <= b.size + 1 || b.y >= H - b.size - 1
    if (moving || touchingPlayer || touchingEnemy || touchingBall || touchingWall || touchingArenaEdge) {
      b.idleTime = 0
      b.armedMine = false
    } else {
      b.idleTime += dt
      if ((s.mineStacks || 0) > 0 && !b.punched && !b.mini && b.idleTime > 0.65) {
        b.armedMine = true
        const trigR = b.size + 42 + s.mineStacks * 16
        const triggered = s.enemies.some(e => Math.hypot(b.x - e.x, b.y - e.y) <= trigR + e.r)
        if (triggered) {
          breakSet.add(b)
          shatterSet.add(b)
        }
      } else {
        if (b.idleTime > BALL_IDLE_FADE_DELAY) b.size = Math.max(0.5, b.size * Math.exp(-0.55 * dt))
        if (b.idleTime >= BALL_IDLE_TIMEOUT) breakSet.add(b)
      }
    }
  }
  for (const b of shatterSet) shatterBallEffects(b, directHitEnemy.get(b) || null)
  for (const b of breakSet) removeBall(b)
}

function update(dt) {
  if (s.paused) {
    setRollSound(0, 0)
    return
  }
  const realDt = dt
  if ((s.slowMoTimer || 0) > 0) {
    s.slowMoTimer = Math.max(0, s.slowMoTimer - realDt)
    dt = realDt * 0.35
  }
  if ((s.hintTimer || 0) > 0) {
    s.hintTimer = Math.max(0, s.hintTimer - realDt)
    if (s.hintTimer <= 0 && hint) hint.hidden = true
  }
  s.multiKillTimer = Math.max(0, (s.multiKillTimer || 0) - realDt)
  for (let i = s.popups.length - 1; i >= 0; i--) {
    const pop = s.popups[i]
    pop.age += realDt
    pop.y += pop.vy * realDt
    pop.vy *= Math.exp(-3.8 * realDt)
    if (pop.age >= pop.duration) s.popups.splice(i, 1)
  }
  if (s.env) updateEnvironment(s.env, dt, s.weather)
  updateShaderVfx(shaderVfx, dt)
  s.shake = Math.max(0, (s.shake || 0) - 28 * realDt)
  if (s.mode === 'transition' && s.transition) {
    setRollSound(0, 0)
    const tr = s.transition
    tr.elapsed += realDt
    const t = Math.max(0, Math.min(1, tr.elapsed / tr.duration))
    const ease = t * t * (3 - 2 * t)
    if (s.cam) {
      if (tr.kind === 'opening_in') {
        if (tr.elapsed <= 3.6) {
          s.cam.zoom = 2.35
        } else {
          const outT = Math.max(0, Math.min(1, (tr.elapsed - 3.6) / 1.4))
          const outEase = outT * outT * (3 - 2 * outT)
          s.cam.zoom = 2.35 + (CAMERA_ZOOM - 2.35) * outEase
        }
        if (tr.elapsed >= 1.4 && tr.windBeat < 1) {
          tr.windBeat = 1
          if (s.env) spawnSnowBurst(s.env, s.p.x - 140, s.p.y + 40, 22, 230, 'wind')
          triggerVfx(shaderVfx, { type: 'beam', x: s.p.x - 260, y: s.p.y - 30, x2: s.p.x + 280, y2: s.p.y + 110, color: '#d8f0ff', width: 16 })
        }
        if (tr.elapsed >= 2.9 && !tr.flared) {
          tr.flared = true
          triggerVfx(shaderVfx, { type: 'burst', x: s.p.x, y: s.p.y - 8, radius: 78, color: '#ffb84d', count: 14, heavy: true })
        }
      } else if (tr.kind === 'death_out') {
        s.cam.zoom = CAMERA_ZOOM + (2.45 - CAMERA_ZOOM) * ease
      } else if (tr.kind === 'win_out') {
        s.cam.zoom = 2.25 + (2.05 - 2.25) * ease
        if (t >= 0.34) {
          s.p.y -= 16 * realDt
          s.p.prevY = s.p.y
          tr.stepTimer = (tr.stepTimer || 0) - realDt
          if (tr.stepTimer <= 0 && s.snowField) {
            tr.stepTimer = 0.42
            tr.stepSide = -(tr.stepSide || 1)
            stampFootprint(s.snowField, s.p.x + tr.stepSide * 5, s.p.y + 8, 0, -1, tr.stepSide)
          }
        }
      }
      const c = clampCam(s.p.x, s.p.y, s.cam.zoom)
      s.cam.x = s.cam.prevX = c.x
      s.cam.y = s.cam.prevY = c.y
    }
    if (tr.elapsed >= tr.duration) finishTransition()
    return
  }
  if (s.mode !== 'play') {
    setRollSound(0, 0)
    return
  }
  if (s.hitStop > 0) {
    s.hitStop = Math.max(0, s.hitStop - realDt)
    setRollSound(0, 0)
    return
  }
  if (s.snowField) updateSnowField(s.snowField, dt, s.weather)
  const p = s.p
  p.prevX = p.x
  p.prevY = p.y
  for (const b of s.balls) { b.prevX = b.x; b.prevY = b.y }
  for (const e of s.enemies) { e.prevX = e.x; e.prevY = e.y }
  const keyDx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
  const keyDy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
  const hasTouchMove = Math.hypot(touchState.moveX, touchState.moveY) > 0.08
  const dx = hasTouchMove ? touchState.moveX : keyDx
  const dy = hasTouchMove ? touchState.moveY : keyDy
  const moveX = s.pendingThrow ? 0 : dx
  const moveY = s.pendingThrow ? 0 : dy
  const moveMag = Math.hypot(moveX, moveY)
  const len = moveMag > 1 ? moveMag : 1
  const activeBall = s.mouseHeld && s.gripBallId === s.rollBallId
    ? s.balls.find(b => b.id === s.rollBallId && !b.punched)
    : null
  s.throwBurstTimer = Math.max(0, (s.throwBurstTimer || 0) - dt)
  const burstMult = s.throwBurstTimer > 0 ? 1.32 : 1
  const baseScale = (1 + (s.baseSpeedBonus || 0)) * burstMult
  const speedScale = activeBall
    ? Math.max(0.58, Math.pow(activeBall.size / 5, -0.25)) * (1 + s.playerSpeedBonus) * baseScale
    : baseScale
  const maxSpeed = PLAYER_MAX_SPEED * speedScale
  const targetVx = moveMag > 0.01 ? moveX / len * maxSpeed : 0
  const targetVy = moveMag > 0.01 ? moveY / len * maxSpeed : 0
  const acceleration = moveMag > 0.01 ? PLAYER_ACCEL : PLAYER_BRAKE
  p.vx = approach(p.vx, targetVx, acceleration * dt)
  p.vy = approach(p.vy, targetVy, acceleration * dt)
  const currentSpeed = Math.hypot(p.vx, p.vy)
  if (currentSpeed > maxSpeed) {
    p.vx *= maxSpeed / currentSpeed
    p.vy *= maxSpeed / currentSpeed
  }
  const oldX = p.x
  const oldY = p.y
  p.x += p.vx * dt
  p.y += p.vy * dt
  resolveCircleWalls(p, PLAYER_RADIUS)
  resolveArenaBounds(p, PLAYER_RADIUS)
  if (s.recovery) {
    s.recovery.elapsed += dt * 1000
    if (s.recovery.elapsed >= s.recovery.duration) s.recovery = null
  }
  if (s.pendingThrow) {
    const pending = s.pendingThrow
    if (!pending.isTouch) {
      const cdx = s.cursorX - p.x
      const cdy = s.cursorY - p.y
      const cd = Math.hypot(cdx, cdy)
      if (cd > 1) {
        pending.dirX = cdx / cd
        pending.dirY = cdy / cd
        const pb = s.balls.find(ball => ball.id === pending.ballId)
        if (pb) {
          const updated = makeThrow(pb, pending.dirX, pending.dirY)
          pending.row = updated.row
          pending.flipX = updated.flipX
        }
      }
    }
    const currentAngle = Math.atan2(p.faceY, p.faceX)
    const targetAngle = Math.atan2(pending.dirY, pending.dirX)
    const angleDelta = Math.atan2(Math.sin(targetAngle - currentAngle), Math.cos(targetAngle - currentAngle))
    const turnAmount = Math.min(Math.abs(angleDelta), THROW_TURN_RATE * dt)
    const nextAngle = currentAngle + Math.sign(angleDelta) * turnAmount
    p.faceX = Math.cos(nextAngle)
    p.faceY = Math.sin(nextAngle)
    if (Math.abs(angleDelta) <= turnAmount + 0.001) {
      p.faceX = pending.dirX
      p.faceY = pending.dirY
      pending.elapsed = pending.elapsed < 0 ? 0 : pending.elapsed + dt * 1000
    }
  } else if ((moveX || moveY) && !s.recovery) {
    const faceLen = Math.hypot(moveX, moveY) || 1
    p.faceX = moveX / faceLen
    p.faceY = moveY / faceLen
  }
  const playerMove = Math.hypot(p.x - oldX, p.y - oldY)
  const walking = playerMove > 0.1
  if (p.walking !== walking) p.poseMs = 0
  p.walking = walking
  p.poseMs += walking ? playerMove * 1000 / PLAYER_MAX_SPEED : dt * 1000
  if (playerMove > 0.05 && s.snowField) {
    p.stepDist = (p.stepDist || 0) + playerMove
    if (p.stepDist >= 16) {
      p.stepDist -= 16
      const side = (p.stepSide = -(p.stepSide || 1))
      const dirX = (p.x - oldX) / playerMove
      const dirY = (p.y - oldY) / playerMove
      const footX = p.x - dirY * side * 3.5
      const footY = p.y + 10 + dirX * side * 2.5
      stampFootprint(s.snowField, footX, footY, 4.5, 0.22)
      if (s.env && side > 0) spawnSnowBurst(s.env, footX, footY, 1, 24, 'step')
    }
  }
  if (s.mouseHeld && !s.rollBlocked && s.rollBallId == null && playerMove > 0.25) {
    const nearby = closestTouchableBall(4)
    if (nearby) gripBall(nearby)
    else if (!s.rollSpawned) {
      const spawnX = p.x + p.faceX * 16
      const spawnY = p.y + p.faceY * 16
      if (snowAt(spawnX, spawnY) >= 0.42) {
        s.rollSpawned = true
        spawnBall()
      } else if ((s.scrapeHintTimer || 0) <= 0) {
        s.scrapeHintTimer = 0.45
        if (s.env) spawnSnowBurst(s.env, spawnX, spawnY, 2, 32, 'step')
      }
    }
  }
  s.scrapeHintTimer = Math.max(0, (s.scrapeHintTimer || 0) - dt)
  p.inv = Math.max(0, p.inv - dt)

  // Smooth zoomed-in follow camera with subtle cursor look-ahead
  if (s.cam) {
    s.cam.prevX = s.cam.x
    s.cam.prevY = s.cam.y
    if (!touchState.aimActive) {
      const wc = screenToWorld(s.pointerScreenX ?? W / 2, s.pointerScreenY ?? H / 2, s.cam)
      s.cursorX = wc.x
      s.cursorY = wc.y
    }
    const lookDx = s.cursorX - p.x
    const lookDy = s.cursorY - p.y
    const lookD = Math.hypot(lookDx, lookDy) || 1
    const lookAmt = Math.min(28, lookD * 0.14)
    const target = clampCam(p.x + (lookDx / lookD) * lookAmt, p.y + (lookDy / lookD) * lookAmt, s.cam.zoom)
    const follow = 1 - Math.exp(-7.5 * dt)
    s.cam.x += (target.x - s.cam.x) * follow
    s.cam.y += (target.y - s.cam.y) * follow
    if (!touchState.aimActive) {
      const wc = screenToWorld(s.pointerScreenX ?? W / 2, s.pointerScreenY ?? H / 2, s.cam)
      s.cursorX = wc.x
      s.cursorY = wc.y
    }
  }

  stepEnemies(s, dt, enemyEnv)
  stampEnemyFootprints()
  processImpactCraters()
  if (s.mode !== 'play') return
  updateHazards(s, dt, enemyEnv)
  processImpactCraters()
  if (s.mode !== 'play') return
  if ((s.dashTrailTimer || 0) > 0) {
    s.dashTrailTimer = Math.max(0, s.dashTrailTimer - dt)
    if (s.env && Math.random() < 0.65) spawnSnowBurst(s.env, p.x, p.y + 10, 2, 34, 'step')
  }
  for (let i = s.vacuumFlecks.length - 1; i >= 0; i--) {
    const vf = s.vacuumFlecks[i]
    vf.age += dt
    if (vf.age >= vf.duration) s.vacuumFlecks.splice(i, 1)
  }
  const killsBeforeBalls = s.kills
  updateBalls(dt, s.mouseHeld)
  if (s.kills > killsBeforeBalls) {
    recordKills(s.kills - killsBeforeBalls, s.p.x, s.p.y - 16)
  }
  // Update Permafrost Wake ice patches & apply chill to enemies
  for (let i = s.icePatches.length - 1; i >= 0; i--) {
    const patch = s.icePatches[i]
    patch.time -= dt
    if (patch.time <= 0) {
      s.icePatches.splice(i, 1)
      continue
    }
    for (const e of s.enemies) {
      if (Math.hypot(e.x - patch.x, e.y - patch.y) <= patch.r + e.r * 0.6) {
        e.chillTimer = Math.max(e.chillTimer || 0, 0.6)
        if (s.env && Math.random() < 0.12) spawnSnowBurst(s.env, e.x, e.y + e.r * 0.4, 1, 26, 'step')
      }
    }
  }
  // Update player Icicle Volley shards
  for (let i = s.playerShards.length - 1; i >= 0; i--) {
    const sh = s.playerShards[i]
    sh.life -= dt
    sh.x += sh.vx * dt
    sh.y += sh.vy * dt
    const out = sh.x < 0 || sh.x > W || sh.y < 0 || sh.y > H || s.walls.some(w => circleHitsWall(sh.x, sh.y, sh.r, w))
    if (sh.life <= 0 || out) {
      s.playerShards.splice(i, 1)
      continue
    }
    for (const e of [...s.enemies]) {
      if (sh.hitIds.has(e)) continue
      if (Math.hypot(sh.x - e.x, sh.y - e.y) <= sh.r + e.r) {
        sh.hitIds.add(e)
        const chillMult = (e.chillTimer || 0) > 0 ? 1.5 : 1
        const shardDmg = Math.round(sh.dmg * chillMult)
        e.hp -= shardDmg
        e.flash = 0.14
        addPopup(e.x, e.y - e.r, String(shardDmg), chillMult > 1 ? '#ffe28a' : '#b8eeff', 0.92)
        if (s.env) spawnSnowBurst(s.env, sh.x, sh.y, 4, 70, 'shatter')
        triggerVfx(shaderVfx, { type: 'burst', x: sh.x, y: sh.y, radius: 22, color: '#9cf0ff', count: 6, duration: 0.22 })
        if (e.hp <= 0) {
          s.enemies = s.enemies.filter(enemy => enemy !== e)
          s.kills++
          recordKills(1, e.x, e.y - e.r)
          triggerVfx(shaderVfx, { type: 'burst', x: e.x, y: e.y, radius: e.r + 28, color: '#a8ecff', count: 10 })
        }
      }
    }
  }
  const rollingBall = s.balls.find(b => b.id === s.rollBallId && b.rolling && !b.punched)
  if (rollingBall) {
    const intensity = Math.min(1, playerMove / Math.max(0.1, PLAYER_MAX_SPEED * dt))
    const sizeRatio = Math.max(0, Math.min(1, (rollingBall.size - 5) / (MAX_BALL_SIZE - 5)))
    setRollSound(intensity, sizeRatio)
  } else {
    setRollSound(0, 0)
  }
  if (touchState.aimActive) {
    const aimMag = Math.hypot(touchState.aimDx, touchState.aimDy)
    const dirX = aimMag > 0.12 ? touchState.aimDx / aimMag : p.faceX
    const dirY = aimMag > 0.12 ? touchState.aimDy / aimMag : p.faceY
    s.cursorX = p.x + dirX * 160
    s.cursorY = p.y + dirY * 160
  }
  if (s.pendingThrow && s.pendingThrow.elapsed >= s.pendingThrow.releaseMs) {
    releaseProjectile(s.pendingThrow)
  }
  if (!s.enemies.length) {
    if (!s.waveClearStarted) {
      s.waveClearStarted = true
      s.waveClearDelay = s.wasBossWave ? 1.8 : 1.15
      if (s.wasBossWave) s.slowMoTimer = 0.55
      playWaveClear(s.wasBossWave)
    } else {
      s.waveClearDelay -= realDt
      if (s.waveClearDelay <= 0) {
        s.waveClearStarted = false
        s.waveClearDelay = 0
        s.slowMoTimer = 0
        s.hazards = []
        if (s.wave >= TOTAL_WAVES) {
          startTransition('win_out', 5.0, () => {
            startCutscene('victory', () => {
              if (!s) return
              finish('won', 'Her wick still burns!', `All ${TOTAL_WAVES} waves cleared · ${s.kills} foes defeated · ${s.shotsFired} throws`, 'Play again')
            })
          })
        } else {
          finish('upgrade', `Wave ${s.wave} Clear`, '', 'Choose upgrade')
        }
      }
    }
  }
  hud()
}

function renderPosition(body, alpha) {
  const prevX = body.prevX ?? body.x
  const prevY = body.prevY ?? body.y
  return { x: prevX + (body.x - prevX) * alpha, y: prevY + (body.y - prevY) * alpha }
}

function drawBall(b, position, candlePos) {
  if (b.armedMine) {
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.008)
    ctx.save()
    ctx.strokeStyle = `rgba(125, 224, 255, ${(0.38 + pulse * 0.34).toFixed(2)})`
    ctx.lineWidth = 2
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.arc(position.x, position.y + b.size * 0.25, b.size + 6 + pulse * 3, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()
  }
  if (s.gripBallId === b.id && s.mouseHeld) {
    ctx.save()
    ctx.strokeStyle = 'rgba(74, 138, 166, 0.38)'
    ctx.lineWidth = 1.75
    ctx.beginPath()
    ctx.arc(position.x, position.y, b.size + 3, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
  drawSnowball(ctx, b, position, s.weather, candlePos)
}

function drawEnemy(ctx, e, pos, alpha) {
  if (!drawEnemySprite(ctx, e, pos)) {
    drawEnemyFallback(ctx, e, pos, alpha)
  }
}

function drawAimGuide(ctx, playerPosition, pose) {
  if (s.mode !== 'play' || s.paused) return
  const heldBall = s.balls.find(b => b.id === (s.pendingThrow?.ballId ?? s.rollBallId) && !b.punched)
  const holding = Boolean(heldBall || s.mouseHeld || touchState.aimActive)
  let originX = playerPosition.x
  let originY = playerPosition.y + 4
  if (heldBall && pose && (pose.rollId === heldBall.id || (s.pendingThrow?.ballId === heldBall.id && pose.kind))) {
    const contact = ballContact(pose, heldBall.size)
    originX = playerPosition.x + contact.x
    originY = playerPosition.y + contact.y
  }
  const dx = s.cursorX - originX
  const dy = s.cursorY - originY
  const dist = Math.hypot(dx, dy)
  const startOffset = heldBall ? heldBall.size + 4 : 16
  const maxLen = holding ? 150 : 125
  const endDist = Math.min(dist, startOffset + maxLen)
  if (endDist <= startOffset + 6) return

  const ux = dx / dist
  const uy = dy / dist
  const ax = originX + ux * startOffset
  const ay = originY + uy * startOffset
  const bx = originX + ux * endDist
  const by = originY + uy * endDist

  ctx.save()
  ctx.lineCap = 'round'

  const shadowGrad = ctx.createLinearGradient(ax, ay, bx, by)
  shadowGrad.addColorStop(0, 'rgba(39, 29, 48, 0.04)')
  shadowGrad.addColorStop(0.28, holding ? 'rgba(39, 29, 48, 0.34)' : 'rgba(39, 29, 48, 0.22)')
  shadowGrad.addColorStop(1, 'rgba(39, 29, 48, 0)')
  ctx.strokeStyle = shadowGrad
  ctx.lineWidth = holding ? 3.4 : 2.6
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx, by)
  ctx.stroke()

  const lineGrad = ctx.createLinearGradient(ax, ay, bx, by)
  lineGrad.addColorStop(0, 'rgba(244, 251, 255, 0.08)')
  lineGrad.addColorStop(0.26, holding ? 'rgba(230, 247, 255, 0.78)' : 'rgba(230, 247, 255, 0.55)')
  lineGrad.addColorStop(1, 'rgba(180, 232, 255, 0)')
  ctx.strokeStyle = lineGrad
  ctx.lineWidth = holding ? 2.0 : 1.6
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx, by)
  ctx.stroke()

  ctx.restore()
}

function draw(alpha = 1) {
  ctx.clearRect(0, 0, W, H)
  const drawAlpha = (s.mode === 'play' && !s.paused) ? alpha : 1
  const p = s.p
  const playerPosition = renderPosition(p, drawAlpha)
  const camZoom = s.cam ? s.cam.zoom : 1
  const camX = s.cam ? ((s.cam.prevX ?? s.cam.x) + (s.cam.x - (s.cam.prevX ?? s.cam.x)) * drawAlpha) : W * 0.5
  const camY = s.cam ? ((s.cam.prevY ?? s.cam.y) + (s.cam.y - (s.cam.prevY ?? s.cam.y)) * drawAlpha) : H * 0.5
  const shakeMag = (s.mode === 'play' && !s.paused) ? (s.shake || 0) : 0
  const shakeX = shakeMag > 0.1 ? (Math.sin(performance.now() * 0.085) * shakeMag) : 0
  const shakeY = shakeMag > 0.1 ? (Math.cos(performance.now() * 0.113) * shakeMag * 0.8) : 0

  ctx.save()
  ctx.translate(W * 0.5 + shakeX, H * 0.5 + shakeY)
  ctx.scale(camZoom, camZoom)
  ctx.translate(-camX, -camY)

  // 1) 3D-shaded snow heightfield
  if (s.snowField) {
    drawSnowField(ctx, s.snowField)
  } else {
    ctx.fillStyle = '#e2f1f8'
    ctx.fillRect(0, 0, W, H)
  }

  // 2) Courtyard backdrop, warm candle glow, Permafrost ice patches, and angled wall shadows
  if (s.env) {
    drawEnvironmentBackdrop(ctx, s.env)
    drawCandleGlow(ctx, playerPosition, p.hp, Math.max(1, s.maxHp || 5), s.env.time)
  }
  if (s.icePatches.length) {
    const nowSec = performance.now() * 0.001
    ctx.save()
    for (const patch of s.icePatches) {
      const fade = Math.min(1, patch.time / Math.min(1, patch.maxTime))
      const grad = ctx.createRadialGradient(patch.x, patch.y, patch.r * 0.12, patch.x, patch.y, patch.r)
      grad.addColorStop(0, `rgba(155, 232, 255, ${(0.38 * fade).toFixed(3)})`)
      grad.addColorStop(0.68, `rgba(98, 192, 238, ${(0.24 * fade).toFixed(3)})`)
      grad.addColorStop(1, 'rgba(98, 192, 238, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.ellipse(patch.x, patch.y, patch.r, patch.r * 0.78, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = `rgba(225, 249, 255, ${(0.48 * fade).toFixed(3)})`
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.ellipse(patch.x, patch.y, patch.r * 0.72, patch.r * 0.54, 0, 0, Math.PI * 2)
      ctx.stroke()
      // Crystalline micro-glints on frozen slick
      const glint = 0.45 + 0.55 * Math.sin(nowSec * 5.2 + patch.x * 0.17)
      ctx.fillStyle = `rgba(244, 253, 255, ${(0.65 * fade * glint).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(patch.x + patch.r * 0.28, patch.y - patch.r * 0.18, 1.8, 0, Math.PI * 2)
      ctx.arc(patch.x - patch.r * 0.34, patch.y + patch.r * 0.12, 1.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
  for (const w of s.walls) {
    drawWallShadow(ctx, w)
  }

  // 3) Combat telegraphs (always crisp and unobstructed on the snow)
  drawEnemyWarnings(ctx, s)

  // 3b) Player aim guide & reticle grounded on the snow
  const pose = playerPose(s)
  drawAimGuide(ctx, playerPosition, pose)

  // 4) Y-sorted 2.5D walls, upright props, enemies, Candle Girl (with held/throwing ball), and free snowballs
  const playerBehindBalls = []
  const playerFrontBalls = []
  const renderables = []
  const focusPoints = [{ x: playerPosition.x, y: playerPosition.y }]
  const enemyShaderList = []
  const bigBalls = []
  const mines = []

  for (const w of s.walls) {
    renderables.push({
      sortY: w.y + w.h,
      order: 0,
      draw: () => drawWallBody(ctx, w, s.env)
    })
  }

  for (const e of s.enemies) {
    const enemyPosition = renderPosition(e, drawAlpha)
    focusPoints.push({ x: enemyPosition.x, y: enemyPosition.y })
    enemyShaderList.push({
      x: enemyPosition.x,
      y: enemyPosition.y,
      vx: e.vxRender ?? e.vx ?? 0,
      vy: e.vyRender ?? e.vy ?? 0,
      r: e.r,
      boss: Boolean(e.boss),
      charging: e.activeAction?.kind === 'charge',
      leaping: e.activeAction?.kind === 'leap'
    })
    renderables.push({
      sortY: enemyPosition.y + e.r * 0.72,
      order: 1,
      draw: () => drawEnemy(ctx, e, enemyPosition, drawAlpha)
    })
  }

  if (s.env) {
    setEnvironmentFocusPoints(s.env, focusPoints)
    const envProps = getEnvironmentProps(s.env)
    for (let i = 0; i < envProps.length; i++) {
      const prop = envProps[i]
      renderables.push({
        sortY: prop.sortY,
        order: 0,
        draw: () => prop.draw(ctx, focusPoints)
      })
    }
  }

  for (const b of s.balls) {
    const pos = renderPosition(b, drawAlpha)
    if (pose.rollId === b.id) {
      const contact = ballContact(pose, b.size)
      pos.x = playerPosition.x + contact.x
      pos.y = playerPosition.y + contact.y
      if (pose.row > 2) playerBehindBalls.push([b, pos])
      else playerFrontBalls.push([b, pos])
    } else if (s.pendingThrow?.ballId === b.id && pose.kind) {
      const contact = ballContact(pose, b.size)
      pos.x = playerPosition.x + contact.x
      pos.y = playerPosition.y + contact.y
      const overhead = pose.kind === 'medium' && pose.frame === 2
      const backswing = pose.kind === 'light' && pose.frame === 1
      const behind = pose.row > 2 && !overhead && !backswing
      if (behind) playerBehindBalls.push([b, pos])
      else playerFrontBalls.push([b, pos])
    } else {
      if (b.launch) {
        const age = Math.max(0, b.launch.age - (1 - alpha) * FIXED_STEP * 1000)
        const weight = Math.max(0, 1 - age / b.launch.duration)
        pos.x += b.launch.dx * weight
        pos.y += b.launch.dy * weight
      }
      renderables.push({
        sortY: pos.y + b.size * 0.65,
        order: 2,
        draw: () => drawBall(b, pos, playerPosition)
      })
    }
    const hasVortex = (s.vortexStacks || 0) > 0 && !b.mini && b.size >= 13 && (b.rolling || b.punched)
    const isBounced = (b.bankMultiplier || 1) > 1.05
    if (b.size >= 22 || hasVortex || isBounced) {
      bigBalls.push({
        x: pos.x,
        y: pos.y,
        vx: b.vx,
        vy: b.vy,
        radius: b.size,
        rolling: Boolean(b.rolling),
        punched: Boolean(b.punched),
        vortexRadius: hasVortex ? 95 + s.vortexStacks * 35 : 0,
        upgradeVortex: hasVortex,
        color: isBounced ? '#ffe08a' : undefined
      })
    }
    if (b.armedMine) {
      mines.push({
        x: pos.x,
        y: pos.y + b.size * 0.22,
        r: b.size + 42 + (s.mineStacks || 1) * 16,
        pulse: 0.5 + 0.5 * Math.sin(performance.now() * 0.007 + b.id),
        color: '#64e5ff'
      })
    }
  }

  renderables.push({
    sortY: playerPosition.y + PLAYER_RADIUS,
    order: 2,
    draw: () => {
      for (const [ball, pos] of playerBehindBalls) drawBall(ball, pos, playerPosition)
      if (s.mode === 'transition' && s.transition) {
        const progress = Math.max(0, Math.min(1, s.transition.elapsed / s.transition.duration))
        drawCandleCutscene(ctx, s.transition.kind, progress, playerPosition)
      } else {
        drawCandle(ctx, pose, playerPosition, p.inv > 0)
      }
      for (const [ball, pos] of playerFrontBalls) drawBall(ball, pos, playerPosition)
    }
  })

  renderables.sort((a, b) => (a.sortY - b.sortY) || (a.order - b.order))
  for (const item of renderables) item.draw()

  // 5) Active hazards, player icicle shards & impact rings
  drawHazards(ctx, s, drawAlpha)
  if (s.playerShards.length) {
    ctx.save()
    for (const sh of s.playerShards) {
      const ang = Math.atan2(sh.vy, sh.vx)
      ctx.save()
      ctx.translate(sh.x, sh.y)
      ctx.rotate(ang)
      ctx.fillStyle = '#dff8ff'
      ctx.strokeStyle = '#2c4c70'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(10, 0)
      ctx.lineTo(-4, 3.6)
      ctx.lineTo(-8, 0)
      ctx.lineTo(-4, -3.6)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
    ctx.restore()
  }
  if (s.vacuumFlecks.length) {
    ctx.save()
    ctx.lineCap = 'round'
    for (const vf of s.vacuumFlecks) {
      const u = Math.min(1, vf.age / vf.duration)
      const ease = u * u
      const cx = vf.x + (vf.tx - vf.x) * ease
      const cy = vf.y + (vf.ty - vf.y) * ease
      const px = vf.x + (vf.tx - vf.x) * Math.max(0, ease - 0.25)
      const py = vf.y + (vf.ty - vf.y) * Math.max(0, ease - 0.25)
      ctx.globalAlpha = (1 - u) * 0.85
      ctx.strokeStyle = '#dff8ff'
      ctx.lineWidth = vf.r
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(cx, cy)
      ctx.stroke()
    }
    ctx.restore()
  }
  if (s.popups.length) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (const pop of s.popups) {
      const t = Math.min(1, pop.age / pop.duration)
      const alpha = t < 0.16 ? t / 0.16 : 1 - Math.pow((t - 0.16) / 0.84, 1.8)
      const bounce = t < 0.14 ? 0.78 + (t / 0.14) * 0.34 : 1.12 - Math.min(0.12, (t - 0.14) * 0.6)
      const fontSize = Math.round(13 * pop.scale * bounce)
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
      ctx.font = `900 ${fontSize}px ui-rounded, "Trebuchet MS", system-ui, sans-serif`
      ctx.strokeStyle = '#241a30'
      ctx.lineWidth = Math.max(2.6, fontSize * 0.24)
      ctx.strokeText(pop.text, pop.x, pop.y)
      ctx.fillStyle = pop.color
      ctx.fillText(pop.text, pop.x, pop.y)
    }
    ctx.restore()
  }

  // 6) Foreground atmosphere (snow spray, parallax falling snow, pine boughs, lanterns, vignette)
  if (s.env) {
    drawEnvironmentForeground(ctx, s.env)
  }

  ctx.restore()

  // 7) Boss health bar always on top
  drawBossBar(ctx, s, W, H)

  // 8) WebGL post-processing + dynamic lighting + GPU SDF VFX compositor
  const time = s.env ? s.env.time : performance.now() * 0.001
  const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, s.maxHp || 5)))
  const flameFlicker = 0.92 + 0.08 * Math.sin(time * 11.4) + 0.05 * Math.sin(time * 23.1)
  const lights = [
    {
      x: playerPosition.x,
      y: playerPosition.y - 10,
      radius: (145 + 32 * hpRatio) * flameFlicker,
      color: [1.0, 0.74, 0.36],
      intensity: (0.48 + 0.42 * hpRatio) * flameFlicker
    }
  ]
  if (s.env) {
    const envLights = getEnvironmentLights(s.env)
    for (let i = 0; i < envLights.length; i++) lights.push(envLights[i])
  }

  const projectiles = []
  let extraLights = 0
  for (const b of s.balls) {
    if (!b.punched) continue
    const pos = renderPosition(b, drawAlpha)
    const isBounced = (b.bankMultiplier || 1) > 1.05
    projectiles.push({
      x: pos.x,
      y: pos.y,
      vx: b.vx,
      vy: b.vy,
      radius: Math.max(6, b.size * 0.8),
      color: b.mini ? '#9cf0ff' : isBounced ? '#ffe08a' : '#d8f4ff'
    })
    if (extraLights < 3) {
      extraLights++
      lights.push({
        x: pos.x,
        y: pos.y,
        radius: 56 + b.size * 1.1,
        color: isBounced ? [1.0, 0.86, 0.54] : [0.78, 0.92, 1.0],
        intensity: isBounced ? 0.45 : 0.34
      })
    }
  }
  for (const h of s.hazards) {
    if (h.kind === 'shot') {
      projectiles.push({
        x: h.x,
        y: h.y,
        vx: h.vx,
        vy: h.vy,
        radius: Math.max(5, h.r * 1.15),
        color: '#7fd8ff'
      })
      if (extraLights < 4) {
        extraLights++
        lights.push({
          x: h.x,
          y: h.y,
          radius: 48,
          color: [0.50, 0.85, 1.0],
          intensity: 0.30
        })
      }
    }
  }

  const shards = s.playerShards.map(sh => ({
    x: sh.x,
    y: sh.y,
    vx: sh.vx,
    vy: sh.vy,
    r: sh.r,
    color: '#9cf0ff'
  }))

  renderShaderVfx(shaderVfx, {
    time,
    weatherId: s.weather ? s.weather.id : 'powderfall',
    hpRatio,
    candlePos: { x: playerPosition.x, y: playerPosition.y - 8 },
    camera: { x: camX - shakeX / camZoom, y: camY - shakeY / camZoom, zoom: camZoom },
    lights,
    projectiles,
    bigBalls,
    mines,
    shards,
    enemies: enemyShaderList
  })

  if (s.mode === 'transition' && s.transition) {
    const tr = s.transition
    ctx.save()
    if (tr.kind === 'opening_in') {
      const a = Math.max(0, 1 - tr.elapsed / 0.85)
      if (a > 0) {
        ctx.fillStyle = `rgba(11, 22, 48, ${a.toFixed(3)})`
        ctx.fillRect(0, 0, W, H)
      }
    } else if (tr.kind === 'death_out') {
      const a = Math.max(0, Math.min(1, (tr.elapsed - (tr.duration - 1.1)) / 1.1))
      if (a > 0) {
        ctx.fillStyle = `rgba(11, 18, 42, ${a.toFixed(3)})`
        ctx.fillRect(0, 0, W, H)
      }
    } else if (tr.kind === 'win_out') {
      const a = Math.max(0, Math.min(0.92, ((tr.elapsed - (tr.duration - 1.2)) / 1.2) * 0.92))
      if (a > 0) {
        ctx.fillStyle = `rgba(255, 226, 158, ${a.toFixed(3)})`
        ctx.fillRect(0, 0, W, H)
      }
    }
    ctx.restore()
  }
}

function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0)
  last = t
  accumulator += dt
  let steps = 0
  while (accumulator >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
    update(FIXED_STEP)
    accumulator -= FIXED_STEP
    steps++
  }
  if (steps === MAX_STEPS_PER_FRAME && accumulator >= FIXED_STEP) accumulator %= FIXED_STEP
  renderAlpha = accumulator / FIXED_STEP
  draw(renderAlpha)
  requestAnimationFrame(frame)
}

canvas.addEventListener('pointermove', e => {
  if (!s || e.pointerType === 'touch' || touchState.aimActive) return
  const point = pointerPosition(e)
  s.cursorX = point.x
  s.cursorY = point.y
})

canvas.addEventListener('pointerdown', e => {
  unlockAudio()
  if (e.pointerType === 'touch') {
    enableTouchUi()
    return
  }
  if (e.button !== 0 || s.mode !== 'play' || s.paused || s.mouseHeld || s.pendingThrow) return
  e.preventDefault()
  s.recovery = null
  const point = pointerPosition(e)
  s.mouseHeld = true
  s.rollSpawned = false
  s.rollBlocked = false
  s.rollPointerId = e.pointerId
  s.cursorX = point.x
  s.cursorY = point.y
  try { canvas.setPointerCapture(e.pointerId) } catch {}
  const nearby = closestTouchableBall(8)
  if (nearby) gripBall(nearby)
})

window.addEventListener('pointerup', e => {
  if (e.pointerId === touchState.aimPointerId) return
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  const point = pointerPosition(e)
  s.cursorX = point.x
  s.cursorY = point.y
  releaseRoll(point.x, point.y)
})

window.addEventListener('pointercancel', e => {
  if (e.pointerId === touchState.aimPointerId) return
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  cancelRoll()
})

canvas.addEventListener('lostpointercapture', e => {
  if (e.pointerId === touchState.aimPointerId) return
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  cancelRoll()
})

// Top-right Mute & Fullscreen buttons
syncMuteUi()
syncFullscreenUi()

if (muteBtn) {
  muteBtn.addEventListener('click', e => {
    e.stopPropagation()
    toggleMute()
    syncMuteUi()
  })
}

if (titleStartBtn) {
  titleStartBtn.addEventListener('click', () => {
    unlockAudio()
    begin()
  })
}

if (pauseBtn) {
  pauseBtn.addEventListener('click', e => {
    e.stopPropagation()
    unlockAudio()
    if (s && s.mode === 'play') setPaused(!s.paused)
  })
}

if (resumeBtn) {
  resumeBtn.addEventListener('click', () => {
    unlockAudio()
    setPaused(false)
  })
}

if (restartBtn) {
  restartBtn.addEventListener('click', () => {
    unlockAudio()
    const replaySeed = s ? s.seed : null
    setPaused(false)
    reset(replaySeed)
    begin()
  })
}

if (pauseMuteBtn) {
  pauseMuteBtn.addEventListener('click', () => {
    toggleMute()
    syncMuteUi()
  })
}

if (quitTitleBtn) {
  quitTitleBtn.addEventListener('click', () => {
    unlockAudio()
    setPaused(false)
    if (pauseOverlay) pauseOverlay.hidden = true
    setRollSound(0, 0)
    reset()
    startBgm(false)
    syncTitleUi()
  })
}

const handleVolumeInput = e => {
  unlockAudio()
  const next = Number(e.target.value) / 100
  setVolume(next)
  syncMuteUi()
}
if (titleVolumeInput) titleVolumeInput.addEventListener('input', handleVolumeInput)
if (pauseVolumeInput) pauseVolumeInput.addEventListener('input', handleVolumeInput)

if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', e => {
    e.stopPropagation()
    unlockAudio()
    const root = document.documentElement
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement
    if (!fsEl) {
      const req = root.requestFullscreen || root.webkitRequestFullscreen
      if (req) Promise.resolve(req.call(root)).catch(() => {})
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen
      if (exit) Promise.resolve(exit.call(document)).catch(() => {})
    }
  })
}

document.addEventListener('fullscreenchange', syncFullscreenUi)
document.addEventListener('webkitfullscreenchange', syncFullscreenUi)

// Multi-touch virtual controls (left move joystick + right roll & aim-throw pad)
window.addEventListener('touchstart', enableTouchUi, { passive: true, once: true })

function updateTouchStick(clientX, clientY, baseEl, knobEl, maxRadius = 42) {
  if (!baseEl) return { nx: 0, ny: 0 }
  const rect = baseEl.getBoundingClientRect()
  const cx = rect.left + rect.width * 0.5
  const cy = rect.top + rect.height * 0.5
  const dx = clientX - cx
  const dy = clientY - cy
  const dist = Math.hypot(dx, dy)
  const clamped = Math.min(maxRadius, dist)
  const angle = Math.atan2(dy, dx)
  const kx = dist > 0.001 ? Math.cos(angle) * clamped : 0
  const ky = dist > 0.001 ? Math.sin(angle) * clamped : 0
  if (knobEl) knobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`
  return { nx: kx / maxRadius, ny: ky / maxRadius }
}

if (touchMoveZone) {
  const endMoveStick = e => {
    if (e.pointerId !== touchState.movePointerId) return
    touchState.movePointerId = null
    touchState.moveX = 0
    touchState.moveY = 0
    if (touchMoveKnob) touchMoveKnob.style.transform = ''
    touchMoveZone.classList.remove('is-active')
    touchMoveBase?.classList.remove('is-active')
  }
  touchMoveZone.addEventListener('pointerdown', e => {
    unlockAudio()
    enableTouchUi()
    if (touchState.movePointerId != null) return
    e.preventDefault()
    e.stopPropagation()
    touchState.movePointerId = e.pointerId
    try { touchMoveZone.setPointerCapture(e.pointerId) } catch {}
    touchMoveZone.classList.add('is-active')
    touchMoveBase?.classList.add('is-active')
    const { nx, ny } = updateTouchStick(e.clientX, e.clientY, touchMoveBase, touchMoveKnob)
    touchState.moveX = nx
    touchState.moveY = ny
  })
  touchMoveZone.addEventListener('pointermove', e => {
    if (e.pointerId !== touchState.movePointerId) return
    e.preventDefault()
    const { nx, ny } = updateTouchStick(e.clientX, e.clientY, touchMoveBase, touchMoveKnob)
    touchState.moveX = nx
    touchState.moveY = ny
  })
  touchMoveZone.addEventListener('pointerup', endMoveStick)
  touchMoveZone.addEventListener('pointercancel', endMoveStick)
  touchMoveZone.addEventListener('lostpointercapture', endMoveStick)
}

if (touchAimZone) {
  const endAimPad = (e, shouldFire) => {
    if (e.pointerId !== touchState.aimPointerId) return
    const aimMag = Math.hypot(touchState.aimDx, touchState.aimDy)
    const dirX = aimMag > 0.12 ? touchState.aimDx / aimMag : s.p.faceX
    const dirY = aimMag > 0.12 ? touchState.aimDy / aimMag : s.p.faceY
    const targetX = s.p.x + dirX * 160
    const targetY = s.p.y + dirY * 160
    touchState.aimPointerId = null
    touchState.aimActive = false
    touchState.aimDx = 0
    touchState.aimDy = 0
    if (touchAimKnob) touchAimKnob.style.transform = ''
    touchAimZone.classList.remove('is-active')
    touchAimBase?.classList.remove('is-active')
    if (shouldFire) releaseRoll(targetX, targetY, true, true)
    else cancelRoll()
  }
  touchAimZone.addEventListener('pointerdown', e => {
    unlockAudio()
    enableTouchUi()
    if (s.mode !== 'play' || s.paused || touchState.aimPointerId != null || s.pendingThrow) return
    e.preventDefault()
    e.stopPropagation()
    touchState.aimPointerId = e.pointerId
    touchState.aimActive = true
    try { touchAimZone.setPointerCapture(e.pointerId) } catch {}
    touchAimZone.classList.add('is-active')
    touchAimBase?.classList.add('is-active')
    const { nx, ny } = updateTouchStick(e.clientX, e.clientY, touchAimBase, touchAimKnob)
    touchState.aimDx = nx
    touchState.aimDy = ny
    s.recovery = null
    s.mouseHeld = true
    s.rollSpawned = false
    s.rollBlocked = false
    s.rollPointerId = e.pointerId
    const aimMag = Math.hypot(nx, ny)
    const dirX = aimMag > 0.12 ? nx / aimMag : s.p.faceX
    const dirY = aimMag > 0.12 ? ny / aimMag : s.p.faceY
    s.cursorX = s.p.x + dirX * 160
    s.cursorY = s.p.y + dirY * 160
    const nearby = closestTouchableBall(8)
    if (nearby) gripBall(nearby)
  })
  touchAimZone.addEventListener('pointermove', e => {
    if (e.pointerId !== touchState.aimPointerId) return
    e.preventDefault()
    const { nx, ny } = updateTouchStick(e.clientX, e.clientY, touchAimBase, touchAimKnob)
    touchState.aimDx = nx
    touchState.aimDy = ny
    const aimMag = Math.hypot(nx, ny)
    const dirX = aimMag > 0.12 ? nx / aimMag : s.p.faceX
    const dirY = aimMag > 0.12 ? ny / aimMag : s.p.faceY
    s.cursorX = s.p.x + dirX * 160
    s.cursorY = s.p.y + dirY * 160
  })
  touchAimZone.addEventListener('pointerup', e => endAimPad(e, true))
  touchAimZone.addEventListener('pointercancel', e => endAimPad(e, false))
  touchAimZone.addEventListener('lostpointercapture', e => endAimPad(e, false))
}

window.addEventListener('keydown', e => {
  unlockAudio()
  const k = e.key.toLowerCase()
  if (s && s.mode === 'transition') {
    if (k === ' ' || k === 'escape' || k === 'enter') {
      e.preventDefault()
      finishTransition()
    }
    return
  }
  if (s && s.mode === 'cutscene') {
    if (k === ' ' || k === 'enter') {
      e.preventDefault()
      cutscenes.advance()
    } else if (k === 'escape') {
      e.preventDefault()
      cutscenes.skip()
    }
    return
  }
  if (k === 'escape' || k === 'p') {
    if (s && s.mode === 'play') {
      e.preventDefault()
      setPaused(!s.paused)
    }
    return
  }
  if (s && s.paused) return
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault()
  keys.add(k)
  if (k === 'enter' && s.mode === 'title') begin()
  if (k === 'r' && (s.mode === 'won' || s.mode === 'lost')) {
    const replaySeed = s.seed
    reset(replaySeed)
    begin()
  } else if (k === 'r' && s.mode !== 'play') reset()
  if (s.mode === 'upgrade' && ['1', '2', '3'].includes(k)) chooseUpgrade(Number(k) - 1)
})

window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase()
  keys.delete(k)
})
window.addEventListener('pointerdown', () => unlockAudio(), { passive: true })
window.addEventListener('blur', () => {
  keys.clear()
  cancelRoll()
})
reset()
startBgm(false)
const loadingScreen = document.querySelector('#loading-screen')
const loadingBarFill = document.querySelector('#loading-bar-fill')
const loadingStatus = document.querySelector('#loading-status')
const totalAssets = Math.max(1, getCandleAssetCount() + getEnemySpriteCount() + getCutsceneCgCount() + (firstTitleBg ? 1 : 0))
let loadedAssets = 0
function onAssetLoaded() {
  loadedAssets = Math.min(totalAssets, loadedAssets + 1)
  const pct = Math.min(100, Math.round((loadedAssets / totalAssets) * 100))
  if (loadingBarFill) loadingBarFill.style.width = `${pct}%`
  if (loadingStatus) loadingStatus.textContent = `Loading… ${pct}%`
}
function preloadTitleBg(url, onItemDone) {
  if (!url) return Promise.resolve()
  const img = new Image()
  img.src = url
  return (img.decode ? img.decode() : new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = reject
  })).catch(() => {}).finally(() => {
    if (onItemDone) onItemDone()
  })
}
Promise.all([
  loadCandle(onAssetLoaded),
  loadEnemySprites(onAssetLoaded),
  preloadCutsceneCgs(onAssetLoaded),
  preloadTitleBg(firstTitleBg, onAssetLoaded)
]).then(() => {
  if (loadingBarFill) loadingBarFill.style.width = '100%'
  if (loadingStatus) loadingStatus.textContent = 'Ready'
  spritesReady = true
  if (titleStartBtn) {
    titleStartBtn.disabled = false
    titleStartBtn.textContent = 'Start'
  }
  const start = document.querySelector('#start')
  if (start) {
    start.disabled = false
    start.textContent = 'Start run'
  }
  requestAnimationFrame(frame)
  if (loadingScreen) {
    loadingScreen.classList.add('is-ready')
    setTimeout(() => { loadingScreen.hidden = true }, 420)
  }
}).catch(error => {
  console.error(error)
  if (loadingStatus) loadingStatus.textContent = 'Failed to load assets. Please reload.'
  if (titleStartBtn) titleStartBtn.textContent = 'Reload to retry'
})
