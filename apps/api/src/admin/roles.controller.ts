import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';

import { AssignRoleDto, CreateRoleDto, UpdateRoleDto } from './dto/role.dto';
import { RolesService } from './roles.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('admin/roles')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  /** GET /admin/roles/permissions — list all available permissions */
  @Get('permissions')
  getPermissions() {
    return { data: this.rolesService.getPermissions() };
  }

  @Get()
  async findAll() {
    return { data: await this.rolesService.findAll() };
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return { data: await this.rolesService.findById(id) };
  }

  // Creating, changing and giving roles decides who can do what: super admin only.
  @Post()
  @Roles('SUPER_ADMIN')
  async create(@Body() dto: CreateRoleDto) {
    return { data: await this.rolesService.create(dto) };
  }

  @Patch(':id')
  @Roles('SUPER_ADMIN')
  async update(@Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return { data: await this.rolesService.update(id, dto) };
  }

  @Delete(':id')
  @Roles('SUPER_ADMIN')
  async remove(@Param('id') id: string) {
    return { data: await this.rolesService.remove(id) };
  }

  /** POST /admin/roles/assign — assign a role to a user */
  @Post('assign')
  @Roles('SUPER_ADMIN')
  async assignRole(@Body() body: AssignRoleDto) {
    return {
      data: await this.rolesService.assignRole(body.userId, body.roleId),
    };
  }
}
