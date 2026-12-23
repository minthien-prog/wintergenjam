import { ENEMIES } from './enemy-roster.js'

const TAU = 2 * Math.PI
const brick = '#ac3443'
const frostInk = '#263959'
const ink = '#582338'

function line(x, y, endX, endY) {
  const path = new Path2D()
  path.moveTo(x, y)
  path.lineTo(endX, endY)
  return path
}

function ring(x, y, radius) {
  const path = new Path2D()
  path.arc(x, y, radius, 0, TAU)
  return path
}

function stroke(ctx, path, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke(path)
}

// Stop the attack preview at cover. For a shot the projectile's leading
// edge reaches a wall before its center does.
function clearLength(walls, x, y, dx, dy, range, padding = 0) {
  const invX = 1 / (dx || 1e-10)
  const invY = 1 / (dy || 1e-10)
  for (const wall of walls) {
    const x0 = (wall.x - padding - x) * invX
    const x1 = (wall.x + wall.w + padding - x) * invX
    const y0 = (wall.y - padding - y) * invY
    const y1 = (wall.y + wall.h + padding - y) * invY
    const near = Math.max(0, Math.min(x0, x1), Math.min(y0, y1))
    const far = Math.min(Math.max(x0, x1), Math.max(y0, y1))
    if (near <= far) range = Math.min(near, range)
  }
  return range
}

// The dark boundary stays fixed. The inner wash fills until impact.
function area(ctx, walls, x, y, r, progress, angle = 0, half = Math.PI) {
  const path = new Path2D()
  if (half < Math.PI) path.moveTo(x, y)
  const steps = Math.ceil(2 * half * r / 3)
  for (let i = 0; i <= steps; i++) {
    const a = angle - half + i * 2 * half / steps
    const dx = Math.cos(a), dy = Math.sin(a)
    const d = clearLength(walls, x, y, dx, dy, r)
    path.lineTo(x + dx * d, y + dy * d)
  }
  path.closePath()
  ctx.fillStyle = 'rgba(203,55,60,.12)'
  ctx.fill(path)
  ctx.save()
  ctx.clip(path)
  ctx.fillStyle = 'rgba(223,63,44,.21)'
  ctx.fill(ring(x, y, r * progress))
  ctx.restore()
  stroke(ctx, path, progress > 0.78 ? '#8e1f3b' : brick, 1.5 + progress)
}

function volley(ctx, walls, origin, angles, range, radius, progress) {
  const rays = new Path2D()
  for (const angle of angles) {
    const dx = Math.cos(angle), dy = Math.sin(angle)
    const d = clearLength(walls, origin.x, origin.y, dx, dy, range, radius)
    rays.moveTo(origin.x, origin.y)
    rays.lineTo(origin.x + dx * d, origin.y + dy * d)
  }
  stroke(ctx, rays, 'rgba(176,51,62,.12)', 2 * radius)
  ctx.save()
  ctx.setLineDash([7, 5])
  ctx.lineDashOffset = -progress * 24
  stroke(ctx, rays, brick, 1 + progress)
  ctx.restore()
}

function charge(ctx, e, target, progress) {
  const lane = line(e.x, e.y, target.x, target.y)
  ctx.save()
  ctx.lineCap = 'round'
  stroke(ctx, lane, 'rgba(187,46,57,.18)', 2 * target.r)
  stroke(ctx, lane, brick, 1.5)
  ctx.translate(e.x + (target.x - e.x) * progress, e.y + (target.y - e.y) * progress)
  ctx.rotate(Math.atan2(target.dy, target.dx))
  const chevron = new Path2D()
  chevron.moveTo(-7, -8)
  chevron.lineTo(1, 0)
  chevron.lineTo(-7, 8)
  stroke(ctx, chevron, ink, 5)
  stroke(ctx, chevron, '#d8f5ff', 2.5)
  ctx.restore()
}

function healing(ctx, e, target, progress) {
  const track = line(e.x, e.y, target.x, target.y)
  stroke(ctx, track, '#247465', 3)
  stroke(ctx, track, '#94ffce', 1.5)
  const x = e.x + (target.x - e.x) * progress
  const y = e.y + (target.y - e.y) * progress
  const cross = line(x, y - 5, x, y + 5)
  cross.moveTo(x - 5, y)
  cross.lineTo(x + 5, y)
  stroke(ctx, cross, '#17574e', 5)
  stroke(ctx, cross, '#adffde', 2.5)
}

export function drawEnemyWarnings(ctx, s) {
  ctx.save()
  ctx.lineJoin = 'round'
  for (const e of s.enemies) {
    const t = e.attackTarget
    if (!t || e.attackWindup <= 0) continue
    const progress = Math.max(0, 1 - e.attackWindup / ENEMIES[e.type].windup)
    switch (t.kind) {
      case 'cone':
        area(ctx, s.walls, e.x, e.y, t.range, progress, Math.atan2(t.dy, t.dx), t.halfAngle)
        break
      case 'circle':
      case 'leap':
        area(ctx, s.walls, t.x, t.y, t.r, progress)
        break
      case 'charge':
        charge(ctx, e, t, progress)
        if (t.angles) volley(ctx, s.walls, t, t.angles, t.shotRange, t.shotRadius, progress)
        break
      case 'volley':
        volley(ctx, s.walls, e, t.angles, t.range, t.r, progress)
        break
      case 'heal':
        healing(ctx, e, t, progress)
        break
    }
  }
  for (const h of s.hazards) {
    if (h.kind === 'blast') area(ctx, s.walls, h.x, h.y, h.r, 1 - h.time / h.duration)
  }
  ctx.restore()
}

export function drawHazards(ctx, s, alpha = 1) {
  ctx.save()
  for (const h of s.hazards) {
    if (h.kind === 'shot') {
      const x = h.prevX + (h.x - h.prevX) * alpha
      const y = h.prevY + (h.y - h.prevY) * alpha
      const angle = Math.atan2(h.vy, h.vx)
      const tailLen = Math.max(h.r * 2.8, Math.hypot(h.vx, h.vy) * 0.055)
      const tailX = x - Math.cos(angle) * tailLen
      const tailY = y - Math.sin(angle) * tailLen

      // Trailing frosty snow-mist tail
      ctx.save()
      ctx.lineCap = 'round'
      const tailPath = line(x, y, tailX, tailY)
      stroke(ctx, tailPath, 'rgba(130, 208, 255, 0.34)', h.r * 1.45)
      stroke(ctx, tailPath, 'rgba(232, 249, 255, 0.65)', h.r * 0.65)
      // Tiny trailing frost flecks
      ctx.fillStyle = 'rgba(244, 253, 255, 0.8)'
      ctx.beginPath()
      ctx.arc(x - Math.cos(angle) * tailLen * 0.62 + Math.sin(angle) * h.r * 0.35, y - Math.sin(angle) * tailLen * 0.62 - Math.cos(angle) * h.r * 0.35, Math.max(1.2, h.r * 0.22), 0, TAU)
      ctx.arc(tailX, tailY, Math.max(1.1, h.r * 0.18), 0, TAU)
      ctx.fill()
      ctx.restore()

      // Pointed crystalline frost-ice shard oriented along velocity
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      const r = h.r
      const shard = new Path2D()
      shard.moveTo(r * 1.55, 0)
      shard.lineTo(-r * 0.2, r * 0.92)
      shard.lineTo(-r * 1.25, 0)
      shard.lineTo(-r * 0.2, -r * 0.92)
      shard.closePath()

      ctx.fillStyle = '#74d0ff'
      ctx.fill(shard)

      // Upper facet highlight
      ctx.fillStyle = '#a8e8ff'
      ctx.beginPath()
      ctx.moveTo(r * 1.55, 0)
      ctx.lineTo(-r * 0.2, -r * 0.92)
      ctx.lineTo(-r * 1.25, 0)
      ctx.closePath()
      ctx.fill()

      stroke(ctx, shard, frostInk, 1.55)

      // Luminous snow-white core crystal
      const core = new Path2D()
      core.moveTo(r * 0.88, 0)
      core.lineTo(-r * 0.15, r * 0.42)
      core.lineTo(-r * 0.65, 0)
      core.lineTo(-r * 0.15, -r * 0.42)
      core.closePath()
      ctx.fillStyle = '#f4fdff'
      ctx.fill(core)
      ctx.restore()
    } else if (h.kind === 'impact') {
      const fade = Math.max(0, Math.min(1, h.time / h.duration))
      const radius = h.r * (1 - 0.35 * fade)
      const rgb = h.rgb || '135,214,255'
      stroke(ctx, ring(h.x, h.y, radius), `rgba(${rgb},${fade})`, 1.2 + 2.8 * fade)
      stroke(ctx, ring(h.x, h.y, Math.max(2, radius * 0.88)), `rgba(242,252,255,${fade * 0.65})`, 1 + 1.2 * fade)

      // Crisp 6-point snowflake burst ticks around the impact ring
      ctx.save()
      ctx.strokeStyle = `rgba(235, 250, 255, ${fade * 0.85})`
      ctx.lineWidth = Math.max(1, 1.8 * fade)
      ctx.lineCap = 'round'
      const tickLen = Math.max(3, Math.min(8, h.r * 0.18)) * fade
      for (let k = 0; k < 6; k++) {
        const a = k * (TAU / 6) + (1 - fade) * 0.35
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        ctx.beginPath()
        ctx.moveTo(h.x + ca * (radius - tickLen * 0.35), h.y + sa * (radius - tickLen * 0.35))
        ctx.lineTo(h.x + ca * (radius + tickLen), h.y + sa * (radius + tickLen))
        ctx.stroke()
      }
      ctx.restore()
    }
  }
  ctx.restore()
}
