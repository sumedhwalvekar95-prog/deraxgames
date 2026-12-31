import os
import wave
import numpy as np
from PIL import Image

WORKSPACE = "/workspace"
AUDIO_DIR = os.path.join(WORKSPACE, "assets", "audio")
TEX_DIR = os.path.join(WORKSPACE, "assets", "textures")
os.makedirs(AUDIO_DIR, exist_ok=True)

SR = 22050


def save_wav(filename, samples):
    samples = np.clip(samples, -1.0, 1.0)
    pcm = (samples * 32767.0).astype(np.int16)
    path = os.path.join(AUDIO_DIR, filename)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    print(f"Wrote {path} ({len(samples)/SR:.2f}s)")


def make_laser():
    dur = 0.22
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = 1150 * np.exp(-t * 14.0) + 180
    phase = 2 * np.pi * np.cumsum(freq) / SR
    sig = 0.55 * np.sin(phase) + 0.25 * np.sign(np.sin(phase * 1.5)) * np.exp(-t * 18)
    env = np.minimum(1.0, t / 0.008) * np.exp(-t * 11.0)
    save_wav("laser.wav", sig * env * 0.75)


def make_missile():
    dur = 0.65
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 1, len(t))
    # Lowpass smooth
    kernel = np.ones(12) / 12.0
    whoosh = np.convolve(noise, kernel, mode="same")
    freq = 280 * np.exp(-t * 2.5) + 75
    phase = 2 * np.pi * np.cumsum(freq) / SR
    tone = np.sin(phase) * 0.35
    env = np.minimum(1.0, t / 0.04) * np.exp(-t * 3.8)
    save_wav("missile.wav", (whoosh * 0.65 + tone) * env * 0.8)


def make_explosion():
    dur = 1.15
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(1337)
    noise = rng.normal(0, 1, len(t))
    k1 = np.ones(24) / 24.0
    low_noise = np.convolve(noise, k1, mode="same")
    sub = np.sin(2 * np.pi * (95 * np.exp(-t * 3.2) + 28) * t)
    crack = noise * np.exp(-t * 18.0) * 0.5
    env = np.minimum(1.0, t / 0.015) * np.exp(-t * 2.6)
    save_wav("explosion.wav", (low_noise * 0.7 + sub * 0.6 + crack) * env * 0.85)


def make_pickup():
    dur = 0.38
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    s1 = np.sin(2 * np.pi * 660 * t) * np.exp(-t * 12)
    s2 = np.sin(2 * np.pi * 990 * np.maximum(0, t - 0.07)) * (t >= 0.07) * np.exp(-np.maximum(0, t - 0.07) * 10)
    s3 = np.sin(2 * np.pi * 1320 * np.maximum(0, t - 0.14)) * (t >= 0.14) * np.exp(-np.maximum(0, t - 0.14) * 9)
    save_wav("pickup.wav", (s1 + s2 + s3) * 0.45)


def make_ui_click():
    dur = 0.08
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    sig = np.sin(2 * np.pi * 880 * t) * 0.6 + np.sin(2 * np.pi * 1760 * t) * 0.3
    env = np.minimum(1.0, t / 0.004) * np.exp(-t * 48)
    save_wav("ui_click.wav", sig * env * 0.55)


def make_airlock():
    dur = 0.7
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(9)
    hiss = np.convolve(rng.normal(0, 1, len(t)), np.ones(6) / 6.0, mode="same")
    hiss_env = np.minimum(1.0, t / 0.05) * np.exp(-t * 4.5)
    clunk = np.sin(2 * np.pi * 120 * t) * np.exp(-t * 22)
    save_wav("airlock.wav", (hiss * hiss_env * 0.4 + clunk * 0.65) * 0.75)


def make_footstep():
    dur = 0.11
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(77)
    thud = np.sin(2 * np.pi * (140 * np.exp(-t * 24) + 45) * t) * 0.7
    grit = np.convolve(rng.normal(0, 1, len(t)), np.ones(8) / 8.0, mode="same") * 0.25
    env = np.minimum(1.0, t / 0.005) * np.exp(-t * 28)
    save_wav("footstep.wav", (thud + grit) * env * 0.5)


def make_mission_complete():
    dur = 0.85
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    notes = [(0.0, 523.25), (0.12, 659.25), (0.24, 783.99), (0.38, 1046.5)]
    sig = np.zeros_like(t)
    for start, f in notes:
        dt = np.maximum(0, t - start)
        mask = t >= start
        sig += mask * (np.sin(2 * np.pi * f * dt) * 0.6 + np.sin(2 * np.pi * f * 2 * dt) * 0.2) * np.exp(-dt * 4.5)
    save_wav("mission_complete.wav", sig * 0.5)


def resize_skybox():
    sky_path = os.path.join(TEX_DIR, "space_skybox.png")
    if os.path.exists(sky_path):
        im = Image.open(sky_path).convert("RGB")
        if im.size != (2048, 1024):
            im = im.resize((2048, 1024), Image.Resampling.LANCZOS)
            im.save(sky_path, optimize=True)
            print("Resized space_skybox.png to 2048x1024")


if __name__ == "__main__":
    make_laser()
    make_missile()
    make_explosion()
    make_pickup()
    make_ui_click()
    make_airlock()
    make_footstep()
    make_mission_complete()
    resize_skybox()
