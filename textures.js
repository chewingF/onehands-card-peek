(() => {
  'use strict';

  // Draw in the card's physical 5:7 aspect ratio. Power-of-two storage keeps
  // the fine engraving mipmapped on WebGL 1 as well as WebGL 2.
  const width = 500;
  const height = 700;
  const paper = '#f4eddb';
  const ink = '#202426';
  const red = '#a42936';
  const wine = '#853b3b';
  const cream = '#f3dfb7';

  function canvas(w, h) {
    const image = document.createElement('canvas');
    image.width = w;
    image.height = h;
    return image;
  }

  function rng(seed) {
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function surface(pixelWidth, stock, paint) {
    const image = canvas(pixelWidth, 1024);
    const ctx = image.getContext('2d');
    ctx.scale(image.width / width, image.height / height);
    ctx.fillStyle = stock;
    ctx.fillRect(0, 0, width, height);
    paint(ctx);
    return image;
  }

  function path(ctx, data, fill, stroke, lineWidth = 2) {
    const shape = new Path2D(data);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(shape);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke(shape);
    }
  }

  function suit(ctx, type, x, y, size, inverted = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 100, size / 100);
    if (inverted) ctx.rotate(Math.PI);
    if (type === 'diamond') {
      path(ctx, 'M0 -55 Q18 -21 44 0 Q18 22 0 55 Q-18 22 -44 0 Q-18 -21 0 -55Z', red);
    } else if (type === 'club') {
      path(ctx, 'M-5 12 C-23 40 -50 27 -50 5 C-50 -17 -24 -23 -11 -9 C-33 -33 -18 -53 0 -53 C20 -53 33 -33 11 -9 C25 -23 50 -17 50 5 C50 28 23 40 5 12 Q6 33 20 44 L20 49 L-20 49 L-20 44 Q-6 32 -5 12Z', ink);
    } else throw new RangeError('基础皮肤缺少花色 ' + type);
    ctx.restore();
  }

  function indices(ctx, {rank, suit: type}) {
    ctx.save();
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = type === 'diamond' ? red : ink;
      ctx.textAlign = 'center';
      ctx.font = 'bold 78px Georgia, "Times New Roman", serif';
      ctx.fillText(rank, 39, 72);
      suit(ctx, type, 39, 111, 38);
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
    }
    ctx.restore();
  }

  function faceArtwork(ctx, face) {
    if (face.key === 'Ad') {
      suit(ctx, 'diamond', width / 2, height / 2, 144);
    } else if (face.key === '9c') {
      for (const x of [156, 344]) {
        [121, 273, 427, 579].forEach((y, i) => suit(ctx, 'club', x, y, 69, i > 1));
      }
      suit(ctx, 'club', 250, 350, 69);
    } else throw new RangeError('基础皮肤缺少牌面 ' + face.key);
  }

  function rosette(ctx, x, y, radius, petals, amplitude, phases, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    for (let wave = 0; wave < phases; wave++) {
      ctx.beginPath();
      const steps = 480;
      for (let j = 0; j <= steps; j++) {
        const a = j * Math.PI * 2 / steps;
        const r = radius + amplitude * Math.cos(petals * a + wave * Math.PI * 2 / phases);
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  function back(ctx) {
    ctx.fillStyle = wine;
    ctx.fillRect(18, 18, width - 36, height - 36);
    ctx.save();
    ctx.beginPath();
    ctx.rect(32, 32, width - 64, height - 64);
    ctx.clip();
    const step = 36;
    ctx.strokeStyle = '#d2a58e';
    ctx.lineWidth = 1.15;
    for (let row = -20; row <= 20; row++) {
      for (let col = -8; col <= 8; col++) {
        const x = width / 2 + col * step + (row % 2) * step / 2;
        const y = height / 2 + row * step / 2;
        for (const direction of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x - step / 2, y);
          ctx.quadraticCurveTo(x, y + direction * step * .56, x + step / 2, y);
          ctx.stroke();
        }
      }
    }
    // Interlace the leaf shapes with a perpendicular strand.
    const pattern = canvas(72, 72);
    const tile = pattern.getContext('2d');
    tile.strokeStyle = '#c89983';
    tile.lineWidth = 1.4;
    for (let y = 0; y <= 72; y += 36) {
      for (let x = 0; x <= 72; x += 36) {
        tile.beginPath();
        tile.moveTo(x, y - 18);
        tile.quadraticCurveTo(x + 11, y, x, y + 18);
        tile.quadraticCurveTo(x - 11, y, x, y - 18);
        tile.stroke();
      }
    }
    ctx.fillStyle = ctx.createPattern(pattern, 'repeat');
    ctx.fillRect(32, 32, width - 64, height - 64);
    ctx.save();
    for (let end = 0; end < 2; end++) {
      ctx.fillStyle = wine;
      ctx.beginPath();
      ctx.arc(250, 139, 58, 0, 2 * Math.PI);
      ctx.fill();
      rosette(ctx, 250, 139, 48, 9, 9, 4, cream);
      rosette(ctx, 250, 139, 24, 5, 10, 3, cream);
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
    }
    ctx.restore();
    ctx.fillStyle = wine;
    ctx.beginPath();
    ctx.arc(250, 350, 95, 0, 2 * Math.PI);
    ctx.fill();
    rosette(ctx, 250, 350, 77, 16, 15, 6, cream);
    rosette(ctx, 250, 350, 46, 8, 13, 4, cream);
    rosette(ctx, 250, 350, 20, 4, 9, 3, cream);
    ctx.restore();
    for (const [inset, thickness] of [[21, 1.5], [27, 2.5], [34, 1.4]]) {
      ctx.strokeStyle = cream;
      ctx.lineWidth = thickness;
      ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
    }
  }

  function felt() {
    const image = canvas(256, 256);
    const ctx = image.getContext('2d');
    const texture = ctx.createImageData(image.width, image.height);
    const next = rng(37);
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const offset = (y * image.width + x) * 4;
        const weave = Math.sin((x + y * 2) * Math.PI / 4) * 2;
        const lint = (next() + next() + next() - 1.5) * 13 + weave;
        texture.data[offset] = 28 + lint * .62;
        texture.data[offset + 1] = 70 + lint;
        texture.data[offset + 2] = 57 + lint * .91;
        texture.data[offset + 3] = 255;
      }
    }
    ctx.putImageData(texture, 0, 0);
    return image;
  }

  const classic = Object.freeze({paper, drawBack: back, drawFace: faceArtwork, drawIndices: indices});

  function createArtwork(cards, overrides = classic) {
    const skin = {...classic, ...overrides};
    const back = surface(512, skin.paper, skin.drawBack);
    const faces = new Map();
    for (const {face} of cards) {
      if (faces.has(face.key)) continue;
      faces.set(face.key, surface(1024, skin.paper, ctx => {
        // Isolate the illustration's transforms and clipping from the corner print.
        ctx.save();
        skin.drawFace(ctx, face);
        ctx.restore();
        skin.drawIndices(ctx, face);
      }));
    }
    return {back, faces};
  }

  window.PeekTextures = Object.freeze({classic, createArtwork, felt});
})();
