/** Plain street names for the 4x4 grid, so the UI never shows engine codes. */
const ROWS = ['Station', 'Market', 'School', 'Lake'];
const AVENUES = ['1st', '2nd', '3rd', '4th'];
const HORIZONTAL_COUNT = 12; // E-01..E-12 run east-west, E-13..E-24 north-south

export function junctionName(nodeId: string): string {
  const n = Number(nodeId.slice(2));
  const row = ROWS[Math.floor(n / 4)];
  const avenue = AVENUES[n % 4];
  return row && avenue ? `${row} Road and ${avenue} Avenue` : nodeId;
}

export function roadName(corridorId: string): string {
  const n = Number(corridorId.slice(2)) - 1;
  if (!corridorId.startsWith('E-') || !(n >= 0 && n < 24)) return corridorId;
  if (n < HORIZONTAL_COUNT) {
    const col = n % 3;
    return `${ROWS[Math.floor(n / 3)]} Road, ${AVENUES[col]} to ${AVENUES[col + 1]} Avenue`;
  }
  const k = n - HORIZONTAL_COUNT;
  const row = Math.floor(k / 4);
  return `${AVENUES[k % 4]} Avenue, ${ROWS[row]} to ${ROWS[row + 1]} Road`;
}

export function listRoads(): { id: string; name: string }[] {
  return Array.from({ length: 24 }, (_, i) => {
    const id = `E-${String(i + 1).padStart(2, '0')}`;
    return { id, name: roadName(id) };
  });
}
