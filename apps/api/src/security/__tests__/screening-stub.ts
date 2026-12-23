/** Stands in for OrderSecurityService where a test is about something else. */
export const screeningStub = () => ({
  noteFailedCheckout: jest.fn().mockResolvedValue(undefined),
  screen: jest.fn().mockResolvedValue({
    assessment: {},
    warning: null,
    release: jest.fn().mockResolvedValue(undefined),
    confirm: jest.fn().mockResolvedValue(undefined),
  }),
});
