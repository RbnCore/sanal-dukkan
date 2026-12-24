/* Draws window.LAYOUT (layout.js) with three.js. No sizes of the shop live here. */
(function () {
  'use strict';

  var EYE = 1.65;          // eye height
  var EYE_LOW = 0.50;      // eye height when crouching (N)
  var RADIUS = 0.22;       // player collision radius
  var WALK = 1.6;          // m/s
  var RUN = 3.4;
  var OUTSIDE = 2.5;       // how far one can walk out of the entrance

  var warnings = [];
  function warn(msg) { warnings.push(msg); console.warn('[layout] ' + msg); }
  function fail(text) {
    var box = document.getElementById('message');
    box.textContent = text;
    box.style.display = 'flex';
  }

  var THREE = window.THREE;
  var L = window.LAYOUT;
  if (!THREE) { fail('3B kütüphanesi yüklenemedi (vendor/three.min.js eksik).'); return; }
  if (!L || !L.room || !(L.room.width > 0) || !(L.room.length > 0) || !(L.room.height > 0)) {
    fail('layout.js okunamadı ya da oda ölçüleri geçersiz. Tarayıcı konsoluna bakın.');
    return;
  }

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    fail('Bu tarayıcıda 3B görüntü (WebGL) açılamadı. Güncel Chrome ya da Edge ile deneyin; ' +
      'tarayıcı ayarlarında "donanım hızlandırma" açık olmalı.');
    return;
  }

  var R = L.room;
  var W = R.width, LEN = R.length, H = R.height;
  var T = R.wallThickness > 0 ? R.wallThickness : 0.2;
  var COL = Object.assign({
    wall: '#f3eee4', wallTop: '#5d5a55', ceiling: '#faf7f1', floor: '#c9ab82', skirting: '#ffffff',
    accent: '#0f3f3e', wood: '#b98d5c', metal: '#9aa0a3', profile: '#474b4f', cardboard: '#b88a55',
    kitchenFront: '#f8f4ea', worktop: '#c69c6d', tile: '#eef2f0'
  }, L.colors || {});

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;   // the scene is static
  renderer.shadowMap.needsUpdate = true;
  document.body.appendChild(renderer.domElement);
  var canvas = renderer.domElement;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe6e8');
  var camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 200);
  camera.rotation.order = 'YXZ';

  /* ---------- helpers ---------- */

  var materials = {};
  function mat(color) {
    if (!materials[color]) materials[color] = new THREE.MeshLambertMaterial({ color: color });
    return materials[color];
  }

  // Kitchen fronts face away from the lights; a little glow keeps them bright and homely.
  materials[COL.kitchenFront] = new THREE.MeshLambertMaterial({ color: COL.kitchenFront,
    emissive: COL.kitchenFront, emissiveIntensity: 0.13 });

  // Box given by its size and the centre of its underside.
  function box(parent, w, h, d, x, y, z, material, noShadow) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
      typeof material === 'string' ? mat(material) : material);
    m.position.set(x, y + h / 2, z);
    m.castShadow = !noShadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  // Plan rectangle {x0,y0,x1,y1} extruded between two heights.
  function slab(parent, r, from, to, material, noShadow) {
    return box(parent, r.x1 - r.x0, to - from, r.y1 - r.y0,
      (r.x0 + r.x1) / 2, from, (r.y0 + r.y1) / 2, material, noShadow);
  }

  function num(v) { return typeof v === 'number' && isFinite(v); }
  function fmt(v) { return v.toFixed(2).replace('.', ','); }
  function size(v, est) { return (est ? '≈ ' : '') + fmt(v) + ' m'; }

  function canvasTexture(width, height, paint) {
    var c = document.createElement('canvas');
    c.width = width; c.height = height;
    paint(c.getContext('2d'), width, height);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* ---------- labels and marks ---------- */

  var labelRoot = document.getElementById('labels');
  var labels = [];
  // kind: 'name' (top view), 'dim' (measures), 'est' (estimated)
  function label(text, x, y, z, kind, priority) {
    var el = document.createElement('div');
    el.className = 'label' + (kind === 'est' ? ' est' : kind === 'name' ? ' name' : '');
    el.textContent = text;
    el.style.display = 'none';
    labelRoot.appendChild(el);
    var entry = { el: el, pos: new THREE.Vector3(x, y, z), kind: kind, priority: priority || 0 };
    labels.push(entry);
    return entry;
  }

  // Small objects: far away show a short text (or nothing), close up the full one.
  var NEAR = 2.3, TAG_NEAR = 1.6;   // TAG_NEAR: cable names
  function whenNear(entry, farText) {
    entry.full = entry.el.textContent;
    entry.far = farText;
  }

  var dimsTop = new THREE.Group(), dimsWalk = new THREE.Group(), estMarks = new THREE.Group();
  var objectDims = new THREE.Group();   // part lengths of objects, both modes
  var topMarks = new THREE.Group();     // door / window symbols drawn on the wall tops
  scene.add(dimsTop, dimsWalk, objectDims, estMarks, topMarks);

  var lineMat = new THREE.LineBasicMaterial({ color: COL.accent, depthTest: false });
  var estMat = new THREE.LineBasicMaterial({ color: '#c2620e', depthTest: false });

  function line(parent, pts, material) {
    var g = new THREE.BufferGeometry().setFromPoints(pts.map(function (p) {
      return new THREE.Vector3(p[0], p[1], p[2]);
    }));
    var l = new THREE.Line(g, material);
    l.renderOrder = 5;
    parent.add(l);
  }

  // Dimension line between two plan points, with end ticks.
  function dimension(parent, a, b, level) {
    var dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
    var tx = -dy / n * 0.09, ty = dx / n * 0.09;
    line(parent, [[a[0], level, a[1]], [b[0], level, b[1]]], lineMat);
    [a, b].forEach(function (p) {
      line(parent, [[p[0] - tx, level, p[1] - ty], [p[0] + tx, level, p[1] + ty]], lineMat);
    });
  }

  function estimatedOutline(object3d) {
    var bounds = new THREE.Box3().setFromObject(object3d);
    var helper = new THREE.Box3Helper(bounds, '#c2620e');
    helper.material = estMat;
    helper.renderOrder = 6;
    estMarks.add(helper);
  }

  /* ---------- walls and openings ---------- */

  var colliders = [];   // {cx, cy, hw, hd, angle} in the plan
  var solids = [];      // {id, rect, from, to} for overlap warnings
  var wallMeshes = [];  // used to hide labels behind walls

  function rectCollider(r) {
    return { cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2,
      hw: (r.x1 - r.x0) / 2, hd: (r.y1 - r.y0) / 2, angle: 0 };
  }

  var walls = [
    { id: 'wall-top', label: 'Üst duvar', x0: -T, y0: -T, x1: W + T, y1: 0, inner: '+y' },
    { id: 'wall-bottom', label: 'Alt duvar', x0: -T, y0: LEN, x1: W + T, y1: LEN + T, inner: '-y' },
    { id: 'wall-left', label: 'Sol duvar', x0: -T, y0: 0, x1: 0, y1: LEN, inner: '+x' },
    { id: 'wall-right', label: 'Sağ duvar', x0: W, y0: 0, x1: W + T, y1: LEN, inner: '-x' }
  ];
  (L.interiorWalls || []).forEach(function (w) {
    if (!w || !w.id || ![w.x, w.y, w.w, w.d].every(num) || w.w <= 0 || w.d <= 0) {
      warn('Geçersiz iç duvar atlandı: ' + (w && w.id));
      return;
    }
    walls.push({ id: w.id, label: w.label || w.id, x0: w.x, y0: w.y, x1: w.x + w.w, y1: w.y + w.d,
      interior: true, estimated: !!w.estimated });
  });

  var wallById = {};
  walls.forEach(function (w) {
    w.axis = (w.x1 - w.x0) >= (w.y1 - w.y0) ? 'x' : 'y';
    w.openings = [];
    wallById[w.id] = w;
  });

  (L.openings || []).forEach(function (o) {
    var w = o && wallById[o.wall];
    if (!w) { warn('Açıklık atlandı, duvar yok: ' + (o && o.id)); return; }
    var lo = w.axis === 'x' ? w.x0 : w.y0, hi = w.axis === 'x' ? w.x1 : w.y1;
    var sill = o.type === 'door' ? 0 : o.sill;
    if (![o.start, o.width, o.height, sill].every(num) || o.width <= 0 || o.height <= 0 || sill < 0 ||
        o.start < lo - 1e-6 || o.start + o.width > hi + 1e-6 || sill + o.height > H + 1e-6) {
      warn('Geçersiz açıklık atlandı (duvara sığmıyor): ' + o.id);
      return;
    }
    var clash = w.openings.some(function (p) {
      return o.start < p.start + p.width && p.start < o.start + o.width;
    });
    if (clash) { warn('Açıklık başka bir açıklıkla çakışıyor, atlandı: ' + o.id); return; }
    w.openings.push(Object.assign({}, o, { sill: sill }));
  });

  // Part of a wall between two positions along its axis.
  function span(w, a, b) {
    return w.axis === 'x' ? { x0: a, x1: b, y0: w.y0, y1: w.y1 } : { x0: w.x0, x1: w.x1, y0: a, y1: b };
  }

  var wallGroup = new THREE.Group();
  scene.add(wallGroup);

  function wallPiece(w, a, b, from, to) {
    if (b - a < 1e-4 || to - from < 1e-4) return;
    var side = mat(COL.wall);
    var top = to >= H - 1e-4 ? mat(COL.wallTop) : side;
    var m = slab(wallGroup, span(w, a, b), from, to, [side, side, top, side, side, side]);
    wallMeshes.push(m);
  }

  // Thin strip on the inner faces (skirting board).
  function skirting(w, a, b) {
    var sides = w.interior ? ['-', '+'] : [w.inner.charAt(0)];
    if (!w.interior) {   // outer walls overlap the corners
      var lim = w.axis === 'x' ? W : LEN;
      a = Math.max(a, 0); b = Math.min(b, lim);
    }
    if (b - a < 0.02) return;
    var s = span(w, a, b);
    sides.forEach(function (sign) {
      var r = Object.assign({}, s);
      if (w.axis === 'x') {
        if (sign === '+') { r.y0 = w.y1; r.y1 = w.y1 + 0.015; } else { r.y1 = w.y0; r.y0 = w.y0 - 0.015; }
      } else {
        if (sign === '+') { r.x0 = w.x1; r.x1 = w.x1 + 0.015; } else { r.x1 = w.x0; r.x0 = w.x0 - 0.015; }
      }
      if (r.x0 >= W || r.x1 <= 0 || r.y0 >= LEN || r.y1 <= 0) return;
      slab(wallGroup, r, 0, 0.08, COL.skirting, true);
    });
  }

  function solidParts(w) {
    var lo = w.axis === 'x' ? w.x0 : w.y0, hi = w.axis === 'x' ? w.x1 : w.y1, parts = [], c = lo;
    w.openings.forEach(function (o) {
      if (o.type !== 'door') return;
      parts.push([c, o.start]); c = o.start + o.width;
    });
    parts.push([c, hi]);
    return parts.filter(function (p) { return p[1] - p[0] > 1e-4; }).map(function (p) {
      return { id: w.id, rect: rectCollider(span(w, p[0], p[1])), from: 0, to: H };
    });
  }

  walls.forEach(function (w) {
    var lo = w.axis === 'x' ? w.x0 : w.y0, hi = w.axis === 'x' ? w.x1 : w.y1;
    var cursor = lo;
    w.openings.sort(function (p, q) { return p.start - q.start; });
    w.openings.forEach(function (o) {
      var end = o.start + o.width;
      wallPiece(w, cursor, o.start, 0, H);
      skirting(w, cursor, o.start);
      wallPiece(w, o.start, end, 0, o.sill);
      wallPiece(w, o.start, end, o.sill + o.height, H);
      if (o.type !== 'door') skirting(w, o.start, end);
      cursor = end;
      buildOpening(w, o);
    });
    wallPiece(w, cursor, hi, 0, H);
    skirting(w, cursor, hi);
    // windows stay solid, doors leave a gap
    solidParts(w).forEach(function (s) { solids.push(s); colliders.push(s.rect); });
    if (w.interior && w.estimated) {
      var est = new THREE.Mesh(new THREE.BoxGeometry(w.x1 - w.x0, H, w.y1 - w.y0));
      est.position.set((w.x0 + w.x1) / 2, H / 2, (w.y0 + w.y1) / 2);
      estimatedOutline(est);
      label('≈ ' + w.label + ' (tahmini)', (w.x0 + w.x1) / 2, H * 0.62, (w.y0 + w.y1) / 2, 'est', 1);
    }
  });

  function buildOpening(w, o) {
    var g = new THREE.Group();
    wallGroup.add(g);
    var a = o.start, b = o.start + o.width, from = o.sill, to = o.sill + o.height;
    var thick = w.axis === 'x' ? w.y1 - w.y0 : w.x1 - w.x0;
    var mid = w.axis === 'x' ? (w.y0 + w.y1) / 2 : (w.x0 + w.x1) / 2;

    // Box described along the wall (s0..s1) and across it (centre offset, depth).
    function part(s0, s1, y0, y1, off, depth, material, noShadow) {
      var r = w.axis === 'x'
        ? { x0: s0, x1: s1, y0: mid + off - depth / 2, y1: mid + off + depth / 2 }
        : { y0: s0, y1: s1, x0: mid + off - depth / 2, x1: mid + off + depth / 2 };
      return slab(g, r, y0, y1, material, noShadow);
    }

    var F = 0.05, casing = thick + 0.04;
    part(a - 0.01, a + F, from, to, 0, casing, COL.accent);
    part(b - F, b + 0.01, from, to, 0, casing, COL.accent);
    part(a + F, b - F, to - F, to + 0.01, 0, casing, COL.accent);

    var centre = (a + b) / 2;
    var cx = w.axis === 'x' ? centre : mid, cz = w.axis === 'x' ? mid : centre;

    if (o.type === 'window') {
      part(a + F, b - F, from, from + F, 0, casing, COL.accent);
      part(a - 0.05, b + 0.05, from - 0.035, from, 0, thick + 0.16, COL.skirting);   // sill
      part(centre - 0.025, centre + 0.025, from + F, to - F, 0, 0.05, COL.accent);   // mullion
      var glass = new THREE.MeshLambertMaterial({ color: '#cfe8f3', emissive: '#9fc4d6',
        emissiveIntensity: 0.35, transparent: true, opacity: 0.32, depthWrite: false });
      part(a + F, b - F, from + F, to - F, 0, 0.012, glass, true);
    } else {
      buildDoorLeaf(w, o, g);
    }

    // Plan symbol on top of the wall, only seen from above.
    var symbol = w.axis === 'x'
      ? { x0: a, x1: b, y0: w.y0, y1: w.y1 } : { y0: a, y1: b, x0: w.x0, x1: w.x1 };
    var fill = new THREE.MeshBasicMaterial({ color: o.type === 'window' ? '#6fb6d8' : '#f7f4ee' });
    slab(topMarks, symbol, H + 0.004, H + 0.012, fill, true);
    if (o.type === 'window') {
      var core = w.axis === 'x'
        ? { x0: a, x1: b, y0: mid - 0.02, y1: mid + 0.02 } : { y0: a, y1: b, x0: mid - 0.02, x1: mid + 0.02 };
      slab(topMarks, core, H + 0.012, H + 0.02, new THREE.MeshBasicMaterial({ color: '#ffffff' }), true);
    }

    var text = o.label + ' ' + (o.estimated ? '≈ ' : '') + fmt(o.width) + ' × ' + fmt(o.height) + ' m';
    if (o.type === 'window') text += ' · parapet ' + size(o.sill, o.estimated);
    var inset = w.interior ? 0 : (w.inner.charAt(0) === '+' ? 0.25 : -0.25);
    var lx = w.axis === 'x' ? cx : cx + inset, lz = w.axis === 'x' ? cz + inset : cz;
    label(text, lx, Math.min(to + 0.12, H), lz, 'dim', 3);
    label(o.label, lx, H, lz, 'name', 4);
    if (o.estimated) {
      estimatedOutline(g);
      label('≈ ' + o.label + ' (tahmini)', lx, (from + to) / 2, lz, 'est', 3);
    }
  }

  // Open door leaf (90 degrees), so one can walk through.
  function buildDoorLeaf(w, o, parent) {
    var across = w.axis === 'x' ? 'y' : 'x';
    var swing = o.swingTo || '+' + across;
    if (swing.charAt(1) !== across) {
      warn('Kapının açılma yönü duvara uymuyor: ' + o.id);
      swing = '+' + across;
    }
    var dir = swing.charAt(0) === '-' ? -1 : 1;
    var hinge = o.hinge === 'end' ? o.start + o.width - 0.05 : o.start + 0.05;
    var face = dir > 0 ? (w.axis === 'x' ? w.y1 : w.x1) : (w.axis === 'x' ? w.y0 : w.x0);
    var len = o.width - 0.1, th = 0.04;
    var p0 = Math.min(face, face + dir * len), p1 = Math.max(face, face + dir * len);
    var s0 = o.hinge === 'end' ? hinge : hinge - th, s1 = o.hinge === 'end' ? hinge + th : hinge;
    var r = w.axis === 'x' ? { x0: s0, x1: s1, y0: p0, y1: p1 } : { y0: s0, y1: s1, x0: p0, x1: p1 };
    slab(parent, r, 0.01, o.height - 0.05, COL.wood);
    var knobAt = face + dir * (len - 0.1), s = (s0 + s1) / 2;
    if (w.axis === 'x') box(parent, 0.12, 0.03, 0.03, s, 1.0, knobAt, COL.metal);
    else box(parent, 0.03, 0.03, 0.12, knobAt, 1.0, s, COL.metal);
    colliders.push(rectCollider(r));
  }

  /* ---------- floor, ceiling, outside ---------- */

  function woodTexture(base) {
    return canvasTexture(512, 512, function (c) {
      var seed = 7;
      function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      c.fillStyle = base; c.fillRect(0, 0, 512, 512);
      var pw = 512 / 10;   // 10 planks over 2 m
      for (var i = 0; i < 10; i++) {
        var y = -rnd() * 300;
        while (y < 512) {
          var len = 220 + rnd() * 220;
          c.fillStyle = rnd() > 0.5 ? 'rgba(255,244,224,' + rnd() * 0.22 + ')'
            : 'rgba(80,45,15,' + rnd() * 0.14 + ')';
          c.fillRect(i * pw, y, pw, len);
          c.fillStyle = 'rgba(70,45,20,0.35)';
          c.fillRect(i * pw, y, pw, 1.5);
          y += len;
        }
        c.fillStyle = 'rgba(70,45,20,0.35)';
        c.fillRect(i * pw, 0, 1.5, 512);
      }
    });
  }

  function flat(w, d, x, z, y, material) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  var floorTex = woodTexture(COL.floor);
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(W / 2, LEN / 2);
  flat(W, LEN, W / 2, LEN / 2, 0, new THREE.MeshLambertMaterial({ map: floorTex }));
  flat(W + 14, LEN + 14, W / 2, LEN / 2, -0.02, mat('#a9aca6'));   // outside ground
  // floor under the door thresholds
  walls.forEach(function (w) {
    w.openings.forEach(function (o) {
      if (o.type !== 'door') return;
      var r = span(w, o.start, o.start + o.width);
      flat(r.x1 - r.x0, r.y1 - r.y0, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0.002, mat(COL.wood));
    });
  });

  (L.zones || []).forEach(function (z) {
    if (!z || ![z.x, z.y, z.w, z.d].every(num) || z.w <= 0 || z.d <= 0) {
      warn('Geçersiz bölge atlandı: ' + (z && z.id));
      return;
    }
    var cx = z.x + z.w / 2, cy = z.y + z.d / 2;
    if (z.floorColor) flat(z.w, z.d, cx, cy, 0.003, mat(z.floorColor));
    label(z.label, cx, 0.9, cy, 'name', 5);
    label(z.label + ' ' + (z.estimated ? '≈ ' : '') + fmt(z.w) + ' × ' + fmt(z.d) + ' m',
      cx, 0.9, cy, 'dim', 4);
  });

  var ceiling = flat(W, LEN, W / 2, LEN / 2, H, mat(COL.ceiling));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.receiveShadow = false;
  // Invisible lid that only casts shadows, so sunlight enters through the window alone.
  var lid = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * T, 0.1, LEN + 2 * T),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  lid.position.set(W / 2, H + 0.08, LEN / 2);
  lid.castShadow = true;
  scene.add(lid);

  /* ---------- lights ---------- */

  scene.add(new THREE.HemisphereLight('#ffffff', '#c9bca8', 2.0));
  var fill = new THREE.DirectionalLight('#fff4e6', 0.45);
  fill.position.set(-2, 6, 5);
  scene.add(fill);

  var sun = new THREE.DirectionalLight('#fff0d4', 2.2);
  sun.position.set(W + 5, 5.2, LEN * 0.34);
  sun.target.position.set(W / 2 - 0.5, 0, LEN * 0.52);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  var reach = Math.max(W, LEN) * 0.85;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 25 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  var lampPanels = [];
  var panelMat = new THREE.MeshBasicMaterial({ color: '#fffdf5' });
  [0.27, 0.73].forEach(function (f) {
    var lamp = new THREE.PointLight('#ffe9cc', 2.2, 0, 2);
    lamp.position.set(W * 0.45, H - 0.35, LEN * f);
    scene.add(lamp);
    lampPanels.push(box(scene, 0.5, 0.03, 0.5, W * 0.45, H - 0.03, LEN * f, panelMat, true));
  });

  // Tiled rooms: floor grid, wall tiles on the inner faces (doors left free), suspended ceiling.
  // The "light" is a faint glow on the room's own surfaces, so nothing outside changes.
  function tileTexture(base, grout) {
    var t = canvasTexture(128, 128, function (c) {
      c.fillStyle = grout;
      c.fillRect(0, 0, 128, 128);
      c.fillStyle = base;
      c.fillRect(1, 1, 126, 126);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function tiledPlane(width, height, u0, v0, tw, th, material) {
    var geometry = new THREE.PlaneGeometry(width, height);
    var p = geometry.attributes.position, uv = geometry.attributes.uv;
    for (var i = 0; i < p.count; i++) {
      uv.setXY(i, (p.getX(i) + width / 2 + u0) / tw, (p.getY(i) + height / 2 + v0) / th);
    }
    var m = new THREE.Mesh(geometry, material);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  function glowing(map) {
    return new THREE.MeshLambertMaterial({ map: map, emissive: '#ffffff', emissiveMap: map,
      emissiveIntensity: 0.12 });
  }
  // Slat ceiling below the main one: satin black strips with thin joints, edge trim, recessed spots.
  // Its faces look down only, so the top view sees through it; trim and spots are hidden there.
  function suspendedCeiling(z, c) {
    var h = c.height, slat = c.slat > 0 ? c.slat : 0.10, alongY = c.along !== 'x';
    var across = alongY ? z.w : z.d, along = alongY ? z.d : z.w;
    var color = new THREE.Color(c.color || '#1b1b1d');
    function shade(k) { return '#' + color.clone().multiplyScalar(k).getHexString(); }
    var strip = canvasTexture(128, 8, function (ctx) {
      var sheen = ctx.createLinearGradient(0, 0, 128, 0);
      sheen.addColorStop(0, shade(0.8));
      sheen.addColorStop(0.35, shade(2.6));
      sheen.addColorStop(0.55, shade(1.3));
      sheen.addColorStop(1, shade(0.8));
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, 128, 8);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 4, 8);
      ctx.fillStyle = shade(3.4);
      ctx.fillRect(4, 0, 2, 8);
    });
    strip.wrapS = strip.wrapT = THREE.RepeatWrapping;
    strip.repeat.set(across / slat, 1);
    var cover = new THREE.Mesh(new THREE.PlaneGeometry(across, along), new THREE.MeshBasicMaterial({ map: strip }));
    cover.rotation.set(Math.PI / 2, 0, alongY ? 0 : Math.PI / 2);
    cover.position.set(z.x + z.w / 2, h, z.y + z.d / 2);
    scene.add(cover);
    var trim = '#0b0b0c';   // finishing profile along the walls
    lampPanels.push(box(scene, z.w, 0.025, 0.02, z.x + z.w / 2, h - 0.025, z.y + 0.022, trim, true),
      box(scene, z.w, 0.025, 0.02, z.x + z.w / 2, h - 0.025, z.y + z.d - 0.022, trim, true),
      box(scene, 0.02, 0.025, z.d, z.x + 0.022, h - 0.025, z.y + z.d / 2, trim, true),
      box(scene, 0.02, 0.025, z.d, z.x + z.w - 0.022, h - 0.025, z.y + z.d / 2, trim, true));

    var light = c.spotColor || '#ffe6bf';
    var fade = canvasTexture(128, 128, function (ctx) {
      var glow = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 128, 128);
    });
    function glowMaterial(opacity) {
      return new THREE.MeshBasicMaterial({ map: fade, color: light, transparent: true,
        opacity: opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    }
    (c.spots || []).forEach(function (spot) {
      if (!spot || !num(spot.x) || !num(spot.y)) return;
      function disc(radius, y, material) {   // facing down
        var m = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), material);
        m.rotation.x = Math.PI / 2;
        m.position.set(spot.x, y, spot.y);
        scene.add(m);
        lampPanels.push(m);
      }
      disc(0.065, h - 0.002, mat('#aab0b3'));                                   // recess ring
      disc(0.046, h - 0.004, new THREE.MeshBasicMaterial({ color: light }));
      disc(0.19, h - 0.006, glowMaterial(0.35));
      // faint light trace below, on the shower tray if the spot is above it
      var onTray = (L.items || []).some(function (o) {
        return o.type === 'shower' && Math.abs(spot.x - o.x) < o.w / 2 && Math.abs(spot.y - o.y) < o.d / 2;
      });
      var trace = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), glowMaterial(0.25));
      trace.rotation.x = -Math.PI / 2;
      trace.position.set(spot.x, onTray ? 0.106 : 0.008, spot.y);
      scene.add(trace);
    });
    if (c.label) {
      label(c.label + ' · yerden ≈ ' + fmt(h) + ' m', z.x + z.w / 2, h - 0.05, z.y + z.d / 2, 'dim', 3);
    }
  }
  (L.zones || []).forEach(function (z) {
    if (!z || ![z.x, z.y, z.w, z.d].every(num)) return;
    if (z.floorTile > 0) {
      var floor = tiledPlane(z.w, z.d, 0, 0, z.floorTile, z.floorTile,
        glowing(tileTexture(z.floorColor || '#c9cccd', '#a9adae')));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(z.x + z.w / 2, 0.004, z.y + z.d / 2);
    }
    var t = z.wallTile;
    if (t) {
      var material = glowing(tileTexture('#eceeec', '#b9bdbc')), off = 0.016;
      var sides = [   // axis the face runs along, its fixed coordinate, range, turn
        { axis: 'x', at: z.y, from: z.x, to: z.x + z.w, inward: 1, turn: 0 },
        { axis: 'x', at: z.y + z.d, from: z.x, to: z.x + z.w, inward: -1, turn: Math.PI },
        { axis: 'y', at: z.x, from: z.y, to: z.y + z.d, inward: 1, turn: Math.PI / 2 },
        { axis: 'y', at: z.x + z.w, from: z.y, to: z.y + z.d, inward: -1, turn: -Math.PI / 2 }
      ];
      sides.forEach(function (side) {
        var doors = [];
        walls.forEach(function (w) {
          if (w.axis !== side.axis) return;
          var f0 = side.axis === 'x' ? w.y0 : w.x0, f1 = side.axis === 'x' ? w.y1 : w.x1;
          if (Math.abs(f0 - side.at) > 0.001 && Math.abs(f1 - side.at) > 0.001) return;
          w.openings.forEach(function (o) { if (o.type === 'door') doors.push(o); });
        });
        function panel(a, b, y0, y1) {
          if (b - a < 0.001 || y1 - y0 < 0.001) return;
          var m = tiledPlane(b - a, y1 - y0, a - side.from, y0, t.w, t.h, material);
          var fixed = side.at + side.inward * off, mid = (a + b) / 2;
          m.position.set(side.axis === 'x' ? mid : fixed, (y0 + y1) / 2, side.axis === 'x' ? fixed : mid);
          m.rotation.y = side.turn;
        }
        var at = side.from;
        doors.sort(function (a, b) { return a.start - b.start; }).forEach(function (o) {
          panel(at, o.start, 0, t.height);
          panel(o.start, o.start + o.width, o.height, t.height);
          at = o.start + o.width;
        });
        panel(at, side.to, 0, t.height);
      });
    }
    var c = z.ceiling;
    if (c && c.height > 0) suspendedCeiling(z, c);
  });

  /* ---------- objects (fixtures and items) ---------- */

  var shadowTex = canvasTexture(64, 64, function (c) {
    c.filter = 'blur(6px)';
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(11, 11, 42, 42);
  });
  var contactMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false,
    opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -1 });

  function contactShadow(parent, w, d, x, z, y, spread) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w * (spread || 1.5), d * (spread || 1.5)), contactMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y === undefined ? 0.006 : y, z);
    parent.add(m);
  }

  function positions(list, fallback) {
    if (!Array.isArray(list)) return fallback;
    return list.filter(function (p) { return num(p) && p >= 0 && p <= 1; });
  }

  // Many copies of one shape in a single draw call. list: {x, y, z, sx, sy, sz, color}
  function instances(parent, geometry, list) {
    if (!list.length) return;
    var mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), list.length);
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    list.forEach(function (it, i) {
      m.compose(new THREE.Vector3(it.x, it.y, it.z), q,
        new THREE.Vector3(it.sx || 1, it.sy || 1, it.sz || 1));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(it.color));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  // Filament spools on the upper boards, part boxes on the two lowest ones.
  // Nothing goes on the top board, so the shelf keeps its stated height.
  function spoolsAndBoxes(g, o, boards) {
    var colors = ['#e0782f', '#2a8a80', '#e8e6e0', '#2b2f33', '#b3372f', '#2f5d8a', '#d9b23c', '#4f8f4a'];
    var boxColors = [COL.cardboard, '#a87d4c', '#54646b', COL.accent];
    var inner = o.w - 0.09, depth = o.d;
    var rims = [], coils = [], hubs = [], holes = [], boxes = [], tags = [];
    var seed = 11;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var level = 0; level < boards.length - 1; level++) {
      var floor = boards[level] + 0.03, room = boards[level + 1] - floor - 0.02;
      if (level < 2) {
        var x = -inner / 2;
        while (true) {
          var bw = 0.24 + rnd() * 0.14, bh = Math.min(room, 0.17 + rnd() * 0.12), bd = depth * 0.8;
          if (x + bw > inner / 2) break;
          boxes.push({ x: x + bw / 2, y: floor + bh / 2, z: 0.01, sx: bw, sy: bh, sz: bd,
            color: boxColors[Math.floor(rnd() * boxColors.length)] });
          tags.push({ x: x + bw / 2, y: floor + bh * 0.55, z: 0.01 + bd / 2 + 0.002,
            sx: bw * 0.45, sy: bh * 0.22, sz: 0.003, color: '#f4f1ea' });
          x += bw + 0.025;
        }
      } else {
        var r = Math.min(0.10, room / 2, depth / 2);
        var n = Math.floor(inner / (2 * r + 0.012)), step = inner / Math.max(n, 1);
        for (var i = 0; i < n; i++) {
          var sx = -inner / 2 + step * (i + 0.5), y = floor + r, z = depth / 2 - 0.09;
          var k = r / 0.10;
          coils.push({ x: sx, y: y, z: z, sx: k, sy: k, color: colors[(i + level * 3) % colors.length] });
          [-0.034, 0.034].forEach(function (dz) {
            rims.push({ x: sx, y: y, z: z + dz, sx: k, sy: k, color: '#24272a' });
          });
          hubs.push({ x: sx, y: y, z: z + 0.037, sx: k, sy: k, color: '#3a3e42' });
          holes.push({ x: sx, y: y, z: z + 0.04, sx: k, sy: k, color: '#d9d6cf' });
        }
      }
    }
    function disc(radius, length) {
      var geo = new THREE.CylinderGeometry(radius, radius, length, 20);
      geo.rotateX(Math.PI / 2);   // the axis points out of the shelf
      return geo;
    }
    instances(g, disc(0.090, 0.062), coils);
    instances(g, new THREE.TorusGeometry(0.093, 0.007, 6, 24), rims);
    instances(g, disc(0.045, 0.012), hubs);
    instances(g, disc(0.018, 0.01), holes);
    instances(g, new THREE.BoxGeometry(1, 1, 1), boxes);
    instances(g, new THREE.BoxGeometry(1, 1, 1), tags);
  }

  // Every builder fills a group: origin at the centre of the underside, front = +z.
  // closed = 0 open (gathered at both ends) .. 1 drawn across the whole window
  var curtains = [];
  function drawCurtains(closed) {
    curtains.forEach(function (c) {
      var width = c.gathered + (1 - c.gathered) * closed;
      c.panels.forEach(function (p) {
        p.mesh.scale.set(-p.side * width, 1, 1.4 - 0.4 * closed);   // bunched cloth folds deeper
      });
    });
  }

  var builders = {
    column: function (g, o) {   // structural pillar in wall colour, with its own skirting
      var w = o.w, d = o.d, h = o.h, side = mat(COL.wall);
      var body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
        [side, side, mat(COL.wallTop), side, side, side]);
      body.position.y = h / 2;
      body.castShadow = body.receiveShadow = true;
      g.add(body);
      wallMeshes.push(body);
      box(g, w + 0.015, 0.08, 0.015, 0.0075, 0, d / 2 + 0.0075, COL.skirting);
      box(g, 0.015, 0.08, d, w / 2 + 0.0075, 0, 0, COL.skirting);
    },
    'fuse-box': function (g, o) {   // household panel: cover, breaker window, warning sign
      var w = o.w, d = o.d, h = o.h, front = d / 2;
      box(g, w, h, d - 0.012, 0, 0, -0.006, '#dfe1e0');
      box(g, w - 0.03, h - 0.03, 0.012, 0, 0.015, front - 0.006, '#f4f5f3');       // cover
      box(g, w * 0.74, h * 0.24, 0.002, 0, h * 0.40, front + 0.001, '#3b4245', true);   // window
      var n = 8, step = w * 0.70 / n;
      for (var i = 0; i < n; i++) {
        var x = -w * 0.35 + step * (i + 0.5);
        box(g, step * 0.82, h * 0.18, 0.003, x, h * 0.43, front + 0.003, '#eceeed', true);
        box(g, step * 0.40, h * 0.06, 0.004, x, h * 0.50, front + 0.006, '#0f3f3e', true);
      }
      box(g, 0.012, 0.07, 0.008, w / 2 - 0.035, h * 0.16, front + 0.003, '#8d9295', true);   // catch
      function sign(points, z, color) {
        var shape = new THREE.Shape(points.map(function (p) { return new THREE.Vector2(p[0], p[1]); }));
        var m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: color }));
        m.position.set(0, h * 0.73, z);
        g.add(m);
      }
      sign([[-0.052, 0], [0.052, 0], [0, 0.09]], front + 0.001, '#1d2023');
      sign([[-0.042, 0.006], [0.042, 0.006], [0, 0.079]], front + 0.002, '#f2c230');
      sign([[0.006, 0.058], [-0.014, 0.031], [-0.001, 0.031], [-0.008, 0.012], [0.015, 0.041],
        [0.002, 0.041]], front + 0.003, '#1d2023');
    },
    pegboard: function (g, o) {   // printed tiles: slots and seams are painted, no extra geometry
      var t = o.tile > 0 ? o.tile : 0.2, color = o.color || '#b9c0bf', front = o.d / 2;
      var canvas = document.createElement('canvas'), S = 256, px = S / 200;   // drawn as a 20 cm tile
      canvas.width = canvas.height = S;
      var c = canvas.getContext('2d');
      c.fillStyle = color; c.fillRect(0, 0, S, S);
      c.strokeStyle = '#4f5857'; c.lineWidth = 9 * px; c.lineCap = 'round';
      for (var col = 0; col < 5; col++) {
        for (var row = 0; row < 4; row++) {
          var sx = (20 + col * 40) * px, sy = (15 + row * 50) * px;
          c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx, sy + 20 * px); c.stroke();
        }
      }
      c.lineWidth = 3; c.lineCap = 'butt'; c.strokeStyle = '#7c8584'; c.strokeRect(0, 0, S, S);
      var map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 8;

      var holes = (o.cutouts || []).map(function (k) {
        return { x0: k.x - o.x - k.w / 2, x1: k.x - o.x + k.w / 2,
          y0: k.height - o.elevation, y1: k.height - o.elevation + k.h };
      });
      var pos = [], uv = [], cols = Math.round(o.w / t), rows = Math.round(o.h / t), count = [0, 0];
      function minus(r, h) {   // the parts of rectangle r outside hole h
        if (h.x0 >= r.x1 || h.x1 <= r.x0 || h.y0 >= r.y1 || h.y1 <= r.y0) return [r];
        var parts = [], x0 = Math.max(r.x0, h.x0), x1 = Math.min(r.x1, h.x1);
        if (r.x0 < x0) parts.push({ x0: r.x0, x1: x0, y0: r.y0, y1: r.y1 });
        if (x1 < r.x1) parts.push({ x0: x1, x1: r.x1, y0: r.y0, y1: r.y1 });
        if (r.y0 < h.y0) parts.push({ x0: x0, x1: x1, y0: r.y0, y1: h.y0 });
        if (h.y1 < r.y1) parts.push({ x0: x0, x1: x1, y0: h.y1, y1: r.y1 });
        return parts;
      }
      for (var i = 0; i < cols; i++) {
        for (var j = 0; j < rows; j++) {
          var cx = -o.w / 2 + i * t, cy = j * t;
          var parts = holes.reduce(function (list, h) {
            return [].concat.apply([], list.map(function (r) { return minus(r, h); }));
          }, [{ x0: cx, x1: cx + t, y0: cy, y1: cy + t }]);
          if (parts.length) { count[0]++; if (o.x + cx + t > 2.4) count[1]++; }
          parts.forEach(function (r) {
            [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y0], [r.x1, r.y1], [r.x0, r.y1]]
              .forEach(function (p) {
                pos.push(p[0], p[1], front);
                uv.push((p[0] - cx) / t, (p[1] - cy) / t);
              });
          });
        }
      }
      pegTiles = count;
      var geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.computeVertexNormals();
      var board = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: map }));
      board.receiveShadow = true;
      g.add(board);
      // the 4 mm edges, around the board and around the openings
      [{ x0: -o.w / 2, x1: o.w / 2, y0: 0, y1: o.h }].concat(holes).forEach(function (r) {
        var w = r.x1 - r.x0, h = r.y1 - r.y0, mx = (r.x0 + r.x1) / 2;
        box(g, w, 0.004, o.d, mx, r.y0 - 0.002, 0, '#7c8584', true);
        box(g, w, 0.004, o.d, mx, r.y1 - 0.002, 0, '#7c8584', true);
        box(g, 0.004, h, o.d, r.x0, r.y0, 0, '#7c8584', true);
        box(g, 0.004, h, o.d, r.x1, r.y0, 0, '#7c8584', true);
      });
      var hungParts = new THREE.Group(), hungBoxes = [];
      (o.accessories || []).forEach(function (a, n) {
        if (!a || !num(a.x) || !num(a.height) || !Object.prototype.hasOwnProperty.call(hung, a.type)) {
          warn('Geçersiz pano aksesuarı atlandı: ' + (n + 1)); return;
        }
        var part = new THREE.Group();
        hung[a.type](part, a);
        part.position.set(a.x - o.x, a.height - o.elevation, front);
        part.updateMatrixWorld(true);
        var b = new THREE.Box3().setFromObject(part);
        if (b.min.x < -o.w / 2 || b.max.x > o.w / 2 || b.min.y < 0 || b.max.y > o.h || holes.some(function (h) {
          return b.min.x < h.x1 && h.x0 < b.max.x && b.min.y < h.y1 && h.y0 < b.max.y;
        })) warn('Pano aksesuarı panodan taşıyor: ' + (n + 1));
        if (hungBoxes.some(function (q) {
          return b.min.x < q.max.x && q.min.x < b.max.x && b.min.y < q.max.y && q.min.y < b.max.y;
        })) warn('Pano aksesuarları üst üste: ' + (n + 1));
        hungBoxes.push(b);
        // letters keep their own textured meshes; the plain parts are merged by colour
        if (a.type === 'sign-letters') {
          g.add(part);
          signSize = [b.max.x - b.min.x, b.max.y - b.min.y];
        } else hungParts.add(part);
      });
      mergeByColor(g, hungParts);
    },
    'table-skirting': function (g, o) {   // board on edge with a chamfered top front edge
      var w = o.w, d = o.d, h = o.h, c = Math.min(0.006, d / 2);
      var profile = new THREE.Shape([[-d / 2, 0], [d / 2, 0], [d / 2, h - c], [d / 2 - c, h], [-d / 2, h]]
        .map(function (p) { return new THREE.Vector2(p[0], p[1]); }));
      var cuts = (o.notches || []).filter(function (n) { return n && num(n.x) && n.w > 0; })
        .map(function (n) { return [n.x - o.x - n.w / 2, n.x - o.x + n.w / 2]; })
        .sort(function (a, b) { return a[0] - b[0]; });
      var from = -w / 2;
      cuts.concat([[w / 2, w / 2]]).forEach(function (cut) {
        var length = Math.min(cut[0], w / 2) - from;
        if (length > 0.001) {
          var geometry = new THREE.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false });
          geometry.rotateY(-Math.PI / 2);          // profile x -> depth, extrusion -> along the table
          geometry.translate(from + length, 0, 0);
          solid(g, geometry, o.color || COL.wood).receiveShadow = true;
        }
        from = Math.max(from, cut[1]);
      });
    },
    curtain: function (g, o) {   // rail at the top; each panel is squeezed towards its end to open
      var w = o.w, h = o.h, half = w / 2 + 0.01, steel = '#3b3f42';
      var rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, w + 0.04, 12), mat(steel));
      rail.rotation.z = Math.PI / 2;
      rail.position.y = h;
      g.add(rail);
      [-1, 1].forEach(function (s) {
        box(g, 0.02, 0.04, 0.04, s * (w / 2 + 0.02), h - 0.02, 0, steel, true);     // end knobs
        box(g, 0.015, 0.015, 0.12, s * (w / 2 - 0.04), h - 0.008, -0.06, steel, true);   // wall brackets
      });
      var cloth = new THREE.MeshLambertMaterial({ color: '#232427', vertexColors: true,
        side: THREE.DoubleSide });
      var height = h - 0.02;
      var panels = [-1, 1].map(function (s) {
        var geometry = new THREE.PlaneGeometry(half, height, 72, 1);
        geometry.translate(half / 2, height / 2, 0);    // x from 0 at the outer end
        var p = geometry.attributes.position, colors = [];
        for (var i = 0; i < p.count; i++) {
          var wave = Math.sin(p.getX(i) / half * Math.PI * 14);
          p.setZ(i, wave * 0.026);
          var shade = 0.72 + 0.55 * (wave + 1) / 2;       // folds stay visible on black cloth
          colors.push(shade, shade, shade);
        }
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.computeVertexNormals();
        var m = new THREE.Mesh(geometry, cloth);
        m.position.x = s * w / 2;
        m.receiveShadow = true;
        g.add(m);
        return { mesh: m, side: s };
      });
      curtains.push({ panels: panels, gathered: Math.min(1, 0.25 / half) });
      drawCurtains(0);
    },
    washbasin: function (g, o) {   // small cabinet, ceramic basin, mixer tap, plain mirror
      var w = o.w, d = o.d, h = o.h, ceramic = '#fbfbf9', chrome = '#aeb6ba', back = -d / 2;
      box(g, w - 0.04, h - 0.17, d - 0.06, 0, 0.10, -0.03, '#e6e2da');
      [-1, 1].forEach(function (s) {
        box(g, 0.03, 0.10, 0.03, s * (w / 2 - 0.06), 0, d / 2 - 0.12, chrome);
        box(g, 0.012, 0.12, 0.015, s * 0.025, h - 0.30, d / 2 - 0.053, COL.accent);
        box(g, 0.045, 0.02, d, s * (w / 2 - 0.0225), h - 0.02, 0, ceramic);      // rim sides
      });
      box(g, 0.003, h - 0.20, 0.002, 0, 0.115, d / 2 - 0.059, '#9a958c', true);  // door split
      box(g, w, 0.05, d, 0, h - 0.07, 0, ceramic);
      box(g, w - 0.09, 0.02, 0.10, 0, h - 0.02, back + 0.05, ceramic);
      box(g, w - 0.09, 0.02, 0.04, 0, h - 0.02, d / 2 - 0.02, ceramic);
      box(g, w - 0.11, 0.002, d - 0.16, 0, h - 0.02, 0.03, '#dfe5e6', true);    // bowl floor
      box(g, 0.03, 0.14, 0.03, 0, h, back + 0.05, chrome);
      box(g, 0.025, 0.025, 0.12, 0, h + 0.11, back + 0.11, chrome);
      box(g, 0.05, 0.012, 0.02, 0, h + 0.145, back + 0.05, chrome);
      box(g, 0.50, 0.70, 0.015, 0, h + 0.20, back + 0.028, chrome);
      var glass = new THREE.MeshLambertMaterial({ color: '#b7ccd6', emissive: '#4b646f' });
      box(g, 0.47, 0.67, 0.004, 0, h + 0.215, back + 0.037, glass, true);
    },
    toilet: function (g, o) {   // close-coupled cistern, bowl with closed lid, paper holder
      var w = o.w, d = o.d, h = o.h, ceramic = '#fbfbf9', chrome = '#aeb6ba', back = -d / 2;
      box(g, w, h - 0.44, 0.17, 0, 0.42, back + 0.085, ceramic);
      box(g, w + 0.01, 0.025, 0.18, 0, h - 0.025, back + 0.09, '#f1f1ee');
      box(g, 0.05, 0.008, 0.04, 0, h, back + 0.09, chrome);
      box(g, 0.22, 0.30, 0.34, 0, 0, -0.02, ceramic);
      box(g, 0.28, 0.14, 0.22, 0, 0.26, back + 0.24, ceramic);
      function oval(top, bottom, height, y, color) {
        var m = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 28), mat(color));
        m.scale.z = 1.3;
        m.position.set(0, y + height / 2, d / 2 - top * 1.3);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      }
      oval(w / 2, 0.11, 0.14, 0.26, ceramic);
      oval(w / 2, w / 2, 0.012, 0.40, '#c9cbc9');
      oval(w / 2 - 0.004, w / 2 - 0.004, 0.028, 0.412, '#f4f4f1');
      var px = w / 2 + 0.14;
      box(g, 0.14, 0.015, 0.07, px, 0.74, back + 0.035, chrome);
      var roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.10, 20), mat('#f3efe6'));
      roll.rotation.z = Math.PI / 2;
      roll.position.set(px, 0.68, back + 0.07);
      g.add(roll);
    },
    shower: function (g, o) {   // wall-to-wall tray and glass front, head and mixer on the back wall
      var w = o.w, d = o.d, h = o.h, black = '#202325', chrome = '#aeb6ba';
      var glass = new THREE.MeshLambertMaterial({ color: '#cfe6ee', emissive: '#54727e',
        transparent: true, opacity: 0.22, depthWrite: false });
      box(g, w, 0.10, d, 0, 0, 0, '#f6f6f3');
      box(g, w - 0.10, 0.002, d - 0.10, 0, 0.10, 0, '#dde0e1', true);
      box(g, 0.07, 0.004, 0.07, w / 2 - 0.20, 0.101, 0, chrome, true);           // drain
      var front = -w / 2 + 0.02, end = d / 2 - 0.015, pane = d / 2;
      [-end, end].forEach(function (z) { box(g, 0.03, h - 0.10, 0.03, front, 0.10, z, black); });
      [0.10, h - 0.035].forEach(function (y) { box(g, 0.05, 0.035, d, front + 0.008, y, 0, black); });
      // fixed pane on the upper half, sliding door (slightly behind it) on the lower half
      box(g, 0.008, h - 0.17, pane - 0.02, front, 0.135, -pane / 2, glass, true);
      box(g, 0.008, h - 0.17, pane + 0.02, front + 0.022, 0.135, pane / 2 - 0.02, glass, true);
      box(g, 0.02, h - 0.17, 0.02, front, 0.135, -0.005, black);
      box(g, 0.02, h - 0.17, 0.02, front + 0.022, 0.135, -0.045, black);
      box(g, 0.02, 0.30, 0.02, front - 0.012, 0.95, 0.07, chrome);               // handle
      var wx = w / 2 - 0.03, at = -d / 4;
      box(g, 0.02, 0.92, 0.02, wx, 1.00, at, chrome);
      box(g, 0.20, 0.018, 0.018, wx - 0.09, 1.90, at, chrome);
      var head = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.018, 24), mat(chrome));
      head.position.set(wx - 0.19, 1.885, at);
      g.add(head);
      box(g, 0.05, 0.07, 0.18, wx, 1.05, at, chrome);
      box(g, 0.05, 0.015, 0.015, wx - 0.045, 1.075, at, black);
    },
    'cork-board': function (g, o) {   // wooden frame, speckled cork, blank notes with pins
      var w = o.w, h = o.h, f = 0.018, face = o.d / 2 - 0.006, wood = '#9a6b3f';
      box(g, w, f, o.d, 0, 0, 0, wood);
      box(g, w, f, o.d, 0, h - f, 0, wood);
      [-1, 1].forEach(function (s) { box(g, f, h - 2 * f, o.d, s * (w - f) / 2, f, 0, wood); });
      box(g, w - 2 * f, h - 2 * f, o.d - 0.006, 0, f, -0.003, '#c2915a');
      var seed = 7;
      function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
      for (var i = 0; i < 160; i++) {   // cork grain
        box(g, 0.006, 0.004, 0.001, (rnd() - 0.5) * (w - 2 * f - 0.008), f + rnd() * (h - 2 * f - 0.006),
          face + 0.0005, rnd() < 0.5 ? '#a87745' : '#d8ad78', true);
      }
      [[-0.11, 0.155, 0.09, 0.08, 0.08, '#f6f1df', '#c8372d'],
       [0.005, 0.175, 0.08, 0.07, -0.06, '#f3d86b', '#1f6fb2'],
       [0.115, 0.145, 0.085, 0.095, 0.05, '#cfe3ee', '#2e8b57'],
       [-0.01, 0.075, 0.095, 0.065, -0.04, '#f5f5f2', '#e8891c']].forEach(function (n, k) {
        var z = face + 0.002 + k * 0.0004;
        var note = box(g, n[2], n[3], 0.001, n[0], n[1] - n[3] / 2, z, n[5], true);
        note.rotation.z = n[4];
        var pin = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), mat(n[6]));
        pin.position.set(n[0], n[1] + n[3] / 2 - 0.012, z + 0.007);
        g.add(pin);
      });
    },
    router: function (g, o) {   // flat black box, four antennas, status lights
      var w = o.w, d = o.d, h = o.h, front = d / 2, black = '#1d2023';
      box(g, w, h, d, 0, 0, 0, black);
      box(g, w * 0.9, 0.004, 0.002, 0, h * 0.62, front + 0.001, '#3a3f43', true);
      [-0.11, -0.045, 0.045, 0.11].forEach(function (x) {
        box(g, 0.018, 0.17, 0.008, x, h - 0.01, -d / 2 + 0.012, black);
      });
      var green = new THREE.MeshBasicMaterial({ color: '#39e66a' });
      for (var i = 0; i < 4; i++) box(g, 0.008, 0.005, 0.002, -0.045 + i * 0.03, h * 0.28, front + 0.001, green, true);
    },
    'wall-socket': function (g, o) {   // surface box, one socket, optionally an adapter in it
      var w = o.w, d = o.d, h = o.h, front = d / 2;
      box(g, w, h, d, 0, 0, 0, '#eceee9');
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.32, w * 0.32, 0.003, 24), mat('#9aa19d'));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, h / 2, front);
      g.add(ring);
      if (o.adapter) box(g, 0.05, 0.045, 0.025, 0, h / 2 - 0.0225, front + 0.0125, '#1d2023');
    },
    'power-strip': function (g, o) {   // six sockets, its own wall outlet and a short cord
      var w = o.w, d = o.d, h = o.h, front = d / 2;
      box(g, w, h, d, 0, 0, 0, '#eceee9');
      var sw = o.switch ? 0.05 : 0, pitch = (w - 0.02 - sw) / 6, r = Math.min(pitch, h) * 0.38;
      function disc(x, y, z, radius, depth, color) {
        var m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, 16), mat(color));
        m.rotation.x = Math.PI / 2;
        m.position.set(x, y, z);
        g.add(m);
      }
      for (var i = 0; i < 6; i++) {
        var x = -w / 2 + 0.01 + pitch * (i + 0.5);
        disc(x, h / 2, front, r, 0.003, '#9aa19d');
        [-1, 1].forEach(function (s) { disc(x + s * r * 0.4, h / 2, front + 0.002, r * 0.16, 0.001, '#1d2023'); });
      }
      if (o.switch) box(g, 0.028, 0.034, 0.012, w / 2 - 0.028, h / 2 - 0.017, front, '#c0392b');
      var s = o.socket;
      if (!s || !num(s.x) || !num(s.height)) return;
      var sx = s.x - o.x, sy = s.height - o.elevation, back = -d / 2;
      box(g, 0.08, 0.08, 0.012, sx, sy - 0.04, back + 0.026, '#f7f7f4');       // wall outlet
      disc(sx, sy, back + 0.05, 0.022, 0.036, '#2b2f33');                       // plug
      var end = (sx > 0 ? 1 : -1) * w / 2, sag = Math.min(sy, h / 2) - 0.05;
      var curve = new THREE.CatmullRomCurve3([new THREE.Vector3(sx, sy - 0.015, back + 0.06),
        new THREE.Vector3((sx + end) / 2, sag, 0.022), new THREE.Vector3(end, h / 2, 0)]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.005, 8), mat('#2b2f33')));
    },
    shelf: function (g, o) {
      var w = o.w, d = o.d, h = o.h, n = o.shelves > 1 ? Math.round(o.shelves) : 4;
      [-1, 1].forEach(function (s) { box(g, 0.035, h, d, s * (w / 2 - 0.0175), 0, 0, COL.accent); });
      var boards = [];
      for (var i = 0; i < n; i++) {
        boards.push(0.08 + i * (h - 0.11) / (n - 1));
        box(g, w - 0.07, 0.03, d, 0, boards[i], 0, o.color || COL.wood);
      }
      if (o.contents === 'spools-and-boxes') spoolsAndBoxes(g, o, boards);
      else if (o.contents) warn('Bilinmeyen raf içeriği, raf boş çizildi: ' + o.id);
    },
    table: function (g, o) {
      var d = o.d, h = o.h;
      var n = o.sections > 1 ? Math.round(o.sections) : 1, sw = o.w / n;
      var p = o.profile > 0 ? o.profile : 0.05;
      var tt = o.topThickness > 0 ? o.topThickness : 0.04;
      var low = o.lowRail > 0 ? o.lowRail : 0.15;
      var legs = positions(o.legs, [0, 1]), cross = positions(o.crossRails, []);
      var steel = COL.profile, under = h - tt;
      var inset = o.frameInset || {}, il = inset.left > 0 ? inset.left : 0,
        ib = inset.back > 0 ? inset.back : 0;
      var zf = d / 2 - p / 2 - 0.003, zb = -zf + ib;  // front and back profile lines
      for (var i = 0; i < n; i++) {
        var left = -o.w / 2 + i * sw;
        var gap = n > 1 ? 0.002 : 0;                     // half of the slit between parts
        var cut = i === 0 ? il : 0;                      // the frame of the left end moves in
        var fw = sw - 2 * gap - cut, mid = left + cut + (sw - cut) / 2;
        var at = function (t) { return left + cut + gap + p / 2 + t * (fw - p); };
        box(g, n > 1 ? sw - 0.002 : sw, tt, d, left + sw / 2, under, 0, o.color || COL.wood);
        // rectangular frame under the top
        [zf, zb].forEach(function (z) { box(g, fw, p, p, mid, under - p, z, steel); });
        [at(0), at(1)].concat(cross.map(at)).forEach(function (x) {
          box(g, p, p, d - 2 * p - ib, x, under - p, ib / 2, steel);
        });
        legs.forEach(function (t) {
          [zf, zb].forEach(function (z) {
            box(g, p, under - p, p, at(t), 0, z, steel);
            contactShadow(g, p * 2.5, p * 2.5, at(t), z);
          });
        });
        if (o.backRail) box(g, fw - 2 * p, p, p, mid, low, zb, steel);
      }
      if (o.sideRails === 'ends') {
        [-1, 1].forEach(function (s) { box(g, p, p, d - 2 * p - ib, s * (o.w / 2 - p / 2) + (s < 0 ? il : 0), low, ib / 2, steel); });
      }
      // joints: seam line on the top, plates with bolt heads across the neighbouring legs
      var bolt = new THREE.CylinderGeometry(0.011, 0.011, 0.01, 6);
      bolt.rotateX(Math.PI / 2);
      for (var j = 1; j < n; j++) {
        var x = -o.w / 2 + j * sw;
        box(g, 0.004, 0.001, d, x, h, 0, '#4a3420', true);
        box(g, 0.004, tt, 0.002, x, under, d / 2, '#4a3420', true);
        [1, -1].forEach(function (face) {
          [low + 0.04, under - p - 0.08].forEach(function (y) {
            var z = face * (d / 2 - 0.001);
            box(g, p * 1.8, 0.06, 0.004, x, y - 0.03, z, '#72777b');
            [-1, 1].forEach(function (s) {
              var head = new THREE.Mesh(bolt, mat('#d4d8da'));
              head.position.set(x + s * p * 0.5, y, z + face * 0.006);
              g.add(head);
            });
          });
        });
      }
    },
    printer: function (g, o) {
      var w = o.w, d = o.d, h = o.h, base = h * 0.18, post = Math.min(w, d) * 0.07;
      box(g, w, base, d, 0, 0, 0, o.color || '#2c3133');
      box(g, w * 0.3, base * 0.55, 0.008, w * 0.22, base * 0.22, d / 2 + 0.002, '#4aa39b', true);
      [-1, 1].forEach(function (s) {
        box(g, post, h - base, post, s * (w / 2 - post / 2), base, -d * 0.1, COL.metal);
      });
      box(g, w, post, post, 0, h - post, -d * 0.1, COL.metal);
      box(g, w * 0.72, 0.012, d * 0.72, 0, base + h * 0.05, 0.02, '#53595c');
      box(g, w * 0.2, h * 0.14, d * 0.2, 0, base + h * 0.062, 0.02, o.partColor || '#e0782f');   // part being printed
      box(g, w - post, post * 0.6, post * 0.6, 0, h * 0.55, -d * 0.04, COL.metal);
      box(g, w * 0.14, h * 0.1, d * 0.14, 0, h * 0.5, 0.02, COL.accent);
    },
    cabinet: function (g, o) {
      var w = o.w, d = o.d, h = o.h;
      box(g, w, h, d - 0.02, 0, 0, -0.01, o.color || COL.skirting);
      [-1, 1].forEach(function (s) {
        box(g, w / 2 - 0.015, h - 0.08, 0.02, s * w / 4, 0.05, d / 2 - 0.01, o.color || '#ebe6dc');
        box(g, 0.02, 0.16, 0.02, s * 0.04, h * 0.55, d / 2 + 0.01, COL.accent);
      });
    },
    chair: function (g, o) {
      var w = o.w, d = o.d, h = o.h, seat = Math.min(0.46, h * 0.55);
      box(g, w, 0.05, d, 0, seat - 0.05, 0, o.color || COL.accent);
      [-1, 1].forEach(function (sx) {
        [-1, 1].forEach(function (sz) {
          box(g, 0.04, seat - 0.05, 0.04, sx * (w / 2 - 0.03), 0, sz * (d / 2 - 0.03), COL.metal);
        });
        box(g, 0.04, h - seat, 0.04, sx * (w / 2 - 0.03), seat, -d / 2 + 0.03, COL.metal);
      });
      box(g, w, (h - seat) * 0.5, 0.04, 0, h - (h - seat) * 0.5, -d / 2 + 0.03, o.color || COL.accent);
    },
    sign: function (g, o) {
      var text = String(o.text || o.label);
      var tw = 1024, th = Math.max(64, Math.min(1024, Math.round(tw * o.h / o.w)));
      var tex = canvasTexture(tw, th, function (c) {
        c.fillStyle = o.color || COL.accent; c.fillRect(0, 0, tw, th);
        c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
        var fs = Math.floor(th * 0.55);
        do { c.font = '600 ' + fs + 'px "Segoe UI", sans-serif'; fs -= 4; }
        while (fs > 12 && c.measureText(text).width > tw * 0.9);
        c.fillText(text, tw / 2, th / 2);
      });
      box(g, o.w, o.h, o.d, 0, 0, 0, o.color || COL.accent);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), new THREE.MeshLambertMaterial({ map: tex }));
      face.position.set(0, o.h / 2, o.d / 2 + 0.002);
      g.add(face);
    },
    box: function (g, o) {
      box(g, o.w, o.h, o.d, 0, 0, 0, o.color || COL.cardboard);
      box(g, o.w * 0.16, 0.004, o.d + 0.004, 0, o.h - 0.002, 0, '#d8bd8c', true);
    },
    'gaming-chair': function (g, o) {
      var w = o.w, d = o.d, h = o.h, black = '#1c1e20', accent = o.color || COL.accent;
      var seat = 0.50, r = Math.min(w, d) / 2 - 0.035;
      var wheel = new THREE.CylinderGeometry(0.032, 0.032, 0.04, 12);
      wheel.rotateZ(Math.PI / 2);
      for (var i = 0; i < 5; i++) {   // five-arm base on casters
        var a = i / 5 * Math.PI * 2;
        var arm = box(g, 0.05, 0.035, r, Math.sin(a) * r / 2, 0.065, Math.cos(a) * r / 2, black);
        arm.rotation.y = a;
        var caster = new THREE.Mesh(wheel, mat('#0d0e0f'));
        caster.position.set(Math.sin(a) * r, 0.032, Math.cos(a) * r);
        caster.rotation.y = a;
        caster.castShadow = true;
        g.add(caster);
      }
      box(g, 0.07, seat - 0.17, 0.07, 0, 0.07, 0, '#33373a');           // gas lift
      box(g, w * 0.62, 0.09, d * 0.70, 0, seat - 0.09, 0.03, black);    // seat
      box(g, w * 0.30, 0.005, d * 0.62, 0, seat, 0.05, accent, true);
      [-1, 1].forEach(function (s) {
        box(g, w * 0.11, 0.135, d * 0.70, s * w * 0.33, seat - 0.09, 0.03, black);   // seat bolster
        box(g, 0.035, 0.20, 0.05, s * (w / 2 - 0.05), seat - 0.05, -0.02, '#33373a'); // armrest post
        box(g, 0.085, 0.04, d * 0.42, s * (w / 2 - 0.0425), seat + 0.15, 0.02, black);
      });
      var back = new THREE.Group();   // tall racing back, leaning slightly
      var bh = h - seat - 0.01;
      box(back, w * 0.56, bh, 0.09, 0, 0, 0, black);
      box(back, w * 0.20, bh * 0.92, 0.006, 0, 0.01, 0.046, accent, true);
      box(back, w * 0.12, bh * 0.92, 0.006, 0, 0.01, -0.046, accent, true);   // rear stripe
      [-1, 1].forEach(function (s) {
        box(back, w * 0.10, bh * 0.42, 0.13, s * w * 0.31, 0.04, 0.02, black);          // waist support
        box(back, w * 0.13, bh * 0.26, 0.11, s * w * 0.31, bh * 0.50, 0.01, accent);    // shoulder wing
        box(back, 0.05, 0.035, 0.008, s * w * 0.13, bh * 0.76, 0.047, '#08090a', true); // belt slot
      });
      box(back, w * 0.34, 0.11, 0.06, 0, bh - 0.18, 0.07, accent);    // head pillow
      box(back, w * 0.40, 0.14, 0.07, 0, 0.09, 0.075, accent);        // lumbar pillow
      back.position.set(0, seat, -d * 0.30);
      back.rotation.x = -0.07;
      g.add(back);
    },
    monitor: function (g, o) {
      var w = o.w, d = o.d, h = o.h, dark = '#1b1d1f';
      var wall = o.mount === 'wall';
      var sh = wall ? h : h * 0.74, base = h - sh, z = wall ? d / 2 - 0.012 : 0;
      box(g, w, sh, 0.022, 0, base, z, dark);
      var screen = canvasTexture(256, 144, function (c) {
        var grad = c.createLinearGradient(0, 0, 256, 144);
        grad.addColorStop(0, '#2d6e78'); grad.addColorStop(1, '#14303a');
        c.fillStyle = grad; c.fillRect(0, 0, 256, 144);
        c.fillStyle = 'rgba(255,255,255,0.55)';
        for (var i = 0; i < 6; i++) c.fillRect(16, 20 + i * 14, 60 + (i * 37) % 90, 5);
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, 132, 256, 12);
      });
      var face = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.02, sh - 0.025),
        new THREE.MeshBasicMaterial({ map: screen }));
      face.position.set(0, base + sh / 2 + 0.003, z + 0.012);
      g.add(face);
      if (wall) {
        box(g, w * 0.3, h * 0.4, d - 0.022, 0, h * 0.3, -0.011, COL.metal);   // wall bracket
      } else {
        box(g, w * 0.42, 0.012, d, 0, 0, 0, COL.metal);
        box(g, 0.05, base + sh * 0.3, 0.025, 0, 0.012, -0.025, COL.metal);
      }
    },
    keyboard: function (g, o) {
      var w = o.w, d = o.d, h = o.h, kw = w * 0.76;
      box(g, kw, h * 0.5, d, -w / 2 + kw / 2, 0, 0, '#2b2e31');
      var cols = 14, rows = 5, cw = (kw - 0.02) / cols, cd = (d - 0.02) / rows;
      for (var r = 0; r < rows; r++) {
        for (var i = 0; i < cols; i++) {
          if (r === rows - 1 && i > 3 && i < 9) continue;
          box(g, cw * 0.82, h * 0.25, cd * 0.82, -w / 2 + 0.01 + cw * (i + 0.5), h * 0.5,
            -d / 2 + 0.01 + cd * (r + 0.5), '#d9dcde', true);
        }
      }
      box(g, cw * 4.8, h * 0.25, cd * 0.82, -w / 2 + 0.01 + cw * 6.5, h * 0.5, d / 2 - 0.01 - cd / 2,
        '#d9dcde', true);   // space bar
      var mouse = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 10), mat('#33373a'));
      mouse.scale.set(0.065, h * 1.6, 0.11);
      mouse.position.set(w / 2 - 0.04, h * 0.4, 0.01);
      mouse.castShadow = true;
      g.add(mouse);
      box(g, 0.006, 0.006, 0.025, w / 2 - 0.04, h * 1.15, -0.012, '#4aa39b', true);   // wheel
    },
    mat: function (g, o) {
      box(g, o.w, o.h, o.d, 0, 0, 0, '#24586b', true);
      box(g, o.w - 0.05, 0.001, o.d - 0.05, 0, o.h - 0.0005, 0, o.color || '#3f7d92', true);
      box(g, 0.03, 0.006, 0.03, -o.w / 2 + 0.05, o.h, -o.d / 2 + 0.05, '#d9b23c', true);   // ground snap
    },
    pc: function (g, o) {
      var w = o.w, d = o.d, h = o.h, t = 0.012, shell = o.color || '#3a3e42';
      function fan(x, y, z, radius) {
        var f = new THREE.Group();
        f.add(new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.16, 6, 20), mat('#17191a')));
        for (var i = 0; i < 7; i++) {
          var a = i / 7 * Math.PI * 2;
          var blade = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.85, radius * 0.32, 0.004), mat('#9fd0cb'));
          blade.position.set(Math.cos(a) * radius * 0.48, Math.sin(a) * radius * 0.48, 0);
          blade.rotation.z = a + 0.35;
          f.add(blade);
        }
        var hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, 0.012, 12), mat('#17191a'));
        hub.rotation.x = Math.PI / 2;
        f.add(hub);
        f.position.set(x, y, z);
        g.add(f);
        return f;
      }
      if (o.glass) {   // "aquarium" case: front (+z) and right end (+x) are glass, no post between them
        var black = '#17191a', front = d / 2, back = -d / 2;
        var lit = function (color) { return new THREE.MeshBasicMaterial({ color: color }); };
        var soft = function (color) { return new THREE.MeshLambertMaterial({ color: color, emissive: color, emissiveIntensity: 0.45 }); };
        var white = lit('#f2fbff'), cyan = lit('#5fe3e8');
        box(g, w, 0.03, d, 0, 0, 0, black);                               // floor and roof
        box(g, w, 0.025, d, 0, h - 0.025, 0, black);
        box(g, 0.012, h - 0.055, d, -w / 2 + 0.006, 0.03, 0, black);      // closed left end
        box(g, w - 0.012, h - 0.055, 0.008, 0.006, 0.03, back + 0.004, soft('#59646b'));
        box(g, 0.012, h - 0.055, 0.012, -w / 2 + 0.006, 0.03, front - 0.006, black);
        box(g, 0.012, h - 0.055, 0.012, w / 2 - 0.006, 0.03, back + 0.006, black);
        // power supply cover (lower part), then mainboard, cooler, memory, graphics card and fans
        var low = o.shroud > 0 ? o.shroud : h * 0.25, room = h - 0.025 - low;
        box(g, w - 0.03, low - 0.03, d - 0.02, 0.005, 0.03, -0.004, '#2b2f33');
        box(g, w * 0.5, 0.004, 0.004, 0.02, low - 0.008, front - 0.016, cyan, true);
        box(g, w * 0.56, room - 0.02, 0.008, 0.025, low + 0.01, back + 0.012, soft('#24705a'), true);
        box(g, 0.064, 0.064, 0.045, 0.0, low + room * 0.46, back + 0.038, '#c3c8cb');
        fan(0.0, low + room * 0.46 + 0.032, back + 0.064, 0.027);
        for (var r = 0; r < 4; r++) {
          box(g, 0.008, room * 0.36, 0.028, 0.055 + r * 0.015, low + room * 0.44, back + 0.030, '#3a4046');
          box(g, 0.008, 0.008, 0.028, 0.055 + r * 0.015, low + room * 0.80, back + 0.030, r % 2 ? cyan : white, true);
        }
        box(g, w * 0.62, 0.032, 0.095, 0.015, low + room * 0.13, back + 0.064, '#d9dde0');
        box(g, w * 0.54, 0.007, 0.004, 0.015, low + room * 0.13 + 0.013, back + 0.113, cyan, true);
        // two fans on the left end and one in the roof, with lit rings
        var ringFan = function (x, y, z, radius, turnX, turnY) {
          var f = fan(x, y, z, radius);
          f.rotation.set(turnX, turnY, 0);
          f.add(new THREE.Mesh(new THREE.TorusGeometry(radius * 1.08, 0.0035, 6, 24), cyan));
        };
        [0.27, 0.73].forEach(function (t) {
          ringFan(-w / 2 + 0.028, low + room * t, 0.006, room * 0.19, 0, Math.PI / 2);
        });
        ringFan(0.065, h - 0.038, 0.006, 0.038, Math.PI / 2, 0);
        box(g, w * 0.8, 0.005, 0.008, 0, h - 0.031, front - 0.016, white, true);
        var pane = new THREE.MeshLambertMaterial({ color: '#cfe8ee', emissive: '#2b3b40',
          transparent: true, opacity: 0.10, depthWrite: false });
        box(g, w - 0.012, h - 0.055, 0.004, 0.006, 0.03, front - 0.002, pane, true);
        box(g, 0.004, h - 0.055, d - 0.012, w / 2 - 0.002, 0.03, 0.006, pane, true);
        box(g, 0.05, 0.004, 0.02, w / 2 - 0.06, h, front - 0.04, '#4aa39b', true);   // power button on top
        if (o.mount === 'wall') {
          var wallZ = back - (o.wallGap > 0 ? o.wallGap : 0.045), steel = '#101112';
          [-1, 1].forEach(function (s) {   // flat arm under the case, plate down the wall behind the monitor
            box(g, 0.022, 0.004, front - wallZ - 0.05, s * (w / 2 - 0.07), -0.004, (wallZ + front - 0.05) / 2, steel);
            box(g, 0.022, 0.11, 0.006, s * (w / 2 - 0.07), -0.11, wallZ + 0.003, steel);
          });
          if (o.cableDrop > 0) box(g, 0.028, o.cableDrop, 0.014, 0, -o.cableDrop, back + 0.02, steel);
          box(g, w - 0.04, 0.004, 0.004, 0, 0.004, front + 0.002, cyan, true);
          // faint light trace on the wall below (a picture, not a light source)
          var glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.6, 0.20), new THREE.MeshBasicMaterial({
            map: canvasTexture(128, 64, function (c) {
              c.translate(64, 32); c.scale(2, 1);
              var fade = c.createRadialGradient(0, 0, 2, 0, 0, 30);
              fade.addColorStop(0, 'rgba(255,255,255,1)');
              fade.addColorStop(1, 'rgba(255,255,255,0)');
              c.fillStyle = fade;
              c.fillRect(-32, -32, 64, 64);
            }), color: '#8ff0f2', transparent: true, opacity: 0.35, depthWrite: false,
            blending: THREE.AdditiveBlending }));
          glow.position.set(0, -0.02, wallZ + 0.008);
          g.add(glow);
        }
        return;
      }
      if (o.lying && o.open) {   // on its side, the opening faces up
        box(g, w, t, d, 0, 0, 0, shell);
        [-1, 1].forEach(function (s) {
          box(g, t, h - t, d, s * (w / 2 - t / 2), t, 0, shell);
          box(g, w - 2 * t, h - t, t, 0, t, s * (d / 2 - t / 2), shell);
        });
        box(g, w * 0.66, 0.008, d * 0.74, -w * 0.12, t, -d * 0.08, '#1f6b4a', true);   // mainboard
        box(g, w * 0.22, h * 0.55, d * 0.22, -w * 0.18, t + 0.008, -d * 0.16, '#c3c8cb');   // cooler
        fan(-w * 0.18, t + 0.014 + h * 0.55, -d * 0.16, w * 0.095).rotation.x = -Math.PI / 2;
        for (var i = 0; i < 4; i++) {
          box(g, 0.008, h * 0.4, d * 0.3, w * 0.03 + i * 0.022, t + 0.008, -d * 0.17, '#22262a');
        }
        box(g, w * 0.6, h * 0.55, 0.045, -w * 0.12, t + 0.008, d * 0.13, '#2d3236');   // graphics card
        box(g, w * 0.6, 0.012, 0.047, -w * 0.12, t + 0.008 + h * 0.55, d * 0.13, '#4aa39b', true);
        box(g, w * 0.27, h * 0.55, d * 0.3, w * 0.3, t, d * 0.28, '#17191a');   // power supply
        box(g, 0.006, 0.006, d * 0.4, w * 0.3, t + h * 0.55, -d * 0.04, '#d9b23c', true);
        box(g, w * 0.3, 0.006, 0.006, w * 0.16, t + 0.02, d * 0.02, '#b3372f', true);
        return;
      }
      box(g, t, h, d, -w / 2 + t / 2, 0, 0, shell);
      if (o.open) {   // upright, right-hand side panel removed
        box(g, w - t, t, d, t / 2, 0, 0, shell);
        box(g, w - t, t, d, t / 2, h - t, 0, shell);
        [-1, 1].forEach(function (s) { box(g, w - t, h - 2 * t, t, t / 2, t, s * (d / 2 - t / 2), shell); });
        box(g, 0.008, h * 0.62, d * 0.62, -w / 2 + t + 0.004, h * 0.3, -d * 0.1, '#1f6b4a', true);
        box(g, w * 0.5, 0.05, d * 0.55, -w * 0.15, h * 0.38, -d * 0.08, '#2d3236');
        box(g, w * 0.4, h * 0.18, d * 0.18, -w * 0.2, h * 0.6, -d * 0.16, '#c3c8cb');
        box(g, w - 2 * t, h * 0.2, d * 0.4, 0, t, -d * 0.25, '#17191a');
      } else {
        box(g, w - t, h, d, t / 2, 0, 0, shell);
        box(g, w * 0.78, h * 0.72, 0.004, 0, h * 0.08, d / 2 + 0.002, '#25282b', true);
        for (var k = 0; k < 7; k++) {
          box(g, w * 0.62, 0.008, 0.004, 0, h * 0.14 + k * h * 0.085, d / 2 + 0.005, '#4d5358', true);
        }
        box(g, 0.022, 0.022, 0.006, 0, h * 0.88, d / 2 + 0.003, '#4aa39b', true);   // power button
        fan(w / 2 + 0.003, h * 0.62, 0, Math.min(w, d) * 0.28).rotation.y = Math.PI / 2;
      }
    },
    ac: function (g, o) {
      var w = o.w, d = o.d, h = o.h;
      box(g, w, h, d, 0, 0, 0, '#ffffff');
      box(g, w * 0.88, h * 0.07, 0.006, 0, h * 0.14, d / 2 + 0.003, '#54595c', true);
      box(g, w * 0.88, h * 0.03, 0.006, 0, h * 0.26, d / 2 + 0.003, '#b7bcbf', true);
      box(g, 0.035, 0.012, 0.006, w * 0.38, h * 0.55, d / 2 + 0.003, '#37b36b', true);
    },
    kitchen: function (g, o) {
      var w = o.w, d = o.d, h = o.h, top = 0.04, stone = COL.worktop, front = COL.kitchenFront;
      var bodyTop = h - top - 0.18;   // room for the basin
      var carcass = '#d8d2c6';        // a shade darker, so the gaps between fronts show
      box(g, w, 0.09, d - 0.08, 0, 0, -0.04, '#77736c');   // plinth
      box(g, w - 0.004, bodyTop - 0.09, d - 0.04, 0, 0.09, -0.02, carcass);   // inside the end panels
      box(g, w - 0.004, 0.18, 0.02, 0, bodyTop, d / 2 - 0.05, carcass);
      [-1, 1].forEach(function (s) { box(g, 0.02, h - top - 0.09, d - 0.04, s * (w / 2 - 0.01), 0.09, -0.02, front); });
      var z = d / 2 - 0.031, pull = d / 2 - 0.012, from = 0.095, high = h - top - from - 0.006;
      modules(o).forEach(function (m) {
        if (m.front === 'drawers') {
          var dh = high / 3;
          for (var i = 0; i < 3; i++) {
            box(g, m.w - 0.008, dh - 0.008, 0.018, m.x, from + i * dh, z, front);
            box(g, 0.16, 0.016, 0.018, m.x, from + (i + 1) * dh - 0.06, pull, COL.accent);
          }
        } else if (m.front === 'double') {
          [-1, 1].forEach(function (s) {
            box(g, m.w / 2 - 0.006, high, 0.018, m.x + s * m.w / 4, from, z, front);
            box(g, 0.016, 0.14, 0.018, m.x + s * 0.035, from + high - 0.19, pull, COL.accent);
          });
        } else {
          box(g, m.w - 0.008, high, 0.018, m.x, from, z, front);
          box(g, 0.016, 0.14, 0.018, m.x + m.w / 2 - 0.05, from + high - 0.19, pull, COL.accent);
        }
      });
      var sw = Math.min(0.55, w * 0.6), sd = Math.min(0.40, d * 0.65);
      var sx = num(o.sinkOffset) ? o.sinkOffset : 0;
      sx = Math.max(-w / 2 + sw / 2 + 0.05, Math.min(w / 2 - sw / 2 - 0.05, sx));
      // worktop built around the sink hole
      box(g, sx - sw / 2 + w / 2, top, d, (-w / 2 + sx - sw / 2) / 2, h - top, 0, stone);
      box(g, w / 2 - sx - sw / 2, top, d, (w / 2 + sx + sw / 2) / 2, h - top, 0, stone);
      var side = (d - sd) / 2;
      box(g, sw, top, side, sx, h - top, -d / 2 + side / 2, stone);
      box(g, sw, top, side, sx, h - top, d / 2 - side / 2, stone);
      var steel = '#c3c8cb';
      box(g, sw, 0.012, sd, sx, h - 0.17, 0, steel);
      [-1, 1].forEach(function (s) {
        box(g, 0.012, 0.16, sd, sx + s * (sw / 2 - 0.006), h - 0.165, 0, steel);
        box(g, sw, 0.16, 0.012, sx, h - 0.165, s * (sd / 2 - 0.006), steel);
      });
      box(g, 0.04, 0.26, 0.04, sx, h, -sd / 2 - 0.07, COL.metal);
      box(g, 0.035, 0.035, 0.2, sx, h + 0.23, -sd / 2 + 0.01, COL.metal);
      if (o.backsplash > 0) tiles(g, w, o.backsplash, h, -d / 2 + 0.006);
    },
    'upper-cabinets': function (g, o) {
      var w = o.w, d = o.d, h = o.h, front = COL.kitchenFront;
      box(g, w - 0.004, h - 0.004, d - 0.022, 0, 0.002, -0.01, '#d8d2c6');
      [-1, 1].forEach(function (s) { box(g, 0.018, h, d, s * (w / 2 - 0.009), 0, 0, front); });
      var z = d / 2 - 0.009, pull = d / 2 + 0.008;
      modules(o).forEach(function (m) {
        var leaves = m.front === 'double' ? [-1, 1] : [0];
        leaves.forEach(function (s) {
          var lw = s ? m.w / 2 : m.w;
          box(g, lw - 0.008, h - 0.008, 0.018, m.x + s * m.w / 4, 0.004, z, front);
          var hx = s ? m.x + s * 0.035 : m.x + m.w / 2 - 0.05;
          box(g, 0.016, 0.14, 0.018, hx, 0.05, pull, COL.accent);
        });
      });
    },
    'wall-shelf': function (g, o) {
      var w = o.w, d = o.d, t = o.h, drop = o.bracketDrop > 0 ? o.bracketDrop : 0.16;
      box(g, w, t, d, 0, 0, 0, o.color || COL.wood);
      var list = Array.isArray(o.brackets) ? o.brackets : null;
      if (!list) {
        list = [];
        var gaps = Math.max(1, Math.ceil((w - 0.12) / 0.75));
        for (var i = 0; i <= gaps; i++) list.push(0.06 + i * (w - 0.12) / gaps);
      }
      list.forEach(function (p) {
        if (!num(p) || p < 0 || p > w) { warn('Konsol rafın dışında, atlandı: ' + o.id); return; }
        var x = -w / 2 + p;
        box(g, 0.025, drop, 0.012, x, -drop, -d / 2 + 0.006, COL.profile);          // on the wall
        box(g, 0.025, 0.012, d - 0.05, x, -0.012, -0.025, COL.profile);             // under the board
      });
      displayPieces(g, o, t);
      if (o.led) {   // aluminium profile and glowing strip in front of the brackets
        var z = d / 2 - 0.025;
        box(g, w - 0.04, 0.008, 0.022, 0, -0.008, z, '#c9ced1', true);
        var strip = new THREE.MeshBasicMaterial();
        box(g, w - 0.06, 0.003, 0.014, 0, -0.011, z, strip, true);
        g.userData.led = { spec: o.led, strip: strip,
          from: new THREE.Vector3(-w / 2 + 0.03, -0.012, z), to: new THREE.Vector3(w / 2 - 0.03, -0.012, z) };
      }
    }
  };

  // Things shown on a wall shelf. Plain graphics only: no brands, logos or product names.
  function boxArt(title, color, board) {
    return canvasTexture(512, board ? 434 : 308, function (c, w, h) {
      c.fillStyle = color; c.fillRect(0, 0, w, h);
      c.fillStyle = '#e0782f'; c.fillRect(0, h - 22, w, 8);
      c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '700 54px "Segoe UI", sans-serif';
      c.fillText(title, w / 2, 48);
      var i;
      if (board) {   // a mainboard: socket, memory slots, expansion slots
        c.fillStyle = '#1f6b5a'; c.fillRect(116, 96, 280, 292);
        c.fillStyle = '#c3c8cb'; c.fillRect(170, 130, 96, 96);
        c.fillStyle = '#55595d'; c.fillRect(188, 148, 60, 60);
        c.fillStyle = '#15181a';
        for (i = 0; i < 4; i++) c.fillRect(292 + i * 22, 118, 12, 170);
        for (i = 0; i < 3; i++) c.fillRect(140, 268 + i * 36, 190, 14);
        c.fillStyle = '#d9b23c';
        for (i = 0; i < 6; i++) c.fillRect(136 + i * 24, 104, 10, 10);
      } else {       // a graphics card with two fans
        c.fillStyle = '#9aa0a3'; c.fillRect(66, 104, 14, 150);
        c.fillStyle = '#33383c'; c.fillRect(80, 114, 370, 122);
        c.fillStyle = '#d9b23c'; c.fillRect(130, 236, 180, 14);
        [176, 346].forEach(function (x) {
          c.fillStyle = '#121416'; c.beginPath(); c.arc(x, 175, 52, 0, Math.PI * 2); c.fill();
          c.strokeStyle = '#4aa39b'; c.lineWidth = 9;
          for (var k = 0; k < 7; k++) {
            var a = k / 7 * Math.PI * 2;
            c.beginPath(); c.moveTo(x, 175);
            c.quadraticCurveTo(x + Math.cos(a) * 30, 175 + Math.sin(a) * 30,
              x + Math.cos(a + 0.7) * 46, 175 + Math.sin(a + 0.7) * 46);
            c.stroke();
          }
          c.fillStyle = '#9aa0a3'; c.beginPath(); c.arc(x, 175, 13, 0, Math.PI * 2); c.fill();
        });
      }
    });
  }

  function retailBox(part, w, h, d, title, color, board) {
    box(part, w, h, d, 0, 0, 0, color);
    var art = boxArt(title, color, board);
    var face = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.006, h - 0.006),
      new THREE.MeshLambertMaterial({ map: art, emissive: '#ffffff', emissiveMap: art, emissiveIntensity: 0.22 }));
    face.position.set(0, h / 2, d / 2 + 0.001);
    part.add(face);
  }

  function solid(part, geometry, color) {
    var m = new THREE.Mesh(geometry, mat(color));
    m.castShadow = true;
    part.add(m);
    return m;
  }

  var pieces = {
    'gpu-box': function (part, p) {
      retailBox(part, 0.40, 0.24, 0.10, 'EKRAN KARTI', p.color || '#1d2023', false);
    },
    'motherboard-box': function (part, p) {
      retailBox(part, 0.33, 0.28, 0.08, 'ANAKART', p.color || '#0f3f3e', true);
    },
    spool: function (part, p) {   // Ø0.20, stands on its rim, round face to the front
      var color = p.color || '#e0782f';
      solid(part, new THREE.CylinderGeometry(0.09, 0.09, 0.062, 28), color).rotation.x = Math.PI / 2;
      [-0.034, 0.034].forEach(function (z) {
        solid(part, new THREE.TorusGeometry(0.093, 0.007, 8, 32), '#24272a').position.z = z;
      });
      solid(part, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 24), '#3a3e42')
        .rotation.x = Math.PI / 2;
      part.children[part.children.length - 1].position.z = 0.037;
      var hole = solid(part, new THREE.CylinderGeometry(0.018, 0.018, 0.01, 16), '#d9d6cf');
      hole.rotation.x = Math.PI / 2;
      hole.position.z = 0.04;
    },
    'printed-model': function (part, p) {
      var color = p.color || '#e0782f';
      if (p.shape === 'gem') {
        solid(part, new THREE.IcosahedronGeometry(0.075, 0), color);
      } else if (p.shape === 'knot') {
        solid(part, new THREE.TorusKnotGeometry(0.05, 0.016, 80, 10), color);
      } else if (p.shape === 'tower') {   // twisted stack of squares
        for (var i = 0; i < 8; i++) {
          var step = solid(part, new THREE.BoxGeometry(0.09 - i * 0.005, 0.022, 0.09 - i * 0.005), color);
          step.position.y = i * 0.022;
          step.rotation.y = i * 0.16;
        }
      } else {                            // vase
        var profile = [[0, 0], [0.045, 0], [0.07, 0.05], [0.06, 0.10], [0.03, 0.15], [0.045, 0.19]];
        var vase = solid(part, new THREE.LatheGeometry(profile.map(function (v) {
          return new THREE.Vector2(v[0], v[1]);
        }), 10), color);
        vase.material = new THREE.MeshLambertMaterial({ color: color, side: THREE.DoubleSide, flatShading: true });
      }
    }
  };

  // o.contents: [{ type, x (centre, metres from the left end), z (towards the front),
  //   angle (degrees), color, shape }]. Every piece is set down on the board.
  function displayPieces(g, o, top) {
    if (!Array.isArray(o.contents)) {
      if (o.contents) warn('Raf içeriği liste olmalı, raf boş çizildi: ' + o.id);
      return;
    }
    var taken = [];
    o.contents.forEach(function (p, i) {
      var name = o.id + ' içeriği ' + (i + 1);
      if (!p || !Object.prototype.hasOwnProperty.call(pieces, p.type) || !num(p.x)) {
        warn('Geçersiz parça atlandı: ' + name);
        return;
      }
      var part = new THREE.Group();
      pieces[p.type](part, p);
      part.rotation.y = (num(p.angle) ? p.angle : 0) * Math.PI / 180;
      part.position.set(-o.w / 2 + p.x, 0, num(p.z) ? p.z : 0);
      part.updateMatrixWorld(true);
      var b = new THREE.Box3().setFromObject(part, true);
      part.position.y = top - b.min.y;   // rests on the board
      if (b.min.x < -o.w / 2 - 0.002 || b.max.x > o.w / 2 + 0.002 ||
          b.min.z < -o.d / 2 - 0.002 || b.max.z > o.d / 2 + 0.002) {
        warn('Parça raftan taşıyor, atlandı: ' + name);
        return;
      }
      if (taken.some(function (t) {
        return b.min.x < t.max.x && t.min.x < b.max.x && b.min.z < t.max.z && t.min.z < b.max.z;
      })) warn('Raf üstünde çakışma: ' + name);
      taken.push(b);
      g.add(part);
    });
  }

  // Kitchen units from left to right, stretched to the width of the fixture.
  function modules(o) {
    var list = (Array.isArray(o.modules) ? o.modules : []).filter(function (m) { return m && m.width > 0; });
    if (!list.length) {
      for (var i = 0; i < Math.max(1, Math.round(o.w / 0.6)); i++) list.push({ width: 1, front: 'door' });
    }
    var total = list.reduce(function (sum, m) { return sum + m.width; }, 0), x = -o.w / 2;
    return list.map(function (m) {
      var w = m.width / total * o.w;
      x += w;
      return { x: x - w / 2, w: w, front: m.front };
    });
  }

  // Tiled strip behind the worktop (local coordinates of the kitchen).
  function tiles(g, w, h, y, z) {
    var scale = 400;   // pixels per metre
    var tex = canvasTexture(Math.round(w * scale), Math.round(h * scale), function (c, cw, ch) {
      var tw = 0.15 * scale, th = 0.075 * scale;
      c.fillStyle = '#b9bfbc'; c.fillRect(0, 0, cw, ch);
      c.fillStyle = COL.tile;
      for (var row = 0; row * th < ch; row++) {
        for (var x = row % 2 ? -tw / 2 : 0; x < cw; x += tw) c.fillRect(x + 1, ch - (row + 1) * th + 1, tw - 2, th - 2);
      }
    });
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex,
      emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.13 }));
    m.position.set(0, y + h / 2, z);
    m.receiveShadow = true;
    g.add(m);
  }

  function footprint(o) {
    return { cx: o.x, cy: o.y, hw: o.w / 2, hd: o.d / 2, angle: (o.rotation || 0) * Math.PI / 180 };
  }

  function corners(r) {
    var c = Math.cos(r.angle), s = Math.sin(r.angle);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (k) {
      var x = k[0] * r.hw, y = k[1] * r.hd;
      return [r.cx + x * c - y * s, r.cy + x * s + y * c];
    });
  }

  // Separating axis test with 5 mm tolerance (touching is fine).
  function overlaps(a, b) {
    var pa = corners(a), pb = corners(b);
    return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every(function (t) {
      var ax = Math.cos(t), ay = Math.sin(t);
      function range(p) {
        var v = p.map(function (q) { return q[0] * ax + q[1] * ay; });
        return [Math.min.apply(null, v), Math.max.apply(null, v)];
      }
      var ra = range(pa), rb = range(pb);
      return Math.min(ra[1], rb[1]) - Math.max(ra[0], rb[0]) > 0.005;
    });
  }

  var leds = [], ledOn = true;
  function addLed(group, led) {
    var s = led.spec, color = new THREE.Color(s.color || '#fff0dd');
    var bright = num(s.brightness) && s.brightness >= 0 ? s.brightness : 2.4;
    leds.push({
      a: group.localToWorld(led.from), b: group.localToWorld(led.to), strip: led.strip, color: color,
      light: color.clone().multiplyScalar(bright),
      shape: new THREE.Vector3(s.reach > 0 ? s.reach : 1.9, s.spread > 0 ? s.spread : 1.1,
        num(s.downTo) ? s.downTo : 0)
    });
  }

  // An LED strip is a line of light. It is added to the matte materials with a few lines of
  // shader code: even along its whole length, no extra lights or shadows, and it fades out
  // within reach/spread so the rest of the room keeps its look.
  var ledUniforms = null;
  function installLeds() {
    if (!leds.length) return;
    var n = leds.length;
    ledUniforms = {
      ledA: { value: leds.map(function (l) { return l.a; }) },
      ledB: { value: leds.map(function (l) { return l.b; }) },
      ledShape: { value: leds.map(function (l) { return l.shape; }) },
      ledLight: { value: leds.map(function () { return new THREE.Color(); }) }
    };
    function patch(shader) {
      Object.assign(shader.uniforms, ledUniforms);
      shader.vertexShader = 'varying vec3 vLedPos;\n' + shader.vertexShader.replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vec4 ledPos = vec4( transformed, 1.0 );',
        '#ifdef USE_INSTANCING',
        'ledPos = instanceMatrix * ledPos;',
        '#endif',
        'vLedPos = ( modelMatrix * ledPos ).xyz;'
      ].join('\n'));
      shader.fragmentShader = [
        'varying vec3 vLedPos;',
        'uniform vec3 ledA[' + n + '];',
        'uniform vec3 ledB[' + n + '];',
        'uniform vec3 ledShape[' + n + '];',
        'uniform vec3 ledLight[' + n + '];',
        ''
      ].join('\n') + shader.fragmentShader.replace('#include <lights_fragment_end>', [
        '#include <lights_fragment_end>',
        '{',
        '  vec3 ledNormal = inverseTransformDirection( normal, viewMatrix );',
        '  for ( int i = 0; i < ' + n + '; i ++ ) {',
        '    vec3 ab = ledB[ i ] - ledA[ i ];',
        '    float t = clamp( dot( vLedPos - ledA[ i ], ab ) / dot( ab, ab ), 0.0, 1.0 );',
        '    vec3 to = ledA[ i ] + ab * t - vLedPos;',
        '    float d = max( length( to ), 0.001 );',
        '    float f = saturate( dot( ledNormal, to / d ) ) * smoothstep( 0.0, 0.8, to.y / d );',
        '    f *= 1.0 - smoothstep( ledShape[ i ].x * 0.6, ledShape[ i ].x, d );',
        '    f *= 1.0 - smoothstep( ledShape[ i ].y * 0.55, ledShape[ i ].y, length( to.xz ) );',
        '    f *= smoothstep( ledShape[ i ].z - 0.01, ledShape[ i ].z, vLedPos.y );',
        '    reflectedLight.directDiffuse += ledLight[ i ] * f / ( d + 1.0 ) * BRDF_Lambert( material.diffuseColor );',
        '  }',
        '}'
      ].join('\n'));
    }
    scene.traverse(function (obj) {
      [].concat(obj.material || []).forEach(function (m) {
        if (m.isMeshLambertMaterial) m.onBeforeCompile = patch;
      });
    });
  }

  function setLeds(on) {
    ledOn = on;
    leds.forEach(function (l, i) {
      l.strip.color.set(on ? l.color : '#bdb9b0');
      ledUniforms.ledLight.value[i].copy(on ? l.light : new THREE.Color(0, 0, 0));
    });
    var button = document.getElementById('btn-led');
    button.textContent = on ? 'LED: açık' : 'LED: kapalı';
    button.classList.toggle('on', on);
  }

  // Moulding swept round the wall corners with mitred joints; hidden in the top view.
  var cornice = new THREE.Group();
  scene.add(cornice);
  function addCornice(o) {
    var path = o.path, s = o.size > 0 ? o.size : 0.08;
    if (!Array.isArray(path) || path.length < 3 || !path.every(function (p) {
      return Array.isArray(p) && p.length === 2 && p.every(num);
    })) { warn('Geçersiz köşe listesi, atlandı: ' + o.id); return; }
    // cross-section as [out from the wall, below the ceiling]: step, hollow curve, step
    var profile = [[0, 1], [0.12, 1], [0.12, 0.86]];
    for (var i = 1; i < 8; i++) {
      var a = i / 8 * Math.PI / 2;
      profile.push([0.12 + 0.74 * (1 - Math.cos(a)), 0.86 - 0.72 * Math.sin(a)]);
    }
    profile.push([0.86, 0.14], [1, 0.14], [1, 0]);
    var n = path.length;
    function inward(i) {   // unit normal of the wall from corner i, pointing into the room
      var p = path[i], q = path[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [-(q[1] - p[1]) / len, (q[0] - p[0]) / len];
    }
    var mitre = path.map(function (p, i) {
      var u = inward((i + n - 1) % n), v = inward(i), k = 1 + u[0] * v[0] + u[1] * v[1];
      return [(u[0] + v[0]) / k, (u[1] + v[1]) / k];
    });
    function point(i, q) {
      return [path[i][0] + mitre[i][0] * q[0] * s, H - q[1] * s, path[i][1] + mitre[i][1] * q[0] * s];
    }
    var pos = [];
    for (var w = 0; w < n; w++) {
      for (var j = 1; j < profile.length; j++) {
        var a0 = point(w, profile[j - 1]), a1 = point(w, profile[j]);
        var b0 = point((w + 1) % n, profile[j - 1]), b1 = point((w + 1) % n, profile[j]);
        [a0, b0, b1, a0, b1, a1].forEach(function (p) { pos.push(p[0], p[1], p[2]); });
      }
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.computeVertexNormals();
    cornice.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: '#fdfcf9',
      side: THREE.DoubleSide, emissive: '#fdfcf9', emissiveIntensity: 0.08 })));
    var name = o.label || o.id, cm = Math.round(s * 100) + ' × ' + Math.round(s * 100) + ' cm';
    var x = path[0][0] + (path[1][0] - path[0][0]) * 0.3, y = path[0][1] + s;
    whenNear(label(name + ' ' + (o.estimated ? '≈ ' : '') + cm, x, H - s, y, 'dim', 2), '');
    if (o.estimated) whenNear(label('≈ ' + name + ' (tahmini)', x, H - s / 2, y, 'est', 2), '');
  }

  // A surface cable duct along straight runs; points are [x, y, height] of its centre line.
  var ductLength = 0;
  function fmtCm(m) { return String(Math.round(m * 1000) / 10).replace('.', ','); }
  // Distances along a duct. Each segment: tangent t, outward normal n, across b = n × t.
  function ductPath(pts) {
    var segments = [], total = 0;
    pts.slice(1).forEach(function (p, i) {
      var a = new THREE.Vector3(pts[i][0], pts[i][2], pts[i][1]), e = new THREE.Vector3(p[0], p[2], p[1]);
      var t = e.clone().sub(a), len = t.length();
      t.normalize();
      // runs on a left or right wall stick out along x, runs on a top or bottom wall along z
      var n = Math.abs(t.x) > 0.5 || (Math.abs(t.y) > 0.5 && a.x >= a.z)
        ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      segments.push({ a: a, t: t, n: n, b: new THREE.Vector3().crossVectors(n, t), s0: total, s1: total + len });
      total += len;
    });
    function segment(s) {
      for (var i = 0; i < segments.length - 1; i++) if (s <= segments[i].s1) return segments[i];
      return segments[segments.length - 1];
    }
    return {
      segments: segments, length: total, segment: segment,
      at: function (s) { var g = segment(s); return g.a.clone().addScaledVector(g.t, s - g.s0); },
      // the stretch from s0 to s1 as corner points, each with the vector for one unit across
      stretch: function (s0, s1) {
        var list = [{ p: this.at(s0), m: segment(s0 + 1e-6).b.clone() }];
        segments.forEach(function (g, i) {
          if (g.s1 <= s0 + 1e-6 || g.s1 >= s1 - 1e-6 || i === segments.length - 1) return;
          var next = segments[i + 1], k = 1 + g.b.dot(next.b);
          list.push({ p: next.a.clone(), m: g.b.clone().add(next.b).divideScalar(k || 1) });
        });
        list.push({ p: this.at(s1), m: segment(s1 - 1e-6).b.clone() });
        return list;
      }
    };
  }

  // A bar following part of a duct: across from u0 to u1, out from the wall from d0 to d1
  // (both measured from the duct's centre line).
  function ductBar(run, s0, s1, u0, u1, d0, d1, material) {
    if (s1 - s0 < 1e-4) return;
    var line = run.stretch(s0, s1), n = run.segment(s0 + 1e-6).n, pos = [];
    function corner(k, u, d) { return line[k].p.clone().addScaledVector(line[k].m, u).addScaledVector(n, d); }
    function quad(a, b, c, d, out) {
      var normal = b.clone().sub(a).cross(c.clone().sub(a));
      var list = normal.dot(out) < 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
      list.forEach(function (p) { pos.push(p.x, p.y, p.z); });
    }
    for (var k = 0; k < line.length - 1; k++) {
      var t = line[k + 1].p.clone().sub(line[k].p).normalize(), b = new THREE.Vector3().crossVectors(n, t);
      var A = [corner(k, u0, d0), corner(k, u1, d0), corner(k, u1, d1), corner(k, u0, d1)];
      var B = [corner(k + 1, u0, d0), corner(k + 1, u1, d0), corner(k + 1, u1, d1), corner(k + 1, u0, d1)];
      quad(A[3], A[2], B[2], B[3], n);
      quad(A[0], A[1], B[1], B[0], n.clone().negate());
      quad(A[1], A[2], B[2], B[1], b);
      quad(A[0], A[3], B[3], B[0], b.clone().negate());
      if (k === 0) quad(A[0], A[1], A[2], A[3], t.clone().negate());
      if (k === line.length - 2) quad(B[0], B[1], B[2], B[3], t);
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.computeVertexNormals();
    var mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // U channel without its cover: base, two sides, the dividing wall and the cut cover edge.
  function openDuct(o, run, r, cw, cd, lip) {
    var wall = cw > 0.03 ? 0.0015 : 0.0007, half = cw / 2, back = -cd / 2, front = cd / 2;
    var end = r.to + lip, shell = mat('#fdfdfb'), base = mat('#e4e7e5');
    function broken(from, to) {   // the stretch without the gaps where a duct comes in
      return (o.inlets || []).reduce(function (list, k) {
        return [].concat.apply([], list.map(function (c) {
          return [[c[0], Math.min(c[1], k.at - k.width / 2)], [Math.max(c[0], k.at + k.width / 2), c[1]]];
        }));
      }, [[from, to]]);
    }
    ductBar(run, r.from, end, -half, half, back, back + wall, base);
    ductBar(run, r.from, end, half - wall, half, back, front, shell);
    broken(r.from, end).forEach(function (c) {
      ductBar(run, c[0], c[1], -half, -half + wall, back, front, shell);
      if (o.compartments === 2) ductBar(run, c[0], c[1], -0.0006, 0.0006, back, front - 0.002, shell);
    });
    if (lip) {
      ductBar(run, r.to, end, -half, half, front - wall, front, shell);
      ductBar(run, r.to - 0.002, r.to, -half, half, front - wall - 0.0004, front + 0.0004, mat('#8b9295'));
    }
  }

  // One wire in the open ducts, its bends rounded; it disappears under the cover.
  function ductCable(run, c, open, lip) {
    if (!open.length) return;
    var r = c.diameter / 2, x = 0.0016 + r, to = open[0].to + lip + 0.02;
    var line = (c.lead || []).map(function (p) {
      return { p: new THREE.Vector3(p[0], p[2], p[1]), radius: p[3] };
    });
    if (!c.lead || c.join !== undefined) {
      run.stretch(c.lead ? c.join : 0, to).forEach(function (k, i, list) {
        var q = k.p.clone().addScaledVector(k.m, c.offset);
        q.x = x;
        // concentric bends: the wire outside of the duct's centre line gets the wider radius
        var radius = 0.026;
        if (i > 0 && i < list.length - 1) {
          var t0 = k.p.clone().sub(list[i - 1].p).normalize(), t1 = list[i + 1].p.clone().sub(k.p).normalize();
          radius += c.offset * (k.m.dot(t0) - k.m.dot(t1)) / 2;
        }
        line.push({ p: q, radius: radius });
      });
      if (!c.lead) line[0].p.addScaledVector(run.segments[0].t, -0.03);   // into the fuse box
    }
    var curve = new THREE.CurvePath(), from = line[0].p;
    for (var j = 1; j < line.length - 1; j++) {
      var p = line[j].p, t0 = p.clone().sub(line[j - 1].p), t1 = line[j + 1].p.clone().sub(p);
      var before = t0.length(), after = t1.length();
      t0.normalize(); t1.normalize();
      if (t0.dot(t1) > 0.999) continue;
      var bend = Math.min(line[j].radius || 0.012, before * 0.5, after * 0.5);
      var inside = p.clone().addScaledVector(t0, -bend), outside = p.clone().addScaledVector(t1, bend);
      curve.add(new THREE.LineCurve3(from, inside));
      curve.add(new THREE.QuadraticBezierCurve3(inside, p, outside));
      from = outside;
    }
    curve.add(new THREE.LineCurve3(from, line[line.length - 1].p));
    var total = curve.getLength(), material = mat(c.color);
    if (c.stripe) {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      var paint = canvas.getContext('2d');
      paint.fillStyle = c.color; paint.fillRect(0, 0, 64, 64);
      paint.fillStyle = c.stripe;
      for (var v = 0; v < 64; v++) for (var u = 0; u < 64; u++) if ((u + 2 * v) % 64 < 26) paint.fillRect(u, v, 1, 1);
      var map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.set(total / 0.018, 1);
      map.anisotropy = 8;
      material = new THREE.MeshLambertMaterial({ map: map });
    }
    var wire = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.ceil(total / 0.002), r, 10), material);
    wire.receiveShadow = true;
    scene.add(wire);
    if (c.label && c.tag) label(c.label, c.tag[0], c.tag[2], c.tag[1], 'tag', 5);   // close up only
  }

  function addDuct(o) {
    var pts = o.points;
    if (!Array.isArray(pts) || pts.length < 2 || !pts.every(function (p) {
      return Array.isArray(p) && p.length === 3 && p.every(num);
    })) { warn('Geçersiz nokta listesi, atlandı: ' + o.id); return; }
    var white = mat('#fdfdfb'), length = 0;
    var cw = o.width > 0 ? o.width : 0.04, cd = o.depth > 0 ? o.depth : 0.02;
    var seen = new THREE.MeshBasicMaterial({ color: '#12a59a', depthTest: false, transparent: true });
    var run = ductPath(pts);
    length = run.length;
    var lip = 0.05;   // cover edge running on over the open end, so the wires pass under it
    var open = (o.open || []).map(function (r) {
      return { from: Math.max(0, r.from), to: Math.min(length, r.to) };
    }).filter(function (r) { return r.to > r.from; });
    pts.slice(1).forEach(function (b, i) {
      var a = pts[i], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]), dh = Math.abs(b[2] - a[2]);
      var flat = dx + dy > 1e-6, g = run.segments[i];
      // cw = width on the surface, cd = how far it sticks out; "side" = which horizontal axis is out
      var side = flat ? (dx > dy ? 'y' : 'x') : (a[0] < a[1] ? 'x' : 'y');
      var closed = [[g.s0, g.s1]];
      open.forEach(function (r) {
        var end = r.to + (r.to < length ? lip : 0);
        closed = [].concat.apply([], closed.map(function (c) {
          return [[c[0], Math.min(c[1], r.from)], [Math.max(c[0], end), c[1]]]
            .filter(function (p) { return p[1] - p[0] > 1e-4; });
        }));
      });
      closed.forEach(function (c) {
        var p = run.at(c[0]), q = run.at(c[1]);   // overlap the neighbours only at true corners
        var head = Math.abs(c[0] - g.s0) < 1e-6 ? 1 : 0, tail = Math.abs(c[1] - g.s1) < 1e-6 ? 1 : 0;
        var extra = flat ? cd / 2 : 0.01;
        var total = c[1] - c[0] + extra * (head + tail), shift = extra * (tail - head) / 2;
        var x = (p.x + q.x) / 2 + g.t.x * shift, h = (p.y + q.y) / 2 + g.t.y * shift,
          y = (p.z + q.z) / 2 + g.t.z * shift;
        var s = !flat ? (side === 'x' ? [cd, total, cw] : [cw, total, cd])
          : side === 'y' ? [total, cw, cd] : [cd, cw, total];
        var m = box(scene, s[0], s[1], s[2], x, h - s[1] / 2, y, white);
        if (o.estimated) { m.updateMatrixWorld(true); estimatedOutline(m); }
      });
      if (flat) {   // stays readable from above, also under the table and the shelf
        var mark = new THREE.Mesh(new THREE.BoxGeometry(dx > dy ? dx + 0.035 : 0.035, 0.004,
          dx > dy ? 0.035 : dy + 0.035), seen);
        mark.position.set((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (a[1] + b[1]) / 2);
        mark.renderOrder = 5;
        topMarks.add(mark);
      }
    });
    open.forEach(function (r) { openDuct(o, run, r, cw, cd, r.to < length ? lip : 0); });
    (o.cables || []).forEach(function (c) { ductCable(run, c, open, lip); });
    var name = o.label || o.id, est = !!o.estimated;
    var text = name + ' ' + (est ? '≈ ' : '') + fmtCm(cw) + ' × ' + fmtCm(cd) + ' cm · güzergâh ' + size(length, est);
    // one label on the wall run and one under the table; a short duct gets a single one
    (pts.length > 7 ? [[1, 2], [6, 7]] : [[0, 1]]).forEach(function (pair) {
      var a = pts[pair[0]], b = pts[pair[1]];
      if (!a || !b) return;
      var x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      var h = (a[2] + b[2]) / 2;
      whenNear(label(text, x, h + 0.06, y, 'dim', 2), '');
      if (est) whenNear(label('≈ ' + name + ' (tahmini)', x, h, y, 'est', 2), '');
    });
    if (o.id === 'cable-duct') ductLength = length;
  }

  // One mesh per colour, so that many small pieces do not cost a draw call each.
  function mergeByColor(target, source) {
    var groups = new Map();
    source.updateMatrixWorld(true);
    source.traverse(function (m) {
      if (!m.isMesh) return;
      var key = m.material.color.getHexString();
      if (!groups.has(key)) groups.set(key, { material: m.material, pos: [], normal: [] });
      var geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      geometry.applyMatrix4(m.matrixWorld);
      var into = groups.get(key);
      Array.prototype.push.apply(into.pos, geometry.attributes.position.array);
      Array.prototype.push.apply(into.normal, geometry.attributes.normal.array);
    });
    groups.forEach(function (part) {
      var geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(part.normal, 3));
      var m = new THREE.Mesh(geometry, part.material);
      m.castShadow = m.receiveShadow = true;
      target.add(m);
    });
  }

  // Things hung on the pegboard; local origin = the point on the board, +z = out of it.
  var pegTiles = [0, 0];
  function rod(part, r, length, x, y, z, color, tilt) {
    var m = solid(part, new THREE.CylinderGeometry(r, r, length, 10), color);
    m.position.set(x, y, z);
    m.rotation.z = tilt || 0;
    return m;
  }
  /* Chubby letters drawn as thick rounded strokes; units of letter height. */
  var STROKE = 0.13;   // half of the stroke width
  // A stroke along points, with round ends.
  function strokeShape(points, k) {
    var r = STROKE, left = [], right = [];
    function normal(i) {
      var a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      return Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
    }
    points.forEach(function (p, i) {
      var n = normal(i);
      left.push([p[0] + Math.cos(n) * r, p[1] + Math.sin(n) * r]);
      right.push([p[0] - Math.cos(n) * r, p[1] - Math.sin(n) * r]);
    });
    function cap(p, from) {   // half circle, clockwise from the angle "from"
      var list = [];
      for (var i = 1; i < 10; i++) {
        var t = from - Math.PI * i / 10;
        list.push([p[0] + Math.cos(t) * r, p[1] + Math.sin(t) * r]);
      }
      return list;
    }
    var last = points.length - 1;
    var outline = left.concat(cap(points[last], normal(last)), right.reverse(),
      cap(points[0], normal(0) + Math.PI));
    return new THREE.Shape(outline.map(function (p) { return new THREE.Vector2(p[0] * k, p[1] * k); }));
  }
  function ringShape(x, y, radius, k) {
    var shape = new THREE.Shape(), hole = new THREE.Path();
    shape.absarc(x * k, y * k, (radius + STROKE) * k, 0, Math.PI * 2, false);
    hole.absarc(x * k, y * k, (radius - STROKE) * k, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    return shape;
  }
  function arc(x, y, radius, from, to) {
    var list = [];
    for (var i = 0; i <= 24; i++) {
      var t = (from + (to - from) * i / 24) * Math.PI / 180;
      list.push([x + Math.cos(t) * radius, y + Math.sin(t) * radius]);
    }
    return list;
  }
  var R = STROKE, TOP = 1 - STROKE;
  var glyphs = {
    R: { width: 0.75, shapes: function (k) {
      return [strokeShape([[R, R], [R, TOP]], k),
        strokeShape([[R, TOP], [0.26, TOP]].concat(arc(0.38, 0.675, 0.195, 90, -90), [[0.26, 0.48], [R, 0.48]]), k),
        strokeShape([[0.34, 0.46], [0.60, R]], k)];
    } },
    b: { width: 0.76, shapes: function (k) {
      return [strokeShape([[R, R], [R, TOP]], k), ringShape(0.40, 0.36, 0.23, k)];
    } },
    n: { width: 0.70, shapes: function (k) {
      return [strokeShape([[R, R], [R, 0.59]], k),
        strokeShape([[R, 0.37]].concat(arc(0.35, 0.37, 0.215, 160, 0), [[0.565, R]]), k)];
    } },
    '3': { width: 0.65, shapes: function (k) {
      return [strokeShape(arc(0.32, 0.70, 0.17, 155, -90), k), strokeShape(arc(0.32, 0.325, 0.195, 90, -155), k)];
    } },
    d: { width: 0.72, shapes: function (k) {
      return [ringShape(0.36, 0.36, 0.23, k), strokeShape([[0.59, R], [0.59, TOP]], k)];
    } }
  };
  var signSize = [0, 0];
  function layerLines() {   // faint horizontal print layers, 4 mm apart
    var c = document.createElement('canvas');
    c.width = 4; c.height = 16;
    var x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 4, 16);
    x.fillStyle = '#d4d4d4'; x.fillRect(0, 0, 4, 5);
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 250);
    return map;
  }

  var hung = {
    'sign-letters': function (part, a) {
      var size = a.size > 0 ? a.size : 0.22, depth = a.depth > 0 ? a.depth : 0.03, gap = 0.06;
      var bevel = Math.min(0.005, depth / 4), map = layerLines();
      var list = String(a.text || '').split('').filter(function (ch) {
        if (Object.prototype.hasOwnProperty.call(glyphs, ch)) return true;
        warn('Bu harf çizilemiyor: ' + ch); return false;
      });
      var total = list.reduce(function (sum, ch) { return sum + glyphs[ch].width + gap; }, -gap);
      var x = -total / 2 * size;
      list.forEach(function (ch, i) {
        var color = (a.colors && a.colors[i % a.colors.length]) || '#e53228';
        var geometry = new THREE.ExtrudeGeometry(glyphs[ch].shapes(size), { depth: depth - 2 * bevel,
          bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
          bevelSegments: 3, curveSegments: 20 });
        var m = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: color, map: map,
          emissive: color, emissiveIntensity: 0.12 }));
        m.position.set(x, 0, 0.008 + bevel);   // stands a little in front of the board
        m.castShadow = m.receiveShadow = true;
        part.add(m);
        x += (glyphs[ch].width + gap) * size;
      });
    },
    'screwdriver-rack': function (part, a) {   // six drivers standing in a printed rail
      box(part, 0.28, 0.022, 0.035, 0, -0.011, 0.0175, a.color || '#0f3f3e');
      ['#c23b2e', '#d9a520', '#2f5f8f', '#2a8a80', '#e0782f', '#23272a'].forEach(function (color, i) {
        var x = -0.11 + i * 0.044, len = 0.10 - (i % 3) * 0.016;
        rod(part, 0.014, 0.075, x, 0.05, 0.022, color);
        rod(part, 0.006, len, x, -len / 2, 0.022, '#4d5458');
      });
    },
    bin: function (part, a) {   // open printed cup with screws in it
      var color = a.color || '#e0782f';
      box(part, 0.11, 0.006, 0.07, 0, 0, 0.035, color);
      box(part, 0.11, 0.075, 0.006, 0, 0, 0.003, color);
      box(part, 0.11, 0.055, 0.006, 0, 0, 0.067, color);
      [-1, 1].forEach(function (s) { box(part, 0.006, 0.062, 0.07, s * 0.052, 0, 0.035, color); });
      for (var i = 0; i < 9; i++) {
        var x = -0.036 + (i % 5) * 0.018, z = 0.024 + (i % 3) * 0.015;
        rod(part, 0.0035, 0.05, x, 0.048 + (i % 4) * 0.005, z, '#b8bec2', (i % 5 - 2) * 0.22);
        rod(part, 0.007, 0.005, x - (i % 5 - 2) * 0.0055, 0.074 + (i % 4) * 0.005, z, '#8d9295', (i % 5 - 2) * 0.22);
      }
    },
    hook: function (part, a) {   // peg with one tool hanging from it
      var color = a.color || '#c23b2e';
      box(part, 0.016, 0.012, 0.04, 0, -0.006, 0.02, '#23272a');
      var z = 0.03;
      if (a.tool === 'scraper') {
        rod(part, 0.014, 0.09, 0, -0.045, z, color);
        box(part, 0.016, 0.04, 0.006, 0, -0.128, z, '#4d5458');
        box(part, 0.06, 0.045, 0.004, 0, -0.17, z, '#4d5458');
        return;
      }
      var cutter = a.tool === 'cutter';
      [-1, 1].forEach(function (s) {   // jaws up, coloured handles spreading downwards
        rod(part, 0.006, cutter ? 0.035 : 0.06, s * 0.007, cutter ? -0.008 : 0.005, z, '#9aa0a3', s * 0.14);
        rod(part, 0.010, 0.11, s * 0.022, -0.085, z, color, s * 0.2);
      });
      rod(part, 0.016, 0.018, 0, -0.028, z, '#6d7478').rotation.x = Math.PI / 2;
    }
  };

  var usedIds = {};
  function addObject(o) {
    var id = o && o.id;
    if (!o || !id) { warn('id alanı olmayan öğe atlandı'); return; }
    if (usedIds[id]) { warn('Aynı id iki kez kullanılmış, ikincisi atlandı: ' + id); return; }
    if (o.type !== 'cable-duct' && o.type !== 'cornice' && !Object.prototype.hasOwnProperty.call(builders, o.type)) {
      warn('Bilinmeyen tür "' + o.type + '", atlandı: ' + id); return;
    }
    if (o.type === 'cable-duct') { usedIds[id] = true; addDuct(o); return; }
    if (o.type === 'cornice') { usedIds[id] = true; addCornice(o); return; }
    var elevation = o.elevation === undefined ? (o.type === 'sign' ? 1.9 : 0) : o.elevation;
    var rotation = o.rotation === undefined ? 0 : o.rotation;
    if (![o.x, o.y, o.w, o.d, o.h, elevation, rotation].every(num) || o.w <= 0 || o.d <= 0 || o.h <= 0 ||
        elevation < 0) {
      warn('Geçersiz ölçü ya da konum, atlandı: ' + id); return;
    }
    usedIds[id] = true;

    var group = new THREE.Group();
    builders[o.type](group, Object.assign({}, o, { label: o.label || id }));
    group.position.set(o.x, elevation, o.y);
    group.rotation.y = -rotation * Math.PI / 180;
    scene.add(group);
    group.updateMatrixWorld(true);
    if (group.userData.led) addLed(group, group.userData.led);

    var rect = footprint(o);
    var outside = corners(rect).some(function (p) {
      return p[0] < -0.005 || p[0] > W + 0.005 || p[1] < -0.005 || p[1] > LEN + 0.005;
    });
    if (outside || elevation + o.h > H + 0.005) warn('Öğe odanın dışına taşıyor: ' + id);
    solids.forEach(function (s) {
      if (s.id !== o.mountedOn && elevation < s.to - 0.005 && elevation + o.h > s.from + 0.005 && overlaps(rect, s.rect)) {
        var msg = 'Çakışma: ' + id + ' ile ' + s.id;
        if (warnings.indexOf(msg) < 0) warn(msg);
      }
    });
    if (o.keepClear) {   // plan clearance to another item, whatever the heights are
      var gap = num(o.keepClear.gap) ? o.keepClear.gap : 0;
      var wide = Object.assign({}, rect, { hw: rect.hw + gap, hd: rect.hd + gap });
      solids.forEach(function (s) {
        if (s.id === o.keepClear.id && overlaps(wide, s.rect)) warn('Yeterli boşluk yok: ' + id + ' ile ' + s.id);
      });
    }
    solids.push({ id: id, rect: rect, from: elevation, to: elevation + o.h });
    if (elevation < 1.85 && !o.walkThrough) colliders.push(rect);   // things hung high can be walked under

    var name = o.label || id, est = !!o.estimated, topY = elevation + o.h;
    var small = o.type === 'curtain' || o.type === 'table-skirting' || o.type === 'pegboard' ||
      (o.type !== 'table' && (L.fixtures || []).indexOf(o) < 0 && Math.max(o.w, o.d) <= 1.0);
    var nameLabel = label(name, o.x, topY, o.y, 'name', o.type === 'mat' ? 3 : 4);
    if (o.quiet) whenNear(nameLabel, '');
    // sizeKnown: the size is measured, only the place is estimated
    var text = name + ' ' + (est && !o.sizeKnown ? '≈ ' : '') + fmt(o.w) + ' × ' + fmt(o.d) + ' × ' + fmt(o.h) + ' m';
    if (elevation > 0) text += ' · yerden ' + size(elevation, est);
    if (o.type === 'wall-shelf') {
      text = name + ' ' + (est ? '≈ ' : '') + fmt(o.w) + ' × ' + fmt(o.d) + ' m · üst yüzü ' + size(topY, est);
    }
    if (o.type === 'pegboard') {
      text = name + ' ' + (est ? '≈ ' : '') + fmt(o.w) + ' × ' + fmt(o.h) + ' m · karo ' +
        Math.round(o.tile * 100) + ' cm';
    }
    var dimLabel = label(text, o.x, topY + 0.1, o.y, 'dim', small ? 2 : o.type === 'column' ? 3 : 6);
    if (small) whenNear(dimLabel, o.quiet ? '' : name);
    if (est) {
      estimatedOutline(group);
      var estLabel = label('≈ ' + name + ' (tahmini)', o.x, topY, o.y, 'est', 2);
      if (o.quiet) whenNear(estLabel, '');
    }
    // added after the outline so it does not enlarge it; tables only shade their legs
    if (elevation === 0 && o.type !== 'table' && o.type !== 'column') contactShadow(group, o.w, o.d, 0, 0);
    else if (elevation > 0 && elevation < 1 && o.type !== 'mat' && !o.walkThrough) {
      contactShadow(group, o.w, o.d, 0, 0, 0.001, 1.2);
    }

    // free space between the left wall and the object, shown with the measurements
    var gapLeft = o.x - o.w / 2;
    if (o.showLeftGap && !rotation && gapLeft > 0.005) {
      var gy = o.y + o.d / 2 - 0.12;
      dimension(objectDims, [0, gy], [gapLeft, gy], topY + 0.005);
      label('Duvar boşluğu ≈ ' + fmt(gapLeft) + ' m', gapLeft, topY, gy, 'dim', 7);
    }

    // length of each bolted part, drawn just in front of it
    var n = o.sections > 1 ? Math.round(o.sections) : 1;
    if (n > 1) {
      var sw = o.w / n;
      var at = function (x, z) {
        var v = group.localToWorld(new THREE.Vector3(x, 0, z));
        return [v.x, v.z];
      };
      for (var i = 0; i < n; i++) {
        var left = -o.w / 2 + i * sw;
        dimension(objectDims, at(left, o.d / 2 + 0.12), at(left + sw, o.d / 2 + 0.12), topY);
        var mid = at(left + sw / 2, o.d / 2 + 0.12);
        label('Parça ' + (i + 1) + ': ' + size(sw, est), mid[0], topY, mid[1], 'dim', 5);
      }
    }
  }

  [].concat(L.fixtures || [], L.items || []).forEach(function (o) {
    try { addObject(o); } catch (e) { warn('Öğe çizilemedi: ' + (o && o.id) + ' (' + e.message + ')'); }
  });

  installLeds();
  if (leds.length) {
    setLeds(true);
    var ledButton = document.getElementById('btn-led');
    ledButton.hidden = false;
    ledButton.addEventListener('click', function () { setLeds(!ledOn); ledButton.blur(); });
  }

  /* ---------- room dimensions ---------- */

  var re = R.estimated || {};
  (function () {
    var yW = LEN * 0.24, xL = 0.45;
    [[dimsTop, H + 0.05], [dimsWalk, 0.03]].forEach(function (p) {
      dimension(p[0], [0, yW], [W, yW], p[1]);
      dimension(p[0], [xL, 0], [xL, LEN], p[1]);
    });
    label('Genişlik ' + size(W, re.width), W / 2, 0.05, yW, 'dim', 9);
    label('Uzunluk ' + size(LEN, re.length), xL, 0.05, LEN * 0.45, 'dim', 9);
    var hx = 0.03, hz = 0.03;
    line(dimsWalk, [[hx, 0, hz], [hx, H, hz]], lineMat);
    label('Tavan ' + size(H, re.height), hx, H * 0.55, hz, 'dim', 8);
    if (re.width) label('≈ Genişlik ' + fmt(W) + ' m (tahmini)', W * 0.7, 0.05, yW, 'est', 8);
    if (re.length) label('≈ Uzunluk ' + fmt(LEN) + ' m (tahmini)', W * 0.3, 0.05, LEN * 0.36, 'est', 8);
    if (re.height) label('≈ Tavan ' + fmt(H) + ' m (tahmini)', hx, H * 0.7, hz, 'est', 8);
    label('Sol duvar', -T / 2, H, LEN * 0.3, 'name', 1);
    label('Sağ duvar', W + T / 2, H, LEN * 0.78, 'name', 1);
    label('Üst duvar', W / 2, H, -T / 2, 'name', 1);
    label('Alt duvar', W * 0.62, H, LEN + T / 2, 'name', 1);
  }());

  /* ---------- modes and buttons ---------- */

  var mode = 'walk', showDims = false, showEst = false;
  var player = { x: W / 2, y: LEN / 2, yaw: 0, pitch: -0.12 };
  var orbit = { theta: 0, phi: 0.001, dist: 12, tx: W / 2, ty: LEN / 2 };
  var keys = {};
  var WHEEL_STEP = 0.35;   // metres walked per mouse wheel notch
  var glide = 0;           // wheel distance still to walk, metres (+ forward)
  var crouched = false, crouch = 0;   // crouch = 0 standing .. 1 down, eases between the two
  var isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  var joystick = document.getElementById('joystick');
  var hint = document.getElementById('hint');

  (function () {
    var s = L.start || {};
    if (num(s.x) && num(s.y)) { player.x = s.x; player.y = s.y; }
    player.yaw = -(num(s.heading) ? s.heading : 0) * Math.PI / 180;
    collide();
  }());

  function fitTop() {
    var halfFov = 35 / 2 * Math.PI / 180;
    var aspect = window.innerWidth / window.innerHeight;
    var needH = (LEN + 2 * T + 1.6) / 2, needW = (W + 2 * T + 0.8) / 2;
    orbit.dist = Math.max(needH / Math.tan(halfFov), needW / (Math.tan(halfFov) * aspect)) + H;
  }

  function setButton(id, on) { document.getElementById(id).classList.toggle('on', on); }

  function refresh() {
    var top = mode === 'top';
    ceiling.visible = !top;
    cornice.visible = !top;
    lampPanels.forEach(function (p) { p.visible = !top; });
    topMarks.visible = top;
    dimsTop.visible = showDims && top;
    dimsWalk.visible = showDims && !top;
    objectDims.visible = showDims;
    estMarks.visible = showEst;
    joystick.style.display = !top && isTouch ? 'block' : 'none';
    setButton('btn-walk', !top);
    setButton('btn-top', top);
    setButton('btn-dims', showDims);
    setButton('btn-est', showEst);
    hint.textContent = top
      ? (isTouch ? 'Sürükle: döndür · İki parmak: yakınlaştır ve kaydır'
        : 'Sürükle: döndür · Tekerlek: yakınlaştır · Sağ tuşla sürükle: kaydır')
      : (isTouch ? 'Sol daire: yürü · Ekranı sürükle: bak'
        : 'Tıkla: fareyle bak · WASD / ok tuşları ya da tekerlek: yürü · Shift: hızlı · N: eğil · P: perde · Esc: fareyi bırak');
    var low = document.getElementById('btn-crouch');
    low.hidden = top;
    low.textContent = crouched ? 'Kalk (N)' : 'Eğil (N)';
    setButton('btn-crouch', crouched);
  }

  function setMode(next) {
    mode = next;
    keys = {};
    glide = 0;
    if (mode === 'top') { crouched = false; crouch = 0; }
    if (mode === 'top') {
      if (document.pointerLockElement) document.exitPointerLock();
      orbit.theta = 0; orbit.phi = 0.001; orbit.tx = W / 2; orbit.ty = LEN / 2;
      fitTop();
    }
    camera.fov = mode === 'top' ? 35 : 70;
    camera.updateProjectionMatrix();
    refresh();
  }

  [['btn-walk', function () { setMode('walk'); }],
    ['btn-top', function () { setMode('top'); }],
    ['btn-dims', function () { showDims = !showDims; refresh(); }],
    ['btn-est', function () { showEst = !showEst; refresh(); }],
    ['btn-crouch', toggleCrouch]
  ].forEach(function (b) {
    var el = document.getElementById(b[0]);
    el.addEventListener('click', function () { b[1](); el.blur(); });
  });

  var curtainClosed = false, curtainAt = 0;
  var curtainButton = document.getElementById('btn-curtain');
  var lessMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var sunStrength = sun.intensity;

  function toggleCurtain() {
    if (!curtains.length) return;
    curtainClosed = !curtainClosed;
    curtainButton.textContent = curtainClosed ? 'Perde: kapalı (P)' : 'Perde: açık (P)';
    curtainButton.classList.toggle('on', curtainClosed);
  }
  curtainButton.hidden = !curtains.length;
  curtainButton.addEventListener('click', function () { toggleCurtain(); curtainButton.blur(); });

  // A closed curtain takes the sunlight away; lamps and LED strip stay. No shadow redraw needed.
  function moveCurtain(dt) {
    var goal = curtainClosed ? 1 : 0;
    if (curtainAt === goal) return;
    var step = lessMotion && lessMotion.matches ? 1 : dt / 0.6;
    curtainAt = goal > curtainAt ? Math.min(goal, curtainAt + step) : Math.max(goal, curtainAt - step);
    var eased = curtainAt * curtainAt * (3 - 2 * curtainAt);
    drawCurtains(eased);
    sun.intensity = sunStrength * (1 - eased);
  }

  function toggleCrouch() {
    if (mode !== 'walk') return;
    crouched = !crouched;
    refresh();
  }

  /* ---------- input ---------- */

  window.addEventListener('keydown', function (e) {
    keys[e.code] = true;
    // the physical N key, or whatever key types "n" on this layout
    if ((e.code === 'KeyN' || (e.key || '').toLowerCase() === 'n') &&
        !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleCrouch();
    if ((e.code === 'KeyP' || (e.key || '').toLowerCase() === 'p') &&
        !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleCurtain();
    if (e.code.indexOf('Arrow') === 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; glide = 0; });

  function look(dx, dy, speed) {
    player.yaw -= dx * speed;
    player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch - dy * speed));
  }

  document.addEventListener('mousemove', function (e) {
    if (document.pointerLockElement === canvas) look(e.movementX, e.movementY, 0.0024);
  });

  var pointers = new Map(), moved = 0;
  canvas.addEventListener('pointerdown', function (e) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
    moved = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not critical */ }
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = pointers.get(e.pointerId);
    if (!p || document.pointerLockElement === canvas) return;
    var dx = e.clientX - p.x, dy = e.clientY - p.y;
    var other = null;
    pointers.forEach(function (q, id) { if (id !== e.pointerId) other = q; });
    moved += Math.abs(dx) + Math.abs(dy);
    if (mode === 'walk') {
      look(-dx, -dy, 0.004);   // grab and drag the view
    } else if (other) {        // pinch and two-finger pan
      var before = Math.hypot(p.x - other.x, p.y - other.y);
      var after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (after > 0) zoom(before / after);
      pan(dx / 2, dy / 2);
    } else if (p.button === 2) {
      pan(dx, dy);
    } else {
      orbit.theta -= dx * 0.006;
      orbit.phi = Math.max(0.001, Math.min(1.3, orbit.phi - dy * 0.006));
    }
    p.x = e.clientX; p.y = e.clientY;
  });
  canvas.addEventListener('pointerup', function (e) {
    pointers.delete(e.pointerId);
    if (mode === 'walk' && e.pointerType === 'mouse' && e.button === 0 && moved < 5 &&
        !document.pointerLockElement && canvas.requestPointerLock) {
      try {
        var p = canvas.requestPointerLock();
        if (p && p.catch) p.catch(function () { /* drag-to-look stays available */ });
      } catch (err) { /* drag-to-look stays available */ }
    }
  });
  canvas.addEventListener('pointercancel', function (e) { pointers.delete(e.pointerId); });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function zoom(factor) { orbit.dist = Math.max(1.5, Math.min(60, orbit.dist * factor)); }
  function pan(dx, dy) {
    var k = 2 * orbit.dist * Math.tan(35 / 2 * Math.PI / 180) / window.innerHeight;
    var c = Math.cos(orbit.theta), s = Math.sin(orbit.theta);
    orbit.tx = Math.max(-2, Math.min(W + 2, orbit.tx - (dx * c + dy * s) * k));
    orbit.ty = Math.max(-2, Math.min(LEN + 2, orbit.ty - (-dx * s + dy * c) * k));
  }
  canvas.addEventListener('wheel', function (e) {
    if (mode === 'walk' && e.ctrlKey) return;   // leave the browser's own page zoom alone
    e.preventDefault();
    if (mode === 'top') { zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1); return; }
    // Some browsers report Shift + wheel as a horizontal scroll.
    var delta = e.deltaY || (e.shiftKey ? e.deltaX : 0);
    // one notch = 100 pixels, 3 lines or 1 page; touchpads send fractions of a notch
    var notches = Math.max(-1, Math.min(1, delta / [100, 3, 1][e.deltaMode]));
    if (!notches) return;
    var step = WHEEL_STEP * (e.shiftKey ? 2 : 1);
    if (glide * notches > 0) glide = 0;   // turned the other way: drop what is left
    // fast spinning does not pile up beyond three notches
    glide = Math.max(-3 * step, Math.min(3 * step, glide - notches * step));
  }, { passive: false });

  var stick = { x: 0, y: 0, id: null };
  var knob = document.getElementById('knob');
  function moveStick(e) {
    var r = joystick.getBoundingClientRect();
    var x = (e.clientX - r.left - r.width / 2) / 45, y = (e.clientY - r.top - r.height / 2) / 45;
    var n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    stick.x = x; stick.y = y;
    knob.style.transform = 'translate(' + x * 36 + 'px,' + y * 36 + 'px)';
  }
  function endStick() { stick.x = stick.y = 0; stick.id = null; knob.style.transform = ''; }
  joystick.addEventListener('pointerdown', function (e) {
    stick.id = e.pointerId;
    try { joystick.setPointerCapture(e.pointerId); } catch (err) { /* not critical */ }
    moveStick(e);
  });
  joystick.addEventListener('pointermove', function (e) { if (e.pointerId === stick.id) moveStick(e); });
  joystick.addEventListener('pointerup', endStick);
  joystick.addEventListener('pointercancel', endStick);
  window.addEventListener('touchstart', function () { if (!isTouch) { isTouch = true; refresh(); } },
    { passive: true });

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (mode === 'top') fitTop();
  });

  /* ---------- walking and collision ---------- */

  // Pushes the player (a circle) out of every obstacle; this also makes it slide along walls.
  function collide() {
    for (var pass = 0; pass < 4; pass++) {
      for (var i = 0; i < colliders.length; i++) {
        var r = colliders[i];
        var c = Math.cos(r.angle), s = Math.sin(r.angle);
        var dx = player.x - r.cx, dy = player.y - r.cy;
        var lx = dx * c + dy * s, ly = -dx * s + dy * c;
        var nx = Math.max(-r.hw, Math.min(r.hw, lx)), ny = Math.max(-r.hd, Math.min(r.hd, ly));
        var ex = lx - nx, ey = ly - ny, dist = Math.hypot(ex, ey);
        if (dist >= RADIUS) continue;
        if (dist > 1e-6) {
          lx = nx + ex / dist * RADIUS; ly = ny + ey / dist * RADIUS;
        } else if (r.hw - Math.abs(lx) < r.hd - Math.abs(ly)) {
          lx = (lx < 0 ? -1 : 1) * (r.hw + RADIUS);
        } else {
          ly = (ly < 0 ? -1 : 1) * (r.hd + RADIUS);
        }
        player.x = r.cx + lx * c - ly * s;
        player.y = r.cy + lx * s + ly * c;
      }
    }
    player.x = Math.max(-OUTSIDE, Math.min(W + OUTSIDE, player.x));
    player.y = Math.max(-OUTSIDE, Math.min(LEN + OUTSIDE, player.y));
  }

  function walk(dt) {
    var f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - stick.y;
    var r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + stick.x;
    var n = Math.hypot(f, r);
    if (n >= 0.05) {
      if (n > 1) { f /= n; r /= n; }
      move(f, r, (keys.ShiftLeft || keys.ShiftRight ? RUN : WALK) * dt * (crouched ? 0.5 : 1));
    }
    if (glide) {   // wheel: ease out over the remaining distance
      var part = Math.abs(glide) < 0.005 ? glide : glide * (1 - Math.exp(-12 * dt));
      var most = RUN * dt * (crouched ? 0.5 : 1);   // never faster than running
      part = Math.max(-most, Math.min(most, part));
      glide -= part;
      move(part > 0 ? 1 : -1, 0, Math.abs(part));
    }
  }

  // Moves along the view direction (f forward, r right), ignoring the up/down look.
  function move(f, r, dist) {
    var sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    var steps = Math.ceil(dist / 0.04);   // small steps: thin walls cannot be tunnelled
    for (var i = 0; i < steps; i++) {
      player.x += (-sin * f + cos * r) * dist / steps;
      player.y += (-cos * f - sin * r) * dist / steps;
      collide();
    }
  }

  /* ---------- render loop ---------- */

  var ray = new THREE.Raycaster(), v = new THREE.Vector3(), dir = new THREE.Vector3();

  function placeLabels() {
    var wanted = [];
    labels.forEach(function (l) {
      var on = (l.kind === 'dim' && showDims) || (l.kind === 'est' && showEst) ||
        (l.kind === 'name' && mode === 'top' && !showDims && !showEst) ||
        (l.kind === 'tag' && mode === 'walk' && camera.position.distanceTo(l.pos) < TAG_NEAR);
      if (on && l.full !== undefined) {
        var text = camera.position.distanceTo(l.pos) < NEAR ? l.full
          : mode === 'top' && l.kind === 'dim' ? '' : l.far;   // the plan would get crowded
        if (l.el.textContent !== text) l.el.textContent = text;
        if (!text) on = false;
      }
      if (on && mode === 'walk') {
        dir.copy(l.pos).sub(camera.position);
        var far = dir.length();
        ray.set(camera.position, dir.normalize());
        ray.far = Math.max(0, far - 0.3);
        if (far > 0.3 && ray.intersectObjects(wallMeshes, false).length) on = false;
      }
      if (on) {
        v.copy(l.pos).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) on = false;
      }
      l.el.style.display = on ? '' : 'none';
      if (on) {
        wanted.push({ l: l, x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight });
      }
    });
    // keep labels from covering each other: push the less important one up or down
    wanted.sort(function (a, b) { return b.l.priority - a.l.priority; });
    var placed = [];
    wanted.forEach(function (item) {
      var w = item.l.el.offsetWidth, h = item.l.el.offsetHeight;
      var x = Math.max(4, Math.min(window.innerWidth - w - 4, item.x - w / 2)), y = item.y - h / 2;
      function free(yy) {
        return !placed.some(function (p) {
          return x < p.x + p.w && p.x < x + w && yy < p.y + p.h && p.y < yy + h;
        });
      }
      for (var k = 1; k <= 14 && !free(y); k++) {
        var cand = item.y - h / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (h + 2);
        if (free(cand)) y = cand;
      }
      placed.push({ x: x, y: y, w: w, h: h });
      item.l.el.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    });
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    moveCurtain(dt);
    if (mode === 'walk') {
      walk(dt);
      crouch = Math.max(0, Math.min(1, crouch + (crouched ? dt : -dt) / 0.25));
      camera.position.set(player.x, EYE + (EYE_LOW - EYE) * crouch * crouch * (3 - 2 * crouch), player.y);
      camera.rotation.set(player.pitch, player.yaw, 0);
    } else {
      var sp = Math.sin(orbit.phi), cp = Math.cos(orbit.phi);
      camera.position.set(orbit.tx + orbit.dist * sp * Math.sin(orbit.theta), orbit.dist * cp,
        orbit.ty + orbit.dist * sp * Math.cos(orbit.theta));
      camera.lookAt(orbit.tx, 0, orbit.ty);
    }
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    placeLabels();
    requestAnimationFrame(frame);
  }

  canvas.addEventListener('webglcontextlost', function () {
    fail('3B görüntü kayboldu. Sayfayı yenileyin (F5).');
  });

  // Read-only hook for checking the page from the console or a test.
  window.shop = {
    warnings: warnings,
    ductLength: function () { return ductLength; },
    pegTiles: function () { return pegTiles; },
    signSize: function () { return signSize; },
    state: function () {
      return { mode: mode, curtain: curtainAt, sun: sun.intensity, crouched: crouched, eye: camera.position.y, x: player.x, y: player.y, yaw: player.yaw, pitch: player.pitch,
        calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
    project: function (x, y, h) {
      v.set(x, h || 0, y).project(camera);
      return [(v.x + 1) / 2 * window.innerWidth, (1 - v.y) / 2 * window.innerHeight];
    }
  };

  setMode('walk');
  requestAnimationFrame(frame);
}());
