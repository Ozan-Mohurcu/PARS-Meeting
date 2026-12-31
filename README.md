# PARS Meeting

Türkçe toplantı asistanı. Windows'ta, tek bilgisayarda, yalnızca CPU ile çalışır. Toplantı sesini yazıya döker, konuşmacıları ayırır, karar ve işleri kaynağıyla listeler, sorularınızı kayıtlardan yanıtlar. Ses ve metin bilgisayarınızda kalır; bulut servisi ya da API anahtarı kullanmaz.

[English summary](#english-summary)

## Durum

Deneysel sürüm, 0.1.0.

- Gerçek bir Google Meet, Zoom ya da Microsoft Teams toplantısında ve gerçek mikrofonla denenmedi. Testler sentetik ses ve yerel sahte toplantı sayfalarıyla yapıldı.
- Uygulama toplantıya kendisi katılmaz. Toplantıya tarayıcıda siz katılır, sekmenin sesini siz paylaşırsınız.
- Deneysel Google Meet botu kapalı gelir (`PARS_MEET_BOT=1` ile açılır). Google koşullarına uygunluğu incelenmedi. Zoom ve Teams için bot yoktur.
- Kayıt için bütün katılımcıların rızası gerekir. Her katılımcının onayı işaretlenmeden sunucu ses, altyazı ve transkript kabul etmez. Uygulama rızanın gerçekten alındığını doğrulayamaz; bu sizin sorumluluğunuzdur.
- Yalnızca Windows 11'de ve Chrome ile denendi.

## Kurulum

Gerekenler: Windows 10 ya da 11 (64 bit), [Node.js 24](https://nodejs.org) ya da üstü, güncel Chrome ya da Edge.

```powershell
git clone https://github.com/Ozan-Mohurcu/PARS-Meeting
```

```powershell
cd PARS-Meeting
```

```powershell
npm ci
```

```powershell
npm run demo
```

http://127.0.0.1:4781 adresini açın. Kurgusal toplantılar hazır gelir. `PARS Demo.cmd` dosyasına çift tıklamak son iki adımı birlikte yapar.

Bu aşamada model yoktur ve uygulama metinle çalışır: takvim, transkript yükleme, karar ve iş çıkarma, arama, Akış Haritası, dışa aktarma ve EMA'nın yazılı yanıtları kullanılabilir. Denemek için **Takvim** sayfasından `examples/ornek-takvim.ics` dosyasını alın, toplantıda onayları işaretleyin ve **Kayıt ve onay** sekmesinden `examples/ornek-toplanti.vtt` dosyasını yükleyin.

Ses için iki ayrı ek kurulum vardır. Biri olmadan öteki çalışır; eksik olanı uygulama açık bir iletiyle bildirir.

| Parça | Komut | Diskte |
|---|---|---|
| Node paketleri | `npm ci` | 76 MB |
| Konuşma tanıma ve konuşmacı ayırma modelleri | `npm run setup` | 86 MB (yaklaşık 78 MB iner) |
| Konuşma tanıma programı (TinyASR, kaynaktan derlenir) | `native\build.ps1` | 2 MB; Rust araç zinciri ayrıca |
| EMA'nın sesi, model | `npm run setup:ses` | 34 MB |
| EMA'nın sesi, Python paketleri: bilgisayarda uygun PyTorch varsa | aynı komut | 5 MB |
| EMA'nın sesi, Python paketleri: yoksa, CPU için PyTorch ile | aynı komut | 692 MB |

Model ağırlıkları ve paketler bu depoda yoktur. Kurulum betikleri onları sabit sürümlerden indirir ve SHA-256 ile doğrular.

### Sesi yazıya dökmek için

1. Modelleri indirin:

   ```powershell
   npm run setup
   ```

2. [Rust](https://rustup.rs) kurun. Rust'ın Windows'taki varsayılan (MSVC) araç zinciri Visual Studio C++ Build Tools ister. Onları kurmak istemiyorsanız GNU araç zincirini seçin; bu proje onunla derlenip denendi:

   ```powershell
   rustup default stable-x86_64-pc-windows-gnu
   ```

3. TinyASR kaynağını sabit sürümden alın ve derleyin:

   ```powershell
   git clone --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr vendor/tinyasr
   ```

   ```powershell
   git -C vendor/tinyasr sparse-checkout set include src web
   ```

   ```powershell
   git -C vendor/tinyasr checkout c2e03f26442ab2e4b9e14c3919a85eede2f86d84
   ```

   ```powershell
   powershell -ExecutionPolicy Bypass -File native\build.ps1
   ```

### EMA'nın sesi

64 bit Python gerekir.

```powershell
npm run setup:ses
```

[EMA Lightning](https://huggingface.co/canberkkkkkk/ema-lightning) (Canberk Aslan, Apache-2.0) kurulur. Bilgisayarda PyTorch 2.6 ya da üstünü içeren bir Python 3.11–3.14 varsa o kullanılır, değiştirilmez. Yoksa Python 3.12 gerekir ve CPU için PyTorch proje klasörüne iner. Bu ikinci yolu kendiniz seçmek için:

```powershell
npm run setup:ses -- --isolated
```

Kurulumdan sonra ses üretimi ağ kullanmaz: motor `HF_HUB_OFFLINE=1` ile açılır ve ağ çağrıları engellenir. Başka ses motoru yoktur. Kurulu değilse EMA yazıyla yanıtlar ve kurulum komutunu gösterir.

Ses yapay zekâ üretimidir, gerçek bir kişiye ait değildir. Başkalarına dinletirken bunu belirtin.

## Çalıştırma

| Dosya | Ne yapar | Veri klasörü | Adres |
|---|---|---|---|
| `PARS Demo.cmd` | kurgusal toplantılarla açar | `data-demo/` | http://127.0.0.1:4781 |
| `PARS Meeting.cmd` | kendi toplantılarınız için açar | `%LOCALAPPDATA%\PARSMeeting` | http://127.0.0.1:4780 |

Pencereyi kapatınca uygulama kapanır. Demo penceresine gerçek toplantı eklemeyin.

| Ortam değişkeni | Etkisi |
|---|---|
| `PARS_DATA` | başka veri klasörü |
| `PARS_PORT` | başka port |
| `PARS_PRIORITY=normal` | motorların önceliğini yükseltir (varsayılan düşük) |
| `PARS_MEET_BOT=1` | deneysel Meet botunu açar |

Kayıtların yedeği yoktur, gerekirse kendiniz alın. `PARS_DATA` OneDrive içindeyse uygulama uyarır.

## Kullanım

1. **Yeni toplantı** ile adı, saati, katılımcıları ve varsa bağlantıyı girin. Platform bağlantıdan anlaşılır.
2. **Kayıt ve onay** sekmesinde her katılımcının onayını işaretleyin. Kayıttan önce herkese haber verin; **Bilgilendirme metnini kopyala** düğmesi hazır bir metin verir.
3. Kaynağı seçin:
   - **Mikrofonla kaydet**: aynı odadaki toplantı.
   - **Meet / Zoom / Teams sekmesinin sesini al**: toplantıya tarayıcıda katılın, paylaşım penceresinde o sekmeyi ve "Sekme sesini de paylaş" seçeneğini işaretleyin. Sekmede yalnızca karşı tarafın sesi vardır. Kendi sesiniz için "kendi mikrofonumu da ekle"yi işaretleyin ve kulaklık takın.
   - **Ses dosyası yükle** ya da **Transkript yükle** (VTT, SRT, JSON, düz metin).
4. **Bitir ve işle** deyin. Bulunan kararlar ve işler "Onay bekliyor" olarak gelir; kaynağına bakıp onaylayın, düzeltin ya da kaldırın.

Adı bilinmeyen kişi "Konuşmacı N" kalır, elle düzeltilir. Ses, "Sesi sakla" seçilmedikçe metne çevrilince silinir. Onay geri çekilirse kayıt durur ve geçici ses silinir.

EMA'ya düğmeyi basılı tutarak ya da yazarak soru sorabilirsiniz. Kural ve arama tabanlıdır, yalnızca kayıtlarınızdan yanıtlar ve kaynağını gösterir. EMA konuşurken mikrofon kaydı susar; o sırada konuşan insan da kaydedilmez. Toplantıya ses göndermek ayrı ve kapalı bir ayardır, her yanıtta onay ister, sanal ses kablosu gerektirir ve denenmedi.

### Platform koşulları

| | Tarayıcıda katılma | Ne engelleyebilir |
|---|---|---|
| Google Meet | bağlantı doğrudan açılır | toplantı sahibinin kabulü |
| Zoom | "Join from your browser" | toplantı sahibi web katılımını kapatmış olabilir; uçtan uca şifreli toplantı web'den açılmaz ([Zoom](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0060732)) |
| Microsoft Teams | "Continue on this browser" | kuruluş hesapsız katılımı kapatmış olabilir, lobi ya da doğrulama isteyebilir ([Microsoft](https://support.microsoft.com/en-us/teams/meetings/join-a-meeting-without-an-account-in-microsoft-teams)) |

PARS bu ayarları aşmaz. Tarayıcıdan katılamıyorsanız ses dosyası ya da platformun verdiği transkripti yükleyin. Zoom webinar ve kamu bulutu (gov) bağlantıları desteklenmez.

## Ölçümler ve sınırlar

| Ölçü | Sonuç | Neyle |
|---|---|---|
| Sözcük hatası | %5,2 | 40 insan okuması (FLEURS), toplantı değil |
| Karar / iş bulma | %65 / %76 | bir dil modeline yazdırılmış 8 kurgusal toplantı |
| İlk metnin görünmesi | 161 sn'lik seste 4,7 sn, işlemin bitişi 45,5 sn | CPU'su dolu bilgisayarda tek koşu |
| EMA'nın sesi | gerçek zamanın 9–11 katı hızda | 2 CPU iş parçacığı |

- Kararların yaklaşık üçte biri, işlerin dörtte biri kaçabilir. Önemli toplantıda konuşmaları da okuyun.
- Konuşmacı ayırma yavaştır; üst üste konuşmada ölçülmedi.
- Bilgisayar başka işle doluyken canlı metin gecikebilir.
- Yinelenen takvim etkinliğinin yalnızca ilki alınır.

Yöntem ve ayrıntı: [docs/OLCUMLER.md](docs/OLCUMLER.md)

## Test

```powershell
npm test
```

```powershell
node scripts/e2e.js all
```

İlki yalnızca Node ister; EMA'nın sesi kurulu değilse ona ait test atlanır. İkincisi Chrome, modeller, `bin/pars-asr.exe` ve EMA'nın sesini ister. Testler gerçek toplantıya bağlanmaz. Sonuçlar: [docs/TEST-RAPORU.md](docs/TEST-RAPORU.md). Gerçek toplantı için plan: [docs/TEST-PLANI.md](docs/TEST-PLANI.md).

## Lisans

Copyright 2026 Ozan Möhürcü. [Apache License 2.0](LICENSE).

Üçüncü taraf bileşenler kendi lisanslarıyla iner: [NOTICE](NOTICE), [docs/LISANSLAR.md](docs/LISANSLAR.md), [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Konuşma tanıma: [TinyASR](https://github.com/dkaraush/tinyasr). Ses: [EMA Lightning](https://github.com/canberk7/ema-lightning), Canberk Aslan. Sayı ve tarih okunuşu: [normalizer-tr](https://github.com/erdemtuna/normalizer-tr), Erdem Tuna.

Google Meet, Google LLC'nin; Microsoft Teams, Microsoft şirketler grubunun; Zoom, Zoom Communications, Inc.'in markasıdır. Adlar yalnızca uyumluluğu anlatır. PARS Meeting bu şirketlerle bağlantılı değildir ve onlarca onaylanmamıştır.

## English summary

PARS Meeting is an experimental meeting assistant for Turkish speech. It runs locally on Windows, on the CPU only. It transcribes meeting audio, separates speakers, lists decisions and tasks with their sources, and answers questions from your own records. The interface is in Turkish. Audio and text stay on your computer.

Status: version 0.1.0. It has not been tested in a real Google Meet, Zoom or Teams meeting, nor with a real microphone. Tests use synthetic audio and local mock pages. You join the meeting in your browser and share the tab audio yourself. An experimental Google Meet bot exists and is off by default. Every participant must agree to being recorded; the server refuses audio until each consent is marked, but it cannot verify that consent was given.

Setup needs 64-bit Windows 10 or 11, Node.js 24 or later, and Chrome or Edge:

```powershell
git clone https://github.com/Ozan-Mohurcu/PARS-Meeting
```

```powershell
cd PARS-Meeting
```

```powershell
npm ci
```

```powershell
npm run demo
```

Open http://127.0.0.1:4781. The demo works without any model, using text only.

- Speech recognition: run `npm run setup` (86 MB of models), then fetch and build TinyASR with Rust using the commands under [Sesi yazıya dökmek için](#sesi-yazıya-dökmek-için).
- Spoken answers: run `npm run setup:ses`. It installs EMA Lightning (34 MB) and needs 64-bit Python. Without a suitable PyTorch on the computer it also installs a CPU build, 692 MB in total. The voice is generated by AI.

Model weights are not part of this repository. The scripts download pinned versions and verify SHA-256 checksums. Licence: Apache-2.0.
