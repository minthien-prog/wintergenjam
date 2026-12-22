import { shuffleWithRng } from './random.js'

// Attack range is measured center to center. Windup and cooldown are seconds.
export const ENEMIES = {
  snap: {
    name: 'Snip', role: 'Biter', tip: 'Back away when the jaws open.',
    radius: 13, hp: 2, speed: 64, range: 53, windup: 0.48, cooldown: 1.15, boss: false
  },
  ram: {
    name: 'Snowplow', role: 'Charger', tip: 'Step sideways when the horns drop.',
    radius: 19, hp: 4, speed: 42, range: 270, windup: 0.85, cooldown: 2, boss: false
  },
  quill: {
    name: 'Nib', role: 'Sniper', tip: 'Break the firing line behind a wall.',
    radius: 14, hp: 2, speed: 38, range: 480, windup: 0.9, cooldown: 2.35, boss: false
  },
  bell: {
    name: 'Belfry', role: 'Area denial', tip: 'Leave the circle before the bell lands.',
    radius: 21, hp: 5, speed: 39, range: 116, windup: 0.95, cooldown: 1.95, boss: false
  },
  jack: {
    name: 'Jackfrost', role: 'Ambusher', tip: 'Leave the landing spot as the spring coils.',
    radius: 15, hp: 3, speed: 60, range: 185, windup: 0.9, cooldown: 2.2, boss: false
  },
  broom: {
    name: 'Briar', role: 'Flanker', tip: 'Slip behind the broom sweep.',
    radius: 16, hp: 3, speed: 73, range: 102, windup: 0.68, cooldown: 1.45, boss: false
  },
  piper: {
    name: 'Fanfare', role: 'Spread shooter', tip: 'Back up to widen the gaps between shots.',
    radius: 17, hp: 3, speed: 47, range: 270, windup: 0.9, cooldown: 2.3, boss: false
  },
  kettle: {
    name: 'Boilover', role: 'Mortar', tip: 'Keep moving out of the blast markers.',
    radius: 17, hp: 3, speed: 34, range: 410, windup: 1.25, cooldown: 2.6, boss: false
  },
  rook: {
    name: 'Rook', role: 'Shield guard', tip: 'Circle the shield to hit its back.',
    radius: 20, hp: 5, speed: 44, range: 81, windup: 0.7, cooldown: 1.6, boss: false
  },
  moth: {
    name: 'Darning Moth', role: 'Healer', tip: 'Take out the moth before it heals its allies.',
    radius: 14, hp: 2, speed: 53, range: 300, windup: 0.8, cooldown: 2.2, boss: false
  },
  matron: {
    name: 'Midnight Matron', role: 'Volley boss', tip: 'Dodge the fan, then slip between the spokes.',
    radius: 26, hp: 24, speed: 52, range: 380, windup: 1.05, cooldown: 1.5, boss: true
  },
  stag: {
    name: 'King Winter', role: 'Charge boss', tip: 'Sidestep the charge. Keep moving through the ice blasts.',
    radius: 28, hp: 42, speed: 61, range: 375, windup: 1.15, cooldown: 1.4, boss: true
  }
}

// Each array slot draws one seeded alternative. Keep the pressure on the
// ground: at most two different shooters and one healer, even in wave 19.
const pursuit = ['snap', 'jack']
const flank = ['ram', 'broom']
const guard = ['bell', 'rook']
const shooter = ['quill', 'piper']

const waves = [
  ['snap', 'snap'],
  ['ram', 'snap'],
  ['quill', 'snap', 'snap'],
  ['bell', 'snap', ['ram', 'quill']],
  ['jack', 'snap', ['bell', 'ram']],
  ['broom', 'ram', pursuit, 'snap'],
  ['piper', 'bell', 'snap', pursuit],
  ['quill', 'jack', flank, 'snap', pursuit],
  ['piper', 'quill', 'bell', flank, 'snap'],
  ['matron'],

  ['kettle', pursuit, flank, 'snap'],
  ['rook', shooter, 'broom', pursuit, 'snap'],
  ['moth', guard, flank, pursuit, 'snap'],
  ['kettle', shooter, 'jack', 'bell', pursuit, 'snap'],
  ['rook', 'moth', 'piper', flank, pursuit, 'snap'],
  ['bell', 'ram', 'jack', 'broom', shooter, pursuit, 'snap'],
  ['kettle', shooter, guard, 'broom', 'jack', pursuit, 'snap'],
  ['moth', 'rook', 'bell', shooter, flank, 'jack', 'snap'],
  ['ram', 'kettle', shooter, guard, 'jack', 'broom', pursuit, 'snap'],
  ['stag']
]

export function waveRoster(wave, rng) {
  const ids = waves[wave - 1].map(slot =>
    Array.isArray(slot) ? slot[Math.floor(rng() * slot.length)] : slot
  )
  // Spawn order also controls the stagger before each enemy's first attack.
  return shuffleWithRng(ids, rng)
}
