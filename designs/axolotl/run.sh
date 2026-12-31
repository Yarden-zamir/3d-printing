#!/bin/sh
# sh run.sh <script.py> [args] - runs a script with the pinned set of Python packages
s=$1; shift
exec uv run --no-project --python 3.13 --with numpy --with scikit-image --with manifold3d --with trimesh --with scipy --with shapely --with rtree --with networkx --with matplotlib --with lxml --with pypardiso "$s" "$@"
