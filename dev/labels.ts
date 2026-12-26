// Ground-truth labels for the 2026 Hive View reference screenshot (dev only).
// Cells 0,1,2,3,6,21,25,29,40,46,48 are covered by beequips / not confidently identified.
export const LABELS: Record<number, string> = {};

const groups: Record<string, number[]> = {
  Vector: [4, 10, 15, 16, 19, 20, 23, 24, 27, 33, 34, 35, 38, 41, 43, 44],
  Precise: [8, 9, 14, 17, 28, 32, 45, 49],
  Tadpole: [37, 42, 47],
  Riley: [5, 13],
  Basic: [26],
  Music: [30],
  Bubble: [12],
  Hasty: [18],
  Bomber: [36],
  Honey: [11],
  Bumble: [39],
  Photon: [7],
  Digital: [31],
  Bear: [22],
};

for (const [bee, idxs] of Object.entries(groups)) {
  for (const i of idxs) LABELS[i] = bee;
}

export const UNKNOWN_CELLS = [0, 1, 2, 3, 6, 21, 25, 29, 40, 46, 48];
