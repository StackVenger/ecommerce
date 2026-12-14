import { planProductSlugs } from '../product-slug-plan';

describe('moving existing products to the new URL format', () => {
  it('renames old slugs, keeps ones already in the new format', () => {
    const plan = planProductSlugs([
      { id: '1', name: 'Vivo F23', slug: 'vivo-f23-x8k2pq' },
      { id: '2', name: 'Casio G-Shock', slug: 'casio-g-shock-price-in-bangladesh' },
    ]);
    expect(plan.rename).toEqual([
      { id: '1', name: 'Vivo F23', from: 'vivo-f23-x8k2pq', to: 'vivo-f23-price-in-bangladesh' },
    ]);
    expect(plan.unchanged).toBe(1);
    expect(plan.skipped).toEqual([]);
  });

  it('leaves products with clashing names alone and says why', () => {
    const plan = planProductSlugs([
      { id: '1', name: 'Vivo F23', slug: 'a' },
      { id: '2', name: 'vivo f23!', slug: 'b' },
      { id: '3', name: 'ঘড়ি', slug: 'c' },
    ]);
    expect(plan.rename).toEqual([]);
    expect(plan.skipped.map((s) => [s.id, s.reason])).toEqual([
      ['3', 'name has no Latin letters or digits'],
      ['1', 'same name as "vivo f23!"'],
      ['2', 'same name as "Vivo F23"'],
    ]);
  });

  it('can take a slug another product is moving off', () => {
    const plan = planProductSlugs([
      { id: '1', name: 'Vivo F23', slug: 'old-1' },
      { id: '2', name: 'Vivo F25', slug: 'vivo-f23-price-in-bangladesh' },
    ]);
    expect(plan.rename.map((r) => r.to).sort()).toEqual([
      'vivo-f23-price-in-bangladesh',
      'vivo-f25-price-in-bangladesh',
    ]);
  });
});
