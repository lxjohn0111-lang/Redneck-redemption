// Rewarded-ad boosts. Every reward:
//  - is optional and offered only on menu screens (never over active gameplay),
//  - shows a clear video icon, is granted only on adFinished (never on adError),
//  - has a cooldown after it is claimed (shown as a timer on the button),
//  - never stacks: a running boost can't be re-bought or re-watched until it ends,
//  - (where it makes sense) can also be bought with in-game cash instead of watching an ad.
import { fmtMoney } from '../core/util.js';
import { SDK } from '../core/sdk.js';

export const VIDEO_ICON = '<svg class="vid" viewBox="0 0 24 24" aria-label="Watch a video ad"><rect x="1.5" y="4" width="21" height="16" rx="4.5"/><path d="M9.8 8.4v7.2l6-3.6z"/></svg>';

// Boost cards (Boosts screen + Dewey's "Boosts" tab)
export const BOOSTS = {
  lucky: { icon: '🍀', name: 'Lucky Charm', desc: 'Every pelt sells for DOUBLE for 3 minutes.', cd: 360, price: 120, buff: 'lucky', dur: 180 },
  xp: { icon: '📚', name: 'Campfire Tales', desc: 'Earn DOUBLE XP for 3 minutes. Level up faster!', cd: 360, price: 120, buff: 'xp', dur: 180 },
  cash: { icon: '💰', name: "Dewey's Tip Jar", desc: 'Dewey slips you some walking-around money.', cd: 300, price: null },
  heal: { icon: '🩹', name: "Dewey's Liniment", desc: 'Smells awful. Heals you right up to full.', cd: 240, price: 25 },
  hound: { icon: '🐕', name: 'Bloodhound', desc: 'Marks every animal within 300m for 3 minutes.', cd: 360, price: 90, buff: 'hound', dur: 180 },
  focus: { icon: '⏳', name: 'Iron Nerves', desc: 'Unlimited Focus slow-motion for 90 seconds.', cd: 300, price: 80, buff: 'focus', dur: 90 },
  tea: { icon: '🧉', name: 'Sweet Tea', desc: 'Unlimited sprint stamina for 3 minutes.', cd: 300, price: 60, buff: 'tea', dur: 180 },
  ammo: { icon: '🎒', name: 'Bottomless Bag', desc: 'No reloading for 2 minutes. Keep firing!', cd: 360, price: 90, buff: 'ammo', dur: 120 },
  coat: { icon: '🧥', name: 'Thick Coat', desc: 'Take half damage from critters for 3 minutes.', cd: 360, price: 80, buff: 'coat', dur: 180 },
  polish: { icon: '✨', name: 'Pelt Polish', desc: 'Your next 3 harvested pelts are Perfect ★★★.', cd: 480, price: 150 },
  haggle: { icon: '🤝', name: 'Haggle', desc: 'Your next purchase at Dewey\'s is 50% off.', cd: 480, price: null },
  call: { icon: '📯', name: 'Critter Call', desc: 'Blow the call: animals wander in close to you.', cd: 300, price: 70 },
};
export const BOOST_ORDER = ['lucky', 'xp', 'cash', 'hound', 'polish', 'ammo', 'focus', 'tea', 'coat', 'call', 'haggle', 'heal'];

// Situational rewarded placements (their own screens), each with its own cooldown key
export const REWARD_CD = {
  trial: 480, // borrow a weapon for 3 minutes (shop weapon cards)
  reroll: 180, // free bounty swap (bounty board)
  bounty2: 480, // double a bounty's payout (bounty board)
  revive: 600, // keep your cash after getting knocked out (not offered on every death)
  daily2: 0, // double the daily gift (once per day by design)
  trophy2: 0, // double a legendary's reward (once per legend by design)
};

export const TRIAL_TIME = 180;

export function tipAmount(level) { return 60 + level * 30; }

export function fmtCd(s) {
  s = Math.ceil(s);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class Rewards {
  constructor(game) {
    this.game = game;
  }

  get P() { return this.game.progress; }

  /** seconds until this reward can be claimed again */
  cooldown(id) {
    const t = (this.P.d.adcd && this.P.d.adcd[id]) || 0;
    return Math.max(0, (t - Date.now()) / 1000);
  }

  _startCd(id, sec) {
    if (!sec) return;
    if (!this.P.d.adcd) this.P.d.adcd = {};
    this.P.d.adcd[id] = Date.now() + sec * 1000;
  }

  /** is this boost currently running (and therefore can't be stacked)? */
  active(id) {
    const P = this.P, B = BOOSTS[id];
    if (B && B.buff) return (P.buffs[B.buff] || 0) > 0;
    if (id === 'polish') return (P.d.polish || 0) > 0;
    if (id === 'haggle') return !!P.d.haggle;
    if (id === 'heal') return this.game.player.health >= this.game.player.maxHealth;
    return false;
  }

  activeText(id) {
    const P = this.P, B = BOOSTS[id];
    if (B && B.buff) return `Active · ${fmtCd(P.buffs[B.buff])}`;
    if (id === 'polish') return `Active · ${P.d.polish} left`;
    if (id === 'haggle') return 'Active · next buy';
    if (id === 'heal') return 'Full health';
    return 'Active';
  }

  price(id) {
    const B = BOOSTS[id];
    return B ? B.price : null;
  }

  /** watch a rewarded ad for `id`, then grant(); cb(ok) afterwards */
  watch(id, grant, cb) {
    const g = this.game;
    if (SDK.videosOff) { g.hud.toast(SDK.adblock ? '🚫 Video rewards are off while an ad blocker is on' : '📺 Video rewards are unavailable right now'); cb && cb(false); return; }
    if (this.cooldown(id) > 0) { cb && cb(false); return; }
    g.runAd('rewarded', (ok) => {
      if (ok) {
        const B = BOOSTS[id];
        this._startCd(id, B ? B.cd : REWARD_CD[id] || 0);
        grant();
        this.P.save(true);
      } else {
        g.hud.toast('📺 No video available right now. Try again in a bit!');
      }
      cb && cb(ok);
    });
  }

  /** buy a boost with cash instead of an ad */
  buy(id) {
    const price = this.price(id);
    if (price === null || this.active(id)) return false;
    if (!this.P.spend(price)) return false;
    this.grantBoost(id, true);
    return true;
  }

  watchBoost(id, cb) {
    if (this.active(id)) { cb && cb(false); return; }
    this.watch(id, () => this.grantBoost(id, false), cb);
  }

  grantBoost(id, bought) {
    const g = this.game, P = this.P, B = BOOSTS[id];
    let sub = B.desc;
    switch (id) {
      case 'cash': { const n = tipAmount(P.level); P.addMoney(n); sub = `+${fmtMoney(n)} from Dewey's tip jar`; break; }
      case 'heal': g.player.health = g.player.maxHealth; sub = 'Patched up good as new!'; break;
      case 'polish': P.d.polish = 3; break;
      case 'haggle': P.d.haggle = true; break;
      case 'call': g.critterCall(); sub = 'Critters are wandering your way...'; break;
      default:
        if (B.buff) P.buffs[B.buff] = B.dur;
    }
    P.save(true);
    g.onBoost(B, sub, bought);
  }
}
