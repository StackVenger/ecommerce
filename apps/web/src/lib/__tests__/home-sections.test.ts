import { DEFAULT_HOME_SECTIONS, parseHomeSections, sectionHeading } from '../home-sections';

describe('parseHomeSections', () => {
  it('falls back to the default layout for nothing, junk or the old format', () => {
    expect(parseHomeSections(null)).toEqual(DEFAULT_HOME_SECTIONS);
    expect(parseHomeSections('not json')).toEqual(DEFAULT_HOME_SECTIONS);
    // the old admin page's types are unknown here: default layout
    expect(parseHomeSections([{ id: 'x', type: 'newsletter', visible: true }])).toEqual(
      DEFAULT_HOME_SECTIONS,
    );
  });

  it('ignores the old Home layout format (it was never shown on the store)', () => {
    const old = JSON.stringify([
      { id: 'hero', type: 'hero', visible: true, sortOrder: 0, props: {} },
      { id: 'new', type: 'new_arrivals', visible: true, sortOrder: 1, props: {} },
      { id: 'categories', type: 'categories', visible: false, sortOrder: 2, props: {} },
    ]);
    expect(parseHomeSections(old)).toEqual(DEFAULT_HOME_SECTIONS);
  });

  it('keeps the saved order, visibility and headings', () => {
    const s = parseHomeSections(
      JSON.stringify([
        { type: 'featured', visible: true, heading: '  Best sellers  ' },
        { type: 'hero', visible: false },
        { type: 'categories', visible: true, heading: '' },
      ]),
    );
    expect(s.map((x) => x.type)).toEqual([
      'featured',
      'hero',
      'categories',
      'promo_boxes',
      'new_arrivals',
      'client_reviews',
    ]);
    expect(s[0]).toEqual({ type: 'featured', visible: true, heading: 'Best sellers' });
    expect(s[1]?.visible).toBe(false);
    expect(sectionHeading(s[2]!)).toBe('Shop by Categories');
  });

  it('ignores duplicates and headings on sections without one', () => {
    const s = parseHomeSections([
      { type: 'hero', heading: 'Nope' },
      { type: 'hero', visible: false },
    ]);
    expect(s.filter((x) => x.type === 'hero')).toEqual([{ type: 'hero', visible: true }]);
  });
});
