# Rollback

- `main` before the docs files: `4a1ac28`. Removing these docs changes no code.
- The fork's feature work is only on its two branches. Closing PR #1 and #2 or deleting those branches removes it; deleting a branch needs an explicit OK.
- To return `main` to upstream: `git fetch https://github.com/OpenVFR/openvfr-app main` and compare; a reset plus force-push needs an explicit OK.
