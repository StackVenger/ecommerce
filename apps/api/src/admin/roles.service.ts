import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreateRoleDto, Permission, UpdateRoleDto } from './dto/role.dto';

// Hardcoded roles matching the UserRole enum in the Prisma schema.
// Since there is no Role model in the database, we manage roles in-memory.
const ROLE_DEFINITIONS = [
  {
    id: 'role-super-admin',
    name: 'SUPER_ADMIN',
    description: 'Full access to all features and settings',
    permissions: Object.values(Permission),
  },
  {
    id: 'role-admin',
    name: 'ADMIN',
    description: 'Manage products, orders, customers, and content',
    permissions: [
      Permission.PRODUCTS_VIEW,
      Permission.PRODUCTS_CREATE,
      Permission.PRODUCTS_EDIT,
      Permission.PRODUCTS_DELETE,
      Permission.ORDERS_VIEW,
      Permission.ORDERS_EDIT,
      Permission.ORDERS_CANCEL,
      Permission.USERS_VIEW,
      Permission.USERS_CREATE,
      Permission.USERS_EDIT,
      Permission.REVIEWS_VIEW,
      Permission.REVIEWS_MODERATE,
      Permission.PAGES_VIEW,
      Permission.PAGES_EDIT,
      Permission.BANNERS_EDIT,
      Permission.MENUS_EDIT,
      Permission.REPORTS_VIEW,
      Permission.AUDIT_VIEW,
      Permission.SETTINGS_VIEW,
    ],
  },
  {
    id: 'role-vendor',
    name: 'VENDOR',
    description: 'Manage own products and view orders',
    permissions: [
      Permission.PRODUCTS_VIEW,
      Permission.PRODUCTS_CREATE,
      Permission.PRODUCTS_EDIT,
      Permission.ORDERS_VIEW,
      Permission.REVIEWS_VIEW,
      Permission.REPORTS_VIEW,
    ],
  },
  {
    id: 'role-customer',
    name: 'CUSTOMER',
    description: 'Standard customer account',
    permissions: [],
  },
];

const BUILT_IN_NAMES = new Set(ROLE_DEFINITIONS.map((r) => r.name));
const ALL_PERMISSIONS = new Set<string>(Object.values(Permission));

/** Trimmed, de-duplicated permissions; 400 for any unknown one. */
function cleanPermissions(permissions: string[]): string[] {
  const unknown = permissions.filter((p) => !ALL_PERMISSIONS.has(p));
  if (unknown.length > 0) {
    throw new BadRequestException(`Unknown permission: ${unknown.join(', ')}`);
  }
  return Array.from(new Set(permissions));
}

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Return all available permissions grouped by module. */
  getPermissions() {
    return Object.entries(Permission).map(([key, value]) => ({
      key,
      value,
      group: value.split(':')[0],
    }));
  }

  /**
   * Built-in roles (fixed; the UserRole of each account) followed by the
   * custom staff roles created here, which can be given to ADMIN users to
   * limit what they may do.
   */
  async findAll() {
    const [counts, custom] = await Promise.all([
      this.prisma.user.groupBy({ by: ['role'], _count: { role: true } }),
      this.prisma.staffRole.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { users: true } } },
      }),
    ]);
    const countMap = new Map(counts.map((c) => [c.role as string, c._count.role]));

    return [
      ...ROLE_DEFINITIONS.map((role) => ({
        ...role,
        builtIn: true,
        _count: { users: countMap.get(role.name) ?? 0 },
      })),
      ...custom.map((role) => ({
        id: role.id,
        name: role.name,
        description: role.description,
        permissions: role.permissions,
        builtIn: false,
        _count: { users: role._count.users },
      })),
    ];
  }

  async findById(id: string) {
    const builtIn = ROLE_DEFINITIONS.find((r) => r.id === id || r.name === id);
    if (builtIn) {
      return {
        ...builtIn,
        builtIn: true,
        users: await this.prisma.user.findMany({
          where: { role: builtIn.name as never },
          take: 20,
          select: { id: true, firstName: true, lastName: true, email: true },
        }),
      };
    }
    const role = await this.prisma.staffRole.findUnique({
      where: { id },
      include: {
        users: { take: 20, select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return { ...role, builtIn: false };
  }

  async create(dto: CreateRoleDto) {
    const name = dto.name.trim();
    await this.assertNameFree(name);
    return this.prisma.staffRole.create({
      data: {
        name,
        description: dto.description?.trim() || null,
        permissions: cleanPermissions(dto.permissions),
      },
    });
  }

  async update(id: string, dto: UpdateRoleDto) {
    if (ROLE_DEFINITIONS.some((r) => r.id === id)) {
      throw new BadRequestException(
        'Built-in roles cannot be changed. Create a custom role instead.',
      );
    }
    const role = await this.prisma.staffRole.findUnique({ where: { id } });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    const name = dto.name?.trim();
    if (name && name.toLowerCase() !== role.name.toLowerCase()) {
      await this.assertNameFree(name);
    }
    return this.prisma.staffRole.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.permissions !== undefined
          ? { permissions: cleanPermissions(dto.permissions) }
          : {}),
      },
    });
  }

  async remove(id: string) {
    if (ROLE_DEFINITIONS.some((r) => r.id === id)) {
      throw new BadRequestException('Built-in roles cannot be deleted.');
    }
    const role = await this.prisma.staffRole.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    // Deleting would silently give these people full admin access again.
    if (role._count.users > 0) {
      throw new ConflictException(
        `${role._count.users} user(s) have this role. Give them another role first.`,
      );
    }
    await this.prisma.staffRole.delete({ where: { id } });
    return { id };
  }

  /**
   * Give a user a role. A built-in role sets the account type (and removes
   * any custom role); a custom role can only be given to an ADMIN.
   */
  async assignRole(userId: string, roleId: string | null) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const select = { id: true, firstName: true, lastName: true, role: true, staffRoleId: true };
    if (!roleId) {
      return this.prisma.user.update({
        where: { id: userId },
        data: { staffRoleId: null },
        select,
      });
    }
    const builtIn = ROLE_DEFINITIONS.find((r) => r.id === roleId || r.name === roleId);
    if (builtIn) {
      return this.prisma.user.update({
        where: { id: userId },
        data: { role: builtIn.name as never, staffRoleId: null },
        select,
      });
    }
    const custom = await this.prisma.staffRole.findUnique({ where: { id: roleId } });
    if (!custom) {
      throw new NotFoundException('Role not found');
    }
    if (user.role !== 'ADMIN') {
      throw new BadRequestException('Custom roles can only be given to admin users.');
    }
    return this.prisma.user.update({
      where: { id: userId },
      data: { staffRoleId: custom.id },
      select,
    });
  }

  private async assertNameFree(name: string): Promise<void> {
    if (BUILT_IN_NAMES.has(name.toUpperCase().replace(/\s+/g, '_'))) {
      throw new ConflictException(`"${name}" is a built-in role name`);
    }
    const existing = await this.prisma.staffRole.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (existing) {
      throw new ConflictException(`A role named "${name}" already exists`);
    }
  }
}
