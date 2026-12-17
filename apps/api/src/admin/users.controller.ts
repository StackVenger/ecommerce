import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import {
  AdminUserQueryDto,
  CreateAdminUserDto,
  ResetUserPasswordDto,
  UpdateAdminUserDto,
} from './dto/admin-user.dto';
import { AdminUsersService, type UserActor } from './users.service';
import { CurrentUser, AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

/** The signed-in admin as the users service needs it (role and any staff-role limits). */
function actorOf(user: AuthenticatedUser): UserActor {
  const u = user as AuthenticatedUser & { staffPermissions?: string[] | null };
  return { id: u.id, role: u.role, staffPermissions: u.staffPermissions ?? null };
}

@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'SUPER_ADMIN')
export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  @Get()
  async findAll(@Query() query: AdminUserQueryDto) {
    return { data: await this.usersService.findAll(query) };
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return { data: await this.usersService.findById(id) };
  }

  @Post()
  async create(@Body() dto: CreateAdminUserDto, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.usersService.create(dto, user.role) };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateAdminUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { data: await this.usersService.update(id, dto, actorOf(user)) };
  }

  /** PATCH /admin/users/:id/password: set a new password for the user. */
  @Patch(':id/password')
  async resetPassword(
    @Param('id') id: string,
    @Body() dto: ResetUserPasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return { data: await this.usersService.resetPassword(id, dto.password, actorOf(user)) };
  }

  @Patch(':id/toggle-active')
  async toggleActive(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.usersService.toggleActive(id, actorOf(user)) };
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.usersService.remove(id, actorOf(user)) };
  }
}
