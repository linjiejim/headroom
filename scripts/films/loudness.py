"""Loudness for the lesson films: ITU-R BS.1770 in numpy (to set levels while mixing) and ffmpeg's
ebur128 filter (to check the finished mix with an independent meter).

  momentary(x)    loudness of each 400 ms window, every 100 ms (LUFS), like EBU R128 "M"
  integrated(x)   gated integrated loudness (LUFS), like EBU R128 "I"
  ebur128(x)      the same two, measured by ffmpeg on a temporary WAV: (times, M values, I)

K-weighting is applied in the frequency domain from the standard 48 kHz biquads. Loudness only depends
on power, so dropping the filters' phase changes nothing.
"""
import os, re, subprocess, tempfile, wave
import numpy as np

SR = 48000
# BS.1770-4 K-weighting at 48 kHz: a high shelf (head effects) then the RLB high-pass
_SHELF = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
_HPF = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def _biquad_mag2(b, a, f):
    z = np.exp(-1j * 2 * np.pi * f / SR)
    num = b[0] + b[1] * z + b[2] * z * z
    den = a[0] + a[1] * z + a[2] * z * z
    return np.abs(num / den) ** 2


def k_weighted_power(x, hop=0.1, win=0.4):
    """Mean square of the K-weighted signal in each `win`-second window, every `hop` seconds."""
    n = len(x)
    if n == 0:
        return np.zeros(0)
    size = 1 << (n - 1).bit_length()
    f = np.fft.rfftfreq(size, 1 / SR)
    gain = np.sqrt(_biquad_mag2(*_SHELF, f) * _biquad_mag2(*_HPF, f))
    y = np.fft.irfft(np.fft.rfft(x, size) * gain, size)[:n]
    sq = np.concatenate([[0.0], np.cumsum(y * y)])
    h, w = int(SR * hop), int(SR * win)
    starts = np.arange(0, max(1, n - w + 1), h)
    ends = np.minimum(starts + w, n)
    return (sq[ends] - sq[starts]) / w


def _lufs(power):
    return -0.691 + 10 * np.log10(np.maximum(power, 1e-20))


def momentary(x):
    """Momentary loudness (400 ms windows, 100 ms apart), LUFS. A sound shorter than 400 ms is padded with silence."""
    if len(x) < int(0.4 * SR):
        x = np.concatenate([x, np.zeros(int(0.4 * SR) - len(x))])
    return _lufs(k_weighted_power(x))


def integrated(x):
    """Gated integrated loudness, LUFS: absolute gate −70, relative gate −10 LU."""
    p = k_weighted_power(x)
    l = _lufs(p)
    p = p[l > -70]
    if not len(p):
        return -70.0
    rel = _lufs(p.mean()) - 10
    p = p[_lufs(p) > rel]
    return float(_lufs(p.mean())) if len(p) else -70.0


def write_wav(path, x):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def ebur128(x):
    """ffmpeg's own meter on `x`: (frame times, momentary LUFS per frame, integrated LUFS)."""
    fd, path = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    try:
        # leave headroom so quiet stems aren't clipped by the 16-bit file; the meter reads the same either way
        peak = float(np.abs(x).max()) or 1.0
        scale = min(1.0, 0.9 / peak)
        write_wav(path, x * scale)
        out = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-loglevel", "verbose", "-i", path, "-af", "ebur128=framelog=verbose", "-f", "null", "-"],
                             capture_output=True, text=True).stderr
    finally:
        os.remove(path)
    frames = re.findall(r"t:\s*([\d.]+)\s+TARGET:.*?M:\s*(-?[\d.]+)", out)
    summary = re.search(r"Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS", out)
    back = 20 * np.log10(1 / scale)
    t = np.array([float(a) for a, _ in frames])
    m = np.array([float(b) for _, b in frames]) + back
    i = (float(summary.group(1)) + back) if summary else float("nan")
    return t, m, i
