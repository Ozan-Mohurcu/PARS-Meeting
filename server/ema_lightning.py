"""EMA Lightning (Canberk Aslan, Apache-2.0) yan süreci: yalnızca CPU, ağ kapalı.

stdin : "<hız> <örnekleme hızı> <base64 metin>"   stdout: "READY <ses adı>", "OK <base64 WAV>", "ERR <neden>"
"""
import base64
import hashlib
import io
import json
import os
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / "server/ema-lightning.json").read_text(encoding="utf-8"))
THREADS = max(1, int(os.environ.get("PARS_TTS_THREADS") or 2))
# torch yüklenmeden önce: GPU görünmez, Hugging Face çevrimdışı.
os.environ.update(CUDA_VISIBLE_DEVICES="-1", HF_HUB_OFFLINE="1", OMP_NUM_THREADS=str(THREADS), MKL_NUM_THREADS=str(THREADS))
sys.path.insert(0, str(ROOT / CFG["packages"]))


def no_network(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "socket.sendto"):
        raise PermissionError("ses motoru ağa çıkamaz")


sys.addaudithook(no_network)
pipe, sys.stdout = sys.stdout, sys.stderr  # kitaplık çıktısı protokole karışmasın


def reply(line):
    pipe.write(line + "\n")
    pipe.flush()


def load():
    paths = {name: ROOT / CFG["dir"] / name for name in CFG["files"]}
    for name, sha in CFG["files"].items():
        if hashlib.sha256(paths[name].read_bytes()).hexdigest() != sha:
            raise RuntimeError(f"{name} özeti tutmuyor; npm run setup:ses ile yeniden kurun")
    import torch

    torch.set_num_threads(THREADS)
    from ema_lightning.api import EMA
    from ema_lightning.decoder import load_decoder
    from ema_lightning.frontend import Frontend
    from ema_lightning.model import load_acoustic

    # EMA() ağırlığı Hub'ın "main" dalından ister; burada sabitlenmiş yerel dosyalar verilir.
    model = load_acoustic(paths["ema.pt"], "cpu")
    ema = EMA._from_parts(model, load_decoder(paths["decoder.pt"], "cpu"), Frontend(model.vocab), "cpu")
    ema._batch_size = 1  # istekler sıralı; toplu iş ölçümü gereksiz
    return ema


def main():
    ema = load()
    import numpy as np

    ema.say("Hazır.", seed=0)
    reply(f"READY {CFG['voice']}")
    for line in sys.stdin:
        try:
            speed, rate, text = line.split()
            speech = ema.say(base64.b64decode(text).decode("utf-8"), speed=float(speed), seed=0, sample_rate=int(rate))
            audio = speech.audio
            loud = audio[np.abs(audio) > 0.005]
            if loud.size:  # cümleler arası düzey farkını giderir (-18 dB); tepeler 0,9'un altında yumuşatılır
                audio = audio * min(4.0, 10 ** (-18 / 20) / float(np.sqrt((loud ** 2).mean())))
                size = np.abs(audio)
                audio = np.where(size > 0.6, np.sign(audio) * (0.6 + 0.3 * np.tanh((size - 0.6) / 0.3)), audio)
            out = io.BytesIO()
            with wave.open(out, "wb") as f:
                f.setnchannels(1)
                f.setsampwidth(2)
                f.setframerate(speech.sample_rate)
                f.writeframes((audio * 32767.0).round().astype("<i2").tobytes())
            reply("OK " + base64.b64encode(out.getvalue()).decode())
        except Exception as error:
            reply("ERR " + str(error).replace("\n", " "))


try:
    main()
except Exception as error:
    reply("ERR " + f"{type(error).__name__}: {error}".replace("\n", " "))
    sys.exit(1)
