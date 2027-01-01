"""Runs a block program (argument: file) on a simulated robot: left wheel C reversed, right wheel F, shooter E.
Works in Python and MicroPython. Prints what the program printed, then one line starting with = that
holds distance in cm, heading, motor angles, seconds and the log of other actions."""
import sys

PLAIN = "plain" in sys.argv  # motors without rotation sensors
JAM = "jam" in sys.argv      # the wheels cannot move
SWAP = "swap" in sys.argv    # left and right wheel plugged in the wrong way round
SIDE = "side" in sys.argv    # hub mounted on its side
STEP = 5


class W:
    now = 0
    goal = [0] * 6    # speed asked for, degrees per second
    speed = [0] * 6
    angle = [0.0] * 6
    cm = heading = 0.0
    log = []
    running = False


def tick(ms=STEP):
    W.now += ms
    for i in range(6):
        most = 3000 * ms / 1000
        W.speed[i] += max(-most, min(most, W.goal[i] - W.speed[i]))
        if JAM and i in (2, 5):
            W.speed[i] = 0
        W.angle[i] += W.speed[i] * ms / 1000
    l, r = -W.speed[2], W.speed[5]
    if SWAP:
        l, r = r, l
    W.cm += (l + r) / 2 * ms / 1000 * 17.5 / 360
    W.heading += (l - r) / 2 * ms / 1000 * .5


class Aw:
    """Something to await: waits until ready() is true, then gives value()."""
    def __init__(self, ready, value=lambda: None):
        self.ready, self.value = ready, value

    def __iter__(self):
        while not self.ready():
            yield
        return self.value()

    __await__ = __iter__


def wait(ms):
    if not W.running:
        tick(int(ms))
        return
    end = W.now + ms
    first = [True]

    def ready():
        if first[0]:
            first[0] = False
            return False
        return W.now >= end
    return Aw(ready)


async def hold(a):
    return await a


def multitask(*tasks, race=False):
    async def run():
        left = [t if hasattr(t, "send") else hold(t) for t in tasks]
        while left:
            for t in list(left):
                try:
                    t.send(None)
                except StopIteration:
                    left.remove(t)
                    if race:
                        for o in left:
                            o.close()
                        return
            if left:
                await Aw(lambda s=[0]: s.append(0) or len(s) > 2)
    return run()


def run_task(c):
    W.running = True
    try:
        while W.now < 120000:
            c.send(None)
            tick()
        raise RuntimeError("never ended")
    except StopIteration:
        pass


class DCMotor:
    def __init__(self, port, way=1):
        if port not in ((2, 4) if "lost" in sys.argv else (2, 4, 5)) or (PLAIN and type(self) is Motor):
            raise OSError(19)
        self.i, self.way = port, way

    def dc(self, p): W.goal[self.i] = max(-100, min(100, p)) * 10 * self.way
    def brake(self): W.goal[self.i] = W.speed[self.i] = 0


class Motor(DCMotor):
    def __init__(self, port, way=1):
        DCMotor.__init__(self, port, way)
        self.zero = 0

    def angle(self): return int(W.angle[self.i] * self.way)
    def run(self, v): W.goal[self.i] = v * self.way

    def run_angle(self, v, angle):
        d = 1 if angle * v > 0 else -1
        end = self.angle() + d * abs(angle)
        self.run(abs(v) * d)

        def ready():
            left = (end - self.angle()) * d
            if left <= 0:
                self.brake()
                return True
            self.run(min(abs(v), max(30, left * 8)) * d)
            return False
        return Aw(ready)


class DriveBase:
    def __init__(self, l, r, wheel, track): self.l, self.r, self.v = l, r, 200
    def stop(self): pass
    def settings(self, straight_speed): self.v = straight_speed

    def straight(self, mm):
        mm_per_degree = 3.14159 * 56 / 360
        a = self.l.run_angle(self.v / mm_per_degree, mm / mm_per_degree)
        b = self.r.run_angle(self.v / mm_per_degree, mm / mm_per_degree)
        return Aw(lambda: bool(a.ready() & b.ready()))


def sensor(kind, **values):
    class S:
        def __init__(self, port):
            if port != {"color": 1, "distance": 3, "force": 1}[kind]:
                raise OSError(19)
    for n, f in values.items():
        setattr(S, n, lambda self, f=f: Aw(lambda: True, f))
    return S


class Names:
    def __init__(self, names):
        for n in names.split():
            setattr(self, n, n)


class Imu:
    def up(self): return "LEFT" if SIDE else "TOP"
    def heading(self): return 0 if SIDE else W.heading
    def rotation(self, axis): return -W.heading if axis == "Y" else 0


class Hub:
    pass


def note(*a):
    W.log.append(" ".join([str(x) for x in a]))


hub = Hub()
hub.imu = Imu()
hub.display = Hub()
hub.display.char = lambda c: note("char", c)
hub.display.icon = lambda c: note("icon", c)
hub.display.off = lambda: None
hub.light = Hub()
hub.light.on = lambda c: note("light", c)
hub.speaker = Hub()
hub.speaker.beep = lambda hz, ms: note("beep", round(hz), round(ms)) or wait(ms)


class Clock:
    def time(self): return W.now


class Keys:
    def register(self, x): pass
    def poll(self, ms): return [1] if W.now > 1500 else []
    def read(self, n): return b"G"


class In:
    buffer = Keys()


def module(name, **values):
    m = Hub()  # MicroPython cannot make modules, but it imports from any object
    for k, x in values.items():
        setattr(m, k, x)
    sys.modules[name] = m


COLORS = Names("RED ORANGE YELLOW GREEN CYAN BLUE VIOLET MAGENTA WHITE NONE")
module("pybricks")
module("pybricks.hubs", PrimeHub=lambda: hub)
module("pybricks.parameters", Axis=Names("X Y Z"), Color=COLORS, Icon=Names("HEART HAPPY SAD TRUE FALSE ARROW_UP ARROW_DOWN ARROW_LEFT ARROW_RIGHT CIRCLE SQUARE FULL"), Side=Names("TOP BOTTOM LEFT RIGHT FRONT BACK"))
P = sys.modules["pybricks.parameters"]
P.Direction = Hub()
P.Direction.CLOCKWISE, P.Direction.COUNTERCLOCKWISE = 1, -1
P.Port = Hub()
for i, n in enumerate("ABCDEF"):
    setattr(P.Port, n, i)
module("pybricks.pupdevices", Motor=Motor, DCMotor=DCMotor,
       ColorSensor=sensor("color", color=lambda: "RED" if W.cm > 30 else "WHITE", reflection=lambda: 64),
       UltrasonicSensor=sensor("distance", distance=lambda: 1000 - W.cm * 10), ForceSensor=sensor("force", pressed=lambda: W.now > 4000))
module("pybricks.robotics", DriveBase=DriveBase)
module("pybricks.tools", StopWatch=Clock, multitask=multitask, run_task=run_task, wait=wait)
module("urandom", randint=lambda a, b: b)
module("uselect", poll=Keys)
module("usys", stdin=In)


def report():
    for i in range(20):
        tick()
    print("=", round(W.cm, 1), round(W.heading, 1), ",".join([str(round(a)) for a in W.angle]), round(W.now / 1000, 1), "|".join(W.log))


if __name__ == "__main__" and len(sys.argv) > 1:
    with open(sys.argv[1]) as source:
        exec(compile(source.read(), "blocks", "exec"), {"__name__": "blocks"})
    report()
