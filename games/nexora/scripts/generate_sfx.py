"""Synthesize layered sci-fi tactical shooter SFX WAVs into assets/audio/."""
import math
import os
import wave
import numpy as np

SR = 44100
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "assets", "audio")
os.makedirs(OUT_DIR, exist_ok=True)


def save_wav(name: str, samples: np.ndarray) -> None:
    samples = np.clip(samples, -0.98, 0.98)
    pcm = (samples * 32767.0).astype(np.int16)
    path = os.path.join(OUT_DIR, name)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def env_exp(t: np.ndarray, decay: float, attack: float = 0.003) -> np.ndarray:
    a = np.clip(t / max(attack, 1e-5), 0.0, 1.0)
    return a * np.exp(-t * decay)


def sweep(t: np.ndarray, f0: float, f1: float, k: float = 1.0) -> np.ndarray:
    dur = t[-1] if len(t) > 1 else 1.0
    frac = np.clip(t / max(dur, 1e-5), 0.0, 1.0)
    freqs = f0 + (f1 - f0) * (frac ** k)
    phase = 2.0 * math.pi * np.cumsum(freqs) / SR
    return np.sin(phase)


def lowpass(x: np.ndarray, cutoff: float) -> np.ndarray:
    rc = 1.0 / (2.0 * math.pi * cutoff)
    dt = 1.0 / SR
    alpha = dt / (rc + dt)
    y = np.zeros_like(x)
    prev = 0.0
    for i in range(len(x)):
        prev = prev + alpha * (x[i] - prev)
        y[i] = prev
    return y


rng = np.random.default_rng(42)

# 1. Volt Energy Rifle (crisp electric plasma snap)
t = np.linspace(0, 0.16, int(SR * 0.16), False)
s = (
    0.55 * sweep(t, 1400, 220, 0.45) * env_exp(t, 24, 0.002)
    + 0.35 * np.sign(sweep(t, 680, 140, 0.6)) * env_exp(t, 32, 0.002)
    + 0.30 * lowpass(rng.normal(0, 1, len(t)), 3600) * env_exp(t, 45, 0.001)
)
save_wav("shoot_volt.wav", s * 0.72)

# 2. Phantom Tactical Rifle (tight suppressed precision crack)
t = np.linspace(0, 0.15, int(SR * 0.15), False)
s = (
    0.50 * sweep(t, 620, 95, 0.35) * env_exp(t, 28, 0.001)
    + 0.45 * lowpass(rng.normal(0, 1, len(t)), 2400) * env_exp(t, 52, 0.001)
    + 0.25 * sweep(t, 2600, 700, 0.5) * env_exp(t, 65, 0.001)
)
save_wav("shoot_phantom.wav", s * 0.72)

# 3. Titan Heavy Cannon (deep booming rail/plasma thump)
t = np.linspace(0, 0.34, int(SR * 0.34), False)
s = (
    0.72 * sweep(t, 280, 42, 0.35) * env_exp(t, 11, 0.003)
    + 0.45 * lowpass(rng.normal(0, 1, len(t)), 1200) * env_exp(t, 16, 0.002)
    + 0.28 * np.tanh(2.5 * sweep(t, 160, 50, 0.5)) * env_exp(t, 15, 0.002)
)
save_wav("shoot_titan.wav", s * 0.78)

# 4. Nova Burst Rifle (clean harmonic sci-fi pulse)
t = np.linspace(0, 0.14, int(SR * 0.14), False)
s = (
    0.50 * sweep(t, 1120, 340, 0.5) * env_exp(t, 28, 0.002)
    + 0.28 * sweep(t, 2240, 680, 0.5) * env_exp(t, 36, 0.002)
    + 0.22 * lowpass(rng.normal(0, 1, len(t)), 4200) * env_exp(t, 55, 0.001)
)
save_wav("shoot_nova.wav", s * 0.68)

# 5. Sidearm Pistol (crisp tactical sidearm)
t = np.linspace(0, 0.12, int(SR * 0.12), False)
s = (
    0.48 * sweep(t, 900, 170, 0.4) * env_exp(t, 34, 0.001)
    + 0.35 * lowpass(rng.normal(0, 1, len(t)), 3000) * env_exp(t, 58, 0.001)
)
save_wav("shoot_pistol.wav", s * 0.65)

# 6. Reload (metallic click + charge-up)
t = np.linspace(0, 0.48, int(SR * 0.48), False)
click1 = lowpass(rng.normal(0, 1, len(t)), 2800) * np.exp(-((t - 0.04) / 0.015) ** 2)
click2 = lowpass(rng.normal(0, 1, len(t)), 3600) * np.exp(-((t - 0.22) / 0.014) ** 2)
whine = sweep(t, 280, 920, 1.2) * np.exp(-((t - 0.34) / 0.09) ** 2)
save_wav("reload.wav", (0.45 * click1 + 0.50 * click2 + 0.32 * whine) * 0.72)

# 7. Hitmarker (crisp high tick)
t = np.linspace(0, 0.06, int(SR * 0.06), False)
s = 0.65 * np.sin(2 * math.pi * 1850 * t) * env_exp(t, 78, 0.001)
save_wav("hitmarker.wav", s * 0.65)

# 8. Kill Confirm (dual harmonic chime)
t = np.linspace(0, 0.28, int(SR * 0.28), False)
tone1 = np.sin(2 * math.pi * 880 * t) * env_exp(t, 16, 0.002)
tone2 = np.sin(2 * math.pi * 1320 * np.maximum(t - 0.055, 0)) * env_exp(
    np.maximum(t - 0.055, 0), 14, 0.002
) * (t >= 0.055)
save_wav("kill_confirm.wav", (0.45 * tone1 + 0.55 * tone2) * 0.7)

# 9. Electric Dash (whoosh + electric zip)
t = np.linspace(0, 0.28, int(SR * 0.28), False)
s = (
    0.45 * sweep(t, 360, 1800, 0.6) * env_exp(t, 11, 0.008)
    + 0.40 * lowpass(rng.normal(0, 1, len(t)), 2200) * env_exp(t, 14, 0.01)
)
save_wav("ability_dash.wav", s * 0.75)

# 10. Shockwave / Ground Slam / Explosion (sub bass boom + crackle)
t = np.linspace(0, 0.55, int(SR * 0.55), False)
s = (
    0.72 * sweep(t, 190, 32, 0.35) * env_exp(t, 6.5, 0.004)
    + 0.45 * lowpass(rng.normal(0, 1, len(t)), 1400) * env_exp(t, 9.0, 0.003)
    + 0.22 * sweep(t, 900, 180, 0.5) * env_exp(t, 14.0, 0.002)
)
save_wav("ability_shock.wav", s * 0.8)

# 11. Cloak / Shadow Step (ethereal phase shift)
t = np.linspace(0, 0.42, int(SR * 0.42), False)
s = (
    0.42 * sweep(t, 920, 210, 0.7) * env_exp(t, 7, 0.015)
    + 0.32 * np.sin(2 * math.pi * 340 * t + 4.0 * np.sin(2 * math.pi * 18 * t)) * env_exp(t, 6.5, 0.02)
    + 0.25 * lowpass(rng.normal(0, 1, len(t)), 1800) * env_exp(t, 10, 0.01)
)
save_wav("ability_cloak.wav", s * 0.72)

# 12. Energy Shield (resonant power barrier)
t = np.linspace(0, 0.45, int(SR * 0.45), False)
s = (
    0.40 * sweep(t, 180, 520, 0.8) * env_exp(t, 6, 0.01)
    + 0.35 * np.sin(2 * math.pi * 260 * t) * env_exp(t, 5.5, 0.02)
    + 0.25 * np.sin(2 * math.pi * 520 * t) * env_exp(t, 7.5, 0.02)
)
save_wav("ability_shield.wav", s * 0.72)

# 13. Healing Pulse (warm ascending chord)
t = np.linspace(0, 0.52, int(SR * 0.52), False)
s = (
    0.34 * np.sin(2 * math.pi * 440 * t) * env_exp(t, 5.0, 0.02)
    + 0.30 * np.sin(2 * math.pi * 554.37 * t) * env_exp(t, 5.2, 0.04)
    + 0.30 * np.sin(2 * math.pi * 659.25 * t) * env_exp(t, 5.5, 0.06)
    + 0.22 * sweep(t, 520, 1040, 1.0) * env_exp(t, 6.5, 0.02)
)
save_wav("ability_heal.wav", s * 0.72)

# 14. Ultimate Activation (epic sci-fi surge chord)
t = np.linspace(0, 0.75, int(SR * 0.75), False)
s = (
    0.45 * sweep(t, 120, 480, 0.75) * env_exp(t, 3.2, 0.02)
    + 0.32 * np.sin(2 * math.pi * 220 * t) * env_exp(t, 3.0, 0.03)
    + 0.28 * np.sin(2 * math.pi * 330 * t) * env_exp(t, 3.2, 0.05)
    + 0.24 * np.sin(2 * math.pi * 660 * t) * env_exp(t, 4.0, 0.06)
    + 0.25 * lowpass(rng.normal(0, 1, len(t)), 2600) * env_exp(t, 7.0, 0.01)
)
save_wav("ability_ult.wav", s * 0.8)

# 15. Hurt (low impact thud)
t = np.linspace(0, 0.18, int(SR * 0.18), False)
s = (
    0.60 * sweep(t, 160, 55, 0.4) * env_exp(t, 18, 0.002)
    + 0.35 * lowpass(rng.normal(0, 1, len(t)), 900) * env_exp(t, 26, 0.001)
)
save_wav("hurt.wav", s * 0.72)

# 16. UI Click (crisp sci-fi tick)
t = np.linspace(0, 0.045, int(SR * 0.045), False)
s = 0.55 * sweep(t, 1500, 900, 0.5) * env_exp(t, 95, 0.001)
save_wav("ui_click.wav", s * 0.6)

# 17. Pyro Thermal Rifle (superheated plasma-flame burst with crisp crackle)
t = np.linspace(0, 0.19, int(SR * 0.19), False)
s = (
    0.50 * sweep(t, 520, 120, 0.45) * env_exp(t, 20, 0.002)
    + 0.48 * lowpass(rng.normal(0, 1, len(t)), 2800) * env_exp(t, 24, 0.003)
    + 0.28 * np.tanh(2.2 * sweep(t, 980, 260, 0.5)) * env_exp(t, 32, 0.002)
)
save_wav("shoot_pyro.wav", s * 0.74)

# 18. Pyro Flame Dash (jet ignition roar + fiery whoosh)
t = np.linspace(0, 0.44, int(SR * 0.44), False)
s = (
    0.55 * lowpass(rng.normal(0, 1, len(t)), 1900) * env_exp(t, 6.2, 0.012)
    + 0.42 * sweep(t, 180, 740, 0.65) * env_exp(t, 7.5, 0.008)
    + 0.30 * sweep(t, 420, 95, 0.5) * env_exp(t, 9.0, 0.004)
)
save_wav("ability_flame_dash.wav", s * 0.78)

# 19. Pyro Fireball Launch (blazing plasma-fire throw)
t = np.linspace(0, 0.36, int(SR * 0.36), False)
s = (
    0.58 * sweep(t, 340, 88, 0.4) * env_exp(t, 8.5, 0.005)
    + 0.46 * lowpass(rng.normal(0, 1, len(t)), 2200) * env_exp(t, 9.5, 0.008)
    + 0.24 * sweep(t, 780, 240, 0.6) * env_exp(t, 14.0, 0.003)
)
save_wav("ability_fireball.wav", s * 0.78)

# 20. Pyro Fireball Explosion (deep molten boom + fiery crackle)
t = np.linspace(0, 0.62, int(SR * 0.62), False)
s = (
    0.76 * sweep(t, 165, 28, 0.32) * env_exp(t, 5.2, 0.004)
    + 0.55 * lowpass(rng.normal(0, 1, len(t)), 1500) * env_exp(t, 6.8, 0.004)
    + 0.30 * lowpass(rng.normal(0, 1, len(t)), 4200) * env_exp(t, 11.0, 0.002)
)
save_wav("ability_fireball_hit.wav", s * 0.82)

# 21. Pyro Ultimate: INFERNO (massive roaring firestorm vortex)
t = np.linspace(0, 1.15, int(SR * 1.15), False)
s = (
    0.62 * sweep(t, 110, 42, 0.45) * env_exp(t, 2.2, 0.02)
    + 0.52 * lowpass(rng.normal(0, 1, len(t)), 1650) * env_exp(t, 2.5, 0.03)
    + 0.34 * sweep(t, 220, 620, 0.8) * env_exp(t, 3.2, 0.04)
    + 0.26 * np.sin(2 * math.pi * 145 * t + 3.0 * np.sin(2 * math.pi * 9 * t)) * env_exp(t, 2.4, 0.02)
)
save_wav("ability_inferno.wav", s * 0.84)

# 22. Frost Cryo Lance (crystalline ice snap + icy shimmer)
t = np.linspace(0, 0.17, int(SR * 0.17), False)
s = (
    0.48 * sweep(t, 2400, 620, 0.42) * env_exp(t, 24, 0.001)
    + 0.35 * np.sin(2 * math.pi * 1760 * t) * env_exp(t, 34, 0.001)
    + 0.34 * lowpass(rng.normal(0, 1, len(t)), 5200) * env_exp(t, 38, 0.001)
)
save_wav("shoot_frost.wav", s * 0.72)

# 23. Frost Ice Barrier (crystalline freeze formation + resonant chime)
t = np.linspace(0, 0.54, int(SR * 0.54), False)
s = (
    0.42 * sweep(t, 420, 1480, 0.75) * env_exp(t, 5.2, 0.01)
    + 0.34 * np.sin(2 * math.pi * 987.77 * t) * env_exp(t, 5.8, 0.02)
    + 0.28 * np.sin(2 * math.pi * 1480.0 * t) * env_exp(t, 6.4, 0.03)
    + 0.26 * lowpass(rng.normal(0, 1, len(t)), 4600) * env_exp(t, 10.5, 0.005)
)
save_wav("ability_ice_barrier.wav", s * 0.76)

# 24. Frost Nova (icy shatter burst + deep cryo freeze)
t = np.linspace(0, 0.58, int(SR * 0.58), False)
s = (
    0.58 * sweep(t, 320, 58, 0.38) * env_exp(t, 5.8, 0.003)
    + 0.42 * lowpass(rng.normal(0, 1, len(t)), 6000) * env_exp(t, 9.5, 0.002)
    + 0.32 * sweep(t, 2600, 880, 0.6) * env_exp(t, 12.0, 0.002)
    + 0.25 * np.sin(2 * math.pi * 1318.5 * t) * env_exp(t, 11.0, 0.004)
)
save_wav("ability_frost_nova.wav", s * 0.80)

# 25. Frost Ultimate: ABSOLUTE ZERO (howling blizzard storm + crystalline surge)
t = np.linspace(0, 1.15, int(SR * 1.15), False)
s = (
    0.52 * lowpass(rng.normal(0, 1, len(t)), 2400) * env_exp(t, 2.0, 0.04)
    + 0.42 * sweep(t, 780, 220, 0.55) * env_exp(t, 2.4, 0.02)
    + 0.32 * np.sin(2 * math.pi * 587.33 * t + 2.4 * np.sin(2 * math.pi * 7 * t)) * env_exp(t, 2.6, 0.03)
    + 0.28 * np.sin(2 * math.pi * 1174.66 * t) * env_exp(t, 3.4, 0.05)
)
save_wav("ability_blizzard.wav", s * 0.82)

# 26. Co-op Revive Complete (bright heroic ascending triad)
t = np.linspace(0, 0.62, int(SR * 0.62), False)
t1 = np.maximum(t - 0.0, 0)
t2 = np.maximum(t - 0.11, 0)
t3 = np.maximum(t - 0.22, 0)
s = (
    0.38 * np.sin(2 * math.pi * 523.25 * t1) * env_exp(t1, 6.5, 0.005)
    + 0.38 * np.sin(2 * math.pi * 659.25 * t2) * env_exp(t2, 6.2, 0.005) * (t >= 0.11)
    + 0.44 * np.sin(2 * math.pi * 783.99 * t3) * env_exp(t3, 5.0, 0.005) * (t >= 0.22)
    + 0.22 * np.sin(2 * math.pi * 1046.5 * t3) * env_exp(t3, 5.5, 0.008) * (t >= 0.22)
)
save_wav("revive_complete.wav", s * 0.78)

print("Generated 26 SFX files in", OUT_DIR)
