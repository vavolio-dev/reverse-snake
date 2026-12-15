/**
 * Renders a crisp dual-monitor pixel SVG icon showing the two Nokia LCD palettes
 * (Classic Olive vs. Mint Backlight), bringing the next-to-activate theme forward.
 */
export function renderPaletteIcon(currentPalette = 'classic') {
  const isClassic = currentPalette !== 'backlight';
  const backFill = isClassic ? '#9BBC0F' : '#C7F0D8';
  const backStroke = isClassic ? '#0F380F' : '#1A2B1A';
  const frontFill = isClassic ? '#C7F0D8' : '#9BBC0F';
  const frontStroke = isClassic ? '#1A2B1A' : '#0F380F';

  return `<svg width="20" height="14" viewBox="0 0 20 14" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="1" y="1" width="11" height="8" fill="${backFill}" stroke="${backStroke}" stroke-width="1"/>
    <rect x="3" y="3" width="3" height="2" fill="${backStroke}"/>
    <rect x="7" y="4" width="3" height="3" fill="${backStroke}"/>
    <rect x="8" y="4" width="11" height="9" fill="${frontFill}" stroke="${frontStroke}" stroke-width="1"/>
    <rect x="10" y="6" width="3" height="2" fill="${frontStroke}"/>
    <rect x="14" y="7" width="3" height="3" fill="${frontStroke}"/>
  </svg>`;
}

/**
 * Renders a crisp pixel speaker SVG icon (with sound waves when unmuted, slash when muted).
 */
export function renderSoundIcon(muted = false) {
  const waveOrMute = muted
    ? `<rect x="11" y="4" width="2" height="2" fill="currentColor"/>
       <rect x="13" y="6" width="2" height="2" fill="currentColor"/>
       <rect x="15" y="4" width="2" height="2" fill="currentColor"/>
       <rect x="11" y="8" width="2" height="2" fill="currentColor"/>
       <rect x="15" y="8" width="2" height="2" fill="currentColor"/>`
    : `<rect x="11" y="5" width="1.5" height="4" fill="currentColor"/>
       <rect x="13.5" y="3" width="1.5" height="8" fill="currentColor"/>
       <rect x="16" y="4" width="1.5" height="6" fill="currentColor"/>`;

  return `<svg width="18" height="14" viewBox="0 0 18 14" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="2" y="5" width="3" height="4" fill="currentColor"/>
    <rect x="5" y="4" width="2" height="6" fill="currentColor"/>
    <rect x="7" y="2" width="2" height="10" fill="currentColor"/>
    ${waveOrMute}
  </svg>`;
}

/**
 * Renders a crisp pixel beamed-eighth-note SVG icon (with diagonal mute slash when muted).
 */
export function renderMusicIcon(muted = false) {
  const slash = muted
    ? `<rect x="2" y="10" width="3" height="2" fill="currentColor"/>
       <rect x="5" y="8" width="3" height="2" fill="currentColor"/>
       <rect x="8" y="6" width="3" height="2" fill="currentColor"/>
       <rect x="11" y="4" width="3" height="2" fill="currentColor"/>
       <rect x="14" y="2" width="2" height="2" fill="currentColor"/>`
    : '';

  return `<svg width="16" height="14" viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="5" y="2" width="8" height="2" fill="currentColor"/>
    <rect x="5" y="4" width="2" height="7" fill="currentColor"/>
    <rect x="11" y="4" width="2" height="6" fill="currentColor"/>
    <rect x="2" y="9" width="4" height="3" fill="currentColor"/>
    <rect x="8" y="8" width="4" height="3" fill="currentColor"/>
    ${slash}
  </svg>`;
}

/**
 * Renders a crisp pixel question-mark SVG icon for the Help / Lore button.
 */
export function renderHelpIcon() {
  return `<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="4" y="2" width="6" height="2" fill="currentColor"/>
    <rect x="3" y="3" width="2" height="2" fill="currentColor"/>
    <rect x="9" y="3" width="2" height="3" fill="currentColor"/>
    <rect x="6" y="6" width="3" height="2" fill="currentColor"/>
    <rect x="6" y="8" width="2" height="1" fill="currentColor"/>
    <rect x="6" y="10" width="2" height="2" fill="currentColor"/>
  </svg>`;
}

/**
 * Renders a crisp pixel hand icon with the thumb on the right ('right', 25:75)
 * or mirrored on the left ('left', 75:25).
 */
export function renderHandIcon(handedness = 'right') {
  const isLeft = handedness === 'left';
  const transformAttr = isLeft ? ' transform="translate(16 0) scale(-1 1)"' : '';

  return `<svg width="16" height="14" viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true">
    <g${transformAttr}>
      <rect x="2" y="2" width="2" height="6" fill="currentColor"/>
      <rect x="4" y="1" width="2" height="7" fill="currentColor"/>
      <rect x="6" y="1" width="2" height="7" fill="currentColor"/>
      <rect x="8" y="3" width="2" height="5" fill="currentColor"/>
      <rect x="2" y="7" width="8" height="5" fill="currentColor"/>
      <rect x="10" y="6" width="2" height="5" fill="currentColor"/>
      <rect x="12" y="5" width="2" height="3" fill="currentColor"/>
      <rect x="4" y="12" width="6" height="1" fill="currentColor"/>
    </g>
  </svg>`;
}

/**
 * Renders a crisp pixel Pause (||) or Resume (▶) SVG icon.
 */
export function renderPauseIcon(isPaused = false) {
  if (isPaused) {
    return `<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="3" y="2" width="2" height="10" fill="currentColor"/>
      <rect x="5" y="3" width="2" height="8" fill="currentColor"/>
      <rect x="7" y="4" width="2" height="6" fill="currentColor"/>
      <rect x="9" y="5" width="2" height="4" fill="currentColor"/>
      <rect x="11" y="6" width="1" height="2" fill="currentColor"/>
    </svg>`;
  }

  return `<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="3" y="2" width="3" height="10" fill="currentColor"/>
    <rect x="8" y="2" width="3" height="10" fill="currentColor"/>
  </svg>`;
}
