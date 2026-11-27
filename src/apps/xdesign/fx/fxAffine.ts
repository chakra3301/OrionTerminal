export type FxAffine = [number, number, number, number, number, number];

/** Self-contained so the exact same math can ship in standalone playback. */
export function createAffineMath() {
  type Matrix = [number, number, number, number, number, number];
  const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
  const multiply = (a: Matrix, b: Matrix): Matrix => [
    a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1],
    a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3],
    a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5],
  ];
  const inverse = (m: Matrix): Matrix => {
    const d = m[0]*m[3]-m[1]*m[2];
    if (Math.abs(d) < 1e-8) return identity();
    return [m[3]/d, -m[1]/d, -m[2]/d, m[0]/d,
      (m[2]*m[5]-m[3]*m[4])/d, (m[1]*m[4]-m[0]*m[5])/d];
  };
  const point = (m: Matrix, x: number, y: number): [number, number] => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
  const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
  const around = (x: number, y: number, sx: number, sy: number, degrees: number, aspect: number): Matrix => {
    const r=degrees*Math.PI/180, c=Math.cos(r), s=Math.sin(r);
    return multiply(translate(x,y), multiply([c*sx,s*sx*aspect,-s*sy/aspect,c*sy,0,0],translate(-x,-y)));
  };
  const group = (p: Record<string, number | string | number[]>, aspect: number): Matrix => {
    const n=(k: string, d: number) => typeof p[k]==="number" && Number.isFinite(p[k]) ? p[k] as number : d;
    const ox=n("originX",.5), oy=n("originY",.5);
    return multiply(translate(n("x",.5)-ox,n("y",.5)-oy),around(ox,oy,n("scaleX",1),n("scaleY",1),n("rotation",0),aspect));
  };
  // UI coordinates run downward, texture coordinates upward.
  const uv = (m: Matrix): number[] => [m[0],-m[1],0,-m[2],m[3],0,m[2]+m[4],1-m[3]-m[5],1];
  return { identity, multiply, inverse, point, translate, around, group, uv };
}

export const affine = createAffineMath();
