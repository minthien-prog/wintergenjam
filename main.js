import { ROOM_LAYOUTS } from './rooms.js'
import { ballContact, drawCandle, loadCandle, makeThrow, playerPose, throwKind } from './candle.js'
import { UPGRADES } from './upgrades.js'
import { createRandomSeed, createSeededRandom, shuffleWithRng } from './random.js'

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
const SNOW_MARK_EPSILON = 0.006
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
const SNOW_SPECKS = Array.from({ length: 150 }, (_, i) => ({
  x: (i * 167.37 + 83) % W,
  y: (i * 293.71 + 41) % H,
  r: 0.8 + (i % 4) * 0.38
}))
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
    p: { x: W / 2, y: H / 2, prevX: W / 2, prevY: H / 2, vx: 0, vy: 0, hp: 5, inv: 0, faceX: 0, faceY: 1, walking: false, poseMs: 0 },
    balls: [], nextBallId: 1, enemies: [], walls: [], snowMarks: [], pendingThrow: null,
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
  s.snowMarks = []
  const layout = ROOM_LAYOUTS[index % ROOM_LAYOUTS.length]
  s.room = index % ROOM_LAYOUTS.length
  s.roomName = layout.name
  s.walls = layout.walls.map(w => ({ ...w }))
  const playerSpot = findOpenSpot(s.p.x, s.p.y, PLAYER_RADIUS)
  s.p.x = playerSpot.x
  s.p.y = playerSpot.y
  s.p.prevX = s.p.x
  s.p.prevY = s.p.y
  s.p.vx = 0
  s.p.vy = 0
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

function spawn() {
  const enemyCount = Math.min(10, 2 + Math.floor((s.wave - 1) / 2))
  for (let i = 0; i < enemyCount; i++) {
    const r = 15 + Math.min(6, Math.floor((s.wave - 1) / 3))
    const spot = enemySpot(r)
    s.enemies.push({
      x: spot.x, y: spot.y, prevX: spot.x, prevY: spot.y,
      hp: 2 + Math.floor((s.wave - 1) / 7), r,
      speed: (27 + s.wave * 2.3) * s.weather.enemySpeedMultiplier, stun: 0, hitCooldown: 0,
      attackCooldown: 0.45 + i * 0.12, attackWindup: 0,
      attackTarget: null, vx: 0, vy: 0, flash: 0
    })
  }
}

function enemyPath(from, to, r) {
  const step = 24
  const cols = Math.floor((W - 2 * r - 6) / step) + 1
  const rows = Math.floor((H - 2 * r - 6) / step) + 1
  const points = []
  const valid = new Uint8Array(cols * rows)
  const parent = new Int32Array(cols * rows).fill(-1)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col
      const x = r + 3 + col * step
      const y = r + 3 + row * step
      points[i] = { x, y }
      valid[i] = openSpot(x, y, r) ? 1 : 0
    }
  }
  const nearest = p => {
    let best = -1
    let dist = Infinity
    for (let i = 0; i < points.length; i++) {
      if (!valid[i]) continue
      const q = points[i]
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
      if (d < dist) { dist = d; best = i }
    }
    return best
  }
  const start = nearest(from)
  const goal = nearest(to)
  if (start < 0 || goal < 0 || start === goal) return []
  const queue = [start]
  let head = 0
  parent[start] = start
  for (; head < queue.length && parent[goal] < 0; head++) {
    const i = queue[head]
    const x = i % cols
    const y = (i / cols) | 0
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
      const j = ny * cols + nx
      if (!valid[j] || parent[j] >= 0) continue
      parent[j] = i
      queue.push(j)
    }
  }
  if (parent[goal] < 0) return []
  const path = []
  for (let i = goal; i !== start; i = parent[i]) path.push(points[i])
  return path.reverse()
}

function moveEnemy(e, dt, target) {
  e.pathTimer = (e.pathTimer || 0) - dt
  if (!e.path || e.pathTimer <= 0 || Math.hypot(e.path.at(-1)?.x - target.x, e.path.at(-1)?.y - target.y) > 40) {
    e.path = enemyPath(e, target, e.r)
    e.pathTimer = 0.4
  }
  const step = e.speed * dt
  while (e.path?.length && Math.hypot(e.path[0].x - e.x, e.path[0].y - e.y) < Math.max(2, step)) e.path.shift()
  const next = e.path?.[0] || target
  const dx = next.x - e.x
  const dy = next.y - e.y
  const d = Math.hypot(dx, dy) || 1
  const travel = Math.min(step, d)
  const x = e.x + dx / d * travel
  const y = e.y + dy / d * travel
  if (openSpot(x, y, e.r)) { e.x = x; e.y = y } else e.pathTimer = 0
  resolveArenaBounds(e, e.r)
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

function enemyTarget() {
  return { kind: 'player', id: 0, x: s.p.x, y: s.p.y, r: PLAYER_RADIUS }
}

function findEnemyTarget(ref) {
  if (ref?.kind !== 'player') return null
  return { kind: 'player', id: 0, x: s.p.x, y: s.p.y, r: PLAYER_RADIUS }
}

function performEnemyAttack(e) {
  const target = findEnemyTarget(e.attackTarget)
  e.attackTarget = null
  e.attackCooldown = 1.25
  if (!target) return
  const dx = target.x - e.x
  const dy = target.y - e.y
  const dist = Math.hypot(dx, dy) || 1
  if (dist > e.r + target.r + 52 || !lineClear(e.x, e.y, target.x, target.y)) return
  const nx = dx / dist
  const ny = dy / dist
  if (target.kind === 'player') {
    if (s.p.inv > 0) return
    s.p.hp--
    s.p.inv = 1.2
    s.p.x += nx * 24
    s.p.y += ny * 24
    resolveCircleWalls(s.p, PLAYER_RADIUS)
    resolveArenaBounds(s.p, PLAYER_RADIUS)
    if (s.p.hp <= 0) {
      finish('lost', 'Your flame went out', 'The cold caught up. Keep moving, and watch for enemy attack windups.', 'Play again')
    }
  }
}

function updateEnemies(dt) {
  for (let i = s.enemies.length - 1; i >= 0; i--) {
    const e = s.enemies[i]
    e.attackCooldown = Math.max(0, e.attackCooldown - dt)
    e.flash = Math.max(0, e.flash - dt)
    e.hitCooldown = Math.max(0, e.hitCooldown - dt)
    if (e.stun > 0) {
      e.stun = Math.max(0, e.stun - dt)
      e.attackWindup = 0
      e.attackTarget = null
      e.x += e.vx * dt
      e.y += e.vy * dt
      const drag = Math.pow(0.12, dt)
      e.vx *= drag
      e.vy *= drag
      resolveCircleWalls(e, e.r, 0.22)
      resolveArenaBounds(e, e.r, 0.12)
      continue
    }
    if (e.attackWindup > 0) {
      e.attackWindup -= dt
      if (e.attackWindup <= 0) performEnemyAttack(e)
      continue
    }
    const target = enemyTarget()
    const d = Math.hypot(target.x - e.x, target.y - e.y)
    const attackRange = e.r + target.r + 48
    if (d <= attackRange && e.attackCooldown <= 0 && lineClear(e.x, e.y, target.x, target.y)) {
      e.attackTarget = { kind: target.kind, id: target.id }
      e.attackWindup = 0.48
      continue
    }
    moveEnemy(e, dt, target)
  }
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
  spawn()
  hint.textContent = `${s.roomName} · hold mouse + move to roll · release to throw at cursor`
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
  let packed = 0
  for (const mark of s.snowMarks) {
    const distance = Math.hypot(x - mark.x, y - mark.y)
    if (distance >= mark.radius) continue
    const falloff = 1 - distance / mark.radius
    packed += mark.depth * falloff * falloff
    if (packed >= 1) return 0
  }
  return Math.max(0, 1 - packed)
}

function snowAcrossFootprint(x, y, dirX, dirY, radius) {
  const sideX = -dirY
  const sideY = dirX
  let available = 0
  for (const offset of [-0.8, -0.4, 0, 0.4, 0.8]) {
    const sampleX = x + sideX * radius * offset
    const sampleY = y + sideY * radius * offset
    const insideWall = s.walls.some(w => sampleX >= w.x && sampleX <= w.x + w.w && sampleY >= w.y && sampleY <= w.y + w.h)
    if (sampleX < 0 || sampleX > W || sampleY < 0 || sampleY > H || insideWall) continue
    available += snowAt(sampleX, sampleY)
  }
  return available / 5
}

function updateSnow(dt) {
  for (const mark of s.snowMarks) {
    if (mark.delay > 0) mark.delay = Math.max(0, mark.delay - dt)
    else {
      mark.depth = Math.max(0, mark.depth - 0.04 * dt)
      const recovered = mark.depth / Math.max(mark.initialDepth, 0.001)
      mark.radius = mark.initialRadius * recovered
    }
  }
  s.snowMarks = s.snowMarks.filter(mark => mark.depth > SNOW_MARK_EPSILON)
}

function useSnow(b, fromX, fromY, toX, toY) {
  const distance = Math.hypot(toX - fromX, toY - fromY)
  if (distance <= 0 || b.size >= MAX_BALL_SIZE) return
  const initialCollectionRadius = Math.max(12, Math.min(72, b.size * 1.35))
  const sampleSpacing = Math.min(10, Math.max(4, initialCollectionRadius * 0.2))
  const samples = Math.max(1, Math.ceil(distance / sampleSpacing))
  const sampleDistance = distance / samples
  for (let i = 1; i <= samples && b.size < MAX_BALL_SIZE; i++) {
    const t = i / samples
    const x = fromX + (toX - fromX) * t
    const y = fromY + (toY - fromY) * t
    const moveX = (toX - fromX) / distance
    const moveY = (toY - fromY) / distance
    const collectionRadius = Math.max(12, Math.min(72, b.size * 1.35))
    const available = snowAcrossFootprint(x, y, moveX, moveY, collectionRadius)
    if (available <= 0.001) continue
    const used = Math.min(available, sampleDistance * 0.009)
    if (used <= SNOW_MARK_EPSILON) continue
    // Add collected snow as volume: larger balls gain radius faster from the same intake.
    const volume = b.size ** 3
    const volumeGrowth = sampleDistance * 0.004 * available * s.growthMultiplier
    const grownSize = Math.cbrt(Math.min(MAX_BALL_SIZE ** 3, volume * (1 + volumeGrowth)))
    const sizeLimit = Math.min(MAX_BALL_SIZE, Math.max(b.size, maxBallRadiusAt(b)))
    const nextSize = Math.min(grownSize, sizeLimit)
    if (nextSize <= b.size + 0.0001) continue
    const radius = Math.max(12, Math.min(72, b.size * 1.35))
    s.snowMarks.push({ x, y, radius, initialRadius: radius, depth: used, initialDepth: used, delay: 7 })
    b.size = nextSize
  }
  if (s.snowMarks.length > 1800) s.snowMarks.splice(0, s.snowMarks.length - 1800)
}

function approach(value, target, maxStep) {
  if (value < target) return Math.min(target, value + maxStep)
  return Math.max(target, value - maxStep)
}

function hurtEnemy(e, b, speed) {
  s.ballHits++
  const damage = Math.max(1, 1 + Math.floor(Math.max(0, b.size - 10) / 15) + Math.floor(Math.max(0, speed - 150) / 160) + s.damage)
  e.hp -= damage
  e.flash = 0.16
  e.hitCooldown = 0.48
  const dx = e.x - b.x
  const dy = e.y - b.y
  const d = Math.hypot(dx, dy)
  const ballSpeed = Math.hypot(b.vx, b.vy)
  const nx = d > 0.001 ? dx / d : ballSpeed > 0.001 ? b.vx / ballSpeed : s.p.faceX
  const ny = d > 0.001 ? dy / d : ballSpeed > 0.001 ? b.vy / ballSpeed : s.p.faceY
  const shove = (95 + speed * 0.5 + b.size * 3) * s.knockbackMultiplier
  e.vx += nx * shove
  e.vy += ny * shove
  e.stun = 0.42 + s.stunBonus
  e.attackWindup = 0
  e.attackTarget = null
  e.path = null
  const overlap = e.r + b.size - d + 2
  if (overlap > 0) { e.x += nx * overlap; e.y += ny * overlap }
  resolveCircleWalls(e, e.r, 0.3)
  resolveArenaBounds(e, e.r, 0.1)
  if (e.hp <= 0) {
    s.enemies = s.enemies.filter(enemy => enemy !== e)
    s.kills++
  }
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
        hurtEnemy(e, b, speed)
        breakSet.add(b)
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
      if (a.punched) breakSet.add(a)
      if (b.punched) breakSet.add(b)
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
  for (const b of breakSet) removeBall(b)
}

function update(dt) {
  if (s.mode !== 'play') return
  updateSnow(dt)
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
  if (s.mouseHeld && !s.rollBlocked && s.rollBallId == null && playerMove > 0.25) {
    const nearby = closestTouchableBall(4)
    if (nearby) gripBall(nearby)
    else if (!s.rollSpawned && snowAt(p.x, p.y) > 0.12) {
      s.rollSpawned = true
      spawnBall()
    }
  }
  p.inv = Math.max(0, p.inv - dt)

  updateEnemies(dt)
  if (s.mode !== 'play') return
  updateBalls(dt, s.mouseHeld)
  if (s.pendingThrow && s.pendingThrow.elapsed >= s.pendingThrow.releaseMs) {
    releaseProjectile(s.pendingThrow)
  }
  if (!s.enemies.length) {
    if (s.wave >= TOTAL_WAVES) {
      finish('won', 'Your flame still burns!', `All ${TOTAL_WAVES} waves cleared! Seed ${seedLabel()} · ${s.kills} enemies down · ${Math.round(s.rollDistance)} px rolled · ${s.shotsFired} throws · ${s.ballHits} hits.`, 'Play again')
    } else {
      finish('upgrade', `Wave ${s.wave} clear`, 'Choose one upgrade. Your seed and weather shape each run; room layouts vary across the 20 waves.', 'Choose upgrade')
    }
  }
  hud()
}

function drawSnow() {
  for (const mark of s.snowMarks) {
    const alpha = Math.min(0.28, 0.24 * mark.depth / Math.max(mark.initialDepth, 0.001))
    const r = mark.radius
    const scuff = ctx.createRadialGradient(mark.x, mark.y, r * 0.08, mark.x, mark.y, r)
    scuff.addColorStop(0, `rgba(99, 145, 163, ${alpha})`)
    scuff.addColorStop(0.55, `rgba(119, 164, 180, ${alpha * 0.62})`)
    scuff.addColorStop(1, 'rgba(150, 192, 205, 0)')
    ctx.fillStyle = scuff
    ctx.beginPath()
    ctx.arc(mark.x, mark.y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function renderPosition(body, alpha) {
  const prevX = body.prevX ?? body.x
  const prevY = body.prevY ?? body.y
  return { x: prevX + (body.x - prevX) * alpha, y: prevY + (body.y - prevY) * alpha }
}

function drawBall(b, position) {
  const x = position.x
  const y = position.y
  const r = b.size
  ctx.save()
  const fadeProgress = Math.max(0, Math.min(1, (b.idleTime - BALL_IDLE_FADE_DELAY) / BALL_IDLE_FADE_DURATION))
  ctx.globalAlpha = 1 - fadeProgress
  ctx.translate(x, y)
  ctx.rotate(b.rotation)
  if (s.gripBallId === b.id && s.mouseHeld) {
    ctx.strokeStyle = 'rgba(46, 130, 157, .55)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, r + 3, 0, Math.PI * 2)
    ctx.stroke()
  }
  const shine = ctx.createRadialGradient(-r * 0.34, -r * 0.4, r * 0.08, 0, 0, r * 1.18)
  shine.addColorStop(0, '#ffffff')
  shine.addColorStop(0.58, '#d9f3fc')
  shine.addColorStop(1, b.punched ? '#e5ad62' : '#8ec4da')
  ctx.fillStyle = shine
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = b.punched ? '#b37b35' : '#528aa0'
  ctx.lineWidth = Math.max(1, r * 0.075)
  ctx.stroke()
  ctx.strokeStyle = '#7db3c9'
  ctx.lineWidth = Math.max(1, r * 0.06)
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.35, r * 0.91, 0, -Math.PI * 0.76, Math.PI * 0.76)
  ctx.stroke()
  ctx.fillStyle = '#78adc3'
  for (const [x, y] of [[-0.48, -0.28], [0.22, -0.56], [0.46, 0.31], [-0.19, 0.55]]) {
    ctx.beginPath()
    ctx.arc(x * r, y * r, Math.max(0.8, r * 0.055), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function draw(alpha = 1) {
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#e0f0f5'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = 'rgba(160, 199, 212, .25)'
  for (const speck of SNOW_SPECKS) {
    ctx.beginPath()
    ctx.arc(speck.x, speck.y, speck.r, 0, Math.PI * 2)
    ctx.fill()
  }
  drawSnow()
  for (const w of s.walls) {
    ctx.fillStyle = '#91aebb'
    ctx.fillRect(w.x + 4, w.y + 5, w.w, w.h)
    ctx.fillStyle = '#a9c2cc'
    ctx.fillRect(w.x, w.y, w.w, w.h)
    ctx.strokeStyle = '#799ba8'
    ctx.lineWidth = 2
    ctx.strokeRect(w.x, w.y, w.w, w.h)
    ctx.fillStyle = '#d8eef2'
    ctx.fillRect(w.x + 2, w.y + 2, Math.max(0, w.w - 4), Math.min(4, w.h - 4))
  }
  for (const e of s.enemies) {
    const enemyPosition = renderPosition(e, alpha)
    if (e.attackWindup > 0) {
      const target = findEnemyTarget(e.attackTarget)
      if (target) {
        ctx.strokeStyle = '#efb45f'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(enemyPosition.x, enemyPosition.y)
        ctx.lineTo(target.x, target.y)
        ctx.stroke()
        ctx.strokeStyle = '#ffd98e'
        ctx.beginPath()
        ctx.arc(target.x, target.y, target.r + 9 + Math.sin(e.attackWindup * 24) * 2, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    ctx.fillStyle = e.flash > 0 ? '#fff' : '#985d67'
    ctx.beginPath()
    ctx.arc(enemyPosition.x, enemyPosition.y, e.r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillRect(enemyPosition.x - 6, enemyPosition.y - 3, 3, 3)
    ctx.fillRect(enemyPosition.x + 3, enemyPosition.y - 3, 3, 3)
  }
  const p = s.p
  const playerPosition = renderPosition(p, alpha)
  const pose = playerPose(s)
  const foreground = []
  for (const b of s.balls) {
    const pos = renderPosition(b, alpha)
    let behind = pos.y < playerPosition.y - 1
    if (pose.rollId === b.id) {
      const contact = ballContact(pose, b.size)
      pos.x = playerPosition.x + contact.x
      pos.y = playerPosition.y + contact.y
      behind = pose.row > 2
    } else if (s.pendingThrow?.ballId === b.id && pose.kind) {
      const contact = ballContact(pose, b.size)
      pos.x = playerPosition.x + contact.x
      pos.y = playerPosition.y + contact.y
      const overhead = pose.kind === 'medium' && pose.frame === 2
      const backswing = pose.kind === 'light' && pose.frame === 1
      behind = pose.row > 2 && !overhead && !backswing
    } else if (b.launch) {
      const age = Math.max(0, b.launch.age - (1 - alpha) * FIXED_STEP * 1000)
      const weight = Math.max(0, 1 - age / b.launch.duration)
      pos.x += b.launch.dx * weight
      pos.y += b.launch.dy * weight
    }
    if (behind) drawBall(b, pos)
    else foreground.push([b, pos])
  }
  drawCandle(ctx, pose, playerPosition, p.inv > 0)
  for (const [ball, position] of foreground) drawBall(ball, position)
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
loadCandle().then(() => {
  spritesReady = true
  const start = document.querySelector('#start')
  start.disabled = false
  start.textContent = 'Start run'
  requestAnimationFrame(frame)
}).catch(error => {
  console.error(error)
  document.querySelector('#message').textContent = 'Could not load the player sprites. Reload to try again.'
})
