// Wonderland Paper & Ink — Winter Courtyard Environment, 2.5D Snow-Capped Walls & Atmospheric VFX
// Cohesive palette: #503746 dark plum-brown ink, cel-shaded opaque winter blues/whites, warm golden-amber lantern glow.

const INK = '#503746'
const INK_DEEP = '#271D30'

const WALL_EXTRUDE = 14
const MAX_PARTICLES = 240

const WEATHER_PRESETS = {
  powderfall: {
    id: 'powderfall',
    windX: 26,
    windGust: 12,
    counts: [52, 46, 26],
    fallSpeed: [24, 44, 72],
    sizeRange: [
      [1.0, 1.8],
      [1.8, 2.9],
      [2.8, 4.1]
    ],
    streak: 0.12,
    glint: false
  },
  hard_crust: {
    id: 'hard_crust',
    windX: 48,
    windGust: 20,
    counts: [32, 28, 16],
    fallSpeed: [28, 50, 82],
    sizeRange: [
      [0.9, 1.5],
      [1.4, 2.3],
      [2.1, 3.2]
    ],
    streak: 0.22,
    glint: true
  },
  black_ice: {
    id: 'black_ice',
    windX: 98,
    windGust: 34,
    counts: [44, 42, 24],
    fallSpeed: [56, 94, 148],
    sizeRange: [
      [0.9, 1.4],
      [1.3, 2.1],
      [1.9, 2.9]
    ],
    streak: 0.72,
    glint: true
  }
}

function getWeatherId(weather) {
  if (!weather) return 'powderfall'
  if (typeof weather === 'string') return WEATHER_PRESETS[weather] ? weather : 'powderfall'
  return WEATHER_PRESETS[weather.id] ? weather.id : 'powderfall'
}

function wallKey(w) {
  return `${w.x | 0},${w.y | 0},${w.w | 0},${w.h | 0}`
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function makeFallbackRng(seed = 1337) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function buildWallDetail(w, rng) {
  const extrude = WALL_EXTRUDE
  const faceY = w.y + w.h - extrude
  const topY = w.y - extrude

  // 1. Stone masonry blocks across 2 staggered courses on the front face
  const stones = []
  const rowHeights = [Math.round(extrude * 0.52), extrude - Math.round(extrude * 0.52)]
  const stonePalette = ['#6b8399', '#61798f', '#758da3', '#5a7086']
  let curY = faceY
  for (let row = 0; row < 2; row++) {
    const rh = rowHeights[row]
    let curX = w.x + 1
    const maxX = w.x + w.w - 1
    let first = true
    while (curX < maxX - 2) {
      const targetW = first && row === 1
        ? 10 + rng() * 10
        : 16 + rng() * 16
      const sw = Math.min(targetW, maxX - curX)
      if (sw >= 5) {
        stones.push({
          x: curX,
          y: curY,
          w: sw,
          h: rh,
          color: stonePalette[Math.floor(rng() * stonePalette.length)],
          shade: rng() > 0.62
        })
      }
      curX += sw
      first = false
    }
    curY += rh
  }

  // 2. Scalloped snow overhang lip along the front of the top cap
  const lipScallops = []
  const spanW = w.w + 4
  const count = Math.max(2, Math.round(spanW / 18))
  const step = spanW / count
  for (let i = 0; i < count; i++) {
    lipScallops.push({
      x0: w.x - 2 + i * step,
      x1: w.x - 2 + (i + 1) * step,
      drop: 2.2 + rng() * 3.4
    })
  }

  // 3. Hanging icicles along the front snow overhang
  const icicles = []
  let ix = w.x + 6 + rng() * 8
  const maxIx = w.x + w.w - 6
  while (ix < maxIx) {
    if (rng() < 0.72) {
      icicles.push({
        x: ix,
        w: 2.4 + rng() * 2.2,
        len: 4.5 + rng() * 6.5
      })
    }
    ix += 11 + rng() * 14
  }

  // 4. Frosted base snowbank pillows hugging the ground line
  const basePuffs = []
  const puffCount = Math.max(2, Math.round(w.w / 24))
  for (let i = 0; i < puffCount; i++) {
    const t = puffCount === 1 ? 0.5 : i / (puffCount - 1)
    basePuffs.push({
      x: w.x + 6 + t * Math.max(0, w.w - 12) + (rng() - 0.5) * 6,
      rx: 8 + rng() * 8,
      ry: 2.8 + rng() * 2.2
    })
  }

  // 5. Subtle snow surface crest lines on top cap
  const topDimples = []
  const dimpleCount = Math.max(1, Math.min(4, Math.floor((w.w * w.h) / 1400)))
  for (let i = 0; i < dimpleCount; i++) {
    topDimples.push({
      x: w.x + 8 + rng() * Math.max(4, w.w - 16),
      y: topY + 6 + rng() * Math.max(4, w.h - 14),
      len: Math.min(w.w * 0.45, 10 + rng() * 16)
    })
  }

  return {
    extrude,
    faceY,
    topY,
    stones,
    lipScallops,
    icicles,
    basePuffs,
    topDimples
  }
}

function buildPerimeterProps(width, height, rng) {
  // Subtle snow-banked courtyard border stones along all 4 edges
  const topStones = []
  const bottomStones = []
  const leftStones = []
  const rightStones = []
  const stoneColors = ['#7c92a6', '#6d8499', '#879cb0', '#647a8f']

  let x = 36
  while (x < width - 56) {
    const sw = 28 + rng() * 26
    topStones.push({
      x,
      w: Math.min(sw, width - 38 - x),
      h: 8 + rng() * 3,
      color: stoneColors[Math.floor(rng() * stoneColors.length)],
      snowDrop: 1.5 + rng() * 2.4
    })
    x += sw + 1
  }

  x = 36
  while (x < width - 56) {
    const sw = 30 + rng() * 26
    bottomStones.push({
      x,
      w: Math.min(sw, width - 38 - x),
      h: 7 + rng() * 2.5,
      color: stoneColors[Math.floor(rng() * stoneColors.length)]
    })
    x += sw + 1
  }

  let y = 36
  while (y < height - 56) {
    const sh = 26 + rng() * 24
    leftStones.push({
      y,
      h: Math.min(sh, height - 38 - y),
      w: 8 + rng() * 2.5,
      color: stoneColors[Math.floor(rng() * stoneColors.length)]
    })
    y += sh + 1
  }

  y = 36
  while (y < height - 56) {
    const sh = 26 + rng() * 24
    rightStones.push({
      y,
      h: Math.min(sh, height - 38 - y),
      w: 8 + rng() * 2.5,
      color: stoneColors[Math.floor(rng() * stoneColors.length)]
    })
    y += sh + 1
  }

  // Soft snowbank drifts tucked along the perimeter walls
  const edgeDrifts = []
  for (let i = 0; i < 14; i++) {
    const side = i % 4
    if (side === 0) {
      edgeDrifts.push({ x: 56 + rng() * (width - 112), y: 11, rx: 22 + rng() * 26, ry: 5 + rng() * 4 })
    } else if (side === 1) {
      edgeDrifts.push({ x: 56 + rng() * (width - 112), y: height - 9, rx: 24 + rng() * 28, ry: 5 + rng() * 3.5 })
    } else if (side === 2) {
      edgeDrifts.push({ x: 10, y: 56 + rng() * (height - 112), rx: 5 + rng() * 4, ry: 20 + rng() * 24 })
    } else {
      edgeDrifts.push({ x: width - 10, y: 56 + rng() * (height - 112), rx: 5 + rng() * 4, ry: 20 + rng() * 24 })
    }
  }

  // Delicate frost crystals near the outer courtyard margins
  const frostCrystals = []
  for (let i = 0; i < 16; i++) {
    const side = i % 4
    let fx, fy
    if (side === 0) {
      fx = 55 + rng() * (width - 110)
      fy = 17 + rng() * 14
    } else if (side === 1) {
      fx = 55 + rng() * (width - 110)
      fy = height - 17 - rng() * 14
    } else if (side === 2) {
      fx = 17 + rng() * 14
      fy = 55 + rng() * (height - 110)
    } else {
      fx = width - 17 - rng() * 14
      fy = 55 + rng() * (height - 110)
    }
    frostCrystals.push({
      x: fx,
      y: fy,
      size: 3.5 + rng() * 3.2,
      rot: rng() * Math.PI
    })
  }

  // 4 corner wrought-iron lanterns
  const lanterns = [
    { x: 24, y: 24, corner: 'tl', phase: rng() * Math.PI * 2 },
    { x: width - 24, y: 24, corner: 'tr', phase: rng() * Math.PI * 2 },
    { x: 24, y: height - 22, corner: 'bl', phase: rng() * Math.PI * 2 },
    { x: width - 24, y: height - 22, corner: 'br', phase: rng() * Math.PI * 2 }
  ]

  // Overhanging snow-dusted pine boughs in the 4 corners
  const boughs = [
    { x: 0, y: 0, angle: 0.42, flipX: 1, flipY: 1, scale: 1.0, phase: rng() * 6 },
    { x: width, y: 0, angle: 0.38, flipX: -1, flipY: 1, scale: 1.02, phase: rng() * 6 },
    { x: 0, y: height, angle: 0.34, flipX: 1, flipY: -1, scale: 0.88, phase: rng() * 6 },
    { x: width, y: height, angle: 0.36, flipX: -1, flipY: -1, scale: 0.9, phase: rng() * 6 }
  ]

  return { topStones, bottomStones, leftStones, rightStones, edgeDrifts, frostCrystals, lanterns, boughs }
}

function buildSnowLayers(width, height, rng, weatherId) {
  const preset = WEATHER_PRESETS[weatherId] || WEATHER_PRESETS.powderfall
  const layers = []
  for (let layer = 0; layer < 3; layer++) {
    const count = preset.counts[layer]
    const [rMin, rMax] = preset.sizeRange[layer]
    const baseVy = preset.fallSpeed[layer]
    const flakes = new Array(count)
    for (let i = 0; i < count; i++) {
      flakes[i] = {
        x: rng() * width,
        y: rng() * height,
        r: rMin + rng() * (rMax - rMin),
        vy: baseVy * (0.78 + rng() * 0.48),
        vxFactor: 0.65 + rng() * 0.65,
        swayAmp: (layer === 0 ? 6 : layer === 1 ? 14 : 20) * (0.5 + rng() * 0.8),
        swayFreq: 0.8 + rng() * 1.4,
        phase: rng() * Math.PI * 2,
        alpha: layer === 0 ? 0.42 + rng() * 0.24 : layer === 1 ? 0.68 + rng() * 0.22 : 0.78 + rng() * 0.2,
        twinkle: rng() * Math.PI * 2
      }
    }
    layers.push(flakes)
  }
  return layers
}

/**
 * Create precomputed room environment state for a Winter GenJam arena.
 * @param {number} width
 * @param {number} height
 * @param {Array<{x:number, y:number, w:number, h:number}>} walls
 * @param {() => number} [rng]
 * @param {{id:string}|string} [weather]
 */
export function createEnvironment(width, height, walls = [], rng = Math.random, weather = null) {
  const safeRng = typeof rng === 'function' ? rng : makeFallbackRng(1337)
  const weatherId = getWeatherId(weather)

  const wallDetails = new Map()
  const wallDetailsByKey = new Map()
  for (const w of walls) {
    const detail = buildWallDetail(w, safeRng)
    wallDetails.set(w, detail)
    wallDetailsByKey.set(wallKey(w), detail)
  }

  const perimeter = buildPerimeterProps(width, height, safeRng)
  const snowLayers = buildSnowLayers(width, height, safeRng, weatherId)

  return {
    width,
    height,
    weatherId,
    time: 0,
    windPhase: safeRng() * Math.PI * 2,
    rng: safeRng,
    wallDetails,
    wallDetailsByKey,
    perimeter,
    snowLayers,
    particles: []
  }
}

function getWallDetail(w, env) {
  if (env) {
    const direct = env.wallDetails.get(w)
    if (direct) return direct
    const key = wallKey(w)
    const byKey = env.wallDetailsByKey.get(key)
    if (byKey) return byKey
    const created = buildWallDetail(w, env.rng || makeFallbackRng((w.x * 73 + w.y * 199) | 0))
    env.wallDetails.set(w, created)
    env.wallDetailsByKey.set(key, created)
    return created
  }
  return buildWallDetail(w, makeFallbackRng(((w.x * 73) ^ (w.y * 199) ^ (w.w * 31)) | 0))
}

/**
 * Spawn crisp cel-shaded snow & impact particles with 2.5D gravity arc and ground settle.
 * @param {object} env
 * @param {number} x
 * @param {number} y
 * @param {number} [count=8]
 * @param {number} [speed=90]
 * @param {'roll'|'shatter'|'step'|'slam'|'ember'} [kind='shatter']
 */
export function spawnSnowBurst(env, x, y, count = 8, speed = 90, kind = 'shatter') {
  if (!env || !env.particles) return
  const rng = env.rng || Math.random
  const list = env.particles
  const n = Math.max(1, Math.min(36, Math.round(count)))

  for (let i = 0; i < n; i++) {
    if (list.length >= MAX_PARTICLES) {
      // Overwrite oldest particle to keep steady memory & 60fps
      list.shift()
    }
    const angle = rng() * Math.PI * 2
    const spd = speed * (0.42 + rng() * 0.78)

    if (kind === 'ember') {
      list.push({
        kind: 'ember',
        x: x + (rng() - 0.5) * 10,
        y: y + (rng() - 0.5) * 8,
        z: 6 + rng() * 14,
        vx: Math.cos(angle) * spd * 0.45,
        vy: Math.sin(angle) * spd * 0.35 - 12,
        vz: 24 + rng() * 44,
        gravity: -18,
        size: 1.8 + rng() * 2.3,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 6,
        age: 0,
        life: 0.42 + rng() * 0.42,
        settled: false,
        color: rng() < 0.45 ? '#fff4cf' : rng() < 0.8 ? '#ffcf70' : '#f29a42'
      })
    } else if (kind === 'step') {
      list.push({
        kind: 'puff',
        x: x + (rng() - 0.5) * 6,
        y: y + (rng() - 0.5) * 4,
        z: 1 + rng() * 2,
        vx: Math.cos(angle) * spd * 0.45,
        vy: Math.sin(angle) * spd * 0.35,
        vz: 18 + rng() * 22,
        gravity: 130,
        size: 1.6 + rng() * 1.8,
        rot: rng() * Math.PI * 2,
        vrot: 0,
        age: 0,
        life: 0.24 + rng() * 0.18,
        settled: false,
        color: '#f7fcff'
      })
    } else if (kind === 'roll') {
      const isChip = rng() < 0.45
      list.push({
        kind: isChip ? 'chunk' : 'puff',
        x: x + (rng() - 0.5) * 8,
        y: y + (rng() - 0.5) * 6,
        z: 2 + rng() * 4,
        vx: Math.cos(angle) * spd * 0.65,
        vy: Math.sin(angle) * spd * 0.55,
        vz: 26 + rng() * 42,
        gravity: 180,
        size: isChip ? 1.8 + rng() * 2.0 : 2.4 + rng() * 2.6,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 9,
        age: 0,
        life: 0.28 + rng() * 0.24,
        settled: false,
        color: isChip ? '#ffffff' : '#e4f3fa'
      })
    } else if (kind === 'slam') {
      const r = rng()
      const sub = r < 0.48 ? 'chunk' : r < 0.84 ? 'puff' : 'shard'
      list.push({
        kind: sub,
        x: x + (rng() - 0.5) * 14,
        y: y + (rng() - 0.5) * 10,
        z: 3 + rng() * 8,
        vx: Math.cos(angle) * spd * (sub === 'puff' ? 0.72 : 1.05),
        vy: Math.sin(angle) * spd * (sub === 'puff' ? 0.58 : 0.85),
        vz: sub === 'puff' ? 32 + rng() * 48 : 74 + rng() * 92,
        gravity: sub === 'puff' ? 95 : 275,
        size: sub === 'puff' ? 4.2 + rng() * 4.5 : sub === 'chunk' ? 3.2 + rng() * 3.4 : 2.6 + rng() * 2.8,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 12,
        age: 0,
        life: sub === 'puff' ? 0.45 + rng() * 0.32 : 0.58 + rng() * 0.36,
        settled: false,
        color: sub === 'shard' ? '#d4f1ff' : '#ffffff'
      })
    } else {
      // 'shatter' (default)
      const isChunk = rng() < 0.62
      list.push({
        kind: isChunk ? 'chunk' : 'puff',
        x: x + (rng() - 0.5) * 10,
        y: y + (rng() - 0.5) * 8,
        z: 4 + rng() * 10,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd * 0.82,
        vz: isChunk ? 56 + rng() * 78 : 26 + rng() * 42,
        gravity: isChunk ? 255 : 110,
        size: isChunk ? 2.6 + rng() * 3.2 : 3.2 + rng() * 3.6,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 11,
        age: 0,
        life: isChunk ? 0.48 + rng() * 0.34 : 0.36 + rng() * 0.26,
        settled: false,
        color: isChunk ? '#ffffff' : '#e6f5fc'
      })
    }
  }
}

/**
 * Update falling snow layers, lantern flicker, and dynamic snow/impact particles.
 * @param {object} env
 * @param {number} dt
 * @param {{id:string}|string} [weather]
 */
export function updateEnvironment(env, dt, weather) {
  if (!env || dt <= 0) return
  env.time += dt
  if (weather) {
    const nextId = getWeatherId(weather)
    if (nextId !== env.weatherId) {
      env.weatherId = nextId
      env.snowLayers = buildSnowLayers(env.width, env.height, env.rng, nextId)
    }
  }

  const preset = WEATHER_PRESETS[env.weatherId] || WEATHER_PRESETS.powderfall
  const gust = Math.sin(env.time * 0.72 + env.windPhase) * preset.windGust
  const windX = preset.windX + gust
  const w = env.width
  const h = env.height
  const pad = 18

  // Update 3 parallax falling snow layers
  for (let layer = 0; layer < env.snowLayers.length; layer++) {
    const flakes = env.snowLayers[layer]
    const depthMult = layer === 0 ? 0.55 : layer === 1 ? 1.0 : 1.48
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i]
      const sway = Math.sin(env.time * f.swayFreq + f.phase) * f.swayAmp
      f.x += (windX * depthMult * f.vxFactor + sway) * dt
      f.y += f.vy * dt

      if (f.y > h + pad) {
        f.y = -pad
        f.x = ((f.x % (w + pad * 2)) + (w + pad * 2)) % (w + pad * 2) - pad
      }
      if (f.x > w + pad) f.x -= w + pad * 2
      else if (f.x < -pad) f.x += w + pad * 2
    }
  }

  // Update dynamic snow & ember particles (swap-pop removal for zero allocations)
  const particles = env.particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]
    p.age += dt
    if (p.age >= p.life) {
      particles[i] = particles[particles.length - 1]
      particles.pop()
      continue
    }

    if (p.kind === 'ember') {
      p.x += (p.vx + Math.sin(env.time * 9 + p.rot) * 14) * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.vz -= p.gravity * dt
      p.vx *= Math.max(0, 1 - dt * 2.2)
      p.vy *= Math.max(0, 1 - dt * 2.2)
    } else if (!p.settled) {
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.vz -= p.gravity * dt
      p.rot += p.vrot * dt

      if (p.z <= 0) {
        p.z = 0
        if (p.kind === 'chunk' && Math.abs(p.vz) > 48) {
          p.vz = -p.vz * 0.28
          p.vx *= 0.45
          p.vy *= 0.45
          p.vrot *= 0.4
        } else {
          p.settled = true
          p.vx = 0
          p.vy = 0
          p.vz = 0
          p.vrot = 0
        }
      }
    }
  }
}

/**
 * Draw subtle snow-banked courtyard border, frost edging, and corner lantern floor light pools.
 * Call after drawSnowField and before wall shadows / combat warnings.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} env
 */
export function drawEnvironmentBackdrop(ctx, env) {
  if (!env) return
  const { width, height, perimeter, time } = env

  ctx.save()

  // 1. Soft perimeter snowbank drifts tucked along the courtyard edges
  ctx.fillStyle = '#edf7fc'
  for (const d of perimeter.edgeDrifts) {
    ctx.beginPath()
    ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // 2. Low-profile frosted stone/timber courtyard parapet edging
  ctx.lineWidth = 1.4
  ctx.strokeStyle = INK

  // Top parapet strip (slight cast shadow onto snow below)
  ctx.fillStyle = 'rgba(78, 108, 134, 0.2)'
  ctx.fillRect(10, 10, width - 20, 6)
  for (const s of perimeter.topStones) {
    ctx.fillStyle = s.color
    ctx.fillRect(s.x, 0, s.w, s.h)
    ctx.strokeRect(s.x, 0, s.w, s.h)
    // Frost cap on top stone
    ctx.fillStyle = '#f4fbff'
    ctx.fillRect(s.x + 1, 0, Math.max(0, s.w - 2), 3 + s.snowDrop * 0.5)
  }

  // Bottom parapet strip
  for (const s of perimeter.bottomStones) {
    const sy = height - s.h
    ctx.fillStyle = s.color
    ctx.fillRect(s.x, sy, s.w, s.h)
    ctx.strokeRect(s.x, sy, s.w, s.h)
    ctx.fillStyle = '#e5f3fa'
    ctx.fillRect(s.x + 1, sy + 1, Math.max(0, s.w - 2), 2.5)
  }

  // Left & right parapet strips
  for (const s of perimeter.leftStones) {
    ctx.fillStyle = s.color
    ctx.fillRect(0, s.y, s.w, s.h)
    ctx.strokeRect(0, s.y, s.w, s.h)
    ctx.fillStyle = '#eef8fd'
    ctx.fillRect(s.w - 3, s.y + 1, 2.2, Math.max(0, s.h - 2))
  }
  for (const s of perimeter.rightStones) {
    const sx = width - s.w
    ctx.fillStyle = s.color
    ctx.fillRect(sx, s.y, s.w, s.h)
    ctx.strokeRect(sx, s.y, s.w, s.h)
    ctx.fillStyle = '#cfe2ee'
    ctx.fillRect(sx + 1, s.y + 1, 2.2, Math.max(0, s.h - 2))
  }

  // 3. Delicate frost crystals tucked along the courtyard margin
  ctx.strokeStyle = 'rgba(130, 174, 201, 0.65)'
  ctx.lineWidth = 1.1
  for (const c of perimeter.frostCrystals) {
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate(c.rot)
    ctx.beginPath()
    for (let a = 0; a < 3; a++) {
      const ang = (a * Math.PI) / 3
      const dx = Math.cos(ang) * c.size
      const dy = Math.sin(ang) * c.size
      ctx.moveTo(-dx, -dy)
      ctx.lineTo(dx, dy)
    }
    ctx.stroke()
    ctx.restore()
  }

  // 4. Warm golden-amber lantern light pools on the snow at the 4 corners
  for (const l of perimeter.lanterns) {
    const flicker = 0.92 + Math.sin(time * 5.2 + l.phase) * 0.05 + Math.sin(time * 11.7 + l.phase * 2.1) * 0.03
    const radius = 92 * flicker
    const gx = l.corner.includes('l') ? l.x + 14 : l.x - 14
    const gy = l.corner.includes('t') ? l.y + 14 : l.y - 10
    const grad = ctx.createRadialGradient(gx, gy, 4, gx, gy, radius)
    grad.addColorStop(0, `rgba(255, 224, 152, ${(0.34 * flicker).toFixed(3)})`)
    grad.addColorStop(0.42, `rgba(248, 176, 86, ${(0.16 * flicker).toFixed(3)})`)
    grad.addColorStop(1, 'rgba(248, 176, 86, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(gx, gy, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

/**
 * Draw warm flickering amber candle light pool on the snow around Candle Girl.
 * Scales subtly with remaining HP.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number}} playerPos
 * @param {number} hp
 * @param {number} maxHp
 * @param {number} [time]
 */
export function drawCandleGlow(ctx, playerPos, hp = 5, maxHp = 7, time) {
  if (!playerPos) return
  const t = typeof time === 'number' ? time : performance.now() * 0.001
  const hpRatio = clamp(maxHp > 0 ? hp / maxHp : 1, 0.15, 1)
  const flicker = 0.94 + Math.sin(t * 7.4) * 0.035 + Math.sin(t * 15.1 + 1.3) * 0.025
  const radius = (44 + 42 * hpRatio) * flicker
  const gx = playerPos.x
  const gy = playerPos.y + 10

  ctx.save()
  const grad = ctx.createRadialGradient(gx, gy, 3, gx, gy, radius)
  const coreAlpha = (0.19 + 0.14 * hpRatio) * flicker
  const midAlpha = (0.09 + 0.08 * hpRatio) * flicker
  grad.addColorStop(0, `rgba(255, 236, 176, ${coreAlpha.toFixed(3)})`)
  grad.addColorStop(0.48, `rgba(252, 186, 94, ${midAlpha.toFixed(3)})`)
  grad.addColorStop(1, 'rgba(245, 160, 74, 0)')

  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.ellipse(gx, gy, radius, radius * 0.78, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/**
 * Draw soft angled 2.5D cast shadow for a wall onto the snow floor.
 * Call before warnings and Y-sorted entities.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number, w:number, h:number}} w
 */
export function drawWallShadow(ctx, w) {
  if (!w) return
  const dx = 9
  const dy = 10

  ctx.save()
  // Soft directional cast shadow polygon (SE cast from NW winter sun)
  ctx.fillStyle = 'rgba(72, 102, 130, 0.22)'
  ctx.beginPath()
  ctx.moveTo(w.x + 2, w.y + w.h)
  ctx.lineTo(w.x + w.w, w.y + 2)
  ctx.lineTo(w.x + w.w + dx, w.y + dy)
  ctx.lineTo(w.x + w.w + dx, w.y + w.h + dy)
  ctx.lineTo(w.x + dx, w.y + w.h + dy)
  ctx.closePath()
  ctx.fill()

  // Tighter ambient occlusion shadow directly beneath the wall base
  ctx.fillStyle = 'rgba(54, 72, 98, 0.17)'
  roundedRectPath(ctx, w.x - 1, w.y + w.h - 2, w.w + 5, 7, 3)
  ctx.fill()
  ctx.restore()
}

/**
 * Draw 2.5D extruded winter stone wall with masonry joints, frosted base snowbank,
 * thick overhanging sculpted snow-pillow cap, and hanging icicles.
 * Designed to be Y-sorted with entities by bottom edge `w.y + w.h`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number, w:number, h:number}} w
 * @param {object} [env]
 */
export function drawWallBody(ctx, w, env) {
  if (!w) return
  const d = getWallDetail(w, env)
  const { extrude, faceY, topY, stones, lipScallops, icicles, basePuffs, topDimples } = d

  ctx.save()

  // 1. Extruded front stone masonry face
  ctx.fillStyle = '#5e758c'
  ctx.fillRect(w.x, faceY, w.w, extrude)

  // Individual beveled stone blocks
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(80, 55, 70, 0.65)'
  for (const s of stones) {
    ctx.fillStyle = s.color
    ctx.fillRect(s.x, s.y, s.w, s.h)
    // Subtle sunlit top-left stone bevel
    ctx.fillStyle = 'rgba(222, 240, 250, 0.22)'
    ctx.fillRect(s.x + 0.5, s.y + 0.5, Math.max(0, s.w - 1.5), 1.5)
    if (s.shade) {
      ctx.fillStyle = 'rgba(39, 29, 48, 0.14)'
      ctx.fillRect(s.x, s.y + s.h - 2, s.w, 2)
    }
    ctx.strokeRect(s.x, s.y, s.w, s.h)
  }

  // Cast shadow right underneath the overhanging snow cap onto the masonry
  ctx.fillStyle = 'rgba(39, 29, 48, 0.28)'
  ctx.fillRect(w.x, faceY, w.w, 3.5)

  // Outer ink contour of masonry face
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.6
  ctx.strokeRect(w.x, faceY, w.w, extrude)

  // 2. Frosted lower snowbank hugging the ground seam
  ctx.fillStyle = '#e7f4fb'
  ctx.strokeStyle = 'rgba(80, 55, 70, 0.45)'
  ctx.lineWidth = 1
  for (const p of basePuffs) {
    ctx.beginPath()
    ctx.ellipse(p.x, w.y + w.h + 0.5, p.rx, p.ry, 0, Math.PI, Math.PI * 2)
    ctx.fill()
  }

  // 3. Sculpted overhanging white snow-pillow cap on top
  const capX = w.x - 2
  const capY = topY - 1
  const capW = w.w + 4
  const capH = w.h + 2
  const r = Math.min(6, capW * 0.25, capH * 0.35)

  const traceSnowCap = () => {
    ctx.beginPath()
    ctx.moveTo(capX + r, capY)
    ctx.lineTo(capX + capW - r, capY)
    ctx.quadraticCurveTo(capX + capW, capY, capX + capW, capY + r)
    ctx.lineTo(capX + capW, capY + capH - 3)
    // Scalloped front snow overhang dripping slightly over the stone face
    for (let i = lipScallops.length - 1; i >= 0; i--) {
      const sc = lipScallops[i]
      const midX = (sc.x0 + sc.x1) * 0.5
      ctx.quadraticCurveTo(midX, capY + capH + sc.drop, sc.x0, capY + capH - 1.5)
    }
    ctx.lineTo(capX, capY + r)
    ctx.quadraticCurveTo(capX, capY, capX + r, capY)
    ctx.closePath()
  }

  traceSnowCap()

  // Base snow pillow fill
  ctx.fillStyle = '#eef8fd'
  ctx.fill()

  // Clip inside snow cap for clean cel-shaded sunlit crest & cool blue southern bevel
  ctx.save()
  ctx.clip()

  // Bright sunlit NW crest
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(capX, capY, capW - 3, Math.max(4, capH * 0.56))

  // Cool blue shaded lower/SE lip of the snow pillow
  ctx.fillStyle = '#c5ddec'
  ctx.fillRect(capX, capY + capH - 5.5, capW, 12)
  ctx.fillStyle = '#d6e9f4'
  ctx.fillRect(capX + capW - 4.5, capY, 6, capH)

  // Subtle sculpted snow crest lines on wide walls
  ctx.strokeStyle = 'rgba(155, 191, 214, 0.55)'
  ctx.lineWidth = 1.2
  ctx.lineCap = 'round'
  for (const dimp of topDimples) {
    ctx.beginPath()
    ctx.moveTo(dimp.x, dimp.y)
    ctx.quadraticCurveTo(dimp.x + dimp.len * 0.5, dimp.y - 1.5, dimp.x + dimp.len, dimp.y + 0.5)
    ctx.stroke()
  }

  ctx.restore()

  // Crisp Wonderland Paper & Ink outer contour on the snow pillow
  // Re-trace the cap path because topDimples called ctx.beginPath() (Canvas save/restore does not preserve paths)
  traceSnowCap()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.65
  ctx.lineJoin = 'round'
  ctx.stroke()

  // 4. Delicate hanging icicles along the front overhang lip
  const icicleBaseY = capY + capH - 0.5
  for (const ic of icicles) {
    ctx.beginPath()
    ctx.moveTo(ic.x - ic.w * 0.5, icicleBaseY)
    ctx.lineTo(ic.x + ic.w * 0.5, icicleBaseY)
    ctx.lineTo(ic.x, icicleBaseY + ic.len)
    ctx.closePath()
    ctx.fillStyle = '#d7f3ff'
    ctx.fill()
    ctx.strokeStyle = 'rgba(80, 55, 70, 0.72)'
    ctx.lineWidth = 0.9
    ctx.stroke()

    // Tiny white glint on the left edge of the icicle
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(ic.x - ic.w * 0.18, icicleBaseY + 1)
    ctx.lineTo(ic.x - 0.2, icicleBaseY + ic.len * 0.6)
    ctx.stroke()
  }

  ctx.restore()
}

function drawParticles(ctx, env) {
  const particles = env.particles
  if (!particles || particles.length === 0) return

  ctx.save()
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i]
    const t = p.age / p.life
    const alpha = t < 0.72 ? 1 : 1 - (t - 0.72) / 0.28
    const sx = p.x
    const sy = p.y - p.z

    ctx.globalAlpha = clamp(alpha, 0, 1)

    if (p.kind === 'ember') {
      const r = p.size * (1 - t * 0.45)
      ctx.fillStyle = 'rgba(255, 196, 98, 0.35)'
      ctx.beginPath()
      ctx.arc(sx, sy, r * 2.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.kind === 'puff') {
      const r = p.size * (0.75 + t * 0.65)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
      ctx.fill()
    } else if (p.kind === 'shard') {
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(p.rot)
      const s = p.size
      ctx.beginPath()
      ctx.moveTo(0, -s * 1.25)
      ctx.lineTo(s * 0.65, 0)
      ctx.lineTo(0, s * 1.1)
      ctx.lineTo(-s * 0.65, 0)
      ctx.closePath()
      ctx.fillStyle = p.color
      ctx.fill()
      ctx.strokeStyle = INK
      ctx.lineWidth = 0.9
      ctx.stroke()
      ctx.restore()
    } else {
      // Cel-shaded snow chunk with subtle ground shadow + ink outline
      if (p.z > 2) {
        ctx.fillStyle = 'rgba(78, 108, 134, 0.22)'
        ctx.beginPath()
        ctx.ellipse(p.x, p.y + 1, p.size * 0.75, p.size * 0.42, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.save()
      ctx.translate(sx, sy)
      ctx.rotate(p.rot)
      const s = p.size
      ctx.beginPath()
      ctx.moveTo(-s * 0.9, -s * 0.35)
      ctx.lineTo(0, -s)
      ctx.lineTo(s * 0.95, -s * 0.2)
      ctx.lineTo(s * 0.65, s * 0.8)
      ctx.lineTo(-s * 0.65, s * 0.75)
      ctx.closePath()
      ctx.fillStyle = p.color
      ctx.fill()
      // Cool cel shadow on bottom half
      ctx.fillStyle = '#c5dfee'
      ctx.fillRect(-s * 0.6, s * 0.1, s * 1.2, s * 0.55)
      ctx.strokeStyle = INK
      ctx.lineWidth = 1.0
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.restore()
}

function drawFallingSnow(ctx, env) {
  const preset = WEATHER_PRESETS[env.weatherId] || WEATHER_PRESETS.powderfall
  const gust = Math.sin(env.time * 0.72 + env.windPhase) * preset.windGust
  const windX = preset.windX + gust

  ctx.save()
  ctx.lineCap = 'round'

  for (let layer = 0; layer < env.snowLayers.length; layer++) {
    const flakes = env.snowLayers[layer]
    const depthMult = layer === 0 ? 0.55 : layer === 1 ? 1.0 : 1.48
    const drawStreaks = preset.streak > 0.35 && layer >= 1

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i]
      let alpha = f.alpha
      if (preset.glint) {
        const spark = 0.75 + 0.25 * Math.sin(env.time * 6.5 + f.twinkle)
        alpha *= spark
      }
      ctx.globalAlpha = alpha

      if (drawStreaks) {
        const dx = windX * depthMult * f.vxFactor * 0.045 * preset.streak
        const dy = f.vy * 0.045 * preset.streak
        ctx.strokeStyle = layer === 2 ? '#ffffff' : '#dceff9'
        ctx.lineWidth = f.r * 0.62
        ctx.beginPath()
        ctx.moveTo(f.x - dx, f.y - dy)
        ctx.lineTo(f.x + dx, f.y + dy)
        ctx.stroke()
      } else {
        ctx.fillStyle = layer === 0 ? '#e3f3fb' : '#ffffff'
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
        if (layer === 2 && f.r > 3.1) {
          ctx.strokeStyle = 'rgba(134, 168, 192, 0.45)'
          ctx.lineWidth = 0.75
          ctx.stroke()
        }
      }
    }
  }
  ctx.restore()
}

function drawCornerLantern(ctx, l, time) {
  const flicker = 0.92 + Math.sin(time * 5.2 + l.phase) * 0.05 + Math.sin(time * 11.7 + l.phase * 2.1) * 0.03
  ctx.save()
  ctx.translate(l.x, l.y)

  // Small iron post base
  ctx.fillStyle = '#3d3042'
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.ellipse(0, 6, 6.5, 3.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  // Lantern housing body (warm glowing amber glass)
  ctx.fillStyle = '#ffcf70'
  ctx.beginPath()
  ctx.moveTo(-4.8, -6)
  ctx.lineTo(4.8, -6)
  ctx.lineTo(3.8, 3.5)
  ctx.lineTo(-3.8, 3.5)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.4
  ctx.stroke()

  // Bright inner flame core
  ctx.fillStyle = '#fff6d4'
  ctx.beginPath()
  ctx.ellipse(0, -1.2, 2.2 * flicker, 3.0 * flicker, 0, 0, Math.PI * 2)
  ctx.fill()

  // Wrought-iron roof cap with tiny snow tuft
  ctx.fillStyle = '#3a2d3d'
  ctx.beginPath()
  ctx.moveTo(-6.8, -5.5)
  ctx.lineTo(0, -11.5)
  ctx.lineTo(6.8, -5.5)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.3
  ctx.stroke()

  // Snow cap on lantern roof
  ctx.fillStyle = '#f6fcff'
  ctx.beginPath()
  ctx.moveTo(-5.2, -6.4)
  ctx.quadraticCurveTo(0, -11.8, 4.6, -6.8)
  ctx.quadraticCurveTo(0, -5.4, -5.2, -6.4)
  ctx.fill()

  // Soft warm halo around glass
  const haloR = 22 * flicker
  const halo = ctx.createRadialGradient(0, -1, 2, 0, -1, haloR)
  halo.addColorStop(0, `rgba(255, 232, 160, ${(0.42 * flicker).toFixed(3)})`)
  halo.addColorStop(0.55, `rgba(247, 174, 82, ${(0.15 * flicker).toFixed(3)})`)
  halo.addColorStop(1, 'rgba(247, 174, 82, 0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(0, -1, haloR, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawCornerBough(ctx, b, time) {
  const sway = Math.sin(time * 1.45 + b.phase) * 0.035
  ctx.save()
  ctx.translate(b.x, b.y)
  ctx.scale(b.flipX * b.scale, b.flipY * b.scale)
  ctx.rotate(b.angle + sway)

  // Back pine cluster (deep winter pine)
  ctx.fillStyle = '#345759'
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(-6, -4)
  ctx.lineTo(44, -10)
  ctx.lineTo(36, 2)
  ctx.lineTo(52, 6)
  ctx.lineTo(30, 16)
  ctx.lineTo(34, 24)
  ctx.lineTo(8, 22)
  ctx.lineTo(-6, 30)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Mid pine sprig (luminous evergreen)
  ctx.fillStyle = '#4c7672'
  ctx.beginPath()
  ctx.moveTo(-4, 0)
  ctx.lineTo(32, -4)
  ctx.lineTo(25, 5)
  ctx.lineTo(38, 9)
  ctx.lineTo(18, 16)
  ctx.lineTo(-4, 18)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  // Snow pillow resting on top of the pine bough
  ctx.fillStyle = '#f5fbff'
  ctx.beginPath()
  ctx.moveTo(-4, -3)
  ctx.quadraticCurveTo(16, -9, 34, -4)
  ctx.quadraticCurveTo(26, 2, 16, 1)
  ctx.quadraticCurveTo(6, 5, -4, 3)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.25
  ctx.stroke()

  ctx.restore()
}

function drawStorybookVignette(ctx, width, height) {
  ctx.save()

  // Delicate cool-winter paper vignette around outer corners (keeps center 100% crisp)
  const cx = width * 0.5
  const cy = height * 0.5
  const outerR = Math.hypot(cx, cy)
  const vig = ctx.createRadialGradient(cx, cy, outerR * 0.68, cx, cy, outerR * 1.03)
  vig.addColorStop(0, 'rgba(39, 29, 48, 0)')
  vig.addColorStop(0.75, 'rgba(54, 44, 68, 0.05)')
  vig.addColorStop(1, 'rgba(39, 29, 48, 0.22)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, width, height)

  // Subtle storybook paper inset hairline border
  ctx.strokeStyle = 'rgba(254, 239, 228, 0.42)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(4, 4, width - 8, height - 8)

  ctx.strokeStyle = 'rgba(80, 55, 70, 0.38)'
  ctx.lineWidth = 1
  ctx.strokeRect(6.5, 6.5, width - 13, height - 13)

  ctx.restore()
}

/**
 * Draw foreground atmospheric layer: dynamic snow/impact particles, 3-layer parallax snow,
 * corner wrought-iron lanterns, overhanging snow-dusted pine boughs, and delicate storybook vignette.
 * Call after hazards and before boss bar.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} env
 */
export function drawEnvironmentForeground(ctx, env) {
  if (!env) return
  const { width, height, perimeter, time } = env

  drawParticles(ctx, env)
  drawFallingSnow(ctx, env)

  for (const b of perimeter.boughs) {
    drawCornerBough(ctx, b, time)
  }
  for (const l of perimeter.lanterns) {
    drawCornerLantern(ctx, l, time)
  }

  drawStorybookVignette(ctx, width, height)
}
