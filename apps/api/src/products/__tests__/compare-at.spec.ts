import { BadRequestException } from '@nestjs/common';

import { assertCompareAtPrice } from '../compare-at';

describe('assertCompareAtPrice', () => {
  it('accepts no compare-at price', () => {
    expect(() => assertCompareAtPrice(100, null, { mustBeAbove: true })).not.toThrow();
    expect(() => assertCompareAtPrice(100, undefined, { mustBeAbove: true })).not.toThrow();
  });

  it('accepts an ordinary discount', () => {
    expect(() => assertCompareAtPrice(150000, 200000, { mustBeAbove: true })).not.toThrow();
    expect(() => assertCompareAtPrice(100, 1000)).not.toThrow(); // exactly 90% off
  });

  it('rejects a compare-at price that is not above the price when required', () => {
    expect(() => assertCompareAtPrice(100, 100, { mustBeAbove: true })).toThrow(
      BadRequestException,
    );
    expect(() => assertCompareAtPrice(100, 100)).not.toThrow();
  });

  it('rejects more than 90% off as a likely typo', () => {
    expect(() => assertCompareAtPrice(150000, 2600000)).toThrow(/more than 10 times/);
    expect(() => assertCompareAtPrice('150000.00', '2600000.00')).toThrow(BadRequestException);
  });
});
