# Lisans ve atıf matrisi

31 Aralık 2026'da denetlendi. "Dayanak" sütunu lisansın nereden okunduğunu söyler. Hukuki görüş değildir.

Depo üçüncü taraf kod, model ya da yazı tipi içermez: paketler `npm ci` ile, modeller `npm run setup` ve `npm run setup:ses` ile kendi kaynaklarından iner. İkili paket (zip/exe) yayımlarsanız "Paketlenirse" sütunu geçerli olur.

## Proje

| Parça | Durum |
|---|---|
| PARS Meeting kaynak kodu | [Apache-2.0](../LICENSE), Copyright 2026 Ozan Möhürcü |
| `test/fixtures/`, `examples/`, demo verisi | Bu proje için yazılmış kurgu. Metinlerin bir bölümünü dil modelleri yazdı; kişiler uydurmadır. |

## Çalışma zamanı ve modeller

| Bileşen | Sürüm | Lisans | Dayanak | Paketlenirse |
|---|---|---|---|---|
| [TinyASR](https://github.com/dkaraush/tinyasr) kodu ve modelleri | `c2e03f2` | Apache-2.0 | depo LICENSE ve README | lisans metni; `pars-asr.exe` bu kodu içerir |
| ↳ eğitim verisi YODAS v3 | | CC BY 3.0 | TinyASR README | atıf önerilir; kaynak bazında atıf veri kartındadır |
| [Silero VAD](https://github.com/snakers4/silero-vad) | TinyASR ile gelen | MIT | depo LICENSE | telif bildirimi. README rozetinin alt metni CC BY-NC der, LICENSE dosyası MIT'tir |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (node, win-x64) | 2.0.4 | Apache-2.0 | npm `package.json` | npm paketinde LICENSE dosyası yok, metni siz ekleyin |
| ↳ ONNX Runtime DLL | sherpa ile gelen | MIT | bilinen proje lisansı; pakette metin yok | lisans metni ekleyin |
| [pyannote segmentation 3.0](https://huggingface.co/pyannote/segmentation-3.0), sherpa dönüşümü | | MIT | model kartı ve dosyayla gelen LICENSE (© 2022 CNRS) | telif bildirimi. Özgün sayfa indirme öncesi iletişim bilgisi ister; sherpa dağıtımı istemez |
| [3D-Speaker ERes2Net base](https://www.modelscope.cn/models/iic/speech_eres2net_base_sv_zh-cn_3dspeaker_16k) | | Apache-2.0 | ModelScope model kaydındaki License alanı | lisans metni |
| [llama.cpp](https://github.com/ggml-org/llama.cpp), isteğe bağlı | b13368 | MIT | depo | telif bildirimi |
| [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) (unsloth GGUF), isteğe bağlı | Q4_K_M | Apache-2.0 | özgün model kartı | lisans metni |
| [EMA Lightning](https://github.com/canberk7/ema-lightning) kodu | 1.3.0 | Apache-2.0 | PyPI kaydı ve paketteki LICENSE | lisans metni ve atıf (Canberk Aslan) |
| ↳ [ağırlıkları](https://huggingface.co/canberkkkkkk/ema-lightning) | `1ff3873` | Apache-2.0, ticari kullanım dahil | model kartı | aynı. Kart, sesin yapay zekâ üretimi olduğunun dinleyene söylenmesini ister. Eğitim verisi sentetiktir (VoxCPM2); ses gerçek bir kişiye ait değildir |
| ↳ [normalizer-tr](https://github.com/erdemtuna/normalizer-tr) | 0.11.1 | Apache-2.0 | PyPI kaydı ve paketteki LICENSE | lisans metni ve atıf (Erdem Tuna); içindeki Rust paketlerinin metinleri wheel'dedir |
| ↳ PyTorch ve bağımlılıkları | 2.11.0 | BSD-3-Clause; ötekiler MIT, BSD, Apache-2.0, PSF, MPL-2.0 (tqdm) | paket kayıtları | dağıtılmaz; kurulum betiği indirir ya da var olanı kullanır |
| [FLEURS tr_tr](https://huggingface.co/datasets/google/fleurs) | | CC BY 4.0 | veri kartı | yalnızca ölçüm; depoda yok |

## npm paketleri (kilit dosyasındaki tamamı)

| Lisans | Paketler |
|---|---|
| MIT | ws 8.23.4, docx 9.23.0, pdfkit 0.21.0 ve bunlarla gelenler: @noble/ciphers, @noble/hashes, @types/node, brotli, dfa, fflate, fontkit, linebreak, nanoid, png-js, restructure, undici-types, unicode-properties, unicode-trie |
| Apache-2.0 | playwright-core 1.66.1 (Meet botu ve testler), sherpa-onnx-node ve platform paketleri |
| OFL-1.1 | @fontsource-variable/source-serif-4 6.0.3. Yazı tipi tek başına satılamaz, lisans metniyle dağıtılır |

GPL, AGPL ya da ticari olmayan koşullu paket yok. Rust tarafında TinyASR dışında bağımlılık yok (`Cargo.lock`).

Paketlerin kendi lisans metinleri [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) dosyasındadır; `node scripts/notices.js` yeniden üretir. brotli, dfa ve sherpa-onnx paketlerinde metin yok, yalnızca lisans adı yazıyor.

## Görseller

`web/icon.svg` ve arayüz simgeleri bu proje için çizildi. Depoda fotoğraf, video ya da ses kaydı yoktur; açılış yalnızca yazıyla gösterilir. Google Meet, Zoom ve Teams logoları kullanılmaz, adlar düz yazıyla geçer.

## İndirilen dosyalar

`node scripts/setup.js` ilk beşini, `npm run setup:ses` EMA Lightning'i indirir ve bu özetlerle doğrular. Python paketlerinin özetleri: `scripts/ses-paketler.txt`, `scripts/ses-tam.txt`.

| Dosya | Kaynak | SHA-256 |
|---|---|---|
| `models/tr-az.tzf` | TinyASR deposu `models/` (açılmış) | `7026d94521e77c9a85daa14a24a5b255cb27fce9455de2bb4d1c92a3ff2cd3e6` |
| `models/silero_vad.onnx` | aynı | `f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31` |
| `models/tinypar.tpar` | aynı | `0a1d94dd4580a67ba3a38946ff66681e2640bf02e411604410a12b6103896ac9` |
| `models/diar/segmentation.onnx` | [sherpa-onnx speaker-segmentation-models](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2) | `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079` |
| `models/diar/embedding.onnx` | [3dspeaker eres2net base](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx) | `f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498` |
| `models/ema-lightning/ema.pt` | canberkkkkkk/ema-lightning `1ff3873` | `95aec03dafbe0e1d69bca774ab597c779464729a14bc99bfcb52480090c7dfe6` |
| `models/ema-lightning/decoder.pt` | aynı | `9595819b173f411340f63d11332695121a97f8bf1f6d8b6fef0b21cf99c7ad67` |
| `models/tinylid.bin` (kullanılmıyor) | TinyASR deposu | `fd4535843d26625a3267b5ca269e145007c62188da718672930bb409653e64bc` |
| `models/llm/Qwen3.5-2B-Q4_K_M.gguf` (isteğe bağlı) | Hugging Face, unsloth GGUF deposu | `aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223` |
| `bin/llama/` (isteğe bağlı) | [b13368 win-cpu-x64](https://github.com/ggml-org/llama.cpp/releases/download/b13368/llama-b13368-bin-win-cpu-x64.zip) | |
| `bin/pars-asr.exe` | bu depodan derlenir (`native/`) | derlemeye göre değişir |
