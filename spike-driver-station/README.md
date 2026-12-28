# SPIKE Prime Driver Station

An FTC-style driver station for a LEGO SPIKE Prime hub. It is one file: open `index.html` in Chrome or Edge
on a computer, Chromebook or Android device. iPhone, iPad and Safari cannot reach the hub.

**Status:** tested against a simulated hub only, not yet on a real one. The hub side uses
`hub.config["module_tunnel"]`, which the LEGO Group's documentation does not cover. If it is missing in your
firmware, INIT fails and the reason appears in the log.

## First drive

1. Put the robot on a stand with its wheels off the ground.
2. The hub needs SPIKE App 3 firmware. Close the SPIKE App, turn the hub on and press its Bluetooth button.
3. Press **Connect USB cable** or **Connect Bluetooth** and choose the hub. USB needs a computer or Chromebook.
4. Open **Robot configuration** and set the motor ports. Tick **Reverse** if a side turns the wrong way.
5. Press **INIT**, then **START**. **STOP** or the space bar stops it.

INIT replaces the program in slot 19. You can choose another slot in the configuration.

## Robot and controls

The defaults match a tank drive with a collector and a shooter. Change them in **Robot configuration**.

| Part | Ports | Gamepad | Keyboard |
|---|---|---|---|
| Left / right drive | C / F | Left / right stick | WASD |
| Collector | A + B, B reversed | Hold A (B runs it backwards) | I / K |
| Shooter | E | Right trigger | F |

One press is one shot: E moves 90 degrees at full power and returns.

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
    node test/test_station.cjs   # needs Playwright with Chromium

Protocol reference: https://lego.github.io/spike-prime-docs/

LEGO and SPIKE are trademarks of the LEGO Group, which does not sponsor or endorse this project.
