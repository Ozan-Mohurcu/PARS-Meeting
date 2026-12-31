# Ölçümler

Makine: Intel Core Ultra 5 245KF (14 çekirdek), 32 GB RAM, Windows 11. Ölçümler 31 Aralık 2026'da, bilgisayarda başka ağır işler çalışırken (toplam CPU çoğu zaman %90 üstü) alındı. Boş makinede süreler daha kısa olabilir; ölçülmedi.

Ölçümler yeniden üretilebilir; betik adları tabloların altındadır ve çıktıları `artifacts/` altına yazar.

## Konuşma tanıma: TinyASR, CPU, 2 iş parçacığı

| Ölçü | Değer |
|---|---|
| Veri | FLEURS tr_tr test, 40 gerçek insan kaydı, 486 sn |
| Sözcük hatası (WER) | %5,19 |
| Karakter hatası (CER) | %1,42 |
| Hız | gerçek zamanın 34,5 katı (RTF 0,029) |
| CPU maliyeti | 1 sn ses için 0,049 CPU-sn |
| Tepe bellek | 113 MB |
| Model yükleme | 118 ms |
| Canlı ara metin gecikmesi | ortanca 423 ms, p90 544 ms (2 kayıt) |

Sınır: FLEURS okunan, temiz, tek kişilik cümlelerdir ve örnekteki 50 kaydın hepsi erkek sesidir. Üst üste konuşma, uzak mikrofon ve Meet sıkıştırması ölçülmedi; gerçek toplantıda hata daha yüksek olacaktır.

`node scripts/bench-asr.js 40`. Örnekler için: [FLEURS tr_tr](https://huggingface.co/datasets/google/fleurs) (CC BY 4.0) `data/tr_tr/test.tsv` ve `data/tr_tr/audio/test.tar.gz` içindeki WAV dosyaları `.tmp/fleurs/` altına açılır (`test.tsv` ve `test/`).

## Uzun kayıt ve boşta kullanım

| Ölçü | Değer |
|---|---|
| Boşta sunucu | bir çekirdeğin %0,3'ü, 69 MB (15 sn, istemci bağlı değilken) |
| 10 dk 31 sn kayıt, yazıya dökme | 14 sn, 107 MB |
| Aynı kayıt, konuşmacı ayırma | 112 sn, tepe 741 MB, 2 iş parçacığı |
| Toplam işleme | 127 sn |

Darboğaz konuşmacı ayırmadır; transkript artık onu beklemez (aşağıda). Bir saatlik kayıt doğrusal ölçeklenirse yaklaşık 12 dakika sürer; bu bir tahmindir, ölçülmedi. ASR 90 sn, TTS 180 sn, LLM 45 sn boşta kalınca kapanır; konuşmacı ayırma süreci iş bitince kapanır.

`node scripts/bench-system.js 50` (varsayılan 18 kayıtla yaklaşık bir dakika)

## Transkript ne zaman okunur

Yazıya dökme biter bitmez metin görünür, konuşmacılar sonra eklenir. Gerçek ASR ve ayırma, HTTP üzerinden, FLEURS kayıtları arka arkaya:

| Ses | Önce: ilk metin | Şimdi: ilk metin | İşlemin bitişi |
|---|---|---|---|
| 27,5 sn | 7,6 sn | **0,9 sn** | 7,6 sn |
| 77 sn | 20,4 sn | **2,4 sn** | 20,4 sn |
| 161 sn | 45,5 sn | **4,7 sn** | 45,5 sn |

"Önce" sütunu bitiş süresidir, çünkü eski sürüm metni ancak o zaman gösteriyordu. Her satır tek koşudur; bilgisayarın CPU'su başka işlerle %100 doluydu ve motorlar normal öncelikle çalıştı. Varsayılan düşük öncelikte, aynı yük altında 27,5 sn'lik kaydın ilk metni 14,9 sn'de, bitişi 49 sn'de geldi. Boş makinede yinelenmedi. Boşa yakın makinede 631 sn'lik kaydın yazıya dökülmesi 14 sn, tümü 127 sn sürmüştü.

Geçici metin yalnızca bellektedir: aramaya, EMA'ya ve dışa aktarmaya girmez, düzenlenemez, onay geri çekilince verilmez. Sunucu ayırma sürerken kapanırsa, eskisi gibi, metin de kaybolur.

`node scripts/bench-draft.js 2 6 12`

**Dolu makine:** motorlar bilgisayarı yavaşlatmamak için normalin altı öncelikle çalışır. Bütün çekirdekler başka bir programla doluyken bir koşuda dakikalarca hiç ilerlemediler; süreç önceliği normale alınınca kaldıkları yerden bitirdiler. Kayıt sırasında ses kaybolmaz; canlı metin ve işleme gecikir. `PARS_PRIORITY=normal` ile önceliği yükseltebilirsiniz; uçtan uca testler ve bu iki betik öyle koşar.

## EMA konuşurken insan sesi

**Sentetik karışım**: gerçek insan okuması (FLEURS) üstüne sentetik bir sesle okunmuş EMA yanıtı (EMA Lightning'den önceki sesle) ve basit oda yansıması eklendi. Hoparlör, oda, mikrofon ve tarayıcının yankı gidericisi yoktur; gerçek oda sonucu sayılmaz. 4 kayıt, 69 insan sözcüğü; EMA her kaydın bir bölümünde konuşur.

| Yankı düzeyi (insan sesine göre) | Yöntem | Yazılan insan sözcüğü | Yazıya giren EMA sözcüğü |
|---|---|---|---|
| EMA yok | üst sınır | %94 | – |
| her düzey | susturma (**varsayılan**) | %38 | %0 |
| 0 dB | süzgeçsiz / **metin süzgeci** | %59 / **%59** | %39 / **%0** |
| −10 dB | süzgeçsiz / **metin süzgeci** | %90 / **%90** | %11 / **%0** |
| −20 dB | süzgeçsiz / **metin süzgeci** | %91 / **%91** | %0 / **%0** |
| −40 dB | süzgeçsiz / **metin süzgeci** | %94 / **%94** | %0 / **%0** |

Yalnız EMA konuşurken (insan susuyor) süzgeçsiz 36 sözcüğün 36'sı da yazıya giriyor, süzgeçten sonra 0'ı kalıyor; yankı −40 dB iken de böyle. Beş farklı yanıt ve üç düzeyde (168 sözcük) de kalan 0. −20 ve −40 dB satırları süzgecin tek sözcük kuralı değişmeden önceki koşudandır; 0 ve −10 dB son kodla ölçüldü.

Süzgeç **varsayılan olarak kapalıdır**; Kayıt ve onay sekmesindeki deneysel ayarla açılır. Gerçek hoparlör ve mikrofonla ölçülmeden (TEST-PLANI, B) varsayılan yapılmamalıdır.

Nasıl çalışır: uygulama EMA'nın ne söylediğini ve ne zaman söylediğini bilir; o aralıkta EMA metniyle aynı sırada geçen sözcükler atılır. Yalnız EMA duyulan aralık saklanan sesten de silinir. Sınırlar:

- İnsan EMA'nın üstüne konuştuysa o aralığın **saklanan sesinde** EMA'nın yankısı kalabilir ("Sesi sakla" seçiliyse).
- EMA konuşurken söylenen tek sözcük ("Evet") atılır; EMA'nın cümlesini aynen yineleyen insan da süzülür.
- Meet sekmesinin sesi alınırken EMA o sekmede çalmadığı için ne susturma ne süzgeç uygulanır; bu yol varsayılandır. Sunucu tarafı testlidir, gerçek paylaşım penceresinden hiç geçirilmedi. Tarayıcı kaynağın sekme olduğunu bildirmezse mikrofon kuralları geçerlidir.

`node scripts/bench-echo.js 4 0,-10` (dolu makinede bir dakikadan uzun sürebilir)

## Konuşmacı ayırma

29 saniyelik, birbirine benzemediği önceden denetlenmiş üç temiz erkek sesinde kişi sayısı kendiliğinden doğru bulundu (3) ve saflık 1,0 çıktı; 3,9 sn sürdü. Küçük ve kolay bir örnektir, gerçek toplantı başarısı sayılmaz. İlk denemede sesleri benzer bir çiftte sonuç kötüydü.

## Ses sentezi ve bas-konuş

| Ölçü | Değer |
|---|---|
| EMA Lightning, ilk istek (motor açılırken) | 2,1–2,2 sn |
| EMA Lightning, sonraki istekler | gerçek zamanın 9–11 katı; 5,7 sn'lik ses 0,47–0,60 sn |
| Bellek, var olan CUDA'lı torch ile / tek başına CPU torch ile | 603–798 MB / 304–325 MB; 3 dk boşta kalınca kapanır |
| Konuşurken açık ağ bağlantısı | 0; süreç ağ çağrılarını ayrıca engeller |
| Tuşu bırakma → yazılı yanıt | 316–825 ms |
| Tuşu bırakma → sesin başlaması | 628–828 ms |
| 13 sn'lik canlı kaydın bitirilip işlenmesi | 1,8–1,9 sn; testler aynı anda koşarken bir kez 7,5 sn |

İki iş parçacığı, GPU kapalı, bilgisayar başka işle doluyken ölçüldü. Uzun yanıtın tamamı üretilmeden ses başlamaz. Yerel konuşma tanımayla geri okunduğunda saat, para, yüzde ve tarih doğru duyuldu; "PARS Meeting" "Fars miting" ya da "Parse miting", "Teams" bazen "tims" diye yazıldı. İnsan dinleme testi yapılmadı. Ölçüm: `node scripts/bench-ses.js`. Aşağıdaki iki bas-konuş süresi önceki sesle ölçülmüştür.

Eski sesle aynı cümle bir koşuda yanlış duyuldu ("Bayi portalını" → "Vahiy Portal'ını"); sonraki altı koşuda ASR kaynaklı bir hata görülmedi. Yakalanan ses kaynakla hizalandı, örnek kaybı bulunmadı. Özel adlar yanlış yazılabilir.

Mikrofon yerine bilgisayar sesiyle üretilmiş WAV verildi. `node scripts/bench-tts-diar.js`, `node scripts/e2e.js ema`

## Karar ve iş çıkarımı

Kurallar ilk halinde yalnızca demo metninde sınanmıştı. Sonra iki dil modeli oturumuna, kurallar gösterilmeden, kurgusal toplantılar yazdırılıp etiketletildi. İlki (`heldout.json`) zayıflığı gösterdi ve kuralları genelleştirmekte kullanıldı, yani artık geliştirme setidir. İkincisi (`blind2.json`) kurallar dondurulduktan sonra bir kez ölçüldü.

| Kör set: 8 toplantı, 187 konuşma | Bulunan / gerçek | Kesinlik | Duyarlılık |
|---|---|---|---|
| Karar, eski kurallar | 0 / 20 | – | %0 |
| **Karar, yeni kurallar** | 13 / 20 | %76 | **%65** |
| İş, eski kurallar | 6 / 33 | %67 | %18 |
| **İş, yeni kurallar** | 25 / 33 | %76 | **%76** |

Doğru bulunan 25 işte sorumlu 23'ünde, vade 24'ünde doğruydu; ikisinde sorumlu boş kaldı, birinde vade bulunamadı. Yanlış kişi ya da yanlış tarih yazılmadı. Ölçümden sonra açık bir ek hatası düzeltildi ("buradayım" iş sayılıyordu); iş kesinliği %81'e çıktı ama bu sayı artık kör değildir. Geliştirme setinde karar %88 / %83, iş %82 / %100.

Sınır: metinler yapay zekâ tarafından yazıldı, etiketleri insan denetlemedi, ASR hatası içermez. Gerçek toplantıda daha düşük bekleyin. Pratik anlamı: **kararların yaklaşık üçte biri, işlerin dörtte biri kaçabilir.** Önemli toplantılarda transkripti de gözden geçirin.

`node scripts/eval-extract.js [dosya]`

## Yerel LLM (varsayılan kapalı)

Qwen3.5-2B Q4_K_M, yalnızca CPU, 4 iş parçacığı: soru başına 8–12 sn, tepe 2,1 GB. Dört sorudan birinde yanıtı kaynak denetiminden geçti, üçünde uygulama doğrudan alıntıya döndü. Denetim sözcük, sayı ve atıf örtüşmesine bakar; anlamı doğrulamaz. Reddedilen yanıtlardan birinde kaynakta olmayan bir iddia vardı. Bu yüzden kapalı başlar.

## EMA çekirdeği

Başsız Chrome'da 29 fps (sınır 30). Görünmezken durur, "hareketi azalt" açıkken sürekli çizim yapmaz, WebGL yoksa SVG gösterir; üçü de testte doğrulandı. Gerçek ekranda GPU yükü ölçülmedi.
