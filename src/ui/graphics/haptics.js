export const HAPTIC_PATTERNS = Object.freeze({
  SWIPE: 15,
  THROW: 20,
  AMMO_PICKUP: 45,
  BUG_DEATH: Object.freeze([90, 40, 140]),
});

/**
 * Safely triggers device vibration when supported by the browser/device.
 */
export function triggerHaptic(pattern) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      return navigator.vibrate(pattern);
    } catch {
      return false;
    }
  }
  return false;
}
