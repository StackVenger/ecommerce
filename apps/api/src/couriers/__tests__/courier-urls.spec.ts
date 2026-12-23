import { DEFAULT_COURIER_URLS, cleanBaseUrl, courierUrls, newHosts } from '../courier-urls';
import { PathaoCustomerHistoryService } from '../pathao-customer-history.service';
import { SteadfastCustomerHistoryService } from '../steadfast-customer-history.service';

describe('courier base URLs', () => {
  it('uses the built-in address until one is saved', () => {
    expect(courierUrls('STEADFAST', null)).toEqual(DEFAULT_COURIER_URLS.STEADFAST);
    expect(courierUrls('PATHAO', { baseUrl: 'https://new.pathao.com/v2' })).toEqual({
      baseUrl: 'https://new.pathao.com/v2',
      historyBaseUrl: DEFAULT_COURIER_URLS.PATHAO.historyBaseUrl,
    });
  });

  it('tidies an address', () => {
    expect(cleanBaseUrl('  https://API.Example.com/v1//  ')).toBe('https://api.example.com/v1');
    expect(cleanBaseUrl('https://example.com')).toBe('https://example.com');
  });

  it.each([
    'portal.packzy.com/api/v1',
    'http://portal.packzy.com/api/v1',
    'https://user:pass@example.com/v1',
    'https://example.com/v1?key=1',
    'https://localhost/v1',
    'https://postgres:5432',
    'https://127.0.0.1/v1',
    'https://2130706433/v1',
    'https://[::1]/v1',
    'https://api.internal/v1',
  ])('refuses %s', (value) => {
    expect(() => cleanBaseUrl(value)).toThrow();
  });

  it('notices only hosts the keys were not already going to', () => {
    const now = DEFAULT_COURIER_URLS.STEADFAST;
    const to = (baseUrl: string) => newHosts('STEADFAST', now, { ...now, baseUrl });
    expect(to('https://portal.packzy.com/api/v2')).toEqual([]);
    expect(to('https://portal.steadfast.example/api/v1')).toEqual(['portal.steadfast.example']);
  });

  it('calls the saved addresses', async () => {
    const answer = (body: unknown) =>
      ({ status: 200, json: () => Promise.resolve(body) }) as unknown as Response;
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(answer({ status: 200 }))
      .mockResolvedValueOnce(answer({ access_token: 'tok' }))
      .mockResolvedValueOnce(answer({ data: { customer_rating: 'good_customer' } }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const urls = { baseUrl: 'https://a.example/v9', historyBaseUrl: 'https://b.example/v9' };
    await new SteadfastCustomerHistoryService().testConnection({}, urls);
    await new PathaoCustomerHistoryService().lookup('01700000000', {}, urls);
    expect(fetchMock.mock.calls.map(([url]) => url as string)).toEqual([
      'https://a.example/v9/get_balance',
      'https://a.example/v9/external/login',
      'https://b.example/v9/user/success',
    ]);
  });
});
