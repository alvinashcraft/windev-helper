// WinDev Helper - Windows App Development CLI Integration
// Copyright (c) WinDev Helper Contributors. All rights reserved.
// Licensed under the MIT License.

import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { CONFIG, OUTPUT_CHANNELS } from './constants';
import { runCancellableProcess } from './cancellation';

export type RestoreTarget =
    | { kind: 'dotnet'; projectFile: string; workingDir: string }
    | { kind: 'winapp'; workingDir: string | undefined };

export type ClickModifier = 'ctrl' | 'shift' | 'alt';

export interface RecordingOptions {
    audio?: boolean;
    padding?: number;
    background?: string;
}

/** A blank override keeps the manifest version; winapp requires four unsigned 16-bit numbers otherwise. */
export function validatePackageVersion(input: string): string | undefined {
    const version = input.trim();
    if (version && (!/^\d+(\.\d+){3}$/.test(version) || version.split('.').some(part => Number(part) > 65535))) {
        return 'Enter four numbers from 0 to 65535, such as 1.2.3.4, or leave blank.';
    }
    return undefined;
}

/** Selects the restore tool without requiring a winapp.yaml for .NET projects. */
export function resolveRestoreTarget(
    projectPath: string | undefined,
    workspaceDir: string | undefined,
    discoveredProjectFile?: string
): RestoreTarget {
    const explicitProjectFile = projectPath?.toLowerCase().endsWith('.csproj') ? projectPath : undefined;
    const projectFile = explicitProjectFile ?? discoveredProjectFile;
    if (projectFile) {
        return {
            kind: 'dotnet',
            projectFile,
            workingDir: path.dirname(projectFile)
        };
    }
    return {
        kind: 'winapp',
        workingDir: projectPath || workspaceDir
    };
}

/**
 * Wrapper for the Windows App Development CLI (winapp)
 * Provides methods to interact with the CLI for various WinUI development tasks
 */
export class WinAppCli {
    private readonly outputChannel: vscode.OutputChannel;
    private readonly winAppPath: string;

    constructor() {
        this.outputChannel = vscode.window.createOutputChannel(OUTPUT_CHANNELS.WINAPP_CLI);
        this.winAppPath = this.getCliPath();
    }

    /**
     * Gets the path to the winapp CLI executable
     * @returns The CLI path from configuration or default
     */
    private getCliPath(): string {
        const config = vscode.workspace.getConfiguration(CONFIG.SECTION);
        const customPath = config.get<string>(CONFIG.WINAPP_CLI_PATH);
        return customPath || 'winapp';
    }

    /** Arg keys whose values should be redacted in logs */
    private static readonly SENSITIVE_ARG_KEYS = new Set([
        '--clientSecret', '--cert-password', '-p', '--password',
        '--certificatePassword'
    ]);

    /** Cached parsed CLI version (major, minor, patch). `null` once detection has failed. */
    private cachedVersion: { major: number; minor: number; patch: number } | null | undefined;

    /**
     * Build a display-safe version of the command by redacting values
     * that follow known sensitive flags. Anything after a bare `--`
     * separator is treated as application passthrough and fully redacted,
     * because we cannot know whether it contains secrets such as API keys
     * or connection strings.
     */
    private redactArgs(args: string[]): string[] {
        const redacted: string[] = [];
        let inPassthrough = false;
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (inPassthrough) {
                redacted.push('********');
                continue;
            }
            redacted.push(arg);
            if (arg === '--') {
                inPassthrough = true;
                continue;
            }
            if (WinAppCli.SENSITIVE_ARG_KEYS.has(arg) && i + 1 < args.length) {
                redacted.push('********');
                i++; // skip the actual value
            }
        }
        return redacted;
    }

    /**
     * Parse a semantic version string of the form `MAJOR.MINOR.PATCH[-pre]`.
     * Returns `null` if the input does not match.
     */
    private parseSemver(input: string): { major: number; minor: number; patch: number } | null {
        // `winapp --version` may emit an extra "update available" banner (v0.3.2+)
        // on the first run of the day. Prefer a line that is *only* a version
        // string (optionally prefixed with `v` or suffixed with a prerelease tag)
        // so the banner's version can't be mistaken for the installed one.
        const versionLine = input
            .split(/\r?\n/)
            .map(l => l.trim())
            .find(l => /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(l));
        const match = versionLine?.match(/(\d+)\.(\d+)\.(\d+)/);
        if (!match) {
            return null;
        }
        return {
            major: parseInt(match[1], 10),
            minor: parseInt(match[2], 10),
            patch: parseInt(match[3], 10),
        };
    }

    /**
     * Detect and cache the installed winapp CLI version. Returns `null` if
     * the CLI is not available or the version cannot be parsed.
     */
    public async getVersion(): Promise<{ major: number; minor: number; patch: number } | null> {
        if (this.cachedVersion !== undefined) {
            return this.cachedVersion;
        }
        try {
            const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.tmpdir();
            const output = await this.execute('--version', [], cwd);
            this.cachedVersion = this.parseSemver(output.trim());
        } catch {
            this.cachedVersion = null;
        }
        return this.cachedVersion;
    }

    /**
     * Returns `true` when the installed winapp CLI supports forwarding
     * application arguments after `--` (introduced in v0.3.1). When the
     * version cannot be determined, returns `true` so the caller is not
     * blocked, since unsupported syntax will surface as a CLI error.
     */
    public async supportsRunAppArgs(): Promise<boolean> {
        const v = await this.getVersion();
        if (!v) {
            return true;
        }
        return this.supportsVersion(0, 3, 1);
    }

    /**
     * Returns `true` when the installed winapp CLI supports the `--focus`
     * flag on `ui screenshot` (introduced in v0.3.2). When the version cannot
     * be determined, returns `false` so the flag is not passed to an older CLI
     * that would reject it.
     */
    public async supportsScreenshotFocus(): Promise<boolean> {
        return this.supportsVersion(0, 3, 2);
    }

    /**
     * Returns `true` when the installed winapp CLI supports v0.4.0 features
     * used by this extension (`ui list-windows --show-hidden`, `ui hover`).
     */
    public async supportsUiV040Features(): Promise<boolean> {
        return this.supportsVersion(0, 4);
    }

    /**
     * Returns `true` when the installed winapp CLI supports v0.7.0 features
     * used by this extension (`pack` project mode, `find-api`, `run --aot`).
     */
    public async supportsV070Features(): Promise<boolean> {
        return this.supportsVersion(0, 7);
    }

    /** Checks a minimum CLI version; unknown versions do not enable new features. */
    public async supportsVersion(major: number, minor: number, patch: number = 0): Promise<boolean> {
        const v = await this.getVersion();
        if (!v) {
            return false;
        }
        return v.major > major || (v.major === major &&
            (v.minor > minor || (v.minor === minor && v.patch >= patch)));
    }

    /** Rejects unsupported options rather than silently ignoring the user's selection. */
    public async requireV090(): Promise<void> {
        if (!await this.supportsVersion(0, 9)) {
            throw new Error('This operation requires winapp CLI v0.9.0 or newer (version must be detectable).');
        }
    }

    /**
     * Executes a winapp CLI command
     * @param command - The CLI command to execute
     * @param args - Arguments to pass to the command
     * @param cwd - Optional working directory
     * @returns Promise<string> - The command output
     * @throws Error if no workspace folder or command fails
     */
    public async execute(command: string, args: string[] = [], cwd?: string): Promise<string> {
        return (await this.executeWithResult(command, args, cwd)).stdout;
    }

    /** Executes a CLI command without mixing human-readable stderr with stdout payloads. */
    public async executeWithResult(command: string, args: string[] = [], cwd?: string): Promise<CliResult> {
        return new Promise((resolve, reject) => {
            const workingDir = cwd || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
            
            if (!workingDir) {
                reject(new Error('No workspace folder found'));
                return;
            }

            const fullArgs = [command, ...args];
            const safeArgs = this.redactArgs(fullArgs);
            const displayCommand = `${this.winAppPath} ${safeArgs.join(' ')}`;
            this.outputChannel.appendLine(`> ${displayCommand}`);
            this.outputChannel.show();

            // Use spawn with shell: false for security
            const process = cp.spawn(this.winAppPath, fullArgs, {
                cwd: workingDir,
                shell: false,
                windowsHide: true
            });

            let stdout = '';
            let stderr = '';

            process.stdout?.on('data', (data) => {
                const text = data.toString();
                stdout += text;
                this.outputChannel.append(text);
            });

            process.stderr?.on('data', (data) => {
                const text = data.toString();
                stderr += text;
                this.outputChannel.append(text);
            });

            process.on('close', (code) => {
                if (code === 0) {
                    resolve({ stdout, stderr });
                } else {
                    const errorMessage = stderr || `Command failed with exit code ${code}`;
                    this.outputChannel.appendLine(`Error: ${errorMessage}`);
                    reject(new Error(errorMessage));
                }
            });

            process.on('error', (error) => {
                this.outputChannel.appendLine(`Error: ${error.message}`);
                reject(error);
            });
        });
    }

    /**
     * Checks if the winapp CLI is installed and accessible
     */
    public async checkInstallation(): Promise<boolean> {
        try {
            await this.execute('--version');
            vscode.window.showInformationMessage('WinApp CLI is installed and ready to use.');
            return true;
        } catch {
            const action = await vscode.window.showErrorMessage(
                'WinApp CLI is not installed or not in PATH. Please install it to use WinUI development features.',
                'Learn More'
            );
            if (action === 'Learn More') {
                vscode.env.openExternal(vscode.Uri.parse('https://github.com/microsoft/WinAppCli'));
            }
            return false;
        }
    }

    /**
     * Check if project is initialized with winapp
     * For winapp v0.2.0+: .NET projects configure packages in .csproj directly,
     * non-.NET projects use winapp.yaml
     */
    public isInitialized(workspacePath?: string): boolean {
        const workingDir = workspacePath || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!workingDir) {
            return false;
        }
        
        // Check for winapp.yaml (non-.NET projects) - search immediate dir and one level up
        const winappYamlPath = path.join(workingDir, 'winapp.yaml');
        if (fs.existsSync(winappYamlPath)) {
            return true;
        }
        
        // For .NET projects (v0.2.0+), check for .csproj with Windows App SDK packages.
        // Search recursively so projects in subfolders (e.g. src/*.csproj) are detected.
        const csprojFiles = this.findCsprojFiles(workingDir);
        for (const csprojPath of csprojFiles) {
            try {
                const content = fs.readFileSync(csprojPath, 'utf-8');
                if (content.includes('Microsoft.WindowsAppSDK') || content.includes('Microsoft.Windows.SDK.BuildTools')) {
                    return true;
                }
            } catch {
                // Ignore read errors
            }
        }
        
        return false;
    }

    /**
     * Recursively find .csproj files under a directory, skipping common
     * non-source folders (node_modules, bin, obj, .git, .vs) to keep the
     * search fast.
     */
    private findCsprojFiles(dir: string, depth: number = 0, maxDepth: number = 5): string[] {
        const results: string[] = [];
        if (depth > maxDepth) {
            return results;
        }

        const skipDirs = new Set(['node_modules', 'bin', 'obj', '.git', '.vs', '.winapp', 'packages']);

        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return results;
        }

        for (const entry of entries) {
            if (entry.isFile() && entry.name.endsWith('.csproj')) {
                results.push(path.join(dir, entry.name));
            } else if (entry.isDirectory() && !skipDirs.has(entry.name)) {
                results.push(...this.findCsprojFiles(path.join(dir, entry.name), depth + 1, maxDepth));
            }
        }

        return results;
    }

    /**
     * Initialize project with Windows SDK and App SDK
     * Note: As of winapp v0.2.0, init no longer generates a certificate automatically.
     * Use generateCertificate() separately if you need a dev signing certificate.
     * @param projectPath Optional path to the project directory
     * @param skipPrompts If true, uses --no-prompt flag to skip interactive prompts (default: true for non-interactive execution)
     */
    public async init(projectPath?: string, skipPrompts: boolean = true): Promise<boolean> {
        try {
            const args: string[] = [];
            // winapp v0.4.0+ requires an explicit base directory when using
            // --no-prompt/--use-defaults. Default to current directory when a
            // project path wasn't provided by the caller.
            const initPath = projectPath || (skipPrompts ? '.' : undefined);
            if (initPath) {
                args.push(initPath);
            }
            if (skipPrompts) {
                args.push('--no-prompt');
            }
            await this.execute('init', args, projectPath);
            
            // Offer to generate a certificate since init no longer does this automatically (v0.2.0+)
            const action = await vscode.window.showInformationMessage(
                'Project initialized with Windows SDK successfully. Would you like to generate a development certificate for signing?',
                'Generate Certificate',
                'Skip'
            );
            
            if (action === 'Generate Certificate') {
                await this.generateCertificate(undefined, projectPath);
            }
            
            return true;
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to initialize project: ${error}`);
            return false;
        }
    }

    /**
     * Restore packages and dependencies
     * Returns true if restore was successful or skipped, false if failed
     * Note: For .NET projects, packages are configured in .csproj and restored
     * with dotnet. winapp restore is reserved for winapp.yaml workspaces.
     */
    public async restore(projectPath?: string): Promise<boolean> {
        const workspaceDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        const explicitProjectFile = projectPath?.toLowerCase().endsWith('.csproj') ? projectPath : undefined;
        const candidateWorkingDir = explicitProjectFile ? path.dirname(explicitProjectFile) : (projectPath || workspaceDir);
        const discoveredProjectFile = !explicitProjectFile && candidateWorkingDir
            ? this.findCsprojFiles(candidateWorkingDir)[0]
            : undefined;
        const target = resolveRestoreTarget(projectPath, workspaceDir, discoveredProjectFile);

        if (target.kind === 'dotnet') {
            try {
                await this.executeDotnetRestore(target.projectFile);
                vscode.window.showInformationMessage('NuGet packages restored successfully.');
                return true;
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to restore NuGet packages: ${error}`);
                return false;
            }
        }

        const workingDir = target.workingDir;

        // Check if winapp workspace is initialized
        if (!this.isInitialized(workingDir)) {
            const action = await vscode.window.showWarningMessage(
                'WinApp workspace not initialized. No winapp.yaml or configured .NET project found. Would you like to initialize it now?',
                'Initialize',
                'Skip'
            );

            if (action === 'Initialize') {
                const initSuccess = await this.init(projectPath);
                if (!initSuccess) {
                    return false;
                }
            } else {
                return false;
            }
        }

        try {
            const args = projectPath ? [projectPath] : [];
            await this.execute('restore', args);
            vscode.window.showInformationMessage('Packages restored successfully.');
            return true;
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to restore packages: ${error}`);
            return false;
        }
    }

    /** Restore a .NET project without requiring a winapp.yaml file. */
    private async executeDotnetRestore(projectFile: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const args = ['restore', projectFile];
            this.outputChannel.appendLine(`> dotnet restore "${projectFile}"`);
            this.outputChannel.show();

            const process = cp.spawn('dotnet', args, {
                cwd: path.dirname(projectFile),
                shell: false,
                windowsHide: true
            });

            let stderr = '';
            process.stdout?.on('data', data => this.outputChannel.append(data.toString()));
            process.stderr?.on('data', data => {
                const text = data.toString();
                stderr += text;
                this.outputChannel.append(text);
            });
            process.on('close', code => {
                if (code === 0) {
                    resolve();
                } else {
                    reject(new Error(stderr || `dotnet restore failed with exit code ${code}`));
                }
            });
            process.on('error', reject);
        });
    }

    /**
     * Update packages and dependencies to latest versions
     */
    public async update(projectPath?: string): Promise<void> {
        try {
            const args = projectPath ? [projectPath] : [];
            await this.execute('update', args, projectPath);
            vscode.window.showInformationMessage('Packages updated successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to update packages: ${error}`);
        }
    }

    /**
     * Create MSIX packages from directories
     */
    public async package(options: PackageOptions): Promise<void> {
        const inputPaths = options.inputPaths?.length ? options.inputPaths
            : options.inputDirs?.length ? options.inputDirs
                : options.inputDir ? [options.inputDir] : [];
        const args = [...inputPaths];
        if (options.outputPath) { args.push('--output', options.outputPath); }
        if (options.manifestPath) { args.push('--manifest', options.manifestPath); }
        if (options.version?.trim()) {
            await this.requireV090();
            const error = validatePackageVersion(options.version);
            if (error) { throw new Error(error); }
            args.push('--version', options.version.trim());
        }
        if (options.certPath) { args.push('--cert', options.certPath); }
        if (options.certPassword) { args.push('--cert-password', options.certPassword); }
        if (options.generateCert) { args.push('--generate-cert'); }
        if (options.installCert) { args.push('--install-cert'); }
        if (options.selfContained) { args.push('--self-contained'); }
        if (options.noSign) { args.push('--no-sign'); }
        if (options.configuration) { args.push('--configuration', options.configuration); }
        if (options.architecture) { args.push('--arch', options.architecture); }
        if (options.framework) { args.push('--framework', options.framework); }
        if (options.noBuild) { args.push('--no-build'); }
        if (options.noRestore) { args.push('--no-restore'); }
        for (const property of options.properties ?? []) {
            args.push('--property', property);
        }

        const command = await this.supportsV070Features() ? 'pack' : 'package';
        await this.execute(command, args);
    }

    /**
     * Add temporary app identity for debugging
     */
    public async createDebugIdentity(projectPath?: string): Promise<void> {
        try {
            const args = projectPath ? [projectPath] : [];
            await this.execute('create-debug-identity', args);
            vscode.window.showInformationMessage('Debug identity created successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to create debug identity: ${error}`);
        }
    }

    /**
     * Generate and manage AppxManifest.xml files
     */
    public async manifest(action: 'generate' | 'validate', manifestPath?: string): Promise<void> {
        try {
            const args: string[] = [action];
            if (manifestPath) {
                args.push(manifestPath);
            }
            await this.execute('manifest', args);
            vscode.window.showInformationMessage(`Manifest ${action}d successfully.`);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to ${action} manifest: ${error}`);
        }
    }

    /**
     * Generate development certificates
     */
    public async generateCertificate(options?: CertificateOptions, cwd?: string): Promise<void> {
        try {
            const args: string[] = ['generate'];
            if (options?.subjectName) {
                args.push('-n', options.subjectName);
            }
            if (options?.outputPath) {
                args.push('-o', options.outputPath);
            }
            if (options?.password) {
                args.push('-p', options.password);
            }
            if (options?.exportCer) {
                args.push('--export-cer');
            }
            await this.execute('cert', args, cwd);
            vscode.window.showInformationMessage('Certificate generated successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to generate certificate: ${error}`);
        }
    }

    /**
     * Display information about a PFX certificate (v0.2.1+)
     * @param certPath Path to the .pfx certificate file
     * @param password Certificate password
     */
    public async certInfo(certPath: string, password?: string): Promise<string> {
        try {
            const args: string[] = ['info', certPath];
            if (password) {
                args.push('--password', password);
            }
            args.push('--json');
            return await this.execute('cert', args);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to get certificate info: ${error}`);
            return '';
        }
    }

    /**
     * Install development certificates
     */
    public async installCertificate(certPath: string): Promise<void> {
        try {
            await this.execute('cert', ['install', certPath]);
            vscode.window.showInformationMessage('Certificate installed successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to install certificate: ${error}`);
        }
    }

    /**
     * Sign MSIX packages and executables
     */
    public async sign(options: SignOptions): Promise<void> {
        try {
            const args: string[] = [];
            if (options.inputPath) {
                args.push('-i', options.inputPath);
            }
            if (options.certPath) {
                args.push('-c', options.certPath);
            }
            if (options.password) {
                args.push('-p', options.password);
            }
            if (options.timestampUrl) {
                args.push('-t', options.timestampUrl);
            }
            await this.execute('sign', args);
            vscode.window.showInformationMessage('Package signed successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to sign package: ${error}`);
        }
    }

    /**
     * Sign a package or executable with Azure Trusted Signing (v0.6.0+).
     * @param filePath Path to the executable, MSIX, or MSIX bundle to sign
     * @param options Azure signing account or metadata-file options
     */
    public async azureSign(filePath: string, options: AzureSignOptions = {}): Promise<void> {
        try {
            const hasAccountOptions = Boolean(
                options.subscription || options.resourceGroup || options.account || options.profile
            );
            if (options.metadataFile && hasAccountOptions) {
                vscode.window.showErrorMessage(
                    'Use either an Azure Trusted Signing metadata file or account options, not both.'
                );
                return;
            }

            const args: string[] = [filePath];
            if (options.subscription) {
                args.push('--subscription', options.subscription);
            }
            if (options.resourceGroup) {
                args.push('--resource-group', options.resourceGroup);
            }
            if (options.account) {
                args.push('--account', options.account);
            }
            if (options.profile) {
                args.push('--profile', options.profile);
            }
            if (options.metadataFile) {
                args.push('--metadata-file', options.metadataFile);
            }
            await this.execute('az-sign', args);
            vscode.window.showInformationMessage('File signed with Azure Trusted Signing successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to sign with Azure Trusted Signing: ${error}`);
        }
    }

    /** Searches samples and public Learn documentation using only the submitted question. */
    public async ask(question: string): Promise<CliResult> {
        await this.requireV090();
        return this.executeWithResult('ask', [question.trim()], os.tmpdir());
    }

    /**
     * Search WinUI controls and samples (v0.6.0+).
     * @param query Search phrase, or undefined to list controls
     * @param options Search result source and retrieval options
     */
    public async findUi(query?: string, options: FindUiOptions = {}): Promise<string> {
        try {
            const args: string[] = [];
            if (query?.trim()) {
                args.push(query.trim());
            }
            for (const id of options.ids ?? []) {
                args.push('--id', id);
            }
            if (options.list) {
                args.push('--list');
            }
            if (options.source) {
                args.push('--source', options.source);
            }
            if (options.maxResults !== undefined) {
                args.push('--max', options.maxResults.toString());
            }
            if (options.refresh) {
                args.push('--refresh');
            }
            return await this.execute('find-ui', args);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to find WinUI controls and samples: ${error}`);
            return '';
        }
    }

    /**
     * Search and inspect the Windows/WinRT API surface available to a project
     * or SDK scope (v0.7.0+).
     */
    public async findApi(options: FindApiOptions): Promise<string> {
        try {
            const args: string[] = [];
            if (options.command) {
                args.push(options.command);
            }
            for (const subject of options.subjects) {
                args.push(subject);
            }
            if (options.maxResults !== undefined) {
                args.push('--max', options.maxResults.toString());
            }
            if (options.filter) {
                args.push('--filter', options.filter);
            }
            if (options.all) {
                args.push('--all');
            }
            if (options.scan) {
                args.push('--scan');
            }
            if (options.project) {
                args.push('--project', options.project);
            }
            if (options.projectDir) {
                args.push('--project-dir', options.projectDir);
            }
            return await this.execute('find-api', args);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to find Windows APIs: ${error}`);
            return '';
        }
    }

    /**
     * Access Windows SDK tools
     */
    public async tool(toolName: string, args: string[] = []): Promise<string> {
        return this.execute('tool', [toolName, ...args]);
    }

    /**
     * Get paths to installed SDK components
     */
    public async getSdkPaths(): Promise<string> {
        try {
            return await this.execute('get-winapp-path');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to get SDK paths: ${error}`);
            return '';
        }
    }

    // ============================================
    // Microsoft Store Commands (v0.2.0+)
    // Uses 'winapp store' subcommand which wraps msstore CLI
    // ============================================

    /**
     * Configure Microsoft Store credentials
     * Sets up authentication for Store operations
     */
    public async storeConfigure(options: StoreConfigureOptions): Promise<void> {
        const args: string[] = ['reconfigure'];
        if (options.tenantId) {
            args.push('--tenantId', options.tenantId);
        }
        if (options.sellerId) {
            args.push('--sellerId', options.sellerId);
        }
        if (options.clientId) {
            args.push('--clientId', options.clientId);
        }
        if (options.clientSecret) {
            args.push('--clientSecret', options.clientSecret);
        }
        if (options.certificateThumbprint) {
            args.push('--certificateThumbprint', options.certificateThumbprint);
        }
        if (options.certificateFilePath) {
            args.push('--certificateFilePath', options.certificateFilePath);
        }
        if (options.certificatePassword) {
            args.push('--certificatePassword', options.certificatePassword);
        }
        await this.execute('store', args);
    }

    /**
     * List all applications in the Microsoft Store account
     */
    public async storeListApps(): Promise<string> {
        const result = await this.executeWithResult('store', ['apps', 'list']);
        return this.storeDisplayOutput(result);
    }

    /**
     * Get submission status for a Store app
     * @param productId The Store product ID
     */
    public async storeGetSubmissionStatus(productId: string): Promise<string> {
        const result = await this.executeWithResult('store', ['submission', 'status', productId]);
        return this.storeDisplayOutput(result);
    }

    private storeDisplayOutput(result: CliResult): string {
        return [result.stdout, result.stderr].filter(text => text.length > 0).join('\n');
    }

    /** Starts interactive Store initialization in a task terminal for Partner Center app selection. */
    public async storeInit(projectPath: string): Promise<void> {
        const task = new vscode.Task(
            { type: 'windev-helper-store-init' },
            vscode.workspace.getWorkspaceFolder(vscode.Uri.file(projectPath)) ?? vscode.TaskScope.Workspace,
            'Initialize Microsoft Store', 'WinDev',
            new vscode.ProcessExecution(this.winAppPath, ['store', 'init', projectPath], { cwd: projectPath })
        );
        task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, focus: true };
        await vscode.tasks.executeTask(task);
    }

    /** Gets machine-readable app or submission metadata on stdout. */
    public async storeGetDetails(productId: string, kind: 'apps' | 'submission'): Promise<string> {
        return this.execute('store', [kind, 'get', productId]);
    }

    /** Polls a submission until complete; returns false if the user cancels. */
    public async storePoll(productId: string, token: vscode.CancellationToken): Promise<boolean> {
        const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!cwd) { throw new Error('Open a workspace before polling a Store submission.'); }
        const result = await runCancellableProcess({
            command: this.winAppPath, args: ['store', 'submission', 'poll', productId],
            cwd, token, outputChannel: this.outputChannel, showOutput: true
        });
        if (result.error) { throw result.error; }
        return !result.cancelled;
    }

    /** Embeds a sparse package identity into an executable or side-by-side manifest. */
    public async embedIdentity(target: string, manifest: string): Promise<void> {
        await this.execute('embed-identity', [target, '--manifest', manifest], path.dirname(target));
    }

    /**
     * Publish application to Microsoft Store
     * @param options Publishing options
     */
    public async storePublish(options: StorePublishOptions): Promise<void> {
        const args: string[] = ['publish'];
        if (options.projectPath) {
            args.push(options.projectPath);
        }
        if (options.inputDirectory) {
            args.push('--inputDirectory', options.inputDirectory);
        }
        if (options.replacePackages) {
            // Probe the wrapped Store binary, not winapp or a standalone msstore on PATH.
            const output = await this.execute('store', ['--', '--version'], options.projectPath);
            const version = /^v?(\d+)\.(\d+)\.(\d+)(?:\.\d+)?(?:\+[\w.-]+)?\s*$/m.exec(output);
            if (!version || !(Number(version[1]) > 0 || Number(version[2]) > 4 ||
                (Number(version[2]) === 4 && Number(version[3]) >= 5))) {
                throw new Error('Replacing all packages requires Microsoft Store Developer CLI 0.4.5 or later through winapp store. No submission was created.');
            }
            args.push('--replacePackages');
        }
        if (options.appId) {
            args.push('--appId', options.appId);
        }
        if (options.flightId) {
            args.push('--flightId', options.flightId);
        }
        if (options.noCommit) {
            args.push('--noCommit');
        }
        if (options.rolloutPercentage !== undefined) {
            args.push('--packageRolloutPercentage', options.rolloutPercentage.toString());
        }
        await this.execute('store', args, options.projectPath);
    }

    /**
     * Package application for Microsoft Store submission
     * @param projectPath Path to the project
     * @param options Packaging options
     */
    public async storePackage(projectPath: string, options?: StorePackageOptions): Promise<void> {
        const args: string[] = ['package', projectPath];
        if (options?.output) {
            args.push('--output', options.output);
        }
        if (options?.arch) {
            args.push('--arch', options.arch.join(','));
        }
        if (options?.version) {
            args.push('--version', options.version);
        }
        await this.execute('store', args, projectPath);
    }

    // ============================================
    // External Catalog Command (v0.2.0+)
    // ============================================

    /**
     * Create an external catalog for asset management
     * @param outputPath Optional output directory for the catalog
     */
    public async createExternalCatalog(outputPath?: string): Promise<void> {
        try {
            const args: string[] = [];
            if (outputPath) {
                args.push(outputPath);
            }
            await this.execute('create-external-catalog', args);
            vscode.window.showInformationMessage('External catalog created successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to create external catalog: ${error}`);
        }
    }

    // ============================================
    // Run & Unregister Commands (v0.3.0+)
    // ============================================

    /**
        * Run an application as a packaged app (v0.3.0+) or directly from a
        * project (v0.6.0+). Project mode builds then launches the project;
        * folder mode registers a loose package and preserves LocalState.
     *
     * Throws when the underlying CLI invocation fails so callers (e.g. the
     * `winapp` debug provider) can short-circuit follow-up steps such as
    * debugger attach. With winapp CLI v0.5.0+, `--debug-output`
    * automatically triages WinUI stowed exceptions after a crash. Callers
    * are expected to surface a user-facing error.
     *
     * @param options Run options
     * @param cwd Optional working directory for the command
     */
    public async run(options: RunOptions, cwd?: string): Promise<void> {
        await this.executeRun(options, cwd);
        vscode.window.showInformationMessage(options.executionTarget === 'sandbox'
            ? 'Windows Sandbox run completed successfully.' : 'Packaged app launched successfully.');
    }

    /** Launches for IDE debugging and returns the exact process ID emitted by the CLI. */
    public async runForDebug(options: RunOptions, cwd: string): Promise<number> {
        if (options.executionTarget === 'sandbox') {
            throw new Error('Sandbox processes cannot be attached with the local debugger. Use Run in Windows Sandbox instead.');
        }
        if (!await this.supportsVersion(0, 6)) {
            throw new Error('Project-aware debugging requires winapp CLI v0.6.0 or newer.');
        }
        const supportsV070 = await this.supportsV070Features();
        if (options.aot && !supportsV070) {
            throw new Error('Native AOT debugging requires winapp CLI v0.7.0 or newer.');
        }
        const output = await this.executeRun({
            ...options, detach: true, withoutAlias: supportsV070, withAlias: false,
            debugOutput: false, symbols: false, noLaunch: false
        }, cwd, true);
        const result: unknown = JSON.parse(output);
        if (typeof result !== 'object' || result === null) {
            throw new Error('winapp run returned an invalid launch result.');
        }
        if ('Error' in result && result.Error) {
            throw new Error(String(result.Error));
        }
        if (('Sandbox' in result && result.Sandbox === true) ||
            ('ProcessScope' in result && result.ProcessScope !== 'host') ||
            ('ExecutionTarget' in result && typeof result.ExecutionTarget === 'object' &&
                result.ExecutionTarget !== null && 'Kind' in result.ExecutionTarget &&
                result.ExecutionTarget.Kind !== 'host')) {
            throw new Error('winapp returned a non-host process. Refusing local debugger attach.');
        }
        if (!('ProcessId' in result) || typeof result.ProcessId !== 'number' ||
            !Number.isInteger(result.ProcessId) || result.ProcessId <= 0) {
            throw new Error('winapp run did not return a valid process ID. The app may not have launched.');
        }
        return result.ProcessId;
    }

    private async executeRun(options: RunOptions, cwd?: string, json: boolean = false): Promise<string> {
        const inputPath = options.inputPath.trim();
        if (!inputPath) {
            throw new Error('An input path is required to run an app.');
        }

        const args: string[] = [inputPath];
        if (options.uniqueIdentity || (options.devTools && options.devTools !== 'auto')) {
            await this.requireV080Windows();
        }
        args.push(...await this.executionTargetArgs(options.executionTarget));
        if (options.uniqueIdentity) { args.push('--unique-identity'); }
        if (options.devTools && options.devTools !== 'auto') { args.push('--devtools', options.devTools); }
        if (options.manifest) {
            args.push('--manifest', options.manifest);
        }
        if (options.detach) {
            args.push('--detach');
        }
        if (options.unregisterOnExit) {
            args.push('--unregister-on-exit');
        }
        if (options.debugOutput) {
            args.push('--debug-output');
        }
        if (options.symbols) {
            args.push('--symbols');
        }
        if (options.outputAppxDirectory) {
            args.push('--output-appx-directory', options.outputAppxDirectory);
        }
        if (options.clean) {
            args.push('--clean');
        }
        if (options.noLaunch) {
            args.push('--no-launch');
        }
        if (options.withAlias) {
            args.push('--with-alias');
        }
        if (options.withoutAlias) {
            args.push('--without-alias');
        }
        if (options.runtime) {
            args.push('--runtime', options.runtime);
        }
        if (options.executable) {
            args.push('--executable', options.executable);
        }
        if (options.configuration) {
            args.push('--configuration', options.configuration);
        }
        if (options.architecture) {
            args.push('--arch', options.architecture);
        }
        if (options.framework) {
            args.push('--framework', options.framework);
        }
        if (options.noBuild) {
            args.push('--no-build');
        }
        if (options.noRestore) {
            args.push('--no-restore');
        }
        if (options.aot) {
            args.push('--aot');
        }
        for (const property of options.properties ?? []) {
            args.push('--property', property);
        }
        if (options.project) {
            args.push('--project', options.project);
        }
        if (json) {
            args.push('--json');
        }
        // v0.3.1+: pass application arguments after `--` so the CLI forwards them
        // verbatim to the launched app without requiring quote escaping.
        if (options.appArgs && options.appArgs.length > 0) {
            args.push('--', ...options.appArgs);
        }
        return this.execute('run', args, cwd);
    }

    /** Rejects Windows-only v0.8 operations before invoking an unsupported CLI. */
    public async requireV080Windows(): Promise<void> {
        if (process.platform !== 'win32') {
            throw new Error('This operation requires Windows.');
        }
        if (!await this.supportsVersion(0, 8)) {
            throw new Error('This operation requires winapp CLI v0.8.0 or newer (version must be detectable).');
        }
    }

    private async executionTargetArgs(target: ExecutionTarget = 'host'): Promise<string[]> {
        if (target === 'host') { return []; }
        await this.requireV080Windows();
        return ['--on', 'sandbox'];
    }

    /** Reports Sandbox prerequisites/readiness without starting or changing the guest. */
    public async sandboxStatus(): Promise<string> {
        await this.requireV080Windows();
        return this.execute('target', ['snapshot', 'sandbox', '--json'],
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.tmpdir());
    }

    /** Inspects a live WinUI tree or reports an element's XAML source, without attaching/injecting. */
    public async devToolsInspect(
        app: string, target: ExecutionTarget = 'host', selector?: string
    ): Promise<string> {
        await this.requireV080Windows();
        const args = selector ? ['get-source', selector] : ['inspect'];
        args.push('-a', app, ...await this.executionTargetArgs(target));
        return this.execute('devtools', args, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.tmpdir());
    }

    /** Searches an already-enabled WinUI or Reactor tree, optionally reporting live property values. */
    public async devToolsSearch(app: string, target: ExecutionTarget, query: string, fields: string): Promise<string> {
        await this.requireV080Windows();
        await this.requireV090();
        const args = ['search', query, '-a', app];
        if (fields) { args.push('--fields', fields); }
        args.push(...await this.executionTargetArgs(target));
        return this.execute('devtools', args, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.tmpdir());
    }

    /**
     * Unregister a sideloaded dev package (v0.3.0+)
     * Cleanup counterpart to `winapp run`.
     * @param packageName Optional package name to unregister
     * @param cwd Optional working directory for the command
     */
    public async unregister(packageName?: string, cwd?: string): Promise<void> {
        try {
            const args: string[] = [];
            if (packageName) {
                args.push(packageName);
            }
            await this.execute('unregister', args, cwd);
            vscode.window.showInformationMessage('Package unregistered successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to unregister package: ${error}`);
        }
    }

    // ============================================
    // Manifest Add Alias Command (v0.3.0+)
    // ============================================

    /**
     * Add an app execution alias to the manifest (v0.3.0+)
     * Adds a uap5:AppExecutionAlias so a packaged app can be launched by name.
     * @param alias The alias name (e.g., "myapp")
     * @param manifestPath Optional path to the manifest file
     * @param cwd Optional working directory for the command
     */
    public async manifestAddAlias(alias: string, manifestPath?: string, cwd?: string): Promise<void> {
        try {
            const args: string[] = ['add-alias', alias];
            if (manifestPath) {
                args.push('--manifest', manifestPath);
            }
            await this.execute('manifest', args, cwd);
            vscode.window.showInformationMessage(`App execution alias '${alias}' added to manifest.`);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to add alias: ${error}`);
        }
    }

    /**
     * Generate all required app icon assets from a single source image (v0.2.1+).
     * Wraps `winapp manifest update-assets <image>`. Accepts PNG, JPG, GIF, BMP,
     * or SVG sources.
     * @param imagePath Path to the source image
     * @param manifestPath Optional path to the manifest file
     * @param cwd Optional working directory for the command
     */
    public async manifestUpdateAssets(imagePath: string, manifestPath?: string, cwd?: string): Promise<void> {
        try {
            const args: string[] = ['update-assets', imagePath];
            if (manifestPath) {
                args.push('--manifest', manifestPath);
            }
            await this.execute('manifest', args, cwd);
            vscode.window.showInformationMessage('Manifest assets updated successfully.');
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to update manifest assets: ${error}`);
        }
    }

    // ============================================
    // UI Automation Commands (v0.3.0+)
    // ============================================

    /**
     * List all visible windows (v0.3.0+)
     * @param appName Optional app name filter
     */
    public async uiListWindows(appName?: string, showHidden: boolean = false, target: ExecutionTarget = 'host'): Promise<string> {
        try {
            const args: string[] = ['list-windows'];
            if (appName) {
                args.push('-a', appName);
            }
            if (showHidden) {
                args.push('--show-hidden');
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to list windows: ${error}`);
            return '';
        }
    }

    /**
     * Inspect the UI tree of a running app (v0.3.0+)
     * @param appName App name to inspect
     * @param interactive Whether to use interactive mode
     */
    public async uiInspect(appName: string, interactive: boolean = false, target: ExecutionTarget = 'host'): Promise<string> {
        try {
            const args: string[] = ['inspect', '-a', appName];
            if (interactive) {
                args.push('-i');
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to inspect UI: ${error}`);
            return '';
        }
    }

    /**
     * Take a screenshot of an app window (v0.3.0+)
     * @param appName App name to screenshot
     * @param outputPath Output file path for the screenshot
     * @param focus Bring the target window to the foreground first (`--focus`, v0.3.2+)
     */
    public async uiScreenshot(appName: string, outputPath: string, focus: boolean = false, target: ExecutionTarget = 'host'): Promise<void> {
        try {
            const args = ['screenshot', '-a', appName, '-o', outputPath];
            // v0.3.2+: bring the target window to the foreground before capture.
            if (focus) {
                args.push('--focus');
            }
            const { stderr } = await this.executeWithResult('ui', [...args, ...await this.executionTargetArgs(target)]);
            const warning = stderr.split(/\r?\n/).find(line => /entirely black/i.test(line));
            if (warning) {
                void vscode.window.showWarningMessage(`Screenshot saved to ${outputPath}. ${warning.trim()}`);
                return;
            }
            vscode.window.showInformationMessage(`Screenshot saved to ${outputPath}`);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to take screenshot: ${error}`);
        }
    }

    /**
     * Hover over a UI element to trigger tooltip/flyout behavior (v0.4.0+)
     * @param selector Semantic slug or text selector
     * @param appName Optional app name filter
     * @param dwellTime Optional dwell time in ms
     */
    public async uiHover(selector: string, appName?: string, dwellTime?: number, target: ExecutionTarget = 'host'): Promise<string> {
        try {
            const args: string[] = ['hover', selector];
            if (appName) {
                args.push('-a', appName);
            }
            if (dwellTime !== undefined) {
                args.push('--dwell-time', dwellTime.toString());
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to hover UI element: ${error}`);
            return '';
        }
    }

    /**
     * Send keyboard input to an app or UI element (v0.5.0+).
     * @param keys Text, named keys, or key chords to send
     * @param transport Keyboard injection transport
     * @param appName Optional app name filter
     * @param target Optional selector to focus before sending keys
     * @param allowSystemKeys Allow shell-reserved key combinations with send-input
     */
    public async uiSendKeys(
        keys: string,
        transport: 'post-message' | 'send-input',
        appName?: string,
        target?: string,
        allowSystemKeys: boolean = false,
        executionTarget: ExecutionTarget = 'host'
    ): Promise<string> {
        try {
            const args: string[] = ['send-keys', keys, '--via', transport];
            if (target) {
                args.push('--target', target);
            }
            if (appName) {
                args.push('-a', appName);
            }
            if (allowSystemKeys) {
                args.push('--allow-system-keys');
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(executionTarget)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to send keys: ${error}`);
            return '';
        }
    }

    /**
     * Click a UI element (v0.5.0+).
     * @param selector Semantic slug or text selector
     * @param appName Optional app name filter
     */
    public async uiClick(
        selector: string, appName?: string, target: ExecutionTarget = 'host', modifiers: readonly ClickModifier[] = []
    ): Promise<string> {
        try {
            const args: string[] = ['click', selector];
            if (appName) {
                args.push('-a', appName);
            }
            if (modifiers.length) {
                await this.requireV090();
                args.push('--modifiers', modifiers.join(','));
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to click UI element: ${error}`);
            return '';
        }
    }

    /**
     * Set the value of an editable UI element (v0.5.0+).
     * @param selector Semantic slug or text selector
     * @param value Value to assign; may be empty to clear the control
     * @param appName Optional app name filter
     */
    public async uiSetValue(selector: string, value: string, appName?: string, target: ExecutionTarget = 'host'): Promise<string> {
        try {
            const args: string[] = ['set-value', selector, value];
            if (appName) {
                args.push('-a', appName);
            }
            return await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to set UI element value: ${error}`);
            return '';
        }
    }

    /**
     * Record an app interaction session to MP4 (v0.5.0+).
     * @param appName App name, window title, or process ID to record
     * @param durationSeconds Positive recording duration in seconds
     * @param outputPath Destination MP4 file path
     */
    public async uiRecord(
        appName: string, durationSeconds: number, outputPath: string, target: ExecutionTarget = 'host',
        options: RecordingOptions = {}
    ): Promise<void> {
        try {
            const args = ['record', '-a', appName, '--duration-sec', durationSeconds.toString(), '--output', outputPath];
            if (options.audio || options.padding !== undefined || options.background) {
                await this.requireV090();
                if (options.audio) { args.push('--audio', target === 'sandbox' ? 'system' : 'app'); }
                if (options.padding !== undefined) { args.push('--padding', options.padding.toString()); }
                if (options.background) { args.push('--background', options.background); }
            }
            await this.execute('ui', [...args, ...await this.executionTargetArgs(target)]);
            vscode.window.showInformationMessage(`Recording saved to ${outputPath}`);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to record UI session: ${error}`);
        }
    }

    /**
     * Search for UI elements by name (v0.3.0+)
     * @param query Search query
     * @param appName App name to search in
     */
    public async uiSearch(query: string, appName: string, target: ExecutionTarget = 'host'): Promise<string> {
        try {
            return await this.execute('ui', ['search', query, '-a', appName, ...await this.executionTargetArgs(target)]);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to search UI elements: ${error}`);
            return '';
        }
    }

    /**
     * Dispose of resources
     */
    public dispose(): void {
        this.outputChannel.dispose();
    }
}

export interface PackageOptions {
    inputDir?: string;
    /**
     * One or more input folders. Supplying multiple folders (one per
     * architecture) creates an MSIX bundle. Takes precedence over `inputDir`.
     */
    inputDirs?: string[];
    /**
     * One or more layout folders, or one sparse appxmanifest.xml path. Takes
     * precedence over the legacy `inputDirs` and `inputDir` properties.
     */
    inputPaths?: string[];
    outputPath?: string;
    manifestPath?: string;
    /** One-run MSIX version override, without modifying the source manifest (v0.9.0+). */
    version?: string;
    certPath?: string;
    certPassword?: string;
    generateCert?: boolean;
    installCert?: boolean;
    selfContained?: boolean;
    noSign?: boolean;
    /** Project-mode build configuration (v0.7.0+ when input is a .csproj). */
    configuration?: 'Debug' | 'Release';
    /** Project-mode architecture (v0.7.0+ when input is a .csproj). */
    architecture?: 'x86' | 'x64' | 'arm64';
    /** Project-mode target framework for multi-targeted projects. */
    framework?: string;
    /** Project-mode build controls. */
    noBuild?: boolean;
    noRestore?: boolean;
    /** Project-mode MSBuild properties in Name=Value form. */
    properties?: string[];
}

/** Captured CLI streams; stderr can contain progress even when the command succeeds. */
export interface CliResult {
    stdout: string;
    stderr: string;
}

export interface CertificateOptions {
    subjectName?: string;
    outputPath?: string;
    password?: string;
    exportCer?: boolean;
}

export interface SignOptions {
    inputPath?: string;
    certPath?: string;
    password?: string;
    timestampUrl?: string;
}

export interface AzureSignOptions {
    subscription?: string;
    resourceGroup?: string;
    account?: string;
    profile?: string;
    metadataFile?: string;
}

export interface FindUiOptions {
    ids?: string[];
    list?: boolean;
    source?: 'gallery' | 'toolkit' | 'reactor' | 'core';
    maxResults?: number;
    refresh?: boolean;
}

export interface FindApiOptions {
    command?: 'members' | 'check-property' | 'enums' | 'packages' | 'stats' | 'refresh';
    subjects: string[];
    maxResults?: number;
    filter?: string;
    all?: boolean;
    scan?: boolean;
    project?: string;
    projectDir?: string;
}

// Microsoft Store options (v0.2.0+)

export interface StoreConfigureOptions {
    tenantId?: string;
    sellerId?: string;
    clientId?: string;
    clientSecret?: string;
    certificateThumbprint?: string;
    certificateFilePath?: string;
    certificatePassword?: string;
}

export interface StorePublishOptions {
    projectPath?: string;
    inputDirectory?: string;
    replacePackages?: boolean;
    appId?: string;
    flightId?: string;
    noCommit?: boolean;
    rolloutPercentage?: number;
}

export interface StorePackageOptions {
    output?: string;
    arch?: ('x86' | 'x64' | 'arm64')[];
    version?: string;
}

// Run options (v0.3.0+)

export type ExecutionTarget = 'host' | 'sandbox';
export type DevToolsMode = 'auto' | 'on' | 'headless' | 'off';

export interface RunOptions {
    /** Build-output folder or .csproj/.sln project input (v0.6.0+). */
    inputPath: string;
    /** Guest execution is opt-in and requires Windows and CLI v0.8.0+. */
    executionTarget?: ExecutionTarget;
    /** Auto omits the flag and preserves the CLI's context-specific default. */
    devTools?: DevToolsMode;
    /** Isolates package registration by checkout (v0.8.0+). */
    uniqueIdentity?: boolean;
    manifest?: string;
    detach?: boolean;
    unregisterOnExit?: boolean;
    debugOutput?: boolean;
    symbols?: boolean;
    /**
     * Output directory for the loose-layout package produced by
        * `winapp run`. Defaults to an `AppX` folder inside `inputPath`.
     */
    outputAppxDirectory?: string;
    /** Remove existing package application data before re-deploying. */
    clean?: boolean;
    /** Register the package or debug identity without launching the app. */
    noLaunch?: boolean;
    /** Launch through an App Execution Alias rather than AUMID activation. */
    withAlias?: boolean;
    withoutAlias?: boolean;
    runtime?: string;
    executable?: string;
    /** Project-mode build configuration. */
    configuration?: string;
    /** Project-mode architecture. */
    architecture?: 'x86' | 'x64' | 'arm64';
    /** Project-mode target framework for multi-targeted projects. */
    framework?: string;
    /** Project-mode build controls. */
    noBuild?: boolean;
    noRestore?: boolean;
    /** Build and run a Native AOT project configuration (v0.7.0+). */
    aot?: boolean;
    /** Project-mode MSBuild properties in Name=Value form. */
    properties?: string[];
    /** Select a project when the input is a solution or multi-project directory. */
    project?: string;
    /**
     * Application arguments forwarded to the launched app via `--` (v0.3.1+).
     * Each entry is passed as a separate argv element, no shell escaping required.
     */
    appArgs?: string[];
}
