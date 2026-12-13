# Third-party notices / Drittkomponenten

ARCANUM's own project license is unresolved (GPL-2.0 text vs ISC package metadata;
see [licensing audit](docs/LICENSING-AUDIT.md)). This file is NOT a relicensing of
ARCANUM or a commercial release approval. Third-party components retain their
original licenses.

| Component | Version / source | Declared license | Full notice |
|---|---|---|---|
| Three.js | r128 | MIT | [LICENSE](vendor/three/LICENSE) |
| Chart.js | 4.4.8 | MIT | [LICENSE.md](vendor/chart/LICENSE.md) |
| Tailwind CSS | 3.4.19, build tool and generated CSS | MIT | [LICENSE](vendor/tailwind/LICENSE) |
| Cinzel | Google Fonts stylesheet, CDN version not pinned | SIL OFL 1.1 | [OFL](docs/licenses/Cinzel-OFL.txt) |
| Inter | Google Fonts stylesheet, CDN version not pinned | SIL OFL 1.1 | [OFL](docs/licenses/Inter-OFL.txt) |

The two local vendor JS files are distributed with their upstream tagged license
texts. Tailwind's exact version is recorded in package-lock.json. Fonts are not
bundled or served by ARCANUM; the app references Google Fonts and uses local
fallback fonts when unavailable. The upstream OFL texts are from the Google
Fonts source tree at the audit date; exact CDN font binaries are not pinned or
verified. Do not copy fonts into the app without checking the actual files and
their corresponding license/notice.

## Upstream sources (retrieved 2026-12-05)

- [vendor/three/LICENSE](https://raw.githubusercontent.com/mrdoob/three.js/r128/LICENSE)
- [vendor/chart/LICENSE.md](https://raw.githubusercontent.com/chartjs/Chart.js/v4.4.8/LICENSE.md)
- [vendor/tailwind/LICENSE](https://raw.githubusercontent.com/tailwindlabs/tailwindcss/v3.4.19/LICENSE)
- [docs/licenses/Cinzel-OFL.txt](https://raw.githubusercontent.com/google/fonts/main/ofl/cinzel/OFL.txt)
- [docs/licenses/Inter-OFL.txt](https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt)

## Build dependencies

The lockfile lists 72 installed package paths, all marked development-only:
63 MIT, 6 ISC, 2 Apache-2.0, 1 BSD-3-Clause. This is a package-metadata
inventory, not an audit of every transitive package's source, embedded code or
redistribution conditions. The production web application does not ship node_modules.
If build tooling is redistributed, preserve applicable licenses and notices.

Full dependency table: [docs/BUILD-DEPENDENCY-LICENSES.md](docs/BUILD-DEPENDENCY-LICENSES.md).
