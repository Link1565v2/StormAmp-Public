import java.io.File
import java.util.Properties
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

// StormAmp on a watch (Wear OS: Samsung's Galaxy Watch 4 and later, Google's Pixel Watch): the
// player on the phone, shown and driven from the watch (README.md). The same app id and key as the
// phone's app, which the watch's link to the phone needs (WearLink.kt there).
plugins {
    id("com.android.application")
}

val buildTime = ZonedDateTime.now(ZoneId.of("Australia/Sydney"))
val buildCode = ((buildTime.toEpochSecond() - 1735650000L) / 60).toInt()
val buildName = "1." + buildTime.format(DateTimeFormatter.ofPattern("yyMMdd.HHmm"))

android {
    namespace = "io.github.stormamp.wear"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.stormamp"
        minSdk = 30                 // (Wear OS 3, which the Galaxy Watch 4 and the Pixel Watch started with)
        targetSdk = 35
        versionCode = buildCode
        versionName = buildName
    }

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
            signingConfig = signingConfigs.getByName("stormamp")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    // the tile (PlayerTile.kt)
    implementation("androidx.wear.tiles:tiles:1.4.1")
    implementation("androidx.wear.protolayout:protolayout:1.2.1")
    implementation("androidx.wear.protolayout:protolayout-material:1.2.1")
    implementation("com.google.guava:guava:33.3.1-android")
    // the watch's own player (WatchPlayer.kt), as the phone's
    implementation("androidx.media3:media3-exoplayer:1.10.1")
    implementation("androidx.media3:media3-session:1.10.1")
    implementation("androidx.media3:media3-datasource:1.10.1")
    // "playing on your phone": StormAmp's icon on the watch face (Popup.kt)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.wear:wear-ongoing:1.0.0")
    // plain JVM tests of the watch's rules (src/test: gradlew :wear:testDebugUnitTest; tests/check_wear.py runs them)
    testImplementation("junit:junit:4.13.2")
}

// `gradlew :wear:publishWearApk`: build the watch app and give it to the StormAmp server (app.py serves it at
// /api/app/watch.apk, offered in Settings › Account › Watch App): StormAmpWatch.apk beside the phone's StormAmp.apk.
// Watches don't update from there by themselves (Wear OS only installs from its Play Store or over adb).
tasks.register("publishWearApk") {
    dependsOn("assembleRelease")
    val apk = layout.buildDirectory.file("outputs/apk/release/wear-release.apk")
    val out = rootProject.layout.projectDirectory.dir("../apk")
    val code = buildCode
    val name = buildName
    doLast {
        val src = apk.get().asFile
        val dir = out.asFile.apply { mkdirs() }
        val dest = File(dir, "StormAmpWatch.apk")
        val tmp = File(dir, "StormAmpWatch.apk.tmp")
        src.copyTo(tmp, overwrite = true)
        val md = MessageDigest.getInstance("SHA-256")
        md.update(tmp.readBytes())
        val sum = md.digest().joinToString("") { "%02x".format(it) }
        // the APK first, then what the server reads to offer it
        Files.move(tmp.toPath(), dest.toPath(), StandardCopyOption.REPLACE_EXISTING)
        File(dir, "StormAmpWatch.json").writeText(
            "{\"versionCode\": $code, \"versionName\": \"$name\", \"size\": ${dest.length()}, \"sha256\": \"$sum\"}\n")
        println("Published the StormAmp watch app $name ($code) to ${dest.absolutePath}")
    }
}
