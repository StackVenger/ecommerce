import { IsArray, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export enum Permission {
  // Products
  PRODUCTS_VIEW = 'products:view',
  PRODUCTS_CREATE = 'products:create',
  PRODUCTS_EDIT = 'products:edit',
  PRODUCTS_DELETE = 'products:delete',

  // Orders
  ORDERS_VIEW = 'orders:view',
  ORDERS_EDIT = 'orders:edit',
  ORDERS_CANCEL = 'orders:cancel',

  // Users
  USERS_VIEW = 'users:view',
  USERS_CREATE = 'users:create',
  USERS_EDIT = 'users:edit',
  USERS_DELETE = 'users:delete',

  // Settings
  SETTINGS_VIEW = 'settings:view',
  SETTINGS_EDIT = 'settings:edit',

  // Reviews
  REVIEWS_VIEW = 'reviews:view',
  REVIEWS_MODERATE = 'reviews:moderate',

  // Content
  PAGES_VIEW = 'pages:view',
  PAGES_EDIT = 'pages:edit',
  BANNERS_EDIT = 'banners:edit',
  MENUS_EDIT = 'menus:edit',

  // Coupons
  COUPONS_VIEW = 'coupons:view',
  COUPONS_EDIT = 'coupons:edit',

  // Reports
  REPORTS_VIEW = 'reports:view',
  AUDIT_VIEW = 'audit:view',

  // Security & fraud prevention
  SECURITY_VIEW = 'security:view',
  SECURITY_EDIT = 'security:edit',
}

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty({ message: 'Role name is required' })
  @MaxLength(50)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsArray()
  @IsString({ each: true })
  permissions: string[];
}

export class UpdateRoleDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}

export class AssignRoleDto {
  @IsString()
  @IsNotEmpty()
  userId: string;

  /** A role id or built-in role name; null removes the user's custom role. */
  @ValidateIf((_, value) => value !== null)
  @IsString()
  roleId: string | null;
}
