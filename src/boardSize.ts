import { Dimensions } from 'react-native';

// The size of the big board in Study, the link viewer and the editors: the
// screen's width minus the 16dp gutters on both sides, rounded down to whole
// squares (a fraction of a pixel per square shows seams between squares), at
// most 480 so it stays a board and not a wall on a tablet. `reserve` is room
// next to the board for something else on the same row (the editor's eval
// bar). Worked out once: the app is portrait only.
export function fullBoardSize(reserve = 0, max = 480): number {
  const width = Dimensions.get('window').width || 360;
  const available = width - 32 - reserve;
  return Math.max(240, Math.min(max, Math.floor(available / 8) * 8));
}
