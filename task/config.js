// ============================================================
// TASK SETTINGS: change the game here.
// The Python analysis (analysis/task.py) reads this file too.
// Keep it simple so Python can parse it: one `const CFG = {...};` holding numbers,
// strings, booleans, arrays and objects, with // comments on their own lines or after a value.
// After a change, bump `version` so the CSV shows which rules a round was played under.
// ============================================================
const CFG = {
  version: 'v3.0',

  // --- Data: finished rounds are sent here (Google Apps Script web-app URL). Empty = local only.
  submitUrl: '',

  // --- Maze ---
  pathLengths: [8, 8, 8],  // stops on paths A, B, C
  R: 7,                    // grid radius in cells (grid is 2R+1 wide)

  // --- Rewards ---
  // Each path has a hidden average per stop: mu0 + gap, mu0, mu0 - gap (shuffled across A, B, C).
  // Each stop's value = round(Normal(path average, sd)). A path is worth the sum of its stops.
  mu0: 2,
  gaps: { similar: 1, different: 4 },
  sd: 2,

  // --- Clicking ---
  revealMs: 1000,          // each reveal locks the board for this long (clicking costs time)

  // --- Session ---
  practiceFree: 4,         // untimed practice rounds (also measure natural decision time)
  practiceTimed: 2,        // practice rounds with the deadline
  blockMs: 360000,         // each of the 2 parts lasts 6 minutes (as many rounds as you can)
  demoRounds: 3,

  // --- Deadline (one part has it; covers the whole decision: start -> choice) ---
  dlFrac: 0.6,             // deadline = dlFrac x median untimed practice decision time
  dlMin: 3000,
  dlMax: 20000,
  dlDefault: 8000,         // used if calibration has no data (and in the demo)

  // --- Confidence rating (after each choice, before feedback) ---
  confScale: [1, 2, 3, 4, 5],
  confLabels: ['Guess', 'Certain'],
};
