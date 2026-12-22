import { ROOM_LAYOUTS } from './rooms.js'
import { ballContact, drawCandle, loadCandle, makeThrow, playerPose, throwKind } from './candle.js'
import { UPGRADES } from './upgrades.js'
import { createRandomSeed, createSeededRandom, shuffleWithRng } from './random.js'
import { drawEnemyWarnings, drawHazards } from './enemy-fx.js'
import { drawBossBar, drawEnemyFallback, hurtEnemy as applyEnemyHit, spawnWaveEnemies, updateEnemies as stepEnemies, updateHazards } from './enemy-ai.js'
import { drawEnemySprite, loadEnemySprites } from './enemy-sprites.js'
import {
  createSnowField,
  snowAt as sampleSnowAt,
  carveSnowPath,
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
  drawEnvironmentBackdrop,
  drawCandleGlow,
  drawWallShadow,
  drawWallBody,
  drawEnvironmentForeground
} from './environment.js'

const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const hint = document.querySelector('#hint')
const overlay = document.querySelector('#overlay')
const waveUI = document.querySelector('#wave')
const healthUI = document.querySelector('#health')
const sizeUI = document.querySelector('#size')
const seedUI = document.querySelector('#seed')
const weatherUI = document.querySelector('#weather')

const W = 960
const H = 540
const PLAYER_RADIUS = 15
const PLAYER_MAX_HP = 7
const TOTAL_WAVES = 20
const MAX_BALLS = 5
const MAX_BALL_SIZE = 50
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
let spritesReady = false

let keys = new Set()
let last = 0
let accumulator = 0
let renderAlpha = 1
let s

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
    cursorX: W / 2, cursorY: H / 2,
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
    rollDistance: 0, shotsFired: 0, ballHits: 0
  }
  keys.clear()
  accumulator = 0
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

function hud() {
  waveUI.textContent = `${Math.min(s.wave, TOTAL_WAVES)} / ${TOTAL_WAVES}`
  healthUI.textContent = '♥ '.repeat(Math.max(0, s.p.hp)).trim() || 'Out'
  seedUI.textContent = seedLabel()
  weatherUI.textContent = s.weather.name
  const held = s.balls.find(b => b.id === (s.pendingThrow?.ballId ?? s.rollBallId))
  if (held) sizeUI.textContent = `${s.balls.length} · ${throwKind(held.size)}`
  else if (!s.balls.length) sizeUI.textContent = 'Hold mouse to roll'
  else {
    const largest = Math.max(...s.balls.map(b => b.size))
    sizeUI.textContent = `${s.balls.length} · ${Math.round(largest)} max`
  }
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
  if (s.env) spawnSnowBurst(s.env, s.p.x, s.p.y - 6, 8, 90, 'ember')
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
  damagePlayer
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
  overlay.hidden = true
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
  spawn()
}

function finish(mode, title, message, button) {
  cancelRoll()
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
  b.vx = dirX * speed
  b.vy = dirY * speed
}

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect()
  const scaleX = W / (rect.width || W)
  const scaleY = H / (rect.height || H)
  return {
    x: Math.max(0, Math.min(W, (event.clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(H, (event.clientY - rect.top) * scaleY))
  }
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

function useSnow(b, fromX, fromY, toX, toY) {
  const distance = Math.hypot(toX - fromX, toY - fromY)
  if (distance <= 0) return
  const trenchRadius = Math.max(8, Math.min(48, b.size * 0.95))
  const carveStrength = Math.min(0.62, Math.max(0.18, distance * 0.14))
  const available = s.snowField
    ? carveSnowPath(s.snowField, fromX, fromY, toX, toY, trenchRadius, carveStrength)
    : 1
  if (s.env && available > 0.05) {
    b._rollSprayDist = (b._rollSprayDist || 0) + distance
    if (b._rollSprayDist >= 14) {
      b._rollSprayDist = 0
      const sprayCount = Math.min(4, 1 + Math.floor(b.size / 16))
      spawnSnowBurst(s.env, toX, toY + b.size * 0.35, sprayCount, 42 + b.size * 0.75, 'roll')
    }
  }
  if (b.size >= MAX_BALL_SIZE || available <= 0.001) return
  // Add collected snow as volume: larger balls gain radius faster from the same intake.
  const volume = b.size ** 3
  const volumeGrowth = distance * 0.004 * available * s.growthMultiplier
  const grownSize = Math.cbrt(Math.min(MAX_BALL_SIZE ** 3, volume * (1 + volumeGrowth)))
  const sizeLimit = Math.min(MAX_BALL_SIZE, Math.max(b.size, maxBallRadiusAt(b)))
  const nextSize = Math.min(grownSize, sizeLimit)
  if (nextSize > b.size + 0.0001) {
    b.size = nextSize
  }
}

function shatterBallEffects(b) {
  if (s.snowField) {
    const craterR = Math.max(12, b.size * 1.15)
    const craterDepth = Math.min(0.76, 0.32 + b.size * 0.01)
    craterSnow(s.snowField, b.x, b.y, craterR, craterDepth)
  }
  if (s.env) {
    const count = Math.min(22, Math.round(6 + b.size * 0.34))
    const speed = 75 + b.size * 2.1
    spawnSnowBurst(s.env, b.x, b.y, count, speed, 'shatter')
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
      }
      continue
    }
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
      carveSnowPath(s.snowField, oldX, oldY, b.x, b.y, Math.max(5, b.size * 0.62), 0.16)
      if (s.env) {
        b._rollSprayDist = (b._rollSprayDist || 0) + travel
        if (b._rollSprayDist >= 26) {
          b._rollSprayDist = 0
          spawnSnowBurst(s.env, b.x, b.y + b.size * 0.25, 2, 55, 'roll')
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
          if (s.env) spawnSnowBurst(s.env, b.x, b.y, 7, 95, 'shatter')
          if (s.gripBallId === b.id) {
            s.gripBallId = null
            s.gripGapTime = 0
          }
          if (s.rollBallId === b.id) s.rollBallId = null
        } else {
          breakSet.add(b)
          shatterSet.add(b)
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
  for (const b of shatterSet) shatterBallEffects(b)
  for (const b of breakSet) removeBall(b)
}

function update(dt) {
  if (s.env) updateEnvironment(s.env, dt, s.weather)
  if (s.mode !== 'play') return
  if (s.snowField) updateSnowField(s.snowField, dt, s.weather)
  const p = s.p
  p.prevX = p.x
  p.prevY = p.y
  for (const b of s.balls) { b.prevX = b.x; b.prevY = b.y }
  for (const e of s.enemies) { e.prevX = e.x; e.prevY = e.y }
  const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
  const dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
  const moveX = s.pendingThrow ? 0 : dx
  const moveY = s.pendingThrow ? 0 : dy
  const len = Math.hypot(moveX, moveY) || 1
  const activeBall = s.mouseHeld && s.gripBallId === s.rollBallId
    ? s.balls.find(b => b.id === s.rollBallId && !b.punched)
    : null
  const speedScale = activeBall ? Math.max(0.58, Math.pow(activeBall.size / 5, -0.25)) * (1 + s.playerSpeedBonus) : 1
  const maxSpeed = PLAYER_MAX_SPEED * speedScale
  const targetVx = moveX ? moveX / len * maxSpeed : 0
  const targetVy = moveY ? moveY / len * maxSpeed : 0
  const acceleration = moveX || moveY ? PLAYER_ACCEL : PLAYER_BRAKE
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
    p.faceX = moveX / len
    p.faceY = moveY / len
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
    else if (!s.rollSpawned && snowAt(p.x, p.y) > 0.12) {
      s.rollSpawned = true
      spawnBall()
    }
  }
  p.inv = Math.max(0, p.inv - dt)

  stepEnemies(s, dt, enemyEnv)
  stampEnemyFootprints()
  processImpactCraters()
  if (s.mode !== 'play') return
  updateHazards(s, dt, enemyEnv)
  processImpactCraters()
  if (s.mode !== 'play') return
  updateBalls(dt, s.mouseHeld)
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

function draw(alpha = 1) {
  ctx.clearRect(0, 0, W, H)
  const p = s.p
  const playerPosition = renderPosition(p, alpha)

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

  // 4) Y-sorted 2.5D walls, enemies, Candle Girl (with held/throwing ball), and free snowballs
  const pose = playerPose(s)
  const playerBehindBalls = []
  const playerFrontBalls = []
  const renderables = []

  for (const w of s.walls) {
    renderables.push({
      sortY: w.y + w.h,
      order: 0,
      draw: () => drawWallBody(ctx, w, s.env)
    })
  }

  for (const e of s.enemies) {
    const enemyPosition = renderPosition(e, alpha)
    renderables.push({
      sortY: enemyPosition.y + e.r * 0.72,
      order: 1,
      draw: () => drawEnemy(ctx, e, enemyPosition, alpha)
    })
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

  // 7) Boss health bar always on top
  drawBossBar(ctx, s, W, H)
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

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || s.mode !== 'play' || s.mouseHeld || s.pendingThrow) return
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
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  const point = pointerPosition(e)
  s.cursorX = point.x
  s.cursorY = point.y
  releaseRoll(point.x, point.y)
})

window.addEventListener('pointercancel', e => {
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  cancelRoll()
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
})

canvas.addEventListener('lostpointercapture', e => {
  if (!s.mouseHeld || s.rollPointerId !== e.pointerId) return
  cancelRoll()
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
})

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase()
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
