# SPIKE Prime Driver Station

An FTC-style driver station for a LEGO SPIKE Prime hub. It is one file: open `index.html` in Chrome or Edge
on a computer, Chromebook or Android device. iPhone, iPad and Safari cannot reach the hub.

**Status:** tested against a simulated hub only, not yet on a real one. The hub side uses
`hub.config["module_tunnel"]`, which the LEGO Group's documentation does not cover. If it is missing in your
firmware, INIT fails and the reason appears in the log.

## First drive

1. Put the robot on a stand with its wheels off the ground.
2. The hub needs SPIKE App 3 or Pybricks firmware. Close the SPIKE App and Pybricks Code, turn the hub on and press its Bluetooth button.
3. Press **Connect USB cable** or **Connect Bluetooth** and choose the hub. USB needs a computer or Chromebook.
4. Open **Robot configuration** and set the motor ports. Tick **Reverse** if a side turns the wrong way.
5. Press **INIT**, then **START**. **STOP** or the space bar stops it.

INIT replaces the program in slot 19. You can choose another slot in the configuration.

## Pybricks firmware

**Connect Bluetooth** recognises Pybricks by itself. The USB cable works with LEGO firmware only.

- INIT replaces the program in the slot that is selected on the hub (1 to 5). Pick a free one with the hub's
  arrow buttons first.
- Copies of LEGO motors work if Pybricks can power them. Telemetry says "no rotation sensor" for those that do
  not report their position. A shooter like that moves by time, so its angle is only approximate.
- "NOT WORKING" in Telemetry means the hub cannot use what is on that port. The hub keeps looking until START.
- The hub program is `pybricks_hub.py`. After editing it, run `python3 build_pybricks.py`.

## Robot and controls

The defaults match a tank drive with a shooter. Change them in **Robot configuration**.

| Part | Ports | Gamepad | Keyboard |
|---|---|---|---|
| Left / right drive | E / A | Left / right stick | WASD |
| Collector (off) | Not used; choose ports to turn it on | Hold A (B runs it backwards) | I / K |
| Shooter | C, reversed | R1 (right bumper) | F |
| Shooter back to start | C | L1 (left bumper) | R |

R1 is a short kick forward at full power (90 degrees, see **Shooter distance**). The arm stays there until L1 (or
the R key) brings it back to where it was before the first shot after INIT, so put it in its start position before
pressing INIT. Wind-up and returning by itself are off; both are in Robot configuration.

## Staying connected

After you allow a hub on USB once, it connects whenever the cable is plugged in. If a connection drops, the
station tries again for two minutes: the cable first, then the Bluetooth hub used before. The OpMode stops when
the connection drops. Press INIT and START to drive again.

## Stopping

- The hub stops the motors if it hears nothing for about 0.4 s while a TeleOp or built-in autonomous runs.
- Hiding the tab also stops those OpModes.
- "My program in slot N" runs your own SPIKE App program. It keeps running if Bluetooth drops, so use the
  hub's button to stop it.

## Adding OpModes

Edit the `TELEOPS` and `AUTOS` lists in `index.html`.

## Tests

    python3 test/test_hub_program.py
    python3 test/test_pybricks_program.py
    node test/test_pybricks.cjs
    node test/test_station.cjs   # needs Playwright with Chromium

Protocol reference: https://lego.github.io/spike-prime-docs/

LEGO and SPIKE are trademarks of the LEGO Group, which does not sponsor or endorse this project.
