import * as THREE from "three";

/**
 * Goedkopere schaduw in de shaders van three.js (één keer, voor er iets compileert).
 *
 * - three.js leest de schaduw ook uit als het licht op een pixel niets doet (zaklamp uit, of de
 *   pixel buiten de bundel): `kleur *= zichtbaar ? schaduw() : 1.0`. Met texture2D (impliciete
 *   afgeleiden) mag de D3D-compiler van ANGLE dat niet als sprong vertalen en rekent hij altijd
 *   beide kanten uit. Nu een echte `if` met textureLod, dan slaat de GPU het over.
 * - Richtingslicht (zon, maan): ook overslaan op vlakken die van het licht af staan.
 * - PCF van three.js is 17 keer uitlezen per licht per pixel. Met shadow.radius = 0 nu 4 keer
 *   (2x2, bilineair gewogen: zachte rand van één texel); radius >= 1 blijft de 17 van three.js.
 *   De kwaliteit kiest de radius (Quality.softShadows), zonder nieuwe shaders.
 */
export function patchShadowChunks(): void {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  let pars = C.shadowmap_pars_fragment;
  pars = pars.replace("return step( compare, unpackRGBAToDepth( texture2D( depths, uv ) ) );", "return step( compare, unpackRGBAToDepth( textureLod( depths, uv, 0.0 ) ) );");
  pars = pars.replace("return unpackRGBATo2Half( texture2D( shadow, uv ) );", "return unpackRGBATo2Half( textureLod( shadow, uv, 0.0 ) );");
  // (de build van three.js heeft geen lege regels, de bron wel)
  const pcf = /#if defined\( SHADOWMAP_TYPE_PCF \)\s*vec2 texelSize = vec2\( 1\.0 \) \/ shadowMapSize;/;
  if (!pcf.test(pars)) throw new Error("schaduw: PCF-code van three.js niet gevonden");
  pars = pars.replace(
    pcf,
    `#if defined( SHADOWMAP_TYPE_PCF )

			if ( shadowRadius < 0.5 ) {
				vec2 st = shadowCoord.xy * shadowMapSize - 0.5;
				vec2 fr = fract( st );
				vec2 ts = vec2( 1.0 ) / shadowMapSize;
				vec2 c0 = ( floor( st ) + 0.5 ) * ts;
				float s00 = texture2DCompare( shadowMap, c0, shadowCoord.z );
				float s10 = texture2DCompare( shadowMap, c0 + vec2( ts.x, 0.0 ), shadowCoord.z );
				float s01 = texture2DCompare( shadowMap, c0 + vec2( 0.0, ts.y ), shadowCoord.z );
				float s11 = texture2DCompare( shadowMap, c0 + ts, shadowCoord.z );
				return mix( 1.0, mix( mix( s00, s10, fr.x ), mix( s01, s11, fr.x ), fr.y ), shadowIntensity );
			}

			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;`,
  );
  C.shadowmap_pars_fragment = pars;

  let begin = C.lights_fragment_begin;
  const n0 = begin.length;
  // kleur *= (zichtbaar && ontvangt) ? schaduw(...) : 1.0;  ->  if (...) kleur *= schaduw(...);
  begin = begin.replace(
    /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (get(?:Point)?Shadow\([^;]*\)) : 1\.0;/g,
    (_m, call: string) => `if ( directLight.visible && receiveShadow ) directLight.color *= ${call};`,
  );
  // richtingslicht: alleen vlakken die naar het licht kijken
  begin = begin.replace(
    "if ( directLight.visible && receiveShadow ) directLight.color *= getShadow( directionalShadowMap",
    "if ( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) directLight.color *= getShadow( directionalShadowMap",
  );
  if (begin.length === n0 || !begin.includes("dot( geometryNormal, directLight.direction ) > 0.0")) throw new Error("schaduw: lichtlus van three.js niet gevonden");
  C.lights_fragment_begin = begin;
}
