import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';

import { RevalidateService } from '../common/revalidate/revalidate.service';

/**
 * After any successful product change from the admin (create, edit,
 * hide/show, delete, variants, images, bulk actions) tell the storefront to
 * drop its cached product pages and listings, so the change shows at once
 * instead of after the 5-minute cache. Category and brand pages show
 * product counts, so they are refreshed too. Reads are left alone.
 */
@Injectable()
export class RefreshStorefrontInterceptor implements NestInterceptor {
  constructor(private readonly revalidate: RevalidateService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const method = context.switchToHttp().getRequest<{ method?: string }>().method ?? 'GET';
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next.handle();
    }
    return next.handle().pipe(
      tap(() => {
        void this.revalidate.revalidate({ tags: ['products', 'categories', 'brands'] });
      }),
    );
  }
}
