# Security policy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/chakra3301/OrionTerminal/security/advisories/new) for suspected security problems in Orion Studio. Examples include unexpected file access, a plugin exceeding its grants, credential exposure or content reaching an unintended provider.

Please keep the details out of public issues, discussions, pull requests and public branches. For an ordinary crash or rendering bug with no sensitive impact, use the [bug report form](https://github.com/chakra3301/OrionTerminal/issues/new?template=bug_report.yml).

## What helps investigation

- The Studio tag or commit, macOS version, processor and affected app or plugin.
- The smallest steps that reproduce the problem using dummy files and test data.
- What you expected, what happened, which permissions you granted and what data or actions could be affected.
- Whether the issue occurs with a new, disposable project. Avoid testing on anyone else's data or accounts.

Use placeholders for paths, project names and account identifiers. Omit API keys, cookies, CLI authentication files, private prompts, transcripts, databases and backups, even in a private report. If a credential was exposed, revoke it with the provider before sharing a redacted example.

## Scope

Orion Studio is in alpha. Include the exact revision you tested, especially for older Orion Terminal builds. [Version history](docs/README.md#versions) distinguishes tagged source from development changes.

The local sign-in lock does not encrypt the database, backups or recovery drafts. Providers can receive context from a request, and approved tools can modify files. See [provider settings](docs/setup-and-verification.md#connect-your-ai), [background uploads](docs/setup-and-verification.md#background-uploads) and [data recovery](BETA.md#protect-your-work) for expected behavior.
