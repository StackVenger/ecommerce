import { customerOrderUrl } from '../order-links';

/** Order-status emails linked to /account/orders/<internal id>, a page that does not exist. */
describe('customerOrderUrl', () => {
  it('sends registered customers to the order in their account, by order number', () => {
    expect(
      customerOrderUrl('https://veyborn.duckdns.org/', {
        orderNumber: 'ORD-261213-MYRFM',
        registered: true,
        email: 'a@example.com',
      }),
    ).toBe('https://veyborn.duckdns.org/account/orders/ORD-261213-MYRFM');
  });

  it('sends guests to the tracker with their order number and email filled in', () => {
    expect(
      customerOrderUrl('https://veyborn.duckdns.org', {
        orderNumber: 'ORD-261213-MYRFM',
        registered: false,
        email: 'guest+1@example.com',
      }),
    ).toBe(
      'https://veyborn.duckdns.org/orders/track?orderNumber=ORD-261213-MYRFM&email=guest%2B1%40example.com',
    );
  });
});
