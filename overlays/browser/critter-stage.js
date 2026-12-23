// Critter Catch's stage films (the same ones SprigCast shows, user 2026-12-23: "match the new design and animation"):
// every critter in 3D with the moves a visit needs, and the three Baskets in 3D. Each is a small AV1 film with the colour
// on the left half and the cut-out on the right, every move one after another (critter-stage/stage.json says which
// pictures belong to which move). A film is read once, when its critter comes out or a Basket is thrown, into pictures
// cut to what they show, and let go of when the stage no longer needs it. Where this browser can't read the films
// (no WebCodecs or no AV1), load() answers undefined and the overlay shows the drawn critter instead.
(() => {
  'use strict';
  const BASE = '/overlay/addons/critter-stage/';
  const MOST = 5; // films kept at once: a critter or two and the Baskets in use
  let indexLoad;
  const films = new Map();

  function index() {
    if (!indexLoad) indexLoad = fetch(`${BASE}stage.json`, { cache: 'force-cache' }).then((reply) => (reply.ok ? reply.json() : {})).catch(() => { indexLoad = undefined; return {}; });
    return indexLoad;
  }

  // WebM (Matroska) is read just far enough to find the video's codec setup and each picture.
  const MASTERS = new Set([0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]);
  function vint(bytes, at, keepMarker) {
    const first = bytes[at];
    if (first === undefined || first === 0) return undefined;
    let length = 1; while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
    if (length > 8 || at + length > bytes.length) return undefined;
    let value = keepMarker ? first : first & (0xff >> length); let unknown = (first & (0xff >> length)) === (0xff >> length);
    for (let index = 1; index < length; index += 1) { value = value * 256 + bytes[at + index]; if (bytes[at + index] !== 0xff) unknown = false; }
    return { value, length, unknown };
  }
  function demux(buffer) {
    const bytes = new Uint8Array(buffer);
    const blocks = []; let description;
    let at = 0;
    while (at < bytes.length) {
      const id = vint(bytes, at, true); if (!id) break;
      const size = vint(bytes, at + id.length, false); if (!size) break;
      const start = at + id.length + size.length;
      if (MASTERS.has(id.value)) { at = start; continue; } // its children follow straight on
      const end = size.unknown ? bytes.length : start + size.value;
      if (id.value === 0x63a2) description = bytes.slice(start, end);
      else if (id.value === 0xa3 || id.value === 0xa1) {
        const track = vint(bytes, start, false);
        if (track) { const flags = bytes[start + track.length + 2]; blocks.push({ key: id.value === 0xa3 ? (flags & 0x80) !== 0 : blocks.length === 0, data: bytes.subarray(start + track.length + 3, end) }); }
      }
      at = end;
    }
    return { blocks, description };
  }

  // A Glimmer: each colour moves the way the drawn critter's nearest colours move (SprigCast's critter_models.recolouring).
  function recolouring(pairs) {
    const plain = pairs.map((pair) => pair[0]); const glimmer = pairs.map((pair) => pair[1]);
    const table = new Float32Array(32 * 32 * 32 * 3);
    const step = 255 / 31;
    const lights = new Float32Array(pairs.length); const far = new Float32Array(pairs.length);
    for (let r = 0; r < 32; r += 1) for (let g = 0; g < 32; g += 1) for (let b = 0; b < 32; b += 1) {
      const colour = [r * step, g * step, b * step];
      let nearest = Infinity;
      for (let k = 0; k < pairs.length; k += 1) {
        const p = plain[k];
        const light = Math.min(1.7, Math.max(0.35, (colour[0] * p[0] + colour[1] * p[1] + colour[2] * p[2] + 900) / (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + 900)));
        const d = (colour[0] - light * p[0]) ** 2 + (colour[1] - light * p[1]) ** 2 + (colour[2] - light * p[2]) ** 2 + 2600 * Math.log(light) ** 2;
        lights[k] = light; far[k] = d; nearest = Math.min(nearest, d);
      }
      let total = 0; const moved = [0, 0, 0];
      for (let k = 0; k < pairs.length; k += 1) {
        const weight = Math.exp(-(far[k] - nearest) / (2 * 16 * 16)); total += weight;
        for (let c = 0; c < 3; c += 1) moved[c] += weight * (lights[k] > 1 ? 255 - (255 - glimmer[k][c]) / lights[k] ** 1.5 : glimmer[k][c] * lights[k]);
      }
      const keep = Math.min(1, Math.max(0, 1.6 - Math.sqrt(nearest) / 70)); // what no drawn colour comes near keeps its colour
      const at = ((r * 32 + g) * 32 + b) * 3;
      for (let c = 0; c < 3; c += 1) table[at + c] = (moved[c] / total - colour[c]) * keep;
    }
    for (let axis = 0; axis < 3; axis += 1) { // neighbouring colours move alike, so no speckles where two colours meet
      const copy = table.slice(); const stride = [32 * 32 * 3, 32 * 3, 3][axis];
      for (let r = 0; r < 32; r += 1) for (let g = 0; g < 32; g += 1) for (let b = 0; b < 32; b += 1) {
        const i = [r, g, b][axis]; const at = ((r * 32 + g) * 32 + b) * 3;
        const before = at - (i > 0 ? stride : 0); const after = at + (i < 31 ? stride : 0);
        for (let c = 0; c < 3; c += 1) table[at + c] = (copy[before + c] + 2 * copy[at + c] + copy[after + c]) / 4;
      }
    }
    return table;
  }

  class Film {
    constructor(name, glimmer, known) {
      this.name = name; this.glimmer = glimmer; this.known = known; this.used = performance.now();
      this.first = {}; let n = 0;
      for (const [action, count] of known.actions) { this.first[action] = [n, count]; n += count; }
      this.total = n; this.pictures = []; this.done = false;
      this.ready = this.read().catch(() => { this.pictures = []; }).finally(() => { this.done = true; });
    }

    count(action) { return this.first[action]?.[1] ?? 0; }

    /** A move's i-th picture (its last one past the end): { image, x, y } from the feet, in the film's pixels. */
    at(action, i) {
      const move = this.first[action]; if (!move) return undefined;
      this.used = performance.now();
      return this.pictures[move[0] + Math.max(0, Math.min(move[1] - 1, Math.floor(i)))];
    }

    async read() {
      const reply = await fetch(`${BASE}${this.name}.webm`, { cache: 'force-cache' });
      if (!reply.ok) throw new Error('film missing');
      const { blocks, description } = demux(await reply.arrayBuffer());
      const [wide, high] = this.known.size; const [footX, footY] = this.known.foot;
      const table = this.glimmer && Array.isArray(this.known.glimmer) && this.known.glimmer.length ? recolouring(this.known.glimmer) : undefined;
      const canvas = new OffscreenCanvas(wide * 2, high); const pen = canvas.getContext('2d', { willReadFrequently: true });
      const cuts = [];
      const decoder = new VideoDecoder({
        output: (frame) => {
          pen.drawImage(frame, 0, 0); frame.close();
          const whole = pen.getImageData(0, 0, wide * 2, high).data;
          let x0 = wide; let x1 = -1; let y0 = high; let y1 = -1;
          for (let y = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1) if (whole[(y * wide * 2 + wide + x) * 4 + 1] > 6) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
          const w = x1 - x0 + 1; const h = y1 - y0 + 1; const cut = new ImageData(w, h); const out = cut.data;
          for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
            const from = ((y0 + y) * wide * 2 + x0 + x) * 4; const to = (y * w + x) * 4;
            const alpha = whole[from + wide * 4 + 1];
            let r = whole[from]; let g = whole[from + 1]; let b = whole[from + 2];
            if (table && alpha > 6) { const at = (((r >> 3) * 32 + (g >> 3)) * 32 + (b >> 3)) * 3; r = Math.min(255, Math.max(0, r + table[at])); g = Math.min(255, Math.max(0, g + table[at + 1])); b = Math.min(255, Math.max(0, b + table[at + 2])); }
            out[to] = r; out[to + 1] = g; out[to + 2] = b; out[to + 3] = alpha > 6 ? alpha : 0;
          }
          cuts.push(createImageBitmap(cut).then((image) => ({ image, x: x0 - footX, y: y0 - footY })));
        },
        error: () => undefined,
      });
      decoder.configure({ codec: 'av01.0.08M.08', codedWidth: wide * 2, codedHeight: high, ...(description ? { description } : {}) });
      blocks.forEach((block, i) => decoder.decode(new EncodedVideoChunk({ type: block.key || i === 0 ? 'key' : 'delta', timestamp: i * 41_667, data: block.data })));
      await decoder.flush(); decoder.close();
      this.pictures = await Promise.all(cuts);
      if (this.pictures.length === 0) throw new Error('no pictures');
    }

    close() { for (const picture of this.pictures) picture.image.close?.(); this.pictures = []; }
  }

  async function supported() {
    if (typeof VideoDecoder !== 'function' || typeof OffscreenCanvas !== 'function') return false;
    try { return (await VideoDecoder.isConfigSupported({ codec: 'av01.0.08M.08', codedWidth: 536, codedHeight: 236 })).supported === true; } catch { return false; }
  }
  const canPlay = supported();

  window.THSV_CRITTER_STAGE = Object.freeze({
    /** What stage.json says of a critter ("moplet") or a Basket ("basket-jar"), or undefined. */
    async info(name) { const all = await index(); return Object.hasOwn(all, name) ? all[name] : undefined; },
    /** A critter's or a Basket's film once it is read, or undefined when it can't be (the drawn critter stands in). */
    async load(name, glimmer = false) {
      if (!/^[a-z-]{1,40}$/u.test(name) || !(await canPlay)) return undefined;
      const known = await this.info(name); if (!known) return undefined;
      const key = `${name}:${glimmer ? 'g' : ''}`;
      let film = films.get(key);
      if (!film) {
        film = new Film(name, glimmer, known); films.set(key, film);
        while (films.size > MOST) { const [oldest, kept] = films.entries().next().value; films.delete(oldest); kept.close(); }
      } else { films.delete(key); films.set(key, film); }
      await film.ready;
      return film.pictures.length ? film : undefined;
    },
    /** Lets go of every film not drawn from for idleMs. */
    rest(idleMs = 0) { const now = performance.now(); for (const [key, film] of films) if (now - film.used >= idleMs) { films.delete(key); film.close(); } },
  });
})();
