# topple on Windows, without admin rights

Done once on 31 December 2026, Windows 11 x86-64, topple `f373018`, Blood 0.0.28. All 25 tests pass, and the six real prints give the verdicts, layers and values recorded on the Mac. Blood calls its Windows support experimental.

Everything goes into `%LOCALAPPDATA%/topple-tools`. No installer runs and no PATH changes. Unpack these packages of their own publishers and check each hash first:

| Part | Package | Hash from |
| --- | --- | --- |
| Blood | `blood-0.0.28-windows-x86_64.zip`, GitHub release | `SHA256SUMS.txt` |
| Clang and lld-link | `clang+llvm-23.1.7-x86_64-pc-windows-msvc.tar.zst`, GitHub release. Needs a zstd reader with a 2 GB window, such as `node:zlib` with `ZSTD_d_windowLogMax: 31`. Only `bin/clang.exe`, `bin/lld-link.exe` and `lib/clang` are needed | asset digest on GitHub |
| MSVC libraries | `Microsoft.VC.14.44.17.14.CRT.x64.Desktop.base` and `….Store.base`, listed in the catalogue behind `https://aka.ms/vs/17/release/channel`. A vsix is a zip | the catalogue |
| Windows SDK libraries | `microsoft.windows.sdk.cpp.x64` 10.0.28000.3231 on NuGet. A nupkg is a zip | `packageHash` on NuGet |

For one shell only: put `blood/bin` and `llvm/bin` on `PATH`, set `BLOOD_CC` to `clang.exe`, and set `LIB` to the four library folders (MSVC `lib/x64` of both packages, SDK `c/um/x64` and `c/ucrt/x64`). Blood writes its cache to `%LOCALAPPDATA%` and `%TEMP%`, so point these at a folder of your own in that shell too. On this PC `source $LOCALAPPDATA/topple-tools/env.sh` in Git Bash does all of it. Then, in a clean clone:

```sh
blood check && blood test && blood build -o topple.exe
uv run --no-project eval/accuracy.py ./topple.exe 200
```

Copy `topple.exe` to `topple-tools/topple/` and write its commit and SHA-256 to `topple.json` beside it. The executable needs none of the build tools.
