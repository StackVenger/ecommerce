import { Injectable, NotFoundException } from '@nestjs/common';

import {
  CreateClientReviewDto,
  ReorderClientReviewsDto,
  UpdateClientReviewDto,
} from './dto/client-reviews.dto';
import { RevalidateService } from '../common/revalidate/revalidate.service';
import { PrismaService } from '../prisma/prisma.service';
import { UploadService } from '../upload/upload.service';

const PUBLIC_SELECT = { id: true, imageUrl: true, caption: true } as const;

/** Client review photos shown as a slider on the home page. */
@Injectable()
export class ClientReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidate: RevalidateService,
    private readonly uploads: UploadService,
  ) {}

  /** The home page refreshes as soon as something changes. */
  private changed() {
    void this.revalidate.revalidate({ tags: ['client-reviews'] });
  }

  findPublic() {
    return this.prisma.clientReview.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: PUBLIC_SELECT,
    });
  }

  findAll() {
    return this.prisma.clientReview.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(dto: CreateClientReviewDto) {
    const last = await this.prisma.clientReview.aggregate({ _max: { sortOrder: true } });
    const row = await this.prisma.clientReview.create({
      data: {
        imageUrl: dto.imageUrl,
        caption: dto.caption || null,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    this.changed();
    return row;
  }

  async update(id: string, dto: UpdateClientReviewDto) {
    await this.mustExist(id);
    const row = await this.prisma.clientReview.update({
      where: { id },
      data: {
        ...(dto.caption !== undefined ? { caption: dto.caption || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    this.changed();
    return row;
  }

  async remove(id: string) {
    await this.mustExist(id);
    const row = await this.prisma.clientReview.delete({ where: { id } });
    // The photo file goes too (never throws), as with banners.
    await this.uploads.deleteByUrl(row.imageUrl);
    this.changed();
    return { deleted: true, id };
  }

  /** Save the order the admin arranged (ids first to last). */
  async reorder(dto: ReorderClientReviewsDto) {
    await this.prisma.$transaction(
      dto.ids.map((id, index) =>
        this.prisma.clientReview.updateMany({ where: { id }, data: { sortOrder: index } }),
      ),
    );
    this.changed();
    return this.findAll();
  }

  private async mustExist(id: string) {
    const found = await this.prisma.clientReview.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) {
      throw new NotFoundException('Client review not found');
    }
  }
}
