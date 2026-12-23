'use client';

import {
  ChevronDown,
  ChevronRight,
  Edit,
  FolderTree,
  GripVertical,
  Package,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  dropOnRow,
  locate,
  visibleRows,
  type Drop,
  type Placement,
  type TreeRow,
} from '@/lib/admin/category-tree';
import { cn } from '@/lib/utils';

export interface Category {
  id: string;
  name: string;
  nameBn: string | null;
  slug: string;
  description: string | null;
  image: string | null;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  children: Category[];
  productCount: number;
}

/** Sideways step per level, and where level 0 starts, in pixels. */
const INDENT = 32;
const ROW_PADDING = 12;
/** The pointer must move this far before a press becomes a drag. */
const DRAG_THRESHOLD = 5;
/** Holding over a closed category this long opens it. */
const OPEN_AFTER_MS = 600;
/** Near the top or bottom of the screen the page scrolls along. */
const SCROLL_ZONE = 90;

interface CategoryTreeProps {
  categories: Category[];
  /** False while searching, when not every row is shown. */
  canReorder: boolean;
  /** The category that was just moved, marked for a moment. */
  movedId: string | null;
  onMove: (category: Category, placement: Placement, label: string) => void;
  onEdit: (category: Category) => void;
  onDelete: (id: string) => void;
  onAddChild: (parentId: string) => void;
}

export function CategoryTree({
  categories,
  canReorder,
  movedId,
  onMove,
  onEdit,
  onDelete,
  onAddChild,
}: CategoryTreeProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [dragged, setDragged] = useState<Category | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);

  // The dragged category's own subcategories travel with it, so hide them.
  const rows = visibleRows(categories, (id) => !closed.has(id) && id !== dragged?.id);

  // Read by the pointer listeners, which outlive a render.
  const latest = useRef({ rows, categories, onMove });
  latest.current = { rows, categories, onMove };

  const toggle = useCallback((id: string, open?: boolean) => {
    setClosed((prev) => {
      const next = new Set(prev);
      if (open ?? prev.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  useEffect(() => () => stopRef.current?.(), []);

  useEffect(() => {
    if (movedId) {
      listRef.current
        ?.querySelector(`[data-row="${CSS.escape(movedId)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [movedId]);

  /** What dropping at this point of the screen would do. */
  function findDrop(category: Category, x: number, y: number): Drop | null {
    const list = listRef.current;
    if (!list) {
      return null;
    }
    const { rows: shown, categories: tree } = latest.current;
    const elements = [...list.querySelectorAll<HTMLElement>('[data-row]')];
    const left = list.getBoundingClientRect().left + ROW_PADDING;
    const level = Math.max(0, Math.floor((x - left) / INDENT));

    for (const [index, element] of elements.entries()) {
      const box = element.getBoundingClientRect();
      const row = shown[index];
      if (row && (y < box.bottom || index === elements.length - 1)) {
        // Under the whole list is always the end of the main categories.
        const below = y > box.bottom + 4;
        return dropOnRow(tree, row, category, {
          y: Math.min(1, Math.max(0, (y - box.top) / box.height)),
          level: below ? 0 : level,
        });
      }
    }
    return null;
  }

  function startPress(event: React.PointerEvent, category: Category) {
    const target = event.target as HTMLElement;
    const onHandle = target.closest('[data-handle]');
    if (
      !canReorder ||
      event.button !== 0 ||
      stopRef.current ||
      // A finger on the row scrolls the page; only the handle drags.
      (event.pointerType !== 'mouse' && !onHandle) ||
      (!onHandle && target.closest('button'))
    ) {
      return;
    }

    const pointerId = event.pointerId;
    const start = { x: event.clientX, y: event.clientY };
    const point = { ...start };
    let active = false;
    let current: Drop | null = null;
    let frame = 0;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let hovered = '';

    const update = () => {
      if (chipRef.current) {
        chipRef.current.style.transform = `translate(${point.x + 14}px, ${point.y + 14}px)`;
      }
      const next = findDrop(category, point.x, point.y);
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        current = next;
        setDrop(next);
      }
      const over = next?.edge === 'middle' ? next.rowId : '';
      if (over !== hovered) {
        hovered = over;
        clearTimeout(openTimer);
        if (over) {
          openTimer = setTimeout(() => toggle(over, true), OPEN_AFTER_MS);
        }
      }
    };

    const tick = () => {
      const fromBottom = window.innerHeight - point.y;
      const speed =
        point.y < SCROLL_ZONE
          ? point.y - SCROLL_ZONE
          : fromBottom < SCROLL_ZONE
            ? SCROLL_ZONE - fromBottom
            : 0;
      if (speed) {
        window.scrollBy(0, speed / 6);
      }
      update();
      frame = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) {
        return;
      }
      point.x = e.clientX;
      point.y = e.clientY;
      if (!active && Math.hypot(point.x - start.x, point.y - start.y) > DRAG_THRESHOLD) {
        active = true;
        setDragged(category);
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        frame = requestAnimationFrame(tick);
      }
    };

    const stop = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', stop);
      cancelAnimationFrame(frame);
      clearTimeout(openTimer);
      if (active) {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragged(null);
        setDrop(null);
      }
      stopRef.current = null;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) {
        return;
      }
      const result = active ? findDrop(category, e.clientX, e.clientY) : null;
      stop();
      if (result) {
        if (result.position === 'inside') {
          toggle(result.targetId, true); // so the moved category can be seen
        }
        latest.current.onMove(category, result, result.label);
      }
    };
    const onCancel = (e: PointerEvent) => {
      if (e.pointerId === pointerId) {
        stop();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stop();
      }
    };

    stopRef.current = stop;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', stop);
  }

  /** Arrow keys on the handle move a category within its group. */
  function moveByKey(event: React.KeyboardEvent, category: Category) {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!step || !canReorder) {
      return;
    }
    event.preventDefault();
    const at = locate(categories, category.id);
    const neighbour = at?.siblings[at.index + step];
    if (neighbour) {
      onMove(
        category,
        { targetId: neighbour.id, position: step < 0 ? 'before' : 'after' },
        `${step < 0 ? 'Above' : 'Below'} “${neighbour.name}”`,
      );
    }
  }

  return (
    <div ref={listRef} className={cn('pb-6', dragged && 'select-none')}>
      {rows.map((row) => (
        <CategoryRow
          key={row.category.id}
          row={row}
          canReorder={canReorder}
          isDragged={dragged?.id === row.category.id}
          isDragging={dragged !== null}
          isMoved={movedId === row.category.id}
          drop={drop?.rowId === row.category.id ? drop : null}
          isNewParent={
            drop !== null &&
            drop.edge !== 'middle' &&
            drop.level > 0 &&
            locate(categories, drop.targetId)?.parent?.id === row.category.id
          }
          onPress={startPress}
          onKeyMove={moveByKey}
          onToggle={toggle}
          onEdit={onEdit}
          onDelete={onDelete}
          onAddChild={onAddChild}
        />
      ))}

      {dragged &&
        createPortal(
          <div
            ref={chipRef}
            aria-hidden="true"
            className="pointer-events-none fixed left-0 top-0 z-[100] max-w-[min(20rem,80vw)] rounded-lg border border-brand-500 bg-card px-3 py-2 shadow-xl"
            style={{ transform: 'translate(-999px, -999px)' }}
          >
            <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <GripVertical className="h-4 w-4 flex-shrink-0 text-gray-400" />
              <span className="truncate">{dragged.name}</span>
              {dragged.children.length > 0 && (
                <span className="flex-shrink-0 text-xs font-normal text-gray-500">
                  +{dragged.children.length} inside
                </span>
              )}
            </p>
            <p
              className={cn(
                'mt-0.5 text-xs',
                drop ? 'font-medium text-brand-700' : 'text-gray-500',
              )}
            >
              {drop ? drop.label : 'Stays where it is'}
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}

interface CategoryRowProps {
  row: TreeRow<Category>;
  canReorder: boolean;
  isDragged: boolean;
  isDragging: boolean;
  isMoved: boolean;
  drop: Drop | null;
  /** The dragged category would become a subcategory of this one. */
  isNewParent: boolean;
  onPress: (event: React.PointerEvent, category: Category) => void;
  onKeyMove: (event: React.KeyboardEvent, category: Category) => void;
  onToggle: (id: string) => void;
  onEdit: (category: Category) => void;
  onDelete: (id: string) => void;
  onAddChild: (parentId: string) => void;
}

function CategoryRow({
  row,
  canReorder,
  isDragged,
  isDragging,
  isMoved,
  drop,
  isNewParent,
  onPress,
  onKeyMove,
  onToggle,
  onEdit,
  onDelete,
  onAddChild,
}: CategoryRowProps) {
  const { category, level, isOpen } = row;
  const hasChildren = category.children.length > 0;

  return (
    <div
      data-row={category.id}
      onPointerDown={(e) => onPress(e, category)}
      className={cn(
        'group relative flex items-center gap-2 rounded-lg border border-transparent py-2.5 pr-3 transition-colors duration-300',
        canReorder && !isDragging && 'cursor-grab',
        !isDragging && 'hover:bg-gray-50',
        isDragged && 'border-dashed border-gray-300 bg-gray-50 opacity-50',
        isNewParent && 'bg-brand-50',
        drop?.edge === 'middle' && 'border-brand-500 bg-brand-50 ring-1 ring-brand-500',
        isMoved && 'border-brand-500 bg-brand-50',
      )}
      style={{ paddingLeft: level * INDENT + ROW_PADDING }}
    >
      {/* Where it will land */}
      {drop && drop.edge !== 'middle' && (
        <div
          data-drop-line
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute right-2 z-10 h-[3px] rounded-full bg-brand-600',
            drop.edge === 'top' ? '-top-[2px]' : '-bottom-[2px]',
          )}
          style={{ left: drop.level * INDENT + ROW_PADDING }}
        >
          <span className="absolute -left-1 -top-1 h-[11px] w-[11px] rounded-full border-[3px] border-brand-600 bg-white" />
        </div>
      )}

      {/* Drag Handle */}
      {canReorder && (
        <button
          type="button"
          data-handle
          onKeyDown={(e) => onKeyMove(e, category)}
          aria-label={`Move ${category.name}. Drag, or use the up and down arrow keys.`}
          title="Drag to move"
          className="-my-1.5 -ml-1 flex-shrink-0 cursor-grab touch-none rounded p-1.5 text-gray-400 hover:text-gray-700"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}

      {/* Expand/Collapse */}
      <button
        type="button"
        onClick={() => onToggle(category.id)}
        className="flex-shrink-0"
        disabled={!hasChildren}
        aria-label={hasChildren ? `${isOpen ? 'Close' : 'Open'} ${category.name}` : undefined}
        aria-expanded={hasChildren ? isOpen : undefined}
        aria-hidden={!hasChildren}
      >
        {hasChildren ? (
          isOpen ? (
            <ChevronDown className="h-4 w-4 text-gray-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-gray-400" />
          )
        ) : (
          <span className="block w-4" />
        )}
      </button>

      {/* Category Image */}
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-foreground/[0.04] bg-gray-50">
        {category.image ? (
          <img
            src={category.image}
            alt=""
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <FolderTree className="h-4 w-4 text-gray-300" />
        )}
      </div>

      {/* Category Info */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="line-clamp-2 text-sm font-medium text-gray-900 sm:line-clamp-1">
            {category.name}
          </span>
          {category.nameBn && (
            <span className="hidden text-xs text-gray-500 sm:inline">({category.nameBn})</span>
          )}
          {!category.isActive && (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">
              Draft
            </span>
          )}
        </div>
        <p className="truncate text-xs text-gray-500">/{category.slug}</p>
      </div>

      {/* Product Count */}
      <div className="hidden flex-shrink-0 items-center gap-1.5 text-xs text-gray-500 sm:flex">
        <Package className="h-3.5 w-3.5" />
        <span>{category.productCount} products</span>
      </div>

      {/* Actions */}
      <div
        className={cn(
          'flex flex-shrink-0 items-center gap-1 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0',
          isDragging && 'invisible',
        )}
      >
        <button
          type="button"
          onClick={() => onAddChild(category.id)}
          className="rounded-xl p-1 text-gray-400 transition-all hover:bg-gray-200 hover:text-gray-600"
          title="Add subcategory"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onEdit(category)}
          className="rounded-xl p-1 text-gray-400 transition-all hover:bg-gray-200 hover:text-gray-600"
          title="Edit"
        >
          <Edit className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(category.id)}
          className="rounded-xl p-1 text-gray-400 transition-all hover:bg-red-50 hover:text-red-600"
          title="Delete"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
