import { render, screen, waitFor } from '@testing-library/react';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

import { AuthProvider } from '../auth-provider';

import { useAuth } from '@/hooks/use-auth';
import { apiClient } from '@/lib/api/client';
import { clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/lib/auth/tokens';

const profile = {
  id: 'u1',
  email: 'a@example.com',
  firstName: 'Ana',
  lastName: 'B',
  role: 'CUSTOMER',
};

function Who() {
  const { user, isLoading } = useAuth();
  return <p>{isLoading ? 'checking' : (user?.firstName ?? 'guest')}</p>;
}
const open = () =>
  render(
    <AuthProvider>
      <Who />
    </AuthProvider>,
  );

const answer = (config: InternalAxiosRequestConfig, status: number, data: unknown) => {
  const response = { config, status, data, statusText: '', headers: {} };
  return status < 400
    ? Promise.resolve(response)
    : Promise.reject(new AxiosError('x', undefined, config, {}, response));
};
const refused = (status: number) =>
  answer({ headers: {} } as InternalAxiosRequestConfig, status, {});

describe('coming back to the site later', () => {
  let renew: jest.SpyInstance;

  beforeEach(() => {
    clearTokens();
    // Only "new" is a live access token.
    apiClient.defaults.adapter = (config) =>
      config.headers.Authorization === 'Bearer new'
        ? answer(config, 200, { data: profile })
        : answer(config, 401, {});
    renew = jest
      .spyOn(axios, 'post')
      .mockResolvedValue({ data: { data: { accessToken: 'new', refreshToken: 'r2' } } });
    // The access cookie has run out; the refresh cookie has not.
    setTokens('gone', 'r1', 900);
    document.cookie = 'ecom_access_token=; path=/; max-age=0';
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps the visitor signed in after the access token has expired', async () => {
    open();
    await screen.findByText('Ana');
    expect(getAccessToken()).toBe('new');
    expect(getRefreshToken()).toBe('r2');
  });

  it('renews once for calls made at the same time', async () => {
    await Promise.all([apiClient.get('/cart'), apiClient.get('/wishlist'), apiClient.get('/x')]);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('keeps the login through a dropped connection, then signs in', async () => {
    renew.mockRejectedValueOnce(new AxiosError('Network Error'));
    open();
    await waitFor(() => expect(renew).toHaveBeenCalledTimes(1));
    expect(getRefreshToken()).toBe('r1');
    await screen.findByText('Ana', {}, { timeout: 3000 });
  });

  it('keeps the login while the server restarts', async () => {
    renew.mockImplementation(() => refused(502));
    await expect(apiClient.get('/cart')).rejects.toMatchObject({ status: 502 });
    expect(getRefreshToken()).toBe('r1');
  });

  it('signs out when the server ended the session', async () => {
    renew.mockImplementation(() => refused(403));
    open();
    await screen.findByText('guest');
    expect(getRefreshToken()).toBeNull();
  });

  it('does not bring back a login that was logged out meanwhile', async () => {
    renew.mockImplementation(async () => {
      clearTokens();
      return { data: { data: { accessToken: 'new', refreshToken: 'r2' } } };
    });
    open();
    await screen.findByText('guest');
    expect(getRefreshToken()).toBeNull();
  });

  it('does not treat a wrong password as an expired login', async () => {
    await expect(apiClient.post('/auth/login', {})).rejects.toMatchObject({ status: 401 });
    expect(renew).not.toHaveBeenCalled();
    expect(getRefreshToken()).toBe('r1');
  });

  it('signs an open page out when its login was ended on another device', async () => {
    open();
    await screen.findByText('Ana');
    apiClient.defaults.adapter = (config) => answer(config, 401, {});
    renew.mockImplementation(() => refused(403));
    const later = Date.now() + 10_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    window.dispatchEvent(new Event('focus'));
    await screen.findByText('guest');
    expect(getRefreshToken()).toBeNull();
  });

  it('keeps an open page signed in when the check cannot reach the server', async () => {
    open();
    await screen.findByText('Ana');
    const failed = jest.fn((config: InternalAxiosRequestConfig) => answer(config, 502, {}));
    apiClient.defaults.adapter = failed;
    const later = Date.now() + 10_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(failed).toHaveBeenCalled());
    await screen.findByText('Ana');
    expect(getRefreshToken()).toBe('r2');
  });
});
