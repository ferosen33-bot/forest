// Erzeugt von tools/assets/prepare_music.py – nicht von Hand ändern
export interface Piece {
  title: string;
  artist: string;
  license: string;
  url: string;
  /** Länge in s */
  s: number;
  /** Liegt auch der gepackten Fassung zum Ausprobieren bei */
  tester?: true;
}
export const PIECES = {
  neon: {"title": "Neon", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/neon/", "s": 241.416, "tester": true},
  backtothesea: {"title": "Back To The Sea", "artist": "Shaloza", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/shaloza/tropical-house/back-to-the-sea-1/", "s": 175.728, "tester": true},
  blueskies: {"title": "Blue Skies", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/", "s": 175.128, "tester": true},
  maalhos: {"title": "Maalhos", "artist": "Shaloza", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/shaloza/tropical-house/maalhos/", "s": 146.592},
  rooftops: {"title": "Roof Tops", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/roof-tops/", "s": 212.592},
  citylights: {"title": "City Lights", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/be-happy-with-who-you-are/city-lights-1/", "s": 276.528},
  oceanmemory: {"title": "Ocean Memory", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/ocean-memory-lo-fi-chill/ocean-memory/", "s": 147.408, "tester": true},
  longday: {"title": "The Last Long Day", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/the-last-long-day/", "s": 140.448, "tester": true},
  lostcity: {"title": "Lost In The City", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/lost/lost-in-the-city/", "s": 177.984},
  bustedjazz: {"title": "Busted Jazz", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/busted-jazz/", "s": 149.328, "tester": true},
  jazz3: {"title": "3 (Jazz)", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/busted-guitar-jazz/3-jazz/", "s": 162.192, "tester": true},
  ghostsurf: {"title": "Ghost Surf Rock", "artist": "Loyalty Freak Music", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/Loyalty_Freak_Music/WITCHY_BATTY_SPOOKY_HALLOWEEN_IN_SEPTEMBER_/Ghost_Surf_Rock/", "s": 246.696},
  makefunk: {"title": "Make Funk", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/bassic/make-funk/", "s": 163.056},
  electricdreams: {"title": "Electric Dreams", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/electric-dreams/", "s": 290.04},
  unwind: {"title": "Unwind", "artist": "HoliznaCC0", "license": "CC0 1.0", "url": "https://freemusicarchive.org/music/holiznacc0/kick-it-laid-back-hiphop/unwind/", "s": 248.4},
  simulacra: {"title": "Simulacra", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/simulacra/", "s": 26.04, "tester": true},
  victorlux: {"title": "Victor Lux", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/victor-lux/", "s": 41.016, "tester": true},
  undertow: {"title": "Undertow", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/undertow/", "s": 44.04, "tester": true},
  juggernaut: {"title": "Juggernaut", "artist": "Scott Buckley", "license": "CC BY 4.0", "url": "https://www.scottbuckley.com.au/library/juggernaut/", "s": 95.376, "tester": true},
} satisfies Record<string, Piece>;
export type PieceId = keyof typeof PIECES;
