"""StormAmp Server Setup's window: GTK 4 and libadwaita, written for the oldest ones still about (GTK 4.6 and
libadwaita 1.1, Ubuntu 22.04; Debian 12 has 4.8 and 1.2), so nothing newer is used.

Pages: Server (Docker, start/stop/update, open StormAmp), Folders (what StormAmp can see, folders here or network
shares), Settings (port, time zone, Plex's address, where StormAmp comes from) and Log (what Setup did, and the
server's own log). A box that's wrong keeps what was typed and says why underneath it."""
import copy
import os
import signal
import subprocess
import sys
import threading

import gi
gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gio, GLib, Gtk, Pango  # noqa: E402

from . import APP_ID, VERSION, core, updates  # noqa: E402

CSS = b"""
.field-title { font-weight: bold; }
.field-error { color: @error_color; }
.field-hint { opacity: 0.7; font-size: smaller; }
.field { margin: 6px 12px; }
.logview { font-family: monospace; }
"""


class Field(Gtk.Box):
    """A titled box with an optional hint and its error underneath. The text is never cleared when it's wrong."""

    def __init__(self, title, hint="", widget=None, suffix=None, beside=""):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=3)
        self.add_css_class("field")
        if title:
            t = Gtk.Label(label=title, xalign=0)
            t.add_css_class("field-title")
            self.append(t)
        row = Gtk.Box(spacing=6)
        self.entry = widget or Gtk.Entry(hexpand=True)
        self.entry.set_hexpand(True)
        row.append(self.entry)
        for w in suffix or []:
            row.append(w)
        if beside:
            b = Gtk.Label(label=beside, xalign=0)
            b.add_css_class("field-hint")
            row.append(b)
        self.append(row)
        self.row = row
        if hint:
            h = Gtk.Label(label=hint, xalign=0, wrap=True)
            h.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
            h.add_css_class("field-hint")
            self.append(h)
        self.err = Gtk.Label(xalign=0, wrap=True, visible=False)
        self.err.add_css_class("field-error")
        self.append(self.err)

    def text(self):
        return self.entry.get_text().strip()

    def set_text(self, v):
        self.entry.set_text("" if v is None else str(v))

    def error(self, msg):
        self.err.set_text(msg or "")
        self.err.set_visible(bool(msg))


def dropdown(options, selected=0):
    d = Gtk.DropDown.new_from_strings(options)
    d.set_selected(selected)
    d.set_valign(Gtk.Align.CENTER)
    return d


def browse_button(window, field):
    b = Gtk.Button(label="Browse…", valign=Gtk.Align.CENTER)

    def pick(_b):
        fc = Gtk.FileChooserNative(title="Choose A Folder", transient_for=window,
                                   action=Gtk.FileChooserAction.SELECT_FOLDER, accept_label="Choose")
        start = field.text()
        if start and os.path.isdir(start):
            try:
                fc.set_current_folder(Gio.File.new_for_path(start))
            except GLib.Error:
                pass

        def done(dialog, resp):
            if resp == Gtk.ResponseType.ACCEPT and dialog.get_file():
                field.set_text(dialog.get_file().get_path())
            window._choosers.discard(dialog)
        fc.connect("response", done)
        window._choosers.add(fc)          # kept, or it's closed as soon as it's forgotten
        fc.show()
    b.connect("clicked", pick)
    return b


class PasswordWindow(Gtk.Window):
    """Asks for this account's password, on a desktop with nothing running that can show the system's own box.
    done(password), or done(None) if they'd rather not. A wrong one stays in the box, with what's wrong under it."""

    def __init__(self, parent, check, done):
        super().__init__(transient_for=parent, modal=True, title="Password Needed", default_width=420,
                         resizable=False)
        self.check, self.done, self.checking = check, done, False
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.pw = Field("Your Password", "The one you use for sudo. Setup asks because this desktop has nothing running "
                        "that can. It's used until this finishes, and never saved.",
                        widget=Gtk.PasswordEntry(show_peek_icon=True))
        self.pw.entry.connect("activate", self._go)
        box.append(self.pw)
        row = Gtk.Box(spacing=6, halign=Gtk.Align.END, margin_end=12, margin_bottom=12)
        self.no = Gtk.Button(label="Cancel")
        self.no.connect("clicked", lambda _b: self.close())
        self.yes = Gtk.Button(label="Continue")
        self.yes.add_css_class("suggested-action")
        self.yes.connect("clicked", self._go)
        row.append(self.no)
        row.append(self.yes)
        box.append(row)
        self.set_child(box)
        self.connect("close-request", self._closing)
        self.pw.entry.grab_focus()

    def _busy(self, on):
        self.checking = on
        self.pw.entry.set_editable(not on)      # (not greyed out: it would lose its place)
        for w in (self.no, self.yes):
            w.set_sensitive(not on)

    def _go(self, *_a):
        if self.checking:
            return
        given = self.pw.entry.get_text()        # (not .text(): a password may start or end with a space)
        self._busy(True)

        def work():
            try:
                wrong = self.check(given)
            except Exception as e:
                wrong = "It couldn't be checked: %s" % e
            GLib.idle_add(self._checked, given, wrong)
        threading.Thread(target=work, daemon=True).start()

    def _checked(self, given, wrong):
        self._busy(False)
        self.pw.error(wrong)
        if wrong:
            self.pw.entry.grab_focus()
        else:
            self._finish(given)
            self.close()
        return False

    def _finish(self, answer):
        done, self.done = self.done, None
        if done:
            done(answer)

    def _closing(self, _w):
        if self.checking:                       # (a second or two: sudo waits after a wrong one)
            return True
        self._finish(None)
        return False


class FolderEditor(Gtk.Box):
    """One folder StormAmp can use: a folder on this machine or a network share mounted here, where it goes
    inside StormAmp, and whether StormAmp may change it."""

    def __init__(self, window, prefix, entry, default_mount, optional=True, removable=False, on_remove=None):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self.window, self.prefix = window, prefix
        self.had_saved_password = bool(entry.get("share") and entry["share"].get("username"))
        if optional or removable:
            top = Gtk.Box(spacing=6)
            top.add_css_class("field")
            if optional:
                self.use = Gtk.Switch(active=bool(entry.get("enabled")), valign=Gtk.Align.CENTER)
                top.append(self.use)
                top.append(Gtk.Label(label=core.ADD_FOLDER[prefix.split(".")[1]], xalign=0, hexpand=True))
                self.use.connect("notify::active", lambda *_: self._shown())
            else:
                self.use = None
                top.append(Gtk.Label(hexpand=True))
            if removable:
                rm = Gtk.Button(label="Remove")
                rm.add_css_class("destructive-action")
                rm.connect("clicked", lambda _b: on_remove(self))
                top.append(rm)
            self.append(top)
        else:
            self.use = None
        self.body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.append(self.body)

        sh = entry.get("share") or {}
        self.where = dropdown(["A Folder On This Machine", "A Network Share (SMB Or NFS)"], 1 if sh else 0)
        self.body.append(Field("Where It Is", widget=self.where))
        self.where.connect("notify::selected", lambda *_: self._shown())

        self.host = Field("Folder On This Machine")
        self.host.set_text(entry.get("host", ""))
        self.host.row.append(browse_button(window, self.host))
        self.body.append(self.host)
        self.finder = None
        if prefix == "folders.plexdata":
            self.finder = Gtk.Button(label="Find It For Me", valign=Gtk.Align.CENTER)
            self.finder.connect("clicked", lambda _b: self.find_plex())
            self.host.row.append(self.finder)
            self._set_hint(self.host, "The folder that holds \"Plex Media Server\".")
            self.use.connect("notify::active", lambda *_: self.use.get_active() and not self.host.text()
                             and self.find_plex())

        self.share_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.kind = dropdown(["SMB (Windows, Samba, most NAS)", "NFS"], 1 if sh.get("kind") == "nfs" else 0)
        self.share_box.append(Field("Share Type", widget=self.kind))
        self.port_hint = Gtk.Label(xalign=0)
        self.port_hint.add_css_class("field-hint")
        self.port = Gtk.Entry(width_chars=6, max_width_chars=6, placeholder_text="Port", hexpand=False)
        self.port.set_text(str(sh.get("port") or ""))
        self.server = Field("Server", "The NAS or computer sharing it: a name like nas.local or an address like "
                            "192.168.1.20.", suffix=[Gtk.Label(label="Port (Optional)"), self.port, self.port_hint])
        self.server.set_text(sh.get("server", ""))
        self.port_err = Gtk.Label(xalign=0, visible=False)
        self.port_err.add_css_class("field-error")
        self.server.append(self.port_err)
        self.share_box.append(self.server)
        self.path = Field("Share", "")
        self.path.set_text(sh.get("path", ""))
        self.share_box.append(self.path)
        self.user = Field("Username (Optional)", "Leave empty for a share anyone can open.")
        self.user.set_text(sh.get("username", ""))
        self.share_box.append(self.user)
        self.pw = Field("Password", widget=Gtk.PasswordEntry(show_peek_icon=True))
        if self.had_saved_password:
            self.pw.entry.set_property("placeholder-text", "Saved: leave empty to keep it")
        self.share_box.append(self.pw)
        self.domain = Field("Domain Or Workgroup (Optional)")
        self.domain.set_text(sh.get("domain", ""))
        self.share_box.append(self.domain)
        self.mount = Field("Mount It At", "The folder on this machine the share appears in. Setup mounts it now and "
                           "at every start-up; the password is kept in a file only root can read.")
        self.mount.set_text(sh.get("mountPoint") or default_mount)
        self.share_box.append(self.mount)
        self.body.append(self.share_box)
        self.kind.connect("notify::selected", lambda *_: self._kind_changed())

        self.target = Field("Folder Inside StormAmp", "Where StormAmp sees it.")
        self.target.set_text(entry.get("target", ""))
        self.body.append(self.target)
        ro = Gtk.Box(spacing=6)
        ro.add_css_class("field")
        self.ro = Gtk.Switch(active=bool(entry.get("readOnly")), valign=Gtk.Align.CENTER)
        ro.append(self.ro)
        ro.append(Gtk.Label(label="Read Only (StormAmp can't change anything in it)", xalign=0, wrap=True))
        self.body.append(ro)
        if prefix == "folders.data":         # always /data, and always written to
            self.target.set_visible(False)
            ro.set_visible(False)
        self._kind_changed()
        self._shown()

    def find_plex(self):
        """Looks for Plex's data folder and fills it in. What's in the box stays if there's nothing to put there."""
        self.finder.set_sensitive(False)
        self._set_hint(self.host, "Looking for Plex…")

        def show(found):
            self.finder.set_sensitive(True)
            if found:
                self.host.set_text(found)
                self.host.error("")
                self._set_hint(self.host, "Found Plex's data folder on this machine.")
            else:
                self._set_hint(self.host, "Plex's data folder wasn't found on this machine. If Plex is on another "
                               "computer, turn this off. If it runs in Docker here, choose the folder its /config "
                               "is kept in.")
            return False

        def look():
            try:
                found = core.find_plex_data()
            except OSError:
                found = None
            GLib.idle_add(show, found)
        threading.Thread(target=look, daemon=True).start()

    def _kind_changed(self):
        nfs = self.kind.get_selected() == 1
        self.port_hint.set_text("Usual: %d" % core.SHARE_PORTS["nfs" if nfs else "smb"])
        for w in (self.user, self.pw, self.domain):
            w.set_visible(not nfs)
        hint = ("The exported folder, e.g. /volume1/music." if nfs else
                "The share's name, e.g. Music (a folder in it too: Music/Library).")
        self._set_hint(self.path, hint)

    @staticmethod
    def _set_hint(field, text):
        for child in _children(field):
            if isinstance(child, Gtk.Label) and child.has_css_class("field-hint"):
                child.set_text(text)
                return
        h = Gtk.Label(label=text, xalign=0, wrap=True)
        h.add_css_class("field-hint")
        field.insert_child_after(h, field.row)

    def _shown(self):
        on = self.use is None or self.use.get_active()
        self.body.set_visible(on)
        is_share = self.where.get_selected() == 1
        self.host.set_visible(not is_share)
        self.share_box.set_visible(is_share)

    def value(self, old):
        e = dict(old)
        if self.use is not None:
            e["enabled"] = self.use.get_active()
        if self.finder and self.where.get_selected() == 0 and self.host.text():
            right = core.plex_data_folder(self.host.text())
            if right != self.host.text().rstrip("/"):
                self.host.set_text(right)            # (the folder above or below it was chosen)
        e["host"] = self.host.text()
        e["target"] = self.target.text()
        e["readOnly"] = self.ro.get_active()
        if self.where.get_selected() == 1:
            e["share"] = {
                "kind": "nfs" if self.kind.get_selected() == 1 else "smb",
                "server": self.server.text(), "port": self.port.get_text().strip(),
                "path": self.path.text(), "mountPoint": self.mount.text(),
                "username": "" if self.kind.get_selected() == 1 else self.user.text(),
                "domain": "" if self.kind.get_selected() == 1 else self.domain.text(),
            }
        else:
            e["share"] = None
        return e

    def password(self):
        if self.where.get_selected() != 1 or self.kind.get_selected() == 1 or not self.user.text():
            return None
        pw = self.pw.entry.get_text()
        return pw if pw or not self.had_saved_password else None

    def fields(self):
        p = self.prefix
        return {p + ".host": self.host, p + ".target": self.target, p + ".share.server": self.server,
                p + ".share.path": self.path, p + ".share.mountPoint": self.mount, p + ".share.username": self.user,
                p + ".share.domain": self.domain, p + ".share.kind": self.server}

    def port_error(self, msg):
        self.port_err.set_text(msg or "")
        self.port_err.set_visible(bool(msg))


def _children(w):
    c = w.get_first_child()
    while c:
        yield c
        c = c.get_next_sibling()


def page(title):
    p = Adw.PreferencesPage()
    p.set_title(title)
    return p


def group(title, description=""):
    g = Adw.PreferencesGroup(title=title)
    if description:
        g.set_description(description)
    return g


def button_row(*buttons):
    b = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, column_spacing=6, row_spacing=6,
                    max_children_per_line=6, homogeneous=False)
    b.add_css_class("field")
    for x in buttons:
        b.append(x)
    return b


class Window(Adw.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title="StormAmp Server Setup", default_width=820, default_height=760)
        self._choosers = set()
        self.busy = False
        self.follow = None
        self.settings, self.found = core.load_settings()
        if not self.settings["folders"]["data"]["host"]:
            self.settings["folders"]["data"]["host"] = os.path.join(self.settings["installFolder"], "data")
        self.saved = copy.deepcopy(self.settings) if self.found else None

        self.toasts = Adw.ToastOverlay()
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.toasts.set_child(outer)
        self.set_content(self.toasts)
        header = Adw.HeaderBar()
        self.stack = Adw.ViewStack(vexpand=True)
        title = Adw.ViewSwitcherTitle(stack=self.stack, title="StormAmp Server Setup")
        header.set_title_widget(title)
        outer.append(header)
        outer.append(self.stack)
        bar = Adw.ViewSwitcherBar(stack=self.stack)
        title.bind_property("title-visible", bar, "reveal", 0)
        outer.append(bar)

        self.fields = {}
        self.connect("close-request", self._closing)
        self._build_server()
        self._build_folders()
        self._build_settings()
        self._build_log()
        self.opened = self.gather()
        self.refresh()
        if updates.setup_mode() != "off":
            self.look_for_setup()
        GLib.timeout_add_seconds(6, self._tick)
        if not self.found:
            self.stack.set_visible_child_name("folders")
            self.toast("Choose StormAmp's folders, then Save And Start on the Server page.")

    # ------------------------------------------------------------ pages

    def _build_server(self):
        p = page("Server")
        g = group("Docker", "StormAmp's server runs in a Docker container.")
        self.docker_label = Gtk.Label(xalign=0, wrap=True)
        self.docker_label.add_css_class("field")
        g.add(self.docker_label)
        fam = core.distro_family()
        self.method = dropdown(["This System's Own Packages", "Docker's Own Packages (docker.com)"])
        self.method_field = Field("Install From", "Debian 12 has no compose plugin of its own: choose Docker's "
                                  "own packages there.", widget=self.method)
        self.method_field.set_visible(fam == "debian")
        g.add(self.method_field)
        grp_box = Gtk.Box(spacing=6)
        grp_box.add_css_class("field")
        self.add_group = Gtk.CheckButton(active=True, valign=Gtk.Align.START)
        gl = Gtk.Label(label="Let Me Use Docker Without A Password (adds you to the docker group, which is as "
                       "powerful as root; takes effect after signing in again)", xalign=0, wrap=True, hexpand=True)
        self.add_group.update_property([Gtk.AccessibleProperty.LABEL], ["Let Me Use Docker Without A Password"])
        grp_box.append(self.add_group)
        grp_box.append(gl)
        g.add(grp_box)
        self.b_install = Gtk.Button(label="Install Docker")
        self.b_install.add_css_class("suggested-action")
        self.b_install.connect("clicked", lambda _b: self.job("Installing Docker", lambda r: core.install_docker(
            r, "docker-repo" if self.method.get_selected() == 1 else "distro", self.add_group.get_active())))
        self.b_dstart = Gtk.Button(label="Start Docker")
        self.b_dstart.connect("clicked", lambda _b: self.job("Starting Docker",
                                                             lambda r: r.helper({"verb": "enable-docker"})))
        g.add(button_row(self.b_install, self.b_dstart))
        p.add(g)

        g = group("StormAmp")
        self.status_label = Gtk.Label(xalign=0, wrap=True)
        self.status_label.add_css_class("field")
        g.add(self.status_label)
        self.b_apply = Gtk.Button(label="Save And Start")
        self.b_apply.add_css_class("suggested-action")
        self.b_apply.connect("clicked", self.on_apply)
        self.b_start = Gtk.Button(label="Start")
        self.b_start.connect("clicked", lambda _b: self.compose_job("Starting StormAmp", ["up", "-d"]))
        self.b_stop = Gtk.Button(label="Stop")
        self.b_stop.connect("clicked", lambda _b: self.compose_job("Stopping StormAmp", ["stop"]))
        self.b_restart = Gtk.Button(label="Restart")
        self.b_restart.connect("clicked", lambda _b: self.compose_job("Restarting StormAmp", ["restart"]))
        self.b_update = Gtk.Button(label="Update StormAmp")
        self.b_update.connect("clicked", lambda _b: self.job("Updating StormAmp",
                                                             lambda r: updates.update(r, self.settings)))
        self.b_open = Gtk.Button(label="Open StormAmp")
        self.b_open.connect("clicked", self.on_open)
        g.add(button_row(self.b_apply, self.b_start, self.b_stop, self.b_restart, self.b_update, self.b_open))
        hint = Gtk.Label(xalign=0, wrap=True, label=(
            "Save And Start saves every page, mounts any network shares, fetches or builds StormAmp and starts it. "
            "Then open StormAmp and choose Set Up: Choose Your Plex Server."))
        hint.add_css_class("field-hint")
        hint.add_css_class("field")
        g.add(hint)
        p.add(g)

        s = self.settings
        g = group("Updates And Service")
        self.updates_label = Gtk.Label(xalign=0, wrap=True)
        self.updates_label.add_css_class("field")
        g.add(self.updates_label)
        self.b_check = Gtk.Button(label="Check For Updates")
        self.b_check.connect("clicked", self.on_check)
        self.b_notes = Gtk.Button(label="See The Release")
        self.b_notes.connect("clicked", lambda _b: self.open_address(updates.load_state(self.settings).get("url")))
        g.add(button_row(self.b_check, self.b_notes))
        self.modes = ["off", "tell", "auto"]
        self.f_updates = dropdown(["Don't Look", "Tell Me", "Install It For Me"], self.modes.index(s["updates"])
                                  if s["updates"] in self.modes else 0)
        self.f_hour = dropdown(["%02d:00" % h for h in range(24)], s["updateHour"])
        self.hour_label = Gtk.Label(label="Look Each Day After")
        self.updates_field = Field("When There's A Newer StormAmp", "", widget=self.f_updates,
                                   suffix=[self.hour_label, self.f_hour])
        g.add(self.updates_field)
        self.mode_hint = Gtk.Label(xalign=0, wrap=True)
        self.mode_hint.add_css_class("field-hint")
        self.updates_field.append(self.mode_hint)
        self.f_updates.connect("notify::selected", lambda *_: self._mode_shown())
        sbox = Gtk.Box(spacing=6)
        sbox.add_css_class("field")
        self.f_service = Gtk.CheckButton(active=bool(s["service"]), valign=Gtk.Align.START)
        self.f_service.update_property([Gtk.AccessibleProperty.LABEL], ["Run StormAmp As A System Service"])
        sbox.append(self.f_service)
        sbox.append(Gtk.Label(xalign=0, wrap=True, hexpand=True, label=(
            "Run StormAmp As A System Service (stormamp-server.service). It starts with this machine either way. As a "
            "service it's also stopped cleanly at shutdown, shows in systemctl, and starts again after a restart even if "
            "you'd stopped it.")))
        g.add(sbox)
        self.b_background = Gtk.Button(label="Save Updates And Service")
        self.b_background.connect("clicked", self.on_background)
        g.add(button_row(self.b_background))
        if not core.has_systemd():
            for w in (self.f_updates, self.f_hour, self.f_service):
                w.set_sensitive(False)
            self.no_systemd = True
        self._mode_shown()
        p.add(g)

        g = group("This Setup App")
        self.setup_label = Gtk.Label(xalign=0, wrap=True)
        self.setup_label.add_css_class("field")
        g.add(self.setup_label)
        self.b_setup_check = Gtk.Button(label="Check For A Newer Setup")
        self.b_setup_check.connect("clicked", lambda _b: self.look_for_setup(asked=True))
        self.b_setup = Gtk.Button(label="Update Setup")
        self.b_setup.add_css_class("suggested-action")
        self.b_setup.connect("clicked", self.on_update_setup)
        g.add(button_row(self.b_setup, self.b_setup_check))
        self.f_setup = dropdown(["Don't Look", "Tell Me", "Install It For Me"],
                                updates.SETUP_MODES.index(updates.setup_mode()))
        self.setup_field = Field("When There's A Newer Setup", "", widget=self.f_setup)
        self.setup_hint = Gtk.Label(xalign=0, wrap=True)
        self.setup_hint.add_css_class("field-hint")
        self.setup_field.append(self.setup_hint)
        self.f_setup.connect("notify::selected", lambda *_: self._setup_mode_shown())
        g.add(self.setup_field)
        self.b_setup_save = Gtk.Button(label="Save This Choice")
        self.b_setup_save.connect("clicked", self.on_setup_mode)
        g.add(button_row(self.b_setup_save))
        self.setup_new, self.setup_error, self.setup_looking, self.setup_looked = "", "", False, False
        self._setup_mode_shown()
        p.add(g)
        self.stack.add_titled(p, "server", "Server").set_icon_name("network-server-symbolic")

    # ------------------------------------------------------------ Setup itself

    def _setup_mode_shown(self):
        i = self.f_setup.get_selected()
        self.setup_hint.set_text([
            "Setup only looks when you choose Check For A Newer Setup.",
            "Setup looks each time you open it, and says so here.",
            "Setup looks once a day, even when it's closed, and installs it by itself. StormAmp and Docker aren't "
            "touched. You're asked for your password once, when you save this." if core.has_systemd() else
            "This machine doesn't use systemd, so Setup can't update itself here."][i])
        self._show_setup()

    def _show_setup(self):
        """What's known about Setup's own version, and which of its buttons can be used."""
        disk = updates.setup_on_disk()
        waiting = disk != VERSION
        if waiting:
            t = "Setup %s is installed. This window is still %s: restart Setup to use the new one." % (disk, VERSION)
        elif self.setup_looking:
            t = "This is Setup %s. Looking for a newer one…" % VERSION
        elif self.setup_new:
            t = "A newer Setup is available: %s. You have %s. Choose Update Setup to get it." % (self.setup_new, VERSION)
        elif self.setup_error:
            t = "This is Setup %s. %s" % (VERSION, self.setup_error)
        else:
            t = "This is Setup %s%s" % (VERSION, ", the newest." if self.setup_looked else ".")
        self.setup_label.set_text(t)
        free = not self.busy
        self.b_setup.set_label("Restart Setup" if waiting else "Update Setup")
        self.b_setup.get_parent().set_visible(waiting or bool(self.setup_new))     # (its place in the row too)
        self.b_setup.set_sensitive(free)
        self.b_setup_check.get_parent().set_visible(not waiting)
        self.b_setup_check.set_sensitive(free and not self.setup_looking)
        mode = updates.SETUP_MODES[self.f_setup.get_selected()]
        self.b_setup_save.set_sensitive(free and mode != updates.setup_mode() and (mode != "auto" or core.has_systemd()))

    def look_for_setup(self, asked=False):
        if self.setup_looking:
            return
        self.setup_looking, self.setup_error = True, ""
        self._show_setup()

        def look():
            new, err = "", ""
            try:
                new = updates.newer_setup()
            except core.SetupError as e:
                err = str(e)
            GLib.idle_add(found, new, err)

        def found(new, err):
            self.setup_looking = False
            if not err:
                self.setup_new, self.setup_looked = new, True
                if new and not asked:
                    t = Adw.Toast(title="A newer Setup is available: %s" % new, button_label="Update Setup", timeout=20)
                    t.connect("button-clicked", self.on_update_setup)
                    self.toasts.add_toast(t)
            elif asked:                      # (just opened with no internet: nothing to say about it)
                self.setup_error = err
            self._show_setup()
            return False
        threading.Thread(target=look, daemon=True).start()

    def on_update_setup(self, _b):
        if updates.setup_on_disk() != VERSION:
            self.restart_setup()
            return

        def go(r):
            updates.update_setup(r)
            GLib.idle_add(self._setup_updated)
        self.job("Updating Setup", go)

    def _setup_updated(self):
        if self.busy:                        # (the job is just finishing)
            GLib.timeout_add(200, self._setup_updated)
            return False
        if updates.setup_on_disk() == VERSION:
            self.setup_new, self.setup_looked = "", True         # (there was nothing newer after all)
            self._show_setup()
        else:
            self.restart_setup()
        return False

    def restart_setup(self):
        """Offers to close this window and open the version that's installed now."""
        if self.busy:
            self.toast("Wait for the last thing to finish first.")
            return
        d = Gtk.MessageDialog(transient_for=self, modal=True, text="Restart Setup?", secondary_text=(
            "Setup %s is installed. Restarting closes this window and opens the new one. StormAmp keeps running.%s"
            % (updates.setup_on_disk(), "\n\nYou've changed something here and not saved it: restarting loses that."
               if self.unsaved() else "")))
        d.add_button("Later", Gtk.ResponseType.CANCEL)
        d.add_button("Restart Setup", Gtk.ResponseType.ACCEPT).add_css_class("suggested-action")

        def answered(_d, what):
            d.destroy()
            if what != Gtk.ResponseType.ACCEPT:
                return
            # Once this one has gone: while it's here, opening Setup only brings this window forward.
            # (exe, not kill -0: a program that's ended but not been cleared away yet still answers that)
            subprocess.Popen(["sh", "-c", 'while [ -e "/proc/$1/exe" ]; do sleep 0.2; done; exec "$2"', "sh",
                              str(os.getpid()), os.path.realpath(sys.argv[0])],
                             start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL)
            self.stop_follow()
            self.get_application().quit()
        d.connect("response", answered)
        d.present()

    def unsaved(self):
        return self.gather() != self.opened or bool(self.passwords())

    def on_setup_mode(self, _b):
        mode = updates.SETUP_MODES[self.f_setup.get_selected()]
        self.job("Saving how Setup is updated", lambda r: updates.set_setup_mode(r, mode), switch_to_log=False)

    def _mode_shown(self):
        i = self.f_updates.get_selected()
        self.hour_label.set_visible(i > 0)
        self.f_hour.set_visible(i > 0)
        self.mode_hint.set_text("This machine doesn't use systemd, so Setup can't look by itself here." if
                                getattr(self, "no_systemd", False) else [
            "Setup only looks when you choose Check For Updates.",
            "Setup looks once a day, even when it's closed, and shows a desktop notification if you're signed in here.",
            "It's installed at that time (or when this machine is next on), which restarts StormAmp and stops anything playing for a moment. If the new "
            "version doesn't start, the one before is put back. Needs the docker group."][i])

    def _build_folders(self):
        p = page("Folders")
        self.editors = {}
        for key, title, _t, _ro, why in core.FOLDERS:
            if key == "videos":
                p.add(self._mv_place_group())
            g = group(title, why)
            ed = FolderEditor(self, "folders." + key, self.settings["folders"][key],
                              "/mnt/stormamp/" + key, optional=key != "data")
            self.editors[key] = ed
            self.fields.update(ed.fields())
            g.add(ed)
            p.add(g)
        self.extra_group = group("Other Folders", "Anything else StormAmp should see, e.g. a Tidarr or downloads "
                                 "folder kept apart from the music, at a folder inside StormAmp of your choosing. "
                                 "Audiobooks don't need one: StormAmp gets them from Audiobookshelf, which you "
                                 "connect in StormAmp under Books.")
        self.extra_eds = []
        add = Gtk.Button(label="Add A Folder", halign=Gtk.Align.START)
        add.add_css_class("field")
        add.connect("clicked", lambda _b: self._add_extra({"host": "", "target": "/other%d" % (len(self.extra_eds) + 1),
                                                           "readOnly": False, "share": None}))
        self.extra_add = add
        self.extra_group.add(add)
        for e in self.settings.get("extra") or []:
            self._add_extra(e)
        p.add(self.extra_group)
        self.stack.add_titled(p, "folders", "Folders").set_icon_name("folder-symbolic")

    def _mv_place_group(self):
        """Where music videos go once they're downloaded or moved out of the music folder (STORMAMP_MV_PLACE)."""
        g = group("Music Videos Go In", "Where YouTube Music videos go once yt-dlp has downloaded them, and where "
                  "Tidarr's are moved to. Separate Folder: the Music Videos folder below (Plex's Global music videos "
                  "path), one folder per artist. Alongside The Music: in the Music folder, beside each song's own "
                  "file, named the way Plex links a video to its song. Choose In StormAmp leaves it to StormAmp's "
                  "Settings › Folders.")
        keys = [k for k, _l in core.MV_PLACES]
        cur = self.settings.get("mvPlace", "")
        self.mv_place = dropdown([lbl for _k, lbl in core.MV_PLACES], keys.index(cur) if cur in keys else 0)
        self.f_mvplace = Field("Music Videos Go In", widget=self.mv_place)
        self.fields["mvPlace"] = self.f_mvplace
        g.add(self.f_mvplace)
        return g

    def _add_extra(self, entry):
        i = len(self.extra_eds)
        ed = FolderEditor(self, "extra.%d" % i, entry, "/mnt/stormamp/other%d" % (i + 1), optional=False,
                          removable=True, on_remove=self._remove_extra)
        ed.entry_data = entry
        self.extra_eds.append(ed)
        self.extra_group.add(ed)

    def _remove_extra(self, ed):
        self.extra_group.remove(ed)
        self.extra_eds.remove(ed)

    def _build_settings(self):
        s = self.settings
        p = page("Settings")
        g = group("StormAmp's Address")
        self.f_port = Field("Port", "The port StormAmp answers on, on this machine.", beside="Usual: 8765")
        self.f_port.entry.set_width_chars(6)
        self.f_port.set_text(s["port"])
        g.add(self.f_port)
        self.f_names = Field("Machine Names (Optional)", "Names you open StormAmp by that it wouldn't otherwise "
                             "know (it says \"Bad host\"), with commas between them, e.g. nas,nas.local.")
        self.f_names.set_text(s["hostNames"])
        g.add(self.f_names)
        self.f_tz = Field("Time Zone", "Like Australia/Brisbane or Europe/London: when nightly jobs run.")
        self.f_tz.set_text(s["timeZone"])
        g.add(self.f_tz)
        p.add(g)

        g = group("Plex", "Optional: only when Plex runs on this machine (or one StormAmp should use without "
                  "being set up). Otherwise you choose your Plex server in StormAmp itself.")
        pl = s["plex"]
        self.plex_scheme = dropdown(["http", "https"], 1 if pl.get("scheme") == "https" else 0)
        self.plex_port = Gtk.Entry(width_chars=6, max_width_chars=6, placeholder_text="Port", hexpand=False)
        self.plex_port.set_text(str(pl.get("port") or ""))
        pbeside = Gtk.Label(label="Usual: 32400")
        pbeside.add_css_class("field-hint")
        self.f_plex = Field("Plex's Address", "This machine's address on your network, not 127.0.0.1 (inside Docker "
                            "that's the container itself).",
                            suffix=[Gtk.Label(label="Port (Optional)"), self.plex_port, pbeside])
        self.f_plex.row.prepend(self.plex_scheme)
        self.f_plex.set_text(pl.get("host", ""))
        self.plex_port_err = Gtk.Label(xalign=0, visible=False)
        self.plex_port_err.add_css_class("field-error")
        self.f_plex.append(self.plex_port_err)
        g.add(self.f_plex)
        p.add(g)

        g = group("Where StormAmp Comes From")
        srcs = ["github", "folder", "image"]
        self.src = dropdown(["StormAmp's Source On GitHub (Built Here)", "A Folder Of StormAmp's Source (Built Here)",
                             "A Published Docker Image"], srcs.index(s["source"]) if s["source"] in srcs else 0)
        g.add(Field("StormAmp From", "Building takes a few minutes the first time and after each update.",
                    widget=self.src))
        self.f_srcdir = Field("Source Folder", "The folder with StormAmp's Dockerfile in it.")
        self.f_srcdir.set_text(s["sourceFolder"])
        self.f_srcdir.row.append(browse_button(self, self.f_srcdir))
        g.add(self.f_srcdir)
        self.f_image = Field("Image", "e.g. ghcr.io/owner/stormamp:latest")
        self.f_image.set_text(s["image"])
        g.add(self.f_image)
        self.src.connect("notify::selected", lambda *_: self._src_shown())
        self._src_shown()
        p.add(g)

        g = group("Install")
        self.f_install = Field("Install Folder", "Where Setup keeps the compose file, its settings and StormAmp's "
                               "source. /opt/stormamp, or a folder in your home such as ~/stormamp.")
        self.f_install.set_text(s["installFolder"])
        self.f_install.row.append(browse_button(self, self.f_install))
        g.add(self.f_install)
        self.f_container = Field("Container Name", "Change it only if you already have a container called stormamp.")
        self.f_container.set_text(s["container"])
        g.add(self.f_container)
        self.f_uid = Field("Run As Account (Id)", "The account that owns StormAmp's folders: you, to begin with.")
        self.f_uid.entry.set_width_chars(8)
        self.f_uid.set_text(s["uid"])
        g.add(self.f_uid)
        self.f_gid = Field("Run As Group (Id)")
        self.f_gid.entry.set_width_chars(8)
        self.f_gid.set_text(s["gid"])
        g.add(self.f_gid)
        p.add(g)

        self.fields.update({"port": self.f_port, "hostNames": self.f_names, "timeZone": self.f_tz,
                            "plex.host": self.f_plex, "source": self.f_srcdir, "sourceFolder": self.f_srcdir,
                            "image": self.f_image, "installFolder": self.f_install, "container": self.f_container,
                            "uid": self.f_uid, "gid": self.f_gid})
        self.stack.add_titled(p, "settings", "Settings").set_icon_name("emblem-system-symbolic")

    def _src_shown(self):
        i = self.src.get_selected()
        self.f_srcdir.set_visible(i == 1)
        self.f_image.set_visible(i == 2)

    def _build_log(self):
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=6, margin_bottom=6,
                      margin_start=6, margin_end=6)
        self.b_logs = Gtk.Button(label="Show Server Log")
        self.b_logs.connect("clicked", self.on_logs)
        self.b_logs_stop = Gtk.Button(label="Stop Following", sensitive=False)
        self.b_logs_stop.connect("clicked", lambda _b: self.stop_follow())
        clear = Gtk.Button(label="Clear")
        clear.connect("clicked", lambda _b: self.buf.set_text(""))
        top = Gtk.Box(spacing=6)
        for b in (self.b_logs, self.b_logs_stop, clear):
            top.append(b)
        box.append(top)
        self.view = Gtk.TextView(editable=False, monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
        self.view.add_css_class("logview")
        self.buf = self.view.get_buffer()
        sc = Gtk.ScrolledWindow(vexpand=True)
        sc.set_child(self.view)
        box.append(sc)
        self.stack.add_titled(box, "log", "Log").set_icon_name("text-x-generic-symbolic")

    # ------------------------------------------------------------ reading the boxes

    def gather(self):
        s = copy.deepcopy(self.settings)
        s["port"] = self.f_port.text()
        try:
            s["port"] = int(s["port"])
        except ValueError:
            pass
        s["hostNames"] = self.f_names.text()
        s["timeZone"] = self.f_tz.text()
        s["plex"] = {"scheme": "https" if self.plex_scheme.get_selected() == 1 else "http",
                     "host": self.f_plex.text(), "port": self.plex_port.get_text().strip()}
        s["source"] = ["github", "folder", "image"][self.src.get_selected()]
        s["mvPlace"] = core.MV_PLACES[self.mv_place.get_selected()][0]
        self._gather_background(s)
        s["sourceFolder"] = self.f_srcdir.text()
        s["image"] = self.f_image.text()
        s["installFolder"] = os.path.expanduser(self.f_install.text()).rstrip("/") or "/"
        s["container"] = self.f_container.text()
        for f, w in (("uid", self.f_uid), ("gid", self.f_gid)):
            try:
                s[f] = int(w.text())
            except ValueError:
                s[f] = w.text()
        for key, ed in self.editors.items():
            s["folders"][key] = ed.value(s["folders"][key])
        for i, ed in enumerate(self.extra_eds):
            ed.prefix = "extra.%d" % i          # (after a Remove, the ones below move up)
        s["extra"] = [ed.value(getattr(ed, "entry_data", {})) for ed in self.extra_eds]
        return s

    def _gather_background(self, s):
        s["service"] = self.f_service.get_active()
        s["updates"] = self.modes[self.f_updates.get_selected()]
        s["updateHour"] = self.f_hour.get_selected()

    def passwords(self):
        out = {}
        for ed in list(self.editors.values()) + self.extra_eds:
            pw = ed.password()
            if pw is not None:
                out[ed.mount.text()] = pw
        return out

    def show_errors(self, errs):
        for k, f in self.fields.items():
            if not k.endswith(".share.kind"):
                f.error(errs.get(k))
        for ed in list(self.editors.values()) + self.extra_eds:
            ed.port_error(errs.get(ed.prefix + ".share.port"))
        self.plex_port_err.set_text(errs.get("plex.port", ""))
        self.plex_port_err.set_visible("plex.port" in errs)
        # Fields made since (Other Folders added after building) are looked up by their editor.
        for ed in self.extra_eds:
            for k, f in ed.fields().items():
                f.error(errs.get(k))
        if errs:
            first = sorted(errs)[0]
            self.stack.set_visible_child_name("settings" if not first.startswith(("folders", "extra", "mvPlace"))
                                              else "folders")

    # ------------------------------------------------------------ doing things

    def say(self, line):
        GLib.idle_add(self._append, line)

    def _append(self, line):
        end = self.buf.get_end_iter()
        self.buf.insert(end, line + "\n")
        extra = self.buf.get_line_count() - 5000
        if extra > 0:                        # (a log followed for days doesn't fill the memory)
            self.buf.delete(self.buf.get_start_iter(), self.buf.get_iter_at_line(extra)[1])
        self.buf.place_cursor(self.buf.get_end_iter())
        self.view.scroll_to_mark(self.buf.get_insert(), 0, False, 0, 0)
        return False

    def toast(self, msg):
        self.toasts.add_toast(Adw.Toast(title=GLib.markup_escape_text(msg), timeout=6))

    def ask_password(self, check):
        """core.Runner's ask_password, called from a job's own thread: waits there for PasswordWindow's answer."""
        answer, ready = [], threading.Event()

        def done(pw):
            answer.append(pw)
            ready.set()

        def show():
            PasswordWindow(self, check, done).present()
            return False
        GLib.idle_add(show)
        ready.wait()
        return answer[0]

    def job(self, title, fn, switch_to_log=True):
        if self.busy:
            self.toast("Wait for the last thing to finish first.")
            return
        self.busy = True
        self._sensitive()
        if switch_to_log:
            self.stack.set_visible_child_name("log")
        self.say("— %s —" % title)

        def work():
            r = core.Runner(self.say, elevate="pkexec", ask_password=self.ask_password)
            err = None
            try:
                fn(r)
            except core.SetupError as e:
                err = str(e)
            except Exception as e:      # shown, not lost in a terminal nobody's looking at
                err = "Something went wrong: %s" % e
            GLib.idle_add(self._job_done, title, err)
        threading.Thread(target=work, daemon=True).start()

    def _job_done(self, title, err):
        self.busy = False
        if err:
            self.say(err)
            self.toast(err)
        else:
            self.say("Done.")
            self.toast("%s: done." % title)
        self.refresh()
        return False

    def compose_job(self, title, args):
        self.job(title, lambda r: r.docker(self.settings, args))

    def on_apply(self, _b):
        s = self.gather()
        errs = dict(core.check_there(s), **core.check_settings(s))
        self.show_errors(errs)
        if errs:
            self.toast("Some boxes need changing: they say why underneath.")
            return
        before = self.saved
        pws = self.passwords()

        def go(r):
            core.apply(r, s, before=before, passwords=pws)
            self.settings, self.saved, self.opened = s, copy.deepcopy(s), copy.deepcopy(s)
            GLib.idle_add(self._forget_passwords)
            if core.has_systemd() and not s["offered"]:
                GLib.idle_add(self._offer_service)
        self.job("Saving and starting StormAmp", go)

    def _forget_passwords(self):
        for ed in list(self.editors.values()) + self.extra_eds:
            if ed.password() is not None:
                ed.pw.entry.set_text("")
                ed.had_saved_password = True
                ed.pw.entry.set_property("placeholder-text", "Saved: leave empty to keep it")
        return False

    def _offer_service(self):
        """Once, after the first save: a service, and being told of updates."""
        if self.busy:                        # (the save is just finishing)
            GLib.timeout_add(200, self._offer_service)
            return False
        s = self.settings
        s["offered"] = True
        core.save_settings(s)
        if s["service"] and (s["updates"] != "off" or s["source"] == "folder"):
            return False                     # chosen already
        looks = s["updates"] == "off" and s["source"] != "folder"
        keep = updates.setup_mode() == "tell"
        d = Gtk.MessageDialog(transient_for=self, modal=True, text="Install StormAmp As A Service?", secondary_text=(
            "StormAmp is running, and starts with this machine. As a system service it's also stopped cleanly at "
            "shutdown and shows in systemctl.%s%s\n\nYou can change this later on the Server page."
            % (" Setup will also look for StormAmp updates once a day and tell you." if looks else "",
               " It'll keep itself, the Setup app, up to date too." if keep else "")))
        d.add_button("Not Now", Gtk.ResponseType.CANCEL)
        d.add_button("Install As A Service", Gtk.ResponseType.ACCEPT).add_css_class("suggested-action")

        def answered(_d, what):
            d.destroy()
            if what == Gtk.ResponseType.ACCEPT:
                self.f_service.set_active(True)
                if looks:
                    self.f_updates.set_selected(1)
                self.on_background(None, keep=keep)
        d.connect("response", answered)
        d.present()
        return False

    def on_background(self, _b, keep=False):
        s = copy.deepcopy(self.settings)
        self._gather_background(s)
        s["offered"] = True

        def go(r):
            core.set_background(r, s)
            core.save_settings(s)
            self.settings, self.saved = s, copy.deepcopy(s)
            for k in ("service", "updates", "updateHour", "offered"):
                self.opened[k] = s[k]
            if keep:
                updates.set_setup_mode(r, "auto")
                GLib.idle_add(self.f_setup.set_selected, 2)
        self.job("Saving updates and service", go)

    def on_check(self, _b):
        self.b_check.set_sensitive(False)
        self.updates_label.set_text("Looking for updates…")
        s = self.settings

        def look():
            try:
                updates.check(s)
            except OSError as e:
                GLib.idle_add(self.toast, "Couldn't keep what was found: %s" % e)
            GLib.idle_add(self._checked)
        self.checking = True
        threading.Thread(target=look, daemon=True).start()

    def _checked(self):
        self.checking = False
        self._sensitive()
        return False

    def on_open(self, _b):
        self.open_address(core.web_address(self.settings))

    def open_address(self, url):
        try:
            Gio.AppInfo.launch_default_for_uri(url, None)
        except GLib.Error as e:
            self.toast("Couldn't open a browser: %s" % e.message)

    def on_logs(self, _b):
        if self.follow:
            return
        self.stack.set_visible_child_name("log")
        s = self.settings
        if core.run(["docker", "info", "--format", "{{.ServerVersion}}"]).returncode != 0:
            self.say("(This account can't use Docker without a password yet, so here's the latest, not followed.)")
            self.job("Server log", lambda r: r.helper({"verb": "compose", "folder": s["installFolder"],
                                                       "args": ["logs", "--no-color", "--tail", "300"]}))
            return
        try:
            self.follow = subprocess.Popen(["docker", "compose", "logs", "--no-color", "--tail", "300", "-f"],
                                           cwd=s["installFolder"], stdout=subprocess.PIPE,
                                           stderr=subprocess.STDOUT, text=True, bufsize=1,
                                           start_new_session=True)
        except OSError as e:
            self.toast(str(e))
            return
        self.b_logs.set_sensitive(False)
        self.b_logs_stop.set_sensitive(True)
        proc = self.follow

        def read():
            for line in proc.stdout:
                self.say(line.rstrip("\n"))
            GLib.idle_add(self._follow_ended, proc)
        threading.Thread(target=read, daemon=True).start()

    def stop_follow(self):
        if self.follow:
            try:                             # docker and the compose plugin it starts
                os.killpg(self.follow.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass

    def _closing(self, _w):
        if self.busy:                        # closing half way would leave things half done
            self.toast("Wait for this to finish first.")
            return True
        self.stop_follow()
        return False

    def _follow_ended(self, proc):
        if self.follow is proc:
            self.follow = None
        self.b_logs.set_sensitive(True)
        self.b_logs_stop.set_sensitive(False)
        return False

    # ------------------------------------------------------------ state

    def _tick(self):
        if not self.busy:
            self.refresh()
        return True

    def refresh(self):
        s = self.settings

        def look():
            st = core.docker_state()
            status = core.status(s) if st["access"] else ("unknown" if st["docker"] else "missing")
            GLib.idle_add(self._show_state, st, status)
        threading.Thread(target=look, daemon=True).start()

    def _show_state(self, st, status):
        self.dstate, self.sstate = st, status
        if not st["docker"]:
            d = "Docker isn't installed."
        elif not st["compose"]:
            d = "Docker is installed, but not its compose plugin (docker compose)."
        elif st["service"] not in ("active", "") and not st["access"]:
            d = "Docker is installed but not running."
        elif not st["access"]:
            d = ("Docker is running. You'll be asked for your password to use it until you sign in again"
                 if st["group"] else "Docker is running. You'll be asked for your password each time Setup uses it.")
        else:
            d = "Docker is installed and running."
        self.docker_label.set_text(d)
        words = {"running": "StormAmp is running: %s" % core.web_address(self.settings),
                 "stopped": "StormAmp is stopped.",
                 "missing": "StormAmp isn't set up yet." if self.saved is None else "StormAmp's container isn't there.",
                 "unknown": "Setup can't see whether StormAmp is running without your password."}
        self.status_label.set_text(words.get(status, status))
        self._sensitive()
        return False

    def _sensitive(self):
        st = getattr(self, "dstate", None) or {}
        status = getattr(self, "sstate", "missing")
        free = not self.busy
        ok = bool(st.get("docker") and st.get("compose"))
        self.b_install.set_sensitive(free and not ok)
        self.method_field.set_sensitive(free and not ok)
        self.b_dstart.set_sensitive(free and ok and st.get("service") not in ("active", ""))
        self.b_apply.set_sensitive(free and ok)
        made = self.saved is not None
        self.b_start.set_sensitive(free and ok and made and status != "running")
        self.b_stop.set_sensitive(free and ok and made and status in ("running", "unknown"))
        self.b_restart.set_sensitive(free and ok and made and status in ("running", "unknown"))
        self.b_update.set_sensitive(free and ok and made)
        self.b_open.set_sensitive(made)
        checking = getattr(self, "checking", False)
        ust = updates.load_state(self.settings) if made else {}
        if not checking:
            self.updates_label.set_text(updates.describe(self.settings, ust) if made else
                                        "Setup can look for updates once StormAmp is set up.")
        self.b_check.set_sensitive(free and made and not checking and self.settings["source"] != "folder")
        self.b_notes.set_visible(bool(ust.get("url")) and bool(ust.get("newer") or ust.get("failed")))
        self.b_background.set_sensitive(free and made and core.has_systemd())
        self._show_setup()


class App(Adw.Application):
    def __init__(self):
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.FLAGS_NONE)

    def do_startup(self):
        Adw.Application.do_startup(self)
        css = Gtk.CssProvider()
        css.load_from_data(CSS)
        from gi.repository import Gdk
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css,
                                                  Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        about = Gio.SimpleAction.new("about", None)
        about.connect("activate", lambda *_: self._about())
        self.add_action(about)

    def _about(self):
        Gtk.AboutDialog(transient_for=self.get_active_window(), modal=True, program_name="StormAmp Server Setup",
                        version=VERSION, license_type=Gtk.License.AGPL_3_0,
                        comments="Puts StormAmp's server in Docker and looks after it.").present()

    def do_activate(self):
        w = self.get_active_window() or Window(self)
        w.present()


def main():
    return App().run(None)
