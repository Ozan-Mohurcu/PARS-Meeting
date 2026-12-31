// EMA çekirdeği: prosedürel WebGL2. Yüzeyli çelik mavisi çekirdek, tel küre, metal yay şeritleri, çentikli kadran ve iki yanda ses izi.
// 30 fps üst sınır; görünmezken ve sekme arkadayken durur; hareket azaltmada tek kare çizer.
const HEAD = `#version 300 es
precision highp float;uniform mat4 VP;uniform float T,L,K,S,A;uniform vec3 E,X,Y;`;
const SH = {
  back: [`${HEAD}in vec2 a;out vec2 p;void main(){p=a;gl_Position=vec4(a,.9999,1);}`,
    `${HEAD}uniform vec4 G;in vec2 p;out vec4 o;void main(){vec2 q=vec2(p.x*G.x,p.y);float g=exp(-dot(q,q)*.9),f=smoothstep(-.52,-.62,p.y)*smoothstep(1.25,.1,abs(q.x))*smoothstep(-1.02,-.62,p.y);vec2 s=vec2(q.x/.62,(p.y+.66)/.05);float sh=exp(-dot(s,s)*1.2);
     vec3 c=vec3(.082,.106,.14)+vec3(.022,.03,.036)*g+vec3(.05,.058,.066)*f;c*=1.-.72*sh;c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.2)))*43758.5)-.5)/255.;o=vec4(c,1);}`],
  core: [`${HEAD}uniform mat3 R;in vec4 a;out vec3 w,b;out float s;void main(){vec3 p=normalize(a.xyz);float k=.86*(1.-.1*L+.02*sin(T*1.3)+S*A*.16);w=R*p*k;float i=a.w;b=vec3(i==0.,i==1.,i==2.);s=0.;gl_Position=VP*vec4(w,1);}`,
    `${HEAD}in vec3 w,b;out vec4 o;void main(){vec3 N=normalize(cross(dFdx(w),dFdy(w))),V=normalize(E-w);if(dot(N,V)<0.)N=-N;vec3 l=normalize(vec3(-.45,.85,.6));float d=dot(N,l),h=.5+.5*(w.y/.8),r=pow(max(dot(reflect(-V,N),l),0.),9.),f=pow(1.-max(dot(N,V),0.),3.);
     vec3 c=mix(vec3(.028,.058,.088),vec3(.27,.4,.5),smoothstep(-.3,1.,d));c*=.42+.8*h;c+=vec3(.4,.5,.58)*r*.2+vec3(.16,.25,.32)*f*.45;c+=vec3(.12,.2,.27)*(K*.4+S*A*1.3);
     vec3 e=b/max(fwidth(b),vec3(1e-4));float m=1.-smoothstep(.3,1.2,min(e.x,min(e.y,e.z)));o=vec4(mix(c,c*1.35+vec3(.05,.08,.1),m*.5),1);}`],
  ring: [`${HEAD}uniform mat3 R;uniform vec4 G;uniform vec2 H;in vec4 a;out vec3 w;out float u,q;void main(){float t=(H.x+a.x*H.y)*6.2831853;vec3 c=vec3(cos(t),0,sin(t));w=R*(c*(G.x*(1.-.06*L+.03*S*A)+a.y*G.y)+vec3(0,a.z*G.z,0));u=a.x;q=a.z;gl_Position=VP*vec4(w,1);}`,
    `${HEAD}uniform vec4 G;in vec3 w;in float u,q;out vec4 o;void main(){float dist=length(E-w),fog=smoothstep(11.4,8.,dist);if(G.w<.5){float g=.5+.5*sin(atan(w.x,w.y)*2.+T*.2);o=vec4(mix(vec3(.14,.17,.2),mix(vec3(.4,.45,.49),vec3(.86,.9,.92),g),.12+.88*fog),1);return;}
     vec3 N=normalize(cross(dFdx(w),dFdy(w))),V=normalize(E-w);if(dot(N,V)<0.)N=-N;vec3 r=reflect(-V,N);float sky=smoothstep(-.5,.9,r.y),band=pow(.5+.5*sin(r.x*3.1+r.y*2.4+1.2),3.),s=pow(max(dot(r,normalize(vec3(-.4,.75,.55))),0.),7.);
     vec3 a=G.w<1.5?vec3(.27,.43,.57):vec3(.62,.63,.63),b=G.w<1.5?vec3(.68,.82,.92):vec3(.97,.97,.95);vec3 c=mix(a*.6,mix(a,b,band),.35+.65*sky)+vec3(.8,.88,.94)*s*.45;c*=.86+.18*q*q;c+=vec3(.1,.17,.23)*(K+S*A);o=vec4(mix(vec3(.1,.13,.17),c,.4+.6*fog),1);}`],
  dial: [`${HEAD}in vec4 a;out float v;float n(float x){return fract(sin(x*91.7)*4375.5);}void main(){float A2=A*(L+S);vec3 p;if(a.x<.5){float t=a.y*6.2831853,big=step(abs(fract(a.y*2.+.25)-.5),.001);big=(a.y==.25||a.y==.75)?1.:0.;float wv=.5+.5*sin(t*9.+T*5.)*n(floor(a.y*120.)+1.);float len=.05+big*.13+.34*A2*wv+.05*K*step(.86,fract(a.y*3.-T*.5));float r=2.66+(a.z-.5*big)*len,h=(.007+.005*big)*a.w;p=X*(cos(t)*r-sin(t)*h)+Y*(sin(t)*r+cos(t)*h);v=.5+.5*big+.3*A2;}
     else{float s=a.x<1.5?-1.:1.,i=abs(a.y),k=i/26.,e=pow(sin(k*3.14159),1.6)*(.45+.55*n(i+3.))+.04,sp=.16+A2*(1.1+.6*sin(T*9.+i*1.9));p=X*(s*(2.98+k*1.16)+.009*a.w)+Y*(a.z*2.-1.)*e*sp*.95;v=.35+.5*e;}
     gl_Position=VP*vec4(p,1);}`,
    `${HEAD}in float v;out vec4 o;void main(){o=vec4(vec3(.8,.84,.86)*v+vec3(.02,.03,.04),1);}`],
};
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const rot = (x, y, z) => { const [a, b, c, d, e, f] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)]; return new Float32Array([c * e, c * f, -d, b * d * e - a * f, b * d * f + a * e, b * c, a * d * e + b * f, a * d * f - b * e, a * c]); };
// Düzensiz üçgen yüzeyli çekirdek: küreye yayılmış 16 noktanın dışbükey örtüsü (28 yüz). d: köşe sırası, kenar çizgisi için.
const gem = (N = 16) => {
  const v = [...Array(N)].map((_, i) => { const y = 1 - (2 * i + 1) / N, r = Math.sqrt(1 - y * y), t = i * 2.39996 + 0.35 * Math.sin(i * 5.1); return [r * Math.cos(t), y, r * Math.sin(t)]; }), out = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) for (let k = j + 1; k < N; k++) {
    const [p, q, w] = [v[i], v[j], v[k]], e = q.map((x, n) => x - p[n]), f = w.map((x, n) => x - p[n]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], d = v.map((x) => n[0] * (x[0] - p[0]) + n[1] * (x[1] - p[1]) + n[2] * (x[2] - p[2]));
    if (d.every((x) => x < 1e-9) || d.every((x) => x > -1e-9)) [p, q, w].forEach((x, c) => out.push(...x, c));
  }
  return out;
};
// Tel küre: [eğim]; yarıçap ortak. Şeritler: [yarıçap, yarı genişlik, renk 1 çelik 2 gümüş, başlangıç, uzunluk, eğim, hız]
const WIRE = [[1.5708, 0, 0.12], [1.5708, 0.9, -0.2], [1.5708, 1.9, 0.35], [1.35, 2.5, 0.1], [0.14, 0, 0.1], [-0.35, 0, -0.22], [0.5, 0, 0.42]];
const BAND = [[2.02, 0.085, 1, 0.33, 0.3, [0.34, 0, -0.16], 0.05], [2.05, 0.085, 2, 0.02, 0.3, [0.34, 0, -0.16], 0.05], [2.04, 0.075, 1, 0.6, 0.13, [-0.72, 0.2, 0.62], -0.07], [2.03, 0.06, 2, 0.1, 0.12, [-0.5, 0, -0.35], 0.06]];

export function orb(host, { fallback, fps = 30 } = {}) {
  const cv = document.createElement('canvas'); cv.setAttribute('aria-hidden', 'true'); host.prepend(cv);
  const gl = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false });
  const stats = { frames: 0, running: false, renderer: null };
  const useSvg = () => { cv.remove(); stats.renderer = 'svg'; fallback?.(); };
  if (!gl) { useSvg(); return { set() {}, stats, destroy() {} }; }
  const prog = ([v, f]) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); const u = {}; for (const n of ['VP', 'T', 'L', 'K', 'S', 'A', 'E', 'X', 'Y', 'R', 'G', 'H']) u[n] = gl.getUniformLocation(p, n); return { p, u }; };
  const mesh = (data, n, idx) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); if (idx) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW); } return { a, n: idx ? idx.length : data.length / n }; };
  let P, M;
  try {
    P = Object.fromEntries(Object.entries(SH).map(([k, s]) => [k, prog(s)]));
    const r = [], ri = [], W = 180, sec = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; for (let i = 0; i <= W; i++) sec.forEach(([x, y]) => r.push(i / W, x, y, 0)); for (let i = 0; i < W; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4); ri.push(a, b, a + 4, b, b + 4, a + 4); } for (const o of [0, W * 4]) ri.push(o, o + 1, o + 2, o, o + 2, o + 3);
    const d = [], quad = (k, i) => { for (const [z, w] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]]) d.push(k, i, z, w); }; for (let i = 0; i < 120; i++) quad(0, i / 120); for (const k of [1, 2]) for (let i = 0; i < 27; i++) quad(k, i);
    M = { back: mesh([-1, -1, 3, -1, -1, 3], 2), core: mesh(gem(), 4), ring: mesh(r, 4, ri), dial: mesh(d, 4) };
  } catch (e) { console.error('WebGL', e); useSvg(); return { set() {}, stats, destroy() {} }; }
  stats.renderer = 'webgl2';
  const st = { L: 0, K: 0, S: 0, A: 0 }, to = { L: 0, K: 0, S: 0 }; let T = 0, spin = 0, last = 0, raf = 0, seen = true, dead = false, level = () => 0;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function frame() {
    const w = cv.clientWidth, hh = cv.clientHeight, r = Math.min(devicePixelRatio || 1, 1.5); if (!w || !hh) return;
    if (cv.width !== Math.round(w * r) || cv.height !== Math.round(hh * r)) { cv.width = Math.round(w * r); cv.height = Math.round(hh * r); }
    gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const as = w / hh, E = [Math.sin(T * 0.06) * 0.6, 1.1, 9.2], l = Math.hypot(...E), F = Math.min((as * l) / 4.35, l / 3.75), z = E.map((x) => x / l), xl = Math.hypot(z[2], z[0]), x = [z[2] / xl, 0, -z[0] / xl], y = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]];
    const dot = (a) => -(a[0] * E[0] + a[1] * E[1] + a[2] * E[2]), view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1], VP = mul([F / as, 0, 0, 0, 0, F, 0, 0, 0, -0.06, -1.02, -1, 0, 0, -0.4, 0], view);
    const use = (k) => { const q = P[k]; gl.useProgram(q.p); gl.uniformMatrix4fv(q.u.VP, false, VP); gl.uniform1f(q.u.T, T); for (const n of 'LKSA') gl.uniform1f(q.u[n], st[n]); gl.uniform3fv(q.u.E, E); gl.uniform3fv(q.u.X, x); gl.uniform3fv(q.u.Y, y); gl.bindVertexArray(M[k].a); return q.u; };
    gl.depthMask(false); const b = use('back'); gl.uniform4f(b.G, as, 0, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true);
    const c = use('core'); gl.uniformMatrix3fv(c.R, false, rot(0.32 + Math.sin(T * 0.21) * 0.08, spin * 0.9 + 0.35, 0.14)); gl.drawArrays(gl.TRIANGLES, 0, M.core.n);
    const u = use('ring'), px = 3.2 / (F * hh), th = Math.max(0.0055, px * 1.35);
    for (const [a, q, d] of WIRE) { gl.uniformMatrix3fv(u.R, false, rot(a, q + spin * 0.35, d)); gl.uniform4f(u.G, 2, th, th, 0); gl.uniform2f(u.H, 0, 1); gl.drawElements(gl.TRIANGLES, M.ring.n, gl.UNSIGNED_SHORT, 0); }
    for (const [ra, wd, col, s0, len, t, sp] of BAND) { gl.uniformMatrix3fv(u.R, false, rot(t[0] + Math.sin(T * sp * 3) * 0.05, t[1], t[2])); gl.uniform4f(u.G, ra, 0.014, wd, col); gl.uniform2f(u.H, s0 + spin * sp * 3.2, len * (1 - 0.35 * st.L)); gl.drawElements(gl.TRIANGLES, M.ring.n, gl.UNSIGNED_SHORT, 0); }
    use('dial'); gl.drawArrays(gl.TRIANGLES, 0, M.dial.n);
    stats.frames++;
  }
  const loop = (n) => { raf = requestAnimationFrame(loop); if (n - last < 1000 / fps - 2) return; const dt = Math.min(0.1, (n - last) / 1000); last = n; T += dt; for (const k of 'LKS') st[k] += (to[k] - st[k]) * Math.min(1, dt * 5); st.A += (level() - st.A) * Math.min(1, dt * 16); spin += dt * (0.12 + 1.5 * st.K + 0.25 * st.S); frame(); };
  const still = () => { Object.assign(st, to, { A: (to.S + to.L) * 0.35 }); T = 2.4; frame(); };
  const sync = () => { cancelAnimationFrame(raf); const run = !dead && seen && !document.hidden && !calm.matches; stats.running = run; if (run) { last = performance.now(); raf = requestAnimationFrame(loop); } else if (!dead && calm.matches && seen) still(); };
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }), ro = new ResizeObserver(() => stats.running || dead || (seen && frame())); io.observe(cv); ro.observe(cv);
  document.addEventListener('visibilitychange', sync); calm.addEventListener('change', sync);
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (dead) return; dead = true; sync(); useSvg(); });
  sync();
  return { stats, set(s, lv) { to.L = +(s === 'listen'); to.K = +(s === 'think'); to.S = +(s === 'speak'); level = lv ?? (() => 0); if (calm.matches && !dead) still(); }, destroy() { dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', sync); calm.removeEventListener('change', sync); gl.getExtension('WEBGL_lose_context')?.loseContext(); } };
}
