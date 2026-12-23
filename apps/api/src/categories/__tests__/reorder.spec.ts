import { CategoriesService } from '../categories.service';

/** Dragging a category in Admin > Categories. */
describe('CategoriesService.reorder', () => {
  interface Row {
    id: string;
    parentId: string | null;
    sortOrder: number;
  }

  /** a, b (b1, b2, b3), c; b1 and b2 share a sort order, as old data can. */
  function build() {
    const rows: Row[] = [
      { id: 'a', parentId: null, sortOrder: 0 },
      { id: 'b', parentId: null, sortOrder: 5 },
      { id: 'c', parentId: null, sortOrder: 9 },
      { id: 'b1', parentId: 'b', sortOrder: 0 },
      { id: 'b2', parentId: 'b', sortOrder: 0 },
      { id: 'b3', parentId: 'b', sortOrder: 1 },
    ];
    const sorted = () =>
      [...rows].sort((x, y) => x.sortOrder - y.sortOrder || x.id.localeCompare(y.id));
    const category = {
      findMany: jest.fn(async () => sorted().map((r) => ({ ...r }))),
      update: jest.fn(async ({ where, data }: any) =>
        Object.assign(rows.find((r) => r.id === where.id)!, data),
      ),
    };
    const prisma = { $transaction: (run: any) => run({ category }) };
    const under = (parentId: string | null) =>
      sorted()
        .filter((r) => r.parentId === parentId)
        .map((r) => r.id)
        .join(' ');
    return { service: new CategoriesService(prisma as any, {} as any), under };
  }

  it.each([
    ['c', 'a', 'before', 'c a b'],
    ['a', 'c', 'after', 'b c a'],
    ['a', 'b', 'after', 'b a c'],
  ] as const)('puts %s %s %s', async (id, target, position, expected) => {
    const { service, under } = build();
    await service.reorder(id, target, position);
    expect(under(null)).toBe(expected);
  });

  it('places exactly where dropped among equal sort orders', async () => {
    const { service, under } = build();
    await service.reorder('b3', 'b1', 'after');
    expect(under('b')).toBe('b1 b3 b2');
  });

  it('moves between levels', async () => {
    const { service, under } = build();
    await service.reorder('c', 'b', 'inside');
    expect(under('b')).toBe('b1 b2 b3 c');
    await service.reorder('b2', 'a', 'before');
    expect(under(null)).toBe('b2 a b');
  });

  it('defaults to before, as the old page sends no position', async () => {
    const { service, under } = build();
    await service.reorder('c', 'b');
    expect(under(null)).toBe('a c b');
  });

  it('refuses its own subcategories, unknown ids and positions', async () => {
    const { service } = build();
    await expect(service.reorder('b', 'b1', 'after')).rejects.toThrow('own subcategory');
    await expect(service.reorder('b', 'b1', 'inside')).rejects.toThrow('own subcategory');
    await expect(service.reorder('b', 'zzz', 'after')).rejects.toThrow('not found');
    await expect(service.reorder('b', 'a', 'x' as any)).rejects.toThrow('position');
  });
});
