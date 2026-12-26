#!/bin/sh
# Installs (or updates) StormAmp Server Setup on Debian, Ubuntu, Arch and systems based on them, then opens it:
#
#   curl -fsSL https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh
#   wget -qO-  https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh | sh
#
# It downloads the package from StormAmp's GitHub releases, checks it's the one named here (SHA-256), and installs it
# with apt or pacman, which asks for your password in this terminal and fetches what Setup needs. Nothing else is
# changed: Docker and the server come later, in Setup itself.
# packaging/make-packages.sh fills in the version and the two SHA-256s.
set -eu

VERSION=1.0.4
DEB_SHA=6d4b200f4b84c5f3d5316cf9588968b9e5280cace6639638d24329743a21d398
ARCH_SHA=378e4e0bd9c25a658da95be27b9419fc9ca4f3a98b39f002c5d43fb6a477f976
TAG=v1.0.2                      # the release the packages are on
BASE=${STORMAMP_SETUP_BASE:-https://github.com/Link1565v2/StormAmp-Public/releases/download/$TAG}     # (set for testing)
GUIDE=https://github.com/Link1565v2/StormAmp-Public/blob/main

say() { printf '%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# As root: sudo, or su (root's own password) where there's no sudo. Never fed this script, which is what's on the
# standard input under "curl | sh"; both ask in the terminal itself.
as_root() {
    if [ "$(id -u)" = 0 ]; then "$@" </dev/null
    elif have sudo; then sudo "$@" </dev/null
    else
        cmd=
        for a in "$@"; do cmd="$cmd '$a'"; done         # (nothing here has a quote in it)
        su -c "$cmd" </dev/tty
    fi
}

fetch() {
    if have curl; then curl -fL --retry 2 --progress-bar -o "$2" "$1"
    elif have wget; then wget -q -O "$2" "$1"
    else stop "This needs curl or wget to download the package. Install one of them, then run this again."
    fi
}

family() {
    [ -r /etc/os-release ] || return 0
    for id in $(. /etc/os-release; printf '%s ' "${ID:-}" "${ID_LIKE:-}"); do
        case $id in
            arch|archlinux) echo arch; return;;
            debian|ubuntu) echo debian; return;;
        esac
    done
}

main() {
    case $(family) in
        debian) file=stormamp-server-setup_${VERSION}_all.deb; sha=$DEB_SHA;;
        arch) file=stormamp-server-setup-$VERSION-1-any.pkg.tar.zst; sha=$ARCH_SHA;;
        *) stop "This is for Debian, Ubuntu and Arch, and systems based on them. On another Linux, StormAmp's server can be
set up in Docker by hand: $GUIDE/docker/README.md";;
    esac

    dir=$(mktemp -d)
    trap 'rm -rf "$dir"' EXIT
    trap 'exit 1' HUP INT TERM
    chmod 755 "$dir"                                    # (apt reads it as an account of its own)
    say "Downloading StormAmp Server Setup $VERSION"
    fetch "$BASE/$file" "$dir/$file" || stop "The package couldn't be downloaded from $BASE/$file"
    if [ "$(sha256sum "$dir/$file" | cut -d' ' -f1)" != "$sha" ]; then
        stop "What was downloaded isn't the package this expects, so it wasn't installed. Try again in a while."
    fi
    chmod 644 "$dir/$file"

    say "Installing it. You may be asked for your password."
    case $file in
        *.deb)
            as_root apt-get update -q || say "(Some package lists couldn't be refreshed. Carrying on.)"
            # (waits two minutes for another install or update to finish, and says so)
            as_root apt-get -o DPkg::Lock::Timeout=120 install -y --no-remove "$dir/$file" ||
                stop "It wasn't installed: the lines above say why.
If they say it couldn't get a lock, another install or update is running, or is waiting for an answer in another
window. Finish or close it, then run this again. If this account can't use sudo, run this as root.";;
        *)
            as_root pacman -U --noconfirm --needed "$dir/$file" ||
                stop "It wasn't installed: the lines above say why. If a download wasn't found, bring the system up to date
first (sudo pacman -Syu), then run this again.";;
    esac

    say ""
    if [ "$(id -u)" != 0 ] && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
        say "Installed. Opening StormAmp Server Setup: it's in the applications menu from now on."
        setsid stormamp-server-setup </dev/null >/dev/null 2>&1 &
    else
        say "Installed. Open StormAmp Server Setup from the applications menu, or with no screen, run:"
        say "  stormamp-server-setup setup"
    fi
}

main
