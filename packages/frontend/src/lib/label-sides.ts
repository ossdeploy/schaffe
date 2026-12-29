export type LabelSide = 'right' | 'left' | 'top' | 'bottom';
type Box = [left: number, top: number, right: number, bottom: number];

const CHAR = 7;
const LINE = 16;
const DOT = 6;
const SIDES: LabelSide[] = ['right', 'left', 'bottom', 'top'];

const labelBox = (x: number, y: number, chars: number, side: LabelSide): Box => {
  const w = chars * CHAR;
  if (side === 'right') return [x + DOT, y - LINE / 2, x + DOT + w, y + LINE / 2];
  if (side === 'left') return [x - DOT - w, y - LINE / 2, x - DOT, y + LINE / 2];
  if (side === 'bottom') return [x - w / 2, y + DOT, x + w / 2, y + DOT + LINE];
  return [x - w / 2, y - DOT - LINE, x + w / 2, y - DOT];
};
const overlap = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** For points in pixels, most important first: the side of each dot where its label covers no other dot or label. */
export function labelSides(points: Array<{ x: number; y: number; text: string }>): LabelSide[] {
  const dots = points.map(({ x, y }): Box => [x - DOT, y - DOT, x + DOT, y + DOT]);
  const placed: Box[] = [];
  return points.map(({ x, y, text }, i) => {
    const free = (side: LabelSide) => {
      const box = labelBox(x, y, text.length, side);
      return !placed.some((b) => overlap(box, b)) && !dots.some((d, j) => j !== i && overlap(box, d));
    };
    const side = SIDES.find(free) ?? 'right';
    placed.push(labelBox(x, y, text.length, side));
    return side;
  });
}
