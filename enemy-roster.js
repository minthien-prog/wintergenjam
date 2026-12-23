import { shuffleWithRng } from './random.js'

// Attack range is measured center to center. Windup and cooldown are seconds.
// HP values are tuned for superlinear snowball tiers (Small 1, Medium 3, Heavy 6, Colossal 10).
export const ENEMIES = {
  snap: {
    name: 'Snip', role: 'Biter', tip: 'Back away when the jaws open.',
    radius: 13, hp: 3, speed: 78, range: 55, windup: 0.42, cooldown: 0.78, boss: false
  },
  ram: {
    name: 'Snowplow', role: 'Charger', tip: 'Step sideways when the horns drop.',
    radius: 19, hp: 9, speed: 52, range: 285, windup: 0.7, cooldown: 1.35, boss: false
  },
  quill: {
    name: 'Nib', role: 'Sniper', tip: 'Break the firing line behind a wall.',
    radius: 14, hp: 3, speed: 48, range: 490, windup: 0.78, cooldown: 1.6, boss: false
  },
  bell: {
    name: 'Belfry', role: 'Area denial', tip: 'Leave the circle before the bell lands.',
    radius: 21, hp: 12, speed: 48, range: 124, windup: 0.82, cooldown: 1.35, boss: false
  },
  jack: {
    name: 'Jackfrost', role: 'Ambusher', tip: 'Leave the landing spot as the spring coils.',
    radius: 15, hp: 5, speed: 72, range: 205, windup: 0.78, cooldown: 1.5, boss: false
  },
  broom: {
    name: 'Briar', role: 'Flanker', tip: 'Slip behind the broom sweep.',
    radius: 16, hp: 5, speed: 88, range: 106, windup: 0.58, cooldown: 0.98, boss: false
  },
  piper: {
    name: 'Fanfare', role: 'Spread shooter', tip: 'Back up to widen the gaps between shots.',
    radius: 17, hp: 5, speed: 58, range: 285, windup: 0.78, cooldown: 1.55, boss: false
  },
  kettle: {
    name: 'Boilover', role: 'Mortar', tip: 'Keep moving out of the blast markers.',
    radius: 17, hp: 6, speed: 43, range: 425, windup: 1.05, cooldown: 1.75, boss: false
  },
  rook: {
    name: 'Rook', role: 'Shield guard', tip: 'Smash the shield with a Heavy snowball or flank its back.',
    radius: 20, hp: 10, speed: 54, range: 84, windup: 0.6, cooldown: 1.1, boss: false
  },
  moth: {
    name: 'Darning Moth', role: 'Healer', tip: 'Take out the moth before it heals its allies.',
    radius: 14, hp: 3, speed: 64, range: 315, windup: 0.68, cooldown: 1.45, boss: false
  },
  matron: {
    name: 'Midnight Matron', role: 'Volley boss', tip: 'Dodge the fan, then slip between the spokes.',
    radius: 26, hp: 48, speed: 66, range: 400, windup: 0.88, cooldown: 0.85, boss: true
  },
  stag: {
    name: 'King Winter', role: 'Charge boss', tip: 'Sidestep the charge. Keep moving through the ice blasts.',
    radius: 28, hp: 78, speed: 76, range: 390, windup: 0.92, cooldown: 0.8, boss: true
  }
}

const elite = type => ({ type, elite: true })
const pursuit = ['snap', 'jack']
const flank = ['ram', 'broom']
const shooter = ['quill', 'piper']

// Denser tactical squad formations with Elite commanders starting Wave 4+.
const waves = [
  // Wave 1-3: brisk opening packs
  ['snap', 'snap', 'snap'],
  ['ram', 'snap', 'snap', 'snap'],
  ['quill', 'quill', 'ram', 'snap', 'snap'],

  // Wave 4-9: Elite commanders & cohesive squads
  [elite('bell'), 'ram', 'quill', 'snap', 'snap'],
  [elite('jack'), 'jack', 'bell', 'ram', 'snap', 'snap'],
  [elite('broom'), 'broom', 'ram', pursuit, 'snap', 'snap'],
  [elite('piper'), 'piper', 'bell', 'jack', pursuit, 'snap', 'snap'],
  [elite('quill'), elite('ram'), 'jack', 'broom', pursuit, 'snap', 'snap'],
  [elite('bell'), elite('piper'), 'quill', 'broom', 'ram', pursuit, 'snap', 'snap'],
  ['matron'],

  // Wave 11-19: Dense multi-elite tactical formations (8-12 foes)
  [elite('kettle'), elite('snap'), 'kettle', 'broom', 'jack', 'ram', 'snap'],
  [elite('rook'), 'rook', 'piper', 'quill', 'broom', pursuit, 'snap', 'snap'],
  [elite('moth'), elite('bell'), 'rook', 'ram', 'broom', pursuit, 'snap', 'snap'],
  [elite('kettle'), elite('jack'), 'kettle', 'bell', 'piper', 'quill', pursuit, 'snap', 'snap'],
  [elite('rook'), elite('moth'), elite('piper'), 'rook', 'bell', 'broom', 'jack', 'snap', 'snap'],
  [elite('ram'), elite('broom'), elite('jack'), 'bell', 'ram', 'broom', 'piper', 'quill', 'snap', 'snap'],
  [elite('kettle'), elite('rook'), elite('bell'), 'kettle', 'rook', 'piper', 'quill', 'broom', 'jack', 'snap'],
  [elite('moth'), elite('rook'), elite('quill'), 'moth', 'rook', 'bell', 'ram', 'piper', 'broom', 'jack', 'snap'],
  [elite('ram'), elite('kettle'), elite('rook'), elite('broom'), 'bell', 'moth', 'piper', 'quill', 'jack', 'broom', 'snap', 'snap'],
  ['stag']
]

export function waveRoster(wave, rng) {
  const entries = waves[wave - 1].map(slot => {
    const picked = Array.isArray(slot) ? slot[Math.floor(rng() * slot.length)] : slot
    return typeof picked === 'string' ? { type: picked, elite: false } : { type: picked.type, elite: !!picked.elite }
  })
  // Spawn order also controls the stagger before each enemy's first attack.
  return shuffleWithRng(entries, rng)
}
