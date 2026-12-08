import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreatePageDto } from '../dto/create-page.dto';
import { PagesService } from '../pages.service';

/** Creating a CMS page always failed: wrong status values and unknown columns. */
describe('creating a CMS page', () => {
  it('accepts the admin form status in either case and stores the database value', async () => {
    const dto = plainToInstance(CreatePageDto, {
      title: 'About',
      slug: 'about',
      status: 'published',
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto.status).toBe('PUBLISHED');
  });

  it('saves only columns the pages table has', async () => {
    const prisma = {
      page: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'pg1', ...data })),
      },
    };
    const service = new PagesService(prisma as any, { revalidatePaths: jest.fn() } as any);
    jest.spyOn(service as any, 'invalidatePage').mockImplementation(() => undefined);

    await service.create(
      {
        title: 'About',
        slug: 'about',
        metaTitleBn: 'x',
        metaDescriptionBn: 'y',
        template: 'default',
      } as any,
      'admin-1',
    );

    const data = prisma.page.create.mock.calls[0][0].data;
    expect(data).toEqual(
      expect.objectContaining({ title: 'About', slug: 'about', content: '', authorId: 'admin-1' }),
    );
    expect(data).not.toHaveProperty('metaTitleBn');
    expect(data).not.toHaveProperty('template');
  });
});
