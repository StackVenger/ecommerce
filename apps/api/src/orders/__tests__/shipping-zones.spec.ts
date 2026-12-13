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

  // Division mode: the whole Chattogram division ships at the inside rate.
  it('charges the inside rate across the home division (৳60) and outside it (৳120)', async () => {
    const service = build({ home_division: 'Chattogram' } as any);
    for (const district of ['Chattogram', "Cox's Bazar", 'Cumilla', 'Feni', 'Rangamati']) {
      const r = await service.calculateShippingByDivision(district, { subtotal: 500 });
      expect([district, r.zone]).toEqual([district, ShippingZone.INSIDE_CITY]);
      expect(r.zoneLabel).toBe('Inside Chattogram Division');
      expect(r.methods.find((m) => m.id === 'standard')?.cost).toBe(60);
    }
    for (const district of ['Dhaka', 'Sylhet', 'Khulna']) {
      const r = await service.calculateShippingByDivision(district, { subtotal: 500 });
      expect(r.zoneLabel).toBe('Outside Chattogram Division');
      expect(r.methods.find((m) => m.id === 'standard')?.cost).toBe(120);
    }
  });

  it('ignores an unknown home division and falls back to the district list', async () => {
    const r = await build({ home_division: 'Atlantis' } as any).calculateShippingByDivision(
      'Gazipur',
      { subtotal: 500 },
    );
    expect(r.zone).toBe(ShippingZone.INSIDE_CITY);
    expect(r.zoneLabel).toBe('Inside Dhaka');
  });

  // The admin can set a delivery charge for any single district.
  it("uses the admin's own charge for a district, and inside/outside for the rest", async () => {
    const service = build({
      home_division: 'Chattogram',
      district_rates: { Cumilla: 80, Dhaka: 100, "cox's bazar": 90 },
    } as any);
    const cumilla = await service.calculateShippingByDivision('Cumilla', { subtotal: 500 });
    expect(cumilla.methods.find((m) => m.id === 'standard')?.cost).toBe(80);
    expect(cumilla.zoneLabel).toBe('Comilla'); // standard spelling; 'Cumilla' is an alias
    const dhaka = await service.calculateShippingByDivision('Dhaka', { subtotal: 500 });
    expect(dhaka.methods.find((m) => m.id === 'standard')?.cost).toBe(100);
    const cox = await service.calculateShippingByDivision("Cox's Bazar", { subtotal: 500 });
    expect(cox.methods.find((m) => m.id === 'standard')?.cost).toBe(90);
    // not listed: inside / outside charge
    const feni = await service.calculateShippingByDivision('Feni', { subtotal: 500 });
    expect(feni.methods.find((m) => m.id === 'standard')?.cost).toBe(60);
    const sylhet = await service.calculateShippingByDivision('Sylhet', { subtotal: 500 });
    expect(sylhet.methods.find((m) => m.id === 'standard')?.cost).toBe(120);
  });

  it('still makes a district charge free above the free-delivery amount', async () => {
    const r = await build({ district_rates: { Cumilla: 80 } } as any).calculateShippingByDivision(
      'Cumilla',
      { subtotal: 2500 },
    );
    const standard = r.methods.find((m) => m.id === 'standard');
    expect([standard?.baseCost, standard?.cost]).toEqual([80, 0]);
  });
});
