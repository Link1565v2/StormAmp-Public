import java.io.File
import java.util.Properties
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

plugins {
    id("com.android.application")
}

// Each build's version: the minutes since 2025 (always higher than the last build's, which
// the app's updater needs: Updater.kt), and when it was built.
val buildTime = ZonedDateTime.now(ZoneId.of("Australia/Sydney"))
val buildCode = (findProperty("ppeCode") as String?)?.toInt()     // (-PppeCode=…: an older one, to test updating)
    ?: ((buildTime.toEpochSecond() - 1735650000L) / 60).toInt()
val buildName = "1." + buildTime.format(DateTimeFormatter.ofPattern("yyMMdd.HHmm"))

android {
    namespace = "io.github.stormamp"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.stormamp"
        minSdk = 26
        targetSdk = 35
        versionCode = buildCode
        versionName = buildName
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // the address whose share links (/link/...) the app opens: your public address, from
        // ../private/app-links-host.txt (one line, e.g. music.yourname.com); else an example one
        val hostFile = rootProject.file("../private/app-links-host.txt")
        manifestPlaceholders["linkHost"] = (if (hostFile.exists()) hostFile.readText().trim() else "")
            .ifEmpty { "music.example.com" }
    }

    // Every build is signed with your own key, signing/stormamp.keystore (not published: see
    // README.md): the phones only take an update signed with the key they have, so losing it
    // would mean reinstalling the app on every phone. Keep a backup of it.
    val ownKey = rootProject.file("signing/stormamp.keystore")
    // ...and its passwords from signing/keystore.properties beside it (storePassword=, keyAlias=, keyPassword=;
    // not published either). They were written here, in a tracked file, until the audit of 2026-11-27.
    val keyProps = Properties()
    rootProject.file("signing/keystore.properties").takeIf { it.exists() }?.reader()?.use { r -> keyProps.load(r) }
    fun keyProp(name: String): String = keyProps.getProperty(name)
        ?: if (ownKey.exists()) throw GradleException("signing/keystore.properties has no $name (see README.md)") else ""
    signingConfigs {
        create("stormamp") {
            storeFile = ownKey
            storePassword = keyProp("storePassword")
            keyAlias = keyProp("keyAlias")
            keyPassword = keyProp("keyPassword")
        }
    }

    buildTypes {
        debug {
            if (ownKey.exists()) signingConfig = signingConfigs.getByName("stormamp")
        }
        release {
            isMinifyEnabled = false
            // signed so it can be installed straight from the build (and fails if the key's gone)
            signingConfig = signingConfigs.getByName("stormamp")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    val media3 = "1.10.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-session:$media3")
    implementation("androidx.media3:media3-datasource:$media3")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.browser:browser:1.8.0")
    implementation("com.google.zxing:core:3.5.3")   // (the TV's set-up QR code)
    implementation("androidx.core:core-ktx:1.13.1")
    // Chromecast (CastLink.kt)
    implementation("com.google.android.gms:play-services-cast-framework:21.5.0")
    implementation("androidx.mediarouter:mediarouter:1.7.0")
    // Google's push, for the server's job notifications (Notify.kt): started with the server owner's Firebase
    // project, whose details come from the server, so no google-services.json (or its plugin) is built in
    implementation("com.google.firebase:firebase-messaging:24.1.0")
    // the watch app's link to the phone (WearLink.kt; the watch's side is the wear module)
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    implementation("androidx.fragment:fragment-ktx:1.8.5")   // (mediarouter's own is too old for the activity-result calls)
    // Install on Watch (WatchInstall.kt): pairs with a watch's Wireless debugging and installs the watch app over it, no PC
    // (Kadb: a Kotlin adb client, Apache-2.0, Maven Central. 2.1.1: later ones are built with Kotlin 2.4, newer than this
    // project's 2.2 reads. The watch is found on the Wi-Fi with Android's own NsdManager, as Kadb's mDNS part needs 2.4 too)
    implementation("com.flyfishxu:kadb:2.1.1")
    // (plain JVM tests, no phone: QueueFillTest replays the web's queuefill.js cases, tests/check_queuefill.py)
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}

// An Android TV's first start shows the Samsung TV app's own set-up screen (../tizen), copied in as it is, so
// both kinds of TV are set up from a phone the same way (MainActivity.tvSetupFile serves it)
val tvSetupDir = layout.buildDirectory.dir("generated/tvsetup")
val tvSetupAssets = tasks.register<Copy>("tvSetupAssets") {
    from(rootProject.file("../tizen")) { include("index.html", "launcher.js", "setup.js", "launcher.css", "logo.png") }
    into(tvSetupDir.map { it.dir("tvsetup") })
}
android.sourceSets["main"].assets.srcDir(tvSetupDir.get().asFile)   // (a plain folder: the build refuses a Provider here)
tasks.named("preBuild") { dependsOn(tvSetupAssets) }

// `gradlew publishApk`: build the release APK and give it to the StormAmp server (app.py
// serves it at /api/app/android), from where the phones update themselves (Updater.kt).
tasks.register("publishApk") {
    dependsOn("assembleRelease")
    val apk = layout.buildDirectory.file("outputs/apk/release/app-release.apk")
    val out = rootProject.layout.projectDirectory.dir("../apk")
    val code = buildCode
    val name = buildName
    doLast {
        val src = apk.get().asFile
        val dir = out.asFile.apply { mkdirs() }
        val dest = File(dir, "StormAmp.apk")
        val tmp = File(dir, "StormAmp.apk.tmp")
        src.copyTo(tmp, overwrite = true)
        val md = MessageDigest.getInstance("SHA-256")
        md.update(tmp.readBytes())
        val sum = md.digest().joinToString("") { "%02x".format(it) }
        // the APK first, then what the server reads to offer it
        Files.move(tmp.toPath(), dest.toPath(), StandardCopyOption.REPLACE_EXISTING)
        File(dir, "StormAmp.json").writeText(
            "{\"versionCode\": $code, \"versionName\": \"$name\", \"size\": ${dest.length()}, \"sha256\": \"$sum\"}\n")
        println("Published StormAmp $name ($code) to ${dest.absolutePath}")
    }
}
