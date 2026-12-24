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
  tried: false,
};

const urlMute = /[?&]muteAudio=true/.test(location.search);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** resolves with the promise's value, or `fallback` after `ms` (nothing at boot may hang on the SDK) */
const within = (p, ms, fallback) => Promise.race([Promise.resolve(p).catch(() => fallback), wait(ms).then(() => fallback)]);
/**
 * The SDK <script> loads async (index.html), so an ad blocker that blocks or stalls it can never
 * hold up the page: the loading screen shows at once and the game starts without the SDK.
 */
async function sdkScript(ms) {
  // hosted without the SDK tag (local test pages): nothing to wait for
  if (!(window.CrazyGames && window.CrazyGames.SDK) && !document.querySelector('script[src*="sdk.crazygames.com"]')) return null;
  const t0 = performance.now();
  for (;;) {
    const cg = window.CrazyGames && window.CrazyGames.SDK;
    if (cg) return cg;
    if (window.__cgSdk === 'fail' || performance.now() - t0 > ms) return null;
    await wait(40);
  }
}

export const SDK = {
  get env() { return state.env; },
  get available() { return !!state.sdk && state.env !== 'disabled'; },
  get adPlaying() { return state.adPlaying; },
  get adBusy() { return state.adRequested; },
  /** true when an ad blocker is on (or the SDK itself was blocked): video rewards are then unavailable */
  get adblock() { return !this.adPreview && (state.adblock || window.__cgSdk === 'fail'); },
  /** no video ads this session (ad blocker, or the SDK never came up): video buttons are shown as off */
  get videosOff() { return !this.adPreview && (this.adblock || (state.tried && !state.sdk)); },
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
    try { return await this._init(); } finally { state.tried = true; }
  },

  async _init() {
    if (urlMute) state.settings.muteAudio = true;
    try {
      const cg = await sdkScript(6000);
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
        if (cg.ad && cg.ad.hasAdblock) Promise.resolve(cg.ad.hasAdblock()).then((r) => { state.adblock = !!r; if (r) this._bannersOff(); }).catch(() => {});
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
    try { state.user = (await within(state.sdk.user.getUser(), 3000, null)) || null; } catch (e) { state.user = null; }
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
    let ended = false, started = false, guard = null;
    const done = (ok, err) => {
      if (ended) return;
      ended = true;
      clearTimeout(guard);
      state.adPlaying = false;
      state.adRequested = false;
      try { hooks.onEnd && hooks.onEnd(ok, err); } catch (e) { console.error(e); }
    };
    if (!this.available) {
      // ad preview (test builds): simulate a short video so every ad moment is visible
      if (this.adPreview) { hooks.onStart && hooks.onStart(); setTimeout(() => done(true), type === 'rewarded' ? 2200 : 1800); return; }
      // no SDK (blocked or offline): no video, so no reward; the game simply carries on
      setTimeout(() => done(false, { code: 'noSdk' }), 0);
      return;
    }
    // watchdog: an ad that never starts (blocked request) or never reports back can't freeze the game
    guard = setTimeout(() => { if (!started) done(false, { code: 'timeout' }); }, 12000);
    try {
      state.sdk.ad.requestAd(type, {
        adStarted: () => {
          if (ended) return;
          started = true;
          state.adPlaying = true;
          clearTimeout(guard);
          guard = setTimeout(() => done(false, { code: 'timeout' }), 150000);
          try { hooks.onStart && hooks.onStart(); } catch (e) { console.error(e); }
        },
        adFinished: () => done(true),
        adError: (err) => { if (!err || err.code !== 'adCooldown') console.warn('[sdk] ad error', err); done(false, err); },
      });
    } catch (e) {
      done(false, { code: 'other' });
    }
  },

  // ---- in-game banners (menu screens only, never during gameplay: see syncBanner in main.js)
  /** true once CrazyGames says banners can't run this session (Basic Launch, Kids mode, mobile app, refresh cap, ad blocker) */
  get bannersOff() { return state.bannersOff; },
  /** fn() runs once banners turn out to be unavailable, so the reserved space can be released */
  onBannersOff(fn) { state.bannerListeners.push(fn); },
  _bannersOff() {
    if (state.bannersOff) return;
    state.bannersOff = true;
    state.bannerListeners.forEach((f) => { try { f(); } catch (err) { /* ignore */ } });
  },
  /** test builds outside CrazyGames (window.__adPreview or ?adpreview): show where every ad goes */
  get adPreview() { return !this.available && (!!window.__adPreview || /[?&]adpreview/.test(location.search)); },
  /** debug: per-container banner state */
  get bannerState() { return state.banners; },
  /**
   * The container `id` is on screen at its final size (opts.size 'WxH'). A banner that is still
   * loaded shows again at once (hidden containers keep theirs); a new one is requested when there is
   * none yet or the shown one is older than the 20 s refresh limit. Requests wait a moment for the
   * screen to settle, and failed ones are retried (not visible yet: fast, cooldown / no fill: 21 s).
   */
  showBanner(id, opts = {}) {
    if (this.adPreview) {
      const el = document.getElementById(id);
      if (el && !el.firstChild) el.innerHTML = `<div class="adph"><b>AD</b><span>CrazyGames banner<br>${el.offsetWidth}×${el.offsetHeight}</span></div>`;
      return true;
    }
    if (!this.available || !state.sdk.banner || state.bannersOff) return false;
    const B = state.banners[id] || (state.banners[id] = { wanted: false, filled: false, lastReq: -1e9, retry: null, fails: 0, size: '' });
    if (opts.size && B.size && B.size !== opts.size) this.clearBanner(id);
    B.size = opts.size || B.size;
    B.wanted = true;
    if (B.retry) return true; // a request is already on its way
    const age = performance.now() - B.lastReq;
    if (B.filled && age < 21000) return true; // the loaded banner shows again right away
    this._queueBanner(id, opts, Math.max(350, B.filled ? 21000 - age : 0));
    return true;
  },
  _queueBanner(id, opts, delay) {
    const B = state.banners[id];
    clearTimeout(B.retry);
    B.retry = setTimeout(() => this._requestBanner(id, opts), delay);
  },
  _requestBanner(id, opts) {
    const B = state.banners[id];
    B.retry = null;
    if (!B.wanted || state.bannersOff) return;
    const el = document.getElementById(id);
    if (!el || !el.getClientRects().length) return;
    // CrazyGames needs 20 s between requests for one container
    const age = performance.now() - B.lastReq;
    if (age < 21000) { this._queueBanner(id, opts, 21000 - age); return; }
    B.lastReq = performance.now();
    const ok = () => { B.filled = true; B.fails = 0; };
    const fail = (e) => {
      const code = e && e.code;
      if (code === 'bannersDisabled' || code === 'bannersDisabledBasicLaunch' || code === 'bannersDisabledMobileApp' || code === 'maxRefreshReached') { this._bannersOff(); return; }
      if (!B.wanted) return;
      B.fails++;
      if (code === 'notVisible') { B.lastReq = -1e9; this._queueBanner(id, opts, Math.min(21000, 1200 * 2 ** (B.fails - 1))); }
      else if (code === 'videoAdPlaying') { B.lastReq = -1e9; this._queueBanner(id, opts, 3000); }
      else this._queueBanner(id, opts, 21000);
    };
    try {
      const api = state.sdk.banner;
      const p = opts.responsive && api.requestResponsiveBanner ? api.requestResponsiveBanner(id) : api.requestBanner({ id, width: opts.width, height: opts.height });
      if (p && p.then) p.then(ok, fail); else ok();
    } catch (e) { fail(e); }
  },
  /** the container left the screen: keep its banner (shown again instantly next time), stop requests */
  hideBanner(id) {
    const B = state.banners[id];
    if (!B) return;
    B.wanted = false;
    if (B.retry) { clearTimeout(B.retry); B.retry = null; }
  },
  /** remove the banner for good (container resized, or banners switched off) */
  clearBanner(id) {
    if (this.adPreview) { const el = document.getElementById(id); if (el) el.innerHTML = ''; return; }
    const B = state.banners[id];
    if (!B) return;
    if (B.retry) { clearTimeout(B.retry); B.retry = null; }
    if (B.filled) { try { state.sdk && state.sdk.banner && state.sdk.banner.clearBanner(id); } catch (e) { /* ignore */ } }
    B.filled = false;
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
