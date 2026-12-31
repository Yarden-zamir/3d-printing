"""Run one stored source in this folder. It may write here, read here and in Python itself, and not use the network or start a program.

This stops mistakes. It is not a wall against a hostile script: native code can go around it. Only our own stored source runs here."""
import os
import runpy
import sys

HOME = os.path.realpath(os.getcwd())
READ = [HOME, *{os.path.realpath(p) for p in (sys.prefix, sys.base_prefix, *sys.path) if p}]
if os.name == "nt":
    READ.append(os.path.realpath(os.environ["SystemRoot"]))
else:
    READ += ["/usr", "/lib", "/lib64", "/etc", "/proc", "/sys", "/dev"]


def inside(path, roots):
    p = os.path.normcase(os.path.realpath(os.fsdecode(path)))
    return any(p == r or p.startswith(r.rstrip("\\/") + os.sep) for r in map(os.path.normcase, roots))


def watch(event, args):
    if event in ("subprocess.Popen", "os.system", "os.exec", "os.posix_spawn", "os.spawn", "os.startfile", "socket.connect", "socket.bind", "socket.getaddrinfo", "socket.sendto", "winreg.OpenKey", "winreg.SetValue"):
        raise PermissionError(f"A rebuild may not use {event}.")
    if event == "open" and isinstance(args[0], (str, bytes, os.PathLike)):
        mode, flags = args[1] or "", args[2] or 0
        writes = any(c in mode for c in "wax+") if mode else bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT))
        if not inside(args[0], [HOME] if writes else READ) and os.fsdecode(args[0]) != os.devnull:
            raise PermissionError(f"A rebuild may not {'write' if writes else 'read'} outside its folder.")
    if event in ("os.remove", "os.rename", "os.rmdir", "os.mkdir", "shutil.rmtree", "os.link", "os.symlink", "os.truncate"):
        for p in args:
            if isinstance(p, (str, bytes, os.PathLike)) and not inside(p, [HOME]):
                raise PermissionError("A rebuild may not change files outside its folder.")


entry = sys.argv[1]
sys.argv = [entry]
sys.path.insert(0, HOME)
sys.addaudithook(watch)
runpy.run_path(os.path.join(HOME, entry), run_name="__main__")
