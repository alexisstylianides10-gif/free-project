"""Runs the hub program from index.html against stub SPIKE modules."""
import pathlib, re, sys, types

src = (pathlib.Path(__file__).parent.parent / "index.html").read_text()
program = re.search(r'id="hub-program">\n(.*?)</script>', src, re.S).group(1)

now = 0
calls, sent, script = [], [], []


class Tunnel:
    def callback(self, fn): self.fn = fn
    def send(self, data): sent.append(bytes(data))


tunnel = Tunnel()
port = types.SimpleNamespace(**{p: i for i, p in enumerate("ABCDEF")})


def duty(p, v):
    if p == 5:
        raise OSError(19)
    calls.append((now, p, v))


class Done(Exception):
    pass


async def sleep_ms(ms):
    global now
    now += ms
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
module("motor", set_duty_cycle=duty, stop=lambda p: calls.append((now, p, "stop")))
module("runloop", run=run, sleep_ms=sleep_ms)
module("time", ticks_ms=lambda: now, ticks_diff=lambda a, b: a - b)

pkt = lambda seq, on, *p: bytes([0x44, seq, on, *[v & 255 for v in p]])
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
print("hub program: ok")
