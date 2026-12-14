precision highp float;
varying vec2 vUv;
uniform vec4 uWeights;
uniform float uTime;
uniform float uNight;
uniform float uAspect;
uniform vec2 uView;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
}
float fbm(vec2 p) {
  float value=0., strength=.5;
  for(int i=0;i<4;i++) {
    value+=strength*noise(p);
    p=mat2(1.6,-1.2,1.2,1.6)*p+9.7;
    strength*=.5;
  }
  return value;
}
// The window, frame and curtains are geometry. Only the distant view lives here.
vec3 interior(vec2 p) {
  float haze=smoothstep(.25,.84,p.y);
  vec3 day=mix(vec3(1.,.975,.89),vec3(.78,.87,.94),haze);
  vec3 dusk=mix(vec3(.56,.42,.37),vec3(.095,.17,.27),haze);
  vec3 c=mix(day,dusk,uNight);
  for(int i=0;i<3;i++) {
    float k=float(i);
    vec2 uv=p*vec2(10.,7.)+k*18.;
    float crown=.63-k*.081+.16*(fbm(uv)-.5)+.067*noise(uv*5.)+.044*noise(uv*13.);
    float foliage=1.-smoothstep(crown-.045,crown+.045,p.y);
    vec3 green=mix(vec3(.85,.86,.75),vec3(.46,.55,.37),.36*k);
    green+=vec3(.13,.12,.065)*(fbm(uv*5.)-.5);
    c=mix(c,mix(green,green*vec3(.18,.25,.36),uNight),foliage*.92);
  }
  return c;
}
vec3 sky(vec2 p, float horizon, vec2 sun, vec3 blue, vec3 gold) {
  float altitude=clamp((p.y-horizon)/(1.-horizon),0.,1.);
  vec3 zenith=mix(blue,vec3(.145,.20,.255),uNight);
  vec3 mist=mix(gold,vec3(.45,.42,.41),uNight);
  vec3 c=mix(mist,zenith,pow(altitude,.61));
  vec2 cloudUv=p*vec2(4.,13.)+vec2(uTime*.008,0.);
  float clouds=fbm(cloudUv+1.8*fbm(cloudUv*.43));
  vec3 light=mix(vec3(.96,.94,.89),vec3(.53,.475,.43),uNight);
  float cloudOpacity=smoothstep(.36,.79,clouds)*.26;
  c=mix(c,light,cloudOpacity);
  float d=length((p-sun)*vec2(1.65,1.));
  return c+vec3(.093,.072,.046)*exp(-4.*d);
}

float mountain(float x, float seed) {
  vec2 uv=vec2(x,seed);
  float peaks=abs(fbm(uv*7.)-.50)+.33*abs(fbm(uv*18.)-.48);
  return .1*sin(x*10.+seed)+.4*peaks+.028*noise(uv*52.);
}

vec3 aurora(vec2 p) {
  vec3 c=mix(vec3(.15,.23,.27),vec3(.055,.095,.14),smoothstep(.36,.97,p.y));
  c+=vec3(.04,.042,.07)*fbm(p*vec2(5.,7.)+6.);
  for(int i=0;i<2;i++) {
    float k=float(i);
    float x=p.x+.32*k;
    float wave=sin(x*5.6+uTime*.04)+.22*sin(x*13.-uTime*.03);
    float y=p.y-(.732+.070*wave-.045*k);
    float folds=fbm(vec2(x*16.+uTime*.06,y*1.7+k));
    float curtain=y+.107*(folds-.5);
    float ray=noise(vec2(x*480.+y*33.+folds*28.,k));
    float intensity=(.65+.24*ray)*smoothstep(-.05,.046,curtain)*exp(-max(curtain,0.)*9.);
    vec3 hue=mix(vec3(.105,.273,.203),vec3(.13,.116,.20),smoothstep(.02,.21,curtain+.05*wave));
    c+=hue*(intensity+.13*exp(-abs(curtain)*10.))*(1.-.28*k);
  }
  vec2 grid=p*vec2(230.,142.);
  float seed=hash(floor(grid));
  float star=1.-smoothstep(.02,.18,length(fract(grid)-.5));
  c+=vec3(.52,.58,.61)*star*step(.981,seed)*(.52+.08*sin(uTime+seed*840.));
  for(int i=0;i<3;i++) {
    float k=float(i);
    float crest=.48-.05*k+.23*mountain(p.x,4.+k*2.);
    float rim=smoothstep(-.06,.015,p.y-crest+.07*(noise(p*71.)-.5));
    vec3 rock=mix(vec3(.115,.18,.22),vec3(.07,.104,.134),k*.49);
    c=mix(c,rock+rim*vec3(.035,.04,.048)*(1.-.49*k),1.-smoothstep(crest-.01,crest+.004,p.y));
  }
  return c*mix(1.,.77,uNight);
}

vec3 meadow(vec2 p) {
  vec2 sun=vec2(.218,.73-.07*uNight);
  vec3 c=sky(p,.48,sun,vec3(.648,.738,.764),vec3(.925,.894,.804));
  for(int i=0;i<2;i++) {
    float k=float(i);
    float ridge=.516+.21*mountain(p.x,3.8+2.1*k)-.029*k;
    vec3 hill=mix(vec3(.762,.792,.738),vec3(.684,.72,.653),k);
    c=mix(c,hill*mix(vec3(1.),vec3(.46,.46,.54),uNight),1.-smoothstep(ridge-.014,ridge+.01,p.y));
  }
  for(int i=0;i<4;i++) {
    float k=float(i);
    float top=.493-.031*k+.027*sin(6.6*p.x+2.3*k)+.009*sin(14.*p.x+k);
    float z=max(top-p.y,0.);
    vec2 uv=vec2(p.x*9.,z*20.);
    float grass=fbm(uv*vec2(1.4,.39)+vec2(k,uTime*.042));
    vec3 field=mix(vec3(.57,.62,.46),vec3(.73,.737,.545),smoothstep(.28,.74,grass));
    field*=1.-.037*k-.13*smoothstep(.01,.17,z);
    field+=.027*noise(vec2(p.x*1050.+sin(p.x*54.+uTime)*1.4,p.y*133.));
    field=mix(field,vec3(.81,.796,.665),.36-.11*k);
    c=mix(c,field*mix(vec3(1.),vec3(.29,.39,.55),uNight),1.-smoothstep(top-.003,top+.002,p.y));
  }
  return c;
}

vec3 coast(vec2 p) {
  float horizon=.517;
  vec2 sun=vec2(.764,.72-.085*uNight);
  vec3 c=sky(p,horizon,sun,vec3(.60,.727,.788),vec3(.863,.875,.855));
  if(p.y>=horizon) {
    float ridge=.506+.019*sin(7.*p.x)+.094*mountain(p.x,5.);
    vec3 cliff=mix(vec3(.69,.746,.75),vec3(.29,.32,.38),uNight);
    return mix(c,cliff,1.-smoothstep(ridge-.008,ridge+.005,p.y));
  }
  float depth=horizon-p.y;
  float z=1./(depth+.023);
  vec2 q=vec2((p.x-.5)*z,z);
  float swell=fbm(q*vec2(3.,4.5)+vec2(uTime*.055,uTime*.17));
  float wave=sin(q.y*5.+swell*14.+uTime*.63);
  vec3 water=mix(vec3(.618,.735,.756),vec3(.315,.48,.525),smoothstep(.0,.28,depth));
  water+=vec3(.10,.13,.13)*(swell-.54)+.015*wave;
  water=mix(water,water*vec3(.38,.41,.56),uNight);
  float streak=exp(-pow(abs(p.x-sun.x)/(depth*.45+.025),2.));
  float glitter=smoothstep(.61,.80,swell+.144*wave);
  water+=mix(vec3(.87,.84,.77),vec3(.58,.43,.31),uNight)*streak*(.054+.29*glitter);
  water+=vec3(.06,.08,.09)*smoothstep(.78,.85,swell+.1*wave);
  return mix(water,c,.69*exp(-depth*82.));
}
void main() {
  // Preserve vertical proportions on mobile; restrained view offset adds depth when orbiting.
  vec2 p=vec2((vUv.x-.5)*max(uAspect/1.65,.78)+.5,vUv.y);
  p+=uView;
  vec3 color=vec3(0.);
  if(uWeights.x>.001) color+=interior(p)*uWeights.x;
  if(uWeights.y>.001) color+=aurora(p)*uWeights.y;
  if(uWeights.z>.001) color+=meadow(p)*uWeights.z;
  if(uWeights.w>.001) color+=coast(p)*uWeights.w;
  float vignette=1.-.09*pow(length((vUv-.5)*vec2(1.25,1.)),1.5);
  color*=vignette;
  color+=(hash(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(clamp(color,0.,1.),1.);
}
