# Storing images in Azure Blob Storage / S3-compatible storage (ADR-0028)

English | [日本語](ja/object-storage.md)

By default GAKEI stores image originals and derived images (thumbnails, cards, previews) under `DATA_DIR` (`assets/`, `derived/`). When you run it on a server, you can switch the storage to **Azure Blob Storage** or **S3-compatible storage** (AWS S3, Cloudflare R2, and others) with the environment variable `STORAGE_BACKEND`. The storage service then takes care of capacity and backups (soft delete, versioning, redundancy).

- Only image originals and derived images move. Avatars (`DATA_DIR/avatars/`), `secrets.json`, ONNX models, the SQLite database, and so on stay in `DATA_DIR` as before. **`DATA_DIR` is still required when you use object storage.**
- You cannot change this from the settings screen, because it changes where the data lives (the same as `DATABASE_URL`).
- Keys (object names) are the same as in local storage (for example, `assets/openai/gpt-image-2.5/2026-09/20260929-093015_1a2b3c4d.png` and `derived/{sha256}/thumb.webp`; from version 2 of how derived images are made, `derived/{sha256}/thumb.v2.webp`. ADR-0036). This means you can move from local storage without rewriting the database.
- Images are still delivered through GAKEI's API (there is no redirect to signed URLs). **The container (bucket) can stay private.**
- When delivering originals from object storage, GAKEI does not honor Range requests (fetching only part of a file). The viewer reads the whole original, so this does not affect it.
- As before, run only one GAKEI process (container) (ADR-0027, section 3).

**What has been tested:** Azure Blob Storage was tested with Azurite (the official emulator). S3 was tested with moto (a library that imitates the AWS API). Cloudflare R2 and AWS S3 themselves have not been tested.

## Preparation for both

- **Create the container (bucket) beforehand.** GAKEI does not create it, so that it does not need permission to do so.
- GAKEI needs permission to read objects, write objects, and check whether an object exists. **It also needs delete permission if you use Mods that can return a `deny` verdict:** GAKEI then deletes the original and derived images of the denied image ([mods.md](mods.md)). Without the permission, the files stay in the storage, the failure goes to the server log, and GAKEI tries again at the next startup. Deleting an image on the screen is a logical delete and removes no objects. Checking existence means asking for the object with HEAD and getting 404 if it is not there. On AWS S3 this also requires **`s3:ListBucket` on the bucket** (without it, a missing key returns 403 instead of 404; see "S3-compatible storage" below). On Azure Blob Storage, read permission is enough to get 404.
- At startup, GAKEI checks that it can connect to the container (bucket), read, and write. To do this it overwrites an object named `.gakei/startup-check` every time (the object is left in place). If versioning is enabled, each startup adds one version of this object. If the check fails, GAKEI shows the reason and refuses to start.
- For S3-compatible storage, GAKEI checks two more things at startup: that looking up a missing key (`.gakei/startup-check-absent`, which is never written) returns 404 (with 403, GAKEI refuses to start because of insufficient permissions), and that conditional writes (`If-None-Match: *`) are supported (see "Objects with the same name" below).
- GAKEI gives up after 5 seconds when connecting to the storage, and after 30 seconds when a response stalls.
- Connection strings and secret keys never appear in the log or on the screen.

## Azure Blob Storage

```dotenv
STORAGE_BACKEND=azure_blob
AZURE_STORAGE_CONTAINER=gakei-images
```

Specify the connection in one of the following two ways. If you set both, GAKEI refuses to start.

### Connecting with a connection string

Copy the connection string from the Azure portal (your storage account → "Access keys") as it is.

```dotenv
AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net
```

The connection string contains the account key. Do not share `.env` with anyone.

### Connecting with a managed identity or similar (`DefaultAzureCredential`)

```dotenv
AZURE_STORAGE_ACCOUNT_URL=https://<account name>.blob.core.windows.net
```

Authentication is left to `DefaultAzureCredential`. It uses a managed identity on Azure, your `az login` session on a local machine, or `AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_CLIENT_SECRET` (a service principal), among others. Assign the "Storage Blob Data Contributor" role on the container to the identity you use.

## S3-compatible storage

```dotenv
STORAGE_BACKEND=s3
S3_BUCKET=gakei-images
S3_REGION=ap-northeast-1
```

| Variable | Description |
|---|---|
| `S3_BUCKET` | Bucket name (required) |
| `S3_REGION` | Region. Set this for AWS S3 |
| `S3_ENDPOINT_URL` | Endpoint of compatible storage other than AWS |
| `S3_FORCE_PATH_STYLE` | Set to `true` to connect with path-style URLs (`https://endpoint/bucket/key`). Use it for compatible storage that does not accept virtual-hosted-style URLs |

Credentials are found by boto3's standard lookup: the environment variables `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, `~/.aws/credentials`, an IAM role on EC2 or ECS, and so on.

```dotenv
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

In the AWS S3 IAM policy, allow `s3:GetObject` and `s3:PutObject` on the objects in the bucket, and also `s3:ListBucket` on the bucket. `s3:DeleteObject` on the objects is needed for `deny` verdicts from Mods and for the maintenance tools that delete derived images; leave it out if you use neither. Without `s3:ListBucket`, AWS S3 answers a request for a missing key with 403 (AccessDenied) instead of 404, so GAKEI cannot tell whether an image exists. In that case the startup check reports that `s3:ListBucket` is required, and GAKEI refuses to start.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::gakei-images/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::gakei-images"
    }
  ]
}
```

### Cloudflare R2

Create an access key under "API Tokens" in R2 (permission "Object Read & Write", applied to that bucket only), and set the following.

```dotenv
STORAGE_BACKEND=s3
S3_BUCKET=gakei-images
S3_REGION=auto
S3_ENDPOINT_URL=https://<account ID>.r2.cloudflarestorage.com
AWS_ACCESS_KEY_ID=<access key ID>
AWS_SECRET_ACCESS_KEY=<secret access key>
```

### Objects with the same name

To avoid overwriting an object with the same name, GAKEI saves originals with a conditional write (`If-None-Match: *`) and appends `-2`, `-3`, and so on if the name is taken. At startup it makes a conditional write to `.gakei/startup-check` to see whether this is supported.

- 412 is returned (supported): GAKEI starts normally.
- The condition is ignored and the object is overwritten: GAKEI logs a warning and starts. An overwrite is possible in this case, but names contain the first 8 characters of the Asset's ID, so two names are very unlikely to be the same.
- The conditional write itself is rejected (400, 501, and so on): originals cannot be saved, so GAKEI refuses to start.

## Using it with Docker

Add the variables above to `.env` and run `docker compose up -d` (Compose reads `.env`). If you `docker run` the published image, pass them with `-e` or `--env-file`. Images no longer accumulate in the container's volume, but the volume for `DATA_DIR` (`/data`) is still required.

## Moving from local storage

If your GAKEI already has images in local storage (`DATA_DIR`), use this tool to move them to object storage.

```bash
uv run python -m app.tools.migrate_storage --to azure_blob|s3 [--dry-run]
```

- **Stop GAKEI** first. If it is running during the move, images added in the meantime are missed.
- Specify the destination connection with the environment variables above (`AZURE_STORAGE_*` / `S3_*`, and the S3 credentials). Specify the kind of destination with `--to` (the value of `STORAGE_BACKEND` is ignored).
- The tool **copies, under the same keys,** the originals of all Assets in the database (including deleted ones) and the derived images in `DATA_DIR/derived/`. It does not change the database.
- If the destination already has the same key, the tool skips it when the size matches and stops when it differs (it does not overwrite). Derived images (`derived/...`) are the exception: they can be made again from the originals, so if the size differs the tool shows a warning and overwrites them. If the tool stops partway, run it again to continue from where it left off.
- If communication with the destination fails, the tool shows the reason and stops (run it again to continue the copy).
- Originals that are in the database but not in local storage (deleted by hand, for example) are only counted and reported. They do not stop the tool.
- With `--dry-run`, the tool does not connect to the destination. It only shows the number and total size of the files to copy.
- **Local files are not deleted.** To go back, unset `STORAGE_BACKEND`, and GAKEI runs in its original state (as of the move). Images added after the move are not in local storage.
- There is no tool to move from object storage back to local storage.

When the move is finished, set `STORAGE_BACKEND` and the other environment variables, and start GAKEI.

### Example with Docker

```bash
docker compose stop gakei
docker compose run --rm gakei python -m app.tools.migrate_storage --to s3 --dry-run
docker compose run --rm gakei python -m app.tools.migrate_storage --to s3
# After adding STORAGE_BACKEND=s3 to .env
docker compose up -d gakei
```

## Regenerating derived images (ADR-0036)

This works the same for local storage and object storage. Derived images (thumbnails, cards, previews) are stored under a separate key for each version of how they are made. If the current version does not exist, GAKEI makes it from the original and saves it when the image is displayed (missing derived images are made again the same way). Right after a GAKEI update that raises this version, every list you open has to decode originals, which is slow. This tool makes the derived images ahead of time.

```bash
uv run python -m app.tools.regenerate_derivatives [--dry-run] [--prune]
```

- **You can run it without stopping GAKEI.** It only reads the database, and any derived image it writes has the same content as the one GAKEI would make on display.
- For all Assets in the database (including deleted ones), it makes the current version from the original if it does not exist. Images with the same content share derived images, so each is made only once. If the tool stops partway, run it again to continue from where it left off.
- Images whose original is missing or unreadable are only counted and reported. They do not stop the tool. If communication with the storage fails, the tool shows the reason and stops.
- With `--prune`, it deletes derived images of versions other than the current one (such as the old `derived/{sha256}/thumb.webp`). It does not touch originals or derived images of the current version. Old versions are not used, so GAKEI works whether or not you delete them. On object storage this needs delete permission (`s3:DeleteObject` on S3, blob deletion on Azure). GAKEI itself uses delete permission only for `deny` verdicts from Mods.
- With `--dry-run`, it only shows how many images it would make (and, with `--prune`, how many it would delete). It writes and deletes nothing.

With Docker, run it like this: `docker compose run --rm gakei python -m app.tools.regenerate_derivatives --dry-run` (you don't need to stop the running GAKEI).

## Backups

- **The database and the image storage must be restored as a pair** (the same as ADR-0027, section 7). If you restore only one of them to an older state, the provenance records no longer match the actual images.
- We recommend turning on soft delete in the object storage ("soft delete for blobs" on Azure, versioning on S3, and so on). You can then recover from accidental deletes and overwrites.
- Keep backing up `DATA_DIR` (avatars, `secrets.json`, and so on) as before.

## Notes

- **Do not delete, move, or rename objects in the container (bucket) directly.** They would no longer match the keys recorded in the database, and the images would stop displaying. Delete images from the screen (this is a logical delete). To reset images and history, stop GAKEI, delete what is under `assets/` (or move it away), and then run the tool that brings the database in line ([reconcile-storage.md](reconcile-storage.md)).
- **Keep the container (bucket) private.** GAKEI delivers images through its API, so public access is not needed.
- Do not share one container (bucket) between several GAKEI instances.
