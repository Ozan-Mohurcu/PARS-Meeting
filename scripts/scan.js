// Metinde kişisel veri, sır ve gerçek toplantı bağlantısı arar. Yalnızca kural adını döndürür, bulunan değeri döndürmez.
export const RULES = {
  'kişisel yol': /[A-Z]:[\\/]+Users[\\/]+(?!<|ad>|\$)[\w.-]+/i,
  'e-posta': /[\w.+-]+@(?!users\.noreply\.github\.com)[\w-]+\.[a-z]{2,}/i,
  'özel anahtar': /-----BEGIN [A-Z ]*PRIVATE KEY/,
  jeton: /\b(sk-[\w-]{20,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|xox[abprs]-[\w-]{10,}|hf_\w{20,}|AKIA[A-Z0-9]{16}|eyJ[\w-]{15,}\.[\w-]{10,}\.)/,
  'gizli atama': /(password|passwd|secret|api_?key|token)["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i,
  telefon: /(?<![\d.])(\+90|0)\s?5\d\d[ -]?\d{3}[ -]?\d\d[ -]?\d\d(?!\d)/,
  'gerçek Meet kodu': /meet\.google\.com\/(?!abc-defg-hij)[a-z]{3}-[a-z]{4}-[a-z]{3}\b/,
  // Belge ve testlerde yalnızca bu sıralı örnek numaralar kullanılır.
  'gerçek Zoom numarası': /zoom\.(?:us|com)\/(?:j|wc|wc\/join)\/(?!123456789|5551112222)\d{9,}/i,
  'gerçek Teams numarası': /teams\.[\w.]+\/meet\/(?![29]345678901234\b)\d{9,}/i,
  'gerçek Teams bağlantısı': /meetup-join\/19(?:%3a|:)meeting_(?!AbC-123_x)[\w-]{8,}/i,
};
export const scan = (text) => Object.entries(RULES).filter(([, r]) => r.test(text)).map(([k]) => k);
