export const TILE_NAMES = [
  'Accenture',
  'Analytics - Model Operations + Data Science & AI',
  'Analytics - Performance Marketing',
  'Birlasoft',
  'Capgemini',
  'CBTS',
  'Cognizant',
  'Collections & Customer Support',
  'Finance',
  'HCL',
  'Health 360',
  'Innovation Station',
  'L&D',
  'NIIT Ltd',
  'Operations',
  'Risk',
  'Synechron',
];

export const TILE_COUNT = TILE_NAMES.length;

export function getTileName(tileId) {
  const index = Number(tileId) - 1;
  if (index >= 0 && index < TILE_NAMES.length) {
    return TILE_NAMES[index];
  }
  return `Tile ${String(tileId).padStart(2, '0')}`;
}
