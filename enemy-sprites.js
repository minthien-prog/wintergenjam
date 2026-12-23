import atlas from './assets/sprites/enemies/atlas.json'

const urls = import.meta.glob('./assets/sprites/enemies/*.png', {
  eager: true, query: '?url', import: 'default'
})

const sheets = {}
const octantNames = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right']
const DIRECTIONS_5ROW = {
  down: { row: 0, flipX: false },
  'down-right': { row: 1, flipX: false },
  right: { row: 2, flipX: false },
  'up-right': { row: 3, flipX: false },
  up: { row: 4, flipX: false },
  'up-left': { row: 3, flipX: true },
  left: { row: 2, flipX: true },
  'down-left': { row: 1, flipX: true }
}

export function getEnemySpriteCount() {
  return Object.keys(atlas).length
}

export async function loadEnemySprites(onItemDone) {
  await Promise.all(Object.entries(atlas).map(async ([id, spec]) => {
    const url = urls['./assets/sprites/enemies/' + spec.file]
    if (!url) {
      if (typeof onItemDone === 'function') onItemDone()
      return
    }
    const image = new Image()
    image.src = url
    try {
      await image.decode()
      sheets[id] = image
    } catch (error) {
      console.warn('Could not decode enemy atlas:', id, error)
    } finally {
      if (typeof onItemDone === 'function') onItemDone()
    }
  }))
}

function selectDirection(e, spec) {
  const fx = e.faceX ?? 1
  const fy = e.faceY ?? 0
  if ((spec.rows || 1) >= 5) {
    const octant = Math.round(Math.atan2(fy, fx) * 4 / Math.PI)
    const dir = octantNames[(octant + 8) % 8]
    return (spec.directions || DIRECTIONS_5ROW)[dir]
  }
  if (Math.abs(fx) >= 0.08) {
    e._lastFlipX = fx < 0
  }
  return { row: 0, flipX: e._lastFlipX ?? (fx < 0) }
}

function getWalkStepMs(e) {
  return e.boss ? 350 : 280
}

function selectColumn(e, spec) {
  const frames = spec.frames || { idle: [0], walk: [0, 1, 0, 2], windup: [3], attack: [4] }
  const state = e.animState || 'idle'
  if (state === 'attack') return frames.attack[0]
  if (state === 'windup') return frames.windup[0]
  if (state === 'walk') {
    const walk = frames.walk
    const stepMs = getWalkStepMs(e)
    return walk[Math.floor((e.animMs || 0) / stepMs) % walk.length]
  }
  return frames.idle[0]
}

export function drawEnemySprite(ctx, e, position) {
  const spec = atlas[e.type]
  const sheet = sheets[e.type]
  if (!spec || !sheet) return false

  const col = selectColumn(e, spec)
  const { row, flipX } = selectDirection(e, spec)
  const scale = spec.scale * (e.elite ? 1.16 : 1)
  const cell = spec.cells?.[row]?.[col]
  const sx = cell ? cell[0] : col * spec.frameWidth
  const sy = cell ? cell[1] : row * spec.frameHeight
  const sw = cell ? cell[2] : spec.frameWidth
  const sh = cell ? cell[3] : spec.frameHeight
  const px = cell ? cell[4] : spec.pivotPx.x
  const py = cell ? cell[5] : spec.pivotPx.y
  const feetY = e.r * 0.72
  const liftY = (e.airborne || 0) * 44
  const shadowScale = Math.max(0.45, 1 - liftY / 90)

  ctx.save()
  ctx.translate(position.x, position.y + feetY)

  // Glowing crystalline frost-gold ground aura ring under Elite enemies
  if (e.elite) {
    ctx.fillStyle = 'rgba(255, 224, 138, 0.16)'
    ctx.beginPath()
    ctx.ellipse(0, 0, e.r * 1.18 * shadowScale, Math.max(5.5, e.r * 0.48 * shadowScale), 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 217, 125, 0.78)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.ellipse(0, 0, e.r * 1.12 * shadowScale, Math.max(5, e.r * 0.44 * shadowScale), 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  // Subtle icy-cyan chill rim when slowed by Permafrost Wake
  if ((e.chillTimer || 0) > 0) {
    ctx.strokeStyle = 'rgba(130, 225, 255, 0.82)'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.ellipse(0, 0, e.r * 1.02 * shadowScale, Math.max(4.5, e.r * 0.38 * shadowScale), 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  ctx.fillStyle = e.boss ? 'rgba(39,29,48,.28)' : 'rgba(45,50,83,.20)'
  ctx.beginPath()
  ctx.ellipse(0, 0, e.r * 0.92 * shadowScale, Math.max(3.5, e.r * 0.32 * shadowScale), 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.translate(0, -liftY)
  if (e.stun > 0) {
    ctx.translate(Math.sin(e.stun * 48) * 1.6, 0)
  } else if ((e.animState || 'idle') === 'walk' && (e.airborne || 0) < 0.05) {
    const speedMag = Math.hypot(e.vxRender || 0, e.vyRender || 0)
    const hasRenderVel = typeof e.vxRender === 'number' && typeof e.vyRender === 'number'
    const walkWeight = hasRenderVel
      ? Math.min(1, speedMag / Math.max(e.speed || 60, 40))
      : 1
    if (walkWeight > 0.05) {
      const stepMs = getWalkStepMs(e)
      const walkPhase = ((e.animMs || 0) / stepMs) * (Math.PI * 0.5)
      const bobY = Math.abs(Math.sin(walkPhase)) * 1.2 * walkWeight
      const swayAngle = Math.sin(walkPhase) * 0.035 * walkWeight
      ctx.translate(0, -bobY)
      ctx.rotate(swayAngle)
    }
  }

  ctx.scale(flipX ? -scale : scale, scale)
  ctx.imageSmoothingQuality = 'high'
  if (e.flash > 0) {
    ctx.filter = 'brightness(2.4) saturate(0.25)'
  } else if (e.shieldFlash > 0) {
    ctx.filter = 'brightness(1.55) saturate(1.4)'
  } else if (e.healFlash > 0) {
    ctx.filter = 'brightness(1.25) hue-rotate(-30deg)'
  } else if ((e.chillTimer || 0) > 0) {
    ctx.filter = 'brightness(1.12) saturate(1.35) hue-rotate(175deg)'
  }
  ctx.drawImage(sheet, sx, sy, sw, sh, -px, -py, sw, sh)
  ctx.restore()

  // Subtle front shield arc flash when Rook deflects a frontal snowball
  if (e.type === 'rook' && e.shieldFlash > 0) {
    const aim = Math.atan2(e.faceY ?? 0, e.faceX ?? 1)
    ctx.save()
    ctx.strokeStyle = `rgba(182, 236, 255, ${Math.min(1, e.shieldFlash * 4)})`
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(position.x, position.y, e.r + 6, aim - 0.95, aim + 0.95)
    ctx.stroke()
    ctx.restore()
  }

  // Crafted winter-storybook micro health bar for damaged, elite, or heavy/shield enemies
  if (!e.boss && e.maxHp > 1 && (e.elite || e.hp < e.maxHp || e.maxHp >= 4 || e.type === 'rook')) {
    if (typeof e._displayHp !== 'number') e._displayHp = e.hp
    if (e._displayHp > e.hp) {
      e._displayHp = Math.max(e.hp, e._displayHp - Math.max(0.03, (e._displayHp - e.hp) * 0.14))
    } else {
      e._displayHp = e.hp
    }

    const barW = Math.min(e.elite ? 52 : 44, Math.max(24, 18 + e.maxHp * 3.2))
    const barH = e.elite ? 6.2 : 5.5
    const bx = position.x - barW / 2
    const by = position.y - e.r - (e.elite ? 18 : 15) - liftY
    const radius = 3
    const hpRatio = Math.max(0, Math.min(1, e.hp / e.maxHp))
    const ghostRatio = Math.max(0, Math.min(1, e._displayHp / e.maxHp))

    ctx.save()
    // Subtle drop shadow
    ctx.fillStyle = 'rgba(16, 12, 24, 0.45)'
    ctx.beginPath()
    ctx.roundRect(bx, by + 1, barW, barH, radius)
    ctx.fill()

    // Dark plum-ink pill capsule
    ctx.fillStyle = '#22192c'
    ctx.beginPath()
    ctx.roundRect(bx, by, barW, barH, radius)
    ctx.fill()

    ctx.save()
    ctx.beginPath()
    ctx.roundRect(bx + 0.75, by + 0.75, barW - 1.5, barH - 1.5, radius - 0.5)
    ctx.clip()

    // Smooth damage-drain frost-white ghost bar
    if (ghostRatio > hpRatio) {
      ctx.fillStyle = 'rgba(225, 246, 255, 0.88)'
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * ghostRatio, barH - 1.5)
    }

    // Rich frost-crimson to rose gradient fill (golden-rose sheen on elites)
    if (hpRatio > 0) {
      const grad = ctx.createLinearGradient(bx, by, bx + barW, by)
      grad.addColorStop(0, e.elite ? '#d4485c' : '#c23552')
      grad.addColorStop(1, e.elite ? '#ff9d7a' : '#f26d82')
      ctx.fillStyle = grad
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * hpRatio, barH - 1.5)
      ctx.fillStyle = 'rgba(255, 240, 245, 0.28)'
      ctx.fillRect(bx + 0.75, by + 0.75, (barW - 1.5) * hpRatio, 1.5)
    }

    // Subtle segment ticks for enemies with maxHp <= 6
    if (e.maxHp <= 6) {
      ctx.fillStyle = 'rgba(22, 16, 32, 0.62)'
      for (let i = 1; i < e.maxHp; i++) {
        const tx = bx + (barW * i) / e.maxHp
        ctx.fillRect(tx - 0.5, by + 0.75, 1, barH - 1.5)
      }
    }
    ctx.restore()

    // Crisp 1px rim (gold trim for elites, ice-silver for regular)
    ctx.strokeStyle = e.elite ? 'rgba(255, 217, 125, 0.92)' : 'rgba(205, 232, 250, 0.45)'
    ctx.lineWidth = e.elite ? 1.25 : 1
    ctx.beginPath()
    ctx.roundRect(bx, by, barW, barH, radius)
    ctx.stroke()

    // Tiny golden elite crown diamond above elite health bar
    if (e.elite) {
      const cx = position.x
      const cy = by - 3.6
      ctx.beginPath()
      ctx.moveTo(cx, cy - 3.2)
      ctx.lineTo(cx + 3.2, cy)
      ctx.lineTo(cx, cy + 3.2)
      ctx.lineTo(cx - 3.2, cy)
      ctx.closePath()
      ctx.fillStyle = '#ffd97d'
      ctx.fill()
      ctx.strokeStyle = '#22192c'
      ctx.lineWidth = 0.9
      ctx.stroke()
    }
    ctx.restore()
  }
  return true
}
