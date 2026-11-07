/** Display labels: place name only, title-cased, capped. */
import { shortPlace } from '../src/utils/rides';

describe('shortPlace', () => {
  it('keeps the place name, not the postal address', () => {
    expect(shortPlace('A. P. Shah Institute of Technology, Survey No. 12, Ghodbunder Rd, Thane')).toBe(
      'A. P. Shah Institute of Technology',
    );
    expect(shortPlace('Farid Seekh Kabab Center, Shop No. 12, 13, Patliputra, Jogeshwari West, Mumbai')).toBe(
      'Farid Seekh Kabab Center',
    );
  });

  it('title-cases a shouted provider string (Ola reverse geocode is ALL CAPS)', () => {
    expect(shortPlace('GOREGAON WEST METRO STATION, GOREGAON LINK ROAD, MUMBAI')).toBe('Goregaon West Metro Station');
  });

  it('leaves mixed-case names alone and caps long ones', () => {
    expect(shortPlace('Phoenix Marketcity')).toBe('Phoenix Marketcity');
    const long = shortPlace('A very long destination name that will not fit on one line at all, Pune');
    expect(long!.length).toBeLessThanOrEqual(34);
    expect(long!.endsWith('…')).toBe(true);
  });

  it('empty and null are null', () => {
    expect(shortPlace(null)).toBeNull();
    expect(shortPlace('')).toBeNull();
    expect(shortPlace('   ')).toBeNull();
  });
});
