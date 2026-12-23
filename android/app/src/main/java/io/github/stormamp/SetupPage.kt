package io.github.stormamp

import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.SecureRandom

/**
 * On a TV: a little set-up page of the box's own, for a phone on the same Wi-Fi (its address
 * is shown as a QR code), so the server's addresses are typed on the phone and not with the
 * TV's remote. Only while the TV's server dialog is open; its address has a random key, so
 * only someone who can see the TV can use it. [onSet] gets the web and home addresses (on the
 * page's thread).
 */
class SetupPage(private val web: String, private val home: String, private val onSet: (String, String) -> Unit) {
    val key: String = (1..8).map { "abcdefghjkmnpqrstuvwxyz23456789"[rnd.nextInt(31)] }.joinToString("")
    private val sock = ServerSocket(0)
    val port: Int get() = sock.localPort
    @Volatile private var open = true

    init {
        Thread {
            while (open) {
                val s = try { sock.accept() } catch (e: Exception) { break }
                Thread { try { serve(s) } catch (e: Exception) { } finally { try { s.close() } catch (e: Exception) { } } }.start()
            }
        }.start()
    }

    fun close() { open = false; try { sock.close() } catch (e: Exception) { } }

    private fun serve(s: Socket) {
        s.soTimeout = 10_000
        val inp = s.getInputStream().buffered()
        fun line(): String { val b = StringBuilder(); while (true) { val c = inp.read(); if (c < 0 || c == '\n'.code) break; if (c != '\r'.code) b.append(c.toChar()) }; return b.toString() }
        val req = line().split(" ")
        var len = 0
        while (true) { val h = line(); if (h.isEmpty()) break; if (h.lowercase().startsWith("content-length:")) len = h.substringAfter(':').trim().toIntOrNull() ?: 0 }
        val method = req.getOrNull(0) ?: ""
        val path = req.getOrNull(1) ?: ""
        val out = s.getOutputStream()
        fun reply(code: String, html: String) {
            val body = html.toByteArray()
            out.write("HTTP/1.1 $code\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${body.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray())
            out.write(body); out.flush()
        }
        if (path.substringBefore('?') != "/$key") return reply("404 Not Found", page("Not found", "<p>Scan the code on the TV again.</p>"))
        if (method == "POST" && len in 1..8192) {
            val raw = ByteArray(len).also { var n = 0; while (n < len) { val r = inp.read(it, n, len - n); if (r < 0) break; n += r } }
            val f = String(raw).split('&').associate { val (k, v) = (it.split('=', limit = 2) + "").take(2); URLDecoder.decode(k, "UTF-8") to URLDecoder.decode(v, "UTF-8") }
            fun addr(scheme: String?, rest: String?, port: String?): String {
                val (a, p) = AddressPort.split((rest ?: "").trim().replace(Regex("^https?://", RegexOption.IGNORE_CASE), "").trimEnd('/'))
                return if (a.isEmpty()) "" else (if (scheme == "http://") "http://" else "https://") +
                    AddressPort.join(a, (port ?: "").filter { it in '0'..'9' }.take(5).ifEmpty { p })
            }
            val w = addr(f["ws"], f["w"], f["wp"]); val h = addr(f["hs"], f["h"], f["hp"])
            // (the page again with what was sent, drop-downs too: never the saved addresses over it. 23 Dec 2026)
            if (w.isEmpty() && h.isEmpty()) return reply("200 OK", form("Type at least the web address.",
                (f["ws"] ?: "https://") + AddressPort.join("", f["wp"] ?: ""), (f["hs"] ?: "http://") + AddressPort.join("", f["hp"] ?: "")))
            onSet(w.ifEmpty { h }, if (w.isEmpty()) "" else h)
            return reply("200 OK", page("Done", "<p>The TV is opening StormAmp. You can close this page.</p>"))
        }
        reply("200 OK", form(""))
    }

    private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace("\"", "&quot;")
    private fun row(name: String, label: String, v: String, def: String, hint: String): String {
        val sch = if (v.startsWith("http://")) "http://" else if (v.startsWith("https://")) "https://" else def
        val (rest, port) = AddressPort.split(v.replace(Regex("^https?://"), ""))
        fun opt(o: String) = "<option${if (o == sch) " selected" else ""}>$o</option>"
        return "<label>$label</label><div class=r><select name=${name}s>${opt("https://")}${opt("http://")}</select>" +
            "<input name=$name value=\"${esc(rest)}\" placeholder=\"${esc(hint)}\" autocapitalize=off autocorrect=off spellcheck=false inputmode=url><input name=${name}p class=p value=\"${esc(port)}\" " +
            "placeholder=Port aria-label=\"Port (usually ${Find.PORT}; leave it empty for none)\" inputmode=numeric maxlength=5></div>"
    }
    private fun form(err: String, w: String = web, h: String = home) = page("Set Up the TV",
        (if (err.isNotEmpty()) "<p class=e>${esc(err)}</p>" else "") +
        "<p>StormAmp's usual port is ${Find.PORT}. Leave the port empty for an address that has none (like https://music.example.com).</p>" +
        "<form method=post>" +
        row("w", "Web Address: anywhere, the screens open here", w, "https://", "music.example.com") +
        row("h", "Home Address: used instead while it answers (on your Wi-Fi). Leave it empty for none.", h, "http://", "192.168.1.10") +
        "<button>Set Up the TV</button></form>" +
        // (an http:// or https:// pasted into a box: into its drop-down; a :port after the name: into the port box, on
        // leaving the box; the rest left in the box)
        "<script>document.querySelectorAll('input').forEach(function(i){i.addEventListener('input',function(){var m=/^\\s*(https?):\\/\\//i.exec(i.value);if(!m)return;var s=i.previousElementSibling;if(s&&s.tagName==='SELECT')s.value=m[1].toLowerCase()+'://';i.value=i.value.slice(m[0].length);});" +
        "i.addEventListener('change',function(){var p=i.nextElementSibling,m=/^([^\\/?#]*[^:\\/?#]):(\\d{1,5})(\\/.*)?\$/.exec(i.value.trim());if(!p||!m)return;i.value=m[1]+(m[3]||'');p.value=m[2];});});</script>")
    private fun page(title: String, body: String) = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>StormAmp: $title</title><style>
body{margin:0;padding:24px 18px;background:#111;color:#eee;font:16px/1.4 system-ui,sans-serif}h1{font-size:22px;margin:0 0 16px}
label{display:block;margin:18px 0 6px;color:#bbb;font-size:14px}.r{display:flex;gap:8px}
select,input,button{font:inherit;font-size:16px;border-radius:8px;border:1px solid #444;background:#1d1d1d;color:#eee;padding:10px}
input{flex:1;min-width:0}input.p{flex:none;width:5em}button{margin-top:24px;width:100%;background:#e8a317;color:#111;border:0;font-weight:600;padding:12px}.e{color:#f77}
</style></head><body><h1>$title</h1>$body</body></html>"""

    companion object { private val rnd = SecureRandom() }
}
