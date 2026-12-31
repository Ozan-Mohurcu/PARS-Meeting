// Demo verisi: kurgusal kişi ve toplantılar. Her kayıt is_demo=1 taşır, arayüzde "Demo" olarak görünür.
const day = (n, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d; };
/** Hafta sonuna denk gelen demo gününü iş gününe kaydırır. */
const work = (n, h, m) => { const d = day(n, h, m); while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + (n < 0 ? -1 : 1)); return d; };

const P = { a: 'Ayşe Demir', m: 'Mehmet Kaya', z: 'Zeynep Arslan', c: 'Can Yıldız' };

export const WEEKLY_PREV = [
  ['a', 'Herkese günaydın, kaydın açık olduğunu hatırlatayım, hepiniz onay verdiniz.'],
  ['a', 'İlk konumuz mobil uygulama sürümü.'],
  ['m', 'Beta sürümünde çökme oranı yüzde ikinin altına indi, ama bildirim izinleri hâlâ sorunlu.'],
  ['a', 'O zaman mobil uygulama sürümünü iki hafta ertelemeye karar verdik.'],
  ['m', 'Bildirim izinleri hatasını cuma gününe kadar düzelteceğim.'],
  ['a', 'Bütçe planı konusuna geçelim.'],
  ['z', 'Reklam harcaması planın yüzde on üzerinde, ayrıntılı tabloyu henüz çıkarmadım.'],
  ['z', 'Reklam bütçesi tablosunu haftaya salıya kadar hazırlayacağım.'],
  ['a', 'Reklam bütçesi için yeni harcamayı onaylıyoruz ama tavan aynı kalacak.'],
];

export const WEEKLY = [
  ['a', 'Günaydın arkadaşlar, toplantıya başlayabiliriz. Kayıt için hepinizden onay aldık, teşekkür ederim.'],
  ['a', 'İlk konumuz müşteri paneli yenilemesi.'],
  ['c', 'Yeni müşteri paneli tasarımını on iki müşteriyle denedik. Dokuzu raporlara daha hızlı ulaştığını söyledi.'],
  ['z', 'Eski panelden kalan filtreler kafa karıştırıyor, destek taleplerinin üçte biri oradan geliyor.'],
  ['a', 'O zaman müşteri panelinde yeni tasarımla devam etmeye karar verdik.'],
  ['c', 'Müşteri paneli tasarım dosyalarını çarşamba gününe kadar tamamlayacağım.'],
  ['m', 'Ben de panelin rapor servisini 10 gün içinde yeni altyapıya taşıyacağım.'],
  ['m', 'Yalnız tasarım dosyaları tamamlanmadan rapor servisini taşımaya başlayamam.'],
  ['a', 'Peki, veri saklama politikası konusuna geçelim.'],
  ['z', 'Hukuk ekibi müşteri kayıtlarını beş yıl yerine iki yıl tutmamızı öneriyor.'],
  ['m', 'İki yıl teknik olarak kolay, ama arşivdeki kayıtları ayrıca temizlememiz gerekiyor.'],
  ['a', 'Müşteri kayıtlarını iki yıl saklama konusunda mutabık kaldık, mutabıkız.'],
  ['a', 'Mehmet, arşiv kayıtlarının temizlik planını hazırlar mısın?'],
  ['m', 'Olur, ay sonuna yetişir.'],
  ['z', 'Saklama politikası metnini hukuk ekibine cuma günü göndereceğim.'],
  ['a', 'Son konumuz deneme süresi.'],
  ['c', 'Deneme süresini on dört günden otuz güne çıkarmak dönüşümü artırabilir.'],
  ['z', 'Elimizde bunu destekleyen veri yok, önce ölçmemiz lazım.'],
  ['a', 'Deneme süresi için henüz karar vermedik, gelecek hafta yeniden bakarız.'],
  ['c', 'Zeynep deneme süresi ölçüm raporunu gelecek hafta pazartesiye kadar çıkaracak.'],
  ['a', 'Teşekkür ederim, iyi çalışmalar.'],
];

const DESIGN = [
  ['c', 'İlk konumuz tasarım dili.'],
  ['c', 'Panelde tek vurgu rengi kullanmaya ve grafikleri sadeleştirmeye karar verdik.'],
  ['z', 'Erişilebilirlik kontrol listesini perşembeye kadar paylaşacağım.'],
];

export function script(store, mid, lines) {
  let t = 4;
  for (const [who, text] of lines) {
    const dur = Math.max(1.8, text.length / 14);
    const pid = store.person(P[who]);
    store.addSegment(mid, { speaker_id: store.speaker(mid, P[who], pid, 'demo'), t0: +t.toFixed(1), t1: +(t + dur).toFixed(1), text, source: 'demo' });
    t += dur + 0.9 + (text.length % 5) * 0.4;
  }
}

/** Platformlar etiket içindir. Uydurma toplantı bağlantısı konmaz; gerçek bir toplantıya denk gelebilir. */
export function seedDemo(store) {
  if (store.get('SELECT 1 FROM meetings LIMIT 1')) return false;
  store.tx(() => {
    const mk = (title, at, min, who, x = {}) => store.createMeeting({ title, starts_at: at, ends_at: new Date(+at + min * 6e4), participants: who.map((k) => P[k]), is_demo: 1, source: 'demo', ...x });
    const past = (id) => { for (const p of store.consent(id).participants) store.setConsent(id, p.person_id, 'granted', 'Demo verisi'); };
    const w0 = mk('Ürün haftalık', work(-7, 10), 45, ['a', 'm', 'z'], { platform: 'zoom', series: 'Ürün haftalık', status: 'done' });
    past(w0); script(store, w0, WEEKLY_PREV); store.analyze(w0);
    const w1 = mk('Ürün haftalık', work(-1, 10), 50, ['a', 'm', 'z', 'c'], { platform: 'meet', series: 'Ürün haftalık', status: 'done', agenda: 'Müşteri paneli yenilemesi\nVeri saklama politikası\nDeneme süresi' });
    past(w1); script(store, w1, WEEKLY); store.analyze(w1);
    const d1 = mk('Tasarım gözden geçirme', work(-3, 14, 30), 30, ['c', 'z'], { platform: 'teams', status: 'done' });
    past(d1); script(store, d1, DESIGN); store.analyze(d1);
    // Onaylanmış ve çıkarılmış kayıtlar ayrımı demoda da görünsün.
    store.run("UPDATE topics SET status='confirmed' WHERE meeting_id=?", w1);
    store.run("UPDATE decisions SET status='confirmed' WHERE meeting_id=? AND id=(SELECT MIN(id) FROM decisions WHERE meeting_id=?)", w1, w1);
    store.run("UPDATE tasks SET status='confirmed' WHERE meeting_id=? AND id=(SELECT MIN(id) FROM tasks WHERE meeting_id=?)", w1, w1);
    mk('Ürün haftalık', work(6, 10), 50, ['a', 'm', 'z', 'c'], { platform: 'meet', series: 'Ürün haftalık', agenda: 'Rapor servisi taşıması\nDeneme süresi ölçüm raporu\nMobil sürüm takvimi' });
    mk('Hukuk ile saklama politikası', work(2, 15), 30, ['z', 'm'], { platform: 'teams', agenda: 'İki yıllık saklama süresi\nArşiv temizliği' });
    mk('Yatırımcı güncellemesi', work(8, 11, 30), 45, ['a', 'z'], { platform: 'zoom' });
  });
  return true;
}
