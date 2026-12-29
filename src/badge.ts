// White circle diameter in modules by QR version: Resolution No. 97, annex 1, clause 11
const DIAMETERS: Record<number, number> = { 10: 17, 11: 19, 12: 19, 13: 21, 14: 23, 15: 23, 16: 25, 17: 25 };

type Point = readonly [x: number, y: number];

// Traced from the sample QR codes in the resolution
const OUTLINE: readonly Point[] = [
  [177, 84], [215, 73], [260, 66], [330, 62], [400, 67], [460, 83], [510, 108], [550, 140],
  [577, 178], [590, 225], [588, 265], [577, 300], [553, 340], [640, 340], [637, 413], [473, 413],
  [443, 444], [629, 444], [626, 518], [357, 518], [330, 550], [317, 590], [324, 625], [348, 652],
  [385, 668], [435, 673], [500, 663], [555, 648], [609, 630], [603, 757], [540, 772], [480, 780],
  [420, 783], [350, 778], [285, 760], [225, 728], [185, 688], [163, 640], [157, 595], [163, 555],
  [180, 518], [136, 518], [140, 444], [250, 444], [283, 413], [148, 413], [148, 340], [376, 340],
  [410, 305], [428, 275], [433, 248], [425, 218], [400, 193], [365, 178], [320, 174], [270, 178],
  [225, 189], [173, 202],
];
const [CENTER_X, CENTER_Y] = [388, 422.5];
const OUTLINE_RADIUS = Math.max(...OUTLINE.map(([x, y]) => Math.hypot(x - CENTER_X, y - CENTER_Y)));

export interface Badge {
  /** In modules. */
  radius: number;
  /** In modules, measured from the centre of the code. */
  sign: Point[];
}

export function createBadge(version: number): Badge {
  const radius = DIAMETERS[version]! / 2;
  // Annex 1, clause 12: the sign fits a circle 4 modules narrower than the white one
  const scale = (radius - 2) / OUTLINE_RADIUS;

  return { radius, sign: OUTLINE.map(([x, y]) => [(x - CENTER_X) * scale, (y - CENTER_Y) * scale]) };
}

/** X coordinates in ascending order. */
export function crossings(sign: readonly Point[], y: number): number[] {
  const result: number[] = [];

  sign.forEach(([x1, y1], i) => {
    const [x2, y2] = sign[(i + 1) % sign.length]!;
    if (y1 > y !== y2 > y) result.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
  });

  return result.sort((a, b) => a - b);
}
