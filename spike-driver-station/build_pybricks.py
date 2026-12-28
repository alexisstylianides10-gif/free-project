"""Compiles pybricks_hub.py into index.html. Needs: pip install mpy-cross-v6"""
import base64, pathlib, re, sys
import mpy_cross_v6

here = pathlib.Path(__file__).parent
proc, mpy = mpy_cross_v6.mpy_cross_compile("pybricks_hub.py", (here / "pybricks_hub.py").read_text())
if proc.returncode:
    sys.exit(proc.stderr.decode())
# Pybricks program format: size, module name, MPY data.
blob = len(mpy).to_bytes(4, "little") + b"__main__\0" + mpy
page = here / "index.html"
old = page.read_text()
new, n = re.subn(r'(id="pybricks-program">)[^<]*', lambda m: m[1] + base64.b64encode(blob).decode(), old)
assert n == 1
if "--check" in sys.argv:
    sys.exit("index.html is out of date" if new != old else print("pybricks build: ok"))
page.write_text(new)
print(f"{len(blob)} bytes")
