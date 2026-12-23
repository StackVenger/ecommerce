import {
  DEFAULT_COURIER_URLS,
  cleanBaseUrl,
  courierUrls,
  isPublicAddress,
  newHosts,
  publicLookup,
} from '../courier-urls';
import { PathaoCustomerHistoryService } from '../pathao-customer-history.service';
import { SteadfastCustomerHistoryService } from '../steadfast-customer-history.service';

const lookup = jest.fn();
jest.mock('dns', () => ({
  ...jest.requireActual<object>('dns'),
  lookup: (...args: unknown[]) => lookup(...args) as unknown,
}));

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
    'https://127.0.0.1../v1',
    'https://localhost../v1',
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

  it('knows public addresses from private ones', () => {
    const publicOnes = ['104.26.10.5', '2606:4700::1', '::ffff:8.8.8.8'];
    expect(publicOnes.filter(isPublicAddress)).toEqual(publicOnes);
    const privateOnes = [
      ...['127.0.0.1', '10.1.2.3', '172.18.0.2', '192.168.1.1', '169.254.169.254', '0.0.0.0'],
      ...['::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'x'],
    ];
    expect(privateOnes.filter(isPublicAddress)).toEqual([]);
  });

  it('refuses to connect when a public name points inside the server', () => {
    const connect = (addresses: string[], all: boolean) => {
      const found = addresses.map((address) => ({ address, family: 4 }));
      lookup.mockImplementation((_host, _options, done) => done(null, found));
      const callback = jest.fn();
      publicLookup('trick.example', { all }, callback);
      return callback.mock.calls[0];
    };
    for (const all of [true, false]) {
      expect(connect(['127.0.0.1'], all)[0]).toBeInstanceOf(Error);
      expect(connect(['104.26.10.5', '172.18.0.2'], all)[0]).toBeInstanceOf(Error);
      expect(connect([], all)[0]).toBeInstanceOf(Error);
    }
    expect(connect(['104.26.10.5'], false)).toEqual([null, '104.26.10.5', 4]);
    expect(connect(['104.26.10.5'], true)).toEqual([null, [{ address: '104.26.10.5', family: 4 }]]);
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
    expect(fetchMock.mock.calls.every(([, init]) => init.dispatcher)).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => url as string)).toEqual([
      'https://a.example/v9/get_balance',
      'https://a.example/v9/external/login',
      'https://b.example/v9/user/success',
    ]);
  });
});
