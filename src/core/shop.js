import {
  GAME_STATUS,
  INITIAL_MAX_AMMO,
  INITIAL_LURE_RADIUS,
  INITIAL_MAX_PICKUPS,
  INITIAL_THROW_POWER,
  DEFAULT_MAX_ACTIVE_BAITS,
  MAX_LIVES_CAP,
  BAIT_SLOWDOWN_PERCENT,
  POISON_SLOW_STEP,
  POISON_DIZZY_STEP,
} from './constants.js';

export const SHOP_CATALOG = Object.freeze([
  Object.freeze({
    id: 'maxAmmo',
    icon: '●',
    name: 'MAX AMMO',
    baseValue: INITIAL_MAX_AMMO,
    maxValue: 6,
    costs: Object.freeze([900, 1600, 2500]),
  }),
  Object.freeze({
    id: 'extraLife',
    icon: '♥',
    name: 'EXTRA LIFE',
    baseValue: 1,
    maxValue: MAX_LIVES_CAP,
    costs: Object.freeze([1350, 2700]),
  }),
  Object.freeze({
    id: 'lureRadius',
    icon: '◎',
    name: 'LURE RADIUS',
    baseValue: INITIAL_LURE_RADIUS,
    maxValue: 5,
    costs: Object.freeze([1450, 2900]),
  }),
  Object.freeze({
    id: 'maxPickups',
    icon: '⊕',
    name: 'BAIT SPAWNS',
    baseValue: INITIAL_MAX_PICKUPS,
    maxValue: 5,
    costs: Object.freeze([1550, 3050]),
  }),
  Object.freeze({
    id: 'throwPower',
    icon: '»',
    name: 'THROW POWER',
    baseValue: INITIAL_THROW_POWER,
    maxValue: 4,
    costs: Object.freeze([1650, 3200]),
  }),
  Object.freeze({
    id: 'poisonLevel',
    icon: '☠',
    name: 'POISON BAIT',
    baseValue: 0,
    maxValue: 5,
    costs: Object.freeze([1800, 2550, 3400, 4350, 5400]),
  }),
  Object.freeze({
    id: 'maxActiveBaits',
    icon: '●●',
    name: 'MULTI-BAIT',
    baseValue: DEFAULT_MAX_ACTIVE_BAITS,
    maxValue: 2,
    costs: Object.freeze([3000]),
  }),
]);

export function createDefaultUpgrades({
  maxAmmo = INITIAL_MAX_AMMO,
  lureRadius = INITIAL_LURE_RADIUS,
  maxPickups = INITIAL_MAX_PICKUPS,
  throwPower = INITIAL_THROW_POWER,
  poisonLevel = 0,
  maxActiveBaits = DEFAULT_MAX_ACTIVE_BAITS,
} = {}) {
  return {
    maxAmmo,
    lureRadius,
    maxPickups,
    throwPower,
    poisonLevel,
    maxActiveBaits,
    lifePurchases: 0,
  };
}

function getItemProgress(item, state) {
  const upg = state.upgrades;
  if (item.id === 'extraLife') {
    const maxLives = state.maxLives ?? state.lives;
    const isMax = maxLives >= item.maxValue;
    const stepIdx = Math.min(upg.lifePurchases, item.costs.length - 1);
    const cost = isMax ? null : item.costs[stepIdx];
    const totalPips = item.maxValue;
    const filledPips = Math.min(totalPips, Math.max(0, maxLives));
    const description = isMax
      ? `EXTRA LIVES MAXED (${maxLives}/${MAX_LIVES_CAP}). FULL REFILL ON STAGE START.`
      : `+1 MAX LIFE (${maxLives} -> ${maxLives + 1}). REFILLED EVERY NEW STAGE.`;
    return { filledPips, totalPips, isMax, cost, description };
  }

  const currentVal = upg[item.id];
  const stepIdx = currentVal - item.baseValue;
  const totalPips = item.costs.length;
  const filledPips = Math.min(totalPips, Math.max(0, stepIdx));
  const isMax = currentVal >= item.maxValue;
  const cost = isMax ? null : item.costs[stepIdx];

  let description = '';
  if (item.id === 'maxAmmo') {
    description = isMax
      ? `MAX AMMO AT CAPACITY (${currentVal}).`
      : `+1 MAX AMMO (${currentVal} -> ${currentVal + 1}). CARRY MORE BAIT.`;
  } else if (item.id === 'lureRadius') {
    description = isMax
      ? `LURE RADIUS MAXED (${currentVal} TILES).`
      : `+1 LURE RADIUS (${currentVal} -> ${currentVal + 1} TILES). WIDER LURE.`;
  } else if (item.id === 'maxPickups') {
    description = isMax
      ? `BAIT SPAWNS MAXED (${currentVal} ON STAGE).`
      : `+1 BAIT SPAWNS (${currentVal} -> ${currentVal + 1} ON STAGE). MORE [+] PICKUPS.`;
  } else if (item.id === 'throwPower') {
    description = isMax
      ? `THROW POWER MAXED (${currentVal} CELLS).`
      : `+1 THROW POWER (${currentVal} -> ${currentVal + 1} CELLS). LONGER SHOT.`;
  } else if (item.id === 'poisonLevel') {
    const nextLv = currentVal + 1;
    const nextSlow = Math.round((BAIT_SLOWDOWN_PERCENT + nextLv * POISON_SLOW_STEP) * 100);
    const nextDizzy = nextLv * Math.round(POISON_DIZZY_STEP * 100);
    const maxSlow = Math.round((BAIT_SLOWDOWN_PERCENT + item.maxValue * POISON_SLOW_STEP) * 100);
    const maxDizzy = item.maxValue * Math.round(POISON_DIZZY_STEP * 100);
    description = isMax
      ? `POISON MAXED: ${maxSlow}% SLOW & +${maxDizzy}% DIZZY RATE.`
      : `POISON LV ${nextLv}: ${nextSlow}% SLOW & +${nextDizzy}% DIZZY RATE.`;
  } else if (item.id === 'maxActiveBaits') {
    description = isMax
      ? 'MULTI-BAIT UNLOCKED (2 ACTIVE BAITS).'
      : 'MULTI-BAIT (1 -> 2 ACTIVE). SET 1-2 HOOK TRAPS!';
  }

  return { filledPips, totalPips, isMax, cost, description };
}

export function buildPipMeter(filled, total) {
  return `[${'■'.repeat(filled)}${'□'.repeat(Math.max(0, total - filled))}]`;
}

export function getShopItemsView(state) {
  return SHOP_CATALOG.map((item) => {
    const prog = getItemProgress(item, state);
    const affordable = !prog.isMax && prog.cost !== null && state.walletPoints >= prog.cost;
    return {
      id: item.id,
      icon: item.icon,
      name: item.name,
      filledPips: prog.filledPips,
      totalPips: prog.totalPips,
      pipMeter: buildPipMeter(prog.filledPips, prog.totalPips),
      cost: prog.cost,
      isMax: prog.isMax,
      affordable,
      description: prog.description,
    };
  });
}

export function purchaseUpgrade(state, upgradeId) {
  if (state.status !== GAME_STATUS.SHOP) {
    state.events.push({ type: 'purchase_failed', reason: 'not_in_shop' });
    return false;
  }

  const item = SHOP_CATALOG.find((entry) => entry.id === upgradeId);
  if (!item) {
    state.events.push({ type: 'purchase_failed', reason: 'unknown_item' });
    return false;
  }

  const prog = getItemProgress(item, state);
  if (prog.isMax || prog.cost === null) {
    state.events.push({ type: 'purchase_failed', reason: 'maxed', upgradeId });
    return false;
  }

  if (state.walletPoints < prog.cost) {
    state.events.push({ type: 'purchase_failed', reason: 'insufficient_points', upgradeId });
    return false;
  }

  state.walletPoints -= prog.cost;
  if (upgradeId === 'extraLife') {
    state.maxLives = Math.min(MAX_LIVES_CAP, (state.maxLives ?? state.lives) + 1);
    state.lives = state.maxLives;
    state.upgrades.lifePurchases += 1;
  } else {
    state.upgrades[upgradeId] += 1;
    // Sync active bug stats cleanly if inspected before next stage
    if (upgradeId === 'maxAmmo') state.bug.maxAmmo = state.upgrades.maxAmmo;
    if (upgradeId === 'lureRadius') state.bug.lureRadius = state.upgrades.lureRadius;
    if (upgradeId === 'maxPickups') state.maxPickups = state.upgrades.maxPickups;
    if (upgradeId === 'throwPower') state.bug.throwPower = state.upgrades.throwPower;
    if (upgradeId === 'maxActiveBaits') state.bug.maxActiveBaits = state.upgrades.maxActiveBaits;
  }

  state.events.push({
    type: 'upgrade_bought',
    upgradeId,
    cost: prog.cost,
    walletPoints: state.walletPoints,
  });
  return true;
}
