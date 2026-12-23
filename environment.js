// Wonderland Paper & Ink — Winter Courtyard Environment
// Clean snow-covered arena floor + upright 2.5D Y-sortable props (snow-laden pine trees,
// wrought-iron picket fences & gates, tall glowing iron lamp posts, snow-draped wooden benches,
// stone bollards, evergreen bushes, 2.5D snow-capped masonry walls with braziers) & atmospheric VFX.
// Cohesive palette: #503746 dark plum-brown ink, cel-shaded opaque winter blues/whites, warm golden-amber glow.

const INK = '#503746'
const INK_DEEP = '#271D30'

const WALL_EXTRUDE = 18
const MAX_PARTICLES = 320
const MAX_WALL_BRAZIERS = 4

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

function endTouchesAnotherWall(px, py, selfWall, walls) {
  for (let i = 0; i < walls.length; i++) {
    const other = walls[i]
    if (other === selfWall) continue
    if (px >= other.x - 6 && px <= other.x + other.w + 6 && py >= other.y - 6 && py <= other.y + other.h + 6) {
      return true
    }
  }
  return false
}

// --- 2.5D Wall Detail Builder ---

function buildWallDetail(w, allWalls, rng) {
  const extrude = WALL_EXTRUDE
  const faceY = w.y + w.h - extrude
  const topY = w.y - extrude
  const isHorizontal = w.w >= w.h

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
  const puffCount = Math.max(2, Math.round(w.w / 20))
  for (let i = 0; i < puffCount; i++) {
    const t = puffCount === 1 ? 0.5 : i / (puffCount - 1)
    basePuffs.push({
      x: w.x + 5 + t * Math.max(0, w.w - 10) + (rng() - 0.5) * 5,
      rx: 9 + rng() * 9,
      ry: 3.2 + rng() * 2.6
    })
  }

  // 5. Base evergreen snow-tufts & frost crystals nestled along the wall foot
  const baseTufts = []
  if (w.w >= 40) {
    const tuftCount = Math.min(3, 1 + Math.floor(w.w / 80))
    for (let i = 0; i < tuftCount; i++) {
      if (rng() < 0.78) {
        const tx = w.x + 12 + rng() * Math.max(4, w.w - 24)
        baseTufts.push({
          x: tx,
          y: w.y + w.h + 1,
          size: 5 + rng() * 3.5,
          kind: rng() < 0.65 ? 'evergreen' : 'crystal'
        })
      }
    }
  } else if (rng() < 0.7) {
    baseTufts.push({
      x: w.x + w.w * 0.5 + (rng() - 0.5) * 6,
      y: w.y + w.h + 1,
      size: 4.8 + rng() * 2.8,
      kind: rng() < 0.65 ? 'evergreen' : 'crystal'
    })
  }

  // 6. Subtle snow surface crest lines on top cap
  const topDimples = []
  const dimpleCount = Math.max(1, Math.min(4, Math.floor((w.w * w.h) / 1400)))
  for (let i = 0; i < dimpleCount; i++) {
    topDimples.push({
      x: w.x + 8 + rng() * Math.max(4, w.w - 16),
      y: topY + 6 + rng() * Math.max(4, w.h - 14),
      len: Math.min(w.w * 0.45, 10 + rng() * 16)
    })
  }

  // 7. Architectural corner stone pillars / finials at free wall ends
  const pillars = []
  if (isHorizontal && w.w >= 52) {
    if (!endTouchesAnotherWall(w.x, w.y + w.h * 0.5, w, allWalls)) {
      pillars.push({ x: w.x + 6, y: topY + 1, side: 'left', hasBrazier: false, brazierPhase: rng() * Math.PI * 2 })
    }
    if (!endTouchesAnotherWall(w.x + w.w, w.y + w.h * 0.5, w, allWalls)) {
      pillars.push({ x: w.x + w.w - 6, y: topY + 1, side: 'right', hasBrazier: false, brazierPhase: rng() * Math.PI * 2 })
    }
  } else if (!isHorizontal && w.h >= 52) {
    if (!endTouchesAnotherWall(w.x + w.w * 0.5, w.y, w, allWalls)) {
      pillars.push({ x: w.x + w.w * 0.5, y: topY + 3, side: 'top', hasBrazier: false, brazierPhase: rng() * Math.PI * 2 })
    }
    if (!endTouchesAnotherWall(w.x + w.w * 0.5, w.y + w.h, w, allWalls)) {
      pillars.push({ x: w.x + w.w * 0.5, y: faceY - 2, side: 'bottom', hasBrazier: false, brazierPhase: rng() * Math.PI * 2 })
    }
  }

  // 8. Wrought-iron spiked fence rails along horizontal walls
  let fence = null
  let timberTrim = false
  if (isHorizontal && w.w >= 76) {
    const startX = w.x + 14
    const endX = w.x + w.w - 14
    if (endX - startX >= 32) {
      const pickets = []
      const spacing = 11
      const pCount = Math.max(3, Math.floor((endX - startX) / spacing))
      const stepX = (endX - startX) / pCount
      for (let i = 0; i <= pCount; i++) {
        pickets.push(startX + i * stepX)
      }
      fence = { startX, endX, y: topY + 1.5, pickets, height: 13.5 }
    }
  } else if (isHorizontal && w.w >= 44) {
    timberTrim = true
  }

  return {
    extrude,
    faceY,
    topY,
    stones,
    lipScallops,
    icicles,
    basePuffs,
    baseTufts,
    topDimples,
    pillars,
    fence,
    timberTrim
  }
}

function assignWallBraziers(walls, wallDetails, rng) {
  const candidates = []
  for (const w of walls) {
    const d = wallDetails.get(w)
    if (!d || !d.pillars.length) continue
    for (const p of d.pillars) {
      candidates.push({ wall: w, pillar: p, x: p.x, y: p.y })
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = candidates[i]
    candidates[i] = candidates[j]
    candidates[j] = tmp
  }

  const chosen = []
  const minDistSq = 195 * 195
  for (const c of candidates) {
    if (chosen.length >= MAX_WALL_BRAZIERS) break
    if ((c.x < 115 || c.x > 845) && (c.y < 115 || c.y > 425)) continue
    let tooClose = false
    for (const prev of chosen) {
      const dx = c.x - prev.x
      const dy = c.y - prev.y
      if (dx * dx + dy * dy < minDistSq) {
        tooClose = true
        break
      }
    }
    if (!tooClose) {
      c.pillar.hasBrazier = true
      chosen.push({
        x: c.x,
        y: c.y - 6,
        groundY: c.wall.y + c.wall.h + 2,
        phase: c.pillar.brazierPhase
      })
    }
  }
  return chosen
}

// --- Upright 2.5D Prop Renderers (Pine Trees, Iron Fences, Lamp Posts, Benches, Bollards, Bushes) ---

function drawPropShadow(ctx, x, y, rx, ry, dx = 8, dy = 4) {
  ctx.fillStyle = 'rgba(72, 102, 130, 0.22)'
  ctx.beginPath()
  ctx.ellipse(x + dx, y + dy, rx, ry, 0.14, 0, Math.PI * 2)
  ctx.fill()
}

function isActorBehindTreeCanopy(tree, focusPoints) {
  if (!focusPoints || focusPoints.length === 0) return false
  const totalTiers = Math.max(4, (tree.tiers || 3) + 1)
  const halfW = 30 * tree.scale
  const canopyTop = tree.y - (totalTiers >= 5 ? 86 : 78) * tree.scale
  const canopyBot = tree.y + 4
  for (let i = 0; i < focusPoints.length; i++) {
    const pt = focusPoints[i]
    if (!pt) continue
    if (Math.abs(pt.x - tree.x) < halfW && pt.y < canopyBot && pt.y > canopyTop) {
      return true
    }
  }
  return false
}

function drawPineTree(ctx, tree, time, focusPoints) {
  const { x, y, scale, tiers, phase, lean } = tree
  const sway = Math.sin(time * 1.4 + phase) * 2.1 * scale

  // Smooth canopy transparency when Candle Girl or an enemy walks behind an interior tree
  let canopyAlpha = tree._alpha !== undefined ? tree._alpha : 1
  if (focusPoints && focusPoints.length > 0 && tree.interior) {
    canopyAlpha = isActorBehindTreeCanopy(tree, focusPoints) ? 0.52 : 1.0
  }

  ctx.save()
  ctx.translate(x, y)

  // Sculpted snowbank drifted cleanly around the trunk base
  ctx.fillStyle = '#eef8fd'
  ctx.beginPath()
  ctx.ellipse(0, 1.5, 16.5 * scale, 6 * scale, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#c9e0ee'
  ctx.beginPath()
  ctx.ellipse(2.5 * scale, 2.8, 12.5 * scale, 3.4 * scale, 0, 0, Math.PI)
  ctx.fill()

  if (canopyAlpha < 0.995) {
    ctx.globalAlpha = canopyAlpha
  }

  // Textured tapered dark plum-brown bark trunk
  const trunkW = 9.4 * scale
  const trunkH = 22 * scale
  ctx.fillStyle = '#473340'
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(-trunkW * 0.6, 1.5)
  ctx.lineTo(-trunkW * 0.42, -trunkH)
  ctx.lineTo(trunkW * 0.42, -trunkH)
  ctx.lineTo(trunkW * 0.6, 1.5)
  ctx.closePath()
  ctx.fill()
  // Warm sunlit left bark bevel & vertical bark grain stroke
  ctx.fillStyle = '#634a58'
  ctx.fillRect(-trunkW * 0.36, -trunkH + 1, trunkW * 0.32, trunkH - 1.5)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(39, 29, 48, 0.55)'
  ctx.lineWidth = 1.0
  ctx.beginPath()
  ctx.moveTo(trunkW * 0.08, -trunkH + 2)
  ctx.lineTo(trunkW * 0.14, 0)
  ctx.stroke()

  // Rich 4-5 tier organic drooping evergreen boughs (~72-108px stately height)
  const totalTiers = Math.max(4, (tiers || 3) + 1)
  const stepY = (14.2 - (totalTiers - 4) * 1.1) * scale
  for (let i = 0; i < totalTiers; i++) {
    const t = i / (totalTiers - 1)
    const tierBaseY = -13 * scale - i * stepY
    const tierHeight = (24 - i * 2.0) * scale
    const tierTopY = tierBaseY - tierHeight
    const halfW = (26.5 - i * 4.4) * scale
    const tipX = sway * (0.28 + t * 0.8) + lean * (i + 1) * 1.35
    const droop = (4.2 - i * 0.4) * scale

    // Organic drooping bough path with 5 scalloped needle-cluster lobes
    const traceBough = () => {
      ctx.beginPath()
      ctx.moveTo(tipX, tierTopY)
      // Right drooping bough edge
      ctx.bezierCurveTo(
        tipX + halfW * 0.32, tierTopY + tierHeight * 0.38,
        halfW * 0.88, tierBaseY - tierHeight * 0.28,
        halfW * 1.04, tierBaseY + droop * 0.55
      )
      // Scalloped bottom needle-cluster skirt (right to left)
      ctx.quadraticCurveTo(halfW * 0.78, tierBaseY + droop * 1.35, halfW * 0.52, tierBaseY + droop * 0.45)
      ctx.quadraticCurveTo(halfW * 0.32, tierBaseY + droop * 1.4, halfW * 0.08, tierBaseY + droop * 0.55)
      ctx.quadraticCurveTo(-halfW * 0.14, tierBaseY + droop * 1.45, -halfW * 0.42, tierBaseY + droop * 0.48)
      ctx.quadraticCurveTo(-halfW * 0.74, tierBaseY + droop * 1.35, -halfW * 1.04, tierBaseY + droop * 0.5)
      // Left drooping bough edge back to crown tip
      ctx.bezierCurveTo(
        -halfW * 0.88, tierBaseY - tierHeight * 0.28,
        tipX - halfW * 0.32, tierTopY + tierHeight * 0.38,
        tipX, tierTopY
      )
      ctx.closePath()
    }

    traceBough()
    // Layer 1: Deep pine-teal base shadow
    ctx.fillStyle = '#1f3f47'
    ctx.fill()

    // Clipped 3-tone evergreen cel-shading
    ctx.save()
    ctx.clip()

    // Layer 2: Mid spruce sunlit mass (upper-left & center)
    ctx.fillStyle = '#2e5d64'
    ctx.beginPath()
    ctx.ellipse(tipX - halfW * 0.16, tierTopY + tierHeight * 0.48, halfW * 0.84, tierHeight * 0.62, -0.14, 0, Math.PI * 2)
    ctx.fill()

    // Layer 3: Frost-sage needle highlights along upper-left bough ridges
    ctx.fillStyle = '#5c9394'
    ctx.beginPath()
    ctx.ellipse(tipX - halfW * 0.34, tierTopY + tierHeight * 0.38, halfW * 0.44, tierHeight * 0.34, -0.26, 0, Math.PI * 2)
    ctx.fill()

    // Cast shadow under the next tier above
    if (i < totalTiers - 1) {
      ctx.fillStyle = 'rgba(20, 42, 49, 0.42)'
      ctx.beginPath()
      ctx.ellipse(tipX, tierTopY + tierHeight * 0.18, halfW * 0.58, tierHeight * 0.24, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    // Subtle interior needle-cluster ink ticks
    ctx.strokeStyle = 'rgba(80, 55, 70, 0.48)'
    ctx.lineWidth = 1.0
    ctx.beginPath()
    ctx.moveTo(-halfW * 0.38, tierBaseY - tierHeight * 0.16)
    ctx.lineTo(-halfW * 0.46, tierBaseY + droop * 0.4)
    ctx.moveTo(halfW * 0.24, tierBaseY - tierHeight * 0.12)
    ctx.lineTo(halfW * 0.32, tierBaseY + droop * 0.42)
    ctx.stroke()
    ctx.restore()

    // Crisp dark plum-brown storybook ink outline on bough
    traceBough()
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.45
    ctx.lineJoin = 'round'
    ctx.stroke()

    // Frosted pinecone tucked under lower/mid boughs
    if (i < 2 && scale >= 0.78) {
      const pcX = (i === 0 ? 0.56 : -0.46) * halfW
      const pcY = tierBaseY + droop * 0.6
      ctx.fillStyle = '#5a3d46'
      ctx.strokeStyle = INK_DEEP
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.ellipse(pcX, pcY, 2.2 * scale, 3.1 * scale, i === 0 ? 0.22 : -0.22, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#eef8fd'
      ctx.beginPath()
      ctx.arc(pcX - 0.4 * scale, pcY - 1.2 * scale, 0.9 * scale, 0, Math.PI * 2)
      ctx.fill()
    }

    // Thick asymmetric pillowy snow-cap resting organically on the drooping bough
    const snowBottomY = tierTopY + tierHeight * 0.64
    const snowLeftW = halfW * 0.86
    const snowRightW = halfW * 0.74
    const traceSnow = () => {
      ctx.beginPath()
      ctx.moveTo(tipX, tierTopY - 0.7)
      ctx.bezierCurveTo(
        tipX + snowRightW * 0.44, tierTopY + (snowBottomY - tierTopY) * 0.28,
        snowRightW * 0.92, snowBottomY - 2 * scale,
        snowRightW, snowBottomY + 0.6 * scale
      )
      ctx.quadraticCurveTo(snowRightW * 0.58, snowBottomY + 3.4 * scale, snowRightW * 0.14, snowBottomY + 0.6 * scale)
      ctx.quadraticCurveTo(-snowLeftW * 0.18, snowBottomY + 3.8 * scale, -snowLeftW * 0.56, snowBottomY + 1.0 * scale)
      ctx.quadraticCurveTo(-snowLeftW * 0.88, snowBottomY + 3.2 * scale, -snowLeftW, snowBottomY + 0.4 * scale)
      ctx.bezierCurveTo(
        -snowLeftW * 0.92, snowBottomY - 2.6 * scale,
        tipX - snowLeftW * 0.42, tierTopY + (snowBottomY - tierTopY) * 0.26,
        tipX, tierTopY - 0.7
      )
      ctx.closePath()
    }

    traceSnow()
    ctx.fillStyle = '#f8fdff'
    ctx.fill()

    // Soft cool-blue underside shadow on snow pillow
    ctx.save()
    ctx.clip()
    ctx.fillStyle = '#bfd9ea'
    ctx.fillRect(-snowLeftW - 2, snowBottomY - 1.4 * scale, snowLeftW + snowRightW + 4, 6.5 * scale)
    ctx.fillStyle = '#d8ecf7'
    ctx.fillRect(tipX + snowRightW * 0.22, tierTopY, snowRightW, snowBottomY - tierTopY + 5)
    ctx.restore()

    traceSnow()
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.2
    ctx.lineJoin = 'round'
    ctx.stroke()

    // Occasional tiny red winter holly berries peeking out from the bough
    if (i === 1 && (Math.round(phase * 10) % 2 === 0)) {
      const bx = -halfW * 0.24
      const by = snowBottomY + 2.4 * scale
      ctx.fillStyle = '#c45953'
      ctx.beginPath()
      ctx.arc(bx, by, 1.55 * scale, 0, Math.PI * 2)
      ctx.arc(bx + 2.6 * scale, by + 0.8 * scale, 1.4 * scale, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#fff3ed'
      ctx.beginPath()
      ctx.arc(bx - 0.4 * scale, by - 0.4 * scale, 0.55 * scale, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.restore()
}

function drawEvergreenBush(ctx, bush) {
  const { x, y, scale } = bush
  ctx.save()
  ctx.translate(x, y)

  // Soft snow drift hugging the bush base
  ctx.fillStyle = '#edf7fc'
  ctx.beginPath()
  ctx.ellipse(0, 0.8, 13.5 * scale, 4.2 * scale, 0, 0, Math.PI * 2)
  ctx.fill()

  // Layered scalloped frosted-spruce bush silhouette
  const traceBush = () => {
    ctx.beginPath()
    ctx.moveTo(-13 * scale, -0.5 * scale)
    ctx.bezierCurveTo(-14.5 * scale, -6.5 * scale, -11.5 * scale, -11.5 * scale, -6.5 * scale, -11 * scale)
    ctx.bezierCurveTo(-5 * scale, -16.5 * scale, 4.5 * scale, -16.8 * scale, 6.2 * scale, -11.2 * scale)
    ctx.bezierCurveTo(11.8 * scale, -11.5 * scale, 14.5 * scale, -6.5 * scale, 13 * scale, -0.5 * scale)
    ctx.quadraticCurveTo(6 * scale, 2.2 * scale, 0, 1.4 * scale)
    ctx.quadraticCurveTo(-6 * scale, 2.2 * scale, -13 * scale, -0.5 * scale)
    ctx.closePath()
  }

  traceBush()
  // Deep pine-teal base
  ctx.fillStyle = '#1f3f47'
  ctx.fill()

  // Clipped 3-tone foliage lobes
  ctx.save()
  ctx.clip()
  ctx.fillStyle = '#2e5d64'
  ctx.beginPath()
  ctx.arc(-5.5 * scale, -6.2 * scale, 7.2 * scale, 0, Math.PI * 2)
  ctx.arc(4.2 * scale, -5.8 * scale, 6.8 * scale, 0, Math.PI * 2)
  ctx.arc(0, -9.5 * scale, 7.5 * scale, 0, Math.PI * 2)
  ctx.fill()

  // Frost-sage needle highlights on top-left cluster
  ctx.fillStyle = '#5c9394'
  ctx.beginPath()
  ctx.arc(-5.2 * scale, -8.2 * scale, 4.4 * scale, 0, Math.PI * 2)
  ctx.arc(-0.5 * scale, -11.2 * scale, 4.2 * scale, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  traceBush()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.4
  ctx.lineJoin = 'round'
  ctx.stroke()

  // Asymmetric pillowy snow cap draped across the spruce crown
  const traceSnowCap = () => {
    ctx.beginPath()
    ctx.moveTo(-10.2 * scale, -7.8 * scale)
    ctx.bezierCurveTo(-8.5 * scale, -13.5 * scale, -3.5 * scale, -16.2 * scale, 0.5 * scale, -15.8 * scale)
    ctx.bezierCurveTo(5.5 * scale, -15.5 * scale, 9.8 * scale, -12.2 * scale, 10.2 * scale, -7.5 * scale)
    ctx.quadraticCurveTo(6.2 * scale, -5.2 * scale, 2.4 * scale, -7.2 * scale)
    ctx.quadraticCurveTo(-1.8 * scale, -4.6 * scale, -5.8 * scale, -7.0 * scale)
    ctx.quadraticCurveTo(-8.5 * scale, -5.4 * scale, -10.2 * scale, -7.8 * scale)
    ctx.closePath()
  }
  traceSnowCap()
  ctx.fillStyle = '#f8fdff'
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = '#c4ddec'
  ctx.fillRect(-12 * scale, -8.4 * scale, 24 * scale, 4.5 * scale)
  ctx.restore()
  traceSnowCap()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.15
  ctx.stroke()

  // Bright winter holly-berry clusters
  if (bush.berries) {
    const spots = [
      [-4.2, -4.8], [-2.0, -3.8], [3.6, -5.0], [5.4, -4.0]
    ]
    ctx.fillStyle = '#c45953'
    for (let i = 0; i < spots.length; i++) {
      ctx.beginPath()
      ctx.arc(spots[i][0] * scale, spots[i][1] * scale, 1.55 * scale, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#fff2eb'
    ctx.beginPath()
    ctx.arc(-4.6 * scale, -5.2 * scale, 0.55 * scale, 0, Math.PI * 2)
    ctx.arc(3.2 * scale, -5.4 * scale, 0.55 * scale, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

function drawWinterFern(ctx, fern, time) {
  const { x, y, scale, phase, berries } = fern
  const sway = Math.sin(time * 1.8 + phase) * 1.3 * scale

  ctx.save()
  ctx.translate(x, y)

  // Soft base snow cushion
  ctx.fillStyle = '#eef8fd'
  ctx.beginPath()
  ctx.ellipse(0, 1, 9.5 * scale, 3.2 * scale, 0, 0, Math.PI * 2)
  ctx.fill()

  // 6 graceful arching frosted winter fern / briar fronds with paired leaflets
  const fronds = [
    { dx: -13, dy: -6.5, cx: -7, cy: -10, color: '#2e5d64' },
    { dx: -8.5, dy: -13, cx: -5, cy: -12, color: '#457a7c' },
    { dx: -2.2, dy: -16, cx: -1, cy: -11, color: '#5c9394' },
    { dx: 3.5, dy: -15.5, cx: 2, cy: -11, color: '#5c9394' },
    { dx: 9.2, dy: -12.5, cx: 5.5, cy: -11.5, color: '#457a7c' },
    { dx: 13.2, dy: -6, cx: 7.5, cy: -9.5, color: '#2e5d64' }
  ]

  for (let i = 0; i < fronds.length; i++) {
    const f = fronds[i]
    const tx = f.dx * scale + sway * (0.35 + (i % 2) * 0.45)
    const ty = f.dy * scale
    const cpx = f.cx * scale
    const cpy = f.cy * scale

    // Crisp dark plum-brown ink stem
    ctx.strokeStyle = INK
    ctx.lineWidth = 2.2 * scale
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(cpx, cpy, tx, ty)
    ctx.stroke()

    ctx.strokeStyle = f.color
    ctx.lineWidth = 1.25 * scale
    ctx.stroke()

    // Paired delicate frosted leaflets along the mid-frond
    const mx = 0.5 * cpx + 0.25 * tx
    const my = 0.5 * cpy + 0.25 * ty
    ctx.fillStyle = f.color
    ctx.beginPath()
    ctx.ellipse(mx - 1.8 * scale, my - 0.5 * scale, 2.2 * scale, 1.0 * scale, -0.45, 0, Math.PI * 2)
    ctx.ellipse(mx + 1.8 * scale, my - 0.5 * scale, 2.2 * scale, 1.0 * scale, 0.45, 0, Math.PI * 2)
    ctx.fill()

    // Snow-dusted frost tip
    ctx.fillStyle = '#f6fcff'
    ctx.beginPath()
    ctx.arc(tx, ty, 1.45 * scale, 0, Math.PI * 2)
    ctx.fill()
  }

  if (berries) {
    ctx.fillStyle = '#c45953'
    ctx.beginPath()
    ctx.arc(-2.4 * scale, -4.6 * scale, 1.55 * scale, 0, Math.PI * 2)
    ctx.arc(0.4 * scale, -6.2 * scale, 1.4 * scale, 0, Math.PI * 2)
    ctx.arc(2.6 * scale, -4.8 * scale, 1.45 * scale, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff3ed'
    ctx.beginPath()
    ctx.arc(-2.8 * scale, -5.0 * scale, 0.5 * scale, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

function drawLampPost(ctx, l, time) {
  const flicker = 0.92 + Math.sin(time * 5.2 + l.phase) * 0.05 + Math.sin(time * 11.7 + l.phase * 2.1) * 0.03
  ctx.save()
  ctx.translate(l.x, l.y)

  // Fluted wrought-iron pedestal base + stepped plinth (~69px tall street lamp)
  ctx.fillStyle = '#3c2f41'
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.ellipse(0, 1.5, 8.2, 3.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#46374b'
  roundedRectPath(ctx, -4.5, -8, 9, 9, 1.6)
  ctx.fill()
  ctx.stroke()

  // Tall slender wrought-iron lamp post
  ctx.fillStyle = '#433548'
  ctx.fillRect(-2.4, -48, 4.8, 41)
  ctx.strokeRect(-2.4, -48, 4.8, 41)

  // Lower decorative ring & upper scrollwork cross-bar
  ctx.fillStyle = '#3a2d3d'
  ctx.fillRect(-4.2, -16, 8.4, 2.5)
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.9
  ctx.beginPath()
  ctx.moveTo(-8.5, -42)
  ctx.lineTo(8.5, -42)
  ctx.stroke()
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(-6.5, -40, 2.2, 0, Math.PI * 2)
  ctx.arc(6.5, -40, 2.2, 0, Math.PI * 2)
  ctx.stroke()

  // Glowing amber 4-pane lantern housing (-47.5 to -60)
  ctx.fillStyle = '#ffcf70'
  ctx.beginPath()
  ctx.moveTo(-6.5, -60)
  ctx.lineTo(6.5, -60)
  ctx.lineTo(4.8, -47.5)
  ctx.lineTo(-4.8, -47.5)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.45
  ctx.stroke()

  // Bright flickering flame core
  ctx.fillStyle = '#fff6d4'
  ctx.beginPath()
  ctx.ellipse(0, -53.8, 2.8 * flicker, 4.0 * flicker, 0, 0, Math.PI * 2)
  ctx.fill()

  // Crisp lantern vertical mullion
  ctx.strokeStyle = 'rgba(80, 55, 70, 0.55)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, -60)
  ctx.lineTo(0, -47.5)
  ctx.stroke()

  // Peaked wrought-iron lantern roof + finial spire (up to -69)
  ctx.fillStyle = '#3a2d3d'
  ctx.beginPath()
  ctx.moveTo(-8.8, -59.5)
  ctx.lineTo(0, -67.5)
  ctx.lineTo(8.8, -59.5)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.35
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(0, -67.5)
  ctx.lineTo(0, -70.5)
  ctx.stroke()

  // Snow tuft on lantern roof
  ctx.fillStyle = '#f7fcff'
  ctx.beginPath()
  ctx.moveTo(-6.6, -60.5)
  ctx.quadraticCurveTo(0, -67.6, 5.8, -60.8)
  ctx.quadraticCurveTo(0, -59.2, -6.6, -60.5)
  ctx.fill()

  // Subtle close halo (heavy luminous glow is handled by shader-vfx multi-pass FBO bloom)
  const haloR = 20 * flicker
  const halo = ctx.createRadialGradient(0, -54, 2, 0, -54, haloR)
  halo.addColorStop(0, `rgba(255, 232, 168, ${(0.2 * flicker).toFixed(3)})`)
  halo.addColorStop(0.55, `rgba(247, 174, 82, ${(0.06 * flicker).toFixed(3)})`)
  halo.addColorStop(1, 'rgba(247, 174, 82, 0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(0, -54, haloR, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawCourtyardBench(ctx, b) {
  ctx.save()
  ctx.translate(b.x, b.y)
  const hw = b.w * 0.5

  // Wrought-iron legs
  ctx.fillStyle = '#3a2d3d'
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.35
  ctx.fillRect(-hw + 3, -11, 3.8, 13)
  ctx.fillRect(hw - 6.8, -11, 3.8, 13)

  // Wooden backrest slats (human-sized park bench)
  ctx.fillStyle = '#654952'
  ctx.strokeStyle = INK
  roundedRectPath(ctx, -hw + 2, -21, b.w - 4, 9.5, 2)
  ctx.fill()
  ctx.stroke()

  // Wooden seat bench
  ctx.fillStyle = '#75565f'
  roundedRectPath(ctx, -hw, -11, b.w, 7.5, 2)
  ctx.fill()
  ctx.stroke()

  // Wrought-iron side armrests
  ctx.fillStyle = '#3a2d3d'
  ctx.fillRect(-hw, -15, 3.8, 13.5)
  ctx.fillRect(hw - 3.8, -15, 3.8, 13.5)

  // Sculpted snow pillows draped across backrest & seat
  ctx.fillStyle = '#f6fcff'
  ctx.beginPath()
  ctx.ellipse(-hw * 0.36, -20.5, hw * 0.42, 3.1, 0, 0, Math.PI * 2)
  ctx.ellipse(hw * 0.34, -20.2, hw * 0.38, 2.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.15
  ctx.stroke()

  ctx.fillStyle = '#eef8fd'
  ctx.beginPath()
  ctx.ellipse(-hw * 0.15, -8.5, hw * 0.45, 2.6, 0, 0, Math.PI * 2)
  ctx.ellipse(hw * 0.45, -8.2, hw * 0.25, 2.2, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawStoneBollard(ctx, bol) {
  ctx.save()
  ctx.translate(bol.x, bol.y)

  // Upright beveled stone post (~18px tall)
  ctx.fillStyle = '#6b8298'
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.45
  roundedRectPath(ctx, -5.6, -16.5, 11.2, 17.5, 2.4)
  ctx.fill()
  ctx.stroke()

  // Sunlit left stone highlight
  ctx.fillStyle = '#89a1b6'
  ctx.fillRect(-4.2, -14.8, 3.4, 14)

  // Rounded stone cap + snow tuft
  ctx.fillStyle = '#f7fcff'
  ctx.beginPath()
  ctx.ellipse(0, -17.2, 6.2, 3.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  ctx.restore()
}

function drawPerimeterIronFenceHorizontal(ctx, x0, x1, y, isSouth) {
  ctx.save()
  const h = isSouth ? 15 : 20
  const railYTop = y - h + 3
  const railYBot = y - 3

  // Low frosted stone curb under the fence
  ctx.fillStyle = '#6c8398'
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.3
  ctx.fillRect(x0, y - 4, x1 - x0, 5.5)
  ctx.strokeRect(x0, y - 4, x1 - x0, 5.5)

  // Horizontal wrought-iron rails
  ctx.strokeStyle = '#362a3a'
  ctx.lineWidth = 2.0
  ctx.beginPath()
  ctx.moveTo(x0, railYTop)
  ctx.lineTo(x1, railYTop)
  ctx.moveTo(x0, railYBot)
  ctx.lineTo(x1, railYBot)
  ctx.stroke()

  // Vertical iron pickets with spear finials
  ctx.lineWidth = 1.5
  const spacing = 12
  for (let px = x0 + 6; px <= x1 - 6; px += spacing) {
    ctx.beginPath()
    ctx.moveTo(px, y - 1)
    ctx.lineTo(px, y - h)
    ctx.stroke()
    ctx.fillStyle = '#4c384b'
    ctx.beginPath()
    ctx.moveTo(px, y - h - 2.6)
    ctx.lineTo(px + 1.9, y - h + 0.3)
    ctx.lineTo(px, y - h + 2.2)
    ctx.lineTo(px - 1.9, y - h + 0.3)
    ctx.closePath()
    ctx.fill()
  }

  // Snow dust resting on the top iron rail
  ctx.fillStyle = '#f5fbff'
  ctx.fillRect(x0 + 4, railYTop - 1.5, Math.max(0, x1 - x0 - 8), 2.2)

  // Chunky stone end piers with snow caps
  for (const px of [x0, x1 - 12]) {
    ctx.fillStyle = '#647b91'
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.4
    roundedRectPath(ctx, px, y - h - 1, 12, h + 3, 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f7fcff'
    roundedRectPath(ctx, px - 1.5, y - h - 3.5, 15, 4.5, 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}

function drawPerimeterIronGateHorizontal(ctx, cx, y, halfW, isSouth) {
  ctx.save()
  const h = isSouth ? 16 : 24
  const x0 = cx - halfW
  const x1 = cx + halfW

  // Arched wrought-iron gate crest
  ctx.strokeStyle = '#362a3a'
  ctx.lineWidth = 2.0
  ctx.beginPath()
  ctx.moveTo(x0 + 10, y - h + 3)
  ctx.quadraticCurveTo(cx, y - h - 7, x1 - 10, y - h + 3)
  ctx.moveTo(x0 + 10, y - 3)
  ctx.lineTo(x1 - 10, y - 3)
  ctx.stroke()

  // Center decorative scrollwork medallion
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(cx, y - h * 0.55, 5.5, 0, Math.PI * 2)
  ctx.stroke()

  // Gate pickets
  ctx.lineWidth = 1.4
  const count = 8
  for (let i = 1; i < count; i++) {
    const t = i / count
    const px = x0 + 10 + (x1 - x0 - 20) * t
    const archLift = Math.sin(t * Math.PI) * 5
    ctx.beginPath()
    ctx.moveTo(px, y - 1)
    ctx.lineTo(px, y - h - archLift + 2)
    ctx.stroke()
  }

  // Twin gatehouse stone piers
  for (const px of [x0 - 2, x1 - 12]) {
    ctx.fillStyle = '#687f95'
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.5
    roundedRectPath(ctx, px, y - h - 3, 14, h + 5, 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f7fcff'
    roundedRectPath(ctx, px - 1.5, y - h - 5.5, 17, 5, 2)
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}

function drawPerimeterIronFenceVertical(ctx, x, y0, y1, isRight) {
  ctx.save()
  const fx = isRight ? x - 8 : x
  // Low stone curb
  ctx.fillStyle = '#6c8398'
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.3
  ctx.fillRect(fx, y0, 8, y1 - y0)
  ctx.strokeRect(fx, y0, 8, y1 - y0)

  // Iron rail & pickets
  const railX = isRight ? x - 4 : x + 4
  ctx.strokeStyle = '#362a3a'
  ctx.lineWidth = 2.0
  ctx.beginPath()
  ctx.moveTo(railX, y0)
  ctx.lineTo(railX, y1)
  ctx.stroke()

  ctx.lineWidth = 1.5
  for (let py = y0 + 10; py <= y1 - 10; py += 14) {
    ctx.beginPath()
    ctx.moveTo(railX - 3, py)
    ctx.lineTo(railX + 3, py)
    ctx.stroke()
    ctx.fillStyle = '#f4fbff'
    ctx.fillRect(railX - 1.5, py - 2, 3, 2)
  }

  // Stone piers at ends
  for (const py of [y0, y1 - 12]) {
    ctx.fillStyle = '#647b91'
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.4
    roundedRectPath(ctx, fx - 1, py, 10, 12, 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f7fcff'
    ctx.fillRect(fx, py + 1, 8, 3.5)
  }

  ctx.restore()
}

// --- Courtyard Props & Perimeter Builder ---

function buildCourtyardProps(width, height, walls, rng) {
  const cx = width * 0.5
  const cy = height * 0.5
  const gateHalfW = 48
  const gateHalfH = 44

  // Soft snowbank drifts tucked strictly along the very outer perimeter edges
  const edgeDrifts = []
  for (let i = 0; i < 16; i++) {
    const side = i % 4
    if (side === 0) {
      edgeDrifts.push({ x: 56 + rng() * (width - 112), y: 12, rx: 24 + rng() * 26, ry: 5 + rng() * 4 })
    } else if (side === 1) {
      edgeDrifts.push({ x: 56 + rng() * (width - 112), y: height - 9, rx: 24 + rng() * 28, ry: 5 + rng() * 3.5 })
    } else if (side === 2) {
      edgeDrifts.push({ x: 10, y: 56 + rng() * (height - 112), rx: 5 + rng() * 4, ry: 20 + rng() * 24 })
    } else {
      edgeDrifts.push({ x: width - 10, y: 56 + rng() * (height - 112), rx: 5 + rng() * 4, ry: 20 + rng() * 24 })
    }
  }

  // Upright snow-laden pine trees framing corners, perimeter fences, and safe wall alcoves (~72-108px stately height)
  const pineTrees = [
    // NW corner cluster
    { x: 20, y: 38, scale: 1.28, tiers: 4, phase: rng() * 6, lean: 0.3 },
    { x: 58, y: 20, scale: 1.08, tiers: 3, phase: rng() * 6, lean: -0.2 },
    { x: 14, y: 84, scale: 1.04, tiers: 3, phase: rng() * 6, lean: 0.4 },
    // NE corner cluster
    { x: width - 20, y: 38, scale: 1.28, tiers: 4, phase: rng() * 6, lean: -0.3 },
    { x: width - 58, y: 20, scale: 1.08, tiers: 3, phase: rng() * 6, lean: 0.2 },
    { x: width - 14, y: 84, scale: 1.04, tiers: 3, phase: rng() * 6, lean: -0.4 },
    // SW corner cluster
    { x: 20, y: height - 8, scale: 1.22, tiers: 4, phase: rng() * 6, lean: 0.25 },
    { x: 58, y: height - 2, scale: 1.04, tiers: 3, phase: rng() * 6, lean: -0.2 },
    { x: 14, y: height - 60, scale: 1.0, tiers: 3, phase: rng() * 6, lean: 0.3 },
    // SE corner cluster
    { x: width - 20, y: height - 8, scale: 1.22, tiers: 4, phase: rng() * 6, lean: -0.25 },
    { x: width - 58, y: height - 2, scale: 1.04, tiers: 3, phase: rng() * 6, lean: 0.2 },
    { x: width - 14, y: height - 60, scale: 1.0, tiers: 3, phase: rng() * 6, lean: -0.3 },
    // North fence pines
    { x: 144, y: 20, scale: 1.12, tiers: 3, phase: rng() * 6, lean: 0.15 },
    { x: 326, y: 19, scale: 1.2, tiers: 4, phase: rng() * 6, lean: -0.15 },
    { x: 634, y: 19, scale: 1.2, tiers: 4, phase: rng() * 6, lean: 0.15 },
    { x: 816, y: 20, scale: 1.12, tiers: 3, phase: rng() * 6, lean: -0.15 },
    // West & East side pines
    { x: 14, y: 168, scale: 1.1, tiers: 3, phase: rng() * 6, lean: 0.3 },
    { x: 14, y: 372, scale: 1.1, tiers: 3, phase: rng() * 6, lean: 0.25 },
    { x: width - 14, y: 168, scale: 1.1, tiers: 3, phase: rng() * 6, lean: -0.3 },
    { x: width - 14, y: 372, scale: 1.1, tiers: 3, phase: rng() * 6, lean: -0.25 },
    // South fence accent pines
    { x: 146, y: height - 3, scale: 1.02, tiers: 3, phase: rng() * 6, lean: 0.1 },
    { x: 814, y: height - 3, scale: 1.02, tiers: 3, phase: rng() * 6, lean: -0.1 }
  ]

  // Waist-high (~20-28px) evergreen bushes flanking fences, benches, and wall bases
  const bushes = [
    { x: 178, y: 20, scale: 1.16, berries: true },
    { x: 288, y: 20, scale: 1.08, berries: false },
    { x: 672, y: 20, scale: 1.08, berries: true },
    { x: 782, y: 20, scale: 1.16, berries: false },
    { x: 178, y: height - 6, scale: 1.1, berries: true },
    { x: 782, y: height - 6, scale: 1.1, berries: false },
    { x: 16, y: 212, scale: 1.08, berries: true },
    { x: width - 16, y: 328, scale: 1.08, berries: false }
  ]

  // Place compact pine saplings / bushes nestled snugly on wall corners + open interior groves
  const ferns = []
  const interiorGroves = []

  const nearAnyWall = (px, py, pad) => {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]
      if (px >= w.x - pad && px <= w.x + w.w + pad && py >= w.y - pad && py <= w.y + w.h + pad) {
        return true
      }
    }
    return false
  }

  const countNearbyWalls = (px, py, pad) => {
    let n = 0
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]
      if (px >= w.x - pad && px <= w.x + w.w + pad && py >= w.y - pad && py <= w.y + w.h + pad) n++
    }
    return n
  }

  const nearOtherGrove = (px, py, minDist) => {
    for (let i = 0; i < interiorGroves.length; i++) {
      if (Math.hypot(px - interiorGroves[i].x, py - interiorGroves[i].y) < minDist) return true
    }
    return false
  }

  // Tier A: Wall-adjacent groves (tucked cleanly beside wall ends/alcoves, never clogging doorways)
  for (let i = 0; i < walls.length && interiorGroves.length < 4; i++) {
    const w = walls[i]
    const candidates = w.w >= w.h
      ? [
          { x: w.x + 14, y: w.y + 4 },
          { x: w.x + w.w - 14, y: w.y + 4 },
          { x: w.x - 10, y: w.y + w.h * 0.6 },
          { x: w.x + w.w + 10, y: w.y + w.h * 0.6 }
        ]
      : [
          { x: w.x + w.w * 0.5, y: w.y + 6 },
          { x: w.x - 12, y: w.y + w.h * 0.5 },
          { x: w.x + w.w + 12, y: w.y + w.h * 0.5 }
        ]
    for (const c of candidates) {
      if (c.x < 68 || c.x > width - 68 || c.y < 58 || c.y > height - 58) continue
      if (Math.hypot(c.x - cx, c.y - cy) < 124) continue
      if (countNearbyWalls(c.x, c.y, 22) > 1) continue
      if (nearOtherGrove(c.x, c.y, 138)) continue
      const scale = 0.98 + rng() * 0.22
      pineTrees.push({
        x: c.x,
        y: c.y,
        scale,
        tiers: scale > 1.12 ? 4 : 3,
        phase: rng() * 6,
        lean: (rng() - 0.5) * 0.35,
        interior: true,
        _alpha: 1
      })
      // Companion waist-high bush + frosted fern right beside the tree trunk
      bushes.push({
        x: c.x + (rng() < 0.5 ? -18 : 18),
        y: c.y + 6,
        scale: 1.02 + rng() * 0.22,
        berries: rng() < 0.55
      })
      ferns.push({
        x: c.x + (rng() < 0.5 ? 16 : -16),
        y: c.y + 8,
        scale: 1.12 + rng() * 0.24,
        phase: rng() * 6,
        berries: rng() < 0.45
      })
      interiorGroves.push({ x: c.x, y: c.y })
      break
    }
  }

  // Tier B: Open-courtyard interior pine groves across the 4 quadrants (generous clearance from center spawn & walls)
  const quadrants = [
    [78, cx - 108, 68, cy - 70],
    [cx + 108, width - 78, 68, cy - 70],
    [78, cx - 108, cy + 70, height - 68],
    [cx + 108, width - 78, cy + 70, height - 68]
  ]
  for (let q = 0; q < quadrants.length; q++) {
    const [x0, x1, y0, y1] = quadrants[q]
    for (let attempt = 0; attempt < 24; attempt++) {
      const tx = x0 + rng() * Math.max(10, x1 - x0)
      const ty = y0 + rng() * Math.max(10, y1 - y0)
      if (Math.hypot(tx - cx, ty - cy) < 128) continue
      if (nearAnyWall(tx, ty, 36)) continue
      if (nearOtherGrove(tx, ty, 146)) continue

      const scale = 1.06 + rng() * 0.26
      pineTrees.push({
        x: tx,
        y: ty,
        scale,
        tiers: scale > 1.18 ? 4 : 3,
        phase: rng() * 6,
        lean: (rng() - 0.5) * 0.3,
        interior: true,
        _alpha: 1
      })
      bushes.push({
        x: tx + (rng() < 0.5 ? -20 : 20),
        y: ty + 7,
        scale: 1.06 + rng() * 0.24,
        berries: rng() < 0.6
      })
      ferns.push({
        x: tx + (rng() < 0.5 ? 18 : -18),
        y: ty + 9,
        scale: 1.15 + rng() * 0.24,
        phase: rng() * 6,
        berries: rng() < 0.5
      })
      interiorGroves.push({ x: tx, y: ty })
      break
    }
  }

  // Tier C: Scattered waist-high winter briar/fern tufts & snow-dusted bushes inside the courtyard
  for (let attempt = 0; attempt < 40 && ferns.length < 14; attempt++) {
    const fx = 58 + rng() * (width - 116)
    const fy = 54 + rng() * (height - 108)
    if (Math.hypot(fx - cx, fy - cy) < 124) continue
    if (nearAnyWall(fx, fy, 20)) continue
    if (nearOtherGrove(fx, fy, 50)) continue
    if (rng() < 0.65) {
      ferns.push({
        x: fx,
        y: fy,
        scale: 1.08 + rng() * 0.28,
        phase: rng() * 6,
        berries: rng() < 0.45
      })
    } else {
      bushes.push({
        x: fx,
        y: fy,
        scale: 1.0 + rng() * 0.22,
        berries: rng() < 0.5
      })
    }
    interiorGroves.push({ x: fx, y: fy })
  }

  // Tall glowing wrought-iron lamp posts (4 corners + 2 flanking North gate = 6 total)
  const lampPosts = [
    { x: 36, y: 40, corner: 'tl', phase: rng() * Math.PI * 2 },
    { x: width - 36, y: 40, corner: 'tr', phase: rng() * Math.PI * 2 },
    { x: 36, y: height - 16, corner: 'bl', phase: rng() * Math.PI * 2 },
    { x: width - 36, y: height - 16, corner: 'br', phase: rng() * Math.PI * 2 },
    { x: cx - gateHalfW - 22, y: 24, corner: 'n', phase: rng() * Math.PI * 2 },
    { x: cx + gateHalfW + 22, y: 24, corner: 'n', phase: rng() * Math.PI * 2 }
  ]

  // Human-sized (~46px wide) snow-draped wooden courtyard benches along North & South fences
  const benches = [
    { x: 232, y: 24, w: 46 },
    { x: 728, y: 24, w: 46 },
    { x: 232, y: height - 4, w: 46 },
    { x: 728, y: height - 4, w: 46 }
  ]

  // Upright stone bollards flanking the N/S/E/W archway gates
  const bollards = [
    { x: cx - gateHalfW - 8, y: 22 },
    { x: cx + gateHalfW + 8, y: 22 },
    { x: cx - gateHalfW - 8, y: height - 8 },
    { x: cx + gateHalfW + 8, y: height - 8 },
    { x: 16, y: cy - gateHalfH - 8 },
    { x: 16, y: cy + gateHalfH + 8 },
    { x: width - 16, y: cy - gateHalfH - 8 },
    { x: width - 16, y: cy + gateHalfH + 8 }
  ]

  // Perimeter wrought-iron fence segments (drawn with proper Y-sort!)
  const northFences = [
    { x0: 66, x1: cx - gateHalfW - 4, y: 15, isSouth: false },
    { x0: cx + gateHalfW + 4, x1: width - 66, y: 15, isSouth: false }
  ]
  const southFences = [
    { x0: 66, x1: cx - gateHalfW - 4, y: height - 2, isSouth: true },
    { x0: cx + gateHalfW + 4, x1: width - 66, y: height - 2, isSouth: true }
  ]
  const sideFences = [
    { x: 0, y0: 84, y1: cy - gateHalfH - 4, isRight: false },
    { x: 0, y0: cy + gateHalfH + 4, y1: height - 68, isRight: false },
    { x: width, y0: 84, y1: cy - gateHalfH - 4, isRight: true },
    { x: width, y0: cy + gateHalfH + 4, y1: height - 68, isRight: true }
  ]

  return {
    cx,
    cy,
    gateHalfW,
    gateHalfH,
    edgeDrifts,
    pineTrees,
    bushes,
    ferns,
    lampPosts,
    benches,
    bollards,
    northFences,
    southFences,
    sideFences
  }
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
        swayAmp: (layer === 0 ? 6 : layer === 1 ? 15 : 22) * (0.5 + rng() * 0.8),
        swayFreq: 0.8 + rng() * 1.4,
        phase: rng() * Math.PI * 2,
        rot: rng() * Math.PI * 2,
        spin: (rng() - 0.5) * (layer === 1 ? 1.8 : 0.9),
        spriteIdx: Math.floor(rng() * 4),
        bokehIdx: rng() < 0.55 ? 0 : 1,
        alpha: layer === 0 ? 0.42 + rng() * 0.24 : layer === 1 ? 0.72 + rng() * 0.24 : 0.46 + rng() * 0.28,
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
    const detail = buildWallDetail(w, walls, safeRng)
    wallDetails.set(w, detail)
    wallDetailsByKey.set(wallKey(w), detail)
  }

  const braziers = assignWallBraziers(walls, wallDetails, safeRng)
  const propsData = buildCourtyardProps(width, height, walls, safeRng)
  const snowLayers = buildSnowLayers(width, height, safeRng, weatherId)

  // Pre-allocated light array for zero-GC getEnvironmentLights(env)
  const lightEntries = []
  for (const l of propsData.lampPosts) {
    lightEntries.push({
      x: l.x,
      y: l.y - 54,
      radius: l.corner === 'n' ? 108 : 128,
      color: [1.0, 0.76, 0.38],
      intensity: l.corner === 'n' ? 0.82 : 0.92,
      _baseRadius: l.corner === 'n' ? 102 : 122,
      _baseIntensity: l.corner === 'n' ? 0.82 : 0.92,
      _phase: l.phase,
      _speed: 5.2
    })
  }
  for (const b of braziers) {
    lightEntries.push({
      x: b.x,
      y: b.y,
      radius: 96,
      color: [1.0, 0.64, 0.28],
      intensity: 0.85,
      _baseRadius: 96,
      _baseIntensity: 0.85,
      _phase: b.phase,
      _speed: 7.4
    })
  }

  const env = {
    width,
    height,
    weatherId,
    time: 0,
    windPhase: safeRng() * Math.PI * 2,
    rng: safeRng,
    wallDetails,
    wallDetailsByKey,
    braziers,
    propsData,
    snowLayers,
    particles: [],
    focusPoints: [],
    _lights: lightEntries,
    _renderProps: []
  }

  // Pre-build Y-sortable prop draw entries for getEnvironmentProps(env)
  const rp = env._renderProps
  for (const f of propsData.northFences) {
    rp.push({ sortY: f.y, draw: (ctx) => drawPerimeterIronFenceHorizontal(ctx, f.x0, f.x1, f.y, false) })
  }
  rp.push({
    sortY: 16,
    draw: (ctx) => drawPerimeterIronGateHorizontal(ctx, propsData.cx, 15, propsData.gateHalfW, false)
  })
  for (const f of propsData.southFences) {
    rp.push({ sortY: height + 4, draw: (ctx) => drawPerimeterIronFenceHorizontal(ctx, f.x0, f.x1, f.y, true) })
  }
  rp.push({
    sortY: height + 5,
    draw: (ctx) => drawPerimeterIronGateHorizontal(ctx, propsData.cx, height - 2, propsData.gateHalfW, true)
  })
  for (const b of propsData.benches) {
    rp.push({ sortY: b.y, draw: (ctx) => drawCourtyardBench(ctx, b) })
  }
  for (const bol of propsData.bollards) {
    rp.push({ sortY: bol.y, draw: (ctx) => drawStoneBollard(ctx, bol) })
  }
  for (const fern of propsData.ferns) {
    rp.push({ sortY: fern.y, draw: (ctx) => drawWinterFern(ctx, fern, env.time) })
  }
  for (const bush of propsData.bushes) {
    rp.push({ sortY: bush.y, draw: (ctx) => drawEvergreenBush(ctx, bush) })
  }
  for (const tree of propsData.pineTrees) {
    rp.push({ sortY: tree.y, draw: (ctx, focusPoints) => drawPineTree(ctx, tree, env.time, focusPoints) })
  }
  for (const lamp of propsData.lampPosts) {
    rp.push({ sortY: lamp.y, draw: (ctx) => drawLampPost(ctx, lamp, env.time) })
  }

  return env
}

/**
 * Update actor focus positions (Candle Girl + enemies) so tall interior pine canopies
 * smoothly fade to ~0.52 alpha when an actor walks directly behind them.
 * @param {object} env
 * @param {Array<{x:number, y:number}>} points
 */
export function setEnvironmentFocusPoints(env, points) {
  if (!env) return
  env.focusPoints = Array.isArray(points) ? points : []
}

function getWallDetail(w, env) {
  if (env) {
    const direct = env.wallDetails.get(w)
    if (direct) return direct
    const key = wallKey(w)
    const byKey = env.wallDetailsByKey.get(key)
    if (byKey) return byKey
    const created = buildWallDetail(w, [], env.rng || makeFallbackRng((w.x * 73 + w.y * 199) | 0))
    env.wallDetails.set(w, created)
    env.wallDetailsByKey.set(key, created)
    return created
  }
  return buildWallDetail(w, [], makeFallbackRng(((w.x * 73) ^ (w.y * 199) ^ (w.w * 31)) | 0))
}

/**
 * Return upright 2.5D courtyard props (pine trees, wrought-iron fences/gates, lamp posts,
 * snow-draped benches, bollards, evergreen bushes) for Y-sorting with entities & walls.
 * @param {object} env
 * @returns {Array<{sortY:number, draw:(ctx:CanvasRenderingContext2D)=>void}>}
 */
export function getEnvironmentProps(env) {
  if (!env || !env._renderProps) return []
  return env._renderProps
}

/**
 * Return live flickering warm lights (iron lamp posts + wall-mounted braziers)
 * for GPU bloom & dynamic lighting in shader-vfx.js.
 * @param {object} env
 * @returns {Array<{x:number, y:number, radius:number, color:[number,number,number], intensity:number}>}
 */
export function getEnvironmentLights(env) {
  if (!env || !env._lights) return []
  const t = env.time || 0
  const lights = env._lights
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i]
    const flicker = 0.92 + Math.sin(t * l._speed + l._phase) * 0.055 + Math.sin(t * (l._speed * 2.17) + l._phase * 1.9) * 0.03
    l.radius = l._baseRadius * flicker
    l.intensity = l._baseIntensity * flicker
  }
  return lights
}

/**
 * Spawn crisp cel-shaded snow & impact particles with 2.5D gravity arc and ground settle.
 * @param {object} env
 * @param {number} x
 * @param {number} y
 * @param {number} [count=8]
 * @param {number} [speed=90]
 * @param {'roll'|'heavy_roll'|'shatter'|'heavy_shatter'|'step'|'slam'|'ember'} [kind='shatter']
 */
export function spawnSnowBurst(env, x, y, count = 8, speed = 90, kind = 'shatter') {
  if (!env || !env.particles) return
  const rng = env.rng || Math.random
  const list = env.particles
  const n = Math.max(1, Math.min(48, Math.round(count)))

  for (let i = 0; i < n; i++) {
    if (list.length >= MAX_PARTICLES) {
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
    } else if (kind === 'heavy_roll') {
      const r = rng()
      const sub = r < 0.46 ? 'chunk' : r < 0.82 ? 'puff' : 'shard'
      list.push({
        kind: sub,
        x: x + (rng() - 0.5) * 16,
        y: y + (rng() - 0.5) * 12,
        z: 3 + rng() * 6,
        vx: Math.cos(angle) * spd * (sub === 'puff' ? 0.62 : 0.88),
        vy: Math.sin(angle) * spd * (sub === 'puff' ? 0.52 : 0.72),
        vz: sub === 'puff' ? 28 + rng() * 38 : 48 + rng() * 58,
        gravity: sub === 'puff' ? 115 : 220,
        size: sub === 'puff' ? 3.8 + rng() * 3.6 : sub === 'chunk' ? 2.8 + rng() * 2.4 : 2.1 + rng() * 1.6,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 12,
        age: 0,
        life: sub === 'puff' ? 0.36 + rng() * 0.24 : 0.42 + rng() * 0.28,
        settled: false,
        color: sub === 'shard' ? '#d8f6ff' : sub === 'chunk' ? '#ffffff' : '#e4f4fc'
      })
    } else if (kind === 'heavy_shatter') {
      const r = rng()
      const sub = r < 0.45 ? 'chunk' : r < 0.72 ? 'shard' : 'mist'
      list.push({
        kind: sub,
        x: x + (rng() - 0.5) * 18,
        y: y + (rng() - 0.5) * 14,
        z: sub === 'mist' ? 5 + rng() * 10 : 6 + rng() * 14,
        vx: Math.cos(angle) * spd * (sub === 'mist' ? 0.58 : 1.15),
        vy: Math.sin(angle) * spd * (sub === 'mist' ? 0.46 : 0.92),
        vz: sub === 'mist' ? 18 + rng() * 26 : 82 + rng() * 104,
        gravity: sub === 'mist' ? 32 : 285,
        size: sub === 'mist' ? 6.5 + rng() * 6.0 : sub === 'chunk' ? 3.8 + rng() * 3.6 : 3.2 + rng() * 2.6,
        rot: rng() * Math.PI * 2,
        vrot: (rng() - 0.5) * 14,
        age: 0,
        life: sub === 'mist' ? 0.68 + rng() * 0.42 : 0.62 + rng() * 0.4,
        settled: false,
        color: sub === 'shard' ? '#d6f5ff' : sub === 'mist' ? '#dff2fc' : '#ffffff'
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
 * Update falling snow layers, lantern/brazier flicker, and dynamic snow/impact particles.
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
    } else if (p.kind === 'mist') {
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z = Math.max(0, p.z + p.vz * dt)
      p.vz = Math.max(-10, p.vz - p.gravity * dt)
      p.vx *= Math.max(0, 1 - dt * 2.6)
      p.vy *= Math.max(0, 1 - dt * 2.6)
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

  // Smoothly update canopy fade alpha for interior pine trees based on focusPoints
  if (env.propsData && env.propsData.pineTrees) {
    const trees = env.propsData.pineTrees
    const fp = env.focusPoints
    const blend = Math.min(1, dt * 10)
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i]
      if (!tr.interior) continue
      const target = isActorBehindTreeCanopy(tr, fp) ? 0.52 : 1.0
      tr._alpha += (target - tr._alpha) * blend
    }
  }
}

/**
 * Draw clean snow-border snowbanks, West/East wrought-iron side fences, cast shadows for
 * upright courtyard props, and warm flickering floor light pools beneath lamps & braziers.
 * Keeps the entire playable floor cleanly snow-covered (zero flat floor patterns).
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} env
 */
export function drawEnvironmentBackdrop(ctx, env) {
  if (!env) return
  const { propsData, braziers, time } = env

  ctx.save()

  // 1. Soft perimeter snowbank drifts tucked along the courtyard edges
  ctx.fillStyle = '#edf7fc'
  for (const d of propsData.edgeDrifts) {
    ctx.beginPath()
    ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // 2. West & East wrought-iron side fences
  for (const sf of propsData.sideFences) {
    drawPerimeterIronFenceVertical(ctx, sf.x, sf.y0, sf.y1, sf.isRight)
  }

  // 3. Soft SE-angled cast shadows on the snow for all upright courtyard props
  for (const t of propsData.pineTrees) {
    drawPropShadow(ctx, t.x, t.y, 24 * t.scale, 10 * t.scale, 16 * t.scale, 6 * t.scale)
  }
  for (const b of propsData.bushes) {
    drawPropShadow(ctx, b.x, b.y, 13 * b.scale, 5.8 * b.scale, 7 * b.scale, 3.5 * b.scale)
  }
  for (const f of propsData.ferns) {
    drawPropShadow(ctx, f.x, f.y, 9.5 * f.scale, 4.2 * f.scale, 5 * f.scale, 2.5 * f.scale)
  }
  for (const l of propsData.lampPosts) {
    drawPropShadow(ctx, l.x, l.y, 16, 6.2, 16, 6)
  }
  for (const bench of propsData.benches) {
    drawPropShadow(ctx, bench.x, bench.y, bench.w * 0.5, 6.2, 6, 4.5)
  }
  for (const bol of propsData.bollards) {
    drawPropShadow(ctx, bol.x, bol.y, 7.5, 4.2, 6.5, 3.5)
  }

  // 4. Delicate warm-snow bounce tint beneath wrought-iron lamp posts (main glow handled by FBO bloom)
  for (const l of propsData.lampPosts) {
    const flicker = 0.92 + Math.sin(time * 5.2 + l.phase) * 0.05 + Math.sin(time * 11.7 + l.phase * 2.1) * 0.03
    const radius = (l.corner === 'n' ? 56 : 70) * flicker
    const gx = l.x
    const gy = l.y + 4
    const grad = ctx.createRadialGradient(gx, gy, 4, gx, gy, radius)
    grad.addColorStop(0, `rgba(255, 228, 178, ${(0.11 * flicker).toFixed(3)})`)
    grad.addColorStop(0.5, `rgba(248, 188, 114, ${(0.045 * flicker).toFixed(3)})`)
    grad.addColorStop(1, 'rgba(248, 188, 114, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.ellipse(gx, gy, radius, radius * 0.78, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  // 5. Delicate warm-snow bounce tint beneath wall-mounted braziers
  if (braziers && braziers.length > 0) {
    for (const b of braziers) {
      const flicker = 0.91 + Math.sin(time * 7.4 + b.phase) * 0.055 + Math.sin(time * 15.8 + b.phase * 1.9) * 0.03
      const radius = 50 * flicker
      const grad = ctx.createRadialGradient(b.x, b.groundY, 3, b.x, b.groundY, radius)
      grad.addColorStop(0, `rgba(255, 222, 164, ${(0.095 * flicker).toFixed(3)})`)
      grad.addColorStop(0.52, `rgba(246, 172, 96, ${(0.038 * flicker).toFixed(3)})`)
      grad.addColorStop(1, 'rgba(246, 172, 96, 0)')
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.ellipse(b.x, b.groundY, radius, radius * 0.72, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.restore()
}

/**
 * Draw delicate warm-snow bounce tint beneath Candle Girl (kept subtle so shader-vfx FBO bloom shines).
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
  const radius = (38 + 34 * hpRatio) * flicker
  const gx = playerPos.x
  const gy = playerPos.y + 10

  ctx.save()
  const grad = ctx.createRadialGradient(gx, gy, 3, gx, gy, radius)
  const coreAlpha = (0.065 + 0.045 * hpRatio) * flicker
  const midAlpha = (0.028 + 0.024 * hpRatio) * flicker
  grad.addColorStop(0, `rgba(255, 236, 194, ${coreAlpha.toFixed(3)})`)
  grad.addColorStop(0.5, `rgba(250, 196, 126, ${midAlpha.toFixed(3)})`)
  grad.addColorStop(1, 'rgba(245, 176, 102, 0)')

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
  const dx = 12
  const dy = 13

  ctx.save()
  ctx.fillStyle = 'rgba(72, 102, 130, 0.22)'
  ctx.beginPath()
  ctx.moveTo(w.x + 2, w.y + w.h)
  ctx.lineTo(w.x + w.w, w.y + 2)
  ctx.lineTo(w.x + w.w + dx, w.y + dy)
  ctx.lineTo(w.x + w.w + dx, w.y + w.h + dy)
  ctx.lineTo(w.x + dx, w.y + w.h + dy)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = 'rgba(54, 72, 98, 0.17)'
  roundedRectPath(ctx, w.x - 1, w.y + w.h - 2, w.w + 5, 7, 3)
  ctx.fill()
  ctx.restore()
}

function drawWallBrazier(ctx, x, y, phase, time) {
  const flicker = 0.9 + Math.sin(time * 7.4 + phase) * 0.06 + Math.sin(time * 15.8 + phase * 1.9) * 0.04
  const sway = Math.sin(time * 9.5 + phase) * 0.9

  ctx.save()
  ctx.translate(x, y)

  const haloR = 13 * flicker
  const halo = ctx.createRadialGradient(0, -7, 1, 0, -7, haloR)
  halo.addColorStop(0, `rgba(255, 224, 150, ${(0.2 * flicker).toFixed(3)})`)
  halo.addColorStop(0.55, `rgba(246, 158, 72, ${(0.06 * flicker).toFixed(3)})`)
  halo.addColorStop(1, 'rgba(246, 158, 72, 0)')
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(0, -7, haloR, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#3a2d3d'
  ctx.strokeStyle = INK_DEEP
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(-5.5, -4)
  ctx.lineTo(5.5, -4)
  ctx.lineTo(3.6, 0.5)
  ctx.lineTo(-3.6, 0.5)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#f28b38'
  ctx.beginPath()
  ctx.ellipse(0, -4, 4.2, 1.8, 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#ffbc54'
  ctx.beginPath()
  ctx.moveTo(-3.4, -4.2)
  ctx.quadraticCurveTo(-3.6, -9.5, sway, -12.5 * flicker)
  ctx.quadraticCurveTo(3.6, -9.5, 3.4, -4.2)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#fff5d1'
  ctx.beginPath()
  ctx.moveTo(-1.7, -4.4)
  ctx.quadraticCurveTo(-1.8, -7.8, sway * 0.6, -9.6 * flicker)
  ctx.quadraticCurveTo(1.8, -7.8, 1.7, -4.4)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

function drawWallPillar(ctx, p, time) {
  ctx.save()
  const pw = 13
  const ph = 14
  const px = p.x - pw * 0.5
  const py = p.y - 5

  ctx.fillStyle = '#6f879e'
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.4
  roundedRectPath(ctx, px, py, pw, ph, 2)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#89a1b6'
  roundedRectPath(ctx, px - 1.5, py - 2, pw + 3, 4.5, 1.5)
  ctx.fill()
  ctx.stroke()

  if (p.hasBrazier) {
    drawWallBrazier(ctx, p.x, py - 1.5, p.brazierPhase, time)
  } else {
    ctx.fillStyle = '#7e96ac'
    ctx.beginPath()
    ctx.arc(p.x, py - 4.5, 3.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f8fdff'
    ctx.beginPath()
    ctx.arc(p.x - 0.5, py - 5.5, 2.2, Math.PI, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

/**
 * Draw 2.5D extruded winter stone wall with masonry joints, architectural end-pillars,
 * wrought-iron fence rails, wall-mounted braziers, frosted base snowbanks & evergreen tufts,
 * thick overhanging sculpted snow-pillow cap, and hanging icicles.
 * Designed to be Y-sorted with entities by bottom edge `w.y + w.h`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number, y:number, w:number, h:number}} w
 * @param {object} [env]
 */
export function drawWallBody(ctx, w, env) {
  if (!w) return
  const d = getWallDetail(w, env)
  const time = env ? env.time : 0
  const { extrude, faceY, topY, stones, lipScallops, icicles, basePuffs, baseTufts, topDimples, pillars, fence, timberTrim } = d

  ctx.save()

  // 1. Extruded front stone masonry face
  ctx.fillStyle = '#5e758c'
  ctx.fillRect(w.x, faceY, w.w, extrude)

  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(80, 55, 70, 0.65)'
  for (const s of stones) {
    ctx.fillStyle = s.color
    ctx.fillRect(s.x, s.y, s.w, s.h)
    ctx.fillStyle = 'rgba(222, 240, 250, 0.22)'
    ctx.fillRect(s.x + 0.5, s.y + 0.5, Math.max(0, s.w - 1.5), 1.5)
    if (s.shade) {
      ctx.fillStyle = 'rgba(39, 29, 48, 0.14)'
      ctx.fillRect(s.x, s.y + s.h - 2, s.w, 2)
    }
    ctx.strokeRect(s.x, s.y, s.w, s.h)
  }

  if (timberTrim) {
    ctx.fillStyle = '#624853'
    ctx.fillRect(w.x + 2, faceY + 2, w.w - 4, 3.2)
    ctx.strokeStyle = INK
    ctx.lineWidth = 0.9
    ctx.strokeRect(w.x + 2, faceY + 2, w.w - 4, 3.2)
  }

  ctx.fillStyle = 'rgba(39, 29, 48, 0.28)'
  ctx.fillRect(w.x, faceY, w.w, 3.5)

  ctx.strokeStyle = INK
  ctx.lineWidth = 1.6
  ctx.strokeRect(w.x, faceY, w.w, extrude)

  // 2. Frosted lower snowbank hugging the ground seam + evergreen tufts & frost crystals
  ctx.fillStyle = '#e7f4fb'
  for (const p of basePuffs) {
    ctx.beginPath()
    ctx.ellipse(p.x, w.y + w.h + 0.8, p.rx, p.ry, 0, Math.PI, Math.PI * 2)
    ctx.fill()
  }

  for (const tuft of baseTufts) {
    if (tuft.kind === 'evergreen') {
      ctx.fillStyle = '#3d6363'
      ctx.strokeStyle = INK
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(tuft.x - tuft.size, tuft.y + 1)
      ctx.lineTo(tuft.x - tuft.size * 0.35, tuft.y - tuft.size * 0.85)
      ctx.lineTo(tuft.x, tuft.y - tuft.size * 0.25)
      ctx.lineTo(tuft.x + tuft.size * 0.35, tuft.y - tuft.size * 0.95)
      ctx.lineTo(tuft.x + tuft.size, tuft.y + 1)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#f5fbff'
      ctx.beginPath()
      ctx.arc(tuft.x, tuft.y - tuft.size * 0.45, tuft.size * 0.3, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.fillStyle = '#ccf0ff'
      ctx.strokeStyle = INK
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.moveTo(tuft.x - 2.6, tuft.y + 1)
      ctx.lineTo(tuft.x - 1, tuft.y - tuft.size)
      ctx.lineTo(tuft.x + 1.2, tuft.y + 1)
      ctx.moveTo(tuft.x + 0.5, tuft.y + 1)
      ctx.lineTo(tuft.x + 3.2, tuft.y - tuft.size * 0.72)
      ctx.lineTo(tuft.x + 4.4, tuft.y + 1)
      ctx.fill()
      ctx.stroke()
    }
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
  ctx.fillStyle = '#eef8fd'
  ctx.fill()

  ctx.save()
  ctx.clip()

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(capX, capY, capW - 3, Math.max(4, capH * 0.56))

  ctx.fillStyle = '#c5ddec'
  ctx.fillRect(capX, capY + capH - 5.5, capW, 12)
  ctx.fillStyle = '#d6e9f4'
  ctx.fillRect(capX + capW - 4.5, capY, 6, capH)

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

  traceSnowCap()
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.65
  ctx.lineJoin = 'round'
  ctx.stroke()

  // 4. Wrought-iron spiked fence rail along the top ridge of horizontal walls
  if (fence) {
    ctx.strokeStyle = '#3a2d3d'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(fence.startX, fence.y - fence.height + 2.5)
    ctx.lineTo(fence.endX, fence.y - fence.height + 2.5)
    ctx.stroke()
    for (const px of fence.pickets) {
      ctx.beginPath()
      ctx.moveTo(px, fence.y + 1)
      ctx.lineTo(px, fence.y - fence.height)
      ctx.stroke()
      ctx.fillStyle = '#503746'
      ctx.beginPath()
      ctx.moveTo(px, fence.y - fence.height - 2.5)
      ctx.lineTo(px + 1.9, fence.y - fence.height + 0.2)
      ctx.lineTo(px, fence.y - fence.height + 2.2)
      ctx.lineTo(px - 1.9, fence.y - fence.height + 0.2)
      ctx.closePath()
      ctx.fill()
    }
  }

  // 5. Architectural corner stone pillars / finials / glowing braziers
  for (const p of pillars) {
    drawWallPillar(ctx, p, time)
  }

  // 6. Delicate hanging icicles along the front overhang lip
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
    } else if (p.kind === 'mist') {
      const r = p.size * (0.85 + t * 1.35)
      ctx.globalAlpha = clamp((1 - t) * 0.46, 0, 0.5)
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

// Pre-rendered offscreen crystalline snowflake & bokeh sprites for 60fps 3-tier snowfall
let _snowSpritesCache = null

function getSnowSprites() {
  if (_snowSpritesCache) return _snowSpritesCache
  if (typeof document === 'undefined') return null

  const crystals = []
  for (let variant = 0; variant < 4; variant++) {
    const size = 24
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const g = c.getContext('2d')
    if (!g) return null

    g.translate(size * 0.5, size * 0.5)
    g.strokeStyle = '#ffffff'
    g.fillStyle = '#ffffff'
    g.lineCap = 'round'

    const armLen = 8.6
    for (let a = 0; a < 6; a++) {
      g.save()
      g.rotate((a * Math.PI) / 3)

      // Primary 6-point crystal arm
      g.lineWidth = variant === 1 ? 1.55 : 1.35
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(0, -armLen)
      g.stroke()

      if (variant === 0) {
        // Classic dendrite with dual chevron branches
        g.lineWidth = 1.05
        g.beginPath()
        g.moveTo(0, -3.6); g.lineTo(-2.3, -5.6)
        g.moveTo(0, -3.6); g.lineTo(2.3, -5.6)
        g.moveTo(0, -6.2); g.lineTo(-1.8, -7.8)
        g.moveTo(0, -6.2); g.lineTo(1.8, -7.8)
        g.stroke()
      } else if (variant === 1) {
        // Starred hexagonal plate crystal
        g.lineWidth = 1.0
        g.beginPath()
        g.moveTo(0, -4.4); g.lineTo(3.8, -2.2)
        g.moveTo(0, -6.4); g.lineTo(-1.7, -8.0)
        g.moveTo(0, -6.4); g.lineTo(1.7, -8.0)
        g.stroke()
      } else if (variant === 2) {
        // Delicate fern-crystal with diamond tip
        g.lineWidth = 1.0
        g.beginPath()
        g.moveTo(0, -4.8); g.lineTo(-2.6, -6.8)
        g.moveTo(0, -4.8); g.lineTo(2.6, -6.8)
        g.stroke()
        g.beginPath()
        g.arc(0, -armLen, 1.15, 0, Math.PI * 2)
        g.fill()
      } else {
        // Prism star crystal
        g.lineWidth = 1.15
        g.beginPath()
        g.moveTo(0, -3.4); g.lineTo(-2.0, -5.0)
        g.moveTo(0, -3.4); g.lineTo(2.0, -5.0)
        g.stroke()
      }
      g.restore()
    }

    // Subtle icy center jewel
    g.fillStyle = '#dff5ff'
    g.beginPath()
    g.arc(0, 0, 1.8, 0, Math.PI * 2)
    g.fill()

    crystals.push(c)
  }

  // Soft radial-gradient foreground bokeh flake sprites
  const bokeh = []
  const bokehTints = [
    ['rgba(255, 255, 255, 0.92)', 'rgba(235, 248, 255, 0.45)', 'rgba(220, 242, 255, 0)'],
    ['rgba(246, 253, 255, 0.88)', 'rgba(198, 232, 250, 0.38)', 'rgba(186, 224, 248, 0)']
  ]
  for (let i = 0; i < bokehTints.length; i++) {
    const size = 32
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const g = c.getContext('2d')
    if (!g) return null
    const grad = g.createRadialGradient(16, 16, 1.5, 16, 16, 15)
    grad.addColorStop(0, bokehTints[i][0])
    grad.addColorStop(0.48, bokehTints[i][1])
    grad.addColorStop(1, bokehTints[i][2])
    g.fillStyle = grad
    g.beginPath()
    g.arc(16, 16, 15, 0, Math.PI * 2)
    g.fill()
    bokeh.push(c)
  }

  _snowSpritesCache = { crystals, bokeh }
  return _snowSpritesCache
}

function drawFallingSnow(ctx, env) {
  const preset = WEATHER_PRESETS[env.weatherId] || WEATHER_PRESETS.powderfall
  const gust = Math.sin(env.time * 0.72 + env.windPhase) * preset.windGust
  const windX = preset.windX + gust
  const sprites = getSnowSprites()

  ctx.save()
  ctx.lineCap = 'round'

  for (let layer = 0; layer < env.snowLayers.length; layer++) {
    const flakes = env.snowLayers[layer]
    const depthMult = layer === 0 ? 0.55 : layer === 1 ? 1.0 : 1.48
    const drawStreaks = preset.streak > 0.35 && layer >= 1

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i]
      let alpha = f.alpha
      if (preset.glint || layer === 1) {
        const spark = 0.78 + 0.22 * Math.sin(env.time * 5.2 + f.twinkle)
        alpha *= spark
      }
      ctx.globalAlpha = clamp(alpha, 0, 1)

      if (drawStreaks) {
        const dx = windX * depthMult * f.vxFactor * 0.048 * preset.streak
        const dy = f.vy * 0.048 * preset.streak
        ctx.strokeStyle = layer === 2 ? '#ffffff' : '#dceff9'
        ctx.lineWidth = f.r * 0.58
        ctx.beginPath()
        ctx.moveTo(f.x - dx, f.y - dy)
        ctx.lineTo(f.x + dx, f.y + dy)
        ctx.stroke()
      } else if (layer === 0) {
        // Tier 1 (Far): crisp distant powder motes
        ctx.fillStyle = '#e3f3fb'
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      } else if (layer === 1 && sprites) {
        // Tier 2 (Mid): spinning 6-point crystalline snowflake sprites
        const drawSize = f.r * 4.2
        const half = drawSize * 0.5
        ctx.save()
        ctx.translate(f.x, f.y)
        ctx.rotate(f.rot + env.time * f.spin)
        ctx.drawImage(sprites.crystals[f.spriteIdx & 3], -half, -half, drawSize, drawSize)
        ctx.restore()
      } else if (layer === 2 && sprites) {
        // Tier 3 (Foreground): soft out-of-focus radial bokeh snow flakes with gust wave
        const waveY = Math.sin(env.time * 2.2 + f.phase) * 2.2
        const drawSize = f.r * 4.8
        const half = drawSize * 0.5
        ctx.drawImage(sprites.bokeh[f.bokehIdx & 1], f.x - half, f.y + waveY - half, drawSize, drawSize)
      } else {
        // Headless fallback
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  ctx.restore()
}

function drawStorybookVignette(ctx, width, height) {
  ctx.save()

  const cx = width * 0.5
  const cy = height * 0.5
  const outerR = Math.hypot(cx, cy)
  const vig = ctx.createRadialGradient(cx, cy, outerR * 0.7, cx, cy, outerR * 1.03)
  vig.addColorStop(0, 'rgba(39, 29, 48, 0)')
  vig.addColorStop(0.76, 'rgba(54, 44, 68, 0.04)')
  vig.addColorStop(1, 'rgba(39, 29, 48, 0.18)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = 'rgba(254, 239, 228, 0.4)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(4, 4, width - 8, height - 8)

  ctx.strokeStyle = 'rgba(80, 55, 70, 0.36)'
  ctx.lineWidth = 1
  ctx.strokeRect(6.5, 6.5, width - 13, height - 13)

  ctx.restore()
}

/**
 * Draw foreground atmospheric layer: dynamic snow/impact particles, 3-layer parallax snow,
 * and delicate storybook paper vignette. (Upright corner pines, fences, benches, and lamp posts
 * are Y-sorted via getEnvironmentProps(env).)
 * Call after hazards and before boss bar.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} env
 */
export function drawEnvironmentForeground(ctx, env) {
  if (!env) return
  const { width, height } = env

  drawParticles(ctx, env)
  drawFallingSnow(ctx, env)
  drawStorybookVignette(ctx, width, height)
}
