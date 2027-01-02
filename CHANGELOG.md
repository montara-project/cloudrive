# Changelog

All notable changes to this project are documented in this file. Versions follow the git tags (`v*`); Docker images (api, web) are published to ghcr.io and main-web/docs are deployed to Cloudflare Workers with the same version.


## [0.11.0](https://github.com/montara-project/cloudrive/compare/v0.10.0...v0.11.0) (2027-01-02)

### Features

* **landing:** align providers and FAQ, point CTAs to app ([4f6f5fa](https://github.com/montara-project/cloudrive/commit/4f6f5fa8aba2f165f3a943fe35fd36b51a16c2c5))

## [0.10.0](https://github.com/montara-project/cloudrive/compare/v0.9.0...v0.10.0) (2027-01-01)

### Features

* add webdav access and file collections ([5923288](https://github.com/montara-project/cloudrive/commit/5923288f83a19b81604645acc1bab7603df630cb))
* **auth:** add DISABLE_MAGIC_LINK to turn off magic-link sign-in ([db4315b](https://github.com/montara-project/cloudrive/commit/db4315bb8137790648b6d6052aff64361f96d7b2))
* cache pool media checks, preview Virtual Drives files and match account health links ([f776fce](https://github.com/montara-project/cloudrive/commit/f776fce793048bb5ce4380eac917ef134dc6a6ac))
* **cleanup:** detect and safely process nested empty folders ([30c425b](https://github.com/montara-project/cloudrive/commit/30c425bd279610bde7e9b26daa957ace79821c9a))
* **connect:** let other apps ask users for a storage bucket ([249d331](https://github.com/montara-project/cloudrive/commit/249d331b9dbd6c84c137a49521eaae4b4ac8e2aa))
* **deploy:** run the Dokploy compose file from the GHCR images ([2130767](https://github.com/montara-project/cloudrive/commit/21307672b93e7d4f56045f24bffb1ad7bcda9046))
* **drive:** add a tiles view to the category gallery with cached thumbnails ([0e65a4b](https://github.com/montara-project/cloudrive/commit/0e65a4b5e43d5c2e165c1969f8d59bfa8cd38cdb))
* **drive:** preview and download read-only shared files in categories ([7f206a5](https://github.com/montara-project/cloudrive/commit/7f206a58fc9761c14e1f200fe9611bcc260c28d2))
* **drive:** resume direct uploads across Google Drive, S3, B2 and local storage ([8b5ee68](https://github.com/montara-project/cloudrive/commit/8b5ee683ea0052c9935cebc59a9d2f148574f5ef))
* **manager:** match duplicates across providers and add upload controls ([fe3e43f](https://github.com/montara-project/cloudrive/commit/fe3e43fef73eacece8b5f84d46088cb71bc4f110))
* **manager:** open transfers from storage usage and project capacity ([a39e121](https://github.com/montara-project/cloudrive/commit/a39e1214b4f942fa138f2cf73df50ceaffe7acb8))
* **manager:** upload nested folders to drives and storage pools ([874ec20](https://github.com/montara-project/cloudrive/commit/874ec206e51abe541604cef5b4aa6e6ad958ded0))
* **members:** show member email in organization and workspace directories ([50eb04e](https://github.com/montara-project/cloudrive/commit/50eb04ed7a652ee5d0601ca4225fa3301118049c))
* **pools:** adapt upload chunks between 1 and 8 MiB ([ac46c47](https://github.com/montara-project/cloudrive/commit/ac46c47ca986df9da462d7e3a7dd6b1e960e3dfe))
* **pools:** add batch move and trash, link guards and upload links ([41f18a8](https://github.com/montara-project/cloudrive/commit/41f18a8d7a2c18882143e4042ce61ab26fa71a54))
* **pools:** add upload routing and archive rules ([b4dce25](https://github.com/montara-project/cloudrive/commit/b4dce254ee5de5198cb14eb0f8e540b8b4163da9))
* **pools:** add uploaded_at from finished_at and Latest uploaded sort ([4108b12](https://github.com/montara-project/cloudrive/commit/4108b12e6135afbaf1a7f47f262a83906823db87))
* **pools:** filter empty folders and separate hiding from Google Drive Trash ([c8154b5](https://github.com/montara-project/cloudrive/commit/c8154b547247ea8ce9eeb8b2d3e71ad8dc2746b8))
* **pools:** pace large uploads and recover them after a reload ([a0e056b](https://github.com/montara-project/cloudrive/commit/a0e056bb74e5852725a3d4c69f3ac053ec9c562c))
* **pools:** parallelize uploads, throttle progress, cap rows and add bulk controls ([2622249](https://github.com/montara-project/cloudrive/commit/26222491dfe3709d503370b71a228f245762e212))
* **pools:** share a Drive folder and add a connected account ([8eadcf7](https://github.com/montara-project/cloudrive/commit/8eadcf72ac58ebc1751727ac5a6cbf630b9b3719))
* **preview:** signed media URLs, header cache, compact pagination and Home links ([c272a6d](https://github.com/montara-project/cloudrive/commit/c272a6d00f11c73ece12043966c491a94d5b60a3))
* **search:** answer global search from the category index ([3559964](https://github.com/montara-project/cloudrive/commit/355996468f6abeca6ba0cdf2217222f4b568f599))
* **storage:** add account alerts and one Trash for all accounts ([4eb3b35](https://github.com/montara-project/cloudrive/commit/4eb3b350625bfbbcba9faee771af1f7597e705c7))
* **storage:** style the connection confirmation page ([21e9d27](https://github.com/montara-project/cloudrive/commit/21e9d27fb49abd2a41a7abc896d8127093a92b76))
* **virtual-pools:** resume browser uploads through multipart sessions ([cea4a57](https://github.com/montara-project/cloudrive/commit/cea4a571c3561965d7c185b2c67cbb8311f180f5))
* **web-ui:** add preview triage and retryable gallery batch actions ([126186d](https://github.com/montara-project/cloudrive/commit/126186d9402ffe02f82997c35f9578292e2417bc))
* **web-ui:** separate virtual drives from the All Files table ([af1196e](https://github.com/montara-project/cloudrive/commit/af1196edc62459dba92ed1898f37b3c7b6c81910))

### Bug Fixes

* **api:** close review findings in webdav, cleanup and alerts ([4a24fad](https://github.com/montara-project/cloudrive/commit/4a24fad7d7ed5ccef5297ffaa34610974953fd04))
* **api:** keep account emails inline on OAuth confirmation ([b869f52](https://github.com/montara-project/cloudrive/commit/b869f520d1eb648c2d2c695fbf3325ff739306eb))
* **connect:** stop old keys of lost members and block no innocent users ([6855029](https://github.com/montara-project/cloudrive/commit/6855029c8677bea341081d354dcb495785f1bb80))
* **drive:** isolate polling, diagnose rejected watches and batch indexed search ([fbf289a](https://github.com/montara-project/cloudrive/commit/fbf289aaab4e1b71ba7243e27dd559056ac570dc))
* **pools:** close review gaps in search, uploads and share links ([e86d938](https://github.com/montara-project/cloudrive/commit/e86d93855a8a0d90d4a849dfd974fd6d626b5ca4))
* **pools:** resume uploads only on a full content match ([05952dd](https://github.com/montara-project/cloudrive/commit/05952dd4ce7aaf779460f5987bfc598372b63c43))
* **recent:** deduplicate Google Drive files, show uploader and pool badges ([9e16e18](https://github.com/montara-project/cloudrive/commit/9e16e181a718ef20d0cb2cd8dd6a9cc62ad4e30f))
* **web-ui:** align accounts in compact desktop rows ([6b8a2ef](https://github.com/montara-project/cloudrive/commit/6b8a2ef47a9a6a68902615b232bc78e94582e930))
* **web-ui:** align Collections page UI with current design ([d1205b2](https://github.com/montara-project/cloudrive/commit/d1205b250b50dbbac37ad16a0e37c0a864e01912))
* **web-ui:** clarify pooled storage in the trend drawer ([d1041cb](https://github.com/montara-project/cloudrive/commit/d1041cbd5275ed5cf71bcc32bd9941b17ac264d6))
* **web-ui:** compact Accounts filters, pool memberships and pagination ([f5cb81a](https://github.com/montara-project/cloudrive/commit/f5cb81acdbb8cff781201793d5abdd9bf69c522d))
* **web-ui:** compact storage pool actions and virtual drive navigation ([8248a0b](https://github.com/montara-project/cloudrive/commit/8248a0bdfdba7da46993c18d42c9c5a4bc4b246e))
* **web-ui:** give file names more room in the All Files list ([9ad11a0](https://github.com/montara-project/cloudrive/commit/9ad11a0e0e6f1bb5711997fc2f1f547536ee188f))
* **web-ui:** keep pagination arrows compact across display densities ([5fbb6ce](https://github.com/montara-project/cloudrive/commit/5fbb6ce371078dd2d886a46b81981c6e562d3884))
* **web-ui:** match Trash page skeleton loading to table layout ([3c26356](https://github.com/montara-project/cloudrive/commit/3c26356a7d4ecfe3aa791edb0b4d9e4f657f6b92))

## [0.9.0](https://github.com/montara-project/cloudrive/compare/v0.8.0...v0.9.0) (2026-12-31)

### ⚠ BREAKING CHANGES

* **organizations:** POST /v1/organizations/:orgId/members was removed.
  Use the invitations endpoint instead.

### Features

* add opt-in Local storage confined to server-provisioned folders ([9a6229c](https://github.com/montara-project/cloudrive/commit/9a6229c46102e82b0496d919fc8af08562059685))
* allow MEGA, pCloud and local provider protocols ([64f6377](https://github.com/montara-project/cloudrive/commit/64f6377d8e41534f9b6a5ff685e264c1f794d4bf))
* allow member downloads and add bounded full-screen Drive viewers with authenticated media seeking ([0c37f16](https://github.com/montara-project/cloudrive/commit/0c37f1624f297b4f07d1a989b7033a660bca7093))
* **api:** add a durable Transfer Center queue ([38d3911](https://github.com/montara-project/cloudrive/commit/38d39115fec9094064dce9a69dd1d97dc2996c8c))
* **api:** add a verified, resumable transfer engine ([f064e1c](https://github.com/montara-project/cloudrive/commit/f064e1c63be9c0f6b34339ad0d5040ecf022a680))
* **api:** add storage capacity dashboard and Gmail reserves ([c4f53d8](https://github.com/montara-project/cloudrive/commit/c4f53d8d0250ada8b94e3a1bd9bcaf379a4719c5))
* **api:** add storage cleanup scan, review lists and guarded trash ([dcc2aa7](https://github.com/montara-project/cloudrive/commit/dcc2aa7d0151c0984446551694230d70fa64aa69))
* **api:** add workspace provider presets and member display names ([b7ceb81](https://github.com/montara-project/cloudrive/commit/b7ceb81c5b4edcff0e972ebaf8f94ba94b10b737))
* **api:** checkpoint Google drive sources and deduplicate filtered categories ([37921f1](https://github.com/montara-project/cloudrive/commit/37921f14c1b1d372d060652e2e6f56b84cf268ca))
* **api:** index Google shared drives and individually shared files ([d89a584](https://github.com/montara-project/cloudrive/commit/d89a5843453f316400112ce962dec7bc9bd3f9d5))
* **api:** manage storage pools over shared Google folders ([97869f6](https://github.com/montara-project/cloudrive/commit/97869f67042a02a747f8577725fc2e0b707a469f))
* **api:** monitor and control workspace indexing per account ([300f244](https://github.com/montara-project/cloudrive/commit/300f24416f8daf8a0486265035a6f364bd2f389b))
* **api:** read shared Google folders for storage pools ([64df06d](https://github.com/montara-project/cloudrive/commit/64df06d47fb66f22c95f3e5d23e51f6611ca0478))
* **api:** renew Google Drive change watches and coalesce verified category wakes ([31f55e2](https://github.com/montara-project/cloudrive/commit/31f55e258e9cadb390f8e6ebda4203c7ecb4d4c8))
* **api:** snapshot storage usage and paginate filtered workspace accounts ([e3e61a6](https://github.com/montara-project/cloudrive/commit/e3e61a6ce56288b0dfb3678af2bb924ddcfe94a2))
* **api:** support aws s3 sync and rclone on every storage account ([e45c4d7](https://github.com/montara-project/cloudrive/commit/e45c4d7c36421810e4291f1627bcf21dc26f77bc))
* **api:** unify drive listing and search, restore Google trash and guard upload replacement ([ccda2b5](https://github.com/montara-project/cloudrive/commit/ccda2b588645034509d95c50656e87ac19697d89))
* **api:** upload to storage pools with verified failover ([a12f3dd](https://github.com/montara-project/cloudrive/commit/a12f3dded518bd140a66fe644829c68587cd46f8))
* **auth:** add GitHub and Microsoft sign-in with the new sign-in page ([6b9029b](https://github.com/montara-project/cloudrive/commit/6b9029b5dbda539ec51f1ba49e2beab54e22e350))
* connect MEGA accounts to Drive, downloads and quota reporting ([4561bad](https://github.com/montara-project/cloudrive/commit/4561badc5dbf523e15f46781756495cdb59626a6))
* **drive:** add Google search, revisions, exports, activity and change polling ([3e63f02](https://github.com/montara-project/cloudrive/commit/3e63f02293c8229ca84b6a3ba1f50732f59a4143))
* **drive:** browse shared Google folders and shortcuts read-only ([0a1af5c](https://github.com/montara-project/cloudrive/commit/0a1af5c3bacd2da48c211ee9deeabb3bc523febe))
* **drive:** browse workspace categories with source filters and lazy gallery previews ([0853da9](https://github.com/montara-project/cloudrive/commit/0853da90bd55bb346877165e6be345f4fa21ea43))
* **drive:** consolidate virtual drive shortcuts in All Files ([db0c0b9](https://github.com/montara-project/cloudrive/commit/db0c0b94579df85075f8da2a7a83d9da326201f3))
* **drive:** integrate account-scoped selection, file operations and transfers ([a575642](https://github.com/montara-project/cloudrive/commit/a5756421468628088901713a919d3f20cdaecced))
* **drive:** list workspace file categories with scoped metadata cursors ([#711](https://github.com/montara-project/cloudrive/issues/711)) ([1c77f8d](https://github.com/montara-project/cloudrive/commit/1c77f8da2aeb4dde9e2b953501e99ebd51d56faa))
* **drive:** manage Google permissions, incoming folders and shared drives ([9c5e332](https://github.com/montara-project/cloudrive/commit/9c5e332e45c0994a8cce3059fdfe983bbcc4eb19))
* **drive:** show queued and indexing accounts in Categories ([14161cc](https://github.com/montara-project/cloudrive/commit/14161cc72a65cf3fe290036a177c9ca3138f5065))
* **drive:** show uploads as a toast and replace browser prompts ([2d8b0ec](https://github.com/montara-project/cloudrive/commit/2d8b0ec00bb1d2fa27aef09037c5af498b144dc7))
* **drive:** stream authorized category progress and refresh on completion ([773ec3e](https://github.com/montara-project/cloudrive/commit/773ec3ed57ae7565e954b4b56ad29cff17966549))
* **drive:** stream revision restores with verified final chunks and copy mode ([24c9199](https://github.com/montara-project/cloudrive/commit/24c9199e0a35123dbc68bdedb9b9d45160f6881f))
* **drive:** verify and cancel transfers between storage accounts ([e3306cf](https://github.com/montara-project/cloudrive/commit/e3306cf25c0bb83e3efc914dc1fb4f4d1015431a))
* **drive:** verify Google file operations by ID and confirm scoped trash batches ([cc10c84](https://github.com/montara-project/cloudrive/commit/cc10c848f8461a37b13440590a7ec96b117cf499))
* **drive:** wire Google access and tools with legacy OAuth coverage ([84f8cf0](https://github.com/montara-project/cloudrive/commit/84f8cf09385ba71a84271b5de40768670e2df4a8))
* list paginated Google shares separately from workspace members ([a458c43](https://github.com/montara-project/cloudrive/commit/a458c435cb0275ce5b3f0442323982e29de1665a))
* merge account-level Google files into Recent with partial results ([7fde45d](https://github.com/montara-project/cloudrive/commit/7fde45d2feae25c33c4c773f2fdf1d2d5e75cfec))
* offer Keep both on Drive upload conflicts and reserve numbered names ([ef43832](https://github.com/montara-project/cloudrive/commit/ef43832cb384f8389a578b9646b07d85990fa135))
* **organizations:** require an accepted invitation to join ([a0cd520](https://github.com/montara-project/cloudrive/commit/a0cd520d0b0e98350868ed3f7411988a646b91db))
* **pools:** add auto-discovery, disabled suppression, and manual re-enable ([4de85f3](https://github.com/montara-project/cloudrive/commit/4de85f37c9874096a290dfa4580913eb4bb1fd8b))
* **pools:** add direct-child owner distribution stats endpoint ([72c31f7](https://github.com/montara-project/cloudrive/commit/72c31f793cc9e00a3e3de610ddbb46bb14e7ae88))
* **pools:** add live authorized pool download, preview, and file management ([01e9c3b](https://github.com/montara-project/cloudrive/commit/01e9c3b5876132b5690faf65ced38954c2373251))
* **pools:** detect shared Google My Drive folders as suggestions ([bc29f88](https://github.com/montara-project/cloudrive/commit/bc29f88e16ae9317165ac0b5ace4f5c8a1f55eaa))
* **pools:** preview account free space and usable pool capacity before adding members ([1fa4872](https://github.com/montara-project/cloudrive/commit/1fa487251eb4a94e7782e3faba46f001dd5f5052))
* preview private Drive images and PDFs with a 16 MiB limit ([1ffef61](https://github.com/montara-project/cloudrive/commit/1ffef61bc4263c04ab6626b562ccf452ed4182c1))
* **providers:** add Proton Drive, pCloud and CloudGate ([556edc7](https://github.com/montara-project/cloudrive/commit/556edc7b6ec433090ca8b21f2d642d3c70b23f1d))
* queue multi-file Drive uploads with progress and cancellation ([28b0861](https://github.com/montara-project/cloudrive/commit/28b086112984e43365827d5d0ed889cdce2e99fb))
* **s3:** add target folder picker for buckets ([d7b9f4a](https://github.com/montara-project/cloudrive/commit/d7b9f4a1a124633f6064dcd7895a67f641ec6deb))
* **s3:** configure gateway endpoints and proxy ports from Dokploy at runtime ([5369a85](https://github.com/montara-project/cloudrive/commit/5369a8571f0a7bdf49f807b24b6634b69cf4140a))
* **s3:** switch between internal and signed HTTPS gateway access in Dokploy ([091b11b](https://github.com/montara-project/cloudrive/commit/091b11be7df7bd251ec4c48c74a7c855f6d4ce10))
* search Google Drive by account with verified paths and provider cursors ([eb2f8d4](https://github.com/montara-project/cloudrive/commit/eb2f8d485bb85bdcdfd75a9286f8ae29c7c0b3df))
* share Google Drive files with expiring, revocable public links ([69d5e8e](https://github.com/montara-project/cloudrive/commit/69d5e8e1315d5c9f06a9af49794c88a95f3e4661))
* show estimated index storage in Sync & Indexing ([94e5e25](https://github.com/montara-project/cloudrive/commit/94e5e25d3063e652a12a2e7d02cc62ddc77a236b))
* **storage-manager:** add first-proposal rebalance setup ([2e3f5d0](https://github.com/montara-project/cloudrive/commit/2e3f5d0f2cb46b4aad56da3d5a3582792bf8c8c5))
* **storage:** add s3 connection test and block private endpoints ([05c6693](https://github.com/montara-project/cloudrive/commit/05c6693553b33d7dd6c60dc0a16aa3917ff0db2e))
* **storage:** add service-specific setup guides to S3 Compatible ([0a2935c](https://github.com/montara-project/cloudrive/commit/0a2935c6efc26505f8c24d4969adabdf9f96d126))
* **storage:** connect regional pCloud accounts and support Drive operations ([e2a5310](https://github.com/montara-project/cloudrive/commit/e2a5310c9cfd2bacdf5ab32c00524433ded19074))
* **storage:** edit accounts with the same fields as connect ([1477c69](https://github.com/montara-project/cloudrive/commit/1477c697fde65faf464b3bbbc8e34d661a0c458a))
* **storage:** return SMB and local connection fields without the login ([8bd5248](https://github.com/montara-project/cloudrive/commit/8bd52481d19a5bbf513d6a0412dcfc9edf3c7d0e))
* **storage:** route S3, uploads and transfers to multi-provider virtual pools and shared drives ([bbd1bd8](https://github.com/montara-project/cloudrive/commit/bbd1bd8ad41249f3bffab1d235eda5af5ad4045f))
* **storage:** show provider setup guides and server OAuth availability ([6727b65](https://github.com/montara-project/cloudrive/commit/6727b65b97ff6acd60a9ef7bc9f2676a6fc4b226))
* sync Google stars and sidebar folders while retaining browser bookmarks ([515f457](https://github.com/montara-project/cloudrive/commit/515f457293527462ed399c5574052731327d9b10))
* update drive views, storage management and profile settings ([ff106d7](https://github.com/montara-project/cloudrive/commit/ff106d70d68c81dba53db11f397cdbc6d96b4cb1))
* **web-ui:** add a sticky transfer bar with totals and space estimates ([4d88832](https://github.com/montara-project/cloudrive/commit/4d88832164849101970aebaeab7dff8984a4a344))
* **web-ui:** add dual-pane file transfers and Transfer Center ([fb725cc](https://github.com/montara-project/cloudrive/commit/fb725ccde2b5e99a09c4641d7834e85f3ad9e8ad))
* **web-ui:** add grouped recent files, media gallery and source recovery ([2209b93](https://github.com/montara-project/cloudrive/commit/2209b936c5fd0d5522bc04a0572282eb80954564))
* **web-ui:** add notifications menu and shared settings dialogs ([86e46b1](https://github.com/montara-project/cloudrive/commit/86e46b161c190abc8bc880534aa57459e46f050f))
* **web-ui:** add Storage Pools with shared folder browsing and smart upload ([f332140](https://github.com/montara-project/cloudrive/commit/f3321406f120f71ac0a7714846f2a9a33d758a32))
* **web-ui:** add workspace sync and indexing settings ([98b14fb](https://github.com/montara-project/cloudrive/commit/98b14fbe3c6e95b927ec557d2bc72ca4b63453a1))
* **web-ui:** browse Google Drive sources and monitor indexing by drive ([750d8b2](https://github.com/montara-project/cloudrive/commit/750d8b253a56c1412bad5591a9467f5445cb8c2b))
* **web-ui:** browse virtual drives in all files and categories ([c56327a](https://github.com/montara-project/cloudrive/commit/c56327aed9a7d82a3e0ab7e0d8e4259b2aa2ca7e))
* **web-ui:** collapse navigation into folder and storage groups ([f6d3d16](https://github.com/montara-project/cloudrive/commit/f6d3d166a972f13b5307e34b2b48a317908f7756))
* **web-ui:** enable S3 access per connected account ([d834e41](https://github.com/montara-project/cloudrive/commit/d834e419be14b68190123803685b636b0029d8b8))
* **web-ui:** give each settings page its own route and refresh settings views ([d38d35d](https://github.com/montara-project/cloudrive/commit/d38d35da8df3be79c7774c3bdfdca8da092c08e0))
* **web-ui:** group desktop sidebar accounts by provider and sort within groups ([1c6d1d2](https://github.com/montara-project/cloudrive/commit/1c6d1d25773bf8b00de26c81ac2039803ff855a5))
* **web-ui:** implement dashboard connected-accounts design ([a368156](https://github.com/montara-project/cloudrive/commit/a368156c86c683b6317208405523fcb56125d454))
* **web-ui:** implement onboarding goals, organization and workspace designs ([8085201](https://github.com/montara-project/cloudrive/commit/8085201a542b3a25675f2f8671d0a7850f821f64))
* **web-ui:** implement onboarding welcome design ([aac84bf](https://github.com/montara-project/cloudrive/commit/aac84bff00d659b5a691bcf5256ffcece2b1a5b8))
* **web-ui:** implement virtual storage pools UI ([8e39fa1](https://github.com/montara-project/cloudrive/commit/8e39fa1047916d05542a34ee5ad6900e5cd770ce))
* **web-ui:** play audio previews with an audio-ui style scrubber ([ad54225](https://github.com/montara-project/cloudrive/commit/ad542259c41f7b6d4a2894b34eb2273136a379a7))
* **web-ui:** play video previews with Video.js ([ad994a4](https://github.com/montara-project/cloudrive/commit/ad994a46360135cdec299482c38514701ca188ca))
* **web-ui:** refresh security settings and validate password resets ([43c4084](https://github.com/montara-project/cloudrive/commit/43c4084c8ed99d70a3ea4239a4777491e0dc78f8))
* **web-ui:** share workspace sync status across header, sidebar and categories ([155b4e3](https://github.com/montara-project/cloudrive/commit/155b4e3b1565bbba86e9b744fb48eb8e38e0adfb))
* **web-ui:** show 25 items per page in All Files ([722e96e](https://github.com/montara-project/cloudrive/commit/722e96e2eadff83a293f6adc1549e868b1079445))
* **web-ui:** show a waveform in the audio preview ([61afd48](https://github.com/montara-project/cloudrive/commit/61afd4868fcfa6a42c5f1014e1381f944629039f))
* **web:** add app-wide upload to virtual drives ([76d0c37](https://github.com/montara-project/cloudrive/commit/76d0c371ceeae5df35e3c80655700cac64239097))
* **web:** add responsive file preview controls and shortcut navigation support ([9651171](https://github.com/montara-project/cloudrive/commit/9651171ff0e9b0985dbd839ba7bc1f98bb19b72b))
* **web:** add scoped account shortcuts and picker to mobile navigation ([37a4a15](https://github.com/montara-project/cloudrive/commit/37a4a159a32b3e17d728960f2d0534fb712fe8b0))
* **web:** add Storage Manager for capacity, clean up and rebalancing ([145260e](https://github.com/montara-project/cloudrive/commit/145260e442358df29899bfc7e8a828a3ac543225))
* **web:** build compact drive explorer with contextual actions and upload queue ([982b297](https://github.com/montara-project/cloudrive/commit/982b2976bae6da534d86a45c28aa6d6db0b1ca00))
* **web:** compact drive navigation and lazily browse account folders ([11cb4aa](https://github.com/montara-project/cloudrive/commit/11cb4aaa4f2bec4d7d3a2131c55f53af8a92d248))
* **web:** paginate storage accounts and bound provider usage refreshes ([7188656](https://github.com/montara-project/cloudrive/commit/7188656105dc234c7c949df1641434607cb6b090))
* **web:** restore moved originals from transfer history ([83a793e](https://github.com/montara-project/cloudrive/commit/83a793ed7c8f9fb9358dff5e18aeffeccc48539d))
* **web:** reuse All Files explorer for read-only Google paths ([e0a4654](https://github.com/montara-project/cloudrive/commit/e0a465462b8875b4c5e00871506d63e3a3d407ad))
* **web:** show local S3 service logos across storage accounts ([fd8b017](https://github.com/montara-project/cloudrive/commit/fd8b017abef681aaca049e89701afbcdc8617f56))
* **web:** unify accessible loading states for Drive and account screens ([262d507](https://github.com/montara-project/cloudrive/commit/262d507bc45e8023b057dd77972494511593bb4f))
* **web:** unify drive browsing, scoped search and explicit write destinations ([8218a87](https://github.com/montara-project/cloudrive/commit/8218a8796b1224a4aa7a8370d708d0b9725efb08))
* **workspace:** add members by email with invitations ([a942290](https://github.com/montara-project/cloudrive/commit/a942290986daf520c7edd97fcf9ac7018fd019b5))

### Bug Fixes

* align Settings panels with the shared dashboard container ([66d3319](https://github.com/montara-project/cloudrive/commit/66d33196e468abe4d77d44647bced01ee4e4d382))
* align sidebar navigation and keep the organization rail compact on mobile ([7d47540](https://github.com/montara-project/cloudrive/commit/7d475409f211b0dd3c36cc862b01ff944ca2cfeb))
* **api:** bound database locks, timeouts and scans ([cf226a1](https://github.com/montara-project/cloudrive/commit/cf226a1fc69e69e42af890977fa5753d65a88d67))
* **api:** enforce Google read scope on shortcut targets at every root ([8338975](https://github.com/montara-project/cloudrive/commit/833897599f468405652e4da73bf450f1f708bbc7))
* **api:** guard B2 Drive multipart uploads and report safe provider errors ([00589f4](https://github.com/montara-project/cloudrive/commit/00589f451e54cc032dade2bdf33d40d849bd2f2d))
* **api:** isolate restricted Google parents from account revocation ([cc0ef05](https://github.com/montara-project/cloudrive/commit/cc0ef058a84790bf01e0bd046357bd5d820f1084))
* **api:** keep the copy proof until a moved source is trashed ([00aa606](https://github.com/montara-project/cloudrive/commit/00aa606b908fc58a2e70ffba03167fb3fafbfd22))
* **api:** prove a hidden source and allow moved originals to return ([597b0f1](https://github.com/montara-project/cloudrive/commit/597b0f12e58ce7e32339286b974df27986db3100))
* **api:** read users and providers with NULL jsonb columns ([5b793a2](https://github.com/montara-project/cloudrive/commit/5b793a2d01534a2c3729ec97561fed67399fb1c3))
* **api:** return profile update errors from PATCH /v1/me ([f9c75b9](https://github.com/montara-project/cloudrive/commit/f9c75b9448477680c568fde34113b1ef204b92ee))
* **api:** sign guarded B2 single uploads and bound multipart retries ([f120021](https://github.com/montara-project/cloudrive/commit/f120021aa850c5c7869246acb7aadfcb7d4b6362))
* assign UUIDv7 organization IDs and repair existing nil references ([ad0a8b7](https://github.com/montara-project/cloudrive/commit/ad0a8b7f03e859ac34e6bb2334a3a33e390c8a37))
* **auth:** keep the session when the server is busy or unreachable ([e6c1db8](https://github.com/montara-project/cloudrive/commit/e6c1db8dd5eebb5b6da4c568af45de0e32430cc2))
* bind Drive actions to listed provider IDs and synchronize recent and starred views ([666ae92](https://github.com/montara-project/cloudrive/commit/666ae92251358843e339f06257db329190dbdcf7))
* bound Recent scans and report incomplete buckets ([a719eb3](https://github.com/montara-project/cloudrive/commit/a719eb3bb622e4df6d04aed7162eb9445b550f72))
* complete password changes from Settings and emailed reset links ([c9b6d2b](https://github.com/montara-project/cloudrive/commit/c9b6d2b2bb5d3d0f2f85a0a1c840a0dbfe0b31b3))
* connect My Drive and dashboard actions to active storage accounts ([7b1f21a](https://github.com/montara-project/cloudrive/commit/7b1f21afcd923cf1850bd2197f1a36032734eabb))
* constrain storage account cards to the mobile content width ([d5f285b](https://github.com/montara-project/cloudrive/commit/d5f285be430dfc9092eea2ef783d6cc2b571b7ca))
* **deps:** patch bun audit vulnerabilities in js-yaml and ws ([6747e1b](https://github.com/montara-project/cloudrive/commit/6747e1b05c1b7ea1e9b626a708edd9460a7cc9eb))
* **drive:** deduplicate account selections by entry key ([681e189](https://github.com/montara-project/cloudrive/commit/681e18985c3a11e2a155e625d443e26e13c9e492))
* **drive:** handle missing My Drive permission details and clarify ownership changes ([3c22d1a](https://github.com/montara-project/cloudrive/commit/3c22d1a834020416d86b6afee3f32517d80c6007))
* **drive:** isolate subtree exclusions and prioritize initial category scans ([49138f6](https://github.com/montara-project/cloudrive/commit/49138f66623d04963329dd724fd786383f2e9a0b))
* **drive:** preserve category pagination on timeout and isolate busy readers ([4723ad8](https://github.com/montara-project/cloudrive/commit/4723ad860eb577fecc487b7a3baabfec9cafead2))
* **drive:** refresh indexed accounts without resetting pagination ([4535c12](https://github.com/montara-project/cloudrive/commit/4535c127e90f5772c2bf81f14c3417560489fa86))
* **drive:** resolve duplicate Google downloads by scoped file ID ([6ef0976](https://github.com/montara-project/cloudrive/commit/6ef0976f0a49b620c576473e225c523caf078195))
* **drive:** retain timed-out search matches and skip trashed descendants ([0311f58](https://github.com/montara-project/cloudrive/commit/0311f58a22566ca6941b46a5bbf47e442bf26483))
* **drive:** revalidate restore jobs against stable account identity and current permissions ([2eb1d89](https://github.com/montara-project/cloudrive/commit/2eb1d890772f61ab516f11fbf4fa0789710f67b7))
* **drive:** revalidate transfer reads and isolate SMB publication from cancellation ([71edd63](https://github.com/montara-project/cloudrive/commit/71edd63636b6202712bff67d6a965efce7ebe894))
* **drive:** scope upload conflicts by resolved IDs and deduplicate bulk actions ([be4f4f5](https://github.com/montara-project/cloudrive/commit/be4f4f52c811573377b376f2620221e24280176c))
* **drive:** verify raster and range responses and extend safe local previews ([647f56a](https://github.com/montara-project/cloudrive/commit/647f56a5476769962d25f4ce4837cdac43922233))
* ensure unprivileged nginx can read its configuration under restrictive umasks ([77c98b4](https://github.com/montara-project/cloudrive/commit/77c98b4c6f8704a890ee5126dd30ff584d9d4468))
* hide local-only allocation and default storage to overview ([f46fac3](https://github.com/montara-project/cloudrive/commit/f46fac32951b38e0d52743f0169579e615790aea))
* isolate Local accounts, bound provider requests and guard beta logins ([3c48032](https://github.com/montara-project/cloudrive/commit/3c4803252751ecc81ecde508ed89baa44d248af6))
* keep active Drive transfers alive and reserve only in-flight upload names ([fed949b](https://github.com/montara-project/cloudrive/commit/fed949b26dde0d5e69adf6d99400ce2ccdf52901))
* keep local stars and recent listings in sync with Drive operations ([5ae4993](https://github.com/montara-project/cloudrive/commit/5ae4993e2dc46c77820729b87df3623d57d12bca))
* keep public secrets out of URLs and handle partial Drive results, quota and document limits ([4124984](https://github.com/montara-project/cloudrive/commit/412498464c8bd51ba1858f3410ed87b184a049ce))
* make Vite public assets readable by nginx including the media worker ([2b38743](https://github.com/montara-project/cloudrive/commit/2b387430bf23e36c8a7cd4794c9003b6761b6b14))
* open the storage providers tab from legacy links ([720e085](https://github.com/montara-project/cloudrive/commit/720e085699986765953269306e11414af62f5af7))
* paginate recent files across scoped bucket listings ([9a5a444](https://github.com/montara-project/cloudrive/commit/9a5a4442dcf3cf35863132d4e23a40977a1bbba2))
* preserve generated dashboard path alongside reset and invitation routes ([a9deb75](https://github.com/montara-project/cloudrive/commit/a9deb75eea21e6d148c4b4e8b89718de000b21e9))
* preserve parent path when opening a subfolder after reload ([57f7e13](https://github.com/montara-project/cloudrive/commit/57f7e13b173c29210a687104fcbc114d2b4fc610))
* read NULL jsonb columns as defaults and show password sign-in first ([f672ad0](https://github.com/montara-project/cloudrive/commit/f672ad08a9a27a882dd37b697791084897b1124e))
* reclaim media playback after a hard reload ([ff3293e](https://github.com/montara-project/cloudrive/commit/ff3293e7c95dfe5e8619321d7b519b3c6efa69ab))
* redeem email-bound organization invitations and show delivery status ([94794a3](https://github.com/montara-project/cloudrive/commit/94794a34156a139deff769224dafc18485bee6d0))
* refresh provider quotas alongside storage accounts on sync ([cced99c](https://github.com/montara-project/cloudrive/commit/cced99ca6fe0c9d1022fd54056f34a60b6ede57e))
* require provider identity for sharing and bound Office text expansion ([3f1739b](https://github.com/montara-project/cloudrive/commit/3f1739b404567cfc89c35517b20444b7e1ebcd2a))
* resolve nested Google Drive folders and return scoped directory prefixes ([b1f61b7](https://github.com/montara-project/cloudrive/commit/b1f61b70e6d2b58e1ff94f5ce44624ebe530022e))
* resolve starred files by account and full Drive path across pages ([816a8f5](https://github.com/montara-project/cloudrive/commit/816a8f52a22841ee07993bf82a709f82a99c325e))
* restrict Authula password reset requests to the signed-in user ([f3cfdc7](https://github.com/montara-project/cloudrive/commit/f3cfdc768ed8f9300a56ec18587390cbeeaa15c1))
* restrict Drive actions and require verified email for hashed invitations ([6a00b76](https://github.com/montara-project/cloudrive/commit/6a00b7618188261e4e85e542563662c41cae7c2a))
* **s3:** pin the gateway origin to the Cloudrive container on shared Dokploy networks ([b962e2b](https://github.com/montara-project/cloudrive/commit/b962e2b6efb89f6624063aa22e2cc8f1d1947233))
* **s3:** return 403 for unsigned and invalidly signed requests ([ff2dac2](https://github.com/montara-project/cloudrive/commit/ff2dac2247de5ab5fd0f70d9b140c318226f1111))
* scope rate limits to tunnel clients and refresh uploads once per batch ([e91a8b9](https://github.com/montara-project/cloudrive/commit/e91a8b9df5c474ec1b6f6c6c2567c83ce3abe836))
* show reported storage usage and My Drive files on the dashboard ([3f230dc](https://github.com/montara-project/cloudrive/commit/3f230dc79703d5b21778a660065452f14db26ae0))
* show saved preferences and workspace members without simulated activity ([623f987](https://github.com/montara-project/cloudrive/commit/623f987f3e5764fad416f58ef45230b692eeba06))
* show starred folders for the active workspace in the sidebar ([e939ab2](https://github.com/montara-project/cloudrive/commit/e939ab29daa8a5b48ed37a3bdfb9228ad47822c7))
* show the configured public S3 gateway and a mapped bucket example ([bc63e93](https://github.com/montara-project/cloudrive/commit/bc63e934d935c25c4574d8c16b24742c4ce1f441))
* standardize page headings and align actions across workspace and settings views ([09d3620](https://github.com/montara-project/cloudrive/commit/09d3620e7d02d9575c511d6e8364ec2126128b4c))
* **storage:** bound quota retries, restore pinned folders and refresh selected destinations ([de73f08](https://github.com/montara-project/cloudrive/commit/de73f08fa9cf36bf76fb4cd9ce085dcefe8df4f9))
* **storage:** keep unresolved provider filters visible and resettable ([4a3c7c1](https://github.com/montara-project/cloudrive/commit/4a3c7c1bd1719cb7806ed140bc197b4514ba6959))
* stream workspace Drive transfers and manage Google files safely ([b3a456a](https://github.com/montara-project/cloudrive/commit/b3a456a28f5de79133362259926404f783b8e9d8))
* **sync:** explain shared Google file counts and estimated database size ([b0c0cab](https://github.com/montara-project/cloudrive/commit/b0c0cab5222475284d89c8b9a3bbacc7b41eb866))
* update docs ([a79a581](https://github.com/montara-project/cloudrive/commit/a79a58182204d65ceee091a317495c3922101d6b))
* use shared selects for Drive destinations and member roles ([7d624d9](https://github.com/montara-project/cloudrive/commit/7d624d9ef2303763c0d1afde18de27408aebce90))
* **web-ui:** bound category pagination and index polling per filter ([c77b2ba](https://github.com/montara-project/cloudrive/commit/c77b2ba6ffd3533a33b347e38489931bd9474b7f))
* **web-ui:** fit destination options and mobile sidebars to available space ([4edfbd2](https://github.com/montara-project/cloudrive/commit/4edfbd25a686be3a5b791f1a8588b9c51d406c39))
* **web-ui:** keep sync details during refresh errors and update terminal history ([23e2a7d](https://github.com/montara-project/cloudrive/commit/23e2a7d7e519911396bf1948976ae77661d566f5))
* **web-ui:** keep the All Files scrollbar inside the file list ([0244db6](https://github.com/montara-project/cloudrive/commit/0244db68ae757c4642adca757c30c9cbee0ba43d))
* **web-ui:** keep the storage row menu from scrolling sideways ([026e80c](https://github.com/montara-project/cloudrive/commit/026e80c115c7fbc7f4afc53522d1fd2de38e78d8))
* **web-ui:** match sidebar labels to sort and refresh pins across tabs ([f7c75c9](https://github.com/montara-project/cloudrive/commit/f7c75c9e63c2c4f06da3634ff79ee6fb392e838d))
* **web-ui:** reflow drive, sidebar and destination controls at larger text sizes ([2fbf0a4](https://github.com/montara-project/cloudrive/commit/2fbf0a47556f4466c8d04aeb9f987477367572ab))
* **web-ui:** resolve react-doctor accessibility, key and lookup findings ([d5425b1](https://github.com/montara-project/cloudrive/commit/d5425b121d81df0b079a479a043ce4935c48ac52))
* **web-ui:** scale settings and account pages and respect theme contrast ([389aa07](https://github.com/montara-project/cloudrive/commit/389aa07d7aed6687011bf99b4b08253327841cb4))
* **web-ui:** scale shared typography and improve contrast across themes ([b54c896](https://github.com/montara-project/cloudrive/commit/b54c89695b5a9e765acca1cf7900cc393e30192e))
* **web-ui:** settle fully sent pool uploads and skip duplicate Google accounts ([670e742](https://github.com/montara-project/cloudrive/commit/670e742b058f303e25dbb272eac5e2ec207e17f1))
* **web-ui:** stop the All Files filters panel from scrolling sideways ([8b172a2](https://github.com/montara-project/cloudrive/commit/8b172a201b291dad4ec50006a11a7838086ae392))
* **web-ui:** wrap account actions and keep short dialogs accessible ([82b7db5](https://github.com/montara-project/cloudrive/commit/82b7db54ed325653dc2bea2c32a8afd39bc8dace))
* **web-ui:** wrap shared tabs and keep filenames accessible in narrow lists ([d39dfae](https://github.com/montara-project/cloudrive/commit/d39dfae3aa33c00ad1f7ba8ef80cc59dfe950404))
* **web:** align mobile viewport and remove redundant drive and storage scrolling ([c7828b2](https://github.com/montara-project/cloudrive/commit/c7828b2eb690a9acf490dd99a37a8c72bce1d97f))
* **web:** compact Google account identity in read-only folders ([5f52351](https://github.com/montara-project/cloudrive/commit/5f5235101e43609f191c04a6e777bc58a0332e8d))
* **web:** distinguish safe upload errors from unreadable responses ([e81a957](https://github.com/montara-project/cloudrive/commit/e81a95791b1d4deb3e370ce5b54afcd8c9e27d44))
* **web:** fit settings search placeholder to available input width ([2889093](https://github.com/montara-project/cloudrive/commit/28890939d0f2c41fd086bcd415fd7ddda1d1fb2c))
* **web:** hide duplicate Categories title in narrow headers ([b0b25bc](https://github.com/montara-project/cloudrive/commit/b0b25bc3a306bd0da4af002cb94aef8cdf32fd15))
* **web:** label drive providers while retaining slug keys ([1485254](https://github.com/montara-project/cloudrive/commit/1485254f86b46fea80657159676b1438147cec45))
* **web:** link storage rows to Drive and skip repeated quota failures on revisit ([6271d14](https://github.com/montara-project/cloudrive/commit/6271d145a6d1e771d8d9a5e13b6e5ddd5a80f362))
* **web:** preserve Drive preview navigation, accept EPUB 2 and gate Google setup ([b149be5](https://github.com/montara-project/cloudrive/commit/b149be5cdff6a7a0f96d70603f6d27f57ca53957))
* **web:** preserve picker and preview focus and show verified raster types ([e50f9ca](https://github.com/montara-project/cloudrive/commit/e50f9ca6ebf407145b68c38c755a641bea7b7324))
* **web:** restore Google shortcuts by their own ID in Trash ([58ef0f5](https://github.com/montara-project/cloudrive/commit/58ef0f5ec821eb82a51c15fe68a06ba5286052be))
* **web:** separate destination controls and validate writable folders ([36cb2e3](https://github.com/montara-project/cloudrive/commit/36cb2e386035059766c3f4287406feeb8054e623))
* **web:** share safe upload errors with toasts and refresh dashboard fixtures ([6d966f4](https://github.com/montara-project/cloudrive/commit/6d966f49b53295f5cc340201807c9f59a9ad921f))
* **web:** share verified write destinations and keep drive shortcuts accessible ([de01508](https://github.com/montara-project/cloudrive/commit/de015082d69a1ae0cd1b609887e6ad8baf221d33))
* **web:** show provider icons with concise storage account identities ([4a0a4b3](https://github.com/montara-project/cloudrive/commit/4a0a4b333484d90765d7192bc082644e2e2c1e1f))
* **web:** treat status zero as an unreadable response in shared toasts ([911851f](https://github.com/montara-project/cloudrive/commit/911851fae56afb9fee4d6cd9a26aead8bb552b05))

### Performance Improvements

* **api:** relist only changed Drive folders and skip rewriting quiet scans ([67c462e](https://github.com/montara-project/cloudrive/commit/67c462ec038afba27d653bcfab1139b468217b05))
* **index:** share folder paths and account metadata, compact ordered indexes ([79f038e](https://github.com/montara-project/cloudrive/commit/79f038e0a38e156f92a0c1269d4768652b6eae87))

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
