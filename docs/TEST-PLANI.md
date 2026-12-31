# İzinli saha testi planı

**Durum: hiçbiri yapılmadı.** Bugüne kadarki ölçümler sentetik ses, okunan FLEURS cümleleri ve yerel sahte toplantı sayfalarıyladır; gerçek toplantı sonucu diye sunulamaz. Plan, katılanların önceden verdiği izinle uygulanır.

## Önce izin

Her katılımcıya yazılı olarak gönderilir, yazılı "evet" alınır:

> [Tarih, saat] görüşmemiz PARS Meeting adlı deneysel yazılımın testidir. Sesin [bilgisayar sahibi] bilgisayarında yazıya dökülecek, buluta gönderilmeyecek. Ses ve metin ölçümden sonra en geç [tarih] silinecek. Sonuçlar yalnızca sayı olarak yayımlanacak; sesin, adın ve sözlerin yayımlanmayacak. İstediğin an "kaydı durdur" diyebilirsin; kayıt durur ve silinir. Kabul ediyor musun?

- Katılanlar 18 yaşından büyük; gerçek iş, müşteri, sağlık ya da özel bilgi konuşulmaz. Metin önceden hazırlanmış kurgudur.
- Toplantı sahibi testi yapan kişidir. Dış kurumun toplantısı kullanılmaz.
- Biri vazgeçerse ya da listede olmayan biri girerse kayıt "Sil" ile bitirilir, o oturum sayılmaz.
- İzin mesajları depoya konmaz. Ölçüm klasörü OneDrive dışında ayrı bir `PARS_DATA` klasörüdür.

## A. Tanımlı konuşmacıyla Türkçe tanıma

| | |
|---|---|
| Katılan | en az 4 kişi, en az 2 kadın ve 2 erkek; FLEURS örneğinde yalnızca erkek sesi vardı |
| Malzeme | kişi başı 3 dk okuma ve 4 kişilik 10 dk serbest konuşma. Metinde 10 karar, 15 iş, 20 özel ad, 10 tarih |
| Koşullar | (1) kulaklık mikrofonu, (2) odada tek dizüstü mikrofonu, 1–2 m |
| Doğru metin | iki kişi ayrı ayrı yazar, farkları birlikte çözer; PARS çıktısına bakmadan |

| Ölçü | Geçer | Bugünkü dayanak |
|---|---|---|
| WER, kulaklık, okuma | ≤ %10 | %5,2 (FLEURS, okuma) |
| WER, oda mikrofonu, serbest konuşma | ≤ %25 | ölçülmedi |
| Doğru konuşmacıya giden süre (üst üste konuşma hariç) | ≥ %85 | 3 temiz seste tam; küçük örnek |
| Yanlış kişiye **ad** verilmesi | 0 | ad kendiliğinden yalnız altyazı eşleşmesiyle gelir |
| Karar / iş duyarlılığı | ≥ %60 / ≥ %70 | %65 / %76 (yapay metin, ASR hatası yok) |
| Yanlış sorumlu ya da yanlış tarih | 0 | kör sette 0 |

## B. EMA konuşurken insan sesi (gerçek hoparlör ve mikrofon)

Önce **Kayıt ve onay** sekmesindeki deneysel "EMA konuşurken mikrofon kaydı susmasın" ayarı açılır; varsayılanda kapalıdır. Sentetik ölçüm hoparlörü, odayı ve tarayıcının yankı gidericisini kapsamaz; asıl karar bu testtedir.

1. Kayıt açıkken EMA'ya 10 soru sorulur. 5'inde herkes susar. 5'inde bir kişi EMA'nın üstüne önceden yazılı, en az 5 sözcüklük bir cümle söyler.
2. Üç düzen: dizüstü hoparlörü, harici hoparlör yüksek ses, kulaklık.

| Ölçü | Geçer |
|---|---|
| Transkripte giren EMA sözcüğü | dizüstü ve kulaklıkta 0; yüksek sesli hoparlörde yanıt başına en çok 1 |
| Üstüne konuşan insanın yazılan sözcükleri | ≥ %80 (bugünkü susturmada yaklaşık 0) |
| EMA dışındaki bölümlerde kayıp | 0 |

Geçerse ayar varsayılan açık yapılır (`web/audio.js`, `overlap`). Geçmezse kapalı kalır ve sonuç yazılır.

## C. Canlı Google Meet

Ön koşul: Meet arayüzünü otomatikleştirmenin [Google koşullarına](https://policies.google.com/terms) uygunluğu incelenmeden **bot testi yapılmaz**. Sekme sesi yolu bot kullanmaz, önce o denenir.

| Adım | Geçer |
|---|---|
| C1. Sekme sesi: 2 kişi, 10 dk. Meet sekmesi ve "Sekme sesini de paylaş" seçilir | kayıt süresi ile gerçek süre farkı ≤ 1 sn; karşı tarafın WER'i ≤ %20 |
| C2. Aynı kayıtta EMA 3 kez konuşturulur | işlem kaydında "0 sn EMA kapısı"; karşı tarafın o sıradaki cümlesi eksiksiz; EMA sözcüğü 0 |
| C3. Yanlışlıkla pencere ya da ekran paylaşılır | ses yoksa açık hata; ses varsa kaynak "mikrofon" sayılır ve süzgeç açık kalır |
| C4. Onay geri çekilir | 2 sn içinde durur, geçici ses silinir, işlem kaydında `capture_aborted` |
| C5. Bot (koşullar uygunsa): kabul | adı "PARS Not Botu (kayıt asistanı)" görünür, mikrofon ve kamera kapalı, altyazı satırlarının ≥ %95'i doğru adla |
| C6. Bot: ret | tek istek, ısrar yok |
| C7. Bot: listede olmayan biri konuşur | onun sözü kaydedilmez, bot ayrılır |
| C8. Silme | toplantı silinince veritabanında ve ses klasöründe metin ya da dosya kalmaz |

## D. Canlı Zoom ve Microsoft Teams

Yalnızca kendi açtığınız toplantıda, izinli katılımcılarla. Her platformda bot yoktur; kullanıcı toplantıya tarayıcıda kendisi katılır. C1–C4 ve C8 adımları aynen uygulanır, ek olarak:

| Adım | Geçer |
|---|---|
| D1. Bağlantıyı davetten yapıştır (Zoom `us0Nweb`, kişisel bağlantı; Teams iş, `/meet/`, kişisel `teams.live.com`) | platform algılanır, **Tarayıcıda aç** doğru toplantıyı açar. Resmi belgede doğrulanamayan biçimler: `?pwd=`, `/wc/join/`, `/my/`, `/meet/<no>?p=`, `teams.live.com` |
| D2. Zoom: "Join from your browser" kapalı | seçenek görünmez; PARS bunu aşmaz, dosya yükleme yolu kullanılır |
| D3. Zoom: uçtan uca şifreleme açık | web'den katılınamaz, kayıt başlamaz |
| D4. Teams: lobi, hesapsız katılım kapalı, e-posta doğrulaması | platformun kendi uyarısı görünür, PARS bir şey denemez |
| D5. Edge ile aynı akış | Chrome ile aynı sonuç |
| D6. "Kendi mikrofonumu da ekle" ile kulaklıkta 10 dk | iki taraf da yazılır, karşı tarafın sözü iki kez yazılmaz |

## Kayıt ve durdurma kuralı

Her koşu için tarih, sürüm (commit), donanım, düzen, süre, ölçüler ve başarısızlıklar `docs/OLCUMLER.md` dosyasına yazılır; başarısız koşular da yazılır. EMA'nın sesi beklenmedik biçimde kayda girer, onaysız ses saklanır ya da silinen veri kalırsa test durur ve yayın ertelenir.
