/** The city's shaders. All write linear HDR; tone mapping happens at the end, in post.js. */
import * as THREE from 'three';
import { shared, HAZE, HASH, LIGHT, keepAlpha, additive } from './env.js';

export const TINTS = /* glsl */ `
/** Neon colours, picked by a number from 0 to 1. */
vec3 neonTint(float k) {
  k *= 6.0;
  return k < 1.4 ? vec3(1.0, 0.16, 0.07) : k < 2.3 ? vec3(1.0, 0.50, 0.12) : k < 3.4 ? vec3(0.10, 0.85, 1.0) : k < 4.4 ? vec3(1.0, 0.12, 0.52) : k < 5.1 ? vec3(0.20, 1.0, 0.55) : vec3(0.55, 0.30, 1.0);
}
`;

/** Concrete, steel and a million lit windows. aData: seed, lit share, warmth, style. */
export const buildingMaterial = (round = false) => new THREE.ShaderMaterial({
  uniforms: shared,
  defines: round ? { ROUND: 1 } : {},
  vertexShader: /* glsl */ `
    attribute vec4 aData;
    varying vec3 vWorld; varying vec3 vN; varying vec3 vX; varying float vUp; varying vec2 vWall; varying vec2 vSize; flat varying vec4 vData; flat varying float vBase;
    void main() {
      vec3 dims = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      bool flat_ = abs(normal.y) > 0.5;
      #ifdef ROUND
        vSize = flat_ ? dims.xz : vec2(3.14159 * dims.x, dims.y);
      #else
        vSize = vec2(abs(normal.x) > 0.5 ? dims.z : dims.x, flat_ ? dims.z : dims.y);
      #endif
      vWall = uv * vSize;
      // Storeys line up across the whole city.
      vBase = flat_ ? 0.0 : instanceMatrix[3].y - dims.y * 0.5;
      vWall.y += vBase;
      vUp = normal.y;
      vData = aData;
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (dims * dims)));
      vX = normalize(instanceMatrix[0].xyz);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying vec3 vX; varying float vUp; varying vec2 vWall; varying vec2 vSize; flat varying vec4 vData; flat varying float vBase;
    uniform sampler2D uNoise; uniform sampler2D uSky; uniform float uTime;
    uniform sampler2DArray uShape; uniform sampler2DArray uStuff;
    ${HAZE}
    ${HASH}
    ${LIGHT}
    ${TINTS}
    const float TILE = 32.0;

    vec3 lampColor(float k, float warm) {
      vec3 c = mix(vec3(1.0, 0.46, 0.15), vec3(1.0, 0.76, 0.44), fract(k * 7.0));
      c = mix(c, vec3(0.62, 0.88, 1.0), step(0.74 + warm * 0.16, k));
      return mix(c, neonTint(fract(k * 91.0)), step(0.945, k));
    }
    /** Which windows are lit. Whole floors go dark together, and now and then someone reaches for a switch. */
    float isOn(vec2 id, float seed, float lit) {
      float r = hash(id + seed * 517.0);
      float block = hash(floor(id / vec2(7.0, 3.0)) + seed * 131.0);
      float beat = floor(uTime / (7.0 + 23.0 * hash(id.yx + seed * 31.0)) + r * 9.0);
      float who = hash(id + seed * 61.0);
      r = mix(r, hash(vec2(beat, who * 311.0)), step(0.90, who));
      return step(1.0 - lit * (0.18 + 1.6 * block * block), r);
    }
    vec3 lamps(vec2 g, float s, float seed, float lit, float warm) {
      vec2 q = g / s, id = floor(q), f = fract(q);
      float shape = smoothstep(0.14, 0.24, f.x) * smoothstep(0.86, 0.76, f.x) * smoothstep(0.28, 0.36, f.y) * smoothstep(0.84, 0.76, f.y);
      return lampColor(hash(id.yx + seed * 77.0), warm) * isOn(id, seed, lit) * shape * (0.25 + 4.6 * pow(hash(id + 3.3 + seed), 3.5));
    }
    vec3 skyColor(vec3 d) {
      return textureLod(uSky, vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5), 2.0).rgb;
    }

    void main() {
      float seed = vData.x, lit = vData.y, warm = vData.z, style = vData.w;
      vec3 toCam = cameraPosition - vWorld;
      float dist = length(toCam);
      vec3 V = toCam / dist;
      vec3 N = normalize(vN);
      bool roof = vUp > 0.5, under = vUp < -0.5, wall = !roof && !under;
      vec3 T = wall ? normalize(cross(vec3(0.0, 1.0, 0.0), N)) : vX;
      vec3 B = wall ? cross(N, T) : cross(N, T);
      vec3 n = N;
      float y = vWorld.y;

      vec3 paint = mix(vec3(0.085, 0.105, 0.118), vec3(0.155, 0.112, 0.080), smoothstep(0.25, 0.75, warm));
      paint = mix(paint, vec3(0.190, 0.180, 0.158), step(0.80, fract(seed * 7.7)));
      paint = mix(paint, vec3(0.140, 0.058, 0.044), step(0.90, fract(seed * 13.3)));
      vec4 grime = texture2D(uNoise, vWall * 0.013 + seed * 7.0);
      vec3 base = paint, glow = vec3(0.0);
      float occ = 1.0, shine = 0.0;
      vec2 mm = fwidth(vWall);
      float mpp = max(mm.x, mm.y);

      if (style < 7.5) {
        vec2 p = vWall;
        vec2 dx = dFdx(p) / TILE, dy = dFdy(p) / TILE;
        vec2 tile = floor(p / TILE);
        float pick = hash(tile + seed * 91.0);
        float layer = roof ? 7.0 : style;
        // A service floor, or a stretch from another builder.
        if (!roof && pick > 0.86) layer = 6.0; else if (!roof && pick > 0.70) layer = style < 1.5 ? 1.0 - style : style < 3.5 ? 5.0 : 4.0;
        float flip = hash(tile.yx + seed * 37.0) > 0.5 ? -1.0 : 1.0;
        vec2 uvw = vec2(p.x / TILE * flip, p.y / TILE);
        dx.x *= flip; dy.x *= flip;

        vec2 slid = vec2(0.0);
        float relief = smoothstep(190.0, 70.0, dist);
        if (relief > 0.0) {
          // Walk the view ray down into the wall until it meets the relief.
          vec3 vt = vec3(dot(V, T) * flip, dot(V, B), max(dot(V, N), 0.16));
          vec2 run = -vt.xy / vt.z * (1.7 / TILE) * relief;
          const int STEPS = 12;
          float was = 0.0, gap = 0.0, before = 0.0;
          for (int i = 1; i <= STEPS; i++) {
            float t = float(i) / float(STEPS);
            float h = textureGrad(uShape, vec3(uvw + run * t, layer), dx, dy).b;
            gap = h - (1.0 - t);
            if (gap >= 0.0) { float k = before / max(before + gap, 1e-4); was = mix(t - 1.0 / float(STEPS), t, k); break; }
            before = -gap; was = t;
          }
          slid = run * was;
        }
        vec4 shape = textureGrad(uShape, vec3(uvw + slid, layer), dx, dy);
        vec4 stuff = textureGrad(uStuff, vec3(uvw + slid, layer), dx, dy);
        vec2 tn = shape.xy * 2.0 - 1.0;
        n = normalize(T * tn.x * flip + B * tn.y + N * sqrt(max(0.05, 1.0 - dot(tn, tn))));
        occ = shape.a;
        base *= 0.35 + 1.5 * stuff.r;
        base = mix(base, vec3(0.10, 0.095, 0.09) * (0.4 + stuff.r), stuff.b * 0.6);
        // No two bays quite match.
        base *= 0.72 + 0.6 * hash(floor(p / vec2(8.0, 3.2)) + seed * 57.0);

        if (wall) {
          vec2 q = p + vec2(slid.x * flip, slid.y) * TILE;
          vec2 cell = style > 1.5 && style < 2.5 ? vec2(4.0, 3.2) : vec2(2.0, 3.2);
          vec2 g = q / cell, id = floor(g);
          float coarse = mpp / cell.x;
          float lod = max(log2(max(coarse * 2.3, 1.0)), 0.0), l = floor(lod);
          vec3 far = mix(lamps(p / cell, exp2(l), seed, lit, warm), lamps(p / cell, exp2(l + 1.0), seed, lit, warm), smoothstep(0.3, 0.9, lod - l)) * mix(1.0, 0.62, smoothstep(1.0, 4.0, lod));
          float close = smoothstep(0.75, 0.30, coarse);
          vec3 inside = vec3(0.0);
          if (close > 0.0 && stuff.g > 0.02) {
            float on = isOn(id, seed, lit);
            float k = hash(id.yx + seed * 77.0);
            float power = 0.35 + 3.4 * pow(hash(id + 3.3 + seed), 3.0);
            vec3 lamp = lampColor(k, warm);
            // A room behind the glass: ceiling light, side walls, something against the back.
            vec3 rd = vec3(dot(-V, T), dot(-V, B), max(dot(V, N), 0.05));
            vec2 at = fract(g) * cell;
            float tx = (rd.x > 0.0 ? cell.x - at.x : -at.x) / (abs(rd.x) < 1e-3 ? 1e-3 : rd.x);
            float ty = (rd.y > 0.0 ? cell.y - at.y : -at.y) / (abs(rd.y) < 1e-3 ? 1e-3 : rd.y);
            float tz = 4.5 / rd.z, t = min(min(tx, ty), tz);
            vec3 hit = vec3(at, 0.0) + rd * t;
            float room = t == ty ? (rd.y > 0.0 ? 1.5 + 5.0 * step(abs(hit.x / cell.x - 0.5), 0.2) * step(abs(hit.z - 2.0), 0.7) : 0.35) : t == tx ? 0.75 : 0.55 + 0.5 * step(0.55, hash(floor(vec2(hit.x * 1.6, hit.y * 1.1)) + id * 3.1));
            room *= 1.0 - 0.10 * hit.z;
            float blind = step(0.62, hash(id + seed * 19.0));
            room = mix(room, 0.75 + 0.35 * step(0.4, fract(q.y * 6.0)), blind * step(fract(g.y), 0.4 + 0.6 * hash(id.yx + 5.0)));
            float tv = step(0.93, hash(id + 41.0 + seed));
            lamp = mix(lamp, vec3(0.35, 0.6, 1.0) * (0.6 + 0.5 * sin(uTime * 7.0 + k * 50.0) * sin(uTime * 3.1 + k * 90.0)), tv);
            inside = lamp * on * room * power * stuff.g;
          }
          glow += mix(far * (0.55 + 0.7 * stuff.g), inside, close);
          shine = stuff.g * close;
          // Fascia lights painted into the panels.
          glow += mix(vec3(1.0, 0.5, 0.18), vec3(0.25, 0.85, 1.0), step(0.6, fract(seed * 5.3))) * stuff.a * 2.6;

          // Lifts run up the outside of the tall ones.
          float shaft = floor(p.x / 32.0);
          float has = step(0.72, hash(vec2(shaft, seed * 71.0))) * step(60.0, vSize.y);
          if (has > 0.0) {
            float ride = abs(fract(uTime * (0.035 + 0.03 * hash(vec2(shaft, seed))) + seed * 9.0) * 2.0 - 1.0);
            float ly = p.y - (vBase + ride * (vSize.y - 6.0) + 3.0), lx = p.x - shaft * 32.0 - 12.0;
            float wd = max(0.9, mpp * 0.8);
            glow += vec3(0.9, 0.95, 1.0) * 5.0 * smoothstep(wd, wd * 0.5, abs(lx)) * smoothstep(wd * 1.8, wd, abs(ly));
            glow += vec3(1.0, 0.55, 0.2) * 0.22 * smoothstep(1.3, 0.9, abs(lx)) * smoothstep(1.2, 0.6, mpp);
          }

          // Shops along the pavement.
          if (p.y < 6.4 && lit > 0.05) {
            vec2 s = vec2(p.x / 5.0, p.y);
            float sid = floor(s.x), fx = fract(s.x), sh = hash(vec2(sid, seed * 43.0));
            float open = step(0.30, sh);
            vec3 tint = neonTint(hash(vec2(sid, seed * 17.0)));
            float inWin = step(0.06, fx) * step(fx, 0.94) * step(0.5, s.y) * step(s.y, 3.3);
            float shelf = 0.45 + 0.75 * step(0.35, fract(s.y * 1.3 + sh)) * hash(floor(vec2(p.x * 2.6, p.y * 1.3)) + sh * 90.0);
            float band = step(3.7, s.y) * step(s.y, 5.3) * step(0.03, fx) * step(fx, 0.97);
            float text = step(0.4, hash(floor(vec2(p.x * 2.2, p.y * 3.0)) + sh * 40.0));
            glow = mix(glow, (mix(vec3(1.0, 0.72, 0.42), tint, 0.35) * inWin * shelf * 2.4 + tint * band * (0.7 + 2.6 * text)) * open, 0.92);
          }
        } else if (roof) {
          glow += vec3(1.0, 0.72, 0.42) * stuff.g * stuff.a * 2.2 * step(0.4, pick);
          shine = 0.0;
        }
      } else {
        // Bare parts: worn metal and concrete with light on their edges.
        base *= 0.45 + 1.1 * grime.r;
        float rust = smoothstep(0.55, 0.8, texture2D(uNoise, vWall * 0.05 + seed * 3.0).g);
        base = mix(base, vec3(0.115, 0.055, 0.030), rust * 0.6);
        vec2 e = vWall - vec2(0.0, vBase);
        vec2 edge = min(e, vSize - e);
        float bevel = smoothstep(0.10, 0.02, min(edge.x, edge.y)) * smoothstep(0.20, 0.04, mpp);
        base *= 1.0 + bevel * 1.3;
      }
      base *= 0.60 + 0.8 * texture2D(uNoise, vec2(vWall.x * 0.045 + seed, vWall.y * 0.004)).b;
      base *= 0.72 + 0.5 * grime.b;

      // Sky from above, street from below, sun from the side, neon from everywhere.
      vec3 out_ = vWorld + N * 6.5;
      float open = skyAt(out_);
      vec3 light = mix(vec3(0.16, 0.12, 0.10), vec3(0.56, 0.86, 1.02), n.y * 0.5 + 0.5) * (0.20 + 0.95 * open);
      light += vec3(3.6, 1.45, 0.52) * exp(-max(y, 0.0) / 17.0) * (0.55 - 0.45 * n.y) * (0.6 + 0.8 * grime.g);
      light += neonAt(out_) * (0.75 + 0.25 * n.y) * 1.0;
      float sun = max(dot(n, uSun), 0.0) * step(0.0, dot(N, uSun));
      light += vec3(15.0, 7.4, 3.1) * sun * sunAt(vWorld + N * 9.0);
      vec3 c = base * light * occ;

      if (shine > 0.01) {
        vec3 r = reflect(-V, normalize(mix(n, N, 0.8)));
        float f = 0.05 + 0.75 * pow(1.0 - max(dot(V, N), 0.0), 4.0);
        c += skyColor(r) * f * shine * smoothstep(-0.1, 0.25, r.y + open * 0.4 - 0.2) * (0.25 + 0.75 * open);
      }
      // Edges against the sun catch it.
      c += vec3(0.95, 0.46, 0.18) * pow(1.0 - abs(dot(V, N)), 5.0) * pow(max(dot(-V, uSun), 0.0), 3.0) * 0.34 * open;
      c = applyHaze(c + glow, vWorld, 1.0 - 0.35 * clamp(dot(glow, vec3(0.4)), 0.0, 1.0));
      gl_FragColor = vec4(c, 1.0);
    }`,
});

const PLACE = /* glsl */ `vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;`;

/** Neon. aRect: atlas cell; aA and aB: tube and panel colours; aA.w: flicker seed. */
export const signMaterial = (texture) => new THREE.ShaderMaterial({
  uniforms: { ...shared, uMap: { value: texture } },
  vertexShader: /* glsl */ `
    attribute vec4 aRect; attribute vec4 aA; attribute vec3 aB;
    varying vec3 vWorld; varying vec2 vUv; varying vec2 vQ; varying vec3 vA; varying vec3 vB; varying float vOn; varying float vSeed;
    uniform float uTime;
    void main() {
      vUv = aRect.xy + uv * aRect.zw;
      vQ = uv; vA = aA.rgb; vB = aB; vSeed = aA.w;
      float t = uTime * 9.0 + aA.w * 100.0;
      vOn = aA.w > 0.92 ? 0.35 + 0.65 * step(-0.35, sin(t) * sin(t * 2.7) + sin(t * 0.31)) : aA.w > 0.80 ? 0.35 + 0.65 * step(0.0, sin(uTime * 4.0 + aA.w * 900.0)) : 1.0;
      ${PLACE}
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vUv; varying vec2 vQ; varying vec3 vA; varying vec3 vB; varying float vOn; varying float vSeed;
    uniform sampler2D uMap; uniform float uTime;
    ${HAZE}
    void main() {
      vec2 m = texture2D(uMap, vUv).rg;
      // Some signs light up letter by letter, others have a band of light running through them.
      float run = 1.0;
      if (vSeed > 0.55 && vSeed < 0.80) { float t = fract(uTime * 0.45 + vSeed * 17.0) * 1.6 - 0.3; run = 0.55 + 1.5 * exp(-pow((mix(vQ.x, 1.0 - vQ.y, step(vSeed, 0.68)) - t) * 7.0, 2.0)); }
      vec3 c = vec3(0.008) + (vB * m.g * 1.25 + vA * m.r * 4.2) * vOn * run;
      c = applyHaze(c, vWorld, 0.62);
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/**
 * Building-sized screens that never stop selling. aRect: atlas cell for lettering or a picture;
 * aA: average colour (what it casts on the street) and a seed; aB: second colour.
 */
export const screenMaterial = (texture) => new THREE.ShaderMaterial({
  uniforms: { ...shared, uMap: { value: texture } },
  vertexShader: /* glsl */ `
    attribute vec4 aRect; attribute vec4 aA; attribute vec3 aB;
    varying vec3 vWorld; varying vec2 vQ; varying vec2 vDim; flat varying vec4 vRect; flat varying vec4 vA; flat varying vec3 vB;
    void main() {
      vQ = uv; vRect = aRect; vA = aA; vB = aB;
      vDim = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
      ${PLACE}
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vQ; varying vec2 vDim; flat varying vec4 vRect; flat varying vec4 vA; flat varying vec3 vB;
    uniform sampler2D uMap; uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    ${HASH}
    vec2 art(vec2 q) { return texture2D(uMap, vRect.xy + clamp(q, 0.01, 0.99) * vRect.zw).rg; }
    void main() {
      float seed = vA.w, t = uTime + seed * 100.0;
      vec2 q = vQ, m = q * vDim;
      // Each screen shows a run of spots, a few seconds each, with a glitch at the cut.
      float slot = t / 6.5, spot = floor(slot), phase = fract(slot);
      float kind = floor(hash(vec2(spot, seed * 53.0)) * 6.0);
      float cut = smoothstep(0.045, 0.0, phase) + smoothstep(0.985, 1.0, phase);
      q.x += cut * (hash(vec2(floor(q.y * 30.0), floor(t * 24.0))) - 0.5) * 0.5;
      vec3 A = mix(vA.rgb, vA.gbr, step(0.7, hash(vec2(spot, seed + 3.0)))), Bc = vB;
      vec3 c;
      float aspect = vDim.x / vDim.y;
      if (kind < 1.0) {
        // A picture, breathing slowly closer.
        float z = 1.0 - 0.16 * phase;
        vec2 a = art((q - 0.5) * vec2(1.0, 1.0) * z + 0.5);
        c = Bc * (0.35 + 0.9 * a.g) * (0.7 + 0.5 * q.y) + A * a.r * 2.4;
      } else if (kind < 2.0) {
        // Ripples from a wandering point.
        vec2 o = (q - 0.5 - 0.2 * vec2(sin(t * 0.5), cos(t * 0.37))) * vec2(aspect, 1.0);
        float d = length(o);
        float w = 0.5 + 0.5 * sin(d * 34.0 - t * 5.0);
        c = mix(Bc * 0.5, A * 1.7, w * w * exp(-d * 1.4)) + A.brg * 0.7 * smoothstep(0.92, 1.0, w);
      } else if (kind < 3.0) {
        // Falling columns of characters.
        vec2 g = vec2(q.x * max(4.0, floor(vDim.x / 3.4)), q.y * vDim.y / 3.4);
        float col = floor(g.x), sp = 2.0 + 5.0 * hash(vec2(col, seed));
        float row = floor(g.y + t * sp);
        float head = fract((g.y + t * sp) / 18.0 + hash(vec2(col, 4.0)));
        vec2 f = fract(vec2(g.x, g.y + t * sp));
        vec2 a = art(vec2((floor(hash(vec2(col, row)) * 5.0) + 0.1 + f.x * 0.8) / 5.0, 0.12 + f.y * 0.76));
        c = A * a.r * (0.25 + 3.0 * pow(1.0 - head, 5.0)) + Bc * 0.16;
      } else if (kind < 4.0) {
        // An eye that follows nobody in particular.
        vec2 o = (q - 0.5) * vec2(aspect, 1.0) / min(aspect, 1.0) * 1.15;
        float lid = 0.30 * (1.0 - smoothstep(0.90, 0.95, fract(t * 0.21)) * (1.0 - smoothstep(0.95, 1.0, fract(t * 0.21))));
        float open = lid - o.x * o.x * 1.3 - abs(o.y);
        vec2 e = o - vec2(0.10 * sin(t * 0.7) * step(0.0, sin(t * 0.31)), 0.0);
        float r = length(e), an = atan(e.y, e.x);
        vec3 iris = mix(A * 2.4, Bc * 1.6, 0.5 + 0.5 * sin(an * 22.0 + r * 40.0)) * smoothstep(0.17, 0.155, r) * smoothstep(0.060, 0.075, r);
        c = mix(Bc * (0.35 + 0.2 * sin(m.y * 0.8 + t * 3.0)), vec3(1.1, 1.0, 0.95) * smoothstep(0.18, 0.17, r) * 0.0 + mix(vec3(0.9), iris, step(r, 0.17)), smoothstep(0.0, 0.015, open));
        c += vec3(2.0) * smoothstep(0.025, 0.015, length(e - vec2(0.04, 0.05)));
      } else if (kind < 5.0) {
        // Chevrons on the march.
        float s = fract((q.y * vDim.y + abs(q.x - 0.5) * vDim.x * 0.9) / 9.0 - t * 0.9);
        c = mix(Bc * 0.6, A * 1.9, smoothstep(0.48, 0.52, s) * smoothstep(1.0, 0.96, s));
      } else {
        // Sun over a neon sea.
        float hz = 0.42;
        vec2 o = (q - vec2(0.5, hz + 0.16)) * vec2(aspect, 1.0) / min(aspect, 1.0);
        float disc = smoothstep(0.25, 0.245, length(o)) * step(0.35, fract(o.y * 16.0 + t * 0.4) + step(0.02, o.y));
        c = mix(Bc * 0.7, vec3(1.3, 0.35, 0.65), smoothstep(1.0, hz, q.y) * 0.7) + mix(vec3(2.4, 0.4, 0.8), vec3(2.6, 1.6, 0.3), q.y) * disc * step(hz, q.y);
        if (q.y < hz) { float dp = 1.0 / (hz - q.y + 0.03); float gx = abs(fract((q.x - 0.5) * dp * 1.2) - 0.5), gy = abs(fract(dp * 0.8 + t * 0.9) - 0.5); c = Bc * 0.18 + A * 1.8 * (smoothstep(0.07, 0.0, gx) + smoothstep(0.10, 0.0, gy)); }
      }
      // Up close it is a wall of diodes in panels.
      float near = smoothstep(0.35, 0.10, max(fwidth(m.x), fwidth(m.y)));
      vec2 d = abs(fract(m * 2.6) - 0.5);
      c *= mix(1.0, 1.9 * smoothstep(0.48, 0.22, max(d.x, d.y)), near);
      c *= 0.90 + 0.10 * step(0.02, fract(m.x / 4.0)) * step(0.02, fract(m.y / 4.0));
      c *= 1.0 - 0.9 * step(0.985, hash(floor(m / 4.0) + seed * 9.0));
      c = applyHaze(c * 1.35, vWorld, 0.60);
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/** Solid light: strips, beacons, laser beams. aColor.w: positive blinks, negative breathes, below -20 chases along the strip. */
export const glowMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aColor; varying vec3 vWorld; varying vec3 vC; varying float vRun; varying float vAlong; uniform float uTime;
    void main() {
      float wave = sin(uTime * aColor.w + aColor.w * 77.0);
      vC = aColor.rgb * (aColor.w > 0.0 ? 0.25 + 0.75 * step(0.0, wave) : aColor.w < 0.0 && aColor.w > -20.0 ? 0.8 + 0.5 * wave : 1.0);
      vRun = step(aColor.w, -20.0);
      ${PLACE}
      vAlong = vWorld.x + vWorld.y + vWorld.z;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vC; varying float vRun; varying float vAlong; uniform float uTime;
    ${HAZE}
    void main() {
      float chase = 0.35 + 1.5 * pow(0.5 + 0.5 * sin(vAlong * 0.16 - uTime * 6.0), 6.0);
      gl_FragColor = vec4(applyHaze(vC * mix(1.0, chase, vRun), vWorld, 0.62), 1.0);
    }`,
});

const WET = /* glsl */ `
/** Neon lying in long smears on wet ground. */
vec3 puddles(vec3 p, vec3 V, float wet) {
  vec3 c = vec3(0.0);
  vec2 away = -normalize(V.xz + 1e-4);
  for (int i = 0; i < 4; i++) c += neonAt(p + vec3(away.x, 0.9, away.y) * (6.0 + 15.0 * float(i)));
  float f = 0.06 + 0.94 * pow(1.0 - max(V.y, 0.0), 4.0);
  return c * 0.25 * f * wet;
}
`;

/** Elevated expressway. uv.x runs across in metres, uv.y along. */
export const roadMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared, side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vRoad;
    void main() { vRoad = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vRoad;
    uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    ${HASH}
    ${LIGHT}
    ${WET}
    void main() {
      vec3 v = vWorld - cameraPosition, V = -normalize(v);
      float x = vRoad.x, ax = abs(x), s = vRoad.y, fx = fwidth(x), fs = fwidth(s);
      float wet = texture2D(uNoise, vec2(x * 0.05, s / 64.0)).r;
      vec3 light = vec3(0.35, 0.5, 0.58) * skyAt(vWorld + vec3(0.0, 4.0, 0.0)) + neonAt(vWorld + vec3(0.0, 4.0, 0.0)) * 0.9;
      // Lamps down the middle.
      float lamp = abs(fract(s / 32.0) - 0.5) * 32.0;
      light += vec3(3.4, 1.7, 0.65) * exp(-(lamp * lamp + x * x) / 90.0);
      light += vec3(15.0, 7.4, 3.1) * max(uSun.y, 0.0) * sunAt(vWorld + vec3(0.0, 2.0, 0.0));
      vec3 c = vec3(0.050, 0.054, 0.060) * (0.6 + 0.8 * wet) * light;
      float dash = step(0.55, fract(s / 16.0));
      float lanes = 0.0;
      for (int i = 0; i < 3; i++) lanes += smoothstep(0.14 + fx, 0.08, abs(ax - 4.6 - 3.6 * float(i))) * dash;
      lanes += smoothstep(0.2 + fx, 0.10, abs(ax - 14.4)) + smoothstep(0.16 + fx, 0.08, abs(ax - 0.9));
      c += vec3(0.75, 0.62, 0.42) * min(lanes, 1.0) * (0.08 + 0.35 * light) * smoothstep(1.4, 0.2, fx);
      c += puddles(vWorld, V, smoothstep(0.35, 0.8, wet)) * 0.9;
      c += hazeColor(normalize(vec3(v.x, 0.03, v.z))) * pow(1.0 - max(V.y, 0.0), 5.0) * smoothstep(0.3, 0.8, wet) * 0.6;
      // Barrier: a dark lip with a lit rail that runs with the traffic.
      float lip = smoothstep(14.9, 15.1, ax);
      c = mix(c, vec3(0.05) * light, lip);
      float run = 0.6 + 0.9 * pow(0.5 + 0.5 * sin(s * 0.19635 - sign(x) * uTime * 5.0), 4.0);
      c += mix(vec3(2.4, 0.95, 0.25), vec3(2.3, 0.25, 0.10), step(0.0, x)) * smoothstep(15.15, 15.25, ax) * smoothstep(15.65, 15.5, ax) * run;
      gl_FragColor = vec4(applyHaze(c, vWorld, 0.9), 1.0);
    }`,
});

/** The street, one quad per block, avenue to avenue. aSize: width, length; aHalf: avenue half widths (x0, x1, z0, z1); aBlock: seed, core, old, rail. */
export const groundMaterial = () => new THREE.ShaderMaterial({
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aHalf; attribute vec4 aBlock; varying vec3 vWorld; varying vec2 vP; varying vec2 vS; flat varying vec4 vHalf; flat varying vec4 vBlock;
    void main() {
      vS = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
      vP = (position.xz + 0.5) * vS; vHalf = aHalf; vBlock = aBlock;
      ${PLACE}
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vP; varying vec2 vS; flat varying vec4 vHalf; flat varying vec4 vBlock;
    uniform sampler2D uNoise; uniform sampler2D uSky; uniform float uTime;
    ${HAZE}
    ${HASH}
    ${LIGHT}
    ${TINTS}
    ${WET}
    const float TAU = 6.2831853, LAMPS = 315.0 / 8192.0;
    float riverDist(vec2 p) {
      float c = -2650.0 + 210.0 * sin(TAU * 2.0 * p.x / 8192.0 + 0.6) + 80.0 * sin(TAU * 5.0 * p.x / 8192.0 + 2.1);
      return abs(mod(p.y - c + 4096.0, 8192.0) - 4096.0) - 120.0;
    }
    /** One avenue: a is metres from its centre, s metres along, h its half width. */
    vec3 avenue(float a, float s, float h, vec3 light, float way, out float lit) {
      float ax = abs(a), fa = fwidth(a) + fwidth(s);
      float kerb = h - 7.0;
      vec3 c = vec3(0.046, 0.050, 0.056);
      float marks = 0.0;
      for (int i = 0; i < 3; i++) marks += smoothstep(0.13 + fa, 0.07, abs(ax - 7.5 - 4.0 * float(i))) * step(0.5, fract(s / 8.0));
      marks += smoothstep(0.16 + fa, 0.09, abs(ax - 3.4)) + smoothstep(0.16 + fa, 0.09, abs(ax - kerb + 0.5));
      c += vec3(0.42, 0.40, 0.34) * min(marks, 1.0) * smoothstep(0.9, 0.15, fa);
      float walk = smoothstep(kerb - 0.1, kerb + 0.1, ax);
      vec2 slab = fract(vec2(a, s) / 1.6);
      c = mix(c, vec3(0.105, 0.098, 0.090) * (0.8 + 0.4 * hash(floor(vec2(a, s) / 1.6))) * mix(1.0, step(0.04, slab.x) * step(0.04, slab.y), smoothstep(0.4, 0.1, fa)), walk);
      // Lamps at the kerb, every 26 m.
      float d = abs(fract(s * LAMPS) - 0.5) / LAMPS, e = ax - kerb;
      lit = exp(-(d * d + e * e) / 60.0);
      // From high up traffic is only light: white one way, red the other.
      float far = smoothstep(700.0, 1500.0, distance(vWorld, cameraPosition));
      float lane = floor(ax / 4.0), flow = s * way - sign(a) * uTime * (14.0 + lane * 3.0);
      vec2 bead = vec2(flow / 21.3333, ax / 4.0);
      float car = step(0.42, hash(vec2(mod(floor(bead.x), 96.0), lane + step(0.0, a) * 40.0))) * smoothstep(0.42, 0.2, abs(fract(bead.x) - 0.5)) * smoothstep(0.5, 0.2, abs(fract(bead.y) - 0.5));
      car = mix(car * 2.6, 0.42, smoothstep(5.0, 15.0, fa));
      vec3 stream = (a * way > 0.0 ? vec3(1.6, 0.16, 0.06) : vec3(1.7, 1.25, 0.75)) * car * smoothstep(kerb, kerb - 3.0, ax) * smoothstep(1.0, 4.0, ax);
      return c * light + stream * far * 0.9;
    }
    void main() {
      vec3 v = vWorld - cameraPosition, V = -normalize(v);
      vec2 p = vP;
      vec2 w = mod(vWorld.xz, 8192.0);
      float wet = texture2D(uNoise, w / 128.0).r * 0.7 + texture2D(uNoise, w / 32.0).g * 0.3;
      vec3 up = vWorld + vec3(0.0, 3.0, 0.0);
      vec3 light = vec3(0.30, 0.45, 0.54) * skyAt(up) + neonAt(up) * 0.9 + vec3(1.5, 0.62, 0.22) * (0.35 + 0.9 * vBlock.y + 0.5 * vBlock.z);
      // The four avenues that frame the block; the nearest wins.
      float ax = p.x < vS.x * 0.5 ? p.x : p.x - vS.x, az = p.y < vS.y * 0.5 ? p.y : p.y - vS.y;
      float hx = p.x < vS.x * 0.5 ? vHalf.x : vHalf.y, hz = p.y < vS.y * 0.5 ? vHalf.z : vHalf.w;
      float ox = abs(ax) - hx, oz = abs(az) - hz;
      vec3 c;
      float lamp = 0.0;
      if (ox < 0.0 && oz < 0.0) {
        // A crossing.
        c = vec3(0.046, 0.050, 0.056) * light;
        float zx = step(abs(oz + 3.5), 2.0) * step(0.5, fract(ax / 1.8)) * step(abs(ax), hx - 7.0), zz = step(abs(ox + 3.5), 2.0) * step(0.5, fract(az / 1.8)) * step(abs(az), hz - 7.0);
        c += vec3(0.40, 0.38, 0.33) * max(zx, zz) * light * smoothstep(0.9, 0.2, fwidth(ax) + fwidth(az));
        float far = smoothstep(700.0, 1500.0, length(v));
        c += vec3(1.2, 0.6, 0.25) * far * 0.16;
        lamp = 0.35;
      } else if (ox < 0.0) c = avenue(ax, vWorld.z, hx, light, 1.0, lamp);
      else if (oz < 0.0) c = avenue(az, vWorld.x, hz, light, -1.0, lamp);
      else {
        float river = riverDist(vWorld.xz);
        if (river < 0.0 && vBlock.w < 0.5) {
          // Black water, carrying the sky and every light along the banks.
          vec2 q = w / 64.0;
          vec2 r = vec2(texture2D(uNoise, q + vec2(uTime * 0.012, 0.0)).r - texture2D(uNoise, q * 2.0 - vec2(0.0, uTime * 0.02)).g, texture2D(uNoise, q.yx * 2.0 + uTime * 0.015).b - 0.5);
          vec3 n = normalize(vec3(r.x * 0.16, 1.0, r.y * 0.16));
          vec3 rd = reflect(-V, n);
          rd.y = abs(rd.y);
          vec3 sky = textureLod(uSky, vec2(atan(rd.z, rd.x) * 0.15915494 + 0.5, asin(clamp(rd.y, 0.0, 1.0)) * 0.31830989 + 0.5), 1.0).rgb;
          float f = 0.04 + 0.96 * pow(1.0 - max(dot(V, n), 0.0), 4.0);
          c = vec3(0.006, 0.011, 0.014) + sky * f * 0.9 + puddles(vWorld + vec3(r.x, 0.0, r.y) * 26.0, V, 1.0) * 1.6;
          c += vec3(1.4, 0.6, 0.2) * smoothstep(-10.0, 0.0, river) * 0.25;
          gl_FragColor = vec4(applyHaze(c, vWorld, 1.0), 1.0);
          return;
        }
        // Lanes between the buildings: tarmac, stalls, strings of light.
        vec2 lot = floor(w / 6.4);
        float stall = step(0.80, hash(lot));
        c = vec3(0.055, 0.052, 0.050) * (0.6 + wet) * light;
        vec2 f = abs(fract(w / 6.4) - 0.5);
        c += neonTint(hash(lot.yx)) * stall * smoothstep(0.42, 0.36, max(f.x, f.y)) * (0.10 + 0.30 * step(0.5, fract(w.x * 0.625)));
        lamp = 0.25 + 0.5 * smoothstep(0.5, 0.9, texture2D(uNoise, w / 64.0).b);
      }
      c += vec3(2.6, 1.15, 0.42) * lamp * 0.085;
      float gloss = smoothstep(0.38, 0.72, wet);
      c += puddles(vWorld, V, gloss) * 1.15;
      c += vec3(1.0, 0.45, 0.18) * lamp * gloss * 0.30 * pow(1.0 - max(V.y, 0.0), 2.0);
      gl_FragColor = vec4(applyHaze(c, vWorld, 0.92), 1.0);
    }`,
});

/** Steam: soft cards that rise, swell and thin out. aPuff: seed, size, rise, warmth. */
export const steamMaterial = () => new THREE.ShaderMaterial({
  ...keepAlpha,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aPuff; varying vec2 vQ; varying float vA; varying vec3 vWorld; varying vec2 vS; varying float vWarm;
    uniform float uTime;
    void main() {
      float life = fract(uTime * 0.085 + aPuff.x);
      vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      c.y += life * aPuff.z; c.x += life * life * aPuff.z * 0.30;
      float size = aPuff.y * (0.35 + 1.25 * life);
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 w = c.xyz + (right * position.x + up * position.y) * size;
      vQ = position.xy * 2.0; vWorld = w; vS = vec2(aPuff.x * 13.0, aPuff.x * 7.0 - life * 0.25); vWarm = aPuff.w;
      vA = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.35, life) * smoothstep(8.0, 45.0, distance(w, cameraPosition));
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vQ; varying float vA; varying vec3 vWorld; varying vec2 vS; varying float vWarm;
    uniform sampler2D uNoise;
    ${HAZE}
    ${LIGHT}
    void main() {
      float n = texture2D(uNoise, vQ * 0.16 + vS).r * 0.65 + texture2D(uNoise, vQ * 0.35 - vS).g * 0.35;
      float a = smoothstep(1.0, 0.1, length(vQ)) * smoothstep(0.32, 0.72, n) * vA;
      vec3 light = mix(vec3(0.17, 0.23, 0.26), vec3(0.75, 0.36, 0.16), vWarm) + neonAt(vWorld) * 0.22 + vec3(2.2, 1.1, 0.5) * sunAt(vWorld) * 0.55;
      gl_FragColor = vec4(applyHaze(light * (0.45 + 1.0 * n), vWorld, 1.0), a * 0.62);
    }`,
});

/** Points of light that never shrink below a pixel or two. aBlink: seed, and 0 steady, 1 warning lamp, 2 flame, 3 chaser, 4 party. */
export const beaconMaterial = () => new THREE.ShaderMaterial({
  ...additive,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aColor; attribute vec2 aBlink; varying vec2 vQ; varying vec3 vC; uniform float uTime;
    ${HAZE}
    ${HASH}
    void main() {
      vec4 w = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vec4 c = viewMatrix * w;
      vec3 v = w.xyz - cameraPosition;
      float d = length(v), size = max(aColor.w, d * 0.0042), k = 1.0, s = aBlink.x, t = uTime;
      if (aBlink.y > 3.5) k = step(0.45, hash(vec2(floor(t * 5.0 + s * 9.0), s * 77.0))) * 1.6;
      else if (aBlink.y > 2.5) k = 0.25 + 2.6 * pow(0.5 + 0.5 * cos((s * 4.0 - t * 0.35) * 6.2831853), 8.0);
      else if (aBlink.y > 1.5) { k = 0.75 + 0.5 * hash(vec2(floor(t * 13.0), s)); size *= 0.85 + 0.35 * hash(vec2(floor(t * 11.0), s + 2.0)); }
      else if (aBlink.y > 0.5) k = 0.10 + 1.6 * smoothstep(0.30, 0.0, abs(fract(t * 0.55 + s) - 0.5) - 0.02);
      float back = min(1.0, aColor.w / size);
      vC = aColor.rgb * k * mix(1.0, back, 0.45) * exp(-hazeDepth(v) * 0.75) * (1.0 - hazeEdge(v)) * smoothstep(2.0, 14.0, d);
      vQ = position.xy * 2.0;
      c.xy += position.xy * size;
      gl_Position = projectionMatrix * c;
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vQ; varying vec3 vC;
    void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (r * r * r * 1.3 + smoothstep(0.86, 0.94, r) * 1.5), 1.0); }`,
});

/** Bands of light with writing on them that turn round a tower. aRect: atlas cell; aA: colour and spin. */
export const holoMaterial = (texture) => new THREE.ShaderMaterial({
  ...additive, side: THREE.DoubleSide,
  uniforms: { ...shared, uMap: { value: texture } },
  vertexShader: /* glsl */ `
    attribute vec4 aRect; attribute vec4 aA; varying vec3 vWorld; varying vec2 vQ; varying vec2 vDim; flat varying vec4 vRect; flat varying vec4 vA;
    void main() { vQ = uv; vRect = aRect; vA = aA; vDim = vec2(length(instanceMatrix[0].xyz) * 3.14159, length(instanceMatrix[1].xyz)); ${PLACE} }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec2 vQ; varying vec2 vDim; flat varying vec4 vRect; flat varying vec4 vA;
    uniform sampler2D uMap; uniform float uTime;
    ${HAZE}
    void main() {
      float n = max(2.0, floor(vDim.x / (vDim.y * 4.6)));
      float u = (gl_FrontFacing ? vQ.x : 1.0 - vQ.x) * n + uTime * vA.w * n * (gl_FrontFacing ? 0.16 : -0.16);
      vec2 q = vec2(fract(u) * 1.12 - 0.06, vQ.y);
      float ink = q.x > 0.0 && q.x < 1.0 ? textureGrad(uMap, vRect.xy + q * vRect.zw, dFdx(u) * vec2(vRect.z, 0.0), dFdy(vQ) * vRect.zw).r : 0.0;
      float line = 0.72 + 0.28 * sin(vQ.y * vDim.y * 9.0 + uTime * 6.0);
      float rail = smoothstep(0.05, 0.0, min(vQ.y, 1.0 - vQ.y)) * 0.8;
      float blip = step(0.02, fract(sin(floor(uTime * 9.0) * 12.9) * 437.5));
      vec3 v = vWorld - cameraPosition;
      gl_FragColor = vec4(vA.rgb * (ink * 1.5 * line + rail + 0.05) * blip * (gl_FrontFacing ? 1.0 : 0.35) * exp(-hazeDepth(v) * 0.8) * (1.0 - hazeEdge(v)), 1.0);
    }`,
});

/** Koi the size of an airliner, made of light. aA: seed, length, radius of the circle they swim, second seed. */
export const fishMaterial = () => new THREE.ShaderMaterial({
  ...additive, side: THREE.DoubleSide,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aA; varying vec3 vWorld; varying vec3 vN; varying vec2 vQ; varying float vSeed; uniform float uTime;
    void main() {
      vec3 p = position;
      float t = p.z + 0.5;
      p.x += sin(t * 5.5 - uTime * 2.1 + aA.x * 9.0) * 0.11 * t * t;
      p *= aA.y;
      float way = aA.w < 0.5 ? -1.0 : 1.0;
      float a = aA.x * 6.2831853 + way * uTime * 7.0 / aA.z;
      // Bend the body along the circle.
      float b = a - way * p.z / aA.z;
      float r = aA.z + p.x * way;
      vec4 w = modelMatrix * instanceMatrix * vec4(cos(b) * r, p.y + sin(uTime * 0.4 + aA.x * 20.0) * 9.0, sin(b) * r, 1.0);
      vec3 out_ = vec3(cos(b), 0.0, sin(b));
      vN = normalize(out_ * normal.x * way + vec3(0.0, normal.y, 0.0));
      vWorld = w.xyz; vQ = uv; vSeed = aA.x;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying vec2 vQ; varying float vSeed; uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    void main() {
      vec3 v = vWorld - cameraPosition;
      float rim = 1.0 - abs(dot(normalize(vN), normalize(v)));
      bool fin = vQ.y > 1.5;
      float patchy = smoothstep(0.48, 0.56, texture2D(uNoise, vec2(vQ.x * 0.35, vQ.y * 0.22) + vSeed * 7.0).r);
      vec3 c = mix(vec3(0.55, 0.85, 1.0), vec3(1.6, 0.34, 0.08), patchy);
      vec2 s = vQ * vec2(34.0, 16.0); s.x += 0.5 * mod(floor(s.y), 2.0);
      float scale = smoothstep(0.30, 0.52, length(fract(s) - 0.5));
      float a = fin ? 0.30 + 0.30 * step(0.6, fract(vQ.y * 60.0)) : 0.16 + 0.95 * pow(rim, 1.6) + 0.22 * scale;
      if (!fin && length((vQ - vec2(0.085, 0.10)) * vec2(1.0, 0.36)) < 0.012) a = 2.5;
      float line = 0.66 + 0.34 * sin(vWorld.y * 5.5 - uTime * 9.0);
      gl_FragColor = vec4(c * a * line * 0.80 * exp(-hazeDepth(v) * 0.8) * (1.0 - hazeEdge(v)) * smoothstep(12.0, 60.0, length(v)), 1.0);
    }`,
});

/** Searchlights. aA: seed, length, width at the far end, second seed. */
export const beamMaterial = () => new THREE.ShaderMaterial({
  ...additive, side: THREE.DoubleSide,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aA; varying vec3 vWorld; varying vec3 vN; varying float vT; uniform float uTime;
    void main() {
      float a = aA.x * 6.2831853 + uTime * (0.16 + 0.14 * aA.w), lean = 0.32 + 0.24 * sin(uTime * 0.23 + aA.w * 30.0);
      vec3 up = normalize(vec3(cos(a) * lean, 1.0, sin(a) * lean));
      vec3 x = normalize(cross(up, vec3(0.0, 0.0, 1.0))), z = cross(x, up);
      vec3 p = x * position.x * aA.z + z * position.z * aA.z + up * position.y * aA.y;
      vN = x * position.x + z * position.z; vT = position.y;
      vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vWorld; varying vec3 vN; varying float vT; uniform sampler2D uNoise; uniform float uTime;
    ${HAZE}
    void main() {
      vec3 v = vWorld - cameraPosition;
      float soft = abs(dot(normalize(vN), normalize(v)));
      float smoke = 0.55 + 0.9 * texture2D(uNoise, vec2(vT * 0.8, uTime * 0.01) + vN.xz * 0.05).r;
      float a = pow(soft, 2.2) * pow(1.0 - vT, 1.6) * smoke * 0.20;
      gl_FragColor = vec4(vec3(0.75, 0.90, 1.0) * a * exp(-hazeDepth(v) * 0.6) * (1.0 - hazeEdge(v)) * smoothstep(60.0, 420.0, length(v)), 1.0);
    }`,
});

/** Additive soft dot, for lamps, engine bloom and sparks. aColor.w is size. */
export const flareMaterial = () => new THREE.ShaderMaterial({
  ...additive,
  uniforms: shared,
  vertexShader: /* glsl */ `
    attribute vec4 aColor; varying vec2 vQ; varying vec3 vC;
    void main() {
      vec4 c = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vQ = position.xy * 2.0; vC = aColor.rgb;
      c.xy += position.xy * aColor.w;
      gl_Position = projectionMatrix * c;
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vQ; varying vec3 vC;
    void main() { float r = max(0.0, 1.0 - length(vQ)); gl_FragColor = vec4(vC * (r * r * r), 1.0); }`,
});
