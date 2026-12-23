// Winter GenJam — 2D Snow Depth Heightfield & 3D-Shaded Snowball Renderer
// Zero external dependencies, 60fps dirty-rect offscreen shading, storybook cel-art palette.

const CELL_SIZE = 2
const TILE_SIZE = 16
const MAX_DEPTH = 1.54
const MIN_DEPTH = 0.0
const BALL_IDLE_FADE_DELAY = 1.5
const BALL_IDLE_FADE_DURATION = 3.5

// Ground-contact alignment constants shared by drawSnowball and carveSnowPath callers
export const SNOWBALL_CONTACT_Y_FACTOR = 0.30
export const SNOWBALL_TRENCH_RADIUS_FACTOR = 0.88

/**
 * Compute the exact ground-contact position & trench radius for a rendered snowball
 * so carved snow trenches align 1:1 with the snowball's visual footprint.
 *
 * @param {{x:number,y:number}} pos Rendered snowball center
 * @param {number} radius Snowball visual radius (b.size)
 * @returns {{x:number, y:number, radius:number}}
 */
export function getSnowballGroundContact(pos, radius) {
  const r = Math.max(1.5, radius || 10)
  return {
    x: pos.x,
    y: pos.y + r * SNOWBALL_CONTACT_Y_FACTOR,
    radius: Math.max(6, r * SNOWBALL_TRENCH_RADIUS_FACTOR)
  }
}

// NW winter daylight vector (normalized: light coming from top-left)
const LIGHT_X = 0.72
const LIGHT_Y = 0.69

// Weather tuning profiles (faster natural snow accumulation & crisp frosty-ice floor)
const WEATHER_PROFILES = {
  powderfall: {
    baseOffset: 0.09,
    driftAmp: 1.18,
    refillRate: 0.072,
    bermSettleRate: 0.048,
    iceThreshold: 0.27,
    sparkleDensity: 1.2,
    gloss: 0.10,
    groundDark: [96, 137, 168],    // #6089a8 frosty-ice compacted floor
    groundLight: [132, 170, 196]   // #84aac4
  },
  hard_crust: {
    baseOffset: 0.02,
    driftAmp: 1.06,
    refillRate: 0.028,
    bermSettleRate: 0.021,
    iceThreshold: 0.29,
    sparkleDensity: 0.95,
    gloss: 0.25,
    groundDark: [90, 129, 160],
    groundLight: [128, 166, 192]
  },
  black_ice: {
    baseOffset: -0.13,
    driftAmp: 0.92,
    refillRate: 0.020,
    bermSettleRate: 0.023,
    iceThreshold: 0.32,
    sparkleDensity: 0.8,
    gloss: 0.62,
    groundDark: [52, 82, 106],     // darker glossy slate-ice
    groundLight: [82, 118, 146]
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

// Deterministic cobblestone/flagstone + fine frosty ice-grain pattern for exposed ground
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
  const crack = noise(x * 0.09 + 31.7, y * 0.09 + 19.4)
  const iceGrain = noise(x * 0.32 + 7.1, y * 0.32 + 43.2)
  return clamp(
    stoneMask * (0.52 + stoneTone * 0.40) -
    (1 - stoneMask) * 0.26 +
    (crack - 0.5) * 0.16 +
    (iceGrain - 0.5) * 0.14,
    0,
    1
  )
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
  // Expand by 2 cells so our 2-tap multi-scale gradient neighbors re-shade seamlessly
  const x0 = Math.max(0, minX - 2)
  const y0 = Math.max(0, minY - 2)
  const x1 = Math.min(field.cols - 1, maxX + 2)
  const y1 = Math.min(field.rows - 1, maxY + 2)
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

function markActiveTiles(field, minX, minY, maxX, maxY) {
  const tx0 = Math.max(0, minX >> 4)
  const ty0 = Math.max(0, minY >> 4)
  const tx1 = Math.min(field.tileCols - 1, maxX >> 4)
  const ty1 = Math.min(field.tileRows - 1, maxY >> 4)
  const active = field.activeTiles
  const tCols = field.tileCols
  for (let ty = ty0; ty <= ty1; ty++) {
    const row = ty * tCols
    for (let tx = tx0; tx <= tx1; tx++) {
      active[row + tx] = 1
    }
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
  const tileCols = Math.ceil(cols / TILE_SIZE)
  const tileRows = Math.ceil(rows / TILE_SIZE)

  const base = new Float32Array(count)
  const depth = new Float32Array(count)
  const delay = new Float32Array(count)
  const grain = new Float32Array(count)
  const iceTex = new Float32Array(count)
  const scuff = new Float32Array(count)
  const scuffStreak = new Float32Array(count)
  const wallMask = new Uint8Array(count)
  const activeTiles = new Uint8Array(tileCols * tileRows)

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

      // Wind-rotated coordinates for anisotropic sculpted snowdrifts & sastrugi ripples
      const rx = wx * cosW - wy * sinW
      const ry = wx * sinW + wy * cosW

      const n1 = noise(rx / 155, ry / 100)            // broad wind-swept dunes
      const n2 = noise(rx / 62 + 17.3, ry / 38 + 8.1) // sculpted medium drift ridges
      const n3 = noise(rx / 26 + 51.2, ry / 14 + 29.7) // fine wind-ripple sastrugi
      const ridge = 1 - Math.abs(n3 * 2 - 1)          // crisp sculpted ripple crest
      const n4 = noise(wx / 11 + 3.7, wy / 11 + 61.9) // fine micro-undulation

      let h = 0.85 + profile.baseOffset
      h += (
        (n1 - 0.5) * 0.28 +
        (n2 - 0.5) * 0.16 +
        (ridge - 0.5) * 0.065 +
        (n4 - 0.5) * 0.022
      ) * profile.driftAmp

      // Gentle banked snow along arena edges
      const edgeDist = Math.min(wx, width - wx, edgeY)
      if (edgeDist < 36) {
        const t = 1 - edgeDist / 36
        h += t * t * 0.24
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
        // Quick reject outside 32px expanded wall box
        if (wx < w.x - 32 || wx > w.x + w.w + 32 || wy < w.y - 32 || wy > w.y + w.h + 32) continue
        const nearX = clamp(wx, w.x, w.x + w.w)
        const nearY = clamp(wy, w.y, w.y + w.h)
        const dx = wx - nearX
        const dy = wy - nearY
        const distSq = dx * dx + dy * dy
        if (distSq < 1024) { // within 32px of wall
          const dist = Math.sqrt(distSq)
          const falloff = 1 - dist / 32
          const leeward = (dx > 0 || dy > 0) ? 1.28 : 0.84
          const bank = falloff * falloff * 0.23 * leeward
          if (bank > wallBank) wallBank = bank
        }
      }

      if (inWall) {
        wallMask[idx] = 1
        h = 0.94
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

      const clampedH = clamp(h, 0.08, 1.32)
      base[idx] = clampedH
      depth[idx] = clampedH
      grain[idx] = (rng() - 0.5) * 2
      iceTex[idx] = cobblestonePattern(wx, wy, noise)
    }
  }

  // Pre-seed crisp high-resolution snow sparkles (micro-glints + rare 4-point frost stars)
  const sparkleCount = Math.round(175 * profile.sparkleDensity)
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
      speed: 1.3 + rng() * 2.4,
      size: 0.9 + rng() * 1.15,
      star: i % 5 === 0,
      coolTint: i % 3 === 0
    })
  }

  const { canvas, ctx, imageData } = createOffscreenCanvas(cols, rows)

  const field = {
    width,
    height,
    cellSize,
    cols,
    rows,
    tileCols,
    tileRows,
    walls,
    weatherId,
    base,
    depth,
    delay,
    grain,
    iceTex,
    scuff,
    scuffStreak,
    wallMask,
    activeTiles,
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

  const { cols, rows, depth, grain, iceTex, scuff, scuffStreak, imageData } = field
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
    const up1 = (cy > 0 ? cy - 1 : cy) * cols
    const dn1 = (cy < rows - 1 ? cy + 1 : cy) * cols
    const up2 = (cy > 1 ? cy - 2 : 0) * cols
    const dn2 = (cy < rows - 2 ? cy + 2 : rows - 1) * cols

    for (let cx = minX; cx <= maxX; cx++) {
      const idx = rowOff + cx
      const h = depth[idx]

      const xL1 = cx > 0 ? cx - 1 : cx
      const xR1 = cx < cols - 1 ? cx + 1 : cx
      const xL2 = cx > 1 ? cx - 2 : 0
      const xR2 = cx < cols - 2 ? cx + 2 : cols - 1

      const hL = depth[rowOff + xL1]
      const hR = depth[rowOff + xR1]
      const hU = depth[up1 + cx]
      const hD = depth[dn1 + cx]

      // Multi-scale finite-difference height gradient (crisp 2px edges + smooth 4px drifts)
      const dx1 = (hR - hL) * 0.5
      const dy1 = (hD - hU) * 0.5
      const dx2 = (depth[rowOff + xR2] - depth[rowOff + xL2]) * 0.25
      const dy2 = (depth[dn2 + cx] - depth[up2 + cx]) * 0.25
      const dx = dx1 * 0.68 + dx2 * 0.32
      const dy = dy1 * 0.68 + dy2 * 0.32

      // Directional NW lighting (2px cell scale):
      // NW inner trench wall: dx < 0, dy < 0 -> deep slate-blue shadow (#759ec0)
      // SE inner rim / displaced snow berm: dx > 0, dy > 0 -> crisp sunlit #ffffff
      const slopeLit = (dx * LIGHT_X + dy * LIGHT_Y) * 14.5

      // Concavity / convexity for 2-step trench depth & overhanging white snow lip
      const laplacian = (hL + hR + hU + hD) * 0.25 - h

      // Map lighting to high-depth winter snow palette:
      //   deep NW trench shadow #759ec0 (117, 158, 192)
      //   shaded drift slope    #b4d3e6 (180, 211, 230)
      //   mid snow              #e0f0f8 (224, 240, 248)
      //   sunlit snow crest     #f6fbff (246, 251, 255)
      //   overhanging lip/berm  #ffffff (255, 255, 255)
      const heightTint = (h - 0.85) * 0.46
      const ao = -laplacian * 5.2
      const lit = clamp(0.54 + slopeLit * 0.54 + heightTint + ao, 0, 1)

      let sr, sg, sb
      if (lit < 0.26) {
        const t = lit / 0.26
        sr = lerp(117, 180, t)
        sg = lerp(158, 211, t)
        sb = lerp(192, 230, t)
      } else if (lit < 0.56) {
        const t = (lit - 0.26) / 0.30
        sr = lerp(180, 224, t)
        sg = lerp(211, 240, t)
        sb = lerp(230, 248, t)
      } else if (lit < 0.82) {
        const t = (lit - 0.56) / 0.26
        sr = lerp(224, 246, t)
        sg = lerp(240, 251, t)
        sb = lerp(248, 255, t)
      } else {
        const t = (lit - 0.82) / 0.18
        sr = lerp(246, 255, t)
        sg = lerp(251, 255, t)
        sb = 255
      }

      // 2-step depth relief: deep concave crease shadow + crisp overhanging white snow lip
      if (laplacian > 0.015) {
        const crev = clamp((laplacian - 0.015) * 6.5, 0, 0.38)
        sr = lerp(sr, 102, crev)
        sg = lerp(sg, 140, crev)
        sb = lerp(sb, 174, crev)
      } else if (laplacian < -0.016 && h > iceThreshold + 0.08) {
        const lip = clamp((-laplacian - 0.016) * 5.8, 0, 0.42)
        sr = lerp(sr, 255, lip)
        sg = lerp(sg, 255, lip)
        sb = lerp(sb, 255, lip)
      }

      // Crisp tactile snow grain
      const g = grain[idx] * 3.2
      sr += g
      sg += g * 0.95
      sb += g * 0.72

      let r = sr
      let gr = sg
      let b = sb

      // Reveal frosty-ice compacted floor where deeply scooped
      if (h < iceThreshold + 0.09) {
        const iceMix = 1 - smoothstep(0.05, iceThreshold + 0.05, h)
        const cob = iceTex[idx]
        let ir = lerp(gDark[0], gLight[0], cob)
        let ig = lerp(gDark[1], gLight[1], cob)
        let ib = lerp(gDark[2], gLight[2], cob)

        // Directional ice-grain & trench floor relief
        const iceSlope = clamp(slopeLit * 0.38, -0.40, 0.58)
        ir += iceSlope * 26
        ig += iceSlope * 30
        ib += iceSlope * 34

        if (isBlackIce) {
          const spec = Math.max(0, slopeLit * 0.58 + (cob - 0.54) * 0.85)
          if (spec > 0.30) {
            const glint = clamp((spec - 0.30) * 1.45, 0, 0.68)
            ir = lerp(ir, 190, glint)
            ig = lerp(ig, 228, glint)
            ib = lerp(ib, 248, glint)
          }
        } else if (profile.gloss > 0.15) {
          const sheen = clamp(slopeLit * 0.28, 0, 0.24)
          ir = lerp(ir, 222, sheen)
          ig = lerp(ig, 240, sheen)
          ib = lerp(ib, 250, sheen)
        }

        // Crisp overhanging frosty lip rim right at the snow-to-ice break
        const edgeRim = Math.exp(-Math.pow((h - iceThreshold * 0.86) / 0.048, 2)) * 0.28
        r = lerp(sr, ir, iceMix) + edgeRim * 22
        gr = lerp(sg, ig, iceMix) + edgeRim * 26
        b = lerp(sb, ib, iceMix) + edgeRim * 28
      }

      // Glossy dark-ice skid track (#4e7491) + crisp frost-scratch striations (#a8dcf5) on bare ground
      const sc = scuff[idx]
      if (sc > 0.004 && h < 0.36) {
        const bareVis = clamp((0.36 - h) / 0.14, 0, 1)
        const sMix = clamp(sc * bareVis * 0.86, 0, 0.90)
        // Darkened polished dark-ice skid center (#4e7491 = 78, 116, 145) + subtle specular polish
        const polish = clamp(slopeLit * 0.22 + (iceTex[idx] - 0.45) * 0.20, -0.15, 0.35)
        const darkR = 78 + polish * 26
        const darkG = 116 + polish * 30
        const darkB = 145 + polish * 34
        r = lerp(r, darkR, sMix)
        gr = lerp(gr, darkG, sMix)
        b = lerp(b, darkB, sMix)

        // Crisp bright hairline frost-scratch striations (#a8dcf5 = 168, 220, 245)
        const st = scuffStreak[idx]
        if (st > 0.005) {
          const stMix = clamp(st * bareVis * 0.92, 0, 0.95)
          r = lerp(r, 168, stMix)
          gr = lerp(gr, 220, stMix)
          b = lerp(b, 245, stMix)
        }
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
 * Etch a glossy dark-ice skid track with crisp hairline frost-scratch striations
 * on bare/scraped ground (depth < 0.32). Leaves ZERO white raised snow berm.
 */
export function carveBareGroundTrail(field, x0, y0, x1, y1, radius, strength = 0.85) {
  if (!field || radius <= 0.5) return

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const scuff = field.scuff
  const scuffStreak = field.scuffStreak
  const wallMask = field.wallMask

  const minCX = clamp(Math.floor((Math.min(x0, x1) - radius) / cs), 0, cols - 1)
  const maxCX = clamp(Math.ceil((Math.max(x0, x1) + radius) / cs), 0, cols - 1)
  const minCY = clamp(Math.floor((Math.min(y0, y1) - radius) / cs), 0, rows - 1)
  const maxCY = clamp(Math.ceil((Math.max(y0, y1) + radius) / cs), 0, rows - 1)

  const segX = x1 - x0
  const segY = y1 - y0
  const segLenSq = segX * segX + segY * segY
  const segLen = Math.sqrt(segLenSq)
  const tx = segLen > 0.001 ? segX / segLen : 1
  const ty = segLen > 0.001 ? segY / segLen : 0
  const nx = -ty
  const ny = tx

  const power = clamp(strength, 0.1, 1.0)
  let changed = false

  for (let cy = minCY; cy <= maxCY; cy++) {
    const wy = (cy + 0.5) * cs
    const rowOff = cy * cols
    for (let cx = minCX; cx <= maxCX; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue
      if (depth[idx] >= 0.32) continue

      const wx = (cx + 0.5) * cs
      let t = 0
      if (segLenSq > 0.0001) {
        t = clamp(((wx - x0) * segX + (wy - y0) * segY) / segLenSq, 0, 1)
      }
      const px = x0 + segX * t
      const py = y0 + segY * t
      const rx = wx - px
      const ry = wy - py
      const dist = Math.hypot(rx, ry)
      if (dist >= radius) continue

      const u = dist / radius
      const centerProfile = 1 - u * u * Math.sqrt(u)
      const nextScuff = Math.min(1, Math.max(scuff[idx], power * (0.42 + 0.58 * centerProfile)))
      if (nextScuff > scuff[idx] + 0.001) {
        scuff[idx] = nextScuff
        delay[idx] = Math.max(delay[idx], 4.2)
        changed = true
      }

      // Parallel hairline frost-scratch striations aligned with travel direction
      const lat = rx * nx + ry * ny
      const along = wx * tx + wy * ty
      const groove = Math.abs(Math.sin(lat * 0.92 + 0.55))
      const dash = 0.65 + 0.35 * Math.sin(along * 0.18 + Math.round(lat * 0.35) * 2.1)
      let streak = 0
      if (groove > 0.86 && u < 0.86) {
        streak = clamp(((groove - 0.86) / 0.14) * power * dash * (1 - u * 0.45), 0, 1)
      } else if (u > 0.80 && u < 0.96) {
        // Subtle crisp frost-scrape hairline along the outer edge of the skid (flat, no berm)
        const edgeBand = Math.sin(((u - 0.80) / 0.16) * Math.PI)
        streak = clamp(edgeBand * 0.52 * power * dash, 0, 0.65)
      }
      if (streak > scuffStreak[idx] + 0.002) {
        scuffStreak[idx] = streak
        delay[idx] = Math.max(delay[idx], 4.2)
        changed = true
      }
    }
  }

  if (changed) {
    markActiveTiles(field, minCX, minCY, maxCX, maxCY)
    markDirtyRect(field, minCX, minCY, maxCX, maxCY)
  }
}

/**
 * Carve a smooth snow trench along segment (x0, y0) -> (x1, y1) and push up
 * realistic displaced snow berms along the outer rim.
 * Automatically etches glossy dark-ice skid trails on bare ground (depth < 0.32).
 * Returns average available snow collected along the path (0..1).
 */
export function carveSnowPath(field, x0, y0, x1, y1, radius, strength = 0.65) {
  if (!field || radius <= 0.5) return 0

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const scuff = field.scuff
  const scuffStreak = field.scuffStreak
  const wallMask = field.wallMask

  const outerR = radius * 1.38
  const bermInner = radius * 0.90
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
  const segLen = Math.sqrt(segLenSq)
  const tx = segLen > 0.001 ? segX / segLen : 1
  const ty = segLen > 0.001 ? segY / segLen : 0
  const nx = -ty
  const ny = tx
  const scoopPower = clamp(strength, 0.05, 1.0)

  // Pass 1: Carve snow trench where snow exists, or etch glossy dark-ice skid trail on bare ground
  let availSum = 0
  let availWeight = 0
  let displacedSum = 0
  let trenchCells = 0
  let snowCells = 0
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
      const rx = wx - px
      const ry = wy - py
      const dist = Math.hypot(rx, ry)

      if (dist < radius) {
        const u = dist / radius
        const u3 = u * u * u
        const profile = 1 - u3
        const cur = depth[idx]
        const avail = clamp((cur - 0.10) / 0.72, 0, 1)
        availSum += avail * profile
        availWeight += profile
        trenchCells++

        if (cur < 0.32) {
          // Bare / scraped ground: etch dark glossy ice skid + crisp frost-scratch striations (no berm)
          const centerProfile = 1 - u * u * Math.sqrt(u)
          const barePower = clamp(0.45 + scoopPower * 0.55, 0.45, 1.0)
          const nextScuff = Math.min(1, Math.max(scuff[idx], barePower * (0.42 + 0.58 * centerProfile)))
          if (nextScuff > scuff[idx] + 0.001) {
            scuff[idx] = nextScuff
            delay[idx] = Math.max(delay[idx], 4.2)
            changed = true
          }
          const lat = rx * nx + ry * ny
          const along = wx * tx + wy * ty
          const groove = Math.abs(Math.sin(lat * 0.92 + 0.55))
          const dash = 0.65 + 0.35 * Math.sin(along * 0.18 + Math.round(lat * 0.35) * 2.1)
          let streak = 0
          if (groove > 0.86 && u < 0.86) {
            streak = clamp(((groove - 0.86) / 0.14) * barePower * dash * (1 - u * 0.45), 0, 1)
          } else if (u > 0.80 && u < 0.96) {
            const edgeBand = Math.sin(((u - 0.80) / 0.16) * Math.PI)
            streak = clamp(edgeBand * 0.52 * barePower * dash, 0, 0.65)
          }
          if (streak > scuffStreak[idx] + 0.002) {
            scuffStreak[idx] = streak
            delay[idx] = Math.max(delay[idx], 4.2)
            changed = true
          }
        } else {
          // Fluffy snow: scoop deep U-trench
          const scoopable = Math.max(0, cur - 0.04)
          const removed = Math.min(scoopable, (0.24 + scoopable * 0.66) * scoopPower * profile)
          if (removed > 0.0005) {
            depth[idx] = Math.max(MIN_DEPTH, cur - removed)
            delay[idx] = Math.max(delay[idx], 4.8)
            displacedSum += removed
            snowCells++
            changed = true
          }
        }
      }
    }
  }

  // Pass 2: Push realistic raised snow berms + crisp overhanging snow lip ONLY when real snow was carved
  if (displacedSum > 0.001 && snowCells > 0 && trenchCells > 0) {
    const avgDisplaced = displacedSum / trenchCells
    const bermBoost = Math.min(0.32, avgDisplaced * 0.76)

    if (bermBoost > 0.015) {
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
            const b = (dist - bermInner) / bermSpan
            const ridge = Math.sin(Math.pow(b, 0.82) * Math.PI)
            const add = bermBoost * ridge * ridge
            if (add > 0.0005) {
              const next = Math.min(MAX_DEPTH, depth[idx] + add)
              if (next > depth[idx]) {
                depth[idx] = next
                delay[idx] = Math.max(delay[idx], 4.2)
                changed = true
              }
            }
          }
        }
      }
    }
  }

  if (changed) {
    markActiveTiles(field, minCX, minCY, maxCX, maxCY)
    markDirtyRect(field, minCX, minCY, maxCX, maxCY)
  }

  return availWeight > 0 ? clamp(availSum / availWeight, 0, 1) : 0
}

/**
 * Stamp a crisp high-res boot footprint for Candle Girl or enemies.
 */
export function stampFootprint(field, x, y, radius = 6, depthAmount = 0.24) {
  if (!field || radius <= 0.5) return

  const cs = field.cellSize
  const cols = field.cols
  const rows = field.rows
  const depth = field.depth
  const delay = field.delay
  const wallMask = field.wallMask

  // Subtle boot-sole oval proportions so 2px cells read as crisp boot prints
  const rx = radius * 0.86
  const ry = radius * 1.14
  const outerR = ry * 1.34
  const minCX = clamp(Math.floor((x - outerR) / cs), 0, cols - 1)
  const maxCX = clamp(Math.ceil((x + outerR) / cs), 0, cols - 1)
  const minCY = clamp(Math.floor((y - outerR) / cs), 0, rows - 1)
  const maxCY = clamp(Math.ceil((y + outerR) / cs), 0, rows - 1)

  const strength = clamp(depthAmount, 0.05, 0.65)
  let changed = false

  for (let cy = minCY; cy <= maxCY; cy++) {
    const wy = (cy + 0.5) * cs
    const rowOff = cy * cols
    const dy = (wy - y) / ry
    for (let cx = minCX; cx <= maxCX; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue
      const wx = (cx + 0.5) * cs
      const dx = (wx - x) / rx
      const normDist = Math.hypot(dx, dy)
      if (normDist > 1.34) continue

      const cur = depth[idx]
      if (normDist < 1.0) {
        // Crisp flat-bottom boot impression with steep rim edge
        const bowl = 1 - normDist * normDist * Math.sqrt(normDist)
        const scoopable = Math.max(0, cur - 0.14)
        const removed = Math.min(scoopable, strength * 1.15 * bowl)
        if (removed > 0.001) {
          depth[idx] = cur - removed
          delay[idx] = Math.max(delay[idx], 3.2)
          changed = true
        }
      } else if (cur > 0.22) {
        const b = (normDist - 1.0) / 0.34
        const lip = Math.sin(b * Math.PI) * strength * 0.28
        if (lip > 0.001) {
          depth[idx] = Math.min(MAX_DEPTH, cur + lip)
          delay[idx] = Math.max(delay[idx], 2.8)
          changed = true
        }
      }
    }
  }

  if (changed) {
    markActiveTiles(field, minCX, minCY, maxCX, maxCY)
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
        const bowl = 1 - u * u * Math.sqrt(u)
        const scoop = Math.min(Math.max(0, cur - 0.02), power * 0.92 * bowl)
        if (scoop > 0.001) {
          depth[idx] = Math.max(MIN_DEPTH, cur - scoop)
          delay[idx] = Math.max(delay[idx], 6.2)
          changed = true
        }
      }

      if (dist >= rimStart && dist <= outerEff && cur > 0.16) {
        const b = (dist - rimStart) / (outerEff - rimStart)
        const ridge = Math.sin(b * Math.PI)
        const boost = power * 0.38 * ridge * ridge * clamp(cur / 0.75, 0.35, 1)
        if (boost > 0.001) {
          depth[idx] = Math.min(MAX_DEPTH, depth[idx] + boost)
          delay[idx] = Math.max(delay[idx], 5.6)
          changed = true
        }
      }
    }
  }

  if (changed) {
    markActiveTiles(field, minCX, minCY, maxCX, maxCY)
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
  const scuffFade = Math.max(0.025, profile.refillRate * 0.95) * stepDt

  const { cols, rows, tileCols, tileRows, base, depth, delay, scuff, scuffStreak, wallMask, activeTiles } = field
  let minX = cols
  let minY = rows
  let maxX = -1
  let maxY = -1

  // Only step 16x16 tiles that actually have carved/disturbed snow (keeps 480x270 silky 60fps!)
  for (let ty = 0; ty < tileRows; ty++) {
    const tRow = ty * tileCols
    const cy0 = ty * TILE_SIZE
    const cy1 = Math.min(rows, cy0 + TILE_SIZE)
    for (let tx = 0; tx < tileCols; tx++) {
      const tIdx = tRow + tx
      if (!activeTiles[tIdx]) continue

      const cx0 = tx * TILE_SIZE
      const cx1 = Math.min(cols, cx0 + TILE_SIZE)
      let tileStillActive = false

      for (let cy = cy0; cy < cy1; cy++) {
        const rowOff = cy * cols
        for (let cx = cx0; cx < cx1; cx++) {
          const idx = rowOff + cx
          if (wallMask[idx]) continue

          if (delay[idx] > 0) {
            delay[idx] = Math.max(0, delay[idx] - stepDt)
            tileStillActive = true
            continue
          }

          let cellDirty = false
          const diff = base[idx] - depth[idx]
          if (diff > 0.002) {
            depth[idx] = Math.min(base[idx], depth[idx] + refillStep)
            tileStillActive = true
            cellDirty = true
          } else if (diff < -0.002) {
            depth[idx] = Math.max(base[idx], depth[idx] - settleStep)
            tileStillActive = true
            cellDirty = true
          }

          if (scuff[idx] > 0.003) {
            scuff[idx] = Math.max(0, scuff[idx] - scuffFade)
            tileStillActive = true
            cellDirty = true
          } else if (scuff[idx] > 0) {
            scuff[idx] = 0
            cellDirty = true
          }

          if (scuffStreak[idx] > 0.003) {
            scuffStreak[idx] = Math.max(0, scuffStreak[idx] - scuffFade * 1.15)
            tileStillActive = true
            cellDirty = true
          } else if (scuffStreak[idx] > 0) {
            scuffStreak[idx] = 0
            cellDirty = true
          }

          if (cellDirty) {
            if (cx < minX) minX = cx
            if (cx > maxX) maxX = cx
            if (cy < minY) minY = cy
            if (cy > maxY) maxY = cy
          }
        }
      }

      if (!tileStillActive) activeTiles[tIdx] = 0
    }
  }

  if (maxX >= minX && maxY >= minY) {
    markDirtyRect(field, minX, minY, maxX, maxY)
  }
}

/**
 * Trigger an instant arena-wide snowfall squall that replenishes fresh snow across
 * the courtyard (e.g. for the Rekindled Match upgrade), settling berms and burying skid marks.
 *
 * @param {object} field
 * @param {number} [amount=0.65] Snow depth replenishment amount (0..1+)
 */
export function refillAllSnow(field, amount = 0.65) {
  if (!field || amount <= 0) return

  const { cols, rows, base, depth, delay, scuff, scuffStreak, wallMask } = field
  const addAmt = Math.max(0, amount)
  const settleMix = clamp(addAmt * 0.55, 0, 1)
  const scuffKeep = clamp(1 - addAmt * 1.15, 0, 1)
  let anyActive = false

  for (let cy = 0; cy < rows; cy++) {
    const rowOff = cy * cols
    for (let cx = 0; cx < cols; cx++) {
      const idx = rowOff + cx
      if (wallMask[idx]) continue

      const target = base[idx]
      const cur = depth[idx]
      if (cur < target) {
        depth[idx] = Math.min(target, cur + addAmt)
      } else if (cur > target) {
        depth[idx] = lerp(cur, target, settleMix)
      }

      delay[idx] = 0
      if (scuff[idx] > 0) scuff[idx] *= scuffKeep
      if (scuffStreak[idx] > 0) scuffStreak[idx] *= scuffKeep

      if (Math.abs(target - depth[idx]) > 0.002 || scuff[idx] > 0.003 || scuffStreak[idx] > 0.003) {
        anyActive = true
      }
    }
  }

  if (anyActive) {
    markActiveTiles(field, 0, 0, cols - 1, rows - 1)
  } else {
    field.activeTiles.fill(0)
  }
  markDirtyRect(field, 0, 0, cols - 1, rows - 1)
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

  // Crisp high-DPI winter crystal micro-sparkles & diamond frost glints over intact snow
  const { sparkles, depth, time } = field
  ctx.save()
  for (let i = 0; i < sparkles.length; i++) {
    const sp = sparkles[i]
    const d = depth[sp.cellIdx]
    if (d < 0.42) continue
    const glint = 0.5 + 0.5 * Math.sin(time * sp.speed + sp.phase)
    if (glint < 0.56) continue
    const snowFactor = clamp((d - 0.38) * 1.8, 0, 1)
    const alpha = (glint - 0.56) * 2.15 * snowFactor
    const s = sp.size * (0.7 + glint * 0.55)
    ctx.fillStyle = sp.coolTint
      ? `rgba(224, 248, 255, ${(alpha * 0.92).toFixed(3)})`
      : `rgba(255, 255, 255, ${alpha.toFixed(3)})`
    if (sp.star && glint > 0.76 && d > 0.62) {
      // Tiny crisp 4-point winter crystal glint
      const arm = s * 1.45
      ctx.fillRect(sp.x - arm, sp.y - 0.45, arm * 2, 0.9)
      ctx.fillRect(sp.x - 0.45, sp.y - arm, 0.9, arm * 2)
    } else {
      ctx.fillRect(sp.x - s * 0.5, sp.y - s * 0.5, s, s)
    }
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

  // 1. Ground contact shadow + tight ambient occlusion rim aligned with ground contact
  const shadowLift = b.punched ? r * 0.14 : 0
  const shX = r * 0.13
  const shY = r * 0.56 + shadowLift

  ctx.save()
  ctx.translate(shX, shY)
  ctx.scale(1, 0.46)
  const dropShadow = ctx.createRadialGradient(0, 0, r * 0.10, 0, 0, r * 1.02)
  dropShadow.addColorStop(0, 'rgba(62, 88, 114, 0.36)')
  dropShadow.addColorStop(0.62, 'rgba(76, 106, 132, 0.16)')
  dropShadow.addColorStop(1, 'rgba(76, 106, 132, 0)')
  ctx.fillStyle = dropShadow
  ctx.beginPath()
  ctx.arc(0, 0, r * 1.02, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Tight contact AO directly where the snowball touches its carved snow trench
  ctx.save()
  ctx.translate(0, r * 0.72 + shadowLift * 0.35)
  ctx.scale(1, 0.32)
  ctx.fillStyle = 'rgba(58, 48, 70, 0.28)'
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2)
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
    ctx.fillStyle = 'rgba(255, 255, 255, 0.60)'
    ctx.beginPath()
    ctx.ellipse(cx - cr * 0.28, cy - cr * 0.28, cr * 0.58, cr * 0.38, i * 0.7, 0, Math.PI * 2)
    ctx.fill()
  }

  // Subtle crystalline snow-grain micro-sparkles rotating on the ball's sunlit face
  if (r >= 9) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
    for (let i = 0; i < 4; i++) {
      const a = seed * 1.9 + i * 1.57
      const dist = r * (0.28 + (i % 2) * 0.28)
      const sx = Math.cos(a) * dist
      const sy = Math.sin(a) * dist
      // Only sparkle flecks currently rotated into the sunlit upper-left hemisphere
      const worldX = sx * Math.cos(rot) - sy * Math.sin(rot)
      const worldY = sx * Math.sin(rot) + sy * Math.cos(rot)
      if (worldX + worldY < r * 0.22) {
        const spSize = Math.max(1, r * 0.06)
        ctx.fillRect(sx - spSize * 0.5, sy - spSize * 0.5, spSize, spSize)
      }
    }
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

  // 6. Crisp frost-rim Fresnel highlight along the sunlit NW-to-NE arc + NW specular pill
  ctx.strokeStyle = weatherId === 'black_ice'
    ? 'rgba(215, 248, 255, 0.82)'
    : 'rgba(255, 255, 255, 0.72)'
  ctx.lineWidth = Math.max(1.1, r * 0.075)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.90, -Math.PI * 0.92, -Math.PI * 0.16)
  ctx.stroke()

  ctx.fillStyle = weatherId === 'hard_crust' ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.82)'
  ctx.beginPath()
  ctx.ellipse(-r * 0.34, -r * 0.38, r * 0.27, r * 0.16, -0.58, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.beginPath()
  ctx.arc(-r * 0.44, -r * 0.46, Math.max(1, r * 0.085), 0, Math.PI * 2)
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
