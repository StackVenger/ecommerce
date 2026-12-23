import { cardImage } from '../hd-image';

const base = 'https://res.cloudinary.com/shop/image/upload/';

describe('cardImage', () => {
  it('asks for the 1200 px copy of a full-quality upload', () => {
    expect(cardImage(`${base}v1798000000/ecommerce/hd/images/watch_1a2b.webp`)).toBe(
      `${base}c_limit,q_95,w_1200/v1798000000/ecommerce/hd/images/watch_1a2b.webp`,
    );
  });

  it('leaves every other picture alone', () => {
    for (const url of [
      `${base}v1790763910/ecommerce/products/watches/42a07cd4f63f.webp`,
      `${base}c_limit,q_95,w_1200/v1798000000/ecommerce/hd/images/watch.webp`,
      'https://images.unsplash.com/photo-1?w=800',
      '/placeholder-product.png',
    ]) {
      expect(cardImage(url)).toBe(url);
    }
  });
});
