import * as THREE from 'three';

/**
 * Punktlichter nur dort berechnen, wo sie hinreichen.
 *
 * three.js rechnet jede Lampe der Szene für jeden Bildpunkt voll durch, auch wenn sie 80 m entfernt oder gerade aus ist
 * (Mündungsfeuer, Explosionen, Bombe stehen ständig bereit). Auf Dustfront sind das 26 Lampen, an einem Punkt kommen
 * davon meist null bis drei an. Außerhalb der Reichweite ist der Beitrag genau 0 (`getDistanceAttenuation`), das Bild
 * bleibt also gleich.
 */
const LOOP = /#pragma unroll_loop_start\s*for \( int i = 0; i < NUM_POINT_LIGHTS; i \+\+ \) \{[\s\S]*?#pragma unroll_loop_end/;

export function lightRangeChunk(chunk: string): string {
  const old = chunk.match(LOOP)?.[0];
  // three.js hat den Baustein umgebaut: lieber laut scheitern als still langsam bleiben
  if (!old) throw new Error('Lichtreichweite: Shader-Baustein lights_fragment_begin passt nicht mehr');
  return chunk.replace(
    old,
    /* glsl */ `#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	${old}
	#else
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		vec3 lampVec = pointLights[ i ].position - geometryPosition;
		float lampReach = pointLights[ i ].distance;
		if ( ( lampReach <= 0.0 || dot( lampVec, lampVec ) < lampReach * lampReach ) && pointLights[ i ].color != vec3( 0.0 ) ) {
			pointLight = pointLights[ i ];
			getPointLightInfo( pointLight, geometryPosition, directLight );
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
	#endif`,
  );
}

let patched = false;
export function installLightRange() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.lights_fragment_begin = lightRangeChunk(C.lights_fragment_begin);
}
