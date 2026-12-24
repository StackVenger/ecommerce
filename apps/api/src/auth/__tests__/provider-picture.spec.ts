import { providerPicture } from '../provider-picture';

describe('providerPicture', () => {
  it.each([
    'https://lh3.googleusercontent.com/a/abc=s96-c',
    'https://graph.facebook.com/123/picture',
    'https://platform-lookaside.fbsbx.com/platform/profilepic/?asid=1',
    'https://scontent.fdac5-1.fna.fbcdn.net/v/t1.jpg',
  ])('keeps %s', (url) => expect(providerPicture(url)).toBe(url));

  it.each([
    'https://evil.example/pixel.gif',
    'http://lh3.googleusercontent.com/a/abc',
    'https://lh3.googleusercontent.com.evil.example/a',
    'https://lh3.googleusercontent.com@evil.example/a',
    'https://evilfbcdn.net/a.jpg',
    'https://res.cloudinary.com/shop/image/upload/products/a.webp',
    'javascript:alert(1)',
    'not a link',
    '',
    null,
    undefined,
  ])('drops %s', (url) => expect(providerPicture(url)).toBeNull());
});
