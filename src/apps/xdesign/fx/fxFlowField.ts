/** Integrate a unit-speed direction field. The four phase-modulated waves
 * approximate the curvature observed with an independent UV calibration ramp. */
export const flowField = `
float flowWave(vec2 p,vec4 carrier,vec4 modulator,vec2 phase){
 return carrier.w*sin(dot(p,carrier.xy)+carrier.z+phase.x
    +modulator.w*sin(dot(p,modulator.xy)+modulator.z+phase.y));
}
float flowHeading(vec2 p,float phase){
 float heading=1.64-2.48*phase;
 heading+=flowWave(p,vec4(-4.58,4.29,-1.30,5.42),vec4(-1.69,-3.64,-1.73,1.15),phase*vec2(-1.06,3.07));
 heading+=flowWave(p,vec4(5.18,10.49,2.58,3.04),vec4(-1.29,-.51,-.05,11.30),phase*vec2(-1.13,1.82));
 heading+=flowWave(p,vec4(1.28,4.82,-2.74,1.96),vec4(.56,1.09,.98,5.86),phase*vec2(1.87,-.61));
 heading+=flowWave(p,vec4(-11.64,-6.70,2.93,.69),vec4(7.15,-4.05,-.04,.76),phase*vec2(-.66,-.88));
 return heading;
}
vec4 fxRevisedMain(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 relative=(uv-center)*vec2(1.,-1.);
 float orientation=radians(u_angle-180.);
 mat2 rotation=fxRotate2(orientation);
 vec2 point=rotation*relative;
 float scale=exp2((u_fieldScale-.5)*4.);
 float phase=u_phase*4.+uTime*u_speed*(u_renderVersion>4.5?.34:u_trackMouse);
 for(int i=0;i<8;i++){
  float direction=flowHeading(point*aspect*scale,phase);
  point+=vec2(cos(direction),sin(direction))*u_amount*.1555/8.;
 }
 vec2 displacement=fxRotate2(-orientation)*point-relative;
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.85,max(.001,u_mixRadius),length(relative*aspect)));
 if(u_invert>.5)area=1.-area;
 return texture(uTex,uv+displacement*vec2(1.,-1.)*area*u_mix);
}
`;
