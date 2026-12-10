"""Huffaz Cilik's teacher words, said aloud after an answer (huffaz-cilik/audio/guru/*.mp3).

Made once with Meta's MMS-TTS Malay voice (facebook/mms-tts-zlm, CC BY-NC 4.0: free for
non-commercial use, with credit). The game plays them a little slower for the ustaz and faster
(higher) for the ustazah (sound.js). The files are in the repo; run this again only to change the
words:

    uv run --python 3.12 --with torch --with transformers --with soundfile --with librosa \
        python tools/huffaz-voice.py

Each phrase was checked with a speech recogniser (openai/whisper-small, Malay): it hears it word
for word at both teachers' rates. A lone word ("Syabas!") the voice says unclearly, so each is a short
phrase, and "Syabas" is spelt "syaabas" for the voice to say it right.
"""
import pathlib

import librosa
import numpy as np
import soundfile as sf
import torch
from transformers import AutoTokenizer, VitsModel

# file → what the voice reads. The file is named for the first word of the teacher's line it
# goes with (lines.js: betul, kombo, separa, salah, cubaLagi).
PHRASES = {
    'syabas': 'syaabas, kamu betul!',
    'tahniah': 'tahniah, kamu betul!',
    'jawapan': 'jawapan kamu betul!',
    'cuba': 'cuba lagi, kamu boleh!',
    'kamu': 'kamu boleh, cuba lagi!',
    'sikit': 'sikit lagi, cuba lagi!',
}
SEED = 1  # the take that was heard right (see above)

OUT = pathlib.Path(__file__).resolve().parent.parent / 'huffaz-cilik' / 'audio' / 'guru'
MODEL = 'facebook/mms-tts-zlm'


def main():
    tok = AutoTokenizer.from_pretrained(MODEL)
    model = VitsModel.from_pretrained(MODEL)
    rate = model.config.sampling_rate
    OUT.mkdir(parents=True, exist_ok=True)
    for slug, text in PHRASES.items():
        torch.manual_seed(SEED)
        with torch.no_grad():
            wave = model(**tok(text, return_tensors='pt')).waveform[0].numpy()
        wave, _ = librosa.effects.trim(wave, top_db=50)  # gentle: a soft 'sy' or 'h' stays
        wave = wave / max(1e-6, np.abs(wave).max()) * 0.7  # every phrase as loud
        fade = int(rate * 0.01)
        wave[:fade] *= np.linspace(0, 1, fade)
        wave[-fade:] *= np.linspace(1, 0, fade)
        path = OUT / f'{slug}.mp3'
        sf.write(path, wave, rate, format='MP3')
        print(f'{slug}: {len(wave) / rate:.2f} s, {path.stat().st_size} bytes')


if __name__ == '__main__':
    main()
