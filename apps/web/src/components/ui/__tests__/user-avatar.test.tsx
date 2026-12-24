import { fireEvent, render } from '@testing-library/react';

import { UserAvatar, UserPhoto } from '../user-avatar';

describe('UserAvatar', () => {
  it('shows the picture', () => {
    const { container } = render(<UserAvatar src="https://img.test/me.webp" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img.test/me.webp');
    expect(container.querySelector('svg')).toBeNull();
  });

  it('shows a person icon without a picture', () => {
    const { container } = render(<UserAvatar src={null} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('falls back when the picture cannot be loaded, and tries a new one', () => {
    const { container, rerender } = render(
      <UserPhoto src="https://img.test/gone.webp">AB</UserPhoto>,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.textContent).toBe('AB');
    rerender(<UserPhoto src="https://img.test/new.webp">AB</UserPhoto>);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://img.test/new.webp');
  });
});
