import { whatsappDigits, whatsappUrl } from '../whatsapp';

describe('whatsappDigits', () => {
  it.each([
    ['+880 151-8966098', '8801518966098'],
    ['01518966098', '8801518966098'],
    ['01518-966098', '8801518966098'],
    ['8801518966098', '8801518966098'],
    ['00880 1518966098', '8801518966098'],
    ['1518966098', '8801518966098'],
  ])('turns %s into %s', (input, expected) => {
    expect(whatsappDigits(input)).toBe(expected);
  });

  it('gives no link for an empty or too-short number', () => {
    expect(whatsappUrl('')).toBeNull();
    expect(whatsappUrl(undefined)).toBeNull();
    expect(whatsappUrl('12345')).toBeNull();
    expect(whatsappUrl('+880 151-8966098')).toBe('https://wa.me/8801518966098');
  });
});
