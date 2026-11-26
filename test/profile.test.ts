// Profile examples (haunted-radio-ui R10.8, R11.1, R11.4, R11.5, R11.7 to R11.10). Properties 16 to 18 live in tasks 6.2 to 6.4.
import { describe, it, expect } from 'vitest';
import { PROFILE_KEY, PROFILE_MAX, bulletinName, parseProfile, profileField, serializeProfile } from '../src/player/profile.ts';
import { UI } from '../src/player/i18n.ts';

const none = { name: null, city: null };

describe('profile.ts examples', () => {
  it('keeps the storage key and the 40-character limit', () => {
    expect(PROFILE_KEY).toBe('deadair.profile');
    expect(PROFILE_MAX).toBe(40);
  });

  it('profileField trims, turns blank into null and sanitizes', () => {
    expect(profileField('   ')).toBeNull();
    expect(profileField('')).toBeNull();
    expect(profileField('  Ana  ')).toBe('Ana');
    expect(profileField('<b>Ana</b>')).toBe('bAnab');
  });

  it('parseProfile never throws and falls back to no name and no city', () => {
    for (const s of [null, '', 'not json', '{', 'null', '5', '"x"', '[]', '[1,2]']) expect(parseProfile(s)).toEqual(none);
  });

  it('a field over 40 characters or not a string is not given; the other field is kept', () => {
    const long = 'a'.repeat(41);
    expect(parseProfile(JSON.stringify({ name: 'a'.repeat(40), city: long }))).toEqual({ name: 'a'.repeat(40), city: null });
    expect(parseProfile(JSON.stringify({ name: long, city: 'Lima' }))).toEqual({ name: null, city: 'Lima' });
    expect(parseProfile(JSON.stringify({ name: 7, city: 'Lima' }))).toEqual({ name: null, city: 'Lima' });
    expect(parseProfile(JSON.stringify({ name: 'Ana', city: ['Lima'] }))).toEqual({ name: 'Ana', city: null });
  });

  it('serializeProfile round-trips through parseProfile', () => {
    for (const p of [none, { name: 'Ana', city: null }, { name: null, city: 'Lima' }, { name: "O'Neil", city: 'San José' }]) {
      expect(parseProfile(serializeProfile(p))).toEqual(p);
    }
  });

  it('bulletinName gives name and city, name only, or null', () => {
    expect(bulletinName({ name: 'Ana', city: 'Lima' }, UI.en)).toBe('Ana, from Lima.');
    expect(bulletinName({ name: 'Ana', city: 'Lima' }, UI.es)).toBe('Ana, de Lima.');
    expect(bulletinName({ name: 'Ana', city: null }, UI.en)).toBe('Ana.');
    expect(bulletinName({ name: null, city: 'Lima' }, UI.en)).toBeNull();
  });
});
