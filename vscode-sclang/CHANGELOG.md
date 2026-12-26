# Change Log

## 0.9.6-macos (macOS port)

- Sync the macOS fork with StainlessC 0.9.6: add `.lss` assembly listings
  generated with `avr-objdump`, the `generateLss` manifest field and the
  `sclang.generateLss` setting. Clear Build Output and Rebuild remove `.lss`,
  and build notifications can open the generated listing.
- Rebuild the macOS toolchain package as 0.9.6.

## 0.9.6

- Generate an assembly listing (`.lss`) alongside the ELF using `avr-objdump`.
  It is controlled by the new `generateLss` manifest field and
  `sclang.generateLss` setting, both enabled by default. Generated projects
  include `"generateLss": true` next to `"generateHex"` and `"generateBin"`.
- Clean and Rebuild now also remove `.lss` files; the build notification can
  open the generated listing.
- The Windows StainlessC Toolchain 0.9.6 now bundles this 0.9.6 extension VSIX.

## 0.9.5-macos (macOS port)

- Sync the macOS fork with StainlessC 0.9.5: add **Blocking Report**,
  **Clear Build Output**, **Create Empty Project**, the Rebuild UI actions and
  the accompanying extension, documentation and Windows-installer updates.
- Rebuild the macOS toolchain package as 0.9.5 and keep the native
  `installer-macos` build and installation flow.
- Use the shared macOS/Windows `installer/tools/sclang-format.cpp` wrapper
  source for the macOS `sclang-format` binary.

## 0.9.5

- Add the **StainlessC: Blocking Report** command. It analyzes every generated
  atomic-operator and `@critical` mask region in the current project or source
  file, prints min/max code size and min/max interrupt delay, marks nested
  regions and regions with calls, and reports loops as unbounded on the maximum
  path.
- Read `F_CPU` from the effective `-DF_CPU=...` compiler flag (settings and
  project manifest) and fall back to 16 MHz when it is not defined.
- Use `-g1` debug line information for source locations in the report. The
  report uses classic AVR8 instruction timing and pre-link assembly; called
  function bodies are not expanded.
- Render blocking-region details and the summary as aligned tables; source
  paths are shown relative to the project or source directory when possible.
- Expose **Clear Build Output** next to Build in the status bar, editor title and
  context menus. For projects it also removes the project `obj` directory.
- Annotate interrupt vector functions in blocking reports with AVR-LibC vector
  names, for example `__vector_16 (TIMER0_OVF_vect)`, using the selected MCU
  headers.
- The Windows StainlessC Toolchain 0.9.5 now bundles this 0.9.5 extension VSIX.

## 0.9.4

- Make `.sclang` the default source extension for generated projects and list it
  first in the language's file extensions; `.scl` remains supported.
- Add **StainlessC: Create Empty Project**, which uses the same project layout
  as Create New Project (`sclang.project.json`, `src/main.sclang`, README and
  `.gitignore`) and generates a minimal `src/main.sclang` with required includes
  and a basic `main`.
- Expose **Rebuild Firmware** in the editor title bar, status bar and context
  menus in addition to the command palette and `Ctrl+Alt+R`.

## 0.9.3

- Port the VS Code extension features from the macOS branch:
  - add `sclang-format` support, including the **StainlessC: Format Document**
    command, `Format Document` provider for `.scl`/`.sclang`, and `Format on
    Save`;
  - generate a raw `.bin` file next to `.hex`, controlled by
    `sclang.generateBin` and the manifest field `generateBin`;
  - add **StainlessC: Rebuild Firmware** and
    **StainlessC: Run in AVR-GDB Simulator** commands;
  - add keybindings for rebuild, simulator, build-and-flash and flash-HEX;
  - resolve an empty `sclang.toolchainPath` to the platform default and expand
    `~`;
  - find the bundled AVR-GDB on macOS and use platform-appropriate serial port
    examples;
  - explain the Workspace Trust requirement for simulator debugging.
- The Windows StainlessC Toolchain 0.9.3 now ships `sclang-format` (a
  StainlessC-aware wrapper around clang-format 23.1.8) and its bundled style
  file, so formatting works on Windows as well as macOS.
- Update extension documentation and tests for the new commands and outputs.

## 0.9.2

- Add [THIRD-PARTY-NOTICES.md](https://github.com/JobsonAndrew/StainlessC/blob/v0.9.2/THIRD-PARTY-NOTICES.md) with the component
  licenses, source-code offer, and the statement that StainlessC is an
  independent GCC 16.2.0 fork rather than GNU GCC.
- Include the notices in the installed toolchain under
  `licenses\THIRD-PARTY-NOTICES.md`.
- Brand the GCC build as StainlessC: `avr-gcc --version` reports
  `(StainlessC) 16.2.0`, and the bug-reporting URL points to StainlessC instead
  of `gcc.gnu.org`. Upstream `avr-gcc` executable names are kept for AVR build
  compatibility.
- Update documentation to call the build StainlessC / StainlessC Toolchain and
  refer to GCC only as the upstream base.

## 0.9.2-macos (macOS port)

- Add `sclang-format`, a StainlessC-aware formatter shipped in the macOS
  toolchain. It wraps clang-format 23.1.8 and protects `:=`, `@`, `@=`, `@op=`,
  `@critical` and `Struct::method` while formatting.
- Add a VS Code formatting provider for `.scl`/`.sclang` (standard Format
  Document, Format on Save) and the **StainlessC: Format Document** command for
  `.scl`/`.sclang`/`.c`/`.cpp` files. The command is bound to `Ctrl+Alt+F`
  (`Control+Option+F` on macOS).
- Generate a raw `.bin` next to `.hex` (controlled by `sclang.generateBin`
  and the project manifest field `generateBin`). The build result offers a
  **Reveal BIN** action.
- Add the **StainlessC: Rebuild Firmware** command (clean + build) and the
  **StainlessC: Run in AVR-GDB Simulator** command (debug build + launch).
  The simulator command now explains when the workspace is not trusted and
  offers to open Workspace Trust management.
- Add keybindings: `Ctrl+Alt+R` (rebuild), `Ctrl+Alt+D` (simulator),
  `Ctrl+Alt+U` (build and flash) and `Ctrl+Alt+Shift+U` (flash existing HEX).
- Add a native macOS AVR8 toolchain build: GCC 16.2.0 (StainlessC),
  Binutils 2.47, AVR-LibC 2.3.2, AVR-GDB 17.2, AVRDUDE 8.3 and libusb 1.0.30.
  The build script is `installer-macos/build-toolchain.sh`; it requires no
  Homebrew, MSYS2 or Rosetta and links host libraries statically.
- Add `installer-macos/install.sh` and `uninstall.sh`: the package is installed
  into `~/sclang-toolchain` without `sudo`, the shell PATH is updated and the
  extension is installed when the VS Code CLI is available.
- The default toolchain directory is now platform-specific: the empty
  `sclang.toolchainPath` setting resolves to `~/sclang-toolchain` on macOS and
  to `C:\sclang-toolchain` on Windows. `~` and `~/...` are expanded.
- The extension and LSP resolve the default toolchain path, find `avr-gdb` in
  the macOS toolchain, and use macOS serial-port examples
  (`/dev/cu.usbserial-0001`) instead of `COM3` when appropriate.
- Documentation, the toolchain README, license notices and the extension
  packaging are updated for the macOS port. The Windows installer and its
  artifacts are kept unchanged.

## 0.9.1

- Rename the GitHub repository to
  [JobsonAndrew/StainlessC](https://github.com/JobsonAndrew/StainlessC).
- Update repository URLs in the extension metadata, documentation, installer
  metadata and license notices. Old GitHub URLs redirect to the new repository.

## 0.9.0

- Rename the product to **StainlessC**; **StainlessClang** is now only the
  project codename.
- Update the VS Code UI, documentation, installer branding, and artifact names
  (`StainlessC-<version>.vsix` and `StainlessC-Toolchain-<version>-setup.exe`).
- Keep existing technical identifiers for compatibility: extension ID
  `sclang.sclang`, settings `sclang.*`, language ID `sclang`, file extensions
  `.scl`/`.sclang`, manifest `sclang.project.json`, flag `-fsclang`, and the
  default toolchain directory `C:\sclang-toolchain`.

## 0.8.0

- Add **StainlessC: Create New Project** command. It asks for a parent folder and
  project name, then creates `sclang.project.json`, `src/main.scl`, `README.md`
  and `.gitignore`. The new project uses the current `sclang.mcu` setting.
- The generated project is ready for **Build Project**, **Build and Flash** and
  **Build Debug File**.

## 0.7.0

- The StainlessC toolchain installer 0.7.0 now bundles AVR-GDB 17.2, so
  debugging works on a clean Windows PC without Atmel Studio or Microchip XC8.
- The debug configuration provider now resolves `avr-gdb.exe` from the
  configured `sclang.toolchainPath` when `sclang.gdbPath` is empty.
- Update the debugging documentation for the bundled GDB and the new
  installer version.

## 0.6.0

- Add **StainlessC: Build and Flash** and **StainlessC: Flash HEX** commands backed
  by AVRDUDE. The StainlessC toolchain installer 0.6.0 bundles AVRDUDE 8.3.
- Add programmer selection on first use (USBasp, Arduino as ISP, AVRISP mkII,
  STK500v2, USBtinyISP, Bus Pirate, Atmel-ICE and custom AVRDUDE ids), optional
  serial port and baud rate settings, and an MCU-to-AVRDUDE part mapping.
- Add **StainlessC: Select Programmer**, a **Flash** status bar button, and
  title/context menu actions.
- Add the `sclang.programmer`, `sclang.programmerPort`, `sclang.baudRate`,
  `sclang.avrdudePath`, `sclang.avrdudePart`, and `sclang.avrdudeExtraArgs`
  settings.
- Always generate a fresh HEX for **Build and Flash**, even when
  `sclang.generateHex` is disabled. A failed build never flashes a stale HEX.

## 0.5.0

- Add the bundled StainlessC language server (LSP): diagnostics via real
  `avr-gcc -fsyntax-only`, completion for struct fields/methods and globals,
  hover, go-to-definition, document symbols, and workspace symbols.
- Add the **StainlessC: Build Debug File** command with `-O0 -g -gdwarf-4` for
  single-file and manifest-based projects (`<name>-debug.elf`).
- Add AVR-GDB debugging via DAP: launch configuration type `sclang`,
  simulator and remote targets, breakpoints, stepping, stack frames, locals,
  and expression evaluation. The debug adapter is bundled with the extension.
- Add the `sclang.gdbPath` setting and automatic AVR-GDB detection (Atmel
  Studio, Microchip XC8, `C:\sclang-toolchain\bin`, `PATH`).
- Bundle the extension and the language/debug servers with esbuild; the VSIX
  no longer ships runtime `node_modules`.

## 0.4.1

- Highlight `@critical` even when the opening `{` is on the next line
  (the grammar previously required `{` on the same line).

## 0.4.0

- Add multi-file project builds: command **StainlessC: Build Project**, the
  `sclang.project.json` manifest, a **Project** status bar button and a
  title-bar button.
- Compile all project sources, link them into one ELF, and optionally
  generate HEX; diagnostics from all compile steps go to **Problems**.
- Add the `sclang.projectFile` setting.

## 0.3.0

- Rename the StainlessC implicit receiver from `this` to `self`.
- In C/C++ files, highlight `self` only as `self->` so ordinary C
  identifiers named `self` are not affected.

## 0.2.0

- Highlight StainlessC atomic operators `:=`, `@=`, `@op=`, prefix `@`, and
  `@critical` in StainlessC, C, and C++ files.

## 0.1.1

- Fix `this` highlighting inside StainlessC function bodies by applying the
  StainlessC injection rules to the StainlessC grammar itself as well.

## 0.1.0

- Add StainlessC language mode for `.scl` and `.sclang` files.
- Add StainlessC highlighting to C and C++ files via grammar injection.
- Add one-click AVR build (`ELF` and `HEX`), MCU selection, diagnostics,
  status bar controls, and build output cleanup.
