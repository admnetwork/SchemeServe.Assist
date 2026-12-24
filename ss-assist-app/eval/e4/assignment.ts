// The best total assignment of rows to columns, with the Hungarian method. weights[row][column] is the worth of the pair,
// or null when the pair is not possible. Each row gets at most one column, and each column at most one row. The result
// holds the column of each row, or null. A weight must be more than 0.
export function bestAssignment(weights: readonly (readonly (number | null)[])[]): (number | null)[] {
  const rows = weights.length;
  const real = weights[0]?.length ?? 0;
  // One more column for each row, so that a row can stay with no real column. Cost 0 is no pair.
  const columns = real + rows;
  const costOf = (row: number, column: number) => -(column < real ? (weights[row]![column] ?? 0) : 0);
  const rowPrice = new Array<number>(rows + 1).fill(0);
  const columnPrice = new Array<number>(columns + 1).fill(0);
  // The row of each column, from 1. Index 0 is the start of a search.
  const rowOf = new Array<number>(columns + 1).fill(0);
  const before = new Array<number>(columns + 1).fill(0);
  for (let row = 1; row <= rows; row += 1) {
    rowOf[0] = row;
    let column = 0;
    const least = new Array<number>(columns + 1).fill(Infinity);
    const used = new Array<boolean>(columns + 1).fill(false);
    do {
      used[column] = true;
      const current = rowOf[column]!;
      let step = Infinity;
      let next = 0;
      for (let other = 1; other <= columns; other += 1) {
        if (used[other]) continue;
        const cost = costOf(current - 1, other - 1) - rowPrice[current]! - columnPrice[other]!;
        if (cost < least[other]!) {
          least[other] = cost;
          before[other] = column;
        }
        if (least[other]! < step) {
          step = least[other]!;
          next = other;
        }
      }
      for (let other = 0; other <= columns; other += 1) {
        if (used[other]) {
          rowPrice[rowOf[other]!]! += step;
          columnPrice[other]! -= step;
        } else least[other]! -= step;
      }
      column = next;
    } while (rowOf[column] !== 0);
    while (column !== 0) {
      rowOf[column] = rowOf[before[column]!]!;
      column = before[column]!;
    }
  }
  const result = new Array<number | null>(rows).fill(null);
  for (let column = 1; column <= real; column += 1) {
    const row = rowOf[column]!;
    if (row !== 0 && weights[row - 1]![column - 1] !== null) result[row - 1] = column - 1;
  }
  return result;
}
