import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { IsOptional, IsString } from 'class-validator';

import { AuditService } from './audit.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

class AuditLogQueryDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  entity?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;
}

@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  /** GET /admin/audit-logs — paginated, filterable audit log viewer */
  @Get()
  async findAll(@Query() query: AuditLogQueryDto) {
    const result = await this.auditService.findAll({
      userId: query.userId,
      action: query.action,
      entity: query.entity,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      page: query.page ? Number(query.page) : 1,
      limit: query.limit ? Number(query.limit) : 50,
    });

    return { data: result };
  }

  /** GET /admin/audit-logs/:id — one entry, for the audit details page */
  @Get(':id')
  async findOne(@Param('id') id: string) {
    const log = await this.auditService.findOne(id);
    if (!log) {
      throw new NotFoundException('Audit log entry not found');
    }
    return { data: log };
  }
}
