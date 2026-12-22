package io.github.stormamp.wear

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.TextUtils
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/** The phone's queue: the song playing in amber; tap one to play it. The bezel or crown scrolls. */
class QueueActivity : Activity() {
    private lateinit var scroll: ScrollView
    private lateinit var list: LinearLayout
    private val update = { draw(false) }
    private var drawn = ""

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        scroll = ScrollView(this).apply { setBackgroundColor(Color.BLACK); isVerticalScrollBarEnabled = false }
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dpi(26f), dpi(40f), dpi(26f), dpi(60f)) }
        scroll.addView(list, MATCH_PARENT, WRAP_CONTENT)
        scroll.isFocusable = true; scroll.isFocusableInTouchMode = true
        val step = ViewConfiguration.get(this).scaledVerticalScrollFactor
        scroll.setOnGenericMotionListener { v, ev ->
            if (ev.action == MotionEvent.ACTION_SCROLL && ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
                v.scrollBy(0, (-ev.getAxisValue(MotionEvent.AXIS_SCROLL) * step).toInt()); true
            } else false
        }
        setContentView(scroll)
        scroll.requestFocus()
    }

    override fun onResume() { super.onResume(); Link.listen(update); Players.listen(update); Link.open(this); draw(true) }
    override fun onPause() { Link.unlisten(update); Players.unlisten(update); Link.close(); super.onPause() }

    private fun draw(first: Boolean) {
        val q = Players.queue(this)
        val at = Players.state(this)?.optInt("index", -1) ?: -1
        val key = "${q?.toString()?.hashCode()}:$at"
        if (key == drawn) return
        drawn = key
        list.removeAllViews()
        list.addView(TextView(this).apply {
            text = "Queue"; textSize = 15f; setTextColor(AMBER); gravity = Gravity.CENTER
            setTypeface(typeface, Typeface.BOLD); setPadding(0, 0, 0, dpi(8f))
        })
        if (q == null) { list.addView(row("Nothing queued", "", false) {}); return }
        val from = q.optInt("from"); val items = q.optJSONArray("items")
        var current: TextView? = null
        for (i in 0 until (items?.length() ?: 0)) {
            val o = items!!.optJSONObject(i) ?: continue
            val idx = from + i
            val r = row(o.optString("t"), o.optString("a"), idx == at) {
                Players.command(this, JSONObject().put("c", "jump").put("i", idx)); finish()
            }
            if (idx == at) current = r
            list.addView(r)
        }
        val more = q.optInt("count") - from - (items?.length() ?: 0)
        if (more > 0) list.addView(TextView(this).apply { text = "and $more more"; textSize = 12f; setTextColor(0xFF999999.toInt()); gravity = Gravity.CENTER })
        if (first) current?.let { c -> scroll.post { scroll.scrollTo(0, (c.top - dpi(60f)).coerceAtLeast(0)) } }
    }

    private fun row(t: String, a: String, now: Boolean, f: () -> Unit) = TextView(this).apply {
        // the title, with the artist under it smaller and dimmer (so it isn't read as another song)
        text = if (a.isEmpty()) t else android.text.SpannableString("$t\n$a").apply {
            val from = t.length + 1
            setSpan(android.text.style.RelativeSizeSpan(0.8f), from, length, 0)
            setSpan(android.text.style.ForegroundColorSpan(if (now) 0xFFB98A2A.toInt() else 0xFF9A9A9A.toInt()), from, length, 0)
        }
        textSize = 14f; maxLines = 2; ellipsize = TextUtils.TruncateAt.END
        setTextColor(if (now) AMBER else Color.WHITE)
        if (now) setTypeface(typeface, Typeface.BOLD)
        setPadding(dpi(6f), dpi(9f), dpi(6f), dpi(9f))
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
        setOnClickListener { f() }
    }
}
