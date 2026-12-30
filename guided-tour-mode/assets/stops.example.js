// stops.example.js - an example list of stops, written for the synthetic village that the threejs-world-runtime
// skill generates (scripts/sample_world.py). Copy it, keep the shape, replace the places and every sentence.
//
// What to keep from it:
//   - places are found in the world data by kind or name, never by a coordinate typed here: data moves when
//     the world is rebuilt, and a stop left behind frames an empty lawn;
//   - the tour opens on an establishing shot without caption, then goes from large to small;
//   - a large subject gives its size as `radius` (rays start outside its walls); a small one built as its own
//     object is passed as `ignore` (it must not count as its own obstacle);
//   - `prefer` says the side you would like; the camera leaves it only as far as it must to see the subject.
import * as THREE from 'three';

export function tourStops(world, scene) {
  const y = (x, z) => world.heightAt(x, z), poi = (kind) => world.pois.find((p) => p.kind === kind);
  const stops = [];
  const village = poi('place:village');
  // 1. an establishing shot, no caption: where we are before what we look at
  if (village) stops.push({ at: [village.x, y(village.x, village.z) + 4, village.z], place: world.meta.name, distance: 150, height: 75, sweep: 0.35, duration: 5 });

  // 2. a large subject: the chapel, seen whole
  const chapel = world.buildings.find((b) => b.type === 'church');
  if (chapel) {
    const cx = chapel.p.reduce((s, q) => s + q[0], 0) / chapel.p.length, cz = chapel.p.reduce((s, q) => s + q[1], 0) / chapel.p.length;
    const size = Math.max(...chapel.p.map((q) => Math.hypot(q[0] - cx, q[1] - cz)));
    stops.push({ at: [cx, chapel.g + chapel.ridge * 0.5, cz], radius: size + 1, distance: size * 3.2, height: chapel.ridge * 0.9,
      place: 'Upper street', title: chapel.name, text: 'The largest roof of the village. A neutral sentence stands here: one fact, then one thing to look at.' });
  }

  // 3. a small subject, close: a fountain that the starter does not model, so it is built here
  const f = poi('amenity:fountain');
  if (f) {
    const g = new THREE.Group(), stone = new THREE.MeshStandardMaterial({ color: '#8f8a7d', roughness: 0.9 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.5, 20), stone), post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.3, 10), stone);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.04, 20), new THREE.MeshStandardMaterial({ color: '#4f8f8c', roughness: 0.15 }));
    basin.position.y = 0.25; post.position.y = 0.65; water.position.y = 0.5;
    for (const m of [basin, post, water]) { m.castShadow = m.receiveShadow = true; g.add(m); }
    g.position.set(f.x, y(f.x, f.z), f.z); g.name = 'fountain'; scene.add(g);
    stops.push({ at: [f.x, y(f.x, f.z) + 0.6, f.z], ignore: g, distance: 5, exposure: 1.25,
      place: 'Village green', title: f.name, text: 'A close-up. The camera chose the side where no tree and no wall stands in front.' });
  }

  // 4. a subject among trees: the case that goes wrong without ray casting
  const wood = world.areas.find((a) => a.kind === 'wood');
  if (wood) {
    // a tree-ringed spot: the tree trunk nearest to the wood's centre gets a marker stone at its foot
    const cx = wood.p.reduce((s, q) => s + q[0], 0) / wood.p.length, cz = wood.p.reduce((s, q) => s + q[1], 0) / wood.p.length;
    let best = null, bd = 1e9;
    for (let i = 0; i < world.trees.length; i += 8) { const d = Math.hypot(world.trees[i] - cx, world.trees[i + 1] - cz); if (d < bd && world.inPlay(world.trees[i], world.trees[i + 1], 20)) { bd = d; best = i; } }
    if (best != null) {
      const x = world.trees[best] + 1.6, z = world.trees[best + 1] + 0.8;
      const stone = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.3), new THREE.MeshStandardMaterial({ color: '#c9c2ae', roughness: 0.8 }));
      stone.position.set(x, y(x, z) + 0.5, z); stone.castShadow = true; stone.name = 'marker'; scene.add(stone);
      stops.push({ at: [x, y(x, z) + 0.6, z], ignore: stone, distance: 7, exposure: 1.4, prefer: Math.atan2(-1.6, -0.8),     // the side we would like is the one the tree stands on
        place: wood.name, title: 'The marker stone', text: 'Trees stand all around. Twenty angles are tried; the camera takes the one with a clear line.' });
    }
  }
  return stops;
}

export const tourClosing = (world) => ({
  lines: ['Thank you for watching.', 'This village exists nowhere: it is a sample.'],
  credits: ['Sample data · ' + world.meta.sources.map((s) => s.attribution).join(' · ')],
});
