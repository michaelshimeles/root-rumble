// node scripts/shot.mjs "level=pond&fast&auto" out.png [--at 6,12,20] [--size 1280x720] [--port 5190] [--eval "js run before each shot"]
// Several --at values write out-1.png, out-2.png ... Prints console errors, fps and draw calls.
import { chromium } from 'playwright';
const A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; };
const [q, out] = A, at = opt('at', '4').split(',').map(Number), [w, h] = opt('size', '1280x720').split('x').map(Number);
const b = await chromium.launch({ args: ['--no-sandbox', '--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-unsafe-swiftshader', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: w, height: h } }), errs = [];
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
await p.goto(`http://localhost:${opt('port', '5190')}/?${q}`); await p.waitForFunction('window.__app?.levels.length > 0', null, { timeout: 30000 });
const t0 = Date.now(); let i = 0;
for (const s of at) { await p.waitForTimeout(Math.max(0, s * 1000 - (Date.now() - t0))); if (opt('eval')) await p.evaluate(opt('eval')); await p.waitForTimeout(60); const f = at.length > 1 ? out.replace(/\.png$/, `-${++i}.png`) : out; await p.screenshot({ path: f }); console.log('wrote', f); }
console.log(await p.evaluate(async () => { const g = window.__app.renderer; let n = 0; const t = performance.now(); await new Promise((r) => { const f = () => { n++; performance.now() - t > 1000 ? r() : requestAnimationFrame(f); }; f(); }); const x = g.getContext(), e = x.getExtension('WEBGL_debug_renderer_info'); return `fps ${n} | draw calls ${g.info.render.calls} | tris ${g.info.render.triangles} | geos ${g.info.memory.geometries} | gpu ${e ? x.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'}`; }));
console.log(errs.length ? 'ERRORS:\n' + [...new Set(errs)].slice(0, 12).join('\n') : 'no console errors'); await b.close();
