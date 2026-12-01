// ============================================================
// TASK SETTINGS: change the game here.
// The Python analysis (analysis/task.py) reads this same file, so the game and the
// model always use the same rewards, steps and prices.
// Keep it simple so Python can parse it: one `const CFG = {...};` holding numbers,
// strings, booleans and arrays, with // comments on their own lines or after a value.
// After a change, bump `version` so the CSV shows which rules a round was played under.
// ============================================================
const CFG = {
  version: 'v2.8',

  // --- Maze ---
  steps: 6,                // stops per path (and steps to walk)
  R: 6,                    // grid radius in cells (grid is 2R+1 wide)
  // turn-coded complexity (nats) bands for the low / mid / high path
  bands: [[0.4, 0.55], [0.6, 0.95], [1.0, 1.2]],

  // --- Rewards (one big value per path, at a random stop; the rest are small) ---
  small: [-8, -4, 4, 8],
  big: [-48, -24, 24, 48],

  // --- Click prices (mixed within each block) ---
  costs: [2, 4],

  // --- Timing (ms) ---
  cardMs: 3000,            // price card before each round
  doneDelayMs: 1000,       // "done" appears after the first reveal or this long after start
  hideMs: 2500,            // maze hidden before the walk
  choiceMs: 5000,          // time to pick a path in timed rounds

  // --- Deadline ---
  defaultDeadlineMs: 12000, // used until calibrated from practice
  dlFrac: 0.6,             // deadline = dlFrac x median untimed practice planning time
  dlMin: 5000,
  dlMax: 15000,
  demoDeadline: 8000,

  // --- Session structure ---
  practiceFree: 4,         // untimed practice rounds
  practiceTimed: 2,        // timed practice rounds
  pairs: 10,               // matched problems shown once in each block
  fillers: 2,              // unpaired problems per block
};
