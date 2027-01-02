# The hub side of block programs. blocks.js puts LEFT, RIGHT and SHOOTER in front of this file and the
# program made from the blocks behind it.
# Lines out: W while it looks for devices, R when ready (repeated until START), !text for a problem.
# In: any character starts the program.
from pybricks.hubs import PrimeHub
from pybricks.parameters import Axis, Color, Direction, Icon, Port, Side
from pybricks.pupdevices import ColorSensor, DCMotor, ForceSensor, Motor, UltrasonicSensor
from pybricks.robotics import DriveBase
from pybricks.tools import StopWatch, multitask, run_task, wait
from urandom import randint
from uselect import poll
from usys import stdin

PORTS = (Port.A, Port.B, Port.C, Port.D, Port.E, Port.F)
MM = 3.14159 * 56 / 360  # DriveBase gets a wheel of 56 mm; only degrees matter here

hub = PrimeHub()
clock = StopWatch()
motors = {}
sensors = {}
speeds = {}
V = {}
base = None
speed = 50
cm = 17.5  # distance of one wheel rotation
began = yaw0 = home = 0
up = None


class Problem(Exception):
    pass


class StopAll(Exception):
    pass


class PlainMotor:
    """A motor without a rotation sensor. The angle is a guess: 1000 degrees per second at full power."""

    def __init__(self, port, way):
        self.motor = DCMotor(port, way)
        self.v = self.a = 0
        self.t = clock.time()

    def angle(self):
        now = clock.time()
        self.a += self.v * (now - self.t) / 1000
        self.t = now
        return self.a

    def run(self, v):
        self.angle()
        self.v = max(-1000, min(1000, v))
        self.motor.dc(self.v / 10)

    def dc(self, power):
        self.run(power * 10)

    def brake(self):
        self.run(0)
        self.motor.brake()

    async def run_angle(self, v, angle):
        self.run(v if angle > 0 else -v)
        await wait(abs(angle / v) * 1000)
        self.brake()


def open_motor(i):
    global home
    way = Direction.CLOCKWISE if own_way(i) > 0 else Direction.COUNTERCLOCKWISE
    for attempt in range(5):
        print("W")
        for cls in (Motor, PlainMotor)[: 1 if attempt < 4 else 2]:
            try:
                motors[i] = cls(PORTS[i], way)
                if i == SHOOTER[0]:
                    home = motors[i].angle()
                return
            except OSError:
                pass
        wait(200)
    raise Problem("No motor on port " + "ABCDEF"[i])


def open_sensor(kind, i):
    cls, name = {"color": (ColorSensor, "color"), "distance": (UltrasonicSensor, "distance"), "force": (ForceSensor, "force")}[kind]
    for attempt in range(5):
        print("W")
        try:
            sensors[i] = cls(PORTS[i])
            return
        except OSError:
            wait(200)
    raise Problem("No " + name + " sensor on port " + "ABCDEF"[i])


def heading():
    """Degrees turned clockwise, whichever way the hub is mounted."""
    if up == Side.BOTTOM:
        return hub.imu.rotation(Axis.Z)
    if up == Side.FRONT:
        return -hub.imu.rotation(Axis.X)
    if up == Side.BACK:
        return hub.imu.rotation(Axis.X)
    if up == Side.LEFT:
        return -hub.imu.rotation(Axis.Y)
    if up == Side.RIGHT:
        return hub.imu.rotation(Axis.Y)
    return hub.imu.heading()


def yaw():
    return (heading() - yaw0 + 180) % 360 - 180


def reset_yaw():
    global yaw0
    yaw0 = heading()


def timer():
    return (clock.time() - began) / 1000


def reset_timer():
    global began
    began = clock.time()


def sign_of(n):
    return 1 if n > 0 else -1 if n < 0 else 0


def limit(n):
    return max(-100, min(100, n))


async def stuck(which):
    """Ends when none of these motors has moved for 1.5 seconds."""
    last = [m.angle() for m in which]
    since = clock.time()
    while clock.time() - since < 1500:
        await wait(100)
        now = [m.angle() for m in which]
        if max([abs(a - b) for a, b in zip(now, last)]) >= 3:
            last = now
            since = clock.time()
    for m in which:
        m.brake()
    print("A motor was stuck, so the program went on to the next block.")


async def every(actions):
    await multitask(*actions)


# Motors

def set_speed(ports, v):
    for i in ports:
        speeds[i] = limit(v)


def own_way(i):
    """Motor blocks mean the motor's own direction, also on a wheel that is set to Reverse."""
    way = 1
    for side in (LEFT, RIGHT):
        if side[0] == i:
            way = side[1]
    return way


def motor_speed(i, way):
    return speeds.get(i, 75) * 10 * way * own_way(i)


def motor_start(ports, way):
    for i in ports:
        motors[i].run(motor_speed(i, way))


def motor_stop(ports):
    for i in ports:
        motors[i].brake()


async def motor_run(ports, way, n, unit):
    """Runs the motors at the same time and waits for all of them."""
    if unit == "s":
        motor_start(ports, way * sign_of(n))
        await wait(abs(n) * 1000)
        motor_stop(ports)
        return
    which = []
    actions = []
    for i in ports:
        v = motor_speed(i, way)
        if v and n:
            which.append(motors[i])
            actions.append(motors[i].run_angle(abs(v), n * (360 if unit == "rot" else 1) * sign_of(v)))
    if which:
        await multitask(every(actions), stuck(which), race=True)


def motor_angle(i):
    return motors[i].angle() * own_way(i)


# Movement

def set_drive_speed(v):
    global speed
    speed = abs(limit(v))


def set_rotation(distance):
    global cm
    if distance > 0:
        cm = distance


def drive(left, right):
    motors[LEFT[0]].run(limit(left) * 10)
    motors[RIGHT[0]].run(limit(right) * 10)


def drive_stop():
    motors[LEFT[0]].brake()
    motors[RIGHT[0]].brake()


async def move(left, right, n, unit):
    l = motors[LEFT[0]]
    r = motors[RIGHT[0]]
    left = limit(left)
    right = limit(right)
    if unit == "s":
        drive(left * sign_of(n), right * sign_of(n))
        await wait(abs(n) * 1000)
        drive_stop()
        return
    top = max(abs(left), abs(right))
    if not top or not n:
        return
    angle = n * 360 / cm if unit == "cm" else n * 360 if unit == "rot" else n
    if left == right and base:
        base.stop()
        base.settings(straight_speed=top * 10 * MM)
        action = base.straight(angle * sign_of(left) * MM)
    elif not right:
        action = l.run_angle(abs(left) * 10, angle * left / top)
    elif not left:
        action = r.run_angle(abs(right) * 10, angle * right / top)
    else:
        action = every((l.run_angle(abs(left) * 10, angle * left / top), r.run_angle(abs(right) * 10, angle * right / top)))
    await multitask(action, stuck([l, r]), race=True)


async def turn(angle):
    """Turns on the spot, measured with the gyro. Positive is right."""
    way = sign_of(angle)
    angle = abs(angle)
    slow = 10 if base else 35  # plain motors need more power to move at all
    start = heading()
    best = 0
    since = clock.time()
    while angle:
        done = (heading() - start) * way
        if angle - done <= 1:
            break
        if done > best + 1:
            best = done
            since = clock.time()
        elif done < -30:
            raise Problem("The robot turned the wrong way. Check the wheel ports and Reverse boxes in Robot configuration.")
        elif clock.time() - since > 1500:
            print("The turn got stuck, so the program went on to the next block.")
            break
        v = max(slow, min(speed, (angle - done) * 0.6)) * way
        drive(v, -v)
        await wait(10)
    drive_stop()
    await wait(150)


# Shooter

async def swing(m, power, target, most, keep_going=False):
    way = sign_of(power)
    since = clock.time()
    m.dc(power)
    while (target - m.angle()) * way > 0 and clock.time() - since < most:
        await wait(5)
    if not keep_going:
        m.brake()


async def finish_circle(m, goal, way):
    """On in the same direction to the start position. Brakes in time, then creeps."""
    began_at = seen = clock.time()
    was = m.angle()
    v = 0
    push = None
    while clock.time() - began_at < 2200:
        at = m.angle()
        now = clock.time()
        if now > seen:
            v += ((at - was) * way * 1000 / (now - seen) - v) * 0.3
            was = at
            seen = now
        left = (goal - at) * way
        if left <= 3:
            break
        power = 0 if v * v / 10000 >= left else 45 if left > 60 else 30
        if power != push:
            push = power
            if power:
                m.dc(power * way)
            else:
                m.brake()
        await wait(5)
    m.brake()


def nearest_start(m):
    """In a circle, every full turn is the start position again."""
    return home + 360 * round((m.angle() - home) / 360)


async def shoot():
    i, way, angle, wind, back, around = SHOOTER
    m = motors[i]
    start = m.angle()
    if back:
        start = nearest_start(m) if around else home
    if wind:
        await swing(m, -60 * way, start - wind * way, 600)
    await swing(m, 100 * way, start + angle * way, 1200, back and around)
    if back and around:
        await finish_circle(m, start - (-angle // 360) * 360 * way, way)
    elif back:
        await reset_shooter()


async def reset_shooter():
    i, way, angle, wind, back, around = SHOOTER
    m = motors[i]
    if around:
        near = nearest_start(m)
        out = (m.angle() - near) * way
        if abs(out) > 10:
            await finish_circle(m, near + (360 * way if out > 0 else 0), way)
        return
    out = m.angle() - home
    if abs(out) > 5:
        await swing(m, -45 * sign_of(out), home + 5 * sign_of(out), 2200)


# Sensors

async def color_is(i, color):
    return await sensors[i].color() == color


async def reflection(i):
    return await sensors[i].reflection()


async def distance(i):
    return await sensors[i].distance() / 10


async def pressed(i):
    return await sensors[i].pressed()


# Light and sound

async def write(x):
    if isinstance(x, float):
        x = round(x, 1)
    for c in str(x):
        hub.display.char(c if 32 < ord(c) < 127 else " ") if c != " " else hub.display.off()
        await wait(450)
        hub.display.off()
        await wait(50)


async def beep(note, seconds):
    await hub.speaker.beep(max(64, min(12000, 440 * 2 ** ((note - 69) / 12))), max(0, seconds) * 1000)


# Running

def random(a, b):
    a = round(a)
    b = round(b)
    return randint(min(a, b), max(a, b))


async def pause(seconds):
    await wait(max(0, seconds) * 1000)


async def main(stacks, most):
    if not most:
        await multitask(*[s() for s in stacks])
        return

    async def everything():
        await multitask(*[s() for s in stacks])

    async def alarm():
        await wait(most)
        print("The 30 seconds of autonomous are over.")

    await multitask(everything(), alarm(), race=True)


def begin(ports, needed, stacks, most):
    global base, up
    try:
        for i in ports:
            open_motor(i)
        for kind, i in needed:
            open_sensor(kind, i)
        l = motors.get(LEFT[0])
        r = motors.get(RIGHT[0])
        if isinstance(l, Motor) and isinstance(r, Motor):
            base = DriveBase(l, r, 56, 112)
        keyboard = poll()
        keyboard.register(stdin)
        said = -1000
        while not keyboard.poll(0):
            if clock.time() - said >= 400:
                said = clock.time()
                print("R")
            wait(10)
        stdin.buffer.read(1)
        up = hub.imu.up()
        reset_yaw()
        reset_timer()
        run_task(main(stacks, most))
    except StopAll:
        pass
    except Problem as e:
        print("!" + str(e))
    except OSError:
        print("!A motor or sensor stopped answering. Check the cables.")
    except ZeroDivisionError:
        print("!A block divides by zero.")
