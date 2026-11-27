/* CPU projection, picking and GPU endpoints must use the same displacement. */
export const driftGLSL=`
uniform float ambientStrength;
vec3 drift(vec3 p){
  vec3 fine=vec3(sin(p.y*.38+time*.12),sin(p.z*.4+time*.105),cos(p.x*.3+time*.09))*.026;
  vec3 swim=vec3(sin(time*.27+p.x*.91+p.z*.63)*.13,sin(time*.21+p.y*1.13+p.x*.57+1.7)*.11,cos(time*.24+p.z*.83+p.y*.69)*.09);
  return p+fine+swim*ambientStrength;
}
`;
export function driftInto(out,x,y,z,t,strength=0){
  return out.set(x+Math.sin(y*.38+t*.12)*.026+Math.sin(t*.27+x*.91+z*.63)*.13*strength,
    y+Math.sin(z*.4+t*.105)*.026+Math.sin(t*.21+y*1.13+x*.57+1.7)*.11*strength,
    z+Math.cos(x*.3+t*.09)*.026+Math.cos(t*.24+z*.83+y*.69)*.09*strength);
}
