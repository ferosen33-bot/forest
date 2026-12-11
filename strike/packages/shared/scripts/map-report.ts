import { MAPS, getMap, CollisionWorld, NavGrid, MOVEMENT } from '../src';
for (const info of MAPS) {
  const t0 = performance.now();
  const map = getMap(info.id);
  const world = new CollisionWorld(map);
  for (const d of map.dynamics) world.setEnabled(d.id, false);
  const nav = new NavGrid(map, world);
  const t1 = performance.now();
  const issues: string[] = [];
  const spawnNodes: Record<number, number[]> = { 1: [], 2: [] };
  for (const team of [1, 2] as const)
    for (const s of map.spawns[team]) {
      const sup = world.supportHeight(s.pos.x, s.pos.z, MOVEMENT.hullRadius, s.pos.y - 2, s.pos.y + 1);
      if (sup === -Infinity) issues.push(`spawn ${team} ohne Boden @${s.pos.x},${s.pos.z}`);
      if (world.hullOverlaps(s.pos.x, sup, s.pos.z, MOVEMENT.hullRadius, MOVEMENT.standHeight)) issues.push(`spawn ${team} in Geometrie @${s.pos.x},${s.pos.z}`);
      const n = nav.nearest({ ...s.pos, y: sup });
      if (n < 0) issues.push(`spawn ${team} ohne Navknoten`);
      spawnNodes[team].push(n);
    }
  for (const site of map.bombsites) {
    const nodes = nav.nodesInZone(site.zone);
    if (!nodes.length) issues.push(`Platz ${site.name} ohne Navknoten`);
    for (const team of [1, 2] as const) {
      const r = nav.reachable(spawnNodes[team][0]);
      if (!nodes.some((n) => r[n])) issues.push(`Platz ${site.name} von Team ${team} unerreichbar`);
    }
  }
  if (map.mode === 'bomb') {
    const r1 = nav.reachable(spawnNodes[1][0]);
    if (!r1[spawnNodes[2][0]]) issues.push('CT-Spawn von T unerreichbar');
  }
  if (map.ze) {
    const r = nav.reachable(spawnNodes[1][0]);
    for (const st of map.ze.stages) {
      const z = st.action.kind === 'evac' ? st.action.zone : st.trigger;
      if (!nav.nodesInZone(z).some((n) => r[n])) issues.push(`ZE-Abschnitt ${st.id} unerreichbar`);
    }
  }
  console.log(`${info.id.padEnd(14)} brushes=${map.brushes.length} ramps=${map.ramps.length} nav=${nav.size} build=${(t1 - t0).toFixed(0)}ms ${issues.length ? 'PROBLEME: ' + issues.join('; ') : 'OK'}`);
}
