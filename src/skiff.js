// The skiff the player and rivals fly. Grey-box version: replaced by the Blender model later.
// Local axes: -Z is forward, +Y up.
import * as THREE from 'three';

export function makeSkiff(color) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const hullMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.3 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.6, metalness: 0.5 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 4.6), hullMat);
  hull.position.y = 0.1;
  body.add(hull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.2, 4), hullMat);
  nose.rotation.x = -Math.PI / 2; nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 0.1, -3.3); nose.scale.y = 1; nose.scale.z = 0.45;
  body.add(nose);
  for (const sx of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 2.6), darkMat);
    pod.position.set(sx * 1.25, 0, 1.0);
    body.add(pod);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), new THREE.MeshBasicMaterial({ color: 0x7fe9ff }));
    glow.position.set(sx * 1.25, 0, 2.31);
    body.add(glow);
  }
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 1.2), hullMat);
  fin.position.set(0, 0.7, 1.6);
  body.add(fin);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData.body = body;
  return g;
}
