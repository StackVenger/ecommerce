'use client';

import { Plus, FolderTree, Search, Loader2 } from 'lucide-react';
import { useEffect, useState, useCallback, useRef } from 'react';
import { toast } from 'sonner';

import { CategoryFormDialog } from '@/components/admin/categories/category-form-dialog';
import { CategoryTree, type Category } from '@/components/admin/categories/category-tree';
import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { moveCategory, placementOf, type Placement } from '@/lib/admin/category-tree';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

// ──────────────────────────────────────────────────────────
// Admin Category Management Page
// ──────────────────────────────────────────────────────────

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [parentIdForNew, setParentIdForNew] = useState<string | null>(null);
  const [movedId, setMovedId] = useState<string | null>(null);
  const movedTimer = useRef<ReturnType<typeof setTimeout>>();
  /** Moves are saved one after the other, in the order they were made. */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(categories);
  latest.current = categories;
  const { confirm, dialog: confirmDialog } = useConfirm();

  // ─── Fetch Categories ─────────────────────────────────────────────

  const fetchCategories = useCallback(async () => {
    try {
      setIsLoading(true);
      const { data } = await apiClient.get('/categories');
      setCategories(data.data ?? data);
    } catch (err) {
      console.error('Failed to load categories:', err);
      toast.error(getApiErrorMessage(err, 'Failed to load categories'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // ─── Handlers ─────────────────────────────────────────────────────

  const handleEdit = (category: Category) => {
    setEditingCategory(category);
    setShowCreateDialog(true);
  };

  const handleAddChild = (parentId: string) => {
    setParentIdForNew(parentId);
    setEditingCategory(null);
    setShowCreateDialog(true);
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: 'Delete this category?',
      description: 'Products in this category will be uncategorized.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    try {
      await apiClient.delete(`/categories/${id}`);
      fetchCategories();
      toast.success('Category deleted');
    } catch (err) {
      console.error('Failed to delete category:', err);
      toast.error(getApiErrorMessage(err, 'Failed to delete category'));
    }
  };

  // ─── Drag & Drop Reorder ──────────────────────────────────────────

  useEffect(() => () => clearTimeout(movedTimer.current), []);

  /** Show the move at once, then save it; put things right if that fails. */
  const move = (category: Category, placement: Placement, label: string, isUndo = false) => {
    const before = latest.current;
    const next = moveCategory(before, category.id, placement);
    if (next === before) {
      return;
    }
    const back = placementOf(before, category.id);
    latest.current = next;
    setCategories(next);
    setMovedId(category.id);
    clearTimeout(movedTimer.current);
    movedTimer.current = setTimeout(() => setMovedId(null), 2500);

    saving.current = saving.current.then(async () => {
      try {
        await apiClient.patch(`/categories/${category.id}/reorder`, {
          targetId: placement.targetId,
          position: placement.position,
        });
        toast.success(isUndo ? `${category.name} is back where it was` : `${category.name} moved`, {
          id: 'category-move',
          description: isUndo ? undefined : label,
          action:
            back && !isUndo
              ? { label: 'Undo', onClick: () => move(category, back, '', true) }
              : undefined,
        });
      } catch (err) {
        console.error('Failed to reorder categories:', err);
        toast.error(getApiErrorMessage(err, 'Failed to reorder categories'), {
          id: 'category-move',
        });
        await fetchCategories();
      }
    });
  };

  // ─── Count totals ─────────────────────────────────────────────────

  function countCategories(cats: Category[]): number {
    return cats.reduce((sum, cat) => sum + 1 + countCategories(cat.children || []), 0);
  }

  const totalCategories = countCategories(categories);

  // ─── Filter categories by search ──────────────────────────────────

  function filterCategories(cats: Category[], query: string): Category[] {
    if (!query) {
      return cats;
    }
    const lowerQuery = query.toLowerCase();

    return cats
      .map((cat) => {
        const matchesThis =
          cat.name.toLowerCase().includes(lowerQuery) ||
          cat.nameBn?.toLowerCase().includes(lowerQuery);
        const filteredChildren = filterCategories(cat.children || [], query);

        if (matchesThis || filteredChildren.length > 0) {
          return { ...cat, children: filteredChildren };
        }
        return null;
      })
      .filter(Boolean) as Category[];
  }

  const displayCategories = filterCategories(categories, searchQuery);

  return (
    <div className="space-y-6">
      {confirmDialog}
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Categories</h1>
          <p className="page-subtitle">
            Manage your product categories ({totalCategories} categories)
          </p>
        </div>
        <button
          onClick={() => {
            setEditingCategory(null);
            setParentIdForNew(null);
            setShowCreateDialog(true);
          }}
          className="btn btn-primary gap-2"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          placeholder="Search categories..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="field-input w-full pl-11 pr-4"
        />
      </div>

      {/* Category Tree */}
      <div className="bento-card">
        <div className="border-b border-foreground/[0.04] px-6 py-4">
          <h2 className="text-lg font-black tracking-tight text-gray-900">Category Hierarchy</h2>
          <p className="text-xs text-gray-500">
            {searchQuery
              ? 'Clear the search to move categories.'
              : 'Drag a category to move it. The line shows where it will go; drop it on the middle of another category to make it a subcategory.'}
          </p>
        </div>

        <div className="p-2 sm:p-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
            </div>
          ) : displayCategories.length === 0 ? (
            <div className="py-12 text-center">
              <FolderTree className="mx-auto h-10 w-10 text-gray-300" />
              <p className="mt-3 text-sm text-gray-500">
                {searchQuery
                  ? 'No categories match your search.'
                  : 'No categories yet. Create your first category to organize products.'}
              </p>
            </div>
          ) : (
            <CategoryTree
              categories={displayCategories}
              canReorder={!searchQuery}
              movedId={movedId}
              onMove={move}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onAddChild={handleAddChild}
            />
          )}
        </div>
      </div>

      {/* Create/Edit Category Dialog */}
      <CategoryFormDialog
        isOpen={showCreateDialog}
        onClose={() => {
          setShowCreateDialog(false);
          setEditingCategory(null);
          setParentIdForNew(null);
        }}
        onSuccess={fetchCategories}
        editCategory={editingCategory}
        parentId={parentIdForNew}
      />
    </div>
  );
}
