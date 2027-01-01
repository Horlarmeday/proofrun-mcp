# Security policy

## Reporting a vulnerability

Please do not open a public issue. Use [GitHub's private reporting form](https://github.com/Horlarmeday/proofrun-mcp/security/advisories/new) and include the steps to reproduce the problem and what an attacker could do with it.

Until the first release, only the latest commit on `main` is supported.

## What the sandbox protects

proofrun-mcp runs code that you or your AI assistant may not have reviewed. That code should not be able to:

- read files on your machine, other than the submitted files or the project being run
- change anything on your machine, including the project folder
- use the network, except while `run_project` installs dependencies, or during the build step when `allowBuildNetwork` is set
- keep running after its time limit
- affect another test or project run

A way around any of these is a vulnerability.

## Known limits

These are accepted for now, and are not vulnerabilities:

- **Install scripts are online.** While `run_project` installs dependencies, their scripts can reach the internet and your local network, and can read the copied project. With `allowBuildNetwork`, which is off by default, the same applies to the project's build.
- **Secrets are recognised by file name.** `.env` files, private keys and similar files are not copied. A secret inside an ordinary source file is.
- **Containers share the host's kernel.** A kernel or Docker vulnerability could defeat the isolation. For hostile code, use a virtual machine.
- **Disk usage is not limited** during a project run.
- **The MCP client is trusted.** It can ask for any project folder that your user account can read.
- **Cited tests are not judged.** `verify_requirements` confirms that a test passed, not that it covers the requirement.
