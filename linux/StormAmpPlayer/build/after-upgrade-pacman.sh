#!/bin/bash
# The Arch package's post_upgrade (28 Dec 2026; electron-builder gives the package none, only post_install from
# after-install.tpl). 1.0.1 and 1.0.2 installed /opt/StormAmp Player as rwxrwx--- root and pacman keeps a folder's old
# permissions on an upgrade, so make it readable by everyone again, and set chrome-sandbox's mode as after-install.tpl does.
chmod -R u+rwX,go+rX,go-w '/opt/StormAmp Player' || true
if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    chmod 4755 '/opt/StormAmp Player/chrome-sandbox' || true
else
    chmod 0755 '/opt/StormAmp Player/chrome-sandbox' || true
fi
