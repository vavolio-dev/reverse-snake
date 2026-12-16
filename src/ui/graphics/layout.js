/**
 * Determines whether the current browser should use the mobile-first layout
 * (swipe controls + bottom Throw Bait touch pad) vs desktop layout (1.5x scaled LCD, keyboard).
 */
export function isMobileLayout({
  hasCoarsePointer = false,
  maxTouchPoints = 0,
  viewportWidth = 1024,
} = {}) {
  if (hasCoarsePointer) return true;
  if (maxTouchPoints > 0 && viewportWidth <= 900) return true;
  return viewportWidth <= 768;
}

export function detectBrowserMobileLayout() {
  if (typeof window === 'undefined') return false;
  const hasCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return isMobileLayout({
    hasCoarsePointer,
    maxTouchPoints,
    viewportWidth: window.innerWidth || 1024,
  });
}
