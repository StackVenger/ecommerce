import { starFills } from '../rating-stars';

const draw = (rating: number) =>
  starFills(rating)
    .map((f) => ({ full: '*', half: '/', empty: '.' })[f])
    .join('');

describe('starFills', () => {
  it('fills whole stars for a whole rating', () => {
    expect(draw(0)).toBe('.....');
    expect(draw(4)).toBe('****.');
    expect(draw(5)).toBe('*****');
  });

  it('ends any fraction with a half star', () => {
    expect(draw(3.5)).toBe('***/.');
    expect(draw(3.2)).toBe('***/.');
    expect(draw(4.9)).toBe('****/');
  });

  it('matches the one-decimal number shown beside it', () => {
    expect(draw(3.97)).toBe('****.');
    expect(draw(4.02)).toBe('****.');
  });
});
