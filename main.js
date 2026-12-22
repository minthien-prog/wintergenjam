const canvas = document.querySelector('#game')
const ctx = canvas.getContext('2d')
const hint = document.querySelector('#hint')
const overlay = document.querySelector('#overlay')
const waveUI = document.querySelector('#wave')
const healthUI = document.querySelector('#health')
const sizeUI = document.querySelector('#size')

const W = 960
const H = 540
const PLAYER_RADIUS = 15
const SNOW_TILE = 48
const MAX_BALLS = 5
const MAX_BALL_SIZE = 50
canvas.width = W
canvas.height = H

const ROOM_LAYOUTS = [
  { name: 'Pillar Hall', walls: [{ x: 280, y: 112, w: 38, h: 316 }, { x: 642, y: 112, w: 38, h: 316 }] },
  { name: 'Zigzag Pass', walls: [{ x: 220, y: 112, w: 32, h: 242 }, { x: 220, y: 112, w: 282, h: 32 }, { x: 708, y: 186, w: 32, h: 242 }, { x: 458, y: 396, w: 282, h: 32 }] },
  { name: 'Ice Garden', walls: [{ x: 350, y: 132, w: 90, h: 42 }, { x: 520, y: 132, w: 90, h: 42 }, { x: 350, y: 366, w: 90, h: 42 }, { x: 520, y: 366, w: 90, h: 42 }, { x: 252, y: 245, w: 92, h: 42 }, { x: 616, y: 245, w: 92, h: 42 }, { x: 432, y: 88, w: 96, h: 34 }, { x: 432, y: 418, w: 96, h: 34 }] }
]

let keys = new Set()
let last = 0
let s

function reset() {
  s = {
    p: { x: W / 2, y: H / 2, hp: 5, inv: 0, faceX: 1, faceY: 0 },
    balls: [], nextBallId: 1, enemies: [], walls: [], snow: [],
    room: 0, roomName: '', wave: 1, kills: 0, mode: 'title',
    upgraded: false, damage: 0
  }
  makeSnowGrid()
  setRoom(0)
  spawnBall()
  overlay.hidden = false
  document.querySelector('#title').textContent = 'Roll it. Ram them.'
  document.querySelector('#message').textContent = 'Press Shift away from other balls to start another (up to five). Hold Shift while pushing to roll and grow a ball over fresh snow. Press Space beside it to punch-launch it. Larger balls hit harder but launch slower. Enemies attack you and can damage balls. Used snow regrows.'
  document.querySelector('#start').textContent = 'Start run'
  hint.textContent = `${s.roomName} · Shift roll · Space punch`
  hud()
}

function makeSnowGrid() {
  s.snow = []
  for (let y = 0; y < H; y += SNOW_TILE) {
    for (let x = 0; x < W; x += SNOW_TILE) s.snow.push({ x, y, charge: 1, delay: 0 })
  }
}

function circleHitsWall(x, y, r, w) {
  const qx = Math.max(w.x, Math.min(w.x + w.w, x))
  const qy = Math.max(w.y, Math.min(w.y + w.h, y))
  return (x - qx) ** 2 + (y - qy) ** 2 < r * r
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

function findBallSpot(x, y, r, ignore = null) {
  const clear = (cx, cy) => openSpot(cx, cy, r, s.p, PLAYER_RADIUS + 8) &&
    s.enemies.every(e => Math.hypot(cx - e.x, cy - e.y) >= r + e.r + 18) &&
    s.balls.every(b => b === ignore || Math.hypot(cx - b.x, cy - b.y) >= r + b.size + 8)
  if (clear(x, y)) return { x, y }
  for (let ring = 20; ring <= 420; ring += 20) {
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16
      const cx = x + Math.cos(a) * ring
      const cy = y + Math.sin(a) * ring
      if (clear(cx, cy)) return { x: cx, y: cy }
    }
  }
  for (let gy = r + 8; gy < H - r; gy += 22) {
    for (let gx = r + 8; gx < W - r; gx += 22) {
      if (clear(gx, gy)) return { x: gx, y: gy }
    }
  }
  return null
}

function spawnBall() {
  if (s.balls.length >= MAX_BALLS) {
    hint.textContent = `You can roll up to ${MAX_BALLS} balls at once`
    return false
  }
  const r = 10
  const spot = findBallSpot(s.p.x + s.p.faceX * 58, s.p.y + s.p.faceY * 58, r)
  if (!spot) {
    hint.textContent = 'No clear snowball space nearby'
    return false
  }
  s.balls.push({
    id: s.nextBallId++, x: spot.x, y: spot.y, size: r,
    hp: 3, maxHp: 3, vx: 0, vy: 0, rotation: 0,
    punched: false, rolling: false, hitCooldown: 0
  })
  hud()
  return true
}

function setRoom(index) {
  if (!s) return
  const layout = ROOM_LAYOUTS[index % ROOM_LAYOUTS.length]
  s.room = index % ROOM_LAYOUTS.length
  s.roomName = layout.name
  s.walls = layout.walls.map(w => ({ ...w }))
  const playerSpot = findOpenSpot(s.p.x, s.p.y, PLAYER_RADIUS)
  s.p.x = playerSpot.x
  s.p.y = playerSpot.y
  const relocatedBalls = []
  for (const b of s.balls) {
    const spot = findBallSpot(b.x, b.y, b.size, b)
    if (!spot) continue
    b.x = spot.x
    b.y = spot.y
    b.vx = 0
    b.vy = 0
    b.punched = false
    relocatedBalls.push(b)
  }
  s.balls = relocatedBalls
  makeSnowGrid()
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

function hud() {
  waveUI.textContent = `${Math.min(s.wave, 3)} / 3`
  healthUI.textContent = '♥ '.repeat(Math.max(0, s.p.hp)).trim() || 'Melted'
  if (!s.balls.length) sizeUI.textContent = 'Shift to roll'
  else {
    const largest = Math.max(...s.balls.map(b => b.size))
    sizeUI.textContent = `${s.balls.length} · ${Math.round(largest)} max`
  }
}

function enemySpot(r) {
  for (let n = 0; n < 100; n++) {
    const a = Math.random() * Math.PI * 2
    const d = 300 + Math.random() * 140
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
  for (let i = 0; i < 1 + s.wave; i++) {
    const r = 15 + Math.min(s.wave, 5)
    const spot = enemySpot(r)
    s.enemies.push({
      x: spot.x, y: spot.y, hp: s.wave > 2 ? 3 : 2, r,
      speed: 27 + s.wave * 4, stun: 0, hitCooldown: 0,
      attackCooldown: 0.45 + i * 0.12, attackWindup: 0,
      attackTarget: null, vx: 0, vy: 0, flash: 0
    })
  }
  if (!s.balls.length) spawnBall()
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

function enemyTarget(e) {
  const targets = [{ kind: 'player', id: 0, x: s.p.x, y: s.p.y, r: PLAYER_RADIUS }]
  for (const b of s.balls) targets.push({ kind: 'ball', id: b.id, x: b.x, y: b.y, r: b.size })
  targets.sort((a, b) => Math.hypot(e.x - a.x, e.y - a.y) - a.r * 0.2 - (Math.hypot(e.x - b.x, e.y - b.y) - b.r * 0.2))
  return targets[0]
}

function findEnemyTarget(e, ref) {
  if (!ref) return null
  if (ref.kind === 'player') return { kind: 'player', id: 0, x: s.p.x, y: s.p.y, r: PLAYER_RADIUS }
  const b = s.balls.find(ball => ball.id === ref.id)
  return b ? { kind: 'ball', id: b.id, x: b.x, y: b.y, r: b.size, ball: b } : null
}

function performEnemyAttack(e) {
  const target = findEnemyTarget(e, e.attackTarget)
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
    if (s.p.hp <= 0) {
      finish('lost', 'Snowman melted', 'The cold caught up. Keep moving, and watch for enemy attack windups.', 'Play again')
    }
  } else if (target.ball.hitCooldown <= 0) {
    const b = target.ball
    b.hp--
    b.hitCooldown = 0.72
    b.vx += nx * 125
    b.vy += ny * 125
    if (b.hp <= 0) s.balls = s.balls.filter(ball => ball !== b)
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
      continue
    }
    if (e.attackWindup > 0) {
      e.attackWindup -= dt
      if (e.attackWindup <= 0) performEnemyAttack(e)
      continue
    }
    const target = enemyTarget(e)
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
  if (s.mode !== 'title') return
  s.mode = 'play'
  overlay.hidden = true
  hint.textContent = `${s.roomName} · Shift roll · Space punch`
  spawn()
}

function finish(mode, title, message, button) {
  s.mode = mode
  overlay.hidden = false
  document.querySelector('#title').textContent = title
  document.querySelector('#message').textContent = message
  document.querySelector('#actions').replaceChildren()
  if (mode === 'upgrade') {
    for (const [label, apply] of [['Packed Snow · stronger hits', () => s.damage++], ['Cold Core · +2 heat', () => s.p.hp = Math.min(7, s.p.hp + 2)]]) {
      const b = document.createElement('button')
      b.className = 'start'
      b.textContent = label
      b.style.margin = '4px'
      b.addEventListener('click', () => chooseUpgrade(apply))
      document.querySelector('#actions').append(b)
    }
  } else {
    const b = document.createElement('button')
    b.className = 'start'
    b.id = 'start'
    b.textContent = button
    b.addEventListener('click', () => reset())
    document.querySelector('#actions').append(b)
  }
}

function chooseUpgrade(apply) {
  if (s.mode !== 'upgrade') return
  apply()
  s.wave++
  setRoom(s.wave - 1)
  s.mode = 'play'
  s.upgraded = true
  overlay.hidden = true
  spawn()
  hint.textContent = `${s.roomName} · Shift roll · Space punch`
  hud()
}

function punchBall() {
  const candidates = s.balls.filter(b => !b.punched && Math.hypot(b.x - s.p.x, b.y - s.p.y) <= PLAYER_RADIUS + b.size + 48)
  candidates.sort((a, b) => Math.hypot(a.x - s.p.x, a.y - s.p.y) - Math.hypot(b.x - s.p.x, b.y - s.p.y))
  const b = candidates[0]
  if (!b) return
  const dx = b.x - s.p.x
  const dy = b.y - s.p.y
  const d = Math.hypot(dx, dy) || 1
  const speed = Math.max(210, 420 - b.size * 3.2)
  b.punched = true
  b.rolling = false
  b.vx = dx / d * speed
  b.vy = dy / d * speed
}

function updateSnow(dt) {
  for (const cell of s.snow) {
    if (cell.delay > 0) cell.delay = Math.max(0, cell.delay - dt)
    else cell.charge = Math.min(1, cell.charge + 0.24 * dt)
  }
}

function useSnow(b, distance) {
  if (distance <= 0 || b.size >= MAX_BALL_SIZE) return
  const x = Math.min(W - 1, Math.max(0, b.x))
  const y = Math.min(H - 1, Math.max(0, b.y))
  const col = Math.floor(x / SNOW_TILE)
  const row = Math.floor(y / SNOW_TILE)
  const cell = s.snow.find(c => c.x / SNOW_TILE === col && c.y / SNOW_TILE === row)
  if (!cell || cell.charge <= 0) return
  const used = Math.min(cell.charge, distance * 0.009)
  cell.charge = Math.max(0, cell.charge - used)
  cell.delay = 2.8
  b.size = Math.min(MAX_BALL_SIZE, b.size + used * 4.8)
}

function hurtEnemy(e, b, speed) {
  const damage = Math.max(1, 1 + Math.floor(Math.max(0, b.size - 10) / 15) + Math.floor(Math.max(0, speed - 150) / 160) + s.damage)
  e.hp -= damage
  e.flash = 0.16
  e.hitCooldown = 0.48
  const dx = e.x - b.x
  const dy = e.y - b.y
  const d = Math.hypot(dx, dy) || 1
  const nx = dx / d
  const ny = dy / d
  const shove = 95 + speed * 0.5 + b.size * 3
  e.vx += nx * shove
  e.vy += ny * shove
  e.stun = 0.42
  e.attackWindup = 0
  e.attackTarget = null
  e.path = null
  const overlap = e.r + b.size - d + 2
  if (overlap > 0) { e.x += nx * overlap; e.y += ny * overlap }
  resolveCircleWalls(e, e.r, 0.3)
  if (e.hp <= 0) {
    s.enemies = s.enemies.filter(enemy => enemy !== e)
    s.kills++
  }
}

function removeBall(b) {
  s.balls = s.balls.filter(ball => ball !== b)
}

function updateBalls(dt, playerMoveX, playerMoveY, pushing) {
  const breakSet = new Set()
  for (const b of s.balls) {
    b.rolling = false
    b.hitCooldown = Math.max(0, b.hitCooldown - dt)
    const oldX = b.x
    const oldY = b.y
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
    resolveCircleWalls(b, b.size, 0.08)

    const dx = b.x - s.p.x
    const dy = b.y - s.p.y
    const dist = Math.hypot(dx, dy) || 1
    const minDist = PLAYER_RADIUS + b.size
    if (dist < minDist) {
      if (b.punched) {
        breakSet.add(b)
        continue
      }
      const nx = dx / dist
      const ny = dy / dist
      const overlap = minDist - dist
      s.p.x = Math.max(PLAYER_RADIUS, Math.min(W - PLAYER_RADIUS, s.p.x - nx * overlap))
      s.p.y = Math.max(PLAYER_RADIUS, Math.min(H - PLAYER_RADIUS, s.p.y - ny * overlap))
      resolveCircleWalls(s.p, PLAYER_RADIUS)
      const speedToward = dt > 0 ? Math.max(0, (playerMoveX * nx + playerMoveY * ny) / dt) : 0
      if (pushing && speedToward > 0) {
        const along = b.vx * nx + b.vy * ny
        const impulse = Math.max(0, speedToward * 0.78 - along) * 0.78
        b.vx += nx * impulse
        b.vy += ny * impulse
        b.rolling = true
      }
    }

    const travel = Math.hypot(b.x - oldX, b.y - oldY)
    b.rotation += travel / Math.max(b.size, 1)
    if (b.rolling) useSnow(b, travel)
    const friction = Math.pow(b.punched ? 0.5 : 0.32, dt)
    b.vx *= friction
    b.vy *= friction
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
      const d = Math.hypot(dx, dy) || 1
      const min = a.size + b.size
      if (d >= min) continue
      if (a.punched) breakSet.add(a)
      if (b.punched) breakSet.add(b)
      if (!a.punched && !b.punched) {
        const overlap = min - d
        const nx = dx / d
        const ny = dy / d
        a.x -= nx * overlap * 0.5
        a.y -= ny * overlap * 0.5
        b.x += nx * overlap * 0.5
        b.y += ny * overlap * 0.5
        const av = a.vx * nx + a.vy * ny
        const bv = b.vx * nx + b.vy * ny
        if (av > bv) {
          a.vx += nx * (bv - av) * 0.35
          a.vy += ny * (bv - av) * 0.35
          b.vx += nx * (av - bv) * 0.35
          b.vy += ny * (av - bv) * 0.35
        }
      }
    }
  }
  for (const b of breakSet) removeBall(b)
}

function update(dt) {
  if (s.mode !== 'play') return
  updateSnow(dt)
  const p = s.p
  const dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))
  const dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'))
  const len = Math.hypot(dx, dy) || 1
  const oldX = p.x
  const oldY = p.y
  p.x = Math.max(PLAYER_RADIUS, Math.min(W - PLAYER_RADIUS, p.x + dx / len * 170 * dt))
  p.y = Math.max(PLAYER_RADIUS, Math.min(H - PLAYER_RADIUS, p.y + dy / len * 170 * dt))
  resolveCircleWalls(p, PLAYER_RADIUS)
  if (dx || dy) { p.faceX = dx / len; p.faceY = dy / len }
  p.inv = Math.max(0, p.inv - dt)

  updateEnemies(dt)
  if (s.mode !== 'play') return
  updateBalls(dt, p.x - oldX, p.y - oldY, keys.has('shift'))
  if (!s.enemies.length) {
    if (s.wave >= 3) finish('won', 'Snowman survives!', 'Three waves down. Your snowballs did the job.', 'Play again')
    else finish('upgrade', 'Wave clear', 'Choose a modifier: Packed Snow (more damage) or Cold Core (+2 heat).', 'Choose modifier')
  }
  hud()
}

function drawSnow() {
  for (const cell of s.snow) {
    if (cell.charge >= 0.995) continue
    const used = 1 - cell.charge
    ctx.fillStyle = `rgba(105, 151, 169, ${0.12 + used * 0.32})`
    ctx.fillRect(cell.x + 1, cell.y + 1, SNOW_TILE - 2, SNOW_TILE - 2)
    ctx.fillStyle = `rgba(68, 109, 127, ${0.08 + used * 0.14})`
    ctx.beginPath()
    ctx.ellipse(cell.x + SNOW_TILE / 2, cell.y + SNOW_TILE / 2, 10 + used * 10, 5 + used * 6, -0.3, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawBall(b) {
  const r = b.size
  ctx.save()
  ctx.translate(b.x, b.y)
  ctx.rotate(b.rotation)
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
  const barW = Math.max(28, r * 1.35)
  const barY = b.y - r - 10
  ctx.fillStyle = '#163249'
  ctx.fillRect(b.x - barW / 2, barY, barW, 5)
  ctx.fillStyle = b.hp <= 1 ? '#e86f75' : '#7fe0b0'
  ctx.fillRect(b.x - barW / 2, barY, barW * Math.max(0, b.hp / b.maxHp), 5)
  ctx.strokeStyle = '#f1fbff'
  ctx.lineWidth = 1
  ctx.strokeRect(b.x - barW / 2, barY, barW, 5)
}

function draw() {
  ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = '#d7edf5'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = '#c1e0eb'
  ctx.lineWidth = 1
  for (let x = 0; x < W; x += SNOW_TILE) {
    for (let y = 0; y < H; y += SNOW_TILE) ctx.strokeRect(x, y, SNOW_TILE, SNOW_TILE)
  }
  drawSnow()
  ctx.fillStyle = '#b2d5e3'
  for (const [x, y, r] of [[82, 100, 3], [166, 408, 4], [878, 175, 3], [754, 458, 3]]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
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
    if (e.attackWindup > 0) {
      const target = findEnemyTarget(e, e.attackTarget)
      if (target) {
        ctx.strokeStyle = '#efb45f'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(e.x, e.y)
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
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillRect(e.x - 6, e.y - 3, 3, 3)
    ctx.fillRect(e.x + 3, e.y - 3, 3, 3)
  }
  const p = s.p
  for (const b of s.balls) drawBall(b)
  ctx.globalAlpha = p.inv > 0 ? 0.5 : 1
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(p.x, p.y + 9, PLAYER_RADIUS, 0, Math.PI * 2)
  ctx.arc(p.x, p.y - 7, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#7da6b5'
  ctx.stroke()
  ctx.fillStyle = '#263745'
  ctx.fillRect(p.x - 5, p.y - 11, 3, 3)
  ctx.fillRect(p.x + 3, p.y - 11, 3, 3)
  ctx.globalAlpha = 1
}

function frame(t) {
  const dt = Math.min(0.04, (t - last) / 1000 || 0)
  last = t
  update(dt)
  draw()
  requestAnimationFrame(frame)
}

document.querySelector('#start').addEventListener('click', () => {
  if (s.mode === 'title') begin()
  else reset()
})

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase()
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault()
  const freshPress = !keys.has(k)
  keys.add(k)
  if (k === 'shift' && freshPress && s.mode === 'play') {
    const nearby = s.balls.some(b => !b.punched && Math.hypot(b.x - s.p.x, b.y - s.p.y) <= PLAYER_RADIUS + b.size + 78)
    if (!nearby) spawnBall()
  }
  if (k === ' ' && freshPress && s.mode === 'play') punchBall()
  if (k === 'enter' && s.mode === 'title') begin()
  if (k === 'r' && s.mode !== 'play') reset()
  if (s.mode === 'upgrade' && (k === '1' || k === '2')) chooseUpgrade(() => k === '1' ? s.damage++ : s.p.hp = Math.min(7, s.p.hp + 2))
})

window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()))
window.addEventListener('blur', () => keys.clear())
reset()
requestAnimationFrame(frame)
