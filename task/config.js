// ============================================================
// TASK SETTINGS: change the game here.
// The Python analysis (analysis/task.py) reads this file too.
// Keep it simple so Python can parse it: one `const CFG = {...};` holding numbers,
// strings, booleans, arrays and objects, with // comments on their own lines or after a value.
// After a change, bump `version` so the CSV shows which rules a round was played under.
// ============================================================
const CFG = {
  version: 'v4.2b-mine',

  // --- Data: rounds + leaderboard go here (Google Apps Script web-app URL). Empty = local only.
  submitUrl: 'https://script.google.com/macros/s/AKfycbz_SbOh7OxDwT05wAmCnKTqZDFfKETDCZwrtf9Drnm-4Qz6xS5nz8f22L0Nv7Y1KDhF/exec',

  // --- Mine layout ---
  pathLengths: [8, 8, 8],  // spots in tunnels A, B, C
  R: 7,                    // grid radius in cells (grid is 2R+1 wide)

  // --- Gold ---
  // Each tunnel has a hidden average per spot: mu0 + gap, mu0, mu0 - gap (shuffled across A, B, C).
  // Each spot = round(Normal(tunnel average, sd)): + gold, 0 plain rock, - hard rock (dynamite costs gold).
  mu0: 2,
  gaps: { similar: 1, different: 4 },
  sd: 2,

  // --- Drilling ---
  revealMs: 1000,          // each test drill takes this long; the board is locked meanwhile

  // --- Night shift lantern (limits drilling only) ---
  // Practice night rounds: dlFrac x median day-practice drilling time.
  // Night shifts: dlFrac x median drilling time of the PREVIOUS day shift (tracks learning);
  // if that shift had fewer than dlMinRounds rounds, all day-shift rounds so far are used.
  dlFrac: 0.6,
  dlMinRounds: 5,
  dlMin: 2000,             // safety range only (wide, so it rarely applies)
  dlMax: 30000,
  dlDefault: 8000,         // used if calibration has no data (and in the demo)

  // --- Picking (same in both shifts) ---
  pickMs: 7000,            // time to pick a tunnel after drilling (shifts); no pick = 0 gold
  pickPracticeMs: 10000,   // more time in practice, while people learn the controls
  pickWarnMs: 2000,        // the pick bar turns red for the last this-many ms

  // --- Session ---
  practiceDay: 3,          // day-shift practice rounds (also set the practice-night lantern)
  practiceNight: 1,        // night-shift practice rounds
  shiftPlan: [false, true, false, true],   // shift order, night = true: day, night, day, night (DNDN)
  shiftMs: 150000,         // each shift lasts 2.5 minutes (as many rounds as you like)
  shiftWarnMs: [60000, 30000],   // shift-clock warnings (pop-up; clock gold then blinking red)
  bankSize: 60,            // fixed mines shared by all players (first 40 = the v3 bank); used by day shifts, replayed at night
  bankSeed: 2026,
  demoRounds: 3,

  // --- Confidence rating (after each pick, before the dig) ---
  confScale: [1, 2, 3, 4, 5],
  confLabels: ['Guess', 'Certain'],

  // --- Animations ---
  digStepMs: 160,          // per spot when the crew digs the chosen tunnel
  leaderboardSize: 10,
};
