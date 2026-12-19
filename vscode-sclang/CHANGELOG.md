# Change Log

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
