// Automatisch erzeugt von tools/assets/prepare_sounds.py – nicht von Hand bearbeiten.
export interface SoundSprite { file: string; slot: number; count: number }
export const SOUND_MANIFEST: {
  guns: Record<string, { near: SoundSprite; far: SoundSprite }>;
  clips: Record<string, SoundSprite>;
  steps: Record<string, SoundSprite>;
} = {
  "guns": {
    "p9": {
      "near": {
        "file": "sounds/gun_p9_near.mp3",
        "slot": 0.85,
        "count": 3
      },
      "far": {
        "file": "sounds/gun_p9_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "vector45": {
      "near": {
        "file": "sounds/gun_vector45_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_vector45_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "magnum": {
      "near": {
        "file": "sounds/gun_magnum_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_magnum_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "wasp": {
      "near": {
        "file": "sounds/gun_wasp_near.mp3",
        "slot": 0.85,
        "count": 3
      },
      "far": {
        "file": "sounds/gun_wasp_far.mp3",
        "slot": 1.5,
        "count": 3
      }
    },
    "mako": {
      "near": {
        "file": "sounds/gun_mako_near.mp3",
        "slot": 0.85,
        "count": 3
      },
      "far": {
        "file": "sounds/gun_mako_far.mp3",
        "slot": 1.5,
        "count": 3
      }
    },
    "breacher": {
      "near": {
        "file": "sounds/gun_breacher_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_breacher_far.mp3",
        "slot": 1.5,
        "count": 3
      }
    },
    "tempest": {
      "near": {
        "file": "sounds/gun_tempest_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_tempest_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "ak": {
      "near": {
        "file": "sounds/gun_ak_near.mp3",
        "slot": 0.85,
        "count": 3
      },
      "far": {
        "file": "sounds/gun_ak_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "m4": {
      "near": {
        "file": "sounds/gun_m4_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_m4_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "falcon": {
      "near": {
        "file": "sounds/gun_falcon_near.mp3",
        "slot": 0.85,
        "count": 3
      },
      "far": {
        "file": "sounds/gun_falcon_far.mp3",
        "slot": 1.5,
        "count": 3
      }
    },
    "marksman": {
      "near": {
        "file": "sounds/gun_marksman_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_marksman_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "awm": {
      "near": {
        "file": "sounds/gun_awm_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_awm_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    },
    "scout": {
      "near": {
        "file": "sounds/gun_scout_near.mp3",
        "slot": 0.85,
        "count": 2
      },
      "far": {
        "file": "sounds/gun_scout_far.mp3",
        "slot": 1.5,
        "count": 2
      }
    }
  },
  "clips": {
    "rifle_out": {
      "file": "sounds/fx_rifle_out.mp3",
      "slot": 0.7234013605442177,
      "count": 1
    },
    "rifle_in": {
      "file": "sounds/fx_rifle_in.mp3",
      "slot": 0.19773242630385487,
      "count": 1
    },
    "rifle_bolt": {
      "file": "sounds/fx_rifle_bolt.mp3",
      "slot": 0.5400453514739229,
      "count": 1
    },
    "pistol_out": {
      "file": "sounds/fx_pistol_out.mp3",
      "slot": 0.42306122448979594,
      "count": 1
    },
    "pistol_in": {
      "file": "sounds/fx_pistol_in.mp3",
      "slot": 0.5665986394557823,
      "count": 1
    },
    "shell": {
      "file": "sounds/fx_shell.mp3",
      "slot": 0.5498639455782313,
      "count": 1
    },
    "rack": {
      "file": "sounds/fx_rack.mp3",
      "slot": 0.5187755102040816,
      "count": 1
    },
    "bolt": {
      "file": "sounds/fx_bolt.mp3",
      "slot": 0.6900453514739229,
      "count": 1
    },
    "draw": {
      "file": "sounds/fx_draw.mp3",
      "slot": 0.6145804988662131,
      "count": 1
    },
    "dry": {
      "file": "sounds/fx_dry.mp3",
      "slot": 0.1635374149659864,
      "count": 1
    }
  },
  "steps": {
    "stone": {
      "file": "sounds/step_stone.mp3",
      "slot": 0.42,
      "count": 6
    },
    "dirt": {
      "file": "sounds/step_dirt.mp3",
      "slot": 0.42,
      "count": 6
    },
    "snow": {
      "file": "sounds/step_snow.mp3",
      "slot": 0.42,
      "count": 6
    },
    "metal": {
      "file": "sounds/step_metal.mp3",
      "slot": 0.42,
      "count": 6
    },
    "wood": {
      "file": "sounds/step_wood.mp3",
      "slot": 0.42,
      "count": 6
    }
  }
};
