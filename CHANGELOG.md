# Changelog

All notable changes to this project are documented in this file. Versions follow the git tags (`v*`); Docker images (api, web) are published to ghcr.io and main-web/docs are deployed to Cloudflare Workers with the same version.


## [0.8.0](https://github.com/montara-project/cloudrive/compare/v0.7.0...v0.8.0) (2026-12-25)

### Features

* **web-ui:** add sharing ticket, visitor preview, share path and live-links specimen ([50b0d5b](https://github.com/montara-project/cloudrive/commit/50b0d5b82840024a883bf940e7a173da82710482))
* **web-ui:** implement Settings Appearance redesign ([8551bbf](https://github.com/montara-project/cloudrive/commit/8551bbf2ae12d167317ee05e907d5792f263c403))
* **web-ui:** implement Settings General redesign ([a871e80](https://github.com/montara-project/cloudrive/commit/a871e80f5498239a1a7f8ddccf20483006373790))
* **web-ui:** implement Settings Help & About redesign ([b040c31](https://github.com/montara-project/cloudrive/commit/b040c310e8ee678bf3c11facafe6183ae4b8119f))
* **web-ui:** implement Settings Notifications redesign ([e74c312](https://github.com/montara-project/cloudrive/commit/e74c3129500781f50ac68ce670a8c041116dbdb8))
* **web-ui:** implement Settings Organizations redesign ([5da2f37](https://github.com/montara-project/cloudrive/commit/5da2f37de5d5c76562a95ce8bf2e7c8a570a4159))
* **web-ui:** implement Settings Privacy redesign ([8e4173a](https://github.com/montara-project/cloudrive/commit/8e4173ae9744a985a3f7fcf3f8bd6e91ed6fdb58))
* **web-ui:** implement Settings Profile redesign ([4113912](https://github.com/montara-project/cloudrive/commit/4113912d47da8fea5b106bb158436f1c0b179eb4))
* **web-ui:** implement Settings S3 Gateway redesign ([ed93066](https://github.com/montara-project/cloudrive/commit/ed93066ffe0531932b48c6cbf15c497297bc72e0))
* **web-ui:** implement Settings Security redesign ([7290bb2](https://github.com/montara-project/cloudrive/commit/7290bb2b48392f515cde119de736708055c05e2f))
* **web-ui:** implement Settings Sharing & Links redesign ([0247b48](https://github.com/montara-project/cloudrive/commit/0247b48d54d3c167e760c421f4cc93d8b44d7f1d))
* **web-ui:** implement Settings Workspaces redesign ([f5ba20b](https://github.com/montara-project/cloudrive/commit/f5ba20bb0a2f27c1fb8293a1210f76ad93d5e50d))

### Bug Fixes

* **deps:** upgrade axios to 1.22.0 ([a8e97ca](https://github.com/montara-project/cloudrive/commit/a8e97ca5e12a6e2a1174bb21c5a2a7c2fbca096f))

## [0.7.0](https://github.com/montara-project/cloudrive/compare/v0.6.1...v0.7.0) (2026-12-11)

### Features

* add dark mode with an animated theme toggler ([6db5b16](https://github.com/montara-project/cloudrive/commit/6db5b16a2456c4e89c8a3dbeda0a1379175018fe))
* add design with pen.dev ([9b5c9a0](https://github.com/montara-project/cloudrive/commit/9b5c9a0010b8d36bf15625c7bba54cfdf28f9d46))
* **main-web:** implement Main web Redesign from pen frame ([36ab3b7](https://github.com/montara-project/cloudrive/commit/36ab3b7627fc2f851cc3c889a99b597e6b4044d8)), references [#0078d4](https://github.com/montara-project/cloudrive/issues/0078d4)
* port section card and table card from tera-router-provider ([0f4d477](https://github.com/montara-project/cloudrive/commit/0f4d477ff2c41facd629dde126dce87e8626fc69))

### Bug Fixes

* **api:** complete dependency upgrades in go.mod/go.sum ([37ab7eb](https://github.com/montara-project/cloudrive/commit/37ab7ebec322bc0d77e89a69db47af5f4e659d3f))
* **api:** upgrade toolchain and deps for govulncheck ([6ab54a0](https://github.com/montara-project/cloudrive/commit/6ab54a0c94ac51915f8bf025f25ab00b9470757f))
* ignore design directory ([7834aa8](https://github.com/montara-project/cloudrive/commit/7834aa8a6c0c2edc55c92f4d8d36be5b808a640a))
* **main-web:** align CTA magnifier and footer, dynamic hero URL ([2ebd1b0](https://github.com/montara-project/cloudrive/commit/2ebd1b0c04edaed9332612c6f2b925a097f5e49e))
* **main-web:** match CTA magnified tiles and footer to the redesign ([df10d53](https://github.com/montara-project/cloudrive/commit/df10d5336488857f35f4c82751b4ebb7e77fc89d)), references [#26324A](https://github.com/montara-project/cloudrive/issues/26324A)
* **web-ui:** scroll the page below the top bar instead of beside it ([fbd50a6](https://github.com/montara-project/cloudrive/commit/fbd50a6a5fcb4fd954dde35d1cf5d2e846807e40))
* **web-ui:** start Google and OIDC sign-in from the authorize JSON response ([699a71e](https://github.com/montara-project/cloudrive/commit/699a71e8c8d2e281af41a5ac1e6ef9ce986d7326))

## [0.6.1](https://github.com/montara-project/cloudrive/compare/v0.6.0...v0.6.1) (2026-12-02)

### Features

* **web-ui:** read API_URL and MAIN_URL at runtime from container env ([335b1c1](https://github.com/montara-project/cloudrive/commit/335b1c12b5bd7cb68f1ec8ee109e313749e5fe0d))

## [0.6.0](https://github.com/montara-project/cloudrive/compare/v0.5.0...v0.6.0) (2026-12-02)

### ⚠ BREAKING CHANGES

* split web into main-web and web-ui, rename server to api, use bun and /v1

### Features

* add Turnstile, OIDC SSO, Sentry, security validation, and react-doctor fixes ([e0e6c94](https://github.com/montara-project/cloudrive/commit/e0e6c94c974efd5b2ad3dddca11d8de844da1c05))
* **api:** add SEED_ON_BOOT, rename URL env vars, and add file-size check ([2771a7a](https://github.com/montara-project/cloudrive/commit/2771a7a2261dc6a0a115520724a5f226f7d79987))
* **server:** add SMB storage provider connector ([d682a79](https://github.com/montara-project/cloudrive/commit/d682a7956ce566ae2375dd3b28a5ca44d1c3e2b7))
* **server:** cache connectors per account with version-based invalidation ([fe641f7](https://github.com/montara-project/cloudrive/commit/fe641f7cc23a8d97066dbdc9673d38632d824912))
* **server:** drain in-flight requests on SIGINT/SIGTERM ([148483d](https://github.com/montara-project/cloudrive/commit/148483d98f1bad604f9cd42b864d9f5c2d62255a))
* **server:** guard mutating endpoints against duplicate writes ([447013e](https://github.com/montara-project/cloudrive/commit/447013e0f85fdfe6348ce947ba6a0052fc0583fa))
* **server:** inject the build version into the binary and health response ([77fbe48](https://github.com/montara-project/cloudrive/commit/77fbe48425bf3575b0eecef7c1371fc58de96225))
* **server:** refresh OAuth tokens just-in-time with per-account singleflight ([6a11c89](https://github.com/montara-project/cloudrive/commit/6a11c89ca0a5499b7fc7f5f424ba3e7b97508bf2))
* update security audit ([1b66ec0](https://github.com/montara-project/cloudrive/commit/1b66ec0f3401c36f99762174e2354c9588ddb5e7))
* **web:** surface the SMB provider in the connect form and preview ([2530587](https://github.com/montara-project/cloudrive/commit/25305870f5c7a1c5be3bc58c930245bcd80b20c1))

### Bug Fixes

* **deps:** patch govulncheck and bun audit vulnerabilities ([929d98c](https://github.com/montara-project/cloudrive/commit/929d98cced39994da544ba08fbc7b54c9d363e98))
* **server:** preserve repo config in tx copies and coalesce NULL capabilities ([4f260a7](https://github.com/montara-project/cloudrive/commit/4f260a787369e7827feadf26c3c6a9644c717ed5))

### Code Refactoring

* split web into main-web and web-ui, rename server to api, use bun and /v1 ([4dd08f9](https://github.com/montara-project/cloudrive/commit/4dd08f9a085da98825ff82ae0219af4162b54b56))

# Changelog

All notable changes to this project are documented in this file. Versions follow the git tags (`v*`); Docker images (api, docs) are published to ghcr.io with the same version.


## [0.5.0](https://github.com/montara-project/cloudrive/compare/v0.4.0...v0.5.0) (2026-10-25)

### Features

* **server:** block IPs manually and auto-block brute force attempts ([a841bfd](https://github.com/montara-project/cloudrive/commit/a841bfd4239474b08b811793cd72db70f4dce8c5))

### Bug Fixes

* **server:** exempt SPA /assets from the global rate limit ([4f06e68](https://github.com/montara-project/cloudrive/commit/4f06e68b2f4fb67aaa07d0061898cb6084a4c391))
* **server:** resolve a single client IP from X-Forwarded-For ([4270be1](https://github.com/montara-project/cloudrive/commit/4270be1a933e4af4a58e4fadb454a5a56e1efdd9))

## [0.4.0](https://github.com/montara-project/cloudrive/compare/v0.3.0...v0.4.0) (2026-10-25)

### ⚠ BREAKING CHANGES

* **api:** every API path previously served under /v1 now
  requires the /api prefix (/v1/me -> /api/v1/me, /health -> /api/health).

### Features

* **api:** mount every API endpoint under the /api prefix ([710fef4](https://github.com/montara-project/cloudrive/commit/710fef49db43edc5592354818d805aa09e054f39))
* **web:** add a sticky top bar and a single-line workspace switcher ([ee3bc63](https://github.com/montara-project/cloudrive/commit/ee3bc63646abbf7954bfd647f5898b91a9c68bf5))

### Bug Fixes

* **ci:** route the dispatch input through env and pin the react-doctor action ([bcf531c](https://github.com/montara-project/cloudrive/commit/bcf531c06e7df1a18ba88767d501fc55472dd661))
* **deps:** override vulnerable transitive packages flagged by pnpm audit ([e73c888](https://github.com/montara-project/cloudrive/commit/e73c8889a5267432d1a0c39a6ab2dcec6687eca5))
* **server:** add a CSP, HSTS, and dedicated rate limits ([36bb52b](https://github.com/montara-project/cloudrive/commit/36bb52bdfa2b23b06eeccb445ffe148c157aa5fe))
* **server:** bump dependencies flagged by govulncheck ([cf25bff](https://github.com/montara-project/cloudrive/commit/cf25bff88595e7afa41d85664ebf44a3b0fef887))
* **server:** enforce bucket root_prefix on the gateway data plane ([25e19bc](https://github.com/montara-project/cloudrive/commit/25e19bc8352f358724eacee9385f7b25487043f1))
* **server:** fix dropbox list continuation and multipart offsets ([3cc9fda](https://github.com/montara-project/cloudrive/commit/3cc9fda45704820a8876503e45b999dd7f3e49f1))
* **server:** harden the gdrive connector against traversal and lookup bugs ([045ef1d](https://github.com/montara-project/cloudrive/commit/045ef1d4cb926dcad1ccc1ffce11987377b7f3aa))
* **server:** harden the onedrive connector ([c36be66](https://github.com/montara-project/cloudrive/commit/c36be6686dc665201c97b110547d5ba2e7f003ed))
* **server:** keep secrets out of process argv in the ops Makefile ([0e3163f](https://github.com/montara-project/cloudrive/commit/0e3163fff115385e57acc2e0e2e5eb08f48b067f))
* **server:** make OAuth connect states single-use and request-scoped ([cfeb351](https://github.com/montara-project/cloudrive/commit/cfeb35116cabf04ef7c956480d6882e0c04e7804))
* **server:** make roles and super-user credentials operator-controlled ([7220644](https://github.com/montara-project/cloudrive/commit/7220644e0667592dd54a55ecd0b8116e7dc9da98))
* **server:** require admin to list invitations and redact their tokens ([cd08eab](https://github.com/montara-project/cloudrive/commit/cd08eabaa67a4b3ca1a5e23ab131f4da6d32fa3d))
* update debug config ([560c121](https://github.com/montara-project/cloudrive/commit/560c12171c00ac7aced48192843a461abf108254))
* update linter ([fa7b836](https://github.com/montara-project/cloudrive/commit/fa7b8364200888db51226eec6db86dcb95a22452))
* **web:** announce the active item and respect reduced motion ([882bb64](https://github.com/montara-project/cloudrive/commit/882bb64005556cfe1d60e93ef5367c70c9d9827f))
* **web:** keep the sidebar and page title usable on small screens ([a6bdbb1](https://github.com/montara-project/cloudrive/commit/a6bdbb1a2dade240638638b5d063b5b187b04c7f))
* **web:** namespace FolderArt SVG gradient and filter ids ([e2725a8](https://github.com/montara-project/cloudrive/commit/e2725a8895473e4dd99a4823f1430302534a5153))
* **web:** render member and owner tints in dark mode ([59a6588](https://github.com/montara-project/cloudrive/commit/59a658854ebe60b444c228980ac9dc481aff3b4a))

## [0.3.0](https://github.com/montara-project/cloudrive/compare/v0.2.0...v0.3.0) (2026-10-24)

### Features

* add better-auth skills ([2cd730d](https://github.com/montara-project/cloudrive/commit/2cd730d10662e213f57531b8c9d33a3a7007af4e))
* add license ([7893a28](https://github.com/montara-project/cloudrive/commit/7893a2846e4a5798f94752a9cd53ed259adf5a33))
* **app:** adopt the OneDrive brand palette ([5c70eb0](https://github.com/montara-project/cloudrive/commit/5c70eb0953c682d6691e9c12e7b7928969205673)), references [#0078D4](https://github.com/montara-project/cloudrive/issues/0078D4) [#1490DF](https://github.com/montara-project/cloudrive/issues/1490DF) [#28A8EA](https://github.com/montara-project/cloudrive/issues/28A8EA)
* **app:** move the account menu to the top bar ([06d8029](https://github.com/montara-project/cloudrive/commit/06d80293986a67ca1f293bacfa89a9d69c16a2d3))
* **app:** redesign dashboard to match the reference layout ([16e98b9](https://github.com/montara-project/cloudrive/commit/16e98b9013e354f5b0eb8d0898d27a9ab6309c98))
* **app:** regroup sidebar into a Drive group ([7670aea](https://github.com/montara-project/cloudrive/commit/7670aea86c7849d484d8e60022d58951d4016cd8))
* **docs:** serve the docs at the site root ([2e4827c](https://github.com/montara-project/cloudrive/commit/2e4827ccb9407ff787d0c80676e3c5738e622460))
* implementation onboarding ([1102e13](https://github.com/montara-project/cloudrive/commit/1102e133ff413b2b2d3cb90b6dfe176f2c18e19a))
* **server:** serve the web SPA from the API image ([4a10df7](https://github.com/montara-project/cloudrive/commit/4a10df7a0111fdf73a290b65cdb0123ad1167d96))
* update web app ([89d1669](https://github.com/montara-project/cloudrive/commit/89d1669e2750d1701113ed90257b831e3ef01419))
* **web:** share the dashboard layout and move the S3 gateway into settings ([0e1bc12](https://github.com/montara-project/cloudrive/commit/0e1bc12afd437ea3830777db73d21d0f40f17784))

### Bug Fixes

* **app:** make sonner toasts readable in both themes ([874efac](https://github.com/montara-project/cloudrive/commit/874efac87428cd34a302905a2973492067af71f2))
* change cloudrive logo ([527a622](https://github.com/montara-project/cloudrive/commit/527a622917010f8186f21dec408553bc58642e0b))
* **docs:** add the favicon, manifest and brand logo ([d1e4d5a](https://github.com/montara-project/cloudrive/commit/d1e4d5ae94b030f13249564f18815e9e405360de))
* update agents skills ([139fedc](https://github.com/montara-project/cloudrive/commit/139fedc066912cc34ab634ad2853fd1adeea1df7))
* update api layers ([d24dd10](https://github.com/montara-project/cloudrive/commit/d24dd10fae93c2cd9fe3e36536bfa8dfa3581e0c))
* update auth session with better auth ([424deaa](https://github.com/montara-project/cloudrive/commit/424deaa4cb1134a5235ef173b98fb23b092997e5))
* update authula expires_at ([4df2cb7](https://github.com/montara-project/cloudrive/commit/4df2cb73214b870845e781347ec457c037b1150f))
* update bearer auth ([15c7fc3](https://github.com/montara-project/cloudrive/commit/15c7fc3de955b499a7170dcfb0c99981b2c51194))
* update block components ([1688da9](https://github.com/montara-project/cloudrive/commit/1688da9988b4c9bc3092c7c09a6d873ffe974b03))
* update block components ([52fbb96](https://github.com/montara-project/cloudrive/commit/52fbb961d77f74c00323065fdfa156a113686e87))
* update brand logo ([5b87b67](https://github.com/montara-project/cloudrive/commit/5b87b67c804c76c46546c479aa5ae9da8bc53b41))
* update cloudrive ([b29a125](https://github.com/montara-project/cloudrive/commit/b29a125eb753f86b7b900e644ae101adc09489d5))
* update css ([86adc81](https://github.com/montara-project/cloudrive/commit/86adc81afb45419c3ef08fe1ce395b838caa425a))
* update global css ([0ee7bbe](https://github.com/montara-project/cloudrive/commit/0ee7bbe207a8f3fd758385135117b45b53232cc7))
* update login page ([19ecd14](https://github.com/montara-project/cloudrive/commit/19ecd14c29e1f86815a057ac5deb4474c3edffd2))
* update migrate on boot ([d5f63b3](https://github.com/montara-project/cloudrive/commit/d5f63b38707bdd353c14c664991f8fcf308ed412))
* update organization layers and structure ([6a9fa52](https://github.com/montara-project/cloudrive/commit/6a9fa524e26a13309e31b4fe59c5a7c4092e9bfc))
* update organization query ([a7324b5](https://github.com/montara-project/cloudrive/commit/a7324b57c85ffe821a18a29e4c7e5bb9043f6146))
* update query offset ([0889491](https://github.com/montara-project/cloudrive/commit/0889491ea5817abf45895575175fa3d5ac399f16))
* update s3 api port ([be15fbc](https://github.com/montara-project/cloudrive/commit/be15fbc7b4ffec11b4917cace0e9935afaaf8111))
* update selected organization ([92fe585](https://github.com/montara-project/cloudrive/commit/92fe58588a13467044bdb2b6dc4da27a034841ae))
* update sidebar ([1744478](https://github.com/montara-project/cloudrive/commit/174447820ffd436cf5c5cb6d90046c43b2ecc381))
* update sidebar logo ([b9f7ff7](https://github.com/montara-project/cloudrive/commit/b9f7ff79baf2afc092d5a097e074068a870775a0))
* update sidebar menu ([b7f52cf](https://github.com/montara-project/cloudrive/commit/b7f52cf400e274508d78c9e77ae5ac16ec1a13dd))
* update skill graft ([b5b7a35](https://github.com/montara-project/cloudrive/commit/b5b7a35501bff6454255b926d51b68c2cf61785f))
* update storage account ([d8aed01](https://github.com/montara-project/cloudrive/commit/d8aed010a107725d8a9ce00e9588e0ca5c118db6))
* update storage account oauth ([6220fc3](https://github.com/montara-project/cloudrive/commit/6220fc337d40becc5a6aa01030f5018c98e146fd))
* update web ([c97b907](https://github.com/montara-project/cloudrive/commit/c97b907bb83640aa450f212b7d6a2e24e6d186ed))
* **web:** update font & hydrate app ([e4a99f7](https://github.com/montara-project/cloudrive/commit/e4a99f7b296455b0152ed59571c7abea03139934))
* **web:** update minor ([387c1ef](https://github.com/montara-project/cloudrive/commit/387c1efd2f7e34b2160c12e47743c6ede608e82a))
