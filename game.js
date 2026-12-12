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
    // maxLevel = how high the boost levels up (L1 weakest → Lmax strongest).
    // A fresh/expired buy starts at L1; buying again while active raises a level;
    // at Lmax the same button becomes "ADD TIME". price = the L1 cost (L2..Lmax cost more).
    { id: 'xp',      name: 'XP Surge',     icon: '📈', price: 250, dur: 600000,  stackCap: 3600000,  maxLevel: 5, desc: 'Slow-training XP +10% (L1) → +50% (L5) · buy again to level up' },
    { id: 'speed',   name: 'Swift Hands',  icon: '🫰', price: 300, dur: 600000,  stackCap: 3600000,  maxLevel: 5, desc: 'Actions finish 1 (L1) → 2 (L5) ticks faster · buy again to level up' },
    { id: 'loot',    name: 'Loot Doubler', icon: '🎁', price: 350, dur: 600000,  stackCap: 3600000,  maxLevel: 5, desc: 'Slot loot ×1.2 (L1) → ×2 (L5) · buy again to level up' },
    { id: 'luck',    name: 'Lucky Charm',  icon: '🍀', price: 400, dur: 300000,  stackCap: 3600000,  maxLevel: 5, desc: 'Every payout ×1.01 (L1) → ×1.05 (L5) · buy again to level up' },
    { id: 'payout',  name: 'Fat Payouts',  icon: '💰', price: 450, dur: 300000,  stackCap: 3600000,  maxLevel: 5, desc: 'Slot wins +5% (L1) → +25% (L5) · buy again to level up' },
    { id: 'protect', name: 'XP Shield',    icon: '🛡', price: 500, dur: 300000,  stackCap: 3600000,  maxLevel: 5, desc: 'Lose 10% (L1) → 50% (L5) of your stake · buy again to level up' },
    { id: 'consume', name: 'Big Appetite', icon: '🍖', price: 350, dur: 600000,  stackCap: 3600000,  maxLevel: 5, desc: 'Consume refund 12% (L1) → 20% (L5) · buy again to level up' },
    { id: 'afk',     name: 'Night Shift',  icon: '🌙', price: 400, dur: 3600000, stackCap: 28800000, maxLevel: 1, desc: 'AFK + offline training at FULL speed · 1h ticket, stack up to 8h' },
  ],
  // --- FREE-SPIN BANK — shared by the ✨ BLESSING "Free Spin Storm" (b_free10):
  //     banked free slot spins (full payout at your bet, zero XP risked). The
  //     Roguelite Relics that used to bank these were removed; the blessing is the
  //     single source now. The bank is capped so it can never trivialize a run. ---
  FREE_SPIN_CAP: 20,            // free-spin bank ceiling
  // --- ROGUELITE BLESSINGS (the ✨ spin-triggered gift choice) ---
  // The BLESSING face (✨) is deliberately NOT part of the classic reel set:
  // it can only ever land when the ROGUE_CHANCE trigger fires AND no timed
  // blessing is already active. When it lands, the spin's own win/loss still
  // settles exactly as rolled — the blessing is a GIFT on top, never a payout,
  // so the hidden house edge the tables were tuned for is untouched.
  // Pool = the 3 free UNCOMMON gifts + every RARE/EPIC/LEGENDARY gift the
  // player has UNLOCKED in the Shop (state.blessUnlocks — yours until reset). One at a
  // time: while any timed gift is active the trigger is suppressed.
  // Auto-spin: 10 s to pick, then the window closes (nothing granted) and the
  // spins resume. Manual spins: no timer — the moment is the player's.
  ROGUE_ENABLED: true,          // master gate (tests flip it off for determinism)
  ROGUE_CHANCE: 0.004,          // ~1 in 250 spins (was 1/10,000; raised on request so the ✨ is a recurring
                                // "something big just happened" highlight, not a once-a-month lottery). This
                                // is a free-buff-frequency dial — each pick grants a real timed buff (1.5x-4x
                                // payout / x3 loot), so raising it raises long-run EV. 0.002 (~1 in 500) = milder.
  ROGUE_PICK_TIMEOUT_MS: 10000, // auto-spin: 10 s to choose a blessing
  ROGUE_BLESSINGS: [
    // UNCOMMON — free, always in the pool of 3
    { id: 'b_free10',    tier: 'UNCOMMON',  icon: '🌀', free: true,  bank: 10, cap: 20,    name: 'FREE SPIN STORM',   desc: 'Bank 10 FREE spins — full payout at your bet, zero XP risked (cap 20 banked)' },
    { id: 'b_payout',    tier: 'UNCOMMON',  icon: '🪙', free: true,  dur: 120000, name: 'GOLDEN VEIN',       desc: '+50% payout on every slot win · 2 min' },
    { id: 'b_loot',      tier: 'UNCOMMON',  icon: '🎁', free: true,  dur: 120000, name: 'LOOT TEMPEST',      desc: '×3 slot loot on every win · 2 min' },
    // RARE — one-time Shop unlocks that join your pool of 3
    { id: 'b_wild',      tier: 'RARE',      icon: '🃏', price: 20000,  dur: 90000,  name: 'WILD MASTERY',      desc: 'WILDs complete your winning combos far more often · 90s' },
    { id: 'b_pot',       tier: 'RARE',      icon: '👑', price: 25000,  dur: 180000, name: 'POT SURGE',         desc: 'The FORTUNE pot pays ×3 when your JACKPOT lands · 3 min' },
    // EPIC
    { id: 'b_double',    tier: 'EPIC',      icon: '⚖️', price: 60000,  dur: 120000, name: 'DOUBLE DOOR',       desc: 'BASIC, MINOR & MAJOR payouts doubled · 2 min' },
    { id: 'b_geyser',    tier: 'EPIC',      icon: '⛲', price: 70000,  dur: 120000, name: 'COIN GEYSER',       desc: 'Every coin you earn is ×4 · 2 min' },
    // LEGENDARY
    { id: 'b_tornado',   tier: 'LEGENDARY', icon: '🌪', price: 250000, dur: 180000, name: 'BLESSING TORNADO',  desc: 'ALL 16 paylines lit + payouts ×2 + loot ×2 + WILD mastery · 3 min' },
    { id: 'b_bloodline', tier: 'LEGENDARY', icon: '💎', price: 300000, dur: 180000, name: 'JACKPOT BLOODLINE', desc: 'MEGA & JACKPOT payouts ×4 · 3 min' },
  ],
  PROTECT_FRACTION: 0.5,        // XP Shield: a lost stake costs × this fraction
  PAYOUT_BONUS: 1.25,           // Fat Payouts: win payout × this
  LOOT_BONUS: 2,                // Loot Doubler: loot count × this
  XP_BONUS: 1.5,                // XP Surge: training XP × this
  SPEED_TICKS_OFF: 2,           // Swift Hands: action ticks − this (floor 3)
  CONSUME_BOOSTED: 0.20,        // Big Appetite (L5): consume refund fraction (L1 scales down from here)
  BOOST_LEVEL_PRICE_SLOPE: 0.6, // per-level price ramp: price(L) = L1_price × (1 + 0.6×(L−1)) → L5 ≈ 3.4× L1
  // --- Pet collection (one pet per skill). Each owned pet adds +PET_BONUS XP and
  //     +PET_BONUS loot across the board (yours until reset). Discovered by gaining XP for that
  //     skill (PET_CHANCE per positive XP grant). PETS_ENABLED gates the whole feature
  //     so the deterministic headless core tests can switch it off. ---
  PETS_ENABLED: true,
  PET_CHANCE: 0.001,            // 0.1% per XP grant to discover that skill's pet
  PET_BONUS: 0.05,              // each owned pet: +5% XP and +5% loot (yours until reset)
  // --- 99 MASTERY (the "big reward" for maxing a skill). The first time a skill
  //     reaches level 99 it earns a CAPE: its XP is locked (can't be lost below 99)
  //     and it grants +CAPE_WIN_BONUS_PER more slot winnings. One-time coin bounty.
  //     Max 23 capes = +23% winnings. CAPE_99_ENABLED gates it (tests can flip off).
  CAPE_99_ENABLED: true,
  CAPE_WIN_BONUS_PER: 0.01,     // +1% slot winnings per cape unlocked (23 capes = +23%)
  CAPE_99_LOCK: true,           // a mastered skill's XP can't be lost below level 99
  CAPE_99_BOUNTY: 100000,       // one-time coin bounty the first time a skill hits 99
  // --- LEGEND / PRESTIGE RESET (the endgame). Reach 99 in ALL 23 skills -> offered
  //     the chance to "become a star" -> a TOTAL wipe (skills, pack, coins, upgrades,
  //     pets, capes, boosts) EXCEPT the lifetime stats + achievements + the LEGEND mark.
  //     The mark is permanent: the machine re-skins from gold to the celestial "amongst
  //     the stars" palette. Absolute - the old save is overwritten, there is no undo.
  //     LEGEND_ENABLED gates only the AUTO-PROMPT; the Help-tab reset button always works.
  LEGEND_ENABLED: true,
  LEGEND_ACCENT: '#8f7bff',     // the non-gold machine accent (cosmic violet) for the legend skin
  AUTO_SAVE_MS: 5000,
  // Zone max bets (linear 5k, capped at 25k for the final zone)
  ZONE_MAX_BET: { redbridge: 5000, draynar: 10000, faladar: 15000, varrook: 25000 },
  SLOT_MIN_BET: 10,
  /* ============================================================
     REAL-SLOT ENGINE — "roll the grid, then evaluate it" (the rework).
     The reels land symbols by REAL per-reel frequency (FREQ below), then
     every ACTIVE payline is read left-to-right, wilds substitute, and a
     fixed per-line PAYTABLE pays. Multiple lines can pay on one spin and
     their pays are SUMMED. The house edge emerges from frequency, NOT from
     a payout floor — this is what makes it feel like a real machine.
     Both dials are real-casino:
       · LINE OPTIONS       = number of active paylines (first N of PAYLINE_DEFS)
       · BET_PER_LINE_OPTIONS = the denomination (bet per line)
       · TOTAL BET = lines × bet-per-line, capped at min(personal max bet, XP).
     FREQ is indexed in CLASSIC_SYMS order (13 faces). All 3 machines SHARE
     this frequency + paytable — they differ only by pinwheel theme + accent.
     Verified by exact enumeration + Monte-Carlo: RTP 0.90–0.95 for every
     machine × every line count (see the slot-sim section of test.js).
     ============================================================ */
  FREQ: [190, 165, 150, 135, 92, 84, 70, 60, 30, 30, 16, 30, 13], // cherry,orange,lemon,grapes,watermelon,bell,star,tophat,bag,seven,crown,wild,scat
  // Rarity pass (2026-12): the big faces (bag/seven/crown/wild) were cut ~30-50%
  // so MEGA/JACKPOT land far less often, while low fruits got HEAVIER so plain
  // fruit wins stay the normal, expected case. RTP re-verified in the 0.90-0.95
  // band for every machine × line count (test.js slot-sim section).
  // Per-line paytable, in BET-PER-LINE units. `low` fruits pay on 2/3/4-of;
  // every other class pays on 3/4-of. 4-of-a-kind crown = the JACKPOT.
  PAYTABLE: {
    low:   [4, 12, 28],   // [2-of, 3-of, 4-of]
    mid:   [24, 70],      // [3-of, 4-of]
    high:  [48, 144],     // [3-of, 4-of]
    crown: [144, 720],    // [3-of, 4-of]  ← 4-of crown = JACKPOT
    wild:  [80, 480],     // [3-of, 4-of]
  },
  LINE_OPTIONS: [1, 3, 5, 10, 16],      // active-payline choices (first N of PAYLINE_DEFS)
  BET_PER_LINE_OPTIONS: [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000], // denomination choices — top rung (16 × 2000 = 32,000)
  // clears the Varrook 25,000 base max bet with headroom for MAX BET +5K upgrades.
  // The 🎁 pinwheel pays `side × bet-per-line` (a fixed multiple of the
  // denomination, like a real slot bonus). Profiles tuned so the scatter
  // bonus is a rare big hit, and RTP stays in the 0.90–0.95 band for every
  // machine × line count.
  SCAT_BONUS_SCALE: 'perline',   // 'perline' = side × bet-per-line (NOT total bet)
  LUCK_PAYOUT_BUMP: 1.05,        // Lucky Charm: ×1.05 every payout (exploit-proof; EV stays < 1.0)
  // --- UPGRADES (coin sinks; yours UNTIL RESET — a reset wipes them, like everything else) —
  // separate from BOOSTS on purpose: boosts are timed tickets, upgrades last the whole run. ---
  UPGRADES: [
    { id: 'autofast',  name: 'AUTO FAST',       icon: '⏩',  price: 1000000,  rarity: 'epic',
      desc: 'Yours until you reset: every spin snaps straight to the result — no more waiting on the reels. Bonus rounds still play out in full for the tension.' },
    { id: 'lifetime',  name: 'LIFETIME ZONE',   icon: '🛡️', price: 10000000, rarity: 'legendary',
      desc: 'Locks in your CURRENT zone for the life of this save: its multipliers and max bet can never re-lock, even if you lose levels. (A reset wipes it, like everything else.) Buy one per zone you want to keep safe.' },
    { id: 'maxbet',    name: 'MAX BET +5K',     icon: '💵', price: 1000000,  rarity: 'rare',
      desc: 'Raise YOUR personal max bet by +5,000 XP. Tied to you, not a zone — it stacks, and you can NEVER lose it to level drops, even if you drop zones (a reset wipes it, like everything else). Re-buy to keep going higher.' },
    { id: 'afkspins',  name: 'SPIN WHILE AWAY', icon: '🌀', price: 500000,   rarity: 'epic',
      desc: 'Bank 100 spins that fire automatically while you are away (AFK). Live machine, multiplier and bet, on your selected skill. Wins bank XP, loot and coins; losses cost XP. Banks stack.' },
  ],
  MAXBET_BONUS_STEP: 5000,     // MAX BET +5K: XP added to a zone's max bet per purchase
  AFK_SPINS_BATCH: 100,        // SPIN WHILE AWAY: spins banked per purchase
  AFK_SPIN_INTERVAL_MS: 3000,  // one banked AFK spin every 3s while away
  AUTOFAST_SETTLE_MS: 120,     // AUTO FAST: the (tiny) settle wait after the reels snap
  // --- BONUS ROUND (triggered by 3 BONUS/gift symbols on any active payline) ---
  // One 4-sided pinwheel per machine. Each side = × your bet. The four sides are
  // chosen to AVERAGE exactly the machine's BONUS `pay`, so the round's expected
  // value equals the table — the house edge the tables were tuned for is preserved.
  BONUS_TRIGGER: 3,         // how many gift symbols on one lit line start the round
  BONUS_SPIN_MS: 2200,      // pinwheel spin length (tap to fast-forward)
  BONUS_SLOW_REEL_MS: 4200, // the 3rd (last) gift reel settles slowly for tension
  // --- SELECTABLE SLOT MACHINES (Cash Tornado-style "pick your machine") ---
  // All three machines share the SAME fixed paytable (CONFIG.PAYTABLE) — one
  // learnable board. What differs is CHARACTER: the 🎁 pinwheel's sides (the
  // bonus is the swing) and the FORTUNE progressive pot. RTP is tuned through
  // FREQ + PAYTABLE to sit in the ~91–93% band for every line count.
  SLOT_MACHINES: [
    {
      id: 'classic', name: 'CLASSIC', icon: '🎰', tag: 'STEADY ODDS', accent: '#f5c542',
      desc: 'The Red Bridge workhorse. The shared fruit paytable, a big 👑 crown JACKPOT — and the steadiest 🎁 BONUS pinwheel.',
      progressive: false,
      pinwheel: [10, 20, 30, 40], // sides pay × bet-per-line (real-slot bonus); avg 25
    },
    {
      id: 'voltage', name: 'VOLTAGE', icon: '⚡', tag: 'HITS HARD', accent: '#a78bfa',
      desc: 'The same fruit paytable with a spicier 🎁 pinwheel — a rare ×110 side that makes the bonus the big swing. Bigger denomination, bigger swing.',
      progressive: false,
      pinwheel: [5, 10, 15, 110], // sides pay × bet-per-line; the ×110 side is the rare jackpot swing
    },
    {
      id: 'fortune', name: 'FORTUNE', icon: '👑', tag: 'PROGRESSIVE POT', accent: '#ff5d6c',
      desc: 'Every spin feeds the FORTUNE POT. The 👑 crown 4-of-a-kind JACKPOT pays the whole pot on top of the 720×. Maxed (99) skills neither feed nor take the pot.',
      progressive: true,
      pinwheel: [10, 20, 30, 45], // sides pay × bet-per-line; avg 26.25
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
  // ROLLS OFF while you're idle: after COMBO_DECAY_TICKS (3) ticks without a tap the
  // streak drops a FLAT 1 point PER TICK (steady, no acceleration), measured continuously
  // from the last tap — so a stale chain can't become a lasting buff, while a fresh
  // chain gets a full 3-tick breather. A tap re-anchors the clock and extends the streak.
  COMBO_MAX: 10,
  COMBO_MIN: 3,
  COMBO_DECAY_TICKS: 3,       // grace: 3 ticks of no taps (3 × TICK_MS) before the first point is lost; after that −1/tick
  // --- TAP STREAK BONUS (the heat reward) ---
  // The bonus scales SLOWLY towards 30%: every COMBO_BONUS_EVERY taps (a 50-tap block)
  // is worth +COMBO_BONUS_PER (5%), capped at COMBO_BONUS_MAX (30% at 300 taps).
  // 50 taps = +5% · 100 = +10% · 150 = +15% · 200 = +20% · 250 = +25% · 300+ = +30%.
  COMBO_BONUS_EVERY: 50,      // taps per bonus step
  COMBO_BONUS_PER: 0.05,      // +5% per 50-tap block
  COMBO_BONUS_MAX: 0.30,      // the bonus scales up to 30% (reached at 300 taps)
  // --- TAP STREAK HEAT (visual + haptic escalation on the Train tab) ---
  // The counter now counts PAST the old cap of 10 (up to STREAK_HARD_MAX), heats up
  // through tiers (cold → warm → hot → blaze → INFERNO), and hits the INFERNO state at
  // STREAK_INFERNO taps. Every STREAK_HAPTIC_EVERY taps (50, 100, 150…) fires a haptic
  // pulse + a sting + the flat XP milestone. The XP bonus itself is the slow 50-tap ramp.
  STREAK_INFERNO: 50,          // taps needed to reach the INFERNO state (peak heat)
  STREAK_HAPTIC_EVERY: 50,     // vibrate/haptic pulse at every N taps (50, 100, 150…)
  STREAK_HARD_MAX: 999,        // hard safety ceiling on the raw streak (effectively unlimited)
  STREAK_XP_BONUS: 1000,       // flat XP bonus paid every STREAK_HAPTIC_EVERY taps (the 50-tap milestone)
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
  REEL_SETTLE_WAIT_MS: 3000, // wait after settle before resolving the outcome
  // Reel motion: every reel moves at the SAME constant speed; the later reels simply
  // pass MORE symbols (travelCells()), so they stop later — the "keep spinning fast
  // until they all stop" feel. Easing = a steady spin that eases into the final face.
  REEL_EASE: 'cubic-bezier(0.5, 0.5, 0.45, 1)'
};

/* ---------------- OSRS XP CURVE ---------------- */
// OSRS-style cumulative XP table (1-based: XP_TABLE[1]=L1 ... XP_TABLE[99]=L99).
// Real OSRS L1–L20, then a smoothed convex tail with the endgame concentrated: L92 is
// HALF of L99 (6,517,215), so 92→99 is the true final grind. Anchors kept exact:
// L1=0 · L2=83 · L3=173 · L6=487 · L92=6,517,215 · L99=13,034,431.
const XP_TABLE = [0, 0, 83, 173, 265, 364, 487, 660, 919, 1311, 1888, 2716, 3865, 5414, 7452, 10071, 13372, 17464, 22459, 28475, 35638, 48437, 61812, 75788, 90394, 105657, 121607, 138274, 155691, 173893, 192913, 212789, 233560, 255265, 277947, 301650, 326420, 352304, 379353, 407619, 437157, 468024, 500280, 533988, 569212, 606022, 644488, 684685, 726691, 770587, 816459, 864395, 914488, 966835, 1021538, 1078702, 1138439, 1200864, 1266098, 1334267, 1405504, 1479947, 1557740, 1639033, 1723985, 1812760, 1905529, 2002473, 2103779, 2209644, 2320274, 2435881, 2556691, 2682937, 2814864, 2952728, 3096796, 3247347, 3404673, 3569079, 3740882, 3920417, 4108031, 4304088, 4508967, 4723065, 4946798, 5180600, 5424922, 5680238, 5947044, 6225856, 6517215, 6887873, 7369728, 7996140, 8810475, 9869110, 11245337, 13034431];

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
/* A skill at level 99 is MAXED: its level can't climb (capped at 99) and its XP
   can't fall below the level-99 threshold (the 99-floor in removeXP). You CAN
   still bet on it — it's the intended "material farm": wins climb the XP above
   the 99 line and grant loot/ingredients; losses drain the excess but never drop
   below 99. The one restriction (applied at the win sites): a maxed skill pays NO
   coins on slot wins (XP + loot only) so it can't be used as a coin farm.
   skillIsMaxed(sk) is the shared "level 99" check for that no-coin guard. */
function skillIsMaxed(sk) {
  return !!(state && state.skills && state.skills[sk]) && levelFromXP(state.skills[sk].xp) >= 99;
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
  // fletching raw (ranged inputs)
  arrows        : { name: 'Arrows', icon: '🏹', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 70 },
  broadheads    : { name: 'Broadheads', icon: '🎯', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 100 },
  war_arrows    : { name: 'War arrows', icon: '🔱', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 200 },
  eagle_arrows  : { name: 'Eagle arrows', icon: '🦅', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 400 },
  wyvern_arrows : { name: 'Wyvern arrows', icon: '🐲', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 700 },
  dragon_arrows : { name: 'Dragon arrows', icon: '🐉', kind: 'raw', skill: 'fletching', chain: ['hunter', 'fletching'], xp: 1000 },
  // ranged finals
  quiver        : { name: 'Quiver', icon: '🧺', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 70 },
  longquiver    : { name: 'Long quiver', icon: '🎒', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 100 },
  storm_quiver  : { name: 'Storm quiver', icon: '⛈', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 200 },
  eagle_quiver  : { name: 'Eagle quiver', icon: '🦅', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 400 },
  wyvern_quiver : { name: 'Wyvern quiver', icon: '🐲', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 700 },
  dragon_quiver : { name: 'Dragon quiver', icon: '🐉', kind: 'final', skill: 'ranged', chain: ['hunter', 'fletching', 'ranged'], xp: 1000 },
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
  // attack raw
  whetstone     : { name: 'Whetstone', icon: '⚒', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 35 },
  bladedge      : { name: 'Bladedge', icon: '⚔', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 70 },
  war_banner    : { name: 'War banner', icon: '🚩', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 105 },
  tour_helm     : { name: 'Tournament helm', icon: '🪖', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 200 },
  siege_hammer  : { name: 'Siege hammer', icon: '🔨', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 400 },
  champion_crest: { name: 'Champion crest', icon: '🏆', kind: 'raw', skill: 'attack', chain: ['attack'], xp: 1600 },
  // strength raw (combat grind tokens — Strength is train-by-doing, no inputs)
  kettlebell    : { name: 'Kettlebell',     icon: '🏋', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 35 },
  press_stone   : { name: 'Press stone',    icon: '🗿', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 70 },
  battle_rope   : { name: 'Battle rope',    icon: '🪢', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 105 },
  boulder       : { name: 'Boulder',        icon: '⛰', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 200 },
  iron_grip     : { name: 'Iron grip',      icon: '🧲', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 400 },
  titan_bar     : { name: 'Titan barbell',  icon: '🏋', kind: 'raw', skill: 'strength', chain: ['strength'], xp: 800 },
  // defence raw (combat grind tokens — Defence is train-by-doing, no inputs)
  shield_bash   : { name: 'Shield bash',    icon: '🛡', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 35 },
  parry_tally   : { name: 'Parry tally',    icon: '✊', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 70 },
  wall_stone    : { name: 'Wall stone',     icon: '🧱', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 105 },
  tortoise_ward : { name: 'Tortoise ward',  icon: '🐢', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 200 },
  dragon_ward   : { name: 'Dragon ward',    icon: '🐉', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 400 },
  aegis_core    : { name: 'Aegis core',     icon: '💠', kind: 'raw', skill: 'defence', chain: ['defence'], xp: 800 },
  // hitpoints raw (nourishment tokens — Hitpoints is train-by-doing, no inputs)
  ration        : { name: 'Field ration',   icon: '🍞', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 35 },
  camp_stew     : { name: 'Camp stew',      icon: '🥘', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 70 },
  feast         : { name: "Hunter's feast", icon: '🍖', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 105 },
  banquet       : { name: 'Royal banquet',  icon: '🍗', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 200 },
  dragon_feast  : { name: 'Dragon feast',   icon: '🥩', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 400 },
  god_feast     : { name: 'Feast of gods',  icon: '🍱', kind: 'raw', skill: 'hitpoints', chain: ['hitpoints'], xp: 800 },
};

/* ---------------- SKILLS + TRAINING METHODS ----------------
   Each method: min level, ticks per action, XP per action,
   consumes (item ids), produces (item ids) — chains upward.
   Ticks scale up with tier; base = AUTOTRAIN_TICKS (5).
---------------------------------------------------------------- */
/* 23 skills in canonical OldSchool RuneScape order. This is the single source of
   truth for skill identity + order across every tab (grid, train, pack, help).
   Combat skills (attack/strength/defence/hitpoints) are "train-by-doing" grind
   skills — OSRS-accurate, they don't consume materials. The intertwinement lives
   in the material chains: mining→smithing, woodcutting→firemaking/crafting/
   construction, fishing→cooking, hunter→fletching→ranged, farming→herblore,
   slayer→runecraft/prayer/magic, thieving→crafting. */
const SKILLS = [
  'attack', 'strength', 'defence', 'ranged', 'prayer', 'magic', 'runecraft',
  'hitpoints', 'crafting', 'mining', 'smithing', 'fishing', 'cooking',
  'woodcutting', 'firemaking', 'agility', 'herblore', 'thieving', 'fletching',
  'slayer', 'farming', 'construction', 'hunter',
];
/* SKILL_META — name, icon, and a short OSRS-accurate description (shown on the
   Train tab and skill nameplates). Keyed in canonical skill order. */
const SKILL_META = {
  attack:      { name: 'Attack',      icon: '⚔',  desc: 'The accuracy of your strikes — land hits that connect. Train by doing: sparring, drills and trials.' },
  strength:    { name: 'Strength',    icon: '💪', desc: 'The power behind each strike — more damage per hit. Train by doing: lifts, presses and carries.' },
  defence:     { name: 'Defence',     icon: '🛡', desc: 'Your toughness — soak more damage and hold the line. Train by doing: drills and wards.' },
  ranged:      { name: 'Ranged',      icon: '🎯', desc: 'Master bows, crossbows and thrown weapons from a distance. Consumes fletched arrows.' },
  prayer:      { name: 'Prayer',      icon: '📿', desc: 'Channel divine power — trade vitality for blessings. Built from bones and essence.' },
  magic:       { name: 'Magic',       icon: '⚡', desc: 'Cast bolts and storms that consume runes and essence from Runecraft.' },
  runecraft:   { name: 'Runecraft',   icon: '🔯', desc: 'Etch pure essence into the runes that fuel Magic and Prayer.' },
  hitpoints:   { name: 'Hitpoints',   icon: '❤️', desc: 'Your health pool — eat, endure and survive to grow stronger.' },
  crafting:    { name: 'Crafting',    icon: '✂',  desc: 'Turn logs, hides, gems and ore into planks, rods, leather and enchanted goods.' },
  mining:      { name: 'Mining',      icon: '⛏',  desc: 'Break ore from the rock — the raw foundation of Smithing. No tools needed, just pick away.' },
  smithing:    { name: 'Smithing',    icon: '🔨', desc: 'Forge mined ore into bars, ingots, blades and plate armour.' },
  fishing:     { name: 'Fishing',     icon: '🎣', desc: 'Catch raw fish from the waters — the base ingredient of Cooking.' },
  cooking:     { name: 'Cooking',     icon: '🍳', desc: 'Cook raw fish into meals you can consume for a share of their XP.' },
  woodcutting: { name: 'Woodcutting', icon: '🪓', desc: 'Chop trees for logs — the fuel of Firemaking, Crafting and Construction.' },
  firemaking:  { name: 'Firemaking',  icon: '🔥', desc: 'Burn logs into embers, braziers and eternal flames that sustain other crafts.' },
  agility:     { name: 'Agility',     icon: '🤸', desc: 'Sprint, leap, climb and balance — pure physical conditioning.' },
  herblore:    { name: 'Herblore',    icon: '⚗',  desc: 'Mix farmed crops and herbs into tonics, elixirs and draughts.' },
  thieving:    { name: 'Thieving',    icon: '💎', desc: 'Pick pockets, case vaults and crack hoards for gems and materials.' },
  fletching:   { name: 'Fletching',   icon: '🏹', desc: 'Fletch Hunter plumes onto Crafting rods to make the arrows Ranged consumes.' },
  slayer:      { name: 'Slayer',      icon: '👹', desc: 'Slay monsters for the task — drops the bones, essence and hides other skills need.' },
  farming:     { name: 'Farming',     icon: '🌾', desc: 'Plant, tend and harvest the crops and herbs that Herblore turns into draughts.' },
  construction:{ name: 'Construction',icon: '🏗', desc: 'Raise hearths, halls and fortresses from crafted wood, leather and charms.' },
  hunter:      { name: 'Hunter',      icon: '🪶', desc: 'Trap and hunt beasts for the feathers and down that Fletching needs.' },
};
/* PETS — one collectible companion per skill, named after the skill it bonds with.
   Discovered by gaining XP for that skill (PET_CHANCE per grant). Each pet you own
   adds +PET_BONUS XP and +PET_BONUS loot across the board (yours until reset) — a pure
   collection incentive that quietly scales the whole game (all 23 = +115%). */
const PETS = {
  attack:      { name: 'Blade Hound',          icon: '🐺' },
  strength:    { name: 'Brute Badger',         icon: '🦡' },
  defence:     { name: 'Bulwark Bear',         icon: '🐻' },
  ranged:      { name: 'Arrow Wren',           icon: '🐦' },
  prayer:      { name: 'Halo Heron',           icon: '🦢' },
  magic:       { name: 'Arcane Owl',           icon: '🦉' },
  runecraft:   { name: 'Rune Salamander',      icon: '🦎' },
  hitpoints:   { name: 'Heart Hare',           icon: '🐇' },
  crafting:    { name: 'Stitch Shrew',         icon: '🐭' },
  mining:      { name: 'Coal Pup',             icon: '🐶' },
  smithing:    { name: 'Anvil Ox',             icon: '🐂' },
  fishing:     { name: 'Bubbling Otter',       icon: '🦦' },
  cooking:     { name: 'Sizzle Cat',           icon: '🐱' },
  woodcutting: { name: 'Timber Beaver',        icon: '🦫' },
  firemaking:  { name: 'Ember Fox',            icon: '🦊' },
  agility:     { name: 'Nimble Lynx',          icon: '🐆' },
  herblore:    { name: 'Sprout Slug',          icon: '🐌' },
  thieving:    { name: 'Pickpocket Raccoon',   icon: '🦝' },
  fletching:   { name: 'Feather Finch',        icon: '🐤' },
  slayer:      { name: 'Gore Gryphon',         icon: '🦅' },
  farming:     { name: 'Till Turtle',          icon: '🐢' },
  construction:{ name: 'Mason Mouse',          icon: '🐹' },
  hunter:      { name: 'Track Tiger',          icon: '🐯' },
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
  ranged: [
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
  strength: [
    // Strength is a COMBAT GRIND skill — methods never consume items (by design).
    { id: 'st1', name: 'Kettlebell lifts',  lvl: 1,  ticks: 5,  xp: 35,   produces: ['kettlebell'] },
    { id: 'st2', name: 'Anvil press',       lvl: 5,  ticks: 6,  xp: 70,   produces: ['press_stone'] },
    { id: 'st3', name: 'Battle ropes',      lvl: 10, ticks: 7,  xp: 105,  produces: ['battle_rope'] },
    { id: 'st4', name: 'Boulder carries',   lvl: 20, ticks: 8,  xp: 200,  produces: ['boulder'] },
    { id: 'st5', name: 'Iron grip trials',  lvl: 35, ticks: 10, xp: 400,  produces: ['iron_grip'] },
    { id: 'st6', name: 'Titan lift',        lvl: 50, ticks: 12, xp: 800,  produces: ['titan_bar'] },
    { id: 'st7', name: 'Godforge press',    lvl: 70, ticks: 15, xp: 1600, produces: ['titan_bar'] },
  ],
  defence: [
    // Defence is a COMBAT GRIND skill — methods never consume items (by design).
    { id: 'df1', name: 'Shield drills',        lvl: 1,  ticks: 5,  xp: 35,   produces: ['shield_bash'] },
    { id: 'df2', name: 'Parry practice',       lvl: 5,  ticks: 6,  xp: 70,   produces: ['parry_tally'] },
    { id: 'df3', name: 'Siege watch',          lvl: 10, ticks: 7,  xp: 105,  produces: ['wall_stone'] },
    { id: 'df4', name: 'Tortoise stance',      lvl: 20, ticks: 8,  xp: 200,  produces: ['tortoise_ward'] },
    { id: 'df5', name: 'Dragon ward trials',   lvl: 35, ticks: 10, xp: 400,  produces: ['dragon_ward'] },
    { id: 'df6', name: 'Aegis trials',         lvl: 50, ticks: 12, xp: 800,  produces: ['aegis_core'] },
    { id: 'df7', name: 'Bulwark of Red Bridge',lvl: 70, ticks: 15, xp: 1600, produces: ['aegis_core'] },
  ],
  hitpoints: [
    // Hitpoints is a COMBAT GRIND skill — nourishment methods, no inputs consumed.
    { id: 'hp1', name: 'Eat a field ration', lvl: 1,  ticks: 5,  xp: 35,   produces: ['ration'] },
    { id: 'hp2', name: 'Simmer a camp stew', lvl: 5,  ticks: 6,  xp: 70,   produces: ['camp_stew'] },
    { id: 'hp3', name: "Hunter's feast",     lvl: 10, ticks: 7,  xp: 105,  produces: ['feast'] },
    { id: 'hp4', name: 'Royal banquet',      lvl: 20, ticks: 8,  xp: 200,  produces: ['banquet'] },
    { id: 'hp5', name: 'Dragon feast',       lvl: 35, ticks: 10, xp: 400,  produces: ['dragon_feast'] },
    { id: 'hp6', name: 'Feast of gods',      lvl: 50, ticks: 12, xp: 800,  produces: ['god_feast'] },
    { id: 'hp7', name: 'Divine banquet',     lvl: 70, ticks: 15, xp: 1600, produces: ['god_feast'] },
  ],
};

// highest method unlocked for a skill at a given level (for slot loot)
function highestMethod(skill, level) {
  const list = METHODS[skill];
  let best = list[0];
  for (const m of list) if (m.lvl <= level) best = m;
  return best;
}
// Slot loot = raw ingredients across ALL training methods for the skill (regardless
// of your level). Rationale: items persist across level loss (a demoted player keeps
// their high-tier ingredients and can re-use them when they re-level), so the slot
// loot pool should span the whole method chain too — a L1 player can still drop a
// rune, and a L99 player can still drop coal. Bigger pool, more variety, and every
// drop is a real ingredient for this skill's craft chain. Raw-kind only — slots
// never drop finished goods (you still have to process them yourself).
//  gathering skills (mining, fishing, woodcutting, …): what those methods PRODUCE
//  processing skills (smithing, cooking, firemaking, …): the raw INPUTS they consume.
// The `level` param is kept for API compatibility but no longer gates the pool.
function slotLootPool(skill, _level) {
  const ids = [];
  const seen = new Set();
  const push = id => { if (ITEMS[id] && ITEMS[id].kind === 'raw' && !seen.has(id)) { seen.add(id); ids.push(id); } };
  for (const m of (METHODS[skill] || [])) {
    for (const id of (m.produces || [])) push(id);
    for (const id of Object.keys(m.needs || {})) push(id);
  }
  return ids;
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
  let pay = state ? Math.max(0, Math.round(state.pot || 0)) : 0;
  if (pay > 0 && boostActive('b_pot')) pay *= 3; // POT SURGE (blessing): the whole pot pays ×3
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
   you're idle (see decayCombo): after a 3-tick grace the streak drops a flat −1 point per
   tick, measured continuously from the last tap. Keep tapping to hold the bonus.
   The XP bonus scales SLOWLY: every COMBO_BONUS_EVERY (50) tap-block is worth
   +COMBO_BONUS_PER (5%) XP on EVERY finished action, capped at COMBO_BONUS_MAX (30%):
   50 taps → +5% · 100 → +10% · … · 300+ → +30%. */
function comboBonus() {
  const n = state ? Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, state.combo || 0)) : 0;
  if (n < CONFIG.COMBO_MIN) return 0;
  const blocks = Math.floor(n / CONFIG.COMBO_BONUS_EVERY); // 50-tap blocks earned
  return Math.min(CONFIG.COMBO_BONUS_MAX, blocks * CONFIG.COMBO_BONUS_PER);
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
  state.comboLost = 0;          // a tap re-anchors the idle clock (decay restarts from here)
  state.comboLast = now;
  if (streakMilestoneAt(next)) streakMilestone(next); // “every 50 taps” haptic + sting + burst
  return next;
}
function resetCombo() {
  if (state) { state.combo = 0; state.comboLast = 0; state.comboLost = 0; }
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
/* Flat XP bonus paid every STREAK_HAPTIC_EVERY taps (50/100/150…). Only while a skill is
   actually being trained on the Train tab (train.skill) — a no-op in the headless sandbox. */
function grantStreakBonus(n) {
  if (!state || !CONFIG.STREAK_XP_BONUS) return 0;
  const sk = (typeof train !== 'undefined' && train && train.skill) ? train.skill : null;
  if (!sk || !state.skills[sk]) return 0;
  const amt = CONFIG.STREAK_XP_BONUS;
  addXP(sk, amt);
  try { if (typeof floatXP === 'function') floatXP(`+${fmt(amt)} XP · ${n} taps`, 'gain'); } catch (e) {}
  return amt;
}
/* “Every 50 taps” milestone: a firm haptic buzz (mobile), a rising sting (the pitch
   climbs the higher the multiple), a flat XP bonus, and a burst on the counter so the
   player FEELS the 50 / 100 / 150… marks land. No-ops everywhere that isn't a mobile browser. */
function streakMilestone(n) {
  vibrate([50, 40, 70, 40, 90]);
  try { grantStreakBonus(n); } catch (e) {}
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
/* How many combo points should have been lost after `idleMs` of no taps (pure, testable).
   Grace: NOTHING is lost within the first COMBO_DECAY_TICKS (3) ticks after the last tap
   (3 × TICK_MS = 1.8s). After the grace the streak drops a FLAT 1 point PER TICK — steady,
   no acceleration — so a stale chain can't become a lasting buff, while a freshly-tapped
   chain gets a full 3-tick breather. */
function comboIdleLoss(idleMs) {
  const TICK = CONFIG.TICK_MS;
  const graceTicks = CONFIG.COMBO_DECAY_TICKS;
  const graceMs = graceTicks * TICK;
  if (!(idleMs > graceMs)) return 0;
  return Math.max(0, Math.floor(idleMs / TICK) - graceTicks);
}
/* The combo ROLLS OFF while you're idle: 3-tick grace, then a FLAT −1 point per tick
   measured continuously from the LAST TAP (not re-anchored each interval, so the drain
   is a true steady 1/tick — never an instant drop). decayCombo() applies only the NEW
   loss since the last call (tracked in state.comboLost), so it is exact no matter how
   often the interval fires. Guarded so it is safe to call before renderComboMeter
   exists (sandbox / early load). */
function decayCombo() {
  if (!state || !state.combo) return;
  const idle = Date.now() - (state.comboLast || 0);
  const totalLost = comboIdleLoss(idle);
  if (totalLost <= 0) return;
  const already = state.comboLost || 0;
  const delta = totalLost - already;
  if (delta <= 0) return;
  state.combo = Math.max(0, state.combo - delta);
  state.comboLost = totalLost;
  if (state.combo <= 0) { state.comboLost = 0; state.comboLast = 0; } // faded out → fresh start on next tap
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
  if (typeof afkSpinsTick === 'function') afkSpinsTick(); // SPIN WHILE AWAY: banked spins fire while you're away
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
  statBump('crafts', (m.produces || []).length);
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
     WILD   = joker                            ← substitutes any face
     BONUS  = gift 🎁                          ← 3 on the line = BONUS ROUND (pinwheel) */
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
  { i: 'c_crown',      icon: '👑', name: 'Crown',      cls: 'crown' },
  { i: 'c_wild',       icon: '🃏', name: 'WILD',       cls: 'wild'  },
  { i: 'c_bonus',      icon: '🎁', name: 'BONUS',      cls: 'bonus' },
];
const WILD  = 'c_wild';
const SCAT  = 'c_bonus';     // the scatter / BONUS face (3+ anywhere → pinwheel)
const LOWS  = CLASSIC_SYMS.filter(s => s.cls === 'low');
const MIDS  = CLASSIC_SYMS.filter(s => s.cls === 'mid');
const HIGHS = CLASSIC_SYMS.filter(s => s.cls === 'high');
const CROWNS = CLASSIC_SYMS.filter(s => s.cls === 'crown');
const WILDS = CLASSIC_SYMS.filter(s => s.cls === 'wild');
const BONUSES = CLASSIC_SYMS.filter(s => s.cls === 'bonus');
// Legacy names kept working for tests / old references.
const REEL_SYMS = CLASSIC_SYMS;
const UNIVERSAL_SYMS = WILDS; // the WILD rides every machine
/* The BLESSING face — the roguelite trigger icon (✨). Deliberately NOT part of
   CLASSIC_SYMS: it can only ever land via the 1-in-250 trigger in rollResult,
   so the reels stay ONE learnable paytable and the face always reads as
   "something special just happened". Reel-only — never an item, never loot. */
const BLESS_SYM = { i: 'c_bless', icon: '✨', name: 'BLESSING', cls: 'bless' };
function symMeta(id) {
  const s = CLASSIC_SYMS.find(x => x.i === id);
  if (s) return s;
  return id === BLESS_SYM.i ? BLESS_SYM : null;
}
function symIcon(id) {
  const s = symMeta(id);
  if (s) return s.icon;
  if (ITEMS[id]) return ITEMS[id].icon;
  return '❓';
}
function symName(id) {
  const s = symMeta(id);
  if (s) return s.name;
  if (ITEMS[id]) return ITEMS[id].name;
  return id;
}
/* ================= REAL-SLOT CORE — roll the grid, then evaluate it =========
   The reels land symbols by REAL per-reel frequency (CONFIG.FREQ, indexed in
   CLASSIC_SYMS order). Every ACTIVE payline is read left-to-right: WILDs
   substitute, the run of the base face (or WILD) is counted, and a fixed
   per-line PAYTABLE pays. Multiple lines can pay on one spin and their pays
   are SUMMED. The scatter (🎁) is independent of lines — 3+ anywhere opens the
   pinwheel BONUS. The house edge comes from FREQUENCY, not a payout floor: most
   spins lose, and small wins can be less than the total bet (real-casino feel).
   ============================================================ */
const SYMBOL_FREQ = {};
const SYMBOL_CLASS = {};
(function buildSymbolTables() {
  const F = CONFIG.FREQ || [];
  for (let i = 0; i < CLASSIC_SYMS.length; i++) {
    SYMBOL_FREQ[CLASSIC_SYMS[i].i] = F[i] || 1;
    SYMBOL_CLASS[CLASSIC_SYMS[i].i] = CLASSIC_SYMS[i].cls;
  }
})();
const FREQ_TOTAL = CLASSIC_SYMS.reduce((s, x) => s + (SYMBOL_FREQ[x.i] || 1), 0);
// Weighted single-symbol roll (real per-reel frequency — the heart of the model).
function rollSymbol() {
  let r = Math.random() * FREQ_TOTAL;
  for (const s of CLASSIC_SYMS) { r -= (SYMBOL_FREQ[s.i] || 1); if (r < 0) return s.i; }
  return CLASSIC_SYMS[0].i;
}
// The 3×4 window: grid[row][reel] — row 0 top / 1 mid / 2 bottom, reel 0..3.
function rollGrid() {
  const g = [[], [], []];
  for (let r = 0; r < 3; r++) { const row = []; for (let c = 0; c < 4; c++) row.push(rollSymbol()); g[r] = row; }
  return g;
}
/* A random classic face id — for strip filler + init reel faces (the unified reel set). */
function randFace() {
  return CLASSIC_SYMS[Math.floor(Math.random() * CLASSIC_SYMS.length)].i;
}
/* Per-line payout in BET-PER-LINE units. base = first non-WILD (all-WILD →
   WILD). A scatter base pays 0 (it's the bonus trigger, not a line symbol).
   run = consecutive faces from the left that are base or WILD. Low fruits pay
   on 2/3/4-of; every other class pays on 3/4-of (4-of crown = the JACKPOT). */
function evaluateLine(grid, rows) {
  const seq = [grid[rows[0]][0], grid[rows[1]][1], grid[rows[2]][2], grid[rows[3]][3]];
  let base = null;
  for (const s of seq) { if (s !== WILD) { base = s; break; } }
  if (base === null) base = WILD;
  const cls = SYMBOL_CLASS[base];
  if (cls === 'bonus' || cls === 'bless') return { pay: 0, base, run: 0, faces: [] };
  let run = 0;
  for (let i = 0; i < seq.length; i++) { if (seq[i] === base || seq[i] === WILD) run++; else break; }
  const tbl = CONFIG.PAYTABLE[cls] || [0, 0];
  let pay = 0;
  if (cls === 'low') { if (run >= 2) pay = tbl[run - 2]; }
  else { if (run >= 3) pay = tbl[run - 3]; }
  // faces = the exact run that paid (base + any WILDs) — drives the "why it paid" note.
  return { pay, base, run, faces: pay > 0 ? seq.slice(0, run) : [] };
}
/* Active paylines = the FIRST `count` of PAYLINE_DEFS (index order starts with
   the middle/top/bottom straights). BLESSING TORNADO lights every line. */
function activeLinesFor(count) {
  if (typeof boostActive === 'function' && boostActive('b_tornado')) return PAYLINE_DEFS.slice();
  const N = PAYLINE_DEFS.length;
  const c = Math.max(1, Math.min(N, Math.round(count || 1)));
  return PAYLINE_DEFS.slice(0, c);
}
/* Evaluate a grid across the active lines: sum every paying line, count
   scatters ANYWHERE, and flag the pinwheel BONUS (3+ scatters). */
function evaluateGrid(grid, count) {
  const active = activeLinesFor(count);
  const linePays = [];
  let total = 0;
  const winLineIds = [];
  for (const ln of active) {
    const r = evaluateLine(grid, ln.rows);
    linePays.push({ id: ln.id, base: r.base, run: r.run, pay: r.pay, faces: r.faces });
    if (r.pay > 0) { total += r.pay; winLineIds.push(ln.id); }
  }
  let scatterCount = 0;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) if (grid[r][c] === SCAT) scatterCount++;
  const bonus = scatterCount >= (CONFIG.BONUS_TRIGGER || 3);
  return { linePays, total, scatterCount, bonus, winLineIds };
}
/* Tier naming for FX + the tier-targeted blessings (b_double / b_bloodline).
   Priority: BONUS (scatter) > JACKPOT (crown 4-of) > MEGA > MAJOR > MINOR >
   MINI > LOSS. A crown 3-of reads as MAJOR (pays 144); a crown 4-of is the
   JACKPOT (pays 720).
   NOTE: "MINI" is the INTERNAL name for a regular fruit win (low-fruit 3/4-of).
   Players see it as a plain "WIN" — it is NOT one of the named JACKPOT tiers
   (MINOR/MAJOR/MEGA/JACKPOT). Never rename the keys below: boostedPay(), the
   blessings and test.js all key off them. */
const TIER_RANK = { LOSS: 0, MINI: 1, MINOR: 2, MAJOR: 3, MEGA: 4, JACKPOT: 5 };
function tierForLine(base, run) {
  const cls = SYMBOL_CLASS[base];
  if (cls === 'crown') return run >= 4 ? 'JACKPOT' : 'MAJOR';
  if (cls === 'high' || cls === 'wild') return run >= 4 ? 'MEGA' : 'MAJOR';
  if (cls === 'mid') return 'MINOR';
  if (cls === 'low') return 'MINI';
  return 'LOSS';
}
function deriveOutcomeName(linePays, bonus) {
  if (bonus) return 'BONUS';
  let best = 'LOSS';
  for (const lp of linePays) {
    if (lp.pay <= 0) continue;
    const t = tierForLine(lp.base, lp.run);
    if (TIER_RANK[t] > TIER_RANK[best]) best = t;
  }
  return best;
}

/* ---------------- ZONES ---------------- */
// 23 skills × 99 = 2,277 max total level → breakpoints re-tiered to span the full range.
const ZONES = [
  { id: 'redbridge', name: 'Red Bridge', emoji: '🏘', min: 1,    max: 250,
    desc: 'Your starting slum. A grimy dockside where the first bets are small and the slots are forgiving. Base max bet 5,000 XP.' },
  { id: 'draynar',   name: 'Draynar',   emoji: '🏯', min: 251,  max: 600,
    desc: 'The trading district. Lantern-lit market halls, bigger fish, and nerves of steel. Base max bet 10,000 XP.' },
  { id: 'faladar',   name: 'Faladar',   emoji: '🏰', min: 601,  max: 1500,
    desc: 'The gilded keep. Gilded cages and gilded stakes. Base max bet 15,000 XP.' },
  { id: 'varrook',   name: 'Varrook',   emoji: '🌋', min: 1501, max: 2277,
    desc: 'The forbidden spire. Where legends go to ruin themselves at the biggest table in the realm. Base max bet 25,000 XP.' },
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
    coins: CONFIG.COIN_START,      // shop currency
    boosts: {},                    // boost id -> expiry timestamp (ms)
    boostLevel: {},                // boost id -> current level (1..maxLevel) for level-scaled boosts
    boostCooldown: {},             // boost id -> timestamp (ms) when the next ADD-TIME top-up is allowed (rate-limits "refresh at max")
    machine: 'classic',            // selected slot machine (classic | voltage | fortune)
    pot: CONFIG.POT_START,         // FORTUNE progressive pot (absolute XP)
    heat: 0,                       // win-streak heat 0..HEAT_MAX
    combo: 0,                      // fast-tap training streak 0..STREAK_HARD_MAX (heats up to INFERNO)
    comboLast: 0,                  // timestamp of the last combo tap
    comboLost: 0,                  // points already rolled off since the last tap (decay bookkeeping)
    lastSeen: Date.now(),          // offline-training anchor
    lastInput: Date.now(),         // last user input (AFK detection)
    afk: { on: false, skill: null, method: null, since: 0 }, // live AFK run (Train tab)
    trainSel: null,                // { skill, method } last training selection (for offline run)
    daily: { last: '', streak: 0 }, // daily bonus (streak): last = local YYYY-MM-DD, streak = consecutive days
    grind: { day: '', actions: 0, claimed: false }, // daily grind goal: actions completed today + claim flag
    autofast: false,              // AUTO FAST upgrade (yours until reset) — OWNED flag (spins CAN snap to the result)
    autofastOn: true,             // AUTO FAST toggle — flip fast-snap off/on; defaults ON (existing owners keep fast play)
    lifetime: {},                 // LIFETIME ZONE: zoneId -> true (that zone never re-locks — until reset)
    maxBetBonus: 0,             // MAX BET +5K: total personal max-bet bonus XP — PERSONAL (not a zone), survives level drops, wiped by a reset
    highestBaseEver: 0,         // highest zone BASE max-bet ever unlocked — PERSONAL, survives level drops (reset wipes it; keeps the ceiling after demotion)
    afkSpins: 0,                  // SPIN WHILE AWAY: banked AFK spins
    freeSpins: 0,                 // banked free slot spins (✨ Free Spin Storm blessing; cap FREE_SPIN_CAP)
    pets: {},                     // skill id -> true, when that skill's pet is discovered (each = +5% XP & loot)
    capes: {},                    // 99 MASTERY: skill id -> true, when that skill first hit level 99 (each = +1% winnings, XP locked at 99)
    blessUnlocks: {},             // ROGUELITE BLESSINGS: blessing id -> true, one-time shop unlocks that join the pool of 3
    stats: { spins: 0, wins: 0, losses: 0, biggestWin: 0, biggestLoss: 0, coinsEarned: 0, actionsTrained: 0, gambles: 0, gambleWins: 0, crafts: 0, totalWinnings: 0, xpGambled: 0,
            jackpots: { MINOR: 0, MAJOR: 0, MEGA: 0, JACKPOT: 0 } }, // lifetime jackpots landed, per tier (Help → Your Record)
    achievements: {},               // unlocked achievement id -> unlock timestamp
    ui: { gridCollapsed: null, haptics: true, shopCollapsed: {}, tutTrain: false, tutSlots: false, lowDetail: false },  // gridCollapsed null = decide at boot; haptics on by default; shopCollapsed: shop group id -> collapsed; tutTrain/tutSlots = first-run tutorials seen; lowDetail off by default (FX on) — an opt-in perf escape hatch
    legend: false,            // LEGEND mark: earned by resetting from an all-99 state; PERMANENT, drives the celestial machine skin
    legendPromptShown: false, // the all-99 "become a star" prompt has fired (once per crossing; reset to false after a wipe so a future all-99 re-triggers it)
  };
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return freshState();
    const s = JSON.parse(raw);
    const f = freshState();
    // merge defensively
    for (const k of SKILLS) if (s.skills && s.skills[k]) f.skills[k] = { xp: Math.max(0, s.skills[k].xp | 0) }; // no MAX_XP cap: a 99 skill's XP may sit above the threshold
    if (s.inv && typeof s.inv === 'object') f.inv = {};
    if (f.inv !== undefined && s.inv) for (const k of Object.keys(s.inv)) if (ITEMS[k]) f.inv[k] = Math.max(0, s.inv[k] | 0);
    if (ZONES.some(z => z.id === s.zone)) f.zone = s.zone;
    if (f.zone === 'bumbridge') f.zone = 'redbridge'; // migrate pre-rename saves
    if (SKILLS.includes(s.selectedSkill)) f.selectedSkill = s.selectedSkill;
    f.sound = s.sound !== false;
    // migrate legacy 4-skill saves: new skills default to 0 XP
    if (typeof s.coins === 'number' && isFinite(s.coins)) f.coins = Math.max(0, Math.round(s.coins));
    if (s.boosts && typeof s.boosts === 'object') {
      for (const [id, exp] of Object.entries(s.boosts)) if (typeof exp === 'number' && isFinite(exp)) f.boosts[id] = exp;
    }
    // boostLevel + boostCooldown are persisted so a maxed (L5) boost stays at L5 after a reload
    // (without this it read back as L1, re-opening a "keep buying to level up" top-up path).
    if (s.boostLevel && typeof s.boostLevel === 'object') {
      for (const [id, lv] of Object.entries(s.boostLevel)) {
        const b = CONFIG.BOOSTS.find(x => x.id === id);
        if (b && typeof lv === 'number' && isFinite(lv)) f.boostLevel[id] = Math.max(1, Math.min(boostMaxLevel(id), Math.round(lv)));
      }
    }
    if (s.boostCooldown && typeof s.boostCooldown === 'object') {
      for (const [id, t] of Object.entries(s.boostCooldown)) if (typeof t === 'number' && isFinite(t) && t > 0) f.boostCooldown[id] = t;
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
      // MUTATE freshState()'s skeleton in place (never reassign f.stats) so structural
      // keys like `jackpots` survive — reassigning used to drop them and throw inside
      // load()'s try/catch, silently discarding the ENTIRE save on every reload.
      f.stats.spins = n(s.stats.spins);
      f.stats.wins = n(s.stats.wins);
      f.stats.losses = n(s.stats.losses);
      f.stats.biggestWin = n(s.stats.biggestWin);
      f.stats.biggestLoss = n(s.stats.biggestLoss);
      f.stats.coinsEarned = n(s.stats.coinsEarned);
      f.stats.actionsTrained = n(s.stats.actionsTrained);
      f.stats.gambles = n(s.stats.gambles);
      f.stats.gambleWins = n(s.stats.gambleWins);
      f.stats.crafts = n(s.stats.crafts);
      f.stats.totalWinnings = n(s.stats.totalWinnings);
      f.stats.xpGambled = n(s.stats.xpGambled);
      // lifetime jackpots landed per tier — restore only known tiers (freshState provides the keys)
      if (s.stats.jackpots && typeof s.stats.jackpots === 'object') {
        for (const t of JACKPOT_TIERS) f.stats.jackpots[t.name] = n(s.stats.jackpots[t.name]);
      }
    }
    if (s.achievements && typeof s.achievements === 'object') {
      for (const [id, t] of Object.entries(s.achievements))
        if (ACHIEVEMENTS.some(a => a.id === id)) f.achievements[id] = (typeof t === 'number' && t > 0) ? t : 1;
    }
    f.autofast = s.autofast === true;
    f.autofastOn = (s.autofastOn !== false); // existing owners keep fast-snap ON by default
    if (s.lifetime && typeof s.lifetime === 'object') {
      for (const [z, v] of Object.entries(s.lifetime)) if (v === true && ZONES.some(x => x.id === z)) f.lifetime[z] = true;
    }
    // MAX BET is now PERSONAL (maxBetBonus + highestBaseEver), never tied to a zone.
    // New saves carry maxBetBonus directly; old saves carried a per-zone maxBonus map —
    // fold every zone's bonus into the single personal total so nothing is lost on load.
    f.maxBetBonus = 0;
    f.highestBaseEver = 0;
    if (typeof s.maxBetBonus === 'number' && isFinite(s.maxBetBonus) && s.maxBetBonus > 0) {
      f.maxBetBonus = Math.min(100000000, Math.round(s.maxBetBonus));
    } else if (s.maxBonus && typeof s.maxBonus === 'object') {
      for (const [z, v] of Object.entries(s.maxBonus))
        if (ZONES.some(x => x.id === z) && typeof v === 'number' && isFinite(v) && v >= 0) f.maxBetBonus += Math.min(10000000, Math.round(v));
    }
    if (typeof s.highestBaseEver === 'number' && isFinite(s.highestBaseEver) && s.highestBaseEver > 0) f.highestBaseEver = Math.round(s.highestBaseEver);
    if (typeof s.afkSpins === 'number' && isFinite(s.afkSpins) && s.afkSpins >= 0) f.afkSpins = Math.min(100000, Math.round(s.afkSpins));
    if (typeof s.freeSpins === 'number' && isFinite(s.freeSpins) && s.freeSpins >= 0) f.freeSpins = Math.min(CONFIG.FREE_SPIN_CAP, Math.round(s.freeSpins));
    if (s.pets && typeof s.pets === 'object') {
      for (const [sk, v] of Object.entries(s.pets)) if (SKILLS.includes(sk) && v === true) f.pets[sk] = true;
    }
    if (s.capes && typeof s.capes === 'object') {
      for (const [sk, v] of Object.entries(s.capes)) if (SKILLS.includes(sk) && v === true) f.capes[sk] = true;
    }
    if (s.blessUnlocks && typeof s.blessUnlocks === 'object') {
      for (const [id, v] of Object.entries(s.blessUnlocks))
        if (v === true && (CONFIG.ROGUE_BLESSINGS || []).some(b => b.id === id)) f.blessUnlocks[id] = true;
    }
    if (CONFIG.SLOT_MACHINES.some(m => m.id === s.machine)) f.machine = s.machine;
    if (typeof s.pot === 'number' && isFinite(s.pot)) f.pot = Math.max(CONFIG.POT_START, Math.min(CONFIG.POT_CAP, Math.round(s.pot)));
    if (typeof s.heat === 'number' && isFinite(s.heat)) f.heat = Math.max(0, Math.min(CONFIG.HEAT_MAX, Math.round(s.heat)));
    if (typeof s.combo === 'number' && isFinite(s.combo)) f.combo = Math.max(0, Math.min(CONFIG.STREAK_HARD_MAX, Math.round(s.combo)));
    if (typeof s.comboLast === 'number' && isFinite(s.comboLast)) f.comboLast = s.comboLast;
    if (typeof s.comboLost === 'number' && isFinite(s.comboLost)) f.comboLost = Math.max(0, s.comboLost);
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
    if (s.ui && typeof s.ui === 'object') {
      f.ui = {
        gridCollapsed: (typeof s.ui.gridCollapsed === 'boolean') ? s.ui.gridCollapsed : null,
        haptics: (s.ui.haptics === undefined) ? true : !!s.ui.haptics,
        shopCollapsed: (s.ui.shopCollapsed && typeof s.ui.shopCollapsed === 'object') ? s.ui.shopCollapsed : {},
        tutTrain: (s.ui.tutTrain === true),
        tutSlots: (s.ui.tutSlots === true),
        lowDetail: (s.ui.lowDetail === true),
      };
    }
    // LEGEND mark + auto-prompt flag: both persist across saves (the mark is a permanent
    // prestige marker, the flag stops the all-99 prompt re-firing). Default false.
    f.legend = s.legend === true;
    f.legendPromptShown = s.legendPromptShown === true;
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
function addItem(id, n = 1) {
  // PET BONUS (across the board): each pet owned adds +PET_BONUS loot, applied as an
  // expected-value bump (so a single item can still pop an extra, and big batches scale
  // cleanly). No pets owned (or PETS_ENABLED off) -> exactly n, unchanged.
  let final = n;
  if (n > 0 && CONFIG.PETS_ENABLED) {
    const frac = petLootFraction();
    if (frac > 0) {
      const exp = n * frac;
      const whole = Math.floor(exp);
      final += whole + (Math.random() < (exp - whole) ? 1 : 0);
    }
  }
  state.inv[id] = (state.inv[id] || 0) + final;
}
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
  let c = Math.round(n);
  if (c > 0 && boostActive('b_geyser')) c *= 4; // COIN GEYSER (blessing): every coin ×4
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
/* Lifetime JACKPOTS LANDED — increment the per-tier counter when a win's tier is one
   of the four jackpots (MINOR/MAJOR/MEGA/JACKPOT, from JACKPOT_TIERS). No-op for a
   plain MINI win or a BONUS round. Single source of truth for what counts as a jackpot. */
function bumpJackpot(name) {
  if (!state || !state.stats || !name) return;
  const tier = (JACKPOT_TIERS || []).find(t => t.name === name);
  if (!tier) return; // not a jackpot tier
  state.stats.jackpots = state.stats.jackpots || {};
  state.stats.jackpots[name] = (state.stats.jackpots[name] || 0) + 1;
}
/* ---------------- ACHIEVEMENTS (lifetime milestones, one-time 🪙 rewards) ----
   Four families — crafted items, bets placed, total winnings, total XP
   gambled — each with 5 milestones. Unlocking is permanent (survives a reset), idempotent, and
   pays a one-time coin reward the moment the threshold is crossed. */
const ACHIEVEMENTS = [
  // crafted items (produces dropped from Train / AFK / offline)
  { id: 'craft_1',    cat: 'crafts',   icon: '⚒️', name: 'First Craft',     desc: 'Craft your first item',        at: 1,     reward: 25 },
  { id: 'craft_10',   cat: 'crafts',   icon: '⚒️', name: 'Workbench',       desc: 'Craft 10 items',              at: 10,    reward: 50 },
  { id: 'craft_100',  cat: 'crafts',   icon: '🛠️', name: 'Artisan',         desc: 'Craft 100 items',             at: 100,   reward: 150 },
  { id: 'craft_1k',   cat: 'crafts',   icon: '🏭', name: 'Industrialist',   desc: 'Craft 1,000 items',           at: 1000,  reward: 500 },
  { id: 'craft_10k',  cat: 'crafts',   icon: '⚗️', name: 'Master of Craft', desc: 'Craft 10,000 items',          at: 10000, reward: 1500 },
  // bets placed (every spin is a bet)
  { id: 'bet_1',      cat: 'bets',     icon: '🎲', name: 'First Bet',       desc: 'Place your first spin',       at: 1,     reward: 25 },
  { id: 'bet_10',     cat: 'bets',     icon: '🎲', name: 'Committed',       desc: 'Place 10 spins',              at: 10,    reward: 50 },
  { id: 'bet_100',    cat: 'bets',     icon: '🎰', name: 'Regular',         desc: 'Place 100 spins',             at: 100,   reward: 150 },
  { id: 'bet_1k',     cat: 'bets',     icon: '🎰', name: 'High Roller',     desc: 'Place 1,000 spins',           at: 1000,  reward: 500 },
  { id: 'bet_10k',    cat: 'bets',     icon: '👑', name: 'Whale',           desc: 'Place 10,000 spins',          at: 10000, reward: 1500 },
  // total winnings (net XP profit, all sources incl. DOUBLE UP)
  { id: 'win_100',    cat: 'winnings', icon: '💰', name: 'First Payout',    desc: 'Win 100 XP profit',           at: 100,   reward: 25 },
  { id: 'win_1k',     cat: 'winnings', icon: '💰', name: 'In the Black',    desc: 'Win 1,000 XP profit',         at: 1000,  reward: 50 },
  { id: 'win_10k',    cat: 'winnings', icon: '💎', name: 'Fat Stack',       desc: 'Win 10,000 XP profit',        at: 10000, reward: 200 },
  { id: 'win_100k',   cat: 'winnings', icon: '💎', name: 'Gold Vein',       desc: 'Win 100,000 XP profit',       at: 100000, reward: 750 },
  { id: 'win_1m',     cat: 'winnings', icon: '🏆', name: 'Millionaire Mind', desc: 'Win 1,000,000 XP profit',    at: 1000000, reward: 2500 },
  // total XP gambled (every stake, win or lose)
  { id: 'gamble_100', cat: 'gambled',  icon: '🔥', name: 'Cold Feet',       desc: 'Stake 100 XP total',          at: 100,   reward: 25 },
  { id: 'gamble_1k',  cat: 'gambled',  icon: '🔥', name: 'Warmed Up',       desc: 'Stake 1,000 XP total',        at: 1000,  reward: 50 },
  { id: 'gamble_10k', cat: 'gambled',  icon: '⚔️', name: 'All-In Spirit',   desc: 'Stake 10,000 XP total',       at: 10000, reward: 200 },
  { id: 'gamble_100k',cat: 'gambled',  icon: '⚔️', name: 'Fearless',        desc: 'Stake 100,000 XP total',      at: 100000, reward: 750 },
  { id: 'gamble_1m',  cat: 'gambled',  icon: '☄️', name: 'Ride or Die',     desc: 'Stake 1,000,000 XP total',    at: 1000000, reward: 2500 },
];
const ACH_CATS = [
  { cat: 'crafts',   icon: '⚒️', label: 'CRAFTED ITEMS' },
  { cat: 'bets',     icon: '🎲', label: 'BETS PLACED' },
  { cat: 'winnings', icon: '💰', label: 'TOTAL WINNINGS' },
  { cat: 'gambled',  icon: '🔥', label: 'XP GAMBLED' },
];
function achValue(cat) {
  const s = (state && state.stats) ? state.stats : null;
  if (!s) return 0;
  if (cat === 'crafts') return s.crafts || 0;
  if (cat === 'bets') return s.spins || 0;
  if (cat === 'winnings') return s.totalWinnings || 0;
  if (cat === 'gambled') return s.xpGambled || 0;
  return 0;
}
/* Unlock every newly-earned achievement. Idempotent: once in the map it is
   never paid twice. Called after spins, training completions, DOUBLE UP and
   whenever the Help tab renders. */
function checkAchievements() {
  if (!state || !state.stats) return [];
  const newly = [];
  for (const a of ACHIEVEMENTS) {
    if (state.achievements[a.id]) continue;
    if (achValue(a.cat) >= a.at) {
      state.achievements[a.id] = Date.now();
      newly.push(a);
      addCoins(a.reward);
      if (typeof showToast === 'function') showToast('🏆 ' + a.name, `+${a.reward} 🪙 achievement reward`);
      try { confetti(34); } catch {}
      if (typeof vibrate === 'function') vibrate([40, 40, 80]);
    }
  }
  if (newly.length) scheduleSave();
  return newly;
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
    && g.win >= CONFIG.GAMBLE_MIN_NET
    && g.win <= CONFIG.GAMBLE_MAX_NET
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
/* ---- LEVEL-SCALED BOOSTS (L1 weakest → Lmax strongest) ----
   boostActive() = is the boost running at all (binary). The POWER of a boost is
   driven by its current LEVEL, ramping linearly: level 1 = 1/maxLevel of the
   full effect, level maxLevel = full effect. So every boost's old flat value is
   now its MAX-LEVEL value (e.g. XP Shield L5 still loses only 50% of the stake). */
function boostMaxLevel(id) {
  const b = CONFIG.BOOSTS.find(x => x.id === id);
  return (b && b.maxLevel) || 5;
}
function boostLevel(id) {
  if (!boostActive(id)) return 0;
  const lv = (state && state.boostLevel && state.boostLevel[id]) || 1;
  return Math.max(1, Math.min(boostMaxLevel(id), lv));
}
/* 0 when inactive; otherwise (level / maxLevel) — the linear power ramp. */
function boostFraction(id) {
  const lvl = boostLevel(id);
  if (lvl <= 0) return 0;
  return lvl / boostMaxLevel(id);
}
/* Price for a given level (1-based). L1 = the boost's base price; higher levels cost more. */
function boostPriceForLevel(id, level) {
  const b = CONFIG.BOOSTS.find(x => x.id === id);
  if (!b) return 0;
  const slope = CONFIG.BOOST_LEVEL_PRICE_SLOPE || 0.6;
  const lv = Math.max(1, level || 1);
  return Math.round(b.price * (1 + slope * (lv - 1)));
}
/* XP Shield: the fraction of a lost stake the player actually pays (1 = no shield).
   L1 = 10% of the stake, L5 (max) = 50% of the stake. */
function shieldLostFraction() {
  const f = boostFraction('protect');
  return f > 0 ? CONFIG.PROTECT_FRACTION * f : 1;
}
function buyBoost(id) {
  const b = CONFIG.BOOSTS.find(x => x.id === id);
  if (!b) return;
  const now = Date.now();
  const capMs = b.stackCap || b.dur;
  const maxLvl = b.maxLevel || 5;
  const active = boostActive(id);
  const curLvl = active ? boostLevel(id) : 0;
  // Fresh/expired → L1. Active below max → level up. At max level → ADD TIME (re-buy at max).
  const nextLvl = curLvl >= maxLvl ? maxLvl : Math.min(maxLvl, curLvl + 1);
  const isAddTime = active && curLvl >= maxLvl;

  // ADD-TIME TOP-UP COOLDOWN — the fix for "can keep buying at max". Once a max-level
  // boost's timer has been topped to its cap, the next top-up is locked for one ticket's
  // worth of time (b.dur). This stops the unlimited coin sink where a maxed boost could be
  // re-bought (and re-topped to the cap) every second. Building a boost UP to its cap
  // (leveling L1→Lmax, or the first top-ups) is NOT gated — only the refresh path is.
  if (isAddTime) {
    const cdUntil = (state.boostCooldown && state.boostCooldown[id]) || 0;
    if (now < cdUntil) {
      showToast('TOO SOON', `${b.name} top-up unlocks in ${fmtDur(cdUntil - now)}.`);
      audio.lose();
      return;
    }
  }

  // Hard cap: never charge for a ticket that can't add any time (already at/over cap).
  if (boostRemaining(id) >= capMs) {
    showToast('MAX REACHED', `${b.name} is already at its max time (${fmtDur(capMs)}).`);
    audio.lose();
    return;
  }

  const price = boostPriceForLevel(id, nextLvl);
  if ((state.coins || 0) < price) {
    showToast('NOT ENOUGH COINS', `Need ${fmt(price)} 🪙 for ${b.name} (L${nextLvl}).`);
    audio.lose();
    return;
  }
  state.coins -= price;
  state.boostLevel = state.boostLevel || {};
  state.boostLevel[id] = nextLvl;
  // STACK time: extend from the current expiry (or now if expired) by one ticket's dur,
  // but never past the boost's hard cap (measured from now).
  const base = Math.max(now, (state.boosts && state.boosts[id]) || 0);
  const capped = (base + b.dur) >= (now + capMs); // does this top-up land at the cap?
  state.boosts[id] = Math.min(base + b.dur, now + capMs);
  // Set the top-up cooldown ONLY when a max-level top-up reaches the cap (the "refresh at
  // max" action). Build-up top-ups that don't hit the cap don't set it, so stacking a
  // boost UP to its cap (e.g. 8× Night Shift) still works in one go.
  if (isAddTime && capped) {
    state.boostCooldown = state.boostCooldown || {};
    state.boostCooldown[id] = now + b.dur;
  }
  audio.big();
  confetti(30);
  save();
  renderCoins();
  renderShop();
  const remain = boostRemaining(id);
  const atCap = remain >= capMs;
  if (isAddTime) showToast('⏰ TIME ADDED', `${b.name} L${maxLvl} — ${fmtDur(remain)} active${atCap ? ' (maxed)' : ''}.`);
  else if (curLvl === 0) showToast('⚡ BOOST ACTIVE', `${b.name} L1/L${maxLvl} — ${fmtDur(remain)} active.`);
  else showToast(`⬆ LEVEL ${nextLvl}`, `${b.name} L${nextLvl}/L${maxLvl} — ${fmtDur(remain)} active.`);
}

/* Payout multiplier with every active effect applied — ONE place for the math so the
   BONUS, WIN and AFK branches all pay identically. basePay = the tier's pay
   (or the pinwheel side for BONUS rounds). name = tier name, for fever. */
function boostedPay(basePay, name, opts) {
  opts = opts || {};
  // HEAT applies to BASIC wins only (MINI/MINOR/MAJOR). MEGA, JACKPOT and the
  // BONUS pinwheel are heat-independent — the big prizes are stable, and the
  // (deliberately low-key) heat mechanic never shows on a jackpot. Pass {noHeat}
  // (the jackpot strip does) to read clean base values with no heat at all.
  const basic = (name === 'MINI' || name === 'MINOR' || name === 'MAJOR');
  let m = basePay * (basic && !opts.noHeat ? (1 + heatBonus()) : 1);
  if (boostLevel('payout')) m *= (1 + (CONFIG.PAYOUT_BONUS - 1) * boostFraction('payout')); // Fat Payouts: +25% at L5, scales by level
  // ✨ BLESSINGS (spin-triggered gifts) — each multiplies at its exact payoff path
  if (boostActive('b_payout')) m *= 1.5; // GOLDEN VEIN: every slot payout ×1.5
  if (boostActive('b_double') && (name === 'MINI' || name === 'MINOR' || name === 'MAJOR')) m *= 2; // DOUBLE DOOR
  if (boostActive('b_tornado')) m *= 2; // BLESSING TORNADO: every payout ×2
  if (boostActive('b_bloodline') && (name === 'MEGA' || name === 'JACKPOT')) m *= 4; // JACKPOT BLOODLINE
  m *= (1 + capeWinFraction()); // 99-CAPE BONUS: +1% more slot winnings per cape unlocked (no-op with 0 capes)
  if (boostLevel('luck')) m *= (1 + ((CONFIG.LUCK_PAYOUT_BUMP || 1.05) - 1) * boostFraction('luck')); // LUCKY CHARM: +5% at L5, scales by level
  return m;
}
/* Slot loot multiplier — Loot Doubler (temp boost) and the ✨ blessings combine multiplicatively. */
function lootMult() {
  let m = 1;
  if (boostLevel('loot')) m *= (1 + (CONFIG.LOOT_BONUS - 1) * boostFraction('loot')); // Loot Doubler: ×2 at L5, scales by level
  if (boostActive('b_loot')) m *= 3; // LOOT TEMPEST: slot loot ×3
  if (boostActive('b_tornado')) m *= 2; // BLESSING TORNADO: slot loot ×2
  return m;
}
/* ---------------- ROGUELITE BLESSINGS (the ✨ spin-triggered gift choice) ----
   The ✨ face lands ~1 spin in 250 (CONFIG.ROGUE_CHANCE) when no timed
   blessing is already active. The spin's own win/loss still settles exactly as
   rolled — the blessing is a GIFT drawn from the pool, never a payout, so the
   hidden house edge the tables were tuned for is untouched (EV-neutral).
   Pool = the 3 free UNCOMMON gifts + every RARE/EPIC/LEGENDARY gift the player
   has unlocked in the Shop (state.blessUnlocks — yours until reset). One blessing at a
   time: while any timed gift is active the trigger is suppressed. */
function blessPool() {
  const all = CONFIG.ROGUE_BLESSINGS || [];
  const pool = all.filter(b => b.free);
  for (const b of all) {
    if (b.free) continue;
    if (state && state.blessUnlocks && state.blessUnlocks[b.id]) pool.push(b);
  }
  return pool;
}
/* Tier rank — used to pin the BEST blessing into the middle slot (misclick safeguard). */
function blessTierRank(tier) {
  const r = { UNCOMMON: 1, RARE: 2, EPIC: 3, LEGENDARY: 4 };
  return r[tier] || 1;
}
function rollBlessChoices(n = 3) {
  // blessPool() returns a fresh array, so splicing from it never touches the config.
  const pool = blessPool();
  const target = Math.min(n, pool.length);
  if (target <= 0) return [];
  const picks = new Array(target);
  // MISCICK SAFEGUARD: when showing 3, the single highest-tier blessing in the pool is
  // pinned to the MIDDLE slot (index 1), so a stray tap lands on the best gift, not the worst.
  let midIdx = -1;
  if (target >= 3) {
    let bestPos = 0;
    for (let i = 1; i < pool.length; i++) {
      const a = blessTierRank(pool[i].tier), b = blessTierRank(pool[bestPos].tier);
      if (a > b || (a === b && (pool[i].price || 0) > (pool[bestPos].price || 0))) bestPos = i;
    }
    picks[1] = pool.splice(bestPos, 1)[0];
    midIdx = 1;
  }
  for (let i = 0; i < target; i++) {
    if (i === midIdx) continue;
    const idx = Math.floor(Math.random() * pool.length);
    picks[i] = pool.splice(idx, 1)[0];
  }
  return picks;
}
/* The currently active timed blessing (or null). Banked free spins are NOT an
   active timer — they don't suppress the trigger. */
function blessingActive() {
  for (const b of CONFIG.ROGUE_BLESSINGS || []) {
    if (b.bank) continue;
    if (boostActive(b.id)) return b;
  }
  return null;
}
function canRollBlessing() {
  if (!CONFIG.ROGUE_ENABLED) return false;
  if (typeof slots !== 'undefined' && slots && slots.demo) return false; // attract mode: no gifts for nobody
  return !blessingActive();
}
function applyBlessing(id) {
  const b = (CONFIG.ROGUE_BLESSINGS || []).find(x => x.id === id);
  if (!b || !state) return false;
  const now = Date.now();
  if (b.bank) { // FREE SPIN STORM — banked spins, not a timer (respects the shared cap)
    const cap = b.cap || CONFIG.FREE_SPIN_CAP;
    state.freeSpins = Math.min(cap, (state.freeSpins || 0) + b.bank);
  } else {
    state.boosts = state.boosts || {};
    state.boosts[id] = now + (b.dur || 0);
  }
  save();
  if (typeof renderBlessTimer === 'function') renderBlessTimer();
  return true;
}

/* STAR BLESSING TIMER — a live countdown pill at the top-right of the slot window
   (by the lamps). Shows the active timed blessing + time left. Hidden while no
   timed blessing is active. Kept current by the 1s tick and called immediately
   when a blessing is applied (applyBlessing). */
function renderBlessTimer() {
  const el = $('#buff-timer');
  if (!el) return;
  const head = el.closest ? el.closest('.machine-head') : null;
  const mach = typeof document !== 'undefined' && document.querySelector ? document.querySelector('#machine') : null;
  const b = (typeof blessingActive === 'function') ? blessingActive() : null;
  if (!b) {
    el.classList.add('hidden');
    if (head) head.classList.remove('has-buff');
    // BLESSING-ACTIVE PERIMETER (item 12) goes away with the buff
    if (mach) mach.classList.remove('bless-glow');
    return;
  }
  const ico = $('#bt-ico'), nm = $('#bt-name'), clk = $('#bt-clock');
  if (ico) ico.textContent = b.icon || '✨';
  if (nm) nm.textContent = b.name || 'Blessing';
  if (clk) clk.textContent = fmtDur(boostRemaining(b.id));
  el.title = (b.name || 'Active star blessing') + ' — tap to re-read';
  el.classList.remove('hidden');
  if (head) head.classList.add('has-buff');
  if (mach) mach.classList.add('bless-glow'); // blue lines run around the slot while it's active
}
/* TAP-TO-READ (item 11): the active blessing pill is tappable — a small popover
   re-reads the blessing's name + effect + time left, anchored over the slot window. */
let blessPopTimer = null;
function showBlessPop() {
  const b = (typeof blessingActive === 'function') ? blessingActive() : null;
  if (!b) return;
  const pop = $('#bless-pop');
  if (!pop) return;
  $('#bp-ico').textContent = b.icon || '✨';
  $('#bp-name').textContent = b.name || 'Blessing';
  $('#bp-desc').textContent = b.desc || '';
  $('#bp-time').textContent = `${fmtDur(boostRemaining(b.id))} LEFT`;
  const machine = $('#machine');
  if (machine && typeof window !== 'undefined') {
    const r = machine.getBoundingClientRect();
    const pw = pop.offsetWidth || 280;
    const left = Math.max(8, Math.min(window.innerWidth - pw - 8, (r.left + r.right) / 2 - pw / 2));
    pop.style.left = left + 'px';
    pop.style.top = Math.max(8, r.top + 40) + 'px';
  }
  pop.classList.remove('hidden');
  clearTimeout(blessPopTimer);
  blessPopTimer = setTimeout(hideBlessPop, 5000);
}
function hideBlessPop() {
  const pop = $('#bless-pop');
  if (pop) pop.classList.add('hidden');
  clearTimeout(blessPopTimer);
  blessPopTimer = null;
}
function buyBlessUnlock(id) {
  const b = (CONFIG.ROGUE_BLESSINGS || []).find(x => x.id === id);
  if (!b || b.free || !state) return;
  if (state.blessUnlocks && state.blessUnlocks[id]) {
    showToast('ALREADY IN POOL', `${b.name} is already part of your blessing pool.`);
    return;
  }
  if ((state.coins || 0) < b.price) {
    showToast('NOT ENOUGH COINS', `Need ${fmt(b.price)} 🪙 for ${b.name}.`);
    audio.lose();
    return;
  }
  state.coins -= b.price;
  state.blessUnlocks = state.blessUnlocks || {};
  state.blessUnlocks[id] = true;
  audio.big();
  confetti(50);
  save();
  renderCoins();
  renderShop();
  showToast('✨ BLESSING UNLOCKED', `${b.name} joins your blessing pool — it may show up in the ✨ 3-choice window (not every time).`);
}
/* AUTO-SELECT — a shop toggle (yours until reset). When ON, the ✨ 3-choice window resolves itself
   after a brief beat by auto-granting a random one of the 3 (a tap still works). */
function blessAutoOn() {
  return !!(state && state.blessAuto);
}
function toggleBlessAuto() {
  if (!state) return;
  state.blessAuto = !state.blessAuto;
  try { if (typeof audio !== 'undefined' && audio.click) audio.click(); } catch (e) {}
  showToast(state.blessAuto ? '✨ AUTO-SELECT ON' : '✨ AUTO-SELECT OFF',
            state.blessAuto ? 'Blessings now auto-pick a random gift for you.' : 'You choose each blessing by hand.');
  renderShop();
  scheduleSave();
}

/* ---------------- ROGUELITE BLESSING ROUND (the ✨ → pick ONE of 3) --------
   Opened by the ✨ trigger in spin(). The player picks ONE of 3 gifts drawn
   from blessPool(). Manual spins: no timer — the moment is the player's.
   Auto-spin: a 10 s countdown bar; when it empties the window closes
   (nothing granted) and the spins roll on. Resolves to the chosen blessing id,
   or null to skip / let it slip away. Idempotent: a late tap or the auto
   timer racing each other can only resolve the promise ONCE. */
let _bless = { resolve: null, timer: null, auto: false };
let _blessSel = null; // the card selected for TAP-TO-CONFIRM (item 13) — cleared every round
function blessTierClass(tier) { return 'bl-' + String(tier || 'UNCOMMON').toLowerCase(); }
function runBlessingRound() {
  const choices = rollBlessChoices(3);
  const auto = !!(typeof slots !== 'undefined' && slots && slots.auto);
  _bless = { resolve: null, timer: null, auto };
  _blessSel = null; // every round starts unselected (tap-to-confirm is fresh)
  // the 3 gift cards (tier-colored, tappable anywhere on the card)
  const holder = $('#bless-choices');
  if (holder) {
    holder.innerHTML = '';
    for (const b of choices) {
      const c = document.createElement('div');
      c.className = 'bl-choice ' + blessTierClass(b.tier);
      c.dataset.bless = b.id;
      c.setAttribute('role', 'button');
      /* .blc-slot holds BOTH the description and the confirm pill, and CSS swaps
         them in the SAME space (desc fades out, confirm fades in) — selecting a
         blessing never squishes the text or grows the card. */
      /* .blc-id is a FIXED-WIDTH block so the name never pushes the confirm pill
         around — every card's "TAP TO CONFIRM" starts at the same x and extends the
         same amount out, regardless of how long the blessing name is. */
      c.innerHTML = `
        <div class="blc-icon">${b.icon}</div>
        <div class="blc-id">
          <span class="blc-tier">${b.tier}</span>
          <div class="blc-name">${b.name}</div>
        </div>
        <div class="blc-slot"><div class="blc-desc">${b.desc}</div></div>`;
      holder.appendChild(c);
    }
  }
  const sub = $('#bl-sub');
  if (sub) sub.textContent = auto
    ? 'A blessing is rolling in — grab one before it slips away'
    : 'The reels blessed you — choose ONE gift';
  // the 10 s countdown bar (auto-spin only) drains linearly over the timeout
  const timerEl = $('#bl-timer'), fillEl = $('#bl-timer-fill');
  if (timerEl) {
    timerEl.classList.toggle('show', auto);
    if (fillEl) {
      fillEl.style.transition = 'none';
      fillEl.style.width = '100%';
      if (auto) {
        void fillEl.offsetHeight; // commit the 100% frame before animating to 0
        fillEl.style.transition = `width ${(CONFIG.ROGUE_PICK_TIMEOUT_MS / 1000).toFixed(2)}s linear`;
        fillEl.style.width = '0%';
      }
    }
  }
  const modal = $('#bless-modal');
  if (modal) modal.classList.remove('hidden');
  if (document.body) document.body.classList.add('bless-open');
  if (typeof audio !== 'undefined' && audio.blessOpen) audio.blessOpen();
  vibrate([30, 40, 60]);
  return new Promise((res) => {
    _bless.resolve = res;
    if (auto) {
      _bless.timer = setTimeout(() => finishBlessRound(null), CONFIG.ROGUE_PICK_TIMEOUT_MS);
    }
    if (blessAutoOn()) {
      // AUTO-SELECT: after a brief beat, auto-grant a random one of the 3 (a manual tap still
      // wins — finishBlessRound is idempotent, and this also supersedes the 10 s skip-timer).
      const pickId = choices[Math.floor(Math.random() * choices.length)].id;
      _bless.autoPick = setTimeout(() => { if (_bless.timer) clearTimeout(_bless.timer); finishBlessRound(pickId); }, 1200);
    }
  });
}
/* TAP-TO-CONFIRM (item 13): the FIRST tap on a card SELECTS it (glow + a
   "TAP TO CONFIRM" hint on that same card — no separate button). A SECOND tap on
   the same card grants it. Tapping a DIFFERENT card moves the selection there,
   so a stray first tap can never accidentally bank the wrong blessing. */
function pickBlessing(id) {
  if (!_bless.resolve) return;
  if (_blessSel === id) {
    // second tap on the same card = CONFIRM
    _blessSel = null;
    if (typeof audio !== 'undefined' && audio.blessPick) audio.blessPick();
    vibrate([20, 30, 50]);
    finishBlessRound(id);
    return;
  }
  // first tap = SELECT
  _blessSel = id;
  const holder = $('#bless-choices');
  if (holder) {
    holder.querySelectorAll('.bl-choice').forEach(x => {
      const on = x.dataset.bless === id;
      x.classList.toggle('bl-selected', on);
      let hint = x.querySelector('.blc-confirm');
      if (on && !hint) {
        hint = document.createElement('div');
        hint.className = 'blc-confirm';
        hint.textContent = 'TAP TO CONFIRM';
        // swap it into the SAME slot as the description (CSS hides the desc)
        const slot = x.querySelector('.blc-slot');
        (slot || x).appendChild(hint);
      }
    });
  }
  if (typeof audio !== 'undefined' && audio.tap) audio.tap();
  vibrate(12);
}
function finishBlessRound(id) {
  if (!_bless.resolve) return; // already settled (a tap / timer race) — ignore
  clearTimeout(_bless.timer); _bless.timer = null;
  _blessSel = null;
  if (_bless.autoPick) { clearTimeout(_bless.autoPick); _bless.autoPick = null; }
  const modal = $('#bless-modal');
  if (modal) modal.classList.add('hidden');
  if (document.body) document.body.classList.remove('bless-open');
  const res = _bless.resolve;
  _bless.resolve = null;
  res(id);
}

/* ---------------- UPGRADES (CONFIG.UPGRADES) — yours UNTIL RESET ----------------
   Coin sinks that last the whole run (a reset wipes them, like everything else):
     · AUTO FAST (1M)        — spins snap straight to the result
     · LIFETIME ZONE (10M)   — current zone can never re-lock (one per zone)
     · MAX BET +5K (1M)      — current zone's max bet +5,000 XP (stacks)
     · SPIN WHILE AWAY (500k)— bank 100 AFK spins (stacks)
   Zone-scoped purchases apply to the zone the player is currently entitled
   to (effectiveZone), so a demotion can never claw one back. */
/* AUTO FAST toggle — the upgrade is owned for the run (state.autofast), but the
   player can flip the fast-snap OFF to enjoy the full reel spin (and back on).
   Defaults ON. The spin path checks autofastActive(), never the raw flag. */
function autofastActive() {
  return !!(state && state.autofast && state.autofastOn !== false);
}
function toggleAutofast() {
  if (!state) return;
  if (!state.autofast) { showToast('NOT OWNED', 'Buy AUTO FAST in the Shop to enable it.'); return; }
  state.autofastOn = (state.autofastOn === false);
  showToast(state.autofastOn ? '⏩ AUTO FAST ON' : '🎰 AUTO FAST OFF',
            state.autofastOn ? 'Spins snap straight to the result.' : 'Full reel spins restored — take the tension back.');
  renderShop();
  scheduleSave();
}
function buyUpgrade(id) {
  const u = CONFIG.UPGRADES.find(x => x.id === id);
  if (!u || !state) return;
  const zo = effectiveZone();
  if (u.id === 'autofast') {
    if (state.autofast) { showToast('ALREADY OWNED', 'AUTO FAST is yours until you reset — you already have it.'); return; }
    if ((state.coins || 0) < u.price) { showToast('NOT ENOUGH COINS', `Need ${fmt(u.price)} 🪙 for AUTO FAST.`); return; }
    state.coins -= u.price;
    state.autofast = true;
    showToast('⏩ AUTO FAST', 'Every spin now snaps straight to the result. Yours until you reset.');
  } else if (u.id === 'lifetime') {
    if (state.lifetime && state.lifetime[zo.id]) { showToast('ALREADY SAFE', `${zo.name} is already lifetime-safe.`); return; }
    if ((state.coins || 0) < u.price) { showToast('NOT ENOUGH COINS', `Need ${fmt(u.price)} 🪙 for LIFETIME ${zo.name.toUpperCase()}.`); return; }
    state.coins -= u.price;
    state.lifetime = state.lifetime || {};
    state.lifetime[zo.id] = true;
    showToast('🛡 LIFETIME ZONE', `${zo.name} is locked in until you reset — its multipliers and max bet can never re-lock.`);
  } else if (u.id === 'maxbet') {
    if ((state.coins || 0) < u.price) { showToast('NOT ENOUGH COINS', `Need ${fmt(u.price)} 🪙 for MAX BET +5K.`); return; }
    state.coins -= u.price;
    state.maxBetBonus = (state.maxBetBonus || 0) + CONFIG.MAXBET_BONUS_STEP; // PERSONAL: stacks, survives level drops (reset wipes it), never zone-scoped
    showToast('💵 MAX BET RAISED', `Your personal max bet is now ${fmt(playerMaxBet())} XP — yours until you reset, in any zone.`);
  } else if (u.id === 'afkspins') {
    if ((state.coins || 0) < u.price) { showToast('NOT ENOUGH COINS', `Need ${fmt(u.price)} 🪙 for SPIN WHILE AWAY.`); return; }
    state.coins -= u.price;
    state.afkSpins = (state.afkSpins || 0) + CONFIG.AFK_SPINS_BATCH;
    showToast('🌀 SPINS BANKED', `${state.afkSpins} spins will fire while you're away.`);
  } else {
    return;
  }
  audio.big();
  confetti(46);
  save();
  renderCoins();
  if (typeof renderShop === 'function') renderShop();
  if (u.id === 'maxbet' || u.id === 'lifetime') {
    if (typeof renderSlots === 'function') renderSlots();
    if (typeof renderZones === 'function') renderZones();
  }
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
  // PET BONUS (across the board): every pet owned adds +PET_BONUS to this grant.
  // Applied centrally here so training, slot wins, AFK, offline and consumes all benefit.
  // No pets owned (or PETS_ENABLED off) -> exactly `amount`, so default behaviour is unchanged.
  const amt = (amount > 0 && CONFIG.PETS_ENABLED) ? Math.round(amount * (1 + petXpFraction())) : Math.round(amount);
  const before = state.skills[skill].xp;
  // A level-99 (maxed) skill's XP is UNBOUNDED on the way up — it climbs past the
  // 99 threshold (13,034,431) so you can keep farming it. The bottom is guarded
  // separately by removeXP's unconditional 99-floor. No top clamp: levelFromXP()
  // already clamps any xp >= MAX_XP to level 99.
  state.skills[skill].xp = Math.max(0, before + amt);
  const ups = levelUpCount(before, state.skills[skill].xp);
  if (ups > 0) onLevelUps(skill, levelFromXP(state.skills[skill].xp), ups);
  if (amount > 0) maybePetDrop(skill); // a PET_CHANCE chance per positive XP grant to discover this skill's pet
  scheduleSave();
  return ups;
}
function removeXP(skill, amount) {
  const before = state.skills[skill].xp;
  // 99-FLOOR (unconditional): a level-99 skill's XP can NEVER drop below the level-99
  // threshold (MAX_XP). It may have climbed above it; only the excess is at risk, and
  // the 99 line itself is protected. Non-99 skills keep the old behaviour (floor 0).
  // This is independent of cape ownership (a 99 skill always earns its cape anyway).
  const floor = (levelFromXP(before) >= 99) ? CONFIG.MAX_XP : 0;
  const after = Math.max(floor, before - Math.round(amount));
  state.skills[skill].xp = after;
  scheduleSave();
  return before - after; // actual XP removed (0 if the 99-floor absorbed the whole hit)
}
function onLevelUps(skill, newLvl, ups = 0) {
  const meta = SKILL_META[skill];
  showToast('LEVEL UP!', `${meta.name} → ${newLvl}`);
  confetti();
  audio.levelUp();
  vibrate([30, 40, 60]); // level-ups have a signature buzz
  // zone may have changed — auto-move only when THIS level-up newly unlocked a zone
  // (entitlement rose). If the player is staying in a lower zone they chose in the
  // zone menu, respect that choice and leave them there.
  const z = zoneForTotal(totalLevels());
  const zPrev = zoneForTotal(Math.max(1, totalLevels() - ups));
  const curIdx = ZONES.findIndex(x => x.id === state.zone);
  if (ZONES.indexOf(z) > ZONES.indexOf(zPrev) && ZONES.indexOf(z) > (curIdx < 0 ? -1 : curIdx)) state.zone = z.id;
  // 99 MASTERY — the first time this skill hits level 99, unlock its cape (big reward).
  if (CONFIG.CAPE_99_ENABLED && newLvl >= 99 && !ownsCape(skill)) unlockCape(skill);
  // LEGEND — the LAST skill crossing to 99 (all 23 maxed) offers the "become a star" prompt.
  checkLegendPrompt();
  renderAll();
}

/* ---------------- PETS — one per skill, +PET_BONUS XP & loot each, across the board ----------------
   Discovery is rolled centrally in addXP (every positive XP grant for that skill). The
   bonus is applied centrally in addXP (XP) and addItem (loot) so it covers training,
   slots, AFK, offline and consumes automatically. All three are no-ops when PETS_ENABLED
   is off or no pet is owned, so the deterministic core tests stay exact. */
function petCount() { return (state && state.pets) ? Object.keys(state.pets).length : 0; }
function petXpFraction() { return CONFIG.PETS_ENABLED ? petCount() * CONFIG.PET_BONUS : 0; }
function petLootFraction() { return CONFIG.PETS_ENABLED ? petCount() * CONFIG.PET_BONUS : 0; }
function ownsPet(skill) { return !!(state && state.pets && state.pets[skill]); }

/* 99 MASTERY (the "big reward"): the first time a skill hits level 99 it earns a
   CAPE. Each cape (a) locks that skill's XP at 99 — slot losses can't take it below,
   and (b) adds +CAPE_WIN_BONUS_PER more slot winnings. Yours until reset, up to 23 capes. */
function capeCount() { return (state && state.capes) ? Object.keys(state.capes).length : 0; }
function ownsCape(skill) { return !!(state && state.capes && state.capes[skill]); }
function capeWinFraction() { return (CONFIG.CAPE_99_ENABLED && state && state.capes) ? capeCount() * CONFIG.CAPE_WIN_BONUS_PER : 0; }
/* Roll the discovery chance for a skill's pet. No-op when the feature is disabled, the
   pet is already owned, or the roll misses. Once owned it is yours until reset. */
function maybePetDrop(skill) {
  if (!CONFIG.PETS_ENABLED) return;
  if (!state || !state.pets) return;
  if (!PETS[skill] || ownsPet(skill)) return;
  const chance = CONFIG.PET_CHANCE; // base 0.1% per XP grant (the Paw Trail relic multiplier was removed)
  if (Math.random() >= chance) return;
  state.pets[skill] = true;
  celebratePet(skill);
}

/* PET CONFETTI — a DIFFERENT kind of confetti than jackpots: the pet's own face,
   paw prints and sparkles drift down with a swaying fall (vs the square cf pieces
   and the 🪙 coin rain). The pet literally rains its own icon down the screen. */
function petConfetti(pet) {
  if (!fxEnabled()) return; // low-detail: skip the pet icon rain
  const box = $('#confetti');
  if (!box || !pet) return;
  const faces = [pet.icon, '🐾', pet.icon, '✨', '🐾', '💛', pet.icon, '✨'];
  for (let i = 0; i < 48; i++) {
    const p = document.createElement('div');
    p.className = 'pet-piece';
    p.textContent = faces[i % faces.length];
    p.style.left = Math.random() * 100 + 'vw';
    p.style.fontSize = (15 + Math.random() * 19) + 'px';
    p.style.animationDuration = (1.9 + Math.random() * 1.9) + 's';
    p.style.animationDelay = (Math.random() * .8) + 's';
    box.appendChild(p);
    setTimeout(() => p.remove(), 4600);
  }
}
/* PET BANNER — a big centered “PET DISCOVERED” card: the rarest moment in the game
   gets its own moment. Non-blocking (pointer-events off, auto-dismiss after 4.6s)
   so it can never trap a spin or a training tap. */
function petBanner(skill) {
  const b = $('#pet-banner');
  if (!b) return;
  const pet = PETS[skill];
  if (!pet) return;
  const pct = Math.round(CONFIG.PET_BONUS * 100);
  const icon = b.querySelector('.pb-icon');
  const name = b.querySelector('.pb-name');
  const sk = b.querySelector('.pb-skill');
  const bonus = b.querySelector('.pb-bonus');
  if (icon) icon.textContent = pet.icon;
  if (name) name.textContent = pet.name;
  if (sk) sk.textContent = (SKILL_META[skill] ? SKILL_META[skill].name : skill) + ' companion';
  if (bonus) bonus.textContent = `+${pct}% XP & loot — yours until you reset`;
  b.classList.remove('hidden');
  if (b.offsetWidth !== undefined) void b.offsetWidth; // restart the transition
  b.classList.add('show');
  clearTimeout(petBanner._t);
  petBanner._t = setTimeout(() => {
    b.classList.remove('show');
    setTimeout(() => b.classList.add('hidden'), 700);
  }, 4600);
}
/* A pet found is a rare, huge moment — celebrate it like a jackpot. */
function celebratePet(skill) {
  const pet = PETS[skill];
  if (!pet) return;
  // Its own moment: the pet's own-face confetti + the big PET DISCOVERED banner
  // (the banner replaces the small toast — same info, much bigger moment).
  petConfetti(pet);
  petBanner(skill);
  if (typeof audio !== 'undefined' && audio && audio.pet) audio.pet();
  else if (typeof audio !== 'undefined' && audio && audio.jackpot) audio.jackpot();
  screenFlash('#3ddc84');
  vibrate([80, 60, 120, 60, 220]);
  renderPets();
  const cell = document.querySelector(`.pet-cell[data-skill="${skill}"]`);
  if (cell) { cell.classList.add('just-found'); setTimeout(() => cell.classList.remove('just-found'), 1800); }
  scheduleSave();
}

/* ---------------- 99 MASTERY — the cape (big reward for maxing a skill) ---------
   unlockCape() is the single entry point: it stamps the cape, pays the one-time
   bounty, celebrates (unless quiet), and re-renders. Idempotent — once owned it's a
   no-op, so it's safe to call from the level-up hook, migration, or a test. */
function unlockCape(skill, quiet) {
  if (!CONFIG.CAPE_99_ENABLED) return null;
  if (!state || !state.capes) return null;
  if (ownsCape(skill)) return null;                    // already mastered
  if (levelFromXP(state.skills[skill].xp) < 99) return null; // not maxed (safety)
  state.capes[skill] = true;
  const bounty = CONFIG.CAPE_99_BOUNTY || 0;
  if (bounty > 0) addCoins(bounty);                    // the one-time "big reward" coin bounty
  if (!quiet) celebrate99(skill, bounty);
  renderCapes();
  if (typeof renderShop === 'function') renderShop();  // keep the slots cape-bonus readout fresh
  scheduleSave();
  return { skill, bounty, capes: capeCount() };
}
/* The big moment — bigger than a jackpot: this is mastery. */
function celebrate99(skill, bounty) {
  master99Banner(skill, bounty || 0);
  confetti(240);
  if (typeof coinRain === 'function') coinRain(46);
  if (typeof particleBurst === 'function') { particleBurst(64, '#ffd97a'); particleBurst(40, '#f5c542'); }
  if (typeof reelFlash === 'function') reelFlash();
  screenFlash('#f5c542');
  if (typeof audio !== 'undefined' && audio && audio.master99) audio.master99();
  else if (typeof audio !== 'undefined' && audio && audio.jackpot) audio.jackpot();
  vibrate([90, 70, 160, 70, 200, 70, 380]);            // the whole device does a victory roll
}
/* MASTER 99 banner — a big centered card for the rarest achievement in the game.
   Non-blocking (pointer-events off), auto-dismisses in ~5.2s. */
function master99Banner(skill, bounty) {
  const b = $('#master99-banner');
  if (!b) return;
  const meta = SKILL_META[skill] || { name: skill, icon: '🧣' };
  const capes = capeCount();
  const bonusPct = Math.round(capes * CONFIG.CAPE_WIN_BONUS_PER * 100);
  const icon = b.querySelector('.m99-icon');
  const name = b.querySelector('.m99-name');
  const bonus = b.querySelector('.m99-bonus');
  const pay = b.querySelector('.m99-bounty');
  if (icon) icon.textContent = meta.icon;
  if (name) name.textContent = meta.name + ' · MASTER 99';
  if (bonus) bonus.textContent = `Cape earned — +${bonusPct}% slot winnings (${capes}/${SKILLS.length})`;
  if (pay) pay.textContent = `+${fmt(bounty)} 🪙 mastery bounty · XP locked at 99`;
  b.classList.remove('hidden');
  if (b.offsetWidth !== undefined) void b.offsetWidth; // restart the transition
  b.classList.add('show');
  clearTimeout(master99Banner._t);
  master99Banner._t = setTimeout(() => {
    b.classList.remove('show');
    setTimeout(() => b.classList.add('hidden'), 700);
  }, 5200);
}
/* Catch-up: if a player maxed a skill BEFORE the cape existed, grant its cape quietly
   on first load (idempotent — already-owned capes are skipped). */
function migrateCapes() {
  if (!CONFIG.CAPE_99_ENABLED) return;
  if (!state || !state.capes) return;
  for (const sk of SKILLS) {
    if (levelFromXP(state.skills[sk].xp) >= 99 && !ownsCape(sk)) {
      state.capes[sk] = true;
      if (CONFIG.CAPE_99_BOUNTY > 0) addCoins(CONFIG.CAPE_99_BOUNTY);
    }
  }
  renderCapes();
}

/* ---------------- LEGEND / PRESTIGE RESET — the endgame ----------------
   Reach 99 in EVERY skill -> you're offered the chance to "become a star". Resetting
   is a TOTAL, permanent wipe: skills, pack, coins, shop unlocks (autofast/lifetime/
   max-bet/AFK spins/blessings), pets, capes and boosts all go. What survives is the
   "lifetime progression" layer: state.stats (lifetime counters), state.achievements,
   and the LEGEND mark itself. The mark is permanent — once earned it drives the
   celestial, non-gold machine skin and is never lost, even across future resets.
   Absolute: the old save is overwritten, there is no undo or backup. */
function allSkillsMaxed() {
  if (!state) return false;
  return SKILLS.every(sk => levelFromXP(state.skills[sk].xp) >= 99);
}
/* Fire the all-99 "become a star" prompt exactly once per crossing. Gated on
   LEGEND_ENABLED (test control) but the Help-tab reset button is always available. */
function checkLegendPrompt() {
  if (!CONFIG.LEGEND_ENABLED) return;
  if (!state || state.legendPromptShown) return;
  if (!allSkillsMaxed()) return;
  state.legendPromptShown = true; // set BEFORE showing so a reload doesn't re-fire it
  scheduleSave();
  showLegendPrompt();
}
function showLegendPrompt() {
  const m = $('#legend-modal');
  if (!m) return;
  m.classList.remove('hidden');
  if (m.offsetWidth !== undefined) void m.offsetWidth; // force reflow so the entrance plays
  m.classList.add('show');
}
function dismissLegendPrompt() {
  const m = $('#legend-modal');
  if (!m) return;
  m.classList.remove('show');
  setTimeout(() => m.classList.add('hidden'), 320);
}
/* Help-tab reset: open the double-confirm modal with the contextual second message. */
function openResetConfirm() {
  const m = $('#reset-modal');
  if (!m) return;
  const msg = $('#rs-msg');
  if (msg) msg.textContent = allSkillsMaxed()
    ? 'You are 99 in every skill — a true legend. Have you reconsidered?'
    : 'Why stop now? You never truly quit, you just take breaks.';
  m.classList.remove('hidden');
  if (m.offsetWidth !== undefined) void m.offsetWidth;
  m.classList.add('show');
}
function closeResetConfirm() {
  const m = $('#reset-modal');
  if (!m) return;
  m.classList.remove('show');
  setTimeout(() => m.classList.add('hidden'), 320);
}
/* THE RESET — a total, irreversible wipe. Keep only the lifetime-progression layer. */
function doReset() {
  if (!state) return;
  const earned = allSkillsMaxed(); // was this a post-all-99 (legend) reset?
  const keepStats = state.stats ? JSON.parse(JSON.stringify(state.stats)) : null;
  const keepAch = state.achievements && Object.keys(state.achievements).length
    ? JSON.parse(JSON.stringify(state.achievements)) : null;
  const keepLegend = !!state.legend || earned; // the prestige mark, once earned, is forever
  // TOTAL WIPE — rebuild from scratch (the old save is overwritten below: no going back).
  state = freshState();
  if (keepStats) Object.assign(state.stats, keepStats);
  if (keepAch) Object.assign(state.achievements, keepAch);
  state.legend = keepLegend;
  state.legendPromptShown = false; // a future all-99 (next run) re-triggers the prompt
  // Reset the live engine (these runtime globals live outside `state`): a clean slate.
  slots.lines = 5; slots.betPerLine = 10; slots.spinning = false; slots.auto = false;
  slots.gamble = { active: false, win: 0, streak: 0, flipping: false };
  train.skill = null; train.selectedMethod = null; train.progress = 0;
  // Absolute: destroy the old save, then persist the fresh one.
  try { localStorage.removeItem(SAVE_KEY); } catch {}
  save(false);
  renderAll(); // re-skins the machine (legend) + every tab
  celebrateLegend(earned);
}
/* A legend is a bigger moment than any jackpot: the whole run is reborn. */
function celebrateLegend(earned) {
  confetti(260);
  if (typeof coinRain === 'function') coinRain(44);
  screenFlash(CONFIG.LEGEND_ACCENT || '#8f7bff');
  if (typeof audio !== 'undefined' && audio && audio.master99) audio.master99();
  else if (typeof audio !== 'undefined' && audio && audio.jackpot) audio.jackpot();
  vibrate([80, 60, 140, 60, 220, 60, 320]);
  showToast('A NEW LEGEND IS BORN', earned ? 'Your machine now shines amongst the stars ✦' : 'A fresh start — the stars are waiting');
}
/* COLLECTED PETS board (Pack tab). One cell per skill: owned pets glow green and show
   UNLOCKED; locked ones show how to earn them. The summary line reads the running total
   bonus. Lives in the core slice so celebratePet() can call it in every context. */
function renderPets() {
  const grid = $('#pet-grid');
  if (!grid) return;
  const owned = petCount();
  const bonusPct = Math.round(petXpFraction() * 100);
  const sum = $('#pet-summary');
  if (sum) sum.textContent = `${owned}/${SKILLS.length} collected · +${bonusPct}% XP & loot across the board`;
  grid.innerHTML = '';
  for (const sk of SKILLS) {
    const pet = PETS[sk];
    if (!pet) continue;
    const has = ownsPet(sk);
    const cell = document.createElement('div');
    cell.className = 'pet-cell ' + (has ? 'owned' : 'locked');
    cell.dataset.skill = sk;
    cell.innerHTML = `
      <span class="pet-ico">${pet.icon}</span>
      <span class="pet-name">${pet.name}</span>
      <span class="pet-tag">${SKILL_META[sk].name}${has ? ' · UNLOCKED' : ''}</span>`;
    cell.title = has
      ? `${pet.name} is with you — +${Math.round(CONFIG.PET_BONUS * 100)}% XP & loot on every action.`
      : `Gain ${SKILL_META[sk].name} XP to discover ${pet.name} (0.1% per XP grant).`;
    grid.appendChild(cell);
  }
}
/* MASTERED CAPE board (Pack tab). One cell per skill: owned capes glow gold and show
   MASTERED; locked ones show the goal (Lv 99). The summary reads the running +winnings
   total and the XP-lock note. Mirrors renderPets(). */
function renderCapes() {
  const grid = $('#cape-grid');
  if (!grid) return;
  const owned = capeCount();
  const bonusPct = Math.round(capeWinFraction() * 100);
  const sum = $('#cape-summary');
  if (sum) sum.textContent = `${owned}/${SKILLS.length} mastered · +${bonusPct}% slot winnings · 99 XP locked`;
  grid.innerHTML = '';
  for (const sk of SKILLS) {
    const meta = SKILL_META[sk];
    const has = ownsCape(sk);
    const cell = document.createElement('div');
    cell.className = 'cape-cell ' + (has ? 'owned' : 'locked');
    cell.dataset.skill = sk;
    cell.innerHTML = `
      <span class="cape-ico">🧣</span>
      <span class="cape-name">${meta.name}</span>
      <span class="cape-tag">${has ? 'MASTERED' : 'Lv 99'}`;
    cell.title = has
      ? `${meta.name} cape — its XP is locked at 99 and it adds +${Math.round(CONFIG.CAPE_WIN_BONUS_PER * 100)}% to slot winnings.`
      : `Reach level 99 in ${meta.name} to earn its cape.`;
    grid.appendChild(cell);
  }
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
  master99() { // MASTERY — the biggest sting in the game: a full fanfare + held shimmering chord
    [392, 523, 659, 784, 1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, .3, 'sine', .13, .09 * i));
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, .55, 'triangle', .06, .85 + i * .05)); // orchestral layer
    this.tone(2637, 1.1, 'sine', .07, .95); // the held top note
    for (let i = 0; i < 8; i++) this.tone(1600 + Math.random() * 1400, .05, 'square', .03, 1.0 + i * .05); // coin scatter
  },
  pet() { // a companion joins — a playful rising major arpeggio + two soft high sparkles
    [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone(f, .2, 'triangle', .1, i * .075));
    this.tone(2093, .5, 'sine', .07, .5);
    this.tone(2637, .45, 'sine', .05, .62);
  },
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
  /* --- BONUS ROUND (3 gifts → the pinwheel) --- */
  bonusTrigger() { // the 3rd gift lands — a rising "oh" sweep before the round opens
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, .32, 'sine', .12, .07 * i));
    this.tone(1568, .7, 'sine', .1, .42);
    this.tone(2093, .5, 'triangle', .06, .55);
  },
  wheelSpin() { // the pinwheel whooshes
    if (!state.sound) return;
    this.ensure(); if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.9);
    o.frequency.exponentialRampToValueAtTime(330, t + 1.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + 1.75);
  },
  wheelLand() { [880, 1174, 1568].forEach((f, i) => this.tone(f, .16, 'triangle', .13, i * .07)); this.tone(2093, .5, 'sine', .1, .22); },
  bonusWin() { // the round pays — the biggest sting in the game
    [523, 659, 784, 1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, .34, 'sine', .14, .085 * i));
    [659, 784, 1046, 1318].forEach((f, i) => this.tone(f, .6, 'triangle', .07, .65 + i * .07));
    for (let i = 0; i < 10; i++) this.tone(1500 + Math.random() * 1200, .06, 'square', .04, .8 + i * .05); // coin scatter
  },
  claim() { [660, 880, 1100, 1320, 1760].forEach((f, i) => this.tone(f, .09, 'square', .055, i * .05)); },
  combo(n) { this.tone(480 + Math.min(10, n) * 55, .06, 'square', .07); },
  streakMilestone(n) { // “every 50 taps” — an ascending 4-note sting + high ping, pitch climbs with the multiple
    const k = Math.min(8, Math.max(1, Math.round((n || 0) / CONFIG.STREAK_HAPTIC_EVERY)));
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f * (1 + k * 0.05), .11, 'triangle', .09, i * .06));
    this.tone(1318 + k * 90, .2, 'sine', .1, .24);
  },
  /* --- BLESSING (the ✨ roguelite gift moment) --- */
  blessOpen() { // the ✨ lands — a rising "oh, that's special" shimmer with a soft chime wash
    [523, 659, 784, 1046, 1318, 1760, 2093].forEach((f, i) => this.tone(f, .3, 'sine', .1, .06 * i));
    [784, 1046, 1318].forEach((f, i) => this.tone(f, .5, 'triangle', .05, .2 + i * .05));
    for (let i = 0; i < 8; i++) this.tone(1800 + Math.random() * 1400, .05, 'sine', .03, .35 + i * .04); // sparkle scatter
    this.tone(2637, .7, 'sine', .07, .48);
  },
  blessPick() { // the player grabs a gift — a bright, resolving bell
    [659, 880, 1174, 1568].forEach((f, i) => this.tone(f, .16, 'sine', .12, .06 * i));
    this.tone(2093, .3, 'sine', .1, .26);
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
  // AFK → fast-gear handover: "tap anywhere to take control" is literal now.
  // When the player taps back in, the away engine's PARTIAL action is carried
  // into the manual engine so the progress ring doesn't visibly restart —
  // the tap genuinely continues (and then speeds up) the same action.
  if (state && state.afk && state.afk.on && (state.afk.prog || 0) > 0 &&
      train.skill === state.afk.skill && train.selectedMethod === state.afk.method) {
    train.progress = state.afk.prog;
    state.afk.prog = 0; // the fast gear now owns this action — no double count
    if (currentTab === 'train') {
      const m = trainMethod();
      if (m && typeof updateRing === 'function') updateRing(train.progress, effTicks(m));
    }
  }
}
/* Haptics (mobile): the phone itself talks to the player. No-op where unsupported. */
function vibrate(pattern) {
  if (state && state.ui && state.ui.haptics === false) return; // haptics toggled off
  try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(pattern); } catch {}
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
/* LOW DETAIL MODE (Help tab): when the player opts in for a weak device, the
   graphic-heavy spawners no-op so no DOM nodes / GPU passes are created at all.
   Off by default — the addictive FX stay on for everyone else. */
function fxEnabled() {
  return !(state && state.ui && state.ui.lowDetail === true);
}
function confetti(n = 60) {
  if (!fxEnabled()) return; // low-detail: skip the whole particle shower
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
/* Fly-away reward above the training button (Train tab). Spawns the "+X XP"
   line centered just above the tap button, then a smaller coin line trailing
   behind it a beat later — reads as the reward lifting off the action. */
function floatXPAtButton(text, cls, coins) {
  const wrap = $('#action-wrap') || $('#btn-action');
  let x = window.innerWidth / 2, y = window.innerHeight / 2;
  if (wrap && wrap.getBoundingClientRect) {
    const r = wrap.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + 6;
  }
  const el = document.createElement('div');
  el.className = 'float-xp float-train ' + cls;
  el.textContent = text;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1400);
  if (coins > 0) {
    const c = document.createElement('div');
    c.className = 'float-xp float-train-coin gain';
    c.textContent = `+${fmt(coins)} 🪙`;
    c.style.left = (x + 26) + 'px';
    c.style.top = (y + 4) + 'px';
    c.style.animationDelay = '0.12s';
    c.style.opacity = '0';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 1600);
  }
}
/* Radial particle burst — gold sparks for MEGA/JACKPOT, green for claims */
function particleBurst(n = 28, color = '#ffd97a') {
  if (!fxEnabled()) return; // low-detail: skip the radial spark burst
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
/* WIN CELLS — after a win, the paying faces glow gold on the reels. The winning
   combo sits on its line's row per reel: strip index STRIP_RANDOM_CELLS−1 + row
   (17 = top, 18 = middle, 19 = bottom). */
function markWinCells(lineId, dim) {
  const line = PAYLINE_DEFS.find(l => l.id === lineId) || PAYLINE_DEFS[0];
  $$('.reel-strip .sym.win-cell').forEach(el => el.classList.remove('win-cell', 'near'));
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    if (!el || !el.children) continue;
    const cell = el.children[CONFIG.STRIP_RANDOM_CELLS - 1 + line.rows[r]];
    if (cell) { cell.classList.add('win-cell'); if (dim) cell.classList.add('near'); }
  }
  // The reel-frame win glow is a WIN-only flourish — a near-miss never earns it.
  const m = $('#machine');
  if (m && m.classList && !dim) { m.classList.add('winning'); setTimeout(() => m.classList.remove('winning'), 2800); }
}
function clearWinCells() {
  $$('.reel-strip .sym.win-cell').forEach(el => el.classList.remove('win-cell'));
  $$('.reel-strip .sym.near').forEach(el => el.classList.remove('near'));
}
/* WHY-IT-PAID highlight: instead of glowing the WHOLE line, only the faces that
   actually made the combo (base + any WILDs) light gold; the remaining faces on
   the paying lines dim to grey. A player can now SEE why a "joker cherry hat bell"
   spin paid — the two left faces glow, the rest go grey. Processes every paying
   line at once so multi-line wins all highlight correctly. */
function highlightWinCells(linePays) {
  const paying = new Set(); // "reel,row" keys that are part of a paying run
  const onLine = new Set(); // "reel,row" keys sitting on a paying line (to dim the rest)
  for (const lp of (linePays || [])) {
    if ((lp.pay || 0) <= 0) continue;
    const line = PAYLINE_DEFS.find(l => l.id === lp.id);
    if (!line) continue;
    for (let r = 0; r < 4; r++) onLine.add(r + ',' + line.rows[r]);
    for (let r = 0; r < lp.run; r++) paying.add(r + ',' + line.rows[r]);
  }
  if (paying.size === 0) return; // nothing to highlight
  $$('.reel-strip .sym.win-cell, .reel-strip .sym.near').forEach(el => el.classList.remove('win-cell', 'near'));
  for (const key of onLine) {
    const parts = key.split(',');
    const r = Number(parts[0]), row = Number(parts[1]);
    const el = $('#strip-' + r);
    if (!el || !el.children) continue;
    const cell = el.children[CONFIG.STRIP_RANDOM_CELLS - 1 + row];
    if (!cell) continue;
    if (paying.has(key)) cell.classList.add('win-cell');
    else cell.classList.add('near');
  }
  const m = $('#machine');
  if (m && m.classList) { m.classList.add('winning'); setTimeout(() => m.classList.remove('winning'), 2800); }
}
/* One-line "why did this pay" note, e.g. `🃏 + 🍒 = 2× Cherry`. Built from the
   exact faces of each paying run. Only lines where a WILD helped (or a short run)
   are the confusing ones, so we surface those first; pure natural runs are kept
   too for consistency but the note stays short. */
function whyNote(linePays) {
  const pays = (linePays || []).filter(lp => (lp.pay || 0) > 0 && (lp.faces || []).length >= 2);
  if (pays.length === 0) return '';
  // Surface WILD-assisted combos first (that's the "wait, that paid?" case).
  pays.sort((a, b) => {
    const aw = (a.faces || []).includes(WILD) ? 0 : 1;
    const bw = (b.faces || []).includes(WILD) ? 0 : 1;
    return aw - bw;
  });
  // GROUP identical combos (same base + same run) so three lines that all hit the
  // same 2-of read as ONE combo tagged "×3 lines" — not the same line printed three
  // times, which looks like a double-count bug. Distinct combos (e.g. 2× grape +
  // 3× bell) still each show. The PAID total is unchanged; this is display-only.
  const groups = [];
  for (const lp of pays) {
    const key = lp.base + '|' + lp.run;
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, base: lp.base, run: lp.run, faces: lp.faces, count: 1 }; groups.push(g); }
    else g.count++;
  }
  const parts = groups.slice(0, 3).map(g => {
    const faces = (g.faces || []).map(symIcon).join(' + ');
    const label = `${faces} = ${g.run}× ${symName(g.base)}`;
    return g.count > 1 ? `${label}  ·  ×${g.count} lines` : label;
  });
  return parts.join('   ·   ');
}
/* Coin rain — MEGA/JACKPOT and DOUBLE UP wins shower the screen with coins */
function coinRain(n = 22) {
  if (!fxEnabled()) return; // low-detail: skip the coin shower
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
/* JACKPOT: the WHOLE screen flashes in the MACHINE's own color — a jackpot
   must feel like the entire device is celebrating, and each machine keeps
   its identity even at the loudest moment (gold / violet / crimson). */
function screenFlash(color) {
  if (!fxEnabled()) return; // low-detail: skip the full-viewport paint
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
  // AUTO-START (open tab = training begins): switching to the Train tab should
  // immediately train the skill you have SELECTED (state.selectedSkill) at its
  // HIGHEST UNLOCKED method — no manual re-tap needed. It survives tab switches,
  // resumes the grind on re-entry, and re-arms every time you click over.
  if (id === 'train') {
    armTrainSelection();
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
  // Tab-scoped popovers: the skill nameplate lives ONLY on the Train tab and the
  // achievement detail ONLY on the Help tab. Leaving either tab dismisses it so it
  // never lingers over another screen (mirrors the "nameplate only on Train tab" rule).
  if (id !== 'train') { const p = $('#xp-pop'); if (p) { clearTimeout(xpTimer); p.classList.add('hidden'); } if (typeof closeMethodDrop === 'function') closeMethodDrop(); }
  if (id !== 'help' && typeof hideAchPop === 'function') hideAchPop();
  renderGrid();
  // FIRST-RUN COACH — once per tab, once per life. Skipped automatically once seen.
  if (state && !state.ui.tutTrain && typeof startCoach === 'function' && coachIdle()) {
    if (id === 'train') startCoach('train');
  }
  if (state && !state.ui.tutSlots && typeof startCoach === 'function' && coachIdle()) {
    if (id === 'slots') startCoach('slots');
  }
}

/* ---------------- FIRST-RUN TUTORIALS (spotlight coach) ----------------
   Two short guided tours: one on the TRAIN tab (how to pick a skill + method +
   tap to earn XP) and one on the SLOTS tab (how betting works + how to spin).
   Classic mobile spotlight pattern: the screen dims, ONE real UI element is
   punched out and pulsing, and a card at the bottom advances the steps with
   NEXT / SKIP. Each tour shows exactly once (state.ui.tutTrain / tutSlots) and
   never blocks — SKIP dismisses instantly. */
const TUTORIALS = {
  train: [
    { hl: '#skill-grid-wrap', text: 'WELCOME TO RED BRIDGE! 🛠️ Slow training is where FREE XP is earned. Tap any SKILL in the bar below to pick one — try MINING.' },
    { hl: '#method-pill', text: 'PICK A TRAINING METHOD from this pill. Higher skill levels unlock faster, richer methods — and the higher ones use the items the lower ones make.' },
    { hl: '#action-wrap', text: 'TAP THE BIG BUTTON to speed each action up (it also trains on its own if you just wait). Keep tapping to build your 🔥 TAP STREAK for bonus XP. Now go earn some XP!' },
  ],
  slots: [
    { hl: '#skill-xp-readout', text: 'THE SLOTS 🎰 — gamble your selected skill\u2019s XP for MORE XP (or lose it). The skill in the bottom bar is what you\u2019re betting.' },
    { hl: '#line-row', text: 'SET YOUR BET like a real machine: LINES = paylines lit, PER LINE = coin size. TOTAL BET = lines × coin. MAX BET lights all 16 lines for the biggest swings.' },
    { hl: '#machine', text: 'TAP THE REELS to SPIN. Three 🎁 anywhere = the PINWHEEL BONUS FEATURE, and the 🃏 joker substitutes for any fruit. Good luck, gambler!' },
  ],
};
let coachState = { key: null, step: 0 };
function coachIdle() { return !coachState.key; }
function coachHolePlace(hl) {
  const hole = $('#coach-hole');
  if (!hole) return;
  if (!hl) {
    hole.classList.add('none');
    return;
  }
  const el = $(hl);
  if (!el) { hole.classList.add('none'); return; }
  hole.classList.remove('none');
  const place = () => {
    if (typeof el.getBoundingClientRect !== 'function') return; // guard: mocked DOMs in tests
    const r = el.getBoundingClientRect();
    const pad = 8;
    hole.style.left = Math.max(0, r.left - pad) + 'px';
    hole.style.top = Math.max(0, r.top - pad) + 'px';
    hole.style.width = (r.width + pad * 2) + 'px';
    hole.style.height = (r.height + pad * 2) + 'px';
    hole.style.borderRadius = '14px';
  };
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' }); // guard: mocked DOMs in tests
  place();
  setTimeout(place, 320); // re-place after the smooth scroll settles
}
function startCoach(key) {
  if (!state || coachState.key || !TUTORIALS[key]) return;
  coachState = { key, step: 0 };
  coachRender(0);
  const c = $('#coach');
  if (c) { c.classList.remove('hidden'); void c.offsetWidth; c.classList.add('on'); }
  audio.tap();
}
function coachRender(step) {
  const steps = TUTORIALS[coachState.key];
  const s = steps[step];
  coachState.step = step;
  const txt = $('#coach-text'); if (txt) txt.textContent = s.text;
  const dots = $('#coach-dots');
  if (dots) dots.innerHTML = steps.map((_, i) => `<span class="cdot${i === step ? ' on' : ''}"></span>`).join('');
  const nxt = $('#coach-next'); if (nxt) nxt.textContent = (step === steps.length - 1) ? 'GOT IT ✓' : 'NEXT →';
  coachHolePlace(s.hl || null);
}
function coachNext() {
  if (!coachState.key) return;
  const steps = TUTORIALS[coachState.key];
  audio.click();
  if (coachState.step < steps.length - 1) { coachRender(coachState.step + 1); return; }
  coachFinish();
}
function coachFinish() {
  const key = coachState.key;
  coachState = { key: null, step: 0 };
  const c = $('#coach');
  if (c) { c.classList.remove('on'); setTimeout(() => c.classList.add('hidden'), 180); }
  if (key === 'train' && state) state.ui.tutTrain = true;
  if (key === 'slots' && state) state.ui.tutSlots = true;
  if (state) scheduleSave();
}
/* REPLAY (Help tab) — jump to the tab and run the tour on demand. The seen-flags
   stay true either way (a replay never re-arms the first-run trigger). */
function replayCoach(key) {
  if (!state || !TUTORIALS[key]) return;
  if (coachState.key === key) { coachRender(0); return; } // already showing: restart it
  if (coachState.key) coachFinish(); // another tour is up — dismiss it first
  if (key === 'train') setTab('train');
  else setTab('slots');
  setTimeout(() => startCoach(key), 250); // let the tab render + settle first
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
    const mastered = ownsCape(s);
    d.className = 'sg-cell skill' + (state.selectedSkill === s ? ' active' : '') + (mastered ? ' mastered' : '');
    d.innerHTML = `<span class="sc-icon">${meta.icon}</span>${mastered ? '<span class="sg-cape" title="Mastered 99 — XP locked, +1% winnings">🧣</span>' : ''}<span class="sc-name">${meta.name}</span><span class="sc-lvl">${lvl}</span>`;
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
  const fill = $('#sg-progress-fill');
  if (!state) return;
  const sk = state.skills[state.selectedSkill];
  const meta = SKILL_META[state.selectedSkill];
  if (sel) sel.innerHTML = `<span class="sps-ico">${meta.icon}</span>${meta.name} <b>${levelFromXP(sk.xp)}</b>`;
  if (tot) tot.textContent = 'Σ ' + totalLevels();
  if (fill) {
    // the shaded background = the selected skill's progress toward its next level
    const lvl = levelFromXP(sk.xp);
    const pct = lvl >= 99 ? 100 : Math.min(100, ((sk.xp - XP_TABLE[lvl]) / (XP_TABLE[lvl + 1] - XP_TABLE[lvl])) * 100);
    fill.style.width = pct + '%';
  }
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
function jackpotColorForOutcome(name, fallbackAccent) {
  const map = {
    MINI: '#3ddc84',
    MINOR: '#4da3ff',
    MAJOR: '#a78bfa',
    MEGA: '#ff9f43',
    JACKPOT: fallbackAccent || '#ffd97a',
    BONUS: fallbackAccent || '#f5c542',
  };
  return map[name] || fallbackAccent || '#f5c542';
}
/* NORMAL-WIN value tier — the internal MINI tier (a plain low-fruit 3/4-of win).
   The nameplate is colored by HOW BIG the win is relative to what you bet, using
   the SAME metric a real slot uses: the payout as a MULTIPLE of the total stake
   (gross ÷ totalStaked). Because both numerator and denominator scale together
   with bet-per-line and zone, the ratio is UNVERSAL — the same 3-of on 1 line
   reads "bigger" than the same 3-of on 16 lines, and it means the same thing
   whether you're at x1 in Red Bridge or x10 in Varrook.
     · LOW    = pays back under ~2× the total bet  (a small "it covered some" win)
     · MEDIUM = 2× up to under 8× the total bet     (a proper win)
     · HIGH   = 8× or more of the total bet          (a big swing win)
   NAMED jackpots (MINOR/MAJOR/MEGA/JACKPOT) do NOT use this — they keep their own
   icon colors. Pure + testable. */
function normalWinValueTier(gross, totalStaked) {
  const g = Math.max(0, gross || 0);
  const st = Math.max(0, totalStaked || 0);
  if (st <= 0) return g > 0 ? 'high' : 'low'; // no stake reference (free spin) — judge by the win itself
  const ratio = g / st;
  if (ratio < 2) return 'low';
  if (ratio < 8) return 'medium';
  return 'high';
}
function applyNameplateJackpotColor(color) {
  const pop = typeof $ === 'function' ? $('#xp-pop') : null;
  if (!pop || !color) return;
  pop.dataset.jpColor = color;
  if (pop.style) {
    pop.style.setProperty('--jp-color', color);
    pop.style.borderColor = color;
    pop.style.boxShadow = `0 0 18px ${color}55, inset 0 1px 0 ${color}44`;
  }
  const skEl = typeof $ === 'function' ? $('#xp-pop-skill') : null;
  if (skEl && skEl.style) skEl.style.color = color;
}

function showXPPopover(skill) {
  const pop = $('#xp-pop');
  xpPopSkill = skill;
  const meta = SKILL_META[skill];
  const lvl = levelFromXP(state.skills[skill].xp);
  const cur = state.skills[skill].xp;
  const next = lvl >= 99 ? null : XP_TABLE[lvl + 1];
  $('#xp-pop-skill').textContent = meta.name;
  if (pop && pop.dataset && pop.dataset.jpColor) applyNameplateJackpotColor(pop.dataset.jpColor);
  $('#xp-pop-lvl').textContent = lvl;
  $('#xp-pop-next').textContent = next ? lvl + 1 : 'MAX';
  $('#xp-pop-cur').textContent = fmt(cur) + ' XP';
  $('#xp-pop-need').textContent = next ? (fmt(next - cur) + ' XP to go') : 'Maxed out';
  const pct = next ? Math.min(100, ((cur - XP_TABLE[lvl]) / (XP_TABLE[lvl + 1] - XP_TABLE[lvl])) * 100) : 100;
  $('#xp-pop-fill').style.width = pct + '%';
  // 99 MASTERY — flag a maxed + caped skill so the player sees the XP lock + bonus
  const mastered = ownsCape(skill);
  pop.classList.toggle('mastered', mastered);
  const mEl = $('#xp-pop-mastered');
  if (mEl) mEl.classList.toggle('hidden', !mastered);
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
  const sp = boostFraction('speed'); // Swift Hands: −2 ticks at L5, −1 tick at L1, scales by level
  return sp > 0 ? Math.max(3, m.ticks - Math.max(1, Math.round(CONFIG.SPEED_TICKS_OFF * sp))) : m.ticks;
}
/* XP Surge: +50% XP from slow training */
function trainXp(m) {
  return Math.round(m.xp * (1 + (CONFIG.XP_BONUS - 1) * boostFraction('xp'))); // XP Surge: +50% at L5, scales by level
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
  // fly-away "+X XP" above the training button — the reward you just earned
  floatXPAtButton(`+${fmt(xpGain)} XP${cb > 0 ? ' 🔥' : ''}`, 'gain', coins);

  if (cb > 0) audio.combo(Math.min(CONFIG.COMBO_MAX, 3 + Math.round(cb * 100)));
  gainLine(`+${fmt(xpGain)} XP${cb > 0 ? ` <span class="g-combo">COMBO +${Math.round(cb * 100)}%</span>` : ''} · ${produced} · +${coins} 🪙`);
  renderGrid(); renderInv();
  if (currentTab === 'train') { updateRing(0, 1); refreshTrainSkillLine(); } // live XP # ticks up on the Train tab
  renderComboMeter();
}
/* On the Train tab the player should always see the CURRENT XP # of the skill
   being trained (replaces the old "GO TRAIN NOW" CTA, which is redundant here).
   Called on every render AND after each completed action so the number ticks up. */
function refreshTrainSkillLine() {
  const nameEl = $('#train-skill-name');
  const line2 = $('#train-skill-line');
  const line3 = $('#train-next-line');
  if (!line2) return;
  const sk = train.skill;
  if (!sk) {
    if (nameEl) nameEl.textContent = '—';
    line2.textContent = 'Tap a skill below to select it';
    if (line3) { line3.innerHTML = ''; line3.classList.add('hidden'); }
    return;
  }
  const meta = SKILL_META[sk];
  const skxp = state.skills[sk].xp;
  const lvl = levelFromXP(skxp);
  if (nameEl) nameEl.textContent = meta.name;
  if (lvl >= 99) {
    const excess = Math.max(0, skxp - CONFIG.MAX_XP);
    line2.innerHTML = `<span class="tl-lvl">Lv 99</span> · <span class="tl-xp">${fmt(skxp)} XP</span>`;
    line3.innerHTML = excess > 0
      ? `<span class="tl-lvl">MAX</span> · <span class="tl-remain">${fmt(excess)} XP over 99 — farm mode</span>`
      : `<span class="tl-lvl">MAX</span> · <span class="tl-remain">99 reached — full mastery</span>`;
  } else {
    const need = xpToNext(state.skills[sk]);
    line2.innerHTML = `<span class="tl-lvl">Lv ${lvl}</span> · <span class="tl-xp">${fmt(skxp)} XP</span>`;
    line3.innerHTML = `<span class="tl-lvl">Lv ${lvl + 1}</span> · <span class="tl-remain">${fmt(need)} XP to go</span>`;
  }
  if (line3) line3.classList.remove('hidden');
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
      statBump('crafts', (m.produces || []).length);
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
  const C = 2 * Math.PI * 90; // must match the #ring SVG circle radius (r=90)
  const pct = total ? cur / total : 0;
  const rg = $('#ring-fg');
  if (!rg) return;
  rg.classList.remove('done'); // every non-beat ring update kills the full-glow
  rg.style.strokeDashoffset = C * (1 - pct);
}
/* Method picker (dropdown) open/close — the pill toggles it; picking a method or
   tapping outside closes it, so the centred training button never moves. */
function openMethodDrop() {
  const drop = $('#method-drop'), pill = $('#method-pill');
  if (!drop) return;
  drop.classList.remove('hidden');
  if (pill) pill.setAttribute('aria-expanded', 'true');
}
function closeMethodDrop() {
  const drop = $('#method-drop'), pill = $('#method-pill');
  if (drop) drop.classList.add('hidden');
  if (pill) pill.setAttribute('aria-expanded', 'false');
}
function renderTrain() {
  const sk = train.skill;
  const meta = sk ? SKILL_META[sk] : null;
  $('#ab-icon').textContent = meta ? meta.icon : '⚒';
  $('#ab-name').textContent = meta ? meta.name : 'No skill';
  $('#ab-hint').textContent = 'Tap to speed up';
  const btn = $('#btn-action');
  btn.classList.toggle('no-skill', !sk);
  refreshTrainSkillLine();
  // ---- method selector (one-line pill) + its dropdown list ----
  const pillName = $('#ms-name');
  const pillReq = $('#mp-req');
  const dropSkill = $('#mp-skill');
  const list = $('#method-list');
  const sel = trainMethod(); // the currently-selected method (null if none)
  if (dropSkill) dropSkill.textContent = meta ? meta.name : '';
  if (pillName) pillName.textContent = sel ? sel.name : 'Choose a method';
  if (pillReq) pillReq.textContent = (meta && sel)
    ? `+${fmt(sel.xp)} XP · ${sel.ticks} ticks${sel.needs ? '' : ' · no mats'}`
    : (meta ? 'tap to pick' : '');
  if (!sk) {
    if (list) list.innerHTML = '<div class="no-methods">Select a skill to see its training methods.</div>';
    closeMethodDrop();
    return;
  }
  const lvl = levelFromXP(state.skills[sk].xp);
  if (list) {
    list.innerHTML = '';
    let any = false;
    for (const mm of METHODS[sk]) {
      const ok = mm.lvl <= lvl;
      const b = document.createElement('button');
      b.className = 'method' + (ok ? '' : ' locked') + (train.selectedMethod === mm.id ? ' selected' : '');
      // NOT disabled: locked methods keep their ⛓ requirement chips clickable so
      // "where do I get this?" works even on methods you haven't unlocked yet.
      const needs = mm.needs
        ? Object.entries(mm.needs).map(([id, n]) =>
            `<span class="need-chip" data-need="${id}" title="Where do I get ${ITEMS[id].name}?">⛓ ${n}× ${ITEMS[id].name}</span>`
          ).join(' ')
        : '<span class="need-none">no materials</span>';
      b.innerHTML = `
        <span class="m-ico">${ITEMS[mm.produces[0]] ? ITEMS[mm.produces[0]].icon : '•'}</span>
        <span class="m-body">
          <span class="m-name">${mm.name}</span>
          <span class="m-stats">+${fmt(mm.xp)} XP · ${mm.ticks} ticks</span>
          <span class="m-needs">${needs}</span>
        </span>
        <span class="m-req ${ok ? 'ok' : 'no'}">${ok ? 'READY' : 'LVL ' + mm.lvl}</span>`;
      b.addEventListener('click', () => {
        if (!ok) return; // locked: only its ⛓ chips (stopPropagation) are interactive
        train.selectedMethod = mm.id;
        train.progress = 0;
        audio.click();
        rememberTrainSelection(sk, mm.id); // AFK + offline earnings follow this selection
        closeMethodDrop(); // choosing a method closes the picker (button stays anchored)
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
  }
  // status
  const m = trainMethod();
  if (m) {
    // LIVE AFK handover: away for AFK_IDLE_MS → half-speed engine takes over.
    // In this state the big button IS the "take control" action, so its label
    // must say that too (a stale "Tap to speed up" while tapping does nothing
    // is exactly the mismatch that made the AFK banner feel broken).
    if (afkRunning() && state.afk.skill === sk && state.afk.method === m.id) {
      const prog = state.afk.prog || 0, tot = afkTicks(m);
      updateRing(prog, tot);
      $('#action-status').textContent = `🌙 AFK grinding ${m.name} at half speed — tap anywhere to take control`;
      $('#ab-hint').textContent = 'TAP TO TAKE CONTROL';
      btn.classList.add('afk'); // subtle restyle so label + look agree
      return;
    }
    btn.classList.remove('afk'); // back in the fast gear → normal styling + hint
    const locked = m.lvl > lvl;
    const has = canAfford(m.needs || {});
    // how many MORE actions the current supplies allow for this method
    let remaining = Infinity;
    let shortOn = null;
    if (m.needs) {
      for (const [id, n] of Object.entries(m.needs)) {
        const can = Math.floor((invCount(id) || 0) / n);
        if (can < remaining) { remaining = can; if (can === 0) shortOn = id; }
      }
    }
    const remainingTxt = m.needs
      ? (remaining === Infinity ? '' : ` · <b>~${fmt(remaining)} more action${remaining === 1 ? '' : 's'}</b> on current supplies`)
      : ' · no materials needed';
    $('#action-status').innerHTML = locked
      ? `Locked: ${m.name} needs ${meta.name} L${m.lvl} — grind a lower method first, or tap a ⛓ requirement to jump to its source.`
      : has
        ? `Training: ${m.name} · +${fmt(m.xp)} XP every ${m.ticks} ticks · pauses when you leave this tab${remainingTxt}`
        : `Missing materials for ${m.name} — tap a ⛓ requirement below to jump to its source, or win some on the slots.${shortOn ? ` <b>Short on: ${ITEMS[shortOn] ? ITEMS[shortOn].name : shortOn}</b>${remainingTxt}` : remainingTxt}`;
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
/* AUTO-START (Train tab): adopt the SELECTED skill (state.selectedSkill) and arm it at
   the HIGHEST UNLOCKED method. Called when you click over to the Train tab so it always
   begins grinding what you've picked — no manual re-tap. If the top method's materials
   are short, cascade to the highest you CAN afford so it starts immediately (the tick
   loop keeps auto-cycling as supplies shift). Pure-ish + sandbox-safe for unit tests. */
function armTrainSelection() {
  if (!state) return;
  // 1) ADOPT THE SELECTED SKILL: the highlighted skill is the one the Train tab grinds.
  if (state.selectedSkill && state.skills[state.selectedSkill] && train.skill !== state.selectedSkill) {
    train.skill = state.selectedSkill;
    train.selectedMethod = null;
  }
  // 2) HIGHEST METHOD UNLOCKED: top method your level allows; affordability cascade below.
  if (train.skill && state.skills[train.skill]) {
    const lvl = levelFromXP(state.skills[train.skill].xp);
    const avail = (METHODS[train.skill] || []).filter(x => x.lvl <= lvl);
    const top = avail.length ? avail[avail.length - 1] : null;
    let pick = top;
    if (top && !canAfford(top.needs || {})) {
      const fb = bestAffordableMethod(train.skill);
      if (fb) pick = fb; // start on a method you actually have supplies for
    }
    if (pick) {
      train.selectedMethod = pick.id;
      rememberTrainSelection(train.skill, pick.id);
    }
  }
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
  lines: 5,         // active paylines (one of CONFIG.LINE_OPTIONS: 1/3/5/10/16)
  betPerLine: 10,   // denomination / bet-per-line (one of CONFIG.BET_PER_LINE_OPTIONS)
  spinning: false,
  auto: false,          // auto-spin: re-fires after each settle while enabled + on the slots tab
  _autoT: null,
  paylinesShown: false, // payline overlay visibility (revealed while sizing a bet; hidden on spin)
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
  const { outcome, strips, winLines } = rollResult(sk, machine.id, slots.lines, slots.betPerLine);
  renderStrips(strips);
  void document.querySelector('.reel-frame').offsetHeight;
  settleStrips();
  await sleep(CONFIG.REEL_SETTLE_WAIT_MS + 400);
  el.classList.remove('spinning');
  if (outcome.name !== 'LOSS') { const rmap = runMap(outcome.linePays); for (const id of winLines) showWinLine(id, rmap[id] || 4); } // the hook: a real win lands on a lit line
  $('#machine-msg').textContent = outcome.name === 'BONUS'
    ? '🎁 BONUS! TAP THE REELS TO PLAY FOR REAL'
    : 'DEMO — TAP THE REELS TO PLAY FOR REAL';
  $('#machine-msg').className = 'machine-msg demo-msg';
  slots.demo = false;
  setTimeout(() => el.classList.remove('demo'), 600);
  scheduleDemo();
}
/* A zone's BASE max bet — a fixed property of the zone (what a fresh player standing
   there could bet). It is NOT the player's usable ceiling: that is playerMaxBet(),
   which is tied to the PLAYER, not the zone. */
function maxBetForZone(zo) {
  return (CONFIG.ZONE_MAX_BET[zo.id] || 0);
}
/* The player's PERSONAL max bet — tied to YOU, never a zone. It is the HIGHEST base
   max bet you've ever unlocked (peak, remembered) PLUS every MAX BET +5K upgrade you've
   bought. Both components only ever go up, so you can NEVER lose the ceiling you raised:
   drop zones and it stays. This is the hard cap on the slider / bet box / every spin. */
function playerMaxBet() {
  let base = CONFIG.ZONE_MAX_BET[ZONES[0].id]; // floor = the lowest zone base
  if (state) {
    // Self-heal the recorded peak from the current + lifetime zones (idempotent, only-up),
    // so even an old save without the field still remembers the highest base it reached.
    let live = 0;
    const eff = effectiveZone();
    live = Math.max(live, CONFIG.ZONE_MAX_BET[eff.id] || 0);
    if (state.lifetime) for (const zid in state.lifetime) if (state.lifetime[zid]) live = Math.max(live, CONFIG.ZONE_MAX_BET[zid] || 0);
    if (state.highestBaseEver !== live) state.highestBaseEver = Math.max(state.highestBaseEver || 0, live);
    base = Math.max(base, state.highestBaseEver || 0);
    base = base + (typeof state.maxBetBonus === 'number' && isFinite(state.maxBetBonus) && state.maxBetBonus > 0 ? state.maxBetBonus : 0);
  }
  return base;
}
/* LIFETIME ZONE: the best zone index the player has made safe (for the run; a reset wipes it).
   -1 when none. A lifetime zone never re-locks while the save lives, even if levels drop away. */
function lifetimeZoneIndex() {
  let best = -1;
  if (state && state.lifetime) {
    for (const z of Object.keys(state.lifetime)) {
      if (!state.lifetime[z]) continue;
      const i = ZONES.findIndex(x => x.id === z);
      if (i > best) best = i;
    }
  }
  return best;
}
// The zone a player is in, but never BETTER than their total level entitles them to.
// If levels drop below a zone requirement, that zone's multipliers lock again —
// UNLESS a LIFETIME ZONE upgrade has made it safe (until reset).
function effectiveZone() {
  const unlocked = zoneForTotal(totalLevels());
  const inZone = ZONES.find(z => z.id === state.zone) || ZONES[0];
  let idx = Math.min(ZONES.indexOf(unlocked), ZONES.indexOf(inZone));
  const li = lifetimeZoneIndex();
  if (li > idx) idx = li;
  return ZONES[idx];
}
/* ---- ZONE PICKER (tab 1 “YOU ARE IN” chip) ----
   The chip is a selector: every zone is always VISIBLE, but you can only ENTER
   a zone while it is unlocked — your total level entitles you to it, or a
   LIFETIME ZONE upgrade has secured it for the run (and everything below it).
   Dropping back down to any unlocked zone is always allowed. */
function zoneAccessible(z) {
  if (!state || !z) return false;
  if (totalLevels() >= z.min) return true;
  return ZONES.indexOf(z) <= lifetimeZoneIndex();
}
function renderZoneMenu() {
  const box = $('#zone-menu');
  if (!box) return;
  box.innerHTML = ZONES.map(z => {
    const ok = zoneAccessible(z);
    const isCur = state.zone === z.id;
    const life = !!(state.lifetime && state.lifetime[z.id]);
    return `<button class="zm-row${isCur ? ' current' : ''}${ok ? '' : ' locked'}" data-zid="${z.id}"${ok ? '' : ' disabled'} type="button">`
      + `<span class="zm-emoji">${z.emoji}</span>`
      + `<span class="zm-body">`
      + `<span class="zm-name">${z.name}${life ? ' <i class="zm-life">∞ LIFETIME</i>' : ''}</span>`
      + `<span class="zm-meta">total ${z.min}–${z.max} · max bet ${fmt(CONFIG.ZONE_MAX_BET[z.id] || 0)} XP${isCur ? ' · YOU ARE HERE' : ok ? ' · tap to move' : ' · locked'}</span>`
      + `</span></button>`;
  }).join('');
  box.querySelectorAll('[data-zid]').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    setZone(b.dataset.zid);
  }));
}
function setZone(id) {
  const z = ZONES.find(x => x.id === id);
  if (!z || !state) return false;
  if (!zoneAccessible(z)) {
    showToast('LOCKED', `${z.name} needs total level ${z.min} — train more to enter it.`);
    return false;
  }
  if (state.zone !== z.id) {
    state.zone = z.id;
    save();
    renderAll();
  }
  const box = $('#zone-menu');
  if (box) box.hidden = true;
  showToast('ZONE', `You are now in ${z.name} — base max bet ${fmt(CONFIG.ZONE_MAX_BET[z.id] || 0)} XP open.`);
  audio.big();
  return true;
}

/* ---- paylines ----
   Six possible lines across the 3-row window (viewBox 0 0 100 216, row centers 36/108/180).
   REAL-SLOT PAYLINES: a rich 16-line table (straights, diagonals, bumps, zigzags)
   like a land-based slot. The NUMBER OF ACTIVE LINES scales with your bet — the
   bigger the bet as a fraction of your max bet, the more lines light up. Top of
   the bet bar (total bet = max bet) = ALL 16 lines; slide down = fewer lines.
   maxBet = playerMaxBet() (per-zone base + your max-bet upgrades), so the ramp
   auto-scales per zone and per upgrade. `rows` = the row (0 top, 1 middle, 2
   bottom) the line crosses at each of the 4 reels — the combo's faces sit on
   exactly those cells. The set is built so no two lines share 3 reel-positions,
   which GUARANTEES a clean grid always exists (no other lit line is forced into
   a 3-of-a-kind) even with all 16 active. */
const PAYLINE_DEFS = [
  { id: 'middle', d: 'M12.5,108 L37.5,108 L62.5,108 L87.5,108', rows: [1,1,1,1] },
  { id: 'top',    d: 'M12.5,36 L37.5,36 L62.5,36 L87.5,36',     rows: [0,0,0,0] },
  { id: 'bottom', d: 'M12.5,180 L37.5,180 L62.5,180 L87.5,180', rows: [2,2,2,2] },
  { id: 'diag1',  d: 'M12.5,180 L37.5,108 L62.5,108 L87.5,36',  rows: [2,1,1,0] },
  { id: 'diag2',  d: 'M12.5,36 L37.5,108 L62.5,108 L87.5,180',  rows: [0,1,1,2] },
  { id: 'step1',  d: 'M12.5,36 L37.5,108 L62.5,180 L87.5,180',  rows: [0,1,2,2] },
  { id: 'step2',  d: 'M12.5,180 L37.5,108 L62.5,36 L87.5,36',   rows: [2,1,0,0] },
  { id: 'bumpL',  d: 'M12.5,108 L37.5,36 L62.5,108 L87.5,108',  rows: [1,0,1,1] },
  { id: 'bumpR',  d: 'M12.5,108 L37.5,180 L62.5,108 L87.5,108', rows: [1,2,1,1] },
  { id: 'zig1',   d: 'M12.5,36 L37.5,108 L62.5,36 L87.5,108',   rows: [0,1,0,1] },
  { id: 'zig2',   d: 'M12.5,180 L37.5,108 L62.5,180 L87.5,108', rows: [2,1,2,1] },
  { id: 'v1',     d: 'M12.5,36 L37.5,180 L62.5,108 L87.5,36',   rows: [0,2,1,0] },
  { id: 'v2',     d: 'M12.5,180 L37.5,36 L62.5,108 L87.5,180',  rows: [2,0,1,2] },
  { id: 'w1',     d: 'M12.5,108 L37.5,36 L62.5,180 L87.5,108',  rows: [1,0,2,1] },
  { id: 'w2',     d: 'M12.5,108 L37.5,180 L62.5,36 L87.5,108',  rows: [1,2,0,1] },
  { id: 'w3',     d: 'M12.5,36 L37.5,180 L62.5,36 L87.5,180',   rows: [0,2,0,2] },
];
const SVG_NS = 'http://www.w3.org/2000/svg';
function renderPaylines() {
  const svg = $('#paylines-svg');
  if (!svg) return;
  const active = activeLinesFor(slots.lines); // the first N of PAYLINE_DEFS
  const maxTotal = (state && state.skills && state.selectedSkill)
    ? Math.min(playerMaxBet(), Math.max(1, Math.floor(state.skills[state.selectedSkill].xp))) : 0;
  const totalBet = slots.lines * slots.betPerLine;
  const hi = maxTotal > 0 && totalBet >= maxTotal; // at max bet → all lines full-bright
  const prevWins = (typeof document.querySelectorAll === 'function') ? document.querySelectorAll('#paylines-svg .win-line') : [];
  const winIds = [];
  const winRuns = {};
  for (let i = 0; i < prevWins.length; i++) {
    const id = prevWins[i].getAttribute('data-line');
    if (id) {
      winRuns[id] = prevWins[i].getAttribute('data-run') || '4';
      if (winIds.indexOf(id) < 0) winIds.push(id);
    }
  }
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  for (const p of PAYLINE_DEFS) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', p.d);
    path.setAttribute('class', 'pline ' + (active.includes(p) ? (hi ? 'hi' : 'on') : 'off'));
    svg.appendChild(path);
  }
  for (let i = 0; i < winIds.length; i++) showWinLine(winIds[i], Number(winRuns[winIds[i]]) || 4); // rebuild must not erase live win highlight(s)
  const ro = $('#payline-readout');
  if (ro) ro.textContent = active.length + ' / ' + PAYLINE_DEFS.length + ' PAYLINES' + (hi ? ' · MAX BET' : '');
}
/* Reel x-centers and row y-centers in the payline viewBox (0 0 100 216) — the exact
   anchors the `d` strings use. These let us build a PARTIAL line that stops after the
   reel the combo actually ran to, so the bright win-line traces ONLY the winning faces. */
const REEL_X = [12.5, 37.5, 62.5, 87.5];
const ROW_Y  = [36, 108, 180];
function paylinePathD(line, run) {
  const n = Math.max(1, Math.min(4, Math.round(run || 4)));
  let d = 'M' + REEL_X[0] + ',' + ROW_Y[line.rows[0]];
  for (let i = 1; i < n; i++) d += ' L' + REEL_X[i] + ',' + ROW_Y[line.rows[i]];
  return d;
}
/* lineId -> run, for the paying lines only (so the win-line can stop at the last face). */
function runMap(linePays) {
  const m = {};
  for (const lp of (linePays || [])) if (lp.id && (lp.pay || 0) > 0) m[lp.id] = lp.run || 4;
  return m;
}
function showWinLine(lineId, run, dim) {
  const svg = $('#paylines-svg');
  if (!svg) return;
  const line = PAYLINE_DEFS.find(l => l.id === lineId) || PAYLINE_DEFS[0];
  // One path per paying line, so a spin that lights several lines shows ALL of them.
  // The path is TRUNCATED to the paying run (run = how many faces made the combo), so
  // the bright line traces exactly the winning faces and no more — it can no longer
  // sweep through the non-winning symbols on the rest of the payline. dim=true → grey.
  let w = null;
  const existing = (typeof svg.querySelectorAll === 'function') ? svg.querySelectorAll('.win-line') : [];
  for (let i = 0; i < existing.length; i++) { if (existing[i].getAttribute('data-line') === line.id) { w = existing[i]; break; } }
  if (!w) {
    w = document.createElementNS(SVG_NS, 'path');
    w.setAttribute('class', 'win-line');
    svg.appendChild(w);
  }
  w.setAttribute('d', paylinePathD(line, run || 4)); // trace only the faces that actually paid
  w.setAttribute('data-line', line.id);
  w.setAttribute('data-run', String(run || 4)); // remembered so a render rebuild restores the same length
  if (w.classList) w.classList.toggle('dim', !!dim);
}
function hideWinLine() {
  const all = (typeof document.querySelectorAll === 'function') ? document.querySelectorAll('#paylines-svg .win-line') : [];
  for (let i = 0; i < all.length; i++) all[i].remove();
}
/* Payline overlay visibility — hidden by default so the reels stay clean. Revealed
   only while the player sizes their bet (LINES / PER LINE / MAX BET), hidden again
   the instant a spin starts, and re-shown as the bright win highlight after a spin.
   Driven by a class on #machine so renderPaylines() can keep drawing the paths; the
   class alone decides whether they are seen. */
function setPaylinesVisible(on) {
  slots.paylinesShown = !!on;
  const el = $('#machine');
  if (el && el.classList) el.classList.toggle('show-paylines', !!on);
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
  const playerMax = playerMaxBet(); // PERSONAL ceiling — tied to you, kept even when demoted
  const sk = state.selectedSkill;
  const skxp = state.skills[sk].xp;
  const maxed = levelFromXP(skxp) >= 99; // a maxed (99) skill → FARM MODE: bettable, XP climbs past 99, no coins, floored at 99
  // REAL-SLOT: TOTAL BET = active paylines × bet-per-line, and it can never exceed
  // min(personal max bet, the XP you hold in the selected skill). Lines and the
  // denomination are two separate dials (like a real machine); their product is the stake.
  const maxTotal = Math.min(playerMax, Math.max(1, Math.floor(skxp)));
  const LINES = CONFIG.LINE_OPTIONS;        // [1,3,5,10,16]
  const DENOMS = CONFIG.BET_PER_LINE_OPTIONS; // [1,2,5,10,25,50,100]
  if (!LINES.includes(slots.lines)) slots.lines = 5;
  let denomsOk = DENOMS.filter(d => slots.lines * d <= maxTotal);
  if (!denomsOk.length) {
    const linesOk = LINES.filter(l => l * DENOMS[0] <= maxTotal);
    if (linesOk.length) slots.lines = linesOk[linesOk.length - 1];
    denomsOk = DENOMS.filter(d => slots.lines * d <= maxTotal);
    if (!denomsOk.length) { slots.lines = 1; denomsOk = [DENOMS[0]]; }
  }
  if (!DENOMS.includes(slots.betPerLine) || slots.lines * slots.betPerLine > maxTotal) {
    slots.betPerLine = denomsOk[denomsOk.length - 1];
  }
  const totalBet = slots.lines * slots.betPerLine; // what's actually risked
  const atMax = totalBet >= maxTotal;
  // header chips
  $('#zone-chip-name').textContent = zo.name + (eff.id !== zo.id ? ' · demoted' : '');
  $('#zone-chip-maxbet').textContent = fmt(playerMax) + ' XP';
  // machine selector — 3 cards; the active one drives theme + pot (they share one paytable)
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
  // jackpot strip — the tiers you can win + the value each pays right now
  renderJackpotStrip();
  const demoted = eff.id !== zo.id;
  // LINE COUNT (the payline dial) — every option selectable; picking one sets the active
  // lines and the clamp above re-fits the denomination to stay under the ceiling.
  $$('.line-opt').forEach(b => {
    const v = parseInt(b.dataset.lines, 10);
    b.classList.toggle('selected', slots.lines === v);
    b.disabled = false;
  });
  // DENOMINATION (bet-per-line) — locked when lines × denom would exceed the ceiling
  $$('.denom-opt').forEach(b => {
    const v = parseInt(b.dataset.betperline, 10);
    const locked = slots.lines * v > maxTotal;
    b.classList.toggle('locked', locked);
    b.classList.toggle('selected', !locked && slots.betPerLine === v);
    b.disabled = locked;
  });
  // The per-line pays strip (#pay-preview) is intentionally NOT drawn anymore — the
  // jackpot values that matter now live in the JACKPOT STRIP above the dials. The node
  // stays in the DOM (hidden via CSS) so the layout never reserves its old space.
  // payline overlay lights the first N of PAYLINE_DEFS (the active lines)
  renderPaylines();
  // total-bet readout (no slider — the total is fully set by lines × denomination)
  $('#bet-amount-label').textContent = `TOTAL BET ${fmt(totalBet)} XP  ·  ${slots.lines} lines × ${fmt(slots.betPerLine)}` + (atMax ? '  ·  MAX BET' : '');
  // skill readout
  const lvl = levelFromXP(skxp);
  if (lvl >= 99) {
    const excess = Math.max(0, skxp - CONFIG.MAX_XP);
    $('#skill-xp-readout').textContent = `${SKILL_META[sk].name}: MAX (99) · ${fmt(skxp)} XP · ${fmt(excess)} over 99 — bettable (farm mode)`;
  } else {
    const need = xpToNext(sk);
    $('#skill-xp-readout').textContent = `${SKILL_META[sk].name}: ${fmt(skxp)} / ${fmt(need ? XP_TABLE[lvl + 1] : CONFIG.MAX_XP)} XP to next`;
  }
  const warn = $('#bet-warn');
  if (maxed) {
    warn.textContent = `${SKILL_META[sk].name} is at 99 — FARM MODE. Wins grant XP (climbs past 99) + loot; losses never drop below 99. Maxed wins pay no coins.`;
    warn.classList.remove('hidden');
  } else if (demoted) {
    warn.textContent = `Total level dropped below ${zo.name}'s requirement — multipliers are capped at ${eff.name}, but your personal max bet (${fmt(playerMax)}) is kept.`;
    warn.classList.remove('hidden');
  } else if (skxp < CONFIG.SLOT_MIN_BET) {
    warn.textContent = `You need at least ${CONFIG.SLOT_MIN_BET} XP in ${SKILL_META[sk].name} to spin.`;
    warn.classList.remove('hidden');
  } else warn.classList.add('hidden');
  // spin button state — while spinning it becomes a FAST-FORWARD control (always
  // tappable); otherwise it's gated on a valid bet (the slider can't exceed XP).
  const canStart = totalBet >= CONFIG.SLOT_MIN_BET && totalBet <= maxTotal; // a maxed (99) skill IS bettable (farm mode)
  $('#btn-spin').disabled = slots.spinning ? false : !canStart;
  $('#btn-spin').textContent = slots.spinning ? '⏩ SKIP' : 'SPIN';
  // auto-spin button state (auto-spin banks DOUBLE UP wins instantly — no risk-it there)
  const autoBtn = $('#btn-auto');
  if (autoBtn) {
    autoBtn.classList.toggle('active', slots.auto);
    autoBtn.innerHTML = slots.auto ? 'AUTO<br>ON' : 'AUTO<br>OFF';
    autoBtn.title = slots.auto ? 'Auto-spin: wins are banked instantly (no DOUBLE UP)' : 'Auto-spin: one spin after the last settles';
  }
  // SPIN WHILE AWAY — banked spins visible right next to the spin controls
  const spinChip = $('#afk-spin-chip');
  if (spinChip) {
    const bank = (state.afkSpins || 0);
    spinChip.classList.toggle('hidden', bank < 1);
    if (bank > 0) { spinChip.textContent = '🌀 ' + fmt(bank); spinChip.title = 'Spins banked — they fire automatically while away (buy more in the Shop)'; }
  }
  // machine accent theming (lamp strip, frame glow, jackpot skin). The LEGEND mark
  // overrides the selected machine's own accent with the celestial non-gold palette.
  const mEl = $('#machine');
  if (mEl) {
    // One shared reel set, but each machine gets its own BODY tint + top light bar
    // (classic gold / voltage violet / fortune crimson) so switching is obvious.
    const mAccent = state.legend ? CONFIG.LEGEND_ACCENT : activeMachine().accent;
    mEl.style.setProperty('--accent', mAccent);
    mEl.style.setProperty('--mach-bg', mAccent);
    mEl.classList.toggle('legend', !!state.legend);
  }
}
/* JACKPOT STRIP — the four JACKPOT tiers you can win, each with its own icon and
   the value it pays at your current bet-per-line (boosts + cape + luck applied).
   A plain fruit win is NOT a jackpot and is deliberately NOT listed here.
   Lives in the box the old heat-streak meter used to occupy. Values are shown WITHOUT
   running heat — heat only ever bumps BASIC wins (MINI/MINOR/MAJOR) and is kept off
   the big tiers, so the strip stays stable and the heat mechanic stays low-key. */
const JACKPOT_TIERS = [
  { name: 'MINOR',   icon: '🥈', cls: 'jk-minor',   unit: CONFIG.PAYTABLE.mid[1] },   // bell 4-of → 70×
  { name: 'MAJOR',   icon: '🥇', cls: 'jk-major',   unit: Math.max(CONFIG.PAYTABLE.high[0], CONFIG.PAYTABLE.wild[0], CONFIG.PAYTABLE.crown[0]) }, // best 3-of → 144×
  { name: 'MEGA',    icon: '💎', cls: 'jk-mega',    unit: Math.max(CONFIG.PAYTABLE.high[1], CONFIG.PAYTABLE.wild[1]) }, // lucky-7 / money-bag 4-of → 480×
  { name: 'JACKPOT', icon: '👑', cls: 'jk-jackpot', unit: CONFIG.PAYTABLE.crown[1] }, // crown 4-of → 720×
];
function jackpotTierSpec(name) {
  return (JACKPOT_TIERS || []).find(t => t.name === name) || null;
}
function jackpotDisplayValue(name, betPerLine) {
  const tier = jackpotTierSpec(name);
  if (!tier) return 0;
  const per = Math.max(0, betPerLine || 0);
  return Math.round(tier.unit * per * boostedPay(1, tier.name, { noHeat: true }));
}
function computeTierGross(outcome, betPerLine) {
  const baseGross = Math.round(outcome.totalUnits * betPerLine * boostedPay(1, outcome.name));
  const floorGross = jackpotDisplayValue(outcome.name, betPerLine);
  return Math.max(baseGross, floorGross);
}

function renderJackpotStrip() {
  const wrap = $('#heat-meter'); // the same box the old heat meter lived in
  if (!wrap) return;
  const per = slots.betPerLine;
  const items = JACKPOT_TIERS.map(t => {
    const val = jackpotDisplayValue(t.name, per); // stable value: best combo in this tier, boosts applied, no heat
    return `<span class="jk ${t.cls}"><span class="jk-ico">${t.icon}</span>` +
           `<span class="jk-name">${t.name}</span><span class="jk-val">${fmt(val)} XP</span></span>`;
  }).join('');
  wrap.innerHTML = `<span class="jk-head">JACKPOTS YOU CAN WIN · at ${fmt(per)} per line</span>` +
                   `<span class="jk-row">${items}</span>`;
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
   through completions but ROLLS OFF while you're idle (−1 per tick after a 3-tick grace). */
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
      : (n > 0 ? `next bonus at ${CONFIG.COMBO_BONUS_EVERY} taps` : 'tap to build');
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
/* Per-reel travel distance (in cells). Every reel moves at the SAME constant speed;
   the later reels simply have MORE symbols to pass, so they stop later — the real
   "keep spinning fast until they all stop" feel (speed = REEL_TRAVEL_CELLS·SYM_H ÷ base ms).
   BONUS: reel 3 (the slow 3rd gift) keeps the base travel so it hangs in slow motion. */
function travelCells(r, isBonus) {
  if (isBonus && r === 3) return CONFIG.REEL_TRAVEL_CELLS;
  const base = CONFIG.REEL_SPIN_BASE_MS;
  const dur = base + r * CONFIG.REEL_SPIN_STEP_MS;
  return Math.max(1, Math.round(CONFIG.REEL_TRAVEL_CELLS * dur / base));
}
/* Start offset from a strip's actual length — the trailing cells encode the travel, so
   per-reel travel "just works" without a per-reel formula at the call site.
   (len = 21 + travelCells → start = (4 − len)·SYM_H = reelSettleY() − travelCells·SYM_H) */
function reelStartYFor(len) {
  return (4 - len) * CONFIG.REEL_SYM_H;
}
function renderStrips(strips) {
  // Reels start ABOVE the frame and travel DOWNWARD into place (symbols fall top → bottom).
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    el.innerHTML = '';
    el.style.transition = 'none';
    el.style.transform = `translateY(${reelStartYFor(strips[r].length)}px)`;
    for (const id of strips[r]) {
      const d = document.createElement('div');
      d.className = 'sym';
      const meta = symMeta(id); // classic faces + the ✨ blessing face
      if (meta && (meta.cls === 'bonus' || meta.cls === 'wild' || meta.cls === 'bless')) d.classList.add('sym-' + meta.cls); // gift pulse / wild glow / blessing shimmer
      d.textContent = symIcon(id);
      el.appendChild(d);
    }
  }
}
// The TARGET cell (strip index STRIP_RANDOM_CELLS = 18) settles exactly in the
// middle row: y = 18·72 + (−1224) = 72px — the 72–144 window of the 216px frame.
function settleStrips(durs = null) {
  const finalY = reelSettleY(); // -1224px; the strip travels DOWNWARD from reelStartY() to here
  for (let r = 0; r < 4; r++) {
    const el = $('#strip-' + r);
    // durs[r] (ms) overrides the default stagger — used for the BONUS slow-reel
    const ms = durs ? durs[r] : (CONFIG.REEL_SPIN_BASE_MS + r * CONFIG.REEL_SPIN_STEP_MS);
    const dur = ms / 1000;
    el.style.transition = `transform ${dur.toFixed(2)}s ${CONFIG.REEL_EASE}`;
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

/* ---------------- SPIN WHILE AWAY (banked AFK spins) ----------------
   Buy 100 at a time. While the player is AWAY (no input for AFK_IDLE_MS), one
   banked spin fires every AFK_SPIN_INTERVAL_MS: a HEADLESS spin of the live
   machine, multiplier and bet, on the selected skill. Wins bank XP + loot +
   coins (the pinwheel resolves instantly at its fair average while away);
   losses cost XP (the XP Shield still applies). Spins are held — never
   consumed — when the skill can't cover the minimum bet. */
let _afkSpinClock = 0;
function afkSpinsTick() {
  if (!state || (state.afkSpins || 0) < 1) return;
  if (typeof userPresent !== 'function' || userPresent()) return; // only while away
  if (typeof rollResult !== 'function') return; // sandbox guard
  _afkSpinClock += CONFIG.TICK_MS;
  if (_afkSpinClock < (CONFIG.AFK_SPIN_INTERVAL_MS || 3000)) return;
  _afkSpinClock = 0;
  afkSpinOnce();
}
/* Apply a net XP delta that can be positive or negative: adds if >= 0, removes
   (with the unconditional 99-floor) if < 0. Real-slot wins can pay less than the
   total bet, so a "win" can net negative — this is the single place that's safe. */
function applyNetXP(sk, net) {
  if (net >= 0) addXP(sk, net);
  else removeXP(sk, -net); // removeXP applies the 99-floor internally
}
/* Slot loot count — scales with the total bet; a bonus round drops a touch more.
   The item itself is drawn from the skill's whole raw pool (all training tiers). */
function slotLootCount(totalBet, isBonus) {
  const base = isBonus ? (totalBet / 40) : (totalBet / 100);
  return Math.max(1, Math.round((base || 1) * lootMult()));
}
function afkSpinOnce() {
  if (!state) return null;
  const sk = state.selectedSkill;
  if (!state.skills[sk]) return null;
  // A maxed (99) skill CAN still be farmed by AFK spins: wins climb its XP above the
  // 99 line + grant loot (no coins); losses are floored at 99 (see the LOSS branch).
  const betPerLine = slots.betPerLine;
  const totalBet = slots.lines * betPerLine;
  const maxTotal = Math.min(playerMaxBet(), Math.max(1, Math.floor(state.skills[sk].xp)));
  const staked = Math.min(totalBet, maxTotal); // TOTAL bet (lines × bet-per-line), never past your max bet
  if (staked < CONFIG.SLOT_MIN_BET) return null; // can't cover a min bet — hold the spin
  const machine = activeMachine();
  const { outcome } = rollResult(sk, machine.id, slots.lines, betPerLine);
  statBump('spins');
  if (state.stats) state.stats.xpGambled = (state.stats.xpGambled || 0) + staked;
  // MAXED (99) skills are EXCLUDED from the FORTUNE pot: a material farm neither
  // feeds the running pot nor may drain it — the pot stays for un-maxed skills.
  if (machine.progressive && !skillIsMaxed(sk)) feedPot(potGrowth(staked));
  if (outcome.name === 'BONUS') {
    // away = no wheel theatre: pick a side at once (side × bet-per-line, real-slot bonus).
    const sides = (machine.pinwheel && machine.pinwheel.length === 4) ? machine.pinwheel : [10, 30, 90, 110];
    const side = sides[Math.floor(Math.random() * 4)];
    const gross = Math.round(side * betPerLine * boostedPay(1, 'BONUS'));
    const net = gross - staked;
    afkGrantWin(sk, net, outcome, staked, 0, true);
  } else if (outcome.name === 'LOSS') {
    // A level-99 skill is floored at the 99 threshold — a loss only costs the excess.
    const pf = boostFraction('protect');
    const lostRaw = pf > 0 ? Math.max(1, Math.round(staked * CONFIG.PROTECT_FRACTION * pf)) : staked;
    const skFloor = (levelFromXP(state.skills[sk].xp) >= 99) ? CONFIG.MAX_XP : 0;
    const lost = Math.max(0, Math.min(lostRaw, state.skills[sk].xp - skFloor));
    if (lost > 0) removeXP(sk, lost);
    statBump('losses'); statMax('biggestLoss', lost);
  } else {
    let potPay = 0;
    // maxed (99) skills never take the pot — their win is the stake payout only
    if (machine.progressive && outcome.name === 'JACKPOT' && !skillIsMaxed(sk)) potPay = payAndResetPot();
    const gross = computeTierGross(outcome, betPerLine);
    const net = gross - staked;
    afkGrantWin(sk, net, outcome, staked, potPay, false);
  }
  state.afkSpins -= 1;
  scheduleSave();
  if (typeof checkAchievements === 'function') checkAchievements();
  return { outcome: outcome.name, staked };
}
function afkGrantWin(sk, net, outcome, totalBet, potPay, isBonus) {
  applyNetXP(sk, net); // adds if >= 0, removes (99-floored) if < 0
  if (potPay > 0) addXP(sk, potPay);
  const lootId = slotLootDrop(sk, levelFromXP(state.skills[sk].xp));
  if (lootId) addItem(lootId, slotLootCount(totalBet, isBonus));
  const gained = Math.max(0, net) + potPay; // only positive XP counts toward coins
  if (!skillIsMaxed(sk) && gained > 0) addCoins(Math.max(1, Math.round(gained * CONFIG.COIN_RATE_WIN))); // maxed (99): no coins
  statBump('wins'); statMax('biggestWin', gained);
  if (state.stats) state.stats.totalWinnings = (state.stats.totalWinnings || 0) + gained;
  bumpJackpot(outcome && outcome.name); // AFK-spin jackpots count toward the lifetime total too
}
/* ROLL-THEN-EVALUATE (real slot). Roll the 3×4 grid by per-reel FREQUENCY,
   then evaluate every ACTIVE payline left-to-right with WILDS + the fixed
   per-line paytable. The payout is the SUM of every paying line, in
   BET-PER-LINE units — multiple lines can win on one spin (a real-slot hallmark).
   `lineCount` = number of active paylines (first N of PAYLINE_DEFS); `betPerLine`
   is the denomination (the payout units are scaled by it at the call site). */
function rollResult(skill = null, machineId = null, lineCount = 5, betPerLine = 10) {
  const machine = machineId ? machineById(machineId)
    : (typeof state !== 'undefined' && state && state.machine) ? activeMachine()
    : machineById('classic');
  const grid = rollGrid();
  const ev = evaluateGrid(grid, lineCount);
  const name = deriveOutcomeName(ev.linePays, ev.bonus);
  const outcome = {
    name,
    linePays: ev.linePays,
    totalUnits: ev.total,              // sum of all paying lines, in BET-PER-LINE units
    scatterCount: ev.scatterCount,
    bonus: ev.bonus,                   // 3+ 🎁 anywhere → pinwheel BONUS round
    bonusSide: ev.bonus ? (machine.pinwheel || [10, 30, 90, 110]) : null,
    winLineIds: ev.winLineIds,
  };
  // ROGUELITE BLESSING — the ✨ face is PURELY COSMETIC: the outcome above is
  // already decided and settles normally in spin(). It lands on the MIDDLE line
  // when the ~1-in-250 trigger fires and no timed blessing is active (a free gift,
  // never a payout — EV-neutral, so the hidden house edge is untouched).
  let blessed = false;
  if (canRollBlessing() && Math.random() < (CONFIG.ROGUE_CHANCE || 0)) {
    blessed = true;
    const rows = PAYLINE_DEFS[0].rows; // the middle straight
    grid[rows[1]][1] = BLESS_SYM.i;
    grid[rows[2]][2] = BLESS_SYM.i;
    grid[rows[3]][3] = BLESS_SYM.i;
  }
  // Build strips. LAYOUT: [17 random, TOP, MIDDLE, BOTTOM, trailing randoms].
  // Strip index STRIP_RANDOM_CELLS (18) settles on the MIDDLE row. grid[0]=top /
  // [1]=mid / [2]=bottom per reel, so a lit win-line crosses the winning faces
  // exactly. Filler = the unified classic reel set.
  const strips = [];
  const isBonusRound = outcome.name === 'BONUS';
  for (let c = 0; c < 4; c++) {
    const travel = travelCells(c, isBonusRound); // later reels pass more symbols (same speed, stop later)
    const cells = [];
    for (let k = 0; k < CONFIG.STRIP_RANDOM_CELLS - 1; k++) cells.push(randFace());
    cells.push(grid[0][c], grid[1][c], grid[2][c]);
    for (let k = 0; k <= travel; k++) cells.push(randFace()); // travel+1 trailing cells
    strips.push(cells);
  }
  return { outcome, strips, winLines: ev.winLineIds, winLine: (ev.winLineIds[0] || null), blessing: blessed };
}

async function spin() {
  if (slots.spinning || slots.demo) return; // attract-mode demo in flight — let it land
  if (currentTab !== 'slots') return; // auto-spin timers must not fire from other tabs
  if (slots.gamble && slots.gamble.flipping) return; // coin in the air — tap to skip it instead
  // A MAXED (99) skill CAN still be bet on — it's the intended "material farm": wins
  // climb its XP above the 99 line and grant loot/ingredients; losses are floored at
  // the 99 threshold (it can't drop a level). The one restriction is handled at the
  // win sites: a maxed skill pays NO coins (XP + loot only), so it can't farm coins.
  // a pending DOUBLE UP is banked the moment a new spin starts (the win already
  // sits in the skill's XP — banking is a no-op, the button just retires)
  if (slots.gamble && slots.gamble.active) { slots.gamble = { active: false, win: 0, streak: 0, flipping: false }; renderGamble(); }
  clearWinCells(); // the previous spin's glow dies with the new spin
  const sk = state.selectedSkill;
  const free = (state.freeSpins || 0) > 0; // banked spin (✨ FREE SPIN STORM blessing) — no XP risked
  const maxTotal = Math.min(playerMaxBet(), Math.max(1, Math.floor(state.skills[sk].xp)));
  const betPerLine = slots.betPerLine;
  const totalBet = slots.lines * betPerLine;
  const staked = free ? 0 : Math.min(totalBet, maxTotal); // TOTAL bet (lines × bet-per-line), never past your max bet
  if (staked < CONFIG.SLOT_MIN_BET && !free) { renderSlots(); return; }
  if (free) { state.freeSpins -= 1; scheduleSave(); }
  const ref = free ? Math.max(1, totalBet) : staked; // free spins pay out at the bet you set
  slots.spinning = true;
  statBump('spins');
  if (state.stats) state.stats.xpGambled = (state.stats.xpGambled || 0) + staked; // lifetime XP risked
  audio.ensure();
  const machine = activeMachine();
  const el = $('#machine');
  el.classList.add('spinning');
  el.style.setProperty('--accent', machine.accent); // machine theme carries the spin
  renderSlots();
  $('#result-banner').classList.remove('show'); // reserved slot stays put; only the content hides
  hideWinLine();
  setPaylinesVisible(false); // the sizing overlay retires the instant the reels turn
  $('#machine-msg').textContent = machine.name + ' — the reels turn…';
  $('#machine-msg').className = 'machine-msg';

  audio.spinStart();
  const { outcome, strips, winLines, blessing } = rollResult(sk, machine.id, slots.lines, betPerLine); // roll the grid, then evaluate the active paylines
  const isBonus = outcome.name === 'BONUS';
  // BONUS: the LAST reel settles in slow motion — the 3rd gift dangles in the
  // window long enough for the player to actually feel it land.
  const durs = isBonus
    ? [CONFIG.REEL_SPIN_BASE_MS,
       CONFIG.REEL_SPIN_BASE_MS + CONFIG.REEL_SPIN_STEP_MS,
       CONFIG.REEL_SPIN_BASE_MS + 2 * CONFIG.REEL_SPIN_STEP_MS,
       CONFIG.BONUS_SLOW_REEL_MS]
    : null;
  renderStrips(strips);
  void document.querySelector('.reel-frame').offsetHeight; // force reflow
  settleStrips(durs);
  if (autofastActive() && !isBonus) fastForwardReels(); // AUTO FAST (owned + toggle ON): snap to the result — bonus rounds keep their tension
  // reel clunks land as each reel settles (staggered with the settle durations)
  for (let r = 0; r < 4; r++) {
    const ms = durs ? durs[r] : (CONFIG.REEL_SPIN_BASE_MS + r * CONFIG.REEL_SPIN_STEP_MS);
    audio.clunk(ms / 1000);
  }
  const settleWait = isBonus ? CONFIG.BONUS_SLOW_REEL_MS + 700 : (autofastActive() ? CONFIG.AUTOFAST_SETTLE_MS : CONFIG.REEL_SETTLE_WAIT_MS);
  await waitForSettle(settleWait); // resolves early if the player taps to fast-forward
  audio.spinStop();
  el.classList.remove('spinning');
  // the FORTUNE pot is fed by every FORTUNE spin, win or lose — EXCEPT maxed (99)
  // skills: a material farm neither feeds the running pot nor may drain it.
  if (machine.progressive && !skillIsMaxed(sk)) feedPot(potGrowth(staked));

  if (blessing) {
    // ✨ BLESSING — the roguelite moment. The gift choice plays FIRST (the big
    // feeling), then the spin's own win/loss settles underneath it. Auto-spin
    // gets a 10 s pick window, then the window closes (nothing granted) and the
    // spins resume; a manual spin waits as long as the player needs.
    el.classList.add('bless-live');
    const chosen = await runBlessingRound();
    el.classList.remove('bless-live');
    if (chosen) {
      applyBlessing(chosen);
      const b = (CONFIG.ROGUE_BLESSINGS || []).find(x => x.id === chosen);
      confetti(90); coinRain(14); screenFlash('#7cb6ff'); vibrate([40, 60, 90, 40, 140]);
      audio.big();
      el.classList.add('jackpot'); setTimeout(() => el.classList.remove('jackpot'), 1800);
      $('#machine-msg').textContent = `✨ BLESSING: ${b ? b.name : chosen}!`;
      $('#machine-msg').className = 'machine-msg good';
    } else {
      // auto-spin window expired — nothing granted, spins roll on
      $('#machine-msg').textContent = 'The blessing slipped away… the reels roll on.';
      $('#machine-msg').className = 'machine-msg';
    }
  }

  if (outcome.name === 'BONUS') {
    // 3 GIFT SYMBOLS — the BONUS ROUND. The pinwheel side is decided fair
    // (1/4 each) BEFORE the animation; the four sides average exactly the
    // BONUS pay, so this pays like the table — but it FEELS ten times the size.
    el.classList.add('bonus-live');
    const sideIdx = await runBonusRound(machine);
    el.classList.remove('bonus-live');
    const sides = (machine && Array.isArray(machine.pinwheel) && machine.pinwheel.length === 4) ? machine.pinwheel : [10, 30, 90, 110];
    const side = sides[sideIdx];
    const gross = Math.round(side * betPerLine * boostedPay(1, 'BONUS')); // side × bet-per-line × boosts
    const net = gross - staked;
    applyNetXP(sk, net);
    const lootN = slotLootCount(staked, true);
    const lootId = slotLootDrop(sk, levelFromXP(state.skills[sk].xp));
    if (lootId) addItem(lootId, lootN);
    // maxed (99) skill: NO coins (XP + loot only) — it can't be used as a coin farm
    const maxedWin = skillIsMaxed(sk);
    const winCoins = maxedWin ? 0 : Math.max(0, Math.round(Math.max(0, net) * CONFIG.COIN_RATE_WIN));
    if (winCoins > 0) addCoins(winCoins);
    addHeat(CONFIG.HEAT_PER_WIN);
    // the biggest moment in the game — the whole device celebrates
    audio.bonusWin();
    confetti(170); coinRain(26); screenFlash(machine.accent);
    vibrate([60, 50, 90, 50, 140, 50, 260]);
    el.classList.add('jackpot'); setTimeout(() => el.classList.remove('jackpot'), 2800);
    particleBurst(50, machine.accent); particleBurst(36, '#ffd97a'); reelFlash();
    const parts = [`BONUS ×${side} of ${fmt(betPerLine)} bet → ${fmt(gross)} XP`];
    if (lootId) parts.push(`+${lootN} ${ITEMS[lootId].name}`);
    if (winCoins > 0) parts.push(`+${winCoins} 🪙`);
    applyNameplateJackpotColor(jackpotColorForOutcome('BONUS', machine.accent));
    const paid = gross;
    statBump('wins'); statMax('biggestWin', gross);
    if (state.stats) state.stats.totalWinnings = (state.stats.totalWinnings || 0) + gross;
    slots.gamble = { active: !slots.auto && gross >= CONFIG.GAMBLE_MIN_NET && gross <= CONFIG.GAMBLE_MAX_NET, win: gross, streak: 0, flipping: false, skill: sk };
    showBanner({ name: 'BONUS' }, parts.join('  '), { countUp: true, paid, bonus: true, why: whyNote(outcome.linePays) });
    renderGamble();
    { const rmap = runMap(outcome.linePays); for (const id of winLines) showWinLine(id, rmap[id] || 4); }
    highlightWinCells(outcome.linePays);
    $('#machine-msg').textContent = `BONUS ROUND ×${side}! PAID ${fmt(paid)} XP to ${SKILL_META[sk].name}`;
    $('#machine-msg').className = 'machine-msg good';
    floatXP(`+${fmt(paid)} XP`, 'gain');
  } else if (outcome.name === 'LOSS') {
    // XP Shield: a shielded loss costs only (level-ramped fraction) of the stake. A level-99
    // skill is floored at the 99 threshold — it can't drop below it — so a loss only costs excess.
    const pf = boostFraction('protect');
    const lostRaw = pf > 0 ? Math.max(1, Math.round(staked * CONFIG.PROTECT_FRACTION * pf)) : staked;
    const skFloor = (levelFromXP(state.skills[sk].xp) >= 99) ? CONFIG.MAX_XP : 0;
    const lost = Math.max(0, Math.min(lostRaw, state.skills[sk].xp - skFloor));
    if (lost > 0) removeXP(sk, lost);
    addHeat(-CONFIG.HEAT_LOSS_DECAY); // a loss bleeds the streak hard
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 500);
    audio.lose();
    vibrate(60); // a loss is felt before it's read
    statBump('losses'); statMax('biggestLoss', lost);
    slots.gamble = { active: false, win: 0, streak: 0, flipping: false };
    // REAL-SLOT readout: a blank shows "NO LUCK" and NO number anywhere. The
    // stake is already off the skill silently (halved when the Shield is
    // active) — the player simply never sees a loss total.
    showBanner(outcome, null);
    renderGamble();
    if (skFloor === CONFIG.MAX_XP && lost === 0) {
      $('#machine-msg').textContent = `${SKILL_META[sk].name} is 99-locked — nothing to lose here. You're farming materials, not gambling.`;
      $('#machine-msg').className = 'machine-msg good';
    } else if (boostActive('protect')) {
      $('#machine-msg').textContent = 'The Shield absorbed the hit — this one cost less.';
      $('#machine-msg').className = 'machine-msg';
    } else {
      $('#machine-msg').textContent = 'No luck this spin.';
      $('#machine-msg').className = 'machine-msg';
    }
  } else {
    // FORTUNE jackpot: the whole pot rides along on top of the 40× payout — but a
    // maxed (99) skill never takes it: its XP is stake-payout-only, the pot stays.
    let potPay = 0;
    if (machine.progressive && outcome.name === 'JACKPOT' && !skillIsMaxed(sk)) potPay = payAndResetPot();
    // Real-slot payout: the SUM of every paying line × bet-per-line, boosts applied.
    // It can be MORE or LESS than the total bet — that's the authentic house edge.
    const gross = computeTierGross(outcome, betPerLine);
    const net = gross - staked;
    // XP Shield: if this spin nets out as a LOSS, the shield cuts the loss in half —
    // the SAME rule a blank uses (see the LOSS branch). Before this, a line that paid
    // less than the bet skipped the shield entirely, so a shielded player still lost
    // the full net. The shield halves whatever you'd have lost, so a shielded loss is
    // always ≤ 50% of the bet (worst case = a blank).
    const pf = boostFraction('protect');
    const netApplied = (net < 0 && pf > 0) ? -Math.max(1, Math.round(-net * CONFIG.PROTECT_FRACTION * pf)) : net;
    applyNetXP(sk, netApplied); // adds if >= 0, removes (99-floored) if < 0
    if (potPay > 0) addXP(sk, potPay);
    const lootN = slotLootCount(staked, false);
    const lootId = slotLootDrop(sk, levelFromXP(state.skills[sk].xp));
    if (lootId) addItem(lootId, lootN);
    // maxed (99) skill: NO coins (XP + loot only) — it can't be used as a coin farm
    const maxedWin = skillIsMaxed(sk);
    const winCoins = maxedWin ? 0 : Math.max(0, Math.round(Math.max(0, net + potPay) * CONFIG.COIN_RATE_WIN));
    if (winCoins > 0) addCoins(winCoins);
    addHeat(CONFIG.HEAT_PER_WIN);
    // ---- REAL-SLOT READOUT: a line that paid is a WIN, always. The banner and
    //      the pinned WIN ROW show the GROSS payout only — the stake was already
    //      off the skill silently (the Shield halves it when the spin nets a
    //      loss), and the player is never shown a net total or a loss number. ----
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
    applyNameplateJackpotColor(jackpotColorForOutcome(outcome.name, machine.accent));
    statBump('wins'); statMax('biggestWin', gross + potPay);
    if (state.stats) state.stats.totalWinnings = (state.stats.totalWinnings || 0) + gross + potPay;
    bumpJackpot(outcome.name); // lifetime jackpots landed (MINOR/MAJOR/MEGA/JACKPOT only)
    const parts = [];
    // The "WON <amount> XP" lives in the pinned WIN ROW above; the banner carries
    // the tier (title) + loot so the win amount isn't printed twice on one spin.
    if (potPay > 0) parts.push('👑 POT +' + fmt(potPay) + ' XP');
    if (lootId) parts.push(`+${lootN} ${ITEMS[lootId].name}`);
    if (winCoins > 0) parts.push(`+${winCoins} 🪙`);
    const big = outcome.name === 'MEGA' || outcome.name === 'JACKPOT';
    const paid = gross + potPay; // TOTAL payout the player sees
    // DOUBLE UP — offered on manual wins only; auto-spin banks the win instantly.
    // The RISKED AMOUNT is the gross win itself — a real slot lets you double
    // any win, however small it is against your total bet.
    const gActive = !slots.auto && gross >= CONFIG.GAMBLE_MIN_NET && gross <= CONFIG.GAMBLE_MAX_NET;
    slots.gamble = { active: gActive, win: gActive ? gross : 0, streak: 0, flipping: false, skill: sk };
    showBanner(outcome, parts.join('  '), { countUp: big, paid, staked, why: whyNote(outcome.linePays) });
    renderGamble();
    { const rmap = runMap(outcome.linePays); for (const id of winLines) showWinLine(id, rmap[id] || 4); } // the bright line traces ONLY the winning faces
    highlightWinCells(outcome.linePays); // only the paying faces glow; the rest dim
    const tierWord = outcome.name === 'JACKPOT' ? 'JACKPOT' : 'WIN'; // a fruit win is a regular WIN, never a "mini jackpot"
    $('#machine-msg').textContent = `${tierWord}! ${fmt(gross)} XP to ${SKILL_META[sk].name}${potPay ? ' + POT' : ''}`;
    $('#machine-msg').className = 'machine-msg good';
    floatXP(`+${fmt(paid)} XP`, 'gain');
  }
  slots.spinning = false;
  renderSlots(); renderGrid(); renderInv();
  if (currentTab === 'zones') renderZones();
  checkAchievements(); // spin crossed a milestone? pay it out
  // auto-spin: keep firing while enabled, on the Slots tab, and still affordable
  if (slots.auto && currentTab === 'slots') {
    clearTimeout(slots._autoT);
    slots._autoT = setTimeout(() => {
      if (slots.auto && currentTab === 'slots' && !slots.spinning) spin();
    }, 700);
  }
  scheduleDemo(); // idle long enough after this and the machine starts showing off
}

/* ---------------- BONUS ROUND (3 🎁 gifts → the pinwheel) ----------------
   The winning side is decided FAIRLY (uniform 1/4) BEFORE the animation —
   the wheel is pure theatre. Each machine's four sides AVERAGE exactly its
   BONUS pay, so the round is EV-neutral: the hidden house edge the tables
   were tuned for stays exactly where it was.
   • tap the wheel (or anywhere on the round) to spin it
   • tap AGAIN while it's turning to land it fast (Vegas fast-forward)
   • auto-spin resolves the round by itself and never blocks the player */
let _wheel = { spun: false, done: false, timer: null, sides: [10, 30, 90, 110], idx: 0, resolve: null };
function buildBonusWheel(sides, machine) {
  const el = $('#bm-wheel');
  if (!el) return;
  el.style.transition = 'none';
  el.style.transform = 'rotate(0deg)';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  const R = 98;
  // segment i is centered on the 12 o'clock axis when i=0; angles are CLOCKWISE
  // from the top, so the pointer (at top) lands on segment i when the wheel's
  // final rotation R satisfies (i·90 + 45 + R) ≡ 0 (mod 360).
  const pt = (a, r) => {
    const rad = a * Math.PI / 180;
    return (100 + r * Math.sin(rad)).toFixed(2) + ',' + (100 - r * Math.cos(rad)).toFixed(2);
  };
  for (let i = 0; i < 4; i++) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', `M100,100 L${pt(i * 90 - 45, R)} A${R},${R} 0 0 1 ${pt(i * 90 + 45, R)} Z`);
    p.setAttribute('class', 'bm-seg' + (i % 2 ? ' bm-seg-b' : ' bm-seg-a'));
    p.dataset.seg = String(i);
    svg.appendChild(p);
    const rad = (i * 90) * Math.PI / 180;
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', (100 + 60 * Math.sin(rad)).toFixed(2));
    t.setAttribute('y', (100 - 60 * Math.cos(rad)).toFixed(2));
    t.setAttribute('class', 'bm-label');
    t.textContent = '×' + sides[i];
    svg.appendChild(t);
  }
  const hub = document.createElementNS(NS, 'circle');
  hub.setAttribute('cx', 100); hub.setAttribute('cy', 100); hub.setAttribute('r', 15);
  hub.setAttribute('class', 'bm-hub');
  svg.appendChild(hub);
  el.innerHTML = '';
  el.appendChild(svg);
  if (machine) el.style.setProperty('--bm-accent', machine.accent);
  const sub = $('#bm-sub');
  if (sub) sub.textContent = (machine ? machine.name : 'BONUS') + ' — the wheel pays × your bet';
}
function runBonusRound(machine) {
  const sides = (machine && Array.isArray(machine.pinwheel) && machine.pinwheel.length === 4)
    ? machine.pinwheel.slice() : [10, 30, 90, 110];
  _wheel = { spun: false, done: false, timer: null, sides,
             idx: Math.floor(Math.random() * sides.length), resolve: null };
  buildBonusWheel(sides, machine);
  const modal = $('#bonus-modal');
  if (modal) modal.classList.remove('hidden');
  if (document.body) document.body.classList.add('bonus-open');
  return new Promise(res => {
    _wheel.resolve = res;
    if (slots.auto) {
      // auto-spin: the round banks itself — a flash of the wheel, then the payout
      _wheel.timer = setTimeout(() => { settleBonusWheel(120); closeBonusRound(); }, 380);
    }
  });
}
// First tap: spin. Second tap (while turning): land it NOW.
function spinBonusWheel() {
  if (!_wheel || _wheel.done || !_wheel.resolve) return;
  if (_wheel.spun) { fastForwardWheel(); return; }
  _wheel.spun = true;
  const rot = 3 * 360 + (315 - _wheel.idx * 90) + (Math.random() * 44 - 22);
  const el = $('#bm-wheel');
  if (el) {
    el.style.transition = `transform ${(CONFIG.BONUS_SPIN_MS / 1000).toFixed(2)}s cubic-bezier(0.16, 0.8, 0.24, 1)`;
    void el.offsetHeight;
    el.style.transform = `rotate(${rot.toFixed(1)}deg)`;
  }
  audio.wheelSpin();
  vibrate(20);
  clearTimeout(_wheel.timer);
  _wheel.timer = setTimeout(landBonusWheel, CONFIG.BONUS_SPIN_MS);
}
function fastForwardWheel() {
  if (!_wheel || !_wheel.spun || _wheel.done) return;
  clearTimeout(_wheel.timer);
  const rot = 3 * 360 + (315 - _wheel.idx * 90); // dead-center landing for a clean fast-forward
  const el = $('#bm-wheel');
  if (el) {
    el.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.85, 0.3, 1)';
    el.style.transform = `rotate(${rot.toFixed(1)}deg)`;
  }
  audio.fastClack();
  _wheel.timer = setTimeout(landBonusWheel, 280);
}
function landBonusWheel() {
  if (!_wheel || _wheel.done) return;
  _wheel.done = true;
  const el = $('#bm-wheel');
  const winSeg = el ? el.querySelector(`[data-seg="${_wheel.idx}"]`) : null;
  if (winSeg) winSeg.classList.add('bm-win');
  if (el) el.querySelectorAll('.bm-seg').forEach(s => { if (s !== winSeg) s.classList.add('bm-dim'); });
  audio.wheelLand();
  vibrate([30, 40, 60]);
  setTimeout(closeBonusRound, 1000); // let the winner glow before the payout explodes
}
function settleBonusWheel(ms) {
  // auto-spin: snap the wheel onto the winning side — a flash, not a wait
  if (!_wheel) return;
  const rot = 3 * 360 + (315 - _wheel.idx * 90);
  const el = $('#bm-wheel');
  if (!el) return;
  el.style.transition = `transform ${Math.max(0.1, (ms || 120) / 1000)}s ease-out`;
  void el.offsetHeight;
  el.style.transform = `rotate(${rot.toFixed(1)}deg)`;
  const winSeg = el.querySelector(`[data-seg="${_wheel.idx}"]`);
  if (winSeg) winSeg.classList.add('bm-win');
}
function closeBonusRound() {
  const modal = $('#bonus-modal');
  if (modal) modal.classList.add('hidden');
  if (document.body) document.body.classList.remove('bonus-open');
  const r = _wheel.resolve;
  _wheel.resolve = null;
  if (r) r(_wheel.idx);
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
    btn.textContent = `⚡ RISK ${fmt(g.win)} XP → ${fmt(g.win * 2)}`;
  } else {
    btn.classList.add('hidden');
  }
}
/* BANNER WIN readout — the GROSS win amount now lives on the result banner over
   the reels (the pinned win-row is now JUST the full-width DOUBLE UP button).
   state: 'win' | 'doubled' | 'lost'. Empty text hides the line. */
function setBannerWin(text, state) {
  const wv = $('#rb-win');
  if (!wv) return;
  wv.textContent = text || '';
  wv.className = 'rb-win' + (text ? ' ' + (state || 'win') : '');
}
async function doGamble() {
  if (!canGamble()) return;
  const g = slots.gamble;
  const win = g.win; // the GROSS payout this fair coin risks
  g.flipping = true;
  renderGamble();
  audio.toss();
  const sk = g.skill || state.selectedSkill; // captured at SPIN time — switching skills mid-coin-flip can no longer redirect the XP
  const heads = await flipCoin();
  g.flipping = false;
  statBump('gambles');
  if (heads) {
    statBump('gambleWins');
    g.streak += 1;
    addXP(sk, win); // the extra win on top of what the spin already paid
    if (state.stats) state.stats.totalWinnings = (state.stats.totalWinnings || 0) + win;
    g.win = gambleOutcome(win, true);
    audio.heads();
    audio.coinClink(9);
    confetti(24);
    coinRain(16);
    vibrate(35);
    const b = $('#result-banner');
    if (b) { b.classList.remove('lost', 'risk-lost'); b.classList.add('doubled'); }
    $('#rb-tier').textContent = 'RISK IT ×' + Math.pow(2, g.streak) + ' ✓';
    setBannerWin('WON ' + fmt(g.win) + ' XP', 'doubled');
    $('#rb-loot').textContent = `banked at ×${Math.pow(2, g.streak)} — risk again to go further`;
    floatXP(`+${fmt(win)} XP`, 'gain');
    // streak cap hit → the win is banked, the button retires
    if (g.streak >= CONFIG.GAMBLE_MAX_STREAK) {
      g.active = false;
      showToast('BANKED', `×${Math.pow(2, g.streak)} — ${fmt(g.win)} XP banked. The house tips its hat.`);
    }
  } else {
    removeXP(sk, win); // the win is erased — the spin settles as a plain loss
    g.win = 0;
    g.active = false;
    audio.tails();
    vibrate([40, 60, 40]);
    const b = $('#result-banner');
    if (b) { b.classList.remove('doubled'); b.classList.add('risk-lost'); }
    $('#rb-tier').textContent = 'RISK LOST';
    setBannerWin('the coin fell the wrong way — the win is gone', 'lost');
    $('#rb-loot').textContent = 'the winnings are gone — your loot is kept';
    showToast('RISK LOST', 'The coin fell the wrong way. The win is gone — your loot is kept.');
  }
  checkAchievements();
  renderGamble();
  renderSlots(); renderGrid();
  scheduleSave();
}
function showBanner(tier, lootText, opts = {}) {
  const b = $('#result-banner');
  b.classList.remove('lost', 'jackpot', 'plain', 'doubled', 'risk-lost', 'bonus',
                     'win-low', 'win-medium', 'win-high', 'win-minor', 'win-major', 'win-mega', 'win-jackpot');
  if (tier.name === 'JACKPOT') b.classList.add('jackpot');
  if (opts.bonus || tier.name === 'BONUS') b.classList.add('bonus');
  const isLoss = tier.name === 'LOSS';
  if (isLoss) b.classList.add('lost');
  // WIN COLOR — the nameplate takes the color of the result it's celebrating:
  //  · NAMED JACKPOTS (MINOR/MAJOR/MEGA/JACKPOT) match the SAME color as their
  //    icon in the "JACKPOTS YOU CAN WIN" strip, so the plate reads as that icon.
  //  · NORMAL WINS (the internal MINI tier, a plain low-fruit 3/4-of) are colored
  //    by VALUE — low=grey / medium=green / high=red — via the payout÷total-bet
  //    ratio (universal across bet sizes & zones).
  if (!isLoss && tier.name !== 'BONUS') {
    const NAMED = { MINOR: 1, MAJOR: 1, MEGA: 1, JACKPOT: 1 };
    if (NAMED[tier.name]) b.classList.add('win-' + tier.name.toLowerCase());
    else b.classList.add('win-' + normalWinValueTier(opts.paid, opts.staked));
  }
  // A fruit win (the internal "MINI" tier — low-fruit 3/4-of) is a REGULAR WIN,
  // not a jackpot: it reads "WIN". The named JACKPOTS are MINOR / MAJOR / MEGA /
  // JACKPOT (see the "JACKPOTS YOU CAN WIN" strip); the top tier reads
  // "JACKPOT" alone.
  let label;
  if (isLoss) label = 'NO LUCK';
  else if (tier.name === 'BONUS') label = 'BONUS WIN';
  else if (tier.name === 'JACKPOT') label = 'JACKPOT';
  else label = 'WIN';
  $('#rb-tier').textContent = label;
  // GROSS win amount on the banner (moved off the pinned win-row). Losses show
  // NO number anywhere — the stake already left the skill silently.
  const rw = $('#rb-win');
  if (rw) {
    if (isLoss) { rw.textContent = ''; rw.className = 'rb-win'; }
    else if (opts.paid) {
      rw.className = 'rb-win win';
      if (opts.countUp) countUp(rw, opts.paid, 650, 'WON '); // MEGA/JACKPOT tallies up
      else rw.textContent = 'WON ' + fmt(opts.paid) + ' XP';
    } else { rw.textContent = ''; rw.className = 'rb-win'; }
  }
  // "Why did this pay?" — the exact faces that made the combo (empty on losses).
  const rwhy = $('#rb-why');
  if (rwhy) {
    const why = (!isLoss && opts.why) ? opts.why : '';
    rwhy.textContent = why;
    rwhy.classList.toggle('has', !!why);
  }
  $('#rb-loot').textContent = lootText || '';
  b.classList.add('show');
}

/* ---------------- TAB 3 : ZONES ---------------- */
function renderZones() {
  const list = $('#zone-list');
  list.innerHTML = '';
  const total = totalLevels();
  const pm = $('#zone-personal-max');
  if (pm) pm.textContent = fmt(playerMaxBet()) + ' XP';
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
          ${(state.lifetime && state.lifetime[z.id]) ? '<span class="zc-badge life">LIFETIME</span>' : ''}
          ${unlocked ? '<span class="zc-badge unl">UNLOCKED</span>' : '<span class="zc-badge lck">LOCKED</span>'}
        </div>
      </div>
      <div class="zc-range">Total level ${z.min}–${z.max}</div>
      <div class="zc-maxbet">Base max bet: ${fmt(maxBetForZone(z))} XP — every line and denomination is open in every zone; only the ceiling moves.</div>
      <div class="zc-desc">${z.desc}</div>
      ${(unlocked || (state.lifetime && state.lifetime[z.id])) && !isCurrent ? `<button class="ir-btn" data-zone="${z.id}">GO TO ${z.name.toUpperCase()}</button>` : ''}
    `;
    const goBtn = card.querySelector('[data-zone]');
    if (goBtn) goBtn.addEventListener('click', () => setZone(z.id)); // one path for every zone move
    list.appendChild(card);
  }
  // progress bar — while a next zone exists: progress toward it. Once every zone is
  // unlocked (total >= Varrook's min), the bar shows progress TO MAX (2277), so the
  // endgame always has a visible runway.
  const cur = ZONES.find(z => z.id === state.zone) || ZONES[0];
  const next = ZONES.find(z => z.min > total);
  const lastZone = ZONES[ZONES.length - 1];
  let base, top, nextLabel;
  if (next) {
    base = cur.min; top = next.min - 1;
    nextLabel = `NEXT ZONE: ${next.name.toUpperCase()} AT ${next.min}`;
  } else {
    base = lastZone.min; top = lastZone.max;
    nextLabel = total >= lastZone.max
      ? 'ALL ZONES MAXED — 2277 TOTAL LEVEL'
      : `MAX ZONE UNLOCKED — RUNWAY TO ${lastZone.max} TOTAL`;
  }
  const pct = Math.max(0, Math.min(100, ((total - base) / Math.max(1, top - base)) * 100));
  $('#zp-fill').style.width = pct + '%';
  $('#zp-total').textContent = 'TOTAL LEVEL ' + total;
  $('#zp-next').textContent = nextLabel;
  // brand sub
  $('#brand-zone-sub').textContent = cur.name;
}

/* ---------------- TAB 4 : INVENTORY ---------------- */
/* ---------------- RECIPE CHAINS (Pack tab) ----------------
   For every finished good, walk its producer backwards to build the full
   `raw → … → final` path. Only chains the player holds something on are shown,
   so the dropdown always answers: "here is what YOUR materials lead to." */
function chainOf(itemId, seen) {
  const stages = [];
  const se = seen || new Set();
  const it = ITEMS[itemId];
  if (se.has(itemId)) { stages.push({ id: itemId, skill: it ? it.skill : null }); return stages; }
  se.add(itemId);
  const prods = findProducers(itemId);
  if (!prods.length) { stages.push({ id: itemId, skill: it ? it.skill : null }); return stages; }
  const m = prods[0].method; // lowest level requirement = the real entry point
  const needs = Object.keys(m.needs || {});
  if (!needs.length) { stages.push({ id: itemId, skill: m.skill }); return stages; }
  const main = needs[0];
  const base = chainOf(main, se);
  base.push({ id: itemId, skill: m.skill, subs: needs.slice(1) });
  return base;
}
function buildChains() {
  const finals = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'final');
  const out = [];
  for (const f of finals) {
    const stages = chainOf(f);
    const held = stages.filter(s => invCount(s.id) > 0);
    if (!held.length) continue; // only chains the player holds something on
    out.push({ final: f, stages, heldCount: held.length, holdsFinal: invCount(f) > 0 });
  }
  out.sort((a, b) => (b.holdsFinal - a.holdsFinal) || (b.heldCount - a.heldCount) || ITEMS[a.final].name.localeCompare(ITEMS[b.final].name));
  return out;
}
function renderChains() {
  const list = $('#inv-chains'), badge = $('#chains-count');
  if (!list) return;
  const chains = buildChains();
  if (badge) badge.textContent = chains.length ? ` (${chains.length})` : '';
  if (!chains.length) {
    list.innerHTML = '<div class="chains-empty">Nothing yet — win raw ingredients on the Slots or train on the Train tab, and the full paths from raw material to finished good will appear here.</div>';
    return;
  }
  const frac = consumeFraction();
  list.innerHTML = chains.map(c => {
    const refund = Math.round(ITEMS[c.final].xp * frac);
    const stagesHtml = c.stages.map(s => {
      const n = invCount(s.id);
      const sub = (s.subs || []).map(x => ITEMS[x] ? `<span class="chain-sub" title="also needs ${ITEMS[x].name}">+${ITEMS[x].icon}</span>` : '').join('');
      // Every stage is a JUMP target: tap it to route the Train tab to the exact
      // method that produces THIS item (jumpToSource picks the most accessible
      // producer). Works for every item in the chain — raw base up to the final.
      return `<span class="chain-stage ${n > 0 ? 'held' : ''} ${s.id === c.final ? 'is-final' : ''} chain-jumpable" role="button" data-chain-jump="${s.id}" title="Tap to jump to the method that makes ${ITEMS[s.id] ? ITEMS[s.id].name : s.id}">
        <span class="cs-top">${ITEMS[s.id] ? ITEMS[s.id].icon : '?'} ${ITEMS[s.id] ? ITEMS[s.id].name : s.id}${n > 0 ? ` <b class="cs-n">×${fmt(n)}</b>` : ''}${sub}<span class="cs-jump" title="Tap to jump to the training method that makes this" aria-hidden="true">⚡</span></span>
        <span class="cs-skill">${s.skill && SKILL_META[s.skill] ? SKILL_META[s.skill].icon + ' ' + SKILL_META[s.skill].name : '—'}</span>
      </span>`;
    }).join('<span class="chain-arrow">→</span>');
    const eat = c.holdsFinal
      ? `<span class="chain-eat">
           <button class="ir-btn" data-consume="${c.final}" data-n="1">EAT 1</button>
           <button class="ir-btn" data-consume="${c.final}" data-n="max">EAT ALL</button>
           <span class="chain-refund">+${fmt(refund)} XP to ${ITEMS[c.final].chain.map(k => SKILL_META[k].name).join('+')}</span>
         </span>`
      : '<span class="chain-locked">finish the last step to consume</span>';
    return `<div class="chain-row">${stagesHtml}${eat}</div>`;
  }).join('');
  // wire consume buttons inside the chains panel
  list.querySelectorAll('[data-consume]').forEach(b => {
    b.addEventListener('click', () => {
      const id = b.dataset.consume;
      const n = b.dataset.n === 'max' ? invCount(id) : parseInt(b.dataset.n, 10);
      doConsume(id, Math.min(n, invCount(id)));
    });
  });
  // wire the JUMP-TO-TRAIN affordance on every recipe stage: tapping a stage
  // routes the Train tab to the exact method that produces THAT specific item.
  // (jumpToSource switches tabs, selects the skill+method, and toasts the route.)
  list.querySelectorAll('[data-chain-jump]').forEach(st => {
    st.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = st.dataset.chainJump;
      if (!id) return;
      audio.click();
      jumpToSource(id);
    });
  });
}

/* One pack row (raw or finished) — shared by the raw dropdown and the finished list. */
function invRow(id) {
  const it = ITEMS[id];
  const n = invCount(id);
  const row = document.createElement('div');
  row.className = 'inv-row';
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
  return row;
}
let invRawOpen = false; // RAW INGREDIENTS dropdown state (closed by default; survives re-renders)
function renderInv() {
  const box = $('#inv-groups');
  box.innerHTML = '';
  const rawRows = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'raw' && invCount(id) > 0);
  const finalRows = Object.keys(ITEMS).filter(id => ITEMS[id].kind === 'final' && invCount(id) > 0);
  let anyAtAll = false;
  // ---- RAW INGREDIENTS — wrapped in a dropdown so the pack stays uncluttered ----
  if (rawRows.length) {
    anyAtAll = true;
    const toggle = document.createElement('button');
    toggle.className = 'chains-btn raw-toggle';
    toggle.type = 'button';
    toggle.id = 'raw-toggle';
    toggle.setAttribute('aria-expanded', invRawOpen ? 'true' : 'false');
    const rawTotal = rawRows.reduce((a, id) => a + invCount(id), 0);
    toggle.innerHTML = `🧺 RAW INGREDIENTS<span class="chains-count"> (${fmt(rawTotal)})</span><span class="chains-caret">${invRawOpen ? '▴' : '▾'}</span>`;
    toggle.addEventListener('click', () => {
      invRawOpen = !invRawOpen;
      const list = $('#inv-raw');
      if (list) list.classList.toggle('hidden', !invRawOpen);
      toggle.setAttribute('aria-expanded', invRawOpen ? 'true' : 'false');
      const caret = toggle.querySelector('.chains-caret');
      if (caret) caret.textContent = invRawOpen ? '▴' : '▾';
      audio.click();
    });
    box.appendChild(toggle);
    const list = document.createElement('div');
    list.className = 'chains-list' + (invRawOpen ? '' : ' hidden');
    list.id = 'inv-raw';
    for (const id of rawRows) list.appendChild(invRow(id));
    box.appendChild(list);
  }
  // ---- FINISHED GOODS — always visible (the consume action lives here) ----
  if (finalRows.length) {
    anyAtAll = true;
    const head = document.createElement('div');
    head.className = 'inv-group-head';
    head.textContent = 'FINISHED GOODS — CONSUME FOR 1/10 XP';
    box.appendChild(head);
    for (const id of finalRows) box.appendChild(invRow(id));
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
  renderChains(); // keep the recipe-chains dropdown in sync with the pack
  renderPets();   // keep the COLLECTED PETS board in sync with the pack
  renderCapes();  // keep the MASTERED CAPE board in sync with the pack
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
  const cf = boostFraction('consume'); // Big Appetite: 1/5 (0.20) at L5, 0.12 at L1, scales by level
  return cf > 0 ? (CONFIG.CONSUME_FRACTION + (CONFIG.CONSUME_BOOSTED - CONFIG.CONSUME_FRACTION) * cf) : CONFIG.CONSUME_FRACTION;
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
/* ---------------- SHOP GROUPING (collapsible categories) -----------------
   Each category of buyable is its own section with a tappable header. The open/
   closed state persists in state.ui.shopCollapsed (group id -> bool), so any
   re-render — buy, claim, or the 1s countdown expiring a boost — re-applies the
   player's chosen layout. Default: every group open, so nothing is hidden by
   surprise; the player minimises what they want and it sticks. */
function shopGroup(id, icon, title, summary, bodyEl) {
  const collapsed = !!(state.ui && state.ui.shopCollapsed && state.ui.shopCollapsed[id]);
  const g = document.createElement('section');
  g.className = 'shop-group';
  g.dataset.id = id;
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'shop-group-head' + (collapsed ? ' collapsed' : '');
  head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  head.innerHTML =
    `<span class="sg-caret" aria-hidden="true">▾</span>` +
    `<span class="sg-icon">${icon}</span>` +
    `<span class="sg-title">${title}</span>` +
    (summary ? `<span class="sg-summary">${summary}</span>` : '') +
    `<span class="sg-hint">${collapsed ? 'SHOW' : 'HIDE'}</span>`;
  bodyEl.className = 'shop-group-body' + (collapsed ? ' hidden' : '');
  head.addEventListener('click', () => toggleShopGroup(id));
  g.appendChild(head); g.appendChild(bodyEl);
  return g;
}
function toggleShopGroup(id) {
  if (!state) return;
  state.ui = state.ui || {};
  if (!state.ui.shopCollapsed || typeof state.ui.shopCollapsed !== 'object') state.ui.shopCollapsed = {};
  state.ui.shopCollapsed[id] = !state.ui.shopCollapsed[id];
  const collapsed = !!state.ui.shopCollapsed[id];
  const g = document.querySelector(`.shop-group[data-id="${id}"]`);
  if (g) {
    const head = g.querySelector('.shop-group-head');
    const body = g.querySelector('.shop-group-body');
    const hint = head && head.querySelector('.sg-hint');
    head.classList.toggle('collapsed', collapsed);
    head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (hint) hint.textContent = collapsed ? 'SHOW' : 'HIDE';
    body.classList.toggle('hidden', collapsed);
  }
  if (typeof audio !== 'undefined') audio.click();
  save(false); // persist the shop layout quietly (no "saved" flash)
}
function renderShop() {
  const list = $('#shop-list');
  if (!list) return;
  list.innerHTML = '';

  // ===== 1) DAILY REWARDS — claimable (not purchases) =====================
  const dailyBody = document.createElement('div');
  // DAILY BONUS card — one claim per day, streak pays up to 500 🪙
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
  dailyBody.appendChild(dc);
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
  dailyBody.appendChild(gc);
  const claimable = (di.claimed ? 0 : 1) + ((gi.ready && !gi.claimed) ? 1 : 0);
  list.appendChild(shopGroup('daily', '📅', 'Daily Rewards', claimable > 0 ? `${claimable} claimable` : 'all claimed', dailyBody));

  // ===== 2) TEMPORARY BOOSTS — timed, stackable ==========================
  const boostBody = document.createElement('div');
  for (const b of CONFIG.BOOSTS) {
    const active = boostActive(b.id);
    const remain = boostRemaining(b.id);
    const capMs = b.stackCap || b.dur;
    const atCap = remain >= capMs;
    const maxLvl = b.maxLevel || 5;
    const curLvl = active ? boostLevel(b.id) : 0;
    const nextLvl = curLvl >= maxLvl ? maxLvl : Math.min(maxLvl, curLvl + 1);
    const isAddTime = active && curLvl >= maxLvl;
    const price = boostPriceForLevel(b.id, nextLvl);
    const afford = (state.coins || 0) >= price;
    // Top-up cooldown (the "can't keep buying at max" gate): how long until the next
    // ADD-TIME top-up is allowed. Only meaningful for a max-level (isAddTime) boost.
    const cdUntil = (state.boostCooldown && state.boostCooldown[b.id]) || 0;
    const inCooldown = isAddTime && Date.now() < cdUntil;
    const cdLeft = inCooldown ? cdUntil - Date.now() : 0;
    const lvlTag = (maxLvl > 1) ? `<span class="bc-lvl ${active ? 'on' : ''}" title="Level ${curLvl || 0} of ${maxLvl}">${curLvl ? `L${curLvl}` : '—'}/${maxLvl}</span>` : '';
    const btnLabel = atCap ? 'MAXED'
      : inCooldown ? `⏳ TOP-UP IN ${fmtDur(cdLeft)}`
      : isAddTime ? `⏰ ADD TIME · ${fmt(price)} 🪙`
      : active ? `⬆ LEVEL UP → L${nextLvl} · ${fmt(price)} 🪙`
      : `BUY · L1 · ${fmt(price)} 🪙`;
    const card = document.createElement('div');
    card.className = 'boost-card' + (active ? ' active' : '') + (atCap ? ' maxed' : '') + (inCooldown ? ' cooling' : '') + (isAddTime ? ' addtime' : '');
    card.innerHTML = `
      <div class="bc-top">
        <span class="bc-icon">${b.icon}</span>
        <span class="bc-name">${b.name}</span>
        ${lvlTag}
        <span class="bc-dur">${fmtDur(b.dur)}/buy · max ${fmtDur(capMs)}</span>
      </div>
      <div class="bc-desc">${b.desc}</div>
      <div class="bc-buy-row">
        <button class="bc-buy" data-boost="${b.id}" ${atCap || inCooldown ? 'disabled' : ''}>${btnLabel}</button>
        <span class="bc-status ${active ? 'on' : (afford ? '' : 'poor')}">
          ${inCooldown ? `⏳ top-up in ${fmtDur(cdLeft)}` : (active ? `⏳ ${fmtDur(remain)} left` : (afford ? 'Ready' : `Need ${fmt(price - (state.coins || 0))} more 🪙`))}
        </span>
      </div>`;
    const btn = card.querySelector('[data-boost]');
    btn.addEventListener('click', () => buyBoost(b.id));
    boostBody.appendChild(card);
  }
  const actB = CONFIG.BOOSTS.filter(b => boostActive(b.id)).length;
  list.appendChild(shopGroup('boosts', '⚡', 'Temporary Boosts', actB > 0 ? `${actB} active` : `${CONFIG.BOOSTS.length} boosts`, boostBody));

  // ===== 3) ✨ BLESSING POOL — the ✨ 3-choice gift window (the roguelite) =====
  // The 3 UNCOMMON gifts are FREE (always in the pool); RARE/EPIC/LEGENDARY are
  // one-time coin unlocks that JOIN the pool — each ✨ event then shows a random
  // 3 of it, so an unlocked gift may appear but is never guaranteed. One gift at
  // a time: while a timed gift is active, the blessing can't roll again.
  const _rogueOn = CONFIG.ROGUE_ENABLED !== false;
  if (_rogueOn) {
    const blessBody = document.createElement('div');
    // AUTO-SELECT toggle — when ON, the ✨ 3-choice window resolves itself (random pick).
    const _autoOn = blessAutoOn();
    const at = document.createElement('div');
    at.className = 'boost-card blessing auto' + (_autoOn ? ' active' : '');
    at.innerHTML = `
      <div class="bc-top">
        <span class="bc-icon">🎲</span>
        <span class="bc-name">AUTO-SELECT BLESSING</span>
        <span class="bc-dur relic-tag">TOGGLE · FREE</span>
      </div>
      <div class="bc-desc">When ON, the ✨ gift window auto-picks a random one of the 3 for you after a beat — great for auto-spin. A tap always overrides it.</div>
      <div class="bc-buy-row">
        <button class="bc-buy" data-bless-auto="1">${_autoOn ? '⏸ TURN OFF' : '▶ TURN ON'}</button>
        <span class="bc-status ${_autoOn ? 'on' : ''}">${_autoOn ? 'auto-picking for you' : 'you choose by hand'}</span>
      </div>`;
    at.querySelector('[data-bless-auto]').addEventListener('click', toggleBlessAuto);
    blessBody.appendChild(at);
    for (const b of (CONFIG.ROGUE_BLESSINGS || [])) {
      if (b.free) continue; // the free UNCOMMON gifts need no purchase — hint card instead
      const owned = !!(state.blessUnlocks && state.blessUnlocks[b.id]);
      const active = boostActive(b.id);
      const remain = boostRemaining(b.id);
      const afford = (state.coins || 0) >= b.price;
      const card = document.createElement('div');
      card.className = 'boost-card blessing relic-' + String(b.tier).toLowerCase() + (active ? ' active' : '') + (owned ? ' maxed' : '');
      card.innerHTML = `
      <div class="bc-top">
        <span class="bc-icon">${b.icon}</span>
        <span class="bc-name">${b.name}</span>
        <span class="bc-dur relic-tag">${b.tier} · ✨ BLESSING</span>
      </div>
      <div class="bc-desc">${b.desc}</div>
      <div class="bc-buy-row">
        <button class="bc-buy" data-bless="${b.id}" ${owned ? 'disabled' : ''}>${owned ? '✓ UNLOCKED' : `UNLOCK · ${fmt(b.price)} 🪙`}</button>
        <span class="bc-status ${active ? 'on' : (owned ? 'on' : (afford ? '' : 'poor'))}">
          ${active ? `⏳ ${fmtDur(remain)} active` : (owned ? 'may appear in the ✨ 3-choice window' : (afford ? 'Ready' : `Need ${fmt(b.price - (state.coins || 0))} more 🪙`))}
        </span>
      </div>`;
      card.querySelector('[data-bless]').addEventListener('click', () => buyBlessUnlock(b.id));
      blessBody.appendChild(card);
    }
    const bAll = (CONFIG.ROGUE_BLESSINGS || []).filter(b => !b.free);
    const bOwned = bAll.filter(b => state.blessUnlocks && state.blessUnlocks[b.id]).length;
    list.appendChild(shopGroup('blessings', '✨', 'Blessing Pool', `${bOwned}/${bAll.length} unlocked`, blessBody));
  }

  // ===== 5) UPGRADES — coin sinks, yours until reset ======================
  const zo = effectiveZone();
  const upgBody = document.createElement('div');
  for (const u of CONFIG.UPGRADES) {
    let owned = false, extra = 'UNTIL RESET', btnDisabled = false;
    if (u.id === 'autofast') {
      owned = !!state.autofast;
      const afOn = state.autofastOn !== false;
      // Not owned → the BUY button must be enabled so it can be purchased (clicking
      // it checks coins and toasts if short). Owned → the toggle path handles it,
      // so this disabled flag only ever matters pre-purchase: keep it buyable.
      btnDisabled = false;
      extra = owned ? (afOn ? 'ON · UNTIL RESET' : 'OFF · UNTIL RESET') : 'ONE-TIME · UNTIL RESET';
    } else if (u.id === 'lifetime') {
      owned = !!(state.lifetime && state.lifetime[zo.id]);
      btnDisabled = owned;
      const safeCount = state.lifetime ? Object.values(state.lifetime).filter(Boolean).length : 0;
      extra = `${zo.name.toUpperCase()} · ${safeCount}/4 ZONES SAFE`;
    } else if (u.id === 'maxbet') {
      const bonus = (state.maxBetBonus || 0);
      extra = bonus > 0 ? `YOURS · +${fmt(bonus)} STACKED` : `YOURS · ${fmt(playerMaxBet())}`;
    } else if (u.id === 'afkspins') {
      extra = `${state.afkSpins || 0} SPINS BANKED`;
    }
    const afford = (state.coins || 0) >= u.price;
    const afOwnedToggle = (u.id === 'autofast' && owned);
    const afOn = state.autofastOn !== false;
    const upgBtn = afOwnedToggle
      ? `<button class="bc-buy ${afOn ? 'af-on' : 'af-off'}" data-autofast-toggle>⏩ ${afOn ? 'ON' : 'OFF'} · TOGGLE</button>`
      : `<button class="bc-buy" data-upg="${u.id}" ${btnDisabled ? 'disabled' : ''}>${owned ? '✓ OWNED' : `BUY · ${fmt(u.price)} 🪙`}</button>`;
    const upgStatus = afOwnedToggle
      ? (afOn ? 'fast spins on' : 'full reels on')
      : (owned ? 'yours until reset' : (afford ? 'Ready' : `Need ${fmt(u.price - (state.coins || 0))} more 🪙`));
    const card = document.createElement('div');
    card.className = 'boost-card upgrade rarity-' + u.rarity + (owned ? ' maxed' : '');
    card.innerHTML = `
      <div class="bc-top">
        <span class="bc-icon">${u.icon}</span>
        <span class="bc-name">${u.name}</span>
        <span class="bc-dur upgrade-tag">${u.rarity.toUpperCase()} · ${extra}</span>
      </div>
      <div class="bc-desc">${u.desc}</div>
      <div class="bc-buy-row">
        ${upgBtn}
        <span class="bc-status ${(owned ? 'on' : (afford ? '' : 'poor'))}">
          ${upgStatus}
        </span>
      </div>`;
    const _afT = card.querySelector('[data-autofast-toggle]');
    if (_afT) _afT.addEventListener('click', toggleAutofast);
    else card.querySelector('[data-upg]').addEventListener('click', () => buyUpgrade(u.id));
    upgBody.appendChild(card);
  }
  const ownU = CONFIG.UPGRADES.filter(u => {
    if (u.id === 'autofast') return !!state.autofast;
    if (u.id === 'lifetime') return !!(state.lifetime && state.lifetime[zo.id]);
    if (u.id === 'maxbet') return (state.maxBetBonus || 0) > 0;
    if (u.id === 'afkspins') return (state.afkSpins || 0) > 0;
    return false;
  }).length;
  list.appendChild(shopGroup('upgrades', '🏆', 'Upgrades · until reset', ownU > 0 ? `${ownU} owned` : `${CONFIG.UPGRADES.length} available`, upgBody));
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
  // Boosts + timed blessings all share one timestamp map, so one countdown pass
  // covers all of them (free / banked blessings have no timer).
  const _timedBless = (CONFIG.ROGUE_BLESSINGS || []).filter(b => !b.free && b.bank !== true);
  for (const b of CONFIG.BOOSTS.concat(_timedBless)) {
    const card = list.querySelector(`[data-boost="${b.id}"]`)?.closest('.boost-card')
                || list.querySelector(`[data-bless="${b.id}"]`)?.closest('.boost-card');
    if (!card) continue;
    // TOP-UP COOLDOWN ("can't keep buying at max"): while it runs, show the unlock
    // countdown; when it clears, re-render once so the button flips back to ADD TIME.
    const cdUntil = (state.boostCooldown && state.boostCooldown[b.id]) || 0;
    const isAddTime = boostActive(b.id) && boostLevel(b.id) >= boostMaxLevel(b.id);
    const inCooldown = isAddTime && Date.now() < cdUntil;
    if (inCooldown) {
      const st = card.querySelector('.bc-status');
      if (st) st.textContent = `⏳ top-up in ${fmtDur(cdUntil - Date.now())}`;
      card.dataset.cooling = '1';
      anyActive = true;
      continue;
    }
    if (card.dataset.cooling === '1') { card.dataset.cooling = ''; renderShop(); continue; } // cooldown just cleared
    const remain = boostRemaining(b.id);
    if (remain > 0) {
      anyActive = true;
      const st = card.querySelector('.bc-status');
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
// Winning combinations, rendered from the SAME fixed paytable the evaluator
// actually pays (CONFIG.PAYTABLE) — one source of truth, so the Help tab can
// never drift from the machine. All three machines share the paytable; each
// has its own pinwheel + pot character.
function renderHelp() {
  const box = $('#help-paytable');
  if (!box) return;
  box.innerHTML = '';
  // BLESSING — the roguelite gift (✨), explained once at the top of the paytable
  if (CONFIG.ROGUE_ENABLED !== false) {
    const hb = document.createElement('div');
    hb.className = 'help-bless';
    hb.innerHTML = `
      <div class="hb-head">✨ BLESSING — the roguelite gift</div>
      <div class="hb-body">
        <p>Once in roughly <b>250 spins</b>, a <span class="hb-star">✨</span> lands on the reels. It’s a pure <b>GIFT</b> — your spin still pays (or loses) exactly as it rolled — but you then get to pick <b>ONE of three</b> temporary blessings from your pool.</p>
        <p>Your pool always includes the three free UNCOMMON gifts, and every RARE / EPIC / LEGENDARY you unlock in the <b>Shop → BLESSING POOL</b> joins it too. Each ✨ event shows a <b>random 3</b> of your pool — so an unlocked blessing <i>may</i> show up, but it’s a chance, not a guarantee. While a gift is active, the blessing can’t roll again. On <b>auto-spin</b> you have <b>10 seconds</b> to choose before it slips away.</p>
        <div class="hb-syms"><span class="sym-chip bless-chip">✨</span><span class="hb-legend">lands ~1 in 250 · 3 choices · pick one · a gift stacks with your shop boosts</span></div>
      </div>`;
    box.appendChild(hb);
  }
  const noteEl = $('#help-skill-note');
  if (noteEl) noteEl.textContent = `One learnable paytable on every machine. Read each line LEFT → RIGHT from reel 1 — the WILD (🃏 joker) substitutes for any face. LOW fruits pay from 2-of-a-kind, everything else from 3. Every lit payline pays, and multiple lines SUM on one spin. TOTAL BET = LINES × PER LINE: more lines = more ways to win, more per line = bigger pays. Three 🎁 BONUS gifts anywhere on the reels open the PINWHEEL round. This is real-slot math — most spins lose, and small wins can be less than your total bet; the big ones pay for it all.`;
  // SHARED fixed paytable — one source of truth (CONFIG.PAYTABLE), shown at the
  // CURRENT denomination (bet-per-line) with heat + boosts + capes + luck applied,
  // so the numbers the player reads are the numbers the machine pays.
  const per = (typeof slots !== 'undefined' && slots.betPerLine) ? slots.betPerLine : 10;
  const faceChips = (cls) => CLASSIC_SYMS.filter(s => s.cls === cls)
    .map(s => `<span class="sym-chip" title="${symName(s.i)}">${symIcon(s.i)}</span>`).join('');
  const tableRows = [
    { cls: 'low',   name: 'LOW FRUITS',   pays: '2 · 3 · 4 of a kind',              vals: CONFIG.PAYTABLE.low,   rowCls: 't-mini' },
    { cls: 'mid',   name: 'MID FRUITS',   pays: '3 · 4 of a kind',                  vals: CONFIG.PAYTABLE.mid,   rowCls: 't-minor' },
    { cls: 'high',  name: 'HIGH SYMBOLS', pays: '3 · 4 of a kind',                  vals: CONFIG.PAYTABLE.high,  rowCls: 't-major' },
    { cls: 'crown', name: 'CROWN',        pays: '3 · 4 of a kind (4 = the JACKPOT)', vals: CONFIG.PAYTABLE.crown, rowCls: 't-jack' },
    { cls: 'wild',  name: 'WILD',         pays: '3 · 4 of a kind · substitutes any face', vals: CONFIG.PAYTABLE.wild, rowCls: 't-wild' },
  ];
  const tableSec = document.createElement('div');
  tableSec.className = 'help-machine active open';
  tableSec.innerHTML = `
    <button class="hm-head hm-toggle" type="button" aria-expanded="true">
      <span class="hm-ico">🎰</span> THE PAYTABLE
      <span class="hm-tag">SHARED BY ALL MACHINES</span>
      <span class="hm-active">ALWAYS ACTIVE</span>
      <span class="hm-caret" aria-hidden="true">▾</span>
    </button>
    <div class="hm-body">
      <div class="hm-desc">Read each line <b>left → right from reel 1</b> — the first face sets the base (a WILD can stand in for any of them). LOW fruits pay from 2-of-a-kind; everything else from 3. Every <b>lit payline</b> pays, and multiple lines <b>SUM</b> on one spin. Pays below are per line at <b>${fmt(per)} XP bet-per-line</b> (heat, boosts and capes already applied).</div>
      ${tableRows.map(r => `
        <div class="pay-row ${r.rowCls}">
          <div class="pay-left">
            <div class="pay-tier">${r.name}</div>
            <div class="pay-pattern">${r.pays} — on any active payline</div>
            <div class="pay-syms">${faceChips(r.cls)}</div>
          </div>
          <div class="pay-right">
            <div class="pay-mult">${r.vals.join(' / ')}×</div>
            <div class="pay-net">${r.vals.map(v => fmt(Math.round(v * per * boostedPay(1, 'WIN')))).join(' / ')} XP per line</div>
          </div>
        </div>`).join('')}
      <div class="pay-row t-bonus">
        <div class="pay-left">
          <div class="pay-tier">PINWHEEL BONUS FEATURE</div>
          <div class="pay-pattern">3 🎁 gifts ANYWHERE on the reels (paylines don't matter) → spin the pinwheel bonus wheel</div>
          <div class="pay-syms"><span class="sym-chip bonus-chip">🎁</span><span class="sym-chip bonus-chip">🎁</span><span class="sym-chip bonus-chip">🎁</span></div>
        </div>
        <div class="pay-right"><div class="pay-mult">WHEEL</div><div class="pay-net">each machine has its own wheel — see below</div></div>
      </div>
      <div class="pay-row t-bless">
        <div class="pay-left">
          <div class="pay-tier">BETTING</div>
          <div class="pay-pattern">TOTAL BET = LINES × PER LINE. More lines = more ways to win; a higher denomination = bigger pays. MAX BET = all 16 lines at the top denomination.</div>
        </div>
      </div>
    </div>`;
  tableSec.querySelector('.hm-toggle').addEventListener('click', () => {
    const body = tableSec.querySelector('.hm-body');
    const open = tableSec.classList.toggle('open');
    body.classList.toggle('hidden', !open);
    tableSec.querySelector('.hm-toggle').setAttribute('aria-expanded', String(open));
    audio.click();
  });
  box.appendChild(tableSec);
  // MACHINES — they share the paytable; each has its own character (wheel + pot).
  for (const m of CONFIG.SLOT_MACHINES) {
    const active = state.machine === m.id;
    const sec = document.createElement('div');
    sec.className = 'help-machine' + (active ? ' active open' : '');
    sec.style.setProperty('--accent', m.accent);
    // DROPDOWN: each machine's details collapse under its header — the active
    // machine starts open, the others stay tucked away (less scroll, same info).
    const sides = (m.pinwheel && m.pinwheel.length === 4) ? m.pinwheel : [10, 30, 90, 110];
    const sideAvg = Math.round(sides.reduce((a, b) => a + b, 0) / sides.length);
    sec.innerHTML = `
      <button class="hm-head hm-toggle" type="button" aria-expanded="${active}">
        <span class="hm-ico">${m.icon}</span> ${m.name}
        <span class="hm-tag">${m.tag}</span>
        ${m.progressive ? '<span class="hm-pot">PAYS THE POT</span>' : ''}
        ${active ? '<span class="hm-active">ACTIVE</span>' : ''}
        <span class="hm-caret" aria-hidden="true">▾</span>
      </button>
      <div class="hm-body${active ? '' : ' hidden'}">
      <div class="hm-desc">${m.desc}</div>
      <div class="pay-row t-bonus">
        <div class="pay-left">
          <div class="pay-tier">PINWHEEL</div>
          <div class="pay-pattern">3 🎁 anywhere on the reels → a 4-sided wheel of multipliers</div>
          <div class="pay-syms"><span class="sym-chip bonus-chip">🎁</span><span class="sym-chip bonus-chip">🎁</span><span class="sym-chip bonus-chip">🎁</span></div>
        </div>
        <div class="pay-right"><div class="pay-mult">WHEEL</div><div class="pay-net">sides ${sides.map(s => '×' + s).join(' / ')} of your bet-per-line — averages ${sideAvg}×</div></div>
      </div>
      ${m.progressive ? `<div class="pay-row t-jack">
        <div class="pay-left">
          <div class="pay-tier">FORTUNE POT</div>
          <div class="pay-pattern">every FORTUNE spin feeds it 1% of your bet — a 👑 crown 4-of-a-kind JACKPOT pays the whole pot on top of the 720×</div>
          <div class="pay-syms"><span class="sym-chip">👑</span><span class="sym-chip">👑</span><span class="sym-chip">👑</span><span class="sym-chip">👑</span></div>
        </div>
        <div class="pay-right"><div class="pay-mult">POT</div><div class="pay-net">maxed (99) skills neither feed nor take it</div></div>
      </div>` : ''}
      </div>`;
    sec.querySelector('.hm-toggle').addEventListener('click', () => {
      const body = sec.querySelector('.hm-body');
      const open = sec.classList.toggle('open');
      body.classList.toggle('hidden', !open);
      sec.querySelector('.hm-toggle').setAttribute('aria-expanded', String(open));
      audio.click();
    });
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
  // LIFETIME JACKPOTS LANDED — per-tier counts, single source of truth = JACKPOT_TIERS.
  // No slot-source breakdown (per the request) — just "any jackpot you land, counted."
  const jk = (s.jackpots && typeof s.jackpots === 'object') ? s.jackpots : {};
  const jkTotal = (JACKPOT_TIERS || []).reduce((a, t) => a + (jk[t.name] | 0), 0);
  const jkRows = (JACKPOT_TIERS || []).map(t => {
    const c = jk[t.name] | 0;
    return `<div class="hs-jk ${t.cls}${c ? ' hit' : ''}">` +
      `<span class="hs-jk-ico">${t.icon}</span>` +
      `<span class="hs-jk-name">${t.name}</span>` +
      `<span class="hs-jk-val">${fmt(c)}</span>` +
      `</div>`;
  }).join('');
  box.innerHTML = cells.map(([k, v]) => `<div class="hs-cell"><span class="hs-k">${k}</span><span class="hs-v">${v}</span></div>`).join('')
    + `<div class="hs-jk-head">JACKPOTS LANDED · LIFETIME</div>`
    + `<div class="hs-jk-sub">${jkTotal ? `${fmt(jkTotal)} landed across all jackpots` : 'No jackpots landed yet — keep the reels turning'}</div>`
    + `<div class="hs-jk-grid">${jkRows}</div>`;
}

/* ---------------- HELP : ACHIEVEMENTS (milestones + progress) ---------------- */
function renderAchievements() {
  const box = $('#help-achieve');
  if (!box || !state) return;
  checkAchievements(); // opening the tab can itself complete a milestone
  const unlocked = Object.keys(state.achievements || {}).length;
  const rows = ACH_CATS.map(c => {
    const list = ACHIEVEMENTS.filter(a => a.cat === c.cat).sort((x, y) => x.at - y.at);
    const val = achValue(c.cat);
    const chips = list.map(a => {
      const done = !!state.achievements[a.id];
      const prog = Math.min(100, Math.round((val / a.at) * 100));
      const isTarget = !done && (list.indexOf(a) === 0 || list[list.indexOf(a) - 1].at <= val) && val < a.at;
      return `<div class="ach-chip ${done ? 'done' : ''} ${isTarget ? 'target' : ''}" data-ach="${a.id}" role="button" aria-label="Read ${a.name}" title="Tap to read — ${a.name}">
        <span class="ach-ico">${done ? '✓' : a.icon}</span>
        <span class="ach-at">${fmt(a.at)}</span>
        ${!done && isTarget ? `<span class="ach-prog" style="width:${prog}%"></span>` : ''}
        ${!done && isTarget ? `<span class="ach-pct">${prog}%</span>` : ''}
      </div>`;
    }).join('');
    return `<div class="ach-row">
      <div class="ach-cat"><span class="ach-cat-ico">${c.icon}</span>${c.label}</div>
      <div class="ach-chips">${chips}</div>
    </div>`;
  }).join('');
  box.innerHTML = `<div class="ach-head">${unlocked} / ${ACHIEVEMENTS.length} UNLOCKED</div>${rows}`;
}
/* TAP-TO-READ: tapping any achievement chip opens a detail card with the full
   name, description, target, reward and live progress (was previously a bare
   title tooltip). Auto-hides after a few seconds. */
let achPopTimer = null;
function showAchPop(achId) {
  if (!state) return;
  const a = ACHIEVEMENTS.find(x => x.id === achId);
  if (!a) return;
  const c = ACH_CATS.find(x => x.cat === a.cat);
  const done = !!state.achievements[a.id];
  const val = achValue(a.cat);
  const prog = Math.min(100, Math.round((val / a.at) * 100));
  const pop = $('#ach-pop');
  if (!pop) return;
  $('#ach-pop-ico').textContent = done ? '✓' : a.icon;
  $('#ach-pop-name').textContent = a.name;
  $('#ach-pop-cat').textContent = c ? (c.icon + ' ' + c.label) : '';
  $('#ach-pop-desc').textContent = a.desc;
  $('#ach-pop-goal').textContent = `Target: ${fmt(a.at)} ${c ? c.unit || '' : ''}`.trim();
  $('#ach-pop-reward').textContent = `+${fmt(a.reward)} 🪙`;
  $('#ach-pop-fill').style.width = (done ? 100 : prog) + '%';
  pop.classList.toggle('done', done);
  $('#ach-pop-prog').textContent = done
    ? 'UNLOCKED — reward claimed'
    : `You've hit ${fmt(val)} / ${fmt(a.at)} (${done ? 100 : prog}%)`;
  pop.classList.remove('hidden', 'fadeout');
  clearTimeout(achPopTimer);
  achPopTimer = setTimeout(() => {
    pop.classList.add('fadeout');
    setTimeout(() => pop.classList.add('hidden'), 480);
  }, CONFIG.XP_POPUP_MS || 5000);
}
function hideAchPop() {
  const pop = $('#ach-pop');
  if (pop) { clearTimeout(achPopTimer); pop.classList.add('hidden'); }
}

/* ---------------- RENDER ALL ---------------- */
function renderAll() {
  renderGrid();
  renderSlots();
  renderTrain();
  renderZones();
  renderInv();
  renderShop();
  renderHelp();
  renderHelpStats();
  renderAchievements();
  renderCoins();
  $('#brand-zone-sub').textContent = (ZONES.find(z => z.id === state.zone) || ZONES[0]).name;
}

/* ---------------- WIRE UP ---------------- */
function init() {
  state = load();
  migrateCapes(); // 99 MASTERY catch-up: grant capes (+bounty) for any skill already at 99 in this save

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
        statBump('crafts', Object.values(grant.items || {}).reduce((a, b) => a + b, 0));
        showWelcome(grant, away);
      }
    }
  }
  state.lastSeen = Date.now();
  state.lastInput = Date.now();

  // default real-slot bet: 5 lines × 10 per line = 50 total (renderSlots clamps to XP/max)
  slots.lines = 5;
  slots.betPerLine = 10;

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
  renderBlessTimer();
  renderComboMeter();

  // initial reel faces — the unified classic set, long enough that the
  // (above-frame) start position stays covered
  const initStrips = [];
  for (let r = 0; r < 4; r++) { const len = 21 + travelCells(r, false); const cells = []; for (let k = 0; k < len; k++) cells.push(randFace()); initStrips.push(cells); }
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

  // REAL-SLOT bet dials: paylines (1/3/5/10/16) + denomination (bet-per-line).
  // One listener pair covers every render — renderSlots() only updates classes,
  // it doesn't rebuild these buttons, so the bindings never go stale.
  $$('.line-opt').forEach(b => b.addEventListener('click', () => {
    if (b.classList.contains('locked')) return;
    slots.lines = parseInt(b.dataset.lines, 10);
    audio.click();
    setPaylinesVisible(true); // sizing a bet → reveal which lines are live
    renderSlots(); // re-clamps the denomination so total bet stays under the ceiling
  }));
  $$('.denom-opt').forEach(b => b.addEventListener('click', () => {
    if (b.classList.contains('locked')) return;
    slots.betPerLine = parseInt(b.dataset.betperline, 10);
    audio.click();
    setPaylinesVisible(true); // sizing a bet → reveal which lines are live
    renderSlots();
  }));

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
  // MAX BET chip (top-right) — a button: one tap sets the bet straight to the zone max
  // (capped by the XP you actually have in the selected skill).
  if ($('#btn-maxbet')) $('#btn-maxbet').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state) return;
    // MAX BET: all paylines × top denomination, then clamp the product down to
    // min(personal max bet, XP in the selected skill) — step the denomination
    // down until the TOTAL fits, keeping the lines at max (the real "MAX BET" feel).
    const LINES = CONFIG.LINE_OPTIONS, DENOMS = CONFIG.BET_PER_LINE_OPTIONS;
    const maxTotal = Math.min(playerMaxBet(), Math.max(1, Math.floor(state.skills[state.selectedSkill].xp)));
    slots.lines = LINES[LINES.length - 1];
    slots.betPerLine = DENOMS[DENOMS.length - 1];
    while (slots.lines * slots.betPerLine > maxTotal) {
      const di = DENOMS.indexOf(slots.betPerLine);
      if (di <= 0) { slots.betPerLine = DENOMS[0]; break; }
      slots.betPerLine = DENOMS[di - 1];
    }
    audio.big();
    setPaylinesVisible(true); // MAX BET lights every line the player can actually use
    renderSlots();
  });

  // ZONE PICKER chip (top-left) — tap to open the full zone list; only unlocked
  // zones are enterable. Tapping anywhere else closes the list.
  const zpBtn = $('#zone-picker-btn');
  if (zpBtn) zpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!state) return;
    const box = $('#zone-menu');
    if (!box) return;
    if (box.hidden) { renderZoneMenu(); box.hidden = false; }
    else box.hidden = true;
  });
  document.addEventListener('click', (e) => {
    const box = $('#zone-menu');
    if (box && !box.hidden && !e.target.closest('#zone-picker')) box.hidden = true;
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

  // Tap THE REELS (the slot window) to spin — the target is constrained to the
  // reel frame only, so the bet controls / skill grid / other tab chrome don't
  // spin on accident. Buttons and inputs keep their own jobs (SPIN, AUTO, RISK IT).
  // pointerdown = instant response on touch; spin() itself guards against
  // double-fires (already spinning / wrong tab / not enough XP).
  const reelFrame = $('.reel-frame');
  if (reelFrame) reelFrame.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;   // primary button / touch only
    if (document.body && document.body.classList.contains('bonus-open')) return; // the BONUS ROUND owns the screen
    if (document.body && document.body.classList.contains('bless-open')) return; // the BLESSING owns the screen
    if (e.target.closest('button, input')) return;          // RISK IT (and any control) keep their own jobs
    if (slots.gamble && slots.gamble.flipping) { skipFlip(); return; } // tap to land the coin
    spinOrSkip(); // tap to spin; tap AGAIN while spinning to jump to the result
  });

  // BONUS ROUND — tap the wheel (or anywhere on the round) to spin it; tap
  // again while it's turning to land it fast. The SPIN button does the same.
  const bm = $('#bonus-modal');
  if (bm) bm.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest('button, input')) return;
    spinBonusWheel();
  });
  if ($('#bm-spin')) $('#bm-spin').addEventListener('click', (e) => { e.stopPropagation(); audio.click(); spinBonusWheel(); });

  // BLESSING ROUND — the ✨ gift choice. Tap a card to TAKE it; the “LET IT SLIP
  // AWAY” button dismisses with nothing. A stray backdrop tap never skips by
  // accident (on auto-spin the 10 s timer does the dismissing instead).
  const blm = $('#bless-modal');
  if (blm) blm.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const card = e.target.closest('[data-bless]');
    if (card) { e.stopPropagation(); pickBlessing(card.dataset.bless); return; }
    e.stopPropagation(); // backdrop tap = no-op (protects the choice)
  });
  if ($('#bl-close')) $('#bl-close').addEventListener('click', (e) => { e.stopPropagation(); audio.click(); finishBlessRound(null); });

  // BLESSING PILL (top-right of the slot) — TAP-TO-READ: re-read the active
  // blessing's effect + time left. Tapping again closes it.
  if ($('#buff-timer')) $('#buff-timer').addEventListener('click', (e) => {
    e.stopPropagation();
    const el = $('#buff-timer');
    if (el.classList.contains('hidden')) return;
    const pop = $('#bless-pop');
    if (pop && !pop.classList.contains('hidden')) { hideBlessPop(); return; }
    audio.click();
    vibrate(10);
    showBlessPop();
  });

  // GO TRAIN NOW — the nameplate button (works on every tab; the popover lives outside
  // all tabs and the skill grid, so no tap-to-spin / grid handler intercepts it)
  if ($('#xp-pop-train')) $('#xp-pop-train').addEventListener('click', (e) => { e.stopPropagation(); goTrainNow(); });

  // FIRST-RUN COACH — NEXT advances (last step = GOT IT), SKIP dismisses now.
  if ($('#coach-next')) $('#coach-next').addEventListener('click', coachNext);
  if ($('#coach-skip')) $('#coach-skip').addEventListener('click', coachFinish);

  // TUTORIAL REPLAY (Help tab) — re-run either tour on demand.
  if ($('#btn-tut-train')) $('#btn-tut-train').addEventListener('click', () => { audio.click(); replayCoach('train'); });
  if ($('#btn-tut-slots')) $('#btn-tut-slots').addEventListener('click', () => { audio.click(); replayCoach('slots'); });

  // consume all finished goods (tab4)
  $('#consume-all-btn').addEventListener('click', () => { audio.click(); consumeAllFinished(); });

  // TRAIN TAB — method picker: the pill toggles the dropdown open/closed
  if ($('#method-pill')) $('#method-pill').addEventListener('click', () => {
    const drop = $('#method-drop');
    if (!drop) return;
    if (drop.classList.contains('hidden')) openMethodDrop(); else closeMethodDrop();
    audio.click();
  });
  // TRAIN TAB — tapping the dark backdrop (anywhere outside the picker card) closes
  // the dropdown. `#method-drop` is inset:0 with a blurred backdrop, so an "outside" tap
  // lands ON the backdrop itself — only the inner .method-pick card should keep it open.
  if ($('#method-drop')) $('#method-drop').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeMethodDrop(); // backdrop itself, not the card
  });
  // (fallback) a click that somehow escapes the whole drop also closes it
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', (e) => {
    const drop = $('#method-drop'), pill = $('#method-pill');
    if (!drop || !pill || drop.classList.contains('hidden')) return;
    if (drop.contains(e.target) || pill.contains(e.target)) return;
    closeMethodDrop();
  });
  // SKILL NAMEPLATE — tap it to dismiss early (the 3s auto-timeout stays as a fallback)
  if ($('#xp-pop')) $('#xp-pop').addEventListener('click', () => {
    const pop = $('#xp-pop');
    if (pop) { clearTimeout(xpTimer); pop.classList.add('fadeout'); setTimeout(() => pop.classList.add('hidden'), 200); }
  });

  // recipe-chains dropdown (tab4) — flip open/closed + caret
  if ($('#chains-toggle')) $('#chains-toggle').addEventListener('click', () => {
    const list = $('#inv-chains'), btn = $('#chains-toggle');
    if (!list) return;
    const open = list.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    audio.click();
  });

  // sourcing popover close (tab2)
  if ($('#src-close')) $('#src-close').addEventListener('click', hideSourcing);

  // action button (tab2) — tap speeds up + feeds the COMBO chain
  $('#btn-action').addEventListener('pointerdown', () => {
    if (!train.skill) { renderTrain(); return; }
    const m = trainMethod();
    if (!canTrainMethod(m)) return;
    // No base material for this method → the tap can't actually train, so it must NOT
    // feed the COMBO streak (no free heat while out of supplies). Tactile blip only.
    if (!canAfford(m.needs || {})) { audio.tap(); return; }
    audio.tap();
    // fast-tap chain: taps inside COMBO_TAP_WINDOW stack bonus XP on the finished action
    const chain = bumpCombo();
    if (chain >= CONFIG.COMBO_MIN) audio.combo(chain);
    renderComboMeter();
    const btn = $('#btn-action');
    btn.classList.add('pulsing');
    const wrap = $('#action-wrap');
    if (wrap) wrap.classList.add('tapping'); // circular glow — never a square box
    setTimeout(() => {
      btn.classList.remove('pulsing');
      if (wrap) wrap.classList.remove('tapping');
    }, 140);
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

  // skill grid — single tap selects the skill (Slots target / Train skill) + shows XP.
  // The selected-skill nameplate (XP popover) now ONLY pops up on the TRAIN tab. On every
  // other tab the tap just (re)selects + collapses the grid; the always-visible SKILLS
  // bar still shows which skill is armed + its XP progress, and the Slots tab shows it in
  // the #skill-xp-readout — so no overlay ever floats over the game.
  const grid = $('#skill-grid');
  grid.addEventListener('click', e => {
    const cell = e.target.closest('[data-skill]');
    if (!cell) return;
    const skill = cell.dataset.skill;
    selectSkill(skill);
    // Selecting a skill collapses the grid so the eye moves to the action (the
    // always-visible bar still shows which skill is armed + its XP progress).
    if (state.ui && state.ui.gridCollapsed !== true) toggleGrid();
    if (currentTab === 'train') showXPPopover(skill); // nameplate ONLY on the Train tab
  });

  // skill bar — expand / collapse the 3x8 grid (frees vertical space on mobile)
  if ($('#sg-toggle')) $('#sg-toggle').addEventListener('click', (e) => { e.preventDefault(); toggleGrid(); });

  // achievements — tap a chip to read its full description (delegated; the box is re-rendered).
  // The detail card shows ONLY on the Help tab (chips live there), and leaving the tab
  // dismisses it (handled in setTab) — the same "only on its own tab" rule as the nameplate.
  const achBox = $('#help-achieve');
  if (achBox) achBox.addEventListener('click', e => {
    const chip = e.target.closest('[data-ach]');
    if (!chip) return;
    audio.tap();
    if (currentTab === 'help') showAchPop(chip.dataset.ach); // description ONLY on the Help tab
  });

  // save + sound
  $('#btn-save').addEventListener('click', () => { audio.click(); save(); });
  $('#btn-sound').addEventListener('click', () => {
    state.sound = !state.sound;
    $('#btn-sound').classList.toggle('muted', !state.sound);
    audio.click();
    save();
  });
  $('#btn-sound').classList.toggle('muted', !state.sound);

  // haptics toggle (vibration on/off) — persisted in state.ui.haptics
  if ($('#btn-haptic')) {
    const hapticBtn = $('#btn-haptic');
    const applyHapticState = () => hapticBtn.classList.toggle('haptic-off', state.ui && state.ui.haptics === false);
    hapticBtn.addEventListener('click', () => {
      state.ui = state.ui || {};
      state.ui.haptics = !(state.ui.haptics !== false);
      applyHapticState();
      if (state.ui.haptics !== false) vibrate(40); // confirm with a buzz when turning on
      save();
    });
    applyHapticState();
  }

  // LOW DETAIL MODE (Help tab) — opt-in perf escape hatch. Off by default so the
  // full FX stay on; turning it on flips the body class (CSS neutralizes the heavy
  // animations/shadows) AND the JS spawner gate above stops creating DOM nodes.
  if ($('#btn-lowdetail')) {
    const ldBtn = $('#btn-lowdetail');
    const applyLowDetail = () => {
      const on = !!(state.ui && state.ui.lowDetail === true);
      if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('low-detail', on);
      ldBtn.classList.toggle('lowdetail-on', on);
      ldBtn.setAttribute('aria-checked', on ? 'true' : 'false');
      ldBtn.textContent = on ? '🔋 LOW DETAIL: ON' : '🔋 LOW DETAIL: OFF';
    };
    ldBtn.addEventListener('click', () => {
      state.ui = state.ui || {};
      state.ui.lowDetail = !(state.ui.lowDetail === true);
      applyLowDetail();
      save();
    });
    applyLowDetail();
  }

  // LEGEND / PRESTIGE RESET — the all-99 "become a star" prompt (auto) + the Help-tab
  // double-confirm reset. Both reset paths land on the Slots tab so the reborn run
  // (and the celestial legend machine, if earned) is what the player sees.
  if ($('#lg-yes')) $('#lg-yes').addEventListener('click', () => { audio.click(); dismissLegendPrompt(); doReset(); setTab('slots'); });
  if ($('#lg-no')) $('#lg-no').addEventListener('click', () => { audio.click(); dismissLegendPrompt(); });
  if ($('#btn-reset')) $('#btn-reset').addEventListener('click', () => { audio.click(); openResetConfirm(); });
  if ($('#rs-confirm')) $('#rs-confirm').addEventListener('click', () => { audio.click(); closeResetConfirm(); doReset(); setTab('slots'); });
  if ($('#rs-cancel')) $('#rs-cancel').addEventListener('click', () => { audio.click(); closeResetConfirm(); });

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
  // idle combo off at −1 per tick after a 3-tick grace, so the chain isn't a lasting
  // buff. Runs on the training tick (TICK_MS) so the meter drains exactly one point per tick.
  setInterval(() => { renderAfkBadge(); decayCombo(); renderBlessTimer(); }, CONFIG.TICK_MS);
}
document.addEventListener('DOMContentLoaded', init);
