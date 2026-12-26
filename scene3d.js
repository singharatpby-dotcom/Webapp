/**
 * scene3d.js — Interactive Three.js 3D Engine for Pygame Event Quest
 * ==================================================================
 * Self-hosted ES module (imports ./vendor/three.module.min.js)
 * Built following Three.js best practices:
 *   - ColorManagement + SRGBColorSpace + ACESFilmicToneMapping
 *   - ResizeObserver on every canvas container
 *   - Explicit geometry/material/renderer disposal on teardown & VFX cleanup
 *   - Respects prefers-reduced-motion & pauses automatically when tab is hidden
 *   - Graceful fallback if WebGL is unavailable
 */

(function (THREE) {
  "use strict";

  if (!THREE) return;

  THREE.ColorManagement.enabled = true;

const reducedMotionQuery =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

function isReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

function disposeObject3D(obj) {
  if (!obj) return;
  obj.traverse((child) => {
    if (child.geometry && typeof child.geometry.dispose === "function") {
      child.geometry.dispose();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map) m.map.dispose();
        if (m.emissiveMap) m.emissiveMap.dispose();
        if (m.normalMap) m.normalMap.dispose();
        if (typeof m.dispose === "function") m.dispose();
      }
    }
  });
}

function createRenderer(canvas, alpha = true) {
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha,
      powerPreference: "high-performance",
    });
  } catch (_err) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  return renderer;
}

const activeControllers = [];

function registerController(ctrl) {
  activeControllers.push(ctrl);
  return ctrl;
}

window.addEventListener("pagehide", () => {
  while (activeControllers.length) {
    const c = activeControllers.pop();
    if (c && typeof c.dispose === "function") {
      try {
        c.dispose();
      } catch (_e) {
        /* ignore */
      }
    }
  }
});

/* ==========================================================================
 * 1. Global Ambient 3D Arcade-Space Backdrop
 * ========================================================================== */
function createAmbientBackdrop(container) {
  if (!container) return null;

  const canvas = document.createElement("canvas");
  canvas.className = "block h-full w-full";
  canvas.setAttribute("aria-hidden", "true");
  container.replaceChildren(canvas);

  const renderer = createRenderer(canvas, true);
  if (!renderer) {
    container.replaceChildren();
    return null;
  }

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060913, 0.042);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 80);
  camera.position.set(0, 3.6, 13.5);
  camera.lookAt(0, 0.4, 0);

  // Studio lights
  const hemi = new THREE.HemisphereLight(0x88f3ff, 0x090d1f, 0.75);
  scene.add(hemi);

  const keyLight = new THREE.PointLight(0x22d3ee, 24, 34, 1.5);
  keyLight.position.set(-7, 6, 8);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight(0x818cf8, 22, 34, 1.5);
  rimLight.position.set(8, 5, 6);
  scene.add(rimLight);

  const accentLight = new THREE.PointLight(0xf43f5e, 14, 28, 1.6);
  accentLight.position.set(0, -3, 7);
  scene.add(accentLight);

  // Recessed perspective floor grid (MeshBasicMaterial / GridHelper = zero light cost)
  const grid = new THREE.GridHelper(48, 36, 0x22d3ee, 0x1e293b);
  grid.position.y = -4.0;
  grid.material.transparent = true;
  grid.material.opacity = 0.34;
  scene.add(grid);

  // Floating architectural polyhedra
  const shapesGroup = new THREE.Group();
  scene.add(shapesGroup);

  const geos = [
    new THREE.OctahedronGeometry(0.85, 0),
    new THREE.IcosahedronGeometry(0.75, 0),
    new THREE.TorusGeometry(0.72, 0.16, 12, 32),
    new THREE.BoxGeometry(0.95, 0.95, 0.95),
  ];

  const palette = [0x22d3ee, 0x818cf8, 0xa3e635, 0xf43f5e];
  const floaters = [];

  for (let i = 0; i < 10; i++) {
    const geo = geos[i % geos.length].clone();
    const color = palette[i % palette.length];
    const isWire = i % 3 === 0;
    const mat = isWire
      ? new THREE.MeshBasicMaterial({
          color,
          wireframe: true,
          transparent: true,
          opacity: 0.48,
        })
      : new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: color,
          emissiveIntensity: 0.42,
          roughness: 0.24,
          metalness: 0.78,
          transparent: true,
          opacity: 0.84,
        });

    const mesh = new THREE.Mesh(geo, mat);
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (4.6 + (i % 5) * 2.1);
    const y = -1.6 + ((i * 1.9) % 7.2);
    const z = -2.5 - (i % 4) * 3.2;
    mesh.position.set(x, y, z);
    const scale = 0.55 + (i % 3) * 0.3;
    mesh.scale.setScalar(scale);

    shapesGroup.add(mesh);
    floaters.push({
      mesh,
      baseY: y,
      speed: 0.35 + (i % 4) * 0.14,
      phase: i * 1.13,
      rx: 0.18 + (i % 3) * 0.1,
      ry: 0.24 + (i % 4) * 0.08,
    });
  }
  geos.forEach((g) => g.dispose());

  // Subtle starfield / signal dust
  const particleCount = 140;
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);
  const c1 = new THREE.Color(0x22d3ee);
  const c2 = new THREE.Color(0x818cf8);
  const c3 = new THREE.Color(0xa3e635);

  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 36;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 18 + 1;
    positions[i * 3 + 2] = -Math.random() * 24 + 4;
    const pick = i % 5 === 0 ? c3 : i % 2 === 0 ? c1 : c2;
    colors[i * 3] = pick.r;
    colors[i * 3 + 1] = pick.g;
    colors[i * 3 + 2] = pick.b;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  pGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.09,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  // Pointer parallax
  const pointer = { tx: 0, ty: 0, x: 0, y: 0 };
  const onPointerMove = (e) => {
    pointer.tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    pointer.ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  };
  window.addEventListener("pointermove", onPointerMove, { passive: true });

  // ResizeObserver
  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  let rafId = 0;
  let disposed = false;
  let enabled = true;
  const clock = new THREE.Clock();

  function renderFrame(dt, elapsed) {
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);

    camera.position.x = pointer.x * 1.15;
    camera.position.y = 3.6 - pointer.y * 0.65;
    camera.lookAt(0, 0.3, -2);

    grid.position.z = (elapsed * 0.45) % (48 / 36);
    particles.rotation.y = elapsed * 0.015;

    for (const f of floaters) {
      f.mesh.position.y = f.baseY + Math.sin(elapsed * f.speed + f.phase) * 0.42;
      f.mesh.rotation.x += f.rx * dt;
      f.mesh.rotation.y += f.ry * dt;
    }

    renderer.render(scene, camera);
  }

  function loop() {
    if (disposed || !enabled) return;
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    renderFrame(dt, elapsed);
  }

  if (isReducedMotion()) {
    renderFrame(0, 0);
  } else {
    loop();
  }

  const onVisibility = () => {
    if (!document.hidden && !disposed && enabled && !isReducedMotion()) {
      clock.getDelta();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  return registerController({
    setEnabled(flag) {
      enabled = Boolean(flag);
      container.style.opacity = enabled ? "1" : "0";
      if (enabled && !disposed) {
        if (isReducedMotion()) {
          renderFrame(0, clock.elapsedTime);
        } else {
          cancelAnimationFrame(rafId);
          clock.getDelta();
          loop();
        }
      } else {
        cancelAnimationFrame(rafId);
      }
    },
    isEnabled() {
      return enabled;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibility);
      disposeObject3D(scene);
      renderer.dispose();
    },
  });
}

/* ==========================================================================
 * 2. Hero Interactive 3D Pygame Event Stage (Home.html)
 * ========================================================================== */
function createEventStage3D(container) {
  if (!container) return null;

  const canvas = document.createElement("canvas");
  canvas.className = "absolute inset-0 block h-full w-full pointer-events-none";
  canvas.setAttribute("aria-hidden", "true");
  container.insertBefore(canvas, container.firstChild);

  const renderer = createRenderer(canvas, true);
  if (!renderer) {
    canvas.remove();
    return null;
  }

  // Mark container so fallback 2D sprite hides cleanly while WebGL renders
  container.classList.add("has-3d-stage");

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
  const baseCam = new THREE.Vector3(0, 4.6, 8.6);
  camera.position.copy(baseCam);
  camera.lookAt(0, 0.4, 0);

  // Lighting
  scene.add(new THREE.HemisphereLight(0x99f6e4, 0x0b1024, 0.9));

  const dirLight = new THREE.DirectionalLight(0xe0f2fe, 1.35);
  dirLight.position.set(5, 9, 6);
  scene.add(dirLight);

  const stateLight = new THREE.PointLight(0x22d3ee, 18, 16, 1.6);
  stateLight.position.set(0, 3.2, 1.2);
  scene.add(stateLight);

  const playerLight = new THREE.PointLight(0x22d3ee, 12, 8, 1.5);
  scene.add(playerLight);

  // Arena platform
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  const floorGeo = new THREE.BoxGeometry(8.6, 0.28, 5.2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x091124,
    roughness: 0.42,
    metalness: 0.62,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.14;
  arenaGroup.add(floorMesh);

  // Glowing neon rim around arena
  const rimEdges = new THREE.EdgesGeometry(floorGeo);
  const rimMat = new THREE.LineBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.72,
  });
  const rimLines = new THREE.LineSegments(rimEdges, rimMat);
  rimLines.position.y = -0.14;
  arenaGroup.add(rimLines);

  // Arena inner coordinate grid
  const arenaGrid = new THREE.GridHelper(8.2, 12, 0x22d3ee, 0x1e3a5f);
  arenaGrid.scale.z = 5.0 / 8.2;
  arenaGrid.position.y = 0.012;
  arenaGrid.material.transparent = true;
  arenaGrid.material.opacity = 0.42;
  arenaGroup.add(arenaGrid);

  // 4 corner arcade pylons
  const pylonGeo = new THREE.CylinderGeometry(0.06, 0.09, 0.65, 8);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.6,
    roughness: 0.3,
    metalness: 0.8,
  });
  [
    [-4.1, -2.4],
    [4.1, -2.4],
    [-4.1, 2.4],
    [4.1, 2.4],
  ].forEach(([px, pz]) => {
    const p = new THREE.Mesh(pylonGeo, pylonMat);
    p.position.set(px, 0.32, pz);
    arenaGroup.add(p);
  });

  // Orbiting State Halo above arena (rotates in PLAYING, tilts + shifts violet in PAUSE)
  const haloGeo = new THREE.TorusGeometry(2.85, 0.032, 10, 64);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.48,
  });
  const stateHalo = new THREE.Mesh(haloGeo, haloMat);
  stateHalo.position.set(0, 1.9, -0.6);
  stateHalo.rotation.x = Math.PI * 0.42;
  scene.add(stateHalo);

  // 3D Player Entity ("Event Core" cyber-sprite)
  const playerGroup = new THREE.Group();
  playerGroup.position.set(-2.2, 0.72, 0.35);
  scene.add(playerGroup);

  const bodyGeo = new THREE.BoxGeometry(0.92, 0.92, 0.92);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x0e2a3b,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.72,
  });
  const playerBody = new THREE.Mesh(bodyGeo, bodyMat);
  playerGroup.add(playerBody);

  const cageMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.92,
  });
  const playerCage = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo), cageMat);
  playerCage.scale.setScalar(1.06);
  playerGroup.add(playerCage);

  // Cute glowing eyes on front face (matching Pygame sprite character!)
  const eyeGeo = new THREE.BoxGeometry(0.15, 0.17, 0.06);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.2, 0.08, 0.47);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.2, 0.08, 0.47);
  playerGroup.add(leftEye, rightEye);

  // Orbiting miniature event satellites around the 3D stage
  const stageOrbs = [];
  const stageOrbGeo = new THREE.OctahedronGeometry(0.18, 0);
  const stageOrbColors = [0x22d3ee, 0xa3e635, 0xf43f5e];
  for (let i = 0; i < 3; i++) {
    const orb = new THREE.Mesh(
      stageOrbGeo.clone(),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: stageOrbColors[i],
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.7,
      })
    );
    scene.add(orb);
    stageOrbs.push({ mesh: orb, offset: (i * Math.PI * 2) / 3 });
  }
  stageOrbGeo.dispose();

  // Hovering shadow/thruster ring beneath player
  const footRingGeo = new THREE.RingGeometry(0.42, 0.56, 32);
  const footRingMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.62,
  });
  const footRing = new THREE.Mesh(footRingGeo, footRingMat);
  footRing.rotation.x = -Math.PI / 2;
  footRing.position.set(playerGroup.position.x, 0.03, playerGroup.position.z);
  scene.add(footRing);

  // Dynamic VFX list (each item disposes its own geometry & material when expired!)
  const effects = [];

  function spawnRing(x, y, z, colorHex, maxScale = 2.8, duration = 0.75) {
    const geo = new THREE.RingGeometry(0.25, 0.36, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    scene.add(mesh);
    effects.push({
      mesh,
      age: 0,
      duration,
      update(t) {
        const s = 0.6 + t * maxScale;
        mesh.scale.setScalar(s);
        mat.opacity = Math.max(0, 1 - t);
      },
    });
  }

  function spawnBeacon(x, z, colorHex) {
    const geo = new THREE.OctahedronGeometry(0.22, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.5,
      transparent: true,
      opacity: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.35, z);
    scene.add(mesh);
    effects.push({
      mesh,
      age: 0,
      duration: 1.15,
      update(t, dt) {
        mesh.position.y = 0.35 + Math.sin(t * Math.PI) * 0.85;
        mesh.rotation.y += dt * 5;
        mesh.scale.setScalar(1 - t * 0.65);
        mat.opacity = Math.max(0, 1 - t);
      },
    });
  }

  function spawnQueueBurst(count) {
    const n = Math.max(2, Math.min(count || 4, 8));
    for (let i = 0; i < n; i++) {
      const geo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x22d3ee : 0xa3e635,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const startX = -3.6 + i * 0.45;
      mesh.position.set(startX, 0.55, -2.1);
      scene.add(mesh);
      effects.push({
        mesh,
        age: -i * 0.06,
        duration: 0.72,
        update(t, dt) {
          if (t < 0) return;
          mesh.position.x = THREE.MathUtils.lerp(startX, 4.1, t);
          mesh.position.y = 0.55 + Math.sin(t * Math.PI) * 0.7;
          mesh.rotation.x += dt * 7;
          mesh.rotation.y += dt * 6;
          mat.opacity = Math.max(0, 1 - t);
        },
      });
    }
  }

  // Interactive state
  const state = {
    targetX: -2.2,
    targetZ: 0.35,
    jumpVel: 0,
    jumpY: 0,
    spinBoost: 0,
    playing: true,
    camOffsetX: 0,
    camOffsetY: 0,
    targetCamX: 0,
    targetCamY: 0,
  };

  // Hover parallax inside the stage
  const onStageMove = (e) => {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    state.targetCamX = nx * 1.6;
    state.targetCamY = -ny * 0.9;
  };
  const onStageLeave = () => {
    state.targetCamX = 0;
    state.targetCamY = 0;
  };
  container.addEventListener("pointermove", onStageMove, { passive: true });
  container.addEventListener("pointerleave", onStageLeave, { passive: true });

  // ResizeObserver
  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const cyanColor = new THREE.Color(0x22d3ee);
  const violetColor = new THREE.Color(0x818cf8);
  const targetThemeColor = new THREE.Color(0x22d3ee);

  let rafId = 0;
  let disposed = false;
  const clock = new THREE.Clock();

  function step(dt, elapsed) {
    // Camera gentle parallax
    state.camOffsetX += (state.targetCamX - state.camOffsetX) * Math.min(1, dt * 5);
    state.camOffsetY += (state.targetCamY - state.camOffsetY) * Math.min(1, dt * 5);
    camera.position.set(
      baseCam.x + state.camOffsetX,
      baseCam.y + state.camOffsetY,
      baseCam.z
    );
    camera.lookAt(0, 0.45, 0);

    // Smooth theme color interpolation (PLAYING cyan vs PAUSE violet)
    targetThemeColor.copy(state.playing ? cyanColor : violetColor);
    stateLight.color.lerp(targetThemeColor, Math.min(1, dt * 6));
    rimMat.color.lerp(targetThemeColor, Math.min(1, dt * 6));
    haloMat.color.lerp(targetThemeColor, Math.min(1, dt * 6));
    bodyMat.emissive.lerp(targetThemeColor, Math.min(1, dt * 6));
    footRingMat.color.lerp(targetThemeColor, Math.min(1, dt * 6));

    // Halo rotation & orbiting stage event orbs
    const haloSpeed = state.playing ? 0.65 : 0.12;
    stateHalo.rotation.z += dt * haloSpeed;
    const targetHaloTilt = state.playing ? Math.PI * 0.42 : Math.PI * 0.25;
    stateHalo.rotation.x += (targetHaloTilt - stateHalo.rotation.x) * Math.min(1, dt * 5);

    const orbSpeed = state.playing ? 0.85 : 0.15;
    for (const o of stageOrbs) {
      const a = elapsed * orbSpeed + o.offset;
      o.mesh.position.set(Math.cos(a) * 2.85, 1.85 + Math.sin(a * 2) * 0.28, -0.6 + Math.sin(a) * 1.15);
      o.mesh.rotation.y += dt * 2.1;
      o.mesh.rotation.x += dt * 1.1;
    }

    // Player physics & movement
    const prevX = playerGroup.position.x;
    playerGroup.position.x += (state.targetX - playerGroup.position.x) * Math.min(1, dt * 10);
    playerGroup.position.z += (state.targetZ - playerGroup.position.z) * Math.min(1, dt * 8);
    const vx = (playerGroup.position.x - prevX) / Math.max(dt, 0.001);

    // Jump arc
    if (state.jumpY > 0 || state.jumpVel > 0) {
      state.jumpY += state.jumpVel * dt;
      state.jumpVel -= 18 * dt;
      if (state.jumpY <= 0) {
        state.jumpY = 0;
        state.jumpVel = 0;
      }
    }

    const hoverBob = state.playing ? Math.sin(elapsed * 3.1) * 0.09 : 0;
    playerGroup.position.y = 0.68 + state.jumpY + hoverBob;

    // Banking tilt when moving left/right + celebratory spin
    const targetBank = THREE.MathUtils.clamp(-vx * 0.055, -0.35, 0.35);
    playerGroup.rotation.z += (targetBank - playerGroup.rotation.z) * Math.min(1, dt * 10);
    if (state.spinBoost > 0.01) {
      playerGroup.rotation.y += state.spinBoost * dt;
      state.spinBoost *= Math.pow(0.08, dt);
    } else {
      // Gently return facing forward
      playerGroup.rotation.y += (0 - playerGroup.rotation.y) * Math.min(1, dt * 6);
    }

    footRing.position.x = playerGroup.position.x;
    footRing.position.z = playerGroup.position.z;
    const footScale = 1 + state.jumpY * 0.28;
    footRing.scale.setScalar(footScale);
    footRingMat.opacity = Math.max(0.18, 0.65 - state.jumpY * 0.22);

    playerLight.position.set(
      playerGroup.position.x,
      playerGroup.position.y + 0.6,
      playerGroup.position.z + 0.6
    );
    playerLight.color.copy(stateLight.color);

    // Update & dispose expired VFX
    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.age += dt;
      const t = fx.age / fx.duration;
      if (t >= 1) {
        scene.remove(fx.mesh);
        disposeObject3D(fx.mesh);
        effects.splice(i, 1);
      } else {
        fx.update(t, dt);
      }
    }

    renderer.render(scene, camera);
  }

  function loop() {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    step(dt, clock.elapsedTime);
  }

  if (isReducedMotion()) {
    step(0.016, 0);
  } else {
    loop();
  }

  return registerController({
    setPosition(normX) {
      const clamped = Math.max(0, Math.min(1, Number(normX) || 0));
      state.targetX = THREE.MathUtils.lerp(-3.2, 3.2, clamped);
      spawnRing(state.targetX, 0.03, state.targetZ, 0x22d3ee, 1.4, 0.45);
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    triggerJump(isPlaying) {
      if (isPlaying) {
        state.jumpVel = 6.2;
        state.spinBoost = 11.0;
        spawnRing(playerGroup.position.x, 0.04, playerGroup.position.z, 0xa3e635, 3.1, 0.72);
      } else {
        state.jumpVel = 2.2;
        spawnRing(playerGroup.position.x, 0.04, playerGroup.position.z, 0xf59e0b, 1.6, 0.5);
      }
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    setGameState(mode) {
      state.playing = mode !== "PAUSE";
      spawnRing(0, 0.05, 0, state.playing ? 0x22d3ee : 0x818cf8, 4.2, 0.8);
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    triggerClick(normX, normY) {
      const x = THREE.MathUtils.lerp(-3.6, 3.6, Math.max(0, Math.min(1, normX)));
      const z = THREE.MathUtils.lerp(-1.9, 1.9, Math.max(0, Math.min(1, normY)));
      spawnRing(x, 0.04, z, 0xf43f5e, 2.6, 0.75);
      spawnBeacon(x, z, 0xf43f5e);
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    flushQueue(count) {
      spawnQueueBurst(count);
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      container.removeEventListener("pointermove", onStageMove);
      container.removeEventListener("pointerleave", onStageLeave);
      effects.forEach((fx) => {
        scene.remove(fx.mesh);
        disposeObject3D(fx.mesh);
      });
      effects.length = 0;
      disposeObject3D(scene);
      renderer.dispose();
    },
  });
}

/* ==========================================================================
 * 3. Login Page 3D Access Event-Loop Gyroscope (Login.html)
 * ========================================================================== */
function createLoginCore3D(container) {
  if (!container) return null;

  const canvas = document.createElement("canvas");
  canvas.className = "block h-full w-full";
  canvas.setAttribute("aria-hidden", "true");
  container.replaceChildren(canvas);

  const renderer = createRenderer(canvas, true);
  if (!renderer) {
    container.replaceChildren();
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 40);
  camera.position.set(0, 0.5, 6.2);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0x99f6e4, 0x0b1024, 0.85));
  const keyLight = new THREE.PointLight(0x22d3ee, 22, 18, 1.5);
  keyLight.position.set(3.5, 3.5, 4);
  scene.add(keyLight);

  const backLight = new THREE.PointLight(0x818cf8, 18, 18, 1.5);
  backLight.position.set(-4, -2.5, 3);
  scene.add(backLight);

  const rig = new THREE.Group();
  scene.add(rig);

  // Outer gyroscope ring
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.75, 0.045, 16, 72),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.85,
    })
  );
  rig.add(outerRing);

  // Inner tilted orbit ring
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.28, 0.035, 14, 64),
    new THREE.MeshStandardMaterial({
      color: 0x1e1b4b,
      emissive: 0x818cf8,
      emissiveIntensity: 0.7,
      roughness: 0.25,
      metalness: 0.8,
    })
  );
  innerRing.rotation.x = Math.PI / 3;
  rig.add(innerRing);

  // Central sculpted core
  const coreGeo = new THREE.OctahedronGeometry(0.76, 0);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0a1c2e,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.55,
    roughness: 0.16,
    metalness: 0.85,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  rig.add(core);

  const coreWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(coreGeo),
    new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9 })
  );
  coreWire.scale.setScalar(1.16);
  rig.add(coreWire);

  // Orbiting event satellites (4 nodes representing INIT, KEYDOWN, MOUSE, QUIT)
  const satellites = [];
  const satColors = [0x22d3ee, 0xa3e635, 0xf43f5e, 0x818cf8];
  const satGeo = new THREE.SphereGeometry(0.1, 14, 14);
  for (let i = 0; i < 4; i++) {
    const sat = new THREE.Mesh(
      satGeo.clone(),
      new THREE.MeshBasicMaterial({ color: satColors[i] })
    );
    rig.add(sat);
    satellites.push({ mesh: sat, angle: (i * Math.PI) / 2, radius: 1.75 });
  }
  satGeo.dispose();

  const state = {
    speed: 1,
    targetSpeed: 1,
    pulse: 0,
    targetColor: new THREE.Color(0x22d3ee),
    shake: 0,
  };

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  let rafId = 0;
  let disposed = false;
  const clock = new THREE.Clock();

  function step(dt, elapsed) {
    state.speed += (state.targetSpeed - state.speed) * Math.min(1, dt * 5);
    state.pulse *= Math.pow(0.06, dt);
    state.shake *= Math.pow(0.02, dt);

    keyLight.color.lerp(state.targetColor, Math.min(1, dt * 6));
    coreMat.emissive.lerp(state.targetColor, Math.min(1, dt * 6));
    outerRing.material.emissive.lerp(state.targetColor, Math.min(1, dt * 6));

    outerRing.rotation.z += dt * 0.45 * state.speed;
    outerRing.rotation.x = Math.sin(elapsed * 0.7) * 0.28 + 0.35;
    innerRing.rotation.y -= dt * 0.8 * state.speed;
    innerRing.rotation.x = Math.PI / 3 + Math.cos(elapsed * 0.85) * 0.25;

    core.rotation.y += dt * 0.7 * state.speed;
    core.rotation.x += dt * 0.35 * state.speed;
    coreWire.rotation.copy(core.rotation);

    const scalePulse = 1 + state.pulse * 0.16;
    core.scale.setScalar(scalePulse);
    coreWire.scale.setScalar(1.16 * scalePulse);

    rig.position.y = Math.sin(elapsed * 1.6) * 0.1;
    rig.position.x = state.shake > 0.01 ? Math.sin(elapsed * 50) * state.shake * 0.2 : 0;

    for (const s of satellites) {
      s.angle += dt * 0.9 * state.speed;
      s.mesh.position.set(
        Math.cos(s.angle) * s.radius,
        Math.sin(s.angle) * s.radius * 0.36,
        Math.sin(s.angle) * s.radius * 0.85
      );
    }

    renderer.render(scene, camera);
  }

  function loop() {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    step(dt, clock.elapsedTime);
  }

  if (isReducedMotion()) {
    step(0.016, 0);
  } else {
    loop();
  }

  return registerController({
    setFocus(mode) {
      if (mode === "id") {
        state.targetColor.setHex(0x22d3ee);
        state.targetSpeed = 1.45;
      } else if (mode === "pw") {
        state.targetColor.setHex(0x818cf8);
        state.targetSpeed = 1.7;
      } else {
        state.targetColor.setHex(0x22d3ee);
        state.targetSpeed = 1.0;
      }
    },
    pulseInput() {
      state.pulse = 1.0;
    },
    setStatus(status) {
      if (status === "loading") {
        state.targetSpeed = 3.2;
        state.targetColor.setHex(0x38bdf8);
      } else if (status === "ok") {
        state.targetSpeed = 2.0;
        state.targetColor.setHex(0xa3e635);
        state.pulse = 1.4;
      } else if (status === "error") {
        state.targetSpeed = 0.8;
        state.targetColor.setHex(0xf43f5e);
        state.shake = 1.0;
      } else {
        state.targetSpeed = 1.0;
        state.targetColor.setHex(0x22d3ee);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      disposeObject3D(scene);
      renderer.dispose();
    },
  });
}

/* ==========================================================================
 * 4. Lab 3D Mission Event-Loop Reactor (Game.html)
 * ========================================================================== */
function createLabReactor3D(container) {
  if (!container) return null;

  const canvas = document.createElement("canvas");
  canvas.className = "block h-full w-full";
  canvas.setAttribute("aria-hidden", "true");
  container.replaceChildren(canvas);

  const renderer = createRenderer(canvas, true);
  if (!renderer) {
    container.replaceChildren();
    return null;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 40);
  camera.position.set(0, 1.35, 5.4);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0x99f6e4, 0x0b1024, 0.85));
  const coreLight = new THREE.PointLight(0x22d3ee, 20, 14, 1.5);
  coreLight.position.set(2.5, 2.8, 3.5);
  scene.add(coreLight);

  const rimLight = new THREE.PointLight(0x818cf8, 14, 14, 1.5);
  rimLight.position.set(-3, -1.5, 2.5);
  scene.add(rimLight);

  // Orbit track ring (representing the Pygame Event Loop)
  const track = new THREE.Mesh(
    new THREE.TorusGeometry(1.75, 0.025, 10, 64),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.4 })
  );
  track.rotation.x = Math.PI * 0.44;
  scene.add(track);

  // Central morphing mission mesh container
  const centerGroup = new THREE.Group();
  scene.add(centerGroup);

  const lessonGeometries = [
    () => new THREE.BoxGeometry(1.05, 0.78, 0.78), // 1: Window
    () => new THREE.TorusGeometry(0.62, 0.2, 16, 40), // 2: Event Loop
    () => new THREE.OctahedronGeometry(0.75, 0), // 3: Keyboard
    () => new THREE.ConeGeometry(0.62, 1.15, 6), // 4: Mouse Pointer
    () => new THREE.TorusKnotGeometry(0.5, 0.16, 48, 12), // 5: Collision
    () => new THREE.IcosahedronGeometry(0.78, 0), // 6: State Machine
  ];

  const centerMat = new THREE.MeshStandardMaterial({
    color: 0x0f1f36,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.55,
    roughness: 0.22,
    metalness: 0.8,
  });
  const wireMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.85,
  });

  let centerMesh = null;
  let centerWire = null;
  let currentLessonIdx = -1;

  function setCenterGeometry(idx) {
    const safeIdx = Math.max(0, Math.min(lessonGeometries.length - 1, idx));
    if (safeIdx === currentLessonIdx) return;
    currentLessonIdx = safeIdx;

    if (centerMesh) {
      centerGroup.remove(centerMesh);
      centerMesh.geometry.dispose();
    }
    if (centerWire) {
      centerGroup.remove(centerWire);
      centerWire.geometry.dispose();
    }

    const geo = lessonGeometries[safeIdx]();
    centerMesh = new THREE.Mesh(geo, centerMat);
    centerWire = new THREE.LineSegments(new THREE.EdgesGeometry(geo), wireMat);
    centerWire.scale.setScalar(1.14);
    centerGroup.add(centerMesh, centerWire);
  }
  setCenterGeometry(0);

  // 6 orbiting mission nodes
  const nodes = [];
  const nodeGeo = new THREE.OctahedronGeometry(0.18, 0);
  for (let i = 0; i < 6; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x475569,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.7,
    });
    const mesh = new THREE.Mesh(nodeGeo.clone(), mat);
    scene.add(mesh);
    nodes.push({ mesh, mat, id: i + 1, done: false, active: i === 0 });
  }
  nodeGeo.dispose();

  const state = {
    flashColor: new THREE.Color(0x22d3ee),
    baseColor: new THREE.Color(0x22d3ee),
    flashAmount: 0,
    speedBoost: 0,
  };

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  let rafId = 0;
  let disposed = false;
  const clock = new THREE.Clock();

  function step(dt, elapsed) {
    state.flashAmount *= Math.pow(0.12, dt);
    state.speedBoost *= Math.pow(0.15, dt);

    const activeColor = state.baseColor.clone().lerp(state.flashColor, state.flashAmount);
    coreLight.color.copy(activeColor);
    centerMat.emissive.copy(activeColor);
    wireMat.color.copy(activeColor);

    const spin = 0.65 + state.speedBoost * 3.5;
    centerGroup.rotation.y += dt * spin;
    centerGroup.rotation.x = Math.sin(elapsed * 0.9) * 0.25;
    centerGroup.position.y = Math.sin(elapsed * 2.1) * 0.08;
    const pulse = 1 + state.flashAmount * 0.18;
    centerGroup.scale.setScalar(pulse);

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const angle = elapsed * 0.42 + (i * Math.PI * 2) / 6;
      n.mesh.position.set(
        Math.cos(angle) * 1.75,
        Math.sin(angle) * 0.35,
        Math.sin(angle) * 1.55
      );
      n.mesh.rotation.y += dt * 1.4;
      const targetScale = n.active ? 1.38 : n.done ? 1.12 : 0.85;
      n.mesh.scale.setScalar(targetScale);
    }

    renderer.render(scene, camera);
  }

  function loop() {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    step(dt, clock.elapsedTime);
  }

  if (isReducedMotion()) {
    step(0.016, 0);
  } else {
    loop();
  }

  return registerController({
    setMission(index, completedIds) {
      const doneSet = new Set(Array.isArray(completedIds) ? completedIds : []);
      setCenterGeometry(index);
      nodes.forEach((n, idx) => {
        n.active = idx === index;
        n.done = doneSet.has(n.id);
        if (n.done) {
          n.mat.emissive.setHex(0xa3e635);
          n.mat.emissiveIntensity = n.active ? 1.2 : 0.85;
        } else if (n.active) {
          n.mat.emissive.setHex(0x22d3ee);
          n.mat.emissiveIntensity = 1.15;
        } else {
          n.mat.emissive.setHex(0x475569);
          n.mat.emissiveIntensity = 0.35;
        }
      });
      state.baseColor.setHex(doneSet.has(index + 1) ? 0xa3e635 : 0x22d3ee);
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    triggerEvent(kind) {
      if (kind === "pass") {
        state.flashColor.setHex(0xa3e635);
        state.flashAmount = 1.0;
        state.speedBoost = 1.4;
      } else if (kind === "error") {
        state.flashColor.setHex(0xf43f5e);
        state.flashAmount = 1.0;
        state.speedBoost = 0.9;
      } else if (kind === "warn") {
        state.flashColor.setHex(0xf59e0b);
        state.flashAmount = 0.95;
        state.speedBoost = 0.6;
      } else {
        state.flashColor.setHex(0x38bdf8);
        state.flashAmount = 0.85;
        state.speedBoost = 1.0;
      }
      if (isReducedMotion()) step(0.016, clock.elapsedTime);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      disposeObject3D(scene);
      renderer.dispose();
    },
  });
}

/* ==========================================================================
 * 5. Tactile CSS 3D Depth Tilt Cards (pointer-reactive, respects reduced motion)
 * ========================================================================== */
function initTiltCards(root = document) {
  if (isReducedMotion()) return;
  if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return;

  const cards = root.querySelectorAll("[data-tilt-3d]");
  cards.forEach((card) => {
    if (card.dataset.tiltBound === "1") return;
    card.dataset.tiltBound = "1";

    card.addEventListener(
      "pointermove",
      (e) => {
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;
        const rx = (0.5 - py) * 7.5;
        const ry = (px - 0.5) * 7.5;
        card.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
        card.style.setProperty("--my", (py * 100).toFixed(1) + "%");
        card.style.transform = `perspective(950px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-3px)`;
      },
      { passive: true }
    );

    card.addEventListener(
      "pointerleave",
      () => {
        card.style.transform = "";
      },
      { passive: true }
    );
  });
}

// Expose global API for classic inline scripts in Home.html, Login.html, Game.html
window.PEQ3D = {
  createAmbientBackdrop,
  createEventStage3D,
  createLoginCore3D,
  createLabReactor3D,
  initTiltCards,
};

window.dispatchEvent(new CustomEvent("peq3d:ready"));
})(window.THREE);
