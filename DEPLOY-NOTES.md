# Deploying to this repo

Deploys go through GitHub's web upload page (`/upload/main/<dir>`), not a token,
because the token in use is read-only. That page has one failure mode that has
bitten every deploy so far, so read this before you commit.

## The upload race

The page accepts several files into one commit, but it does not always keep all
of them. A file can be handed to the page, report `uploaded: true`, and then be
missing from the file list when the commit lands. Worse, the commit button can
return a `chrome-error://` page while the commit itself succeeded - or while
only some of the files went in.

That is how a tree ends up half-deployed: `assets/core.js` from one build and
`index.html` from the one before it, with a manifest that matches neither.

## What to do instead

1. Upload one file at a time and **read the page back** after each upload.
   Confirm the exact filename appears in the list under "Or choose your files"
   before you touch the next one. If it is missing, upload it again after a
   few seconds; two or three tries is normal.
2. Commit only once every intended file is listed.
3. After the commit, verify by API, not by the page:
   `curl -sS -H "Authorization: token $T" \
     https://api.github.com/repos/<owner>/<repo>/contents/<path>?ref=main \
     | jq -r '.content' | base64 -d | sha256sum`
   and compare with the local file. A `chrome-error` page after clicking
   Commit means nothing either way - check the API.
4. If a commit fails entirely, re-check what actually landed before retrying.
   Re-uploading everything is how you overwrite a file that did land.

## Build order

Change the assets, then the root files, then `manifest.json`, then `build.json`
and the `?v=` stamps in `index.html` and `sw.js`. The manifest must describe the
files that are on `main` when it is committed, or the "Verify build manifest"
workflow fails on that commit - which is the guard working, not a bug.

`src/core.src.js` is the source for `assets/core.js`. Rebuild with terser and
upload the source in the same change, or the tree stops explaining the artifact.

## Changing a file the manifest already covers

The upload page commits one directory at a time, but `manifest.json` sits at the
root. That means a change to `assets/core.js` and the manifest that hashes it can
never land in one commit, and whichever order you pick the intermediate commit
fails "Verify build manifest".

The way through, used for the 2230 and 2240 builds, is a two-step around the
file. `scripts/build-manifest.js --check` only fails for files the manifest
*claims*; a file that ships but is not in the manifest yet is a warning, so:

1. Commit a `manifest.json` that leaves the file out. Green.
2. Commit the changed file. Green (it is temporarily unguarded).
3. Commit the regenerated `manifest.json`. Green, and the file is guarded again.

Do the hash check by API after step 2 so the unguarded window is never a guess.
Adding a brand new file to the build is the same shape: commit the file, then the
manifest that covers it.

Never commit a manifest whose hashes describe files that are not on `main` yet:
that is the one thing the check must keep catching.
