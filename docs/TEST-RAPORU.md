# Test raporu

Sürüm 0.1.0, 31 Aralık 2026, Windows 11, Node.js 24, Chrome.

Gerçek bir Google Meet, Zoom ya da Microsoft Teams toplantısı denenmedi. Gerçek mikrofon da kullanılmadı. Sekme paylaşımı testleri gerçek Chrome'da, platform adresinde yerel olarak karşılanan sahte bir sayfayla ve sentetik sesle yapıldı; istekler ağa çıkmaz. Yapılacak saha testleri: [TEST-PLANI.md](TEST-PLANI.md).

## Sonuçlar

Yeni bir klonda, README'deki adımlarla kurularak alındı.

| Koşu | Sonuç |
|---|---|
| `npm test`, hiçbir model kurulu değilken | 49 geçti, 1 atlandı (EMA'nın sesi) |
| `npm test`, bütün parçalar kuruluyken | 50 geçti |
| `node scripts/e2e.js all` | 68 geçti |
| Kurulum: modeller, TinyASR derlemesi, EMA'nın sesi | üçü de tamamlandı; derleme Rust'ın GNU araç zinciriyle |
| Modelsiz açılış | açılış yazıyla gösterilir; takvim, transkript, karar ve iş çıkarma, EMA'nın yazılı yanıtı çalışır. Ses istenince kurulum iletisi görünür |
| EMA'nın sesi, çevrimdışı ayarla, testlerde geçmeyen bir cümle | üretildi; ses sürecinin açık ağ bağlantısı yoktu. Konuşma tanıma saati, sayıyı ve tutarı doğru yazdı |

## Kapsam

| Denetim | Google Meet | Zoom | Teams | Nasıl |
|---|---|---|---|---|
| Geçerli bağlantı tanınır; http, benzer alan adı, kullanıcı bilgisi, port ve yönlendirme reddedilir | geçti | geçti | geçti | birim |
| Hata metni, işlem kaydı ve toplantı listesi bağlantıyı ya da parolayı içermez | geçti | geçti | geçti | sunucu |
| Doğru adres yeni sekmede, yönlendiren bilgisi olmadan açılır | geçti | geçti | geçti | Chrome |
| Onaysız ses reddedilir; onay geri çekilince kayıt durur ve ses silinir | geçti | geçti | geçti | sunucu, Chrome |
| Sekme paylaşımı, yerel tanıma, konuşmacı ve karar | geçti | geçti | geçti | Chrome, gerçek motor |
| Arşiv, arama ve EMA yalnızca seçilen platformun kaydını verir | geçti | geçti | geçti | Chrome |
| Takvim dosyasından bağlantı alınır | geçti | geçti | geçti | sunucu |

Ayrıca sınananlar: paylaşım izni verilmezse ya da sekme sesi paylaşılmazsa kayıt başlamaz; sekme 15 saniye sessizse uyarı çıkar; sekme kapanırsa o ana kadarki kayıt işlenir; ses motoru kurulu değilse açık hata verilir ve başka sese geçilmez; aynı metin aynı sesi üretir ve ses kırpılmaz.

## Sınanmayanlar

- Platformların kendi sayfaları, lobileri, izin kutuları ve web istemcisi kısıtları.
- Gerçek mikrofon, hoparlör yankısı ve canlı insan sesi. Mikrofon, dosyadan beslenen sahte bir aygıttı.
- Paylaşım penceresinde seçimi insan yerine bir Chrome ayarı yaptı.
- Edge, Windows 10 ve ikinci bir bilgisayar.
- Meet botu yalnızca yerel sahte sayfada denendi.
- Toplantıya EMA sesi gönderme.
- EMA'nın sesi yerel konuşma tanımayla geri okunarak denetlendi, dinleme testi yapılmadı. Saat, tarih, para ve yüzde doğru yazıldı; "PARS Meeting" ve "Teams" adları bazen yanlış yazıldı.

## Yineleme

```powershell
npm test
```

```powershell
node scripts/e2e.js all
```

Bölümler ayrı da çalışır: `platforms`, `meeting`, `ema`, `flow`, `intro`, `draft`, `views`.
