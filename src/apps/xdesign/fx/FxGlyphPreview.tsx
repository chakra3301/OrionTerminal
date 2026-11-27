import { useEffect, useRef, useState } from "react";
import type { FxLayer } from "./fxModel";
import { rasterizeSource, sourceRasterKey } from "./fxRaster";
import { GLYPH_PRESETS, GLYPH_SPRITE_TILE, GLYPH_SPRITE_VERSION } from "./fxGlyph";

export function FxGlyphPreview({ layer }: { layer: FxLayer }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const key = sourceRasterKey(layer,1,1);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    void rasterizeSource(layer,1,1).then(atlas => {
      if(cancelled || !atlas) return;
      const ctx=canvas.current?.getContext("2d");
      if(!ctx)return;
      ctx.clearRect(0,0,512,80);
      const packed = Boolean(layer.params.sprite) && Number(layer.params.renderVersion) >= GLYPH_SPRITE_VERSION;
      const tile = packed ? GLYPH_SPRITE_TILE : atlas.height;
      const columns = atlas.width / tile;
      const slots = columns * (atlas.height / tile);
      for(let i=0;i<8;i++){
        const slot=Math.round(i/7*(slots-1));
        ctx.drawImage(atlas, (slot % columns) * tile, Math.floor(slot / columns) * tile, tile, tile, i * 64, 8, 64, 64);
      }
    }).catch(()=>{if(!cancelled)setFailed(true);});
    return()=>{cancelled=true;};
  },[key]);
  const label=layer.params.sprite ? String(layer.params.sprite).split(/[\\/]/).pop() : GLYPH_PRESETS.find(p=>p.value===layer.params.preset)?.label ?? "Custom";
  return <figure className="xd-fx-glyph-preview"><div><canvas ref={canvas} hidden={failed} width={512} height={80} role="img" aria-label={`${label} glyph sprite preview`} />{failed && <span>Sprite unavailable</span>}</div><figcaption>{label}</figcaption></figure>;
}
