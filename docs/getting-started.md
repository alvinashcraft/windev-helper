# Getting Started with WinDev Helper

This guide will walk you through setting up your development environment and creating your first WinUI 3 application using VS Code.

## Prerequisites

Before you begin, ensure you have the following installed:

### 1. .NET 10 SDK or later

Install the latest servicing update for the [.NET 10 LTS SDK](https://dotnet.microsoft.com/download) or a newer stable SDK. The minimum is 10.0.100. This development tool requirement does not change your project's target framework.

Verify installation:

```bash
dotnet --list-sdks
```

### 2. Visual Studio Code

Download VS Code from [code.visualstudio.com](https://code.visualstudio.com).

### 3. Recommended VS Code Extensions

Install the following extensions:

- **C#** (`ms-dotnettools.csharp`) — recommended for C# language tooling and debugging (open source, MIT)
- **C# Dev Kit** (`ms-dotnettools.csdevkit`) — recommended; enables Solution Explorer integration. Proprietary; install only if your usage qualifies under [its license](https://aka.ms/vs/csdevkit/license).
- **WinDev Helper** (`windev-helper.windev-helper`)

### 4. Windows App Development CLI

Install the winapp CLI:

```bash
winget install Microsoft.WinAppCli
```

Or download from [github.com/microsoft/WinAppCli](https://github.com/microsoft/WinAppCli).

### 5. WinUI Templates

Install the WinUI project templates:

```bash
dotnet new install VijayAnand.WinUITemplates
```

## Creating Your First WinUI App

### Option 1: Using the Command Palette

1. Open VS Code
2. Press `Ctrl+Shift+P` to open the Command Palette
3. Type "WinUI: Create WinUI Project" and select it
4. Enter your project name (e.g., "HelloWinUI")
5. Choose whether to include MVVM support
6. Select the folder where you want to create the project
7. The project will be created and opened in VS Code

### Option 2: Using the Terminal

```bash
# Create a new directory and navigate to it
mkdir HelloWinUI
cd HelloWinUI

# Create a new WinUI project
dotnet new winui -n HelloWinUI

# Open in VS Code
code .
```

## Understanding the Project Structure

After creating your project, you'll see the following structure:

```
HelloWinUI/
├── Assets/                          # App icons and images
│   ├── LockScreenLogo.scale-200.png
│   ├── SplashScreen.scale-200.png
│   ├── Square150x150Logo.scale-200.png
│   ├── Square44x44Logo.scale-200.png
│   ├── Square44x44Logo.targetsize-24_altform-unplated.png
│   ├── StoreLogo.png
│   └── Wide310x150Logo.scale-200.png
├── Properties/
│   └── launchSettings.json
├── App.xaml                         # Application XAML
├── App.xaml.cs                      # Application code-behind
├── MainWindow.xaml                  # Main window XAML
├── MainWindow.xaml.cs               # Main window code-behind
├── Package.appxmanifest             # App manifest
├── app.manifest                     # Win32 manifest
└── HelloWinUI.csproj                # Project file
```

### Key Files

- **HelloWinUI.csproj**: The project file containing build settings and package references
- **App.xaml/App.xaml.cs**: Application entry point and global resources
- **MainWindow.xaml/MainWindow.xaml.cs**: Your main application window
- **Package.appxmanifest**: App identity, capabilities, and visual assets

## Building the Project

### Using Keyboard Shortcut

Press `Ctrl+Shift+B` to build the project.

### Using the Command Palette

1. Press `Ctrl+Shift+P`
2. Type "WinUI: Build Project" and select it

### Using the Terminal

```bash
dotnet build
```

## Designing XAML

Open any `.xaml` file to use the visual XAML Designer. The designer provides a searchable toolbox, drag-and-drop into layout containers, selection and resizing, Canvas movement, grid snapping, zoom, and an embedded property grid. Visual changes update the XAML text document and participate in VS Code undo/redo.

Use **WinDev: Open XAML as Text** or the `</>` toolbar button to switch to source. Press `Ctrl+Shift+V` to reopen the current XAML file in the designer.

The editable HTML/CSS canvas works on Windows, macOS, and Linux. On Windows, choose **Preview** in the toolbar to verify the current XAML with the native WinUI renderer. See the [XAML Designer guide](xaml-designer.md) for layout behavior, event generation, settings, and limitations.

## Running and Debugging

### Start Debugging (F5)

1. Press `F5` to start debugging
2. The project will build and launch with the debugger attached
3. You can set breakpoints, inspect variables, and step through code

### Run Without Debugging (Ctrl+F5)

1. Press `Ctrl+F5` to run without the debugger
2. The app will launch but breakpoints won't be hit

### Using the Command Palette

1. Press `Ctrl+Shift+P`
2. Type "WinUI: Debug Project" or "WinUI: Run Without Debugging"

## Changing Build Configuration

You can switch between Debug and Release configurations:

### Using the Status Bar

1. Click on the "Debug" or "Release" indicator in the status bar
2. Select the desired configuration

### Using the Command Palette

1. Press `Ctrl+Shift+P`
2. Type "WinUI: Select Build Configuration"
3. Choose Debug or Release

## Changing Target Platform

Switch between x86, x64, and ARM64:

### Using the Status Bar

1. Click on the platform indicator (e.g., "x64") in the status bar
2. Select the desired platform

### Using the Command Palette

1. Press `Ctrl+Shift+P`
2. Type "WinUI: Select Target Platform"
3. Choose x86, x64, or ARM64

## Adding New Items

### Adding a New Page

1. Right-click on a folder in the Explorer
2. Select "WinUI: Add New Page"
3. Enter the page name (e.g., "SettingsPage")

Or use the Command Palette:

1. Press `Ctrl+Shift+P`
2. Type "WinUI: Add New Page"

### Adding a New Window

1. Right-click on a folder in the Explorer
2. Select "WinUI: Add New Window"
3. Enter the window name

### Adding a New User Control

1. Right-click on a folder in the Explorer
2. Select "WinUI: Add New User Control"
3. Enter the control name

## Next Steps

Now that you have your first WinUI app running, you can:

1. [Learn about debugging](debugging.md) - Set breakpoints and inspect your app
2. [Create MSIX packages](packaging.md) - Package your app for distribution
3. [Explore templates](templates.md) - Learn about available project and item templates
4. [Configure the extension](configuration.md) - Customize the extension settings

## Troubleshooting

### Common Issues

**Build fails with missing SDK**

Ensure you have the correct .NET SDK version installed:

```bash
dotnet --list-sdks
```

**App won't start**

Try cleaning and rebuilding:

```bash
dotnet clean
dotnet build
```

**Templates not found**

Reinstall the WinUI templates:

```bash
dotnet new uninstall VijayAnand.WinUITemplates
dotnet new install VijayAnand.WinUITemplates
```

### Getting Help

- Check the [VS Code Output panel](debugging.md#output-channels) for error messages
- Review the [Known Issues](../README.md#known-issues) section
- Open an issue on [GitHub](https://github.com/windev-helper/windev-helper/issues)
