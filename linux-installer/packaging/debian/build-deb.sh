#!/bin/sh
# Builds stormamp-server-setup_<version>_all.deb (Debian 12+, Ubuntu 22.04+) into linux-installer/dist.
# Needs dpkg-deb (any Debian or Ubuntu has it). Run from anywhere:  sh packaging/debian/build-deb.sh
set -eu
here=$(cd "$(dirname "$0")/../.." && pwd)
version=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$here/stormamp_setup/__init__.py")
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

sh "$here/install.sh" "$root"
install -d "$root/DEBIAN"
size=$(du -sk "$root/usr" | cut -f1)
sed -e "s/@VERSION@/$version/" -e "s/@SIZE@/$size/" "$here/packaging/debian/control" > "$root/DEBIAN/control"
install -d "$root/usr/share/doc/stormamp-server-setup"
cp "$here/packaging/debian/copyright" "$root/usr/share/doc/stormamp-server-setup/copyright"
find "$root" -type d -exec chmod 755 {} +

mkdir -p "$here/dist"
out="$here/dist/stormamp-server-setup_${version}_all.deb"
dpkg-deb --root-owner-group -Zxz --build "$root" "$out"
echo "Built $out"
