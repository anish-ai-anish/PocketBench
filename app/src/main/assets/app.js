/* PocketBench — BenchTwin-style 3D electronics workbench
 * Plain browser script (no modules, no imports, no bundled meshes).
 * Streams manifest.json first, then only the GLB / pins / starter files for tapped parts.
 */
(function () {
  'use strict';

  /* =====================================================================
   * 0. Constants & tiny helpers
   * ===================================================================== */
  var S = 0.02;                       // GLB + pins units are mm -> world units (1 unit = 50 mm)
  var FRAME_MS = 1000 / 30;           // ~30 FPS render cap
  var MAX_DPR = 1.25;                 // fill-rate cap for Mali-G52 MC2
  var GC_CAP = 1536 * 1024;           // AssetGC GPU byte cap: 1.5 MB
  var GC_TTL = 45000;                 // unreferenced entry TTL: 45 s
  var MAX_PARTS = 16;                 // 4 x 4 bench slots
  var DEFAULT_BASE = 'https://raw.githubusercontent.com/anish-ai-anish/benchtwin-assets/master/';
  var FOV = 45 * Math.PI / 180;
  var WIRE_COLORS = ['#f08a3c', '#4fbf6b', '#4aa8e8', '#e6c35a', '#d9705f', '#b48ce8'];

  var $ = function (id) { return document.getElementById(id); };
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function kb(n) { return (n / 1024).toFixed(n >= 102400 ? 0 : 1); }
  function hexToRgb(h) {
    var n = parseInt(String(h || '#8a97a9').replace('#', ''), 16);
    if (isNaN(n)) n = 0x8a97a9;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function normalizeBase(u) {
    u = String(u || '').trim();
    if (!u) return DEFAULT_BASE;
    var gh = u.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/blob\/([^\/]+)\/?$/i);
    if (gh) u = 'https://raw.githubusercontent.com/' + gh[1] + '/' + gh[2] + '/' + gh[3] + '/';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (u.charAt(u.length - 1) !== '/') u += '/';
    return u;
  }
  function dirName(url) {
    if (!url) return '';
    var s = String(url).split('?')[0];
    var i = s.lastIndexOf('/');
    return i >= 0 ? s.slice(0, i + 1) : s;
  }

  /* =====================================================================
   * 1. Built-in FALLBACK_MANIFEST (40 parts, metadata only — zero meshes)
   *    id|name|cat|shape|color|V|mA|pinNames
   * ===================================================================== */
  var FALLBACK_RAW = [
    'arduino_uno|Arduino Uno|MCU|b|#12767d|5|50|5V,3V3,GND,D2,D9,D13,A0,A4,A5',
    'arduino_nano|Arduino Nano|MCU|n|#1d5fa8|5|20|5V,GND,D2,D9,D13,A0,A4,A5',
    'esp32_s3|ESP32-S3|MCU|n|#252b35|3.3|80|3V3,GND,IO1,IO2,IO4,TX,RX',
    'rp_pico|RP Pico|MCU|n|#1f7a4a|3.3|25|VBUS,3V3,GND,GP0,GP1,GP15',
    'stm32_blue|STM32 Blue Pill|MCU|n|#24509c|3.3|30|3V3,GND,PA0,PA9,PC13',
    'attiny85|ATtiny85|MCU|i|#22252b|5|8|VCC,GND,PB0,PB1,PB2,PB3,PB4,RST',
    'breadboard_830|Breadboard 830|Wire|B|#d8d5cc|0|0|+,-,A-J,1-63',
    'breadboard_400|Breadboard 400|Wire|K|#d8d5cc|0|0|+,-,A-J,1-30',
    'flex_wire_arc|Flex Arc Wire|Wire|w|#f08a3c|0|0|start,end',
    'jumper_dupont|Dupont Jumper|Wire|w|#4fbf6b|0|0|A,B',
    'res_220|220 ohm Resistor|Passive|a|#c9a574|5|22.7|1,2',
    'res_1k|1 kohm Resistor|Passive|a|#c9a574|5|5|1,2',
    'res_10k|10 kohm Resistor|Passive|a|#c9a574|5|0.5|1,2',
    'cap_100u|100 uF Capacitor|Passive|c|#26466e|16|0|+,−',
    'cap_ceramic|Ceramic Cap|Passive|d|#d9902f|50|0|1,2',
    'inductor_100u|100 uH Inductor|Passive|c|#3d4a3f|0|0|1,2',
    'diode_1n4007|1N4007 Diode|Semi|a|#2a2d33|0.7|10|A,K',
    'zener_5v1|5.1 V Zener|Semi|a|#b5523b|5.1|5|A,K',
    'npn_2n2222|2N2222 NPN|Semi|t|#24272e|5|10|E,B,C',
    'pnp_2n3906|2N3906 PNP|Semi|t|#24272e|5|10|E,B,C',
    'mosfet_irf540|IRF540 MOSFET|Semi|m|#24272e|12|100|G,D,S',
    'ne555_ic|NE555 Timer|Semi|i|#22252b|5|6|GND,TRIG,OUT,RST,CTRL,THR,DIS,VCC',
    'led_red|Red LED|Semi|l|#f0453a|2|15|A,K',
    'led_green|Green LED|Semi|l|#3fe06a|2.2|15|A,K',
    'btn_tact|Tact Button|Passive|s|#40444d|5|0|1,2,3,4',
    'pot_10k|10 kohm Pot|Passive|s|#2e5f9e|5|0.5|1,W,3',
    'hc_sr04|HC-SR04|Sensor|u|#2466a8|5|15|VCC,TRIG,ECHO,GND',
    'mpu6050|MPU6050|Sensor|p|#3552a8|3.3|3.9|VCC,GND,SCL,SDA,INT',
    'dht22|DHT22|Sensor|s|#e4e8ea|3.3|1.5|VCC,DATA,NC,GND',
    'ldr_5mm|LDR 5 mm|Sensor|d|#d97a52|5|1|1,2',
    'oled_ssd1306|SSD1306 OLED|Sensor|o|#101c33|3.3|20|GND,VCC,SCL,SDA',
    'seg7_ca|7-Segment CA|Semi|o|#3a1f22|2|80|a,b,c,d,e,f,g,dp,COM',
    'buzzer_5v|5 V Buzzer|Passive|c|#1d1f24|5|30|+,−',
    'lipo_1s|LiPo 1S|Power|x|#9aa3b2|3.7|0|+,−',
    'batt_9v|9 V Battery|Power|x|#3b3f48|9|0|+,−',
    'buck_lm2596|LM2596 Buck|Power|p|#1f5c9c|5|5|IN+,IN-,OUT+,OUT-',
    'bldc_1000kv|BLDC 1000KV|Power|c|#8b929e|11.1|1000|U,V,W',
    'servo_sg90|SG90 Servo|Power|s|#2b78d0|5|150|GND,VCC,SIG',
    'l298n|L298N Driver|Power|p|#b03532|12|36|12V,GND,5V,IN1,IN2,IN3,IN4,OUT1,OUT2',
    'relay_5v|5 V Relay|Power|s|#2f67c4|5|72|VCC,GND,IN,COM,NO,NC'
  ];
  var INO_STARTERS = {
    arduino_uno: 1, arduino_nano: 1, esp32_s3: 1, stm32_blue: 1, attiny85: 1,
    hc_sr04: 1, mpu6050: 1, dht22: 1, oled_ssd1306: 1, buzzer_5v: 1,
    servo_sg90: 1, l298n: 1, relay_5v: 1
  };
  var CAT_COLORS = {
    MCU: '#4aa8e8', Wire: '#e0b35a', Passive: '#c49a6c', Semi: '#a58be0',
    Sensor: '#55c9a0', Power: '#e0736a', Other: '#8a97a9'
  };
  var FALLBACK_MANIFEST = FALLBACK_RAW.map(function (line, idx) {
    var f = line.split('|');
    var id = f[0];
    var rec = {
      index: idx + 1, id: id, name: f[1], cat: f[2], shape: f[3], color: f[4],
      v: +f[5], ma: +f[6], pinNames: f[7].split(','),
      glb: id + '/' + id + '.glb',
      pins: id + '/pins.json',
      starter: id + '/' + id + (INO_STARTERS[id] ? '_starter.ino' : '_spec.md'),
      fallback: true
    };
    if (id === 'flex_wire_arc') rec.spline_arc = 'flex_wire_arc/spline_arc.json';
    return rec;
  });
  var FALLBACK_BY_ID = {};
  FALLBACK_MANIFEST.forEach(function (m) { FALLBACK_BY_ID[m.id] = m; });

  /* =====================================================================
   * 2. Network helpers (manifest first, then per-part on-demand streams)
   * ===================================================================== */
  function fetchWithTimeout(url, opts, timeoutMs) {
    opts = opts || {};
    if (typeof AbortController === 'undefined') return fetch(url, opts);
    var ctl = new AbortController();
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, timeoutMs || 20000);
    opts.signal = ctl.signal;
    return fetch(url, opts).then(function (r) {
      clearTimeout(timer);
      return r;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }
  function fetchJSON(url) {
    return fetchWithTimeout(url, { cache: 'no-cache' }, 15000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function fetchBuffer(url) {
    return fetchWithTimeout(url, {}, 25000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    });
  }
  function fetchText(url) {
    return fetchWithTimeout(url, { cache: 'no-cache' }, 15000).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
  }

  /* =====================================================================
   * 3. Geometry builder + GLB 2.0 parser (streams straight into GPU buffers)
   * ===================================================================== */
  function GeoBuilder() { this.v = []; this.i = []; this.n = 0; }
  GeoBuilder.prototype.box = function (cx, cy, cz, w, h, d, color) {
    var c = typeof color === 'string' ? hexToRgb(color) : color;
    var hx = w / 2, hy = h / 2, hz = d / 2;
    var faces = [
      { n: [1, 0, 0], p: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
      { n: [-1, 0, 0], p: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
      { n: [0, 1, 0], p: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
      { n: [0, -1, 0], p: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
      { n: [0, 0, 1], p: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
      { n: [0, 0, -1], p: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] }
    ];
    for (var f = 0; f < 6; f++) {
      var face = faces[f], base = this.n;
      for (var k = 0; k < 4; k++) {
        var p = face.p[k];
        this.v.push(cx + p[0], cy + p[1], cz + p[2], face.n[0], face.n[1], face.n[2], c[0], c[1], c[2]);
        this.n++;
      }
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  GeoBuilder.prototype.primitive = function () {
    return {
      interleaved: new Float32Array(this.v),
      indices: new Uint16Array(this.i),
      indexType: 5123,
      vertexCount: this.n,
      indexCount: this.i.length
    };
  };

  function uploadPrimitive(gl, src) {
    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, src.interleaved, gl.STATIC_DRAW);
    var ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, src.indices, gl.STATIC_DRAW);
    var out = {
      vbo: vbo, ibo: ibo,
      indexType: src.indexType || 5123,
      indexCount: src.indices.length,
      vertexCount: src.vertexCount,
      bytes: src.interleaved.byteLength + src.indices.byteLength,
      // CPU-side typed arrays are released immediately after upload.
      interleaved: null, indices: null, positions: null, normals: null, colors: null
    };
    src.interleaved = null;
    src.indices = null;
    return out;
  }
  function disposePrimitive(gl, p) {
    if (!p) return;
    if (p.vbo) { try { gl.deleteBuffer(p.vbo); } catch (e) {} p.vbo = null; }
    if (p.ibo) { try { gl.deleteBuffer(p.ibo); } catch (e) {} p.ibo = null; }
    p.interleaved = null; p.indices = null;
    p.positions = null; p.normals = null; p.colors = null;
  }

  var COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  var M4_ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  function m4Mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function m4Node(n) {
    if (n.matrix && n.matrix.length === 16) return n.matrix.slice();
    var t = n.translation || [0, 0, 0];
    var q = n.rotation || [0, 0, 0, 1];
    var s = n.scale || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var x2 = x + x, y2 = y + y, z2 = z + z;
    var xx = x * x2, xy = x * y2, xz = x * z2;
    var yy = y * y2, yz = y * z2, zz = z * z2;
    var wx = w * x2, wy = w * y2, wz = w * z2;
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }

  function readAccessorFloats(dv, json, binOffset, accIndex, compsOut) {
    var a = json.accessors[accIndex];
    if (!a) throw new Error('Missing accessor ' + accIndex);
    var bv = json.bufferViews[a.bufferView];
    var ct = a.componentType, nc = NCOMP[a.type] || 1, norm = !!a.normalized;
    var cs = COMP[ct];
    if (!cs) throw new Error('Unsupported accessor componentType ' + ct);
    var stride = bv.byteStride || nc * cs;
    var base = binOffset + (bv.byteOffset || 0) + (a.byteOffset || 0);
    var out = new Float32Array(a.count * compsOut);
    for (var i = 0; i < a.count; i++) {
      var off = base + i * stride;
      for (var c = 0; c < compsOut && c < nc; c++) {
        var val;
        if (ct === 5126) val = dv.getFloat32(off + c * 4, true);
        else if (ct === 5121) { val = dv.getUint8(off + c); if (norm) val /= 255; }
        else if (ct === 5123) { val = dv.getUint16(off + c * 2, true); if (norm) val /= 65535; }
        else if (ct === 5120) { val = dv.getInt8(off + c); if (norm) val = Math.max(val / 127, -1); }
        else if (ct === 5122) { val = dv.getInt16(off + c * 2, true); if (norm) val = Math.max(val / 32767, -1); }
        else val = dv.getUint32(off + c * 4, true);
        out[i * compsOut + c] = val;
      }
    }
    return out;
  }
  function readIndices(dv, json, binOffset, accIndex) {
    var a = json.accessors[accIndex], bv = json.bufferViews[a.bufferView];
    var cs = COMP[a.componentType] || 2;
    var stride = bv.byteStride || cs;
    var base = binOffset + (bv.byteOffset || 0) + (a.byteOffset || 0);
    var out = a.componentType === 5125 ? new Uint32Array(a.count) : new Uint16Array(a.count);
    for (var i = 0; i < a.count; i++) {
      var off = base + i * stride;
      out[i] = a.componentType === 5125 ? dv.getUint32(off, true)
        : (a.componentType === 5121 ? dv.getUint8(off) : dv.getUint16(off, true));
    }
    return { data: out, type: a.componentType === 5125 ? 5125 : 5123 };
  }

  function parseGLB(buffer) {
    var dv = new DataView(buffer);
    if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) throw new Error('Not a GLB file');
    if (dv.getUint32(4, true) !== 2) throw new Error('Unsupported glTF version');
    var total = Math.min(dv.getUint32(8, true), buffer.byteLength);
    var off = 12, json = null, binOffset = 0;
    while (off + 8 <= total) {
      var clen = dv.getUint32(off, true), ctype = dv.getUint32(off + 4, true), cstart = off + 8;
      if (cstart + clen > buffer.byteLength) throw new Error('Truncated GLB chunk');
      if (ctype === 0x4E4F534A) {
        json = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(buffer, cstart, clen)));
      } else if (ctype === 0x004E4942) {
        binOffset = cstart;
      }
      off = cstart + clen;
    }
    if (!json) throw new Error('GLB JSON chunk missing');
    if (!binOffset) throw new Error('GLB BIN chunk missing');

    var prims = [];
    var minB = [Infinity, Infinity, Infinity], maxB = [-Infinity, -Infinity, -Infinity];

    function addPrimitive(prim, world) {
      if ((prim.mode !== undefined && prim.mode !== 4) || !prim.attributes || prim.attributes.POSITION === undefined) return;
      var pos = readAccessorFloats(dv, json, binOffset, prim.attributes.POSITION, 3);
      var vc = pos.length / 3;
      var nrm = prim.attributes.NORMAL !== undefined
        ? readAccessorFloats(dv, json, binOffset, prim.attributes.NORMAL, 3)
        : null;
      var col = prim.attributes.COLOR_0 !== undefined
        ? readAccessorFloats(dv, json, binOffset, prim.attributes.COLOR_0, 3)
        : null;
      var mat = prim.material !== undefined && json.materials ? json.materials[prim.material] : null;
      var baseCol = mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorFactor
        ? mat.pbrMetallicRoughness.baseColorFactor : [0.78, 0.8, 0.84];
      var idxInfo = prim.indices !== undefined
        ? readIndices(dv, json, binOffset, prim.indices)
        : null;
      var indices, indexType;
      if (idxInfo) {
        indices = idxInfo.data;
        indexType = idxInfo.type;
      } else {
        indexType = vc > 65535 ? 5125 : 5123;
        indices = indexType === 5125 ? new Uint32Array(vc) : new Uint16Array(vc);
        for (var q = 0; q < vc; q++) indices[q] = q;
      }
      var data = new Float32Array(vc * 9);
      var m = world;
      for (var i = 0; i < vc; i++) {
        var px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
        var wx = (m[0] * px + m[4] * py + m[8] * pz + m[12]) * S;
        var wy = (m[1] * px + m[5] * py + m[9] * pz + m[13]) * S;
        var wz = (m[2] * px + m[6] * py + m[10] * pz + m[14]) * S;
        if (wx < minB[0]) minB[0] = wx; if (wx > maxB[0]) maxB[0] = wx;
        if (wy < minB[1]) minB[1] = wy; if (wy > maxB[1]) maxB[1] = wy;
        if (wz < minB[2]) minB[2] = wz; if (wz > maxB[2]) maxB[2] = wz;
        var nx, ny, nz;
        if (nrm) {
          var ax = nrm[i * 3], ay = nrm[i * 3 + 1], az = nrm[i * 3 + 2];
          nx = m[0] * ax + m[4] * ay + m[8] * az;
          ny = m[1] * ax + m[5] * ay + m[9] * az;
          nz = m[2] * ax + m[6] * ay + m[10] * az;
          var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
        } else { nx = 0; ny = 1; nz = 0; }
        var r = col ? col[i * 3] : baseCol[0];
        var g = col ? col[i * 3 + 1] : baseCol[1];
        var b = col ? col[i * 3 + 2] : baseCol[2];
        var o = i * 9;
        data[o] = wx; data[o + 1] = wy; data[o + 2] = wz;
        data[o + 3] = nx; data[o + 4] = ny; data[o + 5] = nz;
        data[o + 6] = clamp(r, 0, 1); data[o + 7] = clamp(g, 0, 1); data[o + 8] = clamp(b, 0, 1);
      }
      prims.push({ interleaved: data, indices: indices, indexType: indexType, vertexCount: vc, indexCount: indices.length });
    }

    function addMesh(mesh, world) {
      if (!mesh || !mesh.primitives) return;
      for (var i = 0; i < mesh.primitives.length; i++) addPrimitive(mesh.primitives[i], world);
    }
    var nodes = json.nodes || [];
    function visit(nodeIdx, parentM) {
      var n = nodes[nodeIdx];
      if (!n) return;
      var m = m4Mul(parentM, m4Node(n));
      if (n.mesh !== undefined && json.meshes) addMesh(json.meshes[n.mesh], m);
      if (n.children) for (var c = 0; c < n.children.length; c++) visit(n.children[c], m);
    }
    var scene = json.scenes && json.scenes[json.scene || 0];
    if (scene && scene.nodes && scene.nodes.length) {
      for (var r = 0; r < scene.nodes.length; r++) visit(scene.nodes[r], M4_ID);
    } else if (json.meshes) {
      for (var mi = 0; mi < json.meshes.length; mi++) addMesh(json.meshes[mi], M4_ID);
    }
    if (!prims.length) throw new Error('GLB has no triangle primitives');
    if (!isFinite(minB[0])) { minB = [-0.5, 0, -0.5]; maxB = [0.5, 0.5, 0.5]; }
    return { primitives: prims, bounds: { min: minB, max: maxB } };
  }

  /* =====================================================================
   * 4. AssetGC — Java-style refcounted GPU pool (cap + TTL/LRU + sweep)
   *    window.benchGC is this instance so Android can call sweep(true).
   * ===================================================================== */
  function AssetGC(gl, opts) {
    opts = opts || {};
    this.gl = gl;
    this.capBytes = opts.capBytes || GC_CAP;
    this.ttlMs = opts.ttlMs || GC_TTL;
    this.pool = new Map();
    this.bytes = 0;
    this.evictions = 0;
    this.sweeps = 0;
    this.hits = 0;
    this.misses = 0;
    this.suspended = false;
    this.onChange = opts.onChange || function () {};
    this.onLog = opts.onLog || function () {};
    this.onNeedLoad = opts.onNeedLoad || function () {};
  }
  AssetGC.prototype.ensure = function (meta, source) {
    var key = ((source && source.base) || '') + '::' + meta.id;
    var entry = this.pool.get(key);
    if (entry) { this.hits++; return entry; }
    this.misses++;
    entry = {
      key: key, id: meta.id, meta: meta, source: source || {},
      refCount: 0, state: 'idle', placeholder: false,
      primitives: [], bounds: null, vertexCount: 0, triCount: 0,
      bytes: 0, lastUsed: nowMs(), loadedAt: 0, loadToken: 0, error: null
    };
    this.pool.set(key, entry);
    return entry;
  };
  AssetGC.prototype.acquire = function (meta, source) {
    var entry = this.ensure(meta, source);
    entry.refCount++;
    entry.lastUsed = nowMs();
    if (this.bytes > this.capBytes) this._evictToCap('lru');
    this.onChange();
    return entry;
  };
  AssetGC.prototype.release = function (entry) {
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    entry.lastUsed = nowMs();
    if (entry.refCount === 0 && this.bytes > this.capBytes) this._evictToCap('lru');
    this.onChange();
  };
  AssetGC.prototype.touch = function (entry) {
    if (entry) entry.lastUsed = nowMs();
  };
  AssetGC.prototype._disposeEntryBuffers = function (entry) {
    var gl = this.gl;
    if (entry.primitives && entry.primitives.length) {
      for (var i = 0; i < entry.primitives.length; i++) {
        var p = entry.primitives[i];
        if (p.vbo) { try { gl.deleteBuffer(p.vbo); } catch (e) {} p.vbo = null; }
        if (p.ibo) { try { gl.deleteBuffer(p.ibo); } catch (e) {} p.ibo = null; }
        // Explicitly null every typed-array reference so the JS heap can reclaim it.
        p.interleaved = null;
        p.positions = null;
        p.normals = null;
        p.colors = null;
        p.indices = null;
        p.data = null;
      }
    }
    entry.primitives = [];
    entry.cpuData = null;
    entry.data = null;
    if (entry.bytes) {
      this.bytes -= entry.bytes;
      if (this.bytes < 0) this.bytes = 0;
      entry.bytes = 0;
    }
  };
  AssetGC.prototype.drop = function (entry, reason) {
    if (!entry || entry.state === 'dropped') return;
    var b = entry.bytes;
    this._disposeEntryBuffers(entry);
    entry.loadToken++;
    entry.state = 'dropped';
    this.pool.delete(entry.key);
    this.evictions++;
    if (this.onLog) {
      this.onLog('GC evict (' + reason + ') ' + entry.id + (b ? ' · freed ' + kb(b) + ' KB' : ''));
    }
    this.onChange();
  };
  AssetGC.prototype.upload = function (entry, parsed) {
    this._disposeEntryBuffers(entry);
    var gl = this.gl, prims = [], bytes = 0, verts = 0, tris = 0;
    for (var i = 0; i < parsed.primitives.length; i++) {
      var p = uploadPrimitive(gl, parsed.primitives[i]);
      bytes += p.bytes;
      verts += p.vertexCount;
      tris += p.indexCount / 3;
      prims.push(p);
    }
    entry.primitives = prims;
    entry.bytes = bytes;
    entry.bounds = parsed.bounds;
    entry.vertexCount = verts;
    entry.triCount = Math.round(tris);
    entry.state = 'ready';
    entry.loadedAt = nowMs();
    entry.lastUsed = entry.loadedAt;
    entry.error = null;
    entry.cpuData = null;
    entry.data = null;
    this.bytes += bytes;
    this.onChange();
    return entry;
  };
  AssetGC.prototype._evictToCap = function (reason) {
    var freed = 0, freedBytes = 0;
    if (this.bytes <= this.capBytes) return { freed: 0, bytes: 0 };
    var list = [];
    this.pool.forEach(function (e) { if (e.refCount === 0 && e.bytes > 0) list.push(e); });
    list.sort(function (a, b) { return a.lastUsed - b.lastUsed; }); // LRU first
    for (var i = 0; i < list.length && this.bytes > this.capBytes; i++) {
      var b = list[i].bytes;
      this.drop(list[i], reason);
      freed++;
      freedBytes += b;
    }
    return { freed: freed, bytes: freedBytes };
  };
  AssetGC.prototype.sweep = function (force) {
    var me = this, now = nowMs(), victims = [];
    this.pool.forEach(function (e) {
      if (e.refCount === 0 && (force || (now - e.lastUsed) > me.ttlMs)) victims.push(e);
    });
    victims.sort(function (a, b) { return a.lastUsed - b.lastUsed; });
    var freed = 0, freedBytes = 0;
    for (var i = 0; i < victims.length; i++) {
      var b = victims[i].bytes;
      me.drop(victims[i], force ? 'sweep' : 'ttl');
      freed++;
      freedBytes += b;
    }
    if (this.bytes > this.capBytes) {
      var ex = this._evictToCap('lru');
      freed += ex.freed;
      freedBytes += ex.bytes;
    }
    this.sweeps++;
    this.onChange();
    return { freed: freed, bytes: freedBytes };
  };
  AssetGC.prototype.suspend = function () {
    var me = this, freed = 0, freedBytes = 0, dropped = 0;
    this.suspended = true;
    Array.from(this.pool.values()).forEach(function (e) {
      e.loadToken++; // cancel any in-flight stream for this entry
      var b = e.bytes;
      if (e.refCount === 0) {
        me.drop(e, 'suspend');
        dropped++;
        freedBytes += b;
        return;
      }
      me._disposeEntryBuffers(e);
      e.state = 'suspended';
      if (b > 0) freed++;
      freedBytes += b;
    });
    this.sweeps++;
    this.onChange();
    if (this.onLog) {
      this.onLog('GC suspend: ' + freed + ' GPU buffers freed, ' + dropped + ' unreferenced dropped · ' + kb(freedBytes) + ' KB reclaimed');
    }
    return { freed: freed + dropped, bytes: freedBytes };
  };
  AssetGC.prototype.resume = function () {
    this.suspended = false;
    var me = this, pending = 0;
    Array.from(this.pool.values()).forEach(function (e) {
      if (e.refCount > 0 && (e.state === 'suspended' || e.state === 'idle' || e.state === 'failed')) {
        pending++;
        me.onNeedLoad(e);
      }
    });
    this.onChange();
    return pending;
  };
  AssetGC.prototype.releaseAll = function () {
    var now = nowMs();
    this.pool.forEach(function (e) { e.refCount = 0; e.lastUsed = now; });
    this.onChange();
  };
  AssetGC.prototype.contextLost = function () {
    var me = this;
    this.pool.forEach(function (e) {
      e.loadToken++;
      if (e.refCount === 0) { me.pool.delete(e.key); return; }
      e.primitives = [];
      e.bytes = 0;
      e.state = 'suspended';
    });
    this.bytes = 0;
    this.onChange();
  };
  AssetGC.prototype.stats = function () {
    var entries = 0, refs = 0, loading = 0, ready = 0;
    this.pool.forEach(function (e) {
      entries++;
      refs += e.refCount;
      if (e.state === 'loading') loading++;
      if (e.state === 'ready') ready++;
    });
    return {
      entries: entries, refs: refs, loading: loading, ready: ready,
      bytes: this.bytes, cap: this.capBytes, evictions: this.evictions,
      sweeps: this.sweeps, hits: this.hits, misses: this.misses,
      suspended: this.suspended
    };
  };

  /* =====================================================================
   * 5. Runtime-generated fallback geometry + static floor (no bundled meshes)
   * ===================================================================== */
  function buildPlaceholder(meta) {
    var base = hexToRgb(meta.color || '#8a97a9');
    var dark = [base[0] * 0.42, base[1] * 0.42, base[2] * 0.42];
    var gb = new GeoBuilder();
    gb.box(0, 0.18, 0, 1.2, 0.34, 0.66, base);
    gb.box(0, 0.41, -0.02, 0.42, 0.12, 0.36, '#1b2028');
    gb.box(0, 0.385, 0.28, 1.02, 0.05, 0.06, '#c9a574');
    gb.box(0, 0.385, -0.28, 1.02, 0.05, 0.06, '#c9a574');
    gb.box(-0.42, 0.36, 0, 0.08, 0.03, 0.5, dark);
    return {
      primitives: [gb.primitive()],
      bounds: { min: [-0.6, 0, -0.33], max: [0.6, 0.47, 0.33] }
    };
  }
  function buildFloorPrimitive() {
    var gb = new GeoBuilder();
    gb.box(0, -0.10, 2.0, 16.8, 0.16, 12.9, '#18202b');
    var lineA = '#29374a', lineB = '#34485f';
    for (var x = -8; x <= 8.001; x += 0.5) {
      var major = Math.abs(x % 2) < 0.01;
      gb.box(x, -0.006, 2.0, major ? 0.024 : 0.012, 0.012, 12.6, major ? lineB : lineA);
    }
    for (var z = -4; z <= 8.001; z += 0.5) {
      var majorZ = Math.abs(z % 2) < 0.01;
      gb.box(0, -0.005, z, 16.4, 0.010, majorZ ? 0.024 : 0.012, majorZ ? lineB : lineA);
    }
    return gb.primitive();
  }
  function buildPinCubePrimitive() {
    var gb = new GeoBuilder();
    gb.box(0, 0, 0, 1, 1, 1, '#7fd3de');
    return gb.primitive();
  }

  /* =====================================================================
   * 6. WebGL bootstrap + matrix helpers
   * ===================================================================== */
  var cv = $('gl');
  var gl = cv.getContext('webgl', { antialias: true, alpha: false, depth: true, powerPreference: 'low-power' }) ||
           cv.getContext('experimental-webgl');
  if (!gl) {
    $('hint').textContent = 'WebGL is unavailable on this device.';
    return;
  }

  var manifest = FALLBACK_MANIFEST.slice();
  var remoteManifest = false;
  var baseUrl = normalizeBase($('repo').value || DEFAULT_BASE);
  var parts = [];
  var wires = [];
  var selPart = null;
  var selWire = null;
  var selPin = null;          // { part, pinIndex }
  var wireMode = false;
  var wireFrom = null;        // { part, pinIndex, world, label }
  var uidSeq = 0;
  var wireSeq = 0;
  var dirty = true;
  var glLost = false;
  var starterCache = {};
  var pinsCache = {};
  var arcDom = null;
  var lastRenderAt = 0;
  var lastFrameAt = 0;
  var fpsAvg = 30;
  var hintFaded = false;

  var cam = {
    yaw: 0.46, pitch: 0.72, dist: 12.5, baseDist: 12.5,
    target: [0, 0.42, 1.95],
    eye: [0, 0, 0], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1]
  };
  var mainVP = null;
  var paneMain = { w: 1, h: 1 };

  var GC = new AssetGC(gl, {
    capBytes: GC_CAP,
    ttlMs: GC_TTL,
    onChange: function () { updateGCUI(); },
    onLog: function (msg) { serial(msg); },
    onNeedLoad: function (entry) { loadEntry(entry); }
  });
  window.benchGC = GC;
  window.AssetGC = AssetGC;

  var VS_SRC = [
    'attribute vec3 aPos;',
    'attribute vec3 aNormal;',
    'attribute vec3 aColor;',
    'uniform mat4 uMVP;',
    'uniform vec3 uOffset;',
    'uniform vec3 uScale;',
    'uniform float uHighlight;',
    'varying vec3 vColor;',
    'varying float vShade;',
    'void main() {',
    '  vec3 n = normalize(aNormal);',
    '  vec3 l1 = normalize(vec3(0.45, 0.85, 0.55));',
    '  vec3 l2 = normalize(vec3(-0.60, 0.35, -0.50));',
    '  float d = 0.40 + 0.56 * max(dot(n, l1), 0.0) + 0.14 * max(dot(n, l2), 0.0);',
    '  vShade = d;',
    '  vColor = aColor + vec3(0.10, 0.17, 0.19) * uHighlight;',
    '  gl_Position = uMVP * vec4(aPos * uScale + uOffset, 1.0);',
    '}'
  ].join('\n');
  var FS_SRC = [
    'precision mediump float;',
    'varying vec3 vColor;',
    'varying float vShade;',
    'void main() {',
    '  vec3 c = clamp(vColor * vShade, 0.0, 1.0);',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  var shaderProg = null;
  var A = { pos: -1, nrm: -1, col: -1 };
  var U = {};
  var staticFloor = null;
  var pinCube = null;

  function compileShader(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }
  function initGLResources() {
    var vs = compileShader(gl.VERTEX_SHADER, VS_SRC);
    var fs = compileShader(gl.FRAGMENT_SHADER, FS_SRC);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link failed: ' + gl.getProgramInfoLog(prog));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    shaderProg = prog;
    A.pos = gl.getAttribLocation(prog, 'aPos');
    A.nrm = gl.getAttribLocation(prog, 'aNormal');
    A.col = gl.getAttribLocation(prog, 'aColor');
    U.mvp = gl.getUniformLocation(prog, 'uMVP');
    U.offset = gl.getUniformLocation(prog, 'uOffset');
    U.scale = gl.getUniformLocation(prog, 'uScale');
    U.highlight = gl.getUniformLocation(prog, 'uHighlight');
    gl.useProgram(prog);
    gl.enableVertexAttribArray(A.pos);
    gl.enableVertexAttribArray(A.nrm);
    gl.enableVertexAttribArray(A.col);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.getExtension('OES_element_index_uint');
    if (staticFloor) disposePrimitive(gl, staticFloor);
    if (pinCube) disposePrimitive(gl, pinCube);
    staticFloor = uploadPrimitive(gl, buildFloorPrimitive());
    pinCube = uploadPrimitive(gl, buildPinCubePrimitive());
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  /* ---- column-major mat4 helpers (WebGL layout) ---- */
  function m4Perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }
  function m4Ortho(l, r, b, t, n, f) {
    var lr = 1 / (l - r), bt = 1 / (b - t), nf = 1 / (n - f);
    return new Float32Array([
      -2 * lr, 0, 0, 0,
      0, -2 * bt, 0, 0,
      0, 0, 2 * nf, 0,
      (l + r) * lr, (t + b) * bt, (f + n) * nf, 1
    ]);
  }
  function m4LookAt(eye, center, up) {
    var zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    var zl = Math.sqrt(zx * zx + zy * zy + zz * zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }
  function m4MulF(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function projectPoint(mvp, p, w, h) {
    var x = mvp[0] * p[0] + mvp[4] * p[1] + mvp[8] * p[2] + mvp[12];
    var y = mvp[1] * p[0] + mvp[5] * p[1] + mvp[9] * p[2] + mvp[13];
    var z = mvp[2] * p[0] + mvp[6] * p[1] + mvp[10] * p[2] + mvp[14];
    var w4 = mvp[3] * p[0] + mvp[7] * p[1] + mvp[11] * p[2] + mvp[15];
    if (w4 <= 0.0001) return null;
    return {
      x: (x / w4 * 0.5 + 0.5) * w,
      y: (0.5 - y / w4 * 0.5) * h,
      z: z / w4
    };
  }
  function updateCameraBasis() {
    var cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    cam.eye[0] = cam.target[0] + cam.dist * cp * Math.sin(cam.yaw);
    cam.eye[1] = cam.target[1] + cam.dist * sp;
    cam.eye[2] = cam.target[2] + cam.dist * cp * Math.cos(cam.yaw);
    var fx = cam.target[0] - cam.eye[0], fy = cam.target[1] - cam.eye[1], fz = cam.target[2] - cam.eye[2];
    var fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    cam.fwd = [fx, fy, fz];
    // right = normalize(cross(fwd, worldUp)) = normalize((-fz, 0, fx))
    var rx = -fz, rz = fx;
    var rl = Math.sqrt(rx * rx + rz * rz) || 1;
    rx /= rl; rz /= rl;
    cam.right = [rx, 0, rz];
    // up = cross(right, fwd)
    cam.up = [
      cam.right[1] * fz - cam.right[2] * fy,
      cam.right[2] * fx - cam.right[0] * fz,
      cam.right[0] * fy - cam.right[1] * fx
    ];
  }

  /* =====================================================================
   * 7. Manifest + on-demand streaming (GLB, pins, starter, spline_arc)
   * ===================================================================== */
  function setStream(text, cls) {
    var el = $('streamState');
    if (!el) return;
    el.textContent = text;
    el.className = 'stream-state' + (cls ? ' ' + cls : '');
  }
  function resolvePath(base, p) {
    if (!p) return '';
    return /^https?:\/\//i.test(p) ? p : base + p;
  }
  function sourceFor(meta, base) {
    var b = normalizeBase(base || baseUrl);
    return {
      base: b,
      glbUrl: resolvePath(b, meta.glb || (meta.id + '/' + meta.id + '.glb')),
      pinsUrl: resolvePath(b, meta.pins || (meta.id + '/pins.json')),
      starterUrl: resolvePath(b, meta.starter || ''),
      splineUrl: resolvePath(b, meta.spline_arc || '')
    };
  }
  function mergeManifest(list) {
    var byId = {};
    list.forEach(function (r) { if (r && r.id) byId[r.id] = r; });
    var out = FALLBACK_MANIFEST.map(function (f) {
      var r = byId[f.id];
      if (!r) return f;
      var m = {};
      for (var k in f) m[k] = f[k];
      for (var k2 in r) {
        if (r[k2] !== undefined && r[k2] !== null) m[k2] = r[k2];
      }
      return m;
    });
    var known = {};
    FALLBACK_MANIFEST.forEach(function (f) { known[f.id] = true; });
    list.forEach(function (r) {
      if (!r || !r.id || known[r.id]) return;
      out.push({
        index: out.length + 1, id: r.id, name: r.name || r.id, cat: r.cat || 'Other',
        shape: r.shape || 'o', color: r.color || '#8a97a9', v: +(r.v || 0), ma: +(r.ma || 0),
        pinNames: r.pinNames || ['1', '2'],
        glb: r.glb || (r.id + '/' + r.id + '.glb'),
        pins: r.pins || (r.id + '/pins.json'),
        starter: r.starter || '', spline_arc: r.spline_arc || ''
      });
    });
    return out;
  }
  function loadRepo(raw, silent) {
    var base = normalizeBase(raw);
    $('repo').value = base;
    setStream('loading manifest…', '');
    return fetchJSON(base + 'manifest.json').then(function (j) {
      var list = j && (j.components || j);
      if (!Array.isArray(list)) throw new Error('manifest.json has no components[]');
      baseUrl = base;
      manifest = mergeManifest(list);
      remoteManifest = true;
      setStream('manifest · ' + manifest.length + ' parts · on-demand streaming', 'ok');
      serial('Manifest loaded: ' + base + 'manifest.json (' + list.length + ' remote entries, ' + manifest.length + ' merged)');
      $('libMeta').textContent = manifest.length + ' parts · remote manifest · zero bundled meshes';
      renderCats();
      renderLibrary();
      if (!silent) toast('Manifest loaded · ' + manifest.length + ' parts');
      dirty = true;
      return manifest;
    }).catch(function (err) {
      remoteManifest = false;
      baseUrl = base;
      manifest = FALLBACK_MANIFEST.slice();
      setStream('built-in fallback manifest · ' + (err.message || err), 'err');
      serial('Manifest fetch failed (' + (err.message || err) + ') — using built-in FALLBACK_MANIFEST; failed GLB streams use runtime placeholders.');
      $('libMeta').textContent = manifest.length + ' parts · built-in fallback · zero bundled meshes';
      renderCats();
      renderLibrary();
      if (!silent) toast('Manifest fetch failed · using built-in fallback');
      return manifest;
    });
  }

  function normalizePin(p, idx) {
    return {
      name: String(p && p.name !== undefined ? p.name : ('pin' + (idx + 1))),
      role: String(p && p.role ? p.role : ''),
      x: +(p && p.x) || 0, y: +(p && p.y) || 0, z: +(p && p.z) || 0
    };
  }
  function synthPins(meta) {
    var names = meta.pinNames && meta.pinNames.length ? meta.pinNames : ['1', '2'];
    var n = names.length;
    var step = Math.min(5.08, 54 / Math.max(1, n));
    return names.map(function (name, i) {
      return {
        name: name, role: 'fallback pin (pins.json unavailable)',
        x: (i - (n - 1) / 2) * step, y: 20.5, z: 14
      };
    });
  }
  function loadPinsFor(part) {
    var src = part.source;
    if (!src.pinsUrl) {
      part.pins = synthPins(part.meta);
      part.pinsLoaded = true;
      return Promise.resolve(part.pins);
    }
    var key = src.pinsUrl;
    var p = pinsCache[key];
    if (!p) {
      p = fetchJSON(src.pinsUrl).then(function (j) {
        var arr = j && Array.isArray(j.pins) ? j.pins : null;
        if (!arr || !arr.length) throw new Error('no pins[]');
        return {
          pins: arr.map(normalizePin),
          board: j.board || '',
          notes: j.notes || '',
          pitch: j.pitch_mm || 2.54
        };
      });
      pinsCache[key] = p;
    }
    return p.then(function (info) {
      if (part.removed) return part.pins;
      part.pins = info.pins;
      part.pinsInfo = info;
      part.pinsLoaded = true;
      syncPinRefs(part);
      serial('pins ' + part.meta.id + ': ' + info.pins.length + ' pins' + (info.board ? ' · ' + info.board : ''));
      if (selPart === part) updateInspector();
      dirty = true;
      return info.pins;
    }).catch(function (err) {
      pinsCache[key] = null;
      if (part.removed) return part.pins;
      part.pins = synthPins(part.meta);
      part.pinsLoaded = true;
      syncPinRefs(part);
      serial('pins.json failed for ' + part.meta.id + ' (' + (err.message || err) + ') — using manifest pin names.');
      if (selPart === part) updateInspector();
      dirty = true;
      return part.pins;
    });
  }
  function streamStarter(part) {
    if (!part || part.starterState === 'loading' || part.starterState === 'done') return;
    var url = part.source.starterUrl;
    if (!url) { part.starterState = 'done'; return; }
    part.starterState = 'loading';
    var cached = starterCache[url];
    var p = (cached && cached.text !== undefined) ? Promise.resolve(cached.text) : fetchText(url).then(function (txt) {
      starterCache[url] = { text: txt };
      return txt;
    });
    p.then(function (txt) {
      part.starterText = txt;
      part.starterState = 'done';
      if (selPart === part) refreshCode();
    }).catch(function () {
      starterCache[url] = null;
      part.starterState = 'failed';
    });
  }
  function streamSplineArc(part, wire) {
    var url = part.source.splineUrl;
    if (!url) { wire.specState = 'none'; return; }
    wire.specState = 'loading';
    fetchJSON(url).then(function (j) {
      if (wire.removed || part.removed) return;
      if (wire.userEdited) { wire.specState = 'none'; return; }
      applySplineArc(wire, j, part);
      wire.specState = 'loaded';
      serial('spline_arc.json applied to ' + part.meta.id + ' · sag ' + wire.sag.toFixed(1) + ' mm · Bezier 16 steps');
      rebuildWireTube(wire);
      if (selWire === wire) updateInspector();
      dirty = true;
    }).catch(function (err) {
      wire.specState = 'none';
      serial('spline_arc.json failed (' + (err.message || err) + ') — using default 3ds Max-style handles.');
      if (selWire === wire) updateInspector();
    });
  }

  function loadEntry(entry) {
    if (!entry || entry.state === 'dropped') return Promise.resolve(entry);
    if (entry.state === 'loading' && entry._promise) return entry._promise;
    if (entry.state === 'ready' && entry.primitives.length) return Promise.resolve(entry);
    var token = ++entry.loadToken;
    entry.state = 'loading';
    entry.error = null;
    updateGCUI();
    var src = entry.source || {};
    var glbUrl = src.glbUrl || resolvePath(src.base || baseUrl, entry.meta.glb || (entry.meta.id + '/' + entry.meta.id + '.glb'));
    var p;
    if (entry.placeholder) {
      p = Promise.resolve({ parsed: buildPlaceholder(entry.meta), failed: true });
    } else {
      p = fetchBuffer(glbUrl).then(function (buf) {
        return { parsed: parseGLB(buf), failed: false };
      }).catch(function (err) {
        entry.placeholder = true;
        entry.error = err && err.message ? err.message : String(err);
        serial('GLB stream failed for ' + entry.id + ' (' + entry.error + ') — using runtime placeholder.');
        return { parsed: buildPlaceholder(entry.meta), failed: true };
      });
    }
    entry._promise = p.then(function (res) {
      entry._promise = null;
      if (entry.loadToken !== token || entry.state === 'dropped' || GC.pool.get(entry.key) !== entry || entry.refCount <= 0) {
        return entry;
      }
      GC.upload(entry, res.parsed);
      serial((res.failed ? 'placeholder ' : 'streamed ') + entry.id + ': ' + entry.vertexCount + ' verts, ' + entry.triCount + ' tris, ' + kb(entry.bytes) + ' KB GPU');
      onEntryReady(entry);
      return entry;
    });
    return entry._promise;
  }
  function onEntryReady(entry) {
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].entry === entry) {
        parts[i].placeholder = entry.placeholder;
        parts[i].loading = false;
      }
    }
    if (selPart && selPart.entry === entry) updateInspector();
    dirty = true;
  }

  /* =====================================================================
   * 8. Wires: 3ds Max-style Bezier arc / sag / control handles + tube mesh
   * ===================================================================== */
  var ARC_STEPS = 16;                 // 3ds Max-style interpolation steps per segment
  var ARC_RADIAL = 6;
  var WIRE_RADIUS = 0.022;            // world units (~1.1 mm; spec 0.6 mm thickened for phone screens)

  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vLen(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function vNorm(a) {
    var l = vLen(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function vCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }
  function cubicPoint(p0, p1, p2, p3, t) {
    var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
      a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]
    ];
  }
  function makeDefaultHandles(w) {
    var v1 = vSub(w.mid, w.start), v2 = vSub(w.end, w.mid);
    var t = w.tension;
    var d1 = vScale(v1, t), d2 = vScale(v2, t);
    w.handles = {
      startIn: vScale(d1, -1), startOut: d1,
      midIn: vScale(v1, -t), midOut: d2,
      endIn: vScale(v2, -t), endOut: vScale(d2, -1)
    };
  }
  function applyArcParams(w) {
    var a = w.start, b = w.end;
    var my = Math.min(a[1], b[1]) - w.sag * S + w.lift * S;
    my = clamp(my, 0.035, 12);
    w.mid = [(a[0] + b[0]) / 2, my, (a[2] + b[2]) / 2];
    makeDefaultHandles(w);
    w.dirty = true;
  }
  function applySplineArc(w, j, part) {
    function toWorld(p) { return [part.x + p[0] * S, p[1] * S, part.z + p[2] * S]; }
    if (!j || !j.start || !j.end) return;
    w.start = toWorld(j.start);
    w.mid = toWorld(j.mid || j.arc || [0, 8, 0]);
    w.end = toWorld(j.end);
    w.sag = typeof j.sag === 'number' ? j.sag : 6.0;
    var lift = (w.mid[1] - Math.min(w.start[1], w.end[1])) / S + w.sag;
    w.lift = clamp(lift, 0, 40);
    var style = j['3ds_max_style'] || {};
    var cps = style.control_points;
    var usedSpecHandles = false;
    if (cps && cps.length) {
      var map = {};
      cps.forEach(function (c) {
        var key = c.point === 'arc' ? 'mid' : c.point;
        if (key) map[key] = c;
      });
      if (map.start && map.mid && map.end) {
        var h = {
          startIn: vScale(map.start['in'] || [0, 0, 0], S),
          startOut: vScale(map.start.out || [0, 0, 0], S),
          midIn: vScale(map.mid['in'] || [0, 0, 0], S),
          midOut: vScale(map.mid.out || [0, 0, 0], S),
          endIn: vScale(map.end['in'] || [0, 0, 0], S),
          endOut: vScale(map.end.out || [0, 0, 0], S)
        };
        if (vLen(h.startOut) > 0.001 && vLen(h.midIn) > 0.001 && vLen(h.midOut) > 0.001 && vLen(h.endIn) > 0.001) {
          w.handles = h;
          usedSpecHandles = true;
        }
      }
    }
    if (!usedSpecHandles) makeDefaultHandles(w);
    if (j.tube && j.tube.radius_mm) {
      w.radius = clamp(j.tube.radius_mm * S * 1.6, 0.014, 0.03);
    }
    w.dirty = true;
  }
  function createWire(opts) {
    var w = {
      uid: ++wireSeq,
      color: opts.color || WIRE_COLORS[(wireSeq - 1) % WIRE_COLORS.length],
      start: opts.start.slice(),
      end: opts.end.slice(),
      mid: opts.mid ? opts.mid.slice() : null,
      sag: opts.sag !== undefined ? opts.sag : 6.0,
      lift: opts.lift !== undefined ? opts.lift : 0,
      tension: opts.tension !== undefined ? opts.tension : 0.4,
      handles: null,
      radius: WIRE_RADIUS,
      owner: opts.owner || null,
      a: opts.a || null,
      b: opts.b || null,
      label: opts.label || (opts.owner ? 'Flex arc #' + wireSeq : 'Wire #' + wireSeq),
      specState: opts.specState || 'none',
      userEdited: false,
      removed: false,
      prim: null,
      scratch: null,
      dirty: true
    };
    if (w.mid) makeDefaultHandles(w);
    else applyArcParams(w);
    return w;
  }
  function wireCurvePoints(w, steps) {
    steps = steps || ARC_STEPS;
    var s = w.start, m = w.mid, e = w.end, h = w.handles;
    var c1 = vAdd(s, h.startOut);
    var c2 = vAdd(m, h.midIn);
    var c3 = vAdd(m, h.midOut);
    var c4 = vAdd(e, h.endIn);
    var pts = [];
    for (var i = 0; i <= steps; i++) pts.push(cubicPoint(s, c1, c2, m, i / steps));
    for (var j = 1; j <= steps; j++) pts.push(cubicPoint(m, c3, c4, e, j / steps));
    return pts;
  }
  function rebuildWireTube(w) {
    if (!w || w.removed || glLost) return;
    var pts = wireCurvePoints(w, ARC_STEPS);
    var rings = pts.length, radial = ARC_RADIAL;
    var vcount = rings * radial;
    var icount = (rings - 1) * radial * 6;
    var capV = vcount * 9;
    // Reuse one scratch Float32Array/Uint16Array per wire across rebuilds.
    if (!w.scratch || w.scratch.verts.length < capV) {
      w.scratch = { verts: new Float32Array(capV), idx: new Uint16Array(icount) };
    }
    var verts = w.scratch.verts, idx = w.scratch.idx;
    var col = hexToRgb(w.color);
    var r = w.radius || WIRE_RADIUS;
    var cr = clamp(col[0] * 1.08 + 0.04, 0, 1), cg = clamp(col[1] * 1.08 + 0.04, 0, 1), cb = clamp(col[2] * 1.08 + 0.04, 0, 1);
    var vo = 0, io = 0;
    for (var i = 0; i < rings; i++) {
      var p = pts[i];
      var prev = pts[Math.max(0, i - 1)], next = pts[Math.min(rings - 1, i + 1)];
      var t = vNorm(vSub(next, prev));
      var ref = Math.abs(t[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
      var side = vNorm(vCross(t, ref));
      var upv = vNorm(vCross(side, t));
      for (var j = 0; j < radial; j++) {
        var ang = j / radial * Math.PI * 2;
        var ca = Math.cos(ang), sa = Math.sin(ang);
        var nx = side[0] * ca + upv[0] * sa;
        var ny = side[1] * ca + upv[1] * sa;
        var nz = side[2] * ca + upv[2] * sa;
        verts[vo++] = p[0] + nx * r; verts[vo++] = p[1] + ny * r; verts[vo++] = p[2] + nz * r;
        verts[vo++] = nx; verts[vo++] = ny; verts[vo++] = nz;
        verts[vo++] = cr; verts[vo++] = cg; verts[vo++] = cb;
      }
    }
    for (var s = 0; s < rings - 1; s++) {
      for (var k = 0; k < radial; k++) {
        var a = s * radial + k;
        var b = s * radial + ((k + 1) % radial);
        var c = (s + 1) * radial + k;
        var d = (s + 1) * radial + ((k + 1) % radial);
        idx[io++] = a; idx[io++] = c; idx[io++] = b;
        idx[io++] = b; idx[io++] = c; idx[io++] = d;
      }
    }
    // Dispose the previous tube buffers before allocating the replacements.
    if (w.prim) disposePrimitive(gl, w.prim);
    w.prim = null;
    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, capV), gl.STATIC_DRAW);
    var ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx.subarray(0, icount), gl.STATIC_DRAW);
    w.prim = {
      vbo: vbo, ibo: ibo, indexType: 5123, indexCount: icount, vertexCount: vcount,
      bytes: capV * 4 + icount * 2,
      interleaved: null, indices: null, positions: null, normals: null, colors: null
    };
    w.dirty = false;
    dirty = true;
  }
  function disposeWire(w) {
    if (!w) return;
    w.removed = true;
    if (w.prim) disposePrimitive(gl, w.prim);
    w.prim = null;
    w.scratch = null;
  }

  /* =====================================================================
   * 9. Bench actions: place parts, select, wire pins, remove, clear, sweep
   * ===================================================================== */
  function slotPos(slot) {
    var col = slot % 4, row = Math.floor(slot / 4);
    return { x: (col - 1.5) * 3.6, z: -1.9 + row * 2.7 };
  }
  function freeSlot() {
    var used = {};
    for (var i = 0; i < parts.length; i++) used[parts[i].slot] = true;
    for (var s = 0; s < MAX_PARTS; s++) if (!used[s]) return s;
    return -1;
  }
  function pinWorld(part, pin) {
    return [part.x + pin.x * S, pin.y * S, part.z + pin.z * S];
  }
  function pinLabel(part, pin) {
    return part.meta.name + ' · ' + pin.name;
  }

  function placePart(meta) {
    if (parts.length >= MAX_PARTS) {
      toast('Bench full (' + MAX_PARTS + ' parts) — Clear to reset');
      return;
    }
    var slot = freeSlot();
    if (slot < 0) { toast('Bench full'); return; }
    var pos = slotPos(slot);
    var source = sourceFor(meta, baseUrl);
    var entry = GC.acquire(meta, source);
    var part = {
      uid: ++uidSeq, slot: slot, meta: meta, source: source, entry: entry,
      x: pos.x, z: pos.z,
      pins: synthPins(meta), pinsLoaded: false, pinsInfo: null,
      placeholder: entry.placeholder, loading: !(entry.state === 'ready' && entry.primitives.length),
      wire: null, starterState: 'idle', starterText: null, removed: false
    };
    parts.push(part);
    if (meta.id === 'flex_wire_arc') {
      var w = createWire({
        color: meta.color || '#f08a3c',
        start: [pos.x - 25 * S, 14 * S, pos.z - 8 * S],
        end: [pos.x + 25 * S, 14 * S, pos.z + 8 * S],
        sag: 6.0, lift: 0, tension: 0.4,
        owner: part, specState: 'loading'
      });
      w.owner = part;
      part.wire = w;
      wires.push(w);
      rebuildWireTube(w);
      streamSplineArc(part, w);
    }
    loadEntry(entry);
    loadPinsFor(part);
    streamStarter(part);
    if (part.wire) selectWire(part.wire, part);
    else selectPart(part, null);
    closeDrawer();
    serial('Placed ' + meta.name + ' (slot ' + (slot + 1) + ') — streaming GLB on demand…');
    refreshUI();
    dirty = true;
  }

  function selectPart(part, pinIndex) {
    selPart = part || null;
    selWire = (part && part.wire) ? part.wire : null;
    selPin = (part && pinIndex !== undefined && pinIndex !== null && part.pins[pinIndex])
      ? { part: part, pinIndex: pinIndex, pinName: part.pins[pinIndex].name } : null;
    if (part) streamStarter(part);
    if (selWire) buildArcDom(selWire); else clearArcDom();
    updateInspector();
    dirty = true;
  }
  function selectWire(w, ownerPart) {
    selWire = w || null;
    selPart = ownerPart || (w && w.owner) || null;
    selPin = null;
    if (selWire) buildArcDom(selWire); else clearArcDom();
    if (selPart) streamStarter(selPart);
    updateInspector();
    dirty = true;
  }
  function setWireMode(on) {
    wireMode = !!on;
    if (!wireMode) wireFrom = null;
    updateWireButton();
    updateInspector();
    dirty = true;
  }
  function toggleWireMode() {
    if (wireMode) { setWireMode(false); toast('Wire mode off'); }
    else { setWireMode(true); toast('Wire mode on — tap a pin, then a second pin'); }
  }
  function handlePinTap(part, pinIndex) {
    var pin = part && part.pins[pinIndex];
    if (!pin) return;
    if (!wireMode) {
      if (selPin && selPin.part === part && selPin.pinIndex === pinIndex) {
        selPin = null;
      } else {
        selPart = part;
        selWire = part.wire || null;
        selPin = { part: part, pinIndex: pinIndex, pinName: pin.name };
        if (selWire) buildArcDom(selWire); else clearArcDom();
      }
      updateInspector();
      toast(pin.name + (pin.role ? ' — ' + pin.role : ''));
      dirty = true;
      return;
    }
    if (part.meta.id === 'flex_wire_arc') {
      toast('Flex Arc Wire is already a spline wire');
      return;
    }
    var world = pinWorld(part, pin);
    var info = { part: part, pinIndex: pinIndex, pinName: pin.name, world: world, label: pinLabel(part, pin) };
    if (!wireFrom) {
      wireFrom = info;
      selPart = part;
      selWire = null;
      selPin = { part: part, pinIndex: pinIndex, pinName: pin.name };
      clearArcDom();
      serial('Wire anchor A: ' + info.label + ' @ [' + world.map(function (v) { return v.toFixed(2); }).join(', ') + ']');
      toast('Anchor A: ' + info.label + ' — tap second pin');
      updateInspector();
      dirty = true;
      return;
    }
    if (wireFrom.part === part && wireFrom.pinName === pin.name) {
      wireFrom = null;
      selPin = null;
      toast('Wire anchor cleared');
      updateInspector();
      return;
    }
    var a = wireFrom;
    wireFrom = null;
    selPin = null;
    var w = createWire({
      start: a.world, end: world, sag: 6.0, lift: 0, tension: 0.4,
      a: { partUid: a.part.uid, pinName: a.pinName, label: a.label, world: a.world.slice() },
      b: { partUid: part.uid, pinName: pin.name, label: info.label, world: world.slice() },
      label: a.label + ' → ' + info.label
    });
    wires.push(w);
    rebuildWireTube(w);
    serial('Wire #' + w.uid + ': ' + w.label + ' (sag ' + w.sag + ' mm, Bezier 16 steps)');
    setWireMode(false);
    selectWire(w, null);
    refreshUI();
    toast('Wire #' + w.uid + ' added — drag arc handles or sliders');
  }
  function removeWire(w) {
    if (!w || w.removed) return;
    disposeWire(w);
    var idx = wires.indexOf(w);
    if (idx >= 0) wires.splice(idx, 1);
    var owner = w.owner;
    if (owner) {
      owner.removed = true;
      owner.wire = null;
      var pidx = parts.indexOf(owner);
      if (pidx >= 0) parts.splice(pidx, 1);
      if (owner.entry) GC.release(owner.entry);
      serial('Removed ' + owner.meta.name + ' — released ref (eligible for sweep/TTL/LRU)');
    } else {
      serial('Deleted wire #' + w.uid + ' (' + w.label + ')');
    }
    if (selWire === w) selWire = null;
    if (selPart && selPart.removed) selPart = null;
    if (selPin && selPin.part && selPin.part.removed) selPin = null;
    if (wireFrom && wireFrom.part && wireFrom.part.removed) wireFrom = null;
    clearArcDom();
    refreshUI();
    dirty = true;
  }
  function clearBench() {
    for (var i = 0; i < parts.length; i++) {
      parts[i].removed = true;
      if (parts[i].entry) GC.release(parts[i].entry);
    }
    for (var j = 0; j < wires.length; j++) disposeWire(wires[j]);
    parts = [];
    wires = [];
    selPart = null;
    selWire = null;
    selPin = null;
    wireFrom = null;
    wireMode = false;
    clearArcDom();
    GC.releaseAll();
    var res = GC.sweep(true);
    updateWireButton();
    refreshUI();
    dirty = true;
    serial('Clear: released all refs · swept ' + res.freed + ' entries (' + kb(res.bytes) + ' KB freed)');
    toast('Bench cleared · AssetGC freed ' + kb(res.bytes) + ' KB');
  }
  function manualSweep() {
    var before = GC.stats();
    var res = GC.sweep(true);
    if (res.freed) {
      serial('Manual sweep: ' + res.freed + ' unreferenced entries freed · ' + kb(res.bytes) + ' KB');
      toast('Sweep freed ' + res.freed + ' entries · ' + kb(res.bytes) + ' KB');
    } else {
      serial('Manual sweep: 0 unreferenced entries (' + before.refs + ' refs still held by bench parts)');
      toast('Sweep: nothing unreferenced · ' + before.refs + ' live refs');
    }
  }

  /* =====================================================================
   * 10. Renderer: 3-pane split (perspective + top ortho + front ortho)
   * ===================================================================== */
  function resizeCanvas() {
    var cw = cv.clientWidth || 1, ch = cv.clientHeight || 1;
    var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    var W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    paneMain.w = cw * 0.66;
    paneMain.h = ch;
    var aspect = paneMain.w / Math.max(1, ch);
    var newBase = Math.max(11.8, 18.9 / Math.max(0.5, aspect));
    if (!cam.initialized) {
      cam.initialized = true;
      cam.baseDist = newBase;
      cam.dist = newBase;
    } else if (Math.abs(newBase - cam.baseDist) > 0.02) {
      cam.dist = clamp(cam.dist * (newBase / cam.baseDist), newBase * 0.42, newBase * 2.4);
      cam.baseDist = newBase;
    }
    return { cw: cw, ch: ch, W: W, H: H };
  }

  function drawPrimitive(p, mvp, offset, scale, highlight) {
    if (!p || !p.vbo) return;
    gl.uniformMatrix4fv(U.mvp, false, mvp);
    gl.uniform3f(U.offset, offset[0], offset[1], offset[2]);
    gl.uniform3f(U.scale, scale[0], scale[1], scale[2]);
    gl.uniform1f(U.highlight, highlight || 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, p.vbo);
    gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(A.nrm, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(A.col, 3, gl.FLOAT, false, 36, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.ibo);
    gl.drawElements(gl.TRIANGLES, p.indexCount, p.indexType, 0);
  }

  function pinMarkerIndices(part) {
    var n = part.pins ? part.pins.length : 0;
    var out = [];
    if (n <= 64) {
      for (var i = 0; i < n; i++) out.push(i);
    } else {
      var step = n / 32;
      for (var k = 0; k < 32; k++) out.push(Math.floor(k * step));
      if (selPin && selPin.part === part && out.indexOf(selPin.pinIndex) < 0) out.push(selPin.pinIndex);
      if (wireFrom && wireFrom.part === part) {
        var idx = findPinIndex(part, wireFrom.pinName);
        if (idx >= 0 && out.indexOf(idx) < 0) out.push(idx);
      }
    }
    return out;
  }
  function findPinIndex(part, pinName) {
    if (!part || !part.pins) return -1;
    for (var i = 0; i < part.pins.length; i++) if (part.pins[i].name === pinName) return i;
    return -1;
  }

  function renderFrame() {
    if (glLost || !shaderProg) return;
    var size = resizeCanvas();
    var W = size.W, H = size.H;
    var L = Math.round(W * 0.66), T = Math.round(H * 0.5);
    updateCameraBasis();
    var eye = cam.eye, target = cam.target;
    var mainProj = m4Perspective(FOV, L / Math.max(1, H), 0.1, 120);
    var mainView = m4LookAt(eye, target, [0, 1, 0]);
    var mainV = m4MulF(mainProj, mainView);
    mainVP = mainV;

    var panes = [
      { x: 0, y: 0, w: L, h: H, kind: 'main', clear: [0.064, 0.082, 0.108] },
      { x: L, y: T, w: W - L, h: H - T, kind: 'top', clear: [0.058, 0.074, 0.098] },
      { x: L, y: 0, w: W - L, h: T, kind: 'front', clear: [0.062, 0.079, 0.104] }
    ];
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(shaderProg);

    for (var pi = 0; pi < panes.length; pi++) {
      var pane = panes[pi];
      gl.viewport(pane.x, pane.y, pane.w, pane.h);
      gl.scissor(pane.x, pane.y, pane.w, pane.h);
      gl.clearColor(pane.clear[0], pane.clear[1], pane.clear[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      var vp;
      if (pane.kind === 'main') {
        vp = mainV;
      } else if (pane.kind === 'top') {
        var at = pane.w / Math.max(1, pane.h);
        var hwT = Math.max(8.6, 6.6 * at), hhT = hwT / at;
        var projT = m4Ortho(-hwT, hwT, -hhT, hhT, 0.1, 80);
        var viewT = m4LookAt([0, 30, 2.0], [0, 0, 2.0], [0, 0, -1]);
        vp = m4MulF(projT, viewT);
      } else {
        var af = pane.w / Math.max(1, pane.h);
        var hwF = Math.max(8.6, 3.0 * af), hhF = hwF / af;
        var projF = m4Ortho(-hwF, hwF, -hhF, hhF, 0.1, 80);
        var viewF = m4LookAt([0, 0.75, 30], [0, 0.75, 0], [0, 1, 0]);
        vp = m4MulF(projF, viewF);
      }

      drawPrimitive(staticFloor, vp, [0, 0, 0], [1, 1, 1], 0);

      // Parts: only parts whose tapped GLB stream has finished are drawn.
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        if (part.removed || part.wire) continue; // flex_wire_arc renders as dynamic tube
        var entry = part.entry;
        if (!entry || !entry.primitives || !entry.primitives.length) continue;
        var hl = (part === selPart) ? 1.0 : 0;
        for (var k = 0; k < entry.primitives.length; k++) {
          drawPrimitive(entry.primitives[k], vp, [part.x, 0, part.z], [1, 1, 1], hl);
        }
      }

      // Bezier / sag wires (including flex_wire_arc).
      for (var wi = 0; wi < wires.length; wi++) {
        var w = wires[wi];
        if (!w || w.removed || !w.prim) continue;
        drawPrimitive(w.prim, vp, [0, 0, 0], [1, 1, 1], (w === selWire) ? 0.8 : 0);
      }

      // Pin markers for the selected part (and the anchored part during wiring).
      if (pinCube) {
        var drawPinsFor = function (p) {
          if (!p || p.removed || !p.pins || !p.pins.length) return;
          var idxs = pinMarkerIndices(p);
          for (var n = 0; n < idxs.length; n++) {
            var idx = idxs[n];
            var pin = p.pins[idx];
            if (!pin) continue;
            var pw = pinWorld(p, pin);
            var active = (selPin && selPin.part === p && selPin.pinIndex === idx) ||
              (wireFrom && wireFrom.part === p && wireFrom.pinName === pin.name);
            drawPrimitive(pinCube, vp, pw, [0.055, 0.055, 0.055], active ? 1.8 : 0.45);
          }
        };
        drawPinsFor(selPart);
        if (wireFrom && wireFrom.part && wireFrom.part !== selPart) drawPinsFor(wireFrom.part);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    updateArcOverlay();
  }

  function loop(t) {
    requestAnimationFrame(loop);
    if (document.hidden || glLost) return;
    if (!dirty) return;
    if (t - lastRenderAt < FRAME_MS - 1) return;
    var dt = lastFrameAt ? (t - lastFrameAt) : FRAME_MS;
    lastFrameAt = t;
    lastRenderAt = t;
    dirty = false;
    renderFrame();
    if (dt > 0 && dt < 500) {
      fpsAvg = fpsAvg * 0.82 + (1000 / dt) * 0.18;
      $('fps').textContent = String(Math.min(30, Math.max(1, Math.round(fpsAvg))));
    }
  }

  /* =====================================================================
   * 11. 3ds Max-style arc overlay: draggable points + tangent handles
   * ===================================================================== */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function clearArcDom() {
    arcDom = null;
    var ov = $('arcOverlay');
    if (ov) { ov.innerHTML = ''; ov.style.display = 'none'; }
  }
  function buildArcDom(wire) {
    clearArcDom();
    if (!wire) return;
    var ov = $('arcOverlay');
    ov.style.display = 'block';
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('id', 'arcSvg');
    svg.setAttribute('aria-hidden', 'true');
    function mkPath(stroke, width, opacity) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', stroke);
      p.setAttribute('stroke-width', String(width));
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      if (opacity !== undefined) p.setAttribute('stroke-opacity', String(opacity));
      svg.appendChild(p);
      return p;
    }
    var glow = mkPath('#d6a85a', 5.5, 0.22);
    var path = mkPath('#f0cc8a', 1.6, 0.95);
    var lineKeys = ['startOut', 'midIn', 'midOut', 'endIn'];
    var lines = {};
    for (var i = 0; i < lineKeys.length; i++) {
      var ln = document.createElementNS(SVG_NS, 'line');
      ln.setAttribute('stroke', 'rgba(159,178,198,0.72)');
      ln.setAttribute('stroke-width', '1');
      ln.setAttribute('stroke-dasharray', '3 3');
      svg.appendChild(ln);
      lines[lineKeys[i]] = ln;
    }
    ov.appendChild(svg);
    function mkCp(cls, title) {
      var el = document.createElement('div');
      el.className = 'cp ' + cls;
      el.title = title;
      el.setAttribute('role', 'slider');
      el.setAttribute('aria-label', title);
      ov.appendChild(el);
      return el;
    }
    function mkLabel(text) {
      var el = document.createElement('div');
      el.className = 'cp-label';
      el.textContent = text;
      ov.appendChild(el);
      return el;
    }
    var cpStart = mkCp('cp-start', 'Start point — drag to move endpoint');
    var cpEnd = mkCp('cp-end', 'End point — drag to move endpoint');
    var cpMid = mkCp('cp-mid', 'Arc / sag point — drag to reshape the wire');
    var tans = [
      { key: 'startOut', el: mkCp('cp-tan', 'Start tangent handle out') },
      { key: 'midIn', el: mkCp('cp-tan in', 'Arc tangent handle in') },
      { key: 'midOut', el: mkCp('cp-tan', 'Arc tangent handle out') },
      { key: 'endIn', el: mkCp('cp-tan in', 'End tangent handle in') }
    ];
    arcDom = {
      wire: wire, svg: svg, glow: glow, path: path, lines: lines,
      cpStart: cpStart, cpMid: cpMid, cpEnd: cpEnd, tans: tans,
      labels: [mkLabel('START'), mkLabel('ARC'), mkLabel('END')]
    };
    bindArcDrag(cpStart, 'start', wire);
    bindArcDrag(cpEnd, 'end', wire);
    bindArcDrag(cpMid, 'mid', wire);
    for (var t = 0; t < tans.length; t++) bindArcDrag(tans[t].el, tans[t].key, wire);
    updateArcOverlay();
  }
  function arcHandleWorld(wire, key) {
    return vAdd(wire[key === 'startOut' || key === 'startIn' ? 'start' : (key === 'endIn' || key === 'endOut' ? 'end' : 'mid')], wire.handles[key]);
  }
  function arcAnchorWorld(wire, kind) {
    if (kind === 'start') return wire.start;
    if (kind === 'mid') return wire.mid;
    if (kind === 'end') return wire.end;
    return arcHandleWorld(wire, kind);
  }
  function worldPerPixelAt(point) {
    var depth = (point[0] - cam.eye[0]) * cam.fwd[0] + (point[1] - cam.eye[1]) * cam.fwd[1] + (point[2] - cam.eye[2]) * cam.fwd[2];
    depth = Math.max(0.6, depth);
    return 2 * depth * Math.tan(FOV / 2) / Math.max(1, paneMain.h);
  }
  function applyArcDrag(wire, kind, delta) {
    if (kind === 'start') {
      wire.start = vAdd(wire.start, delta);
      applyArcParams(wire);
    } else if (kind === 'end') {
      wire.end = vAdd(wire.end, delta);
      applyArcParams(wire);
    } else if (kind === 'mid') {
      wire.mid = vAdd(wire.mid, delta);
      wire.mid[1] = clamp(wire.mid[1], 0.03, 12);
      wire.dirty = true;
    } else {
      var h = wire.handles;
      var off = vAdd(h[kind], delta);
      if (vLen(off) > 6) off = vScale(vNorm(off), 6);
      if (kind === 'startIn') { h.startIn = off; h.startOut = vScale(off, -1); }
      else if (kind === 'startOut') { h.startOut = off; h.startIn = vScale(off, -1); }
      else if (kind === 'midIn') { h.midIn = off; h.midOut = vScale(off, -1); }
      else if (kind === 'midOut') { h.midOut = off; h.midIn = vScale(off, -1); }
      else if (kind === 'endIn') { h.endIn = off; h.endOut = vScale(off, -1); }
      else if (kind === 'endOut') { h.endOut = off; h.endIn = vScale(off, -1); }
      wire.dirty = true;
    }
  }
  function bindArcDrag(el, kind, wire) {
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (glLost) return;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      var lastX = e.clientX, lastY = e.clientY, moved = false;
      function onMove(ev) {
        var dx = ev.clientX - lastX, dy = ev.clientY - lastY;
        lastX = ev.clientX; lastY = ev.clientY;
        if (!dx && !dy) return;
        moved = true;
        var anchor = arcAnchorWorld(wire, kind);
        var wpp = worldPerPixelAt(anchor);
        var delta = [
          cam.right[0] * dx * wpp - cam.up[0] * dy * wpp,
          cam.right[1] * dx * wpp - cam.up[1] * dy * wpp,
          cam.right[2] * dx * wpp - cam.up[2] * dy * wpp
        ];
        applyArcDrag(wire, kind, delta);
        updateArcOverlay();
        ev.preventDefault();
      }
      function onUp(ev) {
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        try { el.releasePointerCapture(ev.pointerId); } catch (err) {}
        if (moved) {
          wire.userEdited = true;
          wire.specState = wire.specState === 'loaded' ? 'loaded' : 'none';
          rebuildWireTube(wire); // dispose previous tube, rebuild on release
          if (selWire === wire) updateInspector();
          serial('Arc edited: ' + wire.label + ' — tube rebuilt, previous GPU buffers disposed.');
        }
        dirty = true;
      }
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    });
  }
  function updateArcOverlay() {
    if (!arcDom) return;
    var wire = arcDom.wire;
    if (!wire || wire.removed || !mainVP || selWire !== wire) {
      if (!selWire || selWire !== wire) clearArcDom();
      return;
    }
    var w = paneMain.w, h = paneMain.h;
    var pts = wireCurvePoints(wire, 24);
    var d = '';
    for (var i = 0; i < pts.length; i++) {
      var q = projectPoint(mainVP, pts[i], w, h);
      if (!q) { d = ''; break; }
      d += (i === 0 ? 'M' : 'L') + q.x.toFixed(1) + ' ' + q.y.toFixed(1);
    }
    arcDom.path.setAttribute('d', d);
    arcDom.glow.setAttribute('d', d);
    function place(el, p) {
      var q = projectPoint(mainVP, p, w, h);
      var visible = q && q.x > -24 && q.x < w + 24 && q.y > -24 && q.y < h + 24;
      if (!visible) { el.style.display = 'none'; return null; }
      el.style.display = 'block';
      el.style.left = q.x.toFixed(1) + 'px';
      el.style.top = q.y.toFixed(1) + 'px';
      return q;
    }
    place(arcDom.cpStart, wire.start);
    place(arcDom.cpMid, wire.mid);
    place(arcDom.cpEnd, wire.end);
    place(arcDom.labels[0], wire.start);
    place(arcDom.labels[1], wire.mid);
    place(arcDom.labels[2], wire.end);
    var handles = wire.handles;
    var points = {
      startOut: vAdd(wire.start, handles.startOut),
      midIn: vAdd(wire.mid, handles.midIn),
      midOut: vAdd(wire.mid, handles.midOut),
      endIn: vAdd(wire.end, handles.endIn)
    };
    for (var t = 0; t < arcDom.tans.length; t++) {
      var key = arcDom.tans[t].key;
      var hq = place(arcDom.tans[t].el, points[key]);
      var ln = arcDom.lines[key];
      if (!hq) { ln.setAttribute('x1', 0); ln.setAttribute('y1', 0); ln.setAttribute('x2', 0); ln.setAttribute('y2', 0); continue; }
      var from = projectPoint(mainVP, arcAnchorWorld(wire, key), w, h);
      if (!from) continue;
      ln.setAttribute('x1', from.x.toFixed(1));
      ln.setAttribute('y1', from.y.toFixed(1));
      ln.setAttribute('x2', hq.x.toFixed(1));
      ln.setAttribute('y2', hq.y.toFixed(1));
    }
  }

  /* =====================================================================
   * 12. Touch orbit / pinch zoom / tap picking in the main perspective pane
   * ===================================================================== */
  var ptrs = new Map(), moved = 0, pinchDist = 0, ptrStart = { x: 0, y: 0, t: 0 };
  function fadeHint() {
    if (hintFaded) return;
    hintFaded = true;
    var el = $('hint');
    if (el) el.classList.add('fade');
  }
  function partHitBox(part) {
    if (part.wire) {
      var pts = wireCurvePoints(part.wire, 12);
      var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (var i = 0; i < pts.length; i++) {
        for (var k = 0; k < 3; k++) {
          if (pts[i][k] < mn[k]) mn[k] = pts[i][k];
          if (pts[i][k] > mx[k]) mx[k] = pts[i][k];
        }
      }
      return { min: mn, max: mx, world: true };
    }
    var b = (part.entry && part.entry.bounds) || { min: [-0.6, 0, -0.33], max: [0.6, 0.47, 0.33] };
    return { min: b.min, max: b.max, world: false };
  }
  function partScreenRect(part) {
    if (!mainVP) return null;
    var box = partHitBox(part);
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, ok = false;
    for (var c = 0; c < 8; c++) {
      var lx = box.min[0] + (c & 1 ? box.max[0] - box.min[0] : 0);
      var ly = box.min[1] + (c & 2 ? box.max[1] - box.min[1] : 0);
      var lz = box.min[2] + (c & 4 ? box.max[2] - box.min[2] : 0);
      var wp = box.world ? [lx, ly, lz] : [part.x + lx, ly, part.z + lz];
      var q = projectPoint(mainVP, wp, paneMain.w, paneMain.h);
      if (!q) continue;
      ok = true;
      if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
    }
    if (!ok) return null;
    return { x0: minX, y0: minY, x1: maxX, y1: maxY };
  }
  function handleMainTap(x, y) {
    if (!mainVP) return;
    // 1) Pin markers of the selected part take priority.
    if (selPart && selPart.pins && selPart.pins.length && selPart.pinsLoaded) {
      var bestIdx = -1, bestD = 16;
      for (var i = 0; i < selPart.pins.length; i++) {
        var pw = pinWorld(selPart, selPart.pins[i]);
        var pq = projectPoint(mainVP, pw, paneMain.w, paneMain.h);
        if (!pq) continue;
        var dd = Math.hypot(pq.x - x, pq.y - y);
        if (dd < bestD) { bestD = dd; bestIdx = i; }
      }
      if (bestIdx >= 0) {
        handlePinTap(selPart, bestIdx);
        return;
      }
    }
    // 2) Parts: screen-space AABB test, smallest hit wins.
    var bestPart = null, bestArea = Infinity;
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      if (part.removed) continue;
      var r = partScreenRect(part);
      if (!r) continue;
      if (x >= r.x0 - 4 && x <= r.x1 + 4 && y >= r.y0 - 4 && y <= r.y1 + 4) {
        var area = Math.max(8, (r.x1 - r.x0) * (r.y1 - r.y0));
        if (area < bestArea) { bestArea = area; bestPart = part; }
      }
    }
    if (bestPart) {
      if (bestPart.wire) selectWire(bestPart.wire, bestPart);
      else selectPart(bestPart, null);
      fadeHint();
      if (wireMode && wireFrom && wireFrom.part !== bestPart) {
        toast('Select a pin on ' + bestPart.meta.name + ' to finish the wire');
      }
      return;
    }
    // 3) Empty tap: deselect (keeps any active wire anchor).
    if (!wireMode) {
      selPart = null; selWire = null; selPin = null;
      clearArcDom();
      updateInspector();
      dirty = true;
    }
  }
  cv.addEventListener('pointerdown', function (e) {
    if (glLost) return;
    var rect = cv.getBoundingClientRect();
    var x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (x > rect.width * 0.66) return; // orbit/tap only in the main pane
    e.preventDefault();
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    if (ptrs.size === 0) { moved = 0; ptrStart = { x: x, y: y, t: nowMs() }; }
    ptrs.set(e.pointerId, { x: x, y: y });
    pinchDist = 0;
    fadeHint();
  });
  cv.addEventListener('pointermove', function (e) {
    var p = ptrs.get(e.pointerId);
    if (!p) return;
    var rect = cv.getBoundingClientRect();
    var x = e.clientX - rect.left, y = e.clientY - rect.top;
    var dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    moved += Math.abs(dx) + Math.abs(dy);
    if (ptrs.size === 1) {
      cam.yaw -= dx * 0.008;
      cam.pitch = clamp(cam.pitch + dy * 0.006, 0.14, 1.45);
    } else if (ptrs.size === 2) {
      var arr = Array.from(ptrs.values());
      var d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
      if (pinchDist > 0) {
        cam.dist = clamp(cam.dist * pinchDist / Math.max(1, d), cam.baseDist * 0.42, cam.baseDist * 2.4);
      }
      pinchDist = d;
      moved = 99;
    }
    dirty = true;
    e.preventDefault();
  });
  function endCanvasPointer(e) {
    if (!ptrs.has(e.pointerId)) return;
    var p = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    pinchDist = 0;
    try { cv.releasePointerCapture(e.pointerId); } catch (err) {}
    if (e.type === 'pointerup' && moved <= 9 && nowMs() - ptrStart.t < 480) {
      handleMainTap(p.x, p.y);
    }
    if (ptrs.size === 0) moved = 0;
    dirty = true;
  }
  cv.addEventListener('pointerup', endCanvasPointer);
  cv.addEventListener('pointercancel', function (e) {
    ptrs.delete(e.pointerId);
    pinchDist = 0;
    if (!ptrs.size) moved = 0;
    dirty = true;
  });
  cv.addEventListener('wheel', function (e) {
    if (glLost) return;
    var rect = cv.getBoundingClientRect();
    if (e.clientX - rect.left > rect.width * 0.66) return;
    e.preventDefault();
    cam.dist = clamp(cam.dist * (e.deltaY > 0 ? 1.08 : 0.92), cam.baseDist * 0.42, cam.baseDist * 2.4);
    dirty = true;
  }, { passive: false });

  /* =====================================================================
   * 13. UI: library drawer, inspector, multimeter, pins, wire log, GC HUD
   * ===================================================================== */
  var currentCat = 'All';
  var toastTimer = null;
  var serialBuf = '';

  function toast(msg, ms) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2400);
  }
  function serial(msg) {
    var t = (nowMs() / 1000).toFixed(2);
    serialBuf += '[' + (t.length < 5 ? ' ' + t : t) + '] ' + msg + '\n';
    if (serialBuf.length > 14000) serialBuf = serialBuf.slice(-11000);
    var el = $('dockSerial');
    if (el) {
      el.textContent = serialBuf;
      el.scrollTop = el.scrollHeight;
    }
  }
  function categories() {
    var seen = { All: true }, list = ['All'];
    manifest.forEach(function (m) {
      if (!seen[m.cat]) { seen[m.cat] = true; list.push(m.cat); }
    });
    return list;
  }
  function renderCats() {
    var host = $('cats');
    if (!host) return;
    host.innerHTML = '';
    var cats = categories();
    if (cats.indexOf(currentCat) < 0) currentCat = 'All';
    cats.forEach(function (cat) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'cat' + (cat === currentCat ? ' active' : '');
      b.textContent = cat;
      b.addEventListener('click', function () {
        currentCat = cat;
        renderCats();
        renderLibrary();
      });
      host.appendChild(b);
    });
  }
  function renderLibrary() {
    var grid = $('partGrid');
    if (!grid) return;
    grid.innerHTML = '';
    var shown = 0;
    manifest.forEach(function (m) {
      if (currentCat !== 'All' && m.cat !== currentCat) return;
      shown++;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'part-card' + (m.id === 'flex_wire_arc' ? ' tool' : '');
      b.title = m.name + ' — stream ' + (m.glb || (m.id + '/' + m.id + '.glb')) + ' on demand';
      var pc = m.pinNames ? m.pinNames.length : 0;
      b.innerHTML = '<span class="pc-name">' + esc(m.name) + '</span>' +
        '<span class="pc-id">' + esc(m.id) + '</span>' +
        '<span class="pc-meta">' + esc(m.cat) + ' · ' + pc + ' pins · ' + esc(m.v) + ' V</span>';
      b.addEventListener('click', function () { placePart(m); });
      grid.appendChild(b);
    });
    if (!shown) {
      var empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = 'No parts in this category.';
      grid.appendChild(empty);
    }
    $('libMeta').textContent = manifest.length + ' parts · ' +
      (remoteManifest ? 'remote manifest' : 'built-in fallback') + ' · zero bundled meshes';
  }
  function openDrawer() { $('drawer').classList.add('open'); }
  function closeDrawer() { $('drawer').classList.remove('open'); }
  function toggleDrawer() { $('drawer').classList.toggle('open'); }

  function updateGCUI() {
    if (!GC) return;
    var st = GC.stats();
    var pct = st.cap ? Math.min(100, st.bytes / st.cap * 100) : 0;
    var hud = $('gcHud');
    if (hud) {
      hud.textContent = 'GC ' + Math.round(st.bytes / 1024) + ' KB';
      hud.title = 'AssetGC: ' + kb(st.bytes) + ' KB / ' + kb(st.cap) + ' KB · ' +
        st.entries + ' entries · ' + st.refs + ' refs · TTL ' + Math.round(GC.ttlMs / 1000) +
        's · evict ' + st.evictions + ' · sweeps ' + st.sweeps;
    }
    var poolEl = $('gcPool');
    if (poolEl) poolEl.textContent = st.entries + ' / ' + st.refs + ' refs';
    var bar = $('gcBar');
    if (bar) {
      bar.style.width = pct.toFixed(0) + '%';
      bar.style.background = st.bytes > st.cap ? 'linear-gradient(90deg,#a64b3e,#d9705f)' : '';
    }
    var gb = $('gcBytes');
    if (gb) gb.textContent = kb(st.bytes) + ' KB';
    var info = $('gcInfo');
    if (info) info.textContent = 'refs ' + st.refs + ' · evict ' + st.evictions + ' · sweeps ' + st.sweeps;
  }
  function updateWireButton() {
    var btn = $('btnWire');
    if (!btn) return;
    btn.classList.toggle('active', wireMode);
    btn.textContent = wireMode ? 'Wire on' : 'Wire';
  }
  function syncPinRefs(part) {
    if (selPin && selPin.part === part) {
      var i = findPinIndex(part, selPin.pinName);
      if (i >= 0) selPin.pinIndex = i;
    }
    if (wireFrom && wireFrom.part === part) {
      var j = findPinIndex(part, wireFrom.pinName);
      if (j >= 0) {
        wireFrom.pinIndex = j;
        wireFrom.world = pinWorld(part, part.pins[j]);
      }
    }
  }
  function findWire(uid) {
    for (var i = 0; i < wires.length; i++) if (wires[i].uid === uid) return wires[i];
    return null;
  }
  function findPartByUid(uid) {
    for (var i = 0; i < parts.length; i++) if (parts[i].uid === uid) return parts[i];
    return null;
  }

  function renderPins() {
    var host = $('pins');
    if (!host) return;
    if (selWire && (!selPart || selPart.wire !== selWire)) {
      var chips = '';
      if (selWire.a) chips += '<span class="pin-chip active" title="Wire endpoint A">A · ' + esc(selWire.a.label) + '</span>';
      if (selWire.b) chips += '<span class="pin-chip active" title="Wire endpoint B">B · ' + esc(selWire.b.label) + '</span>';
      host.innerHTML = chips || '<span class="muted">No endpoint labels</span>';
      return;
    }
    if (!selPart) {
      host.innerHTML = '<span class="muted">Select a part</span>';
      return;
    }
    var pins = selPart.pins || [];
    if (!pins.length) {
      host.innerHTML = '<span class="muted">No pins</span>';
      return;
    }
    var maxChips = 48;
    var html = '';
    for (var i = 0; i < pins.length && i < maxChips; i++) {
      var p = pins[i];
      var active = (selPin && selPin.part === selPart && selPin.pinIndex === i) ||
        (wireFrom && wireFrom.part === selPart && wireFrom.pinName === p.name);
      html += '<button type="button" class="pin-chip' + (active ? ' active' : '') + '" data-pin="' + i +
        '" title="' + esc(p.role || p.name) + '">' + esc(p.name) + '</button>';
    }
    if (pins.length > maxChips) {
      html += '<span class="muted" style="align-self:center">+' + (pins.length - maxChips) + ' more (tap pads in 3D)</span>';
    }
    host.innerHTML = html;
  }
  function renderWireLog() {
    var host = $('wireLog');
    if (!host) return;
    var cnt = $('wireCount');
    if (cnt) cnt.textContent = String(wires.length);
    if (!wires.length) {
      host.innerHTML = '<span class="muted">No wires yet — tap Wire, then two pins</span>';
      return;
    }
    var html = '';
    for (var i = 0; i < wires.length; i++) {
      var w = wires[i];
      var active = (w === selWire) ? ' active' : '';
      html += '<div class="wire-item' + active + '" data-wire="' + w.uid + '">' +
        '<span class="ws" style="background:' + esc(w.color) + '"></span>' +
        '<span class="wt" title="' + esc(w.label) + '">' + esc(w.label) + '</span>' +
        '<button type="button" class="wx" data-del="' + w.uid + '" title="Delete wire">×</button>' +
        '</div>';
    }
    host.innerHTML = html;
  }

  function updateInspector() {
    var nameEl = $('selName'), tagEl = $('selTag');
    var hasPart = !!selPart, hasWire = !!selWire;
    var meta = hasPart ? selPart.meta : null;
    var title = 'No part selected', tag = 'IDLE', tagCls = '';
    if (hasWire) {
      if (hasPart && selPart.wire === selWire) {
        title = meta.name;
        tag = 'ARC';
      } else {
        title = selWire.label || ('Wire #' + selWire.uid);
        tag = 'WIRE';
      }
      tagCls = 'wire';
    } else if (hasPart) {
      title = meta.name;
      tag = 'SELECTED';
      tagCls = 'sel';
      if (wireFrom && wireFrom.part === selPart) { tag = 'ANCHOR'; tagCls = 'wire'; }
    } else if (wireFrom) {
      title = 'Wiring from ' + wireFrom.label;
      tag = 'ANCHOR';
      tagCls = 'wire';
    }
    if (nameEl) nameEl.textContent = title;
    if (tagEl) {
      tagEl.textContent = tag;
      tagEl.className = 'tag' + (tagCls ? ' ' + tagCls : '');
    }
    var v = 0, ma = 0;
    if (hasPart && meta) { v = +meta.v || 0; ma = +meta.ma || 0; }
    $('volt').textContent = v.toFixed(2);
    $('amp').textContent = ma.toFixed(1);

    renderPins();

    var ctl = $('wireCtl');
    if (hasWire) {
      ctl.hidden = false;
      $('sag').value = String(clamp(+selWire.sag, 0, 30));
      $('lift').value = String(clamp(+selWire.lift, 0, 40));
      $('tens').value = String(clamp(+selWire.tension, 0.15, 1.2));
      $('sagVal').textContent = (+selWire.sag).toFixed(1);
      $('liftVal').textContent = (+selWire.lift).toFixed(1);
      $('tensVal').textContent = (+selWire.tension).toFixed(2);
      $('wireTplNote').textContent = selWire.specState === 'loading'
        ? 'loading spline_arc.json…'
        : (selWire.specState === 'loaded' ? 'spline_arc.json · Bezier 16' : 'Bezier · 16 steps');
    } else {
      ctl.hidden = true;
    }

    var ph = $('pinHint');
    if (ph) {
      if (wireMode) {
        ph.textContent = wireFrom
          ? 'tap 2nd pin · anchor ' + wireFrom.part.meta.name + ' · ' + wireFrom.pinName
          : 'tap a pin to set wire anchor';
      } else if (hasPart) {
        if (selPin && selPin.part === selPart) {
          var sp = selPart.pins[selPin.pinIndex];
          ph.textContent = sp && sp.role ? sp.name + ': ' + sp.role : 'Wire mode connects pins';
        } else {
          ph.textContent = 'Wire mode connects pins';
        }
      } else {
        ph.textContent = 'tap a pin to set wire anchor';
      }
    }

    renderWireLog();
    refreshCode();
    refreshSchematic();
  }
  function refreshUI() {
    updateInspector();
    updateGCUI();
  }

  /* =====================================================================
   * 14. Bottom dock: Code (streamed starter), Serial, Schematic SVG
   * ===================================================================== */
  function refreshCode() {
    var el = $('dockCode');
    if (!el) return;
    if (selPart && selPart.starterText) {
      var srcName = selPart.meta.starter || (selPart.meta.id + ' starter');
      el.textContent = '// streamed starter: ' + srcName + '  [' + selPart.meta.name + ']\n\n' +
        String(selPart.starterText).slice(0, 14000);
      return;
    }
    var lines = [];
    lines.push('// PocketBench sketch — generated locally from the bench');
    lines.push('// Tap a placed part to stream its starter file on demand.');
    lines.push('// parts: ' + parts.length + ' · wires: ' + wires.length);
    lines.push('');
    if (!parts.length) {
      lines.push('// Open Parts and tap a component to stream its GLB + pins.json.');
      lines.push('void setup() {');
      lines.push('  Serial.begin(115200);');
      lines.push('}');
      lines.push('');
      lines.push('void loop() {');
      lines.push('}');
      el.textContent = lines.join('\n');
      return;
    }
    lines.push('void setup() {');
    lines.push('  Serial.begin(115200);');
    parts.forEach(function (p) {
      if (p.removed) return;
      var names = (p.pins || []).slice(0, 8).map(function (x) { return x.name; }).join(', ');
      lines.push('  // #' + p.uid + ' ' + p.meta.name + (p.placeholder ? ' [placeholder]' : '') +
        ' — pins: ' + names + ((p.pins && p.pins.length > 8) ? ', …' : ''));
    });
    lines.push('  Serial.println(F("PocketBench ready"));');
    lines.push('}');
    lines.push('');
    lines.push('void loop() {');
    wires.forEach(function (w) {
      lines.push('  // wire #' + w.uid + ' ' + (w.label || '') + ' sag=' + (+w.sag).toFixed(1) + 'mm');
    });
    lines.push('}');
    el.textContent = lines.join('\n');
  }
  function refreshSchematic() {
    var host = $('dockSchem');
    if (!host) return;
    if (!parts.length) {
      host.innerHTML = '<div class="muted" style="padding:6px 4px">Place parts and add wires to draw the schematic.</div>';
      return;
    }
    var cols = 4, colW = 150, rowH = 66, boxW = 122, boxH = 38, pad = 12;
    var rows = Math.ceil(parts.length / cols);
    var W = cols * colW + pad, H = Math.max(rows * rowH + pad, 74);
    var posByUid = {};
    parts.forEach(function (p, idx) {
      var col = idx % cols, row = Math.floor(idx / cols);
      posByUid[p.uid] = { x: pad + col * colW, y: pad + row * rowH, part: p };
    });
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">';
    wires.forEach(function (w) {
      if (w.owner && posByUid[w.owner.uid]) {
        var q = posByUid[w.owner.uid];
        var x0 = q.x + 16, y0 = q.y + 6, x1 = q.x + boxW - 16, y1 = y0;
        var lift = 7 + Math.min(7, (+w.sag || 0) * 0.35);
        var my = Math.max(2, y0 - lift);
        svg += '<path d="M' + x0 + ' ' + y0 + ' Q ' + ((x0 + x1) / 2).toFixed(1) + ' ' + my.toFixed(1) + ' ' + x1 + ' ' + y1 +
          '" fill="none" stroke="' + esc(w.color) + '" stroke-width="1.8" stroke-linecap="round"/>';
        return;
      }
      if (!w.a || !w.b) return;
      var pa = findPartByUid(w.a.partUid), pb = findPartByUid(w.b.partUid);
      if (!pa || !pb) return;
      var qa = posByUid[pa.uid], qb = posByUid[pb.uid];
      if (!qa || !qb) return;
      var down = qb.y >= qa.y;
      var ax = qa.x + boxW / 2, ay = qa.y + (down ? boxH : 0);
      var bx = qb.x + boxW / 2, by = qb.y + (down ? 0 : boxH);
      var liftW = 10 + Math.min(12, (+w.sag || 0) * 0.5);
      var c1y = Math.max(3, ay + (down ? liftW : -liftW));
      var c2y = Math.max(3, by + (down ? -liftW : liftW));
      svg += '<path d="M' + ax + ' ' + ay + ' C ' + ax + ' ' + c1y.toFixed(1) + ' ' + bx + ' ' + c2y.toFixed(1) + ' ' + bx + ' ' + by +
        '" fill="none" stroke="' + esc(w.color) + '" stroke-width="1.8" stroke-linecap="round"/>';
    });
    parts.forEach(function (p) {
      var q = posByUid[p.uid];
      var selected = (p === selPart);
      svg += '<rect x="' + q.x + '" y="' + q.y + '" width="' + boxW + '" height="' + boxH +
        '" rx="6" fill="' + (selected ? '#1b2b3a' : '#182231') + '" stroke="' + (selected ? '#5cb8c4' : '#4a5d75') +
        '" stroke-width="' + (selected ? '1.6' : '1') + '"/>';
      svg += '<text x="' + (q.x + 8) + '" y="' + (q.y + 16) +
        '" fill="#dbe6f2" font-family="system-ui,sans-serif" font-size="11" font-weight="600">' +
        esc(String(p.meta.name).slice(0, 18)) + '</text>';
      svg += '<text x="' + (q.x + 8) + '" y="' + (q.y + 29) +
        '" fill="#7f90a5" font-family="ui-monospace,monospace" font-size="8.5">' +
        esc(p.meta.id) + ' · ' + (p.pins ? p.pins.length : 0) + ' pins</text>';
    });
    svg += '</svg>';
    host.innerHTML = svg;
  }

  /* =====================================================================
   * 15. Wiring sliders, UI bindings, lifecycle + boot
   * ===================================================================== */
  function resetArcHandles() {
    if (!selWire) return;
    var w = selWire;
    w.userEdited = true;
    w.tension = 0.4;
    applyArcParams(w);
    rebuildWireTube(w);
    updateInspector();
    dirty = true;
    toast('Arc handles reset');
    serial('Reset arc handles for ' + w.label);
  }
  function suspendRuntime(reason) {
    if (glLost) return;
    for (var i = 0; i < wires.length; i++) {
      var w = wires[i];
      if (w.prim) disposePrimitive(gl, w.prim);
      w.prim = null;
      w.scratch = null;
      w.dirty = true;
    }
    GC.suspend(); // deletes pooled GL buffers + nulls typed arrays; unreferenced entries dropped
    if (wires.length) serial('Visibility cleanup (' + reason + '): ' + wires.length + ' wire tubes released.');
    dirty = true;
  }
  function resumeRuntime(reason) {
    if (glLost) return;
    var pending = GC.resume(); // re-streams referenced entries whose buffers were freed
    for (var i = 0; i < wires.length; i++) {
      if (!wires[i].removed) rebuildWireTube(wires[i]);
    }
    dirty = true;
    serial('Resumed (' + reason + '): ' + pending + ' entries re-streamed, ' + wires.length + ' wire tubes rebuilt.');
  }

  function bindUI() {
    $('loadRepo').addEventListener('click', function () { loadRepo($('repo').value, false); });
    $('repo').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        this.blur();
        loadRepo(this.value, false);
      }
    });
    $('btnParts').addEventListener('click', toggleDrawer);
    $('btnCloseParts').addEventListener('click', closeDrawer);
    $('btnWire').addEventListener('click', toggleWireMode);
    $('btnSweep').addEventListener('click', manualSweep);
    $('btnClear').addEventListener('click', clearBench);
    $('btnResetArc').addEventListener('click', resetArcHandles);
    $('btnDelWire').addEventListener('click', function () {
      if (selWire) removeWire(selWire);
      else toast('No wire selected');
    });

    $('pins').addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.pin-chip[data-pin]') : null;
      if (!btn || !selPart) return;
      handlePinTap(selPart, parseInt(btn.getAttribute('data-pin'), 10));
    });
    $('wireLog').addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var del = t.closest('[data-del]');
      if (del) {
        var w0 = findWire(parseInt(del.getAttribute('data-del'), 10));
        if (w0) removeWire(w0);
        return;
      }
      var item = t.closest('.wire-item[data-wire]');
      if (!item) return;
      var w = findWire(parseInt(item.getAttribute('data-wire'), 10));
      if (w) selectWire(w, w.owner || null);
    });

    var tabs = document.querySelectorAll('#dock .tab');
    for (var ti = 0; ti < tabs.length; ti++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          var target = tab.getAttribute('data-tab');
          for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j] === tab);
          var panes = { code: 'dockCode', serial: 'dockSerial', schem: 'dockSchem' };
          for (var k in panes) {
            var el = $(panes[k]);
            if (el) el.classList.toggle('active', k === target);
          }
          if (target === 'serial') {
            var s = $('dockSerial');
            if (s) s.scrollTop = s.scrollHeight;
          } else if (target === 'schem') {
            refreshSchematic();
          } else {
            refreshCode();
          }
        });
      })(tabs[ti]);
    }

    ['sag', 'lift', 'tens'].forEach(function (id) {
      $(id).addEventListener('input', function () {
        if (!selWire) return;
        var w = selWire;
        w.userEdited = true;
        if (id === 'sag') w.sag = +this.value;
        else if (id === 'lift') w.lift = +this.value;
        else w.tension = +this.value;
        if (id === 'tens') { makeDefaultHandles(w); w.dirty = true; }
        else applyArcParams(w);
        rebuildWireTube(w);
        $('sagVal').textContent = (+w.sag).toFixed(1);
        $('liftVal').textContent = (+w.lift).toFixed(1);
        $('tensVal').textContent = (+w.tension).toFixed(2);
        dirty = true;
      });
    });

    window.addEventListener('resize', function () { dirty = true; });
    if (window.ResizeObserver) {
      new ResizeObserver(function () { dirty = true; }).observe($('stage'));
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) suspendRuntime('visibilitychange');
      else resumeRuntime('visibilitychange');
    });
    document.addEventListener('contextmenu', function (e) {
      if (e.target && e.target.closest && e.target.closest('#stage')) e.preventDefault();
    });

    cv.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      glLost = true;
      serial('WebGL context lost — releasing references; buffers rebuild on restore.');
      GC.contextLost();
      for (var i = 0; i < wires.length; i++) {
        wires[i].prim = null;
        wires[i].scratch = null;
        wires[i].dirty = true;
      }
      staticFloor = null;
      pinCube = null;
      dirty = true;
    });
    cv.addEventListener('webglcontextrestored', function () {
      try {
        glLost = false;
        initGLResources();
        GC.resume();
        for (var i = 0; i < wires.length; i++) {
          if (!wires[i].removed) rebuildWireTube(wires[i]);
        }
        dirty = true;
        serial('WebGL context restored — program, floor and streamed buffers rebuilt.');
      } catch (err) {
        serial('WebGL restore failed: ' + (err.message || err));
      }
    });
  }

  function init() {
    $('repo').value = baseUrl;
    try {
      initGLResources();
    } catch (err) {
      $('hint').textContent = 'WebGL init failed: ' + (err.message || err);
      serial('WebGL init failed: ' + (err.message || err));
      return;
    }
    bindUI();
    updateWireButton();
    renderCats();
    renderLibrary();
    updateGCUI();
    updateInspector();
    serial('PocketBench boot — plain JS workbench, zero bundled meshes.');
    try {
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      var renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      serial('GPU: ' + renderer + ' · DPR cap ' + MAX_DPR + ' · ' + Math.round(1000 / FRAME_MS) + ' FPS cap');
    } catch (e) {}
    serial('AssetGC: cap ' + kb(GC.capBytes) + ' KB · TTL ' + Math.round(GC.ttlMs / 1000) + ' s · LRU + manual sweep · window.benchGC ready');
    requestAnimationFrame(loop);
    loadRepo($('repo').value, true);
    setTimeout(fadeHint, 8000);
    setInterval(function () {
      if (!document.hidden && !glLost) GC.sweep(false);
    }, 10000);
  }
  init();
})();
