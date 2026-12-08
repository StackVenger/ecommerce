import { formatAddressLocality, getPaymentMethodLabel } from '../format';

describe('getPaymentMethodLabel', () => {
  it('labels the stored Cash on Delivery enum, not just the checkout code', () => {
    expect(getPaymentMethodLabel('CASH_ON_DELIVERY')).toBe('Cash on Delivery');
    expect(getPaymentMethodLabel('COD')).toBe('Cash on Delivery');
  });

  it('labels card and wallet methods', () => {
    expect(getPaymentMethodLabel('CREDIT_CARD')).toBe('Card');
    expect(getPaymentMethodLabel('DEBIT_CARD')).toBe('Card');
    expect(getPaymentMethodLabel('STRIPE')).toBe('Card');
    expect(getPaymentMethodLabel('BKASH')).toBe('bKash');
    expect(getPaymentMethodLabel('NAGAD')).toBe('Nagad');
  });

  it('never guesses "Card" for an unknown method', () => {
    expect(getPaymentMethodLabel('SOMETHING_NEW')).toBe('Something New');
  });
});

describe('formatAddressLocality', () => {
  it('prints each place once, comma-spaced, with a space before the postcode', () => {
    expect(
      formatAddressLocality({
        area: 'Chattogram',
        district: 'Chattogram',
        division: 'Chattogram',
        postalCode: '4000',
      }),
    ).toBe('Chattogram 4000, Bangladesh');
  });

  it('keeps distinct parts in order', () => {
    expect(
      formatAddressLocality({
        area: 'Agrabad',
        district: 'Chattogram',
        division: 'Chattogram',
        postalCode: '4100',
      }),
    ).toBe('Agrabad, Chattogram 4100, Bangladesh');
  });

  it('dedupes case- and whitespace-insensitively and skips blanks', () => {
    expect(
      formatAddressLocality({ area: ' dhaka ', district: 'Dhaka', division: '', postalCode: '' }),
    ).toBe('dhaka, Bangladesh');
  });
});
