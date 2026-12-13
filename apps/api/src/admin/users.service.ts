import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';

import { PrismaService } from '../prisma/prisma.service';
import {
  AdminUserQueryDto,
  CreateAdminUserDto,
  UpdateAdminUserDto,
  UserRole,
} from './dto/admin-user.dto';

const STAFF_ROLES = new Set(['ADMIN', 'SUPER_ADMIN']);

/** Who is making an admin change: their role and, if limited, their staff permissions. */
export interface UserActor {
  role?: string;
  staffPermissions?: string[] | null;
}

/**
 * Staff accounts are protected: only a super admin may touch a super admin,
 * and an admin limited by a staff role may not touch any admin account
 * (changing a full admin's email and resetting the password would hand
 * them that admin's access).
 */
export function assertCanManageUser(targetRole: string | undefined, actor: UserActor): void {
  if (targetRole === 'SUPER_ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Only a super admin can change a super admin');
  }
  if (targetRole === 'ADMIN' && actor.role === 'ADMIN' && Array.isArray(actor.staffPermissions)) {
    throw new ForbiddenException('Your role cannot change admin accounts');
  }
}

/** Admins may create customers and vendors; only a super admin may grant staff roles. */
export function assertCanGrantRole(role: string, actorRole?: string): void {
  if (STAFF_ROLES.has(role) && actorRole !== 'SUPER_ADMIN') {
    throw new ForbiddenException('Only a super admin can give a user the admin role');
  }
}

@Injectable()
export class AdminUsersService {
  private readonly logger = new Logger(AdminUsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: AdminUserQueryDto) {
    const { search, role, sortBy = 'createdAt', order = 'desc', page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};

    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (role) {
      where.role = role;
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { [sortBy]: order },
        skip,
        take: limit,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          staffRole: { select: { name: true } },
          status: true,
          createdAt: true,
          lastLoginAt: true,
          _count: { select: { orders: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      users,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    };
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        staffRole: { select: { id: true, name: true } },
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        addresses: true,
        orders: {
          take: 10,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            totalAmount: true,
            status: true,
            createdAt: true,
          },
        },
        _count: { select: { orders: true, reviews: true } },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async create(dto: CreateAdminUserDto, actorRole?: string) {
    assertCanGrantRole(dto.role, actorRole);
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    if (existing) {
      throw new ConflictException('Email already registered');
    }

    // A custom staff role limits a new admin; only a super admin gives one.
    if (dto.staffRoleId) {
      if (actorRole !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only a super admin can give a staff role');
      }
      if (dto.role !== UserRole.ADMIN) {
        throw new BadRequestException('Custom roles can only be given to admin users');
      }
      const staffRole = await this.prisma.staffRole.findUnique({ where: { id: dto.staffRoleId } });
      if (!staffRole) {
        throw new NotFoundException('Role not found');
      }
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);

    return this.prisma.user.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        email,
        password: hashedPassword,
        role: dto.role,
        phone: dto.phone || null,
        status: 'ACTIVE',
        // Created by staff: no verification code to wait for.
        emailVerified: true,
        staffRoleId: dto.staffRoleId || null,
      },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
  }

  async update(id: string, dto: UpdateAdminUserDto, actor: UserActor = {}) {
    const actorRole = actor.role;
    const current = await this.findById(id);
    assertCanManageUser((current as { role?: string }).role, actor);
    if (dto.role !== undefined && dto.role !== (current as { role?: string }).role) {
      assertCanGrantRole(dto.role, actorRole);
    }

    const data: Record<string, unknown> = {};
    if (dto.firstName !== undefined) {
      data.firstName = dto.firstName;
    }
    if (dto.lastName !== undefined) {
      data.lastName = dto.lastName;
    }
    if (dto.email !== undefined) {
      data.email = dto.email;
    }
    if (dto.role !== undefined) {
      data.role = dto.role;
    }
    if (dto.status !== undefined) {
      data.status = dto.status;
    }
    if (dto.phone !== undefined) {
      data.phone = dto.phone;
    }

    // Custom staff roles apply to admins only; only a super admin gives them.
    const finalRole = dto.role ?? (current as { role?: string }).role;
    if (dto.staffRoleId !== undefined) {
      if (actorRole !== 'SUPER_ADMIN') {
        throw new ForbiddenException('Only a super admin can change a staff role');
      }
      if (dto.staffRoleId !== null) {
        if (finalRole !== 'ADMIN') {
          throw new BadRequestException('Custom roles can only be given to admin users');
        }
        const staffRole = await this.prisma.staffRole.findUnique({
          where: { id: dto.staffRoleId },
        });
        if (!staffRole) {
          throw new NotFoundException('Role not found');
        }
      }
      data.staffRoleId = dto.staffRoleId;
    }
    if (finalRole !== 'ADMIN') {
      data.staffRoleId = null;
    }

    return this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        status: true,
        staffRole: { select: { id: true, name: true } },
      },
    });
  }

  /**
   * Set a new password for a user and sign them out everywhere, so the old
   * password and any open sessions stop working.
   */
  async resetPassword(id: string, password: string, actor: UserActor = {}) {
    const user = await this.findById(id);
    assertCanManageUser((user as { role?: string }).role, actor);
    await this.prisma.user.update({
      where: { id },
      data: {
        password: await bcrypt.hash(password, 12),
        refreshToken: null,
        resetToken: null,
        resetTokenExp: null,
      },
    });
    return { id, message: 'Password reset. The user has been signed out everywhere.' };
  }

  async toggleActive(id: string, actor: UserActor = {}) {
    const user = await this.findById(id);
    assertCanManageUser((user as { role?: string }).role, actor);
    const newStatus = user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';

    return this.prisma.user.update({
      where: { id },
      data: { status: newStatus },
      select: { id: true, status: true },
    });
  }

  /**
   * Hard-delete a user and all their traces from the database.
   *
   * Several relations default to ON DELETE RESTRICT (Order, Review) so a
   * naked `user.delete` fails for any account with order or review history.
   * We explicitly clear those, plus AuditLog rows authored by this user
   * (the schema defaults to SetNull, but "all trace" means the rows go too).
   * Account, Address, Cart, Wishlist, Notification cascade automatically.
   * Pages keep their content with authorId nulled (they aren't customer data).
   */
  async remove(id: string, currentUserId?: string, actor: UserActor = {}) {
    if (currentUserId && id === currentUserId) {
      throw new ForbiddenException('You cannot delete your own account');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.role === 'SUPER_ADMIN') {
      throw new ForbiddenException('Cannot delete a SUPER_ADMIN account');
    }
    assertCanManageUser(user.role, actor);

    await this.prisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { userId: id } });
      await tx.review.deleteMany({ where: { userId: id } });
      // Order children (OrderItem, Payment, OrderShipping) all cascade on the
      // Order FK, so deleting the orders is enough.
      await tx.order.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
    });

    this.logger.log(`User hard-deleted: ${id} (${user.email})`);
    return { deleted: true, id };
  }
}
