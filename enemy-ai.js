import { ENEMIES, waveRoster } from './enemy-roster.js'

const TAU = Math.PI * 2

const FALLBACK_COLORS = {
  snap: '#a84452',
  ram: '#7a5268',
  quill: '#586985',
  bell: '#7e6a4b',
  jack: '#4b7b94',
  broom: '#8c5a42',
  piper: '#8a4c78',
  kettle: '#685b58',
  rook: '#4f5d73',
  moth: '#458576',
  matron: '#4d2b59',
  stag: '#2c4f6e'
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

function normalize(dx, dy, fallbackX = 0, fallbackY = 1) {
  const d = Math.hypot(dx, dy)
  if (d > 1e-6) return { x: dx / d, y: dy / d, d }
  return { x: fallbackX, y: fallbackY, d: 0 }
}

function turnToward(e, targetX, targetY, maxRate, dt) {
  const dx = targetX - e.x
  const dy = targetY - e.y
  if (dx * dx + dy * dy < 1e-4) return
  const current = Math.atan2(e.faceY, e.faceX)
  const target = Math.atan2(dy, dx)
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  const step = Math.min(Math.abs(delta), maxRate * dt)
  const next = current + Math.sign(delta) * step
  e.faceX = Math.cos(next)
  e.faceY = Math.sin(next)
}

function clearLength(walls, W, H, x, y, dx, dy, range, padding = 0) {
  let dist = range
  const invX = 1 / (dx || 1e-10)
  const invY = 1 / (dy || 1e-10)

  // Arena bounds
  if (dx > 1e-6) dist = Math.min(dist, (W - padding - x) * invX)
  else if (dx < -1e-6) dist = Math.min(dist, (padding - x) * invX)
  if (dy > 1e-6) dist = Math.min(dist, (H - padding - y) * invY)
  else if (dy < -1e-6) dist = Math.min(dist, (padding - y) * invY)

  for (const wall of walls) {
    const x0 = (wall.x - padding - x) * invX
    const x1 = (wall.x + wall.w + padding - x) * invX
    const y0 = (wall.y - padding - y) * invY
    const y1 = (wall.y + wall.h + padding - y) * invY
    const near = Math.max(0, Math.min(x0, x1), Math.min(y0, y1))
    const far = Math.min(Math.max(x0, x1), Math.max(y0, y1))
    if (near <= far) dist = Math.min(near, dist)
  }
  return Math.max(0, dist)
}

function emitImpact(s, x, y, r, duration = 0.28, rgb = null) {
  s.hazards.push({ kind: 'impact', x, y, r, time: duration, duration, rgb })
}

function emitShot(s, x, y, angle, speed, r, range) {
  const vx = Math.cos(angle) * speed
  const vy = Math.sin(angle) * speed
  s.hazards.push({
    kind: 'shot',
    x, y, prevX: x, prevY: y,
    vx, vy, r,
    remaining: range
  })
}

function emitBlast(s, x, y, r = 42, duration = 1.05) {
  s.hazards.push({
    kind: 'blast',
    x, y, r,
    time: duration,
    duration
  })
}

function coneHitsPlayer(s, ox, oy, dx, dy, range, halfAngle, env) {
  const px = s.p.x - ox
  const py = s.p.y - oy
  const d = Math.hypot(px, py)
  if (d > range + env.playerRadius * 0.72) return false
  if (d > 1e-4) {
    const angleToPlayer = Math.atan2(py, px)
    const coneAngle = Math.atan2(dy, dx)
    const diff = Math.abs(Math.atan2(Math.sin(angleToPlayer - coneAngle), Math.cos(angleToPlayer - coneAngle)))
    const angularSlack = Math.asin(clamp(env.playerRadius * 0.65 / Math.max(d, env.playerRadius), 0, 1))
    if (diff > halfAngle + angularSlack) return false
  }
  return env.lineClear(ox, oy, s.p.x, s.p.y)
}

export function enemyAnimState(e) {
  if (e.attackWindup > 0) return 'windup'
  if (e.attackAnim > 0 || e.activeAction) return 'attack'
  if (e.walking) return 'walk'
  return 'idle'
}

export function spawnWaveEnemies(s, env) {
  const roster = waveRoster(s.wave, s.rng)
  let featured = null
  for (let i = 0; i < roster.length; i++) {
    const entry = roster[i]
    const type = typeof entry === 'string' ? entry : entry.type
    const isElite = typeof entry === 'object' && !!entry.elite
    const spec = ENEMIES[type]
    const radius = isElite ? Math.round(spec.radius * 1.14) : spec.radius
    const hp = isElite ? Math.round(spec.hp * 1.65) : spec.hp
    const spot = env.enemySpot(radius)
    const dir = normalize(s.p.x - spot.x, s.p.y - spot.y, 0, 1)
    const enemy = {
      type,
      elite: isElite,
      x: spot.x,
      y: spot.y,
      prevX: spot.x,
      prevY: spot.y,
      r: radius,
      hp,
      maxHp: hp,
      speed: spec.speed * s.weather.enemySpeedMultiplier * (isElite ? 1.06 : 1),
      boss: spec.boss,
      vx: 0,
      vy: 0,
      moveVx: 0,
      moveVy: 0,
      vxRender: 0,
      vyRender: 0,
      faceX: dir.x,
      faceY: dir.y,
      walking: false,
      animMs: 0,
      attackAnim: 0,
      animState: 'idle',
      airborne: 0,
      stun: 0,
      chillTimer: 0,
      hitCooldown: 0,
      flash: 0,
      shieldFlash: 0,
      healFlash: 0,
      attackCooldown: spec.boss ? 0.35 : 0.24 + i * 0.11,
      attackWindup: 0,
      attackTarget: null,
      activeAction: null,
      path: null,
      pathTimer: 0,
      stuckTimer: 0,
      flankSign: s.rng() < 0.5 ? -1 : 1,
      patternStep: 0,
      spokePhase: s.rng() * TAU,
      phase2: false,
      chainCharges: 0
    }
    s.enemies.push(enemy)

    if (spec.boss) {
      featured = { type, spec }
    } else if (!s.seenEnemies.has(type)) {
      s.seenEnemies.add(type)
      if (!featured) featured = { type, spec }
    }
  }
  return featured
}

const SQRT2 = Math.SQRT2
const NAV_STEP = 20
const NAV_DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2]
]
const navGridCache = new WeakMap()

function getNavGrid(s, r, env) {
  let byRadius = navGridCache.get(s.walls)
  if (!byRadius) {
    byRadius = new Map()
    navGridCache.set(s.walls, byRadius)
  }
  const key = Math.round(r * 2)
  let grid = byRadius.get(key)
  if (grid) return grid

  const pad = r + 3
  const cols = Math.max(1, Math.floor((env.W - 2 * pad) / NAV_STEP) + 1)
  const rows = Math.max(1, Math.floor((env.H - 2 * pad) / NAV_STEP) + 1)
  const total = cols * rows
  const xs = new Float32Array(total)
  const ys = new Float32Array(total)
  const valid = new Uint8Array(total)
  const wallCost = new Float32Array(total)

  for (let row = 0; row < rows; row++) {
    const y = pad + row * NAV_STEP
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col
      const x = pad + col * NAV_STEP
      xs[i] = x
      ys[i] = y
      const ok = env.openSpot(x, y, r)
      valid[i] = ok ? 1 : 0
      if (ok) {
        // Soft preference for open lanes over grazing wall surfaces
        wallCost[i] = env.openSpot(x, y, r + 9) ? 0 : 0.38
      }
    }
  }

  grid = { cols, rows, total, pad, xs, ys, valid, wallCost }
  byRadius.set(key, grid)
  return grid
}

function circleLineClear(s, env, ax, ay, bx, by, r) {
  if (ax < r || ax > env.W - r || ay < r || ay > env.H - r) return false
  if (bx < r || bx > env.W - r || by < r || by > env.H - r) return false

  const dx = bx - ax
  const dy = by - ay
  const invX = Math.abs(dx) > 1e-8 ? 1 / dx : Infinity
  const invY = Math.abs(dy) > 1e-8 ? 1 / dy : Infinity

  for (let i = 0; i < s.walls.length; i++) {
    const w = s.walls[i]
    const minX = w.x - r
    const maxX = w.x + w.w + r
    const minY = w.y - r
    const maxY = w.y + w.h + r

    let tmin = 0
    let tmax = 1

    if (invX === Infinity) {
      if (ax < minX || ax > maxX) continue
    } else {
      let tx1 = (minX - ax) * invX
      let tx2 = (maxX - ax) * invX
      if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp }
      if (tx1 > tmin) tmin = tx1
      if (tx2 < tmax) tmax = tx2
      if (tmin > tmax) continue
    }

    if (invY === Infinity) {
      if (ay < minY || ay > maxY) continue
    } else {
      let ty1 = (minY - ay) * invY
      let ty2 = (maxY - ay) * invY
      if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp }
      if (ty1 > tmin) tmin = ty1
      if (ty2 < tmax) tmax = ty2
      if (tmin > tmax) continue
    }

    if (tmin <= tmax && tmax >= 0 && tmin <= 1) return false
  }
  return true
}

function smoothPath(s, env, from, rawPath, goal, r) {
  const clearR = r + 1.5
  const full = rawPath.slice()
  if (env.openSpot(goal.x, goal.y, r)) {
    const last = full[full.length - 1]
    if (!last || Math.hypot(last.x - goal.x, last.y - goal.y) > 4) {
      full.push({ x: goal.x, y: goal.y })
    }
  }
  if (full.length <= 1) return full

  const smoothed = []
  let anchorX = from.x
  let anchorY = from.y
  let idx = 0

  while (idx < full.length) {
    let furthest = idx
    for (let probe = full.length - 1; probe > idx; probe--) {
      if (circleLineClear(s, env, anchorX, anchorY, full[probe].x, full[probe].y, clearR)) {
        furthest = probe
        break
      }
    }
    const wp = full[furthest]
    smoothed.push(wp)
    anchorX = wp.x
    anchorY = wp.y
    idx = furthest + 1
  }
  return smoothed
}

function enemyPath(s, from, to, r, env) {
  if (circleLineClear(s, env, from.x, from.y, to.x, to.y, r + 1.5)) {
    return [{ x: to.x, y: to.y }]
  }

  const grid = getNavGrid(s, r, env)
  const { cols, rows, total, pad, xs, ys, valid, wallCost } = grid

  const nearest = p => {
    const estCol = clamp(Math.round((p.x - pad) / NAV_STEP), 0, cols - 1)
    const estRow = clamp(Math.round((p.y - pad) / NAV_STEP), 0, rows - 1)
    const estIdx = estRow * cols + estCol
    if (valid[estIdx]) return estIdx

    let best = -1
    let bestDist = Infinity
    for (let i = 0; i < total; i++) {
      if (!valid[i]) continue
      const dx = xs[i] - p.x
      const dy = ys[i] - p.y
      const d2 = dx * dx + dy * dy
      if (d2 < bestDist) {
        bestDist = d2
        best = i
      }
    }
    return best
  }

  const start = nearest(from)
  const goal = nearest(to)
  if (start < 0 || goal < 0) return []
  if (start === goal) return [{ x: to.x, y: to.y }]

  const goalCol = goal % cols
  const goalRow = (goal / cols) | 0

  const gScore = new Float32Array(total)
  gScore.fill(Infinity)
  const parent = new Int32Array(total)
  parent.fill(-1)
  const closed = new Uint8Array(total)

  // Binary min-heap storing (nodeIndex, fScore)
  const heapNodes = []
  const heapF = []
  const heapPush = (node, f) => {
    let idx = heapNodes.length
    heapNodes.push(node)
    heapF.push(f)
    while (idx > 0) {
      const pIdx = (idx - 1) >> 1
      if (heapF[pIdx] <= f) break
      heapNodes[idx] = heapNodes[pIdx]
      heapF[idx] = heapF[pIdx]
      idx = pIdx
    }
    heapNodes[idx] = node
    heapF[idx] = f
  }
  const heapPop = () => {
    const top = heapNodes[0]
    const lastNode = heapNodes.pop()
    const lastF = heapF.pop()
    const len = heapNodes.length
    if (len > 0) {
      let idx = 0
      while (true) {
        let left = (idx << 1) + 1
        if (left >= len) break
        let smallest = left
        const right = left + 1
        if (right < len && heapF[right] < heapF[left]) smallest = right
        if (heapF[smallest] >= lastF) break
        heapNodes[idx] = heapNodes[smallest]
        heapF[idx] = heapF[smallest]
        idx = smallest
      }
      heapNodes[idx] = lastNode
      heapF[idx] = lastF
    }
    return top
  }

  const octile = (c, rw) => {
    const dx = Math.abs(c - goalCol)
    const dy = Math.abs(rw - goalRow)
    return dx + dy + (SQRT2 - 2) * (dx < dy ? dx : dy)
  }

  gScore[start] = 0
  parent[start] = start
  heapPush(start, octile(start % cols, (start / cols) | 0))

  let found = false
  while (heapNodes.length > 0) {
    const cur = heapPop()
    if (closed[cur]) continue
    if (cur === goal) {
      found = true
      break
    }
    closed[cur] = 1

    const cx = cur % cols
    const cy = (cur / cols) | 0
    const curG = gScore[cur]

    for (let d = 0; d < 8; d++) {
      const dir = NAV_DIRS[d]
      const ox = dir[0]
      const oy = dir[1]
      const nx = cx + ox
      const ny = cy + oy
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
      const nextIdx = ny * cols + nx
      if (!valid[nextIdx] || closed[nextIdx]) continue

      // Strict corner-cutting prevention on diagonals
      if (ox !== 0 && oy !== 0) {
        if (!valid[cy * cols + nx] || !valid[ny * cols + cx]) continue
      }

      const tentativeG = curG + dir[2] + wallCost[nextIdx]
      if (tentativeG < gScore[nextIdx]) {
        gScore[nextIdx] = tentativeG
        parent[nextIdx] = cur
        heapPush(nextIdx, tentativeG + octile(nx, ny))
      }
    }
  }

  if (!found) return []

  const rawPath = []
  for (let i = goal; i !== start && i >= 0; i = parent[i]) {
    rawPath.push({ x: xs[i], y: ys[i] })
  }
  rawPath.reverse()
  return smoothPath(s, env, from, rawPath, to, r)
}

function computeWallRepulsion(s, e, env) {
  let rx = 0
  let ry = 0
  const margin = 13

  for (let i = 0; i < s.walls.length; i++) {
    const w = s.walls[i]
    const qx = clamp(e.x, w.x, w.x + w.w)
    const qy = clamp(e.y, w.y, w.y + w.h)
    const dx = e.x - qx
    const dy = e.y - qy
    const dist = Math.hypot(dx, dy)
    const clearance = dist - e.r
    if (clearance < margin && dist > 1e-4) {
      const t = (margin - Math.max(0, clearance)) / margin
      const strength = t * t
      rx += (dx / dist) * strength
      ry += (dy / dist) * strength
    }
  }

  // Gentle arena-edge glide
  const edgeMargin = 10
  const leftC = e.x - e.r
  if (leftC < edgeMargin) {
    const t = (edgeMargin - Math.max(0, leftC)) / edgeMargin
    rx += t * t * 0.65
  }
  const rightC = env.W - e.r - e.x
  if (rightC < edgeMargin) {
    const t = (edgeMargin - Math.max(0, rightC)) / edgeMargin
    rx -= t * t * 0.65
  }
  const topC = e.y - e.r
  if (topC < edgeMargin) {
    const t = (edgeMargin - Math.max(0, topC)) / edgeMargin
    ry += t * t * 0.65
  }
  const bottomC = env.H - e.r - e.y
  if (bottomC < edgeMargin) {
    const t = (edgeMargin - Math.max(0, bottomC)) / edgeMargin
    ry -= t * t * 0.65
  }

  return { x: rx, y: ry }
}

function computeSeparation(s, e) {
  let sx = 0
  let sy = 0
  for (let i = 0; i < s.enemies.length; i++) {
    const other = s.enemies[i]
    if (other === e || other.airborne > 0.1) continue
    const dx = e.x - other.x
    const dy = e.y - other.y
    const sepRange = e.r + other.r + 18
    const d2 = dx * dx + dy * dy
    if (d2 >= sepRange * sepRange || d2 < 1e-6) continue
    const d = Math.sqrt(d2)
    const t = (sepRange - d) / sepRange
    const weight = t * t
    sx += (dx / d) * weight
    sy += (dy / d) * weight
  }
  return { x: sx, y: sy }
}

function moveEnemyToward(s, e, dt, goal, env, speedScale = 1) {
  const oldX = e.x
  const oldY = e.y
  const chillScale = (e.chillTimer || 0) > 0 ? 0.5 : 1
  const maxSpeed = e.speed * speedScale * chillScale
  const directClear = circleLineClear(s, env, e.x, e.y, goal.x, goal.y, e.r + 1)

  let next = goal
  if (directClear) {
    e.path = null
    e.pathTimer = Math.max(0, (e.pathTimer || 0) - dt)
  } else {
    e.pathTimer = (e.pathTimer || 0) - dt
    const tail = e.path?.at(-1)
    if (!e.path || !e.path.length || e.pathTimer <= 0 || !tail || Math.hypot(tail.x - goal.x, tail.y - goal.y) > 36) {
      e.path = enemyPath(s, e, goal, e.r, env)
      e.pathTimer = 0.35
    }
    const reachRadius = Math.max(11, e.r * 0.62)
    while (e.path?.length) {
      const wpDist = Math.hypot(e.path[0].x - e.x, e.path[0].y - e.y)
      if (wpDist < reachRadius) {
        e.path.shift()
        continue
      }
      // Look-ahead shortcutting: smoothly peel onto the next waypoint as soon as the corner clears
      if (e.path.length > 1 && circleLineClear(s, env, e.x, e.y, e.path[1].x, e.path[1].y, e.r + 1.5)) {
        e.path.shift()
        continue
      }
      break
    }
    if (e.path?.length) next = e.path[0]
  }

  const toNext = normalize(next.x - e.x, next.y - e.y, e.faceX, e.faceY)
  let desVx = 0
  let desVy = 0
  if (toNext.d > 0.5) {
    const isFinalGoal = next === goal || !e.path?.length
    const arrivalScale = isFinalGoal ? clamp(toNext.d / 16, 0.25, 1) : 1
    desVx = toNext.x * maxSpeed * arrivalScale
    desVy = toNext.y * maxSpeed * arrivalScale
  }

  // Soft wall-repulsion sliding + smooth boids separation
  const wallRep = computeWallRepulsion(s, e, env)
  const sep = computeSeparation(s, e)
  desVx += wallRep.x * maxSpeed * 0.72 + sep.x * maxSpeed * 0.85
  desVy += wallRep.y * maxSpeed * 0.72 + sep.y * maxSpeed * 0.85

  const desMag = Math.hypot(desVx, desVy)
  const capSpeed = maxSpeed * 1.06
  if (desMag > capSpeed && desMag > 1e-6) {
    desVx = (desVx / desMag) * capSpeed
    desVy = (desVy / desMag) * capSpeed
  }

  // Velocity-based steering with natural acceleration & turn inertia
  const accelRate = e.boss ? 6.2 : 9.2
  const blend = 1 - Math.exp(-accelRate * dt)
  e.moveVx = (e.moveVx || 0) + (desVx - (e.moveVx || 0)) * blend
  e.moveVy = (e.moveVy || 0) + (desVy - (e.moveVy || 0)) * blend

  const moveSpd = Math.hypot(e.moveVx, e.moveVy)
  if (moveSpd > 0.5) {
    e.x += e.moveVx * dt
    e.y += e.moveVy * dt
    env.resolveCircleWalls(e, e.r)
    env.resolveArenaBounds(e, e.r)
  }

  const dispX = e.x - oldX
  const dispY = e.y - oldY
  const moved = Math.hypot(dispX, dispY)

  // If blocked while trying to advance, dampen into-wall velocity and trigger quick replan
  if (desMag > maxSpeed * 0.25 && moved < maxSpeed * dt * 0.18) {
    e.stuckTimer = (e.stuckTimer || 0) + dt
    if (e.stuckTimer > 0.22) {
      e.pathTimer = 0
      e.stuckTimer = 0
    }
  } else {
    e.stuckTimer = Math.max(0, (e.stuckTimer || 0) - dt * 2)
  }

  if (moved > 0.08) {
    e.walking = true
    e.animMs += moved * 1000 / Math.max(e.speed, 24)
    if (e.type !== 'rook') {
      const actualSpeed = dt > 1e-5 ? moved / dt : 0
      if (actualSpeed > 14) {
        const turnRate = e.boss ? 6.2 : 9.0
        turnToward(e, e.x + dispX * 16, e.y + dispY * 16, turnRate, dt)
      }
    }
  }
}

function moveEnemyAway(s, e, dt, threat, env, speedScale = 0.92) {
  const away = normalize(e.x - threat.x, e.y - threat.y, -e.faceX, -e.faceY)
  const retreatGoal = env.findOpenSpot(
    clamp(e.x + away.x * 90, e.r + 8, env.W - e.r - 8),
    clamp(e.y + away.y * 90, e.r + 8, env.H - e.r - 8),
    e.r
  )
  moveEnemyToward(s, e, dt, retreatGoal, env, speedScale)
}

function findWoundedAlly(s, e, maxRange) {
  let best = null
  let bestRatio = 1
  let bestDist = Infinity
  for (const ally of s.enemies) {
    if (ally === e || ally.hp >= ally.maxHp) continue
    const d = Math.hypot(ally.x - e.x, ally.y - e.y)
    if (d > maxRange) continue
    const ratio = ally.hp / ally.maxHp
    if (ratio < bestRatio - 0.01 || (Math.abs(ratio - bestRatio) <= 0.01 && d < bestDist)) {
      best = ally
      bestRatio = ratio
      bestDist = d
    }
  }
  return best
}

function buildFanAngles(aim, count, spread) {
  const angles = []
  const half = (count - 1) * 0.5
  for (let i = 0; i < count; i++) {
    angles.push(aim + (i - half) * spread)
  }
  return angles
}

function buildRadialAngles(count, phase) {
  const angles = []
  for (let i = 0; i < count; i++) {
    angles.push(phase + i * TAU / count)
  }
  return angles
}

function waveCooldownScale(s) {
  return clamp(1 - Math.max(0, (s.wave || 1) - 1) * 0.012, 0.78, 1)
}

function startEnemyAttack(s, e, env) {
  const spec = ENEMIES[e.type]
  const p = s.p
  const toPlayer = normalize(p.x - e.x, p.y - e.y, e.faceX, e.faceY)
  const d = toPlayer.d
  const los = env.lineClear(e.x, e.y, p.x, p.y)
  const aim = Math.atan2(toPlayer.y, toPlayer.x)

  switch (e.type) {
    case 'snap': {
      if (d > spec.range || !los) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = { kind: 'cone', dx: toPlayer.x, dy: toPlayer.y, halfAngle: 0.58, range: spec.range }
      e.attackWindup = spec.windup
      return true
    }

    case 'ram': {
      if (d > spec.range || !los) return false
      const maxLen = Math.min(315, d + 85)
      const dist = clearLength(s.walls, env.W, env.H, e.x, e.y, toPlayer.x, toPlayer.y, maxLen, e.r + 2)
      if (dist < 28) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = {
        kind: 'charge',
        x: e.x + toPlayer.x * dist,
        y: e.y + toPlayer.y * dist,
        dx: toPlayer.x,
        dy: toPlayer.y,
        r: e.r + 3
      }
      e.attackWindup = spec.windup
      return true
    }

    case 'quill': {
      if (d > spec.range || !los) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = { kind: 'volley', angles: [aim], range: spec.range, r: 5 }
      e.attackWindup = spec.windup
      return true
    }

    case 'bell': {
      if (d > spec.range || !los) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: 96 }
      e.attackWindup = spec.windup
      return true
    }

    case 'jack': {
      if (d > spec.range) return false
      // Predictive leap targeting leading the player's current velocity by 0.35s
      const leadX = clamp(p.x + p.vx * 0.35, e.r + 6, env.W - e.r - 6)
      const leadY = clamp(p.y + p.vy * 0.35, e.r + 6, env.H - e.r - 6)
      const spot = env.findOpenSpot(leadX, leadY, e.r)
      const toSpot = normalize(spot.x - e.x, spot.y - e.y, toPlayer.x, toPlayer.y)
      e.faceX = toSpot.x
      e.faceY = toSpot.y
      e.attackTarget = { kind: 'leap', x: spot.x, y: spot.y, r: 46 }
      e.attackWindup = spec.windup
      return true
    }

    case 'broom': {
      if (d > spec.range || !los) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = {
        kind: 'cone',
        dx: toPlayer.x,
        dy: toPlayer.y,
        halfAngle: e.elite ? Math.PI : 1.0,
        range: e.elite ? spec.range + 12 : spec.range
      }
      e.attackWindup = spec.windup
      return true
    }

    case 'piper': {
      if (d > spec.range || !los) return false
      const count = s.wave >= 11 ? 5 : 3
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = {
        kind: 'volley',
        angles: buildFanAngles(aim, count, 0.22),
        range: spec.range,
        r: 6
      }
      e.attackWindup = spec.windup
      return true
    }

    case 'kettle': {
      if (d > spec.range) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: e.r + 14, mortar: true }
      e.attackWindup = spec.windup
      return true
    }

    case 'rook': {
      if (d > spec.range || !los) return false
      e.attackTarget = { kind: 'cone', dx: e.faceX, dy: e.faceY, halfAngle: 0.68, range: spec.range }
      e.attackWindup = spec.windup
      return true
    }

    case 'moth': {
      const ally = findWoundedAlly(s, e, spec.range)
      if (ally) {
        const toAlly = normalize(ally.x - e.x, ally.y - e.y, e.faceX, e.faceY)
        e.faceX = toAlly.x
        e.faceY = toAlly.y
        e.attackTarget = { kind: 'heal', target: ally, x: ally.x, y: ally.y }
        e.attackWindup = spec.windup
        return true
      }
      if (d <= spec.range && los) {
        e.faceX = toPlayer.x
        e.faceY = toPlayer.y
        e.attackTarget = { kind: 'volley', angles: [aim], range: spec.range, r: 5, defensive: true }
        e.attackWindup = spec.windup
        return true
      }
      return false
    }

    case 'matron': {
      if (d > spec.range + 65) return false
      const enraged = e.phase2 || e.hp <= e.maxHp * 0.5
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      const phaseWindup = enraged ? spec.windup * 0.82 : spec.windup
      const pat = e.patternStep % 3
      if (pat === 0 && los) {
        const count = enraged ? 7 : 5
        e.attackTarget = {
          kind: 'volley',
          angles: buildFanAngles(aim, count, 0.19),
          range: 435,
          r: 6,
          speed: 295,
          doubleFan: enraged
        }
      } else if (pat === 1) {
        const count = enraged ? 12 : 10
        e.spokePhase += Math.PI / count
        e.attackTarget = {
          kind: 'volley',
          angles: buildRadialAngles(count, e.spokePhase),
          range: 435,
          r: 6,
          speed: 245
        }
      } else {
        // Pattern 3: Frost Ring Cage — delayed ice blast markers around the player
        e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: 62, cage: true, enraged }
      }
      e.patternStep++
      e.attackWindup = phaseWindup
      return true
    }

    case 'stag': {
      if (d > spec.range + 70) return false
      const enraged = e.phase2 || e.hp <= e.maxHp * 0.5
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      const phaseWindup = enraged ? spec.windup * 0.82 : spec.windup
      const pat = e.patternStep % 3

      // Pattern 3: Sovereign Frost Slam when within close-mid range
      if (pat === 2 && d <= 220) {
        const count = enraged ? 10 : 8
        e.spokePhase += Math.PI / count
        e.attackTarget = {
          kind: 'circle',
          x: e.x,
          y: e.y,
          r: 86,
          slam: true,
          angles: buildRadialAngles(count, e.spokePhase),
          enraged
        }
        e.patternStep++
        e.attackWindup = phaseWindup * 0.9
        return true
      }

      // Pattern 1: Antler Charge + Radial Ice Burst (chains DOUBLE CHARGE in Phase 2)
      if ((pat === 0 || pat === 2) && los) {
        const maxLen = Math.min(390, d + 115)
        const dist = clearLength(s.walls, env.W, env.H, e.x, e.y, toPlayer.x, toPlayer.y, maxLen, e.r + 3)
        if (dist >= 44) {
          const count = enraged ? 10 : 8
          e.spokePhase += Math.PI / count
          e.attackTarget = {
            kind: 'charge',
            x: e.x + toPlayer.x * dist,
            y: e.y + toPlayer.y * dist,
            dx: toPlayer.x,
            dy: toPlayer.y,
            r: e.r + 4,
            angles: buildRadialAngles(count, e.spokePhase),
            shotRange: 275,
            shotRadius: 6,
            chainRemaining: enraged ? 1 : 0
          }
          e.patternStep++
          e.attackWindup = phaseWindup
          return true
        }
      }

      // Pattern 2: Predictive Ice-Blast Cascade
      e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: 68, barrage: true, enraged }
      e.patternStep++
      e.attackWindup = phaseWindup * 0.9
      return true
    }
  }
  return false
}

function executeEnemyAttack(s, e, env) {
  const spec = ENEMIES[e.type]
  const t = e.attackTarget
  e.attackTarget = null
  const enraged = e.boss && (e.phase2 || e.hp <= e.maxHp * 0.5)
  if (e.type === 'matron') {
    e.attackCooldown = enraged ? 0.52 : 0.85
  } else if (e.type === 'stag') {
    e.attackCooldown = enraged ? 0.45 : 0.8
  } else {
    e.attackCooldown = spec.cooldown * waveCooldownScale(s) * (e.elite ? 0.84 : 1)
    if (e.type === 'jack' && e.elite) {
      e.attackCooldown = Math.max(1.4, e.attackCooldown)
    }
  }
  e.attackAnim = e.type === 'snap' ? 0.2 : 0.26
  if (!t) return

  switch (e.type) {
    case 'snap': {
      // Quick forward lunge-chomp
      const lungeDist = clearLength(s.walls, env.W, env.H, e.x, e.y, t.dx, t.dy, 20, e.r + 1)
      e.x += t.dx * lungeDist
      e.y += t.dy * lungeDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + t.dx * (e.r + 10), e.y + t.dy * (e.r + 10), 18, 0.18)
      env.onVfx?.({
        type: 'slash',
        x: e.x,
        y: e.y,
        angle: Math.atan2(t.dy, t.dx),
        range: t.range,
        halfAngle: t.halfAngle,
        color: '#dff7ff'
      })
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 22)
      }
      // Elite Snip: Double-Lunge Chomp!
      if (e.elite && s.mode === 'play') {
        e.activeAction = {
          kind: 'doubleBite',
          delay: 0.18,
          range: t.range + 6,
          halfAngle: t.halfAngle
        }
      }
      break
    }

    case 'ram': {
      const chargeAngle = Math.atan2(t.dy, t.dx)
      e.activeAction = {
        kind: 'charge',
        targetX: t.x,
        targetY: t.y,
        dx: t.dx,
        dy: t.dy,
        speed: e.elite ? 540 : 510,
        hitPlayer: false,
        // Elite Snowplow: Trampling Charge + 5-Shard Forward Frost Fan
        angles: e.elite ? buildFanAngles(chargeAngle, 5, 0.22) : null,
        shotRange: 270,
        shotRadius: 6,
        chainRemaining: 0
      }
      break
    }

    case 'quill': {
      for (const angle of t.angles) {
        const sx = e.x + Math.cos(angle) * (e.r + 3)
        const sy = e.y + Math.sin(angle) * (e.r + 3)
        emitShot(s, sx, sy, angle, e.elite ? 465 : 445, t.r, t.range)
        env.onVfx?.({
          type: 'beam',
          x0: sx,
          y0: sy,
          x1: sx + Math.cos(angle) * Math.min(t.range, 210),
          y1: sy + Math.sin(angle) * Math.min(t.range, 210),
          color: '#a8ebff',
          width: 7,
          duration: 0.24
        })
      }
      // Elite Nib: 3-Round Burst Sniper!
      if (e.elite && s.mode === 'play') {
        e.activeAction = {
          kind: 'burstShot',
          delay: 0.11,
          remaining: 2,
          range: t.range,
          r: t.r,
          speed: 465
        }
      }
      break
    }

    case 'bell': {
      emitImpact(s, t.x, t.y, t.r, 0.34)
      env.onVfx?.({ type: 'shockwave', x: t.x, y: t.y, radius: t.r * 1.25, color: '#7fd8ff', distort: 1.0 })
      const toP = normalize(s.p.x - t.x, s.p.y - t.y, e.faceX, e.faceY)
      if (toP.d <= t.r + env.playerRadius * 0.7 && env.lineClear(t.x, t.y, s.p.x, s.p.y)) {
        env.damagePlayer(toP.x, toP.y, 30)
      }
      // Elite Belfry: Double-Ring Shockwave (expanding outer frost blast ring!)
      if (e.elite && s.mode === 'play') {
        const ringCount = 6
        const base = s.rng() * TAU
        for (let k = 0; k < ringCount; k++) {
          const a = base + k * (TAU / ringCount)
          const spot = env.findOpenSpot(
            clamp(t.x + Math.cos(a) * 108, 36, env.W - 36),
            clamp(t.y + Math.sin(a) * 108, 36, env.H - 36),
            18
          )
          emitBlast(s, spot.x, spot.y, 38, 0.72)
        }
      }
      break
    }

    case 'jack': {
      e.activeAction = {
        kind: 'leap',
        startX: e.x,
        startY: e.y,
        targetX: t.x,
        targetY: t.y,
        elapsed: 0,
        duration: 0.28,
        r: t.r
      }
      break
    }

    case 'broom': {
      const stepDist = clearLength(s.walls, env.W, env.H, e.x, e.y, t.dx, t.dy, 16, e.r + 1)
      e.x += t.dx * stepDist
      e.y += t.dy * stepDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + (e.elite ? 0 : t.dx * 24), e.y + (e.elite ? 0 : t.dy * 24), e.elite ? t.range * 0.72 : 36, 0.22)
      env.onVfx?.({
        type: 'slash',
        x: e.x,
        y: e.y,
        angle: Math.atan2(t.dy, t.dx),
        range: t.range,
        halfAngle: t.halfAngle,
        color: '#7fd8ff',
        duration: 0.28
      })
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 26)
      }
      // Elite Briar: 360° Whirlwind Frost Sweep + 4-way frost shards!
      if (e.elite && s.mode === 'play') {
        const baseA = Math.atan2(t.dy, t.dx)
        for (const a of buildRadialAngles(4, baseA)) {
          emitShot(s, e.x + Math.cos(a) * (e.r + 3), e.y + Math.sin(a) * (e.r + 3), a, 275, 6, 250)
        }
      }
      break
    }

    case 'piper': {
      for (const angle of t.angles) {
        emitShot(s, e.x + Math.cos(angle) * (e.r + 3), e.y + Math.sin(angle) * (e.r + 3), angle, 295, t.r, t.range)
      }
      env.onVfx?.({ type: 'burst', x: e.x, y: e.y, radius: e.r + 26, color: '#a6c8ff', count: 8 })
      // Elite Fanfare: Double-Salvo Offset Fan!
      if (e.elite && s.mode === 'play') {
        e.activeAction = {
          kind: 'doubleFan',
          delay: 0.2,
          count: t.angles.length,
          spread: 0.22,
          range: t.range,
          r: t.r,
          speed: 305,
          offset: 0.11
        }
      }
      break
    }

    case 'kettle': {
      emitImpact(s, e.x, e.y, e.r + 16, 0.22)
      const p = s.p
      const leadX = clamp(p.x + p.vx * 0.38, 36, env.W - 36)
      const leadY = clamp(p.y + p.vy * 0.38, 36, env.H - 36)
      const first = env.findOpenSpot(leadX, leadY, 20)
      emitBlast(s, first.x, first.y, 42, 0.95)
      if (e.elite) {
        // Elite Boilover: 5-Marker Cross Mortar Carpet!
        const base = s.rng() * (Math.PI * 0.5)
        for (let k = 0; k < 4; k++) {
          const a = base + k * (Math.PI * 0.5)
          const spot = env.findOpenSpot(
            clamp(leadX + Math.cos(a) * 60, 36, env.W - 36),
            clamp(leadY + Math.sin(a) * 60, 36, env.H - 36),
            20
          )
          emitBlast(s, spot.x, spot.y, 42, 0.95)
        }
      } else {
        // Predictive 3-marker (4-marker late) mortar barrage bracketing the player's path
        const count = s.wave >= 15 ? 4 : 3
        const velDir = normalize(p.vx, p.vy, Math.cos(s.rng() * TAU), Math.sin(s.rng() * TAU))
        const baseAngle = Math.atan2(velDir.y, velDir.x)
        for (let k = 1; k < count; k++) {
          const side = k % 2 === 1 ? 1 : -1
          const a = baseAngle + side * (0.95 + (k > 2 ? 0.65 : 0)) + (s.rng() - 0.5) * 0.3
          const dist = 58 + s.rng() * 28
          const spot = env.findOpenSpot(
            clamp(leadX + Math.cos(a) * dist, 36, env.W - 36),
            clamp(leadY + Math.sin(a) * dist, 36, env.H - 36),
            20
          )
          emitBlast(s, spot.x, spot.y, 42, 0.95)
        }
      }
      break
    }

    case 'rook': {
      const bashDist = clearLength(s.walls, env.W, env.H, e.x, e.y, t.dx, t.dy, 12, e.r + 1)
      e.x += t.dx * bashDist
      e.y += t.dy * bashDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + t.dx * (e.r + 14), e.y + t.dy * (e.r + 14), 26, 0.2, '185,235,255')
      env.onVfx?.({
        type: 'slash',
        x: e.x,
        y: e.y,
        angle: Math.atan2(t.dy, t.dx),
        range: t.range,
        halfAngle: t.halfAngle,
        color: '#8ee2ff',
        duration: 0.26
      })
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 28)
      }
      // Elite Rook: fires a forward 3-shard frost wave on shield bash!
      if (e.elite && s.mode === 'play') {
        const aim = Math.atan2(t.dy, t.dx)
        for (const a of buildFanAngles(aim, 3, 0.24)) {
          emitShot(s, e.x + Math.cos(a) * (e.r + 4), e.y + Math.sin(a) * (e.r + 4), a, 285, 6, 235)
        }
      }
      break
    }

    case 'moth': {
      if (t.kind === 'heal') {
        const healList = []
        const primary = t.target
        if (primary && s.enemies.includes(primary) && primary.hp > 0) healList.push(primary)
        // Elite Darning Moth: Mass Mending Pulse (heals up to 3 wounded allies at once!)
        if (e.elite) {
          const candidates = s.enemies
            .filter(ally => ally !== e && !healList.includes(ally) && ally.hp > 0 && ally.hp < ally.maxHp &&
              Math.hypot(ally.x - e.x, ally.y - e.y) <= spec.range + 60)
            .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
          for (let k = 0; k < candidates.length && healList.length < 3; k++) {
            healList.push(candidates[k])
          }
        }
        for (const ally of healList) {
          const healAmt = e.elite ? 3 : 2
          ally.hp = Math.min(ally.maxHp, ally.hp + healAmt)
          ally.healFlash = 0.38
          emitImpact(s, ally.x, ally.y, ally.r + 22, 0.34, '110,245,195')
          env.onVfx?.({ type: 'beam', x0: e.x, y0: e.y, x1: ally.x, y1: ally.y, color: '#7ff5c8', width: 10, duration: 0.42 })
          env.onVfx?.({ type: 'burst', x: ally.x, y: ally.y, radius: ally.r + 24, color: '#7ff5c8', count: 8 })
          env.onPopup?.(ally.x, ally.y - ally.r - 6, `+${healAmt}`, '#8dffcf', 0.95)
        }
      } else if (t.kind === 'volley') {
        for (const angle of t.angles) {
          emitShot(s, e.x + Math.cos(angle) * (e.r + 3), e.y + Math.sin(angle) * (e.r + 3), angle, 275, t.r, t.range)
        }
      }
      break
    }

    case 'matron': {
      if (t.cage) {
        // Pattern 3: Frost Ring Cage around the player
        emitImpact(s, e.x, e.y, 62, 0.3, '150,225,255')
        env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: 95, color: '#a6c8ff', distort: 0.95 })
        const count = t.enraged ? 6 : 4
        const p = s.p
        const leadX = clamp(p.x + p.vx * 0.25, 42, env.W - 42)
        const leadY = clamp(p.y + p.vy * 0.25, 42, env.H - 42)
        const base = s.rng() * TAU
        for (let k = 0; k < count; k++) {
          const a = base + k * (TAU / count)
          const ringDist = k === 0 && t.enraged ? 18 : 74
          const spot = env.findOpenSpot(
            clamp(leadX + Math.cos(a) * ringDist, 40, env.W - 40),
            clamp(leadY + Math.sin(a) * ringDist, 40, env.H - 40),
            20
          )
          emitBlast(s, spot.x, spot.y, 42, 0.95)
        }
      } else {
        const speed = t.speed || 260
        for (const angle of t.angles) {
          emitShot(s, e.x + Math.cos(angle) * (e.r + 4), e.y + Math.sin(angle) * (e.r + 4), angle, speed, t.r, t.range)
        }
        emitImpact(s, e.x, e.y, e.r + 18, 0.24)
        env.onVfx?.({ type: 'burst', x: e.x, y: e.y, radius: e.r + 32, color: '#a6c8ff', count: 10 })
        if (t.doubleFan) {
          e.activeAction = {
            kind: 'doubleFan',
            delay: 0.22,
            count: 7,
            spread: 0.19,
            range: t.range,
            r: t.r,
            speed: speed + 15
          }
        }
      }
      break
    }

    case 'stag': {
      if (t.kind === 'charge') {
        e.activeAction = {
          kind: 'charge',
          targetX: t.x,
          targetY: t.y,
          dx: t.dx,
          dy: t.dy,
          speed: 560,
          hitPlayer: false,
          angles: t.angles,
          shotRange: t.shotRange,
          shotRadius: t.shotRadius,
          chainRemaining: t.chainRemaining || 0
        }
      } else if (t.slam) {
        // Pattern 3: Sovereign Frost Slam + 8/10-way radial frost burst
        emitImpact(s, e.x, e.y, t.r, 0.36, '145,225,255')
        env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: t.r * 1.45, color: '#7fd8ff', distort: 1.15, heavy: true })
        env.onVfx?.({ type: 'burst', x: e.x, y: e.y, radius: t.r * 1.1, color: '#dff7ff', count: 12 })
        const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
        if (toP.d <= t.r + env.playerRadius * 0.65 && env.lineClear(e.x, e.y, s.p.x, s.p.y)) {
          env.damagePlayer(toP.x, toP.y, 32)
        }
        for (const angle of t.angles) {
          emitShot(s, e.x + Math.cos(angle) * (e.r + 4), e.y + Math.sin(angle) * (e.r + 4), angle, 265, 6, 300)
        }
      } else {
        // Pattern 2: Predictive Ice-Blast Cascade
        emitImpact(s, e.x, e.y, 68, 0.32, '150,225,255')
        env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: 115, color: '#78d8ff', distort: 1.1 })
        const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
        if (toP.d <= 68 + env.playerRadius * 0.65 && env.lineClear(e.x, e.y, s.p.x, s.p.y)) {
          env.damagePlayer(toP.x, toP.y, 28)
        }
        const count = t.enraged ? 7 : 5
        const p = s.p
        const lead = env.findOpenSpot(
          clamp(p.x + p.vx * 0.38, 40, env.W - 40),
          clamp(p.y + p.vy * 0.38, 40, env.H - 40),
          22
        )
        emitBlast(s, lead.x, lead.y, 44, 0.95)
        const base = s.rng() * TAU
        for (let k = 1; k < count; k++) {
          const a = base + (k - 1) * (TAU / (count - 1))
          const ringDist = 72 + (k % 2) * 34
          const spot = env.findOpenSpot(
            clamp(lead.x + Math.cos(a) * ringDist, 40, env.W - 40),
            clamp(lead.y + Math.sin(a) * ringDist, 40, env.H - 40),
            22
          )
          emitBlast(s, spot.x, spot.y, 44, 0.95)
        }
      }
      break
    }
  }
}

function updateActiveAction(s, e, dt, env) {
  const act = e.activeAction
  if (!act) return false

  if (act.kind === 'charge') {
    const remX = act.targetX - e.x
    const remY = act.targetY - e.y
    const rem = Math.hypot(remX, remY)
    const step = act.speed * dt
    const travel = Math.min(step, rem)
    const nextX = e.x + act.dx * travel
    const nextY = e.y + act.dy * travel

    const prevX = e.x
    const prevY = e.y
    let stopped = rem <= step + 1
    if (env.openSpot(nextX, nextY, e.r)) {
      e.x = nextX
      e.y = nextY
    } else {
      stopped = true
    }
    env.resolveCircleWalls(e, e.r)
    env.resolveArenaBounds(e, e.r)
    if (Math.hypot(e.x - prevX, e.y - prevY) > 2) {
      env.onVfx?.({
        type: 'beam',
        x0: prevX,
        y0: prevY,
        x1: e.x,
        y1: e.y,
        color: e.type === 'stag' ? '#7fd8ff' : '#dff7ff',
        width: Math.max(8, e.r * 0.85),
        duration: 0.2
      })
    }

    if (!act.hitPlayer) {
      const distP = Math.hypot(s.p.x - e.x, s.p.y - e.y)
      if (distP < e.r + env.playerRadius + 3) {
        act.hitPlayer = true
        const push = normalize(s.p.x - e.x, s.p.y - e.y, act.dx, act.dy)
        env.damagePlayer(push.x, push.y, 32)
      }
    }

    if (stopped) {
      e.activeAction = null
      e.attackAnim = 0.24
      emitImpact(s, e.x, e.y, e.r + 18, 0.24)
      if (act.angles) {
        for (const angle of act.angles) {
          emitShot(
            s,
            e.x + Math.cos(angle) * (e.r + 4),
            e.y + Math.sin(angle) * (e.r + 4),
            angle,
            270,
            act.shotRadius || 6,
            act.shotRange || 275
          )
        }
      }
      // King Winter Phase II: immediately chain a rapid 2nd charge!
      if (e.type === 'stag' && act.chainRemaining > 0 && s.mode === 'play') {
        const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
        const maxLen = Math.min(390, toP.d + 110)
        const dist = clearLength(s.walls, env.W, env.H, e.x, e.y, toP.x, toP.y, maxLen, e.r + 3)
        if (dist >= 44) {
          const count = 10
          e.spokePhase += Math.PI / count
          e.faceX = toP.x
          e.faceY = toP.y
          e.attackTarget = {
            kind: 'charge',
            x: e.x + toP.x * dist,
            y: e.y + toP.y * dist,
            dx: toP.x,
            dy: toP.y,
            r: e.r + 4,
            angles: buildRadialAngles(count, e.spokePhase),
            shotRange: 275,
            shotRadius: 6,
            chainRemaining: act.chainRemaining - 1
          }
          e.attackWindup = 0.36
        }
      }
    }
    return true
  }

  if (act.kind === 'doubleFan') {
    act.delay -= dt
    turnToward(e, s.p.x, s.p.y, 10, dt)
    if (act.delay <= 0) {
      e.activeAction = null
      e.attackAnim = 0.24
      const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
      const aim = Math.atan2(toP.y, toP.x) + (act.offset || 0)
      const angles = buildFanAngles(aim, act.count, act.spread)
      for (const angle of angles) {
        emitShot(s, e.x + Math.cos(angle) * (e.r + 4), e.y + Math.sin(angle) * (e.r + 4), angle, act.speed, act.r, act.range)
      }
      emitImpact(s, e.x, e.y, e.r + 18, 0.22)
      env.onVfx?.({ type: 'burst', x: e.x, y: e.y, radius: e.r + 34, color: '#dff7ff', count: 10 })
    }
    return true
  }

  if (act.kind === 'doubleBite') {
    act.delay -= dt
    turnToward(e, s.p.x, s.p.y, 12, dt)
    if (act.delay <= 0) {
      e.activeAction = null
      e.attackAnim = 0.2
      const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
      e.faceX = toP.x
      e.faceY = toP.y
      const lungeDist = clearLength(s.walls, env.W, env.H, e.x, e.y, toP.x, toP.y, 22, e.r + 1)
      e.x += toP.x * lungeDist
      e.y += toP.y * lungeDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + toP.x * (e.r + 10), e.y + toP.y * (e.r + 10), 20, 0.18)
      env.onVfx?.({
        type: 'slash',
        x: e.x,
        y: e.y,
        angle: Math.atan2(toP.y, toP.x),
        range: act.range,
        halfAngle: act.halfAngle,
        color: '#dff7ff'
      })
      if (coneHitsPlayer(s, e.x, e.y, toP.x, toP.y, act.range, act.halfAngle, env)) {
        env.damagePlayer(toP.x, toP.y, 22)
      }
    }
    return true
  }

  if (act.kind === 'burstShot') {
    act.delay -= dt
    turnToward(e, s.p.x, s.p.y, 12, dt)
    if (act.delay <= 0) {
      const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
      const angle = Math.atan2(toP.y, toP.x)
      const sx = e.x + Math.cos(angle) * (e.r + 3)
      const sy = e.y + Math.sin(angle) * (e.r + 3)
      emitShot(s, sx, sy, angle, act.speed, act.r, act.range)
      env.onVfx?.({
        type: 'beam',
        x0: sx,
        y0: sy,
        x1: sx + Math.cos(angle) * Math.min(act.range, 210),
        y1: sy + Math.sin(angle) * Math.min(act.range, 210),
        color: '#a8ebff',
        width: 7,
        duration: 0.2
      })
      act.remaining--
      if (act.remaining <= 0) {
        e.activeAction = null
        e.attackAnim = 0.2
      } else {
        act.delay = 0.11
      }
    }
    return true
  }

  if (act.kind === 'leap') {
    act.elapsed += dt
    const u = clamp(act.elapsed / act.duration, 0, 1)
    e.x = act.startX + (act.targetX - act.startX) * u
    e.y = act.startY + (act.targetY - act.startY) * u
    e.airborne = Math.sin(u * Math.PI)
    if (u >= 1) {
      e.x = act.targetX
      e.y = act.targetY
      e.airborne = 0
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      e.activeAction = null
      e.attackAnim = 0.26
      emitImpact(s, e.x, e.y, act.r, 0.3)
      env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: act.r * 1.25, color: '#7de0ff', distort: 0.95 })
      const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
      if (toP.d <= act.r + env.playerRadius * 0.65 && env.lineClear(e.x, e.y, s.p.x, s.p.y)) {
        env.damagePlayer(toP.x, toP.y, 26)
      }
      // Elite Jackfrost: spawn 3 delayed frost-spring blasts at random places around the player
      if (e.elite && s.mode === 'play') {
        const p = s.p
        const baseA = s.rng() * TAU
        for (let k = 0; k < 3; k++) {
          const a = baseA + k * (TAU / 3) + (s.rng() - 0.5) * 0.9
          const dist = 75 + s.rng() * 70
          const rx = clamp(p.x + Math.cos(a) * dist, 36, env.W - 36)
          const ry = clamp(p.y + Math.sin(a) * dist, 36, env.H - 36)
          const spot = env.openSpot(rx, ry, 20) ? { x: rx, y: ry } : env.findOpenSpot(rx, ry, 20)
          emitBlast(s, spot.x, spot.y, 36, 0.85)
        }
      }
    }
    return true
  }

  return false
}

function steerEnemy(s, e, dt, env) {
  const p = s.p
  const spec = ENEMIES[e.type]
  const toPlayer = normalize(p.x - e.x, p.y - e.y, e.faceX, e.faceY)
  const d = toPlayer.d
  const los = env.lineClear(e.x, e.y, p.x, p.y)

  switch (e.type) {
    case 'quill': {
      if (d < 135) {
        moveEnemyAway(s, e, dt, p, env, 1.0)
      } else if (d > 420 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        // Actively strafe laterally to maintain pressure & sightlines
        const strafeAngle = Math.atan2(e.y - p.y, e.x - p.x) + e.flankSign * 0.48
        const goal = {
          x: clamp(p.x + Math.cos(strafeAngle) * clamp(d, 190, 320), e.r + 12, env.W - e.r - 12),
          y: clamp(p.y + Math.sin(strafeAngle) * clamp(d, 190, 320), e.r + 12, env.H - e.r - 12)
        }
        if (env.openSpot(goal.x, goal.y, e.r)) {
          moveEnemyToward(s, e, dt, goal, env, 0.72)
        }
        turnToward(e, p.x, p.y, 8, dt)
      }
      break
    }

    case 'broom': {
      if (d > spec.range * 0.9) {
        // Aggressive flank-cut straight across the player's movement path
        const leadX = clamp(p.x + p.vx * 0.32, e.r + 12, env.W - e.r - 12)
        const leadY = clamp(p.y + p.vy * 0.32, e.r + 12, env.H - e.r - 12)
        const flankAngle = Math.atan2(e.y - leadY, e.x - leadX) + e.flankSign * 0.62
        const flankDist = Math.max(spec.range * 0.65, d * 0.64)
        const flankGoal = {
          x: clamp(leadX + Math.cos(flankAngle) * flankDist, e.r + 10, env.W - e.r - 10),
          y: clamp(leadY + Math.sin(flankAngle) * flankDist, e.r + 10, env.H - e.r - 10)
        }
        const goal = env.openSpot(flankGoal.x, flankGoal.y, e.r) ? flankGoal : { x: leadX, y: leadY }
        moveEnemyToward(s, e, dt, goal, env)
      } else {
        moveEnemyToward(s, e, dt, p, env)
      }
      break
    }

    case 'piper': {
      if (d < 115) {
        moveEnemyAway(s, e, dt, p, env, 0.9)
      } else if (d > 245 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        turnToward(e, p.x, p.y, 8, dt)
      }
      break
    }

    case 'kettle': {
      if (d < 155) {
        moveEnemyAway(s, e, dt, p, env, 0.95)
      } else if (d > 370) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        turnToward(e, p.x, p.y, 6, dt)
      }
      break
    }

    case 'rook': {
      // Relentless shield-first advance with faster pivot to guard frontal hits
      turnToward(e, p.x, p.y, 6.8, dt)
      if (d > spec.range * 0.68 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      }
      break
    }

    case 'moth': {
      if (d < 155) {
        moveEnemyAway(s, e, dt, p, env, 1.0)
      } else {
        const ally = findWoundedAlly(s, e, 540)
        if (ally) {
          const distAlly = Math.hypot(ally.x - e.x, ally.y - e.y)
          if (distAlly > spec.range * 0.8) {
            moveEnemyToward(s, e, dt, ally, env)
          } else {
            turnToward(e, ally.x, ally.y, 8, dt)
          }
        } else if (d > 255 || !los) {
          moveEnemyToward(s, e, dt, p, env, 0.92)
        } else {
          turnToward(e, p.x, p.y, 8, dt)
        }
      }
      break
    }

    case 'matron': {
      if (d < 130) {
        moveEnemyAway(s, e, dt, p, env, 0.9)
      } else if (d > 290 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        // Active pressure glide orbiting Candle Girl
        const orbitAngle = Math.atan2(e.y - p.y, e.x - p.x) + e.flankSign * 0.62
        const targetDist = e.phase2 ? 195 : 220
        const goal = {
          x: clamp(p.x + Math.cos(orbitAngle) * targetDist, e.r + 12, env.W - e.r - 12),
          y: clamp(p.y + Math.sin(orbitAngle) * targetDist, e.r + 12, env.H - e.r - 12)
        }
        moveEnemyToward(s, e, dt, env.openSpot(goal.x, goal.y, e.r) ? goal : p, env, e.phase2 ? 0.95 : 0.84)
      }
      turnToward(e, p.x, p.y, 8, dt)
      break
    }

    case 'ram': {
      moveEnemyToward(s, e, dt, p, env)
      if (los && d <= spec.range + 40) turnToward(e, p.x, p.y, 9, dt)
      break
    }

    default: {
      // snap, bell, jack, stag
      moveEnemyToward(s, e, dt, p, env)
      break
    }
  }
}

export function updateEnemies(s, dt, env) {
  const startPositions = new Map()
  const idleDecay = Math.exp(-10 * dt)

  for (let i = s.enemies.length - 1; i >= 0; i--) {
    const e = s.enemies[i]
    startPositions.set(e, { x: e.x, y: e.y })
    e.walking = false
    e.attackCooldown = Math.max(0, e.attackCooldown - dt)
    e.attackAnim = Math.max(0, e.attackAnim - dt)
    e.flash = Math.max(0, e.flash - dt)
    e.shieldFlash = Math.max(0, e.shieldFlash - dt)
    e.healFlash = Math.max(0, e.healFlash - dt)
    e.hitCooldown = Math.max(0, e.hitCooldown - dt)
    e.chillTimer = Math.max(0, (e.chillTimer || 0) - dt)

    // Boss Phase II Enrage trigger at <= 50% HP
    if (e.boss && !e.phase2 && e.hp > 0 && e.hp <= e.maxHp * 0.5) {
      e.phase2 = true
      e.flash = 0.24
      e.speed *= 1.16
      e.attackCooldown = Math.min(e.attackCooldown, 0.25)
      emitImpact(s, e.x, e.y, 120, 0.42, '140,224,255')
      env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: 165, color: '#7fd8ff', distort: 1.25, heavy: true })
      env.onVfx?.({ type: 'burst', x: e.x, y: e.y, radius: 110, color: '#dff7ff', count: 14 })
      env.onHint?.(
        e.type === 'matron'
          ? 'Midnight Matron enters Phase II — relentless volleys!'
          : 'King Winter unleashes Phase II — relentless winter!'
      )
    }

    if (e.stun > 0) {
      e.stun = Math.max(0, e.stun - dt)
      e.moveVx = (e.moveVx || 0) * idleDecay
      e.moveVy = (e.moveVy || 0) * idleDecay
      e.x += e.vx * dt
      e.y += e.vy * dt
      const drag = Math.pow(0.12, dt)
      e.vx *= drag
      e.vy *= drag
      env.resolveCircleWalls(e, e.r, 0.22)
      env.resolveArenaBounds(e, e.r, 0.12)
      e.animState = enemyAnimState(e)
      continue
    }

    if (updateActiveAction(s, e, dt, env)) {
      e.moveVx = 0
      e.moveVy = 0
      e.animState = enemyAnimState(e)
      if (s.mode !== 'play') break
      continue
    }

    if (e.attackWindup > 0) {
      e.moveVx = (e.moveVx || 0) * idleDecay
      e.moveVy = (e.moveVy || 0) * idleDecay
      e.attackWindup -= dt
      if (e.type === 'rook') {
        turnToward(e, s.p.x, s.p.y, 1.4, dt)
        if (e.attackTarget?.kind === 'cone') {
          e.attackTarget.dx = e.faceX
          e.attackTarget.dy = e.faceY
        }
      } else if (e.attackTarget?.kind === 'heal') {
        const ally = e.attackTarget.target
        if (!ally || !s.enemies.includes(ally) || ally.hp <= 0) {
          e.attackWindup = 0
          e.attackTarget = null
          e.animState = enemyAnimState(e)
          continue
        }
        e.attackTarget.x = ally.x
        e.attackTarget.y = ally.y
        turnToward(e, ally.x, ally.y, 8, dt)
      }
      if (e.attackWindup <= 0) {
        e.attackWindup = 0
        executeEnemyAttack(s, e, env)
        if (s.mode !== 'play') break
      }
      e.animState = enemyAnimState(e)
      continue
    }

    if (e.attackCooldown <= 0 && startEnemyAttack(s, e, env)) {
      e.moveVx = (e.moveVx || 0) * idleDecay
      e.moveVy = (e.moveVy || 0) * idleDecay
      e.animState = enemyAnimState(e)
      continue
    }

    steerEnemy(s, e, dt, env)
    if (!e.walking) {
      e.moveVx = (e.moveVx || 0) * idleDecay
      e.moveVy = (e.moveVy || 0) * idleDecay
    }
    e.animState = enemyAnimState(e)
  }

  // Soft separation safety pass between grounded enemies so packs never overlap
  if (s.mode === 'play') {
    for (let i = 0; i < s.enemies.length; i++) {
      const a = s.enemies[i]
      if (a.airborne > 0.1) continue
      for (let j = i + 1; j < s.enemies.length; j++) {
        const b = s.enemies[j]
        if (b.airborne > 0.1) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        const min = a.r + b.r
        if (d < min && d > 1e-4) {
          const overlap = (min - d) * 0.35
          const nx = dx / d
          const ny = dy / d
          a.x -= nx * overlap
          a.y -= ny * overlap
          b.x += nx * overlap
          b.y += ny * overlap
          env.resolveCircleWalls(a, a.r)
          env.resolveCircleWalls(b, b.r)
          env.resolveArenaBounds(a, a.r)
          env.resolveArenaBounds(b, b.r)
        }
      }
    }
  }

  // Expose smoothed actual render velocity (px/s) for shader trails/mist & walk-bob weighting
  const renderBlend = 1 - Math.exp(-16 * dt)
  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]
    const startPos = startPositions.get(e)
    if (startPos && dt > 1e-5) {
      const rawVx = (e.x - startPos.x) / dt
      const rawVy = (e.y - startPos.y) / dt
      e.vxRender = (e.vxRender || 0) + (rawVx - (e.vxRender || 0)) * renderBlend
      e.vyRender = (e.vyRender || 0) + (rawVy - (e.vyRender || 0)) * renderBlend
      if (Math.abs(e.vxRender) < 0.05) e.vxRender = 0
      if (Math.abs(e.vyRender) < 0.05) e.vyRender = 0
    } else {
      e.vxRender = 0
      e.vyRender = 0
    }
  }
}

export function updateHazards(s, dt, env) {
  for (let i = s.hazards.length - 1; i >= 0; i--) {
    const h = s.hazards[i]
    if (h.kind === 'shot') {
      h.prevX = h.x
      h.prevY = h.y
      const stepX = h.vx * dt
      const stepY = h.vy * dt
      h.x += stepX
      h.y += stepY
      h.remaining -= Math.hypot(stepX, stepY)

      const out = h.x < h.r || h.x > env.W - h.r || h.y < h.r || h.y > env.H - h.r
      const hitWall = s.walls.some(w => env.circleHitsWall(h.x, h.y, h.r, w))
      if (out || hitWall || h.remaining <= 0) {
        if (hitWall || out) emitImpact(s, h.x, h.y, h.r + 7, 0.16)
        s.hazards.splice(i, 1)
        continue
      }

      const d = Math.hypot(s.p.x - h.x, s.p.y - h.y)
      if (d < h.r + env.playerRadius) {
        const dir = normalize(h.vx, h.vy, 0, 1)
        emitImpact(s, h.x, h.y, h.r + 10, 0.2)
        s.hazards.splice(i, 1)
        env.damagePlayer(dir.x, dir.y, 18)
        if (s.mode !== 'play') return
      }
    } else if (h.kind === 'blast') {
      h.time -= dt
      if (h.time <= 0) {
        emitImpact(s, h.x, h.y, h.r, 0.34)
        env.onVfx?.({ type: 'shockwave', x: h.x, y: h.y, radius: h.r * 1.35, color: '#5ea8e8', distort: 0.9 })
        env.onVfx?.({ type: 'burst', x: h.x, y: h.y, radius: h.r * 1.1, color: '#dff7ff', count: 10 })
        const toP = normalize(s.p.x - h.x, s.p.y - h.y, 0, 1)
        s.hazards.splice(i, 1)
        if (toP.d <= h.r + env.playerRadius * 0.6 && env.lineClear(h.x, h.y, s.p.x, s.p.y)) {
          env.damagePlayer(toP.x, toP.y, 26)
          if (s.mode !== 'play') return
        }
      }
    } else if (h.kind === 'impact') {
      h.time -= dt
      if (h.time <= 0) s.hazards.splice(i, 1)
    }
  }
}

export function hurtEnemy(s, e, b, speed, env) {
  // Rook directional front shield block — Heavy/Colossal snowballs (size >= 23) GUARD-BREAK!
  if (e.type === 'rook' && e.stun <= 0) {
    const toBall = normalize(b.x - e.x, b.y - e.y, -e.faceX, -e.faceY)
    const dot = e.faceX * toBall.x + e.faceY * toBall.y
    if (dot > 0.25) {
      const sparkX = e.x + toBall.x * (e.r + 4)
      const sparkY = e.y + toBall.y * (e.r + 4)
      if (b.size >= 23) {
        // GUARD-BREAK! Heavy/Colossal snowball smashes straight through Rook's front shield
        e.shieldFlash = 0.35
        emitImpact(s, sparkX, sparkY, e.r + 20, 0.28, '155,232,255')
        env.onVfx?.({ type: 'shockwave', x: sparkX, y: sparkY, radius: e.r + 38, color: '#9be8ff', distort: 0.85 })
        env.onVfx?.({ type: 'burst', x: sparkX, y: sparkY, radius: e.r + 30, color: '#dff7ff', count: 12 })
        env.onPopup?.(sparkX, sparkY - 12, 'BREAK!', '#ffd97d', 1.25)
      } else {
        e.shieldFlash = 0.24
        emitImpact(s, sparkX, sparkY, e.r + 12, 0.22, '185,235,255')
        env.onVfx?.({
          type: 'shield',
          x: sparkX,
          y: sparkY,
          angle: Math.atan2(toBall.y, toBall.x),
          radius: e.r + 22,
          color: '#9be8ff'
        })
        env.onPopup?.(sparkX, sparkY - 10, 'BLOCKED', '#a8d4eb', 0.9)

        // Bounce snowball off the shield
        const bounceSpeed = Math.max(170, speed * 0.65)
        const vn = b.vx * toBall.x + b.vy * toBall.y
        if (vn < 0) {
          b.vx -= 2 * vn * toBall.x
          b.vy -= 2 * vn * toBall.y
        } else {
          b.vx = toBall.x * bounceSpeed
          b.vy = toBall.y * bounceSpeed
        }
        const curSpd = Math.hypot(b.vx, b.vy) || 1
        b.vx = b.vx / curSpd * bounceSpeed
        b.vy = b.vy / curSpd * bounceSpeed
        b.punched = false

        const overlap = e.r + b.size - toBall.d + 4
        if (overlap > 0) {
          b.x += toBall.x * overlap
          b.y += toBall.y * overlap
          env.resolveCircleWalls(b, b.size, 0.2)
          env.resolveArenaBounds(b, b.size, 0.2)
        }

        // Small pushback on rook
        e.x -= toBall.x * 6
        e.y -= toBall.y * 6
        env.resolveCircleWalls(e, e.r)
        env.resolveArenaBounds(e, e.r)
        return { blocked: true, killed: false }
      }
    }
  }

  s.ballHits++
  // Superlinear snowball tier damage table (Small 1, Medium 3, Heavy 6, Colossal 10)
  const baseDamage = b.mini
    ? (b.miniDamage || 2)
    : b.size >= 31 ? 10 : b.size >= 23 ? 6 : b.size >= 13 ? 3 : 1
  const speedBonus = !b.mini && speed > 340 ? 1 : 0
  const bankMult = b.bankMultiplier || 1
  const chillMult = (e.chillTimer || 0) > 0 ? 1.5 : 1
  const damage = Math.max(1, Math.round((baseDamage + speedBonus + (s.damage || 0)) * bankMult * chillMult))

  e.hp -= damage
  e.flash = 0.16
  e.hitCooldown = 0.48
  const isBigPop = b.size >= 31 || ((e.chillTimer || 0) > 0 && damage >= 5) || damage >= 10
  const popColor = isBigPop ? '#ffe28a' : (b.size >= 13 || damage >= 3) ? '#9be8ff' : '#f7fcff'
  const popScale = isBigPop ? 1.3 : (b.size >= 13 || damage >= 3) ? 1.08 : 0.95
  env.onPopup?.(e.x, e.y - e.r - 6, String(damage), popColor, popScale)

  const dx = e.x - b.x
  const dy = e.y - b.y
  const d = Math.hypot(dx, dy)
  const ballSpeed = Math.hypot(b.vx, b.vy)
  const nx = d > 0.001 ? dx / d : ballSpeed > 0.001 ? b.vx / ballSpeed : s.p.faceX
  const ny = d > 0.001 ? dy / d : ballSpeed > 0.001 ? b.vy / ballSpeed : s.p.faceY

  const knockScale = e.boss ? 0.35 : e.type === 'bell' ? 0.55 : e.type === 'rook' ? 0.65 : 1
  const stunScale = e.boss ? 0.25 : e.type === 'bell' ? 0.6 : e.type === 'rook' ? 0.75 : 1
  const baseStun = b.size >= 31 ? 1.0 : b.size >= 23 ? 0.8 : b.size >= 13 ? 0.52 : 0.28
  const shove = (85 + speed * 0.48 + b.size * 3.4) * (s.knockbackMultiplier || 1) * knockScale

  e.vx += nx * shove
  e.vy += ny * shove
  e.moveVx = 0
  e.moveVy = 0
  e.stun = (baseStun + (s.stunBonus || 0)) * stunScale
  e.path = null

  // Boss windups resist light/medium/heavy hits; Colossal snowballs (>= 31) interrupt them!
  const interruptible = !e.boss || b.size >= 31
  if (interruptible) {
    e.attackWindup = 0
    e.attackTarget = null
    if (e.activeAction?.kind === 'charge') e.activeAction = null
  }

  const overlap = e.r + b.size - d + 2
  if (overlap > 0) { e.x += nx * overlap; e.y += ny * overlap }
  env.resolveCircleWalls(e, e.r, 0.3)
  env.resolveArenaBounds(e, e.r, 0.1)

  if (e.hp <= 0) {
    emitImpact(s, e.x, e.y, e.r + 14, 0.28)
    env.onVfx?.({
      type: 'burst',
      x: e.x,
      y: e.y,
      radius: e.r + 34,
      color: e.boss ? '#7fd8ff' : '#dff7ff',
      count: e.boss ? 16 : 10
    })
    if (e.boss) {
      env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: 130, color: '#9ce8ff', distort: 1.15 })
    }
    s.enemies = s.enemies.filter(enemy => enemy !== e)
    s.kills++
    return { blocked: false, killed: true, damage }
  }
  return { blocked: false, killed: false, damage }
}

export function applySnowballAoe(s, cx, cy, ballSize, directEnemy, env) {
  if (ballSize < 13) return { aoeRadius: 0, hits: 0 }
  const radiusMult = s.aoeRadiusMultiplier || 1
  const baseRadius = ballSize >= 31
    ? 135 + Math.min(7, ballSize - 31) * 4.28
    : ballSize >= 23
      ? 95 + (ballSize - 23) * 4.28
      : 55 + (ballSize - 13) * 3.33
  const aoeRadius = Math.round(baseRadius * radiusMult)
  if (aoeRadius <= 0) return { aoeRadius: 0, hits: 0 }

  emitImpact(s, cx, cy, aoeRadius, ballSize >= 23 ? 0.36 : 0.26, '155,228,255')

  const baseDamage = ballSize >= 31 ? 5 : ballSize >= 23 ? 3 : 2
  const rawSplashDamage = baseDamage + Math.floor((s.damage || 0) * 0.5) + (s.aoeDamageBonus || 0)
  const baseStun = clamp(0.26 + (ballSize - 13) * 0.014, 0.26, 0.58)
  const killed = new Set()
  let hits = 0

  for (let i = 0; i < s.enemies.length; i++) {
    const e = s.enemies[i]
    if (e === directEnemy || e.hp <= 0) continue

    const dx = e.x - cx
    const dy = e.y - cy
    const d = Math.hypot(dx, dy)
    if (d > aoeRadius + e.r) continue

    const dir = normalize(dx, dy, -e.faceX, -e.faceY)

    // Respect Rook's directional front shield (unless Heavy/Colossal >= 23 guard-breaks!)
    if (e.type === 'rook' && e.stun <= 0 && ballSize < 23) {
      const toBlastX = -dir.x
      const toBlastY = -dir.y
      const dot = e.faceX * toBlastX + e.faceY * toBlastY
      if (dot > 0.25) {
        e.shieldFlash = 0.24
        const sparkX = e.x + toBlastX * (e.r + 4)
        const sparkY = e.y + toBlastY * (e.r + 4)
        emitImpact(s, sparkX, sparkY, e.r + 12, 0.22, '185,235,255')
        env.onVfx?.({
          type: 'shield',
          x: sparkX,
          y: sparkY,
          angle: Math.atan2(toBlastY, toBlastX),
          radius: e.r + 22,
          color: '#9be8ff'
        })
        e.x += dir.x * 5
        e.y += dir.y * 5
        env.resolveCircleWalls(e, e.r)
        env.resolveArenaBounds(e, e.r)
        continue
      }
    }

    const chillMult = (e.chillTimer || 0) > 0 ? 1.5 : 1
    const splashDamage = Math.max(1, Math.round(rawSplashDamage * chillMult))
    hits++
    s.ballHits++
    e.hp -= splashDamage
    e.flash = 0.16
    env.onPopup?.(e.x, e.y - e.r - 6, String(splashDamage), (e.chillTimer || 0) > 0 ? '#ffe28a' : '#b8eeff', 0.95)

    const knockScale = e.boss ? 0.32 : e.type === 'bell' ? 0.55 : e.type === 'rook' ? 0.65 : 1
    const stunScale = e.boss ? 0.28 : e.type === 'bell' ? 0.65 : e.type === 'rook' ? 0.75 : 1
    const falloff = clamp(1 - (d / (aoeRadius + e.r)) * 0.45, 0.55, 1)
    const shove = (85 + ballSize * 4.4) * (s.knockbackMultiplier || 1) * knockScale * falloff

    e.vx += dir.x * shove
    e.vy += dir.y * shove
    e.moveVx = 0
    e.moveVy = 0
    e.path = null
    e.stun = Math.max(e.stun, (baseStun + (s.stunBonus || 0) * 0.5) * stunScale)

    const interruptible = !e.boss || ballSize >= 31
    if (interruptible) {
      e.attackWindup = 0
      e.attackTarget = null
      if (e.activeAction?.kind === 'charge') e.activeAction = null
    }

    env.resolveCircleWalls(e, e.r, 0.25)
    env.resolveArenaBounds(e, e.r, 0.1)

    if (e.hp <= 0) {
      emitImpact(s, e.x, e.y, e.r + 14, 0.28)
      env.onVfx?.({
        type: 'burst',
        x: e.x,
        y: e.y,
        radius: e.r + 34,
        color: e.boss ? '#7fd8ff' : '#dff7ff',
        count: e.boss ? 16 : 10
      })
      if (e.boss) {
        env.onVfx?.({ type: 'shockwave', x: e.x, y: e.y, radius: 130, color: '#9ce8ff', distort: 1.15 })
      }
      killed.add(e)
      s.kills++
    }
  }

  if (killed.size > 0) {
    s.enemies = s.enemies.filter(enemy => !killed.has(enemy))
  }

  return { aoeRadius, hits }
}

export function drawEnemyFallback(ctx, e, pos) {
  const lift = (e.airborne || 0) * 34
  const x = pos.x
  const y = pos.y - lift

  ctx.save()
  // Ground shadow
  ctx.fillStyle = 'rgba(20, 46, 66, 0.22)'
  ctx.beginPath()
  ctx.ellipse(pos.x, pos.y + e.r * 0.65, e.r * (1 - (e.airborne || 0) * 0.35), e.r * 0.42, 0, 0, TAU)
  ctx.fill()

  // Boss frost aura
  if (e.boss) {
    ctx.strokeStyle = 'rgba(130, 215, 245, 0.45)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(x, y, e.r + 5, 0, TAU)
    ctx.stroke()
  }

  // Body
  const fill = e.flash > 0 ? '#ffffff' : e.healFlash > 0 ? '#9ef5cf' : (FALLBACK_COLORS[e.type] || '#985d67')
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.arc(x, y, e.r, 0, TAU)
  ctx.fill()
  ctx.strokeStyle = e.attackWindup > 0 ? '#ffd06b' : '#2a1c28'
  ctx.lineWidth = e.attackWindup > 0 ? 2.5 : 1.75
  ctx.stroke()

  // Eyes oriented slightly toward facing direction
  const fx = e.faceX * Math.min(4, e.r * 0.22)
  const fy = e.faceY * Math.min(3, e.r * 0.16)
  ctx.fillStyle = e.flash > 0 ? '#3a2230' : '#fff8e8'
  ctx.fillRect(x + fx - 5, y + fy - 3, 3, 3)
  ctx.fillRect(x + fx + 2, y + fy - 3, 3, 3)

  // Rook visible front shield arc
  if (e.type === 'rook') {
    const faceAngle = Math.atan2(e.faceY, e.faceX)
    const arcHalf = 1.25
    ctx.strokeStyle = e.shieldFlash > 0 ? '#ffffff' : '#b7e6f7'
    ctx.lineWidth = e.shieldFlash > 0 ? 5.5 : 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(x, y, e.r + 4, faceAngle - arcHalf, faceAngle + arcHalf)
    ctx.stroke()
    ctx.strokeStyle = '#39556e'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(x, y, e.r + 6, faceAngle - arcHalf, faceAngle + arcHalf)
    ctx.stroke()
  }

  // Crafted winter-storybook micro health bar for damaged or heavy/shield enemies
  if (!e.boss && e.maxHp > 1 && (e.hp < e.maxHp || e.maxHp >= 4 || e.type === 'rook')) {
    if (typeof e._displayHp !== 'number') e._displayHp = e.hp
    if (e._displayHp > e.hp) {
      e._displayHp = Math.max(e.hp, e._displayHp - Math.max(0.03, (e._displayHp - e.hp) * 0.14))
    } else {
      e._displayHp = e.hp
    }
    const barW = Math.min(44, Math.max(24, 18 + e.maxHp * 4.5))
    const barH = 5.5
    const bx = x - barW / 2
    const by = y - e.r - 13
    const radius = 3
    const hpRatio = clamp(e.hp / e.maxHp, 0, 1)
    const ghostRatio = clamp(e._displayHp / e.maxHp, 0, 1)

    ctx.fillStyle = 'rgba(16, 12, 24, 0.45)'
    ctx.beginPath()
    ctx.roundRect(bx, by + 1, barW, barH, radius)
    ctx.fill()

    ctx.fillStyle = '#22192c'
    ctx.beginPath()
    ctx.roundRect(bx, by, barW, barH, radius)
    ctx.fill()

    ctx.save()
    ctx.beginPath()
    ctx.roundRect(bx + 0.75, by + 0.75, barW - 1.5, barH - 1.5, radius - 0.5)
    ctx.clip()

    if (ghostRatio > hpRatio) {
      ctx.fillStyle = 'rgba(225, 246, 255, 0.88)'
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * ghostRatio, barH - 1.5)
    }
    if (hpRatio > 0) {
      const grad = ctx.createLinearGradient(bx, by, bx + barW, by)
      grad.addColorStop(0, '#c23552')
      grad.addColorStop(1, '#f26d82')
      ctx.fillStyle = grad
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * hpRatio, barH - 1.5)
      ctx.fillStyle = 'rgba(255, 240, 245, 0.28)'
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * hpRatio, 1.5)
    }
    if (e.maxHp <= 6) {
      ctx.fillStyle = 'rgba(22, 16, 32, 0.62)'
      for (let i = 1; i < e.maxHp; i++) {
        const tx = bx + (barW * i) / e.maxHp
        ctx.fillRect(tx - 0.5, by + 0.75, 1, barH - 1.5)
      }
    }
    ctx.restore()

    ctx.strokeStyle = 'rgba(205, 232, 250, 0.45)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(bx, by, barW, barH, radius)
    ctx.stroke()
  }
  ctx.restore()
}

function drawDiamond(ctx, cx, cy, r, fill, strokeColor) {
  ctx.beginPath()
  ctx.moveTo(cx, cy - r)
  ctx.lineTo(cx + r, cy)
  ctx.lineTo(cx, cy + r)
  ctx.lineTo(cx - r, cy)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (strokeColor) {
    ctx.strokeStyle = strokeColor
    ctx.lineWidth = 0.9
    ctx.stroke()
  }
}

export function drawBossBar(ctx, s, W, H) {
  const boss = s.enemies.find(e => e.boss)
  if (!boss) return
  const spec = ENEMIES[boss.type]
  if (typeof boss._displayHp !== 'number') boss._displayHp = boss.hp
  if (boss._displayHp > boss.hp) {
    boss._displayHp = Math.max(boss.hp, boss._displayHp - Math.max(0.04, (boss._displayHp - boss.hp) * 0.12))
  } else {
    boss._displayHp = boss.hp
  }

  const ratio = clamp(boss.hp / boss.maxHp, 0, 1)
  const ghostRatio = clamp(boss._displayHp / boss.maxHp, 0, 1)
  const enraged = boss.hp <= boss.maxHp * 0.5
  const barW = 390
  const barH = 13
  const x = (W - barW) / 2
  const y = H - 36
  const fx = x - 18
  const fy = y - 24
  const fw = barW + 36
  const fh = 46

  ctx.save()
  // Soft drop shadow
  ctx.fillStyle = 'rgba(10, 8, 20, 0.45)'
  ctx.beginPath()
  ctx.roundRect(fx, fy + 3, fw, fh, 10)
  ctx.fill()

  // Deep frosted midnight-plum banner frame
  const bg = ctx.createLinearGradient(fx, fy, fx, fy + fh)
  bg.addColorStop(0, 'rgba(26, 18, 40, 0.92)')
  bg.addColorStop(1, 'rgba(18, 13, 30, 0.90)')
  ctx.fillStyle = bg
  ctx.beginPath()
  ctx.roundRect(fx, fy, fw, fh, 10)
  ctx.fill()

  // Double hairline trim: outer ice-silver + inner warm frost-gold
  ctx.strokeStyle = 'rgba(186, 226, 248, 0.48)'
  ctx.lineWidth = 1.25
  ctx.beginPath()
  ctx.roundRect(fx, fy, fw, fh, 10)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(232, 198, 134, 0.34)'
  ctx.lineWidth = 0.85
  ctx.beginPath()
  ctx.roundRect(fx + 3, fy + 3, fw - 6, fh - 6, 7.5)
  ctx.stroke()

  // Ornate diamond corner finials
  const inset = 5
  drawDiamond(ctx, fx + inset, fy + inset, 3.2, '#e8d09e', '#22192c')
  drawDiamond(ctx, fx + fw - inset, fy + inset, 3.2, '#e8d09e', '#22192c')
  drawDiamond(ctx, fx + inset, fy + fh - inset, 3.2, '#b8dff5', '#22192c')
  drawDiamond(ctx, fx + fw - inset, fy + fh - inset, 3.2, '#b8dff5', '#22192c')

  // Boss Name + Role Badge
  ctx.font = '800 11px ui-rounded, "Trebuchet MS", system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const nameText = spec.name.toUpperCase()
  ctx.fillStyle = '#f2f9ff'
  ctx.fillText(nameText, x, y - 8)

  const nameW = ctx.measureText(nameText).width
  const roleText = spec.role.toUpperCase()
  ctx.font = '700 9px ui-rounded, "Trebuchet MS", system-ui, sans-serif'
  const roleW = ctx.measureText(roleText).width + 12
  const badgeX = x + nameW + 8
  const badgeY = y - 18
  ctx.fillStyle = 'rgba(130, 196, 236, 0.16)'
  ctx.strokeStyle = 'rgba(176, 224, 250, 0.35)'
  ctx.lineWidth = 0.9
  ctx.beginPath()
  ctx.roundRect(badgeX, badgeY, roleW, 13, 6.5)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#a8dcf8'
  ctx.fillText(roleText, badgeX + 6, y - 8.5)

  // HP readout + Phase 2 badge on right
  ctx.textAlign = 'right'
  ctx.font = '800 11px ui-rounded, "Trebuchet MS", system-ui, sans-serif'
  const hpLabel = `${Math.max(0, boss.hp)} / ${boss.maxHp}`
  ctx.fillStyle = '#c8ecff'
  ctx.fillText(hpLabel, x + barW, y - 8)
  if (enraged) {
    const hpW = ctx.measureText(hpLabel).width
    ctx.font = '800 9px ui-rounded, "Trebuchet MS", system-ui, sans-serif'
    ctx.fillStyle = '#ff96a8'
    ctx.fillText('PHASE II', x + barW - hpW - 10, y - 8.5)
  }

  // Recessed bar track
  ctx.fillStyle = 'rgba(12, 8, 20, 0.78)'
  ctx.beginPath()
  ctx.roundRect(x, y, barW, barH, 6.5)
  ctx.fill()

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x + 1, y + 1, barW - 2, barH - 2, 5.5)
  ctx.clip()

  // Smooth damage-drain frost-white ghost bar
  if (ghostRatio > ratio) {
    ctx.fillStyle = 'rgba(226, 247, 255, 0.85)'
    ctx.fillRect(x + 1, y + 1, (barW - 2) * ghostRatio, barH - 2)
  }

  // Active glowing frost-crimson bar fill
  if (ratio > 0) {
    const fillW = Math.max(6, (barW - 2) * ratio)
    const grad = ctx.createLinearGradient(x, y, x + barW, y)
    grad.addColorStop(0, enraged ? '#b42348' : '#a82c4e')
    grad.addColorStop(0.55, enraged ? '#e8486c' : '#d94d6e')
    grad.addColorStop(1, enraged ? '#ff8aa0' : '#f27990')
    ctx.fillStyle = grad
    ctx.fillRect(x + 1, y + 1, fillW, barH - 2)

    // Top frost sheen
    ctx.fillStyle = 'rgba(255, 242, 248, 0.30)'
    ctx.fillRect(x + 1, y + 1, fillW, 3.2)
  }
  ctx.restore()

  // Track inner rim
  ctx.strokeStyle = 'rgba(196, 232, 252, 0.36)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(x, y, barW, barH, 6.5)
  ctx.stroke()

  // Crisp 50% Phase 2 notch marker
  const midX = x + barW * 0.5
  ctx.strokeStyle = 'rgba(240, 214, 152, 0.85)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(midX, y - 1.5)
  ctx.lineTo(midX, y + barH + 1.5)
  ctx.stroke()
  drawDiamond(ctx, midX, y - 2, 2.6, '#f4dfaa', '#22192c')
  drawDiamond(ctx, midX, y + barH + 2, 2.6, '#f4dfaa', '#22192c')

  ctx.restore()
}
