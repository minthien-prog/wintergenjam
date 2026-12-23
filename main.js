import { ROOM_LAYOUTS } from './rooms.js'
import { ballContact, drawCandle, loadCandle, makeThrow, playerPose, throwKind } from './candle.js'
import { UPGRADES } from './upgrades.js'
import { createRandomSeed, createSeededRandom, shuffleWithRng } from './random.js'
import { drawEnemyWarnings, drawHazards } from './enemy-fx.js'
import { applySnowballAoe, drawBossBar, drawEnemyFallback, hurtEnemy as applyEnemyHit, spawnWaveEnemies, updateEnemies as stepEnemies, updateHazards } from './enemy-ai.js'
import { drawEnemySprite, loadEnemySprites } from './enemy-sprites.js'
import {
  createSnowField,
  snowAt as sampleSnowAt,
  carveSnowPath,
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
  isMuted,
  toggleMute,
  setRollSound,
  playThrow,
  playImpact,
  playHit,
  playShield
} from './audio.js'

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const hint = document.querySelector('#hint')
const overlay = document.querySelector('#overlay')
const waveUI = document.querySelector('#wave')
const healthUI = document.querySelector('#health')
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
  if (muteBtn) {
    muteBtn.classList.toggle('is-muted', muted)
    muteBtn.setAttribute('aria-pressed', String(muted))
  }
  if (pauseMuteBtn) {
    pauseMuteBtn.textContent = muted ? 'Sound: Muted' : 'Sound: On'
    pauseMuteBtn.setAttribute('aria-pressed', String(muted))
  }
}

function setPaused(nextPaused) {
  if (!s) return
  const target = Boolean(nextPaused) && s.mode === 'play'
  s.paused = target
  if (target) {
    cancelRoll()
    keys.clear()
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
    balls: [], nextBallId: 1, enemies: [], hazards: [], seenEnemies: new Set(), walls: [], snowField: null, env: null, pendingThrow: null,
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
    shotSpeedMultiplier: weather.shotSpeedMultiplier || 1,
    shotFriction: weather.shotFriction || 0.24,
    knockbackMultiplier: 1,
    stunBonus: 0,
    upgradeCounts: {}, upgradeChoices: [],
    rollDistance: 0, shotsFired: 0, ballHits: 0,
    shake: 0, hitStop: 0, paused: false
  }
  keys.clear()
  accumulator = 0
  setRollSound(0, 0)
  setPaused(false)
  resetShaderVfx(shaderVfx)
  setRoom(s.roomOrder[0])
  overlay.hidden = false
  document.querySelector('#title').textContent = 'Keep the flame alive'
  document.querySelector('#message').textContent = `Hold left mouse and move over fresh snow to grow a snowball. Release toward your cursor to toss, throw overhead, or shove as it grows. Survive ${TOTAL_WAVES} waves. ${weather.name}: ${weather.description} Replay with ?seed=${seedLabel()}.`
  const actions = document.querySelector('#actions')
  actions.replaceChildren()
  const startButton = document.createElement('button')
  startButton.className = 'start'
  startButton.id = 'start'
  startButton.disabled = !spritesReady
  startButton.textContent = spritesReady ? 'Start run' : 'Loading…'
  startButton.addEventListener('click', begin)
  actions.append(startButton)
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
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
  if (s.balls.length >= MAX_BALLS) {
    hint.textContent = `You can roll up to ${MAX_BALLS} balls at once`
    return false
  }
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
  if (!spot) {
    hint.textContent = 'No room underfoot for a snowball'
    return false
  }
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
  if (radius < 11) return Math.min(28, (radius / 11) * 28)
  if (radius < 21) return 28 + ((radius - 11) / 10) * 34
  return Math.min(100, 62 + ((radius - 21) / Math.max(1, MAX_BALL_SIZE - 21)) * 38)
}

function tierLabel(radius) {
  if (radius <= 0) return 'Empty'
  if (radius < 11) return 'Toss'
  if (radius < 21) return 'Overhead'
  return 'Shove'
}

function hud() {
  if (waveUI) waveUI.textContent = `${Math.min(s.wave, TOTAL_WAVES)} / ${TOTAL_WAVES}`
  if (healthUI) {
    const litCount = Math.max(0, s.p.hp)
    const totalPips = Math.max(5, litCount)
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
  if (s.p.hp <= 0) {
    finish('lost', 'Your flame went out', 'The cold caught up. Keep moving, and watch for enemy attack windups.', 'Play again')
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
  onVfx: event => triggerVfx(shaderVfx, event)
}

function spawn() {
  const featured = spawnWaveEnemies(s, enemyEnv)
  if (featured) {
    hint.textContent = `${featured.spec.name} (${featured.spec.role}) · ${featured.spec.tip}`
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
  s.mode = 'play'
  setPaused(false)
  overlay.hidden = true
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
  spawn()
}

function finish(mode, title, message, button) {
  cancelRoll()
  setRollSound(0, 0)
  setPaused(false)
  keys.clear()
  s.mode = mode
  overlay.hidden = false
  document.querySelector('#title').textContent = title
  document.querySelector('#message').textContent = message
  document.querySelector('#actions').replaceChildren()
  if (mode === 'upgrade') {
    s.upgradeChoices = shuffleWithRng(UPGRADES.filter(upgrade =>
      (s.upgradeCounts[upgrade.id] || 0) < upgrade.maxStacks &&
      (!upgrade.requiresMissingHealth || s.p.hp < PLAYER_MAX_HP)
    ), s.rng).slice(0, 3)
    for (const [index, upgrade] of s.upgradeChoices.entries()) {
      const b = document.createElement('button')
      b.className = 'start'
      b.textContent = `${index + 1}. ${upgrade.name} — ${upgrade.description}`
      b.style.display = 'block'
      b.style.width = '100%'
      b.style.margin = '7px 0'
      b.style.whiteSpace = 'normal'
      b.style.textAlign = 'left'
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
    case 'damage': s.damage += upgrade.amount; break
    case 'growth': s.growthMultiplier += upgrade.amount; break
    case 'speed': s.playerSpeedBonus += upgrade.amount; break
    case 'shot_speed': s.shotSpeedMultiplier += upgrade.amount; break
    case 'knockback': s.knockbackMultiplier += upgrade.amount; break
    case 'stun': s.stunBonus += upgrade.amount; break
    case 'heal': s.p.hp = Math.min(PLAYER_MAX_HP, s.p.hp + upgrade.amount); break
  }
  s.upgradeCounts[upgrade.id] = (s.upgradeCounts[upgrade.id] || 0) + 1
}

function chooseUpgrade(index) {
  if (s.mode !== 'upgrade') return
  const upgrade = s.upgradeChoices[index]
  if (!upgrade) return
  applyUpgrade(upgrade)
  s.wave++
  setRoom(s.roomOrder[s.wave - 1])
  s.mode = 'play'
  overlay.hidden = true
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
  spawn()
  hud()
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
  hint.textContent = `${s.roomName} · ball follows in front · release mouse to throw at cursor`
}

function queueThrow(ballId, cursorX, cursorY) {
  const b = s.balls.find(ball => ball.id === ballId && !ball.punched)
  if (!b) return
  const dx = cursorX - s.p.x
  const dy = cursorY - s.p.y
  const d = Math.hypot(dx, dy)
  const dirX = d > 1 ? dx / d : s.p.faceX
  const dirY = d > 1 ? dy / d : s.p.faceY
  s.pendingThrow = makeThrow(b, dirX, dirY)
  s.p.vx = s.p.vy = 0
  b.vx = 0
  b.vy = 0
}

function releaseProjectile(action) {
  const { ballId, dirX, dirY } = action
  s.pendingThrow = null
  const b = s.balls.find(ball => ball.id === ballId && !ball.punched)
  if (!b) return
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
  b._prevVisualPos = null
  b.vx = dirX * speed
  b.vy = dirY * speed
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

function releaseRoll(cursorX, cursorY, fire = true) {
  if (!s.mouseHeld) return
  const ballId = s.rollBallId
  s.mouseHeld = false
  s.rollSpawned = false
  s.rollPointerId = null
  s.rollBallId = null
  s.gripBallId = null
  s.gripGapTime = 0
  s.rollBlocked = false
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
  if (fire && s.mode === 'play' && ballId != null) queueThrow(ballId, cursorX, cursorY)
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
  const carveStrength = Math.min(0.62, Math.max(0.20, distance * 0.14))
  const available = s.snowField
    ? carveSnowPath(s.snowField, c0.x, c0.y, c1.x, c1.y, c1.radius, carveStrength)
    : 1
  if (s.env && available > 0.05) {
    const heavyRoll = b.size >= 22
    b._rollSprayDist = (b._rollSprayDist || 0) + distance
    const threshold = heavyRoll ? 11 : 14
    if (b._rollSprayDist >= threshold) {
      b._rollSprayDist = 0
      if (heavyRoll) {
        const heavyCount = Math.min(8, 3 + Math.floor((b.size - 20) / 6))
        spawnSnowBurst(s.env, c1.x, c1.y, heavyCount, 68 + b.size * 1.1, 'heavy_roll')
      } else {
        const sprayCount = Math.min(4, 1 + Math.floor(b.size / 16))
        spawnSnowBurst(s.env, c1.x, c1.y, sprayCount, 42 + b.size * 0.75, 'roll')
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

function shatterBallEffects(b, hitEnemy = null) {
  const contact = getSnowballGroundContact(b, b.size)
  const heavy = b.size >= 21
  playImpact(heavy)
  const shouldAoe = b.size >= 12 && (b.punched || hitEnemy != null || Math.hypot(b.vx, b.vy) > 40)
  let aoeRadius = 0
  if (shouldAoe) {
    const aoeResult = applySnowballAoe(s, contact.x, contact.y, b.size, hitEnemy, enemyEnv)
    aoeRadius = aoeResult.aoeRadius || 0
    for (const h of s.hazards) {
      if (h.kind === 'impact' && !h._snowCratered) h._snowCratered = true
    }
  }
  if (s.snowField) {
    const craterR = Math.max(b.size * 1.45, aoeRadius * 0.65, 14)
    const craterDepth = heavy
      ? Math.min(0.92, 0.56 + b.size * 0.009)
      : Math.min(0.78, 0.34 + b.size * 0.012)
    craterSnow(s.snowField, contact.x, contact.y, craterR, craterDepth)
  }
  if (s.env) {
    const aoeBoost = Math.round(aoeRadius * 0.14)
    const count = heavy
      ? Math.min(34, Math.round(14 + b.size * 0.4 + aoeBoost))
      : Math.min(24, Math.round(6 + b.size * 0.35 + aoeBoost))
    const speed = heavy ? 120 + b.size * 2.5 + aoeRadius * 0.4 : 78 + b.size * 2.1 + aoeRadius * 0.35
    spawnSnowBurst(s.env, b.x, b.y, count, speed, heavy ? 'heavy_shatter' : 'shatter')
  }
  triggerVfx(shaderVfx, {
    type: 'burst',
    x: b.x,
    y: b.y,
    radius: Math.max(heavy ? 48 : 24, b.size * (heavy ? 2.05 : 1.55), aoeRadius * 0.85),
    color: heavy ? '#dff7ff' : '#9ee4ff',
    count: heavy ? 12 : Math.min(10, Math.round(6 + b.size * 0.2)),
    heavy
  })
  if (b.punched || b.size >= 12 || aoeRadius > 0) {
    triggerVfx(shaderVfx, {
      type: 'shockwave',
      x: b.x,
      y: b.y,
      radius: Math.max(b.size * 2.2, aoeRadius, 36),
      color: '#9ee4ff',
      distort: heavy ? 1.15 : Math.min(0.95, 0.38 + b.size * 0.016),
      heavy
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
        hint.textContent = `${s.roomName} · turn blocked · get beside the ball to try again`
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
            hint.textContent = `${s.roomName} · ball caught on a wall; release and re-grip from another side`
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
    const outOfBounds = nextX < b.size || nextX > W - b.size || nextY < b.size || nextY > H - b.size
    const hitsWall = s.walls.some(w => circleHitsWall(nextX, nextY, b.size, w))
    if (b.punched && (outOfBounds || hitsWall)) {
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
      carveSnowPath(s.snowField, c0.x, c0.y, c1.x, c1.y, Math.max(5, c1.radius * 0.72), 0.16)
      if (s.env) {
        b._rollSprayDist = (b._rollSprayDist || 0) + travel
        if (b._rollSprayDist >= 26) {
          b._rollSprayDist = 0
          spawnSnowBurst(s.env, c1.x, c1.y, 2, 55, 'roll')
        }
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
        } else {
          breakSet.add(b)
          shatterSet.add(b)
          directHitEnemy.set(b, e)
        }
        break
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
    } else {
      b.idleTime += dt
      if (b.idleTime > BALL_IDLE_FADE_DELAY) b.size = Math.max(0.5, b.size * Math.exp(-0.55 * dt))
      if (b.idleTime >= BALL_IDLE_TIMEOUT) breakSet.add(b)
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
  if (s.env) updateEnvironment(s.env, dt, s.weather)
  updateShaderVfx(shaderVfx, dt)
  s.shake = Math.max(0, (s.shake || 0) - 28 * dt)
  if (s.mode !== 'play') {
    setRollSound(0, 0)
    return
  }
  if (s.hitStop > 0) {
    s.hitStop = Math.max(0, s.hitStop - dt)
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
  const speedScale = activeBall ? Math.max(0.58, Math.pow(activeBall.size / 5, -0.25)) * (1 + s.playerSpeedBonus) : 1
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
        hint.textContent = `${s.roomName} · need fresh snow to start rolling`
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
  updateBalls(dt, s.mouseHeld)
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
    s.hazards = []
    if (s.wave >= TOTAL_WAVES) {
      finish('won', 'Your flame still burns!', `All ${TOTAL_WAVES} waves cleared! Seed ${seedLabel()} · ${s.kills} enemies down · ${Math.round(s.rollDistance)} px rolled · ${s.shotsFired} throws · ${s.ballHits} hits.`, 'Play again')
    } else {
      finish('upgrade', `Wave ${s.wave} clear`, 'Choose one upgrade. Your seed and weather shape each run; room layouts vary across the 20 waves.', 'Choose upgrade')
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
  const targetX = s.cursorX
  const targetY = s.cursorY

  ctx.save()
  // Minimal cursor ring + center dot
  const r = 4.5
  ctx.strokeStyle = 'rgba(39, 29, 48, 0.45)'
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.arc(targetX, targetY, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(245, 252, 255, 0.85)'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(targetX, targetY, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.fillStyle = 'rgba(245, 252, 255, 0.92)'
  ctx.beginPath()
  ctx.arc(targetX, targetY, 1.5, 0, Math.PI * 2)
  ctx.fill()

  // Subtle tiny directional chevron ONLY while actively holding/rolling a snowball
  if (holding) {
    let originX = playerPosition.x
    let originY = playerPosition.y + 4
    if (heldBall && pose && (pose.rollId === heldBall.id || (s.pendingThrow?.ballId === heldBall.id && pose.kind))) {
      const contact = ballContact(pose, heldBall.size)
      originX = playerPosition.x + contact.x
      originY = playerPosition.y + contact.y
    }
    const dx = targetX - originX
    const dy = targetY - originY
    const dist = Math.hypot(dx, dy)
    if (dist > 14) {
      const ux = dx / dist
      const uy = dy / dist
      const chevDist = (heldBall ? heldBall.size : 14) + 14
      const cx = originX + ux * chevDist
      const cy = originY + uy * chevDist
      const ang = Math.atan2(uy, ux)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgba(39, 29, 48, 0.42)'
      ctx.lineWidth = 2.8
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(ang + 2.4) * 5.5, cy + Math.sin(ang + 2.4) * 5.5)
      ctx.lineTo(cx + Math.cos(ang) * 2.5, cy + Math.sin(ang) * 2.5)
      ctx.lineTo(cx + Math.cos(ang - 2.4) * 5.5, cy + Math.sin(ang - 2.4) * 5.5)
      ctx.stroke()

      ctx.strokeStyle = 'rgba(245, 252, 255, 0.88)'
      ctx.lineWidth = 1.4
      ctx.stroke()
    }
  }
  ctx.restore()
}

function draw(alpha = 1) {
  ctx.clearRect(0, 0, W, H)
  const p = s.p
  const playerPosition = renderPosition(p, alpha)
  const camZoom = s.cam ? s.cam.zoom : 1
  const camX = s.cam ? ((s.cam.prevX ?? s.cam.x) + (s.cam.x - (s.cam.prevX ?? s.cam.x)) * alpha) : W * 0.5
  const camY = s.cam ? ((s.cam.prevY ?? s.cam.y) + (s.cam.y - (s.cam.prevY ?? s.cam.y)) * alpha) : H * 0.5
  const shakeMag = s.shake || 0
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

  // 2) Courtyard backdrop, warm candle glow, and angled wall shadows
  if (s.env) {
    drawEnvironmentBackdrop(ctx, s.env)
    drawCandleGlow(ctx, playerPosition, p.hp, PLAYER_MAX_HP, s.env.time)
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

  for (const w of s.walls) {
    renderables.push({
      sortY: w.y + w.h,
      order: 0,
      draw: () => drawWallBody(ctx, w, s.env)
    })
  }

  for (const e of s.enemies) {
    const enemyPosition = renderPosition(e, alpha)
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
      draw: () => drawEnemy(ctx, e, enemyPosition, alpha)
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
    const pos = renderPosition(b, alpha)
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
    if (b.size >= 22) {
      bigBalls.push({
        x: pos.x,
        y: pos.y,
        vx: b.vx,
        vy: b.vy,
        radius: b.size,
        rolling: Boolean(b.rolling),
        punched: Boolean(b.punched)
      })
    }
  }

  renderables.push({
    sortY: playerPosition.y + PLAYER_RADIUS,
    order: 2,
    draw: () => {
      for (const [ball, pos] of playerBehindBalls) drawBall(ball, pos, playerPosition)
      drawCandle(ctx, pose, playerPosition, p.inv > 0)
      for (const [ball, pos] of playerFrontBalls) drawBall(ball, pos, playerPosition)
    }
  })

  renderables.sort((a, b) => (a.sortY - b.sortY) || (a.order - b.order))
  for (const item of renderables) item.draw()

  // 5) Active hazards & impact rings
  drawHazards(ctx, s, alpha)

  // 6) Foreground atmosphere (snow spray, parallax falling snow, pine boughs, lanterns, vignette)
  if (s.env) {
    drawEnvironmentForeground(ctx, s.env)
  }

  ctx.restore()

  // 7) Boss health bar always on top
  drawBossBar(ctx, s, W, H)

  // 8) WebGL post-processing + dynamic lighting + GPU SDF VFX compositor
  const time = s.env ? s.env.time : performance.now() * 0.001
  const hpRatio = Math.max(0, Math.min(1, p.hp / PLAYER_MAX_HP))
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
    const pos = renderPosition(b, alpha)
    projectiles.push({
      x: pos.x,
      y: pos.y,
      vx: b.vx,
      vy: b.vy,
      radius: Math.max(6, b.size * 0.8),
      color: '#ffe29c'
    })
    if (extraLights < 3) {
      extraLights++
      lights.push({
        x: pos.x,
        y: pos.y,
        radius: 56 + b.size * 1.1,
        color: [0.95, 0.85, 0.62],
        intensity: 0.38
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

  renderShaderVfx(shaderVfx, {
    time,
    weatherId: s.weather ? s.weather.id : 'powderfall',
    hpRatio,
    candlePos: { x: playerPosition.x, y: playerPosition.y - 8 },
    camera: { x: camX - shakeX / camZoom, y: camY - shakeY / camZoom, zoom: camZoom },
    lights,
    projectiles,
    bigBalls,
    enemies: enemyShaderList
  })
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
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
})

canvas.addEventListener('lostpointercapture', e => {
  if (e.pointerId === touchState.aimPointerId) return
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  cancelRoll()
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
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
    if (shouldFire) releaseRoll(targetX, targetY, true)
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
window.addEventListener('blur', () => {
  keys.clear()
  cancelRoll()
})
reset()
Promise.all([loadCandle(), loadEnemySprites()]).then(() => {
  spritesReady = true
  const start = document.querySelector('#start')
  start.disabled = false
  start.textContent = 'Start run'
  requestAnimationFrame(frame)
}).catch(error => {
  console.error(error)
  document.querySelector('#message').textContent = 'Could not load the player sprites. Reload to try again.'
})
