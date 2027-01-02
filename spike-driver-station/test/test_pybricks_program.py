"""Runs pybricks_hub.py against stub Pybricks modules."""
import pathlib, sys, types

program = compile((pathlib.Path(__file__).parent.parent / "pybricks_hub.py").read_text(), "pybricks_hub", "exec")


class Done(Exception):
    pass


def run(packets, kinds, until=4000, late=200):
    """kinds: per port M (motor), D (no rotation sensor), - (empty). Returns motor calls and printed lines."""
    w = types.SimpleNamespace(now=0, buf=b"", calls=[], out=[], resets=[], duty=[0] * 6, pos=[0.0] * 6)
    packets = list(packets)

    def wait(ms):
        w.now += ms
        for i in range(6):
            w.pos[i] += w.duty[i] * ms / 100
        while packets and packets[0][0] <= w.now:
            w.buf += packets.pop(0)[1]
        if w.now > until:
            raise Done

    class DC:
        ok = "MD"
        def __init__(self, port):
            if kinds[port] not in self.ok or (port == 0 and w.now < late):  # A is slow to report in
                raise OSError(19)
            self.port = port
        def dc(self, v): w.duty[self.port] = v; w.calls.append((w.now, self.port, v))
        def brake(self): w.duty[self.port] = 0; w.calls.append((w.now, self.port, 0))

    class Motor(DC):
        ok = "M"
        def angle(self): return int(w.pos[self.port])
        def speed(self): return w.duty[self.port] * 10

    class PUPDevice:
        def __init__(self, port):
            if kinds[port] == "-": raise OSError(19)
            self.port = port
        def reset(self): w.resets.append(self.port)
        def info(self): return {"id": 49 if kinds[self.port] == "M" else 2}

    def read(n):
        c, w.buf = w.buf[:n], w.buf[n:]
        return c

    def module(name, **kw):
        m = types.ModuleType(name); m.__dict__.update(kw); sys.modules[name] = m

    module("pybricks")
    module("pybricks.hubs", PrimeHub=lambda: types.SimpleNamespace(battery=types.SimpleNamespace(voltage=lambda: 7900)))
    module("pybricks.iodevices", PUPDevice=PUPDevice)
    module("pybricks.parameters", Port=types.SimpleNamespace(**{p: i for i, p in enumerate("ABCDEF")}))
    module("pybricks.pupdevices", Motor=Motor, DCMotor=DC)
    module("pybricks.tools", wait=wait, StopWatch=lambda: types.SimpleNamespace(time=lambda: w.now))
    module("uselect", poll=lambda: types.SimpleNamespace(register=lambda s: None, poll=lambda t: bool(w.buf)))
    module("usys", stdin=types.SimpleNamespace(buffer=types.SimpleNamespace(read=read)))
    try:
        exec(program, {"print": lambda *a: w.out.append(" ".join(map(str, a)))})
    except Done:
        pass
    return w


def pkt(seq, on, *p, shots=7, angle=90, back=1):
    raw = bytes([seq, on, *[v & 255 for v in (p or [0] * 6)], 4, shots, *(angle & 0xFFFF).to_bytes(2, "little"), back])
    return b"D" + raw.hex().encode() + b"\n"


stream = lambda a, b, *args, **kw: [(t, pkt(*args, **kw)) for t in range(a, b, 50)]
idle = stream(1100, 1300, 1, 0)
of = lambda w, port: [c for c in w.calls if c[1] == port]

# Drive, then silence: the watchdog stops the wheels. D is empty but gets power.
w = run([*idle, (1300, b"junk\nD12\n"), (1320, pkt(2, 1, 50, 0, -70, 20, 0, 70))], "MDM-DM")
assert [c[2] for c in of(w, 2)] == [-70, 0] and [c[2] for c in of(w, 5)] == [70, 0], w.calls
assert 380 <= of(w, 2)[1][0] - of(w, 2)[0][0] <= 420, w.calls
assert of(w, 0)[0][2] == 50, "slow motor found"
assert "E 2 8 7900" in w.out and [l for l in w.out if l not in "WR"][0] == "E 1 0 7900" and w.out[:5] == ["W"] * 4 + ["R"] and [l for l in w.out if l not in "WR"][1].startswith("T "), w.out
assert "T 7900 0:49:M:0:0 1:2:D:0:0 2:49:M:0:0 3:0:X:19:0 4:2:D:0:0 5:49:M:0:0" in w.out, w.out

# A motor that shows up long after the start is still found, and was reset once on the way.
w = run([*idle, *stream(1300, 2500, 1, 0), *stream(2500, 2900, 2, 1, 60, 0, 0, 0, 0, 0)], "MMMMMM", late=1900)
assert w.resets == [0] and of(w, 0)[0] == (2500, 0, 60), (w.resets, w.calls)
assert any("0:49:X:19:0" in l for l in w.out), w.out

# One shot with a rotation sensor, and one without.
w = run([*idle, *stream(1300, 3000, 3, 1, shots=8)], "MMM-MM")
assert [c[2] for c in of(w, 4)] == [100, -45, 0] and abs(w.pos[4]) <= 6, (w.calls, w.pos)
w = run([*idle, *stream(1300, 3000, 3, 1, shots=8, angle=-90)], "MMM-DM")
assert [c[2] for c in of(w, 4)] == [-100, 45, 0] and abs(w.pos[4]) <= 20, (w.calls, w.pos)
# With a wind-up: back first, then through the start position at full power.
for kinds in ("MMM-MM", "MMM-DM"):
    w = run([*idle, *stream(1300, 3000, 3, 1, shots=8, back=1 | 9 << 1)], kinds)
    t = [c[0] for c in of(w, 4)]
    assert [c[2] for c in of(w, 4)] == [-60, 100, -45, 0] and abs(w.pos[4]) <= 25, (w.calls, w.pos)
    assert 170 <= t[2] - t[1] <= 220, "kick covers wind-up and movement"
# The default shot: 180 degrees back, 120 past the start.
w = run([*idle, *stream(1300, 3500, 3, 1, shots=8, angle=-120, back=1 | 18 << 1)], "MMM-MM")
t = [c[0] for c in of(w, 4)]
assert [c[2] for c in of(w, 4)] == [60, -100, 45, 0] and abs(w.pos[4]) <= 6 and 300 <= t[2] - t[1] <= 320, (w.calls, w.pos)
# The longest swing is not cut short, and still comes back.
w = run([*idle, *stream(1300, 5500, 3, 1, shots=8, angle=720, back=1 | 18 << 1)], "MMM-MM", until=6000)
t = [c[0] for c in of(w, 4)]
assert [c[2] for c in of(w, 4)] == [-60, 100, -45, 0] and abs(w.pos[4]) <= 6 and 890 <= t[2] - t[1] <= 910, (w.calls, w.pos)
# The team's shot: 315 degrees clockwise and back.
w = run([*idle, *stream(1300, 3500, 3, 1, shots=8, angle=315)], "MMM-MM")
t = [c[0] for c in of(w, 4)]
assert [c[2] for c in of(w, 4)] == [100, -45, 0] and abs(w.pos[4]) <= 6 and 313 <= t[1] - t[0] <= 330, (w.calls, w.pos)
# The same, but it finishes the circle: never backwards, and the next shots start from the full turn.
for a in (315, -315):
    s = 1 if a > 0 else -1
    w = run([*idle, *stream(1300, 3000, 3, 1, shots=8, angle=a, back=129), *stream(3000, 5000, 4, 1, shots=9, angle=a, back=129)], "MMM-MM", until=5500)
    c = [x[2] * s for x in of(w, 4)]
    assert c[0] == 100 and c[-1] == 0 and min(c) == 0 and c.count(100) == 2 and abs(w.pos[4] * s - 720) <= 12, (w.calls, w.pos)
# L1 in the middle of a shot finishes the circle too; at the start position it does nothing.
w = run([*idle, (1300, pkt(3, 1, shots=8, angle=315, back=129)), *stream(1400, 4000, 4, 1, shots=9, angle=0, back=129), *stream(4000, 4500, 4, 1, shots=10, angle=0, back=129)], "MMM-MM", until=4600)
assert min(x[2] for x in of(w, 4)) == 0 and abs(w.pos[4] - 360) <= 12 and of(w, 4)[-1][0] < 4000, (w.calls, w.pos)
# Without a rotation sensor it goes by time.
w = run([*idle, *stream(1300, 3500, 3, 1, shots=8, angle=315, back=129)], "MMM-DM")
assert min(x[2] for x in of(w, 4)) == 0 and of(w, 4)[-1][2] == 0 and abs(w.pos[4] - 360) <= 50, (w.calls, w.pos)
# STOP during the wind-up.
w = run([*idle, (1300, pkt(4, 1, shots=8, back=19)), (1350, pkt(5, 0, shots=8))], "MMM-MM")
assert [c[2] for c in of(w, 4)] == [-60, 0], w.calls
# STOP in the middle of a shot.
w = run([*idle, (1300, pkt(4, 1, shots=8, angle=360)), (1350, pkt(5, 0, shots=8))], "MMM-MM")
assert [c[2] for c in of(w, 4)] == [100, 0] and of(w, 4)[1][0] <= 1360, w.calls
# R1, R1, L1: two short kicks forward, then back to the start, also after a dropout in between.
for a in (90, -90):
    s = 1 if a > 0 else -1
    w = run([*idle, *stream(1300, 1900, 3, 1, shots=8, angle=a, back=0), *stream(2500, 3000, 4, 1, shots=9, angle=a, back=0),
             *stream(3000, 4500, 5, 1, shots=10, angle=0, back=0), *stream(4500, 4700, 6, 1, shots=11, angle=0, back=0)], "MMM-MM", until=5000)
    assert [c[2] for c in of(w, 4)] == [100 * s, 0, 100 * s, 0, -45 * s, 0] and abs(w.pos[4]) <= 6, (w.calls, w.pos)
# L1 in the middle of a kick brings it straight back.
w = run([*idle, (1300, pkt(3, 1, shots=8, angle=300, back=0)), *stream(1400, 2600, 4, 1, shots=9, angle=0, back=0)], "MMM-MM")
assert [c[2] for c in of(w, 4)] == [100, -45, 0] and abs(w.pos[4]) <= 6, (w.calls, w.pos)
# The same without a rotation sensor, by time.
w = run([*idle, *stream(1300, 1900, 3, 1, shots=8, angle=-90, back=0), *stream(1900, 3000, 4, 1, shots=9, angle=0, back=0)], "MMM-DM")
assert [c[2] for c in of(w, 4)] == [-100, 0, 45, 0] and abs(w.pos[4]) <= 25, (w.calls, w.pos)
print("pybricks program: ok")
