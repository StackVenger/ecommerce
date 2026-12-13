import { checkDistrictDivision, divisionOf } from '../bd-geography';

/** An address could be saved with Dhaka district and Mymensingh division. */
describe('checkDistrictDivision', () => {
  it('accepts a district in its division, with old spellings', () => {
    expect(checkDistrictDivision('Dhaka', 'Dhaka')).toEqual({
      district: 'Dhaka',
      division: 'Dhaka',
    });
    expect(checkDistrictDivision('Barisal', 'barisal')).toEqual({
      district: 'Barishal',
      division: 'Barishal',
    });
    expect(checkDistrictDivision("cox's bazar", 'Chittagong')).toEqual({
      district: "Cox's Bazar",
      division: 'Chattogram',
    });
  });

  it('fills a missing division from the district', () => {
    expect(checkDistrictDivision('Gazipur', '')).toEqual({
      district: 'Gazipur',
      division: 'Dhaka',
    });
  });

  it('refuses a district that is not in the chosen division', () => {
    expect(checkDistrictDivision('Dhaka', 'Mymensingh')).toEqual({
      error: 'Dhaka district is in Dhaka division, not Mymensingh',
    });
  });

  it('refuses places that do not exist', () => {
    expect(checkDistrictDivision('Atlantis', 'Dhaka')).toHaveProperty('error');
    expect(checkDistrictDivision('Dhaka', 'Atlantis')).toHaveProperty('error');
    expect(divisionOf('Sylhet')).toBe('Sylhet');
  });
});
