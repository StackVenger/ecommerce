import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';

import { ClientReviewsService } from './client-reviews.service';
import {
  CreateClientReviewDto,
  ReorderClientReviewsDto,
  UpdateClientReviewDto,
} from './dto/client-reviews.dto';
import { AdminGuard } from '../admin/guards/admin.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuditLog } from '../common/audit/audit-log.decorator';

@Controller()
export class ClientReviewsController {
  constructor(private readonly service: ClientReviewsService) {}

  /** GET /client-reviews: the photos on show, in order (home page). */
  @Get('client-reviews')
  async findPublic() {
    return { data: await this.service.findPublic() };
  }

  @Get('admin/client-reviews')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async findAll() {
    return { data: await this.service.findAll() };
  }

  @Post('admin/client-reviews')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AuditLog({ entity: 'ClientReview' })
  async create(@Body() dto: CreateClientReviewDto) {
    return { data: await this.service.create(dto) };
  }

  @Post('admin/client-reviews/reorder')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async reorder(@Body() dto: ReorderClientReviewsDto) {
    return { data: await this.service.reorder(dto) };
  }

  @Patch('admin/client-reviews/:id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AuditLog({ entity: 'ClientReview' })
  async update(@Param('id') id: string, @Body() dto: UpdateClientReviewDto) {
    return { data: await this.service.update(id, dto) };
  }

  @Delete('admin/client-reviews/:id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @AuditLog({ entity: 'ClientReview' })
  async remove(@Param('id') id: string) {
    return { data: await this.service.remove(id) };
  }
}
