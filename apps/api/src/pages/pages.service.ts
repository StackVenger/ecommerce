import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';

import { RevalidateService } from '../common/revalidate/revalidate.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePageDto } from './dto/create-page.dto';
import { UpdatePageDto } from './dto/update-page.dto';

/**
 * Only columns the pages table has. The admin form also sends fields such as
 * metaTitleBn and template, which have no column and made Prisma throw.
 */
function toPageData(dto: UpdatePageDto) {
  return {
    title: dto.title,
    titleBn: dto.titleBn,
    slug: dto.slug,
    content: dto.content,
    contentBn: dto.contentBn,
    metaTitle: dto.metaTitle,
    metaDescription: dto.metaDescription,
    featuredImage: dto.featuredImage,
    status: dto.status,
  };
}

@Injectable()
export class PagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidate: RevalidateService,
  ) {}

  /**
   * Fire tag invalidations on the storefront for page changes. Uses both
   * the generic `pages` tag (used by sitemap generation / the footer
   * info column) and a page-specific `page:<slug>` tag so editing one
   * CMS page only rebuilds that route, not every page.
   */
  private invalidatePage(slug: string) {
    void this.revalidate.revalidate({
      tags: ['pages', `page:${slug}`],
      paths: [`/${slug}`],
    });
  }

  async create(dto: CreatePageDto, userId: string) {
    const existing = await this.prisma.page.findUnique({
      where: { slug: dto.slug },
    });

    if (existing) {
      throw new ConflictException(`A page with slug "${dto.slug}" already exists`);
    }

    const page = await this.prisma.page.create({
      data: {
        ...toPageData(dto),
        title: dto.title,
        slug: dto.slug,
        content: dto.content ?? '',
        authorId: userId,
      },
    });
    this.invalidatePage(page.slug);
    return page;
  }

  async findAll(query: { search?: string; status?: string; page?: number; limit?: number }) {
    const { search, status, page = 1, limit = 20 } = query;
    const where: any = {};

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { titleBn: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (status) {
      where.status = status.toUpperCase();
    }

    const [pages, total] = await Promise.all([
      this.prisma.page.findMany({
        where,
        include: {
          author: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: limit,
        skip: (page - 1) * limit,
      }),
      this.prisma.page.count({ where }),
    ]);

    return {
      pages: pages.map((p) => ({
        ...p,
        author: p.author ? `${p.author.firstName} ${p.author.lastName}` : 'Unknown',
      })),
      total,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string) {
    const page = await this.prisma.page.findUnique({
      where: { id },
      include: {
        author: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    if (!page) {
      throw new NotFoundException(`Page with ID ${id} not found`);
    }

    return page;
  }

  async listPublished() {
    return this.prisma.page.findMany({
      where: { status: 'PUBLISHED' },
      select: { slug: true, title: true, updatedAt: true },
      orderBy: { title: 'asc' },
    });
  }

  async findBySlug(slug: string) {
    const page = await this.prisma.page.findFirst({
      where: { slug, status: 'PUBLISHED' },
    });

    if (!page) {
      throw new NotFoundException(`Page not found`);
    }

    return page;
  }

  async update(id: string, dto: UpdatePageDto) {
    const page = await this.prisma.page.findUnique({ where: { id } });
    if (!page) {
      throw new NotFoundException(`Page with ID ${id} not found`);
    }

    if (dto.slug && dto.slug !== page.slug) {
      const existing = await this.prisma.page.findUnique({
        where: { slug: dto.slug },
      });
      if (existing) {
        throw new ConflictException(`A page with slug "${dto.slug}" already exists`);
      }
    }

    const updated = await this.prisma.page.update({
      where: { id },
      data: toPageData(dto),
    });
    // Invalidate both old and new slug in case the slug itself changed.
    this.invalidatePage(page.slug);
    if (updated.slug !== page.slug) {
      this.invalidatePage(updated.slug);
    }
    return updated;
  }

  async remove(id: string) {
    const page = await this.prisma.page.findUnique({ where: { id } });
    if (!page) {
      throw new NotFoundException(`Page with ID ${id} not found`);
    }

    const deleted = await this.prisma.page.delete({ where: { id } });
    this.invalidatePage(page.slug);
    return deleted;
  }
}
