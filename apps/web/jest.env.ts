// Runs before the test framework and before any module is imported (jest
// `setupFiles`), so modules that read env at load time — the API client and
// the MSW handlers — both see these values.
process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000';
process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
