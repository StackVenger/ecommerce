import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

import { TrackingService } from './tracking.service';
import { CurrentUser, AuthenticatedUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

class TrackViewDto {
  @IsString()
  @MaxLength(64)
  productId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  visitorId?: string;
}

class TrackSearchDto {
  @IsString()
  @MaxLength(200)
  term!: string;

  @IsInt()
  @Min(0)
  resultsCount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  visitorId?: string;
}

/**
 * The shop's browser reports product views and searches here, for the admin
 * analytics page. Open to guests; repeats, staff and bots are not counted.
 */
@Controller('track')
// Public, but a signed-in user is still recognised (so staff are not counted).
@UseGuards(JwtAuthGuard)
@Public()
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  @Post('view')
  @HttpCode(HttpStatus.NO_CONTENT)
  async view(
    @Body() dto: TrackViewDto,
    @CurrentUser() user: AuthenticatedUser | null,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<void> {
    await this.tracking.recordView(dto.productId, {
      userId: user?.id,
      role: user?.role,
      visitorId: dto.visitorId,
      ip,
      userAgent,
    });
  }

  @Post('search')
  @HttpCode(HttpStatus.NO_CONTENT)
  async search(
    @Body() dto: TrackSearchDto,
    @CurrentUser() user: AuthenticatedUser | null,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<void> {
    await this.tracking.recordSearch(dto.term, dto.resultsCount, {
      userId: user?.id,
      role: user?.role,
      visitorId: dto.visitorId,
      ip,
      userAgent,
    });
  }
}
