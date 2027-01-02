# Driver station program for hubs with Pybricks firmware.
# After changing it, run build_pybricks.py to put the compiled version into index.html.
#
# Line in:   D + 13 bytes in hex: sequence, enabled, six signed power bytes (ports A-F),
#            shooter port (255 = none), shot counter, signed 16-bit angle (0 = go back to the start),
#            1 = go back after a shot, 128 = by finishing the circle, + 2 * (wind-up angle / 10)
# Lines out: W while it looks for motors
#            R when it is listening, repeated until the first packet
#            E sequence missing-ports-mask millivolts
#            T millivolts [port:device id:kind:angle:speed ...]   kind M = motor, D = no rotation sensor,
#            X = nothing usable, with the error number in place of the angle
from pybricks.hubs import PrimeHub
from pybricks.iodevices import PUPDevice
from pybricks.parameters import Port
from pybricks.pupdevices import DCMotor, Motor
from pybricks.tools import StopWatch, wait
from uselect import poll
from usys import stdin

PORTS = (Port.A, Port.B, Port.C, Port.D, Port.E, Port.F)
WATCHDOG_MS = 400
WIND_LIMIT_MS = 600  # kick from wherever it got to
KICK_LIMIT_MS = 1200  # give up if the shooter is jammed
RETURN_LIMIT_MS = 2200

hub = PrimeHub()
clock = StopWatch()
keyboard = poll()
keyboard.register(stdin)

motors = [None] * 6
ids = [0] * 6
kinds = ["X"] * 6
errors = [0] * 6


def find_motor(i, attempt):
    device = None
    try:
        device = PUPDevice(PORTS[i])
        ids[i] = device.info()["id"]
    except Exception:
        pass
    # Copies of LEGO motors may have no usable rotation sensor. Fall back to plain power, but
    # not at once: a slow motor deserves another chance to report its sensor.
    for kind, cls in (("M", Motor), ("D", DCMotor))[: 1 if attempt < 3 else 2]:
        try:
            motors[i] = cls(PORTS[i])
            kinds[i] = kind
            return
        except Exception as e:
            errors[i] = e.args[0] if e.args and isinstance(e.args[0], int) else -1
    if device and attempt == 4:
        try:
            device.reset()  # makes a stuck device introduce itself again
        except Exception:
            pass


# A port with an unknown device can be slow to answer, so do not hold up INIT for long.
attempt = turn = 0
while attempt < 4 and clock.time() < 3000:
    print("W")
    for i in range(6):
        if motors[i] is None:
            find_motor(i, attempt)
    attempt += 1
    wait(250)


def signed(v, bits):
    return v - (1 << bits) if v >> (bits - 1) else v


def read_packet():
    """Returns the newest complete packet, or None."""
    global line
    newest = None
    while keyboard.poll(0):
        c = stdin.buffer.read(1)
        if c == b"\n":
            if len(line) == 27 and line[:1] == b"D":
                try:
                    newest = [int(line[k : k + 2], 16) for k in range(1, 27, 2)]
                except ValueError:
                    pass
            line = b""
        elif len(line) < 40:
            line += c
    return newest


line = b""
packet = None
current = [0] * 6
missing = 0
shots = home = None
phase = 0  # 0 resting, 1 kicking, 2 returning, 3 winding up, 4 finishing the circle
since = wind = angle = sign = shooter = 0
goal = way = v = was = seen = push = rest = 0  # for finishing the circle: target, direction, speed, last angle and time, power
start = 0  # where this shot began; home is where the shooter was before the first one
far = 0  # how long a motor without a rotation sensor ran away from home
last = looked = clock.time()
report = said = last - 500

while True:
    now = clock.time()
    got = read_packet()
    if got:
        packet = got
        last = now
    elif packet is None and now - said >= 400:
        said = now
        print("R")
    p = packet
    alive = p is not None and now - last < WATCHDOG_MS
    active = alive and p[1]

    for i in range(6):
        power = max(-100, min(100, signed(p[2 + i], 8))) if active else 0
        if power != current[i]:
            try:
                if motors[i] is None:
                    raise OSError()
                if power:
                    motors[i].dc(power)
                else:
                    motors[i].brake()
                missing &= ~(1 << i)
                current[i] = power
            except OSError:
                missing |= 1 << i

    try:
        if not active:
            if phase:
                phase = 0
                motors[shooter].brake()
            if p:
                shots = p[9]
        elif p[9] != shots:
            shots = p[9]
            if (phase == 0 or not (p[10] | p[11])) and p[8] < 6:
                shooter = p[8]
                if motors[shooter] is None:
                    raise OSError()
                angle = signed(p[10] | p[11] << 8, 16)
                around = p[12] & 128
                out = far
                if kinds[shooter] == "M":
                    was = start = motors[shooter].angle()
                    if home is None:
                        home = start
                    # In a circle, every full turn is the start position again.
                    near = home + 360 * round((start - home) / 360) if around else home
                    out = start - near
                    if p[12] & 1:
                        start = near
                missing &= ~(1 << shooter)
                since = seen = now
                v = push = 0
                if angle:
                    sign = way = 1 if angle > 0 else -1
                    angle = abs(angle)
                    wind = (p[12] >> 1 & 63) * 10
                    goal = start - (-angle // 360) * 360 * sign
                    rest = ((-angle) % 360) * 2
                    motors[shooter].dc(-sign * 60 if wind else sign * 100)
                    phase = 3 if wind else 1
                elif around and way and kinds[shooter] == "M" and abs(out) > 10:
                    sign = way
                    goal = near + (360 * sign if out * sign > 0 else 0)
                    phase = 4
                elif abs(out) > (10 if around else 5):
                    sign = 1 if out > 0 else -1
                    motors[shooter].dc(-sign * 45)
                    phase = 2
                elif phase:
                    motors[shooter].brake()
                    phase = 0
        if phase:
            elapsed = now - since
            if kinds[shooter] == "M":
                at = motors[shooter].angle()
                if now > seen:
                    v += ((at - was) * sign * 1000 / (now - seen) - v) * 0.3
                    was = at
                    seen = now
                left = (goal - at) * sign
                moved = (at - (home if phase == 2 else start)) * sign
                wound = moved <= -wind or elapsed > WIND_LIMIT_MS
                kicked = moved >= angle or elapsed > KICK_LIMIT_MS
                returned = moved <= 5 or elapsed > RETURN_LIMIT_MS
            else:
                # No rotation sensor: go by time, about 1 degree per ms at full power.
                wound = elapsed >= min(WIND_LIMIT_MS, wind * 5 // 3)
                kicked = elapsed >= min(KICK_LIMIT_MS, wind + angle + 30)
                left = 90 if elapsed < rest else 0
                returned = elapsed >= min(RETURN_LIMIT_MS, abs(far) * 2)
            if phase == 3 and wound:
                motors[shooter].dc(sign * 100)
                phase = 1
                since = now
            elif phase == 1 and kicked:
                far += sign * (angle + 30)
                if p[12] & 129 == 129:
                    phase = 4
                    since = now
                    push = 100
                elif p[12] & 1:
                    motors[shooter].dc(-sign * 45)
                    phase = 2
                    since = now
                else:
                    phase = 0
                    motors[shooter].brake()
            elif phase == 2 and returned:
                phase = far = 0
                motors[shooter].brake()
            elif phase == 4:
                # On in the same direction. Brake in time, then creep to the start position.
                power = 0 if v * v / 10000 >= left else 45 if left > 60 else 30
                if left <= 3 or elapsed > RETURN_LIMIT_MS:
                    phase = far = power = 0
                if power != push or not phase:
                    push = power
                    if power:
                        motors[shooter].dc(sign * power)
                    else:
                        motors[shooter].brake()
    except OSError:
        phase = 0
        missing |= 1 << shooter

    if got:
        print("E", p[0], missing, hub.battery.voltage())
    # Only after a packet and never during a shot: printing waits if the link is stuck.
    if got and phase == 0 and now - report >= 500:
        report = now
        parts = ["T", str(hub.battery.voltage())]
        for i in range(6):
            if motors[i] is None:
                parts.append("%d:%d:X:%d:0" % (i, ids[i], errors[i]))
            else:
                a = s = 0
                if kinds[i] == "M":
                    try:
                        a = motors[i].angle()
                        s = motors[i].speed()
                    except OSError:
                        pass
                parts.append("%d:%d:%s:%d:%d" % (i, ids[i], kinds[i], a, s))
        print(" ".join(parts))
    # Keep looking for missing motors, but never while the robot is driving.
    if not active and phase == 0 and now - looked >= 600:
        lost = [i for i in range(6) if motors[i] is None]
        if lost:
            find_motor(lost[turn % len(lost)], attempt)
            turn += 1
            if turn >= len(lost):
                turn = 0
                attempt += 1
        looked = clock.time()
    wait(5)
