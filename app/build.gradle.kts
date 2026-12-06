plugins {
    id("com.android.application")
}

android {
    namespace = "net.hirtfamily.videotv"
    compileSdk = 35

    defaultConfig {
        applicationId = "net.hirtfamily.videotv"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Uses the debug key so the release APK can be sideloaded as-is.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
