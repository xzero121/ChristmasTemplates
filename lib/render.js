/* Shared rendering + utilities for templater.html and Bulk Image Generator.html.
 * One implementation of text layout so the editor preview, single export and
 * bulk export always produce identical output. Exposes window.LetterKit. */
(function (global) {
  'use strict';

  // Inner padding of an overlay box in the editor (CSS padding: 6px).
  const PAD = 6;

  const FONTS = [
    'Abril Fatface', 'Almendra Display', 'Amatic SC', 'Anton', 'Architects Daughter', 'Arvo', 'Asset',
    'Bebas Neue', 'Bitter', 'Bungee Shade', 'Butcherman', 'Cabin', 'Caveat', 'Courgette', 'Creepster',
    'Crimson Text', 'Dancing Script', 'Diplomata SC', 'Eater', 'Emblema One', 'Ewert', 'Fascinate',
    'Fascinate Inline', 'Flavors', 'Fontdiner Swanky', 'Freckle Face', 'Great Vibes', 'Handlee',
    'Henny Penny', 'Indie Flower', 'Jolly Lodger', 'Kaushan Script', 'Lato', 'Lobster', 'Merriweather',
    'Montserrat', 'Mountains of Christmas', 'New Rocker', 'Nosifer', 'Noto Sans', 'Nunito', 'Open Sans',
    'Oswald', 'Pacifico', 'Parisienne', 'Patrick Hand', 'Permanent Marker', 'Piedra', 'Playfair Display',
    'Poppins', 'PT Sans', 'Quicksand', 'Raleway', 'Ranchers', 'Righteous', 'Roboto', 'Rubik Beastly',
    'Rubik Moonrocks', 'Rye', 'Sancreek', 'Satisfy', 'Shadows Into Light', 'Snowburst One', 'Ubuntu'
  ];
  const SERIF = new Set(['Arvo', 'Bitter', 'Crimson Text', 'Merriweather', 'Playfair Display']);
  const SANS = new Set(['Anton', 'Cabin', 'Lato', 'Montserrat', 'Noto Sans', 'Nunito', 'Open Sans', 'Oswald',
    'Poppins', 'PT Sans', 'Quicksand', 'Raleway', 'Roboto', 'Ubuntu']);

  const presetFonts = FONTS.map(n => ({
    label: n,
    value: `"${n}", ${SERIF.has(n) ? 'serif' : SANS.has(n) ? 'sans-serif' : 'cursive'}`,
    web: true
  })).concat([
    { label: 'Arial (system)', value: 'Arial, Helvetica, sans-serif' },
    { label: 'Courier New (system)', value: '"Courier New", Courier, monospace' },
    { label: 'Georgia (system)', value: 'Georgia, serif' },
    { label: 'Impact (system)', value: 'Impact, Charcoal, sans-serif' },
    { label: 'Monotype Corsiva (system, Windows only)', value: '"Monotype Corsiva", cursive' },
    { label: 'Times New Roman (system)', value: '"Times New Roman", Times, serif' },
    { label: 'Trebuchet MS (system)', value: '"Trebuchet MS", sans-serif' },
    { label: 'Verdana (system)', value: 'Verdana, Geneva, sans-serif' }
  ]).sort((a, b) => a.label.localeCompare(b.label));

  // Google rejects the whole request if a font is asked for an axis it lacks, so list axes per font.
  const ITAL_WGHT = new Set(['Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Raleway', 'Poppins', 'Merriweather',
    'Playfair Display', 'PT Sans', 'Noto Sans', 'Nunito', 'Ubuntu', 'Cabin', 'Crimson Text', 'Bitter', 'Arvo']);
  const WGHT = new Set(['Oswald', 'Quicksand', 'Dancing Script', 'Amatic SC', 'Caveat', 'Mountains of Christmas']);

  function googleFontsHref() {
    const fam = FONTS.map(n => {
      const base = 'family=' + n.replace(/ /g, '+');
      if (ITAL_WGHT.has(n)) return base + ':ital,wght@0,400;0,700;1,400;1,700';
      if (WGHT.has(n)) return base + ':wght@400;700';
      return base;
    });
    return 'https://fonts.googleapis.com/css2?' + fam.join('&') + '&display=swap';
  }

  // Resolves once the Google Fonts stylesheet (and so its @font-face rules) is in place.
  // document.fonts.load() can only wait for faces that are already declared.
  let fontsCssReady = Promise.resolve();
  function injectGoogleFonts() {
    if (document.getElementById('lk-gfonts')) return fontsCssReady;
    const l = document.createElement('link');
    l.id = 'lk-gfonts';
    l.rel = 'stylesheet';
    l.href = googleFontsHref();
    fontsCssReady = new Promise(resolve => {
      l.onload = resolve;
      l.onerror = () => { console.warn('Google Fonts could not be loaded (offline?)'); resolve(); };
      setTimeout(resolve, 10000);
    });
    document.head.appendChild(l);
    return fontsCssReady;
  }

  function primaryFamily(fontFamily) {
    const m = String(fontFamily || '').match(/^\s*"?([^",]+)"?/);
    return m ? m[1].trim() : '';
  }

  function fontString(f, scale) {
    return `${f.italic ? 'italic ' : ''}${f.bold ? '700' : '400'} ${f.fontSize * (scale || 1)}px ${f.fontFamily}`;
  }

  /** Wait until every font used by `fields` is loaded. Returns names that are unavailable. */
  async function ensureFonts(fields) {
    await fontsCssReady;
    const missing = new Set();
    const seen = new Set();
    for (const f of fields || []) {
      const key = fontString(f, 1);
      if (seen.has(key)) continue;
      seen.add(key);
      try { await document.fonts.load(key, 'AaBb'); } catch (_) { /* ignore */ }
      if (!document.fonts.check(key, 'AaBb')) missing.add(primaryFamily(f.fontFamily));
    }
    // A system font (e.g. Monotype Corsiva) passes check() even when absent, so probe by width.
    for (const f of fields || []) {
      const fam = primaryFamily(f.fontFamily);
      if (!fam || missing.has(fam)) continue;
      if (!isFamilyAvailable(fam)) missing.add(fam);
    }
    return [...missing];
  }

  const probeCtx = document.createElement('canvas').getContext('2d');
  const availCache = new Map();
  function isFamilyAvailable(fam) {
    if (availCache.has(fam)) return availCache.get(fam);
    const s = 'mmmmmmmmmmlliWW@#0';
    let ok = false;
    for (const base of ['monospace', 'serif', 'sans-serif']) {
      probeCtx.font = `72px ${base}`;
      const a = probeCtx.measureText(s).width;
      probeCtx.font = `72px "${fam}", ${base}`;
      if (probeCtx.measureText(s).width !== a) { ok = true; break; }
    }
    // Don't cache negatives: a web font may still be downloading.
    if (ok) availCache.set(fam, ok);
    return ok;
  }

  function resolveTemplate(tpl, vars) {
    if (!tpl) return '';
    return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
  }

  function fieldText(f, vars) {
    if (f.template !== undefined) return resolveTemplate(f.template, vars);
    if (f.varKey) return vars[f.varKey] ?? '';
    return '';
  }

  /** Word-wrap text, honouring explicit newlines and breaking words longer than maxWidth. */
  function layoutLines(ctx, text, maxWidth) {
    const out = [];
    const paragraphs = String(text ?? '').replace(/\r/g, '').split('\n');
    for (const para of paragraphs) {
      if (para.trim() === '') { out.push(''); continue; }
      const words = para.split(/\s+/).filter(Boolean);
      let line = '';
      for (let word of words) {
        // Break over-long words character by character (matches CSS word-break: break-word).
        while (maxWidth > 0 && ctx.measureText(word).width > maxWidth && word.length > 1) {
          if (line) { out.push(line); line = ''; }
          let cut = word.length - 1;
          while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) cut--;
          out.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const test = line ? line + ' ' + word : word;
        if (maxWidth > 0 && line && ctx.measureText(test).width > maxWidth) {
          out.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      out.push(line);
    }
    return out;
  }

  function alignX(align, width) {
    return align === 'center' ? width / 2 : align === 'right' ? width : 0;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      if (!src) { reject(new Error('No background image')); return; }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Background image could not be loaded'));
      img.src = src;
    });
  }

  function applyTextStyle(ctx, f, scale) {
    ctx.font = fontString(f, scale);
    ctx.textBaseline = 'top';
    ctx.textAlign = f.align === 'center' ? 'center' : f.align === 'right' ? 'right' : 'left';
    if ('letterSpacing' in ctx) ctx.letterSpacing = ((f.letterSpacing || 0) * scale) + 'px';
  }

  /**
   * Render a template to a data URL.
   * tpl: {bg, bgNatural:{w,h}, fields}; vars: {KEY: value}
   * opts: {type:'PNG'|'JPEG'|'WebP'|'SVG', quality, scale}
   */
  async function render(tpl, vars, opts = {}) {
    const type = opts.type || 'PNG';
    const scale = opts.scale || 1;
    const fields = tpl.fields || [];
    await ensureFonts(fields);
    const img = await loadImage(tpl.bg);
    const W = (tpl.bgNatural && tpl.bgNatural.w) || img.naturalWidth;
    const H = (tpl.bgNatural && tpl.bgNatural.h) || img.naturalHeight;

    if (type === 'SVG') {
      const svg = renderSVG(tpl, vars, scale, W, H);
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    const cvs = document.createElement('canvas');
    cvs.width = Math.round(W * scale);
    cvs.height = Math.round(H * scale);
    const ctx = cvs.getContext('2d');
    if (type === 'JPEG') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cvs.width, cvs.height); }
    ctx.drawImage(img, 0, 0, cvs.width, cvs.height);

    for (const f of fields) {
      ctx.save();
      ctx.translate((f.x + PAD) * scale, (f.y + PAD) * scale);
      applyTextStyle(ctx, f, scale);
      const maxWidth = (f.w - PAD * 2) * scale;
      const lh = f.fontSize * (f.lineHeight || 1.2) * scale;
      const lines = layoutLines(ctx, fieldText(f, vars), maxWidth);
      const x = alignX(f.align, maxWidth);
      if (f.strokeWidth > 0) {
        ctx.lineWidth = f.strokeWidth * scale;
        ctx.strokeStyle = f.strokeColor || '#000';
        ctx.lineJoin = 'round';
        lines.forEach((l, i) => l && ctx.strokeText(l, x, i * lh));
      }
      ctx.fillStyle = f.color || '#fff';
      lines.forEach((l, i) => l && ctx.fillText(l, x, i * lh));
      ctx.restore();
    }

    const mime = type === 'JPEG' ? 'image/jpeg' : type === 'WebP' ? 'image/webp' : 'image/png';
    return cvs.toDataURL(mime, opts.quality ?? 0.92);
  }

  function escapeXML(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function renderSVG(tpl, vars, scale, W, H) {
    const w = W * scale, h = H * scale;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;
    svg += `<image href="${tpl.bg}" width="${w}" height="${h}" preserveAspectRatio="none"/>`;
    const ctx = document.createElement('canvas').getContext('2d');
    for (const f of tpl.fields || []) {
      applyTextStyle(ctx, f, scale);
      const maxWidth = (f.w - PAD * 2) * scale;
      const lh = f.fontSize * (f.lineHeight || 1.2) * scale;
      const lines = layoutLines(ctx, fieldText(f, vars), maxWidth);
      const x0 = (f.x + PAD) * scale, y0 = (f.y + PAD) * scale;
      const anchor = f.align === 'center' ? 'middle' : f.align === 'right' ? 'end' : 'start';
      const tx = x0 + alignX(f.align, maxWidth);
      const common = `font-family="${escapeXML(f.fontFamily)}" font-size="${f.fontSize * scale}"` +
        ` letter-spacing="${(f.letterSpacing || 0) * scale}" text-anchor="${anchor}" dominant-baseline="text-before-edge"` +
        (f.bold ? ' font-weight="700"' : '') + (f.italic ? ' font-style="italic"' : '');
      svg += '<g>';
      lines.forEach((l, i) => {
        if (!l) return;
        const y = y0 + i * lh;
        if (f.strokeWidth > 0) {
          svg += `<text x="${tx}" y="${y}" ${common} fill="none" stroke="${escapeXML(f.strokeColor || '#000')}" stroke-width="${f.strokeWidth * scale}" stroke-linejoin="round">${escapeXML(l)}</text>`;
        }
        svg += `<text x="${tx}" y="${y}" ${common} fill="${escapeXML(f.color || '#fff')}">${escapeXML(l)}</text>`;
      });
      svg += '</g>';
    }
    return svg + '</svg>';
  }

  /** RFC-4180-ish CSV parser: quoted fields, escaped quotes, newlines inside quotes, BOM. */
  function parseCSV(text) {
    text = String(text).replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
        } else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur.trim()); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur.trim()); cur = '';
        if (row.some(v => v !== '')) rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur.trim());
    if (row.some(v => v !== '')) rows.push(row);
    return rows;
  }

  /** Parse CSV text into {headers, rows:[{header:value}]}. */
  function csvToObjects(text) {
    const rows = parseCSV(text);
    if (!rows.length) return { headers: [], rows: [] };
    const headers = rows[0].map(h => h.trim());
    const data = rows.slice(1).map(r => {
      const o = {};
      headers.forEach((h, i) => { if (h) o[h] = r[i] ?? ''; });
      return o;
    });
    return { headers: headers.filter(Boolean), rows: data };
  }

  /** Find a template by name: exact (case-insensitive) first, then unique partial match. */
  function matchTemplate(templates, value) {
    const v = String(value || '').trim().toLowerCase();
    if (!v) return -1;
    const exact = templates.findIndex(t => t.name.toLowerCase() === v);
    if (exact >= 0) return exact;
    const partial = templates
      .map((t, i) => ({ i, n: t.name.toLowerCase() }))
      .filter(t => t.n.includes(v) || v.includes(t.n));
    // Prefer the longest name so "letter-10" wins over "letter-1".
    partial.sort((a, b) => b.n.length - a.n.length);
    return partial.length ? partial[0].i : -1;
  }

  function sanitizeFilename(name, max = 60) {
    return String(name || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').substring(0, max) || 'file';
  }

  /** Normalise a loaded template JSON to just what rendering needs. */
  function normalizeTemplate(data) {
    return {
      bg: data.bg || null,
      bgNatural: data.bgNatural || { w: 0, h: 0 },
      variables: data.variables || {},
      fields: Array.isArray(data.fields) ? data.fields : []
    };
  }

  function readFile(file, as) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('Could not read ' + file.name));
      as === 'dataURL' ? r.readAsDataURL(file) : r.readAsText(file);
    });
  }

  function dataURLToBytes(url) {
    const [head, body] = url.split(',');
    if (/;base64/.test(head)) {
      const bin = atob(body);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    return new TextEncoder().encode(decodeURIComponent(body));
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadDataURL(url, filename) {
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }

  /** Zip [{name, data:dataURL}] and download. Requires JSZip. */
  async function downloadZip(files, zipName) {
    const zip = new JSZip();
    const used = new Set();
    for (const f of files) {
      let n = f.name, k = 2;
      while (used.has(n)) n = f.name.replace(/(\.[^.]+)$/, `-${k++}$1`);
      used.add(n);
      zip.file(n, dataURLToBytes(f.data));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), zipName);
  }

  global.LetterKit = {
    PAD, presetFonts, injectGoogleFonts, fontString, primaryFamily, ensureFonts, isFamilyAvailable,
    resolveTemplate, fieldText, layoutLines, render, renderSVG, parseCSV, csvToObjects, matchTemplate,
    sanitizeFilename, normalizeTemplate, readFile, loadImage, downloadBlob, downloadDataURL, downloadZip,
    escapeXML
  };
})(window);
