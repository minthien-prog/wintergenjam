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

export async function loadEnemySprites() {
  await Promise.all(Object.entries(atlas).map(async ([id, spec]) => {
    const url = urls['./assets/sprites/enemies/' + spec.file]
    if (!url) return
    const image = new Image()
    image.src = url
    try {
      await image.decode()
      sheets[id] = image
    } catch (error) {
      console.warn('Could not decode enemy atlas:', id, error)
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
  return { row: 0, flipX: fx < 0 }
}

function selectColumn(e, spec) {
  const frames = spec.frames || { idle: [0], walk: [0, 1, 0, 2], windup: [3], attack: [4] }
  const state = e.animState || 'idle'
  if (state === 'attack') return frames.attack[0]
  if (state === 'windup') return frames.windup[0]
  if (state === 'walk') {
    const walk = frames.walk
    const stepMs = e.boss ? 190 : 155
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
  const scale = spec.scale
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

  ctx.fillStyle = e.boss ? 'rgba(39,29,48,.28)' : 'rgba(45,50,83,.20)'
  ctx.beginPath()
  ctx.ellipse(0, 0, e.r * 0.92 * shadowScale, Math.max(3.5, e.r * 0.32 * shadowScale), 0, 0, Math.PI * 2)
  ctx.fill()

  ctx.translate(0, -liftY)
  if (e.stun > 0) {
    ctx.translate(Math.sin(e.stun * 48) * 1.6, 0)
  }

  ctx.scale(flipX ? -scale : scale, scale)
  ctx.imageSmoothingQuality = 'high'
  if (e.flash > 0) {
    ctx.filter = 'brightness(2.4) saturate(0.25)'
  } else if (e.shieldFlash > 0) {
    ctx.filter = 'brightness(1.55) saturate(1.4)'
  } else if (e.healFlash > 0) {
    ctx.filter = 'brightness(1.25) hue-rotate(-30deg)'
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

  // Keep HP pips readable above multi-HP non-boss enemies
  if (!e.boss && e.maxHp > 1) {
    const pipW = 5
    const gap = 2
    const totalW = e.maxHp * pipW + (e.maxHp - 1) * gap
    const startX = position.x - totalW / 2
    const barY = position.y - e.r - 12 - liftY
    for (let i = 0; i < e.maxHp; i++) {
      ctx.fillStyle = i < e.hp ? '#e45858' : 'rgba(39,29,48,.35)'
      ctx.fillRect(startX + i * (pipW + gap), barY, pipW, 3)
    }
  }
  return true
}
