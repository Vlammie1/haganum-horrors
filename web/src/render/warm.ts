import * as THREE from "three";
import type { Visibility } from "../engine/visibility";
import type { PostChain } from "./post";

/**
 * Shaders klaarzetten, bij het laden en na een andere kwaliteit (src/render/apply_quality.ts).
 *
 * 1. compileAsync voor het doel waar het spel echt in tekent (het 3D-beeld van de nabewerking).
 *    Naar het scherm maakt three.js andere shaders (met tonemapping en sRGB): die zouden voor niets
 *    gecompileerd worden, en het eerste beeld compileerde daarna alles nog eens, één voor één.
 * 2. Beelden met alles erop en eraan (dieptevoorpass, schaduwkaarten, nabewerking, beide stijlen),
 *    ook wat buiten beeld of verborgen is: ANGLE (D3D11) maakt de echte shader pas bij de eerste
 *    keer tekenen, en anders hapert het spel als je je omdraait, iets aangaat of je van stijl wisselt.
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, post: PostChain, vis: Visibility | null, onCompiled?: () => void): Promise<void> {
  try {
    renderer.setRenderTarget(post.scene);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
  } catch {
    /* oudere browsers: dan compileert het eerste beeld */
  }
  onCompiled?.();
  const visWas = vis?.enabled ?? false;
  if (vis) {
    vis.enabled = false;
    vis.update(camera.position);
  }
  // wat verborgen is (een gloed die later aangaat) even zichtbaar. Niet als er een licht in zit:
  // het aantal lichten hoort bij de shaders.
  const hasLight = (o: THREE.Object3D) => {
    let found = false;
    o.traverse((c) => (found ||= (c as THREE.Light).isLight === true));
    return found;
  };
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (!o.visible && !hasLight(o)) hidden.push(o);
  });
  for (const o of hidden) o.visible = true;
  const culled: THREE.Object3D[] = [];
  const batched: THREE.BatchedMesh[] = [];
  scene.traverse((o) => {
    if (o.frustumCulled) {
      o.frustumCulled = false;
      culled.push(o);
    }
    const b = o as THREE.BatchedMesh;
    if (b.isBatchedMesh && b.perObjectFrustumCulled) {
      b.perObjectFrustumCulled = false;
      batched.push(b);
    }
    const l = o as THREE.Light;
    if (l.isLight && l.castShadow && l.shadow) l.shadow.needsUpdate = true;
  });
  renderer.shadowMap.needsUpdate = true;
  post.warm(scene, camera);
  renderer.getContext().finish();
  for (const o of culled) o.frustumCulled = true;
  for (const b of batched) b.perObjectFrustumCulled = true;
  for (const o of hidden) o.visible = false;
  if (vis) vis.enabled = visWas;
}
