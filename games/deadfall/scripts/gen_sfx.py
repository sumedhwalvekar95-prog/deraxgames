#!/usr/bin/env python3
"""Generate realistic layered procedural WAV sound effects for Deadfall Protocol."""
import os
import wave
import numpy as np
from scipy import signal

OUT_DIR = "/workspace/assets/audio"
SR = 44100
os.makedirs(OUT_DIR, exist_ok=True)


def save_wav(filename: str, samples: np.ndarray, sr: int = SR):
    samples = np.clip(samples, -1.0, 1.0)
    pcm = (samples * 32767.0).astype(np.int16)
    path = os.path.join(OUT_DIR, filename)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def lowpass(x, cutoff, order=3):
    sos = signal.butter(order, min(cutoff / (SR * 0.5), 0.98), btype="low", output="sos")
    return signal.sosfilt(sos, x)


def bandpass(x, low, high, order=3):
    sos = signal.butter(
        order,
        [max(low / (SR * 0.5), 0.001), min(high / (SR * 0.5), 0.98)],
        btype="band",
        output="sos",
    )
    return signal.sosfilt(sos, x)


def highpass(x, cutoff, order=2):
    sos = signal.butter(order, max(cutoff / (SR * 0.5), 0.001), btype="high", output="sos")
    return signal.sosfilt(sos, x)


def make_gunshot(dur, punch_f0, punch_f1, noise_cut, tail_decay, gain=0.95, crack=0.6):
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    rng = np.random.default_rng(int(punch_f0 * 100 + noise_cut))

    # Sub/mid punch sweep
    freq = punch_f1 + (punch_f0 - punch_f1) * np.exp(-t * 38.0)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    punch = np.sin(phase) * np.exp(-t * 24.0) * 0.85

    # Initial transient crack
    raw = rng.standard_normal(n)
    crack_sig = highpass(raw, 1400) * np.exp(-t * 65.0) * crack

    # Body blast
    body = lowpass(raw, noise_cut) * np.exp(-t * (1.0 / tail_decay)) * 0.9

    # Urban slap-back reverb tail
    tail = bandpass(rng.standard_normal(n), 250, 1600) * np.exp(-t * (0.45 / tail_decay)) * 0.25

    sig = punch + crack_sig + body + tail
    sig = np.tanh(sig * 1.8) * gain
    return sig


def gen_all():
    # 1. Pistol - sharp 9mm snap
    save_wav("pistol_fire.wav", make_gunshot(0.32, 240, 55, 2800, 0.055, gain=0.88, crack=0.75))

    # 2. SMG - tight fast pop
    save_wav("smg_fire.wav", make_gunshot(0.22, 280, 75, 3400, 0.042, gain=0.82, crack=0.7))

    # 3. Assault Rifle - punchy 5.56mm bark
    save_wav("rifle_fire.wav", make_gunshot(0.42, 210, 48, 2500, 0.075, gain=0.92, crack=0.8))

    # 4. Shotgun - massive 12-gauge boom
    shotgun = make_gunshot(0.65, 165, 32, 1800, 0.13, gain=0.98, crack=0.9)
    save_wav("shotgun_fire.wav", shotgun)

    # 5. Sniper - supersonic crack + deep cannon thunder
    sniper = make_gunshot(0.85, 190, 28, 2200, 0.18, gain=0.98, crack=1.1)
    save_wav("sniper_fire.wav", sniper)

    # 6. Reload mechanical mag out + mag in + bolt rack
    dur = 0.72
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    rng = np.random.default_rng(42)
    sig = np.zeros_like(t)
    for start, f_lo, f_hi, amp in [
        (0.04, 1800, 4500, 0.55),
        (0.28, 700, 2400, 0.75),
        (0.50, 1200, 5200, 0.85),
        (0.57, 900, 3200, 0.65),
    ]:
        idx = int(start * SR)
        seg_n = int(0.07 * SR)
        if idx + seg_n < len(sig):
            lt = np.linspace(0, 0.07, seg_n, endpoint=False)
            click = bandpass(rng.standard_normal(seg_n), f_lo, f_hi) * np.exp(-lt * 65.0)
            metal = np.sin(2 * np.pi * f_lo * 0.7 * lt) * np.exp(-lt * 80.0) * 0.35
            sig[idx : idx + seg_n] += (click + metal) * amp
    save_wav("reload.wav", np.tanh(sig * 1.4) * 0.8)

    # 7. Empty click
    n = int(SR * 0.08)
    t = np.linspace(0, 0.08, n, endpoint=False)
    empty = bandpass(rng.standard_normal(n), 2200, 5500) * np.exp(-t * 95.0) * 0.8
    save_wav("empty_click.wav", empty)

    # 8. Knife swing whoosh
    n = int(SR * 0.24)
    t = np.linspace(0, 0.24, n, endpoint=False)
    env = np.sin(np.pi * t / 0.24) ** 1.6
    whoosh = bandpass(rng.standard_normal(n), 500, 2400) * env * 0.75
    save_wav("knife_swing.wav", whoosh)

    # 9. Grenade explosion
    dur = 1.6
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    sub = np.sin(2 * np.pi * np.cumsum(90 * np.exp(-t * 5.0) + 22) / SR) * np.exp(-t * 2.8)
    rumble = lowpass(rng.standard_normal(n), 450) * np.exp(-t * 2.1) * 1.3
    debris = bandpass(rng.standard_normal(n), 900, 3800) * np.exp(-t * 4.5) * 0.55
    boom = np.tanh((sub * 1.1 + rumble + debris) * 1.7) * 0.96
    save_wav("grenade_explode.wav", boom)

    # 10. Headshot critical ding
    n = int(SR * 0.22)
    t = np.linspace(0, 0.22, n, endpoint=False)
    crunch = bandpass(rng.standard_normal(n), 1500, 4800) * np.exp(-t * 45.0) * 0.45
    ding = (
        np.sin(2 * np.pi * 1680 * t) * 0.5
        + np.sin(2 * np.pi * 2520 * t) * 0.35
    ) * np.exp(-t * 18.0)
    save_wav("headshot_ding.wav", (crunch + ding) * 0.85)

    # 11. Flesh hitmarker thud
    n = int(SR * 0.11)
    t = np.linspace(0, 0.11, n, endpoint=False)
    thud = np.sin(2 * np.pi * 140 * np.exp(-t * 15) * t) * np.exp(-t * 36.0) * 0.65
    slap = lowpass(rng.standard_normal(n), 1200) * np.exp(-t * 45.0) * 0.5
    save_wav("hit_flesh.wav", (thud + slap) * 0.85)

    # 12. Player hurt gasp/impact
    n = int(SR * 0.32)
    t = np.linspace(0, 0.32, n, endpoint=False)
    hit = np.sin(2 * np.pi * np.cumsum(110 * np.exp(-t * 9) + 35) / SR) * np.exp(-t * 10.0)
    grit = lowpass(rng.standard_normal(n), 900) * np.exp(-t * 12.0) * 0.5
    save_wav("player_hurt.wav", np.tanh((hit + grit) * 1.5) * 0.88)

    # 13. Pickup tactical chime
    n = int(SR * 0.28)
    t = np.linspace(0, 0.28, n, endpoint=False)
    p1 = np.sin(2 * np.pi * 660 * t) * np.exp(-t * 16.0) * (t < 0.14)
    p2 = np.sin(2 * np.pi * 990 * np.maximum(0, t - 0.08)) * np.exp(-np.maximum(0, t - 0.08) * 14.0) * (t >= 0.08)
    save_wav("pickup.wav", (p1 + p2) * 0.55)

    # 14. Zombie groan
    dur = 0.95
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    f0 = 88.0 - 18.0 * (t / dur) + 6.0 * np.sin(2 * np.pi * 4.5 * t)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    voice = np.tanh((np.sin(ph) + 0.6 * np.sin(2 * ph) + 0.35 * np.sin(3 * ph)) * 1.6)
    rasp = bandpass(rng.standard_normal(n), 280, 950) * 0.45
    groan = bandpass(voice * 0.65 + rasp, 140, 720) * np.sin(np.pi * t / dur) ** 0.7
    save_wav("zombie_groan.wav", groan * 0.78)

    # 15. Boss zombie roar
    dur = 1.45
    n = int(SR * dur)
    t = np.linspace(0, dur, n, endpoint=False)
    f0 = 72.0 - 22.0 * (t / dur) + 8.0 * np.sin(2 * np.pi * 7.0 * t)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    voice = np.tanh((np.sin(ph) + 0.7 * np.sin(2 * ph) + 0.5 * np.sin(3 * ph)) * 2.4)
    growl = bandpass(rng.standard_normal(n), 180, 1200) * 0.6
    roar = lowpass(voice + growl, 1100) * (np.sin(np.pi * t / dur) ** 0.5)
    save_wav("zombie_roar.wav", np.tanh(roar * 1.6) * 0.92)

    # 16. Footstep concrete grit
    n = int(SR * 0.12)
    t = np.linspace(0, 0.12, n, endpoint=False)
    step = bandpass(rng.standard_normal(n), 180, 1400) * np.exp(-t * 38.0) * 0.55
    heel = np.sin(2 * np.pi * 95 * t) * np.exp(-t * 45.0) * 0.4
    save_wav("footstep.wav", (step + heel) * 0.7)

    # 17. UI click
    n = int(SR * 0.05)
    t = np.linspace(0, 0.05, n, endpoint=False)
    ui = (np.sin(2 * np.pi * 1200 * t) * 0.5 + bandpass(rng.standard_normal(n), 2000, 6000) * 0.3) * np.exp(-t * 110.0)
    save_wav("ui_click.wav", ui * 0.65)

    print("Generated 17 WAV SFX in", OUT_DIR)


if __name__ == "__main__":
    gen_all()
