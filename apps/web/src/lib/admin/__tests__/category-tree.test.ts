import {
  dropOnRow,
  moveCategory,
  placementOf,
  visibleRows,
  type TreeCategory,
} from '../category-tree';

const c = (name: string, ...children: TreeCategory[]): TreeCategory => ({
  id: name,
  name,
  children,
});
const show = (list: TreeCategory[]): string =>
  list.map((x) => x.name + (x.children.length ? `(${show(x.children)})` : '')).join(' ');

/** A, B with B1 B2, C with C1 */
const tree = [c('A'), c('B', c('B1'), c('B2')), c('C', c('C1'))];
const rows = visibleRows(tree, () => true);
const find = (name: string) => rows.find((r) => r.category.name === name)!;

/** Drop one category on a row and show the result as the admin would see it. */
function drop(name: string, on: string, y: number, level = 9) {
  const result = dropOnRow(tree, find(on), find(name).category, { y, level });
  return (
    result && [show(moveCategory(tree, name, result)), result.label, result.edge, result.level]
  );
}

describe('dragging a category', () => {
  it('goes above, inside or below a row', () => {
    expect(drop('A', 'B1', 0.1)).toEqual(['B(A B1 B2) C(C1)', 'Above “B1”, inside “B”', 'top', 1]);
    expect(drop('C', 'A', 0.1)).toEqual(['C(C1) A B(B1 B2)', 'Above “A”', 'top', 0]);
    expect(drop('C', 'A', 0.5)).toEqual([
      'A(C(C1)) B(B1 B2)',
      'Inside “A” as a subcategory',
      'middle',
      0,
    ]);
    expect(drop('C', 'A', 0.9)).toEqual(['A C(C1) B(B1 B2)', 'Below “A”', 'bottom', 0]);
  });

  it('below an open category becomes its first subcategory, where the line is', () => {
    expect(drop('A', 'B', 0.9)).toEqual([
      'B(A B1 B2) C(C1)',
      'Above “B1”, inside “B”',
      'bottom',
      1,
    ]);
  });

  it('below the last subcategory, left leaves the group', () => {
    expect(drop('A', 'B2', 0.9, 1)).toEqual([
      'B(B1 B2 A) C(C1)',
      'Below “B2”, inside “B”',
      'bottom',
      1,
    ]);
    expect(drop('A', 'B2', 0.9, 0)).toEqual(['B(B1 B2) A C(C1)', 'Below “B”', 'bottom', 0]);
    expect(drop('B1', 'C1', 1, 0)).toEqual([
      'A B(B2) C(C1) B1',
      'Below “C”, as a main category',
      'bottom',
      0,
    ]);
    // Not the last one: the group goes on below it.
    expect(drop('A', 'B1', 0.9, 0)?.[0]).toBe('B(B1 A B2) C(C1)');
  });

  it('does nothing on itself, inside itself or where it already is', () => {
    expect(drop('B', 'B', 0.5)).toBeNull();
    expect(drop('B', 'B1', 0.9)).toBeNull();
    expect(drop('A', 'B', 0.1)).toBeNull();
    expect(drop('B1', 'B2', 0.1)).toBeNull();
  });

  it('can always be undone', () => {
    for (const { category } of rows) {
      const back = placementOf(tree, category.id)!;
      for (const row of rows) {
        for (const y of [0, 0.5, 1]) {
          const result = dropOnRow(tree, row, category, { y, level: 0 });
          if (result) {
            const moved = moveCategory(tree, category.id, result);
            expect(show(moveCategory(moved, category.id, back))).toBe(show(tree));
          }
        }
      }
    }
  });
});
