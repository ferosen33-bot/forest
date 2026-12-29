import * as THREE from 'three';

/** Farbe der Umrisse: Mensch, Infizierter */
const TINT = { man: new THREE.Color(1, 0.2, 0.16), infected: new THREE.Color(0.42, 1, 0.16) };
export type XrayKind = keyof typeof TINT;

const outline = (tint: THREE.Color) =>
  new THREE.ShaderMaterial({
    uniforms: { tint: { value: tint }, on: { value: 0 } },
    vertexShader: /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
out vec3 vN;
out vec3 vP;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vN = transformedNormal;
  vP = mvPosition.xyz;
}`,
    fragmentShader: /* glsl */ `
in vec3 vN;
in vec3 vP;
uniform vec3 tint;
uniform float on;
void main() {
  // heller Rand, dünne Mitte: wie ein Wärmebild durch die Wand
  float rim = 1.0 - abs( dot( normalize( vN ), normalize( vP ) ) );
  float k = 0.1 + 0.95 * rim * rim;
  gl_FragColor = vec4( ( tint + 0.35 * rim * rim * rim ) * k * on, 1.0 );
}`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
  });

interface Ghost {
  body: THREE.SkinnedMesh;
  src: THREE.SkinnedMesh;
  used: boolean;
}

/**
 * Figuren durch Wände sehen (Sonar und Schrei in der SPERRSTUNDE). Gezeichnet wird erst nach dem fertigen Bild und nur
 * während die Fähigkeit wirkt; Körper und Haltung kommen direkt von der Spielfigur.
 */
export class Xray {
  private readonly scene = new THREE.Scene();
  private readonly mats = { man: outline(TINT.man), infected: outline(TINT.infected) };
  private readonly ghosts = new Map<THREE.SkinnedMesh, Ghost>();
  /** Erst nur die Tiefe: So leuchtet je Bildpunkt nur die vorderste Fläche, und die Umrisse bleiben sauber */
  private readonly front = new THREE.MeshBasicMaterial({ colorWrite: false });
  private level = 0;

  constructor() {
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** Im laufenden Bild sichtbare Umrisse */
  set(list: readonly { mesh: THREE.SkinnedMesh; kind: XrayKind }[], dt: number) {
    this.level = list.length ? Math.min(1, this.level + dt * 5) : 0;
    for (const m of Object.values(this.mats)) m.uniforms.on.value = this.level;
    for (const g of this.ghosts.values()) g.used = false;
    for (const { mesh, kind } of list) {
      let g = this.ghosts.get(mesh);
      if (!g) {
        const body = new THREE.SkinnedMesh(mesh.geometry, this.mats[kind]);
        body.frustumCulled = false;
        this.ghosts.set(mesh, (g = { body, src: mesh, used: true }));
        this.scene.add(body);
      }
      g.used = true;
      g.body.geometry = mesh.geometry;
      g.body.material = this.mats[kind];
      g.body.skeleton = mesh.skeleton;
      g.body.bindMatrix.copy(mesh.bindMatrix);
      g.body.bindMatrixInverse.copy(mesh.bindMatrixInverse);
      g.body.matrixWorld.copy(mesh.matrixWorld);
    }
    for (const [k, g] of this.ghosts)
      if (!g.used) {
        this.scene.remove(g.body);
        this.ghosts.delete(k);
      }
  }

  /** Über das fertige Bild zeichnen */
  draw(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (!this.ghosts.size) return;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    this.scene.overrideMaterial = this.front;
    renderer.render(this.scene, camera);
    this.scene.overrideMaterial = null;
    renderer.render(this.scene, camera);
    renderer.autoClear = auto;
  }

  dispose() {
    this.scene.clear();
    this.ghosts.clear();
    for (const m of [...Object.values(this.mats), this.front]) m.dispose();
  }
}
