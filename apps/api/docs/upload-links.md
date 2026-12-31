# Upload links

An upload link lets people without an account add files to one folder of a storage pool. Owners and
admins create and revoke links in the Files view of a pool. The page is `/drop#<token>`.

## What a visitor can learn

- The title, expiry, size limit, accepted types and number of files left.
- The progress of uploads started through the same link, by upload ID.
- Nothing about the folder, its files, the pool or the accounts. A taken name is stored as
  `name (1a2b3c4d).ext` without saying so, and pool responses are reduced to the fields above.

## How it works

- The token is sent as `Authorization: Share <token>`, so URLs and logs never contain it. The
  database stores its SHA-256 digest. The token is shown once.
- Uploads use the pool upload engine with the access of the administrator who created the link. The
  link stops working once that person is no longer an owner or admin of the organization.
- Each file reserves a row in `upload_link_files` under a lock on the link. Canceled and failed
  uploads give the slot back. Uploads that may have created a file keep it.
- Every chunk checks the link again, so revoking or expiry also stops a running upload.

## Limits

- Accepted types are checked against the file name and the declared type. The content is not
  inspected, so treat received files as untrusted.
- Chunks share the general limit of 100 requests per minute and IP, about 100 MB per minute. The
  larger budget in `apiLimit` matches only the signed-in pool upload path.
