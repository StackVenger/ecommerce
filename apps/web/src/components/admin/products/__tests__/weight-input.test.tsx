import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { WeightInput } from '../weight-input';

let saved: number | null;
function Form({ start = null }: { start?: number | null }) {
  const [grams, setGrams] = useState<number | null>(start);
  saved = grams;
  return (
    <>
      <WeightInput id="weight" grams={grams} onGramsChange={setGrams} />
      <button onClick={() => setGrams(2500)}>load</button>
    </>
  );
}
const box = () => screen.getByLabelText<HTMLInputElement>('Weight');
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

describe('WeightInput', () => {
  it('saves grams as typed, and stays in grams past 1000', () => {
    render(<Form />);
    type('1500');
    expect(saved).toBe(1500);
    expect(box().value).toBe('1500');
    expect(pressed('Gram')).toBe(true);
    screen.getByText('= 1.5 kg');
  });

  it('saves kg as grams', () => {
    render(<Form />);
    pick('KG');
    type('1.255');
    expect(saved).toBe(1255);
    expect(box().value).toBe('1.255');
    type('0.5');
    expect(saved).toBe(500);
    expect(pressed('KG')).toBe(true);
  });

  it('keeps the typed number when the unit is picked afterwards', () => {
    render(<Form />);
    type('1.5');
    pick('KG');
    expect(box().value).toBe('1.5');
    expect(saved).toBe(1500);
    pick('Gram');
    expect(saved).toBe(1.5);
  });

  it('opens a saved weight in the unit that reads best', () => {
    render(<Form />);
    fireEvent.click(screen.getByText('load'));
    expect(pressed('KG')).toBe(true);
    expect(box().value).toBe('2.5');
  });

  it('can be emptied', () => {
    render(<Form start={300} />);
    expect(box().value).toBe('300');
    type('');
    expect(saved).toBeNull();
  });
});
