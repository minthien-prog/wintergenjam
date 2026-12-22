import { ENEMIES } from './enemy-roster.js'

const TAU = 2 * Math.PI
const brick = '#ac3443'
const amber = '#ffcb66'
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
  stroke(ctx, chevron, amber, 2.5)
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
      const shot = ring(x, y, h.r)
      const tail = line(x, y, x - h.vx * 0.045, y - h.vy * 0.045)
      stroke(ctx, tail, 'rgba(178,51,62,.45)', h.r)
      ctx.fillStyle = '#e24342'
      ctx.fill(shot)
      stroke(ctx, shot, ink, 1.5)
      ctx.fillStyle = amber
      ctx.fill(ring(x, y, h.r * 0.52))
    } else if (h.kind === 'impact') {
      const fade = h.time / h.duration
      stroke(ctx, ring(h.x, h.y, h.r * (1 - 0.35 * fade)), `rgba(${h.rgb || '235,129,43'},${fade})`, 1 + 3 * fade)
    }
  }
  ctx.restore()
}
