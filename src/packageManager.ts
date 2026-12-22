// WinDev Helper - Package Manager
// Copyright (c) WinDev Helper Contributors. All rights reserved.
// Licensed under the MIT License.

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import {
    AzureSignOptions, CertificateOptions, ClickModifier, DevToolsMode, ExecutionTarget, FindApiOptions,
    FindUiOptions, RecordingOptions, SignOptions, StoreConfigureOptions, validatePackageVersion, WinAppCli
} from './winAppCli';
import { CONFIG, OUTPUT_CHANNELS, DEFAULTS } from './constants';

/**
 * Manages MSIX packaging, signing, and NuGet operations
 */
export class PackageManager {
    private readonly winAppCli: WinAppCli;
    private readonly outputChannel: vscode.OutputChannel;

    constructor(winAppCli: WinAppCli) {
        this.winAppCli = winAppCli;
        this.outputChannel = vscode.window.createOutputChannel(OUTPUT_CHANNELS.PACKAGING);
    }

    /**
     * Restores NuGet packages
     */
    public async restorePackages(projectUri?: vscode.Uri): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Restoring NuGet packages...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.restore(projectUri?.fsPath);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to restore packages: ${error}`);
            }
        });
    }

    /**
     * Updates NuGet packages to latest versions
     */
    public async updatePackages(projectUri?: vscode.Uri): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Updating NuGet packages...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.update(projectUri
                    ? (projectUri.fsPath.toLowerCase().endsWith('.csproj') ? path.dirname(projectUri.fsPath) : projectUri.fsPath)
                    : undefined);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to update packages: ${error}`);
            }
        });
    }

    private async promptPackageVersion(): Promise<string | undefined> {
        if (!await this.winAppCli.supportsVersion(0, 9)) { return ''; }
        return vscode.window.showInputBox({
            title: 'MSIX Package Version',
            prompt: 'Override the version for this package only, or leave blank to use the manifest version',
            placeHolder: '1.2.3.4',
            ignoreFocusOut: true,
            validateInput: validatePackageVersion
        });
    }

    /**
     * Creates an MSIX package from the project
     */
    public async createMsixPackage(projectUri?: vscode.Uri): Promise<void> {
        if (!projectUri) {
            vscode.window.showErrorMessage('No project selected.');
            return;
        }

        const projectDir = path.dirname(projectUri.fsPath);
        const supportsProjectPack = await this.winAppCli.supportsV070Features();
        type PackageModePick = vscode.QuickPickItem & { mode: 'project' | 'layout' };
        const packageMode = supportsProjectPack
            ? await vscode.window.showQuickPick<PackageModePick>([
                {
                    label: 'Package current project',
                    description: 'Build and package the active .csproj using winapp pack project mode',
                    mode: 'project'
                },
                {
                    label: 'Package build output folder',
                    description: 'Package an existing layout folder or bundle multiple architecture folders',
                    mode: 'layout'
                }
            ], {
                title: 'MSIX Package Source',
                placeHolder: 'Choose what winapp should package'
            })
            : { mode: 'layout' as const };
        if (!packageMode) { return; }

        // Ask for output path
        const outputUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(projectDir, 'AppPackages', 'Package.msix')),
            filters: {
                'MSIX Package': ['msix'],
                'MSIX Bundle': ['msixbundle']
            },
            title: 'Save MSIX Package'
        });

        if (!outputUri) {
            return;
        }

        const version = await this.promptPackageVersion();
        if (version === undefined) { return; }

        if (packageMode.mode === 'project') {
            const config = vscode.workspace.getConfiguration(CONFIG.SECTION);
            const defaultConfiguration = config.get<string>(CONFIG.DEFAULT_CONFIGURATION, DEFAULTS.CONFIGURATION);
            type ConfigurationPick = vscode.QuickPickItem & { value: 'Debug' | 'Release' };
            const configurationItems: ConfigurationPick[] = [
                { label: 'Release', value: 'Release' },
                { label: 'Debug', value: 'Debug' }
            ];
            configurationItems.sort((left, right) => Number(right.value === defaultConfiguration) - Number(left.value === defaultConfiguration));
            const configurationChoice = await vscode.window.showQuickPick<ConfigurationPick>(configurationItems, {
                title: 'Package Build Configuration',
                placeHolder: `Select configuration (configured default listed first: ${defaultConfiguration})`
            });
            if (!configurationChoice) { return; }

            const defaultPlatform = config.get<string>(CONFIG.DEFAULT_PLATFORM, DEFAULTS.PLATFORM);
            const defaultArchitecture = defaultPlatform === 'ARM64' ? 'arm64' : defaultPlatform;
            type ArchitecturePick = vscode.QuickPickItem & { value: 'x86' | 'x64' | 'arm64' };
            const architectureItems: ArchitecturePick[] = [
                { label: 'x86', value: 'x86' },
                { label: 'x64', value: 'x64' },
                { label: 'arm64', value: 'arm64' }
            ];
            architectureItems.sort((left, right) => Number(right.value === defaultArchitecture) - Number(left.value === defaultArchitecture));
            const architectureChoice = await vscode.window.showQuickPick<ArchitecturePick>(architectureItems, {
                title: 'Package Architecture',
                placeHolder: `Select architecture (configured default listed first: ${defaultPlatform})`
            });
            if (!architectureChoice) { return; }

            const buildChoice = await vscode.window.showQuickPick(['Build and package', 'Package existing output'], {
                title: 'Project Package Build Step',
                placeHolder: 'Build the project before packaging?'
            });
            if (!buildChoice) { return; }

            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Creating MSIX package...',
                cancellable: false
            }, async () => {
                try {
                    await this.winAppCli.package({
                        inputPaths: [projectUri.fsPath],
                        outputPath: outputUri.fsPath,
                        version,
                        configuration: configurationChoice.value,
                        architecture: architectureChoice.value,
                        noBuild: buildChoice === 'Package existing output'
                    });

                    const action = await vscode.window.showInformationMessage(
                        'MSIX package created successfully.',
                        'Open Location',
                        'Sign Package'
                    );

                    if (action === 'Open Location') {
                        vscode.commands.executeCommand('revealFileInOS', outputUri);
                    } else if (action === 'Sign Package') {
                        await this.signPackage(outputUri.fsPath);
                    }
                } catch (error) {
                    vscode.window.showErrorMessage(`Failed to create MSIX package: ${error}`);
                }
            });
            return;
        }

        // Supplying multiple input folders (one per architecture) produces an
        // MSIX bundle. Prompt for them when the user chose a .msixbundle output;
        // otherwise package the single project directory.
        let inputDirs: string[] = [projectDir];
        if (outputUri.fsPath.toLowerCase().endsWith('.msixbundle')) {
            const folderUris = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: true,
                defaultUri: vscode.Uri.file(projectDir),
                title: 'Select build-output folders to bundle (one per architecture)'
            });
            if (!folderUris || folderUris.length === 0) {
                return;
            }
            inputDirs = folderUris.map(u => u.fsPath);
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Creating MSIX package...',
            cancellable: false
        }, async () => {
            try {
                // First, publish the project
                this.outputChannel.appendLine('Publishing project...');
                this.outputChannel.show();

                // Look for the manifest. When bundling, the user's selection order
                // is not guaranteed, so scan all input folders and use the first
                // that actually contains a manifest (falling back to the first folder).
                let manifestPath: string | undefined;
                for (const dir of inputDirs) {
                    manifestPath = await this.findManifest(dir);
                    if (manifestPath) {
                        break;
                    }
                }

                await this.winAppCli.package({
                    inputDirs,
                    outputPath: outputUri.fsPath,
                    version,
                    ...(manifestPath && { manifestPath })
                });

                const action = await vscode.window.showInformationMessage(
                    'MSIX package created successfully.',
                    'Open Location',
                    'Sign Package'
                );

                if (action === 'Open Location') {
                    vscode.commands.executeCommand('revealFileInOS', outputUri);
                } else if (action === 'Sign Package') {
                    await this.signPackage(outputUri.fsPath);
                }
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to create MSIX package: ${error}`);
            }
        });
    }

    /**
     * Creates a sparse identity-only MSIX package from an app manifest
     * (winapp CLI v0.6.0+).
     */
    public async createSparsePackage(projectUri?: vscode.Uri): Promise<void> {
        if (!await this.ensureWinAppV060Support('Sparse MSIX packaging')) { return; }

        const projectDir = projectUri ? path.dirname(projectUri.fsPath) :
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        const manifestDialogOptions: vscode.OpenDialogOptions = {
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: {
                'App manifest': ['xml', 'appxmanifest']
            },
            title: 'Select sparse package appxmanifest.xml'
        };
        if (projectDir) {
            manifestDialogOptions.defaultUri = vscode.Uri.file(projectDir);
        }
        const manifestUris = await vscode.window.showOpenDialog(manifestDialogOptions);
        if (!manifestUris || manifestUris.length === 0) { return; }

        const manifestUri = manifestUris[0];
        const outputUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(path.join(
                path.dirname(manifestUri.fsPath),
                'AppPackages',
                'SparsePackage.msix'
            )),
            filters: {
                'MSIX Package': ['msix']
            },
            title: 'Save Sparse MSIX Package'
        });
        if (!outputUri) { return; }

        const version = await this.promptPackageVersion();
        if (version === undefined) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Creating sparse MSIX package...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.package({
                    inputPaths: [manifestUri.fsPath],
                    outputPath: outputUri.fsPath,
                    version
                });
                void vscode.window.showInformationMessage('MSIX package created successfully.');
            } catch (error) {
                void vscode.window.showErrorMessage(`Failed to create MSIX package: ${error}`);
            }
        });
    }

    /**
     * Signs an MSIX package
     * @param packagePath - Optional path to the package file
     */
    public async signPackage(packagePath?: string): Promise<void> {
        // Get package path if not provided
        if (!packagePath) {
            const fileUri = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectMany: false,
                filters: {
                    'MSIX/MSIXBUNDLE': ['msix', 'msixbundle'],
                    'Executable': ['exe']
                },
                title: 'Select Package to Sign'
            });

            if (!fileUri || fileUri.length === 0) {
                return;
            }
            packagePath = fileUri[0].fsPath;
        }

        // Get certificate path
        const config = vscode.workspace.getConfiguration(CONFIG.SECTION);
        let certPath = config.get<string>(CONFIG.CERTIFICATE_PATH);

        if (!certPath) {
            const certUri = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectMany: false,
                filters: {
                    'Certificate': ['pfx', 'p12']
                },
                title: 'Select Certificate'
            });

            if (!certUri || certUri.length === 0) {
                return;
            }
            certPath = certUri[0].fsPath;
        }

        // Get password
        const password = await vscode.window.showInputBox({
            prompt: 'Enter certificate password',
            password: true,
            title: 'Certificate Password'
        });

        if (password === undefined) {
            return;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Signing package...',
            cancellable: false
        }, async () => {
            try {
                const options: SignOptions = {
                    inputPath: packagePath,
                    certPath: certPath,
                    password: password,
                    timestampUrl: DEFAULTS.TIMESTAMP_URL
                };

                await this.winAppCli.sign(options);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to sign package: ${error}`);
            }
        });
    }

    /**
     * Sign a package or executable with Azure Trusted Signing (v0.6.0+).
     */
    public async azureSignPackage(): Promise<void> {
        if (!await this.ensureWinAppV060Support('Azure Trusted Signing')) { return; }

        const fileUris = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: {
                'Signable files': ['exe', 'msix', 'msixbundle']
            },
            title: 'Select file to sign with Azure Trusted Signing'
        });
        if (!fileUris || fileUris.length === 0) { return; }

        type SigningConfigurationPick = vscode.QuickPickItem & {
            mode: 'metadata' | 'account';
        };
        const configuration = await vscode.window.showQuickPick<SigningConfigurationPick>([
            {
                label: 'Use metadata file',
                description: 'Use a prepared Azure Trusted Signing metadata.json file',
                mode: 'metadata'
            },
            {
                label: 'Specify signing account',
                description: 'Enter subscription, resource group, account, and certificate profile',
                mode: 'account'
            }
        ], {
            title: 'Azure Trusted Signing Configuration',
            placeHolder: 'Select how to identify the signing profile'
        });
        if (!configuration) { return; }

        let options: AzureSignOptions;
        if (configuration.mode === 'metadata') {
            const metadataUris = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectFolders: false,
                canSelectMany: false,
                filters: {
                    'Trusted Signing metadata': ['json']
                },
                title: 'Select Azure Trusted Signing metadata.json'
            });
            if (!metadataUris || metadataUris.length === 0) { return; }
            options = { metadataFile: metadataUris[0].fsPath };
        } else {
            const subscription = await this.promptRequiredInput('Enter Azure subscription ID', 'Subscription ID');
            if (!subscription) { return; }
            const resourceGroup = await this.promptRequiredInput('Enter Azure resource group name', 'Resource group');
            if (!resourceGroup) { return; }
            const account = await this.promptRequiredInput('Enter Azure Trusted Signing account name', 'Signing account');
            if (!account) { return; }
            const profile = await this.promptRequiredInput('Enter certificate profile name', 'Certificate profile');
            if (!profile) { return; }
            options = { subscription, resourceGroup, account, profile };
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Signing with Azure Trusted Signing...',
            cancellable: false
        }, async () => {
            await this.winAppCli.azureSign(fileUris[0].fsPath, options);
        });
    }

    /**
     * Generates a development certificate
     * @returns Promise that resolves when certificate generation is complete
     */
    public async generateCertificate(): Promise<void> {
        // Get subject name
        const subjectName = await vscode.window.showInputBox({
            prompt: 'Enter certificate subject name (e.g., CN=MyCompany)',
            value: 'CN=Development',
            title: 'Certificate Subject'
        });

        if (!subjectName) {
            return;
        }

        // Get output path
        const outputUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file('DevCert.pfx'),
            filters: {
                'PFX Certificate': ['pfx']
            },
            title: 'Save Certificate'
        });

        if (!outputUri) {
            return;
        }

        // Get password
        const password = await vscode.window.showInputBox({
            prompt: 'Enter password for the certificate',
            password: true,
            title: 'Certificate Password'
        });

        if (password === undefined) {
            return;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Generating certificate...',
            cancellable: false
        }, async () => {
            try {
                const exportCer = await vscode.window.showQuickPick(
                    ['No', 'Yes'],
                    { placeHolder: 'Export public key as .cer file?' }
                );

                const options: CertificateOptions = {
                    subjectName: subjectName,
                    outputPath: outputUri.fsPath,
                    password: password,
                    ...(exportCer === 'Yes' && { exportCer: true })
                };

                await this.winAppCli.generateCertificate(options);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to generate certificate: ${error}`);
            }
        });
    }

    /**
     * View certificate information (v0.2.1+)
     */
    public async viewCertificateInfo(): Promise<void> {
        const certUri = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectMany: false,
            filters: {
                'PFX Certificate': ['pfx', 'p12']
            },
            title: 'Select Certificate to Inspect'
        });

        if (!certUri || certUri.length === 0) {
            return;
        }

        const password = await vscode.window.showInputBox({
            prompt: 'Enter certificate password',
            password: true,
            title: 'Certificate Password'
        });

        if (password === undefined) {
            return;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Reading certificate info...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.certInfo(certUri[0].fsPath, password || undefined);
            if (result) {
                this.outputChannel.appendLine('--- Certificate Information ---');
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Installs a development certificate
     */
    public async installCertificate(): Promise<void> {
        const certUri = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectMany: false,
            filters: {
                'Certificate': ['pfx', 'p12', 'cer']
            },
            title: 'Select Certificate to Install'
        });

        if (!certUri || certUri.length === 0) {
            return;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Installing certificate...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.installCertificate(certUri[0].fsPath);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to install certificate: ${error}`);
            }
        });
    }

    /**
     * Creates a debug identity for the app
     */
    public async createDebugIdentity(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri?.fsPath;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Creating debug identity...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.createDebugIdentity(projectPath);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to create debug identity: ${error}`);
            }
        });
    }

    /**
     * Generates an app manifest
     */
    public async generateManifest(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) : undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Generating app manifest...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.manifest('generate', projectPath);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to generate manifest: ${error}`);
            }
        });
    }

    /**
     * Finds the app manifest in the project
     */
    private async findManifest(projectDir: string): Promise<string | undefined> {
        const manifestPath = path.join(projectDir, 'Package.appxmanifest');
        
        try {
            await fs.promises.access(manifestPath);
            return manifestPath;
        } catch {
            // Look for any appxmanifest file
            const files = await vscode.workspace.findFiles(
                new vscode.RelativePattern(projectDir, '**/*.appxmanifest'),
                '**/bin/**',
                1
            );
            return files.length > 0 ? files[0].fsPath : undefined;
        }
    }

    // ============================================
    // Microsoft Store Operations (v0.2.0+)
    // ============================================

    /**
     * Configure Microsoft Store credentials
     */
    public async configureStore(): Promise<void> {
        const tenantId = await vscode.window.showInputBox({
            prompt: 'Enter your Azure AD Tenant ID',
            placeHolder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
            ignoreFocusOut: true
        });
        if (!tenantId) { return; }

        const sellerId = await vscode.window.showInputBox({
            prompt: 'Enter your Partner Center Seller ID',
            placeHolder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
            ignoreFocusOut: true
        });
        if (!sellerId) { return; }

        const clientId = await vscode.window.showInputBox({
            prompt: 'Enter your Azure AD Application (Client) ID',
            placeHolder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
            ignoreFocusOut: true
        });
        if (!clientId) { return; }

        const method = await vscode.window.showQuickPick(['Client secret', 'Certificate file', 'Certificate thumbprint'],
            { placeHolder: 'Select Store authentication method' });
        if (!method) { return; }
        const options: StoreConfigureOptions = { tenantId, sellerId, clientId };
        if (method === 'Client secret') {
            const secret = await vscode.window.showInputBox({
                prompt: 'Enter your Client Secret', password: true, ignoreFocusOut: true
            });
            if (!secret) { return; }
            options.clientSecret = secret;
        } else if (method === 'Certificate file') {
            const file = await vscode.window.showOpenDialog({
                canSelectMany: false, filters: { Certificate: ['pfx', 'p12'] }, title: 'Select Store authentication certificate'
            });
            if (!file?.[0]) { return; }
            const password = await vscode.window.showInputBox({
                prompt: 'Certificate password (leave empty if none)', password: true, ignoreFocusOut: true
            });
            if (password === undefined) { return; }
            options.certificateFilePath = file[0].fsPath;
            if (password) { options.certificatePassword = password; }
        } else {
            const thumbprint = await this.promptRequiredInput('Certificate thumbprint', 'Thumbprint');
            if (!thumbprint) { return; }
            options.certificateThumbprint = thumbprint;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Configuring Microsoft Store credentials...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.storeConfigure(options);
                vscode.window.showInformationMessage('Microsoft Store credentials configured successfully.');
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to configure Store credentials: ${error}`);
            }
        });
    }

    /**
     * List all apps in the Microsoft Store account
     */
    public async listStoreApps(): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Fetching Microsoft Store apps...',
            cancellable: false
        }, async () => {
            try {
                const result = await this.winAppCli.storeListApps();
                this.outputChannel.appendLine('--- Microsoft Store Apps ---');
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to list Store apps: ${error}`);
            }
        });
    }

    /**
     * Get submission status for a Store app
     */
    public async getStoreSubmissionStatus(): Promise<void> {
        const productId = await vscode.window.showInputBox({
            prompt: 'Enter the Store Product ID',
            placeHolder: '9NXXXXXXXX',
            ignoreFocusOut: true
        });
        if (!productId) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Checking submission status...',
            cancellable: false
        }, async () => {
            try {
                const result = await this.winAppCli.storeGetSubmissionStatus(productId);
                this.outputChannel.appendLine(`--- Submission Status for ${productId} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to get submission status: ${error}`);
            }
        });
    }

    /**
     * Publish to Microsoft Store
     */
    public async publishToStore(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) : 
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

        if (!projectPath) {
            vscode.window.showErrorMessage('No project selected.');
            return;
        }

        // Ask for optional app ID
        const appId = await vscode.window.showInputBox({
            prompt: 'Enter the Store App ID (leave empty if previously initialized with msstore init)',
            placeHolder: '9NXXXXXXXX (optional)',
            ignoreFocusOut: true
        });
        if (appId === undefined) { return; }

        const source = await vscode.window.showQuickPick(['Build project package', 'Use existing package directory'],
            { placeHolder: 'Choose the Store submission source' });
        if (!source) { return; }
        let inputDirectory: string | undefined;
        if (source === 'Use existing package directory') {
            const folders = await vscode.window.showOpenDialog({
                canSelectMany: false, canSelectFiles: false, canSelectFolders: true,
                title: 'Select a directory containing only the packages to submit'
            });
            if (!folders?.[0]) { return; }
            inputDirectory = folders[0].fsPath;
        }
        const destination = await vscode.window.showQuickPick(['Production', 'Package flight'],
            { placeHolder: 'Select the Store destination' });
        if (!destination) { return; }
        let flightId: string | undefined;
        if (destination === 'Package flight') {
            flightId = await this.promptRequiredInput('Enter the package flight ID', 'Flight ID');
            if (!flightId) { return; }
        }

        // Ask about rollout
        const rolloutChoice = await vscode.window.showQuickPick(
            ['Full release (100%)', 'Gradual rollout (specify percentage)', 'Draft only (don\'t commit)'],
            { placeHolder: 'Select release type' }
        );
        if (!rolloutChoice) { return; }

        let rolloutPercentage: number | undefined;
        let noCommit = false;

        if (rolloutChoice.includes('Gradual')) {
            const percentStr = await vscode.window.showInputBox({
                prompt: 'Enter rollout percentage (1-100)',
                placeHolder: '10',
                ignoreFocusOut: true,
                validateInput: (value) => {
                    const num = Number(value);
                    if (!Number.isInteger(num) || num < 1 || num > 100) {
                        return 'Please enter a whole percentage between 1 and 100';
                    }
                    return null;
                }
            });
            if (!percentStr) { return; }
            rolloutPercentage = Number(percentStr);
        } else if (rolloutChoice.includes('Draft')) {
            noCommit = true;
        }

        const replaceAll = 'Replace all existing packages (Store CLI 0.4.5+)';
        const packagePolicy = await vscode.window.showQuickPick(['Use Store CLI default', replaceAll],
            { placeHolder: 'How should this submission handle existing packages?' });
        if (!packagePolicy) { return; }
        const replacePackages = packagePolicy === replaceAll;
        const confirmed = await vscode.window.showWarningMessage(
            (replacePackages ? 'Remove ALL existing packages from this submission, including packages for other devices? ' : '') +
            `Submit ${inputDirectory ?? projectPath} to ${flightId ? `flight ${flightId}` : 'production'} ` +
            `(${appId || 'project-associated app'}), ${noCommit ? 'draft only' : `${rolloutPercentage ?? 100}% rollout`}?`,
            { modal: true }, 'Submit');
        if (confirmed !== 'Submit') { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Publishing to Microsoft Store...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.storePublish({
                    projectPath,
                    ...(appId && { appId }),
                    ...(inputDirectory && { inputDirectory }),
                    replacePackages,
                    ...(flightId && { flightId }),
                    noCommit,
                    ...(rolloutPercentage !== undefined && { rolloutPercentage })
                });
                vscode.window.showInformationMessage(noCommit
                    ? 'Microsoft Store submission saved as a draft. It has not been submitted for publication.'
                    : 'Submission sent to Microsoft Store. Check submission status for certification and availability.');
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to publish to Store: ${error}`);
            }
        });
    }

    /** Initializes the selected project with its Store identity. */
    public async initializeStore(projectUri?: vscode.Uri): Promise<void> {
        const directory = projectUri ? path.dirname(projectUri.fsPath) : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!directory) {
            void vscode.window.showErrorMessage('Open a project before initializing Store publishing.');
            return;
        }
        if (await vscode.window.showWarningMessage(
            'Store initialization can change the project manifest and identity. Continue?',
            { modal: true }, 'Initialize') !== 'Initialize') { return; }
        try {
            await this.winAppCli.storeInit(directory);
            void vscode.window.showInformationMessage('Store initialization task started. Complete app selection in the terminal and check its result.');
        } catch (error) {
            void vscode.window.showErrorMessage(`Store initialization failed: ${error}`);
        }
    }

    /** Creates a Store package for explicitly selected architectures. */
    public async packageForStore(projectUri?: vscode.Uri): Promise<void> {
        const directory = projectUri ? path.dirname(projectUri.fsPath) : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!directory) {
            void vscode.window.showErrorMessage('Open a project before packaging for Store.');
            return;
        }
        const architectures = await vscode.window.showQuickPick(
            [{ label: 'x64', value: 'x64' as const }, { label: 'arm64', value: 'arm64' as const }, { label: 'x86', value: 'x86' as const }],
            { canPickMany: true, placeHolder: 'Select package architectures' });
        if (!architectures?.length) { return; }
        const output = await vscode.window.showOpenDialog({
            canSelectFiles: false, canSelectFolders: true, canSelectMany: false, title: 'Store package output directory'
        });
        if (!output?.[0]) { return; }
        try {
            await this.winAppCli.storePackage(directory, { arch: architectures.map(item => item.value), output: output[0].fsPath });
            void vscode.window.showInformationMessage('Store package created. It has not been submitted.');
        } catch (error) {
            void vscode.window.showErrorMessage(`Store packaging failed: ${error}`);
        }
    }

    /** Displays app or submission JSON in an untitled document. */
    public async storeDetails(): Promise<void> {
        const kind = await vscode.window.showQuickPick(['App details', 'Submission details'], { placeHolder: 'Select Store details' });
        if (!kind) { return; }
        const id = await this.promptRequiredInput('Enter Store Product ID', 'Product ID');
        if (!id) { return; }
        try {
            const output = await this.winAppCli.storeGetDetails(id, kind === 'App details' ? 'apps' : 'submission');
            const document = await vscode.workspace.openTextDocument({ content: output, language: 'json' });
            await vscode.window.showTextDocument(document);
        } catch (error) {
            void vscode.window.showErrorMessage(`Failed to get Store details: ${error}`);
        }
    }

    /** Polls a submission while allowing the user to stop waiting. */
    public async pollStoreSubmission(): Promise<void> {
        const id = await this.promptRequiredInput('Enter Store Product ID', 'Product ID');
        if (!id) { return; }
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification, title: 'Polling Store submission...', cancellable: true
        }, async (_progress, token) => {
            try {
                const complete = await this.winAppCli.storePoll(id, token);
                void vscode.window.showInformationMessage(complete
                    ? 'Store polling finished. See CLI output for the final submission status.'
                    : 'Stopped polling. The Store submission itself was not cancelled.');
            } catch (error) {
                void vscode.window.showErrorMessage(`Store polling failed: ${error}`);
            }
        });
    }

    /** Connects an executable to a sparse package without creating a new package. */
    public async embedIdentity(): Promise<void> {
        if (!await this.ensureWinAppV070Support('Embedding sparse identity')) { return; }
        const target = await vscode.window.showOpenDialog({
            canSelectMany: false, filters: { 'Executable or side-by-side manifest': ['exe', 'manifest'] },
            title: 'Select target for sparse identity'
        });
        if (!target?.[0]) { return; }
        const manifest = await vscode.window.showOpenDialog({
            canSelectMany: false, filters: { 'Package manifest': ['appxmanifest', 'xml'] }, title: 'Select sparse package manifest'
        });
        if (!manifest?.[0]) { return; }
        if (await vscode.window.showWarningMessage(
            'Embedding identity modifies the target. Re-sign executable targets afterwards.',
            { modal: true }, 'Embed Identity') !== 'Embed Identity') { return; }
        try {
            await this.winAppCli.embedIdentity(target[0].fsPath, manifest[0].fsPath);
            void vscode.window.showInformationMessage('Sparse identity embedded. Rebuild side-by-side manifest targets or re-sign modified executables.');
        } catch (error) {
            void vscode.window.showErrorMessage(`Failed to embed identity: ${error}`);
        }
    }

    /**
     * Create external catalog for asset management
     */
    public async createExternalCatalog(): Promise<void> {
        const outputUris = await vscode.window.showOpenDialog({
            canSelectFolders: true,
            canSelectFiles: false,
            canSelectMany: false,
            openLabel: 'Select output folder for external catalog',
            title: 'Select output folder for external catalog'
        });

        if (!outputUris || outputUris.length === 0) {
            return;
        }

        const outputPath = outputUris[0].fsPath;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Creating external catalog...',
            cancellable: false
        }, async () => {
            await this.winAppCli.createExternalCatalog(outputPath);
        });
    }

    // ============================================
    // Run & Manage Operations (v0.3.0+)
    // ============================================

    /**
     * Run application as a packaged app (v0.3.0+)
     */
    public async runPackagedApp(projectUri?: vscode.Uri, executionTarget: ExecutionTarget = 'host'): Promise<void> {
        if (!this.ensureWindows()) { return; }
        if (executionTarget === 'sandbox') {
            if (!await this.ensureV080Windows()) { return; }
            const consent = await vscode.window.showWarningMessage(
                'Builds run on your host, not inside Sandbox. winapp may reuse an existing shared Sandbox and install guest runtimes. This is not a clean-machine dependency test.',
                { modal: true }, 'Continue');
            if (consent !== 'Continue') { return; }
        }
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) :
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

        if (!projectPath) {
            vscode.window.showErrorMessage('No project selected.');
            return;
        }

        type RunTargetPick = vscode.QuickPickItem & {
            mode: 'project' | 'folder';
        };
        const target = projectUri
            ? await vscode.window.showQuickPick<RunTargetPick>([
                {
                    label: 'Run current WinUI project',
                    description: 'Build and launch the active .csproj using winapp project mode',
                    mode: 'project'
                },
                {
                    label: 'Run build output folder',
                    description: 'Register and launch an existing loose package layout',
                    mode: 'folder'
                }
            ], {
                title: 'Run Target',
                placeHolder: 'Choose a project or existing build output'
            })
            : { mode: 'folder' as const };
        if (!target) { return; }

        let inputPath: string;
        let configuration: string | undefined;
        let architecture: 'x86' | 'x64' | 'arm64' | undefined;
        let noBuild = false;
        let aot = false;
        if (target.mode === 'project') {
            if (!await this.ensureWinAppV060Support('Project-mode run')) { return; }

            inputPath = projectUri!.fsPath;
            const config = vscode.workspace.getConfiguration(CONFIG.SECTION);
            const defaultConfiguration = config.get<string>(CONFIG.DEFAULT_CONFIGURATION, DEFAULTS.CONFIGURATION);
            type ConfigurationPick = vscode.QuickPickItem & { value: 'Debug' | 'Release' };
            const configurationItems: ConfigurationPick[] = [
                { label: 'Debug', value: 'Debug' },
                { label: 'Release', value: 'Release' }
            ];
            configurationItems.sort((left, right) => Number(right.value === defaultConfiguration) - Number(left.value === defaultConfiguration));
            const configurationChoice = await vscode.window.showQuickPick<ConfigurationPick>(configurationItems, {
                title: 'Project Build Configuration',
                placeHolder: `Select configuration (configured default listed first: ${defaultConfiguration})`
            });
            if (!configurationChoice) { return; }
            configuration = configurationChoice.value;

            const defaultPlatform = config.get<string>(CONFIG.DEFAULT_PLATFORM, DEFAULTS.PLATFORM);
            const defaultArchitecture = defaultPlatform === 'ARM64' ? 'arm64' : defaultPlatform;
            type ArchitecturePick = vscode.QuickPickItem & { value: 'x86' | 'x64' | 'arm64' };
            const architectureItems: ArchitecturePick[] = [
                { label: 'x86', value: 'x86' },
                { label: 'x64', value: 'x64' },
                { label: 'arm64', value: 'arm64' }
            ];
            architectureItems.sort((left, right) => Number(right.value === defaultArchitecture) - Number(left.value === defaultArchitecture));
            const architectureChoice = await vscode.window.showQuickPick<ArchitecturePick>(architectureItems, {
                title: 'Project Architecture',
                placeHolder: `Select architecture (configured default listed first: ${defaultPlatform})`
            });
            if (!architectureChoice) { return; }
            architecture = architectureChoice.value;

            const buildChoice = await vscode.window.showQuickPick(['Build and run', 'Run existing output'], {
                title: 'Project Build Step',
                placeHolder: 'Build the project before launching?'
            });
            if (!buildChoice) { return; }
            noBuild = buildChoice === 'Run existing output';

            if (!noBuild && architecture !== 'x86' && await this.winAppCli.supportsV070Features()) {
                const aotChoice = await vscode.window.showQuickPick(['No', 'Yes'], {
                    title: 'Native AOT',
                    placeHolder: 'Run the project Native AOT configuration?'
                });
                if (!aotChoice) { return; }
                aot = aotChoice === 'Yes';
            }
        } else {
            const folderUris = await vscode.window.showOpenDialog({
                defaultUri: vscode.Uri.file(projectPath),
                canSelectFolders: true,
                canSelectFiles: false,
                canSelectMany: false,
                openLabel: 'Select build output folder',
                title: 'Select the folder containing your built app'
            });
            if (!folderUris || folderUris.length === 0) { return; }
            inputPath = folderUris[0].fsPath;
        }

        let devTools: DevToolsMode | undefined;
        let uniqueIdentity = false;
        if (await this.winAppCli.supportsVersion(0, 8)) {
            if (target.mode === 'project') {
                const modes: { label: string; mode: DevToolsMode }[] = [
                    { label: 'Auto (CLI default)', mode: 'auto' },
                    { label: 'Off', mode: 'off' },
                    { label: 'On (toolbar and inspector)', mode: 'on' },
                    { label: 'Headless (CLI inspection only)', mode: 'headless' }
                ];
                const mode = await vscode.window.showQuickPick(modes, {
                    title: 'Experimental WinUI DevTools',
                    placeHolder: 'Auto: enabled for supported local projects, disabled in Sandbox/CI. Live edits are temporary.'
                });
                if (!mode) { return; }
                devTools = mode.mode;
            }
            const identity = await vscode.window.showQuickPick(['No', 'Yes'], {
                title: 'Checkout-specific Package Identity',
                placeHolder: 'Use a unique identity to avoid replacing the app registration from another checkout?'
            });
            if (!identity) { return; }
            uniqueIdentity = identity === 'Yes';
        }

        // Ask for run options
        type RunModePick = vscode.QuickPickItem & {
            mode: 'wait' | 'detach' | 'debugOutput';
        };

        const runMode = await vscode.window.showQuickPick<RunModePick>(
            [
                { label: 'Run (wait for exit)', description: 'Launch and wait for the app to close', mode: 'wait' },
                { label: 'Run detached', description: 'Launch and return control immediately', mode: 'detach' },
                ...(executionTarget === 'host' ? [{
                    label: 'Run with debug output', description: 'Capture diagnostics and automatically triage WinUI crashes', mode: 'debugOutput' as const
                }] : []),
            ],
            { placeHolder: 'Select run mode' }
        );
        if (!runMode) { return; }

        const unregisterOnExit = await vscode.window.showQuickPick(
            ['Yes', 'No'],
            { placeHolder: 'Unregister package when app exits?' }
        );
        if (!unregisterOnExit) { return; }

        let symbols = false;
        if (runMode.mode === 'debugOutput') {
            const symbolsChoice = await vscode.window.showQuickPick(['No', 'Yes'], {
                placeHolder: 'Download symbols for fully resolved crash diagnostics?',
                title: 'Resolve Debug Symbols'
            });
            if (!symbolsChoice) { return; }
            symbols = symbolsChoice === 'Yes';
        }

        // v0.3.1+: optional application arguments forwarded after `--`.
        // Only prompt when the installed CLI actually supports the passthrough
        // syntax so users on older CLIs aren't given an unsupported option.
        let appArgs: string[] = [];
        if (await this.winAppCli.supportsRunAppArgs()) {
            const appArgsInput = await vscode.window.showInputBox({
                prompt: 'Optional application arguments (forwarded after --). Quote values with spaces; use \\" or \\\\ to escape. Leave empty for none.',
                placeHolder: '--my-flag value',
                ignoreFocusOut: true
            });
            if (appArgsInput === undefined) { return; }
            appArgs = this.parseAppArgs(appArgsInput);
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: executionTarget === 'sandbox' ? 'Launching app in Windows Sandbox...' : 'Launching packaged app...',
            cancellable: false
        }, async () => {
            try {
                await this.winAppCli.run({
                    inputPath,
                    executionTarget,
                    ...(devTools && { devTools }),
                    uniqueIdentity,
                    detach: runMode.mode === 'detach',
                    debugOutput: runMode.mode === 'debugOutput',
                    symbols,
                    unregisterOnExit: unregisterOnExit === 'Yes',
                    ...(configuration && { configuration }),
                    ...(architecture && { architecture }),
                    ...(noBuild && { noBuild }),
                    ...(aot && { aot }),
                    ...(appArgs.length > 0 ? { appArgs } : {}),
                }, projectPath);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to run packaged app: ${error}`);
            }
        });
    }

    /**
     * Tokenize a free-form argument string into argv entries.
     *
     * Rules:
     * - Whitespace separates tokens.
     * - Single (`'`) and double (`"`) quotes group characters into a single
     *   token, including empty strings (e.g. `--name ""` yields two tokens).
     * - Inside double quotes, `\"`, `\\`, and `\'` are recognised as escape
     *   sequences so users can include literal quote characters in a value.
     *   Other backslash sequences are passed through as-is.
     * - Single-quoted segments are treated literally (no escape processing),
     *   matching common POSIX shell behaviour.
     */
    private parseAppArgs(input: string): string[] {
        const trimmed = input.trim();
        if (!trimmed) {
            return [];
        }

        const tokens: string[] = [];
        let current = '';
        let hasToken = false; // true once we have started a token (incl. empty quoted)
        let quote: '"' | "'" | null = null;

        const flush = () => {
            if (hasToken) {
                tokens.push(current);
            }
            current = '';
            hasToken = false;
        };

        for (let i = 0; i < trimmed.length; i++) {
            const ch = trimmed[i];

            if (quote === '"') {
                if (ch === '\\' && i + 1 < trimmed.length) {
                    const next = trimmed[i + 1];
                    if (next === '"' || next === '\\' || next === "'") {
                        current += next;
                        i++;
                        continue;
                    }
                }
                if (ch === '"') {
                    quote = null;
                    continue;
                }
                current += ch;
                continue;
            }

            if (quote === "'") {
                if (ch === "'") {
                    quote = null;
                    continue;
                }
                current += ch;
                continue;
            }

            if (ch === '"' || ch === "'") {
                quote = ch;
                hasToken = true; // even an empty quoted string counts as a token
                continue;
            }
            if (ch === ' ' || ch === '\t') {
                flush();
                continue;
            }
            current += ch;
            hasToken = true;
        }
        flush();
        return tokens;
    }

    /**
     * Unregister a sideloaded dev package (v0.3.0+)
     */
    public async unregisterPackage(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) :
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

        if (!projectPath) {
            vscode.window.showErrorMessage('No WinUI project selected or workspace folder open');
            return;
        }

        const packageName = await vscode.window.showInputBox({
            prompt: 'Enter the package name to unregister (leave empty to let the CLI discover it)',
            placeHolder: 'Package name (optional)',
            ignoreFocusOut: true
        });

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Unregistering dev package...',
            cancellable: false
        }, async () => {
            await this.winAppCli.unregister(packageName || undefined, projectPath);
        });
    }

    /**
     * Add an app execution alias to the manifest (v0.3.0+)
     */
    public async addManifestAlias(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) :
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

        const alias = await vscode.window.showInputBox({
            prompt: 'Enter the app execution alias (e.g., "myapp")',
            placeHolder: 'myapp',
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (!value.trim()) {
                    return 'Alias cannot be empty';
                }
                if (/[^a-zA-Z0-9._-]/.test(value)) {
                    return 'Alias can only contain letters, numbers, dots, hyphens, and underscores';
                }
                return null;
            }
        });
        if (!alias) { return; }

        // Resolve manifest path from the project
        const manifestPath = projectPath ? await this.findManifest(projectPath) : undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Adding app execution alias...',
            cancellable: false
        }, async () => {
            await this.winAppCli.manifestAddAlias(alias, manifestPath, projectPath);
        });
    }

    // ============================================
    // UI Automation Operations (v0.3.0+)
    // ============================================

    private ensureWindows(): boolean {
        if (process.platform === 'win32') { return true; }
        void vscode.window.showErrorMessage('Running Windows apps and UI automation require Windows.');
        return false;
    }

    private async ensureV080Windows(): Promise<boolean> {
        try {
            await this.winAppCli.requireV080Windows();
            return true;
        } catch (error) {
            void vscode.window.showErrorMessage(String(error));
            return false;
        }
    }

    private async selectUiExecutionTarget(): Promise<ExecutionTarget | undefined> {
        if (!this.ensureWindows()) { return undefined; }
        if (!await this.winAppCli.supportsVersion(0, 8)) { return 'host'; }
        const choice = await vscode.window.showQuickPick([
            { label: 'Host', target: 'host' as const, description: 'This Windows desktop' },
            { label: 'Windows Sandbox', target: 'sandbox' as const, description: 'Shared guest; may start/prepare Sandbox. Use guest app names, PIDs and selectors.' }
        ], { title: 'UI Execution Target', placeHolder: 'Choose a desktop for this operation (not remembered)' });
        return choice?.target;
    }

    /** Reports Sandbox setup and readiness without starting or changing the guest. */
    public async sandboxStatus(): Promise<void> {
        if (!await this.ensureV080Windows()) { return; }
        try {
            const result = await this.winAppCli.sandboxStatus();
            this.outputChannel.appendLine('--- Windows Sandbox Status (no guest started) ---');
            this.outputChannel.appendLine(result);
            this.outputChannel.show(true);
        } catch (error) {
            void vscode.window.showErrorMessage(`Failed to check Windows Sandbox: ${error}`);
        }
    }

    /** Inspects or searches a live tree or looks up element source on the selected desktop. */
    public async inspectDevTools(mode: 'tree' | 'source' | 'search' = 'tree'): Promise<void> {
        if (!await this.ensureV080Windows()) { return; }
        if (mode === 'search' && !await this.winAppCli.supportsVersion(0, 9)) {
            void vscode.window.showWarningMessage('DevTools search requires winapp CLI v0.9.0 or newer.');
            return;
        }
        const target = await this.selectUiExecutionTarget();
        if (!target) { return; }
        const app = await vscode.window.showInputBox({
            title: 'Experimental WinUI DevTools',
            prompt: `Enter a ${target} app PID or qualified app selector from winapp DevTools. Launch with DevTools enabled first.`,
            ignoreFocusOut: true,
            validateInput: value => value.trim() && !value.trim().startsWith('-') ? null : 'App PID or selector is required'
        });
        if (!app?.trim()) { return; }
        let selector = '';
        let fields = '';
        if (mode !== 'tree') {
            const input = await vscode.window.showInputBox({
                prompt: mode === 'source' ? 'Enter the element name or selector from the DevTools tree'
                    : 'Search by text, type, name, source file, or Reactor component',
                ignoreFocusOut: true,
                validateInput: value => value.trim() && !value.trim().startsWith('-') ? null : 'Enter a selector or search term, not a CLI option'
            });
            if (!input?.trim()) { return; }
            selector = input.trim();
        }
        if (mode === 'search') {
            const input = await vscode.window.showInputBox({
                prompt: 'Optional comma-separated properties to show for each match',
                placeHolder: 'Text,Foreground,Background',
                ignoreFocusOut: true,
                validateInput: value => !value.trim() || /^[\w.]+(\s*,\s*[\w.]+)*$/.test(value.trim())
                    ? null : 'Enter comma-separated property names'
            });
            if (input === undefined) { return; }
            fields = input.replace(/\s/g, '');
        }
        try {
            const result = mode === 'search'
                ? await this.winAppCli.devToolsSearch(app.trim(), target, selector, fields)
                : await this.winAppCli.devToolsInspect(app.trim(), target, selector);
            this.outputChannel.appendLine(`--- DevTools ${mode} (${target}) ---`);
            this.outputChannel.appendLine(result);
            this.outputChannel.show(true);
        } catch (error) {
            void vscode.window.showErrorMessage(`DevTools request failed: ${error}`);
        }
    }

    /**
     * List all visible windows (v0.3.0+)
     */
    public async uiListWindows(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        const appName = await vscode.window.showInputBox({
            prompt: 'Enter app name to filter (leave empty for all windows)',
            placeHolder: 'App name (optional)',
            ignoreFocusOut: true
        });
        if (appName === undefined) { return; }

        let showHidden = false;
        if (await this.winAppCli.supportsUiV040Features()) {
            const showHiddenChoice = await vscode.window.showQuickPick(['No', 'Yes'], {
                placeHolder: 'Include hidden/untitled zero-size windows?',
                title: 'List Hidden Windows'
            });
            if (!showHiddenChoice) { return; }
            showHidden = showHiddenChoice === 'Yes';
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Listing windows...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiListWindows(appName || undefined, showHidden, executionTarget);
            if (result) {
                this.outputChannel.appendLine('--- Windows ---');
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Inspect UI tree of a running app (v0.3.0+)
     */
    public async uiInspect(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        const appName = await vscode.window.showInputBox({
            prompt: 'Enter the app name to inspect',
            placeHolder: 'App name',
            ignoreFocusOut: true
        });
        if (!appName) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Inspecting UI tree...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiInspect(appName, false, executionTarget);
            if (result) {
                this.outputChannel.appendLine(`--- UI Tree: ${appName} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Take a screenshot of an app window (v0.3.0+)
     */
    public async uiScreenshot(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        const appName = await vscode.window.showInputBox({
            prompt: 'Enter the app name to screenshot',
            placeHolder: 'App name',
            ignoreFocusOut: true
        });
        if (!appName) { return; }

        // v0.3.2+: optionally bring the target window to the foreground first.
        let focus = false;
        if (await this.winAppCli.supportsScreenshotFocus()) {
            const focusChoice = await vscode.window.showQuickPick(['Yes', 'No'], {
                placeHolder: 'Bring the window to the foreground before capturing?',
                title: 'Screenshot Focus'
            });
            if (!focusChoice) { return; }
            focus = focusChoice === 'Yes';
        }

        const workspaceUri = vscode.workspace.workspaceFolders?.[0]?.uri;
        const saveDialogOptions: vscode.SaveDialogOptions = {
            filters: {
                'PNG Image': ['png']
            },
            title: 'Save Screenshot'
        };

        if (workspaceUri) {
            saveDialogOptions.defaultUri = vscode.Uri.joinPath(workspaceUri, 'screenshot.png');
        }

        const outputUri = await vscode.window.showSaveDialog(saveDialogOptions);
        if (!outputUri) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Taking screenshot...',
            cancellable: false
        }, async () => {
            await this.winAppCli.uiScreenshot(appName, outputUri.fsPath, focus, executionTarget);
        });
    }

    private async promptUiApp(): Promise<string | undefined> {
        if (await this.winAppCli.supportsVersion(0, 9)) {
            return this.promptRequiredInput('Enter the target process name, window title, or PID', 'App name or PID');
        }
        return vscode.window.showInputBox({
            prompt: 'Enter app name to target (optional)',
            placeHolder: 'App name (optional)',
            ignoreFocusOut: true
        });
    }

    /**
     * Hover over a UI element to trigger tooltip/flyout behavior (v0.4.0+)
     */
    public async uiHover(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        const v = await this.winAppCli.getVersion();
        if (!v) {
            vscode.window.showWarningMessage('Unable to determine winapp CLI version. Ensure winapp CLI is installed and v0.4.0 or newer is available.');
            return;
        }
        if (!await this.winAppCli.supportsUiV040Features()) {
            vscode.window.showWarningMessage('UI hover requires winapp CLI v0.4.0 or newer.');
            return;
        }

        const selector = await vscode.window.showInputBox({
            prompt: 'Enter UI selector (semantic slug or text)',
            placeHolder: 'btn-minimize-d1a0',
            ignoreFocusOut: true,
            validateInput: (value) => value.trim() ? null : 'Selector is required'
        });
        if (!selector) { return; }

        const appName = await this.promptUiApp();
        if (appName === undefined) { return; }

        const dwellInput = await vscode.window.showInputBox({
            prompt: 'Hover dwell time in milliseconds (optional, default 800)',
            placeHolder: '800',
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (!value.trim()) { return null; }
                const num = Number(value);
                if (!Number.isInteger(num) || num < 0) {
                    return 'Enter a non-negative whole number';
                }
                return null;
            }
        });
        if (dwellInput === undefined) { return; }
        const dwellTime = dwellInput.trim() ? Number(dwellInput) : undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Hovering UI element...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiHover(selector.trim(), appName.trim() || undefined, dwellTime, executionTarget);
            if (result) {
                this.outputChannel.appendLine(`--- Hover Result: ${selector.trim()} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Send keyboard input to a running app or a specific UI element (v0.5.0+).
     */
    public async uiSendKeys(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        if (!await this.ensureUiV050Support()) { return; }

        const keys = await vscode.window.showInputBox({
            prompt: 'Enter text, keys, or chords to send',
            placeHolder: await this.winAppCli.supportsVersion(0, 9) ? 'ctrl+plus or alt+shift+minus' : 'ctrl+a delete',
            ignoreFocusOut: true,
            validateInput: value => value.trim().length > 0 ? null : 'Keys or text are required'
        });
        if (keys === undefined || keys.trim().length === 0) { return; }

        const appName = await this.promptUiApp();
        if (appName === undefined) { return; }

        const target = await vscode.window.showInputBox({
            prompt: 'Enter a target UI selector (optional)',
            placeHolder: 'txt-name-a1b2',
            ignoreFocusOut: true
        });
        if (target === undefined) { return; }

        type TransportPick = vscode.QuickPickItem & {
            transport: 'post-message' | 'send-input';
        };
        const transport = await vscode.window.showQuickPick<TransportPick>([
            {
                label: 'Send input',
                description: 'Recommended for WinUI; sends real OS keyboard input',
                transport: 'send-input'
            },
            {
                label: 'Post message',
                description: 'Window-scoped; intended for classic Win32 and WinForms controls',
                transport: 'post-message'
            }
        ], {
            placeHolder: 'Select keyboard input transport',
            title: 'Send Keys Transport'
        });
        if (!transport) { return; }

        let allowSystemKeys = false;
        if (transport.transport === 'send-input') {
            const systemKeysChoice = await vscode.window.showQuickPick(['No', 'Yes'], {
                placeHolder: 'Allow system-level key combinations?',
                title: 'Allow System Keys'
            });
            if (!systemKeysChoice) { return; }
            allowSystemKeys = systemKeysChoice === 'Yes';
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Sending keyboard input...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiSendKeys(
                keys,
                transport.transport,
                appName.trim() || undefined,
                target.trim() || undefined,
                allowSystemKeys,
                executionTarget
            );
            if (result) {
                this.outputChannel.appendLine('--- Send Keys Result ---');
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Click a UI element in a running app (v0.5.0+).
     */
    public async uiClick(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        if (!await this.ensureUiV050Support()) { return; }

        const selector = await vscode.window.showInputBox({
            prompt: 'Enter UI selector to click',
            placeHolder: 'btn-submit-a1b2',
            ignoreFocusOut: true,
            validateInput: value => value.trim() ? null : 'Selector is required'
        });
        if (!selector) { return; }

        const appName = await this.promptUiApp();
        if (appName === undefined) { return; }

        let modifiers: ClickModifier[] = [];
        if (await this.winAppCli.supportsVersion(0, 9)) {
            const selected = await vscode.window.showQuickPick<vscode.QuickPickItem & { key: ClickModifier }>([
                { label: 'Ctrl', key: 'ctrl' },
                { label: 'Shift', key: 'shift' },
                { label: 'Alt', key: 'alt' }
            ], { title: 'Click Modifiers', canPickMany: true, placeHolder: 'Select keys to hold, or press Enter for a plain click' });
            if (!selected) { return; }
            modifiers = selected.map(item => item.key);
        }
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Clicking UI element...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiClick(selector.trim(), appName.trim() || undefined, executionTarget, modifiers);
            if (result) {
                this.outputChannel.appendLine(`--- Click Result: ${selector.trim()} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Set the value of an editable UI element (v0.5.0+).
     */
    public async uiSetValue(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        if (!await this.ensureUiV050Support()) { return; }

        const selector = await vscode.window.showInputBox({
            prompt: 'Enter UI selector for the editable element',
            placeHolder: 'txt-name-a1b2',
            ignoreFocusOut: true,
            validateInput: value => value.trim() ? null : 'Selector is required'
        });
        if (!selector) { return; }

        const value = await vscode.window.showInputBox({
            prompt: 'Enter the value to set (leave empty to clear the control)',
            placeHolder: 'Value',
            ignoreFocusOut: true
        });
        if (value === undefined) { return; }

        const appName = await this.promptUiApp();
        if (appName === undefined) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Setting UI element value...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.uiSetValue(selector.trim(), value, appName.trim() || undefined, executionTarget);
            if (result) {
                this.outputChannel.appendLine(`--- Set Value Result: ${selector.trim()} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    private async promptRecordingOptions(target: ExecutionTarget): Promise<RecordingOptions | undefined> {
        if (!await this.winAppCli.supportsVersion(0, 9)) { return {}; }
        const selected = await vscode.window.showQuickPick([
            { label: target === 'sandbox' ? 'Record all Windows Sandbox audio' : 'Record app and child process audio', option: 'audio' },
            { label: 'Set fixed padding', description: 'Otherwise include menus and flyouts automatically', option: 'padding' },
            { label: 'Choose background color', description: 'Default: black', option: 'background' }
        ], { title: 'Recording Options', canPickMany: true, placeHolder: 'Press Enter with nothing selected for silent video with automatic padding' });
        if (!selected) { return undefined; }
        const choices = selected.map(item => item.option);
        const options: RecordingOptions = { audio: choices.includes('audio') };
        if (choices.includes('padding')) {
            const padding = await vscode.window.showInputBox({
                prompt: 'Padding in pixels on each side (0 records only the window)',
                value: '0',
                validateInput: value => /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value))
                    ? null : 'Enter a non-negative whole number'
            });
            if (padding === undefined) { return undefined; }
            options.padding = Number(padding);
        }
        if (choices.includes('background')) {
            const color = await vscode.window.showInputBox({
                prompt: 'Background color for the space around the window (#RRGGBB)',
                value: '#000000',
                validateInput: value => /^#[\da-f]{6}$/i.test(value.trim()) ? null : 'Enter a color such as #00FF00'
            });
            if (color === undefined) { return undefined; }
            options.background = color.trim();
        }
        return options;
    }

    /**
     * Record a running app interaction session to an MP4 file (v0.5.0+).
     */
    public async uiRecord(): Promise<void> {
        const executionTarget = await this.selectUiExecutionTarget();
        if (!executionTarget) { return; }
        if (!await this.ensureUiV050Support()) { return; }

        const appName = await vscode.window.showInputBox({
            prompt: 'Enter the app name to record',
            placeHolder: 'App name',
            ignoreFocusOut: true,
            validateInput: value => value.trim() ? null : 'App name is required'
        });
        if (!appName) { return; }

        const durationInput = await vscode.window.showInputBox({
            prompt: 'Enter recording duration in seconds',
            value: '10',
            ignoreFocusOut: true,
            validateInput: value => {
                const duration = Number(value);
                return Number.isInteger(duration) && duration > 0 ? null : 'Enter a positive whole number';
            }
        });
        if (!durationInput) { return; }

        const options = await this.promptRecordingOptions(executionTarget);
        if (!options) { return; }

        const workspaceUri = vscode.workspace.workspaceFolders?.[0]?.uri;
        const saveDialogOptions: vscode.SaveDialogOptions = {
            filters: {
                'MP4 Video': ['mp4']
            },
            title: 'Save UI Recording'
        };
        if (workspaceUri) {
            saveDialogOptions.defaultUri = vscode.Uri.joinPath(workspaceUri, 'recording.mp4');
        }

        const outputUri = await vscode.window.showSaveDialog(saveDialogOptions);
        if (!outputUri) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Recording app interaction...',
            cancellable: false
        }, async () => {
            await this.winAppCli.uiRecord(appName.trim(), Number(durationInput), outputUri.fsPath, executionTarget, options);
        });
    }

    /** Searches samples and Microsoft Learn without collecting editor or workspace content. */
    public async ask(): Promise<void> {
        try {
            await this.winAppCli.requireV090();
            const question = await vscode.window.showInputBox({
                title: 'Search WinUI Samples and Microsoft Learn',
                prompt: 'Press Enter to send this question to the public Microsoft Learn service. Do not include private code or secrets.',
                placeHolder: 'How do I add a jump list?',
                ignoreFocusOut: true,
                validateInput: value => value.trim() && !value.trim().startsWith('-') ? null : 'Enter a question, not a CLI option'
            });
            if (!question?.trim()) { return; }
            const result = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Searching WinUI samples and Microsoft Learn...'
            }, () => this.winAppCli.ask(question));
            this.outputChannel.appendLine(`--- WinUI Samples and Microsoft Learn: ${question.trim()} ---`);
            this.outputChannel.appendLine(result.stdout);
            if (result.stderr.trim()) { this.outputChannel.appendLine(result.stderr); }
            this.outputChannel.show(true);
        } catch (error) {
            void vscode.window.showErrorMessage(`Failed to search WinUI samples and Microsoft Learn: ${error}`);
        }
    }

    /**
     * Search the WinUI Gallery, Community Toolkit, Reactor Gallery, or core
     * patterns for controls and working samples (v0.6.0+).
     */
    public async findUi(): Promise<void> {
        if (!await this.ensureWinAppV060Support('Find WinUI Controls & Samples')) { return; }

        const query = await vscode.window.showInputBox({
            prompt: 'Describe the WinUI control or sample you need',
            placeHolder: 'tabbed layout',
            ignoreFocusOut: true,
            validateInput: value => value.trim() ? null : 'A search query is required'
        });
        if (!query?.trim()) { return; }

        type SourcePick = vscode.QuickPickItem & {
            source?: FindUiOptions['source'];
        };
        const source = await vscode.window.showQuickPick<SourcePick>([
            { label: 'All WinUI sources', description: 'Search Gallery and Community Toolkit', source: undefined },
            { label: 'WinUI 3 Gallery', source: 'gallery' },
            { label: 'Windows Community Toolkit', source: 'toolkit' },
            { label: 'Core patterns', description: 'Built-in patterns; works offline', source: 'core' },
            { label: 'Microsoft.UI.Reactor Gallery', description: 'C#-only samples for Reactor/MVU projects', source: 'reactor' }
        ], {
            title: 'Find WinUI Controls & Samples',
            placeHolder: 'Choose a sample source'
        });
        if (!source) { return; }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Searching WinUI controls and samples...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.findUi(query, {
                ...(source.source && { source: source.source })
            });
            if (result) {
                this.outputChannel.appendLine(`--- Find UI: ${query.trim()} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    /**
     * Search and inspect Windows/WinRT APIs available to the current project
     * through `winapp find-api` (v0.7.0+).
     */
    public async findApi(projectUri?: vscode.Uri): Promise<void> {
        if (!await this.ensureWinAppV070Support('Find Windows APIs')) { return; }

        type FindApiModePick = vscode.QuickPickItem & {
            command?: FindApiOptions['command'];
            needsSubjects: boolean;
            needsProperty?: boolean;
            supportsFilter?: boolean;
            supportsMax?: boolean;
        };
        const mode = await vscode.window.showQuickPick<FindApiModePick>([
            { label: 'Search APIs', description: 'Search types, members, enums, and namespaces', needsSubjects: true, supportsMax: true },
            { label: 'List type members', description: 'Show properties, events, and methods for one or more types', command: 'members', needsSubjects: true, supportsFilter: true },
            { label: 'Check properties', description: 'Validate property names on a type', command: 'check-property', needsSubjects: true, needsProperty: true },
            { label: 'List enum values', description: 'Show enum values for one or more enum types', command: 'enums', needsSubjects: true, supportsFilter: true },
            { label: 'List metadata packages', command: 'packages', needsSubjects: false },
            { label: 'Show index statistics', command: 'stats', needsSubjects: false },
            { label: 'Refresh API index', command: 'refresh', needsSubjects: false }
        ], {
            title: 'Find Windows APIs',
            placeHolder: 'Choose the API lookup mode'
        });
        if (!mode) { return; }

        let subjects: string[] = [];
        if (mode.needsSubjects) {
            const subjectInput = await vscode.window.showInputBox({
                prompt: mode.command === 'check-property'
                    ? 'Enter the type name to validate'
                    : 'Enter API query or type name(s). Separate multiple entries with semicolons.',
                placeHolder: mode.command ? 'Microsoft.UI.Xaml.Controls.Button' : 'acrylic brush',
                ignoreFocusOut: true,
                validateInput: value => value.trim() ? null : 'A query or type name is required'
            });
            if (!subjectInput) { return; }
            subjects = subjectInput.split(';').map(value => value.trim()).filter(Boolean);
        }

        if (mode.needsProperty) {
            const propertyInput = await vscode.window.showInputBox({
                prompt: 'Enter property name(s) to validate. Separate multiple entries with semicolons.',
                placeHolder: 'Background;Content',
                ignoreFocusOut: true,
                validateInput: value => value.trim() ? null : 'At least one property name is required'
            });
            if (!propertyInput) { return; }
            subjects.push(...propertyInput.split(';').map(value => value.trim()).filter(Boolean));
        }

        let filter: string | undefined;
        if (mode.supportsFilter) {
            const filterInput = await vscode.window.showInputBox({
                prompt: 'Filter member/value names (optional)',
                placeHolder: 'background',
                ignoreFocusOut: true
            });
            if (filterInput === undefined) { return; }
            filter = filterInput.trim() || undefined;
        }

        let maxResults: number | undefined;
        if (mode.supportsMax) {
            type MaxPick = vscode.QuickPickItem & { value?: number };
            const maxPick = await vscode.window.showQuickPick<MaxPick>([
                { label: 'Default', description: 'Use winapp default result count' },
                { label: '5 results', value: 5 },
                { label: '10 results', value: 10 },
                { label: '20 results', value: 20 }
            ], {
                title: 'Maximum Results',
                placeHolder: 'Choose maximum search results'
            });
            if (!maxPick) { return; }
            maxResults = maxPick.value;
        }

        const projectDir = projectUri ? path.dirname(projectUri.fsPath) : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Searching Windows APIs...',
            cancellable: false
        }, async () => {
            const result = await this.winAppCli.findApi({
                subjects,
                ...(mode.command && { command: mode.command }),
                ...(maxResults !== undefined && { maxResults }),
                ...(filter && { filter }),
                ...(projectDir && { projectDir })
            });
            if (result) {
                this.outputChannel.appendLine(`--- Find Windows APIs: ${mode.label} ---`);
                this.outputChannel.appendLine(result);
                this.outputChannel.show();
            }
        });
    }

    private async ensureWinAppV060Support(feature: string): Promise<boolean> {
        const version = await this.winAppCli.getVersion();
        if (await this.winAppCli.supportsVersion(0, 6)) {
            return true;
        }

        const message = version
            ? `${feature} requires winapp CLI v0.6.0 or newer.`
            : `Unable to determine winapp CLI version. Ensure winapp CLI v0.6.0 or newer is installed.`;
        vscode.window.showWarningMessage(message);
        return false;
    }

    private async ensureWinAppV070Support(feature: string): Promise<boolean> {
        const version = await this.winAppCli.getVersion();
        if (await this.winAppCli.supportsV070Features()) {
            return true;
        }

        const message = version
            ? `${feature} requires winapp CLI v0.7.0 or newer.`
            : `Unable to determine winapp CLI version. Ensure winapp CLI v0.7.0 or newer is installed.`;
        vscode.window.showWarningMessage(message);
        return false;
    }

    private async promptRequiredInput(prompt: string, placeHolder: string): Promise<string | undefined> {
        const value = await vscode.window.showInputBox({
            prompt,
            placeHolder,
            ignoreFocusOut: true,
            validateInput: input => input.trim() ? null : `${placeHolder} is required`
        });
        return value?.trim() || undefined;
    }

    private async ensureUiV050Support(): Promise<boolean> {
        const version = await this.winAppCli.getVersion();
        if (await this.winAppCli.supportsVersion(0, 5)) {
            return true;
        }

        const message = version
            ? 'This UI automation command requires winapp CLI v0.5.0 or newer.'
            : 'Unable to determine winapp CLI version. Ensure winapp CLI v0.5.0 or newer is installed.';
        vscode.window.showWarningMessage(message);
        return false;
    }

    // ============================================
    // Parity commands with the official Microsoft WinApp VS Code extension
    // ============================================

    /**
     * Auto-generate all required app icon assets from a single source image
     * (PNG, JPG, GIF, BMP, or SVG). Wraps `winapp manifest update-assets`.
     */
    public async manifestUpdateAssets(projectUri?: vscode.Uri): Promise<void> {
        const projectPath = projectUri ? path.dirname(projectUri.fsPath) :
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

        const imageUris = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            filters: {
                'Source images': ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg']
            },
            title: 'Select source image to generate manifest assets from'
        });
        if (!imageUris || imageUris.length === 0) { return; }

        const manifestPath = projectPath ? await this.findManifest(projectPath) : undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Generating manifest assets...',
            cancellable: false
        }, async () => {
            await this.winAppCli.manifestUpdateAssets(imageUris[0].fsPath, manifestPath, projectPath);
        });
    }

    /**
     * Run a Windows SDK tool (makeappx, signtool, mt, makepri) with custom
     * arguments. Wraps `winapp tool <name> -- <args>`.
     */
    public async runSdkTool(): Promise<void> {
        const toolName = await vscode.window.showQuickPick(
            [
                { label: 'makeappx', description: 'Create or extract MSIX packages' },
                { label: 'signtool', description: 'Sign packages and executables' },
                { label: 'mt', description: 'Manifest tool' },
                { label: 'makepri', description: 'Build the package resource index' },
            ],
            { placeHolder: 'Select an SDK tool to run' }
        );
        if (!toolName) { return; }

        const argsInput = await vscode.window.showInputBox({
            prompt: `Arguments to pass to ${toolName.label} (leave empty for help)`,
            placeHolder: '/?',
            ignoreFocusOut: true
        });
        if (argsInput === undefined) { return; }

        const args = this.parseAppArgs(argsInput);

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Running ${toolName.label}...`,
            cancellable: false
        }, async () => {
            try {
                const output = await this.winAppCli.tool(toolName.label, args);
                if (output) {
                    this.outputChannel.appendLine(`--- ${toolName.label} output ---`);
                    this.outputChannel.appendLine(output);
                    this.outputChannel.show();
                }
            } catch (error) {
                vscode.window.showErrorMessage(`${toolName.label} failed: ${error}`);
            }
        });
    }

    /**
     * Display paths to installed SDK components (winapp get-winapp-path).
     */
    public async getWinAppPath(): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Resolving WinApp SDK paths...',
            cancellable: false
        }, async () => {
            try {
                const output = await this.winAppCli.getSdkPaths();
                if (output) {
                    this.outputChannel.appendLine('--- WinApp SDK paths ---');
                    this.outputChannel.appendLine(output);
                    this.outputChannel.show();
                }
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to resolve SDK paths: ${error}`);
            }
        });
    }

    /**
     * Scaffold .vscode/launch.json and .vscode/tasks.json with the recommended
     * `winapp` debug configuration and a build pre-launch task. Mirrors the
     * sample shown in the Microsoft WinApp VS Code extension blog post.
     */
    public async configureWinAppDebug(projectUri?: vscode.Uri): Promise<void> {
        const workspaceFolder = projectUri
            ? vscode.workspace.getWorkspaceFolder(projectUri)
            : vscode.workspace.workspaceFolders?.[0];

        if (!workspaceFolder) {
            vscode.window.showErrorMessage('No workspace folder is open. Open a folder first.');
            return;
        }

        const projectKindPick = await vscode.window.showQuickPick(
            [
                { label: '.NET (C# / WinUI 3 / WPF / WinForms)', value: 'dotnet' as const, description: 'Uses `dotnet build` and the C# debugger (coreclr)' },
                { label: 'C / C++ (CMake or MSBuild)', value: 'cpp' as const, description: 'Uses MSBuild and the cppvsdbg debugger' },
                { label: 'Node.js / Electron', value: 'node' as const, description: 'Uses npm/yarn build and the node debugger' },
                { label: 'Other (no preLaunchTask)', value: 'other' as const, description: 'Just adds the winapp debug config' },
            ],
            { placeHolder: 'Select your project type' }
        );
        if (!projectKindPick) { return; }

        const vscodeDir = path.join(workspaceFolder.uri.fsPath, '.vscode');
        try {
            await fs.promises.mkdir(vscodeDir, { recursive: true });
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to create .vscode folder: ${error}`);
            return;
        }

        const buildTaskLabel = 'winapp: build';

        const projectMode = projectKindPick.value === 'dotnet' && projectUri !== undefined;
        const buildTask = projectMode ? undefined : this.buildTaskForKind(projectKindPick.value, buildTaskLabel);

        const launchConfig: Record<string, unknown> = {
            type: 'winapp',
            request: 'launch',
            name: 'WinApp: Launch and Attach',
            ...(projectMode && {
                input: projectUri.fsPath,
                configuration: vscode.workspace.getConfiguration(CONFIG.SECTION).get<string>(CONFIG.DEFAULT_CONFIGURATION, DEFAULTS.CONFIGURATION)
            }),
        };

        if (buildTask) {
            launchConfig.preLaunchTask = buildTaskLabel;
        }

        switch (projectKindPick.value) {
            case 'cpp':
                launchConfig.debuggerType = 'cppvsdbg';
                break;
            case 'node':
                launchConfig.debuggerType = 'node';
                break;
            // dotnet/other use the default coreclr debugger
        }

        try {
            const launchPath = path.join(vscodeDir, 'launch.json');
            await this.mergeJsonArrayFile(launchPath, {
                version: '0.2.0',
                configurations: [],
            }, 'configurations', launchConfig, (existing) => existing.name === launchConfig.name);

            if (buildTask) {
                const tasksPath = path.join(vscodeDir, 'tasks.json');
                await this.mergeJsonArrayFile(tasksPath, {
                    version: '2.0.0',
                    tasks: [],
                }, 'tasks', buildTask, (existing) => existing.label === buildTaskLabel);
            }

            const action = await vscode.window.showInformationMessage(
                buildTask
                    ? 'WinApp debug configuration and build task added to .vscode/launch.json and .vscode/tasks.json.'
                    : 'WinApp debug configuration added to .vscode/launch.json.',
                'Open launch.json'
            );

            if (action === 'Open launch.json') {
                const doc = await vscode.workspace.openTextDocument(path.join(vscodeDir, 'launch.json'));
                await vscode.window.showTextDocument(doc);
            }
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to write debug configuration: ${error}`);
        }
    }

    /**
     * Returns the recommended pre-launch build task for the given project
     * kind, or `undefined` when no automated build is appropriate.
     */
    private buildTaskForKind(kind: 'dotnet' | 'cpp' | 'node' | 'other', label: string): Record<string, unknown> | undefined {
        switch (kind) {
            case 'dotnet':
                return {
                    label,
                    command: 'dotnet',
                    type: 'process',
                    args: ['build', '${workspaceFolder}'],
                    problemMatcher: '$msCompile',
                    group: { kind: 'build', isDefault: true },
                };
            case 'cpp':
                return {
                    label,
                    command: 'msbuild',
                    type: 'process',
                    args: ['${workspaceFolder}', '/t:Build', '/p:Configuration=Debug'],
                    problemMatcher: '$msCompile',
                    group: { kind: 'build', isDefault: true },
                };
            case 'node':
                return {
                    label,
                    command: 'npm',
                    type: 'shell',
                    args: ['run', 'build'],
                    problemMatcher: [],
                    group: { kind: 'build', isDefault: true },
                };
            case 'other':
            default:
                return undefined;
        }
    }

    /**
     * Read or create a JSON file shaped as `{ <arrayKey>: [...] }`, then
     * append `entry` to the array unless an existing element already matches
     * `matches(existing)`. Preserves any unrelated keys in the file.
     */
    private async mergeJsonArrayFile(
        filePath: string,
        defaultShape: Record<string, unknown>,
        arrayKey: string,
        entry: Record<string, unknown>,
        matches: (existing: Record<string, unknown>) => boolean
    ): Promise<void> {
        let parsed: Record<string, unknown> = { ...defaultShape };

        try {
            const raw = await fs.promises.readFile(filePath, 'utf-8');
            const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"])\/\/.*$/gm, '$1');
            const existing = JSON.parse(stripped);
            if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
                parsed = existing as Record<string, unknown>;
            }
        } catch {
            // File missing or unparseable — fall back to the default shape.
        }

        const list = Array.isArray(parsed[arrayKey])
            ? (parsed[arrayKey] as Record<string, unknown>[])
            : [];

        const alreadyPresent = list.some(matches);
        if (!alreadyPresent) {
            list.push(entry);
        }
        parsed[arrayKey] = list;

        if (parsed.version === undefined && defaultShape.version !== undefined) {
            parsed.version = defaultShape.version;
        }

        await fs.promises.writeFile(filePath, JSON.stringify(parsed, null, 4) + '\n', 'utf-8');
    }

    /**
     * Dispose of resources
     */
    public dispose(): void {
        this.outputChannel.dispose();
    }
}
