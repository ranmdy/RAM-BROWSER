# Maintaining RAM Browser

## Repository access

The repository owner manages access. Never invite Codex, Claude or other automated assistants as collaborators, grant them repository roles or list them as co-authors. Use the human contributor’s own Git identity.

## Report an issue

Check [open issues](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aopen) and [previous fixes](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Afixes) first. Record the app version, platform, expected behavior and a minimal reproduction with sample data. Keep account names, credentials, private messages, exported browser data and local paths out of public reports.

## Review a change

1. Reproduce the issue in a disposable workspace. Follow the [local setup instructions](../README.md#run-locally).
2. Add a focused check and run the [verification checklist](../REVIEW-CHECKLIST.md#reproduce-the-automated-pass). Distinguish simulated events from live tests.
3. Link the implementation and describe what passed, what failed and what remains unverified. Update the guide and changelog for visible behavior changes.
4. Close completed issues with the **done** label. Apply **fixes** to resolved defects as well. Keep unresolved causes and missing verification open.
5. Review the staged files before pushing. Exclude personal installers, profiles, exports, credentials and third-party binaries.
