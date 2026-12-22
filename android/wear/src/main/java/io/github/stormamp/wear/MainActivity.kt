package io.github.stormamp.wear

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.TextUtils
import android.view.GestureDetector
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

const val AMBER = 0xFFE5A00D.toInt()
const val INK = 0xFF1A1400.toInt()
fun Context.dp(v: Float) = v * resources.displayMetrics.density
fun Context.dpi(v: Float) = dp(v).toInt()

/**
 * Now playing, on the watch: the cover behind, the song, play/pause with previous and next, and
 * shuffle, ★ (the favourite, shuffled), repeat and the queue. The bezel or crown sets the volume.
 * The song's progress runs round the edge. At the top, where it's playing (the phone, the watch
 * itself, or what the phone controls): tap it for the Library.
 */
class MainActivity : Activity() {
    private lateinit var art: ImageView
    private lateinit var ring: Ring
    private lateinit var where: TextView
    private lateinit var title: TextView
    private lateinit var artist: TextView
    private lateinit var msg: TextView
    private lateinit var controls: LinearLayout
    private lateinit var extras: LinearLayout
    private lateinit var play: ImageButton
    private lateinit var shuffle: ImageButton
    private lateinit var fav: ImageButton
    private lateinit var repeat: ImageButton
    private lateinit var queue: ImageButton
    private lateinit var open: TextView
    private var swipe: GestureDetector? = null
    private val update = { draw() }
    private var turned = 0f

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        WatchUpdate.schedule(this)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        art = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP; alpha = 0.38f }
        root.addView(art, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        ring = Ring(this)
        root.addView(ring, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))

        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dpi(30f), 0, dpi(30f), 0) }
        // where it's playing, and the way to the Library
        where = text(12f, AMBER, bold = true).apply {
            setPadding(dpi(12f), dpi(4f), dpi(12f), dpi(4f))
            background = GradientDrawable().apply { cornerRadius = dp(14f); setColor(0x553A2C0C) }
            setOnClickListener { library() }
            contentDescription = "Library"
        }
        col.addView(where, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { setMargins(0, 0, 0, dpi(4f)) })
        title = text(16f, Color.WHITE, bold = true).apply { ellipsize = TextUtils.TruncateAt.MARQUEE; marqueeRepeatLimit = -1; isSelected = true }
        artist = text(13f, 0xFFCCCCCC.toInt(), bold = false)
        col.addView(title); col.addView(artist)
        // (nothing playing, or no phone: said where the song would be)
        msg = text(13f, Color.WHITE, bold = false).apply { setPadding(dpi(6f), dpi(2f), dpi(6f), 0); maxLines = 4 }
        col.addView(msg)
        // (nothing playing: the Library, big, to choose something)
        open = text(14f, AMBER, bold = true).apply {
            text = "Open Library"; setPadding(dpi(18f), dpi(8f), dpi(18f), dpi(8f))
            background = GradientDrawable().apply { cornerRadius = dp(20f); setColor(0xFF3A2C0C.toInt()); setStroke(dpi(1f), 0x88E5A00D.toInt()) }
            setOnClickListener { library() }
        }
        col.addView(open, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { setMargins(0, dpi(8f), 0, 0) })

        controls = LinearLayout(this).apply { gravity = Gravity.CENTER; setPadding(0, dpi(8f), 0, dpi(4f)) }
        controls.addView(button(R.drawable.ic_prev, 46f, "Previous") { Players.command(this, "prev") })
        play = button(R.drawable.ic_play, 62f, "Play") { Players.command(this, "toggle") }.apply {
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(AMBER) }
            imageTintList = ColorStateList.valueOf(INK)
        }
        controls.addView(play, LinearLayout.LayoutParams(dpi(62f), dpi(62f)).apply { setMargins(dpi(6f), 0, dpi(6f), 0) })
        controls.addView(button(R.drawable.ic_next, 46f, "Next") { Players.command(this, "next") })
        col.addView(controls)

        extras = LinearLayout(this).apply { gravity = Gravity.CENTER }
        shuffle = button(R.drawable.ic_shuffle, 36f, "Shuffle") { Players.command(this, "shuffle") }
        fav = button(R.drawable.ic_favourite, 36f, "Play favourite, shuffled") { Players.command(this, "favourite") }
        repeat = button(R.drawable.ic_repeat, 36f, "Repeat") { Players.command(this, "repeat") }
        queue = button(R.drawable.ic_queue, 36f, "Queue") { startActivity(Intent(this, QueueActivity::class.java)) }
        extras.addView(shuffle); extras.addView(fav); extras.addView(repeat); extras.addView(queue)
        col.addView(extras)
        root.addView(col, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))


        // the bezel (Galaxy Watch) or crown (Pixel Watch): the volume
        root.isFocusable = true; root.isFocusableInTouchMode = true
        root.setOnGenericMotionListener { _, ev -> rotary(ev) }
        // a swipe to the left: the Library (a swipe to the right is Wear OS's own: back)
        swipe = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onFling(e1: MotionEvent?, e2: MotionEvent, vx: Float, vy: Float): Boolean {
                val dx = e2.x - (e1?.x ?: e2.x); val dy = e2.y - (e1?.y ?: e2.y)
                if (dx < -dp(60f) && Math.abs(dx) > Math.abs(dy) * 1.5f) { library(); return true }
                return false
            }
        })
        setContentView(root)
        root.requestFocus()
        // (the downloads' and the "playing on your phone" notifications)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    }

    private fun text(sp: Float, color: Int, bold: Boolean) = TextView(this).apply {
        textSize = sp; setTextColor(color); gravity = Gravity.CENTER; maxLines = 1; ellipsize = TextUtils.TruncateAt.END
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    }

    private fun button(icon: Int, size: Float, label: String, f: () -> Unit) = ImageButton(this).apply {
        setImageResource(icon); contentDescription = label
        background = null; scaleType = ImageView.ScaleType.CENTER_INSIDE
        val pad = dpi(size / 5f); setPadding(pad, pad, pad, pad)
        imageTintList = ColorStateList.valueOf(Color.WHITE)
        layoutParams = LinearLayout.LayoutParams(dpi(size), dpi(size))
        setOnClickListener { f() }
    }

    private fun rotary(ev: MotionEvent): Boolean {
        if (ev.action != MotionEvent.ACTION_SCROLL || !ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) return false
        if (Players.state(this)?.optBoolean("idle") != false) return true
        turned += -ev.getAxisValue(MotionEvent.AXIS_SCROLL)
        // (a bezel click is a whole step; a crown's turn comes in fractions, which add up)
        val (steps, left) = volumeSteps(turned)
        turned = left
        for (d in steps) { Players.command(this, JSONObject().put("c", "vol").put("d", d)); ring.volumeShown() }
        return true
    }

    override fun onGenericMotionEvent(ev: MotionEvent) = rotary(ev) || super.onGenericMotionEvent(ev)

    // (seen before the buttons, so a swipe starting on one still counts; a tap still reaches them)
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (swipe?.onTouchEvent(ev) == true) {
            ev.action = MotionEvent.ACTION_CANCEL; super.dispatchTouchEvent(ev); return true
        }
        return super.dispatchTouchEvent(ev)
    }

    private fun library() = startActivity(Intent(this, LibraryActivity::class.java))

    override fun onResume() {
        super.onResume()
        Popup.visible = true; Popup.done(this); WatchUpdate.opened(this)
        Link.listen(update); Link.open(this); Players.listen(update)
        if (Players.onWatch(this)) WatchHub.connect(this)
        draw()
    }

    override fun onPause() {
        Popup.visible = false
        Link.unlisten(update); Link.close(); Players.unlisten(update)
        super.onPause()
    }

    private fun draw() {
        val w = Players.onWatch(this)
        val s = Players.state(this)
        val idle = s == null || s.optBoolean("idle")
        val note = if (w) (if (idle) "Nothing playing on the watch." else null)
        else when (Link.status) {
            Link.Status.LOOKING -> "Looking for your phone…"
            Link.Status.NO_PHONE -> "Can't reach your phone. Is it nearby, with Bluetooth on?"
            Link.Status.NO_ANSWER -> "StormAmp on your phone didn't answer. Is it updated?"
            Link.Status.OK -> if (idle) "Nothing playing on your phone." else null
        }
        open.visibility = if (idle && (w || Link.status == Link.Status.OK)) View.VISIBLE else View.GONE
        msg.text = note ?: ""
        msg.visibility = if (note != null) View.VISIBLE else View.GONE
        title.visibility = if (idle) View.GONE else View.VISIBLE
        artist.visibility = title.visibility
        extras.visibility = if (idle) View.GONE else View.VISIBLE
        controls.visibility = if (w || Link.status == Link.Status.OK) View.VISIBLE else View.GONE
        art.setImageBitmap(if (idle) null else Players.art(this))
        val away = if (w) "" else s?.optString("away").orEmpty()
        where.text = when { w -> "☰ Library · Watch"; away.isNotEmpty() -> "☰ Library · $away"; else -> "☰ Library" }
        if (s != null && !idle) {
            if (title.text.toString() != s.optString("title")) title.text = s.optString("title")
            // (the controlled player's artist comes with "· on <it>": shown above instead)
            artist.text = artistShown(s.optString("artist"), away)
        }
        val playing = s?.optBoolean("playing") == true
        play.setImageResource(if (playing) R.drawable.ic_pause else R.drawable.ic_play)
        play.contentDescription = if (playing) "Pause" else "Play"
        tint(shuffle, s?.optBoolean("shuffle") == true)
        fav.visibility = if (w) View.GONE else View.VISIBLE             // (the favourite's the phone's)
        val rep = s?.optString("repeat") ?: "off"
        repeat.setImageResource(if (rep == "one") R.drawable.ic_repeat_one else R.drawable.ic_repeat)
        tint(repeat, rep != "off")
        repeat.contentDescription = when (rep) { "all" -> "Repeat: all"; "one" -> "Repeat: this song"; else -> "Repeat: off" }
        queue.visibility = if (Players.queue(this) != null && away.isEmpty()) View.VISIBLE else View.GONE
        ring.invalidate()
    }

    private fun tint(b: ImageButton, on: Boolean) { b.imageTintList = ColorStateList.valueOf(if (on) AMBER else Color.WHITE) }
}

/** The bezel or crown turned this far (in steps, added up): the volume steps to send in order (+1 up, -1 down), and what's left over. */
internal fun volumeSteps(turned: Float): Pair<List<Int>, Float> {
    var t = turned
    val steps = ArrayList<Int>()
    // (one way only: exactly half a step up would otherwise go up, then straight back down)
    if (t >= 0.5f) while (t >= 0.5f) { t -= 1f; steps.add(1) }
    else while (t <= -0.5f) { t += 1f; steps.add(-1) }
    return steps to t
}

/** The player's artist line: without the "· on <it>" the phone adds while it controls another player (`away`, shown above). */
// (a song with no artist comes as just "on <it>"; an artist whose own name ends "on <it>" is left whole)
internal fun artistShown(a: String, away: String) = if (away.isEmpty()) a else if (a == "on $away") "" else a.removeSuffix(" · on $away")

/** Round the edge: the song's progress, or for a moment after the bezel's turned, the volume. */
class Ring(c: Context) : View(c) {
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = c.dp(5f); color = 0x33FFFFFF }
    private val bar = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = c.dp(5f); strokeCap = Paint.Cap.ROUND; color = AMBER }
    private val vol = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = c.dp(7f); strokeCap = Paint.Cap.ROUND; color = Color.WHITE }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = c.dp(12f); textAlign = Paint.Align.CENTER }
    private val box = RectF()
    private var volUntil = 0L

    fun volumeShown() { volUntil = SystemClock.elapsedRealtime() + 1600; invalidate() }

    override fun onDraw(cv: Canvas) {
        val inset = context.dp(5f)
        box.set(inset, inset, width - inset, height - inset)
        val s = Players.state(context) ?: return
        if (s.optBoolean("idle")) return
        cv.drawArc(box, 0f, 360f, false, track)
        if (SystemClock.elapsedRealtime() < volUntil) {
            val v = s.optDouble("vol", 0.0).toFloat().coerceIn(0f, 1f)
            // (from the bottom, round the left and up: as a bezel turns)
            cv.drawArc(box, 90f, 360f * v, false, vol)
            cv.drawText("Volume ${(v * 100).toInt()}%", width / 2f, height - context.dp(22f), label)
            postInvalidateDelayed(200)
            return
        }
        val dur = s.optLong("dur")
        if (dur > 0) {
            val f = (Players.position(context).toFloat() / dur).coerceIn(0f, 1f)
            if (f > 0f) cv.drawArc(box, -90f, 360f * f, false, bar)
        }
        if (s.optBoolean("playing")) postInvalidateDelayed(1000)
    }
}
