// Automatisch erzeugt von tools/assets/fetch_assets.py – nicht von Hand ändern.

/** Foto-Texturen (Poly Haven, CC0): Kachelgröße in Metern [u, v] */
export const PHOTO_TEXTURES: Record<string, { source: string; tile: [number, number] }> = {
  sandstone: { source: 'seaworn_sandstone_brick', tile: [1.69, 1.69] },
  sandstone_dark: { source: 'old_sandstone_02', tile: [1.53, 1.53] },
  plaster: { source: 'beige_wall_001', tile: [3.0, 3.0] },
  plaster_white: { source: 'white_plaster_02', tile: [1.0, 1.0] },
  concrete: { source: 'concrete_wall_008', tile: [2.71, 2.71] },
  concrete_dark: { source: 'concrete_floor_worn_001', tile: [3.0, 3.0] },
  asphalt: { source: 'asphalt_02', tile: [3.0, 3.0] },
  tile: { source: 'large_floor_tiles_02', tile: [3.0, 3.0] },
  brick: { source: 'red_brick', tile: [1.4, 1.4] },
  wood: { source: 'weathered_brown_planks', tile: [1.8, 1.8] },
  crate: { source: 'brown_planks_03', tile: [1.0, 1.0] },
  metal: { source: 'metal_plate', tile: [0.5, 0.5] },
  metal_dark: { source: 'metal_plate_02', tile: [2.0, 2.0] },
  container: { source: 'corrugated_iron_02', tile: [2.7, 2.7] },
  snow: { source: 'snow_01', tile: [2.0, 2.0] },
  dirt: { source: 'brown_mud_dry', tile: [1.3, 1.3] },
  sand: { source: 'sand_01', tile: [1.5, 1.5] },
  rubber: { source: 'rubber_tiles', tile: [2.0, 2.0] },
  pavement: { source: 'concrete_pavement', tile: [1.8, 1.8] },
};

/** HDRI-Himmel (Poly Haven, CC0): Sonne als [Azimut, Elevation] im Bogenmaß, sunPeak = Helligkeit relativ zum Median */
export const SKIES: Record<string, { source: string; sun: [number, number]; sunPeak: number }> = {
  desert: { source: 'kloofendal_48d_partly_cloudy_puresky', sun: [0.601, 0.847], sunPeak: 20738.0 },
  industrial: { source: 'kloppenheim_06_puresky', sun: [0.675, 0.135], sunPeak: 22.2 },
  neon: { source: 'rogland_clear_night', sun: [-0.184, 0.601], sunPeak: 9.7 },
  arctic: { source: 'kloofendal_overcast_puresky', sun: [0.528, 0.405], sunPeak: 5.3 },
  training: { source: 'autumn_field_puresky', sun: [0.626, 0.503], sunPeak: 87628.1 },
  outbreak: { source: 'belfast_sunset_puresky', sun: [0.65, 0.037], sunPeak: 25.2 },
  ruins: { source: 'overcast_soil_puresky', sun: [-0.209, 0.601], sunPeak: 3.1 },
};
