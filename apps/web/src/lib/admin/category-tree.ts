/** Working out where a dragged category lands in Admin > Categories. */

export interface TreeCategory {
  id: string;
  name: string;
  children: TreeCategory[];
}

export type DropPosition = 'before' | 'after' | 'inside';

/** What the server is asked to do. */
export interface Placement {
  targetId: string;
  position: DropPosition;
}

/** A visible row, top to bottom. */
export interface TreeRow<T extends TreeCategory> {
  category: T;
  level: number;
  /** Parents from the main category down; empty for a main category. */
  parents: T[];
  /** Its subcategories are listed below it. */
  isOpen: boolean;
}

export function visibleRows<T extends TreeCategory>(
  categories: T[],
  isOpen: (id: string) => boolean,
  parents: T[] = [],
): Array<TreeRow<T>> {
  return categories.flatMap((category) => {
    const children = category.children as T[];
    const open = children.length > 0 && isOpen(category.id);
    return [
      { category, level: parents.length, parents, isOpen: open },
      ...(open ? visibleRows(children, isOpen, [...parents, category]) : []),
    ];
  });
}

/** The list a category is in, its place there and its parent. */
export function locate<T extends TreeCategory>(
  categories: T[],
  id: string,
  parent: T | null = null,
): { siblings: T[]; index: number; parent: T | null } | null {
  const index = categories.findIndex((c) => c.id === id);
  if (index >= 0) {
    return { siblings: categories, index, parent };
  }
  for (const category of categories) {
    const found = locate(category.children as T[], id, category);
    if (found) {
      return found;
    }
  }
  return null;
}

export function contains(category: TreeCategory, id: string): boolean {
  return category.id === id || category.children.some((child) => contains(child, id));
}

/** The placement that describes where a category is now (to undo a move). */
export function placementOf(categories: TreeCategory[], id: string): Placement | null {
  const at = locate(categories, id);
  if (!at) {
    return null;
  }
  const next = at.siblings[at.index + 1];
  if (next) {
    return { targetId: next.id, position: 'before' };
  }
  const previous = at.siblings[at.index - 1];
  if (previous) {
    return { targetId: previous.id, position: 'after' };
  }
  return at.parent ? { targetId: at.parent.id, position: 'inside' } : null;
}

/** The tree after a move. Returns the same array when nothing would change. */
export function moveCategory<T extends TreeCategory>(
  categories: T[],
  id: string,
  { targetId, position }: Placement,
): T[] {
  const from = locate(categories, id);
  const moved = from?.siblings[from.index];
  if (!from || !moved || contains(moved, targetId) || !locate(categories, targetId)) {
    return categories;
  }

  const rebuild = (list: T[]): T[] =>
    list.flatMap((category) => {
      if (category.id === id) {
        return [];
      }
      const children = rebuild(category.children as T[]);
      const isTarget = category.id === targetId;
      const kept = {
        ...category,
        children: isTarget && position === 'inside' ? [...children, moved] : children,
      };
      if (isTarget && position !== 'inside') {
        return position === 'before' ? [moved, kept] : [kept, moved];
      }
      return [kept];
    });

  const next = rebuild(categories);
  const to = locate(next, id);
  const unchanged = to?.index === from.index && to.parent?.id === from.parent?.id;
  return unchanged ? categories : next;
}

/** Where the line or the frame is drawn, and what dropping does. */
export interface Drop extends Placement {
  rowId: string;
  edge: 'top' | 'bottom' | 'middle';
  level: number;
  /** "Above “Bags”", shown while dragging and after dropping. */
  label: string;
}

interface Pointer {
  /** Position within the row: 0 at its top, 1 at its bottom. */
  y: number;
  /** The level the pointer is at, sideways. */
  level: number;
}

/**
 * What dropping on a row does: its upper part places above it, its lower part
 * below it, the middle makes it a subcategory. The line always shows between
 * the two rows it will end up between. Null when that would change nothing.
 */
export function dropOnRow<T extends TreeCategory>(
  categories: T[],
  row: TreeRow<T>,
  dragged: T,
  pointer: Pointer,
): Drop | null {
  const { category, level, parents } = row;
  if (contains(dragged, category.id)) {
    return null;
  }

  const make = (target: T, position: DropPosition, edge: Drop['edge'], at: number): Drop | null => {
    const next = moveCategory(categories, dragged.id, { targetId: target.id, position });
    if (next === categories) {
      return null;
    }
    const from = locate(categories, dragged.id)?.parent ?? null;
    const to = locate(next, dragged.id)?.parent ?? null;
    let label = `Inside “${target.name}” as a subcategory`;
    if (position !== 'inside') {
      label = `${position === 'before' ? 'Above' : 'Below'} “${target.name}”`;
      if (from?.id !== to?.id) {
        label += to ? `, inside “${to.name}”` : ', as a main category';
      }
    }
    return { targetId: target.id, position, rowId: category.id, edge, level: at, label };
  };

  if (pointer.y < 0.3) {
    return make(category, 'before', 'top', level);
  }
  if (pointer.y <= 0.7) {
    return make(category, 'inside', 'middle', level);
  }

  // Below an open category comes its first subcategory, so that is the place.
  const firstChild = (category.children as T[]).find((child) => child.id !== dragged.id);
  if (row.isOpen && firstChild) {
    return make(firstChild, 'before', 'bottom', level + 1);
  }

  // Below the last subcategory, moving left leaves the group.
  const chain = [...parents, category];
  let at = level;
  while (at > pointer.level && at > 0) {
    const siblings = chain[at - 1]!.children.filter((child) => child.id !== dragged.id);
    if (siblings[siblings.length - 1]?.id !== chain[at]!.id) {
      break;
    }
    at--;
  }
  return make(chain[at]!, 'after', 'bottom', at);
}
