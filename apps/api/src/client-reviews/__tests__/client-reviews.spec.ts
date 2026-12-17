import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ClientReviewsService } from '../client-reviews.service';
import { CreateClientReviewDto } from '../dto/client-reviews.dto';

describe('client reviews', () => {
  const prisma = {
    clientReview: {
      aggregate: jest.fn().mockResolvedValue({ _max: { sortOrder: 4 } }),
      create: jest.fn().mockImplementation(({ data }) => ({ id: 'r1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockImplementation((args) => args),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const revalidate = { revalidate: jest.fn() };
  const uploads = { deleteByUrl: jest.fn() };
  const service = new ClientReviewsService(prisma as any, revalidate as any, uploads as any);

  it('adds a photo at the end and refreshes the home page', async () => {
    const row = await service.create({ imageUrl: '/uploads/a.webp', caption: '' });
    expect(row).toMatchObject({ sortOrder: 5, caption: null });
    expect(revalidate.revalidate).toHaveBeenCalledWith({ tags: ['client-reviews'] });
  });

  it('saves the order the admin arranged', async () => {
    await service.reorder({ ids: ['b', 'a'] });
    expect(prisma.clientReview.updateMany).toHaveBeenCalledWith({
      where: { id: 'b' },
      data: { sortOrder: 0 },
    });
    expect(prisma.clientReview.updateMany).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { sortOrder: 1 },
    });
  });

  it('deletes the photo file with the row', async () => {
    (prisma.clientReview as any).findUnique = jest.fn().mockResolvedValue({ id: 'r1' });
    (prisma.clientReview as any).delete = jest.fn().mockResolvedValue({
      id: 'r1',
      imageUrl: 'https://res.cloudinary.com/x/image/upload/v1/a.webp',
    });
    await service.remove('r1');
    expect(uploads.deleteByUrl).toHaveBeenCalledWith(
      'https://res.cloudinary.com/x/image/upload/v1/a.webp',
    );
  });

  it('accepts only image URLs', async () => {
    const bad = await validate(
      plainToInstance(CreateClientReviewDto, { imageUrl: 'javascript:alert(1)' }),
    );
    const good = await validate(
      plainToInstance(CreateClientReviewDto, { imageUrl: 'https://cdn.x/a.jpg' }),
    );
    expect(bad.length).toBe(1);
    expect(good.length).toBe(0);
  });
});
