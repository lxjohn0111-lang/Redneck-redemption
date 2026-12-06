// CrazyGames SDK v3 wrapper with graceful fallbacks when the SDK is unavailable
// (local dev, offline, or hosted elsewhere). Every call is safe to make.
const state = {
  sdk: null,
  env: 'disabled',
  ready: false,
  gameplay: false,
  loading: false,
  adPlaying: false,
  settings: { muteAudio: false, disableChat: false },
  listeners: [],
};

export const SDK = {
  get env() { return state.env; },
  get available() { return !!state.sdk && state.env !== 'disabled'; },
  get adPlaying() { return state.adPlaying; },
  get settings() { return state.settings; },

  async init() {
    try {
      const cg = window.CrazyGames && window.CrazyGames.SDK;
      if (!cg) return false;
      await Promise.race([cg.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('sdk timeout')), 6000))]);
      state.sdk = cg;
      state.env = cg.environment || 'local';
      state.ready = true;
      try {
        if (cg.game && cg.game.settings) state.settings = { ...state.settings, ...cg.game.settings };
        if (cg.game && cg.game.addSettingsChangeListener) {
          cg.game.addSettingsChangeListener((s) => {
            state.settings = { ...state.settings, ...s };
            state.listeners.forEach((l) => l(state.settings));
          });
        }
      } catch (e) { /* ignore */ }
      return true;
    } catch (e) {
      console.warn('[sdk] unavailable:', e && e.message);
      state.sdk = null;
      state.env = 'disabled';
      return false;
    }
  },

  onSettings(fn) { state.listeners.push(fn); },

  loadingStart() {
    if (state.loading) return;
    state.loading = true;
    try { state.sdk && state.sdk.game.loadingStart(); } catch (e) { /* ignore */ }
  },
  loadingStop() {
    if (!state.loading) return;
    state.loading = false;
    try { state.sdk && state.sdk.game.loadingStop(); } catch (e) { /* ignore */ }
  },
  gameplayStart() {
    if (state.gameplay) return;
    state.gameplay = true;
    try { state.sdk && state.sdk.game.gameplayStart(); } catch (e) { /* ignore */ }
  },
  gameplayStop() {
    if (!state.gameplay) return;
    state.gameplay = false;
    try { state.sdk && state.sdk.game.gameplayStop(); } catch (e) { /* ignore */ }
  },
  happytime() {
    try { state.sdk && state.sdk.game.happytime(); } catch (e) { /* ignore */ }
  },

  /**
   * type: 'midgame' | 'rewarded'. hooks: { onStart, onEnd(success:boolean) }
   * Without the SDK, midgame resolves immediately (no ad) and rewarded
   * resolves as success so the game stays playable in local builds.
   */
  requestAd(type, hooks = {}) {
    const done = (ok) => {
      state.adPlaying = false;
      try { hooks.onEnd && hooks.onEnd(ok); } catch (e) { console.error(e); }
    };
    if (!this.available) {
      // local/dev fallback
      if (type === 'rewarded') { hooks.onStart && hooks.onStart(); setTimeout(() => done(true), 400); }
      else done(false);
      return;
    }
    try {
      state.sdk.ad.requestAd(type, {
        adStarted: () => { state.adPlaying = true; hooks.onStart && hooks.onStart(); },
        adFinished: () => done(true),
        adError: (err) => { console.warn('[sdk] ad error', err); done(type === 'midgame'); },
      });
    } catch (e) {
      done(false);
    }
  },

  // ---- persistent data (CrazyGames cloud save when available, else localStorage)
  getItem(key) {
    if (this.available && state.sdk.data) {
      try { return state.sdk.data.getItem(key); } catch (e) { console.warn('[sdk] data.getItem failed', e); }
    }
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  },
  setItem(key, value) {
    // On CrazyGames the data module is the single source of truth (cloud save for
    // signed-in players, SDK-managed local storage for guests).
    if (this.available && state.sdk.data) {
      try { state.sdk.data.setItem(key, value); return; } catch (e) { console.warn('[sdk] data.setItem failed', e); }
    }
    try { window.localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  },
};
