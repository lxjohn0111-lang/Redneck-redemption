// All tunable game data: species, weapons, upgrades, legendaries, contracts.

export const GAME_TITLE = 'Backwoods Bounty';

export const SPECIES = {
  rabbit: {
    name: 'Cottontail Rabbit', plural: 'Rabbits', model: 'rabbit', size: 'small', hp: 16, value: 14, xp: 10,
    walk: 1.1, run: 8.5, sight: 26, group: [1, 2], level: 1, scale: [0.95, 1.2], icon: '🐇',
    biomes: { meadow: 1, oak: 0.8, pine: 0.4, open: 0.9 }, weight: 1.0, sound: 'rabbit',
  },
  turkey: {
    name: 'Wild Turkey', plural: 'Turkeys', model: 'turkey', size: 'small', hp: 24, value: 22, xp: 14,
    walk: 1.0, run: 6.2, sight: 34, group: [2, 4], level: 1, scale: [0.95, 1.15], icon: '🦃',
    biomes: { oak: 1, meadow: 0.8, open: 0.7, pine: 0.2 }, weight: 0.9, sound: 'turkey',
  },
  duck: {
    name: 'Mallard Duck', plural: 'Ducks', model: 'duck', size: 'small', hp: 12, value: 18, xp: 14,
    walk: 0.8, run: 3, fly: 11, sight: 40, group: [3, 6], level: 1, scale: [0.95, 1.1], icon: '🦆', water: true,
    biomes: { water: 1 }, weight: 0.6, sound: 'duck',
  },
  doe: {
    name: 'Whitetail Doe', plural: 'Does', model: 'doe', size: 'medium', hp: 55, value: 38, xp: 20,
    walk: 1.35, run: 10.5, sight: 48, group: [1, 3], level: 1, scale: [0.92, 1.08], icon: '🦌',
    biomes: { meadow: 1, pine: 0.8, oak: 0.8, open: 1 }, weight: 1.1, sound: 'deer',
  },
  buck: {
    name: 'Whitetail Buck', plural: 'Bucks', model: 'buck', size: 'medium', hp: 75, value: 65, xp: 30,
    walk: 1.4, run: 11, sight: 52, group: [1, 1], level: 1, scale: [0.95, 1.12], icon: '🦌',
    biomes: { meadow: 1, pine: 0.9, oak: 0.7, open: 0.8 }, weight: 0.7, sound: 'deer',
  },
  fox: {
    name: 'Red Fox', plural: 'Foxes', model: 'fox', size: 'small', hp: 28, value: 45, xp: 22,
    walk: 1.3, run: 9.5, sight: 36, group: [1, 1], level: 2, scale: [0.95, 1.1], icon: '🦊',
    biomes: { oak: 1, meadow: 0.8, pine: 0.6, open: 0.6 }, weight: 0.6, sound: 'fox',
  },
  boar: {
    name: 'Wild Boar', plural: 'Boars', model: 'boar', size: 'medium', hp: 100, value: 70, xp: 32,
    walk: 1.2, run: 8.5, sight: 30, group: [1, 3], level: 2, scale: [0.95, 1.15], icon: '🐗',
    aggro: 'hurt', damage: 16, attackRange: 1.8,
    biomes: { oak: 1, pine: 0.6, open: 0.4 }, weight: 0.8, sound: 'boar',
  },
  wolf: {
    name: 'Gray Wolf', plural: 'Wolves', model: 'wolf', size: 'medium', hp: 85, value: 85, xp: 38,
    walk: 1.5, run: 10, sight: 55, group: [2, 3], level: 3, scale: [0.95, 1.1], icon: '🐺',
    aggro: 'always', aggroRange: 34, damage: 13, attackRange: 1.9,
    biomes: { pine: 1, highlands: 1, open: 0.2 }, weight: 0.55, sound: 'wolf', night: 1.8,
  },
  bear: {
    name: 'Grizzly Bear', plural: 'Bears', model: 'bear', size: 'large', hp: 240, value: 170, xp: 75,
    walk: 1.3, run: 9, sight: 36, group: [1, 1], level: 4, scale: [0.95, 1.1], icon: '🐻',
    aggro: 'territorial', aggroRange: 26, damage: 30, attackRange: 2.6,
    biomes: { pine: 1, highlands: 1, oak: 0.3 }, weight: 0.4, sound: 'bear',
  },
  moose: {
    name: 'Bull Moose', plural: 'Moose', model: 'moose', size: 'large', hp: 210, value: 150, xp: 65,
    walk: 1.4, run: 9, sight: 44, group: [1, 1], level: 5, scale: [0.95, 1.08], icon: '🫎',
    aggro: 'hurt', damage: 26, attackRange: 3.0,
    biomes: { water: 0.6, pine: 0.6, meadow: 0.3, open: 0.3 }, weight: 0.45, sound: 'moose',
  },
};

export const LEGENDARIES = [
  { id: 'gobbles', species: 'turkey', name: 'Sir Gobbles-a-Lot', level: 2, hpMul: 4, scale: 1.75, reward: 300, xp: 160, at: [210, -60], color: 0xf2c14e, title: 'The Golden Gobbler' },
  { id: 'oldcrown', species: 'buck', name: 'Old Crown', level: 3, hpMul: 3, scale: 1.4, reward: 550, xp: 240, at: [250, -110], color: 0xe8b84a, title: 'Monarch of the Meadow' },
  { id: 'tusker', species: 'boar', name: 'Tusker Tom', level: 5, hpMul: 3, scale: 1.55, reward: 800, xp: 320, at: [-190, 210], color: 0xc9873a, title: 'Terror of Old Oak Hollow' },
  { id: 'ghost', species: 'wolf', name: 'The Ghost', level: 7, hpMul: 3, scale: 1.4, reward: 1100, xp: 420, at: [-250, -130], color: 0xf4f6fa, title: 'Shadow of the Pines' },
  { id: 'moosifer', species: 'moose', name: 'Moosifer', level: 9, hpMul: 2.6, scale: 1.3, reward: 1500, xp: 520, at: [262, 232], color: 0x8a5a3a, title: 'Lord of Mirror Lake' },
  { id: 'bigearl', species: 'bear', name: 'Big Earl', level: 11, hpMul: 2.6, scale: 1.4, reward: 2200, xp: 700, at: [70, -300], color: 0x3a2a20, title: 'King of Granite Highlands' },
];

// quality modifiers: weapon vs animal size
export const WEAPONS = {
  rifle: {
    name: "Ol' Reliable", type: 'bolt', desc: 'Bolt-action hunting rifle. Hard hitting, perfect for deer.', price: 0, level: 1,
    dmg: 95, head: 2.6, mag: 5, interval: 0.25, cycle: 0.75, reload: 0.42, reloadMode: 'round', reloadStart: 0.3, reloadEnd: 0.35,
    spreadHip: 2.4, spreadAds: 0.04, recoil: 3.2, adsFov: 48, scopeFov: 22, noise: 140, range: 420,
    quality: { small: -1, medium: 0, large: 0 }, model: 'rifle', slot: 1, bulletCam: true, kick: 0.07,
  },
  revolver: {
    name: 'Six-Shooter', type: 'revolver', desc: 'Trusty sidearm. Fast follow-up shots.', price: 0, level: 1,
    dmg: 42, head: 2.4, mag: 6, interval: 0.3, reload: 1.9, reloadMode: 'full',
    spreadHip: 1.8, spreadAds: 0.25, recoil: 2.6, adsFov: 62, noise: 95, range: 140,
    quality: { small: 0, medium: 0, large: -1 }, model: 'revolver', slot: 2, kick: 0.05,
  },
  shotgun: {
    name: 'Double Trouble', type: 'break', desc: 'Side-by-side scattergun. Birds and rabbits fear it.', price: 150, level: 2,
    dmg: 17, pellets: 9, head: 1.8, mag: 2, interval: 0.22, reload: 1.7, reloadMode: 'full',
    spreadHip: 4.5, spreadAds: 3.0, recoil: 5.5, adsFov: 62, noise: 120, range: 70,
    quality: { small: 0, medium: -1, large: -1 }, model: 'shotgun', slot: 3, kick: 0.1,
  },
  bow: {
    name: 'Whisper Bow', type: 'bow', desc: 'Silent recurve bow. Animals barely hear it. Perfect pelts.', price: 280, level: 3,
    dmg: 125, head: 3, mag: 1, interval: 0.1, reload: 0.55, reloadMode: 'bow', draw: 0.6, arrowSpeed: 85,
    spreadHip: 1.2, spreadAds: 0.15, recoil: 0.8, adsFov: 58, noise: 10, range: 250,
    quality: { small: 1, medium: 1, large: 0 }, model: 'bow', slot: 4, kick: 0.02,
  },
  lever: {
    name: 'Brass Betsy', type: 'lever', desc: 'Lever-action with a gleaming brass frame. Quick and accurate.', price: 600, level: 5,
    dmg: 72, head: 2.6, mag: 8, interval: 0.18, cycle: 0.32, reload: 0.36, reloadMode: 'round', reloadStart: 0.25, reloadEnd: 0.2,
    spreadHip: 2.0, spreadAds: 0.08, recoil: 2.8, adsFov: 50, noise: 120, range: 320,
    quality: { small: 0, medium: 0, large: 0 }, model: 'lever', slot: 5, bulletCam: true, kick: 0.06,
  },
  sniper: {
    name: 'Long Tom', type: 'bolt', desc: 'Scoped long-range rifle. One shot, one trophy.', price: 1100, level: 7,
    dmg: 175, head: 2.8, mag: 4, interval: 0.25, cycle: 0.9, reload: 0.5, reloadMode: 'round', reloadStart: 0.3, reloadEnd: 0.35,
    spreadHip: 3.5, spreadAds: 0.0, recoil: 4.2, adsFov: 14, scoped: true, noise: 160, range: 650,
    quality: { small: -1, medium: 0, large: 1 }, model: 'sniper', slot: 6, bulletCam: true, kick: 0.09,
  },
  lmg: {
    name: 'Big Bertha', type: 'lmg', desc: 'Belt-fed madness. Pelts suffer, but who cares?', price: 2400, level: 10,
    dmg: 34, head: 2.0, mag: 75, interval: 0.075, reload: 3.2, reloadMode: 'full', auto: true,
    spreadHip: 3.2, spreadAds: 1.1, recoil: 1.3, adsFov: 56, noise: 170, range: 300,
    quality: { small: -1, medium: -1, large: -1 }, model: 'lmg', slot: 7, kick: 0.035, tracer: true,
  },
};
export const WEAPON_ORDER = ['rifle', 'revolver', 'shotgun', 'bow', 'lever', 'sniper', 'lmg'];

export const WEAPON_TIER_PRICES = [0, 120, 300, 650];
export const WEAPON_TIER_NAMES = ['Stock', 'Tuned', 'Custom', 'Masterwork'];

export const UPGRADES = {
  health: { name: 'Thick Hide', desc: 'More max health.', icon: '❤️', values: [100, 130, 165, 210], prices: [0, 180, 420, 850], level: [1, 2, 4, 7] },
  stamina: { name: 'Iron Lungs', desc: 'Sprint longer.', icon: '💨', values: [100, 145, 200, 270], prices: [0, 140, 320, 700], level: [1, 1, 3, 6] },
  focus: { name: 'Steady Nerves', desc: 'Longer slow-motion Focus.', icon: '⏳', values: [4, 6, 8, 11], prices: [0, 200, 450, 900], level: [1, 2, 4, 7] },
  sense: { name: 'Hunter Instinct', desc: 'Hunter Sense reveals animals farther away.', icon: '👁️', values: [110, 160, 220, 300], prices: [0, 160, 380, 800], level: [1, 2, 4, 6] },
  camo: { name: 'Ghillie Camo', desc: 'Animals notice you later.', icon: '🌿', values: [1, 0.8, 0.64, 0.5], prices: [0, 220, 480, 950], level: [1, 2, 4, 6] },
  luck: { name: 'Lucky Rabbit Foot', desc: 'Pelts sell for more.', icon: '🍀', values: [1, 1.15, 1.32, 1.55], prices: [0, 250, 600, 1300], level: [1, 2, 5, 8] },
};

export const SCOPE_PRICE = 220;
export const SCOPE_LEVEL = 2;

export const QUALITY_MULT = [0, 0.55, 1, 1.65];
export const QUALITY_NAME = ['', 'Poor', 'Good', 'Perfect'];

export const RANKS = [
  'Greenhorn', 'Tenderfoot', 'Trail Walker', 'Tracker', 'Woodsman', 'Marksman', 'Stalker', 'Sharpshooter',
  'Backwoods Hero', 'Wilderness Legend', 'Master Hunter', 'Big Game Boss', 'Living Legend',
];
export function rankFor(level) { return RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 2))]; }
export function xpForLevel(level) { return Math.round(90 * Math.pow(level, 1.42)); }

export const TRADER_LINES = {
  greet: [
    "Well howdy, partner! Got somethin' for ol' Dewey?",
    "Fresh pelts? My favorite smell after bacon!",
    "Careful out there, Big Earl's been grumpy lately.",
    "If it's got fur and googly eyes, I'm buyin'!",
    "Them deer by the meadow been laughin' at me again.",
  ],
  idle: [
    'Mmm-hmm. Jerky ain\'t gonna dry itself.',
    "Heard a wolf howl last night. Gave me the heebie-jeebies.",
    'You hunt, I haggle. Teamwork!',
    'Ever seen a moose blink? Me neither.',
  ],
  buy: ['Pleasure doin\' business!', "That there's a fine choice!", 'Treat her right, she\'ll treat you right!'],
  poor: ["Shoot, partner, you're a few bucks short.", 'Come back with more pelts!'],
};
