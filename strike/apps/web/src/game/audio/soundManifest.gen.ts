// Automatisch erzeugt von tools/assets/prepare_sounds.py – nicht von Hand bearbeiten.
/** `count` Varianten zu je `slot` Sekunden, ab `start` in der Datei */
export interface SoundSprite { file: string; start?: number; slot: number; count: number; /** Schleife: Länge ab 0,1 s nach `start` */ loop?: number }
export const SOUND_MANIFEST: {
  guns: Record<string, { near: SoundSprite; far: SoundSprite }>;
  clips: Record<string, SoundSprite>;
  steps: Record<string, SoundSprite>;
} = {
  "guns": {
    "p9": {
      "near": {
        "file": "sounds/gun_p9_near.mp3",
        "start": 0.0,
        "slot": 1.18,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_p9_far.mp3",
        "start": 0.0,
        "slot": 2.18,
        "count": 3
      }
    },
    "merlin": {
      "near": {
        "file": "sounds/gun_merlin_near.mp3",
        "start": 0.0,
        "slot": 1.18,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_merlin_far.mp3",
        "start": 0.0,
        "slot": 2.18,
        "count": 3
      }
    },
    "vector45": {
      "near": {
        "file": "sounds/gun_vector45_near.mp3",
        "start": 0.0,
        "slot": 1.18,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_vector45_far.mp3",
        "start": 0.0,
        "slot": 2.18,
        "count": 3
      }
    },
    "harrier": {
      "near": {
        "file": "sounds/gun_harrier_near.mp3",
        "start": 0.0,
        "slot": 1.62,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_harrier_far.mp3",
        "start": 0.0,
        "slot": 2.62,
        "count": 3
      }
    },
    "wasp": {
      "near": {
        "file": "sounds/gun_wasp_near.mp3",
        "start": 0.0,
        "slot": 1.02,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_wasp_far.mp3",
        "start": 0.0,
        "slot": 2.02,
        "count": 3
      }
    },
    "mako": {
      "near": {
        "file": "sounds/gun_mako_near.mp3",
        "start": 0.0,
        "slot": 1.02,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_mako_far.mp3",
        "start": 0.0,
        "slot": 2.02,
        "count": 3
      }
    },
    "hornet": {
      "near": {
        "file": "sounds/gun_hornet_near.mp3",
        "start": 0.0,
        "slot": 1.02,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_hornet_far.mp3",
        "start": 0.0,
        "slot": 2.02,
        "count": 3
      }
    },
    "breacher": {
      "near": {
        "file": "sounds/gun_breacher_near.mp3",
        "start": 0.0,
        "slot": 1.72,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_breacher_far.mp3",
        "start": 0.0,
        "slot": 2.72,
        "count": 3
      }
    },
    "tempest": {
      "near": {
        "file": "sounds/gun_tempest_near.mp3",
        "start": 0.0,
        "slot": 1.72,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_tempest_far.mp3",
        "start": 0.0,
        "slot": 2.72,
        "count": 3
      }
    },
    "bastion": {
      "near": {
        "file": "sounds/gun_bastion_near.mp3",
        "start": 0.0,
        "slot": 1.48,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_bastion_far.mp3",
        "start": 0.0,
        "slot": 2.48,
        "count": 3
      }
    },
    "ak": {
      "near": {
        "file": "sounds/gun_ak_near.mp3",
        "start": 0.0,
        "slot": 1.38,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_ak_far.mp3",
        "start": 0.0,
        "slot": 2.38,
        "count": 3
      }
    },
    "m4": {
      "near": {
        "file": "sounds/gun_m4_near.mp3",
        "start": 0.0,
        "slot": 1.38,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_m4_far.mp3",
        "start": 0.0,
        "slot": 2.38,
        "count": 3
      }
    },
    "falcon": {
      "near": {
        "file": "sounds/gun_falcon_near.mp3",
        "start": 0.0,
        "slot": 1.38,
        "count": 5
      },
      "far": {
        "file": "sounds/gun_falcon_far.mp3",
        "start": 0.0,
        "slot": 2.38,
        "count": 3
      }
    },
    "marksman": {
      "near": {
        "file": "sounds/gun_marksman_near.mp3",
        "start": 0.0,
        "slot": 1.62,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_marksman_far.mp3",
        "start": 0.0,
        "slot": 2.62,
        "count": 3
      }
    },
    "awm": {
      "near": {
        "file": "sounds/gun_awm_near.mp3",
        "start": 0.0,
        "slot": 2.42,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_awm_far.mp3",
        "start": 0.0,
        "slot": 3.42,
        "count": 3
      }
    },
    "scout": {
      "near": {
        "file": "sounds/gun_scout_near.mp3",
        "start": 0.0,
        "slot": 2.42,
        "count": 4
      },
      "far": {
        "file": "sounds/gun_scout_far.mp3",
        "start": 0.0,
        "slot": 3.42,
        "count": 3
      }
    }
  },
  "clips": {
    "airlock": {
      "file": "sounds/fx_controls.mp3",
      "start": 11.34,
      "slot": 1.92,
      "count": 1
    },
    "alarm": {
      "file": "sounds/fx_world.mp3",
      "start": 41.48,
      "slot": 3.62,
      "count": 1
    },
    "arm_cut": {
      "file": "sounds/fx_shift.mp3",
      "start": 49.4,
      "slot": 2.42,
      "count": 1
    },
    "arm_hit": {
      "file": "sounds/fx_shift.mp3",
      "start": 45.96,
      "slot": 1.72,
      "count": 2
    },
    "arm_rise": {
      "file": "sounds/fx_shift.mp3",
      "start": 43.34,
      "slot": 2.62,
      "count": 1
    },
    "armed": {
      "file": "sounds/fx_world.mp3",
      "start": 32.2,
      "slot": 1.3,
      "count": 1
    },
    "assist": {
      "file": "sounds/fx_ui.mp3",
      "start": 7.18,
      "slot": 0.52,
      "count": 1
    },
    "beep": {
      "file": "sounds/fx_world.mp3",
      "start": 27.86,
      "slot": 0.5,
      "count": 1
    },
    "beep_urgent": {
      "file": "sounds/fx_world.mp3",
      "start": 28.36,
      "slot": 0.48,
      "count": 1
    },
    "bodyfall": {
      "file": "sounds/fx_creature.mp3",
      "start": 22.3,
      "slot": 0.78,
      "count": 3
    },
    "bolt": {
      "file": "sounds/fx_weapon.mp3",
      "start": 12.86,
      "slot": 0.84,
      "count": 1
    },
    "bolt_warn": {
      "file": "sounds/fx_shift.mp3",
      "start": 60.5,
      "slot": 1.62,
      "count": 1
    },
    "bomb_explosion": {
      "file": "sounds/fx_world.mp3",
      "start": 10.86,
      "slot": 6.52,
      "count": 1
    },
    "boss_cue": {
      "file": "sounds/fx_shift.mp3",
      "start": 77.52,
      "slot": 3.02,
      "count": 1
    },
    "boss_roar": {
      "file": "sounds/fx_shift.mp3",
      "start": 51.82,
      "slot": 2.02,
      "count": 2
    },
    "bounce": {
      "file": "sounds/fx_impact.mp3",
      "start": 46.28,
      "slot": 0.38,
      "count": 4
    },
    "breaker_off": {
      "file": "sounds/fx_controls.mp3",
      "start": 13.26,
      "slot": 1.72,
      "count": 1
    },
    "breaker_on": {
      "file": "sounds/fx_controls.mp3",
      "start": 14.98,
      "slot": 1.72,
      "count": 1
    },
    "bridge_creak": {
      "file": "sounds/fx_event.mp3",
      "start": 9.24,
      "slot": 2.42,
      "count": 3
    },
    "bridge_fall": {
      "file": "sounds/fx_event.mp3",
      "start": 16.5,
      "slot": 6.22,
      "count": 1
    },
    "buy": {
      "file": "sounds/fx_ui.mp3",
      "start": 10.28,
      "slot": 0.48,
      "count": 1
    },
    "cable_snap": {
      "file": "sounds/fx_event.mp3",
      "start": 22.72,
      "slot": 1.14,
      "count": 2
    },
    "cards": {
      "file": "sounds/fx_shift.mp3",
      "start": 66.28,
      "slot": 1.22,
      "count": 1
    },
    "carousel_loop": {
      "file": "sounds/fx_event.mp3",
      "start": 51.52,
      "slot": 19.18,
      "count": 1,
      "loop": 18.94735
    },
    "case_drop": {
      "file": "sounds/fx_case.mp3",
      "start": 0.0,
      "slot": 1.14,
      "count": 1
    },
    "case_find": {
      "file": "sounds/fx_case.mp3",
      "start": 6.48,
      "slot": 3.0,
      "count": 5
    },
    "case_lid": {
      "file": "sounds/fx_case.mp3",
      "start": 5.0,
      "slot": 1.48,
      "count": 1
    },
    "case_lock": {
      "file": "sounds/fx_case.mp3",
      "start": 4.08,
      "slot": 0.92,
      "count": 1
    },
    "case_tick": {
      "file": "sounds/fx_case.mp3",
      "start": 1.14,
      "slot": 0.98,
      "count": 3
    },
    "casing": {
      "file": "sounds/fx_weapon.mp3",
      "start": 26.1199,
      "slot": 1.42,
      "count": 6
    },
    "casing_rifle": {
      "file": "sounds/fx_weapon.mp3",
      "start": 34.6399,
      "slot": 1.82,
      "count": 4
    },
    "casing_shell": {
      "file": "sounds/fx_weapon.mp3",
      "start": 41.9199,
      "slot": 1.98,
      "count": 2
    },
    "cf_act": {
      "file": "sounds/fx_curfew.mp3",
      "start": 81.06,
      "slot": 1.92,
      "count": 1
    },
    "cf_arrive": {
      "file": "sounds/fx_curfew.mp3",
      "start": 14.84,
      "slot": 9.62,
      "count": 1
    },
    "cf_box": {
      "file": "sounds/fx_curfew.mp3",
      "start": 58.54,
      "slot": 10.42,
      "count": 1
    },
    "cf_clank": {
      "file": "sounds/fx_curfew.mp3",
      "start": 46.56,
      "slot": 0.64,
      "count": 2
    },
    "cf_drill": {
      "file": "sounds/fx_curfew.mp3",
      "start": 0.0,
      "slot": 0.64,
      "count": 4
    },
    "cf_find0": {
      "file": "sounds/fx_curfew.mp3",
      "start": 34.4,
      "slot": 0.78,
      "count": 1
    },
    "cf_find1": {
      "file": "sounds/fx_curfew.mp3",
      "start": 35.18,
      "slot": 1.02,
      "count": 1
    },
    "cf_find2": {
      "file": "sounds/fx_curfew.mp3",
      "start": 36.2,
      "slot": 1.52,
      "count": 1
    },
    "cf_find3": {
      "file": "sounds/fx_curfew.mp3",
      "start": 37.72,
      "slot": 2.32,
      "count": 1
    },
    "cf_find4": {
      "file": "sounds/fx_curfew.mp3",
      "start": 40.04,
      "slot": 3.42,
      "count": 1
    },
    "cf_horn": {
      "file": "sounds/fx_curfew.mp3",
      "start": 10.62,
      "slot": 4.22,
      "count": 1
    },
    "cf_leave": {
      "file": "sounds/fx_curfew.mp3",
      "start": 24.46,
      "slot": 8.02,
      "count": 1
    },
    "cf_light": {
      "file": "sounds/fx_curfew.mp3",
      "start": 32.48,
      "slot": 0.34,
      "count": 2
    },
    "cf_loot": {
      "file": "sounds/fx_curfew.mp3",
      "start": 33.16,
      "slot": 0.62,
      "count": 2
    },
    "cf_perfect": {
      "file": "sounds/fx_curfew.mp3",
      "start": 43.46,
      "slot": 0.62,
      "count": 5
    },
    "cf_power": {
      "file": "sounds/fx_curfew.mp3",
      "start": 6.4,
      "slot": 4.22,
      "count": 1
    },
    "cf_restore": {
      "file": "sounds/fx_curfew.mp3",
      "start": 54.0,
      "slot": 2.62,
      "count": 1
    },
    "cf_rise": {
      "file": "sounds/fx_curfew.mp3",
      "start": 82.98,
      "slot": 1.92,
      "count": 1
    },
    "cf_scream": {
      "file": "sounds/fx_curfew.mp3",
      "start": 77.22,
      "slot": 1.92,
      "count": 2
    },
    "cf_secret": {
      "file": "sounds/fx_curfew.mp3",
      "start": 47.84,
      "slot": 2.12,
      "count": 1
    },
    "cf_siren": {
      "file": "sounds/fx_curfew.mp3",
      "start": 51.98,
      "slot": 2.02,
      "count": 1
    },
    "cf_sonar": {
      "file": "sounds/fx_curfew.mp3",
      "start": 72.58,
      "slot": 2.02,
      "count": 1
    },
    "cf_stim": {
      "file": "sounds/fx_curfew.mp3",
      "start": 68.96,
      "slot": 3.62,
      "count": 1
    },
    "cf_thermite": {
      "file": "sounds/fx_curfew.mp3",
      "start": 74.6,
      "slot": 2.62,
      "count": 1
    },
    "cf_thud": {
      "file": "sounds/fx_curfew.mp3",
      "start": 49.96,
      "slot": 2.02,
      "count": 1
    },
    "cf_tube": {
      "file": "sounds/fx_curfew.mp3",
      "start": 56.62,
      "slot": 1.92,
      "count": 1
    },
    "cf_vault": {
      "file": "sounds/fx_curfew.mp3",
      "start": 2.56,
      "slot": 1.92,
      "count": 2
    },
    "click": {
      "file": "sounds/fx_ui.mp3",
      "start": 9.72,
      "slot": 0.18,
      "count": 1
    },
    "climb": {
      "file": "sounds/fx_shift.mp3",
      "start": 64.48,
      "slot": 0.72,
      "count": 2
    },
    "container_fall": {
      "file": "sounds/fx_event.mp3",
      "start": 25.0,
      "slot": 3.62,
      "count": 1
    },
    "defuse": {
      "file": "sounds/fx_world.mp3",
      "start": 34.86,
      "slot": 1.12,
      "count": 1
    },
    "defused": {
      "file": "sounds/fx_world.mp3",
      "start": 35.98,
      "slot": 1.4,
      "count": 1
    },
    "dirt": {
      "file": "sounds/fx_impact.mp3",
      "start": 32.76,
      "slot": 0.58,
      "count": 5
    },
    "door": {
      "file": "sounds/fx_world.mp3",
      "start": 38.06,
      "slot": 3.42,
      "count": 1
    },
    "draw": {
      "file": "sounds/fx_weapon.mp3",
      "start": 14.44,
      "slot": 1.18,
      "count": 2
    },
    "drone_shot": {
      "file": "sounds/fx_shift.mp3",
      "start": 65.92,
      "slot": 0.18,
      "count": 2
    },
    "dry": {
      "file": "sounds/fx_weapon.mp3",
      "start": 13.7,
      "slot": 0.74,
      "count": 1
    },
    "error": {
      "file": "sounds/fx_ui.mp3",
      "start": 9.9,
      "slot": 0.38,
      "count": 1
    },
    "explosion": {
      "file": "sounds/fx_world.mp3",
      "start": 0.0,
      "slot": 3.62,
      "count": 3
    },
    "fire_out": {
      "file": "sounds/fx_world.mp3",
      "start": 25.94,
      "slot": 1.92,
      "count": 1
    },
    "fire_ring": {
      "file": "sounds/fx_shift.mp3",
      "start": 63.26,
      "slot": 1.22,
      "count": 1
    },
    "flare_loop": {
      "file": "sounds/fx_shift.mp3",
      "start": 18.44,
      "slot": 5.22,
      "count": 1,
      "loop": 5.0
    },
    "flashbang": {
      "file": "sounds/fx_world.mp3",
      "start": 17.38,
      "slot": 1.62,
      "count": 1
    },
    "flesh": {
      "file": "sounds/fx_impact.mp3",
      "start": 37.58,
      "slot": 0.4,
      "count": 5
    },
    "flyby": {
      "file": "sounds/fx_impact.mp3",
      "start": 44.08,
      "slot": 0.44,
      "count": 5
    },
    "gate_burst": {
      "file": "sounds/fx_event.mp3",
      "start": 28.62,
      "slot": 3.22,
      "count": 1
    },
    "gate_move": {
      "file": "sounds/fx_controls.mp3",
      "start": 0.0,
      "slot": 1.72,
      "count": 1
    },
    "gate_shut": {
      "file": "sounds/fx_controls.mp3",
      "start": 1.72,
      "slot": 1.28,
      "count": 2
    },
    "gear": {
      "file": "sounds/fx_weapon.mp3",
      "start": 45.8799,
      "slot": 1.18,
      "count": 6
    },
    "glass": {
      "file": "sounds/fx_impact.mp3",
      "start": 12.18,
      "slot": 0.98,
      "count": 4
    },
    "glass_break": {
      "file": "sounds/fx_impact.mp3",
      "start": 17.86,
      "slot": 2.62,
      "count": 5
    },
    "glass_crack": {
      "file": "sounds/fx_impact.mp3",
      "start": 16.1,
      "slot": 0.44,
      "count": 4
    },
    "glass_step": {
      "file": "sounds/fx_impact.mp3",
      "start": 30.96,
      "slot": 0.36,
      "count": 5
    },
    "growl": {
      "file": "sounds/fx_creature.mp3",
      "start": 0.0,
      "slot": 1.92,
      "count": 5
    },
    "growl_heavy": {
      "file": "sounds/fx_creature.mp3",
      "start": 9.6,
      "slot": 2.24,
      "count": 3
    },
    "gust": {
      "file": "sounds/fx_event.mp3",
      "start": 38.78,
      "slot": 8.52,
      "count": 1
    },
    "headshot": {
      "file": "sounds/fx_ui.mp3",
      "start": 0.72,
      "slot": 0.52,
      "count": 3
    },
    "heartbeat": {
      "file": "sounds/fx_ui.mp3",
      "start": 8.84,
      "slot": 0.78,
      "count": 1
    },
    "heli_loop": {
      "file": "sounds/fx_shift.mp3",
      "start": 12.22,
      "slot": 6.22,
      "count": 1,
      "loop": 6.0
    },
    "hit": {
      "file": "sounds/fx_ui.mp3",
      "start": 0.0,
      "slot": 0.18,
      "count": 4
    },
    "hover": {
      "file": "sounds/fx_ui.mp3",
      "start": 9.62,
      "slot": 0.1,
      "count": 1
    },
    "hurt": {
      "file": "sounds/fx_ui.mp3",
      "start": 7.7,
      "slot": 0.38,
      "count": 3
    },
    "ice_burst": {
      "file": "sounds/fx_event.mp3",
      "start": 34.3,
      "slot": 2.24,
      "count": 2
    },
    "ice_crack": {
      "file": "sounds/fx_event.mp3",
      "start": 31.84,
      "slot": 0.82,
      "count": 3
    },
    "ignite": {
      "file": "sounds/fx_world.mp3",
      "start": 23.52,
      "slot": 2.42,
      "count": 1
    },
    "jungle_call": {
      "file": "sounds/fx_garden.mp3",
      "start": 46.5,
      "slot": 3.48,
      "count": 7
    },
    "jungle_loop": {
      "file": "sounds/fx_garden.mp3",
      "start": 28.28,
      "slot": 18.22,
      "count": 1,
      "loop": 18.0
    },
    "kill": {
      "file": "sounds/fx_ui.mp3",
      "start": 2.28,
      "slot": 0.98,
      "count": 5
    },
    "knife_draw": {
      "file": "sounds/fx_weapon.mp3",
      "start": 16.7999,
      "slot": 1.18,
      "count": 1
    },
    "knife_hit": {
      "file": "sounds/fx_weapon.mp3",
      "start": 22.7799,
      "slot": 0.54,
      "count": 3
    },
    "knife_swing": {
      "file": "sounds/fx_weapon.mp3",
      "start": 17.9799,
      "slot": 1.2,
      "count": 4
    },
    "last_second": {
      "file": "sounds/fx_world.mp3",
      "start": 33.5,
      "slot": 1.36,
      "count": 1
    },
    "maglev_loop": {
      "file": "sounds/fx_garden.mp3",
      "start": 12.84,
      "slot": 4.22,
      "count": 1,
      "loop": 4.0
    },
    "metal": {
      "file": "sounds/fx_impact.mp3",
      "start": 5.68,
      "slot": 0.78,
      "count": 5
    },
    "mist": {
      "file": "sounds/fx_garden.mp3",
      "start": 0.0,
      "slot": 6.42,
      "count": 2
    },
    "pick": {
      "file": "sounds/fx_shift.mp3",
      "start": 67.5,
      "slot": 1.72,
      "count": 3
    },
    "pickup": {
      "file": "sounds/fx_world.mp3",
      "start": 37.38,
      "slot": 0.68,
      "count": 1
    },
    "pin": {
      "file": "sounds/fx_weapon.mp3",
      "start": 24.3999,
      "slot": 0.64,
      "count": 1
    },
    "pistol_in": {
      "file": "sounds/fx_weapon.mp3",
      "start": 6.74,
      "slot": 0.4,
      "count": 1
    },
    "pistol_out": {
      "file": "sounds/fx_weapon.mp3",
      "start": 5.52,
      "slot": 1.22,
      "count": 1
    },
    "pistol_slide": {
      "file": "sounds/fx_weapon.mp3",
      "start": 7.14,
      "slot": 0.48,
      "count": 1
    },
    "plant_key": {
      "file": "sounds/fx_world.mp3",
      "start": 28.84,
      "slot": 0.48,
      "count": 7
    },
    "rack": {
      "file": "sounds/fx_weapon.mp3",
      "start": 12.18,
      "slot": 0.68,
      "count": 1
    },
    "rail_loop": {
      "file": "sounds/fx_event.mp3",
      "start": 47.3,
      "slot": 4.22,
      "count": 1,
      "loop": 4.0
    },
    "raise": {
      "file": "sounds/fx_shift.mp3",
      "start": 81.56,
      "slot": 1.42,
      "count": 1
    },
    "ready": {
      "file": "sounds/fx_ui.mp3",
      "start": 12.28,
      "slot": 1.14,
      "count": 1
    },
    "ricochet": {
      "file": "sounds/fx_impact.mp3",
      "start": 39.58,
      "slot": 1.5,
      "count": 3
    },
    "rifle_bolt": {
      "file": "sounds/fx_weapon.mp3",
      "start": 4.76,
      "slot": 0.76,
      "count": 1
    },
    "rifle_in": {
      "file": "sounds/fx_weapon.mp3",
      "start": 2.4,
      "slot": 1.18,
      "count": 2
    },
    "rifle_out": {
      "file": "sounds/fx_weapon.mp3",
      "start": 0.0,
      "slot": 1.2,
      "count": 2
    },
    "roll_move": {
      "file": "sounds/fx_controls.mp3",
      "start": 5.72,
      "slot": 2.24,
      "count": 1
    },
    "roll_shut": {
      "file": "sounds/fx_controls.mp3",
      "start": 7.96,
      "slot": 1.22,
      "count": 1
    },
    "round": {
      "file": "sounds/fx_ui.mp3",
      "start": 10.76,
      "slot": 1.52,
      "count": 1
    },
    "sea_loop": {
      "file": "sounds/fx_hub.mp3",
      "start": 0.0,
      "slot": 15.22,
      "count": 1,
      "loop": 15.0
    },
    "shell": {
      "file": "sounds/fx_weapon.mp3",
      "start": 7.62,
      "slot": 1.14,
      "count": 4
    },
    "shift_clear": {
      "file": "sounds/fx_shift.mp3",
      "start": 75.28,
      "slot": 2.24,
      "count": 1
    },
    "shift_horn": {
      "file": "sounds/fx_shift.mp3",
      "start": 72.66,
      "slot": 2.62,
      "count": 1
    },
    "smoke": {
      "file": "sounds/fx_world.mp3",
      "start": 19.0,
      "slot": 4.52,
      "count": 1
    },
    "snow": {
      "file": "sounds/fx_impact.mp3",
      "start": 35.66,
      "slot": 0.48,
      "count": 4
    },
    "spit": {
      "file": "sounds/fx_shift.mp3",
      "start": 55.86,
      "slot": 0.52,
      "count": 2
    },
    "splash": {
      "file": "sounds/fx_hub.mp3",
      "start": 15.22,
      "slot": 1.92,
      "count": 3
    },
    "splat": {
      "file": "sounds/fx_shift.mp3",
      "start": 56.9,
      "slot": 1.02,
      "count": 2
    },
    "steam_whistle": {
      "file": "sounds/fx_event.mp3",
      "start": 0.0,
      "slot": 4.62,
      "count": 2
    },
    "stone": {
      "file": "sounds/fx_impact.mp3",
      "start": 0.0,
      "slot": 0.64,
      "count": 5
    },
    "storm_loop": {
      "file": "sounds/fx_shift.mp3",
      "start": 0.0,
      "slot": 12.22,
      "count": 1,
      "loop": 12.0
    },
    "switch": {
      "file": "sounds/fx_controls.mp3",
      "start": 4.28,
      "slot": 0.72,
      "count": 2
    },
    "task_cue": {
      "file": "sounds/fx_shift.mp3",
      "start": 80.54,
      "slot": 1.02,
      "count": 1
    },
    "throw": {
      "file": "sounds/fx_weapon.mp3",
      "start": 25.0399,
      "slot": 1.08,
      "count": 1
    },
    "thunder_far": {
      "file": "sounds/fx_shift.mp3",
      "start": 32.1,
      "slot": 5.62,
      "count": 2
    },
    "thunder_near": {
      "file": "sounds/fx_shift.mp3",
      "start": 23.66,
      "slot": 4.22,
      "count": 2
    },
    "tile": {
      "file": "sounds/fx_impact.mp3",
      "start": 3.2,
      "slot": 0.62,
      "count": 4
    },
    "veil": {
      "file": "sounds/fx_controls.mp3",
      "start": 9.18,
      "slot": 1.08,
      "count": 2
    },
    "water_loop": {
      "file": "sounds/fx_garden.mp3",
      "start": 17.06,
      "slot": 11.22,
      "count": 1,
      "loop": 11.0
    },
    "wave_ring": {
      "file": "sounds/fx_shift.mp3",
      "start": 62.12,
      "slot": 1.14,
      "count": 1
    },
    "wood": {
      "file": "sounds/fx_impact.mp3",
      "start": 9.58,
      "slot": 0.52,
      "count": 5
    },
    "zap": {
      "file": "sounds/fx_shift.mp3",
      "start": 58.94,
      "slot": 0.52,
      "count": 3
    },
    "zattack": {
      "file": "sounds/fx_creature.mp3",
      "start": 16.32,
      "slot": 0.78,
      "count": 3
    },
    "zdie": {
      "file": "sounds/fx_creature.mp3",
      "start": 18.66,
      "slot": 1.82,
      "count": 2
    }
  },
  "steps": {
    "dirt": {
      "file": "sounds/step_dirt.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    },
    "metal": {
      "file": "sounds/step_metal.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    },
    "snow": {
      "file": "sounds/step_snow.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    },
    "stone": {
      "file": "sounds/step_stone.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    },
    "tile": {
      "file": "sounds/step_tile.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    },
    "wood": {
      "file": "sounds/step_wood.mp3",
      "start": 0.0,
      "slot": 0.38,
      "count": 8
    }
  }
};
