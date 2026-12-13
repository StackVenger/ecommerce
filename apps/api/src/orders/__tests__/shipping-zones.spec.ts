import { BadRequestException } from '@nestjs/common';

import { SHIPPING_SETTINGS } from './shipping-fixtures';
import { ShippingService, ShippingZone } from '../shipping.service';

/**
 * Veyborn is based in Chattogram, but the zone model was hard-wired to Dhaka,
 * so Chattogram paid the outside rate (BE-08). Unknown places silently got a
 * price (BE-12). The home city and rates now come from admin settings.
 */
describe('ShippingService zones', () => {
  function build(shipping: Partial<typeof SHIPPING_SETTINGS> = {}) {
    const settings = {
      getPublicSettings: jest
        .fn()
        .mockResolvedValue({ shipping: { ...SHIPPING_SETTINGS, ...shipping } }),
    };
    return new ShippingService({} as any, settings as any);
  }
  const chattogram = { home_city: 'Chattogram', home_districts: ['Chattogram'] };

  it('charges the inside rate in the home city (Chattogram ৳60, Dhaka ৳120)', async () => {
    const service = build(chattogram);
    const ctg = await service.calculateShippingByDivision('Chattogram', { subtotal: 1500 });
    expect(ctg.zone).toBe(ShippingZone.INSIDE_CITY);
    expect(ctg.zoneLabel).toBe('Inside Chattogram');
    expect(ctg.methods.find((m) => m.id === 'standard')?.cost).toBe(60);

    const dhaka = await service.calculateShippingByDivision('Dhaka', { subtotal: 1500 });
    expect(dhaka.zoneLabel).toBe('Outside Chattogram');
    expect(dhaka.methods.find((m) => m.id === 'standard')?.cost).toBe(120);
  });

  it('accepts old spellings such as Chittagong', async () => {
    const result = await build(chattogram).calculateShippingByDivision('chittagong', {
      subtotal: 100,
    });
    expect(result.zone).toBe(ShippingZone.INSIDE_CITY);
  });

  it('makes standard delivery free from the threshold up, never express', async () => {
    const service = build(chattogram);
    const below = await service.calculateShippingByDivision('Sylhet', { subtotal: 1999 });
    expect(below.methods.find((m) => m.id === 'standard')?.cost).toBe(120);
    const at = await service.calculateShippingByDivision('Sylhet', { subtotal: 2000 });
    expect(at.methods.find((m) => m.id === 'standard')?.cost).toBe(0);
    expect(at.methods.find((m) => m.id === 'express')?.cost).toBe(200);
  });

  it('hides express when its rate is 0', async () => {
    const result = await build({ ...chattogram, express_outside: 0 }).calculateShippingByDivision(
      'Khulna',
      { subtotal: 100 },
    );
    expect(result.methods.map((m) => m.id)).toEqual(['standard']);
  });

  it('refuses a place that is not in Bangladesh instead of guessing a price', async () => {
    await expect(
      build(chattogram).calculateShippingByDivision('Atlantis', { subtotal: 100 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
