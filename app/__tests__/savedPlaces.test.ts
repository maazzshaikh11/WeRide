/** F2 — saved places / recents: bounded, de-duplicated, tolerant of bad JSON. */
import {
  MAX_RECENTS,
  addFavourite,
  addRecent,
  clearRecents,
  getRecents,
  getSavedPlaces,
  removeSaved,
  setHomeOrWork,
} from '../src/services/savedPlaces';

const P = (label: string, lat = 18.52, lng = 73.85) => ({ label, lat, lng });

describe('saved places', () => {
  it('Home and Work are singletons that replace each other', () => {
    setHomeOrWork('home', P('Home, Kothrud'));
    setHomeOrWork('home', P('Home, Baner'));
    const homes = getSavedPlaces().filter((p) => p.kind === 'home');
    expect(homes).toHaveLength(1);
    expect(homes[0].label).toBe('Home, Baner');
  });

  it('favourites de-duplicate by label+coordinates and can be removed', () => {
    const before = getSavedPlaces().filter((p) => p.kind === 'favourite').length;
    addFavourite(P('Lonavala viewpoint'));
    addFavourite(P('Lonavala viewpoint'));
    const favs = getSavedPlaces().filter((p) => p.kind === 'favourite');
    expect(favs).toHaveLength(before + 1);
    removeSaved(favs[favs.length - 1].id);
    expect(getSavedPlaces().filter((p) => p.kind === 'favourite')).toHaveLength(before);
  });

  it('recents are newest-first, de-duplicated by label and capped', () => {
    clearRecents();
    for (let i = 0; i < MAX_RECENTS + 4; i += 1) addRecent(P(`Place ${i}`));
    const recents = getRecents();
    expect(recents).toHaveLength(MAX_RECENTS);
    expect(recents[0].label).toBe(`Place ${MAX_RECENTS + 3}`);
    addRecent(P(`Place ${MAX_RECENTS + 3}`)); // re-selecting moves it to the top, no duplicate
    expect(getRecents().filter((r) => r.label === `Place ${MAX_RECENTS + 3}`)).toHaveLength(1);
  });

  it('ignores a place without a usable label or coordinates', () => {
    const before = getRecents().length;
    addRecent({ label: '', lat: 1, lng: 1 } as never);
    addRecent({ label: 'No coords', lat: NaN, lng: 1 } as never);
    expect(getRecents()).toHaveLength(before);
  });
});
