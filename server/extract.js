// Kural tabanlı çıkarım: konu, karar, iş ve bağımlılık.
// Her kayıt onu doğuran konuşma parçasına bağlıdır ve "inferred" başlar. Kanıt yoksa kayıt da yok.
import { fold, sentences, stems, overlap, parseDue } from './text.js';

// Açık karar ifadeleri: tek başına yeterli.
const DECISION = /\b(karar ver(dik|ildi|iyoruz|mis)|karar al(dik|indi|iyoruz)|kararlastir(dik|ildi|iyoruz)|kararimiz|mutabik|anlastik|onayl(andi|adik|iyoruz)|(devam ediyoruz|devam edecegiz)|sectik|ertel(iyoruz|edik|endi)|iptal (ediyoruz|ettik|edildi)|vazgec(tik|iyoruz)|(boyle|oyle) (baglayalim|yapalim|yapiyoruz|kalsin|gitsin|devam|olsun)|netlestirdik)\b/;
const NOT_DECISION = /\b(henuz|daha karar|karar ver(me|emi)|karar veremedik|mi acaba|onaylanmadi|onaylanmadan)\b|\?$/;
// Bağlama dayalı karar: çoğul birinci kişi ya da kural bildiren edilgen, hüküm işaretiyle birlikte.
const CUE = /\b(o zaman|oyleyse|bundan sonra|bundan boyle|itibaren|itibariyla|itibariyle|artik|simdilik|peki|tamam|tamamdir|olur|net|kesin|bu (yil|ay|sene|donem|sezon|hafta)|(gelecek|onumuzdeki|bir sonraki) \p{L}+|sadece|yalnizca|yerine|degil)\b/u;
const RULE = '(degistir|al|kullan|ac|gir|yap|uzat|dokun|gecir|gec|koy|ver|cek|durdur|kaldir|birak|tut|kapat|baslat|basla|sec|tasi|sabitle|kes|ekle|cikar|don|surdur|indir|artir|dusur|kur|satin al|gonder|duzenle|tercih ed|odeme|iste|bolu|ayir|topla)';
const WE_NOW = new RegExp(`\\b\\p{L}*${RULE}\\p{L}{0,3}(iyoruz|uyoruz)\\b`, 'u');
const WE_LET = /\b\p{L}+(alim|elim)\b/u, WE_NOT = /\b\p{L}+(mayalim|meyelim|miyoruz|muyoruz)\b/u, WE_WILL = /\b\p{L}+(acagiz|ecegiz)\b/u;
const BY_RULE = /\b\p{L}+([iu]lacak|[iu]lecek|nacak|necek|[iu]lmayacak|[iu]lmeyecek|nmayacak|nmeyecek)\b|\b(olacak|olmayacak|gecmeyecek)\b/u;
const SETTLED = /\biptal[.!]?$|\b\p{L}*(e|a) (kaliyor|kalsin)\b|\b(ile|\p{L}+[lyn][ae]) devam[.!]?$/u;
const WE_CLOSE = /\b(durdur|kaldir|degistir|birak|yasakla|sabitle|iptal ed)\p{L}{0,2}(iyoruz|uyoruz)\b/u;
const STATE_WE = /\b(bekl|calis|gorus|ugras|konus|bil|dusun|di|yas|ar|bakm|tartis|anl|zorlan|surun|kaybed|gor|duy|sev|um)(iyoruz|uyoruz|yoruz)\b|\b(diyoruz|istemiyoruz|bilmiyoruz|goremiyoruz|\p{L}+(emiyoruz|amiyoruz))\b/u;
const HEDGE = /\b(belki|acaba|keske|bakariz|dusunuruz|gorecegiz|bence|mesela|diyelim|bakalim|gecelim|gelelim|baslayalim|dagilalim|gorelim|bekleyelim|toplanalim|dedi|demisti|diyor|sanirim|galiba|herhalde|olabilir)\b|\b\p{L}+(sak|sek)\b/u;

// İş: yüklem kişi ve kipten tanınır. Yüklem devrik cümlede sonda olmayabilir.
const LE = 'hazirla|topla|basla|tamamla|guncelle|ekle|planla|duzenle|ayarla|incele|temizle|listele|yolla|sorgula|kontrolle|denetle|onayla|yenile|isaretle|belirle|paketle|yukle|tara|ara|de?ne|bekle|izle|sakla|kapla|raporla|notla|fotokopile|bilgile|yazisla|toparla|halle|netle|olcumle|programla';
const FIRST = [
  /\b(?!\p{L}*(?:mayacagim|meyecegim))\p{L}+(acagim|ecegim)\b/u,
  new RegExp(`\\b(?:(?:${LE})rim|(?!\\p{L}*(?:lar|ler)im\\b)\\p{L}{2,}[aeiu]rim|\\p{L}{2,}urum)\\b`, 'u'),
  // "buradayım", "taraftayım" bulunma ekidir, istek kipi değil; "edeyim", "gideyim" ise fiildir.
  /\b(?!\p{L}*(?:mayay|meyey))(?!(?!\p{L}*(?:ed|gid)eyim\b)\p{L}*(?:d|[fkpsch]t)[ae]yim\b)\p{L}+(ayim|eyim)\b/u,
];
const NOW1 = /\b(?!\p{L}*(?:m[iu]yorum))\p{L}+(iyorum|uyorum)\b/u, NOT_NOW = /\b(biliyorum|dusunuyorum|istiyorum|saniyorum|bekliyorum|diyorum|oneriyorum|umuyorum|anliyorum|goruyorum|hatirliyorum|gidiyorum|calisiyorum|ugrasiyorum|soruyorum)\b/;
const EMPTY = /\b(tesekkur ederim|rica ederim|sanirim|isterim|dilerim|diyebilirim|soyleyebilirim|umarim|bilirim|derim|anlarim|severim|dusunurum|olurum|hatirlarim|inanirim|tercih ederim|oneririm|yarim|kararim|zararim|(diye|soyleye|hatirlata|belirte|ozetleye|sora|anlata|ekleye|aciklaya|baslaya)yim|kolay gelsin|sag ?olsun|afiyet olsun|gecmis olsun|hayirli olsun|gorusuruz|gecelim|anlatacagim|ozetleyecegim|paylasacagim simdi|baslayacagim|\p{L}+(abilirim|ebilirim))\b/u;
// -rim/-rum ile biten adlar geniş zaman değildir.
const NOUN = /\b(bildirim|yatirim|durum|kurum|yorum|tarim|cikarim|ucurum|forum|yarim|surum|yardim|egitim|uretim|onarim|tasarim|basarim|kararim|zararim|donusturum|oturum|gosterim)\b/g;
const THIRD = /\b(?!\p{L}*(?:mayacak|meyecek))\p{L}+(acak|ecek)\b/u;
const LET3 = /\b(?!\p{L}*(?:masin|mesin|misin|musun)|haklisin|nasilsin|degilsin|iyisin|sensin)\p{L}+(sin|sun)(lar|ler)?\b/u;
const REQUEST = /\b\p{L}+(r|z) (misin|musun|misiniz|musunuz)\b/u;
const IMP = 'al|ara|topla|gonder|hazirla|ac|bak|soyle|yaz|yap|et|duzelt|ekle|paylas|planla|ayarla|sor|konus|cikar|getir|gotur|kur|incele|gecir|tamamla|bitir|sil|degistir|bildir|ver|koy|ilet|guncelle|kapat|bul|oku|at|yolla|as|indir|yukle|dene|olc|say|cek|bas|imzala|onayla|kontrol et|takip et|test et|organize et|rica et|haber ver|goz at|toparla|hallet|netlestir|yenile|temizle|listele|gorus|hatirlat|belirle|denetle|raporla|uyar|davet et|dagit|teslim et|ayir|sec|kaldir|tasi|izle|cagir|bagla|duzenle|dosyala|yerlestir|sabitle|randevulas|baslat';
const COMMAND = new RegExp(`\\b(?:${IMP}|\\p{L}{2,}[aeiu]y?(?:in|un)iz|(?:${IMP.replaceAll('|', 'y?(?:in|un)|')}y?(?:in|un)))\\b`, 'u');
const YOU = /\b\p{L}+(iyor|uyor|acak|ecek|[aeiu]r)s[iu]n([iu]z)?\b/u;
const NEED = /\b(lazim|gerek|gerekiyor|gerekli|sart|\p{L}+(mali|meli))\b/u, NEED_PASSIVE = /\b\p{L}+(nmali|nmeli|[iu]lmali|[iu]lmeli)\b/u, SOMEONE = /\b(biri|birisi|birinin|birisinin|birileri|birilerinin)\b/, MUST1 = /\b\p{L}+(mam|mem) (lazim|gerek|gerekiyor|sart)\b|\b\p{L}+(maliyim|meliyim)\b/u;

const DEP = /\b(\p{L}+?)(madan|meden)\b|\b\p{L}+(diktan|dikten|duktan|dukten|tiktan|tikten|tuktan|tukten) sonra\b|\b(bagli|bekliyor|bagimli)\b/u;

const cap = (s) => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);
const strip = (s) => s.replace(/^(peki|tamam|evet|arkadaşlar|o zaman|şimdi|öyleyse|bir de|ayrıca)[,\s]+/iu, '').trim();

function topicTitle(s) {
  // Türkçe küçük harfe çevirme uzunluğu korur (İ→i, I→ı); eşleşme dizinleri özgün metinde de geçerlidir.
  const l = s.toLocaleLowerCase('tr');
  const src = l.length === s.length ? s : l;
  let m = l.match(/(?:^|[,.:]\s*)([^,.:]{3,60}?)\s+(?:konusuna|maddesine|başlığına)\s+(?:geç|gel|bak)/du);
  m ??= l.match(/(?:ilk|ikinci|üçüncü|dördüncü|sıradaki|son|bir sonraki)\s+(?:konumuz|konu|gündem maddemiz|gündem maddesi|maddemiz|başlığımız|başlık)[,:]?\s+([^.,?!]{3,60})/du);
  m ??= l.match(/(?:gündemimiz(?:de)?|bugünkü konumuz)[,:]?\s+([^.,?!]{3,60})/du);
  if (!m) return null;
  const t = strip(src.slice(...m.indices[1])).replace(/\s+(var|ile ilgili|hakkında|olacak)$/u, '').trim();
  return t.length >= 3 ? cap(t) : null;
}

/** Cümlede yalın haldeki katılımcı adını bulur. "Ayşe'ye gönderirim" içindeki Ayşe sorumlu sayılmaz. */
function findPerson(sentence, people) {
  const f = fold(sentence).replace(/[’`]/g, "'");
  let best = null;
  for (const p of people) {
    const first = fold(p.name).split(/\s+/)[0];
    const m = f.match(new RegExp(`(?:^|[\\s,])${first}(?:\\s+(?:hanim|bey))?(?=[\\s,]|$)`));
    if (m && (!best || m.index < best.index)) best = { p, index: m.index };
  }
  return best?.p ?? null;
}

/** İşin sahibi ve kuralı. Sahip cümleden okunamıyorsa boş kalır; tahmin edilmez. */
function taskOf(s, f, { n, ask, due, seg, people }) {
  const named = findPerson(s, people), you = /\b(sen|siz|senden|sizden)\b/.test(f);
  if (REQUEST.test(f) && (named || ((you || due) && n >= 4)) && !/\b(ister|bilir|tekrar eder|duyar|gorur) mi/.test(f)) return { who: named?.id ?? null, rule: 'istek' };
  if (ask || HEDGE.test(f)) return null;
  const me = (rule) => ({ who: seg.speaker_person_id, label: seg.speaker_person_id ? null : seg.speaker_label, rule });
  if (SOMEONE.test(f) && (NEED.test(f) || LET3.test(f))) return { who: null, rule: 'sahipsiz' };
  if (MUST1.test(f) && n >= 3) return me('gereklilik');
  const verbs = f.replace(NOUN, '').replace(new RegExp(EMPTY, 'gu'), '');
  if (n >= 3 && (FIRST.some((r) => r.test(verbs)) || (NOW1.test(verbs) && !NOT_NOW.test(f) && (due || /\b(hemen|simdi|birazdan|aksama|ogleden sonra)\b/.test(f))))) return me('üstlenme');
  if ((named || you) && n >= 3 && (COMMAND.test(f) || YOU.test(f)) && !/\b(var|yok|mi|mu)[.!]?$/.test(f) && addressed(f, named)) return { who: named?.id ?? null, rule: 'atama' };
  if (named && !EMPTY.test(f) && (THIRD.test(f) || LET3.test(f))) return { who: named.id, rule: 'atama' };
  if (due && n >= 3 && !EMPTY.test(f) && LET3.test(f)) return { who: null, rule: 'sahipsiz' };
  if (NEED_PASSIVE.test(f)) return { who: null, rule: 'sahipsiz' };
  return null;
}
/** Ad hitap mı? "Koray, ... ara", "... sen ilet", "..., Koray". Yalnız özne olan ad emir kipine sahip yapılmaz. */
const addressed = (f, p) => /\b(sen|siz)\b/.test(f) || (p && new RegExp(`(^|[,.] ?)${fold(p.name).split(/\s+/)[0]}( (hanim|bey|usta|abi|abla|hocam|hoca))?\\s*(,|$|[.!])`).test(f));
/** Hüküm bildiren ama "karar" demeyen cümle. */
function settled(f, { n, ask, due }) {
  if (ask || HEDGE.test(f) || STATE_WE.test(f) || NOT_DECISION.test(f)) return false;
  if (WE_NOT.test(f) || SETTLED.test(f) || WE_CLOSE.test(f)) return n <= 14;
  const cue = CUE.test(f) || due;
  return !!cue && (WE_NOW.test(f) || WE_LET.test(f) || BY_RULE.test(f) || (WE_WILL.test(f) && CUE.test(f)));
}

/**
 * @param segments [{id, speaker_person_id, speaker_label, t0, text}] zaman sırasında
 * @param people   [{id, name}] toplantı katılımcıları
 * @param base     toplantı başlangıcı (ISO)
 */
export function extract(segments, people, base) {
  const topics = [], decisions = [], tasks = [], links = [];
  const pendingDeps = [];
  let topic = null;

  segments.forEach((seg, i) => {
    for (const s of sentences(seg.text)) {
      const f = fold(s);
      const title = topicTitle(s);
      if (title) {
        const same = topics.find((t) => fold(t.title) === fold(title));
        if (!same) topics.push({ key: `t${topics.length}`, title, segment_id: seg.id });
        topic = same ?? topics.at(-1);
        continue;
      }

      const dep = f.match(DEP);
      if (dep) pendingDeps.push({ s, f, dep, seg });

      const decide = () => decisions.push({ key: `d${decisions.length}`, text: cap(strip(s)), segment_id: seg.id, topic: topic?.key ?? null, i });
      if (DECISION.test(f) && !NOT_DECISION.test(f)) { decide(); continue; }

      const n = f.split(/\s+/).length, ask = /\?\s*$/.test(s), due = parseDue(s, base);
      const { who, label, rule } = taskOf(s, f, { n, ask, due, seg, people }) ?? {};
      if (!rule) { if (settled(f, { n, ask, due })) decide(); continue; }
      tasks.push({
        key: `k${tasks.length}`, text: cap(strip(s)), segment_id: seg.id, topic: topic?.key ?? null, i,
        assignee_id: who ?? null, assignee_label: label, due: due?.date ?? null, due_text: due?.text ?? null, rule,
      });
    }
  });

  // İş → karar bağı: aynı konu, yakın konuşma ve en az iki ortak gövde. Yoksa bağ kurulmaz.
  for (const k of tasks) {
    let best = null;
    for (const d of decisions) {
      if (d.topic !== k.topic || k.i < d.i || k.i - d.i > 8) continue;
      const n = overlap(k.text, d.text).length;
      if (n >= 2 && (!best || n > best.n)) best = { d, n };
    }
    k.decision = best?.d.key ?? null;
  }

  // Bağımlılık: ön koşul ve sonuç cümlenin iki yarısıdır; ikisi de mevcut birer işe tek anlamlı eşleşmelidir.
  const match = (part, skip) => {
    const c = tasks.filter((k) => k !== skip).map((k) => ({ k, n: overlap(part, k.text).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    return c.length && (c.length === 1 || c[0].n > c[1].n) ? c[0].k : null;
  };
  for (const { s, f, dep, seg } of pendingDeps) {
    if (stems(s).length < 2) continue;
    const cut = dep.index + dep[0].length;
    if (/(bagli|bekliyor|bagimli)/.test(dep[0])) continue; // yön cümleden güvenle okunamıyor
    const pre = match(f.slice(0, cut)), post = match(f.slice(cut), pre);
    if (pre && post) links.push({ src: pre.key, dst: post.key, type: 'depends', segment_id: seg.id });
  }
  return { topics, decisions, tasks, links };
}
