import { deactivatedMessage } from '../account-deactivated';

describe('deactivated account message', () => {
  it('says how to reach the shop', () => {
    expect(
      deactivatedMessage([
        { key: 'phone', value: '01700000000' },
        { key: 'whatsapp_number', value: ' ' },
        { key: 'support_email', value: 'help@shop.bd' },
      ]),
    ).toBe(
      'Your account has been deactivated. Please contact us (call 01700000000, email help@shop.bd) to reactivate it.',
    );
  });

  it('still reads well with no contact details set', () => {
    expect(deactivatedMessage([])).toBe(
      'Your account has been deactivated. Please contact us to reactivate it.',
    );
  });
});
