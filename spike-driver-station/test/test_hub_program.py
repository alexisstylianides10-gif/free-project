"""Runs the hub program from index.html against stub SPIKE modules."""
import pathlib, re, sys, types

src = (pathlib.Path(__file__).parent.parent / "index.html").read_text()
program = re.search(r'id="hub-program">\n(.*?)</script>', src, re.S).group(1)

now = speed = 0
pos = [0] * 6
calls, sent, script = [], [], []


class Tunnel:
    def callback(self, fn): self.fn = fn
    def send(self, data): sent.append(bytes(data))


tunnel = Tunnel()
port = types.SimpleNamespace(**{p: i for i, p in enumerate("ABCDEF")})


def duty(p, v):
    global speed
    if p == 4:
        speed = v
    if p == 5:
        raise OSError(19)
    calls.append((now, p, v))


def stop(p):
    global speed
    if p == 4:
        speed = 0
    calls.append((now, p, "stop"))


class Done(Exception):
    pass


async def sleep_ms(ms):
    global now
    now += ms
    pos[4] += speed * ms // 10000  # port E moves up to 1 degree per ms
    while script and script[0][0] <= now:
        tunnel.fn(memoryview(script.pop(0)[1]))
    if now > 2000:
        raise Done


def run(coro):
    try:
        coro.send(None)
    except Done:
        pass


def module(name, **kw):
    m = types.ModuleType(name)
    m.__dict__.update(kw)
    sys.modules[name] = m


module("hub", port=port, config={"module_tunnel": tunnel})
module("motor", set_duty_cycle=duty, stop=stop, relative_position=lambda p: pos[p])
module("runloop", run=run, sleep_ms=sleep_ms)
module("time", ticks_ms=lambda: now, ticks_diff=lambda a, b: a - b)

def pkt(seq, on, *p, shots=0, angle=90, back=1):
    return bytes([0x44, seq, on, *[v & 255 for v in p], 4, shots, *(angle & 0xFFFF).to_bytes(2, "little"), back])



script += [
    (100, pkt(1, 0, 50, 50, 0, 0, 0, 0)),   # disabled: must not move
    (200, pkt(2, 1, -70, 70, 0, 0, 0, 0)),
    (300, b"junk"),
    (400, pkt(3, 1, -70, 0, 0, 0, 0, 30)),  # B stops, F has no motor
]
exec(compile(program, "hub-program", "exec"), {})

assert calls[:3] == [(200, 0, -7000), (200, 1, 7000), (400, 1, "stop")], calls
# Nothing arrives after 400 ms: the watchdog must stop A by itself.
assert calls[3][1:] == (0, "stop") and 800 <= calls[3][0] <= 820 and len(calls) == 4, calls
assert sent == [b"\x52\x01\x00", b"\x52\x02\x00", b"\x52\x03\x20"], sent


def shooter(*packets):
    """Fresh run of the program; returns what port E was told to do."""
    global now, speed
    now = speed = 0
    pos[:] = [0] * 6
    calls.clear()
    script[:] = packets
    exec(compile(program, "hub-program", "exec"), {})
    return [c for c in calls if c[1] == 4]


keep = lambda t0, t1, **kw: [(t, pkt(9, 1, *[0] * 6, **kw)) for t in range(t0, t1, 50)]
idle = (50, pkt(1, 0, *[0] * 6, shots=7))
# One shot: full power out, slower back, then stop, although the packet repeats.
got = shooter(idle, *keep(100, 1500, shots=8))
assert [c[2] for c in got] == [10000, -4000, "stop"], got
assert abs(pos[4]) <= 5 and got[1][0] - got[0][0] <= 100, (pos, got)
# Reversed, without the return movement.
got = shooter(idle, *keep(100, 1500, shots=8, angle=-90, back=0))
assert [c[2] for c in got] == [-10000, "stop"] and -100 <= pos[4] <= -90, (pos, got)
# With a wind-up: back first, then through the start position at full power.
got = shooter(idle, *keep(100, 1500, shots=8, back=1 | 9 << 1))
assert [c[2] for c in got] == [-6000, 10000, -4000, "stop"] and abs(pos[4]) <= 5, (pos, got)
assert 170 <= got[2][0] - got[1][0] <= 200, got
# STOP in the middle of a shot.
got = shooter(idle, (100, pkt(2, 1, *[0] * 6, shots=8, angle=360)), (150, pkt(3, 0, *[0] * 6, shots=8)))
assert [c[2] for c in got] == [10000, "stop"] and got[1][0] == 150, got
# Two short kicks, then a reset to the start.
got = shooter(idle, *keep(100, 400, shots=8, back=0), *keep(400, 700, shots=9, back=0), *keep(700, 1700, shots=10, angle=0, back=0))
assert [c[2] for c in got] == [10000, "stop", 10000, "stop", -4000, "stop"] and abs(pos[4]) <= 5, (pos, got)
# Finishing the circle: never backwards, twice in a row.
for a in (315, -315):
    s = 1 if a > 0 else -1
    got = shooter(idle, *keep(100, 900, shots=8, angle=a, back=129), *keep(900, 1900, shots=9, angle=a, back=129))
    duties = [c[2] * s for c in got if c[2] != "stop"]
    assert min(duties) > 0 and duties.count(10000) == 2 and got[-1][2] == "stop" and abs(pos[4] * s - 720) <= 15, (pos, got)
print("hub program: ok")
