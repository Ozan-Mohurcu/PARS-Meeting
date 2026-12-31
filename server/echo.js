// EMA konuşurken mikrofon kaydında EMA'nın sözlerini ayıklar. EMA'nın ne söylediği ve ne zaman söylediği bilindiği için
// ses işleme değil, metin eşleştirme kullanılır. Tarayıcının yankı gidericisi bundan önce çalışır.
const norm = (s) => s.toLocaleLowerCase('tr').replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
const lcs = (a, b) => { let p = new Uint16Array(b.length + 1); for (const x of a) { const c = new Uint16Array(b.length + 1); for (let j = 0; j < b.length; j++) c[j + 1] = x === b[j] ? p[j] + 1 : Math.max(p[j + 1], c[j]); p = c; } return p[b.length]; };
const near = (a, b) => a === b || (Math.min(a.length, b.length) > 3 && lcs(a, b) / Math.max(a.length, b.length) >= 0.7);

/**
 * words: [{text,start,end}], plays: [{text,t0,t1}] saniye. Dönen: {words, dropped, muted:[{t0,t1}]}.
 * Bir sözcük, EMA metninde yakınındaki sözcüklerle birlikte aynı sırada geçiyorsa EMA'nındır.
 * Geriye tek sözcük kalırsa yanlış duyulmuş EMA parçası sayılır, pencere tümüyle atılır. muted: insan konuşmayan pencereler.
 */
export function stripEcho(words, plays, { minKeep = 2 } = {}) {
  const drop = new Set(), muted = [];
  for (const p of plays) {
    const E = norm(p.text), idx = words.map((_, i) => i).filter((i) => words[i].text.trim() && words[i].start < p.t1 && words[i].end > p.t0);
    const at = idx.map((i) => { const n = norm(words[i].text)[0]; return n ? E.flatMap((e, k) => (near(n, e) ? [k] : [])) : []; });
    const own = idx.filter((_, k) => at[k].some((x) => [-2, -1, 1, 2].some((d) => at[k + d]?.some((y) => y !== x && Math.sign(y - x) === Math.sign(d) && Math.abs(y - x) <= 3))));
    const rest = idx.length - own.length;
    const all = own.length > 0 && rest < minKeep;
    for (const i of all ? idx : own) drop.add(i);
    if (all || !idx.length) muted.push({ t0: p.t0, t1: p.t1 });
  }
  return { words: words.filter((_, i) => !drop.has(i)), dropped: drop.size, muted };
}
