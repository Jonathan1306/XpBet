/* ============================================================
   RED BRIDGE — engine
   OSRS-style XP curve · 4 skills · slots (tab1) · slow train (tab2)
   All tuning constants live in CONFIG.
   ============================================================ */
'use strict';

/* ---------------- CONFIG (tune freely) ---------------- */
const CONFIG = {
  TICK_MS: 600,                 // training tick interval
  AUTOTRAIN_TICKS: 5,           // ticks per action if not tapping (5 * 600ms = 3s baseline)
  TAP_TICK_ADD: 1,              // each tap adds this many ticks immediately
  TAP_COMPLETE_MS: 320,         // completion beat: ring fills to 100%, holds this long, then resolves (just past the ring's 250ms transition)
  XP_POPUP_MS: 3000,            // skill XP popup duration after finger release (3s)
  MAX_LEVEL: 99,
  MAX_XP: 13034431,
  CONSUME_FRACTION: 0.10,       // finished goods refund 1/10 of production-stage XP to each skill in chain
  // --- Coin economy (shop currency) ---
  COIN_START: 200,              // starting coin balance
  COIN_RATE_TRAIN: 0.10,        // coins per completed training action = method XP × rate (min 1)
  COIN_RATE_WIN: 0.05,          // bonus coins on a slot win = net win × rate (min 1)
  // --- Shop boosts (temporary; STACKABLE timers; lazily expired by timestamp) ---
  // Each purchase adds `dur` to that boost's active timer (stacks on top of any
  // remaining time). `stackCap` is the hard ceiling on total active time, measured
  // from the moment of purchase — once reached, further buys are refused so coins
  // aren't wasted:
  //   · all active play-style buffs  → 1 hour  (3600000)
  //   · Night Shift (AFK / offline)  → 8 hours (28800000)
  //   Night Shift ships as a 1-hour ticket (dur) so the 8h max is 8 clean purchases.
  BOOSTS: [
    { id: 'xp',      name: 'XP Surge',     icon: '📈', price: 250, dur: 600000,  stackCap: 3600000,  desc: '+50% XP from slow training · stackable, max 1h' },
    { id: 'speed',   name: 'Swift Hands',  icon: '🫰', price: 300, dur: 600000,  stackCap: 3600000,  desc: 'Training actions finish 2 ticks sooner · stackable, max 1h' },
    { id: 'loot',    name: 'Loot Doubler', icon: '🎁', price: 350, dur: 600000,  stackCap: 3600000,  desc: 'Double slot loot on every win · stackable, max 1h' },
    { id: 'luck',    name: 'Lucky Charm',  icon: '🍀', price: 400, dur: 300000,  stackCap: 3600000,  desc: 'Better odds — losses less likely · stackable, max 1h' },
    { id: 'payout',  name: 'Fat Payouts',  icon: '💰', price: 450, dur: 300000,  stackCap: 3600000,  desc: '+25% payout on every slot win · stackable, max 1h' },
    { id: 'protect', name: 'XP Shield',    icon: '🛡', price: 500, dur: 300000,  stackCap: 3600000,  desc: 'Lose only half your stake · stackable, max 1h' },
    { id: 'consume', name: 'Big Appetite', icon: '🍖', price: 350, dur: 600000,  stackCap: 3600000,  desc: 'Consume refunds 1/5 XP instead of 1/10 · stackable, max 1h' },
    { id: 'afk',     name: 'Night Shift',  icon: '🌙', price: 400, dur: 3600000, stackCap: 28800000, desc: 'AFK + offline training at FULL speed · 1h ticket, stack up to 8h' },
  ],
  LUCK_LOSS_DAMP: 0.95,         // Lucky Charm: LOSS probability × this (wins share the rest).
                                // Kept mild on purpose: at 0.75 the boost pushed EV positive
                                // (a guaranteed-profit exploit). At 0.95 every machine stays
                                // house-positive even with the boost active, and P(win) still
                                // visibly improves (~44% → ~47% on CLASSIC).
  PROTECT_FRACTION: 0.5,        // XP Shield: a lost stake costs × this fraction
  PAYOUT_BONUS: 1.25,           // Fat Payouts: win payout × this
  LOOT_BONUS: 2,                // Loot Doubler: loot count × this
  XP_BONUS: 1.5,                // XP Surge: training XP × this
  SPEED_TICKS_OFF: 2,           // Swift Hands: action ticks − this (floor 3)
  CONSUME_BOOSTED: 0.20,        // Big Appetite: consume refund fraction
  AUTO_SAVE_MS: 5000,
  // Zone max bets (linear 5k, capped at 25k for the final zone)
  ZONE_MAX_BET: { redbridge: 5000, draynar: 10000, faladar: 15000, varrook: 25000 },
  SLOT_MIN_BET: 10,
  // Slot outcome table (fraction of ALL spins). Every win pays MORE than the bet —
  // and now a win is a REAL win: the smallest win (MINI) already returns your stake
  // plus a clear margin, and the tiers climb steeply from there. The house edge comes
  // from WINS BEING LESS COMMON (P(loss) > P(win)), NOT from wins paying pennies.
  //  P(loss) = 55.8% · P(win) = 44.2%  → still "more likely to lose" (coin-flip feel)
  //  EV = 0.32·1.5 + 0.09·2.5 + 0.03·4 + 0.0015·35 + 0.0001·250 − 1
  //     = 0.9025 − 1 = −9.75%  → hidden ~10% house edge
  SLOT_OUTCOMES: [
    // (kept as the CLASSIC machine's table — SLOT_MACHINES[0] mirrors it)
    { name: 'LOSS',    p: 0.5584, pay: 0,    loot: 0  },
    { name: 'MINI',    p: 0.32,   pay: 1.5,  loot: 2  },
    { name: 'MINOR',   p: 0.09,   pay: 2.5,  loot: 5  },
    { name: 'MAJOR',   p: 0.03,   pay: 4.0,  loot: 10 },
    { name: 'MEGA',    p: 0.0015, pay: 35,   loot: 25 },
    { name: 'JACKPOT', p: 0.0001, pay: 250,  loot: 50 },
  ],
  // --- SELECTABLE SLOT MACHINES (Cash Tornado-style "pick your machine") ---
  // Each machine = its own odds table + theme + accent. Every table is tuned so
  // the house keeps a hidden ~10-15% edge (P(loss) > P(win) on all of them), but
  // each machine FEELS different: steady vs volatile vs progressive-pot.
  // Design rule (user): a win must be a REAL win — the smallest win returns your
  // stake + a clear margin, and the tiers climb from there. We fund that by making
  // wins slightly LESS common, never by making them pay pennies.
  SLOT_MACHINES: [
    {
      id: 'classic', name: 'CLASSIC', icon: '🎰', tag: 'STEADY ODDS', accent: '#f5c542',
      desc: 'The Red Bridge workhorse. Frequent, satisfying wins and a 250× jackpot.',
      progressive: false,
      // P(loss) 55.8% · EV = 0.32·1.5 + 0.09·2.5 + 0.03·4 + 0.0015·35 + 0.0001·250
      //         = 0.9025 → −9.75% hidden edge · P(win) 44.2% · every win is a real win
      outcomes: [
        { name: 'LOSS',    p: 0.5584, pay: 0,    loot: 0  },
        { name: 'MINI',    p: 0.32,   pay: 1.5,  loot: 2  },
        { name: 'MINOR',   p: 0.09,   pay: 2.5,  loot: 5  },
        { name: 'MAJOR',   p: 0.03,   pay: 4.0,  loot: 10 },
        { name: 'MEGA',    p: 0.0015, pay: 35,   loot: 25 },
        { name: 'JACKPOT', p: 0.0001, pay: 250,  loot: 50 },
      ],
    },
    {
      id: 'voltage', name: 'VOLTAGE', icon: '⚡', tag: 'HITS HARD', accent: '#a78bfa',
      desc: 'Fewer wins, but they hit HARD — MEGA 60×, JACKPOT 500×. High-risk, high-reward.',
      progressive: false,
      // P(loss) 66.3% · EV = 0.24·1.5 + 0.07·3 + 0.025·5 + 0.0018·60 + 0.0001·500
      //         = 0.853 → −14.7% hidden edge · P(win) 33.7% (volatility = the hook)
      outcomes: [
        { name: 'LOSS',    p: 0.6631, pay: 0,    loot: 0  },
        { name: 'MINI',    p: 0.24,   pay: 1.5,  loot: 2  },
        { name: 'MINOR',   p: 0.07,   pay: 3.0,  loot: 5  },
        { name: 'MAJOR',   p: 0.025,  pay: 5.0,  loot: 10 },
        { name: 'MEGA',    p: 0.0018, pay: 60,   loot: 30 },
        { name: 'JACKPOT', p: 0.0001, pay: 500,  loot: 60 },
      ],
    },
    {
      id: 'fortune', name: 'FORTUNE', icon: '👑', tag: 'PROGRESSIVE POT', accent: '#ff5d6c',
      desc: 'Every spin feeds the FORTUNE POT. The JACKPOT pays the whole pot — plus 80× your bet.',
      progressive: true,
      // P sums to exactly 1 (0.5737 + 0.30 + 0.09 + 0.035 + 0.0012 + 0.0001 = 1.0)
      // Base EV = 0.30·1.5 + 0.09·2.5 + 0.035·4 + 0.0012·30 + 0.0001·80
      //         = 0.45 + 0.225 + 0.14 + 0.036 + 0.008 = 0.859 → −14.1% hidden edge
      // + the pot recirculates ~1% of stake back on jackpots (verified in tests)
      outcomes: [
        { name: 'LOSS',    p: 0.5737, pay: 0,    loot: 0  },
        { name: 'MINI',    p: 0.30,   pay: 1.5,  loot: 2  },
        { name: 'MINOR',   p: 0.09,   pay: 2.5,  loot: 5  },
        { name: 'MAJOR',   p: 0.035,  pay: 4.0,  loot: 10 },
        { name: 'MEGA',    p: 0.0012, pay: 30,   loot: 25 },
        { name: 'JACKPOT', p: 0.0001, pay: 80,   loot: 50 },
      ],
    },
  ],
  // FORTUNE progressive pot (absolute XP, paid to the winning skill).
  // No per-spin floor: the feed is exactly 1% of stake, so the pot's EV
  // contribution is a constant ~+1% of stake at steady state (house keeps its edge).
  POT_START: 500,
  POT_GROWTH_RATE: 0.01,   // each FORTUNE spin adds 1% of the stake to the pot
  POT_CAP: 10000000,
  // HEAT: consecutive wins build heat (max 10); losses bleed it. Heat = +1% payout per point.
  HEAT_MAX: 10,
  HEAT_PER_WIN: 1,
  HEAT_LOSS_DECAY: 4,
  HEAT_PAYOUT_PER_POINT: 0.01,
  // OFFLINE (AFK) training: runs at 50% speed while you are away, capped at 8 hours
  OFFLINE_RATE: 0.5,
  OFFLINE_CAP_MS: 8 * 3600 * 1000,
  OFFLINE_MIN_MS: 60 * 1000,
  OFFLINE_MAX_ACTIONS: 500,
  // TRAINING COMBO: fast consecutive taps build a combo → bonus XP on EVERY finished action.
  // The chain PERSISTS through completions (it no longer resets each action), but it
  // ROLLS OFF while you're idle: every COMBO_DECAY_MS without a tap the streak loses 1
  // point (down to 0), so you have to keep tapping to hold the bonus. A tap always
  // re-anchors the clock and extends the surviving streak.
  COMBO_MAX: 10,
  COMBO_BONUS_PER: 0.05,
  COMBO_BONUS_MAX: 0.20,
  COMBO_MIN: 3,
  COMBO_DECAY_MS: 1500,  // the streak loses 1 point every COMBO_DECAY_MS of inactivity (roll-off)
  // --- TAP STREAK HEAT (visual + haptic escalation on the Train tab) ---
  // The counter now counts PAST the old cap of 10 (up to STREAK_HARD_MAX), heats up
  // through tiers (cold → warm → hot → blaze → INFERNO), and hits the INFERNO state at
  // STREAK_INFERNO taps. Every STREAK_HAPTIC_EVERY taps (50, 100, 150…) fires a haptic
  // pulse + a sting. The bonus is still bounded — INFERNO just adds a small extra cap.
  STREAK_INFERNO: 50,          // taps needed to reach the INFERNO state (peak heat)
  STREAK_HAPTIC_EVERY: 50,     // vibrate/haptic pulse at every N taps (50, 100, 150…)
  STREAK_HARD_MAX: 999,        // hard safety ceiling on the raw streak (effectively unlimited)
  STREAK_INFERNO_BONUS: 0.10,  // +10% extra XP bonus while in INFERNO (on top of the base cap)
  // --- AFK / mobile (Cash Tornado-style) ---
  AFK_IDLE_MS: 10000,      // no input for this long (while on the Train tab) = "away"
  AFK_RATE: 0.5,           // AFK actions take 2× the ticks (half speed)
  AFK_RATE_BOOSTED: 1.0,   // Night Shift boost: LIVE AFK runs at FULL speed (1× ticks). Offline is always OFFLINE_RATE (2×).
  AFK_MAX: 999,            // AFK keeps running as long as you're away + materials last
  DEMO_IDLE_MS: 25000,     // attract mode: idle this long on the Slots tab → silent demo spin
  // --- DOUBLE UP (the classic slot "risk it") ---
  // After a win you may coin-flip your NET winnings: heads doubles them, tails
  // erases them (the stake comes back in your pocket). Repeatable while the
  // streak is under the cap. A FAIR coin = EV-neutral, so the house edge the
  // machines were tuned for is preserved exactly — this adds tension, not value.
  GAMBLE_MIN_NET: 10,      // don't offer a gamble on dust winnings
  GAMBLE_MAX_NET: 200000,  // cap on how much net XP may be risked at once
  GAMBLE_MAX_STREAK: 5,    // 5 consecutive doubles (up to 32× the original win) then it's banked
  GAMBLE_FLIP_MS: 950,     // coin-flip animation length (tap to skip)
  // --- DAILY GRIND (mobile retention hook) ---
  DAILY_GRIND_ACTIONS: 50, // training actions to complete today (any source: tab / AFK / offline)
  DAILY_GRIND_REWARD: 150, // coins paid on the daily claim
  // Loot = outcome.loot × bet multiplier (x10 bet → 10× loot). Raw ingredients only,
  // drawn from the highest training method the player has unlocked.
  REEL_SYM_H: 72,      // px per symbol cell (keep in sync with styles.css .sym)
  // --- reel motion (tune freely) ---
  STRIP_RANDOM_CELLS: 18,   // the TARGET sits at strip index 18 (the cell that settles on the middle row)
  REEL_TRAVEL_CELLS: 37,    // how many cells of travel before settling — longer = longer spin.
                            // The strip starts ABOVE the frame and falls DOWN: symbols flow top → bottom.
  REEL_SPIN_BASE_MS: 1700,  // per-reel spin duration (staggered by REEL_SPIN_STEP_MS)
  REEL_SPIN_STEP_MS: 300,
  REEL_SETTLE_WAIT_MS: 3000 // wait after settle before resolving the outcome
};

/* ---------------- OSRS XP CURVE ---------------- */
// Canonical OSRS-style cumulative XP table (1-based: XP_TABLE[1]=L1 ... XP_TABLE[99]=L99).
// Smooth, strictly increasing (gentle early levels, steep late levels). Exactly matches
// the canonical anchors: L1=0 · L2=83 · L3=173 · L6=487 · L98=12,756,962 · L99=13,034,431.
const XP_TABLE = [0, 0, 83, 173, 265, 364, 487, 660, 919, 1311, 1888, 2716, 3865, 5414, 7452, 10071, 13372, 17464, 22459, 28475, 35638, 44076, 53923, 65316, 78397, 93310, 110203, 129227, 150533, 174277, 200615, 229702, 261697, 296759, 335044, 376711, 421916, 470815, 523562, 580309, 641207, 706402, 776038, 850256, 929193, 1012982, 1101750, 1195621, 1294713, 1399138, 1509002, 1624405, 1745438, 1872189, 2004735, 2143145, 2287482, 2437799, 2594139, 2756536, 2925016, 3099593, 3280269, 3467038, 3659882, 3858769, 4063657, 4274492, 4491204, 4713714, 4941925, 5175730, 5415005, 5659612, 5909399, 6164195, 6423817, 6688065, 6956720, 7229547, 7506296, 7786697, 8070461, 8357282, 8646834, 8938774, 9232737, 9528338, 9825173, 10122817, 10420821, 10718719, 11016019, 11312209, 11606754, 11899096, 12188652, 12474818, 12756962, 13034431];

function levelFromXP(xp) {
  xp = Math.max(0, Math.min(CONFIG.MAX_XP, xp));
  let lo = 1, hi = 99;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (XP_TABLE[mid] <= xp) lo = mid; else hi = mid - 1;
  }
  return lo;
}
function xpToNext(skill) {
  const lvl = levelFromXP(skill.xp);
  if (lvl >= 99) return 0;
  return XP_TABLE[lvl + 1] - skill.xp;
}
function levelUpCount(xpBefore, xpAfter) {
  return levelFromXP(xpAfter) - levelFromXP(xpBefore);
}

/* ---------------- ITEMS ---------------- */
// raw:   base-skill output, slot-droppable
// final: finished product, consumable (1/10 XP refund across its whole chain)
const ITEMS = {
  // mining raw
  coal:      { name: 'Coal',      icon: '⚫', kind: 'raw', skill: 'mining',  chain: ['mining'],                 xp: 35 },
  iron:      { name: 'Iron ore',  icon: '🪨', kind: 'raw', skill: 'mining',  chain: ['mining'],                 xp: 35 },
  gold:      { name: 'Gold ore',  icon: '🟡', kind: 'raw', skill: 'mining',  chain: ['mining'],                 xp: 50 },
  mithril:   { name: 'Mithril ore', icon: '🔷', kind: 'raw', skill: 'mining', chain: ['mining'],                 xp: 100 },
  adamantite:{ name: 'Adamantite', icon: '🔴', kind: 'raw', skill: 'mining', chain: ['mining'],                 xp: 200 },
  rune:      { name: 'Rune',      icon: '🔮', kind: 'raw', skill: 'mining', chain: ['mining'],                 xp: 400 },
  // fishing raw
  shrimp:    { name: 'Raw shrimp',   icon: '🦐', kind: 'raw', skill: 'fishing', chain: ['fishing'],             xp: 35 },
  herring:   { name: 'Raw herring',  icon: '🐟', kind: 'raw', skill: 'fishing', chain: ['fishing'],             xp: 50 },
  salmon:    { name: 'Raw salmon',   icon: '🐠', kind: 'raw', skill: 'fishing', chain: ['fishing'],             xp: 100 },
  shark:     { name: 'Raw shark',    icon: '🦈', kind: 'raw', skill: 'fishing', chain: ['fishing'],             xp: 200 },
  angler:    { name: 'Raw anglerfish', icon: '🐡', kind: 'raw', skill: 'fishing', chain: ['fishing'],           xp: 350 },
  dragonfish:{ name: 'Raw dragonfish', icon: '🐉', kind: 'raw', skill: 'fishing', chain: ['fishing'],           xp: 500 },
  // smithing finals
  bar:       { name: 'Iron bar',      icon: '🔩', kind: 'final', skill: 'smithing', chain: ['mining', 'smithing'],  xp: 70 },
  ingot:     { name: 'Gold ingot',    icon: '🪙', kind: 'final', skill: 'smithing', chain: ['mining', 'smithing'],  xp: 100 },
  dagger:    { name: 'Mithril dagger',icon: '🗡', kind: 'final', skill: 'smithing', chain: ['mining', 'smithing'],  xp: 200 },
  helm:      { name: 'Adamant helm',  icon: '⛑', kind: 'final', skill: 'smithing', chain: ['mining', 'smithing'],  xp: 400 },
  plate:     { name: 'Rune plate',    icon: '🛡', kind: 'final', skill: 'smithing', chain: ['mining', 'smithing'],  xp: 800 },
  // cooking finals
  grilled:   { name: 'Grilled shrimp', icon: '🍤', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 70 },
  fried:     { name: 'Fried herring',  icon: '🍢', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 100 },
  baked:     { name: 'Baked salmon',   icon: '🍣', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 200 },
  roast:     { name: 'Roast shark',    icon: '🥩', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 400 },
  stew:      { name: 'Angler stew',    icon: '🍲', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 700 },
  dragonmeal:{ name: 'Dragon meal',    icon: '🍽', kind: 'final', skill: 'cooking', chain: ['fishing', 'cooking'], xp: 1000 },
  // woodcutting raw
  willow        : { name: 'Willow logs', icon: '🌿', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 35 },
  oak           : { name: 'Oak logs', icon: '🪵', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 70 },
  maple         : { name: 'Maple logs', icon: '🍁', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 105 },
  yew           : { name: 'Yew logs', icon: '🌲', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 200 },
  magic_log     : { name: 'Magic logs', icon: '🪄', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 400 },
  dragonwood    : { name: 'Dragonwood', icon: '🐲', kind: 'raw', skill: 'woodcutting', chain: ['woodcutting'], xp: 1600 },
  // firemaking finals
  charcoal      : { name: 'Charcoal', icon: '🕯', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 70 },
  brazier       : { name: 'Brazier', icon: '🏺', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 100 },
  forge_fire    : { name: 'Forge fire', icon: '🔥', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 200 },
  inferno       : { name: 'Inferno', icon: '☄', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 400 },
  phoenix_flame : { name: 'Phoenix flame', icon: '🐦', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 700 },
  eternal_pyre  : { name: 'Eternal pyre', icon: '🌋', kind: 'final', skill: 'firemaking', chain: ['woodcutting', 'firemaking'], xp: 1000 },
  // farming raw
  potato        : { name: 'Potatoes', icon: '🥔', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 35 },
  wheat         : { name: 'Wheat', icon: '🌾', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 70 },
  sugar_cane    : { name: 'Sugar cane', icon: '🎋', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 105 },
  herb          : { name: 'Wild herb', icon: '🌱', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 200 },
  mandrake      : { name: 'Mandrake', icon: '🧄', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 400 },
  bloodvine     : { name: 'Bloodvine', icon: '🍇', kind: 'raw', skill: 'farming', chain: ['farming'], xp: 1600 },
  // herblore finals
  poultice      : { name: 'Poultice', icon: '🍶', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 70 },
  tonic         : { name: 'Tonic', icon: '🧪', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 100 },
  elixir        : { name: 'Elixir', icon: '⚗', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 200 },
  draught       : { name: 'Draught', icon: '🫙', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 400 },
  philter       : { name: 'Philter', icon: '🧉', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 700 },
  tincture      : { name: 'Tincture', icon: '🍷', kind: 'final', skill: 'herblore', chain: ['farming', 'herblore'], xp: 1000 },
  // hunter raw
  feather       : { name: 'Feather', icon: '🪶', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 35 },
  quill         : { name: 'Quill', icon: '🖋', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 70 },
  down          : { name: 'Soft down', icon: '☁', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 105 },
  plumage       : { name: 'Plumage', icon: '🦚', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 200 },
  eagle_feather : { name: 'Eagle feather', icon: '🦅', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 400 },
  dragon_down   : { name: 'Dragon down', icon: '🐉', kind: 'raw', skill: 'hunter', chain: ['hunter'], xp: 1600 },
  // fletching raw (ranging inputs)
  arrows        : { name: 'Arrows', icon: '🏹', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 70 },
  broadheads    : { name: 'Broadheads', icon: '🎯', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 100 },
  war_arrows    : { name: 'War arrows', icon: '🔱', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 200 },
  eagle_arrows  : { name: 'Eagle arrows', icon: '🦅', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 400 },
  wyvern_arrows : { name: 'Wyvern arrows', icon: '🐲', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 700 },
  dragon_arrows : { name: 'Dragon arrows', icon: '🐉', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 1000 },
  // ranging finals
  quiver        : { name: 'Quiver', icon: '🧺', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 70 },
  longquiver    : { name: 'Long quiver', icon: '🎒', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 100 },
  storm_quiver  : { name: 'Storm quiver', icon: '⛈', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 200 },
  eagle_quiver  : { name: 'Eagle quiver', icon: '🦅', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 400 },
  wyvern_quiver : { name: 'Wyvern quiver', icon: '🐲', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 700 },
  dragon_quiver : { name: 'Dragon quiver', icon: '🐉', kind: 'final', skill: 'ranging', chain: ['hunter', 'fletching', 'ranging'], xp: 1000 },
  // crafting
  plank         : { name: 'Planks', icon: '📏', kind: 'raw', skill: 'crafting', chain: ['woodcutting', 'crafting'], xp: 70 },
  rod           : { name: 'Wood rod', icon: '🥢', kind: 'raw', skill: 'crafting', chain: ['woodcutting', 'crafting'], xp: 100 },
  leather       : { name: 'Leather', icon: '🟤', kind: 'raw', skill: 'crafting', chain: ['slayer', 'crafting'], xp: 160 },
  bracers       : { name: 'Leather bracers', icon: '🥊', kind: 'final', skill: 'crafting', chain: ['slayer', 'crafting'], xp: 240 },
  charm         : { name: 'Gem charm', icon: '🧿', kind: 'final', skill: 'crafting', chain: ['thieving', 'crafting'], xp: 400 },
  wand          : { name: 'Focus wand', icon: '✨', kind: 'final', skill: 'crafting', chain: ['thieving', 'crafting', 'mining'], xp: 800 },
  masterwork    : { name: 'Masterwork', icon: '🎩', kind: 'final', skill: 'crafting', chain: ['thieving', 'crafting', 'mining'], xp: 1600 },
  // construction finals
  hearth        : { name: 'Hearth', icon: '🏠', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 70 },
  cabin         : { name: 'Cabin', icon: '🛖', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 100 },
  hall          : { name: 'Great hall', icon: '🏛', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 200 },
  keep          : { name: 'Keep', icon: '🏰', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 400 },
  citadel       : { name: 'Citadel', icon: '🏯', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 700 },
  bastion       : { name: 'Bastion', icon: '🗼', kind: 'final', skill: 'construction', chain: ['woodcutting', 'crafting', 'construction'], xp: 1000 },
  // slayer raw
  bones         : { name: 'Bones', icon: '🦴', kind: 'raw', skill: 'slayer', chain: ['slayer'], xp: 1600 },
  essence       : { name: 'Essence', icon: '💧', kind: 'raw', skill: 'slayer', chain: ['slayer'], xp: 1600 },
  hide          : { name: 'Beast hide', icon: '🟫', kind: 'raw', skill: 'slayer', chain: ['slayer'], xp: 1600 },
  // runecraft finals
  glyph         : { name: 'Glyph', icon: '🔯', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 70 },
  air_rune      : { name: 'Air rune', icon: '🌬', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 100 },
  fire_rune     : { name: 'Fire rune', icon: '🔥', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 200 },
  water_rune    : { name: 'Water rune', icon: '🌊', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 400 },
  earth_rune    : { name: 'Earth rune', icon: '⛰', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 700 },
  chaos_rune    : { name: 'Chaos rune', icon: '🌪', kind: 'final', skill: 'runecraft', chain: ['slayer', 'runecraft'], xp: 1000 },
  // prayer finals
  beads         : { name: 'Prayer beads', icon: '📿', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 70 },
  focus_stone   : { name: 'Focus stone', icon: '🧘', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 100 },
  grace_shard   : { name: 'Grace shard', icon: '🕊', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 200 },
  blessing      : { name: 'Blessing', icon: '🙏', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 400 },
  aura_grace    : { name: 'Aura of grace', icon: '😇', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 700 },
  saintly_grace : { name: 'Saintly grace', icon: '👼', kind: 'final', skill: 'prayer', chain: ['slayer', 'prayer'], xp: 1000 },
  // summoning finals
  scorpion      : { name: 'Scorpion', icon: '🦂', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 70 },
  hawk          : { name: 'Hawk', icon: '🦉', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 100 },
  wolf          : { name: 'Wolf', icon: '🐺', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 200 },
  kraken        : { name: 'Kraken', icon: '🐙', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 400 },
  dragon_fam    : { name: 'Dragon familiar', icon: '🐲', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 700 },
  primeval      : { name: 'Primeval familiar', icon: '👾', kind: 'final', skill: 'summoning', chain: ['runecraft', 'summoning'], xp: 1000 },
  // magic finals
  spark         : { name: 'Spark', icon: '⚡', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 70 },
  firebolt      : { name: 'Firebolt', icon: '🔥', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 100 },
  ice_bolt      : { name: 'Ice bolt', icon: '❄', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 200 },
  lightning     : { name: 'Lightning', icon: '🌩', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 400 },
  storm_call    : { name: 'Storm call', icon: '🌪', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 700 },
  meteor        : { name: 'Meteor', icon: '🌠', kind: 'final', skill: 'magic', chain: ['runecraft', 'magic'], xp: 1000 },
  // agility raw
  bandage       : { name: 'Bandages', icon: '🩹', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 35 },
  grip          : { name: 'Grips', icon: '🧤', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 70 },
  rope          : { name: 'Rope', icon: '➰', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 105 },
  grapple       : { name: 'Grapple', icon: '🪝', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 200 },
  spring        : { name: 'Spring coil', icon: '🪀', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 400 },
  bungee        : { name: 'Bungee line', icon: '🪂', kind: 'raw', skill: 'agility', chain: ['agility'], xp: 1600 },
  // thieving raw
  gem           : { name: 'Rough gem', icon: '💠', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 35 },
  jewel         : { name: 'Jewel', icon: '💍', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 70 },
  amethyst      : { name: 'Amethyst', icon: '🟣', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 105 },
  sapphire      : { name: 'Sapphire', icon: '🔵', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 200 },
  ruby          : { name: 'Ruby', icon: '🔴', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 400 },
  diamond       : { name: 'Diamond', icon: '💎', kind: 'raw', skill: 'thieving', chain: ['thieving'], xp: 1600 },
  // divination raw
  mote          : { name: 'Mote', icon: '✨', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 35 },
  shard         : { name: 'Shard', icon: '🔹', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 70 },
  wisp          : { name: 'Wisp', icon: '👻', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 105 },
  sigil         : { name: 'Sigil', icon: '⭕', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 200 },
  orb           : { name: 'Oracle orb', icon: '🔮', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 400 },
  aether        : { name: 'Aether', icon: '🌀', kind: 'raw', skill: 'divination', chain: ['divination'], xp: 1600 },
  // dungeoneering raw
  bronze_key    : { name: 'Bronze key', icon: '🗝', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 35 },
  silver_key    : { name: 'Silver key', icon: '🔑', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 105 },
  gold_key      : { name: 'Gold key', icon: '🏅', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 105 },
  warden_key    : { name: 'Warden key', icon: '🛡', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 200 },
  vault_key     : { name: 'Vault key', icon: '🔐', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 400 },
  throne_key    : { name: 'Throne key', icon: '👑', kind: 'raw', skill: 'dungeoneering', chain: ['dungeoneering'], xp: 1600 },
  // attack raw
  whetstone     : { name: 'Whetstone', icon: '⚒', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 35 },
  bladedge      : { name: 'Bladedge', icon: '⚔', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 70 },
  war_banner    : { name: 'War banner', icon: '🚩', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 105 },
  tour_helm     : { name: 'Tournament helm', icon: '🪖', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 200 },
  siege_hammer  : { name: 'Siege hammer', icon: '🔨', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 400 },
  champion_crest: { name: 'Champion crest', icon: '🏆', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 1600 },
};

/* ---------------- SKILLS + TRAINING METHODS ----------------
   Each method: min level, ticks per action, XP per action,
   consumes (item ids), produces (item ids) — chains upward.
   Ticks scale up with tier; base = AUTOTRAIN_TICKS (5).
---------------------------------------------------------------- */
const SKILLS = [
  'mining', 'smithing', 'fishing', 'cooking',
  'woodcutting', 'firemaking', 'farming', 'herblore', 'hunter', 'fletching', 'ranging',
  'crafting', 'construction', 'slayer', 'runecraft', 'prayer', 'summoning', 'magic',
  'agility', 'thieving', 'divination', 'dungeoneering', 'attack',
];
const SKILL_META = {
  mining:        { name: 'Mining',        icon: '⛏' },
  smithing:      { name: 'Smithing',      icon: '🔨' },
  fishing:       { name: 'Fishing',       icon: '🎣' },
  cooking:       { name: 'Cooking',       icon: '🍳' },
  woodcutting:   { name: 'Woodcutting',   icon: '🪓' },
  firemaking:    { name: 'Firemaking',    icon: '🔥' },
  farming:       { name: 'Farming',       icon: '🌾' },
  herblore:      { name: 'Herblore',      icon: '⚗' },
  hunter:        { name: 'Hunter',        icon: '🪶' },
  fletching:     { name: 'Fletching',     icon: '🏹' },
  ranging:       { name: 'Ranging',       icon: '🎯' },
  crafting:      { name: 'Crafting',      icon: '✂' },
  construction:  { name: 'Construction',  icon: '🏗' },
  slayer:        { name: 'Slayer',        icon: '👹' },
  runecraft:     { name: 'Runecraft',     icon: '🔯' },
  prayer:        { name: 'Prayer',        icon: '📿' },
  summoning:     { name: 'Summoning',     icon: '🦂' },
  magic:         { name: 'Magic',         icon: '⚡' },
  agility:       { name: 'Agility',       icon: '🤸' },
  thieving:      { name: 'Thieving',      icon: '💎' },
  divination:    { name: 'Divination',    icon: '🔮' },
  dungeoneering: { name: 'Dungeoneering', icon: '🗝' },
  attack:        { name: 'Attack',        icon: '⚔' },
};

const METHODS = {
  mining: [
    // Mining is a GATHERING skill — methods never consume items (by design).
    { id: 'm1', name: 'Pick coal',        lvl: 1,  ticks: 5,  xp: 35,  produces: ['coal'] },
    { id: 'm2', name: 'Dig iron',         lvl: 5,  ticks: 6,  xp: 70,  produces: ['iron'] },
    { id: 'm3', name: 'Mine gold',        lvl: 10, ticks: 7,  xp: 105, produces: ['gold'] },
    { id: 'm4', name: 'Split mithril',    lvl: 20, ticks: 8,  xp: 200, produces: ['mithril'] },
    { id: 'm5', name: 'Crack adamantite', lvl: 35, ticks: 10, xp: 400, produces: ['adamantite'] },
    { id: 'm6', name: 'Vein of runite',   lvl: 50, ticks: 12, xp: 800, produces: ['rune'] },
    { id: 'm7', name: 'Deep runite',      lvl: 70, ticks: 15, xp: 1600, produces: ['rune'] },
  ],
  smithing: [
    { id: 's1', name: 'Forge iron bar',    lvl: 1,  ticks: 6,  xp: 70,  produces: ['bar'],     needs: { iron: 1 } },
    { id: 's2', name: 'Cast gold ingot',   lvl: 8,  ticks: 7,  xp: 100, produces: ['ingot'],   needs: { bar: 1, gold: 1 } },
    { id: 's3', name: 'Temper mithril',    lvl: 18, ticks: 9,  xp: 200, produces: ['dagger'],  needs: { ingot: 1, mithril: 1 } },
    { id: 's4', name: 'Forge adamant helm',lvl: 32, ticks: 11, xp: 400, produces: ['helm'],    needs: { dagger: 1, adamantite: 1 } },
    { id: 's5', name: 'Quench runite',     lvl: 48, ticks: 13, xp: 800, produces: ['plate'],   needs: { helm: 1, rune: 1 } },
    { id: 's6', name: 'Masterwork runite', lvl: 65, ticks: 16, xp: 1600, produces: ['plate'],  needs: { plate: 1 } },
  ],
  fishing: [
    // Fishing is a GATHERING skill — methods never consume items (by design).
    { id: 'f1', name: 'Catch shrimp',    lvl: 1,  ticks: 5,  xp: 35,  produces: ['shrimp'] },
    { id: 'f2', name: 'Net herring',     lvl: 5,  ticks: 6,  xp: 70,  produces: ['herring'] },
    { id: 'f3', name: 'Line salmon',     lvl: 10, ticks: 7,  xp: 105, produces: ['salmon'] },
    { id: 'f4', name: 'Lure a shark',    lvl: 20, ticks: 8,  xp: 200, produces: ['shark'] },
    { id: 'f5', name: 'Deep angler',     lvl: 35, ticks: 10, xp: 400, produces: ['angler'] },
    { id: 'f6', name: 'Dragonfish dive', lvl: 50, ticks: 12, xp: 800, produces: ['dragonfish'] },
    { id: 'f7', name: 'Leviathan hunt',  lvl: 70, ticks: 15, xp: 1600, produces: ['dragonfish'] },
  ],
  cooking: [
    { id: 'c1', name: 'Grill shrimp',     lvl: 1,  ticks: 5,  xp: 70,   produces: ['grilled'],   needs: { shrimp: 1 } },
    { id: 'c2', name: 'Fry herring',      lvl: 8,  ticks: 6,  xp: 100,  produces: ['fried'],     needs: { grilled: 1, herring: 1 } },
    { id: 'c3', name: 'Bake salmon',      lvl: 18, ticks: 8,  xp: 200,  produces: ['baked'],     needs: { fried: 1, salmon: 1 } },
    { id: 'c4', name: 'Roast shark',      lvl: 32, ticks: 10, xp: 400,  produces: ['roast'],     needs: { baked: 1, shark: 1 } },
    { id: 'c5', name: 'Simmer angler stew', lvl: 48, ticks: 13, xp: 700, produces: ['stew'],     needs: { roast: 1, angler: 1 } },
    { id: 'c6', name: 'Dragon banquet',   lvl: 65, ticks: 16, xp: 1000, produces: ['dragonmeal'],needs: { stew: 1, dragonfish: 1 } },
  ],
  woodcutting: [
    // woodcutting is a GATHERING skill — methods never consume items.
    { id: 'wc1', name: 'Chop willow', lvl: 1, ticks: 5, xp: 35, produces: ['willow'] },
    { id: 'wc2', name: 'Chop oak', lvl: 5, ticks: 6, xp: 70, produces: ['oak'] },
    { id: 'wc3', name: 'Chop maple', lvl: 10, ticks: 7, xp: 105, produces: ['maple'] },
    { id: 'wc4', name: 'Chop yew', lvl: 20, ticks: 8, xp: 200, produces: ['yew'] },
    { id: 'wc5', name: 'Chop magic wood', lvl: 35, ticks: 10, xp: 400, produces: ['magic_log'] },
    { id: 'wc6', name: 'Chop dragonwood', lvl: 50, ticks: 12, xp: 800, produces: ['dragonwood'] },
    { id: 'wc7', name: 'Eldritch dragonwood', lvl: 70, ticks: 15, xp: 1600, produces: ['dragonwood'] },
  ],
  firemaking: [
    { id: 'fm1', name: 'Burn willow', lvl: 1, ticks: 6, xp: 70, produces: ['charcoal'], needs: { willow: 1 } },
    { id: 'fm2', name: 'Kindle oak', lvl: 8, ticks: 7, xp: 100, produces: ['brazier'], needs: { charcoal: 1, oak: 1 } },
    { id: 'fm3', name: 'Stoke maple', lvl: 18, ticks: 9, xp: 200, produces: ['forge_fire'], needs: { brazier: 1, maple: 1 } },
    { id: 'fm4', name: 'Rouse yew', lvl: 32, ticks: 11, xp: 400, produces: ['inferno'], needs: { forge_fire: 1, yew: 1 } },
    { id: 'fm5', name: 'Crown magic wood', lvl: 48, ticks: 13, xp: 700, produces: ['phoenix_flame'], needs: { inferno: 1, magic_log: 1 } },
    { id: 'fm6', name: 'Eternal pyre', lvl: 65, ticks: 16, xp: 1000, produces: ['eternal_pyre'], needs: { phoenix_flame: 1, dragonwood: 1 } },
  ],
  farming: [
    // farming is a GATHERING skill — methods never consume items.
    { id: 'fa1', name: 'Tend potatoes', lvl: 1, ticks: 5, xp: 35, produces: ['potato'] },
    { id: 'fa2', name: 'Sow wheat', lvl: 5, ticks: 6, xp: 70, produces: ['wheat'] },
    { id: 'fa3', name: 'Harvest sugar cane', lvl: 10, ticks: 7, xp: 105, produces: ['sugar_cane'] },
    { id: 'fa4', name: 'Grow wild herbs', lvl: 20, ticks: 8, xp: 200, produces: ['herb'] },
    { id: 'fa5', name: 'Uproot mandrake', lvl: 35, ticks: 10, xp: 400, produces: ['mandrake'] },
    { id: 'fa6', name: 'Brew bloodvine', lvl: 50, ticks: 12, xp: 800, produces: ['bloodvine'] },
    { id: 'fa7', name: 'Bloodvine grove', lvl: 70, ticks: 15, xp: 1600, produces: ['bloodvine'] },
  ],
  herblore: [
    { id: 'hb1', name: 'Mash poultice', lvl: 1, ticks: 6, xp: 70, produces: ['poultice'], needs: { potato: 1 } },
    { id: 'hb2', name: 'Stir tonic', lvl: 8, ticks: 7, xp: 100, produces: ['tonic'], needs: { poultice: 1, wheat: 1 } },
    { id: 'hb3', name: 'Distill elixir', lvl: 18, ticks: 9, xp: 200, produces: ['elixir'], needs: { tonic: 1, sugar_cane: 1 } },
    { id: 'hb4', name: 'Brew draught', lvl: 32, ticks: 11, xp: 400, produces: ['draught'], needs: { elixir: 1, herb: 1 } },
    { id: 'hb5', name: 'Distill philter', lvl: 48, ticks: 13, xp: 700, produces: ['philter'], needs: { draught: 1, mandrake: 1 } },
    { id: 'hb6', name: 'Conjure tincture', lvl: 65, ticks: 16, xp: 1000, produces: ['tincture'], needs: { philter: 1, bloodvine: 1 } },
  ],
  hunter: [
    // hunter is a GATHERING skill — methods never consume items.
    { id: 'hn1', name: 'Catch feathers', lvl: 1, ticks: 5, xp: 35, produces: ['feather'] },
    { id: 'hn2', name: 'Pluck quills', lvl: 5, ticks: 6, xp: 70, produces: ['quill'] },
    { id: 'hn3', name: 'Rack soft down', lvl: 10, ticks: 7, xp: 105, produces: ['down'] },
    { id: 'hn4', name: 'Sort plumage', lvl: 20, ticks: 8, xp: 200, produces: ['plumage'] },
    { id: 'hn5', name: 'Lure an eagle', lvl: 35, ticks: 10, xp: 400, produces: ['eagle_feather'] },
    { id: 'hn6', name: 'Hunt a wyvern', lvl: 50, ticks: 12, xp: 800, produces: ['dragon_down'] },
    { id: 'hn7', name: 'Wyvern roost', lvl: 70, ticks: 15, xp: 1600, produces: ['dragon_down'] },
  ],
  fletching: [
    { id: 'fl1', name: 'Fletch arrows', lvl: 1, ticks: 6, xp: 70, produces: ['arrows'], needs: { rod: 1, feather: 1 } },
    { id: 'fl2', name: 'Cut broadheads', lvl: 8, ticks: 7, xp: 100, produces: ['broadheads'], needs: { arrows: 1, quill: 1 } },
    { id: 'fl3', name: 'Sharpen war arrows', lvl: 18, ticks: 9, xp: 200, produces: ['war_arrows'], needs: { broadheads: 1, down: 1 } },
    { id: 'fl4', name: 'Eagle arrows', lvl: 32, ticks: 11, xp: 400, produces: ['eagle_arrows'], needs: { war_arrows: 1, plumage: 1 } },
    { id: 'fl5', name: 'Wyvern arrows', lvl: 48, ticks: 13, xp: 700, produces: ['wyvern_arrows'], needs: { eagle_arrows: 1, eagle_feather: 1 } },
    { id: 'fl6', name: 'Dragon arrows', lvl: 65, ticks: 16, xp: 1000, produces: ['dragon_arrows'], needs: { wyvern_arrows: 1, dragon_down: 1 } },
  ],
  ranging: [
    { id: 'rg1', name: 'String a quiver', lvl: 1, ticks: 6, xp: 70, produces: ['quiver'], needs: { arrows: 1 } },
    { id: 'rg2', name: 'Load long quiver', lvl: 8, ticks: 7, xp: 100, produces: ['longquiver'], needs: { quiver: 1, broadheads: 1 } },
    { id: 'rg3', name: 'Storm volley', lvl: 18, ticks: 9, xp: 200, produces: ['storm_quiver'], needs: { longquiver: 1, war_arrows: 1 } },
    { id: 'rg4', name: 'Eagle rain', lvl: 32, ticks: 11, xp: 400, produces: ['eagle_quiver'], needs: { storm_quiver: 1, eagle_arrows: 1 } },
    { id: 'rg5', name: 'Wyvern storm', lvl: 48, ticks: 13, xp: 700, produces: ['wyvern_quiver'], needs: { eagle_quiver: 1, wyvern_arrows: 1 } },
    { id: 'rg6', name: 'Dragon arrowstorm', lvl: 65, ticks: 16, xp: 1000, produces: ['dragon_quiver'], needs: { wyvern_quiver: 1, dragon_arrows: 1 } },
  ],
  crafting: [
    { id: 'cr1', name: 'Saw planks', lvl: 1, ticks: 6, xp: 70, produces: ['plank'], needs: { willow: 1 } },
    { id: 'cr2', name: 'Turn a rod', lvl: 5, ticks: 7, xp: 100, produces: ['rod'], needs: { plank: 1, oak: 1 } },
    { id: 'cr3', name: 'Tannery', lvl: 12, ticks: 8, xp: 160, produces: ['leather'], needs: { hide: 1 } },
    { id: 'cr4', name: 'Leather bracers', lvl: 22, ticks: 9, xp: 240, produces: ['bracers'], needs: { leather: 1, maple: 1 } },
    { id: 'cr5', name: 'Gem charm', lvl: 35, ticks: 10, xp: 400, produces: ['charm'], needs: { gem: 1, yew: 1 } },
    { id: 'cr6', name: 'Focus wand', lvl: 50, ticks: 12, xp: 800, produces: ['wand'], needs: { charm: 1, rune: 1 } },
    { id: 'cr7', name: 'Masterwork', lvl: 70, ticks: 15, xp: 1600, produces: ['masterwork'], needs: { wand: 1, diamond: 1 } },
  ],
  construction: [
    { id: 'co1', name: 'Raise a hearth', lvl: 1, ticks: 6, xp: 70, produces: ['hearth'], needs: { plank: 1 } },
    { id: 'co2', name: 'Build a cabin', lvl: 8, ticks: 7, xp: 100, produces: ['cabin'], needs: { hearth: 1, plank: 1 } },
    { id: 'co3', name: 'Erect the hall', lvl: 18, ticks: 9, xp: 200, produces: ['hall'], needs: { cabin: 1, rod: 1 } },
    { id: 'co4', name: 'Fortify the keep', lvl: 32, ticks: 11, xp: 400, produces: ['keep'], needs: { hall: 1, leather: 1 } },
    { id: 'co5', name: 'Raise a citadel', lvl: 48, ticks: 13, xp: 700, produces: ['citadel'], needs: { keep: 1, charm: 1 } },
    { id: 'co6', name: 'Bastion of Red Bridge', lvl: 65, ticks: 16, xp: 1000, produces: ['bastion'], needs: { citadel: 1, wand: 1 } },
  ],
  slayer: [
    // slayer is a GATHERING skill — methods never consume items.
    { id: 'sl1', name: 'Slay a rat', lvl: 1, ticks: 5, xp: 35, produces: ['bones', 'essence'] },
    { id: 'sl2', name: 'Slay a giant', lvl: 5, ticks: 6, xp: 70, produces: ['bones', 'hide'] },
    { id: 'sl3', name: 'Slay a troll', lvl: 10, ticks: 7, xp: 105, produces: ['essence', 'hide'] },
    { id: 'sl4', name: 'Slay an ogre', lvl: 20, ticks: 8, xp: 200, produces: ['bones', 'essence'] },
    { id: 'sl5', name: 'Slay a cyclops', lvl: 35, ticks: 10, xp: 400, produces: ['bones', 'hide'] },
    { id: 'sl6', name: 'Slay a wyvern', lvl: 50, ticks: 12, xp: 800, produces: ['essence', 'hide'] },
    { id: 'sl7', name: 'Slay the demon lord', lvl: 70, ticks: 15, xp: 1600, produces: ['bones', 'essence', 'hide'] },
  ],
  runecraft: [
    { id: 'rc1', name: 'Etch a glyph', lvl: 1, ticks: 6, xp: 70, produces: ['glyph'], needs: { essence: 1 } },
    { id: 'rc2', name: 'Air rune', lvl: 8, ticks: 7, xp: 100, produces: ['air_rune'], needs: { glyph: 1, essence: 1 } },
    { id: 'rc3', name: 'Fire rune', lvl: 18, ticks: 9, xp: 200, produces: ['fire_rune'], needs: { air_rune: 1, essence: 1 } },
    { id: 'rc4', name: 'Water rune', lvl: 32, ticks: 11, xp: 400, produces: ['water_rune'], needs: { fire_rune: 1, essence: 1 } },
    { id: 'rc5', name: 'Earth rune', lvl: 48, ticks: 13, xp: 700, produces: ['earth_rune'], needs: { water_rune: 1, bones: 1 } },
    { id: 'rc6', name: 'Chaos rune', lvl: 65, ticks: 16, xp: 1000, produces: ['chaos_rune'], needs: { earth_rune: 1, essence: 1 } },
  ],
  prayer: [
    { id: 'pr1', name: 'String prayer beads', lvl: 1, ticks: 6, xp: 70, produces: ['beads'], needs: { bones: 1 } },
    { id: 'pr2', name: 'Focus stones', lvl: 10, ticks: 7, xp: 100, produces: ['focus_stone'], needs: { beads: 1, essence: 1 } },
    { id: 'pr3', name: 'Shards of grace', lvl: 20, ticks: 9, xp: 200, produces: ['grace_shard'], needs: { focus_stone: 1, bones: 1 } },
    { id: 'pr4', name: 'Blessing', lvl: 35, ticks: 11, xp: 400, produces: ['blessing'], needs: { grace_shard: 1, essence: 1 } },
    { id: 'pr5', name: 'Aura of grace', lvl: 50, ticks: 13, xp: 700, produces: ['aura_grace'], needs: { blessing: 1, bones: 1 } },
    { id: 'pr6', name: 'Saintly grace', lvl: 70, ticks: 16, xp: 1000, produces: ['saintly_grace'], needs: { aura_grace: 1, essence: 1 } },
  ],
  summoning: [
    { id: 'sm1', name: 'Summon a scorpion', lvl: 1, ticks: 6, xp: 70, produces: ['scorpion'], needs: { glyph: 1, essence: 1 } },
    { id: 'sm2', name: 'Summon a hawk', lvl: 10, ticks: 7, xp: 100, produces: ['hawk'], needs: { scorpion: 1, air_rune: 1, essence: 1 } },
    { id: 'sm3', name: 'Summon a wolf', lvl: 20, ticks: 9, xp: 200, produces: ['wolf'], needs: { hawk: 1, fire_rune: 1, essence: 1 } },
    { id: 'sm4', name: 'Summon a kraken', lvl: 35, ticks: 11, xp: 400, produces: ['kraken'], needs: { wolf: 1, water_rune: 1, essence: 1 } },
    { id: 'sm5', name: 'Summon a dragon', lvl: 50, ticks: 13, xp: 700, produces: ['dragon_fam'], needs: { kraken: 1, earth_rune: 1, essence: 1 } },
    { id: 'sm6', name: 'Primeval familiar', lvl: 70, ticks: 16, xp: 1000, produces: ['primeval'], needs: { dragon_fam: 1, chaos_rune: 1, essence: 1 } },
  ],
  magic: [
    { id: 'mg1', name: 'Spark', lvl: 1, ticks: 6, xp: 70, produces: ['spark'], needs: { glyph: 1, essence: 1 } },
    { id: 'mg2', name: 'Firebolt', lvl: 10, ticks: 7, xp: 100, produces: ['firebolt'], needs: { spark: 1, fire_rune: 1, essence: 1 } },
    { id: 'mg3', name: 'Ice bolt', lvl: 20, ticks: 9, xp: 200, produces: ['ice_bolt'], needs: { firebolt: 1, water_rune: 1, essence: 1 } },
    { id: 'mg4', name: 'Lightning', lvl: 35, ticks: 11, xp: 400, produces: ['lightning'], needs: { ice_bolt: 1, air_rune: 1, essence: 1 } },
    { id: 'mg5', name: 'Storm call', lvl: 50, ticks: 13, xp: 700, produces: ['storm_call'], needs: { lightning: 1, earth_rune: 1, essence: 1 } },
    { id: 'mg6', name: 'Meteor', lvl: 70, ticks: 16, xp: 1000, produces: ['meteor'], needs: { storm_call: 1, chaos_rune: 1, essence: 1 } },
  ],
  agility: [
    // agility is a GATHERING skill — methods never consume items.
    { id: 'ag1', name: 'Sprint the laps', lvl: 1, ticks: 5, xp: 35, produces: ['bandage'] },
    { id: 'ag2', name: 'Climb the wall', lvl: 5, ticks: 6, xp: 70, produces: ['grip'] },
    { id: 'ag3', name: 'Swing the ropes', lvl: 10, ticks: 7, xp: 105, produces: ['rope'] },
    { id: 'ag4', name: 'Leap the chasm', lvl: 20, ticks: 8, xp: 200, produces: ['grapple'] },
    { id: 'ag5', name: 'Balance beam', lvl: 35, ticks: 10, xp: 400, produces: ['spring'] },
    { id: 'ag6', name: 'Bungee jump', lvl: 50, ticks: 12, xp: 800, produces: ['bungee'] },
    { id: 'ag7', name: 'Sky vault', lvl: 70, ticks: 15, xp: 1600, produces: ['bungee'] },
  ],
  thieving: [
    // thieving is a GATHERING skill — methods never consume items.
    { id: 'th1', name: 'Pick a pocket', lvl: 1, ticks: 5, xp: 35, produces: ['gem'] },
    { id: 'th2', name: 'Case heist', lvl: 5, ticks: 6, xp: 70, produces: ['jewel'] },
    { id: 'th3', name: 'Crack the vault', lvl: 10, ticks: 7, xp: 105, produces: ['amethyst'] },
    { id: 'th4', name: 'Bank robbery', lvl: 20, ticks: 8, xp: 200, produces: ['sapphire'] },
    { id: 'th5', name: 'Guild vault run', lvl: 35, ticks: 10, xp: 400, produces: ['ruby'] },
    { id: 'th6', name: 'King\u0027s treasury', lvl: 50, ticks: 12, xp: 800, produces: ['diamond'] },
    { id: 'th7', name: 'Dragon\u0027s hoard', lvl: 70, ticks: 15, xp: 1600, produces: ['diamond'] },
  ],
  divination: [
    // divination is a GATHERING skill — methods never consume items.
    { id: 'dv1', name: 'Sense a mote', lvl: 1, ticks: 5, xp: 35, produces: ['mote'] },
    { id: 'dv2', name: 'Read an aura', lvl: 5, ticks: 6, xp: 70, produces: ['shard'] },
    { id: 'dv3', name: 'Channel a wisp', lvl: 10, ticks: 7, xp: 105, produces: ['wisp'] },
    { id: 'dv4', name: 'Bind a sigil', lvl: 20, ticks: 8, xp: 200, produces: ['sigil'] },
    { id: 'dv5', name: 'Attune an orb', lvl: 35, ticks: 10, xp: 400, produces: ['orb'] },
    { id: 'dv6', name: 'Aether well', lvl: 50, ticks: 12, xp: 800, produces: ['aether'] },
    { id: 'dv7', name: 'World aether', lvl: 70, ticks: 15, xp: 1600, produces: ['aether'] },
  ],
  dungeoneering: [
    // dungeoneering is a GATHERING skill — methods never consume items.
    { id: 'dg1', name: 'Bronze key run', lvl: 1, ticks: 5, xp: 35, produces: ['bronze_key'] },
    { id: 'dg2', name: 'Silver key run', lvl: 5, ticks: 6, xp: 70, produces: ['silver_key'] },
    { id: 'dg3', name: 'Gold key run', lvl: 10, ticks: 7, xp: 105, produces: ['gold_key'] },
    { id: 'dg4', name: 'Warden key run', lvl: 20, ticks: 8, xp: 200, produces: ['warden_key'] },
    { id: 'dg5', name: 'Vault key run', lvl: 35, ticks: 10, xp: 400, produces: ['vault_key'] },
    { id: 'dg6', name: 'Throne key run', lvl: 50, ticks: 12, xp: 800, produces: ['throne_key'] },
    { id: 'dg7', name: 'Abyss key run', lvl: 70, ticks: 15, xp: 1600, produces: ['throne_key'] },
  ],
  attack: [
    // attack is a GATHERING skill — methods never consume items.
    { id: 'at1', name: 'Whet the blade', lvl: 1, ticks: 5, xp: 35, produces: ['whetstone'] },
    { id: 'at2', name: 'Spar with dummies', lvl: 5, ticks: 6, xp: 70, produces: ['bladedge'] },
    { id: 'at3', name: 'War drills', lvl: 10, ticks: 7, xp: 105, produces: ['war_banner'] },
    { id: 'at4', name: 'Tournament runs', lvl: 20, ticks: 8, xp: 200, produces: ['tour_helm'] },
    { id: 'at5', name: 'Siege training', lvl: 35, ticks: 10, xp: 400, produces: ['siege_hammer'] },
    { id: 'at6', name: 'Champion trials', lvl: 50, ticks: 12, xp: 800, produces: ['champion_crest'] },
    { id: 'at7', name: 'Grandmaster gauntlet', lvl: 70, ticks: 15, xp: 1600, produces: ['champion_crest'] },
  ],
};

// highest method unlocked for a skill at a given level (for slot loot)
function highestMethod(skill, level) {
  const list = METHODS[skill];
  let best = list[0];
  for (const m of list) if (m.lvl <= level) best = m;
  return best;
}
// Slot loot = raw ingredients for the HIGHEST training method the player has unlocked.
//  gathering skills (mining, fishing, woodcutting, …): what that method PRODUCES
//  processing skills (smithing, cooking, firemaking, …): the raw INPUTS it consumes.
//  Works uniformly for all 23 skills: try the top method's raw produces first, then
//  its raw needs, falling down the tiers until a raw pool is found.
function slotLootPool(skill, level) {
  const unlocked = METHODS[skill].filter(m => m.lvl <= level);
  for (let i = unlocked.length - 1; i >= 0; i--) {
    const m = unlocked[i];
    const prod = (m.produces || []).filter(id => ITEMS[id] && ITEMS[id].kind === 'raw');
    if (prod.length) return prod;
    const raw = Object.keys(m.needs || {}).filter(id => ITEMS[id] && ITEMS[id].kind === 'raw');
    if (raw.length) return raw;
  }
  return [];
}
// raw items only (slots never drop finished goods); null if a skill has no raw pool
function slotLootDrop(skill, level) {
  const pool = slotLootPool(skill, level);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}

/* ---------------- SELECTABLE MACHINES (Cash Tornado-style) ----------------
   Three permanent machines. The selection lives in state (one per player) and
   changes the odds table, the theme/accent, and the jackpot behaviour. */
function machineById(id) {
  const list = CONFIG.SLOT_MACHINES || [];
  return list.find(m => m.id === id) || list[0];
}
function activeMachine() {
  if (state && state.machine && CONFIG.SLOT_MACHINES.some(m => m.id === state.machine)) {
    return machineById(state.machine);
  }
  return machineById('classic');
}
function selectMachine(id) {
  const m = machineById(id);
  if (!state) return m;
  state.machine = m.id;
  scheduleSave();
  return m;
}
/* The active machine's table, with Lucky Charm applied when active.
   Pure (no state needed) — used by spin(), renderSlots() and the test sim. */
function machineTable(machine, luck = false) {
  if (!luck) return machine.outcomes;
  const L = machine.outcomes[0].p * CONFIG.LUCK_LOSS_DAMP;
  const rest = machine.outcomes.slice(1);
  const restSum = rest.reduce((s, o) => s + o.p, 0);
  const scale = (1 - L) / restSum;
  return [{ ...machine.outcomes[0], p: L }, ...rest.map(o => ({ ...o, p: o.p * scale }))];
}

/* FORTUNE progressive pot — every FORTUNE spin feeds it; the JACKPOT pays it
   out in full (absolute XP to the winning skill) and it resets. */
function potGrowth(bet) {
  // float on purpose: even the 10 XP minimum bet feeds the pot (0.1 XP)
  return Math.max(0, (bet || 0) * CONFIG.POT_GROWTH_RATE);
}
function feedPot(amount) {
  if (!state) return;
  state.pot = Math.min(CONFIG.POT_CAP, (state.pot || CONFIG.POT_START) + Math.max(0, Math.round((amount || 0) * 100) / 100));
  if (typeof scheduleSave === 'function') scheduleSave();
}
function payAndResetPot() {
  const pay = state ? Math.max(0, Math.round(state.pot || 0)) : 0;
  if (state) state.pot = CONFIG.POT_START;
  return pay;
}

/* ---------------- HEAT (win-streak meter) ----------------
   Wins build heat (max HEAT_MAX), losses bleed it. Each heat point adds
   HEAT_PAYOUT_PER_POINT (+1%) to slot payouts — a visible, recoverable
   incentive to keep the streak alive (and to fear the loss). */
function heatBonus() {
  const h = state ? Math.max(0, Math.min(CONFIG.HEAT_MAX, state.heat || 0)) : 0;
  return h * CONFIG.HEAT_PAYOUT_PER_POINT;
}
function addHeat(delta) {
  if (!state) return;
  state.heat = Math.max(0, Math.min(CONFIG.HEAT_MAX, (state.heat || 0) + delta));
}

/* ---------------- COMBO (fast-tap training streak) ----------------
   Fast taps build the combo. It PERSISTS through completions (completeAction no longer
   resets it) so momentum carries from one action into the next — but it ROLLS OFF while
   you're idle: every COMBO_DECAY_MS without a tap the streak loses 1 point, down to 0.
   Keep tapping to hold the bonus. Each point adds COMBO_BONUS_PER (+5%) XP to EVERY
   finished action, up to COMBO_BONUS_MAX. */
function comboBonus() {
  const n = state ? Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, state.combo || 0)) : 0;
  if (n < CONFIG.COMBO_MIN) return 0;
  let b = Math.min(CONFIG.COMBO_BONUS_MAX, n * CONFIG.COMBO_BONUS_PER);
  if (n >= CONFIG.STREAK_INFERNO) b = Math.min(1, b + CONFIG.STREAK_INFERNO_BONUS); // INFERNO bonus
  return b;
}
function bumpCombo() {
  if (!state) return 0;
  const now = Date.now();
  // Any surviving streak (even one that has partially rolled off while you were idle)
  // is EXTENDED by a tap; once the roll-off has faded the chain to 0, a tap starts fresh at 1.
  // The chain now counts PAST the old cap of 10 (up to STREAK_HARD_MAX) so the player can
  // build all the way to the INFERNO state — it no longer hard-stops at COMBO_MAX.
  const alive = state.combo > 0;
  const prev = state.combo || 0;
  const next = Math.min(CONFIG.STREAK_HARD_MAX, alive ? prev + 1 : 1);
  state.combo = next;
  state.comboLast = now;
  if (streakMilestoneAt(next)) streakMilestone(next); // “every 50 taps” haptic + sting + burst
  return next;
}
function resetCombo() {
  if (state) { state.combo = 0; state.comboLast = 0; }
}
/* HEAT TIERS — the tap streak climbs cold → warm → hot → blaze → INFERNO.
   streakTier() drives the counter's color/animation and the combo-gauge fill. */
function streakTier(n) {
  if (n <= 0) return 'cold';
  if (n < 10) return 'warm';
  if (n < 25) return 'hot';
  if (n < CONFIG.STREAK_INFERNO) return 'blaze';
  return 'inferno';
}
/* “Every 50 taps” milestone check (kept pure so it's unit-testable). */
function streakMilestoneAt(n) {
  return n > 0 && n % CONFIG.STREAK_HAPTIC_EVERY === 0;
}
/* “Every 50 taps” milestone: a firm haptic buzz (mobile), a rising sting (the pitch
   climbs the higher the multiple), and a burst on the counter so the player FEELS the
   50 / 100 / 150… marks land. No-ops everywhere that isn't a mobile browser. */
function streakMilestone(n) {
  vibrate([50, 40, 70, 40, 90]);
  try { if (audio && typeof audio.streakMilestone === 'function') audio.streakMilestone(n); } catch (e) {}
  try {
    if (typeof document !== 'undefined' && document.querySelector) {
      const el = document.querySelector('#tap-streak');
      if (el) {
        el.classList.remove('ts-burst');
        void el.offsetWidth;
        el.classList.add('ts-burst');
        clearTimeout(el._tsBurst);
        el._tsBurst = setTimeout(() => el.classList.remove('ts-burst'), 540);
      }
    }
    if (n >= CONFIG.STREAK_INFERNO) { try { particleBurst(26, '#ff9f43'); } catch (e) {} }
  } catch (e) {}
}
/* The combo ROLLS OFF while you're idle: every COMBO_DECAY_MS without a tap the streak
   loses 1 point until it fades to 0 (a gradual roll-off, not an instant drop). Driven by
   the 1s UI interval so the Train-tab meter drains live while the player idles. Time-based
   (not tick-count), so it is exact no matter how often the interval fires. Guarded so it
   is safe to call before renderComboMeter exists (sandbox / early load). */
function decayCombo() {
  if (!state || !state.combo) return;
  const idle = Date.now() - (state.comboLast || 0);
  const lost = Math.floor(idle / CONFIG.COMBO_DECAY_MS);
  if (lost <= 0) return;
  // Bigger streaks bleed faster (rate scales with size) so a huge chain can't become a
  // permanent buff — small streaks (<=10) still drain at the classic 1 point / window.
  const rate = Math.max(1, Math.ceil(state.combo / 10));
  state.combo = Math.max(0, state.combo - lost * rate);
  state.comboLast = Date.now(); // re-anchor so the same idle window isn't charged twice
  if (typeof renderComboMeter === 'function' && currentTab === 'train') renderComboMeter();
}

/* ---------------- AFK (mobile away-training) ----------------
   While you're away from the Train tab for longer than AFK_IDLE_MS, the
   selected method keeps working at AFK_RATE (half speed; FULL with Night Shift).
   It is a separate, slower gear than the offline-on-load grant, so AFK never
   outpaces active play. */
function afkRate() {
  return boostActive('afk') ? CONFIG.AFK_RATE_BOOSTED : CONFIG.AFK_RATE;
}
function afkTicks(m) {
  return Math.max(1, Math.ceil(m.ticks / afkRate()));
}
/* Offline (welcome-back) earnings: at a FIXED OFFLINE_RATE (2× the ticks — a 5-tick
   action takes 10), so overnight training is a proper slow grind that never outpaces
   active play and gives a reason to check back the next day. Capped by OFFLINE_CAP_MS
   and OFFLINE_MAX_ACTIONS. Night Shift does NOT speed up offline (it only speeds up
   LIVE in-session AFK). Returns the grant summary or null. */
function offlineEarn(ms, skill, method) {
  if (!skill || !method) return null;
  if (typeof ms !== 'number' || !(ms >= CONFIG.OFFLINE_MIN_MS)) return null;
  // Check the level directly against THIS skill — NOT via canTrainMethod(), which
  // depends on the train-tab selection (train.skill) and is null at load time.
  // (Anti-exploit still holds: a method whose level dropped away never pays out.)
  if (!state || !state.skills[skill]) return null;
  if (method.lvl > levelFromXP(state.skills[skill].xp)) return null;
  const ticksPerAction = Math.max(1, Math.ceil(method.ticks / CONFIG.OFFLINE_RATE)); // 2× ticks: 10 per a 5-tick action
  const perActionMs = ticksPerAction * CONFIG.TICK_MS;
  let attempts = Math.floor(ms / perActionMs);
  attempts = Math.min(attempts, CONFIG.OFFLINE_MAX_ACTIONS);
  let done = 0, xp = 0, coins = 0, items = {};
  let cur = method;
  for (let i = 0; i < attempts; i++) {
    if (typeof canAfford !== 'function' || !canAfford(cur.needs || {})) {
      // AUTO-CYCLE: cascade down the tier ladder while supplies last (don't burn the attempt)
      const fb = (typeof bestAffordableMethod === 'function') ? bestAffordableMethod(skill) : null;
      if (fb && fb.id !== cur.id) { cur = fb; continue; }
      break; // out of materials, nothing left to cascade to
    }
    consumeItems(cur.needs || {});
    for (const id of cur.produces || []) items[id] = (items[id] || 0) + 1;
    xp += cur.xp;
    coins += Math.max(1, Math.round(cur.xp * CONFIG.COIN_RATE_TRAIN));
    done++;
  }
  if (!done) return null;
  return { skill, methodId: method.id, actions: done, xp: Math.round(xp), coins: Math.round(coins), items, ms };
}

/* ---------------- LIVE AFK (mobile away-training) ----------------
   Two gears, one rule: exactly ONE engine runs at a time.
   · user present  → the fast Train-tab engine (full speed)
   · user away     → the AFK engine (half speed, any tab)
   "away" = no pointer/key input for AFK_IDLE_MS. A tap instantly takes the
   user back into the fast gear — the AFK progress ring hands over smoothly. */
function userPresent() {
  if (!state) return true;
  return Date.now() - (state.lastInput || 0) < CONFIG.AFK_IDLE_MS;
}
function afkRunning() {
  return !!(state && state.afk && state.afk.on) && userPresent() === false;
}
let afkTimer = null;
function startAfkEngine() {
  if (afkTimer) return;
  afkTimer = setInterval(afkTick, CONFIG.TICK_MS);
}
function afkTick() {
  if (!state || !state.afk) return;
  if (!afkRunning()) { renderAfkBadge(); return; }
  const sk = state.afk.skill;
  const m = (METHODS[sk] || []).find(x => x.id === state.afk.method);
  if (!m) { state.afk.on = false; renderAfkBadge(); return; }
  if (m.lvl > levelFromXP(state.skills[sk].xp)) { state.afk.on = false; renderAfkBadge(); return; } // level dropped away
  if (!canAfford(m.needs || {})) {
    const fb = bestAffordableMethod(sk);
    if (fb && fb.id !== m.id) { // AUTO-CYCLE: cascade instead of pausing
      state.afk.method = fb.id;
      state.afk.prog = 0;
      state.afk.paused = false;
      if (state.trainSel && state.trainSel.skill === sk) state.trainSel.method = fb.id;
      if (train.skill === sk) train.selectedMethod = fb.id; // keep the Train tab honest
      if (currentTab === 'train') { showToast('AUTO-CYCLE', `Out of ${m.name} supplies — grinding ${fb.name}.`); renderTrain(); }
      scheduleSave();
      renderAfkBadge();
      return;
    }
    state.afk.paused = true; renderAfkBadge(); return; // out of materials, nothing left to cascade to
  }
  state.afk.paused = false;
  state.afk.prog = (state.afk.prog || 0) + 1;
  const total = afkTicks(m);
  if (state.afk.prog < total) {
    if (currentTab === 'train') updateRing(state.afk.prog, total);
    renderAfkBadge();
    return;
  }
  // action complete (half-speed gear: base XP, no boosts, no combo)
  state.afk.prog = 0;
  consumeItems(m.needs || {});
  for (const id of m.produces || []) addItem(id, 1);
  addXP(sk, m.xp);
  addCoins(actionCoins(m));
  bumpGrind(1); // the away grind counts toward the daily goal too
  statBump('actionsTrained');
  scheduleSave();
  renderGrid(); renderInv();
  if (currentTab === 'train') {
    gainLine(`🌙 AFK +${fmt(m.xp)} XP · ${(m.produces || []).map(id => '+1 ' + ITEMS[id].name).join(' · ')}`);
    renderTrain();
  }
  renderAfkBadge();
}
/* Record a training selection so the AFK engine (and offline earnings) know
   what to grind while the player is away. */
function rememberTrainSelection(skill, methodId) {
  if (!state || !skill || !methodId) return;
  state.trainSel = { skill, method: methodId };
  state.afk = { on: true, skill, method: methodId, prog: 0, paused: false };
  scheduleSave();
}

/* ---------------- UNIFIED CLASSIC REEL SET ----------------
   ONE single set of classic fruit-machine symbols on EVERY skill and EVERY
   machine — so players learn fast which faces pay and which are the jackpot,
   instead of a different pool per skill. The WILD (joker) substitutes for any
   face to complete a combo. These are reel-only: none of them are ITEMS, so
   they can never be looted, consumed, or sourced — pure slot faces.
   Fixed, learnable tiers:
     LOW    = cherry · orange · lemon · grapes
     MID    = watermelon · bell · star · top-hat
     HIGH   = money-bag · lucky-7 · crown      ← the jackpots
     WILD   = joker                            ← substitutes any face */
const CLASSIC_SYMS = [
  { i: 'c_cherry',     icon: '🍒', name: 'Cherry',     cls: 'low'  },
  { i: 'c_orange',     icon: '🍊', name: 'Orange',     cls: 'low'  },
  { i: 'c_lemon',      icon: '🍋', name: 'Lemon',      cls: 'low'  },
  { i: 'c_grapes',     icon: '🍇', name: 'Grapes',     cls: 'low'  },
  { i: 'c_watermelon', icon: '🍉', name: 'Watermelon', cls: 'mid'  },
  { i: 'c_bell',       icon: '🔔', name: 'Bell',       cls: 'mid'  },
  { i: 'c_star',       icon: '⭐', name: 'Star',       cls: 'mid'  },
  { i: 'c_tophat',     icon: '🎩', name: 'Top Hat',    cls: 'mid'  },
  { i: 'c_bag',        icon: '💰', name: 'Money Bag',  cls: 'high' },
  { i: 'c_seven',      icon: '7️⃣', name: 'Lucky 7',    cls: 'high' },
  { i: 'c_crown',      icon: '👑', name: 'Crown',      cls: 'high' },
  { i: 'c_wild',       icon: '🃏', name: 'WILD',       cls: 'wild' },
];
const WILD  = 'c_wild';
const LOWS  = CLASSIC_SYMS.filter(s => s.cls === 'low');
const MIDS  = CLASSIC_SYMS.filter(s => s.cls === 'mid');
const HIGHS = CLASSIC_SYMS.filter(s => s.cls === 'high');
const WILDS = CLASSIC_SYMS.filter(s => s.cls === 'wild');
// Legacy names kept working for tests / old references.
const REEL_SYMS = CLASSIC_SYMS;
const UNIVERSAL_SYMS = WILDS; // the WILD rides every machine
function symIcon(id) {
  const s = CLASSIC_SYMS.find(x => x.i === id);
  if (s) return s.icon;
  if (ITEMS[id]) return ITEMS[id].icon;
  return '❓';
}
function symName(id) {
  const s = CLASSIC_SYMS.find(x => x.i === id);
  if (s) return s.name;
  if (ITEMS[id]) return ITEMS[id].name;
  return id;
}
// The reels show the SAME classic set regardless of skill (one learnable
// paytable). reelPoolsFor() keeps its previous shape so callers don't break.
function reelSymbolsFor(_skill) {
  return CLASSIC_SYMS;
}
function reelPoolsFor(_skill) {
  return { ALL: CLASSIC_SYMS, LOWS, MIDS, HIGHS, WILDS };
}

/* ---------------- ZONES ---------------- */
// 23 skills × 99 = 2,277 max total level → breakpoints re-tiered to span the full range.
const ZONES = [
  { id: 'redbridge', name: 'Red Bridge', emoji: '🏘', min: 1,    max: 250,
    mults: [1, 2],
    desc: 'Your starting slum. A grimy dockside where the first bets are small and the slots are forgiving. x1 and x2 multipliers.' },
  { id: 'draynar',   name: 'Draynar',   emoji: '🏯', min: 251,  max: 600,
    mults: [1, 2, 3],
    desc: 'The trading district. Lantern-lit market halls, bigger fish, and the x3 lever for those with the nerve. Max bet 10,000 XP.' },
  { id: 'faladar',   name: 'Faladar',   emoji: '🏰', min: 601,  max: 1100,
    mults: [1, 2, 3, 3.5, 4],
    desc: 'The gilded keep. Gilded cages and gilded odds — x3.5 and x4 join the table. Max bet 15,000 XP.' },
  { id: 'varrook',   name: 'Varrook',   emoji: '🌋', min: 1101, max: 2277,
    mults: [1, 2, 3, 3.5, 4, 5, 10],
    desc: 'The forbidden spire. Where legends go to ruin themselves. All seven multipliers, x10 included. Max bet 25,000 XP.' },
];
function zoneForTotal(totalLvl) {
  for (let i = ZONES.length - 1; i >= 0; i--) if (totalLvl >= ZONES[i].min) return ZONES[i];
  return ZONES[0];
}
function totalLevels() {
  return SKILLS.reduce((s, k) => s + levelFromXP(state.skills[k].xp), 0);
}

/* ---------------- STATE ---------------- */
const SAVE_KEY = 'bumbridge_save_v1'; // legacy storage key name — kept stable so existing saves still load
let state = null;
function freshState() {
  const skills = {};
  for (const k of SKILLS) skills[k] = { xp: 0 };
  return {
    skills,
    inv: {},                       // item id -> count
    zone: 'redbridge',             // zone the player is physically in
    selectedSkill: 'mining',       // slot target skill
    sound: true,
    haptic: true,
    coins: CONFIG.COIN_START,      // shop currency
    boosts: {},                    // boost id -> expiry timestamp (ms)
    machine: 'classic',            // selected slot machine (classic | voltage | fortune)
    pot: CONFIG.POT_START,         // FORTUNE progressive pot (absolute XP)
    heat: 0,                       // win-streak heat 0..HEAT_MAX
    combo: 0,                      // fast-tap training streak 0..STREAK_HARD_MAX (heats up to INFERNO)
    comboLast: 0,                  // timestamp of the last combo tap
    recent: [],                    // recent spin results — the momentum ticker
    lastSeen: Date.now(),          // offline-training anchor
    lastInput: Date.now(),         // last user input (AFK detection)
    afk: { on: false, skill: null, method: null, since: 0 }, // live AFK run (Train tab)
    trainSel: null,                // { skill, method } last training selection (for offline run)
    daily: { last: '', streak: 0 }, // daily bonus (streak): last = local YYYY-MM-DD, streak = consecutive days
    grind: { day: '', actions: 0, claimed: false }, // daily grind goal: actions completed today + claim flag
    stats: { spins: 0, wins: 0, losses: 0, biggestWin: 0, biggestLoss: 0, coinsEarned: 0, actionsTrained: 0, gambles: 0, gambleWins: 0 },
    ui: { gridCollapsed: null },  // null = decide at boot from the viewport; true/false once known
  };
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return freshState();
    const s = JSON.parse(raw);
    const f = freshState();
    // merge defensively
    for (const k of SKILLS) if (s.skills && s.skills[k]) f.skills[k] = { xp: Math.max(0, Math.min(CONFIG.MAX_XP, s.skills[k].xp | 0)) };
    if (s.inv && typeof s.inv === 'object') f.inv = {};
    if (f.inv !== undefined && s.inv) for (const k of Object.keys(s.inv)) if (ITEMS[k]) f.inv[k] = Math.max(0, s.inv[k] | 0);
    if (ZONES.some(z => z.id === s.zone)) f.zone = s.zone;
    if (f.zone === 'bumbridge') f.zone = 'redbridge'; // migrate pre-rename saves
    if (SKILLS.includes(s.selectedSkill)) f.selectedSkill = s.selectedSkill;
    f.sound = s.sound !== false;
    f.haptic = s.haptic !== false;
    if (Array.isArray(s.recent)) f.recent = s.recent.slice(0, 8).filter(r => r && typeof r.name === 'string' && typeof r.net === 'number');
    // migrate legacy 4-skill saves: new skills default to 0 XP
    if (typeof s.coins === 'number' && isFinite(s.coins)) f.coins = Math.max(0, Math.round(s.coins));
    if (s.boosts && typeof s.boosts === 'object') {
      for (const [id, exp] of Object.entries(s.boosts)) if (typeof exp === 'number' && isFinite(exp)) f.boosts[id] = exp;
    }
    if (s.daily && typeof s.daily === 'object'
        && typeof s.daily.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.daily.last)) {
      f.daily = { last: s.daily.last, streak: Math.max(1, Math.min(5, (s.daily.streak | 0) || 1)) };
    }
    if (s.grind && typeof s.grind === 'object'
        && typeof s.grind.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.grind.day)) {
      f.grind = { day: s.grind.day, actions: Math.max(0, Math.min(9999, s.grind.actions | 0)), claimed: !!s.grind.claimed };
    }
    if (s.stats && typeof s.stats === 'object') {
      const n = v => (typeof v === 'number' && isFinite(v) && v >= 0) ? Math.round(v) : 0;
      f.stats = { spins: n(s.stats.spins), wins: n(s.stats.wins), losses: n(s.stats.losses),
                  biggestWin: n(s.stats.biggestWin), biggestLoss: n(s.stats.biggestLoss),
                  coinsEarned: n(s.stats.coinsEarned), actionsTrained: n(s.stats.actionsTrained),
                  gambles: n(s.stats.gambles), gambleWins: n(s.stats.gambleWins) };
    }
    if (CONFIG.SLOT_MACHINES.some(m => m.id === s.machine)) f.machine = s.machine;
    if (typeof s.pot === 'number' && isFinite(s.pot)) f.pot = Math.max(CONFIG.POT_START, Math.min(CONFIG.POT_CAP, Math.round(s.pot)));
    if (typeof s.heat === 'number' && isFinite(s.heat)) f.heat = Math.max(0, Math.min(CONFIG.HEAT_MAX, Math.round(s.heat)));
    if (typeof s.combo === 'number' && isFinite(s.combo)) f.combo = Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, Math.round(s.combo)));
    if (typeof s.comboLast === 'number' && isFinite(s.comboLast)) f.comboLast = s.comboLast;
    if (typeof s.lastSeen === 'number' && isFinite(s.lastSeen)) f.lastSeen = s.lastSeen;
    if (typeof s.lastInput === 'number' && isFinite(s.lastInput)) f.lastInput = s.lastInput;
    if (s.afk && typeof s.afk === 'object' && s.afk.on
        && SKILLS.includes(s.afk.skill) && (METHODS[s.afk.skill] || []).some(m => m.id === s.afk.method)) {
      f.afk = { on: true, skill: s.afk.skill, method: s.afk.method,
                prog: Number(s.afk.prog) || 0, paused: !!s.afk.paused };
    }
    if (s.trainSel && typeof s.trainSel === 'object' && SKILLS.includes(s.trainSel.skill)
        && (METHODS[s.trainSel.skill] || []).some(m => m.id === s.trainSel.method)) {
      f.trainSel = { skill: s.trainSel.skill, method: s.trainSel.method };
    }
    // skill-grid collapse preference: honor an explicit saved value, else keep null
    if (s.ui && typeof s.ui === 'object' && typeof s.ui.gridCollapsed === 'boolean') {
      f.ui = { gridCollapsed: s.ui.gridCollapsed };
    }
    return f;
  } catch { return freshState(); }
}
let saveTimer = null;
function save(flash = true) {
  if (state) state.lastSeen = Date.now(); // offline-earnings anchor = last time we were alive
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch {}
  if (flash) flashSaved();
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save(false), 400);
}
setInterval(() => save(false), CONFIG.AUTO_SAVE_MS);
window.addEventListener('beforeunload', () => save(false));

function invCount(id) { return state.inv[id] || 0; }
function addItem(id, n = 1) { state.inv[id] = (state.inv[id] || 0) + n; }
function consumeItems(need) {
  for (const [id, n] of Object.entries(need)) if (invCount(id) < n) return false;
  for (const [id, n] of Object.entries(need)) state.inv[id] -= n;
  return true;
}
function canAfford(need) {
  for (const [id, n] of Object.entries(need)) if (invCount(id) < n) return false;
  return true;
}

/* Coins — shop currency earned by training and slot wins */
function addCoins(n) {
  const c = Math.round(n);
  state.coins = Math.max(0, (state.coins | 0) + c);
  if (c > 0 && state.stats) state.stats.coinsEarned += c; // lifetime coins earned (sinks subtract directly)
  renderCoins();
}
/* Stats — lifetime counters (spins, wins, biggest, actions, coins). Pure state
   mutations so the headless sandbox can drive + assert them. */
function statBump(k, n = 1) {
  if (state && state.stats) state.stats[k] = (state.stats[k] || 0) + Math.max(0, n | 0);
}
function statMax(k, v) {
  if (state && state.stats) state.stats[k] = Math.max(state.stats[k] || 0, v | 0);
}
/* DOUBLE UP — pure core. The coin is fair: heads doubles the net winnings,
   tails erases them (stake returned). E[result] = 0.5·2net + 0.5·0 = net →
   EV-neutral, so the machine's tuned house edge is preserved exactly. */
function gambleOutcome(net, heads) {
  const n = Math.max(0, Math.round(net || 0));
  return heads ? n * 2 : 0;
}
function canGamble() {
  const g = slots.gamble;
  return !!(g && g.active && !g.flipping)
    && g.net >= CONFIG.GAMBLE_MIN_NET
    && g.net <= CONFIG.GAMBLE_MAX_NET
    && g.streak < CONFIG.GAMBLE_MAX_STREAK;
}
function renderCoins() {
  const el = $('#coin-chip');
  if (el) el.textContent = '🪙 ' + fmt(state.coins || 0);
}

/* Shop boosts — timestamp-based, lazily expired, one active instance each */
function boostActive(id) {
  const exp = state && state.boosts ? state.boosts[id] : null;
  return typeof exp === 'number' && exp > Date.now();
}
function boostRemaining(id) {
  const exp = state && state.boosts ? state.boosts[id] : null;
  return (typeof exp === 'number' && exp > Date.now()) ? exp - Date.now() : 0;
}
function buyBoost(id) {
  const b = CONFIG.BOOSTS.find(x => x.id === id);
  if (!b) return;
  const now = Date.now();
  const capMs = b.stackCap || b.dur;
  // Already at the stacked max? Don't charge for a ticket that can't add any time.
  if (boostRemaining(id) >= capMs) {
    showToast('MAX REACHED', `${b.name} is already at its max (${fmtDur(capMs)}).`);
    audio.lose();
    return;
  }
  if ((state.coins || 0) < b.price) {
    showToast('NOT ENOUGH COINS', `Need ${fmt(b.price)} 🪙 — earn coins by training and winning.`);
    audio.lose();
    return;
  }
  state.coins -= b.price;
  // STACK: extend from the current expiry (or now if expired) by one ticket's dur,
  // but never past the boost's hard cap (measured from now).
  const base = Math.max(now, (state.boosts && state.boosts[id]) || 0);
  state.boosts[id] = Math.min(base + b.dur, now + capMs);
  audio.big();
  confetti(30);
  save();
  renderCoins();
  renderShop();
  const remain = boostRemaining(id);
  const atCap = remain >= capMs;
  showToast(atCap ? 'MAXED OUT' : 'BOOST STACKED', `${b.name} — ${fmtDur(remain)} active.`);
}

/* ---------------- DAILY BONUS (streak) ----------------
   One claim per local calendar day. Consecutive days build the streak and the
   reward climbs 100 → 500 🪙 (day 1 → day 5+). A missed day resets the streak
   to 1, but the claim is still available. Classic return hook. */
function localDayStr(d) {
  d = d || new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function dailyReward(streak) {
  return 100 * Math.max(1, Math.min(5, streak | 0));
}
function dailyInfo() {
  const d = (state && state.daily) || { last: '', streak: 0 };
  const y = new Date(); y.setDate(y.getDate() - 1);
  const claimed = d.last === localDayStr();
  const nextStreak = (d.last === localDayStr(y)) ? (d.streak || 0) + 1 : 1;
  return { claimed, streak: d.streak || 0, nextStreak, reward: dailyReward(nextStreak), last: d.last || null };
}
function claimDaily() {
  if (!state) return null;
  const info = dailyInfo();
  if (info.claimed) { showToast('DAILY BONUS', 'Already claimed — comes back tomorrow.'); return null; }
  state.daily = { last: localDayStr(), streak: info.nextStreak };
  addCoins(info.reward);
  showToast('DAILY BONUS', `Day ${info.nextStreak} streak — +${fmt(info.reward)} 🪙${info.nextStreak >= 5 ? ' (max streak)' : ''}`);
  audio.big();
  confetti(50);
  save();
  renderCoins();
  if (typeof renderShop === 'function') renderShop();
  return { streak: info.nextStreak, coins: info.reward };
}

/* ---------------- DAILY GRIND (daily training-action goal) ----------------
   One goal per local day: complete DAILY_GRIND_ACTIONS training actions from
   ANY source (Train tab, AFK engine, offline welcome-back grant) and claim a
   coin reward. Resets at midnight. The classic mobile return hook — it gives
   the slow tab a reason to exist every single day. */
function grindInfo() {
  const d = (state && state.grind) || { day: '', actions: 0, claimed: false };
  const today = localDayStr();
  const actions = d.day === today ? (d.actions | 0) : 0;
  const claimed = d.day === today && !!d.claimed;
  const target = CONFIG.DAILY_GRIND_ACTIONS;
  return { actions: Math.min(actions, 9999), target, claimed, ready: actions >= target && !claimed, reward: CONFIG.DAILY_GRIND_REWARD };
}
function bumpGrind(n = 1) {
  if (!state) return;
  const amt = Math.max(0, n | 0);
  if (!amt) return;
  const today = localDayStr();
  if (!state.grind || state.grind.day !== today) state.grind = { day: today, actions: 0, claimed: false };
  if (state.grind.claimed) return; // goal banked today — the counter rests until tomorrow
  state.grind.actions = Math.min(9999, state.grind.actions + amt);
  scheduleSave();
}
function claimGrind() {
  if (!state) return null;
  const info = grindInfo();
  if (!info.ready) {
    showToast('DAILY GRIND', info.claimed ? 'Already claimed — comes back tomorrow.' : `Not done yet — ${info.actions}/${info.target} actions.`);
    audio.lose();
    return null;
  }
  state.grind.claimed = true;
  addCoins(info.reward);
  showToast('DAILY GRIND', `+${fmt(info.reward)} 🪙 — see you tomorrow!`);
  audio.big();
  confetti(40);
  save();
  renderCoins();
  if (typeof renderShop === 'function') renderShop();
  return { coins: info.reward };
}

/* XP mutation with level tracking */
function addXP(skill, amount) {
  const before = state.skills[skill].xp;
  state.skills[skill].xp = Math.min(CONFIG.MAX_XP, before + Math.round(amount));
  const ups = levelUpCount(before, state.skills[skill].xp);
  if (ups > 0) onLevelUps(skill, levelFromXP(state.skills[skill].xp));
  scheduleSave();
  return ups;
}
function removeXP(skill, amount) {
  const before = state.skills[skill].xp;
  state.skills[skill].xp = Math.max(0, before - Math.round(amount));
  scheduleSave();
  return levelFromXP(state.skills[skill].xp);
}
function onLevelUps(skill, newLvl) {
  const meta = SKILL_META[skill];
  showToast('LEVEL UP!', `${meta.name} → ${newLvl}`);
  confetti();
  audio.levelUp();
  vibrate([30, 40, 60]); // level-ups have a signature buzz
  // zone may have changed
  const z = zoneForTotal(totalLevels());
  if (z.id !== state.zone) state.zone = z.id; // auto-move to newly unlocked zone
  renderAll();
}

/* ---------------- AUDIO (Web Audio, no assets) ---------------- */
const audio = {
  ctx: null,
  ensure() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type = 'sine', gain = 0.12, when = 0) {
    if (!state.sound) return null;
    this.ensure(); if (!this.ctx) return null;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
    return o;
  },
  tick()    { this.tone(220, .05, 'square', .05); },
  tap()     { this.tone(330, .06, 'triangle', .08); },
  win()     { [523, 659, 784].forEach((f, i) => this.tone(f, .18, 'sine', .12, i * .09)); },
  big()     { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, .25, 'sine', .14, i * .1)); },
  jackpot() {
    [392,523,659,784,1046,1318,1568].forEach((f, i) => this.tone(f, .3, 'sine', .15, i * .12));
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, .5, 'triangle', .08, .9 + i * .08)); // orchestral layer
    this.tone(2093, .9, 'sine', .1, .95);
  },
  lose()    { this.tone(196, .18, 'sawtooth', .06); this.tone(147, .25, 'sawtooth', .06, .12); },
  tease()   { this.tone(660, .1, 'sine', .05); this.tone(550, .18, 'sine', .055, .15); }, // near-miss “so close”
  levelUp() { [659, 784, 988, 1318].forEach((f, i) => this.tone(f, .22, 'triangle', .13, i * .08)); },
  click()   { this.tone(440, .04, 'square', .04); },
  /* --- machine ambience --- */
  spinStart() {
    if (!state.sound) return;
    this.ensure(); if (!this.ctx) return;
    this.spinStop();
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(42, t);
    o.frequency.linearRampToValueAtTime(68, t + 2.3);
    f.type = 'lowpass'; f.frequency.value = 200;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.2);
    g.gain.setValueAtTime(0.045, t + 2.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.7);
    o.connect(f); f.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + 2.8);
    this._hum = o;
  },
  spinStop() {
    this.clearClunks();
    if (this._hum) { try { this._hum.stop(); } catch {} this._hum = null; }
  },
  clunk(when = 0) {
    const a = this.tone(78, .07, 'square', .11, when);
    const b = this.tone(52, .13, 'sine', .12, when);
    if (a) this._clunks.push(a);
    if (b) this._clunks.push(b);
  },
  // Cancel any clunks scheduled for a normal spin (used by a fast-forward skip so
  // the reels don't "clunk" again after they've already snapped into place).
  clearClunks() {
    (this._clunks || []).forEach(o => { try { o.stop(); } catch {} });
    this._clunks = [];
  },
  // The "reels caught up" thock when the player taps to jump to the result.
  fastClack() { this.clearClunks(); this.tone(150, .05, 'square', .13); this.tone(70, .09, 'sine', .14, .01); },
  heatUp() { [880, 1174, 1568].forEach((f, i) => this.tone(f, .06, 'triangle', .06, i * .045)); },
  claim() { [660, 880, 1100, 1320, 1760].forEach((f, i) => this.tone(f, .09, 'square', .055, i * .05)); },
  combo(n) { this.tone(480 + Math.min(10, n) * 55, .06, 'square', .07); },
  streakMilestone(n) { // “every 50 taps” — an ascending 4-note sting + high ping, pitch climbs with the multiple
    const k = Math.min(8, Math.max(1, Math.round((n || 0) / CONFIG.STREAK_HAPTIC_EVERY)));
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f * (1 + k * 0.05), .11, 'triangle', .09, i * .06));
    this.tone(1318 + k * 90, .2, 'sine', .1, .24);
  },
  /* --- DOUBLE UP (risk it) --- */
  toss() { // the coin leaves your hand — a falling whoosh
    if (!state.sound) return;
    this.ensure(); if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(880, t);
    o.frequency.exponentialRampToValueAtTime(130, t + 0.42);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + 0.55);
  },
  heads() { [1046, 1318, 1568].forEach((f, i) => this.tone(f, .15, 'sine', .12, i * .07)); this.tone(2093, .32, 'sine', .09, .21); },
  tails() { this.tone(220, .2, 'sawtooth', .07); this.tone(110, .3, 'sawtooth', .09, .14); },
  coinClink(n = 7) { // the payout lands in your pocket — a scatter of high clinks
    for (let i = 0; i < (n | 0); i++) this.tone(1600 + Math.random() * 900, .06, 'square', .045, i * .045);
  },
};

/* ---------------- UI HELPERS ---------------- */
const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const fmt = n => Math.round(n).toLocaleString('en-US');
/* Any user input refreshes the AFK clock (called from the global pointerdown listener). */
function bumpLastInput() {
  if (state) state.lastInput = Date.now();
  cancelDemo(); // any input kills a pending attract-mode timer
}
/* Haptics (mobile): the phone itself talks to the player. Respects the haptic toggle & no-ops where unsupported. */
function vibrate(pattern) {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (state && state.haptic === false) {
      navigator.vibrate(0);
      return;
    }
    navigator.vibrate(pattern);
  } catch {}
}
function syncHapticBtn() {
  const btn = $('#btn-haptic');
  if (!btn || !state) return;
  const on = state.haptic !== false;
  btn.classList.toggle('muted', !on);
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? 'Haptic vibration: ON (tap to disable)' : 'Haptic vibration: OFF (tap to enable)';
}
function toggleHaptic() {
  if (!state) return;
  state.haptic = !(state.haptic !== false);
  syncHapticBtn();
  audio.click();
  if (state.haptic) {
    vibrate(25);
  } else {
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(0); } catch {}
  }
  save(false);
  showToast('HAPTICS', state.haptic ? 'Vibration enabled' : 'Vibration disabled');
}

function showToast(title, sub) {
  const t = $('#toast');
  $('#toast-title').textContent = title;
  $('#toast-sub').textContent = sub;
  t.classList.remove('hidden', 'hide');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { t.classList.add('hide'); setTimeout(() => t.classList.add('hidden'), 420); }, 1800);
}
function flashSaved() {
  const b = $('#btn-save');
  b.classList.add('saving'); $('#save-label').textContent = 'Saved ✓';
  setTimeout(() => { b.classList.remove('saving'); $('#save-label').textContent = 'Save'; }, 900);
}
function confetti(n = 60) {
  const box = $('#confetti');
  const colors = ['#f5c542', '#3ddc84', '#4da3ff', '#a78bfa', '#ff5d6c', '#fff'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('div');
    p.className = 'cf-piece';
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = (1.2 + Math.random() * 1.6) + 's';
    p.style.animationDelay = (Math.random() * .4) + 's';
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(p);
    setTimeout(() => p.remove(), 3400);
  }
}
function floatXP(text, cls, x, y) {
  const el = document.createElement('div');
  el.className = 'float-xp ' + cls;
  el.textContent = text;
  el.style.left = (x || window.innerWidth / 2) + 'px';
  el.style.top = (y || window.innerHeight / 2) + 'px';
  el.style.translate = '-50% 0';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}
/* Radial particle burst — gold sparks for MEGA/JACKPOT, green for claims */
function particleBurst(n = 28, color = '#ffd97a') {
  const box = $('#particles');
  if (!box) return;
  const cx = window.innerWidth / 2, cy = window.innerHeight * 0.3;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('div');
    p.className = 'pt';
    const ang = (Math.PI * 2 * i) / n + Math.random() * 0.6;
    const dist = 70 + Math.random() * 150;
    p.style.left = cx + 'px';
    p.style.top = cy + 'px';
    p.style.background = color;
    p.style.boxShadow = `0 0 8px ${color}`;
    p.style.setProperty('--dx', (Math.cos(ang) * dist) + 'px');
    p.style.setProperty('--dy', (Math.sin(ang) * dist) + 'px');
    p.style.animationDuration = (0.65 + Math.random() * 0.55) + 's';
    box.appendChild(p);
    setTimeout(() => p.remove(), 1500);
  }
}
/* Number count-up on the win banner — the payout tallies instead of popping.
   prefix (e.g. 'PAID ') replaces the '+' sign so big wins read as a TOTAL payout. */
function countUp(el, target, ms = 650, prefix = '') {
  const label = v => prefix ? prefix + fmt(v) + ' XP' : (target >= 0 ? '+' : '') + fmt(v) + ' XP';
  if (!el || typeof requestAnimationFrame !== 'function') { if (el) el.textContent = label(target); return; }
  const start = performance.now();
  const frame = (t) => {
    const k = Math.min(1, (t - start) / ms);
    const eased = 1 - Math.pow(1 - k, 3);
    const v = Math.round(target * eased);
    el.textContent = label(v);
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
function reelFlash() {
  const f = document.querySelector('.reel-frame');
  if (!f) return;
  f.classList.remove('flash-win');
  void f.offsetWidth;
  f.classList.add('flash-win');
}
/* WIN CELLS — after a win, the matching faces on every winning payline glow gold.
   Each hit specifies the row offsets per reel (0 = top, 1 = middle, 2 = bottom) and how
   many reels matched (3 or 4 from the left). */
function markWinCells(hits = null) {
  $$('.reel-strip .sym.win-cell').forEach(el => el.classList.remove('win-cell'));
  const list = Array.isArray(hits) && hits.length
    ? hits
    : [{ rows: [1, 1, 1, 1], count: 4 }];
  for (const h of list) {
    const rows = h.rows || [1, 1, 1, 1];
    const count = h.count || 4;
    for (let r = 0; r < count; r++) {
      const el = $('#strip-' + r);
      if (!el || !el.children) continue;
      const cellIdx = (CONFIG.STRIP_RANDOM_CELLS - 1) + (rows[r] ?? 1);
      const cell = el.children[cellIdx];
      if (cell) cell.classList.add('win-cell');
    }
  }
  const m = $('#machine');
  if (m && m.classList) { m.classList.add('winning'); setTimeout(() => m.classList.remove('winning'), 2800); }
}
function clearWinCells() {
  $$('.reel-strip .sym.win-cell').forEach(el => el.classList.remove('win-cell'));
}
/* Coin rain — MEGA/JACKPOT and DOUBLE UP wins shower the screen with coins */
function coinRain(n = 22) {
  const box = $('#confetti');
  if (!box) return;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('div');
    p.className = 'coin-piece';
    p.textContent = '🪙';
    p.style.left = Math.random() * 100 + 'vw';
    p.style.animationDuration = (1.3 + Math.random() * 1.1) + 's';
    p.style.animationDelay = (Math.random() * .5) + 's';
    box.appendChild(p);
    setTimeout(() => p.remove(), 3200);
  }
}
/* RECENT — one-line momentum feed: the last few spins, wins green, losses red.
   A casino never lets you forget how close the last one was. */
function pushRecent(name, net) {
  if (!state) return;
  state.recent = state.recent || [];
  state.recent.unshift({ name, net: Math.round(net), ts: Date.now() });
  state.recent = state.recent.slice(0, 8);
  renderRecent();
  scheduleSave();
}
function renderRecent() {
  const el = $('#recent-line');
  if (!el || !state) return;
  const list = state.recent || [];
  if (!list.length) {
    el.innerHTML = '<span class="rc-empty">No spins yet — tap anywhere to play.</span>';
    return;
  }
  el.innerHTML = '<span class="rc-label">RECENT</span>' + list.slice(0, 6).map(r => {
    const win = r.net > 0;
    return `<span class="rc-chip ${win ? 'win' : 'loss'}" title="${r.name}">${win ? '+' : ''}${fmt(r.net)} XP</span>`;
  }).join('');
}
/* JACKPOT: the WHOLE screen flashes in the MACHINE's own color — a jackpot
   must feel like the entire device is celebrating, and each machine keeps
   its identity even at the loudest moment (gold / violet / crimson). */
function screenFlash(color) {
  const f = $('#screen-flash');
  if (!f) return;
  if (color) f.style.setProperty('--flash', color);
  f.classList.remove('on');
  void f.offsetWidth;
  f.classList.add('on');
}

/* ---------------- TABS ---------------- */
let currentTab = 'slots';
function setTab(id) {
  currentTab = id;
  $$('.tab').forEach(t => t.classList.add('hidden'));
  $(`#tab-${id}`).classList.remove('hidden');
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  // Training pauses the moment you leave the Train tab, and the tab forgets which
  // method was selected on the way back — this stops players from re-selecting a
  // method they no longer have the level for.
  if (currentTab === 'train' || id === 'train') {
    train.selectedMethod = null;
    train.progress = 0;
    updateRing(0, 1);
    renderTrain();
  }
  // auto-spin dies with the Slots tab; coming back resumes it (if the player left it on)
  if (id !== 'slots') { setAutoSpin(false); cancelDemo(); }
  if (id === 'slots' && slots.auto) {
    clearTimeout(slots._autoT);
    slots._autoT = setTimeout(() => {
      if (slots.auto && currentTab === 'slots' && !slots.spinning) spin();
    }, 400);
  }
  if (id === 'zones') renderZones();
  if (id === 'inv') renderInv();
  renderGrid();
}

/* ---------------- SKILL GRID (3x8) + XP POPOVER ---------------- */
// 24 cells: TOTAL + all 23 skills. A single tap on a skill cell SELECTS it
// (slot target on the Slots tab, training skill on the Train tab) AND shows its
// XP detail. No double-tap anywhere.
function selectSkill(skill) {
  state.selectedSkill = skill;
  if (currentTab === 'train') selectTrainSkill(skill);
  audio.tap();
  renderSlots();
  renderGrid();
}
function renderGrid() {
  const grid = $('#skill-grid');
  grid.innerHTML = '';
  const t = document.createElement('div');
  t.className = 'sg-cell total';
  t.innerHTML = `<span class="sc-icon">Σ</span><span class="sc-name">TOTAL</span><span class="sc-lvl">${totalLevels()}</span>`;
  grid.appendChild(t);
  for (const s of SKILLS) {
    const meta = SKILL_META[s];
    const lvl = levelFromXP(state.skills[s].xp);
    const d = document.createElement('div');
    d.className = 'sg-cell skill' + (state.selectedSkill === s ? ' active' : '');
    d.innerHTML = `<span class="sc-icon">${meta.icon}</span><span class="sc-name">${meta.name}</span><span class="sc-lvl">${lvl}</span>`;
    d.dataset.skill = s;
    // click handling is delegated on #skill-grid in init() — one tap selects + shows XP
    grid.appendChild(d);
  }
  renderGridHeader();
}
/* The always-visible SKILLS bar (collapsible header): shows the selected skill so
   the player always knows what they're playing, plus their total level. */
function renderGridHeader() {
  const sel = $('#sg-selected');
  const tot = $('#sg-total');
  if (!state) return;
  const meta = SKILL_META[state.selectedSkill];
  if (sel) sel.innerHTML = `<span class="sps-ico">${meta.icon}</span>${meta.name} <b>${levelFromXP(state.skills[state.selectedSkill].xp)}</b>`;
  if (tot) tot.textContent = 'Σ ' + totalLevels();
}
/* ---------------- COLLAPSIBLE SKILL GRID (mobile space-saving) ---------------- */
function applyGridCollapsed(collapsed) {
  const app = $('#app');
  if (app) app.classList.toggle('grid-collapsed', !!collapsed);
  const btn = $('#sg-toggle');
  if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
}
function toggleGrid() {
  if (!state) return;
  state.ui = state.ui || {};
  state.ui.gridCollapsed = !state.ui.gridCollapsed;
  applyGridCollapsed(state.ui.gridCollapsed);
  audio.click();
  save(false); // persist the preference quietly (no "saved" flash for a UI toggle)
  // the grid opening/closing can change the layout; re-flow the popover anchor is
  // automatic via --grid-h, but make sure the active tab still shows its content
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(renderAll);
}

let xpTimer = null;
let xpPopSkill = null; // which skill the nameplate is about (for GO TRAIN NOW)
function showXPPopover(skill) {
  const pop = $('#xp-pop');
  xpPopSkill = skill;
  const meta = SKILL_META[skill];
  const lvl = levelFromXP(state.skills[skill].xp);
  const cur = state.skills[skill].xp;
  const next = lvl >= 99 ? null : XP_TABLE[lvl + 1];
  $('#xp-pop-skill').textContent = meta.name;
  $('#xp-pop-lvl').textContent = lvl;
  $('#xp-pop-next').textContent = next ? lvl + 1 : 'MAX';
  $('#xp-pop-cur').textContent = fmt(cur) + ' XP';
  $('#xp-pop-need').textContent = next ? (fmt(next - cur) + ' XP to go') : 'Maxed out';
  const pct = next ? Math.min(100, ((cur - XP_TABLE[lvl]) / (XP_TABLE[lvl + 1] - XP_TABLE[lvl])) * 100) : 100;
  $('#xp-pop-fill').style.width = pct + '%';
  pop.classList.remove('hidden', 'fadeout');
  // countdown starts on finger release (click = release); the solid overlay fades after 3s
  clearTimeout(xpTimer);
  xpTimer = setTimeout(() => {
    pop.classList.add('fadeout');
    setTimeout(() => pop.classList.add('hidden'), 480);
  }, CONFIG.XP_POPUP_MS);
}
/* GO TRAIN NOW — the button on the skill nameplate (shown from ANY tab) takes the
   player straight to the Train tab with this skill selected + its best method armed. */
function goTrainNow() {
  const sk = xpPopSkill;
  if (!sk) return;
  const pop = $('#xp-pop');
  if (pop) { clearTimeout(xpTimer); pop.classList.add('hidden'); }
  setTab('train');
  selectSkill(sk); // currentTab is now 'train' -> selectTrainSkill(sk) arms the skill
}

/* ---------------- TAB 2 : SLOW TRAINING ---------------- */
const train = {
  skill: null,
  selectedMethod: null,
  progress: 0,        // ticks completed on current action
  running: true,      // engine always ticks; work only when a method is selected
  _raf: null,
  _finishing: false,  // the "full ring" completion beat is in flight
  _finishT: null,
};
function trainMethod() {
  if (!train.skill || !train.selectedMethod) return null;
  return METHODS[train.skill].find(m => m.id === train.selectedMethod) || null;
}
/* Anti-exploit: a selection only trains if the player still has the level for it.
   (Jump To can select a method you're not level for yet — it stays visible and
   highlighted, but it will never grant XP until you reach the level.) */
function canTrainMethod(m) {
  return !!(m && train.skill && m.lvl <= levelFromXP(state.skills[train.skill].xp));
}
/* AUTO-CYCLE (AFK-friendly): the highest-tier method of a skill that is BOTH
   level-unlocked and currently affordable. When the selected method runs out of
   supplies, training cascades to this instead of stalling — the active tab,
   the AFK engine, and offline earnings all use it. Null = nothing left to grind. */
function bestAffordableMethod(sk) {
  if (!sk || !state || !state.skills[sk]) return null;
  const lvl = levelFromXP(state.skills[sk].xp);
  let best = null;
  for (const m of METHODS[sk] || []) {
    if (m.lvl > lvl) continue;
    if (!canAfford(m.needs || {})) continue;
    if (!best || m.lvl > best.lvl) best = m;
  }
  return best;
}
/* Swift Hands: actions finish 2 ticks sooner (floor 3) */
function effTicks(m) {
  return boostActive('speed') ? Math.max(3, m.ticks - CONFIG.SPEED_TICKS_OFF) : m.ticks;
}
/* XP Surge: +50% XP from slow training */
function trainXp(m) {
  return Math.round(m.xp * (boostActive('xp') ? CONFIG.XP_BONUS : 1));
}
/* Coins per completed action (tier scales with method XP) */
function actionCoins(m) {
  return Math.max(1, Math.round(m.xp * CONFIG.COIN_RATE_TRAIN));
}
/* Finish one action: consume inputs, drop outputs, grant XP + coins.
   COMBO: fast-tap chains pay out here — the finished action grants bonus XP. The combo
   PERSISTS (it is deliberately NOT reset here) so the chain carries into the next action. */
function completeAction(skill, m) {
  consumeItems(m.needs || {});
  const produced = (m.produces || []).map(id => `+1 ${ITEMS[id].name}`).join(' · ');
  const cb = comboBonus();
  const xpGain = Math.round(trainXp(m) * (1 + cb));
  addXP(skill, xpGain);
  const coins = actionCoins(m);
  addCoins(coins);
  bumpGrind(1); // daily grind goal counts every completed action
  statBump('actionsTrained');
  audio.tick();
  if (cb > 0) audio.combo(Math.min(CONFIG.COMBO_MAX, 3 + Math.round(cb * 100)));
  gainLine(`+${fmt(xpGain)} XP${cb > 0 ? ` <span class="g-combo">COMBO +${Math.round(cb * 100)}%</span>` : ''} · ${produced} · +${coins} 🪙`);
  renderGrid(); renderInv();
  if (currentTab === 'train') updateRing(0, 1);
  renderComboMeter();
}
function startTickEngine() {
  if (train._raf) return;
  const loop = () => {
    tick();
    train._raf = setTimeout(loop, CONFIG.TICK_MS);
  };
  train._raf = setTimeout(loop, CONFIG.TICK_MS);
}
function tick() {
  if (currentTab !== 'train') return; // training only runs while the Train tab is open
  if (userPresent() === false) return; // you've been away — the AFK engine takes over (half speed)
  if (train._finishing) return; // the "full ring" completion beat is in flight
  const m = trainMethod();
  if (!canTrainMethod(m) || !train.running) return; // locked selection (e.g. Jump To target) never trains
  // check items each tick so a depletion mid-action doesn't over-consume
  if (!canAfford(m.needs || {})) {
    const fb = bestAffordableMethod(train.skill);
    if (fb && fb.id !== m.id) {
      // AUTO-CYCLE: supplies for the selected method ran out — cascade down the
      // tier ladder to the highest method that still has supplies, and keep going.
      train.selectedMethod = fb.id;
      train.progress = 0;
      rememberTrainSelection(train.skill, fb.id);
      showToast('AUTO-CYCLE', `Out of ${m.name} supplies — grinding ${fb.name} instead.`);
      renderTrain();
      return; // next tick trains the fallback
    }
    train.progress = 0;
    updateRing(0, 1);
    $('#action-status').textContent = 'Out of materials — run a lower-tier method or the slots.';
    return;
  }
  train.progress++;
  const total = effTicks(m);
  if (train.progress >= total) {
    actionFinished(m); // ring fills to 100%, holds a beat, then resolves
  } else {
    updateRing(train.progress, total);
  }
}
/* When an action completes (tap OR auto-tick): instead of the ring snapping
   from ~80% straight to 0, fill it to FULL, hold a short beat, THEN resolve —
   rewards granted and the bar reset. The tap feels like it CAUSED the finish
   rather than landing one tick short. */
function actionFinished(m) {
  const sk = train.skill;
  const total = effTicks(m);
  train.progress = total;
  if (currentTab === 'train') {
    updateRing(total, total);               // snap to 100% — the bar reads "done"
    const rg = $('#ring-fg');
    if (rg) rg.classList.add('done');       // bright gold glow for the beat (added AFTER updateRing's removal)
  }
  if (train._finishing) return;             // a beat is already in flight — let it resolve
  train._finishing = true;
  clearTimeout(train._finishT);
  train._finishT = setTimeout(() => {
    train._finishing = false;
    // Resolve the action that just completed — even if the player switched
    // tabs inside the beat window. The tap caused it, so it pays out.
    const okLevel = m.lvl <= levelFromXP(state.skills[sk].xp);
    if (okLevel && canAfford(m.needs || {})) {
      for (const id of m.produces) addItem(id, 1);
      completeAction(sk, m);
    }
    train.progress = 0;
    if (currentTab === 'train') {
      const rg = $('#ring-fg');
      if (rg) rg.classList.remove('done');
      updateRing(0, 1);                     // reset the bar for the next action
    }
  }, CONFIG.TAP_COMPLETE_MS);
}
function gainLine(html) {
  const log = $('#gain-log');
  const d = document.createElement('div');
  d.className = 'gain-line';
  d.innerHTML = html;
  log.prepend(d);
  while (log.children.length > 3) log.lastChild.remove();
}
function updateRing(cur, total) {
  const C = 2 * Math.PI * 92;
  const pct = total ? cur / total : 0;
  const rg = $('#ring-fg');
  if (!rg) return;
  rg.classList.remove('done'); // every non-beat ring update kills the full-glow
  rg.style.strokeDashoffset = C * (1 - pct);
}
function renderTrain() {
  const sk = train.skill;
  const meta = sk ? SKILL_META[sk] : null;
  $('#ab-icon').textContent = meta ? meta.icon : '⚒';
  $('#ab-name').textContent = meta ? meta.name : 'No skill';
  $('#ab-hint').textContent = 'Tap to speed up';
  const btn = $('#btn-action');
  btn.classList.toggle('no-skill', !sk);
  $('#train-skill-line').textContent = sk
    ? `${meta.name} selected · tap another skill below to switch`
    : 'Tap a skill below to select it';
  // method list
  const list = $('#method-list');
  list.innerHTML = '';
  if (!sk) { list.innerHTML = '<div class="no-methods">Select a skill to see its training methods.</div>'; return; }
  const lvl = levelFromXP(state.skills[sk].xp);
  $('#mp-req').textContent = `${meta.name} level ${lvl}`;
  let any = false;
  for (const m of METHODS[sk]) {
    const ok = m.lvl <= lvl;
    const b = document.createElement('button');
    b.className = 'method' + (ok ? '' : ' locked') + (train.selectedMethod === m.id ? ' selected' : '');
    // NOT disabled: locked methods keep their ⛓ requirement chips clickable so
    // "where do I get this?" works even on methods you haven't unlocked yet.
    const needs = m.needs
      ? Object.entries(m.needs).map(([id, n]) =>
          `<span class="need-chip" data-need="${id}" title="Where do I get ${ITEMS[id].name}?">⛓ ${n}× ${ITEMS[id].name}</span>`
        ).join(' ')
      : '<span class="need-none">no materials</span>';
    b.innerHTML = `
      <span class="m-ico">${ITEMS[m.produces[0]] ? ITEMS[m.produces[0]].icon : '•'}</span>
      <span class="m-body">
        <span class="m-name">${m.name}</span>
        <span class="m-stats">+${fmt(m.xp)} XP · ${m.ticks} ticks</span>
        <span class="m-needs">${needs}</span>
      </span>
      <span class="m-req ${ok ? 'ok' : 'no'}">${ok ? 'READY' : 'LVL ' + m.lvl}</span>`;
    b.addEventListener('click', () => {
      if (!ok) return; // locked: only its ⛓ chips (stopPropagation) are interactive
      train.selectedMethod = m.id;
      train.progress = 0;
      audio.click();
      rememberTrainSelection(sk, m.id); // AFK + offline earnings follow this selection
      renderTrain();
    });
    list.appendChild(b);
    if (ok) any = true;
  }
  // Sourcing: tap any ⛓ requirement → see where it comes from + JUMP TO it
  list.querySelectorAll('[data-need]').forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      showSourcing(chip.dataset.need, chip);
    });
  });
  if (!any) list.innerHTML = '<div class="no-methods">No methods unlocked yet. Grind the basics on the slots to level up.</div>';
  // status
  const m = trainMethod();
  if (m) {
    // LIVE AFK handover: away for AFK_IDLE_MS → half-speed engine takes over
    if (afkRunning() && state.afk.skill === sk && state.afk.method === m.id) {
      const prog = state.afk.prog || 0, tot = afkTicks(m);
      updateRing(prog, tot);
      $('#action-status').textContent = `🌙 AFK grinding ${m.name} at half speed — tap anywhere to take control`;
      return;
    }
    const locked = m.lvl > lvl;
    const has = canAfford(m.needs || {});
    $('#action-status').textContent = locked
      ? `Locked: ${m.name} needs ${meta.name} L${m.lvl} — grind a lower method first, or tap a ⛓ requirement to jump to its source.`
      : has
        ? `Training: ${m.name} · +${fmt(m.xp)} XP every ${m.ticks} ticks · pauses when you leave`
        : `Missing materials for ${m.name} — tap a ⛓ requirement below to jump to its source, or win some on the slots.`;
  } else {
    $('#action-status').textContent = 'Pick a method above to start training.';
  }
}

/* ---------------- SOURCING: "where do I get this?" + JUMP TO ---------------- */
// Every required item is produced by training (verified by tests: all 96 need-items
// have producers, each from a single skill). Producers are sorted by level req,
// so [0] is always the most accessible way to make the item.
function findProducers(itemId) {
  const out = [];
  for (const sk of SKILLS) for (const m of METHODS[sk]) {
    if ((m.produces || []).includes(itemId)) out.push({ skill: sk, method: m });
  }
  return out.sort((a, b) => a.method.lvl - b.method.lvl);
}
// Route the Train tab to the exact method that produces the tapped item:
// switches the training skill AND selects that method.
function jumpToSource(itemId) {
  const prods = findProducers(itemId);
  if (!prods.length) { showToast('SOURCING', 'No training method produces this item.'); return; }
  const target = prods[0]; // lowest level requirement = most accessible producer
  const locked = target.method.lvl > levelFromXP(state.skills[target.skill].xp);
  if (currentTab !== 'train') setTab('train'); // switch first (it resets the selection)
  train.skill = target.skill;
  train.progress = 0;
  train.selectedMethod = target.method.id; // canTrainMethod() guards it until you have the level
  state.selectedSkill = target.skill;
  rememberTrainSelection(target.skill, target.method.id);
  renderTrain();
  renderGrid();
  audio.big();
  confetti(18);
  showToast('⚡ JUMP TO ' + SKILL_META[target.skill].name.toUpperCase(),
    locked
      ? `${target.method.name} unlocks at L${target.method.lvl} — grinding the lower methods first.`
      : `Now producing ${ITEMS[itemId].name} — ${target.method.name}, +1 per action.`);
}
let sourcingTimer = null;
function showSourcing(itemId, anchor) {
  const it = ITEMS[itemId];
  if (!it) return;
  const pop = $('#sourcing-pop');
  const prods = findProducers(itemId);
  const best = prods[0];
  $('#src-title').innerHTML = `<span class="src-ico">${it.icon}</span> ${it.name} <span class="src-held">you have ${fmt(invCount(itemId))}</span>`;
  const rows = prods.map(p => {
    const skLvl = levelFromXP(state.skills[p.skill].xp);
    const ok = p.method.lvl <= skLvl;
    return `<div class="src-row ${ok ? 'ok' : 'no'}">
      <span class="src-skill">${SKILL_META[p.skill].name}</span>
      <span class="src-method">${p.method.name}</span>
      <span class="src-req">${ok ? 'READY' : 'LVL ' + p.method.lvl}</span>
    </div>`;
  }).join('');
  $('#src-body').innerHTML = rows || '<div class="src-none">No training method produces this item.</div>';
  const btn = $('#src-jump');
  btn.style.display = best ? '' : 'none';
  if (best) btn.textContent = `⚡ JUMP TO ${SKILL_META[best.skill].name.toUpperCase()} — ${best.method.name.toUpperCase()}`;
  btn.onclick = () => { hideSourcing(); jumpToSource(itemId); };
  // position near the tapped chip, clamped to the viewport
  pop.classList.remove('hidden');
  const W = 292;
  const r = (anchor && anchor.getBoundingClientRect) ? anchor.getBoundingClientRect() : null;
  if (r) {
    pop.style.left = Math.max(8, Math.min(window.innerWidth - W - 8, r.left - 30)) + 'px';
    pop.style.top = Math.min(window.innerHeight - 240, r.bottom + 10) + 'px';
  } else {
    pop.style.left = '50%';
    pop.style.top = '30%';
  }
  clearTimeout(sourcingTimer);
  sourcingTimer = setTimeout(hideSourcing, 10000);
}
function hideSourcing() {
  const pop = $('#sourcing-pop');
  if (pop) pop.classList.add('hidden');
}
function selectTrainSkill(skill) {
  train.skill = skill;
  train.selectedMethod = null;
  train.progress = 0;
  const lvl = levelFromXP(state.skills[skill].xp);
  const avail = METHODS[skill].filter(m => m.lvl <= lvl);
  train.selectedMethod = avail.length ? avail[avail.length - 1].id : null;
  if (train.selectedMethod) rememberTrainSelection(skill, train.selectedMethod);
  renderTrain();
}


/* ---------------- TAB 1 : SLOTS ---------------- */
const slots = {
  mult: 1,
  bet: 100,
  spinning: false,
  auto: false,          // auto-spin: re-fires after each settle while enabled + on the slots tab
  _autoT: null,
  demo: false,          // attract mode: a silent demo spin is in flight
  gamble: { active: false, net: 0, streak: 0, flipping: false }, // DOUBLE UP state (per spin)
};

/* ---------------- ATTRACT MODE (idle demo spins) ----------------
   Idle on the Slots tab long enough and the machine plays a silent DEMO spin
   — the classic casino attract mode that lets a win land on the reels while
   nobody's betting. Zero economy: no XP, no loot, no pot feed. A tap instantly
   takes precedence (spin() refuses while a demo is in flight). */
let demoTimer = null;
function scheduleDemo() {
  if (demoTimer) return;
  demoTimer = setTimeout(() => {
    demoTimer = null;
    if (!state || currentTab !== 'slots' || slots.spinning || slots.demo || slots.auto) return;
    if (Date.now() - (state.lastInput || 0) < CONFIG.DEMO_IDLE_MS) return;
    demoSpin();
  }, CONFIG.DEMO_IDLE_MS);
}
function cancelDemo() {
  if (demoTimer) { clearTimeout(demoTimer); demoTimer = null; }
}
async function demoSpin() {
  if (!state || currentTab !== 'slots' || slots.spinning || slots.demo || slots.auto) return;
  slots.demo = true;
  const machine = activeMachine();
  const sk = state.selectedSkill;
  const el = $('#machine');
  el.classList.add('spinning', 'demo');
  el.style.setProperty('--accent', machine.accent);
  renderSlots();
  $('#result-banner').classList.remove('show');
  hideWinLine();
  $('#machine-msg').textContent = machine.name + ' — attract mode…';
  $('#machine-msg').className = 'machine-msg demo-msg';
  const { outcome, strips, hits } = rollResult(false, sk, machine.id, slots.mult);
  renderStrips(strips);
  void document.querySelector('.reel-frame').offsetHeight;
  settleStrips();
  await sleep(CONFIG.REEL_SETTLE_WAIT_MS + 400);
  el.classList.remove('spinning');
  if (outcome.name !== 'LOSS') { showWinLine(hits); markWinCells(hits); } // the hook: a real win lands on the reels
  $('#machine-msg').textContent = 'DEMO — TAP ANYWHERE TO PLAY FOR REAL';
  $('#machine-msg').className = 'machine-msg demo-msg';
  slots.demo = false;
  setTimeout(() => el.classList.remove('demo'), 600);
  scheduleDemo();
}
function maxBetForZone(zo) { return CONFIG.ZONE_MAX_BET[zo.id]; }
// The zone a player is in, but never BETTER than their total level entitles them to.
// If levels drop below a zone requirement, that zone's multipliers lock again.
function effectiveZone() {
  const unlocked = zoneForTotal(totalLevels());
  const inZone = ZONES.find(z => z.id === state.zone) || ZONES[0];
  return ZONES[Math.min(ZONES.indexOf(unlocked), ZONES.indexOf(inZone))];
}
function allowedMults() { return effectiveZone().mults; }

/* ---- paylines ----
   Six real paylines across the 3x4 reel window (viewBox 0 0 100 216, row centers 36/108/180).
   Each payline defines its SVG path AND the row index (0 = top, 1 = middle, 2 = bottom) on
   each of the 4 reels. Every active payline is evaluated left-to-right on every spin:
   ×1: 1 (middle) · ×2: 2 (+top) · ×3: 3 (+bottom) · ×3.5: 4 (+diag ↘) · ×4: 5 (+diag ↗) · ×5/×10: 6 (+V). */
const PAYLINE_DEFS = [
  { id: 'middle', label: 'Middle',     d: 'M0,108 L100,108',        rows: [1, 1, 1, 1] },
  { id: 'top',    label: 'Top',        d: 'M0,36 L100,36',          rows: [0, 0, 0, 0] },
  { id: 'bottom', label: 'Bottom',     d: 'M0,180 L100,180',        rows: [2, 2, 2, 2] },
  { id: 'diag1',  label: 'Diagonal ↘', d: 'M0,36 L100,180',         rows: [0, 1, 1, 2] },
  { id: 'diag2',  label: 'Diagonal ↗', d: 'M0,180 L100,36',         rows: [2, 1, 1, 0] },
  { id: 'v',      label: 'V-Line',     d: 'M0,36 L50,180 L100,36',  rows: [0, 2, 2, 0] },
];
function paylinesFor(mult) {
  const n = mult >= 10 ? 6 : mult >= 5 ? 6 : mult >= 4 ? 5 : mult >= 3.5 ? 4 : mult >= 3 ? 3 : mult >= 2 ? 2 : 1;
  return PAYLINE_DEFS.slice(0, n);
}
const SVG_NS = 'http://www.w3.org/2000/svg';
let _activeWinLines = [];
function renderPaylines() {
  const svg = $('#paylines-svg');
  if (!svg) return;
  const active = paylinesFor(slots.mult);
  const hi = slots.mult >= 10;
  const savedWins = _activeWinLines.slice();
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  for (const p of PAYLINE_DEFS) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', p.d);
    path.setAttribute('class', 'pline ' + (active.includes(p) ? (hi ? 'hi' : 'on') : 'off'));
    svg.appendChild(path);
  }
  if (savedWins.length) showWinLine(savedWins); // rebuild must not erase live win highlights
  const ro = $('#payline-readout');
  if (ro) ro.textContent = active.length + ' PAYLINE' + (active.length > 1 ? 'S' : '') + ' ACTIVE';
}
function showWinLine(hits = null) {
  const svg = $('#paylines-svg');
  if (!svg) return;
  hideWinLine();
  const list = Array.isArray(hits) && hits.length ? hits : [PAYLINE_DEFS[0]];
  _activeWinLines = list;
  for (const h of list) {
    const def = PAYLINE_DEFS.find(p => p.id === h.id) || h;
    if (!def || !def.d) continue;
    const w = document.createElementNS(SVG_NS, 'path');
    w.setAttribute('class', 'win-line');
    w.setAttribute('d', def.d);
    svg.appendChild(w);
  }
}
function hideWinLine() {
  _activeWinLines = [];
  $$('#paylines-svg .win-line').forEach(w => w.remove());
}
/* auto-spin toggle (button lives in the spin row) */
function setAutoSpin(on) {
  slots.auto = !!on;
  clearTimeout(slots._autoT);
  renderSlots();
}
function renderSlots() {
  const zo = ZONES.find(z => z.id === state.zone) || ZONES[0];
  const eff = effectiveZone();
  const zoneMax = maxBetForZone(eff);
  const sk = state.selectedSkill;
  const skxp = state.skills[sk].xp;
  // The slider can never go past your XP in the selected skill (or the zone max).
  const cap = Math.min(zoneMax, Math.max(1, Math.floor(skxp)));
  // header chips
  $('#zone-chip-name').textContent = zo.name + (eff.id !== zo.id ? ' · demoted' : '');
  $('#zone-chip-maxbet').textContent = fmt(zoneMax) + ' XP';
  // machine selector — 3 cards; the active one drives table, theme, pot
  const mrow = $('#machine-row');
  if (mrow) {
    mrow.innerHTML = '';
    for (const m of CONFIG.SLOT_MACHINES) {
      const c = document.createElement('button');
      c.className = 'mcard' + (state.machine === m.id ? ' active' : '');
      c.dataset.machine = m.id;
      c.style.setProperty('--accent', m.accent);
      c.innerHTML = `<span class="mcard-ico">${m.icon}</span><span class="mcard-name">${m.name}</span><span class="mcard-tag">${m.tag}</span>`;
      mrow.appendChild(c);
    }
  }
  // FORTUNE pot — live, always visible on that machine
  const potEl = $('#pot-display');
  if (potEl) {
    const isFortune = activeMachine().progressive;
    potEl.classList.toggle('hidden', !isFortune);
    if (isFortune) {
      $('#pot-value').textContent = fmt(state.pot || CONFIG.POT_START) + ' XP';
      $('#pot-value').classList.toggle('hot', (state.pot || 0) >= 10000);
    }
  }
  // heat meter — the visible win-streak incentive
  renderHeat();
  // multipliers
  const allowed = allowedMults();
  $$('.mult').forEach(b => {
    const v = parseFloat(b.dataset.mult);
    const locked = !allowed.includes(v);
    b.classList.toggle('locked', locked);
    b.classList.toggle('selected', !locked && slots.mult === v);
    b.disabled = locked;
  });
  // if current mult is not allowed in this zone, drop to highest allowed
  if (!allowed.includes(slots.mult)) slots.mult = allowed[allowed.length - 1];
  const demoted = eff.id !== zo.id;
  // live payout preview — the ACTIVE machine's tiers at the CURRENT bet, heat applied.
  // Reserved height, re-renders in place as the slider moves — the page never shifts.
  const pp = $('#pay-preview');
  if (pp) {
    const heat = 1 + heatBonus();
    const m = activeMachine();
    // chips show the TOTAL payout at the current bet — every win pays the full
    // bet back + profit, so the number can never read as "less than I staked".
    pp.innerHTML =
      `<span class="pv-head">PAYS AT THIS BET · every win returns your full bet + profit</span>` +
      `<span class="pv-chips">` +
      m.outcomes.filter(o => o.pay > 0).map(o =>
        `<span class="pv-chip pv-${o.name.toLowerCase()}">` +
        `<span class="pv-name">${o.name}</span>` +
        `<span class="pv-net">${fmt(Math.round(slots.bet * o.pay * heat))} XP</span></span>`
      ).join('') +
      `</span>`;
  }
  // payline overlay scales with the multiplier
  renderPaylines();
  // slider bounds — capped at min(zone max, skill XP); the slider itself can't exceed your XP
  const slider = $('#bet-slider'), input = $('#bet-input');
  slider.max = cap; input.max = cap;
  if (slots.bet > cap) slots.bet = cap;
  if (slots.bet < CONFIG.SLOT_MIN_BET) slots.bet = CONFIG.SLOT_MIN_BET;
  slider.value = slots.bet; input.value = slots.bet;
  slider.style.setProperty('--fill', cap > 0 ? ((slots.bet / cap) * 100) + '%' : '0%');
  $('#bet-amount-label').textContent = `RISKING ${fmt(slots.bet)} XP`;
  // skill readout
  const lvl = levelFromXP(skxp);
  const need = xpToNext(sk);
  $('#skill-xp-readout').textContent = `${SKILL_META[sk].name}: ${fmt(skxp)} / ${fmt(need ? XP_TABLE[lvl + 1] : CONFIG.MAX_XP)} XP to next`;
  const warn = $('#bet-warn');
  if (demoted) {
    warn.textContent = `Total level dropped below ${zo.name}'s requirement — bets now capped at ${eff.name} (${fmt(zoneMax)}).`;
    warn.classList.remove('hidden');
  } else if (skxp < CONFIG.SLOT_MIN_BET) {
    warn.textContent = `You need at least ${CONFIG.SLOT_MIN_BET} XP in ${SKILL_META[sk].name} to spin.`;
    warn.classList.remove('hidden');
  } else warn.classList.add('hidden');
  // spin button state — while spinning it becomes a FAST-FORWARD control (always
  // tappable); otherwise it's gated on a valid bet (the slider can't exceed XP).
  const canStart = slots.bet >= 1 && slots.bet <= skxp;
  $('#btn-spin').disabled = slots.spinning ? false : !canStart;
  $('#btn-spin').textContent = slots.spinning ? '⏩ SKIP' : 'SPIN';
  // auto-spin button state (auto-spin banks DOUBLE UP wins instantly — no risk-it there)
  const autoBtn = $('#btn-auto');
  if (autoBtn) {
    autoBtn.classList.toggle('active', slots.auto);
    autoBtn.innerHTML = slots.auto ? 'AUTO<br>ON' : 'AUTO<br>OFF';
    autoBtn.title = slots.auto ? 'Auto-spin: wins are banked instantly (no DOUBLE UP)' : 'Auto-spin: one spin after the last settles';
  }
  // machine accent theming (lamp strip, frame glow, jackpot skin)
  const mEl = $('#machine');
  if (mEl) mEl.style.setProperty('--accent', activeMachine().accent);
}
/* HEAT meter — 10 cells; wins fill it, losses bleed it; +1% payout per point. */
function renderHeat() {
  const wrap = $('#heat-meter');
  if (!wrap) return;
  const h = Math.max(0, Math.min(CONFIG.HEAT_MAX, state.heat || 0));
  const cells = [];
  for (let i = 0; i < CONFIG.HEAT_MAX; i++) cells.push(`<i class="hc ${i < h ? 'on' : ''}"></i>`);
  wrap.innerHTML = `<span class="heat-label">🔥 HEAT ${h}/${CONFIG.HEAT_MAX}${h > 0 ? ' · +' + (h * Math.round(CONFIG.HEAT_PAYOUT_PER_POINT * 100)) + '% payouts' : ' · streak = bonus payouts'}</span><span class="heat-cells">${cells.join('')}</span>`;
  wrap.classList.toggle('maxed', h >= CONFIG.HEAT_MAX);
}
/* AFK badge on the Train tab — shows the away-grind is running at half speed.
   Only rewrites the DOM when the visible state actually changes (the tick
   engine calls this every 600ms). */
let afkBadgeKey = null;
function renderAfkBadge() {
  const b = $('#afk-badge');
  if (!b) return;
  const running = afkRunning();
  const paused = !!(state && state.afk && state.afk.on && state.afk.paused);
  const key = (running ? 1 : 0) + '-' + (paused ? 1 : 0);
  if (key === afkBadgeKey) return;
  afkBadgeKey = key;
  const sk = state && state.afk ? state.afk.skill : null;
  b.classList.toggle('hidden', !running);
  if (running && sk && SKILL_META[sk]) {
    b.innerHTML = paused
      ? '⏸ AFK PAUSED — out of materials'
      : `🌙 <b>AFK TRAINING</b> · ${SKILL_META[sk].name} · half speed — tap to take control`;
  }
}

/* ---------------- WELCOME BACK (offline earnings modal) ---------------- */
function showWelcome(grant, awayMs) {
  const m = $('#welcome-modal');
  if (!m) return;
  const h = Math.floor(awayMs / 3600000), mm = Math.floor((awayMs % 3600000) / 60000);
  $('#wb-time').textContent = h ? `${h}h ${mm}m` : `${Math.max(1, mm)}m`;
  $('#wb-skill').textContent = (SKILL_META[grant.skill] || {}).name || grant.skill;
  const mth = (METHODS[grant.skill] || []).find(x => x.id === grant.methodId);
  $('#wb-method').textContent = mth ? mth.name : '—';
  $('#wb-actions').textContent = fmt(grant.actions);
  $('#wb-xp').textContent = '+' + fmt(grant.xp) + ' XP';
  $('#wb-coins').textContent = '+' + fmt(grant.coins) + ' 🪙';
  const items = Object.entries(grant.items).map(([id, n]) =>
    `<span class="wb-item">${ITEMS[id] ? ITEMS[id].icon : ''} ${fmt(n)}× ${ITEMS[id] ? ITEMS[id].name : id}</span>`).join('');
  $('#wb-items').innerHTML = items || '<span class="wb-empty">Pure XP grind — no materials needed.</span>';
  m.classList.remove('hidden');
  const btn = $('#wb-collect');
  if (btn) btn.onclick = () => {
    audio.claim();
    confetti(50);
    particleBurst(30, '#ffd97a');
    m.classList.add('hidden');
    showToast('WELCOME BACK', `+${fmt(grant.xp)} XP · ${(SKILL_META[grant.skill] || {}).name || ''}`);
  };
}
/* COMBO meter on the Train tab — fast-tap chain with its live bonus. The chain persists
   through completions but ROLLS OFF while you're idle (1 point per COMBO_DECAY_MS). */
function renderComboMeter() {
  const el = $('#combo-meter');
  if (!el) return;
  const n = state ? Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, state.combo || 0)) : 0;
  const bonus = comboBonus();
  const tier = streakTier(n);
  const pct = Math.min(100, Math.round((n / CONFIG.STREAK_INFERNO) * 100)); // fills to 100% at INFERNO
  const label = tier === 'inferno' ? '🔥 INFERNO' : tier === 'blaze' ? '🔥 BLAZE' : tier === 'hot' ? '🔥 HOT' : tier === 'warm' ? 'WARM' : 'COMBO';
  const tail = bonus > 0
    ? `<span class="cm-bonus">+${Math.round(bonus * 100)}% XP${n >= CONFIG.STREAK_INFERNO ? ' · INFERNO' : ' · keep tapping'}</span>`
    : `<span class="cm-idle">tap fast to build heat</span>`;
  el.innerHTML = `<span class="cm-label">${label} ${n}</span><span class="cm-bar"><i style="width:${pct}%"></i></span>${tail}`;
  el.classList.toggle('inferno', tier === 'inferno');
  renderTapStreak(); // the counter next to the button mirrors the same chain
}
/* TAP STREAK counter — the big live number right next to the Train button.
   It is the same consecutive-click chain as the combo meter: +1 per tap, persists
   through completions, rolls off while idle. Rendered as a counter so each click is
   visibly registered (pop on every increment) and the bonus it currently pays is
   always shown. Returns {n, bonus} so the logic is testable without a real DOM. */
let tsPrev = 0;
function renderTapStreak() {
  const n = state ? Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, state.combo || 0)) : 0;
  const bonus = comboBonus();
  const tier = streakTier(n);
  const el = $('#tap-streak');
  if (el) {
    el.classList.remove('cold', 'warm', 'hot', 'blaze', 'inferno');
    el.classList.add(tier); // cold → warm → hot → blaze → INFERNO
  }
  const num = $('#ts-num');
  if (num) {
    num.textContent = String(n); // keeps counting past 10 — no hard stop
    if (n > tsPrev) { // pop on every increment — each click visibly lands
      num.classList.remove('pop');
      void num.offsetWidth; // force reflow so the animation can restart (no-op in sandbox)
      num.classList.add('pop');
    }
  }
  const bonusEl = $('#ts-bonus');
  if (bonusEl) {
    bonusEl.textContent = bonus > 0
      ? `+${Math.round(bonus * 100)}% XP${n >= CONFIG.STREAK_INFERNO ? ' · INFERNO' : ''}`
      : (n > 0 ? `next bonus at ${CONFIG.COMBO_MIN}` : 'tap to build');
  }
  tsPrev = n;
  return { n, bonus, tier };
}

/* --- slot spin simulation with reels ---
   (REEL_SYMS + reelPoolsFor + the per-skill themes live in the core section
   above; rollResult resolves the ACTIVE machine's table + the selected
   skill's symbol pools.) */
/* Reel geometry — the strip starts ABOVE the frame and falls DOWN into place,
   so the visible symbols flow top → bottom (classic slot-machine direction). */
function reelSettleY() {
  // puts strip index STRIP_RANDOM_CELLS (the target) exactly on the middle row
  return (1 - CONFIG.STRIP_RANDOM_CELLS) * CONFIG.REEL_SYM_H; // -1224px
}
function reelStartY() {
  // settle point minus the travel distance → strip top starts above the frame
  return (1 - CONFIG.STRIP_RANDOM_CELLS - CONFIG.REEL_TRAVEL_CELLS) * CONFIG.REEL_SYM_H; // -3888px
}
function renderStrips(strips) {
  // Reels start ABOVE the frame and travel DOWNWARD into place (symbols fall top → bottom).
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    el.innerHTML = '';
    el.style.transition = 'none';
    el.style.transform = `translateY(${reelStartY()}px)`;
    for (const id of strips[r]) {
      const d = document.createElement('div');
      d.className = 'sym';
      d.textContent = symIcon(id);
      el.appendChild(d);
    }
  }
}
// The TARGET cell (strip index STRIP_RANDOM_CELLS = 18) settles exactly in the
// middle row: y = 18·72 + (−1224) = 72px — the 72–144 window of the 216px frame.
function settleStrips() {
  const finalY = reelSettleY(); // -1224px; the strip travels DOWNWARD from reelStartY() to here
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    const dur = (CONFIG.REEL_SPIN_BASE_MS + r * CONFIG.REEL_SPIN_STEP_MS) / 1000;
    el.style.transition = `transform ${dur.toFixed(2)}s cubic-bezier(0.12, 0.65, 0.25, 1)`;
    el.style.transform = `translateY(${finalY}px)`;
  }
}
/* FAST SPIN — tap a second time to jump straight to the result (Vegas-style).
   waitForSettle resolves on the natural settle wait OR immediately when
   skipSpin() fires, whichever comes first. */
let _skipResolve = null, _skipTimer = null;
function waitForSettle(ms) {
  return new Promise((resolve) => {
    _skipResolve = resolve;
    _skipTimer = setTimeout(() => { _skipResolve = null; _skipTimer = null; resolve(); }, ms);
  });
}
// Snap every reel to its settled position instantly — the "reels catch up" jump.
function fastForwardReels() {
  const y = reelSettleY();
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    if (!el) continue;
    el.style.transition = 'none';
    el.style.transform = `translateY(${y}px)`;
  }
  const m = $('#machine');
  if (m && m.classList) { m.classList.add('fast'); setTimeout(() => m.classList.remove('fast'), 200); }
}
// The skip itself: cut the hum + pending clunks, snap the reels, resolve the wait.
function skipSpin() {
  if (!_skipResolve && !_skipTimer) return; // not in the settle window — nothing to skip
  if (_skipTimer) { clearTimeout(_skipTimer); _skipTimer = null; }
  fastForwardReels();
  if (typeof audio !== 'undefined' && audio.fastClack) audio.fastClack();
  const r = _skipResolve; _skipResolve = null;
  if (r) r();
}
// Unified tap target: start a spin, or fast-forward the one already in flight.
function spinOrSkip() {
  if (slots.spinning) skipSpin(); else spin();
}
// pick a final grid that realizes the chosen tier
const pick = a => a[Math.floor(Math.random() * a.length)];
function other(arr, x) { const o = arr.filter(s => s.i !== x.i); return o.length ? pick(o) : x; }

// Real slot machine payline evaluation:
// Evaluates every active payline left-to-right across the 3x4 visible grid (rows 0=top, 1=middle, 2=bottom).
// - 3-of-a-kind from reel 1 (with WILD substitution) pays MINI (low), MINOR (mid), or MAJOR (high).
// - 4-of-a-kind from reel 1 (with WILD substitution) pays MEGA (low/mid) or JACKPOT (high/4 wilds).
// - Every active payline (middle, top, bottom, diagonals, V-line) pays when hit!
const TIER_RANK = { LOSS: 0, MINI: 1, MINOR: 2, MAJOR: 3, MEGA: 4, JACKPOT: 5 };
function symMetaById(id) {
  return CLASSIC_SYMS.find(x => x.i === id) || null;
}
function evaluateLine(lineSyms, machine) {
  // Find first non-wild symbol from left to right
  let targetId = null;
  for (const id of lineSyms) {
    if (id !== WILD) { targetId = id; break; }
  }
  // Count consecutive matching symbols from reel 0 (WILD matches anything)
  let count = 0;
  for (const id of lineSyms) {
    if (id === WILD || id === targetId) count++;
    else break;
  }
  if (count < 3) return null;
  const meta = targetId ? symMetaById(targetId) : { cls: 'high', name: 'WILD', i: WILD };
  const cls = meta ? meta.cls : 'low';
  let tierName;
  if (count === 4) {
    tierName = (cls === 'high') ? 'JACKPOT' : 'MEGA';
  } else {
    tierName = (cls === 'high') ? 'MAJOR' : (cls === 'mid' ? 'MINOR' : 'MINI');
  }
  const out = machine.outcomes.find(o => o.name === tierName) || machine.outcomes[0];
  return {
    tier: tierName,
    outcome: out,
    count,
    symId: targetId || WILD,
    symName: meta ? meta.name : 'WILD',
  };
}
function evaluateGrid(grid, mult, machine) {
  // grid is [row0[0..3], row1[0..3], row2[0..3]]
  const activeLines = paylinesFor(mult);
  const hits = [];
  for (const pl of activeLines) {
    const lineSyms = pl.rows.map((rowIdx, reelIdx) => grid[rowIdx][reelIdx]);
    const res = evaluateLine(lineSyms, machine);
    if (res) {
      hits.push({
        id: pl.id,
        label: pl.label,
        rows: pl.rows,
        count: res.count,
        tier: res.tier,
        outcome: res.outcome,
        symId: res.symId,
        symName: res.symName,
      });
    }
  }
  return hits;
}

const rand4 = a => [0, 1, 2, 3].map(() => pick(a).i);

// --- classic paytable builders (the WILD substitutes to complete the line) ---
function wildCount(max) {
  const r = Math.random();
  if (max >= 2) return r < 0.42 ? 0 : (r < 0.78 ? 1 : 2);
  return r < 0.62 ? 0 : 1;
}
function comboLine3(base, maxW, breakSym) {
  const cells = [base.i, base.i, base.i];
  const idx = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, wildCount(maxW));
  idx.forEach(k => { cells[k] = WILD; });
  cells.push(breakSym.i);
  return cells;
}
function comboLine4(base, maxW) {
  const cells = [base.i, base.i, base.i, base.i];
  const idx = [0, 1, 2, 3].sort(() => Math.random() - 0.5).slice(0, wildCount(maxW));
  idx.forEach(k => { cells[k] = WILD; });
  return cells;
}

// Build a 3x4 visible grid whose active paylines accurately realize the rolled outcome
// (placed onto any active payline — middle, top, bottom, diagonals, or V — so players
// genuinely win on top, bottom, and diagonal lines whenever those paylines are active).
function rollResult(luck = false, skill = null, machineId = null, mult = null) {
  const P = reelPoolsFor(skill);
  const machine = machineId ? machineById(machineId)
    : (typeof state !== 'undefined' && state && state.machine) ? activeMachine()
    : machineById('classic');
  const activeMult = (typeof mult === 'number' && mult > 0) ? mult
    : (typeof slots !== 'undefined' && slots.mult) ? slots.mult : 1;
  const activeLines = paylinesFor(activeMult);

  const table = machineTable(machine, !!luck);
  let r = Math.random(), acc = 0, out = table[0];
  for (const o of table) { acc += o.p; if (r < acc) { out = o; break; } }

  const nonWild = P.ALL.filter(x => x.cls !== 'wild');
  let grid = null;

  if (out.name === 'LOSS') {
    // Generate a 3x4 grid where NO active payline wins.
    // If top/bottom aren't active (e.g. ×1 bet), allow a near-miss 3-of-a-kind on an INACTIVE line!
    for (let attempt = 0; attempt < 60; attempt++) {
      const g = [rand4(nonWild), rand4(nonWild), rand4(nonWild)];
      // Optional near-miss tease on an inactive line (never an active payline)
      const inactiveLines = PAYLINE_DEFS.filter(pl => !activeLines.some(a => a.id === pl.id));
      if (inactiveLines.length && attempt === 0) {
        const teaseLine = pick(inactiveLines);
        const s = pick(nonWild);
        const brk = pick(nonWild.filter(x => x.i !== s.i));
        const teaseSyms = [s.i, s.i, s.i, brk.i];
        teaseLine.rows.forEach((rowIdx, reelIdx) => { g[rowIdx][reelIdx] = teaseSyms[reelIdx]; });
      }
      if (evaluateGrid(g, activeMult, machine).length === 0) {
        grid = g;
        break;
      }
    }
    // Deterministic fallback guaranteed to have zero 3-in-a-row on any line
    if (!grid) {
      grid = [
        [nonWild[0].i, nonWild[1].i, nonWild[2].i, nonWild[3].i],
        [nonWild[4].i, nonWild[5].i, nonWild[6].i, nonWild[7].i],
        [nonWild[8].i, nonWild[9].i, nonWild[10].i, nonWild[0].i],
      ];
    }
  } else {
    // Pick which active payline(s) will carry this win — middle, top, bottom, diagonal, or V!
    const chosenLine = pick(activeLines);
    let comboSyms;
    if (out.name === 'MINI' || out.name === 'MINOR' || out.name === 'MAJOR') {
      const pool = out.name === 'MINI' ? P.LOWS : out.name === 'MINOR' ? P.MIDS : P.HIGHS;
      const s = pick(pool);
      const breakSym = pick(nonWild.filter(x => x.i !== s.i && x.cls !== s.cls));
      comboSyms = comboLine3(s, 2, breakSym);
    } else if (out.name === 'MEGA') {
      const s = pick(P.LOWS.concat(P.MIDS));
      comboSyms = comboLine4(s, 1);
    } else { // JACKPOT
      const s = pick(P.HIGHS);
      comboSyms = comboLine4(s, 1);
    }

    // Fill background cells with non-wilds so the grid evaluates cleanly to `out.name`
    // (or naturally hits a multi-line combo up to `out.name`'s tier).
    for (let attempt = 0; attempt < 60; attempt++) {
      const g = [rand4(nonWild), rand4(nonWild), rand4(nonWild)];
      chosenLine.rows.forEach((rowIdx, reelIdx) => { g[rowIdx][reelIdx] = comboSyms[reelIdx]; });
      const hits = evaluateGrid(g, activeMult, machine);
      if (hits.length > 0) {
        const bestRank = Math.max(...hits.map(h => TIER_RANK[h.tier] || 0));
        if (bestRank === TIER_RANK[out.name]) {
          grid = g;
          break;
        }
      }
    }
    if (!grid) {
      // Deterministic non-matching filler rows + the chosen winning line
      grid = [
        [nonWild[0].i, nonWild[1].i, nonWild[2].i, nonWild[3].i],
        [nonWild[4].i, nonWild[5].i, nonWild[6].i, nonWild[7].i],
        [nonWild[8].i, nonWild[9].i, nonWild[10].i, nonWild[0].i],
      ];
      chosenLine.rows.forEach((rowIdx, reelIdx) => { grid[rowIdx][reelIdx] = comboSyms[reelIdx]; });
    }
  }

  const hits = evaluateGrid(grid, activeMult, machine);
  const [top, target, bottom] = grid;

  // Build strips. LAYOUT: [17 random, TOP, TARGET, BOTTOM, trailing randoms].
  // TOP sits at index 17, TARGET (middle) at index 18, BOTTOM at index 19.
  const strips = [];
  for (let r2 = 0; r2 < 4; r2++) {
    const cells = [];
    for (let k = 0; k < CONFIG.STRIP_RANDOM_CELLS - 1; k++) cells.push(pick(P.ALL).i);
    cells.push(top[r2], target[r2], bottom[r2]);
    for (let k = 0; k <= CONFIG.REEL_TRAVEL_CELLS; k++) cells.push(pick(P.ALL).i);
    strips.push(cells);
  }
  return { outcome: out, strips, hits };
}

async function spin() {
  if (slots.spinning || slots.demo) return; // attract-mode demo in flight — let it land
  if (currentTab !== 'slots') return; // auto-spin timers must not fire from other tabs
  if (slots.gamble && slots.gamble.flipping) return; // coin in the air — tap to skip it instead
  // a pending DOUBLE UP is banked the moment a new spin starts (the win already
  // sits in the skill's XP — banking is a no-op, the button just retires)
  if (slots.gamble && slots.gamble.active) { slots.gamble = { active: false, net: 0, streak: 0, flipping: false }; renderGamble(); }
  clearWinCells(); // the previous spin's glow dies with the new spin
  const sk = state.selectedSkill;
  const staked = Math.min(slots.bet, state.skills[sk].xp);
  if (staked < 1) { renderSlots(); return; }
  slots.spinning = true;
  statBump('spins');
  audio.ensure();
  const machine = activeMachine();
  const el = $('#machine');
  el.classList.add('spinning');
  el.style.setProperty('--accent', machine.accent); // machine theme carries the spin
  renderSlots();
  $('#result-banner').classList.remove('show'); // reserved slot stays put; only the content hides
  hideWinLine();
  $('#machine-msg').textContent = machine.name + ' — the reels turn…';
  $('#machine-msg').className = 'machine-msg';

  audio.spinStart();
  const { strips, hits } = rollResult(boostActive('luck'), sk, machine.id, slots.mult); // Lucky Charm shifts the odds
  renderStrips(strips);
  void document.querySelector('.reel-frame').offsetHeight; // force reflow
  settleStrips();
  // reel clunks land as each reel settles (staggered with the settle durations)
  for (let r = 0; r < 4; r++) {
    audio.clunk((CONFIG.REEL_SPIN_BASE_MS + r * CONFIG.REEL_SPIN_STEP_MS) / 1000);
  }
  await waitForSettle(CONFIG.REEL_SETTLE_WAIT_MS); // resolves early if the player taps to fast-forward
  audio.spinStop();
  el.classList.remove('spinning');
  // the FORTUNE pot is fed by every FORTUNE spin, win or lose
  if (machine.progressive) feedPot(potGrowth(staked));

  if (!hits.length) {
    const outcome = machine.outcomes[0]; // LOSS
    // XP Shield: only half the stake is lost
    const lost = boostActive('protect') ? Math.max(1, Math.round(staked * CONFIG.PROTECT_FRACTION)) : staked;
    removeXP(sk, lost);
    addHeat(-CONFIG.HEAT_LOSS_DECAY); // a loss bleeds the streak hard
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 500);
    audio.lose();
    setTimeout(() => audio.tease(), 250); // near-miss “so close” sting after the last clunk
    vibrate(60); // a loss is felt before it's read
    pushRecent(outcome.name, -lost);
    statBump('losses'); statMax('biggestLoss', lost);
    slots.gamble = { active: false, net: 0, streak: 0, flipping: false };
    showBanner(outcome, -lost, boostActive('protect') ? 'XP Shield absorbed half the loss' : null);
    renderGamble();
    $('#machine-msg').textContent = boostActive('protect')
      ? `So close… the Shield took the hit — only ${fmt(lost)} XP lost.`
      : 'So close… the house takes its cut. XP refunded? No. Gone.';
    $('#machine-msg').className = 'machine-msg bad';
    floatXP(`-${fmt(lost)} XP`, 'loss');
  } else {
    // Pick highest-ranked winning line for banner/SFX, and sum payouts across all winning paylines
    const bestHit = hits.reduce((best, h) =>
      (TIER_RANK[h.tier] || 0) > (TIER_RANK[best.tier] || 0) ? h : best, hits[0]);
    const outcome = bestHit.outcome;
    // FORTUNE jackpot: the whole pot rides along on top of the 80× payout
    let potPay = 0;
    if (machine.progressive && hits.some(h => h.tier === 'JACKPOT')) potPay = payAndResetPot();
    // HEAT pays: each streak point = +1% payout · Fat Payouts: +25%
    const bonusMult = (1 + heatBonus()) * (boostActive('payout') ? CONFIG.PAYOUT_BONUS : 1);
    // Primary winning line returns stake + profit; additional simultaneous winning lines add their profit
    const primaryPaid = Math.round(staked * outcome.pay * bonusMult);
    const extraLinesProfit = hits
      .filter(h => h !== bestHit)
      .reduce((sum, h) => sum + Math.max(0, Math.round(staked * (h.outcome.pay - 1) * bonusMult)), 0);
    const net = (primaryPaid - staked) + extraLinesProfit;
    addXP(sk, net);
    if (potPay > 0) addXP(sk, potPay);
    const totalLootBase = hits.reduce((sum, h) => sum + h.outcome.loot, 0);
    const lootN = Math.max(1, Math.round(totalLootBase * slots.mult * (boostActive('loot') ? CONFIG.LOOT_BONUS : 1)));
    const lootId = slotLootDrop(sk, levelFromXP(state.skills[sk].xp));
    if (lootId) addItem(lootId, lootN);
    const winCoins = Math.max(1, Math.round((net + potPay) * CONFIG.COIN_RATE_WIN));
    addCoins(winCoins);
    addHeat(CONFIG.HEAT_PER_WIN);
    if (outcome.name === 'JACKPOT') {
      audio.jackpot(); confetti(140); screenFlash(machine.accent);
      vibrate([80, 80, 80, 80, 250]); // the whole phone shakes for a jackpot
      el.classList.add('jackpot'); setTimeout(() => el.classList.remove('jackpot'), 2600);
      particleBurst(46, machine.accent);
      particleBurst(30, '#ffd97a');
      reelFlash();
    } else if (outcome.name === 'MEGA' || outcome.name === 'MAJOR') {
      audio.big(); confetti(50);
      vibrate([45, 50, 70]);
      if (outcome.name === 'MEGA') { particleBurst(26, machine.accent); reelFlash(); screenFlash(machine.accent); }
    } else {
      audio.win();
      vibrate(25);
      if (outcome.name === 'MINOR') reelFlash();
      if ((state.heat || 0) >= CONFIG.HEAT_MAX) audio.heatUp(); // streak-max reward sting
    }
    const lineNames = hits.map(h => h.label).join(' + ');
    const parts = [];
    // the payout ALWAYS includes the bet — say so, so a win never reads as a loss
    parts.push(`${lineNames} line${hits.length > 1 ? 's' : ''} · +${fmt(net)} profit`);
    if (potPay > 0) parts.push('👑 POT +' + fmt(potPay) + ' XP');
    if (lootId) parts.push(`+${lootN} ${ITEMS[lootId].name}`);
    parts.push(`+${winCoins} 🪙`);
    const big = outcome.name === 'MEGA' || outcome.name === 'JACKPOT';
    const paid = staked + net + potPay; // TOTAL payout the player sees
    pushRecent(outcome.name, net + potPay);
    statBump('wins'); statMax('biggestWin', net + potPay);
    // DOUBLE UP — offered on manual wins only; auto-spin banks the win instantly
    const gActive = !slots.auto && net >= CONFIG.GAMBLE_MIN_NET && net <= CONFIG.GAMBLE_MAX_NET;
    slots.gamble = { active: gActive, net: gActive ? net : 0, streak: 0, flipping: false };
    showBanner(outcome, net + potPay, parts.join('  '), { countUp: big, paid });
    renderGamble();
    showWinLine(hits); // highlight every paying line straight through the winning combo(s)
    markWinCells(hits); // the winning faces glow on the reels
    $('#machine-msg').textContent = `${outcome.name} (${lineNames})! PAID ${fmt(paid)} XP to ${SKILL_META[sk].name} — bet included.`;
    $('#machine-msg').className = 'machine-msg good';
    floatXP(`+${fmt(net)} XP`, 'gain');
  }
  slots.spinning = false;
  renderSlots(); renderGrid(); renderInv();
  if (currentTab === 'zones') renderZones();
  // auto-spin: keep firing while enabled, on the Slots tab, and still affordable
  if (slots.auto && currentTab === 'slots') {
    clearTimeout(slots._autoT);
    slots._autoT = setTimeout(() => {
      if (slots.auto && currentTab === 'slots' && !slots.spinning) spin();
    }, 700);
  }
  scheduleDemo(); // idle long enough after this and the machine starts showing off
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
/* DOUBLE UP — the coin flip. Resolves on the natural flip OR a tap to skip
   (same fast-forward pattern as the reels). The coin is decided at resolve
   time and is FAIR (Math.random < 0.5), so the feature is EV-neutral. */
let _flipResolve = null, _flipTimer = null;
function flipCoin() {
  return new Promise((resolve) => {
    _flipResolve = resolve;
    _flipTimer = setTimeout(() => { _flipResolve = null; _flipTimer = null; resolve(Math.random() < 0.5); }, CONFIG.GAMBLE_FLIP_MS);
  });
}
function skipFlip() {
  if (!_flipResolve && !_flipTimer) return;
  if (_flipTimer) { clearTimeout(_flipTimer); _flipTimer = null; }
  const c = $('#flip-coin');
  if (c) c.classList.add('snap'); // land the coin fast
  const r = _flipResolve; _flipResolve = null;
  if (r) r(Math.random() < 0.5);
}
function renderGamble() {
  const btn = $('#btn-gamble');
  const coin = $('#flip-coin');
  if (!btn) return;
  const g = slots.gamble;
  if (g && g.flipping) {
    btn.classList.add('hidden');
    if (coin) coin.classList.remove('hidden');
    return;
  }
  if (coin) { coin.classList.add('hidden'); coin.classList.remove('snap'); }
  if (g && g.active && canGamble()) {
    btn.classList.remove('hidden');
    btn.textContent = `⚡ RISK ${fmt(g.net)} XP — DOUBLE TO ${fmt(g.net * 2)}`;
  } else {
    btn.classList.add('hidden');
  }
}
async function doGamble() {
  if (!canGamble()) return;
  const g = slots.gamble;
  g.flipping = true;
  renderGamble();
  audio.toss();
  const sk = state.selectedSkill;
  const heads = await flipCoin();
  g.flipping = false;
  statBump('gambles');
  if (heads) {
    statBump('gambleWins');
    g.streak += 1;
    addXP(sk, g.net); // the extra net on top of the original win
    g.net = gambleOutcome(g.net, true);
    audio.heads();
    audio.coinClink(9);
    confetti(24);
    coinRain(16);
    vibrate(35);
    const b = $('#result-banner');
    if (b) { b.classList.remove('lost', 'risk-lost'); b.classList.add('doubled'); }
    $('#rb-tier').textContent = 'RISK IT ×' + Math.pow(2, g.streak) + ' ✓';
    const pay = $('#rb-pay');
    pay.className = 'rb-pay plus';
    if (pay) countUp(pay, g.net);
    $('#rb-loot').textContent = `banked at ×${Math.pow(2, g.streak)} — risk again to go further`;
    floatXP(`+${fmt(g.net / 2)} XP`, 'gain');
    // streak cap hit → the win is banked, the button retires
    if (g.streak >= CONFIG.GAMBLE_MAX_STREAK) {
      g.active = false;
      showToast('BANKED', `×${Math.pow(2, g.streak)} — ${fmt(g.net)} XP banked. The house tips its hat.`);
    }
  } else {
    removeXP(sk, g.net); // winnings erased — the stake comes back in your pocket
    g.active = false;
    audio.tails();
    vibrate([40, 60, 40]);
    const b = $('#result-banner');
    if (b) { b.classList.remove('doubled'); b.classList.add('risk-lost'); }
    $('#rb-tier').textContent = 'RISK LOST';
    const pay = $('#rb-pay');
    pay.className = 'rb-pay zero';
    if (pay) pay.textContent = '±0 XP · stake returned';
    $('#rb-loot').textContent = 'the winnings are gone — your loot is kept';
    showToast('RISK LOST', 'The coin fell the wrong way. Stake returned, winnings gone.');
  }
  // update the momentum feed with how this spin REALLY ended
  if (state.recent && state.recent.length) {
    state.recent[0] = { name: heads ? 'RISK IT ✓' : 'RISK LOST', net: heads ? g.net : 0, ts: Date.now() };
    renderRecent();
  }
  renderGamble();
  renderSlots(); renderGrid();
  scheduleSave();
}
function showBanner(tier, net, lootText, opts = {}) {
  const b = $('#result-banner');
  b.classList.remove('lost', 'jackpot', 'doubled', 'risk-lost');
  if (tier.name === 'JACKPOT') b.classList.add('jackpot');
  if (net <= 0) b.classList.add('lost');
  $('#rb-tier').textContent = tier.name === 'LOSS' ? 'NO LUCK' : tier.name + ' WIN';
  const pay = $('#rb-pay');
  pay.className = 'rb-pay ' + (net >= 0 ? 'plus' : 'minus');
  if (opts.paid) {
    // WIN: show the TOTAL payout — the bet is INSIDE it, so a win can never
    // read as paying less than the stake.
    if (opts.countUp) countUp(pay, opts.paid, 650, 'PAID '); // MEGA/JACKPOT tallies up
    else pay.textContent = 'PAID ' + fmt(opts.paid) + ' XP';
  } else {
    if (opts.countUp) countUp(pay, net);
    else pay.textContent = (net >= 0 ? '+' : '') + fmt(net) + ' XP';
  }
  $('#rb-loot').textContent = lootText || (net <= 0 ? 'stake lost — no loot' : '');
  b.classList.add('show');
}

/* ---------------- TAB 3 : ZONES ---------------- */
function renderZones() {
  const list = $('#zone-list');
  list.innerHTML = '';
  const total = totalLevels();
  for (const z of ZONES) {
    const unlocked = total >= z.min;
    const isCurrent = state.zone === z.id;
    const card = document.createElement('div');
    card.className = 'zone-card' + (isCurrent ? ' current' : '') + (!unlocked ? ' locked' : '');
    card.innerHTML = `
      <div class="zc-top">
        <div class="zc-name"><span class="zc-emoji">${z.emoji}</span>${z.name}</div>
        <div class="zc-badges">
          ${isCurrent ? '<span class="zc-badge cur">YOU ARE HERE</span>' : ''}
          ${unlocked ? '<span class="zc-badge unl">UNLOCKED</span>' : '<span class="zc-badge lck">LOCKED</span>'}
        </div>
      </div>
      <div class="zc-range">Total level ${z.min}–${z.max}</div>
      <div class="zc-bets">Bets: ${z.mults.map(m => '×' + m).join('  ')}</div>
      <div class="zc-maxbet">Max bet: ${fmt(CONFIG.ZONE_MAX_BET[z.id])} XP</div>
      <div class="zc-desc">${z.desc}</div>
      ${unlocked && !isCurrent ? `<button class="ir-btn" data-zone="${z.id}">GO TO ${z.name.toUpperCase()}</button>` : ''}
    `;
    const goBtn = card.querySelector('[data-zone]');
    if (goBtn) goBtn.addEventListener('click', () => {
      state.zone = z.id;
      audio.click();
      save();
      renderAll();
      showToast('ZONE', `You are now in ${z.name}`);
    });
    list.appendChild(card);
  }
  // progress bar
  const cur = ZONES.find(z => z.id === state.zone) || ZONES[0];
  const next = ZONES.find(z => z.min > total);
  const base = cur.min, top = next ? next.min - 1 : cur.max;
  const pct = Math.max(0, Math.min(100, ((total - base) / Math.max(1, top - base)) * 100));
  $('#zp-fill').style.width = pct + '%';
  $('#zp-total').textContent = 'TOTAL LEVEL ' + total;
  $('#zp-next').textContent = next ? `NEXT ZONE: ${next.name.toUpperCase()} AT ${next.min}` : 'ALL ZONES UNLOCKED';
  // brand sub
  $('#brand-zone-sub').textContent = cur.name;
}

/* ---------------- TAB 4 : INVENTORY ---------------- */
function renderInv() {
  const box = $('#inv-groups');
  box.innerHTML = '';
  const groups = [
    { title: 'RAW INGREDIENTS', ids: Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'raw') },
    { title: 'FINISHED GOODS — CONSUME FOR 1/10 XP', ids: Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'final') },
  ];
  let anyAtAll = false;
  for (const g of groups) {
    const rows = g.ids.filter(id => invCount(id) > 0);
    if (!rows.length) continue;
    anyAtAll = true;
    const head = document.createElement('div');
    head.className = 'inv-group-head';
    head.textContent = g.title;
    box.appendChild(head);
    for (const id of rows) {
      const it = ITEMS[id];
      const n = invCount(id);
      const row = document.createElement('div');
      row.className = 'inv-row';
      // consume info
      let btn = '';
      if (it.kind === 'final') {
        const refund = Math.round(it.xp * CONFIG.CONSUME_FRACTION);
        const chainTxt = it.chain.map(c => SKILL_META[c].name).join(' + ');
        btn = `<button class="ir-btn" data-consume="${id}" data-n="1">EAT 1</button>
               <button class="ir-btn" data-consume="${id}" data-n="5">EAT 5</button>
               <button class="ir-btn" data-consume="${id}" data-n="max">EAT ${n}</button>
               <div style="font-size:9px;color:var(--dim2);margin-top:3px">+${refund} XP to ${chainTxt}</div>`;
      } else {
        // raw: show which method uses it
        const usedBy = [];
        for (const sk of SKILLS) for (const m of METHODS[sk]) if (m.needs && m.needs[id]) usedBy.push(SKILL_META[sk].name);
        btn = `<div style="font-size:9px;color:var(--dim2);margin-top:3px">${usedBy.length ? 'Used by: ' + [...new Set(usedBy)].join(', ') : 'Slot drop'}</div>`;
      }
      row.innerHTML = `
        <span class="ir-ico">${it.icon}</span>
        <span class="ir-body">
          <span class="ir-name"><span class="ir-count">${fmt(n)}</span> ${it.name}</span>
          <span class="ir-meta">${it.kind === 'raw' ? 'raw ingredient · slot-droppable' : 'finished · chain ' + it.chain.join('→')}</span>
        </span>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">${btn}</div>`;
      box.appendChild(row);
    }
  }
  if (!anyAtAll) {
    box.innerHTML = '<div class="inv-empty">Your pack is empty.<br>Win raw ingredients on the <b>Slots</b>, or train on <b>Train</b> to produce your first materials.</div>';
  }
  // wire consume buttons
  box.querySelectorAll('[data-consume]').forEach(b => {
    b.addEventListener('click', () => {
      const id = b.dataset.consume;
      const n = b.dataset.n === 'max' ? invCount(id) : parseInt(b.dataset.n, 10);
      doConsume(id, Math.min(n, invCount(id)));
    });
  });
  // consume-all button state + live XP preview
  const caBtn = $('#consume-all-btn'), caSub = $('#consume-all-sub');
  if (caBtn && caSub) {
    const pv = previewConsumeAll();
    if (pv.held.length) {
      const chainTxt = Object.entries(pv.perSkill).map(([sk, v]) => `+${fmt(v)} ${SKILL_META[sk].name}`).join(' · ');
      caBtn.textContent = `🍖 CONSUME ALL (${fmt(pv.totalItems)} items)`;
      caBtn.disabled = false;
      caSub.textContent = chainTxt;
    } else {
      caBtn.textContent = '🍖 CONSUME ALL FINISHED GOODS';
      caBtn.disabled = true;
      caSub.textContent = 'Finish some training to get finished goods.';
    }
  }
}
/* Big Appetite: finished goods refund 1/5 XP instead of 1/10 */
function consumeFraction() {
  return boostActive('consume') ? CONFIG.CONSUME_BOOSTED : CONFIG.CONSUME_FRACTION;
}
function doConsume(id, n) {
  const it = ITEMS[id];
  if (it.kind !== 'final' || n < 1) return;
  const refund = Math.round(it.xp * consumeFraction());
  state.inv[id] -= n;
  let upTotal = 0;
  for (const sk of it.chain) upTotal += addXP(sk, refund * n);
  audio.win();
  confetti(24);
  const chainTxt = it.chain.map(c => `+${fmt(refund * n)} ${SKILL_META[c].name}`).join(' · ');
  showToast('CONSUMED', `${n}× ${it.name} → ${chainTxt}`);
  scheduleSave();
  renderGrid(); renderInv();
  if (currentTab === 'zones') renderZones();
}
/* Consume ALL finished goods in one tap — the fast path for banking XP late-game. */
function previewConsumeAll() {
  const held = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'final' && invCount(id) > 0);
  const perSkill = {};
  let totalItems = 0;
  const frac = consumeFraction();
  for (const id of held) {
    const n = invCount(id);
    totalItems += n;
    const refund = Math.round(ITEMS[id].xp * frac) * n;
    for (const sk of ITEMS[id].chain) perSkill[sk] = (perSkill[sk] || 0) + refund;
  }
  return { held, perSkill, totalItems };
}
function consumeAllFinished() {
  const pv = previewConsumeAll();
  if (!pv.held.length) { showToast('PACK', 'No finished goods to consume.'); return; }
  for (const id of pv.held) state.inv[id] = 0;
  const chainTxt = Object.entries(pv.perSkill).map(([sk, v]) => `+${fmt(v)} ${SKILL_META[sk].name}`).join(' · ');
  showToast('CONSUMED ALL', `${fmt(pv.totalItems)}× finished → ${chainTxt}`);
  audio.big();
  confetti(90);
  for (const sk of Object.keys(pv.perSkill)) addXP(sk, pv.perSkill[sk]); // level-up toasts land on top
  scheduleSave();
  renderAll();
}

/* ---------------- TAB 5 : SHOP ---------------- */
function fmtDur(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return m ? `${m}m ${r}s` : `${r}s`;
}
function renderShop() {
  const list = $('#shop-list');
  if (!list) return;
  list.innerHTML = '';
  // DAILY BONUS card — always first, one claim per day, streak pays up to 500 🪙
  const di = dailyInfo();
  const dc = document.createElement('div');
  dc.className = 'boost-card daily' + (di.claimed ? ' maxed' : '');
  dc.innerHTML = `
    <div class="bc-top">
      <span class="bc-icon">📅</span>
      <span class="bc-name">DAILY BONUS</span>
      <span class="bc-dur">day ${di.claimed ? di.streak : di.nextStreak} streak · max 500 🪙</span>
    </div>
    <div class="bc-desc">Claim once a day. Consecutive days build your streak — 100 🪙 per streak day, up to 500 🪙.</div>
    <div class="bc-buy-row">
      <button class="bc-buy" data-daily="1" ${di.claimed ? 'disabled' : ''}>${di.claimed ? 'CLAIMED' : `CLAIM · ${fmt(di.reward)} 🪙`}</button>
      <span class="bc-status ${di.claimed ? 'on' : ''}">${di.claimed ? '⏳ back tomorrow' : (di.last ? 'claim ready' : 'first claim ready')}</span>
    </div>`;
  dc.querySelector('[data-daily]').addEventListener('click', claimDaily);
  list.appendChild(dc);
  // DAILY GRIND card — the slow tab's daily goal (50 actions → 150 🪙), one claim per day
  const gi = grindInfo();
  const pct = Math.max(0, Math.min(100, (gi.actions / gi.target) * 100));
  const gc = document.createElement('div');
  gc.className = 'boost-card daily' + (gi.claimed ? ' maxed' : '') + (gi.ready ? ' ready' : '');
  gc.innerHTML = `
    <div class="bc-top">
      <span class="bc-icon">⚒</span>
      <span class="bc-name">DAILY GRIND</span>
      <span class="bc-dur">${Math.min(gi.actions, gi.target)}/${gi.target} actions · ${fmt(gi.reward)} 🪙</span>
    </div>
    <div class="bc-desc">Complete ${gi.target} training actions today — Train tab, AFK grind, or offline all count. Resets at midnight.</div>
    <div class="grind-bar"><div class="grind-fill" style="width:${gi.claimed ? 100 : pct}%"></div></div>
    <div class="bc-buy-row">
      <button class="bc-buy" data-grind="1" ${gi.ready ? '' : 'disabled'}>${gi.claimed ? 'CLAIMED' : (gi.ready ? `CLAIM · ${fmt(gi.reward)} 🪙` : `${Math.min(gi.actions, gi.target)}/${gi.target}`)}</button>
      <span class="bc-status ${gi.claimed ? 'on' : ''}">${gi.claimed ? '⏳ back tomorrow' : (gi.ready ? 'ready — claim it' : 'grinding…')}</span>
    </div>`;
  gc.querySelector('[data-grind]').addEventListener('click', claimGrind);
  list.appendChild(gc);
  for (const b of CONFIG.BOOSTS) {
    const active = boostActive(b.id);
    const remain = boostRemaining(b.id);
    const capMs = b.stackCap || b.dur;
    const atCap = remain >= capMs;
    const afford = (state.coins || 0) >= b.price;
    const btnLabel = atCap ? 'MAXED' : (active ? `STACK · ${fmt(b.price)} 🪙` : `BUY · ${fmt(b.price)} 🪙`);
    const card = document.createElement('div');
    card.className = 'boost-card' + (active ? ' active' : '') + (atCap ? ' maxed' : '');
    card.innerHTML = `
      <div class="bc-top">
        <span class="bc-icon">${b.icon}</span>
        <span class="bc-name">${b.name}</span>
        <span class="bc-dur">${fmtDur(b.dur)}/buy · max ${fmtDur(capMs)}</span>
      </div>
      <div class="bc-desc">${b.desc}</div>
      <div class="bc-buy-row">
        <button class="bc-buy" data-boost="${b.id}" ${atCap ? 'disabled' : ''}>${btnLabel}</button>
        <span class="bc-status ${active ? 'on' : (afford ? '' : 'poor')}">
          ${active ? `⏳ ${fmtDur(remain)} left` : (afford ? 'Ready' : `Need ${fmt(b.price - (state.coins || 0))} more 🪙`)}
        </span>
      </div>`;
    const btn = card.querySelector('[data-boost]');
    btn.addEventListener('click', () => buyBoost(b.id));
    list.appendChild(card);
  }
}
/* Live countdowns for active boosts (1s cadence; only touches the DOM on the Shop tab) */
function tickBoosts() {
  if (currentTab !== 'shop') return;
  const list = $('#shop-list');
  if (!list) return;
  // DAILY GRIND progress can change while the tab is open (an AFK action landed)
  const gi = grindInfo();
  const gc = list.querySelector('[data-grind]');
  if (gc) {
    const pct = Math.max(0, Math.min(100, (gi.actions / gi.target) * 100));
    const fill = gc.closest('.boost-card').querySelector('.grind-fill');
    if (fill) fill.style.width = (gi.claimed ? 100 : pct) + '%';
    const btn = gc;
    if (!btn.disabled) btn.textContent = gi.ready ? `CLAIM · ${fmt(gi.reward)} 🪙` : `${Math.min(gi.actions, gi.target)}/${gi.target}`;
    const st = gc.closest('.boost-card').querySelector('.bc-status');
    if (st) st.textContent = gi.claimed ? '⏳ back tomorrow' : (gi.ready ? 'ready — claim it' : 'grinding…');
  }
  let anyActive = false;
  for (const b of CONFIG.BOOSTS) {
    const remain = boostRemaining(b.id);
    if (remain > 0) {
      anyActive = true;
      const st = list.querySelector(`[data-boost="${b.id}"]`)?.closest('.boost-card')?.querySelector('.bc-status');
      if (st) st.textContent = `⏳ ${fmtDur(remain)} left`;
    }
  }
  if (!anyActive && list.dataset.refreshed !== '1') {
    list.dataset.refreshed = '1'; // one full re-render when everything expires
    renderShop();
  } else if (anyActive) {
    list.dataset.refreshed = '';
  }
}

/* ---------------- TAB 6 : HELP (paytable) ---------------- */
// Winning combinations, rendered from the same pools + machine tables the game
// actually uses — one source of truth, so the Help tab can never drift.
// All three machines are shown (each with its own odds), and the symbol pools
// same unified classic symbol set on every skill and every machine.
function renderHelp() {
  const box = $('#help-paytable');
  if (!box) return;
  box.innerHTML = '';
  const noteEl = $('#help-skill-note');
  if (noteEl) noteEl.textContent = `One learnable paytable on every machine. Match 3 or 4 of a kind from left to right along any active payline (middle, top, bottom, diagonals, or V-line — raise your bet multiplier to light up more paylines). The WILD (🃏 joker) substitutes for any face to complete your combo. Every WIN pays back your full bet — the × is the TOTAL payout (bet + profit), so a win is always at least your XP back.`;
  const P = reelPoolsFor(state.selectedSkill);
  const wildChip = P.WILDS.map(s => `<span class="sym-chip wild-chip" title="${symName(s.i)}">${symIcon(s.i)}</span>`).join('');
  const tiers = [
    { name: 'MINI',    note: 'any low face',    pool: P.LOWS, cls: 't-mini',  kind: '3 of a kind' },
    { name: 'MINOR',   note: 'any mid face',    pool: P.MIDS, cls: 't-minor', kind: '3 of a kind' },
    { name: 'MAJOR',   note: 'any high face',   pool: P.HIGHS, cls: 't-major', kind: '3 of a kind' },
    { name: 'MEGA',    note: 'any low/mid face',pool: P.LOWS.concat(P.MIDS), cls: 't-mega',  kind: '4 of a kind' },
    { name: 'JACKPOT', note: 'any high face',   pool: P.HIGHS, cls: 't-jack', kind: '4 of a kind' },
  ];
  for (const m of CONFIG.SLOT_MACHINES) {
    const active = state.machine === m.id;
    const sec = document.createElement('div');
    sec.className = 'help-machine' + (active ? ' active' : '');
    sec.style.setProperty('--accent', m.accent);
    const rows = tiers.map(t => {
      const o = m.outcomes.find(x => x.name === t.name);
      if (!o) return '';
      const netPer100 = Math.round((o.pay - 1) * 100);
      const icons = t.pool.slice(0, 8).map(s => `<span class="sym-chip" title="${symName(s.i)}">${symIcon(s.i)}</span>`).join('');
      return `<div class="pay-row ${t.cls}">
        <div class="pay-left">
          <div class="pay-tier">${t.name}</div>
          <div class="pay-pattern">${t.kind} — ${t.note} on any active payline</div>
          <div class="pay-syms">${icons}${t.pool.length > 8 ? `<span class="sym-more">+${t.pool.length - 8}</span>` : ''}</div>
        </div>
        <div class="pay-right">
          <div class="pay-mult">${o.pay}×</div>
          <div class="pay-net">pays ${fmt(o.pay * 100)} XP per 100 bet (+${fmt(netPer100)} profit)</div>
        </div></div>`;
    }).join('');
    sec.innerHTML = `
      <div class="hm-head">
        <span class="hm-ico">${m.icon}</span> ${m.name}
        <span class="hm-tag">${m.tag}</span>
        ${m.progressive ? '<span class="hm-pot">JACKPOT ALSO PAYS THE FORTUNE POT</span>' : ''}
        ${active ? '<span class="hm-active">ACTIVE</span>' : ''}
      </div>
      <div class="hm-desc">${m.desc}</div>
      <div class="pay-row t-wild">
        <div class="pay-left">
          <div class="pay-tier">WILD</div>
          <div class="pay-pattern">substitutes any face to complete a combo</div>
          <div class="pay-syms">${wildChip}</div>
        </div>
        <div class="pay-right"><div class="pay-mult">🃏</div><div class="pay-net">completes any line</div></div>
      </div>
      ${rows}`;
    box.appendChild(sec);
  }
}

/* ---------------- HELP : YOUR RECORD (lifetime stats) ---------------- */
function renderHelpStats() {
  const box = $('#help-stats');
  if (!box || !state) return;
  const s = state.stats || {};
  const spins = s.spins || 0;
  const wins = s.wins || 0;
  const wr = spins ? Math.round((wins / spins) * 100) : 0;
  const cells = [
    ['SPINS', fmt(spins)],
    ['WIN RATE', spins ? wr + '%' : '—'],
    ['BIGGEST WIN', spins && (s.biggestWin || 0) > 0 ? '+' + fmt(s.biggestWin) + ' XP' : '—'],
    ['BIGGEST LOSS', (s.biggestLoss || 0) > 0 ? '−' + fmt(s.biggestLoss) + ' XP' : '—'],
    ['ACTIONS TRAINED', fmt(s.actionsTrained || 0)],
    ['COINS EARNED', fmt(s.coinsEarned || 0) + ' 🪙'],
    ['DOUBLE UPS', fmt(s.gambles || 0) + (s.gambles ? ` · ${Math.round(((s.gambleWins || 0) / s.gambles) * 100)}% heads` : '—')],
    ['TOTAL LEVEL', fmt(totalLevels())],
  ];
  box.innerHTML = cells.map(([k, v]) => `<div class="hs-cell"><span class="hs-k">${k}</span><span class="hs-v">${v}</span></div>`).join('');
}

/* ---------------- RENDER ALL ---------------- */
function renderAll() {
  renderGrid();
  renderSlots();
  renderTrain();
  renderZones();
  renderInv();
  renderRecent();
  renderShop();
  renderHelp();
  renderHelpStats();
  renderCoins();
  $('#brand-zone-sub').textContent = (ZONES.find(z => z.id === state.zone) || ZONES[0]).name;
}

/* ---------------- WIRE UP ---------------- */
function init() {
  state = load();

  /* WELCOME BACK — offline training while you were away (50% rate, capped).
     Applies BEFORE the first render so the world already shows the grant. */
  if (state.trainSel && state.lastSeen) {
    const away = Date.now() - state.lastSeen;
    const msel = (METHODS[state.trainSel.skill] || []).find(x => x.id === state.trainSel.method);
    if (msel && away >= CONFIG.OFFLINE_MIN_MS) {
      const grant = offlineEarn(away, state.trainSel.skill, msel);
      if (grant) {
        for (const [id, n] of Object.entries(grant.items)) addItem(id, n);
        addXP(grant.skill, grant.xp);
        addCoins(grant.coins);
        bumpGrind(grant.actions); // offline actions count toward the daily goal
        statBump('actionsTrained', grant.actions);
        showWelcome(grant, away);
      }
    }
  }
  state.lastSeen = Date.now();
  state.lastInput = Date.now();

  // clamp bet to zone max on load
  slots.mult = (ZONES.find(z => z.id === state.zone) || ZONES[0]).mults[0];
  slots.bet = Math.min(CONFIG.SLOT_MIN_BET + 90, maxBetForZone(ZONES.find(z => z.id === state.zone) || ZONES[0]));
  slots.bet = 100;

  // skill grid: decide the initial open/closed state. Honor a saved preference;
  // otherwise default COLLAPSED on small/short viewports (so the game is the hero)
  // and OPEN on roomier ones. The player can flip it any time from the SKILLS bar.
  if (state.ui && state.ui.gridCollapsed === null) {
    const vh = (typeof window !== 'undefined') ? window.innerHeight : 900;
    const vw = (typeof window !== 'undefined') ? window.innerWidth : 500;
    state.ui.gridCollapsed = (vh < 660) || (vw < 420);
  }
  applyGridCollapsed(state.ui && state.ui.gridCollapsed);

  renderAll();
  renderAfkBadge();
  renderComboMeter();

  // initial reel faces — the unified classic set, long enough that the
  // (above-frame) start position stays covered
  const initPool = reelPoolsFor(state.selectedSkill).ALL;
  const initStrips = [];
  const initCells = Math.ceil(Math.abs(reelStartY()) / CONFIG.REEL_SYM_H) + 3;
  for (let r = 0; r < 4; r++) { const cells = []; for (let k = 0; k < initCells; k++) cells.push(pick(initPool).i); initStrips.push(cells); }
  renderStrips(initStrips);

  // AFK engine (half-speed away training) — the tick engine yields to it when you go idle
  startAfkEngine();

  // Attract mode — idle on the Slots tab and the machine starts showing off
  scheduleDemo();

  // Any input = "present": instantly takes the user out of the AFK gear
  document.addEventListener('pointerdown', bumpLastInput, true);
  document.addEventListener('keydown', bumpLastInput, true);

  // nav
  $$('.nav-btn').forEach(b => b.addEventListener('click', () => { audio.click(); setTab(b.dataset.tab); }));

  // multipliers
  $$('.mult').forEach(b => b.addEventListener('click', () => {
    if (b.classList.contains('locked')) return;
    slots.mult = parseFloat(b.dataset.mult);
    audio.click();
    renderSlots();
  }));

  // slider + input
  const slider = $('#bet-slider'), input = $('#bet-input');
  slider.addEventListener('input', () => { slots.bet = parseInt(slider.value, 10); renderSlots(); });
  input.addEventListener('input', () => {
    const v = parseInt(input.value, 10);
    if (!isNaN(v)) { slots.bet = v; renderSlots(); }
  });
  input.addEventListener('change', () => renderSlots());

  // spin + auto-spin (the SPIN button doubles as SKIP while a spin is in flight,
  // and as SKIP-COIN while a DOUBLE UP flip is in the air)
  $('#btn-spin').addEventListener('click', () => {
    if (slots.gamble && slots.gamble.flipping) { skipFlip(); return; }
    spinOrSkip();
  });
  // DOUBLE UP — the risk-it button on the result banner
  if ($('#btn-gamble')) $('#btn-gamble').addEventListener('click', () => { audio.click(); doGamble(); });
  $('#btn-auto').addEventListener('click', () => {
    audio.click();
    setAutoSpin(!slots.auto);
  });

  // Machine selector (Cash Tornado-style) — delegated: renderSlots() rebuilds #machine-row
  // on every render, so per-card listeners would be lost. One listener on document
  // catches all cards now and forever.
  document.addEventListener('click', (e) => {
    const c = e.target && e.target.closest ? e.target.closest('#machine-row .mcard') : null;
    if (!c) return;
    audio.click();
    selectMachine(c.dataset.machine);
    renderSlots();
    renderHelp();
  });

  // Tap ANYWHERE on the Slots tab to spin — buttons and inputs keep their own jobs.
  // pointerdown = instant response on touch; spin() itself guards against
  // double-fires (already spinning / wrong tab / not enough XP).
  $('#tab-slots').addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;   // primary button / touch only
    if (e.target.closest('button, input')) return;          // SPIN, AUTO, mults, slider, bet box, RISK IT
    if (slots.gamble && slots.gamble.flipping) { skipFlip(); return; } // tap to land the coin
    spinOrSkip(); // tap to spin; tap AGAIN while spinning to jump to the result
  });

  // GO TRAIN NOW — the nameplate button (works on every tab; the popover lives outside
  // all tabs and the skill grid, so no tap-to-spin / grid handler intercepts it)
  if ($('#xp-pop-train')) $('#xp-pop-train').addEventListener('click', (e) => { e.stopPropagation(); goTrainNow(); });

  // consume all finished goods (tab4)
  $('#consume-all-btn').addEventListener('click', () => { audio.click(); consumeAllFinished(); });

  // sourcing popover close (tab2)
  if ($('#src-close')) $('#src-close').addEventListener('click', hideSourcing);

  // action button (tab2) — tap speeds up + feeds the COMBO chain
  $('#btn-action').addEventListener('pointerdown', () => {
    if (!train.skill) { renderTrain(); return; }
    const m = trainMethod();
    if (!canTrainMethod(m)) return;
    audio.tap();
    // fast-tap chain: taps inside COMBO_TAP_WINDOW stack bonus XP on the finished action
    const chain = bumpCombo();
    if (chain >= CONFIG.COMBO_MIN) audio.combo(chain);
    renderComboMeter();
    const btn = $('#btn-action');
    btn.classList.add('pulsing');
    setTimeout(() => btn.classList.remove('pulsing'), 90);
    // tap = +1 tick immediately
    const total = effTicks(m);
    if (canAfford(m.needs || {}) && train.progress < total && !train._finishing) {
      // fast-forward one tick worth of progress
      train.progress = Math.min(total, train.progress + CONFIG.TAP_TICK_ADD);
      if (train.progress >= total) {
        actionFinished(m); // ring fills to 100% → beat → resolves
      } else {
        updateRing(train.progress, total);
      }
    }
  });

  // skill grid — single tap selects the skill (Slots target / Train skill) + shows XP
  const grid = $('#skill-grid');
  grid.addEventListener('click', e => {
    const cell = e.target.closest('[data-skill]');
    if (!cell) return;
    const skill = cell.dataset.skill;
    selectSkill(skill);
    showXPPopover(skill);
  });

  // skill bar — expand / collapse the 3x8 grid (frees vertical space on mobile)
  if ($('#sg-toggle')) $('#sg-toggle').addEventListener('click', (e) => { e.preventDefault(); toggleGrid(); });

  // save + haptic + sound
  $('#btn-save').addEventListener('click', () => { audio.click(); save(); });
  syncHapticBtn();
  if ($('#btn-haptic')) {
    $('#btn-haptic').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleHaptic();
    });
  }
  $('#btn-sound').addEventListener('click', () => {
    state.sound = !state.sound;
    $('#btn-sound').classList.toggle('muted', !state.sound);
    audio.click();
    save();
  });
  $('#btn-sound').classList.toggle('muted', !state.sound);

  startTickEngine();
  setInterval(tickBoosts, 1000); // boost countdowns on the Shop tab

  // first-run welcome (skipped when the welcome-back modal is already on screen)
  setTimeout(() => {
    const wb = $('#welcome-modal');
    if (totalLevels() <= 4 && !(wb && !wb.classList.contains('hidden'))) {
      showToast('WELCOME TO RED BRIDGE', 'Train slow on Tab 2, then gamble XP on the Slots.');
    }
  }, 600);

  // AFK badge + combo meter live state (cheap, change-detected). decayCombo() rolls an
  // idle combo off by 1 point per COMBO_DECAY_MS so the chain isn't a permanent buff.
  setInterval(() => { renderAfkBadge(); decayCombo(); }, 1000);
}
document.addEventListener('DOMContentLoaded', init);
