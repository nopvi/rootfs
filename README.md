# arm64 core rootfs

Builds minimal linux/arm64 core rootfs tarballs and publishes them,
with sha256 checksums and a manifest.json, to GitHub Releases.

**Download page:** https://nopvi.github.io/rootfs/ (`docs/` in this repo,
deployed by the `Deploy GitHub Pages` workflow)

Build one distro locally (requires docker or podman):

```sh
./scripts/build-arm64-rootfs.sh alpine
```

Output is written to `output-rootfs/<distro>-arm64-core.tar.gz` with
`/etc/resolv.conf` pointing at 8.8.8.8 and 1.1.1.1.

Supported distros: debian, debian-sid, ubuntu, ubuntu-lts, kali, parrot,
blackarch, arch, manjaro, void, gentoo, fedora, almalinux, rockylinux,
centos, opensuse, opensuse-leap, oraclelinux, amazonlinux, alpine, busybox.

Pushing to `main` affecting `scripts/**` or the build workflow, or running
the `Build ARM64 Rootfs` workflow manually, builds all 21 distros in a
matrix and uploads them to a release tagged `rootfs-YYYY.MM.DD-HHMM` (UTC),
unless a `release_tag` input is given. A `manifest.json` asset listing each
tarball, size, sha256, and download URL is uploaded after the builds.
