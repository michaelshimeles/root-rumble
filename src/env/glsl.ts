/** Shared shader snippets. */
export const NOISE = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n*17.3+3.1)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<3;i++){ s+=a*vn(p); p=p*2.03+17.1; a*=.5; } return s/.875; }
float fbm5(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(.8,.6,-.6,.8)*p*2.03+17.1; a*=.5; } return s/.97; }
// anti-aliased line on every integer of x, half width w, fading out when it gets thinner than a pixel
float ln(float x,float w){ float d=abs(fract(x-.5)-.5),a=fwidth(x)+1e-5; return clamp((w-d)/a+.5,0.,1.)*clamp(1.4-a*1.4,0.,1.); }
// anti-aliased 0/1 square wave with period 1
float sq(float x){ float a=fwidth(x)+1e-5,t=abs(fract(x)-.5)-.25; return mix(clamp(t/a+.5,0.,1.),.5,clamp(a*1.6-.3,0.,1.)); }
`;

// Inverse of three's ACESFilmicToneMapping, so skies can be authored as the colour that ends up on screen.
export const ACES = /* glsl */`
const mat3 ACES_I=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
const mat3 ACES_O=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
vec3 aces(vec3 c,float e){ c=ACES_I*(c*e/.6); c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(ACES_O*c,0.,1.); }
vec3 unaces(vec3 c,float e){ vec3 y=clamp(inverse(ACES_O)*clamp(c,0.,1.),.0004,.975); vec3 A=.983729*y-1.,B=.4329510*y-.0245786,C=.238081*y+.000090537; return max(inverse(ACES_I)*((-B-sqrt(max(B*B-4.*A*C,0.)))/(2.*A)),0.)*.6/e; }
`;

export const SKY_VERT = /* glsl */`varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; gl_Position.z*=.99999; }`;

/** Painted sky, only ever drawn into the backdrop bake, so it can afford the octaves. */
export const SKY_FRAG = /* glsl */`
varying vec3 vD; uniform vec3 uTop,uMid,uLow,uGround,uSunDir,uGlow,uDisc,uLit,uShade; uniform float uExp,uMidAt,uDiscSize,uStars; uniform vec4 uCloud;
${NOISE}${ACES}
float cover(vec2 p){ float n=fbm5(p); return smoothstep(1.-uCloud.x,1.-uCloud.x+.22,n+.35*vn(p*.31)-.17); }
void main(){
  vec3 d=normalize(vD); float h=d.y,s=max(dot(d,uSunDir),0.);
  vec3 c=mix(uLow,uMid,smoothstep(0.,uMidAt,h)); c=mix(c,uTop,smoothstep(uMidAt*.7,.95,h));
  c+=uGlow*(pow(s,5.)*.3+pow(s,40.)*.45);
  if(uStars>0.&&h>0.){ vec2 q=d.xz/(h+.35)*34.,i=floor(q); vec2 o=h22(i)*.7+.15; float r=length(q-i-o),b=h21(i+7.7); c+=vec3(1.,.95,.85)*uStars*step(.72,b)*smoothstep(.09,.02,r)*(b-.6)*2.2*smoothstep(.04,.35,h); }
  float disc=smoothstep(uDiscSize,uDiscSize*.8,acos(min(s,1.)));
  if(uCloud.x>0.&&h>.015){
    vec2 p=d.xz/(h+uCloud.z)*uCloud.y+uCloud.w; vec2 l=normalize(uSunDir.xz+1e-4);
    float a=cover(p),b=cover(p+l*.16),lit=clamp(.62+(a-b)*.9+.25*pow(s,6.),0.,1.);
    a*=smoothstep(.015,.14,h); c=mix(c,mix(uShade,uLit,lit),a*.94); disc*=1.-a;
  }
  c=mix(c,uGround,smoothstep(.004,-.05,h));
  gl_FragColor=vec4(unaces(c,uExp)+uDisc*disc*smoothstep(-.01,.01,h),1.);
}`;

/** Lens blur of the baked room, then the same tone curve the live scene gets. */
export const BLUR_FRAG = /* glsl */`
varying vec3 vD; uniform samplerCube uSrc; uniform float uR,uExp; ${ACES}
void main(){
  vec3 d=normalize(vD),u=normalize(cross(d,abs(d.y)<.9?vec3(0,1,0):vec3(1,0,0))),v=cross(d,u),s=vec3(0.); float w=0.;
  for(int i=0;i<56;i++){ float r=sqrt((float(i)+.5)/56.),a=float(i)*2.39996; vec3 t=texture(uSrc,d+(u*cos(a)+v*sin(a))*r*uR).rgb; float k=.75+.25*r; s+=t*k; w+=k; }
  gl_FragColor=vec4(aces(s/w,uExp),1.);
}`;
