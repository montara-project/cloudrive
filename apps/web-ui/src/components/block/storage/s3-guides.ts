type S3Guide = {
  name: string
  console?: string
  bucket: string
  key: string
  format: string
  endpoint: string
  region: string
  note: string
}

const policy =
  'Grant s3:ListBucket on the bucket and s3:GetObject, s3:PutObject, s3:DeleteObject and s3:AbortMultipartUpload on its objects.'

export const s3Guides = new Map<string, S3Guide>([
  [
    'aws',
    {
      name: 'AWS S3',
      console: 'https://s3.console.aws.amazon.com/s3/',
      bucket: 'Create a general purpose bucket in S3 and record its AWS Region.',
      key: `In IAM, create an access key for a dedicated user. ${policy}`,
      format: 's3.<region>.amazonaws.com',
      endpoint: 's3.us-west-2.amazonaws.com',
      region: 'us-west-2',
      note: 'Use the bucket region. Temporary credentials requiring a session token and S3 Express directory buckets are outside this setup.',
    },
  ],
  [
    'b2',
    {
      name: 'Backblaze B2',
      console: 'https://secure.backblaze.com/b2_buckets.htm',
      bucket:
        'Create a private B2 bucket and copy its S3 endpoint. Use the region between s3. and .backblazeb2.com.',
      key: 'In Application Keys, add a bucket-specific Read and Write key. Use the keyID and applicationKey. Allow listFiles, readFiles and writeFiles for listing, reading, multipart uploads and deletion by name.',
      format: 's3.<region>.backblazeb2.com',
      endpoint: 's3.us-west-004.backblazeb2.com',
      region: 'us-west-004',
      note: 'Master keys cannot use the S3 API. Deleting by name can leave earlier versions in storage. Permanent version deletion requires deleteFiles.',
    },
  ],
  [
    'wasabi',
    {
      name: 'Wasabi',
      console: 'https://console.wasabisys.com/',
      bucket: 'Create a bucket and look up its region in the Wasabi service URL table.',
      key: `Create a user with programmatic access and generate its access key. ${policy}`,
      format: 's3.<region>.wasabisys.com',
      endpoint: 's3.us-east-2.wasabisys.com',
      region: 'us-east-2',
      note: 'Match the region exactly. The short s3.wasabisys.com endpoint is for us-east-1.',
    },
  ],
  [
    'spaces',
    {
      name: 'DigitalOcean Spaces',
      console: 'https://cloud.digitalocean.com/spaces',
      bucket: 'Create a Space in your preferred datacenter. Use the Space name as the bucket.',
      key: 'Create a Spaces access key with limited access. Select this Space and grant Read/Write/Delete.',
      format: '<datacenter>.digitaloceanspaces.com',
      endpoint: 'nyc3.digitaloceanspaces.com',
      region: 'us-east-1',
      note: 'The endpoint selects the datacenter. Use us-east-1 for SDK signing and the origin host without a Space name or CDN prefix. Limited keys conflict with bucket policies.',
    },
  ],
  [
    'hetzner',
    {
      name: 'Hetzner Object Storage',
      console: 'https://console.hetzner.cloud/',
      bucket: 'Create a bucket in your project. Use its location code as the region.',
      key: 'Open Security → S3 Credentials and generate a key. Allow listing, reading, writing, deleting objects and aborting multipart uploads.',
      format: '<location>.your-objectstorage.com',
      endpoint: 'fsn1.your-objectstorage.com',
      region: 'fsn1',
      note: 'Keys are project-wide by default. Isolate the bucket in its own project or restrict access with bucket policies.',
    },
  ],
  [
    'e2',
    {
      name: 'IDrive e2',
      console: 'https://console.idrivee2.com/',
      bucket: 'Create a bucket in an enabled region. Match its region code to the e2 service URL.',
      key: 'Under Access Key, create a Read and write key for this bucket. Enable object deletion and leave bucket deletion off.',
      format: 's3.<region-code>.idrivee2.com',
      endpoint: 's3.us-midwest-1.idrivee2.com',
      region: 'us-midwest-1',
      note: 'Use the assigned endpoint if different. A city name or endpoint alias may differ from the signing region code.',
    },
  ],
  [
    'storj',
    {
      name: 'Storj',
      console: 'https://storj.io/login',
      bucket:
        'Create a bucket in your project. Keep the same encryption passphrase when accessing existing data.',
      key: 'Under Access, generate S3 Credentials with advanced permissions for this bucket. Allow list, download, upload and delete.',
      format: 'Gateway host provided with the S3 credentials',
      endpoint: 'gateway.storjshare.io',
      region: 'us-east-1',
      note: 'Use the gateway credentials and a signing region such as us-east-1. ListObjectsV2 support is partial. Encrypted paths can change the order of results.',
    },
  ],
  [
    'other',
    {
      name: 'Other / generic',
      bucket:
        'Create a bucket in your provider’s console. Copy the S3 API host and signing region.',
      key: 'Generate a static access key pair limited to the bucket. Allow listing, reading, writing, deleting objects and aborting multipart uploads.',
      format: 'Service host with optional port',
      endpoint: 's3.example.org:9000',
      region: 'us-east-1',
      note: 'Check support for Signature V4, path-style requests, ListObjectsV2 and multipart uploads. The connector does not accept a session token.',
    },
  ],
])

export function s3Guide(brand: string) {
  const guide = s3Guides.get(brand)
  if (!guide) return
  return {
    consoleLink: guide.console
      ? ([`${guide.name} console`, guide.console] as [string, string])
      : undefined,
    steps: [
      guide.bucket,
      guide.key,
      'Enter a display name and unique external account ID. In Credentials JSON, set bucket, access_key_id, secret_access_key and endpoint. Omit the scheme, bucket and path from the host.',
      `Endpoint format: ${guide.format}. Set region in Settings JSON. Add root_prefix there to limit the visible paths.`,
    ],
    example: { endpoint: guide.endpoint, region: guide.region },
    troubleshooting: guide.note,
  }
}
