# Commands Reference

This document provides a complete reference for all commands available in the WinDev Helper extension.

## Project Targeting

Build, rebuild, clean, debug, run, MSIX packaging, manifest, and package-management commands share WinUI project selection:

1. An explicitly supplied project file wins. Other file resources resolve to the nearest containing project.
2. Without an explicit resource, the active text editor's file resolves to its nearest project.
3. If the target is ambiguous, a picker shows project names and workspace-relative paths, including workspace folder names in multi-root workspaces.
4. A single candidate is selected automatically. Cancelling the picker does not run a command against another project.

Generated directories such as `bin`, `obj`, and `node_modules` are excluded from discovery. Opening a workspace with multiple projects does not automatically choose or restore the first one.

Commands that already support non-WinUI workspaces (such as initialization, YAML package restore/update, folder-based packaged runs, and manifest tooling) retain their workspace fallback when no WinUI project is found. Item-template commands retain their existing folder-selection workflow. None of this requires C# Dev Kit or its Solution Explorer.

## Project Creation Commands

### WinUI: Create WinUI Project

**Command ID:** `windev-helper.createProject`

Creates a new WinUI 3 application project.

**Usage:**

1. Opens a dialog to enter the project name
2. With the official Microsoft template pack: pick from **Blank**, **NavigationView**, **TabView**, **MVVM**, or **Unit Test**
3. With the community pack: choose whether to include MVVM Toolkit support
4. Prompts for the target folder location
5. Creates the project and offers to open it

**Equivalent CLI (official pack):**

```bash
dotnet new winui          -n ProjectName
dotnet new winui-navview  -n ProjectName
dotnet new winui-tabview  -n ProjectName
dotnet new winui-mvvm     -n ProjectName
dotnet new winui-unittest -n ProjectName
```

**Equivalent CLI (community pack):**

```bash
dotnet new winui -n ProjectName
dotnet new winui -n ProjectName -mvvm  # with MVVM
```

---

### WinUI: Create WinUI Library

**Command ID:** `windev-helper.createLibrary`

Creates a new WinUI class library project.

**Usage:**

1. Opens a dialog to enter the library name
2. Prompts for the target folder location
3. Creates the library project

**Equivalent CLI:**

```bash
# Official pack
dotnet new winui-lib -n LibraryName

# Community pack
dotnet new winuilib -n LibraryName
```

---

## Item Template Commands

All item template commands automatically configure MVVM support by ensuring the project has an `Imports.cs` file with global usings for CommunityToolkit.Mvvm.

### WinUI: Add New Page

**Command ID:** `windev-helper.addPage`

Adds a new XAML page to your project.

**Usage:**

1. Right-click a folder in Explorer and select this command, or run from Command Palette
2. Enter the page name (without extension)
3. Choose the target folder (**Current Folder**, **Project Folder**, or the **Views** folder) - the project directory is detected automatically
4. Creates `PageName.xaml` and `PageName.xaml.cs`
5. Automatically adds `Imports.cs` with MVVM global usings if not present

**Equivalent CLI:**

```bash
dotnet new winui-page -n PageName
```

---

### WinUI: Add New User Control

**Command ID:** `windev-helper.addUserControl`

Adds a new XAML user control to your project.

**Usage:**

1. Right-click a folder or use Command Palette
2. Enter the control name
3. Choose the target folder (**Current Folder**, **Project Folder**, or the **Views/Controls** folder) - the project directory is detected automatically
4. Creates `ControlName.xaml` and `ControlName.xaml.cs`
5. Automatically adds `Imports.cs` with MVVM global usings if not present

**Equivalent CLI:**

```bash
dotnet new winui-usercontrol -n ControlName
```

---

### WinUI: Add New Window

**Command ID:** `windev-helper.addWindow`

Adds a new window to your project.

**Usage:**

1. Right-click a folder or use Command Palette
2. Enter the window name
3. Choose the target folder (**Current Folder**, **Project Folder**, or the **Views** folder) - the project directory is detected automatically
4. Creates `WindowName.xaml` and `WindowName.xaml.cs`
5. Automatically adds `Imports.cs` with MVVM global usings if not present

**Equivalent CLI:**

```bash
dotnet new winui-window -n WindowName
```

---

### WinUI: Add New Content Dialog

**Command ID:** `windev-helper.addDialog`

Adds a new `ContentDialog` to your project. Requires the official Microsoft template pack.

**Equivalent CLI:**

```bash
dotnet new winui-dialog -n DialogName
```

---

### WinUI: Add New Templated Control

**Command ID:** `windev-helper.addTemplatedControl`

Adds a new templated (custom) control with its `Themes/Generic.xaml` style entry. Requires the official Microsoft template pack.

**Equivalent CLI:**

```bash
dotnet new winui-templatedcontrol -n ControlName
```

---

### WinUI: Add New Resource Dictionary

**Command ID:** `windev-helper.addResourceDictionary`

Adds a new `ResourceDictionary` XAML file to your project. Requires the official Microsoft template pack.

**Equivalent CLI:**

```bash
dotnet new winui-resourcedictionary -n DictionaryName
```

---

### WinDev: Install Windows Development Skills Plugin

**Command ID:** `windev-helper.installCopilotPlugin`

Installs `winui` or `winappcli` from your choice of the current [WinApp CLI catalog](https://github.com/microsoft/winappCli) or [Windows development catalog](https://github.com/microsoft/win-dev-skills) for Copilot CLI, Claude Code, or Codex. WinDbg remains in the Windows development catalog. The existing command ID is retained for compatibility.

**Usage:**

1. Run from the Command Palette
2. Choose your host, plugin, and (for WinUI/WinApp) one catalog, then pick **Install in Terminal**, **Copy Commands**, or **Open Docs**
3. For example, the current CLI catalog uses:

   ```text
   copilot plugin marketplace add microsoft/winappCli
   copilot plugin install winui@winappcli
   ```

4. Start a new session. The WinUI plugin offers `/winui-setup`. Codex loads skills, not agents. Claude uses `claude plugin install`; Codex uses `codex plugin add`.

Install a plugin from only one catalog. Update commands are shown in the output channel for terminal installations. For old `microsoft-winui` catalogs, follow the upstream migration instructions; do not install a duplicate blindly. No AI extension is required by WinDev Helper.

---

### WinUI: Open WinUI Agent Skills Repository

**Command ID:** `windev-helper.openSkillsRepo`

Opens the [microsoft/win-dev-skills](https://github.com/microsoft/win-dev-skills) repository in your browser.

---

### WinUI: Check Windows Dev Environment

**Command ID:** `windev-helper.checkDevEnvironment`

Runs a diagnostic check of your local Windows development toolchain and reports the results in the **WinDev Environment** output channel.

**Checks:**

- **.NET SDK** — verifies a stable version >= 10.0.100 is installed
- **WinApp CLI** — verifies the configured CLI is >= 0.7.0; recommends 0.9.0 for search, packaging, and UI automation
- **WinUI templates** — reports installation status without failing when official templates can be installed on demand by `winapp new`
- **Developer Mode** — verifies Windows Developer Mode is enabled (Windows only)

Each failed check includes the command needed to fix it.

---

## Reactor Commands

> Microsoft.UI.Reactor is an experimental declarative pure-C# UI framework for WinUI. See the [documentation](https://microsoft.github.io/microsoft-ui-reactor/) and [repository](https://github.com/microsoft/microsoft-ui-reactor).

### WinUI: Create Reactor App

**Command ID:** `windev-helper.createReactorApp`

Scaffolds a new Reactor app via the `dotnet new reactorapp` template (registered by the Reactor bootstrap).

**Equivalent CLI:**

```bash
dotnet new reactorapp -n AppName
```

---

### WinUI: Reactor: Run Bootstrap

**Command ID:** `windev-helper.runReactorBootstrap`

Builds the Reactor framework, packs the `mur` CLI global tool, and registers the `dotnet new reactorapp` template from a local clone of `microsoft/microsoft-ui-reactor` via `bootstrap.ps1`.

Set `windevHelper.reactor.repoPath` to point at your clone, or you will be prompted to select it.

---

### WinUI: Reactor: Open Documentation

**Command ID:** `windev-helper.openReactorDocs`

Opens the [Microsoft.UI.Reactor documentation](https://microsoft.github.io/microsoft-ui-reactor/) in your browser.

---

### WinUI: Reactor: Install Agent Plugin

**Command ID:** `windev-helper.installReactorPlugin`

Installs the Reactor agent plugin for the GitHub Copilot CLI from the `microsoft/microsoft-ui-reactor` marketplace.

---

## XAML Designer Commands

`.xaml` files open in the visual designer by default. The designer is editable on every supported VS Code platform; its optional native Preview mode is Windows-only.

### WinDev: Open XAML Designer

**Command ID:** `windev-helper.openXamlDesigner`

**Keyboard Shortcut:** `Ctrl+Shift+V`

Opens the current `.xaml` file with the editable WinUI XAML Designer.

---

### WinDev: Open XAML as Text

**Command ID:** `windev-helper.openXamlText`

Reopens the active designer document in VS Code's text editor. The `</>` button in the designer toolbar performs the same action.

---

## Build Commands

Build commands support cancellation - you can cancel long-running builds using the cancel button in the progress notification.

### WinUI: Build Project

**Command ID:** `windev-helper.buildProject`

**Keyboard Shortcut:** `Ctrl+Shift+B`

Builds the current WinUI project with the selected configuration and platform.

**Output:** Build results appear in the "WinUI Build" output channel.

**Equivalent CLI:**

```bash
dotnet build -c Debug -p:Platform=x64
```

---

### WinUI: Rebuild Project

**Command ID:** `windev-helper.rebuildProject`

Cleans and rebuilds the current project.

**Equivalent CLI:**

```bash
dotnet clean
dotnet build
```

---

### WinUI: Clean Project

**Command ID:** `windev-helper.cleanProject`

Cleans build outputs from the project.

**Equivalent CLI:**

```bash
dotnet clean
```

---

## Debug & Run Commands

### WinUI: Debug Project

**Command ID:** `windev-helper.debugProject`

**Keyboard Shortcut:** `F5`

Builds the project (if necessary) and starts debugging.

**Features:**

- Builds with current configuration and platform
- For unpackaged apps: attaches the debugger with full breakpoint support
- For packaged and unpackaged apps: uses project-aware `winapp run` and attaches to the returned PID
- Supports managed and Native AOT debugger selection; see [debugging](debugging.md) for requirements and attach-time limitations

---

### WinUI: Run Without Debugging

**Command ID:** `windev-helper.runWithoutDebugging`

**Keyboard Shortcut:** `Ctrl+F5`

Builds and runs the application without the debugger attached.

**Behavior by app type:**

- **Unpackaged apps** (`WindowsPackageType=None`): Uses `dotnet run` to launch
- **Packaged apps** (default MSIX): Builds, deploys the MSIX package via `Add-AppxPackage -Register`, and launches through the package identity using `shell:AppsFolder`

---

## Packaging Commands

### WinDev: Create MSIX Package

**Command ID:** `windev-helper.createMsixPackage`

Creates an MSIX package from your project. With winapp CLI v0.7.0 or newer, the command can package the active `.csproj` directly using project mode. Older winapp CLI versions keep the existing layout-folder packaging flow.

**Usage:**

1. On winapp CLI v0.7.0+, choose whether to package the active project or an existing layout folder
2. Select the output location for the package
3. On v0.9.0+, enter a four-part version override or leave blank to keep the manifest version
4. Project mode prompts for configuration, architecture, and whether to build before packaging
5. Optionally sign the package after creation

**Uses:** `winapp pack` CLI command (v0.7.0+ project mode) or the legacy packaging command on older CLI versions

---

### WinUI: Sign Package

**Command ID:** `windev-helper.signPackage`

Signs an MSIX package or executable with a certificate.

**Usage:**

1. Select the package file to sign
2. Select or specify the certificate file (.pfx)
3. Enter the certificate password
4. The package is signed with a timestamp

**Uses:** `winapp sign` CLI command

---

### WinUI: Generate Development Certificate

**Command ID:** `windev-helper.generateCertificate`

Generates a self-signed certificate for development.

**Usage:**

1. Enter the certificate subject name (e.g., CN=MyCompany)
2. Select the output location
3. Enter a password for the certificate

**Uses:** `winapp cert generate` CLI command

---

### WinUI: Install Certificate

**Command ID:** `windev-helper.installCertificate`

Installs a certificate to the local certificate store.

**Usage:**

1. Select the certificate file
2. The certificate is installed (may require elevation)

**Uses:** `winapp cert install` CLI command

---

### WinUI: View Certificate Info

**Command ID:** `windev-helper.certificateInfo`

Displays detailed information about a PFX certificate, including subject, issuer, and validity dates.

**Usage:**

1. Select the PFX certificate file to inspect
2. Enter the certificate password
3. Certificate details are shown in the WinUI Packaging output channel

**Uses:** `winapp cert info` CLI command (v0.2.1+)

---

## Identity & Manifest Commands

### WinUI: Create Debug Identity

**Command ID:** `windev-helper.createDebugIdentity`

Adds a temporary app identity for debugging packaged apps.

**Uses:** `winapp create-debug-identity` CLI command

---

## Microsoft Store Commands

These commands enable publishing and managing apps in the Microsoft Store directly from VS Code. They use the `winapp store` subcommand which wraps the Microsoft Store Developer CLI.

> **Prerequisite:** Configure your Store credentials first using **WinDev: Configure Microsoft Store Credentials**.

### WinDev: Configure Microsoft Store Credentials

**Command ID:** `windev-helper.storeConfigure`

Configures authentication for Microsoft Store operations. Prompts for:

- Azure AD Tenant ID
- Partner Center Seller ID
- Azure AD Application (Client) ID
- Client secret, certificate file (and optional password), or certificate thumbprint

**Uses:** `winapp store reconfigure` CLI command

---

### WinDev: List Microsoft Store Apps

**Command ID:** `windev-helper.storeListApps`

Lists all applications registered in your Microsoft Store account. Results appear in the WinUI Packaging output channel.

**Uses:** `winapp store apps list` CLI command

---

### WinDev: Publish to Microsoft Store

**Command ID:** `windev-helper.storePublish`

Publishes an application to the Microsoft Store. Supports:

- **Full release** - 100% rollout to all users
- **Gradual rollout** - Specify a percentage (1-100%) of users
- **Draft only** - Create submission without committing
- Existing package files and package-flight IDs
- A final confirmation naming the package/project, app, destination, and release mode

**Uses:** `winapp store publish` CLI command

---

### WinDev: Check Store Submission Status

**Command ID:** `windev-helper.storeSubmissionStatus`

Checks the current status of a Store submission. Prompts for the Store Product ID.

**Uses:** `winapp store submission status` CLI command

---

### Additional Store Workflows

| Command | ID | Behavior |
|---|---|---|
| Initialize Project for Microsoft Store | `windev-helper.storeInit` | Starts `winapp store init` in an interactive process task; complete app selection in its terminal |
| Package for Microsoft Store | `windev-helper.storePackage` | Select architectures and an output directory; creates a package without submission |
| View Microsoft Store App or Submission Details | `windev-helper.storeDetails` | Opens CLI stdout as a JSON document |
| Poll Microsoft Store Submission | `windev-helper.storePoll` | Waits for completion with cancellation; stopping polling does not delete/cancel the submission |
| Embed Sparse Package Identity | `windev-helper.embedIdentity` | Modifies a selected executable or side-by-side manifest using a sparse package manifest; requires confirmation and subsequent re-signing/rebuild |

---

### WinDev: Create External Catalog

**Command ID:** `windev-helper.createExternalCatalog`

Creates an external catalog for streamlined asset management across applications.

**Uses:** `winapp create-external-catalog` CLI command

---

## Run & Automation Commands

These commands provide packaged app launch and UI automation capabilities. They require winapp CLI v0.3.0 or later; commands added in WinDev Helper 4.2 require winapp CLI v0.6.0 or later.

Packaged-run and UI automation commands are visible/enabled only on Windows and also reject programmatic execution on macOS/Linux. With winapp CLI 0.8+, every UI operation first offers **Host** or **Windows Sandbox**. Cancelling stops the operation; the target is not remembered. Use guest app names/PIDs/selectors for Sandbox, and host identifiers for Host. Older CLIs retain host-only UI behavior.

### Windows Sandbox and WinUI DevTools (winapp CLI 0.8+)

| Command | ID | Behavior |
|---|---|---|
| Run in Windows Sandbox | `windev-helper.runSandbox` | Uses the existing project/output-folder run flow with `--on sandbox`; confirms host builds and guest preparation before proceeding |
| Check Windows Sandbox Status | `windev-helper.sandboxStatus` | Displays `target snapshot sandbox --json`, including host prerequisites, without starting or changing the guest |
| DevTools: Inspect Live WinUI Tree (Experimental) | `windev-helper.devToolsInspect` | Select a desktop and app PID/qualified selector to inspect a DevTools-enabled WinUI app; no automatic injection |
| DevTools: Search Live WinUI and Reactor Trees (Experimental) | `windev-helper.devToolsSearch` | Requires **0.9+**. Search by text, type, name, source file, or Reactor component. Optionally enter comma-separated properties such as `Text,Foreground,Background` |
| DevTools: Look Up Element Source (Experimental) | `windev-helper.devToolsSource` | Select a desktop, app, and element; displays the CLI's source-match report in the output channel |

These commands require Windows and a detectable winapp CLI 0.8+; they do not enable Windows features, install MCP servers, restart Windows, or silently fall back to host execution. A status report with no running guest does not mean all prerequisites passed: read the checks. See [Sandbox and DevTools](winapp-cli.md#windows-sandbox-and-devtools-v080) for prerequisites and limitations.

### WinDev: Run as Packaged App

**Command ID:** `windev-helper.runPackagedApp`

Launches an application as a packaged app from a build output folder, or builds and launches the active `.csproj` through v0.6.0 project mode. Project mode prompts for configuration, architecture, whether to build before launch, and (with winapp CLI v0.7.0+) whether to run the Native AOT project configuration. Folder mode retains the existing loose-layout flow. Both modes prompt for:

1. Build output folder containing your compiled app
2. Run mode: normal, detached, or with debug output
3. Whether to unregister the package on exit
4. Whether to resolve symbols when using debug output
5. Optional application arguments when supported by the installed CLI

On winapp CLI v0.5.0+, debug-output mode automatically triages WinUI stowed exceptions after a crash. Symbol resolution is only offered in this mode so `--symbols` is never passed alone.

On winapp CLI 0.8+, project mode also prompts for experimental DevTools mode (automatic/off/on/headless). Both modes offer checkout-specific identity. Auto omits `--devtools` and follows CLI defaults; choosing a new explicit mode never sends an unsupported flag to an older CLI. Sandbox runs omit the debug-output choice, since guest unpackaged apps do not support it.

**Uses:** `winapp run` CLI command

---

### WinDev: Unregister Dev Package

**Command ID:** `windev-helper.unregisterPackage`

Removes a sideloaded dev package registered by `winapp run`. Runs in the context of the current project. Prompts for an optional package name (leave empty to let the CLI discover it).

**Uses:** `winapp unregister` CLI command

---

### WinDev: Add App Execution Alias

**Command ID:** `windev-helper.manifestAddAlias`

Adds a `uap5:AppExecutionAlias` to the manifest so a packaged app can be launched by name from the command line.

**Usage:**

1. Enter the alias name (e.g., "myapp")
2. The manifest is automatically discovered from the current project
3. The alias is added to the manifest

**Uses:** `winapp manifest add-alias` CLI command (v0.3.0+)

---

### WinDev: Create Sparse MSIX Package

**Command ID:** `windev-helper.createSparsePackage`

Creates an identity-only MSIX package from an `AllowExternalContent` app manifest. Prompts for the sparse manifest, output `.msix` location, and (on winapp 0.9+) an optional one-run version override.

**Uses:** `winapp package <appxmanifest.xml>` with winapp CLI v0.6.x; `winapp pack <appxmanifest.xml>` with winapp CLI v0.7.0+

---

### WinDev: Sign with Azure Trusted Signing

**Command ID:** `windev-helper.azureSignPackage`

Signs an `.exe`, `.msix`, or `.msixbundle` using Azure Trusted Signing. Use either a prepared `metadata.json` file or specify the subscription, resource group, signing account, and certificate profile. Azure authentication must already be available to the CLI.

**Uses:** `winapp az-sign` CLI command (v0.6.0+)

---

### WinDev: Find WinUI Controls & Samples

**Command ID:** `windev-helper.findUi`

Searches working control samples in the WinUI 3 Gallery, Windows Community Toolkit, Reactor Gallery, or built-in offline patterns. Results are shown in the WinUI Packaging output channel.

**Uses:** `winapp find-ui` CLI command (v0.6.0+)

---

### WinDev: Search WinUI Samples and Microsoft Learn

**Command ID:** `windev-helper.ask`

Enter a Windows development question to search WinUI samples and Microsoft Learn. This is a search, not a generated answer. Submitting sends the question to the public Microsoft Learn service. Do not enter sensitive information. To search without sending a question to Learn, use **Find WinUI Controls & Samples** instead.

The WinUI Packaging output channel shows sample matches, documentation links, and any partial-search warnings.

**Uses:** `winapp ask` (v0.9.0+)

---

### WinDev: Find Windows APIs

**Command ID:** `windev-helper.findApi`

Searches and inspects Windows/WinRT API metadata using winapp CLI v0.7.0+. The command can:

- Search APIs by keyword
- List type members
- Validate property names on a type
- List enum values
- Show metadata packages and index statistics
- Refresh the API index

Results are shown in the WinUI Packaging output channel.

**Uses:** `winapp find-api` CLI command (v0.7.0+)

---

### WinDev: UI: List Windows

**Command ID:** `windev-helper.uiListWindows`

Lists visible top-level windows. Optionally filter by app name. On winapp CLI v0.4.0+, you can also include hidden/untitled zero-size windows (`--show-hidden`). Results appear in the WinUI Packaging output channel.

**Uses:** `winapp ui list-windows` CLI command

---

### WinDev: UI: Inspect App

**Command ID:** `windev-helper.uiInspect`

Walks the full UI Automation tree of a running app. Prompts for the app name.

**Uses:** `winapp ui inspect` CLI command

---

### WinDev: UI: Take Screenshot

**Command ID:** `windev-helper.uiScreenshot`

Captures a screenshot of an app window. Prompts for the app name and output file location. If winapp reports an entirely black PNG, the file is kept and a warning is shown. The extension does not retry with desktop capture.

**Uses:** `winapp ui screenshot` CLI command

---

### WinDev: UI: Hover Element

**Command ID:** `windev-helper.uiHover`

Triggers hover behavior for a UI element (tooltip/flyout/visual state changes). Prompts for selector, target app (required on 0.9+), and optional dwell time.

**Uses:** `winapp ui hover` CLI command (v0.4.0+)

---

### WinDev: UI: Send Keys

**Command ID:** `windev-helper.uiSendKeys`

Sends text, named keys, or key chords to a running app or selected UI element. Prompts for an app, optional target selector, and keyboard transport. `send-input` is recommended for WinUI controls; system-level key combinations require an explicit opt-in and are only available with that transport.

On winapp 0.9+, specify a process name, window title, or PID. Punctuation chords such as `ctrl+plus` and `alt+shift+minus` are supported.

**Uses:** `winapp ui send-keys` CLI command (v0.5.0+)

---

### WinDev: UI: Invoke/Click Element

**Command ID:** `windev-helper.uiClick`

Clicks a UI element identified by semantic selector or text. On winapp 0.9+, enter the target app and select any combination of Ctrl, Shift, and Alt. Press Enter with nothing selected for a plain click.

**Uses:** `winapp ui click` CLI command (v0.5.0+)

---

### WinDev: UI: Set Element Value

**Command ID:** `windev-helper.uiSetValue`

Sets an editable control's value through UI Automation. On winapp 0.9+, specify the target app. An empty value clears the control. For rich text controls that do not expose a writable value pattern, use **WinDev: UI: Send Keys** with the `send-input` transport.

**Uses:** `winapp ui set-value` CLI command (v0.5.0+)

---

### WinDev: UI: Record App Interaction

**Command ID:** `windev-helper.uiRecord`

Records a running app for a selected duration and saves the result as an H.264 MP4 file.

On winapp 0.9+, press Enter with no options selected for silent video with automatic padding for menus and flyouts. Optionally record the host app and its child processes' audio or **all sound in the selected Sandbox**. Fixed padding is in pixels per side (0 crops to the window). The background accepts `#RRGGBB`.

**Uses:** `winapp ui record` CLI command (v0.5.0+)

---

### WinUI: Generate App Manifest

**Command ID:** `windev-helper.generateManifest`

Generates an AppxManifest.xml file for your project.

**Uses:** `winapp manifest generate` CLI command

---

### WinUI: Open App Manifest

**Command ID:** `windev-helper.openManifest`

Opens the Package.appxmanifest file in the editor.

---

## Package Management Commands

### WinUI: Restore Packages

**Command ID:** `windev-helper.restorePackages`

Restores NuGet packages for the project.

**Uses:** `dotnet restore <project.csproj>` for .NET projects. Workspaces configured with `winapp.yaml` continue to use `winapp restore`.

Modern .NET projects do not require a `winapp.yaml` file. Their Windows App SDK and NuGet dependencies are declared in the project file.

**Equivalent CLI:**

```bash
dotnet restore MyApp.csproj
```

---

### WinUI: Update Packages

**Command ID:** `windev-helper.updatePackages`

Updates NuGet packages to their latest versions.

**Uses:** `winapp update` CLI command

---

## Configuration Commands

### WinUI: Select Build Configuration

**Command ID:** `windev-helper.selectBuildConfiguration`

Shows a quick pick to select between Debug and Release configurations.

---

### WinUI: Select Target Platform

**Command ID:** `windev-helper.selectPlatform`

Shows a quick pick to select between x86, x64, and ARM64 platforms.

---

## Setup Commands

### WinUI: Install WinUI Templates

**Command ID:** `windev-helper.installTemplates`

Installs the WinUI project and item templates from NuGet.

**Equivalent CLI:**

```bash
dotnet new install VijayAnand.WinUITemplates
```

---

### WinUI: Initialize Project with Windows SDK

**Command ID:** `windev-helper.initializeProject`

Initializes a project with Windows SDK and App SDK references.

**Uses:** `winapp init` CLI command

Notes:

1. The extension runs `init` with non-interactive defaults for reliable command execution.
2. On winapp CLI v0.4.0+, non-interactive mode requires an explicit base directory; the extension now supplies it automatically.

---

### WinUI: Check WinApp CLI Installation

**Command ID:** `windev-helper.checkWinAppCli`

Verifies that the Windows App Development CLI is installed and accessible.

---

## Context Menu Commands

The following commands are available in the Explorer context menu when right-clicking on folders:

| Command | Menu Location |
|---------|---------------|
| Add New Page | Explorer context menu (folders) |
| Add New User Control | Explorer context menu (folders) |
| Add New Window | Explorer context menu (folders) |

## Command Palette Filtering

Commands that require an active WinUI project are only shown in the Command Palette when a WinUI project is detected in the workspace:

- Build Project
- Rebuild Project
- Clean Project
- Debug Project
- Run Without Debugging
- Create MSIX Package
