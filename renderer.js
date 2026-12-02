(() => {
  'use strict';

  // Dimensions in inches. Both skins and the cut edge belong to one closed mesh.
  const width = 2.5, height = 3.5, thickness = .012, radius = .12;
  const columns = 32, rows = 56, stride = 8;
  const faceVertices = (columns + 1) * (rows + 1);
  const faceIndices = columns * rows * 6;
  const clamp = n => Math.max(0, Math.min(1, n));
  const cornerInset = radius * (1 - Math.SQRT1_2);
  const defaultGrip = Object.freeze({x:-width/2 + cornerInset, z:height/2 - cornerInset});
  const fan = .10;
  const stackOffset = .285, stackDepth = .10, spreadDepth = .075;
  // Each spread slot leaves .09 inches of felt between its inner edge and the center.
  const spreadOffset = (width*Math.cos(fan) + height*Math.sin(fan))/2 + .09;
  const smooth = t => { t = clamp(t); return t*t*(3-2*t); };

  function makeMesh() {
    const flat = new Float32Array(faceVertices * 2);
    const vertices = new Float32Array(faceVertices * 2 * stride);
    const indices = [];
    for (let j = 0; j <= rows; j++) {
      let z;
      if (j <= 6) z = radius * (1 - Math.cos(Math.PI * j / 12));
      else if (j >= rows - 6) z = height - radius * (1 - Math.cos(Math.PI * (rows - j) / 12));
      else z = radius + (height - 2 * radius) * (j - 6) / (rows - 12);
      const edge = Math.max(0, radius - Math.min(z, height - z));
      const inset = radius - Math.sqrt(Math.max(0, radius * radius - edge * edge));
      for (let i = 0; i <= columns; i++) {
        const x = inset + (width - 2 * inset) * i / columns;
        const k = j * (columns + 1) + i;
        flat[k * 2] = x - width / 2;
        flat[k * 2 + 1] = z - height / 2;
        for (const offset of [0, faceVertices]) {
          const uv = (k + offset) * stride + 6;
          vertices[uv] = x / width;
          vertices[uv + 1] = offset ? 1 - z / height : z / height;
        }
        if (i > 0 && j > 0) {
          const a = k - columns - 2, b = a + 1, c = k - 1;
          indices.push(a, c, b, b, c, k);
        }
      }
    }
    for (let i = 0; i < faceIndices; i += 3) {
      indices.push(faceVertices + indices[i], faceVertices + indices[i + 2], faceVertices + indices[i + 1]);
    }
    const border = [];
    for (let i = 0; i <= columns; i++) border.push(i);
    for (let j = 1; j <= rows; j++) border.push(j * (columns + 1) + columns);
    for (let i = columns - 1; i >= 0; i--) border.push(rows * (columns + 1) + i);
    for (let j = rows - 1; j > 0; j--) border.push(j * (columns + 1));
    for (let i = 0; i < border.length; i++) {
      const a = border[i], b = border[(i + 1) % border.length];
      indices.push(a, b, a + faceVertices, b, b + faceVertices, a + faceVertices);
    }
    return {flat, vertices, indices:new Uint16Array(indices), border};
  }

  function turnFrame(grip, flip, yaw) {
    // The loose sheet rises about the far short edge. A side grip gives the
    // first half of the lift a slight roll before both hands would square it.
    const dx = grip.x / (width / 2), dz = .64 + .34 * grip.z / (height / 2);
    const norm = Math.hypot(dx, dz), x = dx / norm, z = dz / norm;
    const extent = Math.abs(x) * width / 2 + z * height / 2;
    const eased = flip*flip*(3-2*flip);
    const pitch = .5*Math.PI*flip, roll = .23*dx*Math.sin(Math.PI*flip)*(1-flip);
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const cy = Math.cos(yaw*(1-eased)), sy = Math.sin(yaw*(1-eased));
    const travel = height/2 * (cp - 1);
    return {x,z,extent,centerX:sy*travel,centerZ:cy*travel,
      centerY:height/2*sp + width/2*Math.abs(cp*sr),
      xx:cy*cr-sy*sp*sr, xy:-cy*sr-sy*sp*cr, xz:sy*cp,
      yx:cp*sr, yy:cp*cr, yz:sp,
      zx:-sy*cr-cy*sp*sr, zy:sy*sr-cy*sp*cr, zz:cy*cp};
  }

  // Project the loaded shape onto the sheet's rest lengths. The coarse material
  // lattice carries membrane tension; the finer display mesh follows it smoothly.
  const across = 14, lengthwise = 20, latticeWidth = across + 1;
  function makeLattice() {
    const pairs = [], lengths = [];
    const position = new Float64Array(latticeWidth * (lengthwise + 1) * 3);
    function connect(i, j, length) {
      pairs.push(3*i, 3*j);
      lengths.push(length);
    }
    const du = width / across, dv = height / lengthwise;
    const diagonal = Math.hypot(du, dv);
    for (let j = 0; j <= lengthwise; j++) {
      for (let i = 0; i <= across; i++) {
        const k = j * latticeWidth + i;
        if (i) connect(k, k-1, du);
        if (j) connect(k, k-latticeWidth, dv);
        if (i && j) {
          connect(k, k-latticeWidth-1, diagonal);
          connect(k-1, k-latticeWidth, diagonal);
        }
      }
    }
    return {position, movable:new Uint8Array(position.length/3),
      pairs:new Uint16Array(pairs), lengths:new Float64Array(lengths)};
  }
  function relaxLattice({position, movable, pairs, lengths}) {
    for (let pass = 0; pass < 70; pass++) {
      // Alternate the sweep to avoid a left- or right-handed bias.
      for (let j = 0; j < lengths.length; j++) {
        const i = pass % 2 ? lengths.length-1-j : j;
        const a = pairs[2*i], b = pairs[2*i+1];
        const moveA = movable[a/3], moveB = movable[b/3];
        if (!moveA && !moveB) continue;
        const x = position[b] - position[a];
        const y = position[b+1] - position[a+1];
        const z = position[b+2] - position[a+2];
        const correction = (1 - lengths[i] / Math.sqrt(x*x + y*y + z*z)) / (moveA+moveB);
        position[a]   += moveA*correction*x;
        position[a+1] += moveA*correction*y;
        position[a+2] += moveA*correction*z;
        position[b]   -= moveB*correction*x;
        position[b+1] -= moveB*correction*y;
        position[b+2] -= moveB*correction*z;
      }
      for (let k = 1; k < position.length; k += 3) {
        position[k] = Math.max(0, position[k]);
      }
    }
  }
  // Uniform cubic interpolation with one-sided tangents at the material edges.
  function weights(t, i, last) {
    const w = [-.5*t*(1-t)*(1-t), (1-t)*(1+t-1.5*t*t),
      .5*t*(1+4*t-3*t*t), -.5*t*t*(1-t)];
    if (i === 0) {
      w[1] += 2*w[0];
      w[2] -= w[0];
      w[0] = 0;
    }
    if (i === last-1) {
      w[2] += 2*w[3];
      w[1] -= w[3];
      w[3] = 0;
    }
    return w;
  }
  function makeInterpolation(flat) {
    const nodes = new Uint16Array(faceVertices*16), coeffs = new Float32Array(nodes.length);
    for (let k = 0; k < faceVertices; k++) {
      const u = (flat[2*k]/width + .5) * across;
      const v = (flat[2*k+1]/height + .5) * lengthwise;
      const i = Math.min(across-1, Math.max(0, Math.floor(u)));
      const j = Math.min(lengthwise-1, Math.max(0, Math.floor(v)));
      const wx = weights(u-i, i, across), wz = weights(v-j, j, lengthwise);
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) {
          const index = k*16 + 4*a + b;
          const column = Math.min(across, Math.max(0, i+b-1));
          const row = Math.min(lengthwise, Math.max(0, j+a-1));
          nodes[index] = 3 * (column + latticeWidth*row);
          coeffs[index] = wx[b] * wz[a];
        }
      }
    }
    return {nodes, coeffs};
  }

  // Locate a straight contact line by the area it actually covers on the rounded card.
  // Grip and pressure are usually constant through a stroke, including its release.
  function pressureLine(mesh, dx, dz, extent, fraction) {
    const saved = mesh.pressure;
    if (saved && saved.dx===dx && saved.dz===dz && saved.fraction===fraction) return saved.cut;
    const outline = mesh.border.map(index => {
      const x = mesh.flat[2*index], z = mesh.flat[2*index+1];
      return {s:dx*x + dz*z, t:-dz*x + dx*z};
    });
    function areaBehind(cut) {
      let area = 0;
      let previous = outline[outline.length-1];
      for (const current of outline) {
        const from = Math.min(cut, previous.s), to = Math.min(cut, current.s);
        if (to !== from) {
          const slope = (current.t-previous.t)/(current.s-previous.s);
          const fromT = previous.t + (from-previous.s)*slope;
          const toT = previous.t + (to-previous.s)*slope;
          area += (to-from) * (fromT+toT) / 2;
        }
        previous = current;
      }
      return Math.abs(area);
    }
    const wanted = fraction * areaBehind(extent);
    let lo = -extent, hi = extent;
    for (let pass = 0; pass < 20; pass++) {
      const center = (lo+hi)/2;
      if (areaBehind(center) < wanted) lo = center;
      else hi = center;
    }
    const cut = (lo+hi)/2;
    mesh.pressure = {dx, dz, fraction, cut};
    return cut;
  }

  function shape(mesh, peel, flip, grip, pinned, hardness, yaw) {
    const pose = turnFrame(grip, flip, yaw), {x:dx,z:dz,extent} = pose;
    const gripS = dx * grip.x + dz * grip.z, gripT = -dz * grip.x + dx * grip.z;
    const sideExtent = dz * width / 2 + Math.abs(dx) * height / 2;
    const overhang = Math.min(Math.abs(dx) < .0001 ? Infinity :
      (width / 2 - Math.sign(dx) * grip.x) / Math.abs(dx), (height / 2 - grip.z) / dz);
    const nearEdge = clamp(1 - overhang / 1.4);
    const support = pressureLine(mesh, dx, dz, extent, clamp(pinned));
    const loadedLength = Math.max(.001, gripS - support);
    const strength = gripS > support ? peel * (1 - flip) ** 2 : 0;
    const {min, max} = window.PeekCards.hardnessRange;
    const rigidity = clamp((hardness - min) / (max - min));
    // Hard stock spreads curvature over a longer, broader span with a flatter tip.
    const peak = strength * (1.10 + (1.94 - .85*rigidity) * nearEdge);
    const broadBend = .10 + .24*rigidity;
    const curlStart = .61 - .22*rigidity;
    // Sample fibres parallel to the pull. Integrating unit tangents keeps
    // their lengths fixed. The long shallow tail transfers load to the far half.
    // Material extending beyond a side grip can drape back towards the felt.
    const steps = 104, lanes = 20, pitch = steps + 1;
    const ds = 2 * extent / steps, dt = 2 * sideExtent / lanes;
    const table = mesh.bendTable || (mesh.bendTable = new Float64Array((lanes+1) * pitch * 2));
    for (let lane = 0; lane <= lanes; lane++) {
      const transverse = -sideExtent + lane * dt - gripT;
      const envelope = Math.exp(-transverse * transverse / (.68 + .85*rigidity));
      const attenuation = 1 - (.30 - .16*rigidity) * (1-envelope);
      const t0 = transverse + gripT;
      const edgeS = Math.min((height/2 - dx*t0)/dz, Math.abs(dx)<.0001 ? Infinity :
        (width/2 + Math.sign(dx)*dz*t0)/Math.abs(dx));
      const freeLip = Math.max(0,edgeS-gripS);
      const droop = clamp((freeLip-.09)/1.12);
      let along = -extent, rise = 0;
      const start = 2 * lane * pitch;
      table[start] = along; table[start+1] = 0;
      for (let k = 1; k <= steps; k++) {
        const s = -extent + (k-.5) * ds, t = clamp((s - support) / loadedLength);
        // Smooth curvature ramps up along the material and relaxes under the finger.
        const local = clamp((t - curlStart - .05*(1-envelope)) / (1-curlStart + .03*(1-envelope)));
        let theta = peak * (broadBend*t*(2-t) + (1-broadBend)*local*local*(3-2*local));
        if (s > gripS && droop > 0) {
          const tail = clamp((s - gripS) / (.32 + .23*nearEdge));
          theta -= droop * (peak + strength*.34) * tail * tail * (3-2*tail);
        }
        theta *= attenuation;
        if (rise + ds * Math.sin(theta) < 0) theta = Math.asin(-rise / ds);
        along += ds * Math.cos(theta);
        rise = Math.max(0, rise + ds * Math.sin(theta));
        const at = start + 2*k;
        table[at] = along; table[at+1] = rise;
      }
    }
    const lattice = mesh.lattice || (mesh.lattice = makeLattice());
    const positions = lattice.position;
    for (let node = 0; node < positions.length/3; node++) {
      const u = ((node % latticeWidth)/across - .5) * width;
      const v = (Math.floor(node / latticeWidth)/lengthwise - .5) * height;
      const s = dx*u + dz*v, t = -dz*u + dx*v;
      const k = 3*node;
      lattice.movable[node] = s > support ? 1 : 0;
      if (!lattice.movable[node]) {
        positions[k] = u;
        positions[k+1] = 0;
        positions[k+2] = v;
        continue;
      }
      const row = (t+sideExtent)/dt, col = (s+extent)/ds;
      const a = Math.max(0, Math.min(lanes-1, Math.floor(row)));
      const b = Math.max(0, Math.min(steps-1, Math.floor(col)));
      const f = col-b, g = row-a, p = 2*(a*pitch + b), q = p + 2*pitch;
      const s0 = table[p] + f*(table[p+2]-table[p]), s1 = table[q] + f*(table[q+2]-table[q]);
      const h0 = table[p+1] + f*(table[p+3]-table[p+1]), h1 = table[q+1] + f*(table[q+3]-table[q+1]);
      const along = s0 + g*(s1-s0), y = h0 + g*(h1-h0);
      positions[k] = dx*along - dz*t;
      positions[k+1] = y;
      positions[k+2] = dz*along + dx*t;
    }
    if (strength > 0) relaxLattice(lattice);
    const {vertices, flat} = mesh;
    const {nodes, coeffs} = mesh.interp || (mesh.interp = makeInterpolation(flat));
    const center = mesh.mid || (mesh.mid = new Float64Array(faceVertices*3));
    for (let i = 0; i < faceVertices; i++) {
      let x=0, y=0, z=0;
      for (let j=i*16; j<i*16+16; j++) {
        const k = nodes[j], weight = coeffs[j];
        x += weight * positions[k];
        y += weight * positions[k+1];
        z += weight * positions[k+2];
      }
      const u = flat[2*i], v = flat[2*i+1];
      const clearance = dx*u + dz*v - support;
      // Reconstruct the exact boundary between coarse grid nodes. The narrow
      // transition also stops cubic interpolation from making dents in the clamp.
      const t = clamp(clearance/.14), free = t*t*(3-2*t);
      center[3*i] = u + free * (x-u);
      center[3*i+1] = free * Math.max(0, y);
      center[3*i+2] = v + free * (z-v);
    }
    let lowest = Infinity;
    for (let i = 0; i < faceVertices; i++) {
      // The derivatives of the relaxed mid-surface give both skins their common normal.
      const row = Math.floor(i/(columns+1)), col = i%(columns+1);
      const left = 3*(col ? i-1 : i), right = 3*(col<columns ? i+1 : i);
      const back = 3*(row ? i-columns-1 : i), front = 3*(row<rows ? i+columns+1 : i);
      const ux = center[right] - center[left];
      const uy = center[right+1] - center[left+1];
      const uz = center[right+2] - center[left+2];
      const vx = center[front] - center[back];
      const vy = center[front+1] - center[back+1];
      const vz = center[front+2] - center[back+2];
      const fixed = dx*flat[2*i] + dz*flat[2*i+1] <= support;
      const normalX = fixed ? 0 : vy*uz - vz*uy;
      const normalY = fixed ? 1 : vz*ux - vx*uz;
      const normalZ = fixed ? 0 : vx*uy - vy*ux;
      const norm = Math.hypot(normalX, normalY, normalZ);
      const nx = (pose.xx*normalX + pose.xy*normalY + pose.xz*normalZ)/norm;
      const ny = (pose.yx*normalX + pose.yy*normalY + pose.yz*normalZ)/norm;
      const nz = (pose.zx*normalX + pose.zy*normalY + pose.zz*normalZ)/norm;
      const u = center[3*i], v = center[3*i+1], w = center[3*i+2];
      const x = pose.xx*u + pose.xy*v + pose.xz*w + pose.centerX;
      const y = pose.yx*u + pose.yy*v + pose.yz*w;
      const z = pose.zx*u + pose.zy*v + pose.zz*w + pose.centerZ;
      for (let skin = 0; skin <= 1; skin++) {
        const k = (i + skin * faceVertices) * stride, sign = skin ? -1 : 1;
        const layer = sign * thickness / 2;
        vertices[k] = x + layer*nx;
        vertices[k + 1] = y + layer*ny;
        vertices[k + 2] = z + layer*nz;
        vertices[k + 3] = sign*nx;
        vertices[k + 4] = sign*ny;
        vertices[k + 5] = sign*nz;
        lowest = Math.min(lowest, vertices[k + 1]);
      }
    }
    // Account for the physical thickness as the supporting edge changes sides.
    for (let k = 1; k < vertices.length; k += stride) vertices[k] -= lowest;
  }

  const inkVaryings = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    varying highp vec2 vUV;
    #else
    varying mediump vec2 vUV;
    #endif
    varying mediump vec3 vNormal, vPosition;
    varying mediump float vLayerGap;`;
  const vertexSource = `
    attribute vec3 aPosition, aNormal;
    attribute vec2 aUV;
    attribute float aLayerGap;
    uniform mat4 uCamera;
    uniform vec4 uDealPose;
    uniform vec2 uShadowOffset;
    uniform mediump int uMaterial;
    ${inkVaryings}
    void main() {
      float c = cos(uDealPose.w), s = sin(uDealPose.w);
      mat2 turn = mat2(c,-s,s,c);
      vec3 p = aPosition;
      p.xz = turn * p.xz;
      p += uDealPose.xyz;
      vPosition = p;
      if (uMaterial == 3) {
        p.xz += p.y * uShadowOffset;
        p.y = 0.0;
      }
      gl_Position = uCamera * vec4(p, 1.0);
      vUV = aUV;
      vNormal = aNormal;
      vNormal.xz = turn * aNormal.xz;
      vLayerGap = aLayerGap;
    }`;
  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    ${inkVaryings}
    uniform mediump int uMaterial;
    uniform sampler2D uInk;
    uniform vec3 uEye;
    uniform vec4 uOtherFrame;
    uniform float uContactLayer;
    vec3 printedInk() {
      #ifdef FACE_FILTER_FALLBACK
      if (uMaterial == 1) {
        // Cover the screen pixel at four subpixel positions. At a grazing angle,
        // use a finer mip to retain the strokes running across its footprint.
        vec2 dx = dFdx(vUV), dy = dFdy(vUV);
        vec2 a = .375*dx + .125*dy, b = .125*dx - .375*dy;
        // Normalize first so the area is representable on mediump hardware.
        vec2 extent = max(abs(dx), abs(dy));
        float scale = max(max(extent.x, extent.y), .0001);
        vec2 x = dx/scale, y = dy/scale;
        float area = abs(x.x*y.y - x.y*y.x);
        float major2 = max(dot(x,x), dot(y,y));
        float bias = log2(clamp(area/max(major2, .0001), .25, .5));
        return .25 * (texture2D(uInk,vUV+a,bias).rgb + texture2D(uInk,vUV-a,bias).rgb
                    + texture2D(uInk,vUV+b,bias).rgb + texture2D(uInk,vUV-b,bias).rgb);
      }
      #endif
      return texture2D(uInk,vUV).rgb;
    }
    void main() {
      if (uMaterial == 3) {
        gl_FragColor = vec4(.011,.031,.021,.072);
      } else if (uMaterial == 2) {
        vec3 edgeInk = mix(vec3(.83,.78,.66),vec3(.70,.65,.56),abs(uContactLayer));
        gl_FragColor = vec4(edgeInk,1.0);
      } else {
        vec3 n = normalize(vNormal);
        vec3 light = normalize(vec3(-.45,.89,.42));
        vec3 eye = normalize(uEye - vPosition);
        float diffuse = max(dot(n, light), 0.0);
        float sheen = pow(max(dot(n, normalize(eye + light)), 0.0), 27.0);
        vec3 ink = printedInk();
        // The inside surfaces receive a narrow contact shadow along the other card's rim.
        if ((uMaterial == 0 && uContactLayer > 0.0) || (uMaterial == 1 && uContactLayer < 0.0)) {
          vec2 uv = vec2(vUV.x, uMaterial == 0 ? vUV.y : 1.0-vUV.y);
          vec2 local = (uv-.5) * vec2(${width},${height});
          vec2 other = uOtherFrame.xy + vec2(dot(local,uOtherFrame.zw),
            dot(local,vec2(-uOtherFrame.w,uOtherFrame.z)));
          vec2 q = abs(other) - vec2(${width/2-radius},${height/2-radius});
          float edge = length(max(q,0.0)) + min(max(q.x,q.y),0.0) - ${radius};
          // A touching edge casts a tight line. Light reaches further between separated sheets.
          float gap = max(0.0,vLayerGap);
          float penumbra = .42*gap;
          float shadow = .25 * (1.0-smoothstep(-.006-penumbra,.021+penumbra,edge))
                       + .09 * (1.0-smoothstep(-.008-penumbra,.055+penumbra,edge));
          ink *= 1.0 - abs(uContactLayer)*shadow/(1.0+16.0*gap);
        }
        gl_FragColor = vec4(ink * (.72 + .28 * diffuse) + vec3(.055,.049,.034) * sheen,1.0);
      }
    }`;

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }

  function cameraMatrix(aspect, leftFlip, rightFlip, side, gather = 0) {
    // Framing both support edges keeps the hand still while either card peels.
    // A single standing card keeps enough elevation to see the face-down one.
    const left = smooth(leftFlip), rightFlipEase = smooth(rightFlip);
    const opened = (left + rightFlipEase)/2, mixed = Math.abs(left - rightFlipEase);
    const az = side * (.53*(1-opened) + .13*opened);
    const pitch = (.66 - .31*side)*(1-opened) + (.045 + .045*side)*opened;
    const cx = Math.cos(az), sx = Math.sin(az), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const right = [cx,0,-sx], up = [-sx * sp,cp,-cx * sp], heading = [sx * cp,sp,cx * cp];
    const packed = smooth(gather)*(1-opened);
    const tz = -height/2*opened, ty = .49 + 1.26*opened - .08*mixed + .48*packed;
    const distance = 11;
    const turning = Math.sin(Math.PI*opened);
    const spreadSpan = 2*spreadOffset + 4.30, stackSpan = 5.38;
    const spanX = spreadSpan + (stackSpan-spreadSpan)*packed + .65*side*(1-opened) - .48*opened + .56*mixed + .72*turning;
    const spanY = 4.17 + .10*opened + 1.36*mixed + .42*turning + .40*packed;
    const span = Math.max(spanY, spanX/aspect);
    const focal = 2 * distance / span;
    const near = 1, far = 20;
    const a = (far + near) / (far - near), b = 2 * far * near / (far - near);
    const mat = new Float32Array(16);
    for (let i = 0; i < 3; i++) {
      mat[4*i] = right[i] * focal / aspect;
      mat[4*i+1] = up[i] * focal;
      mat[4*i+2] = -heading[i] * a;
      mat[4*i+3] = -heading[i];
    }
    mat[12] = -right[2]*tz * focal / aspect;
    mat[13] = -(up[1]*ty + up[2]*tz) * focal;
    mat[15] = distance + heading[1]*ty + heading[2]*tz;
    mat[14] = mat[15] * a - b;
    return {mat, eye:[heading[0]*distance,heading[1]*distance+ty,heading[2]*distance+tz]};
  }

  // Rest areas weight the printed paper equally at every camera angle and pose.
  function makeLiftMeasure({flat, indices, vertices}) {
    const areas = new Float64Array(faceIndices / 3);
    const heights = new Float64Array(faceVertices);
    let total = 0;
    for (let i = 0; i < faceIndices; i += 3) {
      const a = 2 * indices[i], b = 2 * indices[i+1], c = 2 * indices[i+2];
      const du = flat[b] - flat[a], dv = flat[b+1] - flat[a+1];
      const area = .5 * Math.abs(du * (flat[c+1] - flat[a+1]) - dv * (flat[c] - flat[a]));
      areas[i / 3] = area;
      total += area;
    }
    return function liftedFraction(thresholdMm) {
      const cutoff = thresholdMm / 25.4;
      for (let i = 0; i < faceVertices; i++) {
        const y = i * stride + 1;
        heights[i] = Math.min(vertices[y], vertices[y + faceVertices * stride]);
      }
      let liftedArea = 0;
      for (let i = 0; i < faceIndices; i += 3) {
        const a = heights[indices[i]], b = heights[indices[i+1]], c = heights[indices[i+2]];
        const high = Math.max(a, b, c), low = Math.min(a, b, c);
        if (cutoff >= high) continue;
        let fraction = 1;
        if (cutoff > low) {
          // A plane cuts off a similar triangle at either the highest or lowest corner.
          const mid = a + b + c - high - low;
          if (cutoff >= mid) fraction = (high - cutoff) ** 2 / ((high - low) * (high - mid));
          else fraction -= (cutoff - low) ** 2 / ((high - low) * (mid - low));
        }
        liftedArea += areas[i / 3] * fraction;
      }
      return liftedArea / total;
    };
  }

  function makeSheet() {
    const local = makeMesh();
    const world = {...local, vertices:new Float32Array(local.vertices)};
    return {local, world, layerGap:new Float32Array(faceVertices*2), projected:new Float64Array(faceVertices*2*3),
      measure:makeLiftMeasure(world)};
  }

  function bendSheet(sheet, index, {peel, flip, grip = defaultGrip}, pinned, hardness) {
    peel = clamp(peel); flip = clamp(flip);
    const old = sheet.input;
    if (old && peel === old.peel && flip === old.flip && grip.x === old.grip.x &&
        grip.z === old.grip.z && pinned === old.pinned && hardness === old.hardness) return false;
    // The lower card slides out of the overlap on the felt before its edge rises.
    const motion = Math.max(peel,flip);
    sheet.release = index === 1 ? smooth(motion/.105) : 0;
    const free = index === 1 ? smooth((motion-.105)/.14) : 1;
    shape(sheet.local, peel*free, flip*free, grip, pinned, hardness, index ? -fan : fan);
    sheet.minX = Infinity; sheet.maxX = -Infinity;
    const vertices = sheet.local.vertices;
    for (let k = 0; k < vertices.length; k += stride) {
      sheet.minX = Math.min(sheet.minX,vertices[k]);
      sheet.maxX = Math.max(sheet.maxX,vertices[k]);
    }
    sheet.input = {peel,flip,grip,pinned,hardness};
    return true;
  }

  function handLayout(sheets) {
    const [upper, lower] = sheets;
    const lf = smooth(upper.input.flip), rf = smooth(lower.input.flip);
    const lx = -spreadOffset - .17*lf;
    let rx = spreadOffset + .17*rf;
    const leftEdge = lx + upper.maxX;
    rx += lower.release * Math.max(0,leftEdge - rx - lower.minX + .04);
    return {lx,rx,lz:-spreadDepth*(1-lf),rz:spreadDepth*(1-rf),
      contact:1-smooth((rx+lower.minX-leftEdge)/.12)};
  }

  function placeSheet(sheet, index, layout) {
    const {lx,rx,lz,rz,contact} = layout;
    const vertices = sheet.world.vertices;
    vertices.set(sheet.local.vertices);
    const x = index ? rx : lx, z = index ? rz : lz;
    const c = Math.cos(-fan), s = Math.sin(-fan);
    for (let k = 0; k < vertices.length; k += stride) {
      vertices[k] += x; vertices[k+2] += z;
      if (index || !contact) continue;
      // Only the part of the upper sheet resting on the lower sheet's
      // footprint sits a paper thickness above the felt. Feather its free lip.
      const dx = vertices[k]-rx, dz = vertices[k+2]-rz;
      const localX = c*dx-s*dz, localZ = s*dx+c*dz;
      const outside = Math.max(Math.abs(localX)-width/2, Math.abs(localZ)-height/2);
      vertices[k+1] += (thickness+.0006)*contact*(1-smooth((outside-.055)/.19));
    }
  }

  function packetLayout(gather, flip, crossed = false) {
    const f = smooth(flip), gathered = gather*(1-smooth((flip-.12)/.88));
    // Keep physical layer order through the stack. Only the destination slots change.
    return [-1,1].map(stackSide => {
      const spreadSide = crossed ? -stackSide : stackSide;
      const restX = spreadSide*(spreadOffset + .17*f);
      const x = restX + (stackSide*stackOffset-restX)*gathered;
      const z = (spreadSide*spreadDepth*(1-gather) - stackSide*stackDepth*gather)*(1-f);
      const yaw = -(spreadSide*fan*(1-gather) + stackSide*.015*gather)*(1-f);
      return {x,z,c:Math.cos(yaw),s:Math.sin(yaw)};
    });
  }

  // The fingers supply a common guide curve. Each sheet can slip along it
  // and spring away from it between the pressure line and the pinched edge.
  const packetSteps = 224, packetMin = -3, packetStep = 6/packetSteps;
  function bendPacket(sheets, peel, flip, grip, pinned, hardness, gather, layout, profile,
      hardnessDifference = 0, layerLag = 0) {
    const {min,max} = window.PeekCards.hardnessRange;
    const rigid = clamp((hardness-min)/(max-min));
    const dx = (.36+.14*grip.z/(height/2))*grip.x/(width/2), dz = Math.sqrt(1-dx*dx);
    const [upper, lower] = layout;
    const centerX = (lower.x+upper.x)/2;
    const halfX = pose => (width*Math.abs(pose.c)+height*Math.abs(pose.s))/2;
    const clearance = Math.abs(upper.x-lower.x)-halfX(upper)-halfX(lower);
    const contactWeight = 1-smooth(clearance/.12);
    const support = height*(pinned-.5), tip = height*.5;
    const amount = peel*(1-smooth(flip))**2;
    const peak = (2.98-.28*rigid)*amount, broad = .13+.26*rigid;
    const leverage = tip-support;
    const pinchX = centerX + grip.x/(width/2)*Math.max(.025,width/2-Math.abs(lower.x-upper.x)/2-.045);
    const pinchZ = grip.z/tip*(tip-Math.abs(lower.z-upper.z)/2-.045);
    const turnLoad = Math.sin(Math.PI*flip), load = clamp(amount+.60*turnLoad);
    const bias = Math.max(-1,Math.min(1,hardnessDifference/(max-min)));
    const lag = Math.max(-.18,Math.min(.18,layerLag))*
      Math.max(smooth(load/.19),layerLag < 0 ? 1-smooth(flip/.22) : 0);
    const slidingLag = lag*smooth(load/.16);
    const opening = gather*Math.max(0,(.32-.065*rigid+.025*Math.abs(bias))*load-.36*lag);
    const creep = gather*(.125*amount+.08*turnLoad);
    const lowerShare = .27+.16*bias;
    let slip = 0, rise = 0, previousCos = 1, previousSin = 0;
    for (let j = 0; j <= packetSteps; j++) {
      const s = packetMin+j*packetStep, t = clamp((s-support)/(tip-support));
      const curl = smooth((t-(.40-.10*rigid))/.53);
      const angle = peak*(broad*t*(2-t) + (1-broad)*curl);
      const c = Math.cos(angle), n = Math.sin(angle), k = 4*j;
      if (j) {
        slip += (.5*(previousCos+c)-1)*packetStep;
        rise += .5*(previousSin+n)*packetStep;
      }
      profile[k] = slip; profile[k+1] = rise;
      profile[k+2] = c; profile[k+3] = n;
      previousCos = c; previousSin = n;
    }
    const pitch = .5*Math.PI*flip, cp = Math.cos(pitch), sp = Math.sin(pitch);
    let lowest = Infinity;
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      if (!sheet) continue;
      const {flat} = sheet.world, pose = layout[i], isUpper = i === 0;
      const mid = sheet.packetMid || (sheet.packetMid = new Float64Array(faceVertices*3));
      for (let j = 0; j < faceVertices; j++) {
        const u = flat[2*j], v = flat[2*j+1];
        const x = pose.x+pose.c*u+pose.s*v, z = pose.z-pose.s*u+pose.c*v;
        const s = (x-centerX)*dx+z*dz;
        // No slip under the thumb pad or on the felt. Across the free span
        // the inner stock advances down its shorter arc and the outer lip
        // retracts. A moving follower can briefly trail its static shape.
        const px = x-pinchX, pz = z-pinchZ, across = Math.abs(px*dz-pz*dx);
        const awayFromPinch = smooth((Math.hypot(px,.9*pz)-.13)/.95);
        const free = smooth((s-support-.045)/(.88*leverage))*awayFromPinch;
        const loose = free*(.42+.58*smooth(across/1.35));
        const gap = loose*opening;
        const shift = loose*(isUpper ? (1-lowerShare)*creep-.42*gather*slidingLag : -lowerShare*creep);
        const row = Math.max(0,Math.min(packetSteps,(s+shift-packetMin)/packetStep));
        const k = Math.min(packetSteps-1,Math.floor(row))*4, f = row-k/4, h = 1-f;
        const slip = h*profile[k]+f*profile[k+4], rise = h*profile[k+1]+f*profile[k+5];
        const cos = h*profile[k+2]+f*profile[k+6], sin = h*profile[k+3]+f*profile[k+7];
        let contact = 0;
        if (isUpper) {
          const lx = x-lower.x, lz = z-lower.z;
          const outside = Math.max(Math.abs(lower.c*lx-lower.s*lz)-width/2,
            Math.abs(lower.s*lx+lower.c*lz)-height/2);
          contact = contactWeight*(thickness+.0006+.006*amount)*(1-smooth((outside-.055-.10*load)/.19));
        }
        // The softer sheet takes more of the curvature difference. Keep
        // the lower sheet supported while the stack is still on the felt.
        const lowerFlex = lowerShare*smooth((rise+sp*(z+tip)-.012)/.25);
        const offset = thickness/2+contact+gap*(Number(isUpper)-lowerFlex);
        const travel = slip+shift-offset*sin;
        const y = rise+offset*cos, bentZ = z+dz*travel+tip;
        mid[j*3] = x+dx*travel;
        mid[j*3+1] = cp*y+sp*bentZ;
        mid[j*3+2] = cp*bentZ-sp*y-tip+sp*thickness/2;
        sheet.layerGap[j] = sheet.layerGap[j+faceVertices] = gap;
      }
      lowest = Math.min(lowest,skinPacket(sheet.world.vertices,mid));
    }
    // While the fan pivots onto its far corners, both sheets share the
    // supporting contact. Lift the whole pair so their layer order is preserved.
    if (lowest < 0) {
      for (const sheet of sheets) {
        if (!sheet) continue;
        const vertices = sheet.world.vertices;
        for (let k = 1; k < vertices.length; k += stride) vertices[k] -= lowest;
      }
    }
  }

  // Reconstruct both skins from this sheet's own deformed mid-surface so
  // lighting, the visible edge and ray hits follow the independent curl.
  function skinPacket(vertices, mid) {
    let lowest = Infinity;
    for (let i = 0; i < faceVertices; i++) {
      const col = i%(columns+1), row = Math.floor(i/(columns+1));
      const l = 3*(col ? i-1 : i), r = 3*(col<columns ? i+1 : i);
      const b = 3*(row ? i-columns-1 : i), f = 3*(row<rows ? i+columns+1 : i);
      const ux = mid[r]-mid[l], uy = mid[r+1]-mid[l+1], uz = mid[r+2]-mid[l+2];
      const vx = mid[f]-mid[b], vy = mid[f+1]-mid[b+1], vz = mid[f+2]-mid[b+2];
      const x = vy*uz-vz*uy, y = vz*ux-vx*uz, z = vx*uy-vy*ux;
      const inv = 1/Math.hypot(x,y,z), nx = x*inv, ny = y*inv, nz = z*inv;
      for (let skin = 0; skin < 2; skin++) {
        const sign = skin ? -1 : 1, k = (i+skin*faceVertices)*stride;
        const layer = sign*thickness/2;
        vertices[k] = mid[i*3]+layer*nx;
        vertices[k+1] = mid[i*3+1]+layer*ny;
        vertices[k+2] = mid[i*3+2]+layer*nz;
        vertices[k+3] = sign*nx; vertices[k+4] = sign*ny; vertices[k+5] = sign*nz;
        lowest = Math.min(lowest,vertices[k+1]);
      }
    }
    return lowest;
  }

  function create(canvas, art, cards) {
    const gl = canvas.getContext('webgl', {alpha:true, antialias:true, depth:true, stencil:true, premultipliedAlpha:true});
    if (!gl) throw Error('此浏览器未提供 WebGL');
    // A pixel at the curl covers a long, narrow strip of ink. Let the GPU
    // filter along the strip without blurring both axes of the character.
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    const inkSamples = anisotropy ? Math.min(8, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;
    const inkOptions = inkSamples === 1 && gl.getExtension('OES_standard_derivatives') ?
      '#extension GL_OES_standard_derivatives : enable\n#define FACE_FILTER_FALLBACK\n' : '';
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,inkOptions+fragmentSource]]) {
      const shader = compile(gl, type, source);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniform = name => gl.getUniformLocation(program, name);
    const camera = uniform('uCamera'), eye = uniform('uEye'), material = uniform('uMaterial'), offset = uniform('uShadowOffset');
    const otherFrame = uniform('uOtherFrame'), contactLayer = uniform('uContactLayer');
    const dealUniform = uniform('uDealPose');
    const attributes = ['aPosition','aNormal','aUV'].map(name => gl.getAttribLocation(program, name));
    for (const location of attributes) gl.enableVertexAttribArray(location);
    const gapAttribute = gl.getAttribLocation(program, 'aLayerGap');
    gl.enableVertexAttribArray(gapAttribute);
    const sheets = cards.map(makeSheet);
    const mesh = sheets[0].local;
    // In winding order this runs from the right midpoint, around the two
    // rounded corners, to the left midpoint. Use the actual tessellated edge.
    const gripEdge = [];
    for (const i of mesh.border) {
      const x = mesh.flat[2*i], z = mesh.flat[2*i+1];
      if (z < 0) continue;
      const prev = gripEdge[gripEdge.length-1];
      gripEdge.push({x, z, arc:prev ? prev.arc + Math.hypot(x-prev.x,z-prev.z) : 0});
    }
    function along(a,b,t) {
      return {x:a.x + (b.x-a.x)*t, z:a.z + (b.z-a.z)*t, arc:a.arc + (b.arc-a.arc)*t};
    }
    function boundaryGrip(point) {
      // Looking outward from a point behind the midline gives each near-half
      // location one continuous direction to the convex edge, including corners.
      const rx = point.x, rz = point.z + .65;
      for (let i = 1; i < gripEdge.length; i++) {
        const a = gripEdge[i-1], b = gripEdge[i];
        const dx = b.x-a.x, dz = b.z-a.z, det = rx*dz-rz*dx;
        if (Math.abs(det) < 1e-10) continue;
        const u = (a.x*rz-(a.z+.65)*rx)/det;
        if (u < -1e-7 || u > 1+1e-7 || (a.x*dz-(a.z+.65)*dx)/det < 0) continue;
        return along(a,b,clamp(u));
      }
      return rx < 0 ? gripEdge[gripEdge.length-1] : gripEdge[0];
    }
    function mixGrip(from, to, t) {
      const start = from.arc ?? boundaryGrip(from).arc;
      const end = to.arc ?? boundaryGrip(to).arc;
      const arc = start + (end-start)*clamp(t);
      for (let i = 1; i < gripEdge.length; i++) {
        const a = gripEdge[i-1], b = gripEdge[i];
        if (arc <= b.arc) return along(a,b,(arc-a.arc)/(b.arc-a.arc));
      }
      return gripEdge[gripEdge.length-1];
    }
    function liftedFraction(index, thresholdMm) { return sheets[index].measure(thresholdMm); }
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    for (const sheet of sheets) {
      sheet.dealPose = new Float32Array(4);
      sheet.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices.byteLength, gl.DYNAMIC_DRAW);
      sheet.gapBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, sheet.gapBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, sheet.layerGap.byteLength, gl.DYNAMIC_DRAW);
    }
    function bindSheet(sheet) {
      gl.uniform4fv(dealUniform, sheet.dealPose);
      gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
      gl.vertexAttribPointer(attributes[0],3,gl.FLOAT,false,stride*4,0);
      gl.vertexAttribPointer(attributes[1],3,gl.FLOAT,false,stride*4,12);
      gl.vertexAttribPointer(attributes[2],2,gl.FLOAT,false,stride*4,24);
      gl.bindBuffer(gl.ARRAY_BUFFER, sheet.gapBuffer);
      gl.vertexAttribPointer(gapAttribute,1,gl.FLOAT,false,0,0);
    }
    const backKey = Symbol('back');
    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const fitsTexture = n => Number.isInteger(n) && n > 0 && n <= maxTextureSize && (n & (n-1)) === 0;
    let textures = new Map();
    function deleteTextures(map) {
      for (const texture of map.values()) gl.deleteTexture(texture);
    }
    function setArtwork(artwork) {
      const sources = new Map([[backKey, artwork.back]]);
      for (const {face} of cards) sources.set(face.key, artwork.faces.get(face.key));
      for (const [key, image] of sources) {
        if (!image || !fitsTexture(image.width) || !fitsTexture(image.height)) {
          throw Error('无效的卡牌贴图：' + (key === backKey ? '牌背' : key));
        }
      }

      // Keep the displayed set live until the complete replacement is on the GPU.
      const next = new Map();
      try {
        for (const [key, image] of sources) {
          const texture = gl.createTexture();
          if (!texture) throw Error('无法创建卡牌贴图');
          next.set(key, texture);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          if (gl.getError() !== gl.NO_ERROR) throw Error('卡牌贴图上传失败');
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.generateMipmap(gl.TEXTURE_2D);
          if (inkSamples > 1) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, inkSamples);
          if (gl.getError() !== gl.NO_ERROR) throw Error('卡牌贴图上传失败');
        }
      } catch (error) {
        deleteTextures(next);
        throw error;
      }
      deleteTextures(textures);
      textures = next;
    }
    gl.uniform1i(uniform('uInk'), 0);
    gl.clearColor(0,0,0,0);
    const stencil = gl.getContextAttributes().stencil;
    const profile = new Float64Array((packetSteps+1)*4);
    let matrix, lastLayout, lastPacket, lastAspect, lastSide, lastLeft, lastRight, lastGather, lastPoses;
    let projectionDirty = true, lastX = NaN, lastY = NaN, lastPoint = null;
    const cardAt = index => lastPoses?.[index].card || cards[index];
    function render(poses, side, pinned, gather = 0, fromIndex = 0, dealProgress = 1, crossing = 0) {
      lastPoses = poses;
      side = clamp(side);
      gather = clamp(gather);
      crossing = clamp(crossing);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0,0,w,h);
      const left = poses[0].flip, right = poses[1].flip;
      const framing = crossing > 0 ? 1-crossing : gather;
      const layers = gather > 0 || crossing > 0 ? packetLayout(framing,poses[fromIndex].flip,crossing > 0) : null;
      if (lastAspect !== w/h || side !== lastSide || left !== lastLeft || right !== lastRight || framing !== lastGather) {
        const view = cameraMatrix(w/h,left,right,side,framing);
        matrix = view.mat;
        gl.uniformMatrix4fv(camera, false, matrix);
        gl.uniform3fv(eye, view.eye);
        lastAspect = w/h; lastSide = side; lastLeft = left; lastRight = right;
        lastGather = framing;
        projectionDirty = true;
      }
      function upload(sheet) {
        gl.bindBuffer(gl.ARRAY_BUFFER,sheet.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,sheet.world.vertices);
        if (layers) {
          gl.bindBuffer(gl.ARRAY_BUFFER,sheet.gapBuffer);
          gl.bufferSubData(gl.ARRAY_BUFFER,0,sheet.layerGap);
        }
        projectionDirty = true;
      }
      if (layers) {
        const {peel,flip,grip} = poses[fromIndex];
        const hardness = (cardAt(0).hardness+cardAt(1).hardness)/2;
        const difference = cardAt(0).hardness-cardAt(1).hardness, lag = poses[0].layerLag || 0;
        const inputs = [peel,flip,grip.x,grip.z,pinned,hardness,difference,lag,gather,crossing];
        if (!lastPacket || inputs.some((value,i) => value !== lastPacket[i])) {
          bendPacket(sheets,peel,flip,grip,pinned,hardness,gather,layers,profile,difference,lag);
          sheets.forEach(upload);
          lastPacket = inputs;
        }
        lastLayout = null;
      } else {
        const changed = sheets.map((sheet,i) => bendSheet(sheet,i,poses[i],pinned,cardAt(i).hardness));
        const layout = handLayout(sheets);
        const lowerMoved = !lastLayout || layout.rx !== lastLayout.rx || layout.rz !== lastLayout.rz;
        const contactChanged = !lastLayout || layout.contact !== lastLayout.contact || (lowerMoved && layout.contact > 0);
        const upperMoved = !lastLayout || layout.lx !== lastLayout.lx || layout.lz !== lastLayout.lz || contactChanged;
        sheets.forEach((sheet,i) => {
          if (!changed[i] && !(i ? lowerMoved : upperMoved)) return;
          placeSheet(sheet,i,layout);
          upload(sheet);
        });
        lastLayout = layout;
        lastPacket = null;
      }
      // The right card reaches the felt first. Both start from the dealer's
      // side, then lose speed and rotation as they slide into the player's hand.
      sheets.forEach((sheet,i) => {
        const remaining = 1 - clamp((dealProgress-(i ? 0 : .29))/.71);
        const travel = remaining*remaining;
        const pose = sheet.dealPose;
        pose[0] = -(i ? 5.7 : 5.1)*travel;
        pose[1] = (i ? .16 : .25)*remaining;
        pose[2] = -9.2*travel;
        pose[3] = (i ? .19 : -.14)*travel;
      });
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(material,3);
      // Count each shadow sample once even where the curled surface overlaps itself.
      if (stencil) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL,0,255);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.INCR);
      }
      for (let j = 0; j < (stencil ? 7 : 1); j++) {
        gl.clear(gl.STENCIL_BUFFER_BIT);
        const t = j * 2.39996, radius = .33 * Math.sqrt(j/6);
        gl.uniform2f(offset,.38 + radius*Math.cos(t),-.27 + radius*Math.sin(t));
        for (const sheet of sheets) {
          bindSheet(sheet);
          gl.drawElements(gl.TRIANGLES,faceIndices,gl.UNSIGNED_SHORT,0);
        }
      }
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      for (let i = 0; i < sheets.length; i++) {
        bindSheet(sheets[i]);
        if (layers) {
          const here = layers[i], other = layers[1-i];
          const dx = here.x - other.x, dz = here.z - other.z;
          gl.uniform4f(otherFrame, other.c*dx-other.s*dz, other.s*dx+other.c*dz,
            other.c*here.c+other.s*here.s, other.c*here.s-other.s*here.c);
        }
        gl.uniform1f(contactLayer, (i ? 1 : -1)*smooth(framing)*smooth((dealProgress-.84)/.16));
        gl.uniform1i(material,0);
        gl.bindTexture(gl.TEXTURE_2D,textures.get(backKey));
        gl.drawElements(gl.TRIANGLES,faceIndices,gl.UNSIGNED_SHORT,0);
        gl.uniform1i(material,1);
        gl.bindTexture(gl.TEXTURE_2D,textures.get(cardAt(i).face.key));
        gl.drawElements(gl.TRIANGLES,faceIndices,gl.UNSIGNED_SHORT,faceIndices*2);
        gl.uniform1i(material,2);
        gl.drawElements(gl.TRIANGLES,mesh.border.length*6,gl.UNSIGNED_SHORT,faceIndices*4);
      }
    }

    function projectForPicking(sheet) {
      const m = matrix;
      const projected = sheet.projected, v = sheet.world.vertices;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < faceVertices * 2; i++) {
        const k = i * stride;
        const x = v[k], y = v[k+1], z = v[k+2];
        const invW = 1 / (m[3]*x + m[7]*y + m[11]*z + m[15]);
        const sx = (m[0]*x + m[4]*y + m[8]*z + m[12]) * invW;
        const sy = (m[1]*x + m[5]*y + m[9]*z + m[13]) * invW;
        projected[3*i] = sx; projected[3*i+1] = sy; projected[3*i+2] = invW;
        minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
      }
      sheet.bounds = {minX,minY,maxX,maxY};
    }
    function materialAt(sheet, px, py) {
      const {minX,minY,maxX,maxY} = sheet.bounds, projected = sheet.projected;
      if (px < minX || px > maxX || py < minY || py > maxY) return null;

      // Both skins and the thin edge can overlap. Pick the nearest visible
      // triangle first, then recover material coordinates on that sheet.
      let nearestInvW = 0, materialX = 0, materialZ = 0;
      const {indices, flat} = mesh;
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i+1] * 3, c = indices[i+2] * 3;
        const dx = px - projected[a], dy = py - projected[a+1];
        const bx = projected[b] - projected[a], by = projected[b+1] - projected[a+1];
        const cx = projected[c] - projected[a], cy = projected[c+1] - projected[a+1];
        const area = bx*cy - by*cx;
        if (area <= 0) continue; // Same back-face culling as the WebGL draw.
        const wb = (dx*cy - dy*cx) / area, wc = (bx*dy - by*dx) / area, wa = 1 - wb - wc;
        if (wa < -1e-8 || wb < -1e-8 || wc < -1e-8) continue;
        const pa = wa * projected[a+2], pb = wb * projected[b+2], pc = wc * projected[c+2];
        const invW = pa + pb + pc;
        if (invW <= nearestInvW) continue;
        nearestInvW = invW;
        const ia = (indices[i] % faceVertices) * 2, ib = (indices[i+1] % faceVertices) * 2;
        const ic = (indices[i+2] % faceVertices) * 2;
        materialX = (pa * flat[ia] + pb * flat[ib] + pc * flat[ic]) / invW;
        materialZ = (pa * flat[ia+1] + pb * flat[ib+1] + pc * flat[ic+1]) / invW;
      }
      return nearestInvW ? {x:materialX, z:materialZ, invW:nearestInvW} : null;
    }
    function hitTest(clientX, clientY) {
      if (!matrix) return null;
      if (projectionDirty) {
        sheets.forEach(projectForPicking);
        projectionDirty = false;
        lastX = NaN;
      }
      const rect = canvas.getBoundingClientRect();
      const x = 2*(clientX-rect.left)/rect.width-1, y = 1-2*(clientY-rect.top)/rect.height;
      if (x === lastX && y === lastY) return lastPoint;
      lastX = x; lastY = y; lastPoint = null;
      let depth = 0, count = 0;
      for (let i = 0; i < sheets.length; i++) {
        const hit = materialAt(sheets[i],x,y);
        if (!hit) continue;
        count++;
        if (hit.invW <= depth) continue;
        depth = hit.invW;
        lastPoint = {index:i,grip:hit.z >= -1e-7 ? boundaryGrip(hit) : null};
      }
      if (lastPoint) lastPoint.overlaps = count > 1;
      return lastPoint;
    }
    let measuringSheet;
    function gatherSpan(index, crossing = false) {
      if (!matrix) return 0;
      function screenX(gather) {
        const {mat:m} = cameraMatrix(lastAspect,0,0,lastSide,gather);
        const {x,z} = packetLayout(gather,0,crossing)[index];
        return (m[0]*x+m[8]*z+m[12])/(m[3]*x+m[11]*z+m[15]);
      }
      return Math.abs(screenX(1)-screenX(0))*canvas.getBoundingClientRect().width/2;
    }
    function dragSpan(index, grip, pinned, gather = 0) {
      if (!matrix) return 0;
      // Measure once per grab on a spare CPU mesh. Use the same piece of
      // paper and camera at both amplitudes without disturbing the drawn pose.
      measuringSheet ??= makeSheet();
      measuringSheet.input = null;
      const sampleSheets = sheets.slice();
      sampleSheets[index] = measuringSheet;
      const {flat, indices, vertices} = measuringSheet.world;
      // Locate the grab in the undeformed front skin. Its barycentric
      // weights remain valid as that triangle bends with the rest of the mesh.
      for (let i = 0; i < faceIndices; i += 3) {
        const a = indices[i], b = indices[i+1], c = indices[i+2];
        const dx = grip.x - flat[2*a], dz = grip.z - flat[2*a+1];
        const bx = flat[2*b] - flat[2*a], bz = flat[2*b+1] - flat[2*a+1];
        const cx = flat[2*c] - flat[2*a], cz = flat[2*c+1] - flat[2*a+1];
        const area = bx*cz - bz*cx;
        const wb = (dx*cz - dz*cx) / area, wc = (bx*dz - bz*dx) / area, wa = 1 - wb - wc;
        if (wa < -1e-7 || wb < -1e-7 || wc < -1e-7) continue;
        const coordinate = k => wa*vertices[a*stride+k] + wb*vertices[b*stride+k] + wc*vertices[c*stride+k];
        const screenY = peel => {
          if (gather > 0) {
            const pair = [null,null];
            pair[index] = measuringSheet;
            const layout = packetLayout(gather,0);
            bendPacket(pair,peel,0,grip,pinned,(cardAt(0).hardness+cardAt(1).hardness)/2,
              gather,layout,profile,cardAt(0).hardness-cardAt(1).hardness);
          } else {
            bendSheet(measuringSheet,index,{peel,flip:0,grip},pinned,cardAt(index).hardness);
            placeSheet(measuringSheet,index,handLayout(sampleSheets));
          }
          const x = coordinate(0), y = coordinate(1), z = coordinate(2), m = matrix;
          return (m[1]*x + m[5]*y + m[9]*z + m[13]) / (m[3]*x + m[7]*y + m[11]*z + m[15]);
        };
        const start = screenY(0), end = screenY(.65);
        return Math.max(0, end - start) * canvas.getBoundingClientRect().height / (2 * .65);
      }
      return 0;
    }
    function destroy() {
      gl.deleteBuffer(indexBuffer);
      for (const sheet of sheets) {
        gl.deleteBuffer(sheet.buffer);
        gl.deleteBuffer(sheet.gapBuffer);
      }
      deleteTextures(textures);
      gl.deleteProgram(program);
    }
    try {
      setArtwork(art);
    } catch (error) {
      destroy();
      throw error;
    }
    return {render,mixGrip,hitTest,dragSpan,gatherSpan,crossSpan:index=>gatherSpan(index,true),
      defaultGrip,liftedFraction,setArtwork,destroy};
  }
  window.CardPeekRenderer = {create};
})();
