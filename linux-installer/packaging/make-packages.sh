#!/bin/sh
# Builds both packages into linux-installer/dist and puts their version and SHA-256s in get.sh. Needs Docker, so it
# works on any Linux: the .deb is built in debian:13 and the Arch package in archlinux:latest, each thrown away after.
#   sh linux-installer/packaging/make-packages.sh
# Then put both files on the release get.sh names (TAG), and only after that commit get.sh.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
version=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$here/stormamp_setup/__init__.py")
deb=stormamp-server-setup_${version}_all.deb
arch=stormamp-server-setup-$version-1-any.pkg.tar.zst
me=$(id -u):$(id -g)
mkdir -p "$here/dist"
rm -f "$here/dist/$deb" "$here/dist/$arch"

docker run --rm -v "$here:/in:ro" -v "$here/dist:/out" debian:13 sh -euc "
    cp -r /in /work; rm -rf /work/dist; sh /work/packaging/debian/build-deb.sh
    install -m 644 -o ${me%:*} -g ${me#*:} /work/dist/$deb /out/"
docker run --rm -v "$here:/in:ro" -v "$here/dist:/out" archlinux:latest bash -euc "
    pacman -Syu --noconfirm --needed base-devel >/dev/null
    useradd -m b; cp -r /in /home/b/work; rm -rf /home/b/work/dist; chown -R b /home/b/work
    su b -c 'cd /home/b/work/packaging/arch && PKGEXT=.pkg.tar.zst makepkg --nodeps'
    install -m 644 -o ${me%:*} -g ${me#*:} /home/b/work/packaging/arch/$arch /out/"

sum() { sha256sum "$here/dist/$1" | cut -d' ' -f1; }
sed -i -e "s/^VERSION=.*/VERSION=$version/" -e "s/^DEB_SHA=.*/DEB_SHA=$(sum "$deb")/" \
    -e "s/^ARCH_SHA=.*/ARCH_SHA=$(sum "$arch")/" "$here/get.sh"
ls -l "$here/dist"
