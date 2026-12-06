import java.util.Properties

plugins {
    id("com.android.application")
}

// The site URL is kept out of the repository. It comes from, in order:
// the SITE_URL environment variable (the GitHub Actions secret), a
// -PsiteUrl=... Gradle property, or siteUrl=... in local.properties.
val siteUrl: String = System.getenv("SITE_URL")?.trim()?.takeIf { it.isNotEmpty() }
    ?: providers.gradleProperty("siteUrl").orNull?.trim()?.takeIf { it.isNotEmpty() }
    ?: rootProject.file("local.properties").takeIf { it.isFile }?.let { f ->
        Properties().apply { f.inputStream().use { load(it) } }.getProperty("siteUrl")?.trim()
    }
    ?: ""

android {
    namespace = "io.github.megahirt.videotv"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.megahirt.videotv"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "SITE_URL", "\"" + siteUrl.replace("\\", "\\\\").replace("\"", "\\\"") + "\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Uses the debug key so the release APK can be sideloaded as-is.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild") {
    doFirst {
        if (siteUrl.isEmpty()) {
            throw GradleException(
                "No site URL set. Set the SITE_URL environment variable (or repository secret), " +
                "pass -PsiteUrl=https://..., or add siteUrl=https://... to local.properties."
            )
        }
    }
}
