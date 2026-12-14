/* ============================================================================
 * Native 3D 100-Flying-Swords Array Loading Engine (Zero Third-Party 3D Libs)
 *
 * Uses raw WebGL2 / WebGL1 with custom GLSL shaders, procedural 3D faceted
 * sword geometry (diamond blade, swept winged crossguard, hexagonal grip,
 * crystal pommel, core gem), cubic-Bezier helical fly-in trajectories from
 * deep 3D distance, multi-tier 3D sword array formation (12 + 28 + 30 + 30 = 100),
 * 3D billboarded sword-qi ribbon trails, procedural 3D sacred rune array rings,
 * and 3D ambient spirit particles.
 *
 * Includes a native 3D Canvas 2D perspective-projection fallback when WebGL
 * is unavailable, and safe no-op lifecycle in headless/mock DOM environments.
 * ============================================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.SwordArrayLoading = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SWORD_COUNT = 100;
  const TRAIL_LENGTH = 14;
  const PARTICLE_COUNT = 260;

  // 4 concentric 3D tiers: 12 + 28 + 30 + 30 = 100 swords
  const FORMATION_TIERS = [
    {
      name: 'inner',
      count: 12,
      radius: 1.95,
      z: 1.35,
      scale: 0.84,
      rotSpeed: 0.64,
      swirlAngle: 0.22,
      forwardCant: 0.36,
      bladeRoll: 0.48,
      hueMix: 0.0,
      delayMin: 0.0,
      delayMax: 0.28,
      durMin: 0.88,
      durMax: 1.14,
      waveAmp: 0.14
    },
    {
      name: 'middle',
      count: 28,
      radius: 3.65,
      z: -0.25,
      scale: 0.90,
      rotSpeed: -0.46,
      swirlAngle: -0.26,
      forwardCant: 0.28,
      bladeRoll: -0.44,
      hueMix: 0.48,
      delayMin: 0.08,
      delayMax: 0.56,
      durMin: 0.96,
      durMax: 1.30,
      waveAmp: 0.20,
      gyroTilt: true
    },
    {
      name: 'outerA',
      count: 30,
      radius: 5.35,
      z: -1.95,
      scale: 0.95,
      rotSpeed: 0.26,
      swirlAngle: 0.16,
      forwardCant: 0.44,
      bladeRoll: 0.36,
      hueMix: 0.80,
      delayMin: 0.16,
      delayMax: 0.78,
      durMin: 1.06,
      durMax: 1.44,
      waveAmp: 0.26
    },
    {
      name: 'outerB',
      count: 30,
      radius: 6.75,
      z: -3.75,
      scale: 1.02,
      rotSpeed: -0.18,
      swirlAngle: -0.14,
      forwardCant: 0.34,
      bladeRoll: -0.32,
      hueMix: 1.0,
      delayMin: 0.24,
      delayMax: 0.98,
      durMin: 1.12,
      durMax: 1.54,
      waveAmp: 0.32,
      angleOffset: Math.PI / 30
    }
  ];

  // ==========================================================================
  // Deterministic PRNG (clean repeatable aesthetics, zero external deps)
  // ==========================================================================
  function createRng(seed) {
    let state = (seed >>> 0) || 1;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ==========================================================================
  // Native 3D Math Utilities (Right-Handed Column-Major Matrices)
  // ==========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function mat4Perspective(out, fovY, aspect, near, far) {
    const f = 1.0 / Math.tan(fovY * 0.5);
    const nf = 1.0 / (near - far);
    out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
    out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
    out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
    out[12] = 0; out[13] = 0; out[14] = (2 * far * near) * nf; out[15] = 0;
    return out;
  }

  function mat4LookAt(out, ex, ey, ez, tx, ty, tz, ux, uy, uz) {
    let zx = ex - tx, zy = ey - ty, zz = ez - tz;
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = uy * zz - uz * zy;
    let xy = uz * zx - ux * zz;
    let xz = ux * zy - uy * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < 1e-6) {
      xx = 1; xy = 0; xz = 0;
    } else {
      xx /= len; xy /= len; xz /= len;
    }

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * ex + xy * ey + xz * ez);
    out[13] = -(yx * ex + yy * ey + yz * ez);
    out[14] = -(zx * ex + zy * ey + zz * ez);
    out[15] = 1;
    return out;
  }

  function mat4Multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let i = 0; i < 4; i++) {
      const bi = i * 4;
      const b0 = b[bi], b1 = b[bi + 1], b2 = b[bi + 2], b3 = b[bi + 3];
      out[bi]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
      out[bi + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
      out[bi + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
      out[bi + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
    }
    return out;
  }

  function rotateXY(x, y, z, rx, ry, out) {
    // Rotate around X then Y
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    const cy = Math.cos(ry), sy = Math.sin(ry);
    out[0] = x * cy + z1 * sy;
    out[1] = y1;
    out[2] = -x * sy + z1 * cy;
    return out;
  }

  function buildOrthonormalBasis(fx, fy, fz, ux, uy, uz, rollRad, outRight, outUp, outFwd) {
    const fl = Math.hypot(fx, fy, fz) || 1;
    const nfx = fx / fl, nfy = fy / fl, nfz = fz / fl;

    let rux = ux, ruy = uy, ruz = uz;
    const ul = Math.hypot(rux, ruy, ruz);
    if (ul < 1e-5) {
      rux = 0; ruy = 1; ruz = 0;
    } else {
      rux /= ul; ruy /= ul; ruz /= ul;
    }

    if (Math.abs(nfx * rux + nfy * ruy + nfz * ruz) > 0.96) {
      rux = Math.abs(nfy) < 0.9 ? 0 : 1;
      ruy = Math.abs(nfy) < 0.9 ? 1 : 0;
      ruz = 0;
    }

    // Right = normalize(cross(refUp, Fwd))
    let rx = ruy * nfz - ruz * nfy;
    let ry = ruz * nfx - rux * nfz;
    let rz = rux * nfy - ruy * nfx;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;

    // True Up = cross(Fwd, Right)
    let tx = nfy * rz - nfz * ry;
    let ty = nfz * rx - nfx * rz;
    let tz = nfx * ry - nfy * rx;

    if (rollRad !== 0) {
      const cr = Math.cos(rollRad);
      const sr = Math.sin(rollRad);
      const nrx = rx * cr + tx * sr;
      const nry = ry * cr + ty * sr;
      const nrz = rz * cr + tz * sr;
      const ntx = -rx * sr + tx * cr;
      const nty = -ry * sr + ty * cr;
      const ntz = -rz * sr + tz * cr;
      rx = nrx; ry = nry; rz = nrz;
      tx = ntx; ty = nty; tz = ntz;
    }

    outRight[0] = rx; outRight[1] = ry; outRight[2] = rz;
    outUp[0] = tx; outUp[1] = ty; outUp[2] = tz;
    outFwd[0] = nfx; outFwd[1] = nfy; outFwd[2] = nfz;
  }

  // ==========================================================================
  // Procedural 3D Chinese Flying Sword (仙剑) Geometry Generator
  // Local Space: +Z = blade tip, -Z = pommel, ±X = blade edges, ±Y = spine ridge
  // Vertex Format: [x, y, z, nx, ny, nz, materialId, bladeCoord] (8 floats)
  // ==========================================================================
  function createSwordMeshData() {
    const verts = [];

    function pushTriOutward(p0, p1, p2, center, matId, b0, b1, b2) {
      const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-7) return;
      nx /= nl; ny /= nl; nz /= nl;

      const cx = (p0[0] + p1[0] + p2[0]) / 3 - center[0];
      const cy = (p0[1] + p1[1] + p2[1]) / 3 - center[1];
      const cz = (p0[2] + p1[2] + p2[2]) / 3 - center[2];

      let v0 = p0, v1 = p1, v2 = p2;
      let c0 = b0, c1 = b1, c2 = b2;
      if (nx * cx + ny * cy + nz * cz < 0) {
        nx = -nx; ny = -ny; nz = -nz;
        v1 = p2; v2 = p1;
        c1 = b2; c2 = b1;
      }

      verts.push(
        v0[0], v0[1], v0[2], nx, ny, nz, matId, c0,
        v1[0], v1[1], v1[2], nx, ny, nz, matId, c1,
        v2[0], v2[1], v2[2], nx, ny, nz, matId, c2
      );
    }

    function pushQuadOutward(a, b, c, d, center, matId, ba, bb, bc, bd) {
      pushTriOutward(a, b, c, center, matId, ba, bb, bc);
      pushTriOutward(a, c, d, center, matId, ba, bc, bd);
    }

    function diamondRing(z, w, h) {
      return [
        [w, 0, z],
        [0, h, z],
        [-w, 0, z],
        [0, -h, z]
      ];
    }

    // 1) Double-edged 3D Diamond Blade (matId = 0.0)
    const bladeRings = [
      { pts: diamondRing(-0.10, 0.098, 0.044), b: 0.0, z: -0.10 },
      { pts: diamondRing(0.48, 0.086, 0.037), b: 0.42, z: 0.48 },
      { pts: diamondRing(0.98, 0.066, 0.027), b: 0.78, z: 0.98 }
    ];
    for (let r = 0; r < bladeRings.length - 1; r++) {
      const r0 = bladeRings[r];
      const r1 = bladeRings[r + 1];
      const midCenter = [0, 0, (r0.z + r1.z) * 0.5];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        pushQuadOutward(r0.pts[i], r0.pts[j], r1.pts[j], r1.pts[i], midCenter, 0.0, r0.b, r0.b, r1.b, r1.b);
      }
    }
    // Sharp 3D Blade Tip (剑锋)
    const lastRing = bladeRings[bladeRings.length - 1];
    const tipPt = [0, 0, 1.44];
    const tipCenter = [0, 0, 1.05];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      pushTriOutward(lastRing.pts[i], lastRing.pts[j], tipPt, tipCenter, 0.0, lastRing.b, lastRing.b, 1.0);
    }

    // 2) Sculpted 3D Winged Crossguard (展翼剑格, matId = 1.0)
    const guardBack = diamondRing(-0.23, 0.13, 0.066);
    const guardFront = diamondRing(-0.08, 0.12, 0.060);
    const guardCenter = [0, 0, -0.155];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      pushQuadOutward(guardBack[i], guardBack[j], guardFront[j], guardFront[i], guardCenter, 1.0, 0, 0, 0, 0);
    }
    // End caps of central guard collar
    pushTriOutward(guardBack[0], guardBack[1], guardBack[2], guardCenter, 1.0, 0, 0, 0);
    pushTriOutward(guardBack[0], guardBack[2], guardBack[3], guardCenter, 1.0, 0, 0, 0);
    pushTriOutward(guardFront[0], guardFront[1], guardFront[2], guardCenter, 1.0, 0, 0, 0);
    pushTriOutward(guardFront[0], guardFront[2], guardFront[3], guardCenter, 1.0, 0, 0, 0);

    // Swept Left & Right Guard Wings (剑格双翼)
    for (const side of [-1, 1]) {
      const basePts = [
        [side * 0.10, 0, -0.21],
        [side * 0.10, 0.052, -0.14],
        [side * 0.10, 0, -0.07],
        [side * 0.10, -0.052, -0.14]
      ];
      const wingTip = [side * 0.33, 0, -0.01];
      const wingCenter = [side * 0.14, 0, -0.12];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        pushTriOutward(basePts[i], basePts[j], wingTip, wingCenter, 1.0, 0, 0, 0.25);
      }
    }

    // 3) Luminous Core Gem on Crossguard (护手灵珠, matId = 3.0)
    for (const faceY of [-1, 1]) {
      const gemBase = [
        [0.056, faceY * 0.048, -0.155],
        [0, faceY * 0.048, -0.095],
        [-0.056, faceY * 0.048, -0.155],
        [0, faceY * 0.048, -0.215]
      ];
      const gemApex = [0, faceY * 0.088, -0.155];
      const gemCenter = [0, faceY * 0.03, -0.155];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        pushTriOutward(gemBase[i], gemBase[j], gemApex, gemCenter, 3.0, 0.5, 0.5, 1.0);
      }
    }

    // 4) Hexagonal Tapered Grip (六棱剑柄, matId = 2.0)
    const gripSegs = 6;
    const gripBack = [];
    const gripMid = [];
    const gripFront = [];
    for (let i = 0; i < gripSegs; i++) {
      const a = (i / gripSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      gripBack.push([ca * 0.035, sa * 0.035, -0.66]);
      gripMid.push([ca * 0.041, sa * 0.041, -0.44]);
      gripFront.push([ca * 0.045, sa * 0.045, -0.22]);
    }
    for (let i = 0; i < gripSegs; i++) {
      const j = (i + 1) % gripSegs;
      pushQuadOutward(gripBack[i], gripBack[j], gripMid[j], gripMid[i], [0, 0, -0.55], 2.0, 0, 0, 0, 0);
      pushQuadOutward(gripMid[i], gripMid[j], gripFront[j], gripFront[i], [0, 0, -0.33], 2.0, 0, 0, 0, 0);
    }

    // 5) Faceted Gold Pommel (棱晶剑首, matId = 1.0)
    const pommelRing = diamondRing(-0.71, 0.074, 0.062);
    const pommelFront = [0, 0, -0.63];
    const pommelTail = [0, 0, -0.84];
    const pommelCenter = [0, 0, -0.72];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      pushTriOutward(pommelRing[i], pommelRing[j], pommelFront, pommelCenter, 1.0, 0, 0, 0);
      pushTriOutward(pommelRing[i], pommelRing[j], pommelTail, pommelCenter, 1.0, 0, 0, 0);
    }

    return {
      vertices: new Float32Array(verts),
      vertexCount: verts.length / 8,
      strideFloats: 8
    };
  }

  // ==========================================================================
  // 100-Sword Simulation State & Formation Choreography
  // ==========================================================================
  function createSwordSpecs(seed = 20261202) {
    const rng = createRng(seed);
    const swords = [];
    let index = 0;

    // 6 distant celestial sky streams from which the 100 flying swords arrive
    const streams = [
      { angle: 0.48, radMin: 20, radMax: 44, yBias: 14, zMin: -118, zMax: -74, swirlSign: 1 },
      { angle: Math.PI - 0.48, radMin: 20, radMax: 44, yBias: 14, zMin: -118, zMax: -74, swirlSign: -1 },
      { angle: -0.52, radMin: 22, radMax: 46, yBias: -10, zMin: -124, zMax: -78, swirlSign: -1 },
      { angle: Math.PI + 0.52, radMin: 22, radMax: 46, yBias: -10, zMin: -124, zMax: -78, swirlSign: 1 },
      { angle: Math.PI * 0.5, radMin: 14, radMax: 34, yBias: 20, zMin: -128, zMax: -82, swirlSign: 1 },
      { angle: -Math.PI * 0.5, radMin: 12, radMax: 30, yBias: -15, zMin: -112, zMax: -72, swirlSign: -1 }
    ];

    for (let tierIdx = 0; tierIdx < FORMATION_TIERS.length; tierIdx++) {
      const tier = FORMATION_TIERS[tierIdx];
      const offset = tier.angleOffset || 0;

      for (let i = 0; i < tier.count; i++) {
        const frac = i / tier.count;
        const baseAngle = frac * Math.PI * 2 + offset;

        // Assign stream smoothly around the circle so streams interweave dramatically
        const stream = streams[(index + tierIdx * 2) % streams.length];
        const sAngle = stream.angle + (rng() - 0.5) * 0.72;
        const sRad = stream.radMin + rng() * (stream.radMax - stream.radMin);
        const startX = Math.cos(sAngle) * sRad;
        const startY = Math.sin(sAngle) * sRad * 0.72 + stream.yBias + (rng() - 0.5) * 10;
        const startZ = stream.zMin + rng() * (stream.zMax - stream.zMin);

        // Mid-flight helical control point P1
        const midAngle = baseAngle + stream.swirlSign * (0.95 + rng() * 0.75);
        const midRad = tier.radius * (2.3 + rng() * 1.45) + 4.0;
        const cp1X = Math.cos(midAngle) * midRad;
        const cp1Y = Math.sin(midAngle) * midRad * 0.85 + (rng() - 0.5) * 6.0;
        const cp1Z = startZ * 0.44 + (rng() - 0.5) * 12;

        // Smooth approach curve offset around target slot (evaluated relative to live target)
        const approachAngleDelta = -Math.sign(tier.rotSpeed || 1) * (0.52 + rng() * 0.35);
        const approachRadBoost = 2.4 + rng() * 2.1;
        const approachZBack = -(7.5 + rng() * 6.5);

        // Staggered arrival timing within tier wave
        const waveOrder = ((i * 7 + tierIdx * 3) % tier.count) / Math.max(1, tier.count - 1);
        const delay = tier.delayMin + waveOrder * (tier.delayMax - tier.delayMin) + rng() * 0.08;
        const duration = tier.durMin + rng() * (tier.durMax - tier.durMin);

        // Trail history buffer (x, y, z)
        const trail = new Float32Array(TRAIL_LENGTH * 3);
        for (let k = 0; k < TRAIL_LENGTH; k++) {
          trail[k * 3] = startX;
          trail[k * 3 + 1] = startY;
          trail[k * 3 + 2] = startZ;
        }

        swords.push({
          index,
          tierIdx,
          tier,
          baseAngle,
          scale: tier.scale * (0.94 + rng() * 0.12),
          hueMix: clamp(tier.hueMix + (rng() - 0.5) * 0.12, 0, 1),
          pulsePhase: rng() * Math.PI * 2,
          flightRollRate: (rng() > 0.5 ? 1 : -1) * (5.2 + rng() * 4.5),
          delay,
          duration,
          startX, startY, startZ,
          cp1X, cp1Y, cp1Z,
          approachAngleDelta,
          approachRadBoost,
          approachZBack,
          // Live runtime state
          x: startX, y: startY, z: startZ,
          rx: 1, ry: 0, rz: 0,
          ux: 0, uy: 1, uz: 0,
          fx: 0, fy: 0, fz: 1,
          progress: 0,
          locked: false,
          lockTime: -1,
          glow: 0.6,
          alpha: 0,
          trail,
          trailInitialized: false,
          trailHeadWidth: 0.12
        });
        index++;
      }
    }

    return swords;
  }

  function createParticles(seed = 884813) {
    const rng = createRng(seed);
    const list = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const a = rng() * Math.PI * 2;
      const r = 1.2 + Math.pow(rng(), 0.65) * 14.5;
      list.push({
        angle: a,
        radius: r,
        z: -68 + rng() * 82,
        speedZ: 6.5 + rng() * 14.0,
        orbitSpeed: (rng() > 0.5 ? 1 : -1) * (0.12 + rng() * 0.35),
        size: 1.6 + rng() * 3.4,
        hueMix: rng(),
        phase: rng() * Math.PI * 2
      });
    }
    return list;
  }

  // Reusable scratch vectors to eliminate per-frame GC allocations
  const _tmpPos = new Float32Array(3);
  const _tmpFwd = new Float32Array(3);
  const _tmpUp = new Float32Array(3);
  const _tmpR = new Float32Array(3);
  const _tmpU = new Float32Array(3);
  const _tmpF = new Float32Array(3);
  const _tmpRot = new Float32Array(3);

  function computeFormationSlot(sword, simTime, globalBreath, dissolveFactor, outPos, outFwd, outUp) {
    const tier = sword.tier;
    const angle = sword.baseAngle + simTime * tier.rotSpeed;
    const wave = Math.sin(angle * 3.0 - simTime * 2.2 + sword.tierIdx * 1.1);
    const breathRadius = tier.radius + globalBreath * (0.14 + sword.tierIdx * 0.06) + wave * tier.waveAmp * 0.35;

    // Gentle radial expansion when dissolving out
    const expand = 1.0 + dissolveFactor * dissolveFactor * (0.55 + sword.tierIdx * 0.22);
    const rad = breathRadius * expand;

    let lx = Math.cos(angle) * rad;
    let ly = Math.sin(angle) * rad;
    let lz = tier.z + wave * tier.waveAmp + dissolveFactor * dissolveFactor * (3.2 + sword.tierIdx * 1.1);

    // Target orientation in ring plane: radially outward with swirl & forward cant
    const dirAngle = angle + tier.swirlAngle;
    const cantCos = Math.cos(tier.forwardCant);
    const cantSin = Math.sin(tier.forwardCant);
    let dfx = Math.cos(dirAngle) * cantCos;
    let dfy = Math.sin(dirAngle) * cantCos;
    let dfz = cantSin;

    // Up reference points roughly forward + tangential so beveled blade catches keylight
    let dux = -Math.sin(dirAngle) * 0.55;
    let duy = Math.cos(dirAngle) * 0.55;
    let duz = 0.84;

    // Apply 3D gyroscopic tilt to middle armillary tier + heroic subtle 3D perspective angle
    let tiltX = 0.20 + 0.07 * Math.sin(simTime * 0.45);
    let tiltY = 0.12 * Math.cos(simTime * 0.35);
    if (tier.gyroTilt) {
      tiltX += 0.28 * Math.cos(simTime * 0.52);
      tiltY += 0.26 * Math.sin(simTime * 0.44);
    }

    rotateXY(lx, ly, lz, tiltX, tiltY, _tmpRot);
    outPos[0] = _tmpRot[0];
    outPos[1] = _tmpRot[1] + 0.98; // Lift grand sword array cleanly above bottom HUD with top breathing room
    outPos[2] = _tmpRot[2];

    rotateXY(dfx, dfy, dfz, tiltX, tiltY, outFwd);
    rotateXY(dux, duy, duz, tiltX, tiltY, outUp);
  }

  function stepSword(sword, simTime, shiftTrail, globalBreath, dissolveFactor, energyPulse) {
    // Compute live formation destination slot
    computeFormationSlot(sword, simTime, globalBreath, dissolveFactor, _tmpPos, _tmpFwd, _tmpUp);
    const tx = _tmpPos[0], ty = _tmpPos[1], tz = _tmpPos[2];
    const formFx = _tmpFwd[0], formFy = _tmpFwd[1], formFz = _tmpFwd[2];
    const formUx = _tmpUp[0], formUy = _tmpUp[1], formUz = _tmpUp[2];

    const rawT = (simTime - sword.delay) / sword.duration;

    if (rawT <= 0) {
      sword.progress = 0;
      sword.alpha = 0;
      sword.x = sword.startX;
      sword.y = sword.startY;
      sword.z = sword.startZ;
      return;
    }

    const clampedT = rawT >= 1 ? 1 : rawT;
    sword.progress = clampedT;

    let px, py, pz;
    let fx, fy, fz;
    let ux, uy, uz;
    let rollRad = sword.tier.bladeRoll;

    if (clampedT < 1) {
      // Quintic-like smooth deceleration curve (blazing entry, graceful formation brake)
      const inv = 1 - clampedT;
      const u = 1 - Math.pow(inv, 3.15);
      const om = 1 - u;
      const om2 = om * om;
      const u2 = u * u;

      // Dynamic approach control point P2 smoothly curving into live formation slot
      const liveAngle = sword.baseAngle + simTime * sword.tier.rotSpeed + sword.approachAngleDelta;
      const liveRad = sword.tier.radius + sword.approachRadBoost;
      const cp2X = Math.cos(liveAngle) * liveRad;
      const cp2Y = Math.sin(liveAngle) * liveRad + 0.98;
      const cp2Z = tz + sword.approachZBack;

      // Cubic Bezier position P(u)
      const b0 = om2 * om;
      const b1 = 3 * om2 * u;
      const b2 = 3 * om * u2;
      const b3 = u2 * u;

      px = b0 * sword.startX + b1 * sword.cp1X + b2 * cp2X + b3 * tx;
      py = b0 * sword.startY + b1 * sword.cp1Y + b2 * cp2Y + b3 * ty;
      pz = b0 * sword.startZ + b1 * sword.cp1Z + b2 * cp2Z + b3 * tz;

      // Analytic Cubic Bezier velocity tangent dP/du
      let vx = 3 * om2 * (sword.cp1X - sword.startX) + 6 * om * u * (cp2X - sword.cp1X) + 3 * u2 * (tx - cp2X);
      let vy = 3 * om2 * (sword.cp1Y - sword.startY) + 6 * om * u * (cp2Y - sword.cp1Y) + 3 * u2 * (ty - cp2Y);
      let vz = 3 * om2 * (sword.cp1Z - sword.startZ) + 6 * om * u * (cp2Z - sword.cp1Z) + 3 * u2 * (tz - cp2Z);
      const vl = Math.hypot(vx, vy, vz) || 1;
      vx /= vl; vy /= vl; vz /= vl;

      // Smoothly blend flight velocity tangent into formation posture during last 30% of arrival
      const alignBlend = smoothstep(0.66, 1.0, clampedT);
      // Avoid anti-parallel cancellation when blending directions
      let bfX = vx * (1 - alignBlend) + formFx * alignBlend;
      let bfY = vy * (1 - alignBlend) + formFy * alignBlend;
      let bfZ = vz * (1 - alignBlend) + formFz * alignBlend;
      const bfl = Math.hypot(bfX, bfY, bfZ);
      if (bfl < 0.05) {
        // Orthogonal nudge to break anti-parallel cancellation cleanly
        bfX += 0.25;
        bfY += 0.25;
      }
      fx = bfX; fy = bfY; fz = bfZ;

      ux = formUx * alignBlend;
      uy = 1.0 * (1 - alignBlend) + formUy * alignBlend;
      uz = formUz * alignBlend;

      // Dramatic barrel roll during flight, settling smoothly into crisp blade cant
      rollRad = sword.flightRollRate * inv * inv * (1 - alignBlend) + sword.tier.bladeRoll * alignBlend;
      sword.alpha = smoothstep(0.0, 0.10, clampedT);
      sword.trailHeadWidth = 0.25 * (1 - alignBlend * 0.62);
      sword.glow = 1.05 + 0.55 * (1 - clampedT) + energyPulse * 0.35;
    } else {
      if (!sword.locked) {
        sword.locked = true;
        sword.lockTime = simTime;
      }
      px = tx; py = ty; pz = tz;
      fx = formFx; fy = formFy; fz = formFz;
      ux = formUx; uy = formUy; uz = formUz;

      const sinceLock = Math.max(0, simTime - sword.lockTime);
      const lockFlash = Math.exp(-sinceLock * 4.5);
      const harmonic = 0.5 + 0.5 * Math.sin(simTime * 3.2 - sword.baseAngle * 2.0 + sword.pulsePhase);
      sword.glow = 0.60 + harmonic * 0.38 + lockFlash * 1.15 + energyPulse * 0.65;
      sword.alpha = 1.0;
      sword.trailHeadWidth = 0.088 + lockFlash * 0.085;
    }

    // Apply dissolve fade-out
    sword.alpha *= (1.0 - smoothstep(0.05, 1.0, dissolveFactor));

    buildOrthonormalBasis(fx, fy, fz, ux, uy, uz, rollRad, _tmpR, _tmpU, _tmpF);
    sword.x = px; sword.y = py; sword.z = pz;
    sword.rx = _tmpR[0]; sword.ry = _tmpR[1]; sword.rz = _tmpR[2];
    sword.ux = _tmpU[0]; sword.uy = _tmpU[1]; sword.uz = _tmpU[2];
    sword.fx = _tmpF[0]; sword.fy = _tmpF[1]; sword.fz = _tmpF[2];

    // Record sword-qi tail position in trail ring buffer (anchor near pommel/blade core)
    const tailX = px - sword.fx * (0.48 * sword.scale);
    const tailY = py - sword.fy * (0.48 * sword.scale);
    const tailZ = pz - sword.fz * (0.48 * sword.scale);

    const trail = sword.trail;
    if (!sword.trailInitialized) {
      for (let k = 0; k < TRAIL_LENGTH; k++) {
        trail[k * 3] = tailX;
        trail[k * 3 + 1] = tailY;
        trail[k * 3 + 2] = tailZ;
      }
      sword.trailInitialized = true;
    } else {
      if (shiftTrail) {
        // Shift trail positions at a fixed ~60Hz cadence so trail length is consistent on 60Hz/120Hz/144Hz displays
        for (let k = TRAIL_LENGTH - 1; k > 0; k--) {
          const dst = k * 3;
          const src = (k - 1) * 3;
          trail[dst] = trail[src];
          trail[dst + 1] = trail[src + 1];
          trail[dst + 2] = trail[src + 2];
        }
      }
      trail[0] = tailX;
      trail[1] = tailY;
      trail[2] = tailZ;
    }
  }

  // ==========================================================================
  // GLSL Shaders (GLSL ES 1.00 — works natively in both WebGL2 and WebGL1)
  // ==========================================================================
  const SWORD_VS = `
    precision highp float;
    attribute vec3 aPos;
    attribute vec3 aNormal;
    attribute vec2 aMeta;
    attribute vec4 aM0;
    attribute vec4 aM1;
    attribute vec4 aM2;
    attribute vec4 aStyle;

    uniform mat4 uViewProj;

    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec2 vMeta;
    varying vec4 vStyle;

    void main() {
      vec3 worldPos = aPos.x * aM0.xyz + aPos.y * aM1.xyz + aPos.z * aM2.xyz + vec3(aM0.w, aM1.w, aM2.w);
      vec3 worldNorm = normalize(aNormal.x * aM0.xyz + aNormal.y * aM1.xyz + aNormal.z * aM2.xyz);
      vWorldPos = worldPos;
      vNormal = worldNorm;
      vMeta = aMeta;
      vStyle = aStyle;
      gl_Position = uViewProj * vec4(worldPos, 1.0);
    }
  `;

  const SWORD_FS = `
    precision highp float;
    uniform vec3 uCamPos;
    uniform float uTime;

    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying vec2 vMeta;
    varying vec4 vStyle;

    vec3 getQiColor(float hueMix) {
      vec3 goldCyan = vec3(0.48, 0.94, 1.00);
      vec3 skyCyan  = vec3(0.24, 0.78, 1.00);
      vec3 indigoQi = vec3(0.54, 0.56, 1.00);
      if (hueMix < 0.5) {
        return mix(goldCyan, skyCyan, hueMix * 2.0);
      }
      return mix(skyCyan, indigoQi, (hueMix - 0.5) * 2.0);
    }

    void main() {
      float alpha = vStyle.w;
      if (alpha < 0.01) discard;

      vec3 N = normalize(vNormal);
      vec3 V = normalize(uCamPos - vWorldPos);
      // Ensure double-sided readability if viewed nearly edge-on
      if (dot(N, V) < 0.0) N = -N;

      float matId = vMeta.x;
      float bladeCoord = vMeta.y;
      float hueMix = vStyle.x;
      float glow = vStyle.y;
      float phase = vStyle.z;

      vec3 qiCol = getQiColor(hueMix);

      // Key light (upper front-right), cool rim light (back-left), and warm golden heart point light
      vec3 L1 = normalize(vec3(0.52, 0.76, 0.78));
      vec3 L2 = normalize(vec3(-0.72, -0.35, 0.58));
      vec3 coreVec = vec3(0.0, 0.98, 0.8) - vWorldPos;
      float coreDist = length(coreVec);
      vec3 LCore = coreVec / max(coreDist, 0.001);
      float coreAtten = 1.0 / (1.0 + 0.045 * coreDist * coreDist);

      float diff1 = max(dot(N, L1), 0.0);
      float diff2 = max(dot(N, L2), 0.0);
      float diffCore = max(dot(N, LCore), 0.0) * coreAtten;

      vec3 H1 = normalize(L1 + V);
      vec3 H2 = normalize(L2 + V);
      vec3 HCore = normalize(LCore + V);

      float fresnel = pow(max(1e-4, 1.0 - clamp(dot(N, V), 0.0, 1.0)), 2.4);

      vec3 color;
      if (matId < 0.5) {
        // Forged Celestial Steel Blade (寒霜灵剑)
        vec3 baseMetal = mix(vec3(0.76, 0.87, 0.98), vec3(0.92, 0.97, 1.00), bladeCoord * 0.7);
        float spec1 = pow(max(1e-4, dot(N, H1)), 54.0);
        float spec2 = pow(max(1e-4, dot(N, H2)), 28.0);
        float specCore = pow(max(1e-4, dot(N, HCore)), 36.0) * coreAtten;

        // Traveling qi shimmer along blade spine
        float qiWave = 0.5 + 0.5 * sin(bladeCoord * 11.0 - uTime * 5.2 + phase);
        float tipLuminance = smoothstep(0.45, 1.0, bladeCoord) * 0.48;

        color = baseMetal * (0.28 + diff1 * 0.72 + diff2 * 0.28);
        color += vec3(1.0, 0.99, 0.96) * spec1 * 1.35;
        color += qiCol * (spec2 * 0.55 + fresnel * (0.65 + glow * 0.75) + tipLuminance * (0.45 + glow * 0.65));
        color += qiCol * qiWave * (0.14 + glow * 0.22);
        color += vec3(1.0, 0.84, 0.48) * (diffCore * 0.45 + specCore * 0.9);
      } else if (matId < 1.5) {
        // Gilded Gold Crossguard & Pommel (鎏金剑格与剑首)
        vec3 goldBase = vec3(0.95, 0.74, 0.34);
        float spec1 = pow(max(1e-4, dot(N, H1)), 34.0);
        float specCore = pow(max(1e-4, dot(N, HCore)), 24.0) * coreAtten;
        color = goldBase * (0.34 + diff1 * 0.78 + diff2 * 0.22);
        color += vec3(1.0, 0.95, 0.76) * (spec1 * 1.15 + specCore * 0.65);
        color += vec3(0.98, 0.82, 0.45) * fresnel * (0.38 + glow * 0.22);
      } else if (matId < 2.5) {
        // Midnight Indigo Wrapped Grip (玄青剑柄)
        vec3 gripBase = vec3(0.11, 0.16, 0.30);
        float spec1 = pow(max(1e-4, dot(N, H1)), 16.0);
        color = gripBase * (0.42 + diff1 * 0.75 + diff2 * 0.25) + qiCol * (spec1 * 0.22 + fresnel * 0.35);
      } else {
        // Luminous Spirit Core Gem (护手灵珠)
        vec3 gemCol = mix(vec3(0.55, 0.96, 1.0), vec3(1.0, 0.88, 0.52), 1.0 - hueMix);
        color = gemCol * (1.25 + glow * 0.7) + vec3(1.0) * fresnel * 0.5;
      }

      // Subtle atmospheric depth tint so far-away swords emerge organically out of deep space
      float depthFog = smoothstep(26.0, 125.0, length(uCamPos - vWorldPos));
      color = mix(color, qiCol * 1.2, depthFog * 0.58);

      gl_FragColor = vec4(color, alpha);
    }
  `;

  // 3D Billboarded Sword-Qi Ribbon Trail Shaders
  const TRAIL_VS = `
    precision highp float;
    attribute vec3 aPos;
    attribute vec4 aTrailData; // (tAlongTrail, sideSign, hueMix, intensity)
    uniform mat4 uViewProj;

    varying vec4 vTrailData;

    void main() {
      vTrailData = aTrailData;
      gl_Position = uViewProj * vec4(aPos, 1.0);
    }
  `;

  const TRAIL_FS = `
    precision highp float;
    varying vec4 vTrailData;

    void main() {
      float t = vTrailData.x;
      float side = vTrailData.y;
      float hueMix = vTrailData.z;
      float intensity = vTrailData.w;

      // Luminous silk core across ribbon width
      float core = exp(-side * side * 3.8);
      float along = pow(max(1e-4, clamp(1.0 - t, 0.0, 1.0)), 1.45) * smoothstep(0.0, 0.07, t);
      float alpha = clamp(core * along * intensity, 0.0, 1.0);
      if (alpha < 0.004) discard;

      vec3 c0 = vec3(1.00, 0.84, 0.44); // Gold inner qi
      vec3 c1 = vec3(0.24, 0.86, 1.00); // Electric sky cyan
      vec3 c2 = vec3(0.52, 0.54, 1.00); // Star indigo
      vec3 col = hueMix < 0.5 ? mix(c0, c1, hueMix * 2.0) : mix(c1, c2, (hueMix - 0.5) * 2.0);
      col = mix(col, vec3(0.95, 0.99, 1.0), core * (1.0 - t) * 0.62);

      // Premultiplied output for true additive blending (ONE, ONE)
      gl_FragColor = vec4(col * alpha, alpha * 0.65);
    }
  `;

  // 3D Procedural Sacred Sword-Array Rune Plane Shaders
  const RUNE_VS = `
    precision highp float;
    attribute vec2 aCorner;
    uniform mat4 uViewProj;
    uniform mat4 uModel;
    varying vec2 vUv;

    void main() {
      vUv = aCorner;
      gl_Position = uViewProj * uModel * vec4(aCorner, 0.0, 1.0);
    }
  `;

  const RUNE_FS = `
    precision highp float;
    uniform float uTime;
    uniform float uLayer;
    uniform float uOpacity;
    uniform float uShockwave;

    varying vec2 vUv;

    float ringLine(float r, float target, float width) {
      return 1.0 - smoothstep(width * 0.15, width, abs(r - target));
    }

    // Distance to regular N-gon inscribed in circle of radius rad
    float polyRing(vec2 p, float rad, float sides, float thickness) {
      float len = length(p);
      if (len < 0.001) return 0.0;
      float a = atan(p.y, p.x);
      float sector = 6.2831853 / sides;
      float d = cos(floor(0.5 + a / sector) * sector - a) * len;
      return 1.0 - smoothstep(thickness * 0.15, thickness, abs(d - rad));
    }

    vec2 rot2(vec2 p, float a) {
      float c = cos(a), s = sin(a);
      return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    }

    void main() {
      float r = length(vUv);
      if (r > 1.0 || uOpacity < 0.005) discard;

      vec3 col = vec3(0.0);
      float glowMask = 0.0;

      if (uLayer < 0.5) {
        // Layer 0: Inner Sacred Array Core (天枢阵眼 + 八卦双星阵)
        vec2 p1 = rot2(vUv, uTime * 0.42);
        vec2 p2 = rot2(vUv, uTime * 0.42 + 0.785398); // +45 deg
        vec2 p3 = rot2(vUv, -uTime * 0.65);
        float a1 = r > 0.001 ? atan(p1.y, p1.x) : 0.0;
        float a3 = r > 0.001 ? atan(p3.y, p3.x) : 0.0;

        // Radiant star-heart core glow + concentric inner sigil
        float coreStar = exp(-r * r * 42.0) * (0.95 + 0.18 * sin(uTime * 5.0));
        float coreAura = exp(-r * r * 7.5) * (0.48 + 0.12 * sin(uTime * 3.4));
        float innerHalo = ringLine(r, 0.24, 0.015) * 0.85 + ringLine(r, 0.14, 0.010) * 0.65;
        float mainRing = ringLine(r, 0.68, 0.014) * 0.88 + ringLine(r, 0.76, 0.010) * 0.70;

        // Octagram (two interlocking rotated squares)
        float sq1 = polyRing(p1, 0.48, 4.0, 0.012);
        float sq2 = polyRing(p2, 0.48, 4.0, 0.012);

        // Bagua / 8-direction ticks between r=0.69 and r=0.75
        float tickBand = 1.0 - smoothstep(0.0, 0.038, abs(r - 0.72));
        float ticks = step(0.18, sin(a3 * 24.0)) * tickBand;

        // 8 golden-cyan energy rays radiating from the core
        float rayFade = smoothstep(0.12, 0.34, r) * (1.0 - smoothstep(0.64, 0.76, r));
        float radialRays = pow(max(1e-4, cos(a1 * 8.0)), 14.0) * rayFade * 0.55;

        // Expanding ignition shockwave
        float shock = ringLine(r, uShockwave, 0.036) * (1.0 - clamp(uShockwave, 0.0, 1.0)) * 1.1;

        vec3 gold = vec3(1.00, 0.84, 0.46);
        vec3 cyan = vec3(0.30, 0.88, 1.00);
        col += vec3(1.0, 0.96, 0.86) * coreStar * 1.05;
        col += mix(cyan, gold, 0.48) * coreAura * 0.85;
        col += gold * (sq1 + sq2) * 0.58;
        col += cyan * (innerHalo * 0.78 + mainRing * 0.82 + ticks * 0.48 + radialRays);
        col += vec3(0.82, 0.96, 1.0) * shock * 0.85;
        glowMask = coreStar + coreAura + innerHalo + mainRing + sq1 + sq2 + ticks + radialRays + shock;
      } else if (uLayer < 1.5) {
        // Layer 1: Middle Armillary Rune Track (八卦星轮光轨)
        vec2 p1 = rot2(vUv, -uTime * 0.32);
        vec2 p2 = rot2(vUv, uTime * 0.22);
        float a1 = r > 0.001 ? atan(p1.y, p1.x) : 0.0;
        float a2 = r > 0.001 ? atan(p2.y, p2.x) : 0.0;

        float rMain = ringLine(r, 0.74, 0.012);
        float rInner = ringLine(r, 0.64, 0.008) * (0.45 + 0.55 * step(0.0, sin(a1 * 14.0)));
        float rOuter = ringLine(r, 0.82, 0.010) * (0.5 + 0.5 * step(-0.2, sin(a2 * 28.0)));
        float hex = polyRing(p1, 0.63, 6.0, 0.008) * 0.42;
        float sweep = exp(-abs(r - 0.74) * 16.0) * (0.30 + 0.70 * pow(max(1e-4, 0.5 + 0.5 * sin(a1 * 4.0 + uTime * 2.5)), 3.0));

        vec3 cyan = vec3(0.24, 0.80, 1.00);
        vec3 indigo = vec3(0.50, 0.56, 1.00);
        col += cyan * (rMain * 0.75 + rOuter * 0.58 + sweep * 0.34);
        col += indigo * (rInner * 0.55 + hex);
        glowMask = rMain + rInner + rOuter + hex + sweep * 0.4;
      } else {
        // Layer 2: Outer Grand Mandate Ring (万剑归宗大阵阵纹)
        vec2 p1 = rot2(vUv, uTime * 0.16);
        vec2 p2 = rot2(vUv, -uTime * 0.11);
        float a1 = r > 0.001 ? atan(p1.y, p1.x) : 0.0;
        float a2 = r > 0.001 ? atan(p2.y, p2.x) : 0.0;

        float r1 = ringLine(r, 0.70, 0.009);
        float r2 = ringLine(r, 0.86, 0.011);
        float r3 = ringLine(r, 0.92, 0.007) * (0.4 + 0.6 * step(0.1, sin(a2 * 30.0)));
        float dodeca = polyRing(p1, 0.78, 12.0, 0.007) * 0.38;
        float arcBand = 1.0 - smoothstep(0.0, 0.038, abs(r - 0.89));
        float arcGlyph = step(0.35, sin(a1 * 30.0)) * arcBand * 0.50;
        float mistDelta = (r - 0.78) * 5.2;
        float ambientMist = exp(-mistDelta * mistDelta) * 0.16;

        vec3 indigo = vec3(0.46, 0.50, 1.00);
        vec3 cyan = vec3(0.28, 0.82, 0.98);
        col += indigo * (r1 * 0.62 + r2 * 0.76 + dodeca + ambientMist);
        col += cyan * (r3 * 0.56 + arcGlyph);
        glowMask = r1 + r2 + r3 + dodeca + arcGlyph + ambientMist;
      }

      float edgeFade = 1.0 - smoothstep(0.92, 1.0, r);
      float intensity = uOpacity * edgeFade;
      float outAlpha = clamp(glowMask * intensity, 0.0, 1.0);
      if (outAlpha < 0.003) discard;
      // Premultiplied output for true additive blending (ONE, ONE)
      gl_FragColor = vec4(col * intensity, outAlpha * 0.55);
    }
  `;

  // 3D Ambient Spirit Particles Shaders
  const PARTICLE_VS = `
    precision highp float;
    attribute vec3 aPos;
    attribute vec3 aMeta; // (size, hueMix, alpha)
    uniform mat4 uViewProj;
    uniform float uDpr;
    varying vec2 vColorAlpha;

    void main() {
      vec4 clip = uViewProj * vec4(aPos, 1.0);
      float dist = max(clip.w, 1.0);
      gl_PointSize = clamp((aMeta.x * 26.0 * uDpr) / dist, 1.2, 18.0);
      vColorAlpha = vec2(aMeta.y, aMeta.z);
      gl_Position = clip;
    }
  `;

  const PARTICLE_FS = `
    precision highp float;
    varying vec2 vColorAlpha;

    void main() {
      vec2 d = gl_PointCoord - vec2(0.5);
      float r2 = dot(d, d);
      if (r2 > 0.25) discard;
      float glow = exp(-r2 * 18.0);
      vec3 c0 = vec3(0.45, 0.90, 1.00);
      vec3 c1 = vec3(0.62, 0.58, 1.00);
      vec3 col = mix(c0, c1, vColorAlpha.x);
      float alpha = clamp(glow * vColorAlpha.y, 0.0, 1.0);
      gl_FragColor = vec4(col * alpha, alpha * 0.55);
    }
  `;

  // ==========================================================================
  // WebGL Program & Renderer
  // ==========================================================================
  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  function createWebGLBackend(canvas) {
    let gl = null;
    let isWebGL2 = false;
    const opts = { alpha: true, antialias: true, depth: true, powerPreference: 'high-performance', premultipliedAlpha: true };
    try {
      gl = canvas.getContext('webgl2', opts);
      if (gl) isWebGL2 = true;
    } catch { /* fallback to webgl1 */ }
    if (!gl) {
      try {
        gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
      } catch {
        gl = null;
      }
    }
    if (!gl) return null;

    const instExt = isWebGL2 ? null : gl.getExtension('ANGLE_instanced_arrays');
    const canInstance = isWebGL2 || !!instExt;

    const swordProg = createProgram(gl, SWORD_VS, SWORD_FS);
    const trailProg = createProgram(gl, TRAIL_VS, TRAIL_FS);
    const runeProg = createProgram(gl, RUNE_VS, RUNE_FS);
    const partProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS);

    if (!swordProg || !trailProg || !runeProg || !partProg) {
      if (swordProg) gl.deleteProgram(swordProg);
      if (trailProg) gl.deleteProgram(trailProg);
      if (runeProg) gl.deleteProgram(runeProg);
      if (partProg) gl.deleteProgram(partProg);
      return null;
    }

    // 1) Sword static mesh VBO + per-instance dynamic VBO (16 floats / sword)
    const mesh = createSwordMeshData();
    const swordMeshBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, swordMeshBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);

    const instanceData = new Float32Array(SWORD_COUNT * 16);
    const instanceBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, instanceData.byteLength, gl.DYNAMIC_DRAW);

    // 2) Trail dynamic VBO: SWORD_COUNT * (TRAIL_LENGTH - 1) * 6 vertices * 7 floats
    const maxTrailVerts = SWORD_COUNT * (TRAIL_LENGTH - 1) * 6;
    const trailData = new Float32Array(maxTrailVerts * 7);
    const trailBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
    gl.bufferData(gl.ARRAY_BUFFER, trailData.byteLength, gl.DYNAMIC_DRAW);

    // 3) Rune quad VBO
    const runeQuad = new Float32Array([
      -1, -1,  1, -1,  1, 1,
      -1, -1,  1,  1, -1, 1
    ]);
    const runeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, runeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, runeQuad, gl.STATIC_DRAW);

    // 4) Particles dynamic VBO (6 floats per particle)
    const partData = new Float32Array(PARTICLE_COUNT * 6);
    const partBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
    gl.bufferData(gl.ARRAY_BUFFER, partData.byteLength, gl.DYNAMIC_DRAW);

    // Cache locations
    const loc = {
      sword: {
        aPos: gl.getAttribLocation(swordProg, 'aPos'),
        aNormal: gl.getAttribLocation(swordProg, 'aNormal'),
        aMeta: gl.getAttribLocation(swordProg, 'aMeta'),
        aM0: gl.getAttribLocation(swordProg, 'aM0'),
        aM1: gl.getAttribLocation(swordProg, 'aM1'),
        aM2: gl.getAttribLocation(swordProg, 'aM2'),
        aStyle: gl.getAttribLocation(swordProg, 'aStyle'),
        uViewProj: gl.getUniformLocation(swordProg, 'uViewProj'),
        uCamPos: gl.getUniformLocation(swordProg, 'uCamPos'),
        uTime: gl.getUniformLocation(swordProg, 'uTime')
      },
      trail: {
        aPos: gl.getAttribLocation(trailProg, 'aPos'),
        aTrailData: gl.getAttribLocation(trailProg, 'aTrailData'),
        uViewProj: gl.getUniformLocation(trailProg, 'uViewProj')
      },
      rune: {
        aCorner: gl.getAttribLocation(runeProg, 'aCorner'),
        uViewProj: gl.getUniformLocation(runeProg, 'uViewProj'),
        uModel: gl.getUniformLocation(runeProg, 'uModel'),
        uTime: gl.getUniformLocation(runeProg, 'uTime'),
        uLayer: gl.getUniformLocation(runeProg, 'uLayer'),
        uOpacity: gl.getUniformLocation(runeProg, 'uOpacity'),
        uShockwave: gl.getUniformLocation(runeProg, 'uShockwave')
      },
      part: {
        aPos: gl.getAttribLocation(partProg, 'aPos'),
        aMeta: gl.getAttribLocation(partProg, 'aMeta'),
        uViewProj: gl.getUniformLocation(partProg, 'uViewProj'),
        uDpr: gl.getUniformLocation(partProg, 'uDpr')
      }
    };

    const setDivisor = (attr, div) => {
      if (attr < 0) return;
      if (isWebGL2) gl.vertexAttribDivisor(attr, div);
      else if (instExt) instExt.vertexAttribDivisorANGLE(attr, div);
    };

    const runeModel = new Float32Array(16);

    function buildRuneModel(out, cx, cy, cz, radius, tiltX, tiltY) {
      const rx = Math.cos(tiltY) * radius;
      const ry = 0;
      const rz = -Math.sin(tiltY) * radius;

      const sinX = Math.sin(tiltX), cosX = Math.cos(tiltX);
      const ux = Math.sin(tiltY) * sinX * radius;
      const uy = cosX * radius;
      const uz = Math.cos(tiltY) * sinX * radius;

      const fx = Math.sin(tiltY) * cosX;
      const fy = -sinX;
      const fz = Math.cos(tiltY) * cosX;

      out[0] = rx; out[1] = ry; out[2] = rz; out[3] = 0;
      out[4] = ux; out[5] = uy; out[6] = uz; out[7] = 0;
      out[8] = fx; out[9] = fy; out[10] = fz; out[11] = 0;
      out[12] = cx; out[13] = cy; out[14] = cz; out[15] = 1;
    }

    return {
      mode: isWebGL2 ? 'webgl2' : 'webgl',
      render(state) {
        const { width, height, dpr, viewProj, camPos, simTime, swords, particles, formationProgress, dissolveFactor, shockwave } = state;
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        gl.enable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);

        // ----- Pass 1: Ambient 3D Spirit Particles (True Premultiplied Additive) -----
        gl.depthMask(false);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(partProg);
        gl.uniformMatrix4fv(loc.part.uViewProj, false, viewProj);
        gl.uniform1f(loc.part.uDpr, dpr);

        const partFade = 1.0 - smoothstep(0.0, 0.9, dissolveFactor);
        let pOffset = 0;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const a = p.angle + simTime * p.orbitSpeed;
          const x = Math.cos(a) * p.radius;
          const y = Math.sin(a) * p.radius * 0.78 + 0.98;
          const z = p.z;
          const zFade = smoothstep(-68, -32, z) * (1.0 - smoothstep(4, 14, z));
          const twinkle = 0.45 + 0.55 * Math.sin(simTime * 3.0 + p.phase);
          partData[pOffset++] = x;
          partData[pOffset++] = y;
          partData[pOffset++] = z;
          partData[pOffset++] = p.size;
          partData[pOffset++] = p.hueMix;
          partData[pOffset++] = zFade * twinkle * 0.72 * partFade;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, partData);
        gl.enableVertexAttribArray(loc.part.aPos);
        gl.vertexAttribPointer(loc.part.aPos, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(loc.part.aMeta);
        gl.vertexAttribPointer(loc.part.aMeta, 3, gl.FLOAT, false, 24, 12);
        gl.drawArrays(gl.POINTS, 0, particles.length);
        gl.disableVertexAttribArray(loc.part.aPos);
        gl.disableVertexAttribArray(loc.part.aMeta);

        // ----- Pass 2: 3D Procedural Sacred Rune Array Planes (Additive) -----
        gl.useProgram(runeProg);
        gl.uniformMatrix4fv(loc.rune.uViewProj, false, viewProj);
        gl.uniform1f(loc.rune.uTime, simTime);
        gl.uniform1f(loc.rune.uShockwave, shockwave);
        gl.bindBuffer(gl.ARRAY_BUFFER, runeBuf);
        gl.enableVertexAttribArray(loc.rune.aCorner);
        gl.vertexAttribPointer(loc.rune.aCorner, 2, gl.FLOAT, false, 0, 0);

        const baseTiltX = 0.20 + 0.07 * Math.sin(simTime * 0.45);
        const baseTiltY = 0.12 * Math.cos(simTime * 0.35);
        const runeFade = 1.0 - smoothstep(0.0, 0.85, dissolveFactor);
        const runeExpand = 1.0 + dissolveFactor * dissolveFactor * 0.35;

        const runePlanes = [
          {
            layer: 2.0,
            z: -3.25,
            radius: 8.35 * runeExpand,
            tiltX: baseTiltX,
            tiltY: baseTiltY,
            opacity: smoothstep(0.32, 0.90, formationProgress) * 0.68 * runeFade
          },
          {
            layer: 1.0,
            z: -0.35,
            radius: 4.95 * runeExpand,
            tiltX: baseTiltX + 0.28 * Math.cos(simTime * 0.52),
            tiltY: baseTiltY + 0.26 * Math.sin(simTime * 0.44),
            opacity: smoothstep(0.14, 0.70, formationProgress) * 0.72 * runeFade
          },
          {
            layer: 0.0,
            z: 1.22,
            radius: 2.95 * runeExpand,
            tiltX: baseTiltX,
            tiltY: baseTiltY,
            opacity: (0.26 + smoothstep(0.04, 0.42, formationProgress) * 0.64) * runeFade
          }
        ];

        for (let i = 0; i < runePlanes.length; i++) {
          const rp = runePlanes[i];
          if (rp.opacity < 0.005) continue;
          buildRuneModel(runeModel, 0, 0.98, rp.z, rp.radius, rp.tiltX, rp.tiltY);
          gl.uniformMatrix4fv(loc.rune.uModel, false, runeModel);
          gl.uniform1f(loc.rune.uLayer, rp.layer);
          gl.uniform1f(loc.rune.uOpacity, rp.opacity);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
        gl.disableVertexAttribArray(loc.rune.aCorner);

        // ----- Pass 3: 3D Billboarded Sword-Qi Ribbon Trails (Additive) -----
        let tVerts = 0;
        let tOff = 0;
        const camX = camPos[0], camY = camPos[1], camZ = camPos[2];

        for (let s = 0; s < swords.length; s++) {
          const sw = swords[s];
          if (sw.alpha < 0.02 || !sw.trailInitialized) continue;
          const tr = sw.trail;
          const baseWidth = sw.trailHeadWidth;
          const intensity = sw.alpha * (sw.locked ? 0.52 : 0.88);
          const hue = sw.hueMix;

          for (let k = 0; k < TRAIL_LENGTH - 1; k++) {
            const i0 = k * 3;
            const i1 = (k + 1) * 3;
            const x0 = tr[i0], y0 = tr[i0 + 1], z0 = tr[i0 + 2];
            const x1 = tr[i1], y1 = tr[i1 + 1], z1 = tr[i1 + 2];

            const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
            const segLen = Math.hypot(dx, dy, dz);
            if (segLen < 1e-4) continue;

            // Camera-facing ribbon side vector = normalize(cross(segDir, toCam))
            const vx = camX - x0, vy = camY - y0, vz = camZ - z0;
            let sx = dy * vz - dz * vy;
            let sy = dz * vx - dx * vz;
            let sz = dx * vy - dy * vx;
            const sl = Math.hypot(sx, sy, sz);
            if (sl < 1e-5) continue;
            sx /= sl; sy /= sl; sz /= sl;

            const t0 = k / (TRAIL_LENGTH - 1);
            const t1 = (k + 1) / (TRAIL_LENGTH - 1);
            const w0 = baseWidth * (1.0 - t0 * 0.85);
            const w1 = baseWidth * (1.0 - t1 * 0.92);

            const ax = x0 + sx * w0, ay = y0 + sy * w0, az = z0 + sz * w0;
            const bx = x0 - sx * w0, by = y0 - sy * w0, bz = z0 - sz * w0;
            const cx = x1 + sx * w1, cy = y1 + sy * w1, cz = z1 + sz * w1;
            const ex = x1 - sx * w1, ey = y1 - sy * w1, ez = z1 - sz * w1;

            // Tri 1: a, b, c
            trailData[tOff++] = ax; trailData[tOff++] = ay; trailData[tOff++] = az;
            trailData[tOff++] = t0; trailData[tOff++] = 1; trailData[tOff++] = hue; trailData[tOff++] = intensity;
            trailData[tOff++] = bx; trailData[tOff++] = by; trailData[tOff++] = bz;
            trailData[tOff++] = t0; trailData[tOff++] = -1; trailData[tOff++] = hue; trailData[tOff++] = intensity;
            trailData[tOff++] = cx; trailData[tOff++] = cy; trailData[tOff++] = cz;
            trailData[tOff++] = t1; trailData[tOff++] = 1; trailData[tOff++] = hue; trailData[tOff++] = intensity;

            // Tri 2: b, e, c
            trailData[tOff++] = bx; trailData[tOff++] = by; trailData[tOff++] = bz;
            trailData[tOff++] = t0; trailData[tOff++] = -1; trailData[tOff++] = hue; trailData[tOff++] = intensity;
            trailData[tOff++] = ex; trailData[tOff++] = ey; trailData[tOff++] = ez;
            trailData[tOff++] = t1; trailData[tOff++] = -1; trailData[tOff++] = hue; trailData[tOff++] = intensity;
            trailData[tOff++] = cx; trailData[tOff++] = cy; trailData[tOff++] = cz;
            trailData[tOff++] = t1; trailData[tOff++] = 1; trailData[tOff++] = hue; trailData[tOff++] = intensity;

            tVerts += 6;
          }
        }

        if (tVerts > 0) {
          gl.useProgram(trailProg);
          gl.uniformMatrix4fv(loc.trail.uViewProj, false, viewProj);
          gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailData.subarray(0, tVerts * 7));
          gl.enableVertexAttribArray(loc.trail.aPos);
          gl.vertexAttribPointer(loc.trail.aPos, 3, gl.FLOAT, false, 28, 0);
          gl.enableVertexAttribArray(loc.trail.aTrailData);
          gl.vertexAttribPointer(loc.trail.aTrailData, 4, gl.FLOAT, false, 28, 12);
          gl.drawArrays(gl.TRIANGLES, 0, tVerts);
          gl.disableVertexAttribArray(loc.trail.aPos);
          gl.disableVertexAttribArray(loc.trail.aTrailData);
        }

        // ----- Pass 4: 100 True 3D Sculpted Flying Swords (Depth-Buffered) -----
        gl.depthMask(true);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(swordProg);
        gl.uniformMatrix4fv(loc.sword.uViewProj, false, viewProj);
        gl.uniform3fv(loc.sword.uCamPos, camPos);
        gl.uniform1f(loc.sword.uTime, simTime);

        gl.bindBuffer(gl.ARRAY_BUFFER, swordMeshBuf);
        gl.enableVertexAttribArray(loc.sword.aPos);
        gl.vertexAttribPointer(loc.sword.aPos, 3, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(loc.sword.aNormal);
        gl.vertexAttribPointer(loc.sword.aNormal, 3, gl.FLOAT, false, 32, 12);
        gl.enableVertexAttribArray(loc.sword.aMeta);
        gl.vertexAttribPointer(loc.sword.aMeta, 2, gl.FLOAT, false, 32, 24);

        let visibleCount = 0;
        let iOff = 0;
        for (let s = 0; s < swords.length; s++) {
          const sw = swords[s];
          if (sw.alpha < 0.01) continue;
          const sc = sw.scale;
          instanceData[iOff++] = sw.rx * sc; instanceData[iOff++] = sw.ry * sc; instanceData[iOff++] = sw.rz * sc; instanceData[iOff++] = sw.x;
          instanceData[iOff++] = sw.ux * sc; instanceData[iOff++] = sw.uy * sc; instanceData[iOff++] = sw.uz * sc; instanceData[iOff++] = sw.y;
          instanceData[iOff++] = sw.fx * sc; instanceData[iOff++] = sw.fy * sc; instanceData[iOff++] = sw.fz * sc; instanceData[iOff++] = sw.z;
          instanceData[iOff++] = sw.hueMix;  instanceData[iOff++] = sw.glow;    instanceData[iOff++] = sw.pulsePhase; instanceData[iOff++] = sw.alpha;
          visibleCount++;
        }

        if (visibleCount > 0) {
          if (canInstance) {
            gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, instanceData.subarray(0, visibleCount * 16));

            gl.enableVertexAttribArray(loc.sword.aM0);
            gl.vertexAttribPointer(loc.sword.aM0, 4, gl.FLOAT, false, 64, 0);
            setDivisor(loc.sword.aM0, 1);

            gl.enableVertexAttribArray(loc.sword.aM1);
            gl.vertexAttribPointer(loc.sword.aM1, 4, gl.FLOAT, false, 64, 16);
            setDivisor(loc.sword.aM1, 1);

            gl.enableVertexAttribArray(loc.sword.aM2);
            gl.vertexAttribPointer(loc.sword.aM2, 4, gl.FLOAT, false, 64, 32);
            setDivisor(loc.sword.aM2, 1);

            gl.enableVertexAttribArray(loc.sword.aStyle);
            gl.vertexAttribPointer(loc.sword.aStyle, 4, gl.FLOAT, false, 64, 48);
            setDivisor(loc.sword.aStyle, 1);

            if (isWebGL2) {
              gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.vertexCount, visibleCount);
            } else {
              instExt.drawArraysInstancedANGLE(gl.TRIANGLES, 0, mesh.vertexCount, visibleCount);
            }

            setDivisor(loc.sword.aM0, 0);
            setDivisor(loc.sword.aM1, 0);
            setDivisor(loc.sword.aM2, 0);
            setDivisor(loc.sword.aStyle, 0);
            gl.disableVertexAttribArray(loc.sword.aM0);
            gl.disableVertexAttribArray(loc.sword.aM1);
            gl.disableVertexAttribArray(loc.sword.aM2);
            gl.disableVertexAttribArray(loc.sword.aStyle);
          } else {
            // Bare WebGL1 fallback without instancing extension
            gl.disableVertexAttribArray(loc.sword.aM0);
            gl.disableVertexAttribArray(loc.sword.aM1);
            gl.disableVertexAttribArray(loc.sword.aM2);
            gl.disableVertexAttribArray(loc.sword.aStyle);
            for (let k = 0; k < visibleCount; k++) {
              const o = k * 16;
              gl.vertexAttrib4f(loc.sword.aM0, instanceData[o], instanceData[o + 1], instanceData[o + 2], instanceData[o + 3]);
              gl.vertexAttrib4f(loc.sword.aM1, instanceData[o + 4], instanceData[o + 5], instanceData[o + 6], instanceData[o + 7]);
              gl.vertexAttrib4f(loc.sword.aM2, instanceData[o + 8], instanceData[o + 9], instanceData[o + 10], instanceData[o + 11]);
              gl.vertexAttrib4f(loc.sword.aStyle, instanceData[o + 12], instanceData[o + 13], instanceData[o + 14], instanceData[o + 15]);
              gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
            }
          }
        }

        gl.disableVertexAttribArray(loc.sword.aPos);
        gl.disableVertexAttribArray(loc.sword.aNormal);
        gl.disableVertexAttribArray(loc.sword.aMeta);
      },
      destroy() {
        try {
          gl.deleteBuffer(swordMeshBuf);
          gl.deleteBuffer(instanceBuf);
          gl.deleteBuffer(trailBuf);
          gl.deleteBuffer(runeBuf);
          gl.deleteBuffer(partBuf);
          gl.deleteProgram(swordProg);
          gl.deleteProgram(trailProg);
          gl.deleteProgram(runeProg);
          gl.deleteProgram(partProg);
        } catch { /* context already lost */ }
      }
    };
  }

  // ==========================================================================
  // Native Software 3D Canvas 2D Projection Fallback (zero-WebGL safety net)
  // Projects the exact same 100 3D swords, trails, and formation rings!
  // ==========================================================================
  function createCanvas2D3DBackend(canvas) {
    let ctx = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return null;

    function projectPoint(x, y, z, vp, halfW, halfH, out) {
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.1) return false;
      out[0] = (cx / cw + 1) * halfW;
      out[1] = (1 - cy / cw) * halfH;
      out[2] = cw;
      return true;
    }

    const pA = new Float32Array(3);
    const pB = new Float32Array(3);
    const pC = new Float32Array(3);
    const pD = new Float32Array(3);
    const pE = new Float32Array(3);
    const pF = new Float32Array(3);

    return {
      mode: 'canvas2d-3d',
      render(state) {
        const { width, height, viewProj, simTime, swords, formationProgress, dissolveFactor } = state;
        const halfW = width * 0.5;
        const halfH = height * 0.5;
        ctx.clearRect(0, 0, width, height);

        const fade = 1 - smoothstep(0.0, 0.9, dissolveFactor);
        if (fade <= 0.01) return;

        // Draw projected 3D formation rings
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const ringRadii = [2.1, 4.1, 6.2, 7.8];
        const ringZs = [1.05, -0.35, -1.95, -3.55];
        for (let r = 0; r < ringRadii.length; r++) {
          const op = (0.14 + formationProgress * 0.35) * fade;
          ctx.strokeStyle = r === 0
            ? `rgba(251, 191, 36, ${op.toFixed(3)})`
            : r === 1
              ? `rgba(56, 189, 248, ${op.toFixed(3)})`
              : `rgba(129, 140, 248, ${(op * 0.85).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, width / 900);
          ctx.beginPath();
          let started = false;
          for (let s = 0; s <= 48; s++) {
            const a = (s / 48) * Math.PI * 2 + simTime * (r % 2 === 0 ? 0.25 : -0.2);
            const wx = Math.cos(a) * ringRadii[r];
            const wy = Math.sin(a) * ringRadii[r] + 0.98;
            if (projectPoint(wx, wy, ringZs[r], viewProj, halfW, halfH, pA)) {
              if (!started) { ctx.moveTo(pA[0], pA[1]); started = true; }
              else ctx.lineTo(pA[0], pA[1]);
            }
          }
          ctx.stroke();
        }

        // Depth-sort 100 swords back-to-front
        const sorted = swords.slice().sort((a, b) => a.z - b.z);

        // Draw 3D sword trails
        for (let i = 0; i < sorted.length; i++) {
          const sw = sorted[i];
          if (sw.alpha < 0.02 || !sw.trailInitialized) continue;
          const tr = sw.trail;
          ctx.beginPath();
          let ok = false;
          for (let k = 0; k < TRAIL_LENGTH; k++) {
            if (projectPoint(tr[k * 3], tr[k * 3 + 1], tr[k * 3 + 2], viewProj, halfW, halfH, pA)) {
              if (!ok) { ctx.moveTo(pA[0], pA[1]); ok = true; }
              else ctx.lineTo(pA[0], pA[1]);
            }
          }
          if (ok) {
            ctx.strokeStyle = sw.hueMix < 0.35
              ? `rgba(251, 211, 109, ${(sw.alpha * 0.42).toFixed(3)})`
              : `rgba(86, 204, 242, ${(sw.alpha * 0.45).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.2, (sw.locked ? 1.8 : 3.2));
            ctx.stroke();
          }
        }
        ctx.restore();

        // Draw projected 3D faceted swords (blade + crossguard + hilt)
        for (let i = 0; i < sorted.length; i++) {
          const sw = sorted[i];
          if (sw.alpha < 0.02) continue;
          const sc = sw.scale;
          const tipOk = projectPoint(sw.x + sw.fx * 1.42 * sc, sw.y + sw.fy * 1.42 * sc, sw.z + sw.fz * 1.42 * sc, viewProj, halfW, halfH, pA);
          const leftOk = projectPoint(sw.x + sw.rx * 0.11 * sc - sw.fx * 0.1 * sc, sw.y + sw.ry * 0.11 * sc - sw.fy * 0.1 * sc, sw.z + sw.rz * 0.11 * sc - sw.fz * 0.1 * sc, viewProj, halfW, halfH, pB);
          const rightOk = projectPoint(sw.x - sw.rx * 0.11 * sc - sw.fx * 0.1 * sc, sw.y - sw.ry * 0.11 * sc - sw.fy * 0.1 * sc, sw.z - sw.rz * 0.11 * sc - sw.fz * 0.1 * sc, viewProj, halfW, halfH, pC);
          const pomOk = projectPoint(sw.x - sw.fx * 0.8 * sc, sw.y - sw.fy * 0.8 * sc, sw.z - sw.fz * 0.8 * sc, viewProj, halfW, halfH, pD);
          const gLOk = projectPoint(sw.x + sw.rx * 0.30 * sc - sw.fx * 0.12 * sc, sw.y + sw.ry * 0.30 * sc - sw.fy * 0.12 * sc, sw.z + sw.rz * 0.30 * sc - sw.fz * 0.12 * sc, viewProj, halfW, halfH, pE);
          const gROk = projectPoint(sw.x - sw.rx * 0.30 * sc - sw.fx * 0.12 * sc, sw.y - sw.ry * 0.30 * sc - sw.fy * 0.12 * sc, sw.z - sw.rz * 0.30 * sc - sw.fz * 0.12 * sc, viewProj, halfW, halfH, pF);
          if (!tipOk || !leftOk || !rightOk || !pomOk) continue;

          // Blade
          ctx.fillStyle = `rgba(214, 238, 255, ${(sw.alpha * 0.92).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(pA[0], pA[1]);
          ctx.lineTo(pB[0], pB[1]);
          ctx.lineTo(pC[0], pC[1]);
          ctx.closePath();
          ctx.fill();

          // Crossguard & hilt
          if (gLOk && gROk) {
            ctx.strokeStyle = `rgba(245, 190, 86, ${(sw.alpha * 0.95).toFixed(3)})`;
            ctx.lineWidth = Math.max(1.5, 22 / Math.max(4, pA[2]));
            ctx.beginPath();
            ctx.moveTo(pE[0], pE[1]);
            ctx.lineTo(pF[0], pF[1]);
            ctx.stroke();
          }
          ctx.strokeStyle = `rgba(99, 102, 241, ${(sw.alpha * 0.85).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.2, 16 / Math.max(4, pA[2]));
          ctx.beginPath();
          ctx.moveTo((pB[0] + pC[0]) * 0.5, (pB[1] + pC[1]) * 0.5);
          ctx.lineTo(pD[0], pD[1]);
          ctx.stroke();
        }
      },
      destroy() { /* nothing to release */ }
    };
  }

  // ==========================================================================
  // Main Controller: SwordArrayEngine
  // ==========================================================================
  function createSwordArrayEngine(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      return null;
    }

    let backend = createWebGLBackend(canvas) || createCanvas2D3DBackend(canvas);
    if (!backend) return null;

    const onPhaseChange = typeof options.onPhaseChange === 'function' ? options.onPhaseChange : null;

    let swords = createSwordSpecs();
    let particles = createParticles();

    let rafId = null;
    let running = false;
    let dissolving = false;
    let dissolveStart = 0;
    const DISSOLVE_DURATION = 0.44;
    let onDissolveComplete = null;

    let simTime = 0;
    let lastTimestamp = 0;
    let trailAccum = 0;
    let energyPulse = 0;
    let shockwave = 1.2;
    let innerWaveTriggered = false;
    let fullWaveTriggered = false;
    let lastReportedLocked = -1;
    let lastReportedStage = '';

    // Interactive gentle 3D camera parallax
    let targetMouseX = 0;
    let targetMouseY = 0;
    let smoothMouseX = 0;
    let smoothMouseY = 0;

    // Matrices & buffers
    const projMat = new Float32Array(16);
    const viewMat = new Float32Array(16);
    const viewProj = new Float32Array(16);
    const camPos = new Float32Array(3);

    let width = 1;
    let height = 1;
    let dpr = 1;
    let inFrame = false;

    function resize() {
      const rect = typeof canvas.getBoundingClientRect === 'function'
        ? canvas.getBoundingClientRect()
        : { width: 1100, height: 760 };
      const cssW = Math.max(1, Math.round(rect.width || (typeof window !== 'undefined' ? window.innerWidth : 1100)));
      const cssH = Math.max(1, Math.round(rect.height || (typeof window !== 'undefined' ? window.innerHeight : 760)));
      dpr = Math.min(typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1, 2);
      const nextW = Math.max(1, Math.round(cssW * dpr));
      const nextH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      width = nextW;
      height = nextH;
    }

    function onPointerMove(e) {
      if (!running || typeof window === 'undefined') return;
      const w = Math.max(1, window.innerWidth || 1100);
      const h = Math.max(1, window.innerHeight || 760);
      targetMouseX = clamp((e.clientX / w) * 2 - 1, -1, 1);
      targetMouseY = clamp((e.clientY / h) * 2 - 1, -1, 1);
    }

    function onContextLost(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (backend && backend.mode !== 'canvas2d-3d') {
        backend = createCanvas2D3DBackend(canvas);
      }
    }

    function resetSimulation() {
      swords = createSwordSpecs(20261202 + Math.floor(Math.random() * 997));
      particles = createParticles(884813 + Math.floor(Math.random() * 997));
      simTime = 0;
      lastTimestamp = 0;
      trailAccum = 0;
      energyPulse = 0;
      shockwave = 1.2;
      innerWaveTriggered = false;
      fullWaveTriggered = false;
      dissolving = false;
      dissolveStart = 0;
      onDissolveComplete = null;
      lastReportedLocked = -1;
      lastReportedStage = '';
    }

    function stepAndRender(nowMs) {
      if (!running || !backend) return;
      if (lastTimestamp === 0) lastTimestamp = nowMs;
      const dt = clamp((nowMs - lastTimestamp) / 1000, 0.001, 0.05);
      lastTimestamp = nowMs;
      simTime += dt;

      // Decay pulses & advance shockwave
      energyPulse = Math.max(0, energyPulse - dt * 1.8);
      if (shockwave < 1.15) {
        shockwave += dt * 1.45;
      }

      // Compute dissolve factor
      let dissolveFactor = 0;
      if (dissolving) {
        dissolveFactor = clamp((simTime - dissolveStart) / DISSOLVE_DURATION, 0, 1);
      }

      // Smooth interactive 3D orbit parallax
      smoothMouseX += (targetMouseX - smoothMouseX) * Math.min(1, dt * 4.5);
      smoothMouseY += (targetMouseY - smoothMouseY) * Math.min(1, dt * 4.5);

      const globalBreath = Math.sin(simTime * 1.85);

      // Step all 100 swords (frame-rate independent trail cadence ~60Hz)
      trailAccum += dt;
      const shiftTrail = trailAccum >= 0.0155;
      if (shiftTrail) trailAccum = trailAccum % 0.0155;

      let lockedCount = 0;
      for (let i = 0; i < swords.length; i++) {
        stepSword(swords[i], simTime, shiftTrail, globalBreath, dissolveFactor, energyPulse);
        if (swords[i].locked) lockedCount++;
      }

      const formationProgress = lockedCount / SWORD_COUNT;

      // Trigger ignition shockwaves at key formation milestones
      if (!innerWaveTriggered && lockedCount >= 12) {
        innerWaveTriggered = true;
        shockwave = 0.08;
        energyPulse = Math.max(energyPulse, 0.65);
      }
      if (!fullWaveTriggered && lockedCount >= 95) {
        fullWaveTriggered = true;
        shockwave = 0.05;
        energyPulse = Math.max(energyPulse, 1.0);
      }

      // Step 3D spirit particles drifting forward from deep space
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.z += p.speedZ * dt;
        if (p.z > 14) {
          p.z = -68;
        }
      }

      // Notify UI phase listener cleanly when stage or count changes
      if (onPhaseChange) {
        const stage = dissolving ? 'dissolve' : (lockedCount >= SWORD_COUNT ? 'formation' : 'fly-in');
        if (stage !== lastReportedStage || (stage === 'fly-in' && lockedCount !== lastReportedLocked)) {
          lastReportedStage = stage;
          lastReportedLocked = lockedCount;
          onPhaseChange({ stage, lockedCount, totalCount: SWORD_COUNT });
        }
      }

      // Build 3D camera matrices (subtle orbital drift + pointer parallax + responsive framing)
      const aspect = width / Math.max(1, height);
      const baseDist = aspect < 1.3 ? 26.2 / Math.max(0.76, aspect / 1.3) : 24.0;
      // Subtle dramatic zoom settle during arrival
      const arrivalZoom = (1.0 - smoothstep(0.0, 1.8, simTime)) * 2.2;
      const camDist = baseDist + arrivalZoom - dissolveFactor * 2.4;

      const orbitYaw = Math.sin(simTime * 0.34) * 0.16 + smoothMouseX * 0.26;
      const orbitPitch = 0.08 + Math.cos(simTime * 0.25) * 0.06 - smoothMouseY * 0.15;

      camPos[0] = Math.sin(orbitYaw) * Math.cos(orbitPitch) * camDist;
      camPos[1] = Math.sin(orbitPitch) * camDist + 0.35;
      camPos[2] = Math.cos(orbitYaw) * Math.cos(orbitPitch) * camDist;

      mat4Perspective(projMat, 45 * Math.PI / 180, aspect, 0.5, 260.0);
      mat4LookAt(viewMat, camPos[0], camPos[1], camPos[2], 0, -0.15, -1.2, 0, 1, 0);
      mat4Multiply(viewProj, projMat, viewMat);

      backend.render({
        width,
        height,
        dpr,
        viewProj,
        camPos,
        simTime,
        swords,
        particles,
        formationProgress,
        dissolveFactor,
        shockwave
      });

      if (dissolving && dissolveFactor >= 1) {
        const cb = onDissolveComplete;
        stop();
        if (typeof cb === 'function') cb();
      }
    }

    function loop(nowMs) {
      if (!running || inFrame) return;
      inFrame = true;
      let shouldContinue = false;
      try {
        stepAndRender(typeof nowMs === 'number' ? nowMs : Date.now());
        shouldContinue = running;
      } finally {
        // Keep inFrame=true while scheduling the next frame so synchronous mock
        // requestAnimationFrame implementations in unit tests cannot recurse infinitely.
        if (shouldContinue && typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(loop);
        }
        inFrame = false;
      }
    }

    function start() {
      if (!backend) return;
      if (running && !dissolving) return;

      if (dissolving) {
        // Re-entered loading before dissolve finished: cancel dissolve and surge energy
        dissolving = false;
        onDissolveComplete = null;
        energyPulse = 0.85;
        return;
      }

      resetSimulation();
      resize();
      running = true;

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', resize);
        window.addEventListener('pointermove', onPointerMove, { passive: true });
      }
      if (typeof canvas.addEventListener === 'function') {
        canvas.addEventListener('webglcontextlost', onContextLost, false);
      }

      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(loop);
      }
    }

    function dissolve(callback) {
      if (!running) {
        if (typeof callback === 'function') callback();
        return;
      }
      dissolving = true;
      dissolveStart = simTime;
      onDissolveComplete = typeof callback === 'function' ? callback : null;
      energyPulse = Math.max(energyPulse, 0.9);
      shockwave = 0.08;
    }

    function stop() {
      running = false;
      dissolving = false;
      onDissolveComplete = null;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onPointerMove);
      }
      if (typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('webglcontextlost', onContextLost, false);
      }
    }

    function pulse() {
      if (!running) return;
      energyPulse = Math.min(1.4, energyPulse + 0.55);
      if (shockwave > 0.7) shockwave = 0.12;
    }

    function destroy() {
      stop();
      if (backend && typeof backend.destroy === 'function') {
        backend.destroy();
      }
      backend = null;
    }

    return {
      start,
      dissolve,
      stop,
      pulse,
      resize,
      destroy,
      getMode: () => (backend ? backend.mode : 'none'),
      isRunning: () => running,
      getSwordCount: () => swords.length,
      getElapsedSeconds: () => simTime
    };
  }

  return {
    SWORD_COUNT,
    TRAIL_LENGTH,
    FORMATION_TIERS,
    createSwordMeshData,
    createSwordSpecs,
    computeFormationSlot,
    stepSword,
    createSwordArrayEngine,
    math: {
      mat4Perspective,
      mat4LookAt,
      mat4Multiply,
      buildOrthonormalBasis
    }
  };
});
