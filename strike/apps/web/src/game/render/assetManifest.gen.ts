// Automatisch erzeugt von tools/assets/fetch_assets.py – nicht von Hand ändern.

/** Foto-Texturen (Poly Haven, CC0): Kachelgröße in Metern [u, v], mittlere Farbe (sRGB 0–255) */
export const PHOTO_TEXTURES: Record<string, { source: string; tile: [number, number]; avg: [number, number, number] }> = {
  sandstone: { source: 'seaworn_sandstone_brick', tile: [1.69, 1.69], avg: [139, 120, 97] },
  sandstone_dark: { source: 'old_sandstone_02', tile: [1.53, 1.53], avg: [136, 104, 62] },
  plaster: { source: 'beige_wall_001', tile: [3.0, 3.0], avg: [157, 140, 120] },
  plaster_white: { source: 'white_plaster_02', tile: [1.0, 1.0], avg: [141, 135, 122] },
  concrete: { source: 'concrete_wall_008', tile: [2.71, 2.71], avg: [140, 133, 111] },
  concrete_dark: { source: 'concrete_floor_worn_001', tile: [3.0, 3.0], avg: [85, 86, 84] },
  asphalt: { source: 'asphalt_02', tile: [3.0, 3.0], avg: [90, 89, 84] },
  tile: { source: 'large_floor_tiles_02', tile: [3.0, 3.0], avg: [117, 118, 114] },
  brick: { source: 'red_brick', tile: [1.4, 1.4], avg: [142, 102, 80] },
  wood: { source: 'weathered_brown_planks', tile: [1.8, 1.8], avg: [95, 75, 57] },
  crate: { source: 'brown_planks_03', tile: [1.0, 1.0], avg: [107, 99, 89] },
  metal: { source: 'metal_plate', tile: [0.5, 0.5], avg: [61, 49, 28] },
  metal_dark: { source: 'metal_plate_02', tile: [2.0, 2.0], avg: [84, 72, 61] },
  container: { source: 'corrugated_iron_02', tile: [2.7, 2.7], avg: [88, 87, 81] },
  snow: { source: 'snow_01', tile: [2.0, 2.0], avg: [184, 182, 181] },
  dirt: { source: 'brown_mud_dry', tile: [1.3, 1.3], avg: [115, 90, 61] },
  sand: { source: 'sand_01', tile: [1.5, 1.5], avg: [165, 149, 111] },
  rubber: { source: 'rubber_tiles', tile: [2.0, 2.0], avg: [31, 32, 36] },
  pavement: { source: 'concrete_pavement', tile: [1.8, 1.8], avg: [127, 116, 102] },
  wall_plaster: { source: 'painted_plaster_wall', tile: [2.0, 2.0], avg: [170, 162, 159] },
  wall_sheet: { source: 'box_profile_metal_sheet', tile: [2.0, 2.0], avg: [164, 164, 164] },
  wall_brick: { source: 'factory_brick', tile: [1.5, 1.5], avg: [134, 108, 86] },
  wall_board: { source: 'concrete_layers_02', tile: [2.0, 2.0], avg: [125, 122, 116] },
  under_brick_tan: { source: 'brick_wall_02', tile: [2.0, 2.0], avg: [161, 142, 117] },
  under_brick_old: { source: 'red_brick_plaster_patch_02', tile: [1.5, 1.5], avg: [128, 94, 64] },
  under_rust: { source: 'rust_coarse_01', tile: [2.2, 2.2], avg: [98, 57, 31] },
  under_crack: { source: 'cracked_concrete_wall', tile: [1.0, 1.0], avg: [187, 174, 154] },
  basalt: { source: 'mossy_rock', tile: [3.0, 3.0], avg: [108, 106, 86] },
  forest: { source: 'forrest_ground_01', tile: [2.0, 2.0], avg: [144, 135, 93] },
  larch: { source: 'wooden_planks', tile: [2.0, 2.0], avg: [125, 101, 80] },
};

/** HDRI-Himmel (Poly Haven, CC0): Sonne als [Azimut, Elevation] im Bogenmaß, sunPeak = Helligkeit relativ zum Median */
export const SKIES: Record<string, { source: string; sun: [number, number]; sunPeak: number }> = {
  desert: { source: 'kloofendal_48d_partly_cloudy_puresky', sun: [0.601, 0.847], sunPeak: 20738.0 },
  industrial: { source: 'kloofendal_38d_partly_cloudy_puresky', sun: [1.043, 0.65], sunPeak: 12697.9 },
  neon: { source: 'rogland_clear_night', sun: [-0.184, 0.601], sunPeak: 9.7 },
  arctic: { source: 'rustig_koppie_puresky', sun: [1.215, 0.503], sunPeak: 237140.4 },
  training: { source: 'autumn_field_puresky', sun: [0.626, 0.503], sunPeak: 87628.1 },
  outbreak: { source: 'belfast_sunset_puresky', sun: [0.65, 0.037], sunPeak: 25.2 },
  ruins: { source: 'overcast_soil_puresky', sun: [-0.209, 0.601], sunPeak: 3.1 },
  storm: { source: 'kloofendal_overcast_puresky', sun: [0.528, 0.405], sunPeak: 5.3 },
  garden: { source: 'sunflowers_puresky', sun: [0.945, 0.749], sunPeak: 29620.8 },
};
