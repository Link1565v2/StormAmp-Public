#!/bin/sh
# Copies StormAmp Server Setup into place. The .deb and the PKGBUILD both use it:
#   ./install.sh "$DESTDIR"        (empty: straight into / , as root)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:-}
lib="$dest/usr/lib/stormamp-server-setup"

install -d "$lib/stormamp_setup" "$dest/usr/bin" "$dest/usr/share/applications" \
    "$dest/usr/share/icons/hicolor/256x256/apps" "$dest/usr/share/polkit-1/actions" \
    "$dest/usr/share/doc/stormamp-server-setup"
install -m 644 "$here"/stormamp_setup/*.py "$lib/stormamp_setup/"
install -m 755 "$here/helper/stormamp-setup-helper" "$lib/stormamp-setup-helper"
install -m 755 "$here/bin/stormamp-server-setup" "$dest/usr/bin/stormamp-server-setup"
install -m 644 "$here/data/io.github.stormamp.ServerSetup.desktop" "$dest/usr/share/applications/"
install -m 644 "$here/data/io.github.stormamp.ServerSetup.png" "$dest/usr/share/icons/hicolor/256x256/apps/"
install -m 644 "$here/data/io.github.stormamp.ServerSetup.policy" "$dest/usr/share/polkit-1/actions/"
install -m 644 "$here/README.md" "$dest/usr/share/doc/stormamp-server-setup/README.md"
