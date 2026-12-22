# MSIX Packaging Guide

This guide covers creating, signing, and deploying MSIX packages for WinUI applications.

## Overview

MSIX is the modern Windows app package format that provides:

- Clean installation and uninstallation
- Automatic updates
- App identity for Windows APIs
- Microsoft Store distribution
- Enterprise deployment support

## Prerequisites

- Windows App Development CLI (winapp)
- A code signing certificate (for distribution)
- Windows 10 version 1809 or later

---

## Creating MSIX Packages

### Using VS Code Commands

1. Build your project in Release mode
2. Open Command Palette (`Ctrl+Shift+P`)
3. Run **WinDev: Create MSIX Package** and choose project or layout mode
4. Select the output location
5. With winapp 0.9+, optionally enter `Major.Minor.Build.Revision` (each part 0-65535). Leave it blank for the manifest version or press Escape to cancel.
6. Complete the build or folder prompts and optionally sign the package

The version applies to this invocation only, including every slice of a bundle. **WinDev: Create Sparse MSIX Package** offers the same override. Neither command changes the source manifest.

### Using the CLI

```bash
# Build and publish
dotnet publish -c Release -r win-x64

# Create MSIX package
winapp package ./bin/x64/Release/publish --output ./dist/MyApp.msix --manifest ./Package.appxmanifest
```

### Publishing Options

```bash
# Self-contained deployment
dotnet publish -c Release -r win-x64 --self-contained true

# Framework-dependent deployment
dotnet publish -c Release -r win-x64 --self-contained false

# Trimmed deployment (smaller size)
dotnet publish -c Release -r win-x64 --self-contained true -p:PublishTrimmed=true
```

---

## App Manifest

The `Package.appxmanifest` file defines your app's identity and capabilities.

### Key Elements

```xml
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap rescap">

  <!-- App Identity - Must match your certificate -->
  <Identity
    Name="MyCompany.MyApp"
    Publisher="CN=MyCompany"
    Version="1.0.0.0" />

  <!-- Display Properties -->
  <Properties>
    <DisplayName>My App</DisplayName>
    <PublisherDisplayName>My Company</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
  </Properties>

  <!-- Target Windows Versions -->
  <Dependencies>
    <TargetDeviceFamily 
      Name="Windows.Desktop" 
      MinVersion="10.0.17763.0" 
      MaxVersionTested="10.0.22621.0" />
  </Dependencies>

  <!-- App Entry Point -->
  <Applications>
    <Application 
      Id="App"
      Executable="MyApp.exe"
      EntryPoint="$targetentrypoint$">
      <uap:VisualElements
        DisplayName="My App"
        Description="My awesome WinUI app"
        BackgroundColor="transparent"
        Square150x150Logo="Assets\Square150x150Logo.png"
        Square44x44Logo="Assets\Square44x44Logo.png">
        <uap:DefaultTile Wide310x150Logo="Assets\Wide310x150Logo.png" />
        <uap:SplashScreen Image="Assets\SplashScreen.png" />
      </uap:VisualElements>
    </Application>
  </Applications>

  <!-- App Capabilities -->
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
```

### Common Capabilities

| Capability | Description |
|------------|-------------|
| `internetClient` | Internet access (outbound) |
| `privateNetworkClientServer` | Local network access |
| `documentsLibrary` | Documents folder access |
| `picturesLibrary` | Pictures folder access |
| `runFullTrust` | Full trust (desktop apps) |

### Generating a Manifest

```bash
# Generate a new manifest
winapp manifest generate

# Validate an existing manifest
winapp manifest validate ./Package.appxmanifest
```

**VS Code command:** WinUI: Generate App Manifest

---

## Code Signing

### Why Sign?

- Required for Windows SmartScreen trust
- Required for Microsoft Store submission
- Required for enterprise deployment
- Provides authenticity verification

### Certificate Types

| Type | Use Case |
|------|----------|
| Self-signed | Development and testing |
| Trusted CA | Production distribution |
| EV Code Signing | Highest trust, required for kernel drivers |

### Generating a Development Certificate

**Using VS Code:**

1. Run **WinUI: Generate Development Certificate**
2. Enter subject name (e.g., `CN=MyDevelopment`)
3. Choose output location
4. Enter a password

**Using CLI:**

```bash
winapp cert generate -n "CN=MyDevelopment" -o ./certs/dev.pfx -p MyPassword123
```

### Installing a Certificate

For local testing, install the certificate:

**Using VS Code:**

1. Run **WinUI: Install Certificate**
2. Select the certificate file

**Using CLI:**

```bash
winapp cert install ./certs/dev.pfx
```

**Manual installation:**

1. Double-click the .pfx file
2. Select "Local Machine"
3. Install to "Trusted People" store

### Signing a Package

**Using VS Code:**

1. Run **WinUI: Sign Package**
2. Select the MSIX file
3. Select the certificate
4. Enter the password

**Using CLI:**

```bash
winapp sign -i ./dist/MyApp.msix -c ./certs/dev.pfx -p MyPassword123 -t http://timestamp.digicert.com
```

### Timestamp Servers

Always use a timestamp server for production:

| Provider | URL |
|----------|-----|
| DigiCert | `http://timestamp.digicert.com` |
| Sectigo | `http://timestamp.sectigo.com` |
| GlobalSign | `http://timestamp.globalsign.com` |

---

## MSIX Bundle

For multi-architecture distribution, create a bundle:

```bash
# winapp v0.3.2+: pass one input folder per architecture to produce a bundle
winapp package ./publish-x64 ./publish-arm64 --output ./dist/MyApp.msixbundle
```

In VS Code, run **WinDev: Create MSIX Package** and choose a `.msixbundle`
output file. You'll be prompted to select one build-output folder per
architecture, which are bundled together automatically.

On older CLI versions you can still bundle pre-built packages manually:

```bash
# Create architecture-specific packages
winapp package -i ./publish-x64 -o ./packages/MyApp_x64.msix
winapp package -i ./publish-arm64 -o ./packages/MyApp_arm64.msix

# Bundle them (using makeappx)
winapp tool makeappx bundle /d ./packages /p ./dist/MyApp.msixbundle
```

---

## Installation and Deployment

### Sideloading

1. Enable Developer Mode or sideloading in Windows Settings
2. Install the certificate to Trusted People
3. Double-click the MSIX package
4. Click Install

### PowerShell Installation

```powershell
# Install for current user
Add-AppPackage -Path .\MyApp.msix

# Install for all users (requires elevation)
Add-AppPackage -Path .\MyApp.msix -ForceApplicationShutdown

# Update existing installation
Add-AppPackage -Path .\MyApp.msix -Update
```

### App Installer

Create an `.appinstaller` file for auto-updates:

```xml
<?xml version="1.0" encoding="utf-8"?>
<AppInstaller
  Uri="https://myserver.com/MyApp.appinstaller"
  Version="1.0.0.0"
  xmlns="http://schemas.microsoft.com/appx/appinstaller/2018">
  
  <MainPackage
    Name="MyCompany.MyApp"
    Version="1.0.0.0"
    Publisher="CN=MyCompany"
    Uri="https://myserver.com/MyApp.msix"
    ProcessorArchitecture="x64" />
    
  <UpdateSettings>
    <OnLaunch HoursBetweenUpdateChecks="0" />
  </UpdateSettings>
</AppInstaller>
```

### Microsoft Store

The WinDev Helper extension provides integrated Microsoft Store publishing via the `winapp store` subcommand (v0.2.0+).

#### Prerequisites

1. Create a [Partner Center](https://partner.microsoft.com/dashboard) account
2. Reserve your app name in Partner Center
3. Create an Azure AD application for API access
4. Note your Tenant ID, Seller ID, Client ID, and Client Secret

#### Configure Credentials

**Using VS Code:**

Run **WinDev: Configure Microsoft Store Credentials** and choose client-secret, certificate-file, or certificate-thumbprint authentication. Secrets/passwords are masked in prompts and CLI command logs; they are not stored in workspace settings.

**Using CLI:**

```bash
winapp store reconfigure --tenantId <tenant-id> --sellerId <seller-id> --clientId <client-id> --clientSecret <secret>
```

#### Initialize Project for Store

Run **WinDev: Initialize Project for Microsoft Store**. This intentionally starts an interactive task terminal because the CLI prompts you to select the Partner Center app. Check the task result before continuing.

```bash
winapp store init ./my-app
```

This associates your project with a Store app and sets up the required identity.

#### Package for Store

Run **WinDev: Package for Microsoft Store**, select one or more architectures, and choose the output directory.

```bash
winapp store package ./my-app --arch x64,arm64
```

#### Publish to Store

**Using VS Code:**

1. Run **WinDev: Publish to Microsoft Store**
2. Optionally enter an App ID (if not previously initialized)
3. Choose a project build or a directory containing only the packages you want to submit, then select production or a package flight (enter its ID)
4. Choose release type:
   - **Full release** - 100% rollout
   - **Gradual rollout** - Specify percentage
   - **Draft only** - Don't commit submission
5. Leave package handling at **Use Store CLI default** unless the new packages should replace every existing package in this submission.
6. Confirm the app, package directory/project, destination, release mode, and any removal warning.

With [Microsoft Store Developer CLI v0.4.5](https://github.com/microsoft/msstore-cli/releases/tag/v0.4.5), the default removes superseded packages when incoming versions and device/OS coverage allow it. It keeps existing packages when targets are unknown or still needed. **Replace all existing packages** bypasses that protection, including for device families not covered by the upload. Use **Draft only** to review the resulting package set before committing. Only replace-all requires v0.4.5+: check the wrapped CLI with `winapp store -- --version`, not `msstore --version`.

Cancelling the App ID prompt stops the command; submitting an empty value continues without an explicit App ID. Gradual rollout requires a whole percentage from 1 to 100.

A successful command does not imply that the app is already available in the Store. Draft submissions are reported as drafts; committed submissions are reported as sent to the Store, with submission status used to track certification and availability. Failures are shown as errors, not successful publication notifications.

**Using CLI:**

```bash
# Full release
winapp store publish ./my-app

# Gradual rollout (10% of users)
winapp store publish ./my-app --packageRolloutPercentage 10

# Draft only
winapp store publish ./my-app --noCommit

# Publish to a flight
winapp store publish ./my-app --flightId <flight-id>
```

#### Check Submission Status

**Using VS Code:**

Run **WinDev: Check Store Submission Status** and enter the Product ID.

Use **WinDev: View Microsoft Store App or Submission Details** for JSON metadata, or **WinDev: Poll Microsoft Store Submission** to wait for a final status. Cancelling polling stops local polling, not the submission.

Store CLI human-readable output may be written to either stream; app-list tables moved to stderr in v0.4.3. The extension displays both streams for app lists and status without treating stderr alone as a failure. A nonzero exit code is a failure. Machine-readable CLI stdout remains separate from stderr for JSON consumers.

Microsoft Store CLI v0.4.4 does not change the command contracts used above; its SSRF fix applies to listing-image downloads. WinDev Helper calls it through `winapp store`, which is responsible for acquiring the Store CLI. WinApp CLI v0.7.1 downloads and verifies the latest Store CLI when no cached copy exists, but does not refresh a copy that is already present. The extension does not pin or independently update `msstore`; see [WinApp CLI Store compatibility](winapp-cli.md#microsoft-store-commands-v020).

**Using CLI:**

```bash
winapp store submission status <product-id>
```

#### List Your Store Apps

```bash
winapp store apps list
```

---

## Troubleshooting

### Package Installation Fails

**Error:** "This app package's publisher certificate could not be verified"

**Solution:** Install the signing certificate to Trusted People store

---

**Error:** "Windows cannot install package because this package depends on a framework"

**Solution:** Install the required dependencies:

```powershell
# Install Windows App SDK runtime
Add-AppPackage -Path Microsoft.WindowsAppRuntime.xxx.msix
```

---

**Error:** "Package was not found"

**Solution:** Check the package identity in the manifest matches your certificate

---

### Signing Fails

**Error:** "SignTool Error: No certificates were found"

**Solution:**

1. Verify the certificate path
2. Check the password is correct
3. Ensure the certificate is not expired

---

### App Doesn't Start After Install

**Solutions:**

1. Check Windows Event Viewer for errors
2. Verify all dependencies are included
3. Check the entry point in the manifest
4. Ensure the executable name matches

---

## Best Practices

### Version Numbering

Use semantic versioning: `Major.Minor.Build.Revision`

```xml
<Identity Version="1.2.3.0" ... />
```

### Asset Requirements

Provide all required logo sizes:

- Square44x44Logo
- Square150x150Logo
- Wide310x150Logo
- SplashScreen
- StoreLogo

### Testing

1. Test installation on a clean machine
2. Test updates from previous versions
3. Verify all features work in the packaged app
4. Test uninstallation is clean

---

## Resources

- [MSIX Documentation](https://learn.microsoft.com/windows/msix/)
- [App Installer Documentation](https://learn.microsoft.com/windows/msix/app-installer/)
- [Package Signing](https://learn.microsoft.com/windows/msix/package/sign-app-package-using-signtool)
- [Microsoft Store Submission](https://learn.microsoft.com/windows/apps/publish/)
- [Microsoft Store Developer CLI](https://learn.microsoft.com/windows/apps/publish/msstore-dev-cli/commands)
