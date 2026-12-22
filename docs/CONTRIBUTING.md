# Contributing to WinDev Helper

Thank you for your interest in contributing to WinDev Helper! This document provides guidelines and instructions for contributing.

## Code of Conduct

Please be respectful and constructive in all interactions. We welcome contributors of all experience levels.

## Getting Started

### Prerequisites

- An up-to-date Node.js 22 (22.12+) or later (see `.nvmrc`)
- Visual Studio Code 1.108.1 or later
- Git
- Windows and the .NET 10 SDK or later for packaging the native XAML preview host

### Setting Up the Development Environment

1. **Fork and clone the repository**

   ```bash
   git clone https://github.com/YOUR_USERNAME/windev-helper.git
   cd windev-helper
   ```

2. **Install dependencies**

   ```bash
   npm ci
   ```

3. **Open in VS Code**

   ```bash
   code .
   ```

4. **Build the extension**

   ```bash
   npm run compile
   ```

### Running the Extension

1. Press `F5` to launch the Extension Development Host
2. A new VS Code window opens with the extension loaded
3. Test your changes in this window

### Running Tests

```bash
npm test
```

For the release-foundation regression tests:

```bash
npm run compile-tests
npx vscode-test --grep "Release foundation" --timeout 15000
```

These cover CLI version gates, stdout/stderr separation, Store failure and submission notifications, resource-based project selection, and the absence of hard extension dependencies. They do not publish Store submissions or install development tools.

---

## Project Structure

```
windev-helper/
├── src/
│   ├── extension.ts          # Extension entry point (uses ServiceLocator)
│   ├── serviceLocator.ts     # Dependency injection container
│   ├── constants.ts          # Centralized constants and configuration keys
│   ├── cancellation.ts       # Cancellation utilities for async operations
│   ├── winAppCli.ts          # WinApp CLI wrapper
│   ├── projectManager.ts     # Project detection and management
│   ├── buildManager.ts       # Build operations (with cancellation support)
│   ├── packageManager.ts     # MSIX packaging
│   ├── templateManager.ts    # Project/item templates (with MVVM setup)
│   ├── statusBarManager.ts   # Status bar items (event-based sync)
│   ├── debugConfigurationProvider.ts  # Debug configuration
│   └── test/
│       └── extension.test.ts # Tests
├── docs/                     # Documentation
├── images/                   # Extension icons
├── package.json              # Extension manifest
├── tsconfig.json             # TypeScript configuration
└── README.md                 # Main readme
```

### Key Architecture Patterns

- **Service Locator**: All managers are accessed via `ServiceLocator.instance` for cleaner dependency management
- **Event-Based Communication**: `BuildManager` emits events, `StatusBarManager` subscribes
- **Cancellation Support**: Long-running operations accept `CancellationToken` parameters
- **Global Usings**: Template manager automatically sets up MVVM imports

---

## Making Changes

### Branching Strategy

- `main` - Stable release branch
- `develop` - Development branch
- `feature/*` - Feature branches
- `bugfix/*` - Bug fix branches

### Creating a Feature Branch

```bash
git checkout develop
git pull origin develop
git checkout -b feature/my-new-feature
```

### Commit Messages

Use conventional commit format:

```
type(scope): description

[optional body]

[optional footer]
```

Types:

- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code style changes (formatting)
- `refactor`: Code refactoring
- `test`: Adding/updating tests
- `chore`: Maintenance tasks

Examples:

```
feat(templates): add support for WinUI library templates

fix(debug): resolve breakpoint binding issue on ARM64

docs(readme): update installation instructions
```

---

## Coding Guidelines

### TypeScript Style

- Use TypeScript strict mode
- Prefer `const` over `let`
- Use async/await over callbacks
- Add JSDoc comments for public APIs
- Follow existing code style

### Example

```typescript
/**
 * Creates a new WinUI project.
 * @param name - The project name
 * @param options - Creation options
 * @returns The path to the created project
 */
public async createProject(
    name: string, 
    options: ProjectOptions
): Promise<string> {
    // Implementation
}
```

### ESLint

Run linting before committing:

```bash
npm run lint
```

Fix auto-fixable issues:

```bash
npm run lint -- --fix
```

---

## Testing

### Writing Tests

Add tests in `src/test/`:

```typescript
import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
    test('Sample test', async () => {
        const result = await someFunction();
        assert.strictEqual(result, expectedValue);
    });
});
```

### Running Tests

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage
```

---

## Documentation

### Updating Documentation

- Keep README.md up to date
- Update relevant docs in the `docs/` folder
- Add JSDoc comments to new public APIs
- Include examples where helpful

### Adding New Documentation

1. Create the markdown file in `docs/`
2. Add a link in `docs/README.md`
3. Follow the existing documentation style

---

## Pull Requests

### Before Submitting

1. Ensure all tests pass
2. Run linting
3. Update documentation if needed
4. Add yourself to CONTRIBUTORS if not already listed

### Creating a Pull Request

1. Push your branch to your fork
2. Open a PR against the `develop` branch
3. Fill out the PR template
4. Link any related issues

### PR Template

```markdown
## Description

Brief description of changes

## Type of Change

- [ ] Bug fix
- [ ] New feature
- [ ] Documentation update
- [ ] Refactoring

## Testing

Describe how you tested the changes

## Checklist

- [ ] Tests pass
- [ ] Linting passes
- [ ] Documentation updated
- [ ] Commit messages follow convention
```

---

## Issue Reporting

### Bug Reports

Include:

- VS Code version
- Extension version
- Operating system
- Steps to reproduce
- Expected behavior
- Actual behavior
- Error messages/logs

### Feature Requests

Include:

- Use case description
- Proposed solution
- Alternative solutions considered
- Additional context

---

## Release Process

### One-time trusted publishing setup

[Publish Extension](../.github/workflows/publish.yml) uses GitHub Actions OIDC, not stored marketplace tokens. Before the first release:

1. Create the [GitHub environment](https://github.com/alvinashcraft/windev-helper/settings/environments) named `publish`. Require reviewer approval and restrict deployments to release tags. Protect the tags and review changes to the workflow.
2. In [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage), open publisher `alvinashcraft` and create a **Trusted Publishing** policy.
3. In [Open VSX Trusted Publishers](https://open-vsx.org/user-settings/trusted-publishers), select namespace `alvinashcraft`, extension `windev-helper`, and provider **GitHub Actions**. This requires namespace ownership, a signed publisher agreement, and an active published version.

Use these exact values for **both** policies:

| Field | Value |
| --- | --- |
| Owner | `alvinashcraft` |
| Repository | `windev-helper` |
| Workflow filename | `publish.yml` |
| Environment | `publish` |

Update both policies if the workflow or environment is renamed. See the [Marketplace setup guide](https://developer.microsoft.com/blog/trusted-publishing-visual-studio-marketplace/) and [Open VSX setup guide](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing).

### Releasing a version

1. Update the version in `package.json` and `package-lock.json`, update `CHANGELOG.md`, and merge the release PR into `main`.
2. For local verification only, run `npm test` and `npm run package` on Windows. Use `npm run package:prerelease` to inspect a pre-release package. These commands do not publish.
3. Push a new tag for the reviewed commit matching the manifest version, e.g. `4.8.0` or `v4.8.0`. For a pre-release, append `-pre` to the tag only. Use a distinct numeric version for each marketplace upload.
4. The tag workflow runs tests on Windows, packages the extension with its native preview host, and attaches the VSIX to a **draft** GitHub release. This does not publish to either registry. Review the notes, tag, release channel, and attached file **before** publishing the draft: this repository uses [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases).
5. Publish the draft in GitHub. The release workflow downloads the attached VSIX without rebuilding, verifies its identity, version, channel, and native host, then publishes that file to Marketplace first and Open VSX second. Only those two jobs have `id-token: write`. Approve the `publish` deployments if prompted.
6. Verify the version on both registries. If a job fails, fix the issue and re-run **failed jobs**, not already successful publishes. Retire any legacy publishing tokens only after verifying the first trusted release.

---

## Getting Help

- Open a discussion on GitHub
- Check existing issues
- Review the documentation

---

## License

By contributing, you agree that your contributions will be licensed under the MIT License.

---

Thank you for contributing to WinDev Helper! 🎉
