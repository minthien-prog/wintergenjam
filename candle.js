import atlas from './assets/sprites/candle-girl/atlas.json'
import cutsceneAtlas from './assets/sprites/candle-girl/cutscene-atlas.json'
import { ROLL_CONTACTS, THROW_CONTACTS } from './assets/sprites/candle-girl/anchors.js'

const urls = import.meta.glob('./assets/sprites/candle-girl/*.png', {
  eager: true, query: '?url', import: 'default'
})
const sheets = {}
const scale = 0.21
const feetY = 15
const directions = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right']

export function getCandleAssetCount() {
  return Object.keys(atlas.animations).length + 1
}

export async function loadCandle(onItemDone) {
  const entries = Object.entries(atlas.animations).map(([key, clip]) => [key, clip.file])
  entries.push(['cutscene', cutsceneAtlas.file])
  await Promise.all(entries.map(async ([key, file]) => {
    const src = urls['./assets/sprites/candle-girl/' + file]
    if (!src) {
      if (typeof onItemDone === 'function') onItemDone()
      return
    }
    const image = new Image()
    image.src = src
    try {
      await image.decode()
      sheets[key] = image
    } catch (error) {
      console.warn('Could not decode candle sheet:', key, error)
    } finally {
      if (typeof onItemDone === 'function') onItemDone()
    }
  }))
}

function facing(x, y) {
  const octant = Math.round(Math.atan2(y, x) * 4 / Math.PI)
  return atlas.directions[directions[(octant + 8) % 8]]
}

export function throwKind(radius) {
  return radius < 11 ? 'light' : radius < 22 ? 'medium' : 'heavy'
}

const rollClips = { light: 'roll-small', medium: 'roll-medium', heavy: 'roll-large' }

// Keep the sphere on a level track. Register each drawing to the row's
// average hand position so a lifting boot doesn't bounce the ball.
const rollPivots = Object.fromEntries(Object.entries(ROLL_CONTACTS).map(([key, rows]) =>
  [key, rows.map(points => points.reduce(([x, y], [px, py]) =>
    [x + px / points.length, y + py / points.length], [0, 0]))]
))

function rollRegistration(pose) {
  const [x, y] = rollPivots[pose.key][pose.row]
  const [gx, gy] = ROLL_CONTACTS[pose.key][pose.row][pose.frame]
  return { x: (x - gx) * scale * (pose.flipX ? -1 : 1), y: (y - gy) * scale }
}

export function makeThrow(ball, dirX, dirY) {
  const kind = throwKind(ball.size)
  const key = 'throw-' + kind
  const { frameDurationsMs, releaseColumnIndex } = atlas.animations[key]
  const releaseMs = frameDurationsMs.slice(0, releaseColumnIndex).reduce((a, b) => a + b, 0)
  return {
    ballId: ball.id, dirX, dirY, kind, key, ...facing(dirX, dirY),
    elapsed: -1, releaseMs, releaseColumnIndex,
    releaseDuration: frameDurationsMs[releaseColumnIndex],
    duration: frameDurationsMs.reduce((a, b) => a + b, 0)
  }
}

function column(key, elapsed) {
  const { frameDurationsMs, loop, sequence } = atlas.animations[key]
  if (loop) elapsed %= frameDurationsMs.reduce((a, b) => a + b, 0)
  for (let i = 0; i < frameDurationsMs.length; i++) {
    if (elapsed < frameDurationsMs[i]) return sequence?.[i] ?? i
    elapsed -= frameDurationsMs[i]
  }
  return sequence?.at(-1) ?? frameDurationsMs.length - 1
}

export function playerPose(state) {
  const action = state.pendingThrow || state.recovery
  if (action && action.elapsed >= 0) {
    return { ...action, frame: column(action.key, action.elapsed) }
  }
  const p = state.p
  // The ball owns the stride phase, including pauses, pivots and size changes.
  const heldId = state.pendingThrow?.ballId ?? (state.mouseHeld ? state.gripBallId : null)
  const ball = heldId == null ? null : state.balls.find(b => b.id === heldId && !b.punched)
  if (ball) {
    const key = rollClips[throwKind(ball.size)]
    const frame = column(key, ball.rollMs)
    const dx = ball.x - p.x
    const dy = ball.y - p.y
    const distance = Math.hypot(dx, dy) || 1
    return { key, frame, rollId: ball.id, dirX: dx / distance, dirY: dy / distance, ...facing(dx, dy) }
  }
  const key = p.walking ? 'walk' : 'idle'
  return { key, frame: column(key, p.poseMs), ...facing(p.faceX, p.faceY) }
}

// Keep the pivot, mirror and scale identical for the artwork and the ball.
export function ballContact(pose, radius) {
  const { kind, row, frame, flipX, dirX, dirY } = pose
  const [gx, gy] = pose.rollId != null ? rollPivots[pose.key][row] : THROW_CONTACTS[kind][row][frame]
  const lifting = pose.rollId == null && kind !== 'heavy' && frame < pose.releaseColumnIndex
  const reach = Math.max(0, radius - 1.5)
  return {
    x: (gx - atlas.pivotPx.x) * scale * (flipX ? -1 : 1) + (lifting ? 0 : dirX * reach),
    y: feetY + (gy - atlas.pivotPx.y) * scale + (lifting ? -reach : dirY * reach)
  }
}

export function drawCandle(ctx, pose, position, invulnerable) {
  const { frameWidth: w, frameHeight: h, pivotPx } = atlas
  ctx.save()
  ctx.translate(position.x, position.y + feetY)
  ctx.fillStyle = 'rgba(45,50,83,.18)'
  ctx.beginPath()
  ctx.ellipse(0, -1, 13, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  if (pose.rollId != null) {
    const offset = rollRegistration(pose)
    ctx.translate(offset.x, offset.y)
  }
  ctx.globalAlpha = invulnerable ? 0.58 : 1
  ctx.scale(pose.flipX ? -scale : scale, scale)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(sheets[pose.key], pose.frame * w, pose.row * h, w, h,
    -pivotPx.x, -pivotPx.y, w, h)
  ctx.restore()
}

export function drawCandleCutscene(ctx, kind, progress, position) {
  const sheet = sheets.cutscene
  const anim = cutsceneAtlas.animations[kind]
  if (!sheet || !anim) return
  const clamped = Math.max(0, Math.min(1, progress))
  const idx = Math.min(anim.frames.length - 1, Math.floor(clamped * anim.frames.length))
  const col = anim.frames[idx]
  const [sx, sy, sw, sh, px, py] = cutsceneAtlas.cells[anim.row][col]
  const s = cutsceneAtlas.scale
  ctx.save()
  ctx.translate(position.x, position.y + feetY)
  ctx.fillStyle = 'rgba(45,50,83,.18)'
  ctx.beginPath()
  ctx.ellipse(0, -1, 13, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.scale(s, s)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(sheet, sx, sy, sw, sh, -px, -py, sw, sh)
  ctx.restore()
}
