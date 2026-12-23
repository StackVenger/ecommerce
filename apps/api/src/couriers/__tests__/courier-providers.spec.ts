import {
  PathaoCustomerHistoryService,
  parsePathaoSuccess,
} from '../pathao-customer-history.service';
import {
  SteadfastCustomerHistoryService,
  parseSteadfastScore,
} from '../steadfast-customer-history.service';

const reply = (status: number, body: unknown) =>
  ({ status, json: () => Promise.resolve(body) }) as unknown as Response;

const fetchMock = jest.fn();
const PHONE = '01700000000';
const sfKeys = { apiKey: 'sf-key', secretKey: 'sf-secret' };
const ptKeys = { clientId: 'pt-id', clientSecret: 'pt-secret' };

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

// Shape documented by Steadfast's own package.
const score = {
  status: 200,
  score: null,
  level: null,
  scoring_disabled: true,
  total_reports: 2,
  delivery_ratio: 90,
  cancellation_ratio: 10,
  return_ratio: 10,
  volume_band: 'medium',
  volume_range: '10+',
  delivered_count: null,
  cancelled_count: null,
};

describe('Steadfast', () => {
  const service = new SteadfastCustomerHistoryService();

  it('tests the keys with the balance endpoint, not a customer lookup', async () => {
    fetchMock.mockResolvedValue(reply(200, { status: 200, current_balance: 0 }));
    await service.testConnection(sfKeys);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://portal.packzy.com/api/v1/get_balance');
    expect(init.headers).toMatchObject({ 'Api-Key': 'sf-key', 'Secret-Key': 'sf-secret' });
  });

  it('reads the score endpoint; counts it does not give stay null, not 0', async () => {
    fetchMock.mockResolvedValue(reply(200, score));
    const { hasHistory, stats } = await service.lookup(PHONE, sfKeys);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://portal.packzy.com/api/v1/fraud_check/score/${PHONE}`,
    );
    expect(hasHistory).toBe(true);
    expect(stats).toMatchObject({
      successRate: 90,
      totalParcels: null,
      deliveredParcels: null,
      returnedParcels: null,
      volumeRange: '10+',
      fraudReports: 2,
    });
  });

  it('keeps the cancellation ratio and what the reports were about', () => {
    const { stats } = parseSteadfastScore({
      ...score,
      delivery_ratio: 92,
      cancellation_ratio: 7,
      total_reports: 5,
      fraud_categories: { no_response: 3, refused: 1 },
    });
    expect(stats).toMatchObject({
      successRate: 92,
      cancellationRate: 7,
      fraudReports: 5,
      fraudCategories: { no_response: 3, refused: 1 },
    });
    expect(
      parseSteadfastScore({ ...score, fraud_categories: [] }).stats.fraudCategories,
    ).toBeNull();
  });

  it('null ratios are unknown, not a clean record, and reports are still kept', () => {
    expect(
      parseSteadfastScore({
        ...score,
        delivery_ratio: null,
        cancellation_ratio: null,
        return_ratio: null,
        volume_range: null,
      }),
    ).toMatchObject({
      hasHistory: false,
      stats: { successRate: null, cancellationRate: null, fraudReports: 2 },
    });
  });

  it('treats 0/0 as no history, and 0/100 as a real 0%', () => {
    expect(
      parseSteadfastScore({ ...score, delivery_ratio: 0, cancellation_ratio: 0, return_ratio: 0 }),
    ).toMatchObject({ hasHistory: false, stats: { successRate: null } });
    expect(
      parseSteadfastScore({ ...score, delivery_ratio: 0, cancellation_ratio: 100 }),
    ).toMatchObject({ hasHistory: true, stats: { successRate: 0 } });
  });

  it("does not accept the retired endpoint's all-zero answer", () => {
    expect(() => parseSteadfastScore({ total_parcels: 0, total_delivered: 0 })).toThrow(
      /could not read/,
    );
  });

  it.each([
    [401, 'AUTH'],
    [403, 'NOT_PERMITTED'],
    [429, 'RATE_LIMITED'],
    [422, 'BAD_RESPONSE'],
  ])('reports HTTP %i as %s without retrying', async (status, code) => {
    fetchMock.mockResolvedValue(reply(status, { message: 'x' }));
    await expect(service.lookup(PHONE, sfKeys)).rejects.toMatchObject({ code });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 5xx once', async () => {
    fetchMock.mockResolvedValueOnce(reply(502, null)).mockResolvedValueOnce(reply(200, score));
    await expect(service.lookup(PHONE, sfKeys)).resolves.toMatchObject({ hasHistory: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a timeout after one retry', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' }));
    await expect(service.lookup(PHONE, sfKeys)).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('Pathao', () => {
  const token = reply(200, { access_token: 'tok', expires_in: 3600 });
  const v2 = {
    type: 'success',
    code: 200,
    data: {
      show_count: false,
      customer_rating: 'good_customer',
      risk_level: 'low',
      success_rate: 85,
    },
  };

  it('logs in with client id + secret, then reuses the token', async () => {
    const service = new PathaoCustomerHistoryService();
    fetchMock
      .mockResolvedValueOnce(token)
      .mockResolvedValueOnce(reply(200, v2))
      .mockResolvedValueOnce(reply(200, v2));
    const first = await service.lookup(PHONE, ptKeys);
    await service.lookup('01800000000', ptKeys);
    expect(first.stats).toMatchObject({ successRate: 85, totalParcels: null, riskLevel: 'low' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toContain('/aladdin/api/v1/external/login');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ phone: PHONE });
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer tok');
  });

  it('calls wrong keys AUTH (Pathao answers 400)', async () => {
    fetchMock.mockResolvedValue(reply(400, { message: 'The user credentials were incorrect' }));
    await expect(new PathaoCustomerHistoryService().testConnection(ptKeys)).rejects.toMatchObject({
      code: 'AUTH',
    });
  });

  it('good keys without history access are NOT_PERMITTED, after one new token', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(url.includes('login') ? token : reply(401, {})),
    );
    await expect(new PathaoCustomerHistoryService().lookup(PHONE, ptKeys)).rejects.toMatchObject({
      code: 'NOT_PERMITTED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('reads parcel counts when Pathao gives them', () => {
    expect(
      parsePathaoSuccess({ data: { customer: { total_delivery: 20, successful_delivery: 19 } } }),
    ).toMatchObject({
      hasHistory: true,
      stats: { totalParcels: 20, deliveredParcels: 19, returnedParcels: 1, successRate: 95 },
    });
  });

  it('a new customer or 0 parcels is no history, not 0%', () => {
    for (const data of [
      { show_count: false, customer_rating: 'new_customer', success_rate: 0 },
      { customer: { total_delivery: 0, successful_delivery: 0 } },
    ]) {
      expect(parsePathaoSuccess({ data })).toMatchObject({
        hasHistory: false,
        stats: { successRate: null },
      });
    }
  });

  it('keeps a rating without inventing a percentage', () => {
    expect(
      parsePathaoSuccess({ data: { show_count: false, customer_rating: 'risky_customer' } }),
    ).toMatchObject({
      hasHistory: true,
      stats: { successRate: null, customerRating: 'risky_customer' },
    });
  });
});
