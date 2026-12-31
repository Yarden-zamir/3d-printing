"""Local suite compiler adapters. Never import the judge here."""

import json
import runpy
import subprocess
import sys
import traceback
from pathlib import Path

PINS = {
    "blender": "bpy==5.3.1",
    "build": "build123d==0.15.0 cadquery==2.8.0",
    "guided": "build123d==0.15.0 cadquery==2.8.0",
    "cq": "build123d==0.15.0 cadquery==2.8.0",
    "mf": "manifold3d==4.0.0 numpy==2.6.0 trimesh==5.2.6",
    "hybrid": "sdfcad==0.5.2 manifold3d==4.0.0 trimesh==5.2.6 scikit-image==0.25.2",
    "partup": "partup==0.2.31",
    "mcp": "build123d-mcp==0.3.96",
}
HERE = Path(__file__).resolve().parent


def command(arm, source, names, api=None):
    if arm == "scad":
        return ["node", HERE / "scad.mjs", source, *names]
    if arm == "js":
        return ["node", "-e", api] if api else ["node", HERE / "js.cjs", source, *names]
    cmd = [
        "uv",
        "run",
        "--no-project",
        "--python",
        "3.12" if arm == "hybrid" else "3.13",
    ]
    for dep in PINS[arm].split():
        cmd.extend(["--with", dep])
    if api and arm == "partup":
        return cmd + ["--", "partup", *api.split()]
    return (
        cmd
        + ["--", "python"]
        + (["-c", api] if api else [Path(__file__), arm, source, *names])
    )


def mcp(source, names):
    # Local stdio only, one server per build. No changes to T3's configured servers.
    with subprocess.Popen(
        ["build123d-mcp"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    ) as proc:

        def rpc(method, params, ident=1):
            msg = dict(jsonrpc="2.0", method=method, params=params)
            if ident:
                msg["id"] = ident
            print(json.dumps(msg), file=proc.stdin, flush=True)
            if ident:
                for line in proc.stdout:
                    reply = json.loads(line)
                    if reply.get("id") == ident:
                        if "error" in reply:
                            raise RuntimeError(reply["error"])
                        return reply["result"]
                raise RuntimeError("MCP stopped")

        def call(name, **arguments):
            r = rpc("tools/call", dict(name=name, arguments=arguments))
            return "\n".join(c.get("text", "") for c in r["content"])

        try:
            rpc(
                "initialize",
                dict(
                    protocolVersion="2025-06-18",
                    capabilities={},
                    clientInfo=dict(name="shape-trial", version="1"),
                ),
            )
            rpc("notifications/initialized", {}, None)
            print(call("execute", code=source.read_text(encoding="utf-8-sig")))
            for name in names:
                print(call("execute", code=f"show(parts[{name!r}](), {name!r})")[:400])
                value = call("measure", object_name=name)
                Path(name + ".measure").write_text(value, encoding="utf-8")
                out = call(
                    "export", filename=name + ".stl", format="stl", object_name=name
                )
                print(name, value[:320], out[:220])
        finally:
            proc.stdin.close()


def export(arm, name, solid):
    path = name + ".stl"
    if arm in ("build", "guided"):
        from build123d import export_stl

        export_stl(solid, path, tolerance=0.02, angular_tolerance=0.12)
    elif arm == "cq":
        import cadquery as cq

        shape = solid.val() if isinstance(solid, cq.Workplane) else solid
        shape.exportStl(path, 0.02, 0.12, relative=False, parallel=False)
    elif arm in ("hybrid", "mf"):
        import trimesh

        m = solid.to_mesh()
        trimesh.Trimesh(m.vert_properties[:, :3], m.tri_verts, process=False).export(
            path
        )
    elif arm == "blender":
        import bpy

        bpy.ops.object.select_all(action="DESELECT")
        solid.select_set(True)
        bpy.context.view_layer.objects.active = solid
        bpy.ops.wm.stl_export(
            filepath=str(Path(path).resolve()),
            export_selected_objects=True,
            apply_modifiers=True,
            use_scene_unit=False,
        )
    elif arm == "partup":
        src = Path(name + ".part")
        src.write_text(solid, encoding="utf8")
        result = subprocess.run(
            [
                "partup",
                "build",
                str(src),
                "--mesh-tol",
                "0.02",
                "--audit",
                "--json",
                "--compact",
                "-o",
                path,
            ],
            capture_output=True,
            text=True,
        )
        print(name, (result.stdout + result.stderr)[:900])
        result.check_returncode()


if __name__ == "__main__":
    arm, source = sys.argv[1], Path(sys.argv[2])
    if arm == "mcp":
        mcp(source, sys.argv[3:])
    else:
        namespace = runpy.run_path(str(source))
        for name in sys.argv[3:]:
            try:
                export(arm, name, namespace["parts"][name]())
            except Exception:
                traceback.print_exc()
        if arm == "guided":
            for k, v in namespace["checks"].items():
                print("check", k, v)
            print("joints", namespace["joints"])
