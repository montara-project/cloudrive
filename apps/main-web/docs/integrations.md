# Integrations section: provider icons

The landing section "Every major cloud, first-class" mirrors the provider
catalogue in `apps/web-ui`: the seeded providers (`google_drive`, `onedrive`,
`dropbox`, `s3_compatible`, `smb`, `local`), the cloud-drive presets
(`proton_drive`, `pcloud`, `mega`, `terabox`), and the Backblaze B2 preset.

## SVG icon status

| Provider            | Icon asset                                          | Mark in main-web   |
| ------------------- | --------------------------------------------------- | ------------------ |
| Google Drive        | `googleDrive.svg`                                   | `GoogleDriveMark`  |
| OneDrive            | `oneDrive.svg`                                      | `OneDriveMark`     |
| Dropbox             | `dropbox.svg`                                       | `DropboxMark`      |
| S3 compatible       | `s3Compatible.svg`                                  | `S3Mark`           |
| SMB / Network share | `networkShare.svg`                                  | `NetworkShareMark` |
| Proton Drive        | `proton.svg` (thesvg.org/icon/proton)               | `ProtonMark`       |
| pCloud              | `pcloud.svg` (thesvg.org/icon/pcloud-badge)         | `PCloudMark`       |
| MEGA                | `mega.svg` (thesvg.org/icon/mega)                   | `MegaMark`         |
| Backblaze B2        | `backblaze.svg` (thesvg.org/icon/backblaze)         | `BackblazeMark`    |
| Local               | `local.svg` (Lucide server-nas, ISC)                | `LocalMark`        |
| TeraBox             | `terabox.jpg` (AppIcons app icon; no SVG published) | Image, not a mark  |

The hero section reuses the same marks through `HeroProviderIcon`. TeraBox
has no SVG at its AppIcons source or on thesvg.org, so both apps use the
128px JPEG app icon instead; do not invent logo geometry for it.

## S3 brands (sub-presets of S3 compatible)

These are named in the web-ui S3 guides, not separate landing cards. AWS S3
(`assets/s3/aws.svg`), Wasabi (`assets/s3/wasabi.svg`), DigitalOcean Spaces
(`assets/s3/spaces.svg`), and Storj (`assets/s3/storj.svg`) already have SVG
assets in web-ui but no mark in main-web yet. Hetzner Object Storage
(`assets/s3/hetzner.png`) and IDrive e2 (`assets/s3/e2.png`) have no SVG
asset anywhere yet. The generic "Other" S3 preset has no brand logo.
