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
  /** The signed-in admin's own user id. */
  id?: string;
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

/** No one can deactivate, demote or delete their own account. */
export function assertNotSelf(targetId: string, actor: UserActor, action: string): void {
  if (actor.id && actor.id === targetId) {
    throw new ForbiddenException(`You can’t ${action} your own account`);
  }
}

/**
 * Who may delete whom: a super admin may delete anyone but themselves; an
 * admin only accounts without orders (deactivate the rest instead).
 */
export function assertCanDeleteUser(
  target: { id: string; role?: string; orderCount: number },
  actor: UserActor,
): void {
  assertNotSelf(target.id, actor, 'delete');
  assertCanManageUser(target.role, actor);
  if (target.orderCount > 0 && actor.role !== 'SUPER_ADMIN') {
    throw new ForbiddenException(
      `This customer has ${target.orderCount} order${target.orderCount === 1 ? '' : 's'}, so only a super admin can delete the account. Deactivate it instead.`,
    );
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
    const cur = current as { role?: string; status?: string };
    if (dto.status !== undefined && dto.status !== cur.status) {
      assertNotSelf(id, actor, 'deactivate');
    }
    if (dto.role !== undefined && dto.role !== cur.role) {
      assertNotSelf(id, actor, 'change the role of');
    }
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
    assertNotSelf(id, actor, 'deactivate');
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
   * Delete a user account (see assertCanDeleteUser for who may).
   *
   * Their orders are kept: they are sales, invoice and return records. The
   * orders lose the link to the account (Order.userId is SET NULL) but keep
   * the customer's name, email and phone, and the addresses they shipped to
   * are detached from the account instead of deleted with it. Reviews need
   * a user, so they go; audit-log entries stay (userId is SET NULL), so what
   * a deleted admin did is still on record. Addresses, cart, wishlist and
   * notifications cascade.
   */
  async remove(id: string, actor: UserActor = {}) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        role: true,
        firstName: true,
        lastName: true,
        phone: true,
        _count: { select: { orders: true } },
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    assertCanDeleteUser({ id, role: user.role, orderCount: user._count.orders }, actor);

    const fullName = `${user.firstName} ${user.lastName}`.trim();
    await this.prisma.$transaction(async (tx) => {
      if (user._count.orders > 0) {
        await tx.order.updateMany({
          where: { userId: id, guestEmail: null },
          data: { guestEmail: user.email },
        });
        if (fullName) {
          await tx.order.updateMany({
            where: { userId: id, guestFullName: null },
            data: { guestFullName: fullName },
          });
        }
        if (user.phone) {
          await tx.order.updateMany({
            where: { userId: id, guestPhone: null },
            data: { guestPhone: user.phone },
          });
        }
        // Keep the addresses the orders point at (they would cascade away).
        await tx.address.updateMany({
          where: {
            userId: id,
            OR: [{ shippingOrders: { some: {} } }, { billingOrders: { some: {} } }],
          },
          data: { userId: null },
        });
      }
      await tx.review.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
    });

    this.logger.log(
      `User deleted: ${id} (${user.email}); ${user._count.orders} order(s) kept, unlinked`,
    );
    return { deleted: true, id };
  }
}
