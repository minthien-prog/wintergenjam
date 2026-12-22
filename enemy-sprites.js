import atlas from './assets/sprites/enemies/atlas.json'

const urls = import.meta.glob('./assets/sprites/enemies/*.png', {
  eager: true, query: '?url', import: 'default'
})

const sheets = {}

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

export function hasEnemySprite(type) {
  return Boolean(sheets[type] && atlas[type])
}

function selectFrame(e, spec) {
  const frames = spec.frames
  if (e.attackAnim > 0 || e.chargeState || e.leapState) return frames.attack[0]
  if (e.attackWindup > 0) return frames.windup[0]
  if (e.walking) {
    const walk = frames.walk
    const stepMs = e.boss ? 210 : 175
    return walk[Math.floor((e.animMs || 0) / stepMs) % walk.length]
  }
  return frames.idle[0]
}

export function drawEnemySprite(ctx, e, position) {
  const spec = atlas[e.type]
  const sheet = sheets[e.type]
  if (!spec || !sheet) return false

  const frame = selectFrame(e, spec)
  const { frameWidth: w, frameHeight: h, pivotPx, scale } = spec
  const flipX = (e.faceX ?? 1) < 0
  const feetY = e.r * 0.72
  const liftY = e.leapZ || 0
  const shadowScale = Math.max(0.45, 1 - liftY / 90)

  ctx.save()
  ctx.translate(position.x, position.y + feetY)

  // Ground contact shadow stays anchored on the floor during leaps.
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
  }
  ctx.drawImage(sheet, frame * w, 0, w, h, -pivotPx.x, -pivotPx.y, w, h)
  ctx.restore()
  return true
}
