/**
 * Bangladesh divisions and their districts, with the older/alternate
 * spellings customers and couriers still use. Same list as the API
 * (apps/api/src/common/bd-geography.ts), which checks addresses too.
 */
export const BD_DIVISIONS: Record<string, string[]> = {
  Barishal: ['Barguna', 'Barishal', 'Bhola', 'Jhalokati', 'Patuakhali', 'Pirojpur'],
  Chattogram: [
    'Bandarban',
    'Brahmanbaria',
    'Chandpur',
    'Chattogram',
    'Comilla',
    "Cox's Bazar",
    'Feni',
    'Khagrachhari',
    'Lakshmipur',
    'Noakhali',
    'Rangamati',
  ],
  Dhaka: [
    'Dhaka',
    'Faridpur',
    'Gazipur',
    'Gopalganj',
    'Kishoreganj',
    'Madaripur',
    'Manikganj',
    'Munshiganj',
    'Narayanganj',
    'Narsingdi',
    'Rajbari',
    'Shariatpur',
    'Tangail',
  ],
  Khulna: [
    'Bagerhat',
    'Chuadanga',
    'Jessore',
    'Jhenaidah',
    'Khulna',
    'Kushtia',
    'Magura',
    'Meherpur',
    'Narail',
    'Satkhira',
  ],
  Mymensingh: ['Jamalpur', 'Mymensingh', 'Netrokona', 'Sherpur'],
  Rajshahi: [
    'Bogura',
    'Chapainawabganj',
    'Joypurhat',
    'Naogaon',
    'Natore',
    'Nawabganj',
    'Pabna',
    'Rajshahi',
    'Sirajganj',
  ],
  Rangpur: [
    'Dinajpur',
    'Gaibandha',
    'Kurigram',
    'Lalmonirhat',
    'Nilphamari',
    'Panchagarh',
    'Rangpur',
    'Thakurgaon',
  ],
  Sylhet: ['Habiganj', 'Moulvibazar', 'Sunamganj', 'Sylhet'],
};

/** Alternate spellings → the name used in BD_DIVISIONS. Keys are normalised. */
const ALIASES: Record<string, string> = {
  chittagong: 'Chattogram',
  ctg: 'Chattogram',
  barisal: 'Barishal',
  cumilla: 'Comilla',
  jashore: 'Jessore',
  bogra: 'Bogura',
  coxsbazar: "Cox's Bazar",
  khagrachari: 'Khagrachhari',
  laxmipur: 'Lakshmipur',
  jhalakathi: 'Jhalokati',
  netrakona: 'Netrokona',
  moulvibazaar: 'Moulvibazar',
  maulvibazar: 'Moulvibazar',
  chapai: 'Chapainawabganj',
};

function key(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, '');
}

const CANONICAL = new Map<string, string>();
for (const [division, districts] of Object.entries(BD_DIVISIONS)) {
  CANONICAL.set(key(division), division);
  for (const d of districts) {
    CANONICAL.set(key(d), d);
  }
}
for (const [alias, name] of Object.entries(ALIASES)) {
  CANONICAL.set(alias, name);
}

const DIVISION_NAMES = new Set(Object.keys(BD_DIVISIONS));
const DISTRICT_NAMES = new Set(Object.values(BD_DIVISIONS).flat());

/** The standard spelling of a Bangladeshi division or district, or null if unknown. */
export function canonicalPlace(name: string | null | undefined): string | null {
  if (!name) {
    return null;
  }
  return CANONICAL.get(key(name)) ?? null;
}

export function isDistrict(name: string): boolean {
  return DISTRICT_NAMES.has(name);
}

export function isDivision(name: string): boolean {
  return DIVISION_NAMES.has(name);
}

/** The division a district belongs to (standard spelling), or null. */
export function divisionOf(district: string): string | null {
  const name = canonicalPlace(district);
  if (!name) {
    return null;
  }
  const entry = Object.entries(BD_DIVISIONS).find(([, districts]) => districts.includes(name));
  return entry ? entry[0] : null;
}

/**
 * Check an address's district and division: both must exist and the
 * district must be in that division (a missing division is filled in).
 * Returns the standard spellings, or an error message.
 */
export function checkDistrictDivision(
  district: string | null | undefined,
  division: string | null | undefined,
): { district: string; division: string } | { error: string } {
  const d = canonicalPlace(district);
  if (!d || !isDistrict(d)) {
    return { error: 'Please choose a valid district' };
  }
  const home = divisionOf(d) as string;
  if (!division || !division.trim()) {
    return { district: d, division: home };
  }
  const v = canonicalPlace(division);
  if (!v || !isDivision(v)) {
    return { error: 'Please choose a valid division' };
  }
  if (v !== home) {
    return { error: `${d} district is in ${home} division, not ${v}` };
  }
  return { district: d, division: v };
}
