'use client';

import {
  FolderTree,
  Tag,
  Building2,
  Search,
  Check,
  ChevronRight,
  Plus,
  X,
  Loader2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { cn } from '@/lib/utils';

// ──────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────

interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  children?: Category[];
  productCount?: number;
}

/** A category with its place in the tree, for search results and pickers. */
interface FlatCategory {
  id: string;
  name: string;
  path: string;
  depth: number;
}

function flattenCategories(nodes: Category[], parents: string[] = []): FlatCategory[] {
  return nodes.flatMap((c) => [
    { id: c.id, name: c.name, path: [...parents, c.name].join(' › '), depth: parents.length },
    ...flattenCategories(c.children ?? [], [...parents, c.name]),
  ]);
}

function containsId(category: Category, id: string): boolean {
  return (category.children ?? []).some((c) => c.id === id || containsId(c, id));
}

/** URL slug for a new category or brand ("Smart Watches" → "smart-watches"). */
function slugFor(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length >= 2 ? slug : `${fallback}-${Date.now().toString(36)}`;
}

interface Brand {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
}

interface CategorizationFormProps {
  categoryId: string;
  brandId: string;
  tags: string[];
  isFeatured: boolean;
  onCategoryChange: (id: string) => void;
  onBrandChange: (id: string) => void;
  onTagsChange: (tags: string[]) => void;
  onFeaturedChange: (featured: boolean) => void;
}

// ──────────────────────────────────────────────────────────
// Category Tree Item
// ──────────────────────────────────────────────────────────

interface CategoryTreeItemProps {
  category: Category;
  selectedId: string;
  onSelect: (id: string) => void;
  level: number;
}

function CategoryTreeItem({ category, selectedId, onSelect, level }: CategoryTreeItemProps) {
  const [expanded, setExpanded] = useState(() => containsId(category, selectedId));
  // Open the branch holding the selected category (e.g. one just created).
  useEffect(() => {
    if (containsId(category, selectedId)) {
      setExpanded(true);
    }
  }, [category, selectedId]);
  const hasChildren = category.children && category.children.length > 0;
  const isSelected = category.id === selectedId;

  return (
    <div>
      <button
        onClick={() => onSelect(category.id)}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
          isSelected ? 'bg-brand-50 text-brand-700' : 'text-gray-700 hover:bg-gray-50',
        )}
        style={{ paddingLeft: `${level * 16 + 12}px` }}
      >
        {hasChildren && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
            className="flex-shrink-0"
          >
            <ChevronRight
              className={cn('h-4 w-4 text-gray-400 transition-transform', expanded && 'rotate-90')}
            />
          </button>
        )}
        {!hasChildren && <span className="w-4" />}
        <span className="flex-1 text-left">{category.name}</span>
        {isSelected && <Check className="h-4 w-4 text-brand-600" />}
        {category.productCount !== undefined && (
          <span className="text-xs text-gray-400">{category.productCount}</span>
        )}
      </button>
      {expanded && hasChildren && (
        <div>
          {category.children!.map((child) => (
            <CategoryTreeItem
              key={child.id}
              category={child}
              selectedId={selectedId}
              onSelect={onSelect}
              level={level + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────
// Categorization Form
// ──────────────────────────────────────────────────────────

/**
 * Product categorization form with category tree selection,
 * brand selection, and tags management.
 */
export function CategorizationForm({
  categoryId,
  brandId,
  tags,
  isFeatured,
  onCategoryChange,
  onBrandChange,
  onTagsChange,
  onFeaturedChange,
}: CategorizationFormProps) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categorySearch, setCategorySearch] = useState('');
  const [brandSearch, setBrandSearch] = useState('');
  const [newTag, setNewTag] = useState('');
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);
  const [isLoadingBrands, setIsLoadingBrands] = useState(true);

  // ─── Load Categories ──────────────────────────────────────────────

  const loadCategories = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/categories');
      setCategories(data.data ?? data ?? []);
    } catch (err) {
      console.error('Failed to load categories:', err);
      toast.error(getApiErrorMessage(err, 'Failed to load categories'));
    } finally {
      setIsLoadingCategories(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  // ─── Load Brands ──────────────────────────────────────────────────

  // Every page: the API sends at most 100 brands at a time (20 by default,
  // which used to hide the rest).
  const loadBrands = useCallback(async () => {
    try {
      const all: Brand[] = [];
      for (let page = 1; page <= 20; page++) {
        const { data } = await apiClient.get(`/brands?limit=100&page=${page}`);
        const list: Brand[] = data.data ?? data ?? [];
        all.push(...list);
        const totalPages: number = data.meta?.totalPages ?? 1;
        if (list.length === 0 || page >= totalPages) {
          break;
        }
      }
      setBrands(all);
    } catch (err) {
      console.error('Failed to load brands:', err);
      toast.error(getApiErrorMessage(err, 'Failed to load brands'));
    } finally {
      setIsLoadingBrands(false);
    }
  }, []);

  useEffect(() => {
    void loadBrands();
  }, [loadBrands]);

  // ─── Quick create (category, sub-category, brand) ─────────────────

  const flatCategories = useMemo(() => flattenCategories(categories), [categories]);
  const selectedCategory = flatCategories.find((c) => c.id === categoryId);
  const [newCategory, setNewCategory] = useState<{ name: string; parentId: string } | null>(null);
  const [newBrandName, setNewBrandName] = useState<string | null>(null);
  const [creating, setCreating] = useState<'category' | 'brand' | null>(null);

  const createCategory = async () => {
    const name = newCategory?.name.trim() ?? '';
    if (name.length < 2) {
      toast.error('Category name must be at least 2 characters');
      return;
    }
    setCreating('category');
    try {
      const { data } = await apiClient.post('/categories', {
        name,
        slug: slugFor(name, 'category'),
        ...(newCategory?.parentId ? { parentId: newCategory.parentId } : {}),
      });
      const created = (data?.data ?? data) as { id: string };
      await loadCategories();
      onCategoryChange(created.id);
      toast.success(
        newCategory?.parentId ? `Sub-category "${name}" created` : `Category "${name}" created`,
      );
      setNewCategory(null);
      setCategorySearch('');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not create the category'));
    } finally {
      setCreating(null);
    }
  };

  const createBrand = async () => {
    const name = newBrandName?.trim() ?? '';
    if (name.length < 2) {
      toast.error('Brand name must be at least 2 characters');
      return;
    }
    setCreating('brand');
    try {
      const { data } = await apiClient.post('/brands', { name, slug: slugFor(name, 'brand') });
      const created = (data?.data ?? data) as { id: string };
      await loadBrands();
      onBrandChange(created.id);
      toast.success(`Brand "${name}" created`);
      setNewBrandName(null);
      setBrandSearch('');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not create the brand'));
    } finally {
      setCreating(null);
    }
  };

  // ─── Tag Handlers ─────────────────────────────────────────────────

  const addTag = () => {
    const trimmed = newTag.trim().toLowerCase();
    if (trimmed && !tags.includes(trimmed)) {
      onTagsChange([...tags, trimmed]);
      setNewTag('');
    }
  };

  const removeTag = (tag: string) => {
    onTagsChange(tags.filter((t) => t !== tag));
  };

  // ─── Filter ───────────────────────────────────────────────────────

  const filteredBrands = brands.filter((b) =>
    b.name.toLowerCase().includes(brandSearch.toLowerCase()),
  );
  const categoryQuery = categorySearch.trim().toLowerCase();
  const matchingCategories = categoryQuery
    ? flatCategories.filter((c) => c.path.toLowerCase().includes(categoryQuery))
    : [];

  return (
    <div className="space-y-6">
      {/* Category Selection */}
      <div className="bento-card p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2">
          <FolderTree className="h-5 w-5 text-gray-400" />
          <h2 className="text-lg font-black text-gray-900 tracking-tight">Category</h2>
          {!newCategory && (
            <button
              type="button"
              onClick={() =>
                setNewCategory({ name: categorySearch.trim(), parentId: categoryId || '' })
              }
              className="btn btn-secondary btn-sm ml-auto gap-1.5"
            >
              <Plus className="h-4 w-4" />
              New category
            </button>
          )}
        </div>

        {newCategory && (
          <div className="mb-4 space-y-3 rounded-[1.25rem] border border-foreground/[0.06] bg-gray-50 p-4">
            <div>
              <label htmlFor="new-category-name" className="field-label">
                New category name
              </label>
              <input
                id="new-category-name"
                type="text"
                autoFocus
                value={newCategory.name}
                onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void createCategory();
                  }
                }}
                placeholder="e.g., Smart Watches"
                className="field-input w-full"
              />
            </div>
            <div>
              <label htmlFor="new-category-parent" className="field-label">
                Put it under
              </label>
              <select
                id="new-category-parent"
                value={newCategory.parentId}
                onChange={(e) => setNewCategory({ ...newCategory, parentId: e.target.value })}
                className="field-input w-full"
              >
                <option value="">Nothing: a main category</option>
                {flatCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {'\u00A0\u00A0'.repeat(c.depth)}
                    {c.name} (sub-category)
                  </option>
                ))}
              </select>
              <p className="field-hint mt-1">Pick a category to make this a sub-category of it.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewCategory(null)}
                disabled={creating === 'category'}
                className="btn btn-secondary btn-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void createCategory()}
                disabled={creating === 'category'}
                className="btn btn-primary btn-sm gap-1.5"
              >
                {creating === 'category' && <Loader2 className="h-4 w-4 animate-spin" />}
                Create and select
              </button>
            </div>
          </div>
        )}

        {/* Search */}
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={categorySearch}
            onChange={(e) => setCategorySearch(e.target.value)}
            placeholder="Search categories..."
            className="field-input w-full pl-11 pr-4"
          />
        </div>

        {/* Category Tree */}
        <div className="scrollbar-thin max-h-64 overflow-y-auto rounded-[1.25rem] border border-foreground/[0.06] bg-card p-1.5">
          {isLoadingCategories ? (
            <div className="p-4 text-center text-sm text-gray-500">Loading categories...</div>
          ) : categoryQuery ? (
            matchingCategories.length === 0 ? (
              <div className="p-4 text-center text-sm text-gray-500">
                No category matches &ldquo;{categorySearch.trim()}&rdquo;.{' '}
                <button
                  type="button"
                  onClick={() =>
                    setNewCategory({ name: categorySearch.trim(), parentId: categoryId || '' })
                  }
                  className="font-semibold text-primary hover:underline"
                >
                  Create it
                </button>
              </div>
            ) : (
              matchingCategories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onCategoryChange(c.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    c.id === categoryId
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-gray-700 hover:bg-gray-50',
                  )}
                >
                  <span className="flex-1">{c.path}</span>
                  {c.id === categoryId && <Check className="h-4 w-4 text-brand-600" />}
                </button>
              ))
            )
          ) : categories.length === 0 ? (
            <div className="p-4 text-center text-sm text-gray-500">
              No categories yet. Use &ldquo;New category&rdquo; to add one.
            </div>
          ) : (
            categories.map((category) => (
              <CategoryTreeItem
                key={category.id}
                category={category}
                selectedId={categoryId}
                onSelect={onCategoryChange}
                level={0}
              />
            ))
          )}
        </div>
        {selectedCategory && (
          <p className="mt-2 text-sm text-gray-600">
            Selected: <span className="font-semibold text-gray-900">{selectedCategory.path}</span>
          </p>
        )}
      </div>

      {/* Brand Selection */}
      <div className="bento-card p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2">
          <Building2 className="h-5 w-5 text-gray-400" />
          <h2 className="text-lg font-black text-gray-900 tracking-tight">Brand</h2>
          {newBrandName === null && (
            <button
              type="button"
              onClick={() => setNewBrandName(brandSearch.trim())}
              className="btn btn-secondary btn-sm ml-auto gap-1.5"
            >
              <Plus className="h-4 w-4" />
              New brand
            </button>
          )}
        </div>

        {newBrandName !== null && (
          <div className="mb-4 space-y-3 rounded-[1.25rem] border border-foreground/[0.06] bg-gray-50 p-4">
            <div>
              <label htmlFor="new-brand-name" className="field-label">
                New brand name
              </label>
              <input
                id="new-brand-name"
                type="text"
                autoFocus
                value={newBrandName}
                onChange={(e) => setNewBrandName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void createBrand();
                  }
                }}
                placeholder="e.g., Casio"
                className="field-input w-full"
              />
              <p className="field-hint mt-1">
                Add a logo and details later under Products › Brands.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewBrandName(null)}
                disabled={creating === 'brand'}
                className="btn btn-secondary btn-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void createBrand()}
                disabled={creating === 'brand'}
                className="btn btn-primary btn-sm gap-1.5"
              >
                {creating === 'brand' && <Loader2 className="h-4 w-4 animate-spin" />}
                Create and select
              </button>
            </div>
          </div>
        )}

        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={brandSearch}
            onChange={(e) => setBrandSearch(e.target.value)}
            placeholder="Search brands..."
            className="field-input w-full pl-11 pr-4"
          />
        </div>

        <div className="scrollbar-thin max-h-48 overflow-y-auto rounded-[1.25rem] border border-foreground/[0.06] bg-card p-1.5">
          {isLoadingBrands ? (
            <div className="p-4 text-center text-sm text-gray-500">Loading brands...</div>
          ) : filteredBrands.length === 0 ? (
            <div className="p-4 text-center text-sm text-gray-500">
              {brandSearch.trim() ? (
                <>
                  No brand matches &ldquo;{brandSearch.trim()}&rdquo;.{' '}
                  <button
                    type="button"
                    onClick={() => setNewBrandName(brandSearch.trim())}
                    className="font-semibold text-primary hover:underline"
                  >
                    Create it
                  </button>
                </>
              ) : (
                'No brands yet. Use “New brand” to add one.'
              )}
            </div>
          ) : (
            filteredBrands.map((brand) => (
              <button
                key={brand.id}
                onClick={() => onBrandChange(brand.id)}
                className={cn(
                  'flex w-full items-center gap-3 px-3 py-2 text-sm transition-colors',
                  brand.id === brandId
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-gray-700 hover:bg-gray-50',
                )}
              >
                {brand.logo ? (
                  <img
                    src={brand.logo}
                    alt={brand.name}
                    className="h-6 w-6 rounded object-contain"
                  />
                ) : (
                  <div className="flex h-6 w-6 items-center justify-center rounded bg-gray-200 text-xs font-medium text-gray-500">
                    {brand.name.charAt(0)}
                  </div>
                )}
                <span className="flex-1 text-left">{brand.name}</span>
                {brand.id === brandId && <Check className="h-4 w-4 text-brand-600" />}
              </button>
            ))
          )}
        </div>
        {brands.find((b) => b.id === brandId) && (
          <p className="mt-2 text-sm text-gray-600">
            Selected:{' '}
            <span className="font-semibold text-gray-900">
              {brands.find((b) => b.id === brandId)?.name}
            </span>
          </p>
        )}
      </div>

      {/* Tags */}
      <div className="bento-card p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2">
          <Tag className="h-5 w-5 text-gray-400" />
          <h2 className="text-lg font-black text-gray-900 tracking-tight">Tags</h2>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-600"
            >
              {tag}
              <button
                onClick={() => removeTag(tag)}
                className="rounded-full p-0.5 hover:bg-gray-200"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag();
              }
            }}
            placeholder="Add a tag..."
            className="field-input flex-1 py-2.5"
          />
          <button onClick={addTag} disabled={!newTag.trim()} className="btn btn-soft btn-sm">
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Featured Toggle */}
      <div className="bento-card p-6 sm:p-8">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={isFeatured}
            onChange={(e) => onFeaturedChange(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
          />
          <div>
            <p className="text-sm font-medium text-gray-900">Featured Product</p>
            <p className="text-xs text-gray-500">
              Display this product in the featured section on the homepage
            </p>
          </div>
        </label>
      </div>
    </div>
  );
}
