import { NotificationsStreamService } from '../notifications-stream.service';

function fakeRes() {
  const res: any = {
    frames: [] as string[],
    headers: {} as Record<string, string>,
    status: jest.fn(() => res),
    setHeader: jest.fn((k: string, v: string) => (res.headers[k] = v)),
    flushHeaders: jest.fn(),
    write: jest.fn((f: string) => res.frames.push(f)),
    end: jest.fn(),
  };
  return res;
}

describe('NotificationsStreamService', () => {
  let svc: NotificationsStreamService;
  beforeEach(() => (svc = new NotificationsStreamService()));
  afterEach(() => svc.onModuleDestroy());

  it('a ticket opens one stream, once, for the admin it was issued to', () => {
    const t = svc.issueTicket('admin1');
    expect(svc.redeem(t)).toBe('admin1');
    expect(svc.redeem(t)).toBeNull();
    expect(svc.redeem('made-up')).toBeNull();
    expect(svc.redeem(undefined)).toBeNull();
  });

  it('streams events to that admin only, unbuffered by nginx', () => {
    const a = fakeRes();
    const b = fakeRes();
    svc.open('admin1', a, () => undefined);
    svc.open('admin2', b, () => undefined);
    expect(a.headers['Content-Type']).toContain('text/event-stream');
    expect(a.headers['X-Accel-Buffering']).toBe('no');

    expect(svc.send(['admin1'], 'order', { orderNumber: 'ORD-1' })).toBe(1);
    expect(a.frames.at(-1)).toBe('event: order\ndata: {"orderNumber":"ORD-1"}\n\n');
    expect(b.frames.some((f: string) => f.includes('ORD-1'))).toBe(false);
  });

  it('closes the streams and drops the tickets of a user signed out everywhere', () => {
    const a = fakeRes();
    const b = fakeRes();
    svc.open('admin1', a, () => undefined);
    svc.open('admin2', b, () => undefined);
    const ticket = svc.issueTicket('admin1');
    const other = svc.issueTicket('admin2');

    svc.closeUser('admin1');

    expect(a.end).toHaveBeenCalled();
    expect(b.end).not.toHaveBeenCalled();
    expect(svc.redeem(ticket)).toBeNull();
    expect(svc.redeem(other)).toBe('admin2');
  });

  it('forgets a tab when the browser disconnects', () => {
    let close: () => void = () => undefined;
    svc.open('admin1', fakeRes(), (cb) => (close = cb));
    expect(svc.connectionCount()).toBe(1);
    close();
    expect(svc.connectionCount()).toBe(0);
    expect(svc.send(['admin1'], 'order', {})).toBe(0);
  });
});
