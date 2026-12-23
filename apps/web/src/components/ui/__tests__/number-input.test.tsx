import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { NumberInput } from '../number-input';

function Box({ whole }: { whole?: boolean }) {
  const [text, setText] = useState('');
  return <NumberInput aria-label="n" whole={whole} value={text} onValueChange={setText} />;
}

function typed(raw: string, whole = false): string {
  const { unmount } = render(<Box whole={whole} />);
  const box = screen.getByLabelText<HTMLInputElement>('n');
  fireEvent.change(box, { target: { value: raw } });
  const result = box.value;
  unmount();
  return result;
}

describe('NumberInput', () => {
  it('has no browser up/down arrows', () => {
    render(<Box />);
    expect(screen.getByLabelText('n')).toHaveAttribute('type', 'text');
  });

  it.each([
    ['0', '0'],
    ['200', '200'],
    ['-200', '200'],
    ['1e5', '15'],
    ['abc', ''],
    ['৳ 1,250.509', '1250.50'],
    ['.5', '0.5'],
    ['12.', '12.'],
  ])('amount: %s becomes "%s"', (raw, kept) => {
    expect(typed(raw)).toBe(kept);
  });

  it.each([
    ['-3', '3'],
    ['4x', '4'],
    ['', ''],
  ])('whole number: %s becomes "%s"', (raw, kept) => {
    expect(typed(raw, true)).toBe(kept);
  });
});
