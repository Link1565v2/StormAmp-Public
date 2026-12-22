pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // JitPack for one thing only: SPAKE2 (the Wireless debugging pairing maths), which Kadb uses and which is
        // published nowhere else. Nothing else may come from there.
        exclusiveContent {
            forRepository { maven("https://jitpack.io") }
            filter { includeModule("com.github.Flyfish233", "spake2-java") }
        }
    }
}
rootProject.name = "StormAmp"
include(":app")
include(":wear")      // StormAmp on a watch (Wear OS): wear/README.md
