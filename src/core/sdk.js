// CrazyGames SDK v3 wrapper with graceful fallbacks when the SDK is unavailable
// (local dev, offline, or hosted elsewhere). Every call is safe to make.
const state = {
  sdk: null,
  env: 'disabled',
  ready: false,
  gameplay: false,
  loading: false,
  adPlaying: false,
  adRequested: false,
  adblock: false,
  settings: { muteAudio: false, disableChat: false },
  listeners: [],
  authListeners: [],
  user: null,
  systemInfo: null,
  banners: {},
  bannersOff: false,
  bannerListeners: [],
};

const urlMute = /[?&]muteAudio=true/.test(location.search);

export const SDK = {
  get env() { return state.env; },
  get available() { return !!state.sdk && state.env !== 'disabled'; },
  get adPlaying() { return state.adPlaying; },
  get adBusy() { return state.adRequested; },
  get adblock() { return state.adblock; },
  get settings() { return state.settings; },
  get user() { return state.user; },
  get gameplayOn() { return state.gameplay; },
  /** 'desktop' | 'tablet' | 'mobile' from CrazyGames device detection, or null when unknown */
  get deviceType() {
    const t = state.systemInfo && state.systemInfo.device && state.systemInfo.device.type;
    return t || null;
  },
  get isApp() {
    const a = state.systemInfo && state.systemInfo.applicationType;
    return a === 'google_play_store' || a === 'apple_store';
  },
  get accountsAvailable() {
    try { return this.available && !!state.sdk.user && !!state.sdk.user.isUserAccountAvailable; } catch (e) { return false; }
  },

  async init() {
    if (urlMute) state.settings.muteAudio = true;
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
      try { state.systemInfo = cg.user && cg.user.systemInfo ? cg.user.systemInfo : null; } catch (e) { /* ignore */ }
      // adblock status (async; rewarded buttons show a notice when an ad blocker is detected)
      try {
        if (cg.ad && cg.ad.hasAdblock) Promise.resolve(cg.ad.hasAdblock()).then((r) => { state.adblock = !!r; }).catch(() => {});
      } catch (e) { /* ignore */ }
      // auth: the user is fetched once here and again only when the auth state changes
      try {
        if (cg.user && cg.user.addAuthListener) {
          cg.user.addAuthListener((user) => {
            state.user = user || null;
            state.authListeners.forEach((l) => { try { l(state.user); } catch (e) { console.error(e); } });
          });
        }
      } catch (e) { /* ignore */ }
      await this.fetchUser();
      return true;
    } catch (e) {
      console.warn('[sdk] unavailable:', e && e.message);
      state.sdk = null;
      state.env = 'disabled';
      return false;
    }
  },

  async fetchUser() {
    if (!this.accountsAvailable) { state.user = null; return null; }
    try { state.user = (await state.sdk.user.getUser()) || null; } catch (e) { state.user = null; }
    return state.user;
  },

  async showAuthPrompt() {
    if (!this.accountsAvailable) return null;
    try { return await state.sdk.user.showAuthPrompt(); } catch (e) { return null; }
  },

  onSettings(fn) { state.listeners.push(fn); },
  onAuth(fn) { state.authListeners.push(fn); },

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
  /** Only from the per-frame gameplay state machine in main.js (deduplicated here as well). */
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
  reportCompletion(pct) {
    try { state.sdk && state.sdk.game.reportGameCompletedPercentage && state.sdk.game.reportGameCompletedPercentage(Math.max(0, Math.min(100, Math.round(pct)))); } catch (e) { /* ignore */ }
  },
  setContext(ctx) {
    try { state.sdk && state.sdk.game.setGameContext && state.sdk.game.setGameContext(ctx); } catch (e) { /* ignore */ }
  },

  /**
   * type: 'midgame' | 'rewarded'. hooks: { onStart, onEnd(success:boolean, error) }
   * onStart fires on adStarted (mute there, never at request time); onEnd fires exactly once,
   * on adFinished (true) or adError (false). Without the SDK: midgame resolves at once with no ad,
   * rewarded resolves as success so local builds stay playable.
   */
  requestAd(type, hooks = {}) {
    if (state.adRequested) { hooks.onEnd && hooks.onEnd(false, { code: 'busy' }); return; }
    state.adRequested = true;
    let ended = false;
    const done = (ok, err) => {
      if (ended) return;
      ended = true;
      state.adPlaying = false;
      state.adRequested = false;
      try { hooks.onEnd && hooks.onEnd(ok, err); } catch (e) { console.error(e); }
    };
    if (!this.available) {
      // ad preview (test builds): simulate a short video so every ad moment is visible
      if (this.adPreview) { hooks.onStart && hooks.onStart(); setTimeout(() => done(true), type === 'rewarded' ? 2200 : 1800); return; }
      if (type === 'rewarded') { hooks.onStart && hooks.onStart(); setTimeout(() => done(true), 400); }
      else setTimeout(() => done(false, { code: 'noSdk' }), 0);
      return;
    }
    try {
      state.sdk.ad.requestAd(type, {
        adStarted: () => { state.adPlaying = true; try { hooks.onStart && hooks.onStart(); } catch (e) { console.error(e); } },
        adFinished: () => done(true),
        adError: (err) => { if (!err || err.code !== 'adCooldown') console.warn('[sdk] ad error', err); done(false, err); },
      });
    } catch (e) {
      done(false, { code: 'other' });
    }
  },

  // ---- in-game banners (menu screens only, never during gameplay: see syncBanner in main.js)
  /** true once CrazyGames says banners can't run this session (Basic Launch, Kids mode, mobile app, refresh cap) */
  get bannersOff() { return state.bannersOff; },
  /** fn() runs once banners turn out to be unavailable, so the reserved space can be released */
  onBannersOff(fn) { state.bannerListeners.push(fn); },
  /** test builds outside CrazyGames (window.__adPreview): show where every ad goes, with placeholders */
  get adPreview() { return !this.available && !!window.__adPreview; },
  /**
   * Fills the container `id` (already on screen at its final size). opts: { width, height } for a fixed
   * size, or { responsive: true } to let CrazyGames pick the best-paying size that fits the container.
   * Returns true when a banner is (or will be) showing.
   */
  showBanner(id, opts = {}) {
    if (this.adPreview) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<div class="adph"><b>AD</b><span>CrazyGames banner<br>${el.offsetWidth}×${el.offsetHeight}</span></div>`;
      return true;
    }
    if (!this.available || !state.sdk.banner || state.bannersOff) return false;
    const B = state.banners[id] || (state.banners[id] = { shown: false, lastReq: -1e9, retry: null });
    if (B.shown) return true;
    B.shown = true;
    const go = () => {
      B.retry = null;
      if (!B.shown) return;
      B.lastReq = performance.now();
      try {
        const api = state.sdk.banner;
        const p = opts.responsive && api.requestResponsiveBanner ? api.requestResponsiveBanner(id) : api.requestBanner({ id, width: opts.width, height: opts.height });
        if (p && p.catch) p.catch((e) => {
          const code = e && e.code;
          if (code === 'bannersDisabled' || code === 'bannersDisabledBasicLaunch' || code === 'bannersDisabledMobileApp' || code === 'maxRefreshReached') {
            if (!state.bannersOff) { state.bannersOff = true; state.bannerListeners.forEach((f) => { try { f(); } catch (err) { /* ignore */ } }); }
          }
          else if ((code === 'bannerCooldown' || code === 'unfilled' || code === 'notVisible') && B.shown && !B.retry) B.retry = setTimeout(go, 21000);
        });
      } catch (e) { /* ignore */ }
    };
    // CrazyGames needs 20 s between requests for the same container
    const wait = Math.max(0, 21000 - (performance.now() - B.lastReq));
    if (wait > 0) B.retry = setTimeout(go, wait); else go();
    return true;
  },
  hideBanner(id) {
    if (this.adPreview) { const el = document.getElementById(id); if (el) el.innerHTML = ''; return; }
    const B = state.banners[id];
    if (!B) return;
    if (B.retry) { clearTimeout(B.retry); B.retry = null; }
    if (!B.shown) return;
    B.shown = false;
    try { state.sdk && state.sdk.banner && state.sdk.banner.clearBanner(id); } catch (e) { /* ignore */ }
  },

  // ---- persistent data: the CrazyGames Data module is the single source of truth on CrazyGames
  // (cloud save for signed-in players, SDK-managed local storage for guests). Read at boot and
  // on auth change only; written only when the saved progress actually changes.
  getItem(key) {
    if (this.available && state.sdk.data) {
      try { return state.sdk.data.getItem(key); } catch (e) { console.warn('[sdk] data.getItem failed', e); }
    }
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  },
  setItem(key, value) {
    if (this.available && state.sdk.data) {
      try { state.sdk.data.setItem(key, value); return; } catch (e) { console.warn('[sdk] data.setItem failed', e); }
    }
    try { window.localStorage.setItem(key, value); } catch (e) { /* ignore */ }
  },
};
