// Winter GenJam — 2D Snow Depth Heightfield & 3D-Shaded Snowball Renderer
// Zero external dependencies, 60fps dirty-rect offscreen shading, storybook cel-art palette.

const CELL_SIZE = 4
const MAX_DEPTH = 1.48
const MIN_DEPTH = 0.0
const BALL_IDLE_FADE_DELAY = 1.5
const BALL_IDLE_FADE_DURATION = 3.5

// NW winter daylight vector (normalized: light coming from top-left)
const LIGHT_X = 0.72
const LIGHT_Y = 0.69

// Weather tuning profiles
const WEATHER_PROFILES = {
  powderfall: {
    baseOffset: 0.08,
    driftAmp: 1.12,
    refillRate: 0.048,
    bermSettleRate: 0.032,
    iceThreshold: 0.24,
    sparkleDensity: 1.15,
    gloss: 0.08,
    groundDark: [111, 148, 171],   // #6f94ab
    groundLight: [137, 173, 194]   // #89adc2
  },
  hard_crust: {
    baseOffset: 0.0,
    driftAmp: 1.0,
    refillRate: 0.018,
    bermSettleRate: 0.014,
    iceThreshold: 0.26,
    sparkleDensity: 0.9,
    gloss: 0.22,
    groundDark: [104, 140, 164],
    groundLight: [134, 170, 191]
  },
  black_ice: {
    baseOffset: -0.14,
    driftAmp: 0.88,
    refillRate: 0.013,
    bermSettleRate: 0.016,
    iceThreshold: 0.30,
    sparkleDensity: 0.75,
    gloss: 0.58,
    groundDark: [56, 86, 108],     // darker glossy slate-ice
    groundLight: [86, 122, 148]
  }
}

function resolveWeatherId(weather) {
  if (!weather) return 'powderfall'
  const id = typeof weather === 'string' ? weather : weather.id
  return WEATHER_PROFILES[id] ? id : 'powderfall'
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

// Seeded 2D value noise for wind-sculpted drifts & cobblestone underlayer
function createNoise2D(rng) {
  const perm = new Uint8Array(512)
  const vals = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    perm[i] = i
    vals[i] = rng()
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = perm[i]
    perm[i] = perm[j]
    perm[j] = tmp
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i]

  return function noise(x, y) {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = x - xi
    const yf = y - yi
    const u = xf * xf * (3 - 2 * xf)
    const v = yf * yf * (3 - 2 * yf)
    const X = xi & 255
    const Y = yi & 255
    const aa = vals[perm[perm[X] + Y]]
    const ba = vals[perm[perm[X + 1] + Y]]
    const ab = vals[perm[perm[X] + Y + 1]]
    const bb = vals[perm[perm[X + 1] + Y + 1]]
    const x1 = aa + (ba - aa) * u
    const x2 = ab + (bb - ab) * u
    return x1 + (x2 - x1) * v
  }
}

// Deterministic cobblestone/flagstone pattern for exposed frozen ground
function cobblestonePattern(x, y, noise) {
  const row = Math.floor(y / 14)
  const offsetX = (row & 1) * 9
  const gx = (x + offsetX) / 18
  const gy = y / 14
  const fx = gx - Math.floor(gx)
  const fy = gy - Math.floor(gy)
  // Soft rounded bevel toward stone edges (mortar lines)
  const dx = Math.abs(fx - 0.5) * 2
  const dy = Math.abs(fy - 0.5) * 2
  const edge = Math.max(dx * dx, dy * dy)
  const stoneMask = 1 - smoothstep(0.68, 0.96, edge)
  const stoneTone = noise(Math.floor(gx) * 1.7 + 11.3, Math.floor(gy) * 1.7 + 5.1)
  const crack = noise(x * 0.08 + 31.7, y * 0.08 + 19.4)
  return clamp(stoneMask * (0.55 + stoneTone * 0.45) - (1 - stoneMask) * 0.25 + (crack - 0.5) * 0.14, 0, 1)
}

function createOffscreenCanvas(cols, rows) {
  if (typeof document !== 'undefined' && document.createElement) {
    const canvas = document.createElement('canvas')
    canvas.width = cols
    canvas.height = rows
    const ctx = canvas.getContext('2d')
    const imageData = ctx ? ctx.createImageData(cols, rows) : null
    return { canvas, ctx, imageData }
  }
  return {
    canvas: null,
    ctx: null,
    imageData: { width: cols, height: rows, data: new Uint8ClampedArray(cols * rows * 4) }
  }
}

function markDirtyRect(field, minX, minY, maxX, maxY) {
  // Expand by 1 cell so finite-difference gradient neighbors re-shade seamlessly
  const x0 = Math.max(0, minX - 1)
  const y0 = Math.max(0, minY - 1)
  const x1 = Math.min(field.cols - 1, maxX + 1)
  const y1 = Math.min(field.rows - 1, maxY + 1)
  if (!field.dirty) {
    field.dirty = true
    field.dirtyMinX = x0
    field.dirtyMinY = y0
    field.dirtyMaxX = x1
    field.dirtyMaxY = y1
  } else {
    if (x0 < field.dirtyMinX) field.dirtyMinX = x0
    if (y0 < field.dirtyMinY) field.dirtyMinY = y0
    if (x1 > field.dirtyMaxX) field.dirtyMaxX = x1
    if (y1 > field.dirtyMaxY) field.dirtyMaxY = y1
  }
}

/**
 * Create a 2D snow depth heightfield with seeded wind-sculpted drifts,
 * wall/border snowbanks, and a dirty-rect offscreen canvas renderer.
 *
 * @param {number} width Arena width in logical pixels (e.g. 960)
 * @param {number} height Arena height in logical pixels (e.g. 540)
 * @param {Array<{x:number,y:number,w:number,h:number}>} [walls]
 * @param {() => number} [rng]
 * @param {string|{id:string}} [weather]
 */
export function createSnowField(width, height, walls = [], rng = Math.random, weather = 'powderfall') {
  const cellSize = CELL_SIZE
  const cols = Math.max(2, Math.ceil(width / cellSize))
  const rows = Math.max(2, Math.ceil(height / cellSize))
  const count = cols * rows

  const base = new Float32Array(count)
  const depth = new Float32Array(count)
  const delay = new Float32Array(count)
  const grain = new Float32Array(count)
  const iceTex = new Float32Array(count)
  const wallMask = new Uint8Array(count)

  const weatherId = resolveWeatherId(weather)
  const profile = WEATHER_PROFILES[weatherId]
  const noise = createNoise2D(rng)

  // Wind direction rotation (-22 deg, blowing WNW -> ESE)
  const cosW = Math.cos(-0.38)
  const sinW = Math.sin(-0.38)

  for (let cy = 0; cy < rows; cy++) {
    const wy = (cy + 0.5) * cellSize
    const edgeY = Math.min(wy, height - wy)
    for (let cx = 0; cx < cols; cx++) {
      const wx = (cx + 0.5) * cellSize
      const idx = cy * cols + cx

      // Wind-rotated coordinates for anisotropic sculpted snowdrifts
      const rx = wx * cosW - wy * sinW
      const ry = wx * sinW + wy * cosW

      const n1 = noise(rx / 155, ry / 105)          // broad winter drifts
      const n2 = noise(rx / 64 + 17.3, ry / 42 + 8.1) // medium wind ridges
      const n3 = noise(rx / 24 + 51.2, ry / 20 + 29.7) // fine snow ripples

      let h = 0.84 + profile.baseOffset
      h += ((n1 - 0.5) * 0.24 + (n2 - 0.5) * 0.13 + (n3 - 0.5) * 0.05) * profile.driftAmp

      // Gentle banked snow along arena edges
      const edgeDist = Math.min(wx, width - wx, edgeY)
      if (edgeDist < 34) {
        const t = 1 - edgeDist / 34
        h += t * t * 0.22
      }

      // Banked snow along walls (deeper leeward drift on SE side)
      let inWall = false
      let wallBank = 0
      for (let i = 0; i < walls.length; i++) {
        const w = walls[i]
        if (wx >= w.x && wx <= w.x + w.w && wy >= w.y && wy <= w.y + w.h) {
          inWall = true
          break
        }
        const nearX = clamp(wx, w.x, w.x + w.w)
        const nearY = clamp(wy, w.y, w.y + w.h)
        const dx = wx - nearX
        const dy = wy - nearY
        const distSq = dx * dx + dy * dy
        if (distSq < 900) { // within 30px of wall
          const dist = Math.sqrt(distSq)
          const falloff = 1 - dist / 30
          const leeward = (dx > 0 || dy > 0) ? 1.25 : 0.82
          const bank = falloff * falloff * 0.21 * leeward
          if (bank > wallBank) wallBank = bank
        }
      }

      if (inWall) {
        wallMask[idx] = 1
        h = 0.92
      } else {
        h += wallBank
      }

      // In black_ice weather, carve a few natural wind-scoured glossy ice patches
      if (weatherId === 'black_ice' && !inWall && edgeDist > 42 && wallBank < 0.03) {
        const scour = noise(wx / 115 + 73.1, wy / 95 + 41.9)
        if (scour < 0.34) {
          const t = smoothstep(0.34, 0.16, scour)
          h = lerp(h, 0.14 + n3 * 0.09, t)
        }
      }

      const clampedH = clamp(h, 0.08, 1.28)
      base[idx] = clampedH
      depth[idx] = clampedH
      grain[idx] = (rng() - 0.5) * 2
      iceTex[idx] = cobblestonePattern(wx, wy, noise)
    }
  }

  // Pre-seed crisp high-resolution snow sparkles (rendered over the heightfield)
  const sparkleCount = Math.round(125 * profile.sparkleDensity)
  const sparkles = []
  for (let i = 0; i < sparkleCount; i++) {
    const sx = rng() * width
    const sy = rng() * height
    const cx = clamp(Math.floor(sx / cellSize), 0, cols - 1)
    const cy = clamp(Math.floor(sy / cellSize), 0, rows - 1)
    if (wallMask[cy * cols + cx]) continue
    sparkles.push({
      x: sx,
      y: sy,
      cellIdx: cy * cols + cx,
      phase: rng() * Math.PI * 2,
      speed: 1.4 + rng() * 2.2,
      size: 1.0 + rng() * 1.15
    })
  }

  const { canvas, ctx, imageData } = createOffscreenCanvas(cols, rows)

  const field = {
    width,
    height,
    cellSize,
    cols,
    rows,
    walls,
    weatherId,
    base,
    depth,
    delay,
    grain,
    iceTex,
    wallMask,
    sparkles,
    canvas,
    ctx,
    imageData,
    time: 0,
    refillAccum: 0,
    dirty: true,
    dirtyMinX: 0,
    dirtyMinY: 0,
    dirtyMaxX: cols - 1,
    dirtyMaxY: rows - 1,
    draw(targetCtx) {
      drawSnowField(targetCtx, field)
    }
  }

  flushDirtyRect(field)
  return field
}

/**
 * Re-shade only the dirty rectangle of the snow heightfield into its offscreen canvas.
 */
function flushDirtyRect(field) {
  if (!field.dirty || !field.imageData) return

  const { cols, rows, depth, grain, iceTex, imageData } = field
  const data = imageData.data
  const profile = WEATHER_PROFILES[field.weatherId] || WEATHER_PROFILES.powderfall
  const iceThreshold = profile.iceThreshold
  const gDark = profile.groundDark
  const gLight = profile.groundLight
  const isBlackIce = field.weatherId === 'black_ice'

  const minX = field.dirtyMinX
  const minY = field.dirtyMinY
  const maxX = field.dirtyMaxX
  const maxY = field.dirtyMaxY

  for (let cy = minY; cy <= maxY; cy++) {
    const rowOff = cy * cols
    const upOff = (cy > 0 ? cy - 1 : cy) * cols
    const dnOff = (cy < rows - 1 ? cy + 1 : cy) * cols

    for (let cx = minX; cx <= maxX; cx++) {
      const idx = rowOff + cx
      const h = depth[idx]

      const hL = depth[rowOff + (cx > 0 ? cx - 1 : cx)]
      const hR = depth[rowOff + (cx < cols - 1 ? cx + 1 : cx)]
      const hU = depth[upOff + cx]
      const hD = depth[dnOff + cx]

      // Finite-difference height gradient
      const dx = (hR - hL) * 0.5
      const dy = (hD - hU) * 0.5

      // Directional NW lighting:
      // On NW wall of a trench: dx < 0, dy < 0 -> slopeLit < 0 (shadowed)
      // On SE wall/berm of a trench: dx > 0, dy > 0 -> slopeLit > 0 (bright sunlit)
      const slopeLit = (dx * LIGHT_X + dy * LIGHT_Y) * 7.8

      // Concavity / convexity for ambient occlusion in trenches & crisp rim on berms
      const laplacian = (hL + hR + hU + hD) * 0.25 - h

      // Map lighting to snow palette:
      //   recessed shadow #9fc1d6 (159, 193, 214)
      //   shaded drift    #bfd9e9 (191, 217, 233)
      //   mid snow        #e2f1f8 (226, 241, 248)
      //   sunlit crest    #f7fcff (247, 252, 255)
      //   berm highlight  #ffffff (255, 255, 255)
      const heightTint = (h - 0.84) * 0.42
      const ao = -laplacian * 2.8
      const lit = clamp(0.52 + slopeLit * 0.48 + heightTint + ao, 0, 1)

      let sr, sg, sb
      if (lit < 0.28) {
        const t = lit / 0.28
        sr = lerp(159, 191, t)
        sg = lerp(193, 217, t)
        sb = lerp(214, 233, t)
      } else if (lit < 0.58) {
        const t = (lit - 0.28) / 0.30
        sr = lerp(191, 226, t)
        sg = lerp(217, 241, t)
        sb = lerp(233, 248, t)
      } else if (lit < 0.84) {
        const t = (lit - 0.58) / 0.26
        sr = lerp(226, 247, t)
        sg = lerp(241, 252, t)
        sb = lerp(248, 255, t)
      } else {
        const t = (lit - 0.84) / 0.16
        sr = lerp(247, 255, t)
        sg = lerp(252, 255, t)
        sb = 255
      }

      // Subtle cool-plum depth shadow in deep concave crevices
      if (laplacian > 0.03) {
        const crev = clamp((laplacian - 0.03) * 3.2, 0, 0.28)
        sr = lerp(sr, 134, crev)
        sg = lerp(sg, 162, crev)
        sb = lerp(sb, 186, crev)
      }

      // Crisp tactile snow grain
      const g = grain[idx] * 3.4
      sr += g
      sg += g * 0.95
      sb += g * 0.7

      let r = sr
      let gr = sg
      let b = sb

      // Reveal frozen compacted ice / cobblestone-tinted ground where deeply scooped
      if (h < iceThreshold + 0.08) {
        const iceMix = 1 - smoothstep(0.05, iceThreshold + 0.05, h)
        const cob = iceTex[idx]
        let ir = lerp(gDark[0], gLight[0], cob)
        let ig = lerp(gDark[1], gLight[1], cob)
        let ib = lerp(gDark[2], gLight[2], cob)

        // Subtle directional gloss & frost bevel on exposed ice
        const iceSlope = clamp(slopeLit * 0.35, -0.35, 0.55)
        ir += iceSlope * 24
        ig += iceSlope * 28
        ib += iceSlope * 32

        if (isBlackIce) {
          // Glossy specular sheen on black ice
          const spec = Math.max(0, slopeLit * 0.55 + (cob - 0.55) * 0.8)
          if (spec > 0.32) {
            const glint = clamp((spec - 0.32) * 1.4, 0, 0.65)
            ir = lerp(ir, 188, glint)
            ig = lerp(ig, 226, glint)
            ib = lerp(ib, 246, glint)
          }
        } else if (profile.gloss > 0.15) {
          // Hard crust subtle frost sheen
          const sheen = clamp(slopeLit * 0.25, 0, 0.22)
          ir = lerp(ir, 220, sheen)
          ig = lerp(ig, 238, sheen)
          ib = lerp(ib, 248, sheen)
        }

        // Crisp frosty transition rim right at the snow-ice edge
        const edgeRim = Math.exp(-Math.pow((h - iceThreshold * 0.85) / 0.055, 2)) * 0.22
        r = lerp(sr, ir, iceMix) + edgeRim * 18
        gr = lerp(sg, ig, iceMix) + edgeRim * 22
        b = lerp(sb, ib, iceMix) + edgeRim * 24
      }

      const p = idx * 4
      data[p] = clamp(r + 0.5, 0, 255)
      data[p + 1] = clamp(gr + 0.5, 0, 255)
      data[p + 2] = clamp(b + 0.5, 0, 255)
      data[p + 3] = 255
    }
  }

  if (field.ctx) {
    field.ctx.putImageData(
      imageData,
      0,
      0,
      minX,
      minY,
      maxX - minX + 1,
      maxY - minY + 1
    )
  }

  field.dirty = false
}

/**
 * Sample available snow depth at world coordinates (x, y) in range 0..1.
 * Used by gameplay for snowball growth and spawn checks.
 */
export function snowAt(field, x, y) {
  if (!field) return 1
  if (x < 0 || x > field.width || y < 0 || y > field.height) return 0

  const fx = x / field.cellSize - 0.5
  const fy = y / field.cellSize - 0.5
  const x0 = clamp(Math.floor(fx), 0, field.cols - 1)
  const y0 = clamp(Math.floor(fy), 0, field.rows - 1)
  const x1 = Math.min(field.cols - 1, x0 + 1)
  const y1 = Math.min(field.rows - 1, y0 + 1)
  const tx = clamp(fx - x0, 0, 1)
  const ty = clamp(fy - y0, 0, 1)

  const row0 = y0 * field.cols
  const row1 = y1 * field.cols
  if (field.wallMask[row0 + x0] && field.wallMask[row0 + x1] && field.wallMask[row1 + x0] && field.wallMask[row1 + x1]) {
    return 0
  }

  const d00 = field.depth[row0 + x0]
  const d10 = field.depth[row0 + x1]
  const d01 = field.depth[row1 + x0]
  const d11 = field.depth[row1 + x1]
  const top = d00 + (d10 - d00) * tx
  const bot = d01 + (d11 - d01) * tx
  const rawDepth = top + (bot - top) * ty

  // Map physical depth (0.12..0.82) to 0..1 available snow
  return clamp((rawDepth - 0.12) / 0.70, 0, 1)
}

/**
 * Carve a smooth snow trench along segment (x0, y0) -> (x1, y1) and push up
 * realistic displaced snow berms along the outer rim.
 * Returns average available snow collected along the path (0..1).
 */
export function carveSnowPath(field, x0, y0, x1, y1, radius, strength = 0.65) {
  if (!field || radius <= 0.5) return 0

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const wallMask = field.wallMask

  const outerR = radius * 1.48
  const bermInner = radius * 0.88
  const bermSpan = outerR - bermInner

  const minWX = Math.min(x0, x1) - outerR
  const maxWX = Math.max(x0, x1) + outerR
  const minWY = Math.min(y0, y1) - outerR
  const maxWY = Math.max(y0, y1) + outerR

  const minCX = clamp(Math.floor(minWX / cs), 0, cols - 1)
  const maxCX = clamp(Math.ceil(maxWX / cs), 0, cols - 1)
  const minCY = clamp(Math.floor(minWY / cs), 0, rows - 1)
  const maxCY = clamp(Math.ceil(maxWY / cs), 0, rows - 1)

  const segX = x1 - x0
  const segY = y1 - y0
  const segLenSq = segX * segX + segY * segY
  const scoopPower = clamp(strength, 0.05, 1.0)

  // Pass 1: Carve the interior trench and measure displaced snow
  let availSum = 0
  let availWeight = 0
  let displacedSum = 0
  let trenchCells = 0
  let changed = false

  for (let cy = minCY; cy <= maxCY; cy++) {
    const wy = (cy + 0.5) * cs
    const rowOff = cy * cols
    for (let cx = minCX; cx <= maxCX; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue
      const wx = (cx + 0.5) * cs

      let t = 0
      if (segLenSq > 0.0001) {
        t = clamp(((wx - x0) * segX + (wy - y0) * segY) / segLenSq, 0, 1)
      }
      const px = x0 + segX * t
      const py = y0 + segY * t
      const dist = Math.hypot(wx - px, wy - py)

      if (dist < radius) {
        const u = dist / radius
        const profile = 1 - u * u
        const cur = depth[idx]
        const avail = clamp((cur - 0.10) / 0.72, 0, 1)
        availSum += avail * profile
        availWeight += profile

        const scoopable = Math.max(0, cur - 0.04)
        const removed = Math.min(scoopable, (0.18 + scoopable * 0.62) * scoopPower * profile)
        if (removed > 0.0005) {
          depth[idx] = Math.max(MIN_DEPTH, cur - removed)
          delay[idx] = Math.max(delay[idx], 6.5)
          displacedSum += removed
          trenchCells++
          changed = true
        }
      }
    }
  }

  // Pass 2: Push realistic raised snow berms just outside the trench rim
  // Proportional to actual snow displaced so rolling over bare ice won't conjure snow
  if (displacedSum > 0.001 && trenchCells > 0) {
    const avgDisplaced = displacedSum / trenchCells
    const bermBoost = Math.min(0.28, avgDisplaced * 0.68)

    for (let cy = minCY; cy <= maxCY; cy++) {
      const wy = (cy + 0.5) * cs
      const rowOff = cy * cols
      for (let cx = minCX; cx <= maxCX; cx++) {
        const idx = rowOff + cx
        if (wallMask[idx]) continue
        const wx = (cx + 0.5) * cs

        let t = 0
        if (segLenSq > 0.0001) {
          t = clamp(((wx - x0) * segX + (wy - y0) * segY) / segLenSq, 0, 1)
        }
        const px = x0 + segX * t
        const py = y0 + segY * t
        const dist = Math.hypot(wx - px, wy - py)

        if (dist >= bermInner && dist <= outerR) {
          // Smooth bell ridge peaking around radius * 1.15
          const b = (dist - bermInner) / bermSpan
          const ridge = Math.sin(b * Math.PI)
          const add = bermBoost * ridge * ridge
          if (add > 0.0005) {
            const next = Math.min(MAX_DEPTH, depth[idx] + add)
            if (next > depth[idx]) {
              depth[idx] = next
              delay[idx] = Math.max(delay[idx], 5.5)
              changed = true
            }
          }
        }
      }
    }
  }

  if (changed) {
    markDirtyRect(field, minCX, minCY, maxCX, maxCY)
  }

  return availWeight > 0 ? clamp(availSum / availWeight, 0, 1) : 0
}

/**
 * Stamp a subtle concave footprint for Candle Girl or enemies.
 */
export function stampFootprint(field, x, y, radius = 6, depthAmount = 0.24) {
  if (!field || radius <= 0.5) return

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const wallMask = field.wallMask

  const outerR = radius * 1.38
  const minCX = clamp(Math.floor((x - outerR) / cs), 0, cols - 1)
  const maxCX = clamp(Math.ceil((x + outerR) / cs), 0, cols - 1)
  const minCY = clamp(Math.floor((y - outerR) / cs), 0, rows - 1)
  const maxCY = clamp(Math.ceil((y + outerR) / cs), 0, rows - 1)

  const strength = clamp(depthAmount, 0.04, 0.65)
  let changed = false

  for (let cy = minCY; cy <= maxCY; cy++) {
    const wy = (cy + 0.5) * cs
    const rowOff = cy * cols
    for (let cx = minCX; cx <= maxCX; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue
      const wx = (cx + 0.5) * cs
      const dist = Math.hypot(wx - x, wy - y)
      if (dist > outerR) continue

      const cur = depth[idx]
      if (dist < radius) {
        const u = dist / radius
        const bowl = 1 - u * u
        const scoopable = Math.max(0, cur - 0.16)
        const removed = Math.min(scoopable, strength * bowl)
        if (removed > 0.001) {
          depth[idx] = cur - removed
          delay[idx] = Math.max(delay[idx], 4.2)
          changed = true
        }
      } else if (cur > 0.22) {
        const b = (dist - radius) / (outerR - radius)
        const lip = Math.sin(b * Math.PI) * strength * 0.22
        if (lip > 0.001) {
          depth[idx] = Math.min(MAX_DEPTH, cur + lip)
          delay[idx] = Math.max(delay[idx], 3.8)
          changed = true
        }
      }
    }
  }

  if (changed) {
    markDirtyRect(field, minCX, minCY, maxCX, maxCY)
  }
}

/**
 * Carve a blast/slam crater with a raised snow rim (Bell slams, Jack leaps,
 * Kettle blasts, heavy snowball shatters).
 */
export function craterSnow(field, x, y, radius = 30, depthAmount = 0.78) {
  if (!field || radius <= 1) return

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const wallMask = field.wallMask

  const outerR = radius * 1.48
  const minCX = clamp(Math.floor((x - outerR) / cs), 0, cols - 1)
  const maxCX = clamp(Math.ceil((x + outerR) / cs), 0, cols - 1)
  const minCY = clamp(Math.floor((y - outerR) / cs), 0, rows - 1)
  const maxCY = clamp(Math.ceil((y + outerR) / cs), 0, rows - 1)

  const power = clamp(depthAmount, 0.1, 1.2)
  const phase = (x * 0.13 + y * 0.27) % (Math.PI * 2)
  let changed = false

  for (let cy = minCY; cy <= maxCY; cy++) {
    const wy = (cy + 0.5) * cs
    const rowOff = cy * cols
    for (let cx = minCX; cx <= maxCX; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue
      const wx = (cx + 0.5) * cs
      const dx = wx - x
      const dy = wy - y
      const dist = Math.hypot(dx, dy)
      if (dist > outerR) continue

      // Subtle organic angular ripple so impact craters feel natural
      const angle = Math.atan2(dy, dx)
      const jitter = 1 + 0.07 * Math.sin(angle * 5 + phase) + 0.04 * Math.cos(angle * 8 - phase * 1.3)
      const rEff = radius * jitter
      const outerEff = outerR * jitter
      const rimStart = rEff * 0.84

      const cur = depth[idx]
      if (dist < rEff) {
        const u = dist / rEff
        const bowl = (1 - u * u)
        const scoop = Math.min(Math.max(0, cur - 0.02), power * 0.88 * bowl)
        if (scoop > 0.001) {
          depth[idx] = Math.max(MIN_DEPTH, cur - scoop)
          delay[idx] = Math.max(delay[idx], 8.5)
          changed = true
        }
      }

      if (dist >= rimStart && dist <= outerEff && cur > 0.16) {
        const b = (dist - rimStart) / (outerEff - rimStart)
        const ridge = Math.sin(b * Math.PI)
        const boost = power * 0.34 * ridge * ridge * clamp(cur / 0.75, 0.35, 1)
        if (boost > 0.001) {
          depth[idx] = Math.min(MAX_DEPTH, depth[idx] + boost)
          delay[idx] = Math.max(delay[idx], 7.5)
          changed = true
        }
      }
    }
  }

  if (changed) {
    markDirtyRect(field, minCX, minCY, maxCX, maxCY)
  }
}

/**
 * Step gentle snowfall refill and settle raised berms back toward natural drifts.
 * Re-shading is throttled for refill ticks and immediate for gameplay carves.
 */
export function updateSnowField(field, dt, weather) {
  if (!field || dt <= 0) return

  field.time += dt

  if (weather) {
    const nextWeatherId = resolveWeatherId(weather)
    if (nextWeatherId !== field.weatherId) {
      field.weatherId = nextWeatherId
      markDirtyRect(field, 0, 0, field.cols - 1, field.rows - 1)
    }
  }

  // Throttle snowfall refill simulation to ~15Hz for minimal CPU overhead
  field.refillAccum += dt
  if (field.refillAccum < 0.066) return

  const stepDt = field.refillAccum
  field.refillAccum = 0

  const profile = WEATHER_PROFILES[field.weatherId] || WEATHER_PROFILES.powderfall
  const refillStep = profile.refillRate * stepDt
  const settleStep = profile.bermSettleRate * stepDt

  const { cols, rows, base, depth, delay, wallMask } = field
  let minX = cols
  let minY = rows
  let maxX = -1
  let maxY = -1

  for (let cy = 0; cy < rows; cy++) {
    const rowOff = cy * cols
    for (let cx = 0; cx < cols; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue

      if (delay[idx] > 0) {
        delay[idx] = Math.max(0, delay[idx] - stepDt)
        continue
      }

      const diff = base[idx] - depth[idx]
      if (diff > 0.002) {
        depth[idx] = Math.min(base[idx], depth[idx] + refillStep)
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
      } else if (diff < -0.002) {
        depth[idx] = Math.max(base[idx], depth[idx] - settleStep)
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
      }
    }
  }

  if (maxX >= minX && maxY >= minY) {
    markDirtyRect(field, minX, minY, maxX, maxY)
  }
}

/**
 * Draw the shaded snow heightfield in a single fast drawImage + crisp winter sparkles.
 */
export function drawSnowField(ctx, field) {
  if (!ctx || !field) return

  if (field.dirty) {
    flushDirtyRect(field)
  }

  if (field.canvas) {
    const prevSmoothing = ctx.imageSmoothingEnabled
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(field.canvas, 0, 0, field.width, field.height)
    ctx.imageSmoothingEnabled = prevSmoothing
  }

  // Crisp high-DPI winter crystal sparkles over intact snow
  const { sparkles, depth, time } = field
  ctx.save()
  for (let i = 0; i < sparkles.length; i++) {
    const sp = sparkles[i]
    const d = depth[sp.cellIdx]
    if (d < 0.42) continue
    const glint = 0.5 + 0.5 * Math.sin(time * sp.speed + sp.phase)
    if (glint < 0.62) continue
    const alpha = (glint - 0.62) * 2.1 * clamp((d - 0.38) * 1.8, 0, 1)
    const s = sp.size * (0.7 + glint * 0.5)
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`
    ctx.fillRect(sp.x - s * 0.5, sp.y - s * 0.5, s, s)
  }
  ctx.restore()
}

// Build a subtle organic hand-packed snow contour (18 smooth segments)
function traceSnowballContour(ctx, r, rot, seed) {
  const steps = 18
  const stepAngle = (Math.PI * 2) / steps
  const wobble = Math.min(0.032, 0.018 + 0.08 / Math.max(r, 8))

  for (let i = 0; i <= steps; i++) {
    const a = i * stepAngle
    const localA = a - rot
    const lump =
      1 +
      wobble * Math.sin(localA * 3 + seed * 1.7) +
      wobble * 0.55 * Math.cos(localA * 5 - seed * 2.3)
    const px = Math.cos(a) * r * lump
    const py = Math.sin(a) * r * lump
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

// Deterministic clump coordinates for rotating packed-snow texture
const BALL_CLUMPS = [
  { x: -0.44, y: -0.26, r: 0.19, shade: 0.30 },
  { x: 0.24, y: -0.48, r: 0.16, shade: 0.26 },
  { x: 0.46, y: 0.24, r: 0.21, shade: 0.34 },
  { x: -0.22, y: 0.46, r: 0.18, shade: 0.32 },
  { x: 0.04, y: 0.06, r: 0.15, shade: 0.22 }
]

/**
 * Realistic 3D-shaded snowball renderer matching Candle Girl's winter-storybook cel style.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} b Snowball state ({ size, rotation|rot, punched, idleTime, id })
 * @param {{x:number,y:number}} [pos] Interpolated world position
 * @param {string|{id:string}} [weather] Active weather rule or id
 * @param {{x:number,y:number}|null} [candlePos] Candle Girl world position for warm amber bounce light
 */
export function drawSnowball(ctx, b, pos, weather = 'powderfall', candlePos = null) {
  if (!ctx || !b) return

  const x = pos ? pos.x : b.x
  const y = pos ? pos.y : b.y
  const r = Math.max(1.5, b.size ?? b.r ?? 10)
  const rot = b.rotation ?? b.rot ?? 0
  const seed = (b.id ?? 1) * 1.37
  const weatherId = resolveWeatherId(weather)

  const idleTime = b.idleTime ?? 0
  const fadeProgress = clamp((idleTime - BALL_IDLE_FADE_DELAY) / BALL_IDLE_FADE_DURATION, 0, 1)
  const alpha = 1 - fadeProgress
  if (alpha <= 0.01) return

  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(x, y)

  // 1. Ground contact shadow + tight ambient occlusion rim (offset toward SE away from NW sun)
  const shadowLift = b.punched ? r * 0.12 : 0
  const shX = r * 0.16
  const shY = r * 0.64 + shadowLift

  ctx.save()
  ctx.translate(shX, shY)
  ctx.scale(1, 0.48)
  const dropShadow = ctx.createRadialGradient(0, 0, r * 0.12, 0, 0, r * 1.06)
  dropShadow.addColorStop(0, 'rgba(66, 92, 118, 0.34)')
  dropShadow.addColorStop(0.62, 'rgba(78, 108, 134, 0.16)')
  dropShadow.addColorStop(1, 'rgba(78, 108, 134, 0)')
  ctx.fillStyle = dropShadow
  ctx.beginPath()
  ctx.arc(0, 0, r * 1.06, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Tight contact AO directly under the snowball base
  ctx.save()
  ctx.translate(r * 0.04, r * 0.78 + shadowLift * 0.4)
  ctx.scale(1, 0.34)
  ctx.fillStyle = 'rgba(62, 54, 74, 0.24)'
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 2. Golden-amber rim glow when thrown (punched)
  if (b.punched) {
    const aura = ctx.createRadialGradient(0, 0, r * 0.78, 0, 0, r * 1.42)
    aura.addColorStop(0, 'rgba(255, 210, 118, 0.48)')
    aura.addColorStop(0.55, 'rgba(244, 166, 62, 0.24)')
    aura.addColorStop(1, 'rgba(244, 166, 62, 0)')
    ctx.fillStyle = aura
    ctx.beginPath()
    ctx.arc(0, 0, r * 1.42, 0, Math.PI * 2)
    ctx.fill()
  }

  // 3. Organic packed-snow sphere + spherical directional lighting
  ctx.save()
  ctx.beginPath()
  traceSnowballContour(ctx, r, rot, seed)
  ctx.clip()

  // Base 3D sphere shading (NW sun highlight -> mid snow -> cool blue terminator)
  const sphereGrad = ctx.createRadialGradient(-r * 0.34, -r * 0.38, r * 0.06, 0, 0, r * 1.16)
  sphereGrad.addColorStop(0, '#ffffff')
  sphereGrad.addColorStop(0.28, '#f5fbff')
  sphereGrad.addColorStop(0.60, '#d9eef8')
  sphereGrad.addColorStop(0.84, b.punched ? '#d9c4a6' : '#a7c9df')
  sphereGrad.addColorStop(1, b.punched ? '#c98e46' : '#7ea5c2')
  ctx.fillStyle = sphereGrad
  ctx.fillRect(-r * 1.15, -r * 1.15, r * 2.3, r * 2.3)

  // Storybook cel-shaded cool underside terminator crescent
  ctx.fillStyle = b.punched ? 'rgba(186, 128, 66, 0.22)' : 'rgba(112, 152, 184, 0.26)'
  ctx.beginPath()
  ctx.arc(r * 0.14, r * 0.16, r * 1.02, 0, Math.PI * 2)
  ctx.arc(-r * 0.20, -r * 0.24, r * 0.94, 0, Math.PI * 2, true)
  ctx.fill()

  // Weather-specific icy rim tint
  if (weatherId === 'black_ice') {
    const iceSheen = ctx.createRadialGradient(-r * 0.42, -r * 0.42, r * 0.05, 0, 0, r * 1.05)
    iceSheen.addColorStop(0, 'rgba(220, 248, 255, 0.35)')
    iceSheen.addColorStop(0.65, 'rgba(140, 206, 236, 0.10)')
    iceSheen.addColorStop(1, 'rgba(84, 146, 182, 0.24)')
    ctx.fillStyle = iceSheen
    ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2)
  }

  // 4. Rotating organic packed-snow clump texture & seam
  ctx.save()
  ctx.rotate(rot)

  // Subtle curved snow-pack seam
  ctx.strokeStyle = 'rgba(126, 166, 192, 0.36)'
  ctx.lineWidth = Math.max(1, r * 0.055)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.36, r * 0.86, 0.18, -Math.PI * 0.68, Math.PI * 0.62)
  ctx.stroke()

  // Packed-snow dimples & sunlit micro-ridges
  for (let i = 0; i < BALL_CLUMPS.length; i++) {
    const c = BALL_CLUMPS[i]
    const cx = c.x * r
    const cy = c.y * r
    const cr = Math.max(1.1, c.r * r)

    // Soft shaded clump hollow
    ctx.fillStyle = `rgba(132, 172, 198, ${c.shade})`
    ctx.beginPath()
    ctx.ellipse(cx, cy, cr, cr * 0.72, i * 0.7, 0, Math.PI * 2)
    ctx.fill()

    // Crisp catchlight rim beside clump
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
    ctx.beginPath()
    ctx.ellipse(cx - cr * 0.28, cy - cr * 0.28, cr * 0.58, cr * 0.38, i * 0.7, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // 5. Warm amber bounce light when near Candle Girl
  if (candlePos) {
    const dx = candlePos.x - x
    const dy = candlePos.y - y
    const dist = Math.hypot(dx, dy)
    if (dist < 220) {
      const warmth = Math.pow(1 - dist / 220, 1.5)
      const nx = dist > 0.001 ? dx / dist : 0
      const ny = dist > 0.001 ? dy / dist : 1
      const bounce = ctx.createRadialGradient(
        nx * r * 0.82,
        ny * r * 0.82,
        r * 0.08,
        nx * r * 0.45,
        ny * r * 0.45,
        r * 1.15
      )
      bounce.addColorStop(0, `rgba(255, 198, 108, ${(warmth * 0.54).toFixed(3)})`)
      bounce.addColorStop(0.55, `rgba(255, 166, 76, ${(warmth * 0.22).toFixed(3)})`)
      bounce.addColorStop(1, 'rgba(255, 166, 76, 0)')
      ctx.fillStyle = bounce
      ctx.fillRect(-r * 1.15, -r * 1.15, r * 2.3, r * 2.3)
    }
  }

  // 6. Fixed world-space NW specular highlight (keeps 3D light consistent as ball rolls)
  ctx.fillStyle = weatherId === 'hard_crust' ? 'rgba(255, 255, 255, 0.90)' : 'rgba(255, 255, 255, 0.78)'
  ctx.beginPath()
  ctx.ellipse(-r * 0.34, -r * 0.38, r * 0.27, r * 0.16, -0.58, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.beginPath()
  ctx.arc(-r * 0.44, -r * 0.46, Math.max(1, r * 0.08), 0, Math.PI * 2)
  ctx.fill()

  // Crisp golden inner rim when thrown
  if (b.punched) {
    ctx.strokeStyle = 'rgba(255, 206, 108, 0.72)'
    ctx.lineWidth = Math.max(1.4, r * 0.11)
    ctx.beginPath()
    traceSnowballContour(ctx, r * 0.96, rot, seed)
    ctx.stroke()
  }

  ctx.restore() // end sphere clip

  // 7. Crisp dark plum-brown storybook cel outline (#503746)
  ctx.beginPath()
  traceSnowballContour(ctx, r, rot, seed)
  ctx.strokeStyle = b.punched ? '#78462c' : '#503746'
  ctx.lineWidth = clamp(r * 0.075, 1.4, 2.6)
  ctx.lineJoin = 'round'
  ctx.stroke()

  ctx.restore()
}
