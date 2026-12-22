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
    const type = roster[i]
    const spec = ENEMIES[type]
    const spot = env.enemySpot(spec.radius)
    const dir = normalize(s.p.x - spot.x, s.p.y - spot.y, 0, 1)
    const enemy = {
      type,
      x: spot.x,
      y: spot.y,
      prevX: spot.x,
      prevY: spot.y,
      r: spec.radius,
      hp: spec.hp,
      maxHp: spec.hp,
      speed: spec.speed * s.weather.enemySpeedMultiplier,
      boss: spec.boss,
      vx: 0,
      vy: 0,
      faceX: dir.x,
      faceY: dir.y,
      walking: false,
      animMs: 0,
      attackAnim: 0,
      animState: 'idle',
      airborne: 0,
      stun: 0,
      hitCooldown: 0,
      flash: 0,
      shieldFlash: 0,
      healFlash: 0,
      attackCooldown: 0.55 + i * 0.22,
      attackWindup: 0,
      attackTarget: null,
      activeAction: null,
      path: null,
      pathTimer: 0,
      flankSign: s.rng() < 0.5 ? -1 : 1,
      patternStep: 0,
      spokePhase: s.rng() * TAU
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

function enemyPath(s, from, to, r, env) {
  const step = 24
  const cols = Math.floor((env.W - 2 * r - 6) / step) + 1
  const rows = Math.floor((env.H - 2 * r - 6) / step) + 1
  const points = []
  const valid = new Uint8Array(cols * rows)
  const parent = new Int32Array(cols * rows).fill(-1)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col
      const x = r + 3 + col * step
      const y = r + 3 + row * step
      points[i] = { x, y }
      valid[i] = env.openSpot(x, y, r) ? 1 : 0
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

function moveEnemyToward(s, e, dt, goal, env, speedScale = 1) {
  const oldX = e.x
  const oldY = e.y
  const directDist = Math.hypot(goal.x - e.x, goal.y - e.y)
  const step = e.speed * speedScale * dt

  let next = goal
  const needPath = !env.lineClear(e.x, e.y, goal.x, goal.y) || directDist > 160
  if (needPath) {
    e.pathTimer = (e.pathTimer || 0) - dt
    const tail = e.path?.at(-1)
    if (!e.path || e.pathTimer <= 0 || !tail || Math.hypot(tail.x - goal.x, tail.y - goal.y) > 42) {
      e.path = enemyPath(s, e, goal, e.r, env)
      e.pathTimer = 0.4
    }
    while (e.path?.length && Math.hypot(e.path[0].x - e.x, e.path[0].y - e.y) < Math.max(4, step)) {
      e.path.shift()
    }
    if (e.path?.length) next = e.path[0]
  }

  const dir = normalize(next.x - e.x, next.y - e.y, e.faceX, e.faceY)
  if (dir.d > 1) {
    const travel = Math.min(step, dir.d)
    const nx = e.x + dir.x * travel
    const ny = e.y + dir.y * travel
    if (env.openSpot(nx, ny, e.r)) {
      e.x = nx
      e.y = ny
    } else {
      // Try sliding along one axis
      if (env.openSpot(nx, e.y, e.r)) e.x = nx
      else if (env.openSpot(e.x, ny, e.r)) e.y = ny
      else e.pathTimer = 0
    }
    env.resolveCircleWalls(e, e.r)
    env.resolveArenaBounds(e, e.r)
  }

  const moved = Math.hypot(e.x - oldX, e.y - oldY)
  if (moved > 0.08) {
    e.walking = true
    e.animMs += moved * 1000 / Math.max(e.speed, 24)
    if (e.type !== 'rook') {
      const mDir = normalize(e.x - oldX, e.y - oldY, e.faceX, e.faceY)
      e.faceX = mDir.x
      e.faceY = mDir.y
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
      e.attackTarget = { kind: 'cone', dx: toPlayer.x, dy: toPlayer.y, halfAngle: 0.55, range: spec.range }
      e.attackWindup = spec.windup
      return true
    }

    case 'ram': {
      if (d > spec.range || !los) return false
      const maxLen = Math.min(295, d + 75)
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
      e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: 88 }
      e.attackWindup = spec.windup
      return true
    }

    case 'jack': {
      if (d > spec.range) return false
      const leadX = clamp(p.x + p.vx * 0.25, e.r + 6, env.W - e.r - 6)
      const leadY = clamp(p.y + p.vy * 0.25, e.r + 6, env.H - e.r - 6)
      const spot = env.findOpenSpot(leadX, leadY, e.r)
      const toSpot = normalize(spot.x - e.x, spot.y - e.y, toPlayer.x, toPlayer.y)
      e.faceX = toSpot.x
      e.faceY = toSpot.y
      e.attackTarget = { kind: 'leap', x: spot.x, y: spot.y, r: 44 }
      e.attackWindup = spec.windup
      return true
    }

    case 'broom': {
      if (d > spec.range || !los) return false
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = { kind: 'cone', dx: toPlayer.x, dy: toPlayer.y, halfAngle: 0.95, range: spec.range }
      e.attackWindup = spec.windup
      return true
    }

    case 'piper': {
      if (d > spec.range || !los) return false
      const count = s.wave >= 14 ? 5 : 3
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      e.attackTarget = {
        kind: 'volley',
        angles: buildFanAngles(aim, count, 0.24),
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
      e.attackTarget = { kind: 'cone', dx: e.faceX, dy: e.faceY, halfAngle: 0.65, range: spec.range }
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
      if (d > spec.range + 40) return false
      const enraged = e.hp <= e.maxHp * 0.5
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      if (e.patternStep % 2 === 0 && los) {
        const count = enraged ? 7 : 5
        e.attackTarget = {
          kind: 'volley',
          angles: buildFanAngles(aim, count, 0.2),
          range: 420,
          r: 6,
          speed: 265
        }
      } else {
        const count = enraged ? 12 : 8
        e.spokePhase += Math.PI / count
        e.attackTarget = {
          kind: 'volley',
          angles: buildRadialAngles(count, e.spokePhase),
          range: 420,
          r: 6,
          speed: 225
        }
      }
      e.patternStep++
      e.attackWindup = spec.windup
      return true
    }

    case 'stag': {
      if (d > spec.range + 45) return false
      const enraged = e.hp <= e.maxHp * 0.5
      e.faceX = toPlayer.x
      e.faceY = toPlayer.y
      const tryCharge = e.patternStep % 2 === 0 && los
      if (tryCharge) {
        const maxLen = Math.min(365, d + 100)
        const dist = clearLength(s.walls, env.W, env.H, e.x, e.y, toPlayer.x, toPlayer.y, maxLen, e.r + 3)
        if (dist >= 48) {
          const count = enraged ? 12 : 8
          e.spokePhase += Math.PI / count
          e.attackTarget = {
            kind: 'charge',
            x: e.x + toPlayer.x * dist,
            y: e.y + toPlayer.y * dist,
            dx: toPlayer.x,
            dy: toPlayer.y,
            r: e.r + 4,
            angles: buildRadialAngles(count, e.spokePhase),
            shotRange: 260,
            shotRadius: 6
          }
          e.patternStep++
          e.attackWindup = spec.windup
          return true
        }
      }
      // Ice Blast Barrage
      e.attackTarget = { kind: 'circle', x: e.x, y: e.y, r: 64, barrage: true, enraged }
      e.patternStep++
      e.attackWindup = spec.windup * 0.92
      return true
    }
  }
  return false
}

function executeEnemyAttack(s, e, env) {
  const spec = ENEMIES[e.type]
  const t = e.attackTarget
  e.attackTarget = null
  e.attackCooldown = spec.cooldown
  e.attackAnim = 0.28
  if (!t) return

  switch (e.type) {
    case 'snap': {
      // Slight forward lunge
      const lungeDist = clearLength(s.walls, env.W, env.H, e.x, e.y, t.dx, t.dy, 16, e.r + 1)
      e.x += t.dx * lungeDist
      e.y += t.dy * lungeDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + t.dx * (e.r + 10), e.y + t.dy * (e.r + 10), 18, 0.18)
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 22)
      }
      break
    }

    case 'ram': {
      e.activeAction = {
        kind: 'charge',
        targetX: t.x,
        targetY: t.y,
        dx: t.dx,
        dy: t.dy,
        speed: 440,
        hitPlayer: false,
        angles: null
      }
      break
    }

    case 'quill': {
      for (const angle of t.angles) {
        emitShot(s, e.x + Math.cos(angle) * (e.r + 3), e.y + Math.sin(angle) * (e.r + 3), angle, 375, t.r, t.range)
      }
      break
    }

    case 'bell': {
      emitImpact(s, t.x, t.y, t.r, 0.34)
      const toP = normalize(s.p.x - t.x, s.p.y - t.y, e.faceX, e.faceY)
      if (toP.d <= t.r + env.playerRadius * 0.7 && env.lineClear(t.x, t.y, s.p.x, s.p.y)) {
        env.damagePlayer(toP.x, toP.y, 30)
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
        duration: 0.32,
        r: t.r
      }
      break
    }

    case 'broom': {
      const stepDist = clearLength(s.walls, env.W, env.H, e.x, e.y, t.dx, t.dy, 12, e.r + 1)
      e.x += t.dx * stepDist
      e.y += t.dy * stepDist
      env.resolveCircleWalls(e, e.r)
      env.resolveArenaBounds(e, e.r)
      emitImpact(s, e.x + t.dx * 24, e.y + t.dy * 24, 34, 0.2)
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 26)
      }
      break
    }

    case 'piper': {
      for (const angle of t.angles) {
        emitShot(s, e.x + Math.cos(angle) * (e.r + 3), e.y + Math.sin(angle) * (e.r + 3), angle, 255, t.r, t.range)
      }
      break
    }

    case 'kettle': {
      const count = s.wave >= 15 ? 3 : 2
      emitImpact(s, e.x, e.y, e.r + 16, 0.22)
      const p = s.p
      const leadX = clamp(p.x + p.vx * 0.35, 36, env.W - 36)
      const leadY = clamp(p.y + p.vy * 0.35, 36, env.H - 36)
      const first = env.findOpenSpot(leadX, leadY, 20)
      emitBlast(s, first.x, first.y, 42, 1.05)
      const baseAngle = s.rng() * TAU
      for (let k = 1; k < count; k++) {
        const a = baseAngle + (k - 1) * (TAU / Math.max(1, count - 1)) + (s.rng() - 0.5) * 0.5
        const dist = 62 + s.rng() * 34
        const spot = env.findOpenSpot(
          clamp(p.x + Math.cos(a) * dist, 36, env.W - 36),
          clamp(p.y + Math.sin(a) * dist, 36, env.H - 36),
          20
        )
        emitBlast(s, spot.x, spot.y, 42, 1.05)
      }
      break
    }

    case 'rook': {
      emitImpact(s, e.x + t.dx * (e.r + 14), e.y + t.dy * (e.r + 14), 26, 0.2, '185,235,255')
      if (coneHitsPlayer(s, e.x, e.y, t.dx, t.dy, t.range, t.halfAngle, env)) {
        env.damagePlayer(t.dx, t.dy, 28)
      }
      break
    }

    case 'moth': {
      if (t.kind === 'heal') {
        const ally = t.target
        if (ally && s.enemies.includes(ally) && ally.hp > 0) {
          ally.hp = Math.min(ally.maxHp, ally.hp + 2)
          ally.healFlash = 0.38
          emitImpact(s, ally.x, ally.y, ally.r + 22, 0.34, '110,245,195')
        }
      } else if (t.kind === 'volley') {
        for (const angle of t.angles) {
          emitShot(s, e.x + Math.cos(angle) * (e.r + 3), e.y + Math.sin(angle) * (e.r + 3), angle, 230, t.r, t.range)
        }
      }
      break
    }

    case 'matron': {
      const speed = t.speed || 250
      for (const angle of t.angles) {
        emitShot(s, e.x + Math.cos(angle) * (e.r + 4), e.y + Math.sin(angle) * (e.r + 4), angle, speed, t.r, t.range)
      }
      emitImpact(s, e.x, e.y, e.r + 18, 0.24)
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
          speed: 520,
          hitPlayer: false,
          angles: t.angles,
          shotRange: t.shotRange,
          shotRadius: t.shotRadius
        }
      } else {
        // Ice Blast Barrage
        emitImpact(s, e.x, e.y, 64, 0.32, '150,225,255')
        const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
        if (toP.d <= 64 + env.playerRadius * 0.65 && env.lineClear(e.x, e.y, s.p.x, s.p.y)) {
          env.damagePlayer(toP.x, toP.y, 28)
        }
        const count = t.enraged ? 6 : 4
        const p = s.p
        const lead = env.findOpenSpot(
          clamp(p.x + p.vx * 0.38, 40, env.W - 40),
          clamp(p.y + p.vy * 0.38, 40, env.H - 40),
          22
        )
        emitBlast(s, lead.x, lead.y, 44, 1.05)
        const base = s.rng() * TAU
        for (let k = 1; k < count; k++) {
          const a = base + (k - 1) * (TAU / (count - 1))
          const ringDist = 78 + (k % 2) * 32
          const spot = env.findOpenSpot(
            clamp(p.x + Math.cos(a) * ringDist, 40, env.W - 40),
            clamp(p.y + Math.sin(a) * ringDist, 40, env.H - 40),
            22
          )
          emitBlast(s, spot.x, spot.y, 44, 1.05)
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

    let stopped = rem <= step + 1
    if (env.openSpot(nextX, nextY, e.r)) {
      e.x = nextX
      e.y = nextY
    } else {
      stopped = true
    }
    env.resolveCircleWalls(e, e.r)
    env.resolveArenaBounds(e, e.r)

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
            250,
            act.shotRadius || 6,
            act.shotRange || 260
          )
        }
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
      const toP = normalize(s.p.x - e.x, s.p.y - e.y, e.faceX, e.faceY)
      if (toP.d <= act.r + env.playerRadius * 0.65 && env.lineClear(e.x, e.y, s.p.x, s.p.y)) {
        env.damagePlayer(toP.x, toP.y, 26)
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
      if (d < 150) {
        moveEnemyAway(s, e, dt, p, env, 0.95)
      } else if (d > 430 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        turnToward(e, p.x, p.y, 6, dt)
      }
      break
    }

    case 'broom': {
      if (d > spec.range * 0.95) {
        const flankAngle = Math.atan2(e.y - p.y, e.x - p.x) + e.flankSign * 0.68
        const flankDist = Math.max(spec.range * 0.75, d * 0.72)
        const flankGoal = {
          x: clamp(p.x + Math.cos(flankAngle) * flankDist, e.r + 10, env.W - e.r - 10),
          y: clamp(p.y + Math.sin(flankAngle) * flankDist, e.r + 10, env.H - e.r - 10)
        }
        const goal = env.openSpot(flankGoal.x, flankGoal.y, e.r) ? flankGoal : p
        moveEnemyToward(s, e, dt, goal, env)
      } else {
        moveEnemyToward(s, e, dt, p, env)
      }
      break
    }

    case 'piper': {
      if (d < 130) {
        moveEnemyAway(s, e, dt, p, env, 0.85)
      } else if (d > 250 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        turnToward(e, p.x, p.y, 6, dt)
      }
      break
    }

    case 'kettle': {
      if (d < 175) {
        moveEnemyAway(s, e, dt, p, env, 0.9)
      } else if (d > 380) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        turnToward(e, p.x, p.y, 4, dt)
      }
      break
    }

    case 'rook': {
      turnToward(e, p.x, p.y, 4.2, dt)
      if (d > spec.range * 0.75 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      }
      break
    }

    case 'moth': {
      if (d < 175) {
        moveEnemyAway(s, e, dt, p, env, 1.0)
      } else {
        const ally = findWoundedAlly(s, e, 520)
        if (ally) {
          const distAlly = Math.hypot(ally.x - e.x, ally.y - e.y)
          if (distAlly > spec.range * 0.82) {
            moveEnemyToward(s, e, dt, ally, env)
          } else {
            turnToward(e, ally.x, ally.y, 6, dt)
          }
        } else if (d > 280 || !los) {
          moveEnemyToward(s, e, dt, p, env, 0.85)
        } else {
          turnToward(e, p.x, p.y, 6, dt)
        }
      }
      break
    }

    case 'matron': {
      if (d < 150) {
        moveEnemyAway(s, e, dt, p, env, 0.8)
      } else if (d > 320 || !los) {
        moveEnemyToward(s, e, dt, p, env)
      } else {
        // Gentle orbital drift
        const orbitAngle = Math.atan2(e.y - p.y, e.x - p.x) + e.flankSign * 0.55
        const goal = {
          x: clamp(p.x + Math.cos(orbitAngle) * 230, e.r + 12, env.W - e.r - 12),
          y: clamp(p.y + Math.sin(orbitAngle) * 230, e.r + 12, env.H - e.r - 12)
        }
        moveEnemyToward(s, e, dt, env.openSpot(goal.x, goal.y, e.r) ? goal : p, env, 0.72)
      }
      turnToward(e, p.x, p.y, 6, dt)
      break
    }

    default: {
      // snap, ram, bell, jack, stag
      moveEnemyToward(s, e, dt, p, env)
      break
    }
  }
}

export function updateEnemies(s, dt, env) {
  for (let i = s.enemies.length - 1; i >= 0; i--) {
    const e = s.enemies[i]
    e.walking = false
    e.attackCooldown = Math.max(0, e.attackCooldown - dt)
    e.attackAnim = Math.max(0, e.attackAnim - dt)
    e.flash = Math.max(0, e.flash - dt)
    e.shieldFlash = Math.max(0, e.shieldFlash - dt)
    e.healFlash = Math.max(0, e.healFlash - dt)
    e.hitCooldown = Math.max(0, e.hitCooldown - dt)

    if (e.stun > 0) {
      e.stun = Math.max(0, e.stun - dt)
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
      e.animState = enemyAnimState(e)
      if (s.mode !== 'play') return
      continue
    }

    if (e.attackWindup > 0) {
      e.attackWindup -= dt
      if (e.type === 'rook') {
        turnToward(e, s.p.x, s.p.y, 0.8, dt)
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
        if (s.mode !== 'play') return
      }
      e.animState = enemyAnimState(e)
      continue
    }

    if (e.attackCooldown <= 0 && startEnemyAttack(s, e, env)) {
      e.animState = enemyAnimState(e)
      continue
    }

    steerEnemy(s, e, dt, env)
    e.animState = enemyAnimState(e)
  }

  // Soft separation between grounded enemies so packs stay readable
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
  // Rook directional front shield block
  if (e.type === 'rook' && e.stun <= 0) {
    const toBall = normalize(b.x - e.x, b.y - e.y, -e.faceX, -e.faceY)
    const dot = e.faceX * toBall.x + e.faceY * toBall.y
    if (dot > 0.25) {
      e.shieldFlash = 0.24
      const sparkX = e.x + toBall.x * (e.r + 4)
      const sparkY = e.y + toBall.y * (e.r + 4)
      emitImpact(s, sparkX, sparkY, e.r + 12, 0.22, '185,235,255')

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

  const knockScale = e.boss ? 0.35 : e.type === 'bell' ? 0.55 : e.type === 'rook' ? 0.65 : 1
  const stunScale = e.boss ? 0.25 : e.type === 'bell' ? 0.6 : e.type === 'rook' ? 0.75 : 1
  const shove = (95 + speed * 0.5 + b.size * 3) * s.knockbackMultiplier * knockScale

  e.vx += nx * shove
  e.vy += ny * shove
  e.stun = (0.42 + s.stunBonus) * stunScale
  e.path = null

  // Boss windups resist light hits; only heavy snowballs (> 28 radius) interrupt them
  const interruptible = !e.boss || b.size > 28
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
    s.enemies = s.enemies.filter(enemy => enemy !== e)
    s.kills++
    return { blocked: false, killed: true }
  }
  return { blocked: false, killed: false }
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

  // HP pips for multi-HP non-boss enemies
  if (!e.boss && e.maxHp > 1) {
    const pipW = 5
    const gap = 2
    const totalW = e.maxHp * pipW + (e.maxHp - 1) * gap
    const startX = x - totalW / 2
    const pipY = y - e.r - 10
    for (let i = 0; i < e.maxHp; i++) {
      ctx.fillStyle = i < e.hp ? '#e25b64' : 'rgba(20, 35, 50, 0.45)'
      ctx.fillRect(startX + i * (pipW + gap), pipY, pipW, 3.5)
    }
  }
  ctx.restore()
}

export function drawBossBar(ctx, s, W, H) {
  const boss = s.enemies.find(e => e.boss)
  if (!boss) return
  const spec = ENEMIES[boss.type]
  const ratio = clamp(boss.hp / boss.maxHp, 0, 1)
  const barW = 360
  const barH = 14
  const x = (W - barW) / 2
  const y = H - 32

  ctx.save()
  // Backdrop pill
  ctx.fillStyle = 'rgba(10, 26, 43, 0.82)'
  ctx.strokeStyle = 'rgba(196, 228, 247, 0.35)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x - 12, y - 22, barW + 24, 44, 10)
  ctx.fill()
  ctx.stroke()

  // Label
  ctx.fillStyle = '#edf8ff'
  ctx.font = '800 11px ui-rounded, "Trebuchet MS", system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText(`${spec.name.toUpperCase()} · ${spec.role}`, x, y - 7)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#bdeafa'
  ctx.fillText(`${Math.max(0, boss.hp)} / ${boss.maxHp}`, x + barW, y - 7)

  // Track
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.beginPath()
  ctx.roundRect(x, y, barW, barH, 6)
  ctx.fill()

  // Fill
  if (ratio > 0) {
    const grad = ctx.createLinearGradient(x, y, x + barW, y)
    grad.addColorStop(0, boss.type === 'stag' ? '#5bb6e8' : '#b44f7e')
    grad.addColorStop(1, boss.type === 'stag' ? '#a6ebff' : '#ef6c75')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(x, y, Math.max(8, barW * ratio), barH, 6)
    ctx.fill()
  }
  ctx.restore()
}
