import { rebaseVariantSkus, skuBaseFromName, skuInput, variantSku } from '../product-sku';

describe('base and variant SKUs', () => {
  it('makes a base from the product name', () => {
    expect(skuBaseFromName('Apple')).toBe('APPLE');
    expect(skuBaseFromName('  Vivo F23 (8/128GB) ')).toBe('VIVO-F23-8-128GB');
    expect(skuBaseFromName('Casio G-Shock GA-2100 Carbon Core Guard')).toBe(
      'CASIO-G-SHOCK-GA-2100',
    );
    expect(skuBaseFromName('Curren Chronograph Stainless Steel')).toBe('CURREN-CHRONOGRAPH');
    expect(skuBaseFromName('Supercalifragilisticexpialidocious Watch')).toBe(
      'SUPERCALIFRAGILISTICEXPI',
    );
  });

  it('makes a variant SKU from the base and option values', () => {
    expect(variantSku('APPLE', ['Black'])).toBe('APPLE-BLACK');
    expect(variantSku('APPLE', ['Space Gray', 'XL'])).toBe('APPLE-SPACE-GRAY-XL');
  });

  it('keeps a hyphen being typed', () => {
    expect(skuInput('apple-')).toBe('APPLE-');
    expect(skuInput('apple watch')).toBe('APPLE-WATCH');
  });

  it('moves variant SKUs onto a new base, filling empty ones', () => {
    const v = (sku: string, Color: string) => ({ sku, options: { Color } });
    expect(
      rebaseVariantSkus(
        [v('APPLE-BLACK', 'Black'), v('', 'Red'), v('CUSTOM-1', 'Blue')],
        'APPLE',
        'IPHONE',
      ).map((x) => x.sku),
    ).toEqual(['IPHONE-BLACK', 'IPHONE-RED', 'CUSTOM-1']);
  });
});
