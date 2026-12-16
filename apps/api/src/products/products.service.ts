import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { Prisma, type ProductStatus } from '@prisma/client';

import { assertCompareAtPrice } from './compare-at';
import { customerListingOrder, customerListingWhere } from './customer-listing';
import { skuBaseFromName, variantSku } from './product-sku';
import { productSlug } from './product-slug';
import { stockUpdateFor } from './stock';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkUpdateStatusDto,
  BulkDeleteDto,
  BulkAssignCategoryDto,
} from './dto/bulk-operation.dto';
import { CreateProductDto } from './dto/create-product.dto';
import { CreateVariantDto, UpdateVariantDto } from './dto/create-variant.dto';
import { ProductFilterDto, ProductSortBy, SortOrder } from './dto/product-filter.dto';
import { ReplaceVariantsDto } from './dto/replace-variants.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { productIdsByStock } from './stock-filter';
import { UploadService } from '../upload/upload.service';

/**
 * Treat any logged-in staff member as an "admin actor" — their browsing and
 * searching should not count toward customer-facing analytics widgets
 * (Most Searched Terms, Most Viewed Products, etc.).
 */
function isAdminActor(role?: string | null): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

/** Product fields a customer may see; everything else stays in the admin API. */
const PUBLIC_PRODUCT_FIELDS = [
  'id',
  'name',
  'nameBn',
  'slug',
  'description',
  'descriptionBn',
  'shortDescription',
  'sku',
  'price',
  'compareAtPrice',
  'quantity',
  'status',
  'tags',
  'isFeatured',
  'hoverImageUrl',
  'averageRating',
  'totalReviews',
  'metaTitle',
  'metaDescription',
  'createdAt',
  'updatedAt',
  'category',
  'brand',
  'images',
  'inventory',
  'variants',
  'attributes',
] as const;

const PUBLIC_VARIANT_FIELDS = [
  'id',
  'name',
  'sku',
  'price',
  'compareAtPrice',
  'quantity',
  'lowStockThreshold',
  'isDefault',
  'isActive',
  'sortOrder',
  'images',
  'attributeValues',
] as const;

const MONEY_FIELDS = new Set(['price', 'compareAtPrice']);

function pick(source: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (field in source) {
      const value = source[field];
      // Money goes out as a number everywhere (Prisma Decimals serialise
      // as strings), so clients never do arithmetic on text.
      out[field] =
        MONEY_FIELDS.has(field) && value !== null && value !== undefined ? Number(value) : value;
    }
  }
  return out;
}

/**
 * The customer-facing shape of a product: an allowlist, so an internal
 * column added later (cost price, view counts, dimensions…) never leaks
 * by default. Admins get the full record.
 */
export function toPublicProduct(product: object): Record<string, unknown> {
  const out = pick(product as Record<string, unknown>, PUBLIC_PRODUCT_FIELDS);
  if (Array.isArray(out.variants)) {
    out.variants = out.variants.map((v) =>
      pick(v as Record<string, unknown>, PUBLIC_VARIANT_FIELDS),
    );
  }
  return out;
}

/**
 * Map a free-form attribute name to the AttributeType enum so the storefront
 * can render colour-aware swatches without falling back to name matching.
 * Unknown names land in CUSTOM, preserving the previous default.
 */
function inferAttributeType(name: string): 'COLOR' | 'SIZE' | 'MATERIAL' | 'STYLE' | 'CUSTOM' {
  const trimmed = name.trim().toLowerCase();
  if (trimmed === 'color' || trimmed === 'colour') {
    return 'COLOR';
  }
  if (trimmed === 'size') {
    return 'SIZE';
  }
  if (trimmed === 'material') {
    return 'MATERIAL';
  }
  if (trimmed === 'style') {
    return 'STYLE';
  }
  return 'CUSTOM';
}

/** Statuses a customer can see: on sale, or sold out. */
const PUBLIC_PRODUCT_STATUSES: string[] = ['ACTIVE', 'OUT_OF_STOCK'];

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly uploadService: UploadService,
  ) {}

  // ─── Utility Methods ────────────────────────────────────────────────────────

  /**
   * URL slug for a product name: "vivo f23" → "vivo-f23-price-in-bangladesh".
   * A name with no Latin letters or digits gets "product-<random>-…".
   */
  generateSlug(name: string): string {
    return (
      productSlug(name) || productSlug(`product ${Math.random().toString(36).substring(2, 8)}`)
    );
  }

  /**
   * Product names are unique (letter case and spacing aside), and so are the
   * URLs made from them. Throws a 409 naming the product that already has
   * this name or URL.
   */
  private async assertUniqueName(name: string, slug: string, excludeId?: string): Promise<void> {
    const notSelf = excludeId ? { NOT: { id: excludeId } } : {};
    const sameName = await this.prisma.product.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...notSelf },
      select: { id: true, name: true },
    });
    const sameSlug =
      sameName ??
      (await this.prisma.product.findUnique({
        where: { slug },
        select: { id: true, name: true },
      }));
    if (sameSlug && sameSlug.id !== excludeId) {
      throw new ConflictException(
        `A product named "${sameSlug.name}" already exists. Product names must be unique.`,
      );
    }
  }

  /** A product SKU from its name: "Apple Watch S10" → "APPLE-WATCH-S10". */
  generateSku(name: string): string {
    return skuBaseFromName(name) || 'PRODUCT';
  }

  /** A variant SKU: the product's (base) SKU, then its option values. */
  generateVariantSku(productSku: string, attributeValues: string[]): string {
    return variantSku(productSku, attributeValues.length > 0 ? attributeValues : ['VAR']);
  }

  /** Throws a 409 naming the product that already has this SKU. */
  private async assertSkuFree(sku: string, excludeId?: string): Promise<void> {
    const clash = await this.prisma.product.findFirst({
      where: { sku, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
      select: { id: true, name: true },
    });
    if (clash) {
      throw new ConflictException(`SKU "${sku}" is already used by "${clash.name}"`);
    }
  }

  private async ensureUniqueSku(sku: string): Promise<string> {
    let currentSku = sku;
    let counter = 1;

    // eslint-disable-next-line no-constant-condition -- loop exits via return once a unique sku is found
    while (true) {
      const existing = await this.prisma.product.findUnique({
        where: { sku: currentSku },
        select: { id: true },
      });

      if (!existing) {
        return currentSku;
      }

      counter++;
      currentSku = `${sku}-${counter}`;
    }
  }

  private async ensureUniqueVariantSku(sku: string): Promise<string> {
    let currentSku = sku;
    let counter = 1;

    // eslint-disable-next-line no-constant-condition -- loop exits via return once a unique sku is found
    while (true) {
      const existing = await this.prisma.productVariant.findUnique({
        where: { sku: currentSku },
        select: { id: true },
      });

      if (!existing) {
        return currentSku;
      }

      counter++;
      currentSku = `${sku}-${counter}`;
    }
  }

  // ─── Product CRUD ───────────────────────────────────────────────────────────

  async create(dto: CreateProductDto) {
    this.logger.log(`Creating product: ${dto.name}`);

    // compareAtPrice represents the original "marked up" price for a
    // discount display ("৳1000 ৳500" with a strikethrough). It must be
    // strictly greater than price or the storefront would render a
    // negative discount badge.
    assertCompareAtPrice(dto.price, dto.compareAtPrice, { mustBeAbove: true });

    dto.name = dto.name.trim();
    const slug = this.generateSlug(dto.name);
    await this.assertUniqueName(dto.name, slug);

    const typedSku = dto.sku?.trim().toUpperCase().replace(/\s+/g, '-');
    if (typedSku) {
      await this.assertSkuFree(typedSku);
    }
    const sku = typedSku || (await this.ensureUniqueSku(this.generateSku(dto.name)));

    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
      select: { id: true },
    });

    if (!category) {
      throw new NotFoundException(`Category with ID "${dto.categoryId}" not found`);
    }

    if (dto.brandId) {
      const brand = await this.prisma.brand.findUnique({
        where: { id: dto.brandId },
        select: { id: true },
      });

      if (!brand) {
        throw new NotFoundException(`Brand with ID "${dto.brandId}" not found`);
      }
    }

    const product = await this.prisma.product.create({
      data: {
        name: dto.name,
        nameBn: dto.nameBn,
        slug,
        description: dto.description,
        descriptionBn: dto.descriptionBn,
        shortDescription: dto.shortDescription,
        sku,
        price: dto.price,
        compareAtPrice: dto.compareAtPrice,
        costPrice: dto.costPrice,
        quantity: dto.quantity ?? 0,
        status: dto.status ?? 'DRAFT',
        category: { connect: { id: dto.categoryId } },
        brand: dto.brandId ? { connect: { id: dto.brandId } } : undefined,
        // Tag search lowercases the query (line ~338); normalize on write so
        // the comparison is symmetric. Tags entered as "Electronics" become
        // "electronics" — the storefront should render with title-case CSS.
        tags: (dto.tags ?? []).map((t) => t.trim().toLowerCase()).filter((t) => t.length > 0),
        weight: dto.weight,
        weightUnit: dto.weightUnit ?? 'kg',
        length: dto.length,
        width: dto.width,
        height: dto.height,
        isFeatured: dto.isFeatured ?? false,
        hoverImageUrl: dto.hoverImageUrl || null,
        isDigital: dto.isDigital ?? false,
        metaTitle: dto.metaTitle,
        metaDescription: dto.metaDescription,
        // lowStockThreshold lives on the Inventory row, not Product. Create
        // the inventory siblings so the admin's low-stock alert threshold
        // sticks instead of silently falling back to the schema default.
        inventory: {
          create: {
            lowStockThreshold: dto.lowStockThreshold ?? 10,
          },
        },
      },
      include: {
        category: {
          select: { id: true, name: true, slug: true },
        },
        brand: {
          select: { id: true, name: true, slug: true },
        },
        images: true,
        inventory: { select: { lowStockThreshold: true } },
      },
    });

    this.logger.log(`Product created: ${product.id} (${product.slug})`);
    return product;
  }

  async findAll(filters: ProductFilterDto, actorRole?: string | null) {
    const {
      page = 1,
      limit = 20,
      sortBy = ProductSortBy.CREATED_AT,
      sortOrder = SortOrder.DESC,
      categoryId,
      categorySlug,
      brandId,
      brandSlug,
      priceMin,
      priceMax,
      search,
      status,
      tag,
      isFeatured,
      lowStock,
      outOfStock,
    } = filters;

    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = {};

    if (status && (isAdminActor(actorRole) || PUBLIC_PRODUCT_STATUSES.includes(status))) {
      where.status = status;
    } else if (!isAdminActor(actorRole)) {
      // Customers may not list DRAFT or ARCHIVED products by asking for them.
      // Lists show products on sale; a search also finds sold-out ones
      // (after the in-stock ones). Admins still see everything by default.
      where.status = customerListingWhere(Boolean(search?.trim()));
    }
    const customerSearch = !status && !isAdminActor(actorRole) && Boolean(search?.trim());

    // Conditions are collected here and ANDed, so filters never overwrite
    // each other (search used to replace the low-stock OR).
    const and: Prisma.ProductWhereInput[] = [];

    // Stock filters use the same rule as the admin Stock column, with each
    // product's and each variant's own alert level (not a fixed 10).
    if (outOfStock) {
      and.push({ id: { in: await productIdsByStock(this.prisma, 'out') } });
    } else if (lowStock) {
      and.push({ id: { in: await productIdsByStock(this.prisma, 'restock') } });
    }

    if (categoryId) {
      // Include products from child categories as well
      const childCategories = await this.prisma.category.findMany({
        where: { parentId: categoryId },
        select: { id: true },
      });
      const ids = [categoryId, ...childCategories.map((c) => c.id)];
      where.categoryId = { in: ids };
    } else if (categorySlug) {
      // Look up the category and its children to include all products in the tree
      const category = await this.prisma.category.findUnique({
        where: { slug: categorySlug },
        select: {
          id: true,
          children: { select: { id: true } },
        },
      });
      if (category) {
        const ids = [category.id, ...category.children.map((c) => c.id)];
        where.categoryId = { in: ids };
      } else {
        where.category = { slug: categorySlug };
      }
    }

    if (brandId) {
      where.brandId = brandId;
    } else if (brandSlug) {
      where.brand = { slug: brandSlug };
    }

    if (priceMin !== undefined || priceMax !== undefined) {
      where.price = {};
      if (priceMin !== undefined) {
        where.price.gte = priceMin;
      }
      if (priceMax !== undefined) {
        where.price.lte = priceMax;
      }
    }

    if (search) {
      and.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { shortDescription: { contains: search, mode: 'insensitive' } },
          { tags: { has: search.toLowerCase() } },
          { sku: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    if (tag) {
      where.tags = { has: tag };
    }

    if (isFeatured !== undefined) {
      where.isFeatured = isFeatured;
    }

    if (and.length > 0) {
      where.AND = and;
    }

    const orderBy = customerListingOrder(customerSearch, { [sortBy]: sortOrder });

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: {
          category: {
            select: { id: true, name: true, slug: true },
          },
          brand: {
            select: { id: true, name: true, slug: true },
          },
          images: {
            where: { isPrimary: true },
            take: 1,
            select: {
              id: true,
              url: true,
              thumbnailUrl: true,
              alt: true,
            },
          },
          // Default-variant cover so listing cards can show the admin's
          // chosen variant image when one is set. Falls back to product
          // images on the client when this is empty.
          variants: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              isDefault: true,
              quantity: true,
              lowStockThreshold: true,
              price: true,
              // so cards show a variant's discount, as the product page does
              compareAtPrice: true,
              images: {
                orderBy: { sortOrder: 'asc' },
                take: 1,
                select: { id: true, url: true, thumbnailUrl: true, alt: true },
              },
            },
          },
          inventory: {
            select: {
              lowStockThreshold: true,
            },
          },
          _count: {
            // Match Product.averageRating / totalReviews semantics — both
            // count APPROVED reviews only. Including PENDING/REJECTED here
            // would make the storefront card show e.g. "0 stars (3)" the
            // moment a customer submits a review.
            select: {
              reviews: { where: { status: 'APPROVED' } },
              variants: true,
            },
          },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    // Log search term for analytics (fire-and-forget). Skip when an admin
    // is the actor so internal product browsing/searching from the admin
    // panel never pollutes "Most Searched Terms" or other customer-facing
    // analytics widgets.
    if (search?.trim() && !isAdminActor(actorRole)) {
      this.prisma.searchLog
        .create({
          data: { term: search.trim().toLowerCase(), resultsCount: total },
        }) // eslint-disable-next-line @typescript-eslint/no-empty-function
        .catch(() => {});
    }

    const totalPages = Math.ceil(total / limit);

    return {
      data: isAdminActor(actorRole) ? products : products.map(toPublicProduct),
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async findById(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        brand: { select: { id: true, name: true, slug: true } },
        inventory: { select: { lowStockThreshold: true } },
        attributes: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            type: true,
            values: true,
          },
        },
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            url: true,
            thumbnailUrl: true,
            alt: true,
            isPrimary: true,
            sortOrder: true,
          },
        },
        variants: {
          orderBy: { sortOrder: 'asc' },
          include: {
            attributeValues: {
              include: { attribute: { select: { id: true, name: true, type: true } } },
            },
            images: {
              orderBy: { sortOrder: 'asc' },
              select: { id: true, url: true, thumbnailUrl: true, alt: true },
            },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${id}" not found`);
    }

    return product;
  }

  /**
   * Look up a historical slug and return the product's current canonical
   * slug + id, so the storefront can 301-redirect to the new URL.
   * Returns 404 when neither the alias nor a current product matches.
   */
  async resolveSlugAlias(oldSlug: string) {
    const alias = await this.prisma.productSlugAlias.findUnique({
      where: { oldSlug },
      select: {
        product: { select: { id: true, slug: true, status: true } },
      },
    });
    if (!alias?.product) {
      throw new NotFoundException('Product not found');
    }
    // Same rule as the product page: drafts and hidden products stay unknown.
    if (!PUBLIC_PRODUCT_STATUSES.includes(alias.product.status)) {
      throw new NotFoundException('Product not found');
    }
    return { id: alias.product.id, slug: alias.product.slug };
  }

  /**
   * Every old product slug with the product's current one, so the
   * storefront can redirect old links (shared, bookmarked, indexed) before
   * any page cache is involved. Only products the shop shows publicly, so
   * drafts and hidden products don't give away their names.
   */
  async slugAliases(): Promise<Record<string, string>> {
    const rows = await this.prisma.productSlugAlias.findMany({
      where: { product: { status: { in: PUBLIC_PRODUCT_STATUSES as ProductStatus[] } } },
      select: { oldSlug: true, product: { select: { slug: true } } },
    });
    return Object.fromEntries(
      rows.filter((r) => r.oldSlug !== r.product.slug).map((r) => [r.oldSlug, r.product.slug]),
    );
  }

  async findBySlug(slug: string, actorRole?: string | null) {
    const product = await this.prisma.product.findUnique({
      where: { slug },
      include: {
        category: {
          select: {
            id: true,
            name: true,
            nameBn: true,
            slug: true,
            parent: {
              select: { id: true, name: true, slug: true },
            },
          },
        },
        brand: {
          select: { id: true, name: true, nameBn: true, slug: true, logo: true },
        },
        variants: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            attributeValues: {
              include: {
                attribute: {
                  select: { id: true, name: true, type: true },
                },
              },
            },
            images: {
              orderBy: { sortOrder: 'asc' },
              select: {
                id: true,
                url: true,
                thumbnailUrl: true,
                alt: true,
              },
            },
          },
        },
        attributes: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            type: true,
            values: true,
          },
        },
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            url: true,
            thumbnailUrl: true,
            alt: true,
            width: true,
            height: true,
            isPrimary: true,
            sortOrder: true,
            blurHash: true,
          },
        },
        inventory: {
          select: {
            lowStockThreshold: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Hide DRAFT/ARCHIVED products from the storefront — direct-link access
    // to an archived slug should 404, not surface the old PDP.
    // Sold-out products keep their page (shown as out of stock) so links and
    // search results do not break; drafts and archived products stay hidden.
    if (!PUBLIC_PRODUCT_STATUSES.includes(product.status) && !isAdminActor(actorRole)) {
      throw new NotFoundException('Product not found');
    }

    const reviewStats = await this.prisma.review.aggregate({
      where: {
        productId: product.id,
        status: 'APPROVED',
      },
      _avg: { rating: true },
      _count: { rating: true },
    });

    const ratingDistribution = await this.prisma.review.groupBy({
      by: ['rating'],
      where: {
        productId: product.id,
        status: 'APPROVED',
      },
      _count: { rating: true },
    });

    // Admin PDP views (e.g. a staff member opening the storefront preview)
    // shouldn't count toward customer-facing view analytics.
    if (!isAdminActor(actorRole)) {
      this.logProductView(product.id).catch((err) => {
        this.logger.warn(`Failed to log view for product ${product.id}: ${err.message}`);
      });
    }

    return {
      ...(isAdminActor(actorRole) ? product : toPublicProduct(product)),
      reviewSummary: {
        averageRating: reviewStats._avg.rating ?? 0,
        totalReviews: reviewStats._count.rating,
        ratingDistribution: ratingDistribution.reduce(
          (acc, item) => {
            acc[item.rating] = item._count.rating;
            return acc;
          },
          {} as Record<number, number>,
        ),
      },
    };
  }

  private async logProductView(productId: string): Promise<void> {
    // Product.viewCount is the SOT for view analytics. ProductViewEvent has
    // no reader anywhere in the codebase; previously it was double-written
    // here, which only wasted storage. Re-introduce the event write if/when
    // a per-event analytics view is added.
    await this.prisma.product.update({
      where: { id: productId },
      data: { viewCount: { increment: 1 } },
    });
  }

  /**
   * Recompute Product.status based on effective stock.
   *
   * Variant products: sum of active variant quantities.
   * Non-variant products: Product.quantity.
   *
   * Flips ACTIVE <-> OUT_OF_STOCK in both directions. ARCHIVED and DRAFT
   * are admin overrides and are never touched — the admin must move them
   * out of those states manually.
   *
   * Accepts an optional Prisma transaction client so callers inside a
   * `$transaction` can keep the status update atomic with their changes.
   */
  async recomputeProductStatus(productId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    const product = await client.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        status: true,
        quantity: true,
        variants: {
          where: { isActive: true },
          select: { quantity: true },
        },
      },
    });
    if (!product) {
      return;
    }
    const data = stockUpdateFor(product);
    if (data) {
      await client.product.update({ where: { id: productId }, data });
    }
  }

  async update(id: string, dto: UpdateProductDto) {
    this.logger.log(`Updating product: ${id}`);

    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        sku: true,
        price: true,
        compareAtPrice: true,
        variants: {
          where: { isActive: true },
          select: { id: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException(`Product with ID "${id}" not found`);
    }

    const updateData: Prisma.ProductUpdateInput = {};

    // The URL slug always follows the name and cannot be set directly
    // (dto.slug is ignored). Renaming moves the URL; the old one is kept as
    // an alias below so existing links redirect.
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      updateData.name = name;

      if (name !== existing.name) {
        const slug = this.generateSlug(name);
        await this.assertUniqueName(name, slug, id);
        if (slug !== existing.slug) {
          updateData.slug = slug;
        }
      }
    }

    const explicitSku = dto.sku?.trim().toUpperCase();
    if (explicitSku && explicitSku !== existing.sku) {
      await this.assertSkuFree(explicitSku, id);
      updateData.sku = explicitSku;
    }

    if (dto.nameBn !== undefined) {
      updateData.nameBn = dto.nameBn;
    }
    if (dto.description !== undefined) {
      updateData.description = dto.description;
    }
    if (dto.descriptionBn !== undefined) {
      updateData.descriptionBn = dto.descriptionBn;
    }
    if (dto.shortDescription !== undefined) {
      updateData.shortDescription = dto.shortDescription;
    }
    if (dto.price !== undefined) {
      updateData.price = dto.price;
    }
    if (dto.compareAtPrice !== undefined) {
      updateData.compareAtPrice = dto.compareAtPrice;
    }
    if (dto.costPrice !== undefined) {
      updateData.costPrice = dto.costPrice;
    }

    // Validate compareAtPrice vs whichever price wins after this update.
    // Either the DTO carries a new price or we fall back to the existing
    // row. Only enforce when compareAtPrice ends up non-null.
    {
      const effectivePrice = dto.price ?? Number(existing.price);
      const effectiveCompare =
        dto.compareAtPrice !== undefined ? dto.compareAtPrice : existing.compareAtPrice;
      assertCompareAtPrice(effectivePrice, effectiveCompare, { mustBeAbove: true });
    }

    if (dto.quantity !== undefined) {
      const hasActiveVariants = existing.variants.length > 0;
      if (hasActiveVariants) {
        // variant products own quantity at the variant level
      } else {
        updateData.quantity = dto.quantity;
      }
    }
    if (dto.status !== undefined) {
      updateData.status = dto.status;
    }
    if (dto.tags !== undefined) {
      // Normalize to lowercase so they match the lowercased search query.
      updateData.tags = dto.tags.map((t) => t.trim().toLowerCase()).filter((t) => t.length > 0);
    }
    if (dto.weight !== undefined) {
      updateData.weight = dto.weight;
    }
    if (dto.weightUnit !== undefined) {
      updateData.weightUnit = dto.weightUnit;
    }
    if (dto.length !== undefined) {
      updateData.length = dto.length;
    }
    if (dto.width !== undefined) {
      updateData.width = dto.width;
    }
    if (dto.height !== undefined) {
      updateData.height = dto.height;
    }
    if (dto.isFeatured !== undefined) {
      updateData.isFeatured = dto.isFeatured;
    }
    if (dto.hoverImageUrl !== undefined) {
      updateData.hoverImageUrl = dto.hoverImageUrl || null;
    }
    if (dto.isDigital !== undefined) {
      updateData.isDigital = dto.isDigital;
    }
    if (dto.metaTitle !== undefined) {
      updateData.metaTitle = dto.metaTitle;
    }
    if (dto.metaDescription !== undefined) {
      updateData.metaDescription = dto.metaDescription;
    }

    if (dto.categoryId !== undefined) {
      const category = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
        select: { id: true },
      });

      if (!category) {
        throw new NotFoundException(`Category with ID "${dto.categoryId}" not found`);
      }

      updateData.category = { connect: { id: dto.categoryId } };
    }

    if (dto.brandId !== undefined) {
      if (dto.brandId) {
        const brand = await this.prisma.brand.findUnique({
          where: { id: dto.brandId },
          select: { id: true },
        });

        if (!brand) {
          throw new NotFoundException(`Brand with ID "${dto.brandId}" not found`);
        }

        updateData.brand = { connect: { id: dto.brandId } };
      } else {
        updateData.brand = { disconnect: true };
      }
    }

    // lowStockThreshold lives on the Inventory row; upsert it alongside the
    // Product update so the admin's edit-form value actually persists.
    if (dto.lowStockThreshold !== undefined) {
      await this.prisma.inventory.upsert({
        where: { productId: id },
        update: { lowStockThreshold: dto.lowStockThreshold },
        create: {
          productId: id,
          lowStockThreshold: dto.lowStockThreshold,
        },
      });
    }

    const product = await this.prisma.product.update({
      where: { id },
      data: updateData,
      include: {
        category: {
          select: { id: true, name: true, slug: true },
        },
        brand: {
          select: { id: true, name: true, slug: true },
        },
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: 'asc' },
        },
        inventory: { select: { lowStockThreshold: true } },
        _count: {
          select: { reviews: true, variants: true },
        },
      },
    });

    this.logger.log(`Product updated: ${product.id} (${product.slug})`);

    // Stock or status edit can flip the product into/out of OUT_OF_STOCK.
    // Cheap to recompute even if neither changed — branches on status enum.
    await this.recomputeProductStatus(id);

    // Slug change: stash the old slug so old URLs can 301-redirect instead
    // of 404. Skip if the slug didn't actually move (avoids inserting an
    // identity row), and swallow uniqueness collisions when the slug was
    // previously used and re-released (e.g. ping-pong renames).
    if (updateData.slug && existing.slug !== product.slug) {
      try {
        await this.prisma.productSlugAlias.create({
          data: { productId: id, oldSlug: existing.slug },
        });
      } catch (err) {
        // Unique violation = an alias for this slug already exists. Safe
        // to ignore — the old URL still points to the right product.
        this.logger.debug(
          `Skipped slug alias for "${existing.slug}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return product;
  }

  /**
   * Default single-product delete: mirror bulkDelete's semantics so the admin
   * UI behaves consistently. Products with no order history are hard-deleted
   * (and their Cloudinary assets cleaned up); products that have order items
   * are archived instead so historical orders stay intact.
   */
  async archive(id: string) {
    this.logger.log(`Delete-or-archive product: ${id}`);

    const product = await this.prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        _count: { select: { orderItems: true } },
      },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${id}" not found`);
    }

    if (product._count.orderItems === 0) {
      const productImages = await this.prisma.productImage.findMany({
        where: { productId: id },
        select: { url: true },
      });

      await this.prisma.product.delete({ where: { id } });

      if (productImages.length > 0) {
        await this.uploadService.deleteByUrls(productImages.map((i) => i.url));
      }

      this.logger.log(`Product hard-deleted: ${id} (${product.slug})`);
      return { deleted: true, archived: false, id, name: product.name };
    }

    if (product.status === 'ARCHIVED') {
      this.logger.warn(`Product ${id} is already archived`);
      return {
        deleted: false,
        archived: true,
        id,
        name: product.name,
        reason: 'has order history',
      };
    }

    await this.prisma.product.update({
      where: { id },
      data: { status: 'ARCHIVED' },
    });

    this.logger.log(`Product archived (has ${product._count.orderItems} order items): ${id}`);
    return {
      deleted: false,
      archived: true,
      id,
      name: product.name,
      reason: 'has order history',
    };
  }

  async permanentDelete(id: string) {
    this.logger.log(`Permanently deleting product: ${id}`);

    const product = await this.prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        _count: {
          select: { orderItems: true },
        },
      },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${id}" not found`);
    }

    if (product._count.orderItems > 0) {
      throw new ForbiddenException(
        `Cannot permanently delete product "${product.name}" because it has ${product._count.orderItems} associated order item(s). Archive it instead.`,
      );
    }

    // Snapshot the image URLs before cascade-deleting the product so we can
    // destroy the remote Cloudinary assets afterwards.
    const productImages = await this.prisma.productImage.findMany({
      where: { productId: id },
      select: { url: true },
    });

    await this.prisma.product.delete({
      where: { id },
    });

    if (productImages.length > 0) {
      await this.uploadService.deleteByUrls(productImages.map((i) => i.url));
    }

    this.logger.log(`Product permanently deleted: ${id} (${product.slug})`);
    return { deleted: true, id, name: product.name };
  }

  // ─── Variant Management ─────────────────────────────────────────────────────

  async createVariant(productId: string, dto: CreateVariantDto) {
    this.logger.log(`Creating variant for product: ${productId}`);

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, sku: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${productId}" not found`);
    }

    const attrValues = dto.attributeValues?.map((av) => av.value) ?? [];
    const rawSku = this.generateVariantSku(product.sku, attrValues);
    const sku = await this.ensureUniqueVariantSku(rawSku);

    const lastVariant = await this.prisma.productVariant.findFirst({
      where: { productId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const nextSortOrder = dto.sortOrder ?? (lastVariant ? lastVariant.sortOrder + 1 : 0);

    assertCompareAtPrice(dto.price, dto.compareAtPrice, { label: 'Variant compare-at price' });

    const variant = await this.prisma.productVariant.create({
      data: {
        product: { connect: { id: productId } },
        name: dto.name,
        sku,
        price: dto.price,
        compareAtPrice: dto.compareAtPrice,
        costPrice: dto.costPrice,
        quantity: dto.quantity ?? 0,
        lowStockThreshold: dto.lowStockThreshold ?? 10,
        weight: dto.weight,
        weightUnit: dto.weightUnit ?? 'kg',
        isActive: dto.isActive ?? true,
        sortOrder: nextSortOrder,
        attributeValues: dto.attributeValues
          ? {
              create: dto.attributeValues.map((av) => ({
                attribute: { connect: { id: av.attributeId } },
                value: av.value,
              })),
            }
          : undefined,
      },
      include: {
        attributeValues: {
          include: {
            attribute: {
              select: { id: true, name: true, type: true },
            },
          },
        },
      },
    });

    this.logger.log(`Variant created: ${variant.id} (${variant.sku})`);
    await this.recomputeProductStatus(productId);
    return variant;
  }

  async updateVariant(productId: string, variantId: string, dto: UpdateVariantDto) {
    this.logger.log(`Updating variant ${variantId} for product ${productId}`);

    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId },
      select: { id: true, price: true },
    });

    if (!variant) {
      throw new NotFoundException(
        `Variant with ID "${variantId}" not found for product "${productId}"`,
      );
    }
    assertCompareAtPrice(dto.price ?? variant.price, dto.compareAtPrice, {
      label: 'Variant compare-at price',
    });

    const updateData: Prisma.ProductVariantUpdateInput = {};

    if (dto.name !== undefined) {
      updateData.name = dto.name;
    }
    if (dto.price !== undefined) {
      updateData.price = dto.price;
    }
    if (dto.compareAtPrice !== undefined) {
      updateData.compareAtPrice = dto.compareAtPrice;
    }
    if (dto.costPrice !== undefined) {
      updateData.costPrice = dto.costPrice;
    }
    if (dto.quantity !== undefined) {
      updateData.quantity = dto.quantity;
    }
    if (dto.lowStockThreshold !== undefined) {
      updateData.lowStockThreshold = dto.lowStockThreshold;
    }
    if (dto.weight !== undefined) {
      updateData.weight = dto.weight;
    }
    if (dto.weightUnit !== undefined) {
      updateData.weightUnit = dto.weightUnit;
    }
    if (dto.isActive !== undefined) {
      updateData.isActive = dto.isActive;
    }
    if (dto.sortOrder !== undefined) {
      updateData.sortOrder = dto.sortOrder;
    }

    if (dto.attributeValues) {
      await this.prisma.productVariantAttributeValue.deleteMany({
        where: { variantId },
      });

      updateData.attributeValues = {
        create: dto.attributeValues.map((av) => ({
          attribute: { connect: { id: av.attributeId } },
          value: av.value,
        })),
      };
    }

    const updated = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: updateData,
      include: {
        attributeValues: {
          include: {
            attribute: {
              select: { id: true, name: true, type: true },
            },
          },
        },
      },
    });

    this.logger.log(`Variant updated: ${updated.id}`);
    await this.recomputeProductStatus(productId);
    return updated;
  }

  async deleteVariant(productId: string, variantId: string) {
    this.logger.log(`Deleting variant ${variantId} from product ${productId}`);

    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId },
      select: {
        id: true,
        sku: true,
        _count: {
          select: { orderItems: true },
        },
      },
    });

    if (!variant) {
      throw new NotFoundException(
        `Variant with ID "${variantId}" not found for product "${productId}"`,
      );
    }

    if (variant._count.orderItems > 0) {
      throw new ForbiddenException(
        `Cannot delete variant "${variant.sku}" because it has associated order items. Deactivate it instead.`,
      );
    }

    await this.prisma.productVariant.delete({
      where: { id: variantId },
    });

    this.logger.log(`Variant deleted: ${variantId} (${variant.sku})`);
    await this.recomputeProductStatus(productId);
    return { deleted: true, id: variantId, sku: variant.sku };
  }

  /**
   * Bulk-replace all variants for a product.
   *
   * The admin UI sends the full desired variant list as an `options` map per
   * variant (e.g. `{ Color: "Red", Size: "M" }`). This method:
   *   1. Upserts `ProductAttribute` rows per option key and unions their values.
   *   2. Diffs payload variants against existing ones using a canonical
   *      option-tuple fingerprint.
   *   3. Updates matched variants, deletes unmatched ones (or deactivates them
   *      if they have order history), creates brand-new ones.
   *   4. Resyncs `ProductVariantAttributeValue` join rows to match the payload.
   *   5. Cleans up `ProductAttribute` rows that no longer back any variant.
   */
  async replaceVariants(productId: string, dto: ReplaceVariantsDto) {
    this.logger.log(`Replacing variants for product ${productId}: ${dto.variants.length} items`);

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, sku: true, price: true },
    });
    if (!product) {
      throw new NotFoundException(`Product with ID "${productId}" not found`);
    }

    const fingerprint = (opts: Record<string, string>): string =>
      JSON.stringify(
        Object.fromEntries(Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))),
      );

    // Validate: no duplicate option-tuples in the payload.
    const payloadFps = new Set<string>();
    for (const v of dto.variants) {
      const fp = fingerprint(v.options);
      if (payloadFps.has(fp)) {
        throw new BadRequestException(`Duplicate variant combination: ${fp}`);
      }
      payloadFps.add(fp);
    }

    // Collect per-attribute value sets from the payload.
    const attrValuesMap = new Map<string, Set<string>>();
    for (const v of dto.variants) {
      for (const [attrName, val] of Object.entries(v.options)) {
        if (!attrValuesMap.has(attrName)) {
          attrValuesMap.set(attrName, new Set());
        }
        attrValuesMap.get(attrName)!.add(val);
      }
    }

    // Generate fresh SKUs for any payload variants missing one, OUTSIDE the
    // transaction (ensureUniqueVariantSku uses the base prisma client).
    const payloadSkus = await Promise.all(
      dto.variants.map(async (v) => {
        if (v.sku?.trim()) {
          return v.sku.trim().toUpperCase();
        }
        const raw = this.generateVariantSku(product.sku, Object.values(v.options));
        return this.ensureUniqueVariantSku(raw);
      }),
    );

    // Every variant SKU must be unique: refuse with a message rather than
    // silently keeping the old SKU.
    const seenSkus = new Set<string>();
    for (const sku of payloadSkus) {
      if (seenSkus.has(sku)) {
        throw new BadRequestException(`Two variants have the same SKU "${sku}"`);
      }
      seenSkus.add(sku);
    }
    const takenElsewhere = await this.prisma.productVariant.findFirst({
      where: { sku: { in: payloadSkus }, NOT: { productId } },
      select: { sku: true, product: { select: { name: true } } },
    });
    if (takenElsewhere) {
      throw new ConflictException(
        `SKU "${takenElsewhere.sku}" is already used by "${takenElsewhere.product.name}"`,
      );
    }

    // Exactly one variant carries isDefault=true. If the admin marked
    // multiple, the first one wins; if none, default to index 0 so the
    // storefront always has something to display.
    let defaultIdx = dto.variants.findIndex((v) => v.isDefault === true);
    if (defaultIdx === -1 && dto.variants.length > 0) {
      defaultIdx = 0;
    }

    // URLs orphaned by the transaction (variant images deleted or swapped).
    // Destroyed on Cloudinary after commit, filtered against current DB state
    // so we never nuke an asset still referenced by another row.
    const orphanedUrls: string[] = [];

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Upsert ProductAttribute rows and capture their IDs.
      const attrsByName = new Map<string, { id: string }>();
      for (const [name, values] of attrValuesMap) {
        const customOption = dto.options?.find(
          (o) => o.name.trim().toLowerCase() === name.trim().toLowerCase(),
        );
        let finalValues: string[];
        if (customOption && Array.isArray(customOption.values)) {
          const variantVals = Array.from(values);
          const customValsFiltered = customOption.values.filter((v) => variantVals.includes(v));
          const extraVals = variantVals.filter((v) => !customValsFiltered.includes(v));
          finalValues = [...customValsFiltered, ...extraVals];
        } else {
          finalValues = Array.from(values).sort();
        }

        const existing = await tx.productAttribute.findFirst({
          where: { productId, name },
          select: { id: true, values: true },
        });
        if (existing) {
          let union: string[];
          if (customOption && Array.isArray(customOption.values)) {
            union = finalValues;
          } else {
            union = Array.from(new Set([...existing.values, ...values])).sort();
          }
          await tx.productAttribute.update({
            where: { id: existing.id },
            data: { values: union },
          });
          attrsByName.set(name, { id: existing.id });
        } else {
          const created = await tx.productAttribute.create({
            data: {
              productId,
              name,
              values: finalValues,
              type: inferAttributeType(name),
            },
            select: { id: true },
          });
          attrsByName.set(name, created);
        }
      }

      // 2. Load existing variants with their attribute values + order count.
      const existingVariants = await tx.productVariant.findMany({
        where: { productId },
        include: {
          attributeValues: {
            include: { attribute: { select: { id: true, name: true } } },
          },
          _count: { select: { orderItems: true } },
        },
      });

      // 3. Fingerprint existing + payload.
      const existingByFp = new Map<string, (typeof existingVariants)[number]>();
      for (const v of existingVariants) {
        const opts: Record<string, string> = {};
        for (const av of v.attributeValues) {
          opts[av.attribute.name] = av.value;
        }
        existingByFp.set(fingerprint(opts), v);
      }

      // 4. Delete or deactivate variants that are no longer present.
      for (const [fp, variant] of existingByFp) {
        if (payloadFps.has(fp)) {
          continue;
        }
        if (variant._count.orderItems > 0) {
          await tx.productVariant.update({
            where: { id: variant.id },
            data: { isActive: false },
          });
        } else {
          // Drop variant-scoped images first so they don't land back in the
          // product gallery as orphans via onDelete: SetNull.
          const variantImgs = await tx.productImage.findMany({
            where: { productId, variantId: variant.id },
            select: { url: true },
          });
          for (const img of variantImgs) {
            orphanedUrls.push(img.url);
          }
          await tx.productImage.deleteMany({
            where: { productId, variantId: variant.id },
          });
          await tx.productVariant.delete({ where: { id: variant.id } });
        }
      }

      // 5. Update matched + create new.
      const zipped = dto.variants.map((payload, idx) => ({
        payload,
        sku: payloadSkus[idx] ?? '',
        idx,
      }));
      for (const { payload, sku: desiredSku, idx } of zipped) {
        const fp = fingerprint(payload.options);
        const name = Object.values(payload.options).join(' / ') || 'Default';
        const price =
          payload.price !== undefined && payload.price !== null ? payload.price : product.price;
        assertCompareAtPrice(price, payload.compareAtPrice, {
          label: `Compare-at price of ${name}`,
        });

        const existing = existingByFp.get(fp);

        let variantId: string;
        if (existing) {
          const data: Prisma.ProductVariantUpdateInput = {
            name,
            price,
            compareAtPrice:
              payload.compareAtPrice !== undefined ? payload.compareAtPrice : undefined,
            costPrice: payload.costPrice !== undefined ? payload.costPrice : undefined,
            lowStockThreshold: payload.lowStockThreshold ?? 10,
            isActive: payload.isActive,
            isDefault: idx === defaultIdx,
          };
          // Only touch `quantity` when the admin explicitly sent it. Omitting
          // the field preserves the row's existing value — important so a
          // routine product-edit Save doesn't overwrite stock that customer
          // orders have just decremented.
          if (payload.stock !== undefined) {
            data.quantity = payload.stock;
          }
          if (desiredSku && desiredSku !== existing.sku) {
            // Another variant of this product (e.g. a removed one) may
            // still hold the SKU: say so instead of keeping the old SKU.
            const clash = await tx.productVariant.findFirst({
              where: { sku: desiredSku, NOT: { id: existing.id } },
              select: { id: true },
            });
            if (clash) {
              throw new ConflictException(
                `SKU "${desiredSku}" is already used by another variant of this product`,
              );
            }
            data.sku = desiredSku;
          }
          await tx.productVariant.update({ where: { id: existing.id }, data });
          await tx.productVariantAttributeValue.deleteMany({
            where: { variantId: existing.id },
          });
          for (const [attrName, val] of Object.entries(payload.options)) {
            const attr = attrsByName.get(attrName);
            if (!attr) {
              continue;
            }
            await tx.productVariantAttributeValue.create({
              data: { variantId: existing.id, attributeId: attr.id, value: val },
            });
          }
          variantId = existing.id;
        } else {
          const created = await tx.productVariant.create({
            data: {
              productId,
              name,
              sku: desiredSku,
              price,
              compareAtPrice: payload.compareAtPrice ?? null,
              costPrice: payload.costPrice ?? null,
              // New variants must start somewhere; default to 0 when the
              // admin didn't supply an initial stock value.
              quantity: payload.stock ?? 0,
              lowStockThreshold: payload.lowStockThreshold ?? 10,
              isActive: payload.isActive,
              isDefault: idx === defaultIdx,
              sortOrder: idx,
            },
            select: { id: true },
          });
          for (const [attrName, val] of Object.entries(payload.options)) {
            const attr = attrsByName.get(attrName);
            if (!attr) {
              continue;
            }
            await tx.productVariantAttributeValue.create({
              data: { variantId: created.id, attributeId: attr.id, value: val },
            });
          }
          variantId = created.id;
        }

        // Reconcile this variant's images. Variant images are ProductImage
        // rows with `variantId` set; product-level images (variantId=null)
        // stay untouched. The payload's imageUrls array is the source of
        // truth — we sync existing rows to that exact ordered set, deleting
        // any that disappeared and creating any that are new. sortOrder
        // matches the array index so the gallery preserves admin order.
        const wantUrls = (payload.imageUrls ?? []).map((u) => u.trim()).filter((u) => u.length > 0);

        // Mirror every variant URL into the product gallery (variantId = NULL) if
        // it isn't there yet. The Media tab reads only product-level rows; without
        // this, a URL that was first introduced through VariantImagePicker would
        // never appear in the gallery, even though the user thinks of it as one of
        // the product's images.
        for (const url of wantUrls) {
          const galleryRow = await tx.productImage.findFirst({
            where: { productId, url, variantId: null },
            select: { id: true },
          });
          if (galleryRow) {
            continue;
          }
          const lastGallery = await tx.productImage.findFirst({
            where: { productId, variantId: null },
            orderBy: { sortOrder: 'desc' },
            select: { sortOrder: true },
          });
          await tx.productImage.create({
            data: {
              productId,
              variantId: null,
              url,
              sortOrder: (lastGallery?.sortOrder ?? -1) + 1,
              isPrimary: false,
            },
          });
        }

        const currentVariantImages = await tx.productImage.findMany({
          where: { productId, variantId },
          select: { id: true, url: true, sortOrder: true },
          orderBy: { sortOrder: 'asc' },
        });

        const wantSet = new Set(wantUrls);
        for (const img of currentVariantImages) {
          if (!wantSet.has(img.url)) {
            orphanedUrls.push(img.url);
            await tx.productImage.delete({ where: { id: img.id } });
          }
        }

        const liveByUrl = new Map<string, { id: string }>();
        for (const img of currentVariantImages) {
          if (wantSet.has(img.url) && !liveByUrl.has(img.url)) {
            liveByUrl.set(img.url, { id: img.id });
          }
        }

        for (let i = 0; i < wantUrls.length; i++) {
          const url = wantUrls[i]!;
          const live = liveByUrl.get(url);
          if (live) {
            await tx.productImage.update({
              where: { id: live.id },
              data: { sortOrder: i },
            });
            continue;
          }
          const source = await tx.productImage.findFirst({
            where: { productId, url, variantId: null },
            select: { thumbnailUrl: true, alt: true, width: true, height: true, blurHash: true },
          });
          await tx.productImage.create({
            data: {
              productId,
              variantId,
              url,
              thumbnailUrl: source?.thumbnailUrl ?? null,
              alt: source?.alt ?? null,
              width: source?.width ?? null,
              height: source?.height ?? null,
              blurHash: source?.blurHash ?? null,
              isPrimary: false,
              sortOrder: i,
            },
          });
        }
      }

      // 6. Clean up attributes no longer referenced by any variant value.
      const orphanAttrs = await tx.productAttribute.findMany({
        where: { productId, variantValues: { none: {} } },
        select: { id: true },
      });
      if (orphanAttrs.length > 0) {
        await tx.productAttribute.deleteMany({
          where: { id: { in: orphanAttrs.map((a) => a.id) } },
        });
      }

      // 7. Default-variant promotion. The product MUST have at most one
      // isDefault=true variant, AND if there's ≥1 active variant at least
      // one of them should carry isDefault — the PDP relies on it for
      // first-load price/image. The earlier write loop honours the payload's
      // isDefault flag, but the admin can save a payload with none marked
      // (e.g. they deleted the default row); promote the lowest-sortOrder
      // active variant in that case.
      const activeWithDefault = await tx.productVariant.findMany({
        where: { productId, isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, isDefault: true },
      });
      if (activeWithDefault.length > 0) {
        const currentDefault = activeWithDefault.find((v) => v.isDefault);
        if (!currentDefault) {
          await tx.productVariant.update({
            where: { id: activeWithDefault[0]!.id },
            data: { isDefault: true },
          });
        }
      }

      return tx.productVariant.findMany({
        where: { productId },
        orderBy: { sortOrder: 'asc' },
        include: {
          attributeValues: {
            include: { attribute: { select: { id: true, name: true, type: true } } },
          },
          images: {
            orderBy: { sortOrder: 'asc' },
            select: { id: true, url: true, thumbnailUrl: true, alt: true },
          },
        },
      });
    });

    // Destroy remote assets for orphaned URLs, filtered against the current
    // DB so we don't nuke one that's still referenced by another ProductImage
    // row (e.g. the product gallery cloned the same URL).
    if (orphanedUrls.length > 0) {
      const unique = Array.from(new Set(orphanedUrls));
      const stillLive = await this.prisma.productImage.findMany({
        where: { url: { in: unique } },
        select: { url: true },
      });
      const liveSet = new Set(stillLive.map((r) => r.url));
      const toDestroy = unique.filter((u) => !liveSet.has(u));
      if (toDestroy.length > 0) {
        await this.uploadService.deleteByUrls(toDestroy);
      }
    }

    // Variant edits change effective stock — refresh Product.status.
    await this.recomputeProductStatus(productId);

    return result;
  }

  // ─── Image Management ──────────────────────────────────────────────────────

  async addImage(
    productId: string,
    imageData: {
      url: string;
      thumbnailUrl?: string;
      alt?: string;
      width?: number;
      height?: number;
      isPrimary?: boolean;
      variantId?: string;
      blurHash?: string;
    },
  ) {
    this.logger.log(`Adding image to product: ${productId}`);

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${productId}" not found`);
    }

    if (imageData.isPrimary) {
      await this.prisma.productImage.updateMany({
        where: { productId, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    const lastImage = await this.prisma.productImage.findFirst({
      where: { productId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const nextSortOrder = lastImage ? lastImage.sortOrder + 1 : 0;

    const imageCount = await this.prisma.productImage.count({
      where: { productId },
    });
    const shouldBePrimary = imageData.isPrimary ?? imageCount === 0;

    const image = await this.prisma.productImage.create({
      data: {
        product: { connect: { id: productId } },
        variant: imageData.variantId ? { connect: { id: imageData.variantId } } : undefined,
        url: imageData.url,
        thumbnailUrl: imageData.thumbnailUrl,
        alt: imageData.alt,
        width: imageData.width,
        height: imageData.height,
        isPrimary: shouldBePrimary,
        sortOrder: nextSortOrder,
        blurHash: imageData.blurHash,
      },
    });

    this.logger.log(`Image added: ${image.id} to product ${productId}`);
    return image;
  }

  async removeImage(productId: string, imageId: string) {
    this.logger.log(`Removing image ${imageId} from product ${productId}`);

    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
      select: { id: true, isPrimary: true, url: true },
    });

    if (!image) {
      throw new NotFoundException(
        `Image with ID "${imageId}" not found for product "${productId}"`,
      );
    }

    await this.prisma.productImage.delete({
      where: { id: imageId },
    });

    if (image.isPrimary) {
      const firstImage = await this.prisma.productImage.findFirst({
        where: { productId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true },
      });

      if (firstImage) {
        await this.prisma.productImage.update({
          where: { id: firstImage.id },
          data: { isPrimary: true },
        });
      }
    }

    // Only destroy the remote asset if no other row still references it
    // (e.g. a variant may share the same URL cloned as a variant image).
    const stillReferenced = await this.prisma.productImage.count({
      where: { url: image.url },
    });
    if (stillReferenced === 0) {
      await this.uploadService.deleteByUrl(image.url);
    }

    this.logger.log(`Image removed: ${imageId} from product ${productId}`);
    return { deleted: true, id: imageId };
  }

  async reorderImages(productId: string, imageIds: string[]) {
    this.logger.log(`Reordering ${imageIds.length} images for product ${productId}`);

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });

    if (!product) {
      throw new NotFoundException(`Product with ID "${productId}" not found`);
    }

    const existingImages = await this.prisma.productImage.findMany({
      where: { productId },
      select: { id: true },
    });

    const existingIds = new Set(existingImages.map((img) => img.id));

    for (const imageId of imageIds) {
      if (!existingIds.has(imageId)) {
        throw new BadRequestException(
          `Image with ID "${imageId}" does not belong to product "${productId}"`,
        );
      }
    }

    await this.prisma.$transaction(
      imageIds.map((imageId, index) =>
        this.prisma.productImage.update({
          where: { id: imageId },
          data: { sortOrder: index },
        }),
      ),
    );

    const updatedImages = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: { sortOrder: 'asc' },
    });

    this.logger.log(`Images reordered for product ${productId}`);
    return updatedImages;
  }

  // ─── Bulk Operations ───────────────────────────────────────────────────────

  /**
   * Bulk update the status of multiple products.
   */
  async bulkUpdateStatus(dto: BulkUpdateStatusDto) {
    this.logger.log(
      `Bulk updating status to "${dto.status}" for ${dto.productIds.length} products`,
    );

    // Verify all products exist
    const existingProducts = await this.prisma.product.findMany({
      where: { id: { in: dto.productIds } },
      select: { id: true },
    });

    const existingIds = new Set(existingProducts.map((p) => p.id));
    const missingIds = dto.productIds.filter((id) => !existingIds.has(id));

    if (missingIds.length > 0) {
      throw new NotFoundException(`Products not found: ${missingIds.join(', ')}`);
    }

    const result = await this.prisma.product.updateMany({
      where: { id: { in: dto.productIds } },
      data: { status: dto.status },
    });

    this.logger.log(`Bulk status update completed: ${result.count} products updated`);

    return {
      updated: result.count,
      status: dto.status,
      productIds: dto.productIds,
    };
  }

  /**
   * Bulk delete (archive) multiple products.
   * Products with order items will be archived instead of deleted.
   */
  async bulkDelete(dto: BulkDeleteDto) {
    this.logger.log(`Bulk deleting ${dto.productIds.length} products`);

    // Verify all products exist
    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.productIds } },
      select: {
        id: true,
        name: true,
        _count: {
          select: { orderItems: true },
        },
      },
    });

    const existingIds = new Set(products.map((p) => p.id));
    const missingIds = dto.productIds.filter((id) => !existingIds.has(id));

    if (missingIds.length > 0) {
      throw new NotFoundException(`Products not found: ${missingIds.join(', ')}`);
    }

    // Separate products that can be deleted vs those that must be archived
    const canDelete: string[] = [];
    const mustArchive: string[] = [];

    for (const product of products) {
      if (product._count.orderItems > 0) {
        mustArchive.push(product.id);
      } else {
        canDelete.push(product.id);
      }
    }

    // Archive products with order items
    let archivedCount = 0;
    if (mustArchive.length > 0) {
      const archiveResult = await this.prisma.product.updateMany({
        where: { id: { in: mustArchive } },
        data: { status: 'ARCHIVED' },
      });
      archivedCount = archiveResult.count;
    }

    // Delete products without order items
    let deletedCount = 0;
    if (canDelete.length > 0) {
      const deleteResult = await this.prisma.product.deleteMany({
        where: { id: { in: canDelete } },
      });
      deletedCount = deleteResult.count;
    }

    this.logger.log(`Bulk delete completed: ${deletedCount} deleted, ${archivedCount} archived`);

    return {
      deleted: deletedCount,
      archived: archivedCount,
      deletedIds: canDelete,
      archivedIds: mustArchive,
    };
  }

  /**
   * Bulk assign a category to multiple products.
   */
  async bulkAssignCategory(dto: BulkAssignCategoryDto) {
    this.logger.log(
      `Bulk assigning category "${dto.categoryId}" to ${dto.productIds.length} products`,
    );

    // Verify category exists
    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
      select: { id: true, name: true },
    });

    if (!category) {
      throw new NotFoundException(`Category with ID "${dto.categoryId}" not found`);
    }

    // Verify all products exist
    const existingProducts = await this.prisma.product.findMany({
      where: { id: { in: dto.productIds } },
      select: { id: true },
    });

    const existingIds = new Set(existingProducts.map((p) => p.id));
    const missingIds = dto.productIds.filter((id) => !existingIds.has(id));

    if (missingIds.length > 0) {
      throw new NotFoundException(`Products not found: ${missingIds.join(', ')}`);
    }

    const result = await this.prisma.product.updateMany({
      where: { id: { in: dto.productIds } },
      data: { categoryId: dto.categoryId },
    });

    this.logger.log(
      `Bulk category assignment completed: ${result.count} products updated to category "${category.name}"`,
    );

    return {
      updated: result.count,
      categoryId: dto.categoryId,
      categoryName: category.name,
      productIds: dto.productIds,
    };
  }
}

export { stockUpdateFor };
