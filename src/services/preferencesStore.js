const STORAGE_KEYS = {
  RECORDS: 'reverse_snake_records_v1',
  HELP_SEEN: 'reverse_snake_help_seen_v30',
  HANDEDNESS: 'reverse_snake_handedness_v1',
};

/**
 * Browser storage wrapper for user preferences and local Top-5 fallback records.
 */
export function createPreferencesStore(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  function safeGet(key) {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      if (storage) {
        storage.setItem(key, value);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  return {
    getHandedness() {
      return safeGet(STORAGE_KEYS.HANDEDNESS) === 'left' ? 'left' : 'right';
    },

    setHandedness(handedness) {
      safeSet(STORAGE_KEYS.HANDEDNESS, handedness === 'left' ? 'left' : 'right');
    },

    hasSeenHelp() {
      return Boolean(safeGet(STORAGE_KEYS.HELP_SEEN));
    },

    markHelpSeen() {
      safeSet(STORAGE_KEYS.HELP_SEEN, '1');
    },

    loadRecords() {
      const raw = safeGet(STORAGE_KEYS.RECORDS);
      if (!raw) return { highScore: 0, bestLength: 0, entries: [] };
      try {
        const parsed = JSON.parse(raw);
        return {
          highScore: Number(parsed.highScore) || 0,
          bestLength: Number(parsed.bestLength) || 0,
          entries: Array.isArray(parsed.entries) ? parsed.entries : [],
        };
      } catch {
        return { highScore: 0, bestLength: 0, entries: [] };
      }
    },

    saveRecords(records) {
      safeSet(STORAGE_KEYS.RECORDS, JSON.stringify(records));
    },
  };
}
