export const GLYPH_CALIBRATION_VERSION = 4;
export const GLYPH_SPRITE_VERSION = 5;
export const GLYPH_DETAIL_VERSION = 6;
export const GLYPH_DIRECTIONAL_VERSION = 7;
export const GLYPH_PATTERN_VERSION = 8;
export const GLYPH_RENDER_VERSION = 9;
export const GLYPH_SPRITE_TILE = 32;

export function glyphSpriteColumns(width: number, height: number, rows: number, columns: number): number {
  return Math.max(1, Math.min(64, Math.round(columns || (width / height) * rows)));
}

export const GLYPH_PRESETS = [
  { value: 0, label: "Custom", ramp: " .:-=+*#%@" },
  { value: 1, label: "Classic", ramp: " .:-=+*#%@" },
  { value: 2, label: "Characters", ramp: " .,'`:;!|/tfLCG08@" },
  { value: 3, label: "Unicode", ramp: " ·∙∘○◌◍◎●" },
  { value: 4, label: "Redacted", ramp: " ▏▎▍▌▋▊▉█" },
  { value: 5, label: "Squares", ramp: " ▫□▣▪■" },
  { value: 6, label: "Circles", ramp: " ·∘○◉●" },
  { value: 7, label: "CRT", ramp: " .:+░▒▓█" },
  { value: 8, label: "Stars", ramp: " ·+✧✦✳✹✺" },
  { value: 9, label: "Vertical lines", ramp: " ╵╷│║▥█" },
  { value: 10, label: "Horizontal lines", ramp: " _-─═▤█" },
  { value: 11, label: "Diagonals", ramp: " /╱╳▨▩█" },
  { value: 12, label: "Organic", ramp: "" },
  { value: 13, label: "Tilt", ramp: "" },
  { value: 14, label: "Vertical jitter", ramp: "" },
  { value: 15, label: "Horizontal jitter", ramp: "" },
  { value: 16, label: "Waffle", ramp: "" },
  { value: 17, label: "Porthole", ramp: "" },
  { value: 18, label: "Zigzag", ramp: "" },
  { value: 19, label: "Eyes", ramp: "" },
  { value: 20, label: "Blue Noiseish", ramp: "" },
] as const;

export const GLYPH_SHAPE_PRESETS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

export function glyphCellSize(scale: number): number {
  return 50 - 45 * Math.min(1, Math.max(0, scale / 100));
}

function drawDirectionalGlyph(ctx: CanvasRenderingContext2D, t: number, revised: boolean) {
  const turn = revised
    ? Math.min(1, Math.max(0, (t - .04) / .76))
    : Math.min(1, Math.max(0, (t - .12) / .46));
  const angle = Math.PI / 2 * (1 - turn) ** (revised ? 2.4 : 2);
  const width = revised
    ? (.52 + .07 * Math.sin(t * Math.PI)) * Math.min(1, t / .10)
    : .48 * Math.min(1, t / .14);
  ctx.save();
  ctx.translate(.44, .5);
  ctx.rotate(angle);
  for (const offset of [-1, 0, 1]) ctx.fillRect(offset - width / 2, -1.2, width, 2.4);
  ctx.restore();
}

/** Independently drawn tiles; no reference sprite assets ship in the app. */
export function drawGlyphShape(ctx: CanvasRenderingContext2D, preset: number, density: number, version: number): void {
  const t = Math.min(1, Math.max(0, density));
  const calibrated = version >= GLYPH_CALIBRATION_VERSION;
  const refined = version >= GLYPH_DETAIL_VERSION;
  const directional = version >= GLYPH_DIRECTIONAL_VERSION;
  const revised = version >= GLYPH_PATTERN_VERSION;
  const r = t * (refined ? 0.387 : 0.4);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  const rect = (x: number, y: number, w: number, h: number) => ctx.fillRect(x, y, w, h);
  const ellipse = (rx: number, ry: number) => {
    ctx.beginPath(); ctx.ellipse(0.5, 0.5, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  };
  if (preset === 4) {
    if(t<0.68){
      const chars=[" ","·","“",":","a","—","?","5","$"];
      ctx.font='700 0.84px "JetBrains Mono", monospace';ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillText(chars[Math.min(chars.length-1,Math.floor(t/0.68*chars.length))]!,0.5,0.52);
    } else {
      const h=0.26+(t-0.68)*0.7;rect(0,0.5-h/2,1,h);
      for(let i=0;i<4;i++)rect(i*0.25+0.12,0.5-h/2-0.07,0.025,h+0.14);
    }
  }
  else if (preset === 9 || preset === 10) {
    const width = calibrated && preset === 9 ? (refined ? Math.round(t * 18) / 18 * .765 : 0.82 * t) : .8 * t;
    if (preset === 9) rect(0.5 - width / 2, 0, width, 1);
    else rect(0, 0.5 - width / 2, 1, width);
  }
  else if (preset === 5) rect(0.5-r, 0.5-r, r*2, r*2);
  else if (preset === 6) ellipse(.4 * t, .4 * t);
  else if (preset === 7) {
    const curve = refined ? t ** .72 : Math.sqrt(t);
    const w = calibrated ? 0.87 * curve : 0.16 + t*0.67;
    const h = calibrated ? 0.97 * curve : 0.12 + t*0.82;
    ctx.beginPath(); ctx.roundRect(0.5-w/2, 0.5-h/2, w, h, Math.min(w,h)/2); ctx.fill();
  } else if (preset === 8) {
    ctx.beginPath();
    for (let i=0; i<8; i++) {
      const a=i*Math.PI/4;
      const inner = refined ? .29 * t ** .91 : t*t*Math.SQRT1_2/2;
      const radius = i%2 ? inner : refined ? .47 : .5;
      const x=0.5+Math.cos(a)*radius, y=0.5+Math.sin(a)*radius;
      if (!i) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    }
    ctx.closePath(); ctx.fill();
  } else if (preset === 11) {
    if (calibrated) {
      const step = Math.min(6, Math.floor(t * 6.8));
      const diagonalOrder = [0, 4, 2, 6];
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const phase = directional && step < 6 ? 3 : 0;
          const diagonal = (x + y + 4 - phase) % 4;
          const order = diagonalOrder[diagonal]! + (directional ? y : x) % 2;
          if (order < step) rect(x / 4, y / 4, 0.25, 0.25);
        }
      }
      return;
    }
    ctx.lineWidth = Math.max(0.008,t*0.7);
    for (let i=-1;i<=1;i++) {ctx.beginPath();ctx.moveTo(i,1);ctx.lineTo(i+1,0);ctx.stroke();}
  } else if (preset === 12) {
    ctx.beginPath();
    for (let i=0;i<=40;i++) {
      const a=i/40*Math.PI*2, radius=(refined ? t ** .92 * .44 : calibrated ? Math.pow(t, 0.79) * 0.46 : t*0.44)*(1+0.09*(1-t)*Math.sin(a*3+0.7));
      const exponent=2/(2.3+1.7*t),ca=Math.cos(a),sa=Math.sin(a);
      const x=0.5+Math.sign(ca)*Math.pow(Math.abs(ca),exponent)*radius;
      const y=0.5+Math.sign(sa)*Math.pow(Math.abs(sa),exponent)*radius;
      if (!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    ctx.closePath(); ctx.fill();
  } else if (preset === 13) {
    const width = refined ? .5 : calibrated ? 0.56 : 0.3;
    const angle = (calibrated ? 1 : -1) * Math.PI / 2 * (1-t);
    ctx.save();ctx.translate(0.5,0.5);ctx.rotate(angle);rect(-width/2,-1,width,2);ctx.restore();
  } else if (preset === 14 || preset === 15) {
    if (refined) {
      if (t < .2) return;
      const offset = .125 + Math.min(3, Math.floor(t * 5) - 1) * .25;
      for (const repeat of [-1, 0, 1]) {
        if (preset === 14) rect(offset - .13 + repeat, 0, .26, 1);
        else rect(0, 1 - offset - .13 + repeat, 1, .26);
      }
      return;
    }
    const shift=(Math.sin(Math.floor(t*7)*17.1)*0.5+0.5)*0.7+0.15;
    const w=0.025+t*0.22;
    if(preset===14)rect(shift-w/2,0,w,1);else rect(0,shift-w/2,1,w);
  } else if (preset === 16 || preset === 17) {
    rect(0,0,1,1);
    ctx.save();ctx.globalCompositeOperation="destination-out";
    const hole = calibrated ? 0.085 + 0.415 * Math.pow(1-t, 1.4) : 0.5*(1-t);
    if(preset===16)rect(0.5-hole,0.5-hole,hole*2,hole*2);else ellipse(hole,hole);
    ctx.restore();
  } else if (preset === 18) {
    ctx.lineWidth=Math.max(0.006,refined ? .413*t**1.2 : t*0.45);ctx.lineJoin="miter";
    if (calibrated) { ctx.translate(0, 1); ctx.scale(1, -1); }
    ctx.beginPath();ctx.moveTo(-0.5,0.75);ctx.lineTo(0,0.25);ctx.lineTo(0.5,0.75);ctx.lineTo(1,0.25);ctx.lineTo(1.5,0.75);ctx.stroke();
  } else if (preset === 19) {
    if (directional) {
      drawDirectionalGlyph(ctx, t, revised);
      return;
    }
    const h=0.015+t*0.48;
    ctx.beginPath();ctx.moveTo(0,0.5);ctx.bezierCurveTo(0.25,0.5-h,0.75,0.5-h,1,0.5);ctx.bezierCurveTo(0.75,0.5+h,0.25,0.5+h,0,0.5);ctx.fill();
  } else if (preset === 20) {
    if (revised) {
      // A nested sequence keeps the same perforations as neighboring levels brighten.
      const ranks = [5, 0, 12, 7, 12, 11, 8, 3, 6, 9, 10, 12, 2, 12, 1, 4];
      const thresholds = [.13, .21, .34, .43, .51, .59, .66, .73, .78, .82, .87, .91];
      for (const [i, rank] of ranks.entries()) {
        if (t >= (thresholds[rank] ?? Infinity)) rect((i % 4) / 4, Math.floor(i / 4) / 4, .25, .25);
      }
      return;
    }
    if (calibrated) {
      const ranks = directional
        ? [6, 0, 5, 8, 3, 14, 9, 4, 7, 10, 12, 15, 2, 11, 1, 13]
        : [0, 12, 4, 9, 7, 10, 15, 2, 11, 3, 8, 13, 5, 14, 6, 1];
      for (const [i, rank] of ranks.entries()) {
        if (directional && t >= .61) {
          const x = i % 4, y = Math.floor(i / 4);
          if (x !== [2, 0, 3, 1][y]) rect(x / 4, y / 4, .25, .25);
        } else if (rank + 0.5 <= t * 13) {
          rect((i % 4) / 4, Math.floor(i / 4) / 4, 1 / 4, 1 / 4);
        }
      }
    } else {
      // A stable permutation gives nested coverage without a random frame flicker.
      for(let i=0;i<64;i++)if(((i*37+17)%64+0.5)/64<=t)rect((i%8)/8,Math.floor(i/8)/8,1/8,1/8);
    }
  }
}

export function glyphRamp(preset: unknown, custom: unknown): string {
  const p = GLYPH_PRESETS.find(p => p.value === preset);
  return p && p.value !== 0 ? p.ramp : typeof custom === "string" && custom.length ? custom : GLYPH_PRESETS[0].ramp;
}
