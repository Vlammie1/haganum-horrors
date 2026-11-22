import * as THREE from "three";

/**
 * Nabewerking op een plat scherm (in VR rendert three.js direct naar de bril).
 * Eén scène-render naar een HDR-doel, een goedkope bloom (dual filter, op lage resolutie)
 * en één eindpass met tonemapping (AgX), de enge stijl (grove pixels, dithering, VHS),
 * de examenbril (zwart-wit), vignet en korrel.
 */
const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 pick(vec2 uv) {
	vec3 c = texture2D(tSrc, uv).rgb;
	if (uThreshold > 0.0) c = max(c - uThreshold, 0.0);
	return c;
}
void main() {
	vec3 c = pick(vUv) * 4.0;
	c += pick(vUv + uTexel * vec2(-1.0, -1.0));
	c += pick(vUv + uTexel * vec2(1.0, -1.0));
	c += pick(vUv + uTexel * vec2(-1.0, 1.0));
	c += pick(vUv + uTexel * vec2(1.0, 1.0));
	gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
	vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 2.0;
	c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 2.0;
	gl_FragColor = vec4(c / 12.0, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uScary;
uniform vec2 uPixelRes;
uniform float uLevels;
uniform float uTime;
uniform float uBw;
uniform float uVignette;
uniform float uGrain;
uniform float uBlack;
uniform float uExhaust;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bayer4(vec2 p) {
	int x = int(mod(p.x, 4.0));
	int y = int(mod(p.y, 4.0));
	int i = x + y * 4;
	float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
	return m[i] / 16.0 - 0.5;
}
// AgXToneMapping komt uit three.js zelf (renderer.toneMapping = AgX)
vec3 toSrgb(vec3 c) {
	return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
	vec2 uv = vUv;
	vec3 col;
	if (uScary > 0.5) {
		float line = floor(uv.y * uPixelRes.y);
		float burst = step(0.94, hash(vec2(floor(uTime * 3.0), 7.1)));
		float jitter = (hash(vec2(line, floor(uTime * 15.0))) - 0.5) * 0.004 * burst;
		float bandPos = fract(uTime * 0.045);
		float band = smoothstep(0.03, 0.0, abs(uv.y - bandPos));
		uv.x += jitter + band * (hash(vec2(line, uTime)) - 0.5) * 0.006;
		vec2 puv = (floor(uv * uPixelRes) + 0.5) / uPixelRes;
		float ca = 0.0007 + 0.0015 * burst;
		col.r = texture2D(tScene, puv + vec2(ca, 0.0)).r;
		col.g = texture2D(tScene, puv).g;
		col.b = texture2D(tScene, puv - vec2(ca, 0.0)).b;
		col += texture2D(tBloom, puv).rgb * uBloom;
		col = toSrgb(AgXToneMapping(col));
		col = floor(col * uLevels + bayer4(floor(uv * uPixelRes)) + 0.5) / uLevels;
		col *= 0.93 + 0.07 * sin(uv.y * uPixelRes.y * 6.2831);
		col += band * 0.03;
	} else {
		col = texture2D(tScene, uv).rgb + texture2D(tBloom, uv).rgb * uBloom;
		col = toSrgb(AgXToneMapping(col));
	}
	float l = dot(col, vec3(0.299, 0.587, 0.114));
	col = mix(col, vec3(l), uBw);
	col += (hash(vUv * 731.0 + fract(uTime) * 97.0) - 0.5) * uGrain;
	float d = length((vUv - 0.5) * vec2(1.25, 1.0));
	col *= 1.0 - smoothstep(0.35, 0.95, d) * uVignette;
	float pulse = uExhaust * (0.6 + 0.4 * sin(uTime * 6.0));
	col = mix(col, vec3(0.25, 0.0, 0.0), pulse * 0.35 * smoothstep(0.3, 0.8, d));
	col *= 1.0 - uBlack;
	gl_FragColor = vec4(col, 1.0);
}
`;

/** Laag van de objecten die in de dieptevoorpass meedoen (muren, vloeren, grond). */
export const DEPTH_LAYER = 1;

export class PostChain {
  scene: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  final: THREE.ShaderMaterial;
  bloomOn = true;
  /**
   * Eerst alleen de diepte van muren en vloeren tekenen (goedkoop), daarna de dure materiaalshader
   * alleen op de pixels die echt zichtbaar zijn. In een gebouw bedekken kamers en gangen elkaar
   * vaak meerdere keren; dit scheelt op een zwakke GPU het grootste deel van het werk.
   * Niet in de enge stijl: daar schuiven de hoekpunten in de shader.
   */
  prepass = true;
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  /** breedte en hoogte van het 3D-beeld */
  w = 1;
  h = 1;

  constructor(private renderer: THREE.WebGLRenderer) {
    const opts = { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 };
    this.scene = new THREE.WebGLRenderTarget(1, 1, opts);
    for (let i = 0; i < 5; i++) {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
      this.mips.push(t);
    }
    this.down = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: DOWN_FRAG, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } }, depthTest: false, depthWrite: false });
    this.up = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: UP_FRAG, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.final = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FINAL_FRAG,
      uniforms: {
        tScene: { value: this.scene.texture }, tBloom: { value: this.mips[0].texture }, uBloom: { value: 0.35 }, toneMappingExposure: { value: 1.15 },
        uScary: { value: 1 }, uPixelRes: { value: new THREE.Vector2(356, 200) }, uLevels: { value: 20 }, uTime: { value: 0 }, uBw: { value: 0 },
        uVignette: { value: 0.45 }, uGrain: { value: 0.05 }, uBlack: { value: 0 }, uExhaust: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.final);
    this.quad.frustumCulled = false;
  }

  /** 3D-resolutie: in de enge stijl precies het pixelraster (zoals in Godot), anders schaal x scherm. */
  setSize(screenW: number, screenH: number, scale: number, scary: boolean, pixelH: number): void {
    let w: number, h: number;
    if (scary) {
      h = pixelH;
      w = Math.round((pixelH * screenW) / screenH);
    } else {
      w = Math.max(1, Math.round(screenW * scale));
      h = Math.max(1, Math.round(screenH * scale));
    }
    const filter = scary ? THREE.NearestFilter : THREE.LinearFilter;
    this.scene.texture.minFilter = this.scene.texture.magFilter = filter;
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      this.scene.setSize(w, h);
      let mw = w, mh = h;
      for (const m of this.mips) {
        mw = Math.max(1, mw >> 1);
        mh = Math.max(1, mh >> 1);
        m.setSize(mw, mh);
      }
    }
    this.final.uniforms.uScary.value = scary ? 1 : 0;
    this.final.uniforms.uPixelRes.value.set(w, h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    if (this.prepass && this.final.uniforms.uScary.value < 0.5) {
      r.clear();
      const sm = r.shadowMap;
      const auto = sm.autoUpdate;
      sm.autoUpdate = false;
      const mask = camera.layers.mask;
      camera.layers.set(DEPTH_LAYER);
      scene.overrideMaterial = this.depthMat;
      r.autoClear = false;
      r.render(scene, camera);
      scene.overrideMaterial = null;
      camera.layers.mask = mask;
      sm.autoUpdate = auto;
      r.render(scene, camera);
      r.autoClear = true;
    } else {
      r.render(scene, camera);
    }
    if (this.bloomOn) {
      let src: THREE.Texture = this.scene.texture;
      for (let i = 0; i < this.mips.length; i++) {
        this.down.uniforms.tSrc.value = src;
        this.down.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
        this.down.uniforms.uThreshold.value = i === 0 ? 1.0 : 0;
        this.pass(this.down, this.mips[i]);
        src = this.mips[i].texture;
      }
      for (let i = this.mips.length - 1; i > 0; i--) {
        this.up.uniforms.tSrc.value = this.mips[i].texture;
        this.up.uniforms.uTexel.value.set(0.5 / this.mips[i].width, 0.5 / this.mips[i].height);
        r.autoClear = false;
        this.pass(this.up, this.mips[i - 1]);
        r.autoClear = true;
      }
    }
    this.final.uniforms.uBloom.value = this.bloomOn ? 0.12 : 0;
    this.final.uniforms.uTime.value = time;
    this.pass(this.final, null);
  }
}
