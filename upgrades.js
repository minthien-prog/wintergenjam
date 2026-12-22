export const UPGRADES = [
  {
    id: 'packed_core',
    name: 'Packed Core',
    description: 'Snowballs deal +1 base impact damage.',
    effect: 'damage',
    amount: 1,
    maxStacks: 4
  },
  {
    id: 'powder_mitts',
    name: 'Powder Mitts',
    description: 'Grow 20% faster while rolling over fresh snow.',
    effect: 'growth',
    amount: 0.2,
    maxStacks: 4
  },
  {
    id: 'snowshoe_soles',
    name: 'Snowshoe Soles',
    description: 'Move 8% faster while rolling a snowball.',
    effect: 'speed',
    amount: 0.08,
    maxStacks: 3
  },
  {
    id: 'long_throw',
    name: 'Long Throw',
    description: 'Launch released snowballs 15% faster.',
    effect: 'shot_speed',
    amount: 0.15,
    maxStacks: 3
  },
  {
    id: 'ram_head',
    name: "Ram's Head",
    description: 'Snowball impacts shove enemies 20% farther.',
    effect: 'knockback',
    amount: 0.2,
    maxStacks: 4
  },
  {
    id: 'frostbite',
    name: 'Frostbite',
    description: 'Snowball impacts stun enemies 0.12 seconds longer.',
    effect: 'stun',
    amount: 0.12,
    maxStacks: 3
  },
  {
    id: 'warm_coal',
    name: 'Warm Coal',
    description: 'Restore 1 snowman heart.',
    effect: 'heal',
    amount: 1,
    maxStacks: 6,
    requiresMissingHealth: true
  }
]
