# Wallapp development

Read [the web operations guide](docs/Pages.md) before release work. Treat GitHub Pages as the primary review target and `main` as the production branch.

- Inspect affected UI, financial logic, persistence and export paths before editing. Keep platform-specific code out of financial engines. Preserve the Windows package unless a release requests a rebuild.
- Use synthetic fixtures and disposable browser profiles. Never commit, upload or log personal financial data, real backups or credentials. Review the staged diff and keep the site allowlist narrow.
- Run the Node tests, Pages builder tests and staged browser checks documented in the guide. Test migrations and rollback compatibility when touching storage. Resolve failures before integration.
- Use descriptive commits and isolate larger changes on a topic branch. For authorized releases, integrate validated code into `main`, monitor the Pages workflow and confirm the deployed SHA at https://fabram27.github.io/WALLAPP/. Report validation, remaining limitations and any user action. A push alone does not verify publication.
